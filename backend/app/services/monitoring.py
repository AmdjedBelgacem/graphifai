"""Model monitoring: has the input data moved away from training (drift), and does the model
still score as well on new labelled rows (performance)?

Drift compares a *reference* (the training rows the model learnt from, at most
``REFERENCE_ROWS`` of them, seeded) with *current* rows (inputs the model received:
logged predictions in a time window, or an uploaded file):

* numbers: Population Stability Index on the reference's deciles, plus the
  two-sample Kolmogorov-Smirnov test;
* categories / True-False: PSI on the reference's categories (others pooled as
  "(other)", missing as "(missing)") plus a chi-square test of the two count tables;
* the change in the share of missing values;
* the model's own output (prediction drift), the same way.

PSI reading (the usual convention): < 0.1 stable, 0.1-0.25 moderate, >= 0.25 major.
A column is only called drifted when the shift is both large (PSI) and unlikely to
be chance (p < 0.01): with thousands of rows tiny shifts are "significant", with
a few dozen big-looking ones are noise. Fewer than ``MIN_ROWS`` current rows give
no verdict.

Status: "alert" when the prediction or a column the model leans on (top
``KEY_FEATURES`` by importance) has major drift, "warning" for any other drift,
else "ok".

Performance scores the model on labelled rows with the same metrics as training
and compares the primary metric (f1_macro / r2) with the stored test score. A drop
counts when it is larger than ``max(0.05, 2 x cross-validation std)``: smaller
drops are within what a different sample of rows would give anyway.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from app.services.evaluation import (
    HIGHER_IS_BETTER, PRIMARY_METRIC, _f, classification_metrics, regression_metrics,
)

RANDOM_STATE = 42
REFERENCE_ROWS = 2000
MIN_ROWS = 30
BINS = 10
MAX_CATEGORIES = 20
PSI_MODERATE = 0.1
PSI_MAJOR = 0.25
P_VALUE = 0.01
KEY_FEATURES = 5
EPS = 1e-4
OTHER = "(other)"
MISSING = "(missing)"


def sample_rows(df: pd.DataFrame, n: int = REFERENCE_ROWS) -> pd.DataFrame:
    return df if len(df) <= n else df.sample(n, random_state=RANDOM_STATE)


def _psi(ref_share: np.ndarray, cur_share: np.ndarray) -> float:
    r = np.clip(ref_share, EPS, None)
    c = np.clip(cur_share, EPS, None)
    return float(np.sum((c - r) * np.log(c / r)))


def _level(psi: float | None) -> str:
    if psi is None:
        return "unknown"
    return "major" if psi >= PSI_MAJOR else "moderate" if psi >= PSI_MODERATE else "stable"


def _is_numeric(s: pd.Series) -> bool:
    return pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s)


def numeric_drift(ref: pd.Series, cur: pd.Series) -> dict:
    from scipy.stats import ks_2samp

    r = pd.to_numeric(ref, errors="coerce").dropna().to_numpy(float)
    c = pd.to_numeric(cur, errors="coerce").dropna().to_numpy(float)
    if len(r) < 2 or len(c) < 2:
        return {"type": "numeric", "psi": None, "p_value": None, "level": "unknown"}
    if np.unique(r).size <= BINS:
        # Few distinct values (counts, flags, a constant): decile edges would collapse, so
        # compare the values themselves as categories.
        out = categorical_drift(pd.Series(r), pd.Series(c))
        out.update(type="numeric", reference={"mean": _f(r.mean()), "median": _f(np.median(r)), "std": _f(r.std())},
                   current={"mean": _f(c.mean()), "median": _f(np.median(c)), "std": _f(c.std())})
        return out
    edges = np.unique(np.quantile(r, np.linspace(0, 1, BINS + 1)[1:-1]))
    bounds = np.r_[-np.inf, edges, np.inf]
    ref_share = np.histogram(r, bounds)[0] / len(r)
    cur_share = np.histogram(c, bounds)[0] / len(c)
    psi = _psi(ref_share, cur_share)
    ks = ks_2samp(r, c)
    labels = [_edge_label(bounds[i], bounds[i + 1]) for i in range(len(bounds) - 1)]
    return {
        "type": "numeric", "psi": _f(psi), "test": "Kolmogorov-Smirnov", "statistic": _f(ks.statistic),
        "p_value": _f(ks.pvalue),
        "reference": {"mean": _f(r.mean()), "median": _f(np.median(r)), "std": _f(r.std())},
        "current": {"mean": _f(c.mean()), "median": _f(np.median(c)), "std": _f(c.std())},
        "bins": [{"bin": lab, "reference": _f(a), "current": _f(b)} for lab, a, b in zip(labels, ref_share, cur_share)],
    }


def _edge_label(lo: float, hi: float) -> str:
    fmt = lambda v: f"{v:.4g}"  # noqa: E731
    if not np.isfinite(lo):
        return f"< {fmt(hi)}"
    if not np.isfinite(hi):
        return f">= {fmt(lo)}"
    return f"{fmt(lo)} to {fmt(hi)}"


def _as_category(s: pd.Series) -> pd.Series:
    return s.map(lambda v: MISSING if v is None or (isinstance(v, float) and math.isnan(v)) else str(v))


def categorical_drift(ref: pd.Series, cur: pd.Series) -> dict:
    from scipy.stats import chi2_contingency

    r = _as_category(ref)
    c = _as_category(cur)
    keep = list(r.value_counts().index[:MAX_CATEGORIES])
    r = r.where(r.isin(keep), OTHER)
    c = c.where(c.isin(keep), OTHER)
    cats = keep + ([OTHER] if (r == OTHER).any() or (c == OTHER).any() else [])
    rc = r.value_counts().reindex(cats, fill_value=0).to_numpy(float)
    cc = c.value_counts().reindex(cats, fill_value=0).to_numpy(float)
    psi = _psi(rc / rc.sum(), cc / cc.sum())
    table = np.vstack([rc, cc])
    table = table[:, table.sum(axis=0) > 0]
    p = None
    stat = None
    if table.shape[1] >= 2:
        stat, p, _, _ = chi2_contingency(table)
    elif table.shape[1] == 1:
        p = 1.0
    new = sorted(set(_as_category(cur)) - set(_as_category(ref)))[:10]
    return {
        "type": "categorical", "psi": _f(psi), "test": "chi-square", "statistic": _f(stat), "p_value": _f(p),
        "bins": [{"bin": k, "reference": _f(a / rc.sum()), "current": _f(b / cc.sum())}
                 for k, a, b in zip(cats, rc, cc)],
        "unseen_values": new,
    }


def column_drift(ref: pd.Series, cur: pd.Series, kind: str | None = None) -> dict:
    """``kind`` is how the model reads the column (numeric / categorical / text / date); None
    guesses from the values. Numbers written as text ("$1,234", "12%") are parsed first; free
    text is compared by its length; dates always move on, so they are not compared."""
    from app.services.features import to_number

    if kind is None:
        kind = "numeric" if (_is_numeric(ref) or to_number(ref.dropna().astype(str)).notna().mean() > 0.9) else "categorical"
    ref_missing = float(ref.isna().mean()) if len(ref) else 0.0
    cur_missing = float(cur.isna().mean()) if len(cur) else 0.0
    if kind == "date":
        return {"type": "date", "psi": None, "p_value": None, "level": "stable",
                "missing": {"reference": _f(ref_missing), "current": _f(cur_missing)},
                "note": "Dates always move on: not compared (the model reads their calendar parts)."}
    if kind == "numeric":
        out = numeric_drift(_as_number(ref), _as_number(cur))
    elif kind == "text":
        out = numeric_drift(ref.dropna().astype(str).str.len(), cur.dropna().astype(str).str.len())
        out["type"] = "text"
        out["compared"] = "length in characters"
    else:
        out = categorical_drift(ref, cur)
    out["missing"] = {"reference": _f(ref_missing), "current": _f(cur_missing)}
    level = _level(out.get("psi"))
    significant = out.get("p_value") is not None and out["p_value"] < P_VALUE
    out["level"] = level if (level == "stable" or significant) else "stable"
    if out["level"] == "stable" and cur_missing - ref_missing >= 0.1:
        out["level"] = "moderate"
        out["note"] = f"Missing values rose from {ref_missing:.0%} to {cur_missing:.0%}."
    return out


def _as_number(s: pd.Series) -> pd.Series:
    from app.services.features import to_number

    if _is_numeric(s):
        return s
    return to_number(s.map(lambda v: None if v is None else str(v)))


def drift_report(
    reference: pd.DataFrame,
    current: pd.DataFrame,
    features: list[str],
    *,
    ref_pred: list | None = None,
    cur_pred: list | None = None,
    importance: dict[str, float] | None = None,
    kinds: dict[str, str] | None = None,
) -> dict:
    """Compare ``current`` input rows with the ``reference`` (training) rows, column by column.
    ``kinds``: how the model reads each column (see ``column_drift``)."""
    n = len(current)
    base = {
        "method": ("Population Stability Index (reference deciles / categories) with a Kolmogorov-Smirnov "
                   f"or chi-square test; drifted = PSI >= {PSI_MODERATE} and p < {P_VALUE}."),
        "reference_rows": int(len(reference)), "current_rows": int(n),
        "thresholds": {"moderate": PSI_MODERATE, "major": PSI_MAJOR, "p_value": P_VALUE},
    }
    if n < MIN_ROWS:
        return {**base, "status": "insufficient", "features": [], "prediction": None,
                "summary": f"{n} rows is too few to judge drift (need at least {MIN_ROWS})."}

    ranked = sorted(importance.items(), key=lambda kv: -abs(kv[1] or 0)) if importance else []
    key = {name for name, _ in ranked[:KEY_FEATURES]}
    rows = []
    for col in features:
        if col not in reference.columns:
            continue
        cur = current[col] if col in current.columns else pd.Series([None] * n, dtype=object)
        info = column_drift(reference[col], cur, (kinds or {}).get(col))
        info["column"] = col
        info["importance"] = _f(importance.get(col)) if importance else None
        info["key_feature"] = col in key
        if col not in current.columns:
            info["level"] = "major"
            info["note"] = "The column is missing from the new rows."
        rows.append(info)
    order = {"major": 0, "moderate": 1, "stable": 2, "unknown": 3}
    rows.sort(key=lambda r: (order[r["level"]], -(r["psi"] or 0)))

    prediction = None
    if ref_pred is not None and cur_pred is not None and len(cur_pred):
        prediction = column_drift(pd.Series(ref_pred), pd.Series(cur_pred),
                                  "numeric" if _is_numeric(pd.Series(ref_pred).dropna()) else "categorical")

    drifted = [r for r in rows if r["level"] in ("major", "moderate")]
    alert = (prediction is not None and prediction["level"] == "major") or any(
        r["level"] == "major" and (r["key_feature"] or not key) for r in rows)
    status = "alert" if alert else "warning" if drifted or (prediction and prediction["level"] != "stable") else "ok"
    parts = []
    if drifted:
        names = ", ".join(f"'{r['column']}' ({r['level']}, PSI {r['psi']:.2f})" for r in drifted[:4] if r["psi"] is not None)
        parts.append(f"{len(drifted)} of {len(rows)} columns drifted" + (f": {names}" if names else "."))
    else:
        parts.append(f"No column drifted ({len(rows)} checked).")
    if prediction is not None:
        parts.append(f"Predictions: {prediction['level']} (PSI {prediction['psi'] or 0:.2f}).")
    return {**base, "status": status, "features": rows, "prediction": prediction,
            "drifted": [r["column"] for r in drifted], "summary": " ".join(parts)}


def performance_report(task: str, y_true: list, y_pred: list, *, class_labels: list[str] | None = None,
                       proba: np.ndarray | None = None, stored: dict | None = None,
                       cv: dict | None = None) -> dict:
    """Score labelled new rows and compare the primary metric with the stored test score."""
    n = len(y_true)
    if task == "classification":
        labels = list(class_labels or sorted({str(v) for v in y_true} | {str(v) for v in y_pred}))
        index = {lab: i for i, lab in enumerate(labels)}
        known = [i for i, v in enumerate(y_true) if str(v) in index]
        unseen = n - len(known)
        yt = np.array([index[str(y_true[i])] for i in known])
        yp = np.array([index.get(str(y_pred[i]), -1) for i in known])
        ok = yp >= 0
        yt, yp = yt[ok], yp[ok]
        pr = None if proba is None else np.asarray(proba)[known][ok]
        current = classification_metrics(yt, yp, pr, len(labels)) if len(yt) else {}
    else:
        yt = np.asarray(y_true, dtype=float)
        yp = np.asarray(y_pred, dtype=float)
        ok = np.isfinite(yt) & np.isfinite(yp)
        unseen = int((~ok).sum())
        current = regression_metrics(yt[ok], yp[ok]) if ok.sum() else {}

    primary = PRIMARY_METRIC[task]
    stored = {k: v for k, v in (stored or {}).items() if isinstance(v, (int, float))}
    cv_std = (((cv or {}).get("metrics") or {}).get(primary) or {}).get("std")
    tolerance = max(0.05, 2 * (cv_std or 0))
    before = stored.get(primary)
    now = current.get(primary)
    change = None if before is None or now is None else now - before
    degraded = change is not None and (change if HIGHER_IS_BETTER[primary] else -change) < -tolerance
    if n < MIN_ROWS:
        status = "insufficient"
        summary = f"{n} labelled rows is too few to judge performance (need at least {MIN_ROWS})."
    elif now is None:
        status = "insufficient"
        summary = "No row could be scored."
    else:
        status = "alert" if degraded else "ok"
        if before is None:
            summary = f"{primary} on {n} new rows: {now:.3f}."
        else:
            summary = (f"{primary} on {n} new rows: {now:.3f} vs {before:.3f} at training "
                       f"({change:+.3f}; tolerance {tolerance:.3f}).")
            summary += " The model has degraded: retrain it on recent data." if degraded else " Within the expected range."
    comparison = [
        {"metric": k, "training": _f(stored.get(k)), "current": _f(v),
         "change": None if stored.get(k) is None else _f(v - stored[k]),
         "higher_is_better": HIGHER_IS_BETTER.get(k)}
        for k, v in current.items()
    ]
    return {
        "status": status, "rows": int(n), "unscored_rows": int(unseen), "primary_metric": primary,
        "training": _f(before), "current": _f(now), "change": _f(change), "tolerance": _f(tolerance),
        "degraded": bool(degraded), "metrics": comparison, "summary": summary,
        "method": "Same metrics as training; a drop larger than max(0.05, 2 x cross-validation std) counts.",
    }


def jsonable(obj: Any) -> Any:
    from app.services.profiling import clean_json

    return clean_json(obj)
