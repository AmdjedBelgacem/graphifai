"""Fail runs whose worker is gone (Celery Beat calls ``fail_lost_runs`` every minute).

A worker child that dies mid-task (the SIGSEGV note in celery_app.py) or is killed at the hard
``task_time_limit`` drops its task without running any of the task's own error handling, so the
record would stay "running" forever. Two signals catch that:

* **Not held by any worker.** The record id is not in the args of any task a worker has active,
  reserved or scheduled (a retry waiting for its countdown), the record has been quiet for
  ``GRACE`` seconds, and the same was true one check earlier. Two misses in a row are needed, so a
  worker that is slow to answer one ``inspect`` never costs a healthy run.
* **Past the hard limit.** Quiet for longer than ``task_time_limit`` + 5 minutes: Celery has
  killed it whatever the workers say.

"Quiet" is measured from ``updated_at``: training writes the row when it starts, a competition
every 1.5 s while it runs. A failed record is updated only while it is still "running" (a run
that finished in the meantime is kept), and its creator gets a notification.
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select, update

from app.db.session import create_async_session
from app.models.competition import Competition
from app.models.dataset import Dataset
from app.models.model import Model
from app.models.prediction import PredictionBatch
from app.tasks.celery_app import celery_app

logger = logging.getLogger(__name__)

GRACE = 120
HARD_LIMIT = int(celery_app.conf.task_time_limit or 3600) + 300
SUSPECTS_KEY = "watchdog:suspects"
MESSAGE = ("The worker running this stopped before it finished: it crashed or went past the one-hour "
           "limit. Nothing from this run was kept; start it again.")

# kind -> (table, task name)
KINDS = {
    "model": (Model, "train_model"),
    "dataset": (Dataset, "analyze_dataset"),
    "batch": (PredictionBatch, "run_batch_prediction"),
    "competition": (Competition, "run_competition"),
    "import": (Competition, "import_kaggle_competition"),
}
# Kinds whose "running" state has another name (a Kaggle import is a competition in "importing").
RUNNING_AS = {"import": "importing"}


@dataclass(frozen=True)
class Running:
    kind: str
    id: str
    quiet_since: datetime


def _running_value(table, kind: str | None = None):
    """The value "running" in this table's status column (an Enum member, or a plain string)."""
    if kind in RUNNING_AS:
        return RUNNING_AS[kind]
    enum_class = getattr(table.status.type, "enum_class", None)
    return enum_class("running") if enum_class else "running"


def held_ids(inspector) -> str | None:
    """Every arg and kwarg of every task the workers hold, as one string to search for ids;
    None when no worker answered (then only the hard limit applies)."""
    active = inspector.active()
    if active is None:
        return None
    parts = []
    for reply in (active, inspector.reserved(), inspector.scheduled()):
        for tasks in (reply or {}).values():
            for task in tasks or []:
                request = task.get("request", task)  # scheduled() wraps the request
                parts.append(repr(request.get("args")))
                parts.append(repr(request.get("kwargs")))
    return "\n".join(parts)


def decide(running: list[Running], held: str | None, suspects: set[str], now: datetime) -> tuple[list[Running], set[str]]:
    """The runs to fail now, and the ids to remember as missing for the next check."""
    lost, missing = [], set()
    for run in running:
        quiet = (now - run.quiet_since).total_seconds()
        if quiet > HARD_LIMIT:
            lost.append(run)
        elif held is not None and run.id not in held and quiet > GRACE:
            if run.id in suspects:
                lost.append(run)
            else:
                missing.add(run.id)
    return lost, missing


class RedisSuspects:
    """The ids missing at the last check, kept in Redis for 10 minutes."""

    def __init__(self):
        import redis

        self.r = redis.from_url(celery_app.conf.broker_url or "redis://localhost:6379/0", decode_responses=True)

    def load(self) -> set[str]:
        return set(self.r.smembers(SUSPECTS_KEY))

    def save(self, ids: set[str]) -> None:
        pipe = self.r.pipeline()
        pipe.delete(SUSPECTS_KEY)
        if ids:
            pipe.sadd(SUSPECTS_KEY, *ids)
            pipe.expire(SUSPECTS_KEY, 600)
        pipe.execute()


async def _running(db) -> list[Running]:
    out = []
    for kind, (table, _) in KINDS.items():
        rows = await db.execute(select(table.id, table.updated_at).where(table.status == _running_value(table, kind)))
        out += [Running(kind, str(i), at) for i, at in rows.all()]
    return out


async def _fail(db, run: Running, now: datetime, message: str = MESSAGE) -> bool:
    table, _ = KINDS[run.kind]
    plain = run.kind in ("competition", "import")
    values = {"status": "failed" if plain else type(_running_value(table))("failed")}
    if run.kind == "dataset":
        values["profile"] = {"error": message}
    elif run.kind == "batch":
        values["error_message"] = message
    elif plain:
        values.update(error_message=message, message="Failed", finished_at=now)
    done = await db.execute(
        update(table).where(table.id == uuid.UUID(run.id), table.status == _running_value(table, run.kind))
        .values(**values).returning(table.id)
    )
    if done.first() is None:
        return False  # it finished in the meantime
    record = await db.get(table, uuid.UUID(run.id))
    await _notify(db, run.kind, record, message)
    if run.kind == "model":
        try:
            from app.tasks.training import _publish_progress

            _publish_progress(run.id, "failed", 0, message)
        except Exception:
            pass
    return True


async def _notify(db, kind: str, record, message: str = MESSAGE) -> None:
    from app.models.notification import NotificationType
    from app.services.notification_service import send_notification

    type_, title, user, data = {
        "model": (NotificationType.TRAINING_COMPLETE, f"Training failed: {record.name}", "creator_id", "model_id"),
        "dataset": (NotificationType.DATASET_PROCESSED, f"Analysis failed: {record.name}", "uploader_id", "dataset_id"),
        "batch": (NotificationType.PREDICTION_READY, f"Batch prediction failed: {record.name or 'batch'}", "creator_id", "batch_id"),
        "competition": (NotificationType.TRAINING_COMPLETE, f"Competition run failed: {record.name}", "creator_id", "competition_id"),
        "import": (NotificationType.TRAINING_COMPLETE, f"Kaggle import failed: {record.name}", "creator_id", "competition_id"),
    }[kind]
    try:
        await send_notification(db, workspace_id=record.workspace_id, user_id=getattr(record, user), type=type_,
                                title=title, body=message, data={data: str(record.id), "error": message})
    except Exception:
        logger.warning("Watchdog notification failed", exc_info=True)


async def sweep(now: datetime | None = None, *, session_factory=None, inspector=None, suspects=None) -> list[dict]:
    """One check: fail the lost runs and remember the missing ones. Returns what was failed."""
    now = now or datetime.now(timezone.utc)
    factory = session_factory or create_async_session()
    suspects = suspects or RedisSuspects()
    async with factory() as db:
        running = await _running(db)
        if not running:
            suspects.save(set())
            return []
        held = held_ids(inspector or celery_app.control.inspect(timeout=3.0))
        lost, missing = decide(running, held, suspects.load(), now)
        failed = []
        for run in lost:
            if await _fail(db, run, now):
                failed.append({"kind": run.kind, "id": run.id})
                logger.warning("Watchdog failed a lost %s run: %s", run.kind, run.id)
        await db.commit()
        suspects.save(missing)
        return failed


@celery_app.task(name="fail_lost_runs")
def fail_lost_runs() -> list[dict]:
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        return loop.run_until_complete(sweep())
    finally:
        loop.close()
