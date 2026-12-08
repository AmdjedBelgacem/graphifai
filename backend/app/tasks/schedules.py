"""Run the pipeline schedules that are due (Celery Beat calls ``run_due_schedules`` every minute).

A schedule is claimed by moving its ``next_run_at`` to the next occurrence with a conditional
UPDATE, so two beat ticks or two workers never run the same occurrence twice, and a worker lost
mid-run (see the SIGSEGV note in celery_app.py) only costs that one run. What each type does:

* ``training``: a new version of the model, same settings, on ``config.dataset_id`` (default: the
  model's training dataset). ``config.auto_deploy`` deploys it when it scores at least as well
  as the deployed version (see ``training._auto_deploy``).
* ``prediction``: a batch prediction of ``config.dataset_id`` with the deployed version.
* ``drift``: a drift check of the last ``config.days`` (default 7) of logged predictions, or of
  ``config.dataset_id``; plus a performance check when ``config.labelled_dataset_id`` is given.
  A warning or alert is sent to the schedule's creator as a notification.

Every run records ``last_run_at`` and ``error_message`` (empty when it worked).
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone

from sqlalchemy import func, select, update

from app.services.jobs import enqueue
from app.db.session import create_async_session
from app.models.dataset import Dataset, JobStatus
from app.models.model import Model
from app.models.pipeline_schedule import PipelineSchedule, ScheduleType
from app.services.pipeline_scheduler import compute_next_run
from app.tasks.celery_app import celery_app

logger = logging.getLogger(__name__)


@celery_app.task(name="run_due_schedules")
def run_due_schedules() -> list[dict]:
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        return loop.run_until_complete(run_due())
    finally:
        loop.close()


async def run_due(now: datetime | None = None, session_factory=None) -> list[dict]:
    now = now or datetime.now(timezone.utc)
    factory = session_factory or create_async_session()
    results = []
    async with factory() as db:
        due = (await db.execute(
            select(PipelineSchedule.id, PipelineSchedule.next_run_at, PipelineSchedule.cron_expression)
            .where(PipelineSchedule.is_active.is_(True), PipelineSchedule.next_run_at <= now)
            .order_by(PipelineSchedule.next_run_at)
        )).all()
        for schedule_id, planned, cron in due:
            # Claim the run by moving next_run_at to the next occurrence: a second tick sees it
            # is no longer due, and a worker that dies mid-run costs this run only.
            following = compute_next_run(cron, base=now)
            claimed = await db.execute(
                update(PipelineSchedule)
                .where(PipelineSchedule.id == schedule_id, PipelineSchedule.next_run_at == planned)
                .values(next_run_at=following)
            )
            await db.commit()
            if claimed.rowcount != 1:
                continue  # another tick took it
            schedule = await db.get(PipelineSchedule, schedule_id)
            await db.refresh(schedule)
            error = None
            outcome: dict = {}
            try:
                outcome = await run_schedule(db, schedule)
            except Exception as e:  # noqa: BLE001 - recorded on the schedule, the others still run
                logger.warning("Schedule %s failed", schedule_id, exc_info=True)
                await db.rollback()
                error = str(e)[:2000] or e.__class__.__name__
            schedule = await db.get(PipelineSchedule, schedule_id)
            schedule.last_run_at = now
            schedule.error_message = error
            await db.commit()
            results.append({"schedule_id": str(schedule_id), "type": schedule.schedule_type.value,
                            "error": error, **outcome})
    return results


async def _deployed_version(db, model: Model) -> Model:
    deployed = await db.scalar(select(Model).where(
        Model.workspace_id == model.workspace_id, Model.name == model.name, Model.is_deployed.is_(True),
    ).limit(1))
    return deployed or model


async def _dataset(db, model: Model, dataset_id) -> Dataset:
    dataset = await db.get(Dataset, uuid.UUID(str(dataset_id)))
    if dataset is None or dataset.workspace_id != model.workspace_id:
        raise ValueError(f"Dataset {dataset_id} not found in this workspace")
    return dataset


async def run_schedule(db, schedule: PipelineSchedule) -> dict:
    model = await db.get(Model, schedule.model_id)
    if model is None:
        raise ValueError("The schedule's model no longer exists")
    config = schedule.config or {}
    if schedule.schedule_type == ScheduleType.TRAINING:
        return await _retrain(db, schedule, model, config)
    if schedule.schedule_type == ScheduleType.PREDICTION:
        return await _predict(db, schedule, model, config)
    if schedule.schedule_type == ScheduleType.DRIFT:
        return await _drift(db, schedule, model, config)
    raise ValueError(f"Unknown schedule type {schedule.schedule_type}")


async def _retrain(db, schedule, model: Model, config: dict) -> dict:
    from app.tasks.training import train_model

    dataset = await _dataset(db, model, config.get("dataset_id") or model.training_dataset_id)
    version = await db.scalar(select(func.count()).select_from(Model).where(
        Model.workspace_id == model.workspace_id, Model.name == model.name)) or 0
    hyperparameters = {k: v for k, v in (model.hyperparameters or {}).items()
                       if k not in ("auto_deploy", "scheduled_by")}
    hyperparameters["scheduled_by"] = str(schedule.id)
    if config.get("auto_deploy"):
        hyperparameters["auto_deploy"] = True
    new = Model(
        workspace_id=model.workspace_id, creator_id=schedule.created_by, training_dataset_id=dataset.id,
        name=model.name, version=version + 1, task=model.task, target_column=model.target_column,
        feature_columns=model.feature_columns, algorithm=model.algorithm, framework=model.framework,
        hyperparameters=hyperparameters, status=JobStatus.PENDING, parent_model_id=model.id,
        date_column=model.date_column, forecast_horizon=model.forecast_horizon,
    )
    db.add(new)
    await db.commit()
    await db.refresh(new)
    await enqueue(train_model, str(new.id))
    return {"model_id": str(new.id), "version": new.version}


async def _predict(db, schedule, model: Model, config: dict) -> dict:
    from app.models.prediction import PredictionBatch
    from app.tasks.prediction import run_batch_prediction

    if not config.get("dataset_id"):
        raise ValueError("A prediction schedule needs config.dataset_id (the file to score)")
    target = await _deployed_version(db, model)
    dataset = await _dataset(db, target, config["dataset_id"])
    batch = PredictionBatch(
        workspace_id=target.workspace_id, model_id=target.id, creator_id=schedule.created_by,
        name=f"{schedule.name} ({datetime.now(timezone.utc):%Y-%m-%d %H:%M})",
        input_s3_key=dataset.s3_key, input_file_format=dataset.file_format, status=JobStatus.PENDING,
    )
    db.add(batch)
    await db.commit()
    await db.refresh(batch)
    await enqueue(run_batch_prediction, str(batch.id))
    return {"batch_id": str(batch.id), "model_id": str(target.id)}


async def _drift(db, schedule, model: Model, config: dict) -> dict:
    from app.models.notification import NotificationType
    from app.services import monitoring_jobs
    from app.services.notification_service import send_notification

    target = await _deployed_version(db, model)
    dataset_id = uuid.UUID(str(config["dataset_id"])) if config.get("dataset_id") else None
    drift = await monitoring_jobs.run_drift(db, target, days=int(config.get("days") or 7), dataset_id=dataset_id)
    out = {"drift_report_id": drift["id"], "drift_status": drift["status"]}
    messages = []
    if drift["status"] in ("warning", "alert"):
        messages.append(drift["summary"])
    if config.get("labelled_dataset_id"):
        perf = await monitoring_jobs.run_performance(db, target, uuid.UUID(str(config["labelled_dataset_id"])))
        out.update(performance_report_id=perf["id"], performance_status=perf["status"])
        if perf["status"] == "alert":
            messages.append(perf["summary"])
    if messages:
        await send_notification(
            db, workspace_id=target.workspace_id, user_id=schedule.created_by, type=NotificationType.MODEL_ALERT,
            title=f"{target.name} v{target.version}: {'alert' if 'alert' in out.values() else 'warning'}",
            body=" ".join(messages)[:1000],
            data={"model_id": str(target.id), "schedule_id": str(schedule.id), **out},
        )
    return out
