from __future__ import annotations

import uuid
from io import BytesIO

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.services.jobs import enqueue
from app.api.deps import RBACRequire, get_current_user, pagination_params, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.dataset import Dataset, JobStatus
from app.models.membership import Membership
from app.models.model import Model, ModelTask
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.model import (
    DeployConfig,
    ModelComparisonRequest,
    ModelDetailResponse,
    ModelResponse,
    TrainConfig,
)
from app.services.features import infer_task
from app.services.storage import StorageService

router = APIRouter()

from app.tasks.training import ALGORITHMS_BY_TASK, AUTOML_KEYS  # noqa: E402

SUPPORTED_ALGORITHMS = set().union(*ALGORITHMS_BY_TASK.values())


def _load_dataframe_sample(content: bytes, file_format: str) -> pd.DataFrame:
    """The whole dataset (the target column is judged on every row)."""
    bio = BytesIO(content)
    if file_format == "csv":
        return pd.read_csv(bio)
    elif file_format == "parquet":
        return pd.read_parquet(bio)
    elif file_format == "json":
        return pd.read_json(bio)
    return pd.read_excel(bio)


@router.get("/algorithms", summary="Algorithms a model can be trained with")
async def list_algorithms(user: User = Depends(get_current_user)) -> dict:
    from app.services.estimators import ALGORITHMS
    from app.services.tuning import can_tune

    return {"data": [
        {"key": a.key, "label": a.label, "tasks": list(a.tasks), "family": a.family, "note": a.note,
         "tunable": can_tune(a.key)}
        for a in ALGORITHMS.values()
    ]}


