from __future__ import annotations

import uuid

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RBACRequire, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.membership import Membership
from app.models.model import Model
from app.models.workspace import Workspace
from app.services import inference
from app.services.shap_explainer import (
    compute_dependence,
    compute_global,
    compute_summary,
    compute_waterfall,
    load_dataset_sample,
    load_model_artifacts,
)

router = APIRouter()


async def _load(model_id: uuid.UUID, workspace: Workspace, db: AsyncSession):
    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    if not model.model_s3_key:
        raise HTTPException(status_code=400, detail="Model artifacts not available. Retrain the model.")
    try:
        lm = await load_model_artifacts(model)
    except inference.ModelArtifactError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Model artifacts not found in storage. Retrain the model to regenerate them.",
        )
    return model, lm


async def _rows(model: Model, lm: inference.LoadedModel, n: int):
    """Rows to explain, plus reference data for models saved without any."""
    try:
        rows = await load_dataset_sample(model, n_samples=n, features=lm.features)
    except Exception:
        raise HTTPException(status_code=400, detail="Training dataset is not available to explain this model.")
    if rows.empty:
        raise HTTPException(status_code=400, detail="Training dataset has no rows to explain.")
    background = None if lm.background is not None else await load_dataset_sample(model, n_samples=100, features=lm.features)
    return rows, background


def _explain_errors(exc: Exception):
    if isinstance(exc, (inference.InputError, inference.ModelArtifactError)):
        raise HTTPException(status_code=400, detail=str(exc))
    raise HTTPException(status_code=500, detail=f"SHAP computation failed: {exc}")


@router.get("/{model_id}/shap/global")
async def shap_global(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
):
    model = await db.get(Model, model_id)
    # Only results from the current explainer (they carry ``output_space``)
    # are reused; older ones could be labelled with encoded column names.
    cached = model.shap_values if model and model.workspace_id == workspace.id else None
    if cached and cached.get("global") and "output_space" in cached:
        return cached

    model, lm = await _load(model_id, workspace, db)
    rows, background = await _rows(model, lm, 50)
    try:
        result = await run_in_threadpool(compute_global, lm, rows, background)
    except Exception as e:
        _explain_errors(e)
    model.shap_values = result
    await db.commit()
    return result


class WaterfallRequest(BaseModel):
    sample_index: int = Field(default=0, ge=0, le=10_000)
    feature_index: int | None = None
    # Explain this input row (e.g. a batch prediction's input) instead of
    # row ``sample_index`` of the training dataset.
    features: dict | None = None


class SummaryRequest(BaseModel):
    n_samples: int = Field(default=50, ge=10, le=500)
    class_label: str | None = None


class DependenceRequest(BaseModel):
    feature_x: str
    feature_interaction: str | None = None
    n_samples: int = Field(default=100, ge=10, le=500)
    class_label: str | None = None


@router.post("/{model_id}/shap/waterfall")
async def shap_waterfall(
    model_id: uuid.UUID,
    body: WaterfallRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
):
    model, lm = await _load(model_id, workspace, db)
    if body.features is not None:
        row = pd.DataFrame([body.features])
        background = None
        if lm.background is None:
            _, background = await _rows(model, lm, 1)
    else:
        rows, background = await _rows(model, lm, body.sample_index + 1)
        if body.sample_index >= len(rows):
            raise HTTPException(status_code=400, detail=f"sample_index must be below {len(rows)}")
        row = rows.iloc[[body.sample_index]]
    try:
        return await run_in_threadpool(compute_waterfall, lm, row, background)
    except Exception as e:
        _explain_errors(e)


@router.post("/{model_id}/shap/summary")
async def shap_summary(
    model_id: uuid.UUID,
    body: SummaryRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
):
    model, lm = await _load(model_id, workspace, db)
    rows, background = await _rows(model, lm, body.n_samples)
    try:
        return await run_in_threadpool(compute_summary, lm, rows, background, body.class_label)
    except Exception as e:
        _explain_errors(e)


@router.post("/{model_id}/shap/dependence")
async def shap_dependence(
    model_id: uuid.UUID,
    body: DependenceRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
):
    model, lm = await _load(model_id, workspace, db)
    rows, background = await _rows(model, lm, body.n_samples)
    try:
        return await run_in_threadpool(
            compute_dependence, lm, rows, body.feature_x, body.feature_interaction, background, body.class_label
        )
    except Exception as e:
        _explain_errors(e)
