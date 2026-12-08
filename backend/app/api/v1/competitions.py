"""Competition mode: a brief and its files in, a checked submission, notebook and deck out."""
from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.services.jobs import enqueue
from app.api.deps import RBACRequire, get_current_user, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.competition import Competition
from app.models.dataset import Dataset
from app.models.membership import Membership
from app.models.user import User
from app.models.workspace import Workspace
from app.services import competition as C
from app.services import competition_engine as E
from app.services.storage import StorageService

router = APIRouter()
EDITABLE = ("draft", "completed", "failed")


class CreateBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=256)
    brief: str = Field("", max_length=50_000)
    train_dataset_id: uuid.UUID
    test_dataset_id: uuid.UUID
    sample_dataset_id: uuid.UUID | None = None


class UpdateBody(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=256)
    brief: str | None = Field(None, max_length=50_000)
    spec: dict | None = None
    reread: bool = False  # read the brief and the files again (drops edits to the spec)


class RunBody(BaseModel):
    time_budget: int = Field(600, ge=60, le=C.MAX_TIME_BUDGET)
    folds: int = Field(5, ge=3, le=10)
    max_trials: int | None = Field(None, ge=1, le=500)


class KaggleImportBody(BaseModel):
    competition: str = Field(..., min_length=1, max_length=300, description="kaggle.com/competitions/… or its short name")
    name: str | None = Field(None, max_length=256)


class KaggleSubmitBody(BaseModel):
    message: str = Field("", max_length=500)
    confirm: bool = Field(False, description="Must be true: the person confirmed this submission")


def _kaggle_out(k: dict | None) -> dict | None:
    if not k:
        return None
    keep = ("competition", "title", "url", "metric", "deadline", "max_daily_submissions", "kernels_only",
            "submissions_disabled", "picked", "left_out", "submissions")
    return {key: k.get(key) for key in keep}


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _out(c: Competition, full: bool = False) -> dict:
    report = c.report or {}
    estimate = report.get("estimate") or {}
    out = {
        "id": str(c.id), "name": c.name, "status": c.status, "progress": c.progress or 0, "message": c.message,
        "error_message": c.error_message, "metric": (c.spec or {}).get("metric"),
        "metric_label": E.METRICS[(c.spec or {})["metric"]].label if (c.spec or {}).get("metric") in E.METRICS else None,
        "higher_is_better": E.METRICS[(c.spec or {})["metric"]].higher_is_better
        if (c.spec or {}).get("metric") in E.METRICS else None,
        "estimate": estimate.get("mean"), "estimate_std": estimate.get("std"),
        "submission_valid": (report.get("submission") or {}).get("valid"),
        "train_dataset_id": str(c.train_dataset_id) if c.train_dataset_id else None,
        "test_dataset_id": str(c.test_dataset_id) if c.test_dataset_id else None,
        "sample_dataset_id": str(c.sample_dataset_id) if c.sample_dataset_id else None,
        "created_at": _iso(c.created_at), "started_at": _iso(c.started_at), "finished_at": _iso(c.finished_at),
        "kaggle": _kaggle_out(c.kaggle),
    }
    if full:
        out.update({"brief": c.brief or "", "spec": c.spec or {}, "settings": c.settings or {}, "report": c.report})
    return out


async def _get(db: AsyncSession, workspace: Workspace, competition_id: uuid.UUID) -> Competition:
    c = await db.get(Competition, competition_id)
    if not c or c.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Competition not found")
    return c


async def _frames(db: AsyncSession, workspace: Workspace, c: Competition | CreateBody):
    from app.tasks.competition import load_frame

    for dataset_id in (c.train_dataset_id, c.test_dataset_id, c.sample_dataset_id):
        if dataset_id is None:
            continue
        dataset = await db.get(Dataset, dataset_id)
        if not dataset or dataset.workspace_id != workspace.id:
            raise HTTPException(status_code=404, detail="Dataset not found")
    try:
        return (await load_frame(db, c.train_dataset_id), await load_frame(db, c.test_dataset_id),
                await load_frame(db, c.sample_dataset_id))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/metrics", summary="The metrics competition mode can optimise")
async def list_metrics(user: User = Depends(get_current_user)) -> dict:
    data = [{"key": m.key, "label": m.label, "task": m.task, "higher_is_better": m.higher_is_better,
             "needs": m.needs, "binary_only": m.binary_only} for m in E.METRICS.values()]
    return {"data": data, "meta": {"total": len(data), "offset": 0, "limit": len(data)}}