@router.post("/train", status_code=status.HTTP_201_CREATED, summary="Start model training", description="Configure and start a model training job with any algorithm from GET /models/algorithms, or AutoML (FLAML). Training runs asynchronously via Celery.")
async def train_model(
    body: TrainConfig,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> ModelResponse:
    dataset = await db.get(Dataset, body.training_dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Training dataset not found")

    # Validate target column exists
    storage = StorageService()
    content = await storage.download(dataset.s3_key)
    df_sample = _load_dataframe_sample(content, dataset.file_format)
    if body.target_column not in df_sample.columns:
        raise HTTPException(
            status_code=422,
            detail=f"Target column '{body.target_column}' not found in dataset columns: {list(df_sample.columns)}",
        )

    # Validate feature_columns
    if body.feature_columns is not None:
        if len(body.feature_columns) == 0:
            raise HTTPException(status_code=422, detail="At least one feature column is required")
        for col in body.feature_columns:
            if col not in df_sample.columns:
                raise HTTPException(
                    status_code=422,
                    detail=f"Feature column '{col}' not found in dataset columns: {list(df_sample.columns)}",
                )
        if body.target_column in body.feature_columns:
            raise HTTPException(
                status_code=422,
                detail=f"Target column '{body.target_column}' cannot be in feature_columns",
            )

    # Validate algorithm
    if body.algorithm not in AUTOML_KEYS and body.algorithm not in SUPPORTED_ALGORITHMS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported algorithm '{body.algorithm}'. Supported: {sorted(SUPPORTED_ALGORITHMS | set(AUTOML_KEYS))}",
        )
    # An explicitly named algorithm is honoured unless use_automl is explicitly true
    # (the default of use_automl would otherwise silently replace it with AutoML).
    use_automl = body.use_automl if "use_automl" in body.model_fields_set else body.algorithm in AUTOML_KEYS
    if body.algorithm in AUTOML_KEYS:
        use_automl = True

    # Validate task
    if body.task != "auto" and body.task not in ("classification", "regression"):
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported task '{body.task}'. Must be 'classification', 'regression', or 'auto'",
        )

    # Forecasting: one row per date, a numeric target, and enough history
    # for the horizon, the lags and a test period.
    if body.date_column:
        from app.services.features import ForecastError, make_forecast_spec, prepare_series

        if body.date_column == body.target_column:
            raise HTTPException(status_code=422, detail="The date column can't also be the target.")
        special = {body.date_column, body.target_column}
        if body.series_column in special or set(body.known_columns) & (special | {body.series_column}):
            raise HTTPException(status_code=422, detail="The series and known-ahead columns must be other columns "
                                                        "than the date and the target (and each other).")
        try:
            if body.series_column or body.known_columns:
                from app.services.forecast_panel import make_panel_spec, prepare_panel

                panel = prepare_panel(df_sample, body.date_column, body.target_column, body.series_column, [],
                                      body.known_columns)
                spec = make_panel_spec(panel, body.date_column, body.target_column, body.forecast_horizon,
                                       body.series_column, [], body.known_columns)
                series = min(panel.values(), key=len)  # the shortest series must leave enough rows
            else:
                series = prepare_series(df_sample, body.date_column, body.target_column)
                spec = make_forecast_spec(series, body.date_column, body.target_column, body.forecast_horizon)
        except ForecastError as e:
            raise HTTPException(status_code=422, detail=str(e))
        usable = int(series[body.target_column].iloc[spec.warmup:].notna().sum())
        n_test = max(body.forecast_horizon, int(round(body.test_split * usable)))
        if usable - n_test < 20:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Not enough history to forecast {body.forecast_horizon} steps ahead: {len(series)} rows "
                    f"leave {max(usable - n_test, 0)} for training (need at least 20). "
                    "Use a shorter horizon or more data."
                ),
            )
        if body.task == "classification":
            raise HTTPException(status_code=422, detail="Forecasting predicts a number; choose regression or auto.")
        body.task = "regression"

    if body.feature_columns is None:
        body.feature_columns = [c for c in df_sample.columns if c != body.target_column]

    auto_task = body.task
    if body.task == "auto":
        auto_task = ModelTask(infer_task(df_sample[body.target_column]))

    if not use_automl and body.algorithm not in ALGORITHMS_BY_TASK[ModelTask(auto_task).value]:
        fits = ", ".join(ALGORITHMS_BY_TASK[ModelTask(auto_task).value])
        raise HTTPException(
            status_code=422,
            detail=f"'{body.algorithm}' can't do {ModelTask(auto_task).value} (the target "
                   f"'{body.target_column}' {'holds labels' if ModelTask(auto_task) == ModelTask.CLASSIFICATION else 'is numeric'}). "
                   f"Use one of: {fits}, or AutoML.",
        )
    algorithm = "auto" if use_automl else body.algorithm

    version = await db.scalar(
        select(func.count()).select_from(Model).where(
            Model.workspace_id == workspace.id,
            Model.name == body.name,
        )
    ) or 0

    hyperparameters = {
        **body.hyperparameters,
        "use_automl": use_automl,
        "time_budget": settings.capped_train_budget(body.time_budget),
        "test_split": body.test_split,
        "cross_validation_folds": body.cross_validation_folds,
    }
    if body.tune and not use_automl:
        hyperparameters.update({"tune": True, "tuning_trials": body.tuning_trials})
    if body.threshold is not None:
        hyperparameters["threshold"] = body.threshold
    if body.group_column:
        if body.group_column not in df_sample.columns or body.group_column == body.target_column:
            raise HTTPException(status_code=422, detail=f"Group column '{body.group_column}' is not a column "
                                                        "of the dataset (other than the target).")
        hyperparameters["group_column"] = body.group_column
    if body.text_topics:
        hyperparameters["text_topics"] = body.text_topics
    if body.image_encoder != "handmade":
        hyperparameters["image_encoder"] = body.image_encoder
    if body.text_encoder != "tfidf":
        hyperparameters["text_encoder"] = body.text_encoder
    if body.encoder_epochs:
        hyperparameters["encoder_epochs"] = body.encoder_epochs
    if body.image_encoder != "handmade" or body.text_encoder != "tfidf":
        from app.services.encoders import EncoderError, fingerprint

        try:
            for kind, used in (("image", body.image_encoder != "handmade"), ("text", body.text_encoder != "tfidf")):
                if used:
                    fingerprint(kind)
        except EncoderError as exc:
            raise HTTPException(status_code=422, detail=str(exc))
    if body.date_column and body.series_column:
        hyperparameters["series_column"] = body.series_column
    if body.date_column and body.known_columns:
        hyperparameters["known_columns"] = list(body.known_columns)

    model = Model(
        workspace_id=workspace.id,
        creator_id=user.id,
        training_dataset_id=body.training_dataset_id,
        name=body.name,
        version=version + 1,
        task=auto_task,
        target_column=body.target_column,
        feature_columns=body.feature_columns,
        algorithm=algorithm,
        framework=body.framework,
        hyperparameters=hyperparameters,
        status=JobStatus.PENDING,
        parent_model_id=body.parent_model_id,
        date_column=body.date_column or None,
        forecast_horizon=body.forecast_horizon if body.date_column else None,
    )
    db.add(model)
    await db.commit()
    await db.refresh(model)

    from app.tasks.training import train_model as train_model_task
    await enqueue(train_model_task, str(model.id))

    return ModelResponse(
        id=model.id,
        workspace_id=model.workspace_id,
        creator_id=model.creator_id,
        training_dataset_id=model.training_dataset_id,
        name=model.name,
        version=model.version,
        task=model.task,
        target_column=model.target_column,
        feature_columns=model.feature_columns,
        algorithm=model.algorithm,
        framework=model.framework,
        hyperparameters=model.hyperparameters,
        metrics=model.metrics,
        feature_importance=model.feature_importance,
        is_deployed=model.is_deployed,
        status=model.status,
        created_at=model.created_at,
        updated_at=model.updated_at,
        best_model_name=model.best_model_name,
        ensemble_models=model.ensemble_models,
        automl_details=model.automl_details,
        date_column=model.date_column,
        forecast_horizon=model.forecast_horizon,
    )


