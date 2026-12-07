"""SHAP views (global, waterfall, summary, dependence) on top of ``inference``.

All values are per original input column, in the model's output space
(target units for regression; probability or log-odds for classification —
reported as ``output_space``).
"""
from __future__ import annotations

from io import BytesIO

import numpy as np
import pandas as pd

from app.models.dataset import Dataset
from app.models.model import Model
from app.services import inference
from app.services.inference import LoadedModel
from app.services.storage import StorageService

MAX_WATERFALL_ITEMS = 20


async def load_model_artifacts(model: Model) -> LoadedModel:
    return await inference.load_model(model)


async def load_dataset_sample(model: Model, n_samples: int = 100, features: list[str] | None = None) -> pd.DataFrame:
    """First ``n_samples`` rows of the training dataset, raw (no encoding)."""
    from app.db.session import async_session_factory

    async with async_session_factory() as db:
        dataset = await db.get(Dataset, model.training_dataset_id)
    if not dataset:
        raise ValueError("Training dataset not found")

    file_bytes = await StorageService().download(dataset.s3_key)
    fmt = (dataset.file_format or "csv").lower()
    if fmt == "csv":
        df = pd.read_csv(BytesIO(file_bytes))
    elif fmt == "parquet":
        df = pd.read_parquet(BytesIO(file_bytes))
    elif fmt in ("xlsx", "xls"):
        df = pd.read_excel(BytesIO(file_bytes))
    elif fmt == "json":
        df = pd.read_json(BytesIO(file_bytes))
    else:
        raise ValueError(f"Unsupported format: {fmt}")

    if features is None:
        features = [c for c in (model.feature_columns or []) if c != model.target_column]
    if getattr(model, "date_column", None) and model.date_column in df.columns:
        # Forecast models: the latest dates (early rows have no lag history).
        order = pd.to_datetime(df[model.date_column], errors="coerce", format="mixed").sort_values(kind="stable").index
        df = df.loc[order].tail(n_samples)
    return df[[f for f in features if f in df.columns]].head(n_samples).reset_index(drop=True)


async def ensure_background(model: Model, lm: LoadedModel) -> LoadedModel:
    """Models saved without reference rows borrow them from the training dataset."""
    if lm.background is None:
        try:
            sample = await load_dataset_sample(model, n_samples=100, features=lm.features)
            if len(sample):
                lm.background = sample
        except Exception:
            pass
    return lm


def _numeric_or_none(value) -> float | None:
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if np.isfinite(f) else None


def _meta(explanation: inference.Explanation) -> dict:
    return {"explained_class": explanation.explained_class, "output_space": explanation.output_space}


def compute_global(lm: LoadedModel, X_raw: pd.DataFrame, background: pd.DataFrame | None = None) -> dict:
    X = inference.prepare_input(lm, X_raw, require_all=False)
    explanation = inference.explain(lm, X, background=background, per_row_predicted_class=True)
    global_shap = dict(sorted(explanation.mean_abs().items(), key=lambda kv: kv[1], reverse=True))
    samples = [
        {
            "features": {f: inference.to_jsonable(X_raw.iloc[i].get(f)) for f in lm.features},
            "values": explanation.row(i),
        }
        for i in range(min(5, len(X_raw)))
    ]
    return {"global": global_shap, "samples": samples, **_meta(explanation)}


