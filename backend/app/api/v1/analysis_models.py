"""Saved segmentations and unusual-row detectors: fit on a dataset, then score new rows or files."""
from __future__ import annotations

import io
import uuid

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RBACRequire, get_current_user, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.analysis_model import AnalysisModel
from app.models.membership import Membership
from app.models.user import User
from app.models.workspace import Workspace
from app.services import segments as S
from app.services.storage import StorageService

router = APIRouter()
MAX_ROWS = 1000


class CreateBody(BaseModel):
    dataset_id: uuid.UUID
    name: str = Field(..., min_length=1, max_length=256)
    kind: str = Field(..., pattern="^(segments|anomalies)$")
    method: str = "kmeans"
    k: int | None = Field(None, ge=2, le=8)
    share: float | None = Field(None, ge=0.001, le=0.2)


class ScoreBody(BaseModel):
    rows: list[dict] = Field(..., min_length=1, max_length=MAX_ROWS)


class ScoreFileBody(BaseModel):
    dataset_id: uuid.UUID


def _out(m: AnalysisModel, full: bool = False) -> dict:
    out = {"id": str(m.id), "name": m.name, "kind": m.kind, "params": m.params, "columns": m.columns,
           "dataset_id": str(m.dataset_id) if m.dataset_id else None,
           "created_at": m.created_at.isoformat() if m.created_at else None,
           "summary": _summary(m)}
    if full:
        out["report"] = m.report
    return out


def _summary(m: AnalysisModel) -> str:
    r = m.report or {}
    if m.kind == "segments":
        return f"{r.get('k')} segments ({r.get('method', 'kmeans')}, {r.get('structure', '?')} structure)"
    return f"{r.get('flagged_pct', 0)}% of rows flagged ({r.get('rule', '')})"


async def _get(db, workspace, model_id) -> AnalysisModel:
    m = await db.get(AnalysisModel, model_id)
    if not m or m.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Saved analysis not found")
    return m


async def _load(m: AnalysisModel):
    import cloudpickle

    return cloudpickle.loads(await StorageService().download(m.artifact_key))


@router.post("", status_code=201, summary="Fit segments or an unusual-row detector and save it")
async def create(
    body: CreateBody,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> dict:
    import cloudpickle

    from app.api.v1.datasets import _dataset_frame

    _, df = await _dataset_frame(body.dataset_id, workspace, db)
    try:
        if body.kind == "segments":
            report, _, model = await run_in_threadpool(S.fit_segments, df, body.k, body.method)
            params = {"method": body.method, "k": body.k}
        else:
            report, _, _, model = await run_in_threadpool(S.fit_anomalies, df, body.share)
            params = {"share": body.share}
    except S.SegmentError as e:
        raise HTTPException(status_code=422, detail=str(e))
    storage = StorageService()
    key = storage.generate_key(workspace.id, "analysis-models", f"{uuid.uuid4()}.pkl")
    await storage.upload(key, cloudpickle.dumps(model), content_type="application/octet-stream")
    record = AnalysisModel(workspace_id=workspace.id, dataset_id=body.dataset_id, creator_id=user.id,
                           name=body.name, kind=body.kind, params=params, columns=model.columns,
                           report=report, artifact_key=key)
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return _out(record, full=True)


@router.get("", summary="Saved segmentations and unusual-row detectors")
async def list_models(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    rows = (await db.execute(select(AnalysisModel).where(AnalysisModel.workspace_id == workspace.id)
                             .order_by(AnalysisModel.created_at.desc()))).scalars().all()
    return {"data": [_out(m) for m in rows], "meta": {"total": len(rows), "offset": 0, "limit": len(rows)}}


@router.get("/{model_id}", summary="A saved analysis with its report")
async def get_model(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    return _out(await _get(db, workspace, model_id), full=True)


def _score(model, df) -> dict:
    if isinstance(model, S.SegmentModel):
        labels = model.predict(df)
        membership = model.membership(df)
        return {"segment": labels.tolist(),
                **({"membership": np.round(membership, 4).tolist()} if membership is not None else {})}
    scores, flagged = model.score(df)
    return {"anomaly_score": np.round(scores, 6).tolist(), "is_anomaly": flagged.tolist()}


@router.post("/{model_id}/score", summary="Score rows sent as JSON")
async def score_rows(
    model_id: uuid.UUID,
    body: ScoreBody,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    import pandas as pd

    m = await _get(db, workspace, model_id)
    model = await _load(m)
    try:
        return await run_in_threadpool(_score, model, pd.DataFrame(body.rows))
    except S.SegmentError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.post("/{model_id}/score-file", summary="Score a dataset; returns it as CSV with the new columns")
async def score_file(
    model_id: uuid.UUID,
    body: ScoreFileBody,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
):
    from app.api.v1.datasets import _csv_response, _dataset_frame

    m = await _get(db, workspace, model_id)
    dataset, df = await _dataset_frame(body.dataset_id, workspace, db)
    model = await _load(m)
    try:
        cols = await run_in_threadpool(_score, model, df)
    except S.SegmentError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return _csv_response(df.assign(**cols), f"{dataset.name or 'dataset'}_{m.kind}.csv")


@router.delete("/{model_id}", status_code=204, summary="Delete a saved analysis")
async def delete_model(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("delete_data")),
):
    m = await _get(db, workspace, model_id)
    try:
        await StorageService().delete(m.artifact_key)
    except Exception:
        pass
    await db.delete(m)
    await db.commit()
