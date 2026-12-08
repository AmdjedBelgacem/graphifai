"""Import a Kaggle competition into a draft (app/services/kaggle.py, app/services/competition.py).

With the importing person's own key: read the competition (title, metric, brief), download the train / test
/ sample submission files as datasets of the workspace, read the brief into a spec, and leave the
competition as a draft for the person to confirm. Nothing is submitted here.
"""
from __future__ import annotations

import asyncio
import logging
import uuid

from app.services.jobs import enqueue
from app.db.session import create_async_session
from app.models.competition import Competition
from app.models.dataset import Dataset, JobStatus
from app.models.user import User
from app.services.storage import StorageService
from app.tasks.celery_app import celery_app

logger = logging.getLogger(__name__)
ROLES = ("train", "test", "sample")
ROLE_NAMES = {"train": "training data", "test": "test data", "sample": "sample submission"}


@celery_app.task(bind=True, name="import_kaggle_competition", max_retries=0)
def import_kaggle_competition(self, competition_id: str, user_id: str):
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        return loop.run_until_complete(_import(competition_id, user_id))
    finally:
        loop.close()


def _credentials(user: User | None):
    from app.core.secrets import SecretError, decrypt
    from app.services import kaggle as K

    if user is None or not user.kaggle_credentials:
        raise K.KaggleError("Your Kaggle account isn't connected any more: connect it in Settings → Kaggle.")
    try:
        return K.Credentials.from_json(decrypt(user.kaggle_credentials))
    except (SecretError, ValueError, TypeError):
        raise K.KaggleError("Your saved Kaggle key can't be read any more; enter it again in Settings → Kaggle.")


async def _import(competition_id: str, user_id: str) -> dict:
    from app.services import competition as C
    from app.services import kaggle as K
    from app.tasks.analysis import analyze_dataset
    from app.tasks.competition import load_frame

    session = create_async_session()
    async with session() as db:
        record = await db.get(Competition, uuid.UUID(competition_id))
        if record is None:
            raise ValueError(f"Competition {competition_id} not found")
        loop = asyncio.get_running_loop()

        async def step(progress: int, message: str):
            record.status, record.progress, record.message = "importing", progress, message[:500]
            await db.commit()

        storage, uploaded = StorageService(), []
        try:
            await step(3, "Reading the competition on Kaggle")
            creds = _credentials(await db.get(User, uuid.UUID(user_id)))
            slug = (record.kaggle or {})["competition"]
            info = await loop.run_in_executor(None, K.fetch_competition, creds, slug)
            picked = K.pick_files(info["files"])

            created: dict[str, Dataset] = {}
            wanted = [r for r in ROLES if picked[r]]
            for i, role in enumerate(wanted):
                name = picked[role]["name"]
                await step(10 + 70 * i // len(wanted), f"Downloading {name}")
                content, file_name = await loop.run_in_executor(None, K.download, creds, slug, name)
                ext = file_name.rsplit(".", 1)[-1].lower() if "." in file_name else "csv"
                if ext not in ("csv", "parquet"):
                    raise K.KaggleError(f"{file_name} is a .{ext} file; competition mode reads CSV or Parquet.")
                key = storage.generate_key(record.workspace_id, "datasets", file_name)
                await storage.upload(key, content, content_type="text/csv" if ext == "csv" else None)
                uploaded.append(key)
                dataset = Dataset(
                    workspace_id=record.workspace_id, uploader_id=uuid.UUID(user_id),
                    name=f"{info['title']} · {ROLE_NAMES[role]}"[:256],
                    description=f"Downloaded from {info['url']} ({name}).",
                    original_filename=file_name, file_format=ext, file_size_bytes=len(content), s3_key=key,
                    hash_sha256=StorageService.compute_hash(content), is_training=role == "train",
                    status=JobStatus.PENDING,
                )
                db.add(dataset)
                await db.flush()
                created[role] = dataset

            record.train_dataset_id = created["train"].id
            record.test_dataset_id = created["test"].id
            record.sample_dataset_id = created["sample"].id if "sample" in created else None
            await step(85, "Reading the brief")
            for dataset in created.values():
                await enqueue(analyze_dataset, str(dataset.id), user_id=user_id)

            frames = [await load_frame(db, d.id) if d else None
                      for d in (created["train"], created["test"], created.get("sample"))]
            brief = info["brief"][:50_000]
            record.brief = brief
            record.spec = await C.read_brief(brief, *frames)
            meta = {k: v for k, v in info.items() if k != "brief"}
            record.kaggle = {
                **(record.kaggle or {}), **meta,
                "picked": {r: picked[r]["name"] for r in wanted}, "left_out": picked["left_out"],
                "submissions": (record.kaggle or {}).get("submissions", []),
            }
            if (record.kaggle or {}).get("rename"):
                record.name = info["title"][:256]
            record.status, record.progress, record.message, record.error_message = "draft", 0, None, None
            await db.commit()
            return {"competition_id": competition_id, "files": list(created)}
        except Exception as e:
            logger.exception("Kaggle import %s failed", competition_id)
            await db.rollback()
            for key in uploaded:  # the datasets were not saved; drop their files too
                try:
                    await storage.delete(key)
                except Exception:
                    pass
            record = await db.get(Competition, uuid.UUID(competition_id))
            record.status, record.message = "failed", "Import failed"
            record.error_message = (str(e)[:2000] if isinstance(e, (K.KaggleError, C.CompetitionError, ValueError))
                                    else f"{type(e).__name__}: {str(e)[:1500]}")
            await db.commit()
            return {"competition_id": competition_id, "error": record.error_message}