@router.get("")
async def list_models(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
    pagination: dict = Depends(pagination_params),
) -> dict:
    total = await db.scalar(
        select(func.count()).select_from(Model).where(Model.workspace_id == workspace.id)
    ) or 0

    result = await db.execute(
        select(Model)
        .where(Model.workspace_id == workspace.id)
        .order_by(Model.created_at.desc())
        .offset(pagination["offset"])
        .limit(pagination["limit"])
    )
    models = result.scalars().all()

    return {
        "data": [
            ModelResponse(
                id=m.id, workspace_id=m.workspace_id, creator_id=m.creator_id,
                training_dataset_id=m.training_dataset_id, name=m.name,
                version=m.version, task=m.task, target_column=m.target_column,
                feature_columns=m.feature_columns, algorithm=m.algorithm,
                framework=m.framework, hyperparameters=m.hyperparameters,
                metrics=m.metrics, feature_importance=m.feature_importance,
                is_deployed=m.is_deployed, status=m.status,
                created_at=m.created_at, updated_at=m.updated_at,
                best_model_name=m.best_model_name,
                ensemble_models=m.ensemble_models,
                automl_details=m.automl_details,
            )
            for m in models
        ],
        "meta": {"total": total, "offset": pagination["offset"], "limit": pagination["limit"]},
    }