@router.post("", status_code=201, summary="Read a competition brief and its files into a draft",
             description="Infers the target, id column, submission format and metric (the brief text, or the AI "
                         "provider when configured). Nothing runs until `/run`; check and edit `spec` first.")
async def create(
    body: CreateBody,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> dict:
    if len({body.train_dataset_id, body.test_dataset_id, body.sample_dataset_id} - {None}) < (
            3 if body.sample_dataset_id else 2):
        raise HTTPException(status_code=422, detail="Choose a different file for each role.")
    train, test, sample = await _frames(db, workspace, body)
    spec = await C.read_brief(body.brief, train, test, sample)
    record = Competition(workspace_id=workspace.id, creator_id=user.id, name=body.name, brief=body.brief,
                         train_dataset_id=body.train_dataset_id, test_dataset_id=body.test_dataset_id,
                         sample_dataset_id=body.sample_dataset_id, spec=spec, settings={}, status="draft")
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return _out(record, full=True)


@router.post("/from-kaggle", status_code=201, summary="Import a Kaggle competition with your own key (background)",
             description="Downloads the train / test / sample submission files as datasets and reads the brief "
                         "into a draft spec, like `POST` with files. Nothing is trained or submitted.")
async def create_from_kaggle(
    body: KaggleImportBody,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> dict:
    from app.api.v1.kaggle import user_credentials
    from app.services import kaggle as K

    user_credentials(user)  # connected and readable, before anything is queued
    try:
        slug = K.competition_slug(body.competition)
    except K.KaggleError as e:
        raise HTTPException(status_code=422, detail=str(e))
    name = (body.name or "").strip()
    record = Competition(
        workspace_id=workspace.id, creator_id=user.id, name=name or slug, brief="", spec={}, settings={},
        status="importing", progress=1, message="Waiting for a worker",
        kaggle={"competition": slug, "url": f"https://www.kaggle.com/competitions/{slug}", "rename": not name,
                "submissions": []},
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    from app.tasks.kaggle import import_kaggle_competition

    await enqueue(import_kaggle_competition, str(record.id), str(user.id))
    return _out(record, full=True)


@router.get("", summary="Competitions in this workspace")
async def list_competitions(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_models")),
) -> dict:
    rows = (await db.execute(select(Competition).where(Competition.workspace_id == workspace.id)
                             .order_by(Competition.created_at.desc()))).scalars().all()
    return {"data": [_out(c) for c in rows], "meta": {"total": len(rows), "offset": 0, "limit": len(rows)}}


@router.get("/{competition_id}", summary="A competition with its spec and report")
async def get_competition(
    competition_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_models")),
) -> dict:
    return _out(await _get(db, workspace, competition_id), full=True)


@router.patch("/{competition_id}", summary="Rename, edit the brief, confirm or edit the spec")
async def update(
    competition_id: uuid.UUID,
    body: UpdateBody,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> dict:
    c = await _get(db, workspace, competition_id)
    if c.status not in EDITABLE:
        raise HTTPException(status_code=409, detail="The competition is running; wait for it to finish.")
    if body.name is not None:
        c.name = body.name
    if body.brief is not None:
        c.brief = body.brief
    if body.reread or body.spec is not None:
        train, test, sample = await _frames(db, workspace, c)
        if body.reread:
            c.spec = await C.read_brief(c.brief or "", train, test, sample)
        else:
            merged = {**(c.spec or {}), **body.spec}
            try:
                C.validate_spec(merged, train, test, sample)
            except C.CompetitionError as e:
                raise HTTPException(status_code=422, detail=str(e))
            c.spec = merged
    await db.commit()
    await db.refresh(c)
    return _out(c, full=True)


@router.post("/{competition_id}/run", summary="Search, blend and write the submission (background)")
async def run(
    competition_id: uuid.UUID,
    body: RunBody,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> dict:
    c = await _get(db, workspace, competition_id)
    if c.status not in EDITABLE:
        raise HTTPException(status_code=409, detail="The competition is already running.")
    train, test, sample = await _frames(db, workspace, c)
    try:
        c.spec = C.validate_spec(c.spec or {}, train, test, sample)
    except C.CompetitionError as e:
        raise HTTPException(status_code=422, detail=str(e))
    run_settings = body.model_dump(exclude_none=True)
    run_settings["time_budget"], run_settings["folds"] = settings.capped_competition(body.time_budget, body.folds)
    c.settings = {**(c.settings or {}), **run_settings}
    c.status, c.progress, c.message, c.error_message = "queued", 0, "Waiting for a worker", None
    await db.commit()
    from app.tasks.competition import run_competition

    await enqueue(run_competition, str(c.id))
    await db.refresh(c)
    return _out(c, full=True)


async def _download(key: str | None, what: str) -> bytes:
    if not key:
        raise HTTPException(status_code=404, detail=f"No {what} yet: run the competition first.")
    content = await StorageService().download(key)
    if not content:
        raise HTTPException(status_code=404, detail=f"The {what} file is not available.")
    return content


def _filename(c: Competition, suffix: str) -> str:
    from app.api.v1.datasets import _attachment_header

    return _attachment_header(f"{c.name}{suffix}")


@router.get("/{competition_id}/submission", summary="submission.csv")
async def submission(
    competition_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_predictions")),
) -> Response:
    c = await _get(db, workspace, competition_id)
    content = await _download(c.submission_key, "submission")
    return Response(content=content, media_type="text/csv",
                    headers={"Content-Disposition": _filename(c, " - submission.csv")})


async def _artifacts(c: Competition) -> dict:
    import cloudpickle

    return cloudpickle.loads(await _download(c.artifact_key, "model"))


@router.get("/{competition_id}/notebook", summary="A notebook that repeats the run and writes submission.csv")
async def notebook(
    competition_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_models")),
) -> Response:
    import json

    from app.services.notebook import competition_notebook

    c = await _get(db, workspace, competition_id)
    files = {}
    for role, dataset_id in (("train", c.train_dataset_id), ("test", c.test_dataset_id),
                             ("sample", c.sample_dataset_id)):
        dataset = await db.get(Dataset, dataset_id) if dataset_id else None
        files[role] = dataset
    nb = competition_notebook(c, await _artifacts(c), files)
    return Response(content=json.dumps(nb, indent=1).encode(), media_type="application/x-ipynb+json",
                    headers={"Content-Disposition": _filename(c, ".ipynb")})


@router.get("/{competition_id}/presentation", summary="A PowerPoint deck of the approach and results")
async def presentation(
    competition_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
) -> Response:
    from fastapi.concurrency import run_in_threadpool

    from app.services.competition_deck import build_competition_deck

    c = await _get(db, workspace, competition_id)
    if not c.report:
        raise HTTPException(status_code=404, detail="No results yet: run the competition first.")
    content = await run_in_threadpool(build_competition_deck, c.name, c.brief or "", c.report)
    return Response(content=content,
                    media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    headers={"Content-Disposition": _filename(c, ".pptx")})


@router.get("/{competition_id}/powerbi", summary="A Power BI project (PBIP, zipped) of the run, data included")
async def powerbi(
    competition_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("export_data")),
) -> Response:
    """Semantic model + report (Overview, Models, Validation, Training rows, Test predictions); every table's
    rows are embedded, so it refreshes in Power BI Desktop with no setup (``app/services/powerbi.py``)."""
    import io

    import pandas as pd
    from fastapi.concurrency import run_in_threadpool

    from app.services import powerbi as P
    from app.tasks.competition import rows_key

    c = await _get(db, workspace, competition_id)
    if not c.report or c.status != "completed":
        raise HTTPException(status_code=404, detail="No results yet: run the competition first.")
    storage = StorageService()

    async def csv(key: str | None) -> pd.DataFrame | None:
        if not key:
            return None
        try:
            return pd.read_csv(io.BytesIO(await storage.download(key)))
        except Exception:
            return None  # older runs have no out-of-fold file; a deleted file only drops its page

    rows, submission = await csv(rows_key(c)), await csv(c.submission_key)
    try:
        train, test, _ = await _frames(db, workspace, c)
    except HTTPException:
        train = test = None
    spec = c.report.get("spec") or {}
    test_rows = None
    if test is not None and submission is not None and spec.get("id_column") in test and spec.get("id_column") in submission:
        test_rows = P.test_predictions(test, submission, spec["id_column"])
    project = await run_in_threadpool(P.build_project, c.name, c.report, rows, train, test_rows)
    content = await run_in_threadpool(project.zip)
    return Response(content=content, media_type="application/zip",
                    headers={"Content-Disposition": _filename(c, " (Power BI).zip")})


def _submission_refusal(c: Competition) -> str | None:
    k = c.kaggle or {}
    if not k.get("competition"):
        return "This competition wasn't imported from Kaggle."
    if c.status != "completed" or not c.submission_key:
        return "Run the competition first: there is no submission yet."
    if not ((c.report or {}).get("submission") or {}).get("valid"):
        return "The submission didn't pass its checks; fix the setup and run again before sending it."
    if k.get("kernels_only"):
        return "This competition only takes submissions from Kaggle notebooks: use the notebook download."
    if k.get("submissions_disabled"):
        return "Kaggle has closed submissions for this competition."
    return None


@router.get("/{competition_id}/kaggle", summary="Your Kaggle submissions and today's quota for this competition")
async def kaggle_status(
    competition_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_models")),
) -> dict:
    """Read with the person's own key: what this account submitted, with Kaggle's scores."""
    from fastapi.concurrency import run_in_threadpool

    from app.api.v1.kaggle import user_credentials
    from app.services import kaggle as K

    c = await _get(db, workspace, competition_id)
    if not (c.kaggle or {}).get("competition"):
        raise HTTPException(status_code=404, detail="This competition wasn't imported from Kaggle.")
    slug = c.kaggle["competition"]
    out = {"competition": slug, "url": c.kaggle.get("url"), "connected": bool(user.kaggle_credentials),
           "username": user.kaggle_username, "submissions": [], "limits": None, "problem": None,
           "can_submit": _submission_refusal(c) is None, "refusal": _submission_refusal(c)}
    if not user.kaggle_credentials:
        return out
    try:
        creds = user_credentials(user)
        out["submissions"] = await run_in_threadpool(K.submissions, creds, slug)
        out["limits"] = await run_in_threadpool(K.limits, creds, slug)
    except HTTPException as e:
        out["problem"] = e.detail
    except K.KaggleError as e:
        out["problem"] = str(e)
    return out


@router.post("/{competition_id}/kaggle/submit", summary="Send submission.csv to Kaggle with your own key",
             description="Only on an explicit request with `confirm: true`; uses one of today's submissions.")
async def kaggle_submit(
    competition_id: uuid.UUID,
    body: KaggleSubmitBody,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("train_models")),
) -> dict:
    from datetime import timezone

    from fastapi.concurrency import run_in_threadpool

    from app.api.v1.kaggle import user_credentials
    from app.services import kaggle as K

    if not body.confirm:
        raise HTTPException(status_code=422, detail="Confirm the submission first.")
    c = await _get(db, workspace, competition_id)
    refusal = _submission_refusal(c)
    if refusal:
        raise HTTPException(status_code=409, detail=refusal)
    creds = user_credentials(user)
    content = await _download(c.submission_key, "submission")
    estimate = ((c.report or {}).get("estimate") or {}).get("mean")
    message = body.message.strip() or (f"Graphifai: {c.name}" + (f" (CV {estimate:.5f})" if estimate is not None else ""))
    try:
        sent = await run_in_threadpool(K.submit, creds, c.kaggle["competition"], content, message)
    except K.KaggleError as e:
        raise HTTPException(status_code=502, detail=str(e))
    entry = {"ref": sent.get("ref"), "message": message, "kaggle_message": sent.get("message"),
             "user_id": str(user.id), "username": user.kaggle_username,
             "at": datetime.now(timezone.utc).isoformat(), "estimate": estimate}
    c.kaggle = {**c.kaggle, "submissions": [*(c.kaggle.get("submissions") or []), entry]}
    await db.commit()
    return {"submitted": True, **entry}


@router.delete("/{competition_id}", status_code=204, summary="Delete a competition and its files")
async def delete(
    competition_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("delete_models")),
) -> Response:
    c = await _get(db, workspace, competition_id)
    if c.status in ("queued", "running", "importing"):
        raise HTTPException(status_code=409, detail="The competition is running; wait for it to finish.")
    storage = StorageService()
    from app.tasks.competition import rows_key

    for key in (c.submission_key, c.artifact_key, rows_key(c) if c.submission_key else None):
        if key:
            try:
                await storage.delete(key)
            except Exception:
                pass
    await db.delete(c)
    await db.commit()
    return Response(status_code=204)
