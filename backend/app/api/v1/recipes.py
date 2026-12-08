"""Data preparation: preview a recipe, save its result as a new dataset, export it as Python."""
from __future__ import annotations

import hashlib
import uuid

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.jobs import enqueue
from app.api.deps import RBACRequire, get_current_user, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.dataset import Dataset, JobStatus
from app.models.membership import Membership
from app.models.user import User
from app.models.workspace import Workspace
from app.services import recipes as R
from app.services.storage import StorageService

router = APIRouter()
PREVIEW_ROWS = 50


class RecipeBody(BaseModel):
    steps: list[dict] = Field(..., min_length=1, max_length=R.MAX_STEPS)


class ApplyBody(RecipeBody):
    name: str = Field(..., min_length=1, max_length=256)
    description: str | None = None


async def _joined_frames(steps: list[dict], workspace, db) -> dict[str, pd.DataFrame]:
    """Load every dataset a join step names (same workspace only)."""
    from app.api.v1.datasets import _dataset_frame

    frames = {}
    for step in steps:
        if isinstance(step, dict) and step.get("op") == "join":
            other = step.get("dataset_id")
            try:
                other_id = uuid.UUID(str(other))
            except ValueError:
                raise HTTPException(status_code=422, detail=f"Join: {other!r} is not a dataset id.")
            if str(other_id) not in frames:
                frames[str(other_id)] = (await _dataset_frame(other_id, workspace, db))[1]
    return frames


async def _run(dataset_id, steps, workspace, db):
    from app.api.v1.datasets import _dataset_frame

    dataset, df = await _dataset_frame(dataset_id, workspace, db)
    frames = await _joined_frames(steps, workspace, db)
    try:
        out, report = await run_in_threadpool(R.apply, df, steps, frames.__getitem__)
    except R.RecipeError as e:
        raise HTTPException(status_code=422, detail=str(e))
    return dataset, df, out, report


def _schema(df: pd.DataFrame) -> list[dict]:
    return [{"name": str(c), "dtype": str(df[c].dtype), "missing": int(df[c].isna().sum()),
             "unique": int(df[c].nunique(dropna=True))} for c in df.columns]


@router.get("/recipe/operations", summary="The steps a recipe can use")
async def recipe_operations(user: User = Depends(get_current_user)) -> dict:
    return {
        "operations": R.OPS,
        "filter_operators": sorted(R.COMPARE), "arithmetic": sorted(R.ARITHMETIC), "unary": sorted(R.UNARY),
        "aggregations": sorted(R.AGGREGATIONS), "date_parts": sorted(R.DATE_PARTS), "casts": sorted(R.CASTS),
        "fill_strategies": sorted(R.FILL), "text_cases": sorted(R.CASES), "joins": sorted(R.JOINS),
    }


@router.post("/{dataset_id}/recipe/preview", summary="Run a recipe and show the first rows (nothing is saved)")
async def preview_recipe(
    dataset_id: uuid.UUID,
    body: RecipeBody,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    from app.services.inference import to_jsonable

    _, df, out, report = await _run(dataset_id, body.steps, workspace, db)
    head = out.head(PREVIEW_ROWS)
    return {
        "rows": [{str(k): to_jsonable(v) for k, v in row.items()} for row in head.to_dict("records")],
        "columns": _schema(out),
        "row_count": int(len(out)),
        "source_rows": int(len(df)),
        "steps": report,
    }


@router.post("/{dataset_id}/recipe/apply", status_code=201,
             summary="Save the recipe's result as a new dataset (the source stays unchanged)")
async def apply_recipe(
    dataset_id: uuid.UUID,
    body: ApplyBody,
    workspace: Workspace = Depends(resolve_workspace),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("upload_data")),
) -> dict:
    from app.tasks.analysis import analyze_dataset

    source, _, out, report = await _run(dataset_id, body.steps, workspace, db)
    if out.empty:
        raise HTTPException(status_code=422, detail="The recipe leaves no rows.")
    content = out.to_csv(index=False).encode()
    storage = StorageService()
    key = storage.generate_key(workspace.id, "datasets", f"{body.name}.csv")
    await storage.upload(key, content, content_type="text/csv")
    dataset = Dataset(
        workspace_id=workspace.id, uploader_id=user.id, name=body.name,
        description=body.description or f"Prepared from {source.name} ({len(body.steps)} steps).",
        original_filename=f"{body.name}.csv", file_format="csv", file_size_bytes=len(content), s3_key=key,
        hash_sha256=hashlib.sha256(content).hexdigest(), is_training=True, status=JobStatus.PENDING,
        parent_dataset_id=source.id, recipe={"steps": body.steps, "report": report},
    )
    db.add(dataset)
    await db.commit()
    await db.refresh(dataset)
    await enqueue(analyze_dataset, str(dataset.id), user_id=str(user.id))
    return {"id": str(dataset.id), "name": dataset.name, "row_count": int(len(out)), "steps": report,
            "parent_dataset_id": str(source.id)}


@router.post("/{dataset_id}/recipe/python", summary="The recipe as a pandas function")
async def recipe_python(
    dataset_id: uuid.UUID,
    body: RecipeBody,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    dataset = await db.get(Dataset, dataset_id)
    if not dataset or dataset.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="Dataset not found")
    files = {}
    for step in body.steps:
        if isinstance(step, dict) and step.get("op") == "join":
            other = await db.get(Dataset, uuid.UUID(str(step.get("dataset_id"))))
            if other and other.workspace_id == workspace.id:
                files[str(other.id)] = f"{other.name}.{other.file_format}"
    return {"code": recipe_module_source() + "\n\n\n" + R.to_python(body.steps, files)}


def recipe_module_source() -> str:
    """The helpers a generated ``prepare`` function calls, copied from the platform's source."""
    import inspect
    import textwrap

    from app.services import features as F

    parts = [
        "from __future__ import annotations\n\nimport re\nfrom typing import Callable\n\nimport numpy as np\nimport pandas as pd\n",
        f"_CURRENCY = {F._CURRENCY!r}\n_GROUPED = {F._GROUPED!r}\n",
        *(textwrap.dedent(inspect.getsource(o)) for o in (F._clean_number, F.to_number)),
        "\n".join(f"{name} = {getattr(R, name)!r}" for name in (
            "COMPARE", "ARITHMETIC", "UNARY", "AGGREGATIONS", "DATE_PARTS", "CASTS", "FILL", "CASES", "JOINS",
            "_TRUE", "_FALSE", "OPS")),
        *(textwrap.dedent(inspect.getsource(o)) for o in (
            R.RecipeError, R._cols, R._col, R._name, R._number, R._plain, R._to_bool, R._mask, R._apply_step)),
    ]
    return "\n\n".join(parts)