def compute_waterfall(lm: LoadedModel, row_raw: pd.DataFrame, background: pd.DataFrame | None = None) -> dict:
    """Explain one row (``row_raw`` has exactly one row) for its predicted class."""
    X = inference.prepare_input(lm, row_raw, require_all=False)
    explanation = inference.explain(lm, X, background=background, per_row_predicted_class=True)
    contributions = [
        {
            "feature": f,
            "value": _numeric_or_none(row_raw.iloc[0].get(f)),
            "input_value": inference.to_jsonable(row_raw.iloc[0].get(f)),
            "shap_value": float(v),
            "abs_shap": abs(float(v)),
        }
        for f, v in explanation.row(0).items()
    ]
    contributions.sort(key=lambda c: c["abs_shap"], reverse=True)
    if len(contributions) > MAX_WATERFALL_ITEMS:
        # Keep the chart additive: fold the tail into one "other" bar.
        head, tail = contributions[: MAX_WATERFALL_ITEMS - 1], contributions[MAX_WATERFALL_ITEMS - 1 :]
        rest = sum(c["shap_value"] for c in tail)
        head.append({
            "feature": f"{len(tail)} other features", "value": None, "input_value": None,
            "shap_value": rest, "abs_shap": abs(rest),
        })
        contributions = head
    base = float(explanation.base_values[0])
    prediction = inference.predict(lm, X)
    return {
        "base_value": base,
        "contributions": contributions,
        "prediction": base + float(explanation.values[0].sum()),
        "predicted": prediction.values[0],
        **_meta(explanation),
    }


def compute_summary(
    lm: LoadedModel, X_raw: pd.DataFrame, background: pd.DataFrame | None = None, class_label: str | None = None
) -> dict:
    X = inference.prepare_input(lm, X_raw, require_all=False)
    explanation = inference.explain(lm, X, background=background, class_label=class_label)
    summary = []
    for j, feat in enumerate(explanation.features):
        vals = explanation.values[:, j]
        raw = X_raw[feat] if feat in X_raw.columns else pd.Series([None] * len(X_raw))
        summary.append({
            "feature": feat,
            "mean_abs_shap": float(np.abs(vals).mean()),
            "std_shap": float(vals.std()),
            "min_shap": float(vals.min()),
            "max_shap": float(vals.max()),
            # Numeric values for colouring; categorical columns have no scale.
            "values": [_numeric_or_none(v) for v in raw.tolist()] if feat in lm.numeric_features else [None] * len(vals),
            "shap_values": vals.tolist(),
        })
    summary.sort(key=lambda x: x["mean_abs_shap"], reverse=True)
    return {"features": summary[:20], **_meta(explanation)}


def _plot_axis(lm: LoadedModel, X_raw: pd.DataFrame, feat: str) -> tuple[list[float | None], list[str] | None]:
    """Numeric x-values for a column; categories become positions 0..k-1."""
    raw = X_raw[feat] if feat in X_raw.columns else pd.Series([None] * len(X_raw))
    if feat in lm.numeric_features:
        return [_numeric_or_none(v) for v in raw.tolist()], None
    categories = sorted({str(v) for v in raw.dropna().tolist()})
    index = {c: i for i, c in enumerate(categories)}
    return [float(index[str(v)]) if pd.notna(v) else None for v in raw.tolist()], categories


def compute_dependence(
    lm: LoadedModel,
    X_raw: pd.DataFrame,
    feature_x: str,
    feature_interaction: str | None = None,
    background: pd.DataFrame | None = None,
    class_label: str | None = None,
) -> dict:
    if feature_x not in lm.features:
        raise inference.InputError(f"Unknown feature: {feature_x}")
    X = inference.prepare_input(lm, X_raw, require_all=False)
    explanation = inference.explain(lm, X, background=background, class_label=class_label)
    j = explanation.features.index(feature_x)
    xs, x_categories = _plot_axis(lm, X_raw, feature_x)
    inter, inter_categories = (None, None)
    if feature_interaction and feature_interaction in lm.features:
        inter, inter_categories = _plot_axis(lm, X_raw, feature_interaction)

    points = []
    for i in range(len(X_raw)):
        if xs[i] is None:
            continue
        point = {"feature_value": xs[i], "shap_value": float(explanation.values[i, j])}
        if inter is not None and inter[i] is not None:
            point["interaction_value"] = inter[i]
        points.append(point)
    return {
        "feature_x": feature_x,
        "feature_interaction": feature_interaction if inter is not None else None,
        "x_categories": x_categories,
        "interaction_categories": inter_categories,
        "points": points,
        **_meta(explanation),
    }
