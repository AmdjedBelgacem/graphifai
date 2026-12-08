"""Monitoring and deployment of a model: drift, performance on new labelled rows, the request
schema for serving, and rolling back to the previous version."""
from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RBACRequire, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.dataset import JobStatus
from app.models.membership import Membership
from app.models.model import Model
from app.models.monitoring import MonitoringReport
from app.models.pipeline_schedule import PipelineSchedule
from app.models.prediction import Prediction
from app.models.workspace import Workspace
from app.services import inference, monitoring_jobs
from app.services.monitoring_jobs import MonitoringError

logger = logging.getLogger(__name__)

router = APIRouter()


class DriftRequest(BaseModel):
    days: int = Field(7, ge=1, le=365)
    dataset_id: uuid.UUID | None = None


class PerformanceRequest(BaseModel):
    dataset_id: uuid.UUID


async def _model(db, workspace, model_id, *, completed: bool = True) -> Model:
    model = await db.get(Model, model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    if completed and (model.status != JobStatus.COMPLETED or not model.model_s3_key):
        raise HTTPException(status_code=400, detail="Model training not completed")
    return model


def _report(r: MonitoringReport) -> dict:
    return {
        "id": str(r.id), "kind": r.kind, "status": r.status, "source": r.source,
        "window_start": r.window_start.isoformat() if r.window_start else None,
        "window_end": r.window_end.isoformat() if r.window_end else None,
        "created_at": r.created_at.isoformat() if r.created_at else None, "report": r.report,
    }


@router.get("/{model_id}/monitoring", summary="Traffic, latest drift and performance checks, schedules")
async def monitoring_overview(
    model_id: uuid.UUID,
    days: int = Query(30, ge=1, le=365),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    model = await _model(db, workspace, model_id, completed=False)
    since = datetime.now(timezone.utc) - timedelta(days=days)
    day = func.date_trunc("day", Prediction.created_at)
    rows = (await db.execute(
        select(day, func.count(), func.count(Prediction.batch_id))
        .where(Prediction.model_id == model.id, Prediction.created_at >= since)
        .group_by(day).order_by(day)
    )).all()
    traffic = [{"date": d.date().isoformat(), "predictions": int(n), "batch": int(b), "single": int(n - b)}
               for d, n, b in rows]

    latest = {}
    for kind in ("drift", "performance"):
        r = await db.scalar(select(MonitoringReport).where(
            MonitoringReport.model_id == model.id, MonitoringReport.kind == kind,
        ).order_by(MonitoringReport.created_at.desc()).limit(1))
        latest[kind] = _report(r) if r else None
    schedules = (await db.execute(select(PipelineSchedule).where(PipelineSchedule.model_id == model.id))).scalars().all()
    versions = (await db.execute(select(Model).where(
        Model.workspace_id == workspace.id, Model.name == model.name,
    ).order_by(Model.version.desc()))).scalars().all()
    deployed = next((v for v in versions if v.is_deployed), None)
    return {
        "model_id": str(model.id), "days": days, "traffic": traffic,
        "total_predictions": sum(t["predictions"] for t in traffic),
        "latest_drift": latest["drift"], "latest_performance": latest["performance"],
        "deployed_version": deployed.version if deployed else None,
        "versions": [{"id": str(v.id), "version": v.version, "status": v.status.value, "is_deployed": v.is_deployed,
                      "metrics": {k: x for k, x in (v.metrics or {}).items() if isinstance(x, (int, float))},
                      "created_at": v.created_at.isoformat() if v.created_at else None} for v in versions],
        "schedules": [{"id": str(s.id), "name": s.name, "schedule_type": s.schedule_type.value,
                       "cron_expression": s.cron_expression, "is_active": s.is_active,
                       "last_run_at": s.last_run_at.isoformat() if s.last_run_at else None,
                       "next_run_at": s.next_run_at.isoformat() if s.next_run_at else None,
                       "error_message": s.error_message} for s in schedules],
    }


@router.post("/{model_id}/monitoring/drift", summary="Check the model's inputs and outputs for drift",
             description="Compares the last `days` of logged predictions (or a dataset) with the training rows.")
async def check_drift(
    model_id: uuid.UUID,
    body: DriftRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    model = await _model(db, workspace, model_id)
    try:
        return await monitoring_jobs.run_drift(db, model, days=body.days, dataset_id=body.dataset_id)
    except MonitoringError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.post("/{model_id}/monitoring/performance", summary="Score the model on new labelled rows")
async def check_performance(
    model_id: uuid.UUID,
    body: PerformanceRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    model = await _model(db, workspace, model_id)
    try:
        return await monitoring_jobs.run_performance(db, model, body.dataset_id)
    except MonitoringError as e:
        raise HTTPException(status_code=422, detail=str(e))


@router.get("/{model_id}/monitoring/reports", summary="Saved drift and performance checks")
async def list_reports(
    model_id: uuid.UUID,
    kind: str | None = Query(None, pattern="^(drift|performance)$"),
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    model = await _model(db, workspace, model_id, completed=False)
    where = [MonitoringReport.model_id == model.id]
    if kind:
        where.append(MonitoringReport.kind == kind)
    total = await db.scalar(select(func.count()).select_from(MonitoringReport).where(*where)) or 0
    rows = (await db.execute(select(MonitoringReport).where(*where)
                             .order_by(MonitoringReport.created_at.desc()).offset(offset).limit(limit))).scalars().all()
    return {"data": [_report(r) for r in rows], "meta": {"total": int(total), "offset": offset, "limit": limit}}


@router.get("/{model_id}/schema", summary="The request a prediction needs, with an example",
            description="Each input column with its kind, the values or range seen in training, and ready-to-send "
                        "example requests for the realtime and the API-key serving endpoints.")
async def model_schema(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    from app.services.shap_explainer import ensure_background

    model = await _model(db, workspace, model_id)
    try:
        lm = await ensure_background(model, await inference.load_model(model))
    except inference.ModelArtifactError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:  # storage unreachable or the file is missing
        logger.warning("Schema: model %s could not be loaded", model.id, exc_info=True)
        raise HTTPException(status_code=503, detail="The model file could not be loaded from storage.") from e
    return schema_for(model, lm)


def schema_for(model: Model, lm: inference.LoadedModel) -> dict:
    bg = lm.background if isinstance(lm.background, pd.DataFrame) else pd.DataFrame(columns=lm.features)
    forecast = lm.artifacts.get("forecast")
    fields = []
    example: dict = {}
    columns = list(getattr(forecast, "input_columns", [forecast.date_column])) if forecast is not None else lm.features
    panel_known = list(getattr(forecast, "known", []) or [])
    series_col = getattr(forecast, "series_column", None)
    for col in columns:
        s = bg[col] if col in bg.columns else pd.Series(dtype=object)
        values = s.dropna()
        entry: dict = {"name": col, "required": True}
        if forecast is not None and col == forecast.date_column:
            entry.update(kind="date", description="The date to forecast (up to the horizon past the data).")
            example[col] = _next_date(forecast)
        elif forecast is not None and col == series_col:
            names = list(forecast.specs)
            entry.update(kind="category", values=names[:20], more_values=len(names) > 20,
                         description="Which series to forecast.")
            example[col] = names[0]
        elif forecast is not None and col in panel_known:
            nums = pd.to_numeric(forecast.history[col], errors="coerce").dropna()
            entry.update(kind="number", min=_num(nums.min()), max=_num(nums.max()), median=_num(nums.median()),
                         required=False,
                         description="Known ahead: required for dates past the data, looked up inside it.")
            example[col] = _num(nums.iloc[-1]) if len(nums) else 0
        elif col in lm.bool_categoricals:
            entry.update(kind="boolean", values=[True, False])
            example[col] = bool(values.iloc[0]) if len(values) else True
        elif col in lm.numeric_features and col not in lm.categorical_features:
            nums = pd.to_numeric(values, errors="coerce").dropna()
            entry.update(kind="number", min=_num(nums.min()), max=_num(nums.max()), median=_num(nums.median()))
            example[col] = _num(nums.median()) if len(nums) else 0
        else:
            top = values.astype(str).value_counts()
            entry.update(kind="category" if col in lm.categorical_features else "text",
                         values=[str(v) for v in top.index[:20]], more_values=bool(len(top) > 20))
            example[col] = str(top.index[0]) if len(top) else ""
        fields.append(entry)
    out: dict = {
        "model_id": str(model.id), "name": model.name, "version": model.version, "task": model.task.value,
        "target": model.target_column, "inputs": fields,
        "output": ({"prediction": "class label", "probabilities": lm.class_labels,
                    "threshold": lm.threshold} if lm.is_classification
                   else {"prediction": "number", "interval": "90% range {lower, upper, level}"}),
        "example_features": example,
        "requests": {
            "realtime": {"method": "POST", "path": f"/api/v1/workspaces/{{workspace_slug}}/predictions/realtime",
                         "body": {"model_id": str(model.id), "features": example}},
            "serve": {"method": "POST", "path": f"/api/v1/models/{model.id}/serve",
                      "headers": {"Authorization": "Bearer <API key>"},
                      "body": {"features": example, "return_shap": False}},
        },
        "environment_warnings": lm.environment_warnings,
    }
    import json

    out["curl"] = (f"curl -X POST \"$GRAPHIFAI_URL/api/v1/models/{model.id}/serve\" \\\n"
                   f"  -H \"Authorization: Bearer $GRAPHIFAI_API_KEY\" -H \"Content-Type: application/json\" \\\n"
                   f"  -d '{json.dumps({'features': example})}'")
    return out


def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return round(f, 6) if np.isfinite(f) else None


def _next_date(spec) -> str:
    try:
        if hasattr(spec, "specs"):
            spec = next(iter(spec.specs.values()))
        last = pd.to_datetime(spec.history[spec.date_column]).max()
        step = pd.tseries.frequencies.to_offset(spec.freq) if spec.freq else pd.Timedelta(seconds=spec.step_seconds)
        return (last + step).date().isoformat()
    except Exception:
        return datetime.now(timezone.utc).date().isoformat()


@router.post("/{model_id}/rollback", summary="Deploy the version before the deployed one")
async def rollback(
    model_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("deploy_models")),
) -> dict:
    model = await _model(db, workspace, model_id, completed=False)
    versions = (await db.execute(select(Model).where(
        Model.workspace_id == workspace.id, Model.name == model.name,
    ).order_by(Model.version.desc()))).scalars().all()
    current = next((v for v in versions if v.is_deployed), None)
    if current is None:
        raise HTTPException(status_code=400, detail=f"No version of '{model.name}' is deployed.")
    previous = next((v for v in versions if v.version < current.version
                     and v.status == JobStatus.COMPLETED and v.model_s3_key), None)
    if previous is None:
        raise HTTPException(status_code=400, detail=f"Version {current.version} is the oldest usable version.")
    current.is_deployed = False
    previous.is_deployed = True
    await db.commit()
    return {"message": f"Rolled back {model.name} from v{current.version} to v{previous.version}",
            "deployed_id": str(previous.id), "deployed_version": previous.version,
            "previous_id": str(current.id), "previous_version": current.version}
