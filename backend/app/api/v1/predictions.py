from __future__ import annotations

import uuid
from io import BytesIO

import logging

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.services import uploads
from app.services.jobs import enqueue
from app.api.deps import get_current_user, pagination_params, RBACRequire, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.dataset import JobStatus
from app.models.membership import Membership
from app.models.model import Model
from app.models.prediction import Prediction, PredictionBatch
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.prediction import (
    BatchPredictionRequest,
    PredictionBatchDetailResponse,
    PredictionBatchResponse,
    PredictionResponse,
    RealtimePredictionRequest,
)
from app.services import inference
from app.services.shap_explainer import ensure_background
from app.services.storage import StorageService

logger = logging.getLogger(__name__)
router = APIRouter()


async def _load_for_inference(model: Model) -> inference.LoadedModel:
    try:
        return await ensure_background(model, await inference.load_model(model))
    except inference.ModelArtifactError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Model artifact could not be loaded. Retrain the model to regenerate it.",
        )


def _predict_one(lm: inference.LoadedModel, features: dict, *, require_all: bool) -> dict:
    """Prediction, probabilities and a SHAP breakdown for one input row."""
    X = inference.prepare_input(lm, features, require_all=require_all)
    result = inference.predict(lm, X)
    value = result.values[0]
    output_data: dict = {"prediction": value}
    if result.intervals and result.intervals[0]:
        output_data["interval"] = result.intervals[0]
    if lm.is_classification:
        output_data["label"] = value
        probabilities = result.probability_dict(0)
        if probabilities:
            output_data["probabilities"] = probabilities

    shap_explanation = None
    try:
        explanation = inference.explain(lm, X, per_row_predicted_class=True)
        shap_explanation = {
            "base_value": float(explanation.base_values[0]),
            "contributions": explanation.row(0),
            "explained_class": explanation.explained_class,
            "output_space": explanation.output_space,
        }
    except Exception:
        logger.warning("SHAP explanation failed", exc_info=True)

    return {"output_data": output_data, "confidence": result.confidence[0], "shap_explanation": shap_explanation}


async def _run_one(lm: inference.LoadedModel, features: dict, *, require_all: bool) -> dict:
    try:
        return await run_in_threadpool(_predict_one, lm, features, require_all=require_all)
    except inference.InputError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/realtime", summary="Make a real-time prediction", description="Run inference on a deployed model with feature values. Returns prediction, confidence, and optional SHAP explanation.")
