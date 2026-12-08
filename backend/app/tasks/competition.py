"""Background run of a competition (app/services/competition.py)."""
from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone
from io import BytesIO

import cloudpickle

from app.db.session import create_async_session
from app.models.competition import Competition
from app.models.dataset import Dataset
from app.services.storage import StorageService
from app.tasks.celery_app import celery_app

logger = logging.getLogger(__name__)


@celery_app.task(bind=True, name="run_competition", max_retries=0)
def run_competition(self, competition_id: str):
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        return loop.run_until_complete(_run(competition_id))
    finally:
        loop.close()


async def load_frame(db, dataset_id) -> "pd.DataFrame | None":  # noqa: F821
    """A dataset's whole file (column names as text), or None."""
    from app.services.profiling import _hashable
    from app.tasks.analysis import _load_dataframe

    if dataset_id is None:
        return None
    dataset = await db.get(Dataset, dataset_id)
    if dataset is None:
        raise ValueError("A dataset of this competition was deleted.")
    content = await StorageService().download(dataset.s3_key)
    df = _load_dataframe(content, (dataset.file_format or "csv").lower())
    df.columns = [str(c) for c in df.columns]
    for col in df.columns:
        df[col] = _hashable(df[col])
    return df


async def _run(competition_id: str) -> dict:
    from app.services import competition as C

    session = create_async_session()
    async with session() as db:
        record = await db.get(Competition, uuid.UUID(competition_id))
        if record is None:
            raise ValueError(f"Competition {competition_id} not found")
        record.status, record.progress, record.message = "running", 1, "Loading the files"
        record.started_at, record.finished_at, record.error_message = datetime.now(timezone.utc), None, None
        await db.commit()
        try:
            train = await load_frame(db, record.train_dataset_id)
            test = await load_frame(db, record.test_dataset_id)
            sample = await load_frame(db, record.sample_dataset_id)
            if train is None or test is None:
                raise C.CompetitionError("The training and test files are both needed.")
            settings = record.settings or {}
            run_settings = C.RunSettings(
                time_budget=int(settings.get("time_budget") or 600),
                max_trials=settings.get("max_trials"),
                folds=int(settings.get("folds") or 5),
                candidates=tuple(settings["candidates"]) if settings.get("candidates") else None,
            )
            state = {"progress": 1, "message": "Loading the files"}

            def progress(pct, message):
                state.update(progress=int(pct), message=message)

            loop = asyncio.get_running_loop()
            spec = dict(record.spec or {})
            job = loop.run_in_executor(None, lambda: C.run(spec, train, test, sample, run_settings, progress))
            shown = None
            while not job.done():
                await asyncio.sleep(1.5)
                if (state["progress"], state["message"]) != shown:
                    shown = (state["progress"], state["message"])
                    record.progress, record.message = min(state["progress"], 99), state["message"][:500]
                    await db.commit()
            result = await job

            storage = StorageService()
            base = f"competitions/{record.workspace_id}/{record.id}"
            submission_key = f"{base}/submission.csv"
            artifact_key = f"{base}/model.pkl"
            buffer = BytesIO()
            cloudpickle.dump(result.artifacts, buffer)
            try:
                await storage.upload(submission_key, result.submission.to_csv(index=False).encode(),
                                     content_type="text/csv")
                await storage.upload(artifact_key, buffer.getvalue(), content_type="application/octet-stream")
                if result.rows is not None:
                    await storage.upload(rows_key(record), result.rows.to_csv(index=False).encode(),
                                         content_type="text/csv")
            except Exception as e:
                logger.exception("Competition %s: saving the files failed", competition_id)
                full = "StorageFull" in str(e) or "free drive" in str(e)
                raise ValueError(
                    "The run finished but its files couldn't be saved: "
                    + ("the storage drive is full. Free some disk space and run again." if full
                       else "file storage didn't answer. Check that it is running, then run again.")
                ) from e

            record.report = result.report
            record.spec = result.report["spec"]
            record.submission_key, record.artifact_key = submission_key, artifact_key
            record.status, record.progress, record.message = "completed", 100, "Submission ready"
            record.finished_at = datetime.now(timezone.utc)
            await _notify(db, record, ok=True)
            await db.commit()
            return {"competition_id": competition_id, "estimate": result.report["estimate"]["mean"]}
        except Exception as e:
            logger.exception("Competition %s failed", competition_id)
            await db.rollback()
            record = await db.get(Competition, uuid.UUID(competition_id))
            record.status, record.message = "failed", "Failed"
            record.error_message = str(e)[:2000] if isinstance(e, ValueError) else f"{type(e).__name__}: {str(e)[:1500]}"
            record.finished_at = datetime.now(timezone.utc)
            await _notify(db, record, ok=False)
            await db.commit()
            raise


def rows_key(record: Competition) -> str:
    """Out-of-fold predictions per training row (``competition.oof_rows``); runs before v1.7 have none."""
    return f"competitions/{record.workspace_id}/{record.id}/oof_rows.csv"


async def _notify(db, record: Competition, *, ok: bool) -> None:
    try:
        from app.models.notification import NotificationType
        from app.services.notification_service import send_notification

        estimate = ((record.report or {}).get("estimate") or {}).get("mean")
        metric = ((record.report or {}).get("metric") or {}).get("label", "")
        await send_notification(
            db, workspace_id=record.workspace_id, user_id=record.creator_id,
            type=NotificationType.TRAINING_COMPLETE,
            title=f"Submission ready: {record.name}" if ok else f"Competition run failed: {record.name}",
            body=(f"Cross-validated {metric}: {estimate:.4f}" if ok and estimate is not None
                  else (record.error_message or "")[:500]),
            data={"competition_id": str(record.id)},
        )
    except Exception:
        logger.warning("Competition notification failed", exc_info=True)
