from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RBACRequire, get_current_user, pagination_params, resolve_workspace
from app.core.config import settings
from app.db.session import get_db as get_db_session
from app.models.membership import Membership
from app.models.model import Model
from app.models.pipeline_schedule import PipelineSchedule
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.pipeline_schedule import ScheduleConfig, ScheduleResponse
from app.services.pipeline_scheduler import compute_next_run

router = APIRouter()

SCHEDULES_OFF = ("Scheduled pipelines are turned off on this test deployment: nothing runs while nobody uses "
                 "it. Retrain, predict or check drift from the model page instead.")


def _schedules_available() -> None:
    if settings.hosted:
        raise HTTPException(status_code=409, detail=SCHEDULES_OFF)


@router.get("")
async def list_schedules(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
    pagination: dict = Depends(pagination_params),
) -> dict:
    limit = pagination.get("limit", 50)
    offset = pagination.get("offset", 0)

    result = await db.execute(
        select(PipelineSchedule)
        .where(PipelineSchedule.workspace_id == workspace.id)
        .order_by(PipelineSchedule.created_at.desc())
        .offset(offset)
        .limit(limit)
    )
    schedules = result.scalars().all()

    total = await db.scalar(
        select(PipelineSchedule).where(PipelineSchedule.workspace_id == workspace.id).__class__,
    ) or 0
    # Count properly
    count_result = await db.execute(
        select(PipelineSchedule.id).where(PipelineSchedule.workspace_id == workspace.id)
    )
    total = len(count_result.scalars().all())

    return {
        "data": [
            ScheduleResponse(
                id=s.id, workspace_id=s.workspace_id, model_id=s.model_id,
                name=s.name, schedule_type=s.schedule_type,
                cron_expression=s.cron_expression, config=s.config,
                is_active=s.is_active, last_run_at=s.last_run_at,
                next_run_at=s.next_run_at, error_message=s.error_message,
                created_at=s.created_at, updated_at=s.updated_at,
            )
            for s in schedules
        ],
        "meta": {"total": total, "offset": offset, "limit": limit},
    }


@router.post("", status_code=201)
async def create_schedule(
    body: ScheduleConfig,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> ScheduleResponse:
    _schedules_available()
    model = await db.get(Model, body.model_id)
    if not model or model.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Model not found")
    _validate(body)

    next_run = compute_next_run(body.cron_expression)

    schedule = PipelineSchedule(
        workspace_id=workspace.id,
        model_id=body.model_id,
        created_by=user.id,
        name=body.name,
        schedule_type=body.schedule_type,
        cron_expression=body.cron_expression,
        config=body.config,
        is_active=body.is_active,
        next_run_at=next_run,
    )
    db.add(schedule)
    await db.commit()
    await db.refresh(schedule)

    return ScheduleResponse(
        id=schedule.id, workspace_id=schedule.workspace_id,
        model_id=schedule.model_id, name=schedule.name,
        schedule_type=schedule.schedule_type,
        cron_expression=schedule.cron_expression, config=schedule.config,
        is_active=schedule.is_active, last_run_at=schedule.last_run_at,
        next_run_at=schedule.next_run_at, error_message=schedule.error_message,
        created_at=schedule.created_at, updated_at=schedule.updated_at,
    )


@router.patch("/{schedule_id}")
async def update_schedule(
    schedule_id: uuid.UUID,
    body: ScheduleConfig,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> ScheduleResponse:
    _schedules_available()
    schedule = await db.get(PipelineSchedule, schedule_id)
    if not schedule or schedule.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Schedule not found")
    body.schedule_type = schedule.schedule_type
    _validate(body)

    schedule.name = body.name
    schedule.cron_expression = body.cron_expression
    schedule.config = body.config
    schedule.is_active = body.is_active
    schedule.next_run_at = compute_next_run(body.cron_expression) if body.is_active else None
    await db.commit()
    await db.refresh(schedule)

    return ScheduleResponse(
        id=schedule.id, workspace_id=schedule.workspace_id,
        model_id=schedule.model_id, name=schedule.name,
        schedule_type=schedule.schedule_type,
        cron_expression=schedule.cron_expression, config=schedule.config,
        is_active=schedule.is_active, last_run_at=schedule.last_run_at,
        next_run_at=schedule.next_run_at, error_message=schedule.error_message,
        created_at=schedule.created_at, updated_at=schedule.updated_at,
    )


@router.delete("/{schedule_id}", status_code=204)
async def delete_schedule(
    schedule_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
):
    schedule = await db.get(PipelineSchedule, schedule_id)
    if not schedule or schedule.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Schedule not found")
    await db.delete(schedule)
    await db.commit()


def _validate(body: ScheduleConfig) -> None:
    """A schedule that could never run is refused now rather than failing at every tick."""
    from app.models.pipeline_schedule import ScheduleType

    if compute_next_run(body.cron_expression) is None:
        raise HTTPException(status_code=422, detail=f"'{body.cron_expression}' is not a valid cron expression.")
    config = body.config or {}
    if body.schedule_type == ScheduleType.PREDICTION and not config.get("dataset_id"):
        raise HTTPException(status_code=422, detail="A prediction schedule needs config.dataset_id (the file to score).")
    for key in ("dataset_id", "labelled_dataset_id"):
        if config.get(key):
            try:
                uuid.UUID(str(config[key]))
            except ValueError:
                raise HTTPException(status_code=422, detail=f"config.{key} is not a dataset id.")
    if body.schedule_type == ScheduleType.DRIFT and config.get("days") is not None:
        if not isinstance(config["days"], int) or not 1 <= config["days"] <= 365:
            raise HTTPException(status_code=422, detail="config.days must be a whole number from 1 to 365.")
