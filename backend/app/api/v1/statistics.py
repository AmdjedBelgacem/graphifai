"""Statistics: hypothesis tests on a dataset, A/B tests, sample sizes, comparing two models."""
from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RBACRequire, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.membership import Membership
from app.models.model import Model
from app.models.workspace import Workspace
from app.services import statistics as S

router = APIRouter()


class CompareRequest(BaseModel):
    dataset_id: uuid.UUID
    column: str
    by: str


class ABDatasetRequest(BaseModel):
    dataset_id: uuid.UUID
    variant_column: str
    metric_column: str
    # conversion: the metric is yes/no (1/0, true/false, or `success_value`); mean: the metric is a number.
    kind: Literal["conversion", "mean"] = "conversion"
    success_value: str | None = None


class ABCountsRequest(BaseModel):
    visitors_a: int = Field(..., gt=0)
    conversions_a: int = Field(..., ge=0)
    visitors_b: int = Field(..., gt=0)
    conversions_b: int = Field(..., ge=0)


class SampleSizeRequest(BaseModel):
    kind: Literal["proportion", "mean"]
    alpha: float = Field(default=0.05, gt=0, lt=0.5)
    power: float = Field(default=0.8, ge=0.5, lt=1)
    baseline_rate: float | None = None
    minimum_effect: float
    relative: bool = False
    std: float | None = None
    ratio: float = Field(default=1.0, gt=0, le=10)


class ModelPairRequest(BaseModel):
    model_a: uuid.UUID
    model_b: uuid.UUID


def _fail(e: Exception):
    raise HTTPException(status_code=422, detail=str(e))


async def _frame(dataset_id, workspace, db):
    from app.api.v1.datasets import _dataset_frame

    return (await _dataset_frame(dataset_id, workspace, db))[1]


@router.post("/compare", summary="Test whether two columns are related",
             description="Picks the test from the column kinds: Welch's t / Mann-Whitney (number by two groups), "
                         "Welch's ANOVA / Kruskal-Wallis with Holm-corrected pairs (3+ groups), chi-square or "
                         "Fisher's exact (categories), Pearson / Spearman (two numbers). Returns effect sizes, "
                         "confidence intervals and a plain sentence.")
async def compare_columns(
    body: CompareRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    df = await _frame(body.dataset_id, workspace, db)
    try:
        return await run_in_threadpool(S.compare, df, body.column, body.by)
    except S.StatsError as e:
        _fail(e)


def _conversion_counts(df, variant_column: str, metric_column: str, success_value: str | None):
    from app.services.features import to_number

    data = df[[variant_column, metric_column]].dropna()
    variants = sorted(data[variant_column].astype(str).unique())
    if len(variants) != 2:
        raise S.StatsError(f"'{variant_column}' needs exactly two values (A and B); found {len(variants)}.")
    metric = data[metric_column]
    if success_value is not None:
        success = metric.astype(str) == success_value
    else:
        lowered = metric.astype(str).str.strip().str.lower()
        numbers = to_number(metric)
        if lowered.isin(["true", "false", "yes", "no"]).all():
            success = lowered.isin(["true", "yes"])
        elif numbers.notna().all() and set(numbers.unique()) <= {0.0, 1.0}:
            success = numbers == 1
        else:
            raise S.StatsError(f"'{metric_column}' isn't yes/no or 1/0: say which value counts as a conversion.")
    counts = []
    for v in variants:
        mask = data[variant_column].astype(str) == v
        counts.append((int(mask.sum()), int(success[mask].sum())))
    return variants, counts


@router.post("/ab", summary="A/B test from a dataset's variant and outcome columns")
async def ab_from_dataset(
    body: ABDatasetRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    df = await _frame(body.dataset_id, workspace, db)
    for c in (body.variant_column, body.metric_column):
        if c not in df.columns:
            raise HTTPException(status_code=422, detail=f"No column named '{c}'.")
    try:
        if body.kind == "mean":
            return await run_in_threadpool(S.ab_means, df[body.metric_column], df[body.variant_column])
        variants, ((na, xa), (nb, xb)) = _conversion_counts(df, body.variant_column, body.metric_column,
                                                            body.success_value)
        result = S.ab_conversion(na, xa, nb, xb)
        result["variant_names"] = {"A": variants[0], "B": variants[1]}
        return result
    except S.StatsError as e:
        _fail(e)


@router.post("/ab/counts", summary="A/B test from visitor and conversion counts")
async def ab_from_counts(
    body: ABCountsRequest,
    workspace: Workspace = Depends(resolve_workspace),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    try:
        return S.ab_conversion(body.visitors_a, body.conversions_a, body.visitors_b, body.conversions_b)
    except S.StatsError as e:
        _fail(e)


@router.post("/sample-size", summary="Rows needed per group to detect an effect")
async def sample_size(
    body: SampleSizeRequest,
    workspace: Workspace = Depends(resolve_workspace),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    try:
        return S.sample_size(**body.model_dump())
    except S.StatsError as e:
        _fail(e)


@router.post("/models", summary="Is one model really better than another?",
             description="Corrected resampled t-test on the two models' cross-validation fold scores. The models "
                         "must be trained on the same dataset and target with the same number of folds.")
async def compare_two_models(
    body: ModelPairRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> dict:
    from app.services.evaluation import HIGHER_IS_BETTER, PRIMARY_METRIC

    models = []
    for model_id in (body.model_a, body.model_b):
        m = await db.get(Model, model_id)
        if not m or m.workspace_id != workspace.id:
            raise HTTPException(status_code=404, detail="Model not found")
        models.append(m)
    a, b = models
    if (a.training_dataset_id, a.target_column) != (b.training_dataset_id, b.target_column):
        raise HTTPException(status_code=422, detail="Both models must be trained on the same dataset and target.")
    ev_a, ev_b = a.evaluation or {}, b.evaluation or {}
    task = ev_a.get("task")
    if not task or task != ev_b.get("task"):
        raise HTTPException(status_code=422, detail="Both models need a stored evaluation of the same task.")
    metric = PRIMARY_METRIC[task]
    folds_a = ((ev_a.get("cross_validation") or {}).get("metrics") or {}).get(metric, {}).get("values")
    folds_b = ((ev_b.get("cross_validation") or {}).get("metrics") or {}).get(metric, {}).get("values")
    if not folds_a or not folds_b:
        raise HTTPException(status_code=422, detail="Both models need cross-validation scores; retrain them.")
    split = ev_a.get("split") or {}
    if split.get("train_rows") != (ev_b.get("split") or {}).get("train_rows") or len(folds_a) != len(folds_b):
        raise HTTPException(status_code=422, detail="The models were cross-validated on different rows or fold "
                                                    "counts (different test share or folds): their scores can't be paired.")
    try:
        result = S.compare_models(
            folds_a, folds_b, n_train=int(split.get("train_rows", 1)) * (len(folds_a) - 1) // len(folds_a),
            n_test=int(split.get("train_rows", 1)) // len(folds_a), metric=metric,
            higher_is_better=HIGHER_IS_BETTER[metric], name_a=f"{a.name} v{a.version}", name_b=f"{b.name} v{b.version}",
        )
    except S.StatsError as e:
        _fail(e)
    return result