async def realtime_prediction(
    body: RealtimePredictionRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    user: User = Depends(get_current_user),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> PredictionResponse:
    model = await db.get(Model, body.model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    if not model.is_deployed:
        raise HTTPException(status_code=400, detail="Model is not deployed")
    if model.status != JobStatus.COMPLETED:
        raise HTTPException(status_code=400, detail="Model training not completed")
    if not model.model_s3_key:
        raise HTTPException(status_code=400, detail="Model artifact not found")

    lm = await _load_for_inference(model)
    out = await _run_one(lm, body.features, require_all=True)
    output_data = out["output_data"]
    shap_explanation = out["shap_explanation"]

    pred_record = Prediction(
        model_id=model.id,
        workspace_id=workspace.id,
        creator_id=user.id,
        input_data=body.features,
        output_data=output_data,
        confidence=out["confidence"],
    )
    db.add(pred_record)
    await db.commit()
    await db.refresh(pred_record)

    return PredictionResponse(
        id=pred_record.id,
        input_data=pred_record.input_data,
        output_data=pred_record.output_data,
        confidence=pred_record.confidence,
        shap_explanation=shap_explanation,
        created_at=pred_record.created_at.isoformat(),
    )


@router.post("/batch", summary="Run batch predictions", description="Upload one or more CSV/Parquet/Excel/JSON files for bulk inference. Multiple files are concatenated into a single batch. Processing happens asynchronously via Celery.")
async def batch_prediction(
    workspace: Workspace = Depends(resolve_workspace),
    files: list[UploadFile] | None = File(None),
    upload_keys: list[str] | None = Form(None, description="Instead of files: keys from datasets/upload-url"),
    model_id: uuid.UUID = Form(...),
    name: str | None = Form(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("upload_data")),
) -> PredictionBatchResponse:
    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    if model.status != JobStatus.COMPLETED:
        raise HTTPException(status_code=400, detail="Model training not completed")
    if not model.model_s3_key:
        raise HTTPException(status_code=400, detail="Model artifact not found")

    incoming = []  # (filename, bytes)
    for key in upload_keys or []:
        incoming.append((uploads.filename_of(key), await uploads.read(workspace.id, key)))
    for f in files or []:
        incoming.append((f.filename, await f.read()))
    if not incoming:
        raise HTTPException(status_code=422, detail="Send at least one file.")

    frames = []
    first_fmt = None
    for filename, content in incoming:
        fmt = filename.rsplit(".", 1)[-1].lower() if filename else "csv"
        if first_fmt is None:
            first_fmt = fmt
        if fmt == "csv":
            frames.append(pd.read_csv(BytesIO(content)))
        elif fmt == "parquet":
            frames.append(pd.read_parquet(BytesIO(content)))
        elif fmt in ("xlsx", "xls"):
            frames.append(pd.read_excel(BytesIO(content)))
        elif fmt == "json":
            frames.append(pd.read_json(BytesIO(content)))
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported format: {fmt}")

    combined = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()
    out_bytes = combined.to_csv(index=False).encode()

    storage = StorageService()
    batch_name = name or (f"Batch - {incoming[0][0]}" if incoming else "Batch Prediction")
    s3_key = storage.generate_key(workspace.id, "predictions", f"{batch_name}.csv")
    await storage.upload(s3_key, out_bytes)
    for key in upload_keys or []:
        await storage.delete(key)

    batch = PredictionBatch(
        workspace_id=workspace.id,
        model_id=model_id,
        creator_id=user.id,
        name=batch_name,
        input_s3_key=s3_key,
        input_file_format=first_fmt or "csv",
        status=JobStatus.PENDING,
    )
    db.add(batch)
    await db.commit()
    await db.refresh(batch)

    from app.tasks.prediction import run_batch_prediction
    await enqueue(run_batch_prediction, str(batch.id))

    return PredictionBatchResponse(
        id=batch.id,
        workspace_id=batch.workspace_id,
        model_id=batch.model_id,
        creator_id=batch.creator_id,
        name=batch.name,
        row_count=batch.row_count,
        status=batch.status,
        error_message=batch.error_message,
        created_at=batch.created_at,
        updated_at=batch.updated_at,
    )


@router.get("/batches")
async def list_prediction_batches(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
    pagination: dict = Depends(pagination_params),
) -> dict:
    total = await db.scalar(
        select(func.count()).select_from(PredictionBatch).where(
            PredictionBatch.workspace_id == workspace.id
        )
    ) or 0

    result = await db.execute(
        select(PredictionBatch)
        .where(PredictionBatch.workspace_id == workspace.id)
        .order_by(PredictionBatch.created_at.desc())
        .offset(pagination["offset"])
        .limit(pagination["limit"])
    )
    batches = result.scalars().all()

    return {
        "data": [
            PredictionBatchResponse(
                id=b.id, workspace_id=b.workspace_id, model_id=b.model_id,
                creator_id=b.creator_id, name=b.name, row_count=b.row_count,
                status=b.status, error_message=b.error_message,
                created_at=b.created_at, updated_at=b.updated_at,
            )
            for b in batches
        ],
        "meta": {"total": total, "offset": pagination["offset"], "limit": pagination["limit"]},
    }


@router.get("/batches/{batch_id}")
async def get_prediction_batch(
    batch_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> PredictionBatchDetailResponse:
    batch = await db.get(PredictionBatch, batch_id)
    if not batch or batch.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Prediction batch not found")

    result = await db.execute(
        select(Prediction).where(Prediction.batch_id == batch_id)
    )
    predictions = result.scalars().all()

    return PredictionBatchDetailResponse(
        id=batch.id, workspace_id=batch.workspace_id, model_id=batch.model_id,
        creator_id=batch.creator_id, name=batch.name, row_count=batch.row_count,
        status=batch.status, error_message=batch.error_message,
        output_s3_key=batch.output_s3_key,
        predictions=[
            PredictionResponse(
                id=p.id, input_data=p.input_data, output_data=p.output_data,
                confidence=p.confidence, shap_explanation=p.shap_explanation,
                created_at=p.created_at.isoformat(),
            )
            for p in predictions
        ],
        created_at=batch.created_at, updated_at=batch.updated_at,
    )


class WhatIfRequest(BaseModel):
    model_id: uuid.UUID
    features: dict


@router.post("/whatif", summary="What-If simulation", description="Run prediction on any completed model without requiring deployment. Returns prediction, confidence, and SHAP explanation.")
async def whatif_prediction(
    body: WhatIfRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    user: User = Depends(get_current_user),
    membership: Membership = Depends(RBACRequire("view_predictions")),
):
    model = await db.get(Model, body.model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    if model.status != JobStatus.COMPLETED:
        raise HTTPException(status_code=400, detail="Model training not completed")
    if not model.model_s3_key:
        raise HTTPException(status_code=400, detail="Model artifact not found")

    lm = await _load_for_inference(model)
    # Missing inputs are filled by the pipeline's imputers, as in training.
    out = await _run_one(lm, body.features, require_all=False)
    output_data = out["output_data"]
    return {
        "prediction": output_data["prediction"],
        "label": output_data.get("label", None if output_data["prediction"] is None else str(output_data["prediction"])),
        "probabilities": output_data.get("probabilities"),
        "interval": output_data.get("interval"),
        "confidence": out["confidence"],
        "shap_explanation": out["shap_explanation"],
    }
