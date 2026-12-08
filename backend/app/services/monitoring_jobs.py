"""Load the rows a monitoring check needs and save its report (used by the API and the scheduler)."""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone

import pandas as pd
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.dataset import Dataset
from app.models.model import Model
from app.models.monitoring import MonitoringReport
from app.models.prediction import Prediction
from app.services import inference, monitoring

logger = logging.getLogger(__name__)
MAX_LOGGED_ROWS = 20000


class MonitoringError(ValueError):
    """A check that can't run (no rows, missing target column ...): shown to the user as is."""


async def dataset_frame(dataset: Dataset) -> pd.DataFrame:
    from app.services.profiling import _hashable
    from app.services.storage import StorageService
    from app.tasks.analysis import _load_dataframe

    content = await StorageService().download(dataset.s3_key)
    if not content:
        raise MonitoringError(f"The file of dataset '{dataset.name}' is not available.")
    df = _load_dataframe(content, (dataset.file_format or "csv").lower())
    df.columns = [str(c) for c in df.columns]
    for col in df.columns:
        df[col] = _hashable(df[col])
    return df


def _features(lm: inference.LoadedModel) -> list[str]:
    # A forecast model's only input is the date: nothing to compare but its output.
    return [] if lm.artifacts.get("forecast") else list(lm.features)


_BRANCH_KIND = {"numeric": "numeric", "categorical": "categorical", "high_cardinality": "categorical",
                "text": "text", "date": "date"}


def column_kinds(lm: inference.LoadedModel) -> dict[str, str]:
    """How the fitted preprocessor reads each raw column (its ColumnTransformer branch)."""
    kinds: dict[str, str] = {}
    try:
        pre = lm.pipeline.named_steps["preprocessor"]
        for name, _, cols in pre.transformers_:
            if name in _BRANCH_KIND and not isinstance(cols, str):
                for c in cols:
                    kinds.setdefault(str(c), _BRANCH_KIND[name])
    except Exception:
        pass
    return kinds


def _predict(lm: inference.LoadedModel, df: pd.DataFrame) -> list:
    if df.empty:
        return []
    X = inference.prepare_input(lm, df, require_all=False)
    return inference.predict(lm, X).values


async def reference(db: AsyncSession, model: Model, lm: inference.LoadedModel) -> tuple[pd.DataFrame, list]:
    """Training rows (seeded sample) and the model's predictions for them: stored in the artifact
    since v1.5, read again from the training dataset for older models."""
    stored = lm.artifacts.get("reference")
    if isinstance(stored, pd.DataFrame) and not stored.empty:
        return stored, _predict(lm, stored)
    dataset = await db.get(Dataset, model.training_dataset_id)
    if dataset is None:
        raise MonitoringError("The model's training dataset no longer exists, so there is nothing to compare with.")
    df = monitoring.sample_rows(await dataset_frame(dataset))
    if lm.artifacts.get("forecast"):
        return df, [v for v in df[model.target_column].tolist()]
    return df, _predict(lm, df)


async def logged_rows(db: AsyncSession, model: Model, since: datetime, until: datetime) -> tuple[pd.DataFrame, list]:
    rows = (await db.execute(
        select(Prediction.input_data, Prediction.output_data)
        .where(Prediction.model_id == model.id, Prediction.created_at >= since, Prediction.created_at < until)
        .order_by(Prediction.created_at.desc())
        .limit(MAX_LOGGED_ROWS)
    )).all()
    inputs = pd.DataFrame([r[0] or {} for r in rows])
    preds = [(r[1] or {}).get("prediction") for r in rows]
    return inputs, preds


async def _save(db, model, kind, source, report, since=None, until=None) -> MonitoringReport:
    record = MonitoringReport(
        workspace_id=model.workspace_id, model_id=model.id, kind=kind, status=report["status"], source=source,
        window_start=since, window_end=until, report=monitoring.jsonable(report),
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return record


async def run_drift(db: AsyncSession, model: Model, *, days: int = 7, dataset_id: uuid.UUID | None = None,
                    save: bool = True) -> dict:
    """Drift of the last ``days`` of logged predictions, or of an uploaded dataset."""
    from fastapi.concurrency import run_in_threadpool

    lm = await inference.load_model(model)
    ref, ref_pred = await reference(db, model, lm)
    until = datetime.now(timezone.utc)
    since = until - timedelta(days=days)
    if dataset_id is not None:
        dataset = await db.get(Dataset, dataset_id)
        if dataset is None or dataset.workspace_id != model.workspace_id:
            raise MonitoringError("Dataset not found")
        cur = await dataset_frame(dataset)
        cur_pred = await run_in_threadpool(_predict, lm, cur) if not lm.artifacts.get("forecast") else (
            cur[model.target_column].tolist() if model.target_column in cur.columns else [])
        source, since, until = "dataset", None, None
    else:
        cur, cur_pred = await logged_rows(db, model, since, until)
        source = "logged"
    report = await run_in_threadpool(
        monitoring.drift_report, ref, cur, _features(lm),
        ref_pred=ref_pred, cur_pred=cur_pred, importance=_importance(model), kinds=column_kinds(lm),
    )
    report["window_days"] = days if source == "logged" else None
    if dataset_id is not None:
        report["dataset_id"] = str(dataset_id)
    if not save:
        return report
    record = await _save(db, model, "drift", source, report, since, until)
    return {**report, "id": str(record.id), "created_at": record.created_at.isoformat()}


async def run_performance(db: AsyncSession, model: Model, dataset_id: uuid.UUID, *, save: bool = True) -> dict:
    """Score the model on a labelled dataset (it must hold the target column)."""
    from fastapi.concurrency import run_in_threadpool

    dataset = await db.get(Dataset, dataset_id)
    if dataset is None or dataset.workspace_id != model.workspace_id:
        raise MonitoringError("Dataset not found")
    df = await dataset_frame(dataset)
    if model.target_column not in df.columns:
        raise MonitoringError(f"The dataset has no '{model.target_column}' column with the actual outcomes.")
    df = df[df[model.target_column].notna()].reset_index(drop=True)
    if df.empty:
        raise MonitoringError(f"Every '{model.target_column}' value is empty.")
    lm = await inference.load_model(model)

    def score():
        X = inference.prepare_input(lm, df, require_all=False)
        result = inference.predict(lm, X)
        return monitoring.performance_report(
            model.task.value, df[model.target_column].tolist(), result.values,
            class_labels=result.class_labels, proba=result.probabilities,
            stored=model.metrics, cv=(model.evaluation or {}).get("cross_validation"),
        )

    try:
        report = await run_in_threadpool(score)
    except inference.InputError as e:
        raise MonitoringError(str(e))
    report["dataset_id"] = str(dataset_id)
    if not save:
        return report
    record = await _save(db, model, "performance", "dataset", report)
    return {**report, "id": str(record.id), "created_at": record.created_at.isoformat()}


def _importance(model: Model) -> dict[str, float] | None:
    fi = model.feature_importance
    if isinstance(fi, dict) and fi:
        values = {str(k): v for k, v in fi.items() if isinstance(v, (int, float))}
        return values or None
    return None
