"""The guided tutorial: its sample files, the items its steps point at, and whether a person finished it.

* ``POST /workspaces/{slug}/tutorial/sample``: add the tutorial's sample files (``app/services/tutorial_data.py``)
  as ordinary datasets — a real upload, analysed like any other. Asking twice reuses the files already there.
* ``GET /workspaces/{slug}/tutorial/sample-file?kind=new_rows``: the 300 new subscribers as a CSV download (the
  batch prediction page takes files from the person's computer, so this one is downloaded, not added as data).
* ``GET /workspaces/{slug}/tutorial/refs``: the dataset, model, deployed model, batch and competition the steps
  open: the tutorial's own first, else the newest usable one.
* ``GET`` / ``PUT /auth/me/tutorial``: finished / skipped / chapters done, kept in ``users.preferences.tutorial``
  (merged: the rest of the preferences is never touched).
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.jobs import enqueue
from app.api.deps import RBACRequire, get_current_user, resolve_workspace
from app.db.session import get_db
from app.models.competition import Competition
from app.models.dataset import Dataset, JobStatus
from app.models.membership import Membership
from app.models.model import Model
from app.models.prediction import PredictionBatch
from app.models.user import User
from app.models.workspace import Workspace
from app.services import tutorial_data as T
from app.services.storage import StorageService

router = APIRouter()
me_router = APIRouter()


class SampleBody(BaseModel):
    kind: Literal["churn", "competition"]


class TutorialProgress(BaseModel):
    status: Literal["in_progress", "done", "skipped"] | None = None
    completed: list[str] | None = Field(None, max_length=50)


def _dataset_out(d: Dataset) -> dict:
    status = d.status.value if hasattr(d.status, "value") else d.status
    return {"id": str(d.id), "name": d.name, "status": status}


async def _existing(db: AsyncSession, workspace: Workspace, name: str) -> Dataset | None:
    rows = await db.execute(
        select(Dataset).where(Dataset.workspace_id == workspace.id, Dataset.name == name,
                              Dataset.status != JobStatus.FAILED)
        .order_by(Dataset.created_at.desc()).limit(1))
    return rows.scalar_one_or_none()


@router.post("/sample", summary="Add the tutorial's sample files to this workspace (reused when already there)")
async def add_sample(
    body: SampleBody,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    membership: Membership = Depends(RBACRequire("upload_data")),
) -> dict:
    from fastapi.concurrency import run_in_threadpool

    from app.tasks.analysis import analyze_dataset

    content = await run_in_threadpool(T.files, body.kind)
    storage = StorageService()
    out, created = {}, []
    for key, data in content.items():
        name = T.NAMES[key]
        dataset = await _existing(db, workspace, name)
        if dataset is None:
            file_name = {"competition_train": "train.csv", "competition_test": "test.csv",
                         "competition_sample": "sample_submission.csv"}.get(key, f"{key}.csv")
            s3_key = storage.generate_key(workspace.id, "datasets", file_name)
            await storage.upload(s3_key, data, content_type="text/csv")
            dataset = Dataset(
                workspace_id=workspace.id, uploader_id=user.id, name=name, description=T.DESCRIPTIONS[key],
                original_filename=file_name, file_format="csv", file_size_bytes=len(data), s3_key=s3_key,
                hash_sha256=StorageService.compute_hash(data), is_training=key in ("churn", "competition_train"),
                status=JobStatus.PENDING,
            )
            db.add(dataset)
            await db.flush()
            created.append(dataset)
        out[key] = dataset
    await db.commit()
    for dataset in created:
        await enqueue(analyze_dataset, str(dataset.id), user_id=str(user.id))
    return {
        "kind": body.kind,
        "datasets": {k: _dataset_out(d) for k, d in out.items()},
        "created": [str(d.id) for d in created],
        "brief": T.COMPETITION_BRIEF if body.kind == "competition" else None,
    }


@router.get("/sample-file", summary="Download one of the tutorial's sample files as a CSV")
async def sample_file(
    kind: Literal["new_rows"] = Query(...),
    workspace: Workspace = Depends(resolve_workspace),
    membership: Membership = Depends(RBACRequire("view_data")),
) -> Response:
    from fastapi.concurrency import run_in_threadpool

    data = (await run_in_threadpool(T.files, kind))[kind]
    return Response(data, media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="tutorial_new_subscribers.csv"'})


@router.get("/refs", summary="The items the tutorial's steps open, newest usable first")
async def refs(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db),
    membership: Membership = Depends(RBACRequire("view_data")),
) -> dict:
    done = JobStatus.COMPLETED

    async def first(query):
        return (await db.execute(query.limit(1))).scalar_one_or_none()

    sample = await _existing(db, workspace, T.NAMES["churn"])
    dataset = (sample if sample is not None and sample.status == done else None) or await first(
        select(Dataset).where(Dataset.workspace_id == workspace.id, Dataset.status == done)
        .order_by(Dataset.created_at.desc()))
    models = select(Model).where(Model.workspace_id == workspace.id, Model.status == done)
    model = None
    if sample is not None:
        model = await first(models.where(Model.training_dataset_id == sample.id).order_by(Model.created_at.desc()))
    model = model or await first(models.order_by(Model.created_at.desc()))
    deployed = await first(models.where(Model.is_deployed.is_(True)).order_by(Model.updated_at.desc()))
    batch = await first(select(PredictionBatch).where(PredictionBatch.workspace_id == workspace.id,
                                                      PredictionBatch.status == done)
                        .order_by(PredictionBatch.created_at.desc()))
    competitions = select(Competition).where(Competition.workspace_id == workspace.id)
    # Only a finished one: every step that opens it reads results (a draft or a running one has none).
    competition = await first(competitions.where(Competition.status == "completed")
                              .order_by(Competition.created_at.desc()))

    def ident(x):
        return str(x.id) if x is not None else None

    return {
        "dataset": ident(dataset), "model": ident(model), "deployedModel": ident(deployed), "batch": ident(batch),
        "competition": ident(competition),
        "sample": {key: _dataset_out(d) for key in T.NAMES
                   if key != "new_rows" and (d := await _existing(db, workspace, T.NAMES[key])) is not None},
    }


def _progress(user: User) -> dict:
    return dict((user.preferences or {}).get("tutorial") or {})


@me_router.get("", summary="Whether you finished or skipped the tutorial, and the chapters done")
async def get_progress(user: User = Depends(get_current_user)) -> dict:
    return {"status": None, "completed": [], **_progress(user)}


@me_router.put("", summary="Save your tutorial progress (the rest of your preferences is kept)")
async def save_progress(body: TutorialProgress, user: User = Depends(get_current_user),
                        db: AsyncSession = Depends(get_db)) -> dict:
    progress = _progress(user)
    if body.status is not None:
        progress["status"] = body.status
    if body.completed is not None:
        progress["completed"] = sorted({c[:40] for c in body.completed})
    progress["updated_at"] = datetime.now(timezone.utc).isoformat()
    user.preferences = {**(user.preferences or {}), "tutorial": progress}  # a new dict, so the JSONB is saved
    await db.commit()
    await db.refresh(user)
    return {"status": None, "completed": [], **_progress(user)}