@router.get("/{model_id}")
async def get_model(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> ModelDetailResponse:
    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    return ModelDetailResponse(
        id=model.id, workspace_id=model.workspace_id, creator_id=model.creator_id,
        training_dataset_id=model.training_dataset_id, name=model.name,
        version=model.version, description=model.description, task=model.task,
        target_column=model.target_column, feature_columns=model.feature_columns,
        algorithm=model.algorithm, framework=model.framework,
        hyperparameters=model.hyperparameters, metrics=model.metrics,
        evaluation=model.evaluation,
        date_column=model.date_column, forecast_horizon=model.forecast_horizon,
        feature_importance=model.feature_importance, is_deployed=model.is_deployed,
        status=model.status, mlflow_run_id=model.mlflow_run_id,
        shap_values=model.shap_values, model_s3_key=model.model_s3_key,
        artifact_uris=model.artifact_uris,
        created_at=model.created_at, updated_at=model.updated_at,
        best_model_name=model.best_model_name,
        ensemble_models=model.ensemble_models,
        automl_details=model.automl_details,
    )


@router.get("/{model_id}/forecast", summary="Forecast the next steps",
            description="For a forecasting model: the next `steps` values after the training data "
                        "(at most the model's horizon), each with a 90% range.")
async def forecast_model(
    model_id: uuid.UUID,
    steps: int | None = Query(default=None, ge=1, le=365),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    from fastapi.concurrency import run_in_threadpool

    from app.services import inference

    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    if not model.date_column:
        raise HTTPException(status_code=400, detail="This model is not a forecasting model.")
    try:
        lm = await inference.load_model(model)
        points = await run_in_threadpool(inference.forecast, lm, steps)
    except (inference.InputError, inference.ModelArtifactError) as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"data": inference.to_jsonable(points), "meta": {
        "horizon": model.forecast_horizon, "date_column": model.date_column, "target": model.target_column,
    }}


@router.get("/{model_id}/versions")
async def list_model_versions(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> list[ModelResponse]:
    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")

    result = await db.execute(
        select(Model)
        .where(Model.workspace_id == workspace.id, Model.name == model.name)
        .order_by(Model.version.desc())
    )
    versions = result.scalars().all()
    return [
        ModelResponse(
            id=m.id, workspace_id=m.workspace_id, creator_id=m.creator_id,
            training_dataset_id=m.training_dataset_id, name=m.name,
            version=m.version, task=m.task, target_column=m.target_column,
            feature_columns=m.feature_columns, algorithm=m.algorithm,
            framework=m.framework, hyperparameters=m.hyperparameters,
            metrics=m.metrics, feature_importance=m.feature_importance,
            is_deployed=m.is_deployed, status=m.status,
            created_at=m.created_at, updated_at=m.updated_at,
            best_model_name=m.best_model_name,
            ensemble_models=m.ensemble_models,
            automl_details=m.automl_details,
        )
        for m in versions
    ]


@router.post("/{model_id}/deploy")
async def deploy_model(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    body: DeployConfig | None = None,
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("deploy_models")),
) -> dict:
    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    if model.status != JobStatus.COMPLETED:
        raise HTTPException(status_code=400, detail="Model training not completed")

    # Undeploy other versions
    await db.execute(
        Model.__table__.update()
        .where(Model.workspace_id == workspace.id, Model.name == model.name)
        .values(is_deployed=False)
    )

    model.is_deployed = True
    await db.commit()
    return {"message": f"Model {model.name} v{model.version} deployed successfully"}


@router.post("/{model_id}/undeploy")
async def undeploy_model(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("deploy_models")),
) -> dict:
    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    model.is_deployed = False
    await db.commit()
    return {"message": f"Model {model.name} v{model.version} undeployed"}


@router.delete("/{model_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_model(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("delete_data")),
):
    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")

    storage = StorageService()
    if model.model_s3_key:
        await storage.delete(model.model_s3_key)

    await db.delete(model)
    await db.commit()


@router.post("/compare")
async def compare_models(
    body: ModelComparisonRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    models_list = []
    for mid in body.model_ids:
        model = await db.get(Model, mid)
        if not model or model.workspace_id != workspace.id:
            continue
        metrics = {}
        if model.metrics:
            for k, v in model.metrics.items():
                if isinstance(v, (int, float)):
                    metrics[k] = v
        models_list.append({
            "id": str(model.id),
            "name": model.name,
            "version": model.version,
            "algorithm": model.algorithm,
            "task": model.task.value if model.task else None,
            "target_column": model.target_column,
            "metrics": metrics,
            "feature_importance": model.feature_importance,
            "is_deployed": model.is_deployed,
            "status": model.status.value if model.status else None,
            "created_at": model.created_at.isoformat() if model.created_at else None,
        })

    merged_metrics = set()
    for m in models_list:
        merged_metrics.update(m["metrics"].keys())
    if body.metrics:
        merged_metrics = [k for k in merged_metrics if k in body.metrics]

    comparison = []
    for metric in sorted(merged_metrics):
        row = {"metric": metric}
        for m in models_list:
            row[m["name"]] = m["metrics"].get(metric)
        comparison.append(row)

    return {
        "models": models_list,
        "comparison": comparison,
        "metrics": sorted(merged_metrics),
    }
