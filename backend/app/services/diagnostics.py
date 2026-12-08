"""Model diagnostics beyond the test scores.

* **Cut-off** (binary): the probability above which a row is called the positive
  class, chosen on OUT-OF-FOLD training predictions (never the test rows), kept at
  0.5 unless it clearly helps. Stored in the model file and applied by every
  prediction path.
* **Intervals**: 95% bootstrap ranges for the test scores (how much they could move
  with another test sample of the same size).
* **Groups**: scores per value of a chosen column (fairness): rows, primary score,
  how often the positive class is predicted, true-positive rate; and the gaps.
* **Learning curve**: test score after training on growing shares of the training rows.
* **Permutation importance**: how much the test score drops when one RAW column is
  shuffled (model-agnostic, original column names).
* **Partial dependence**: average prediction as one column moves through its range,
  with a few individual rows (ICE).

All inputs are plain arrays / raw frames; everything returned is JSON-safe.
"""
from __future__ import annotations

import logging
import time

import numpy as np
import pandas as pd

from app.services.evaluation import (
    HIGHER_IS_BETTER, PRIMARY_METRIC, _f, classification_metrics, regression_metrics,
)

logger = logging.getLogger(__name__)

RANDOM_STATE = 42
MIN_GAIN = 0.005  # a cut-off other than 0.5 must beat it by this much (out-of-fold f1_macro)
BOOTSTRAPS = 500
INTERVAL_METRICS = {
    "classification": ("accuracy", "balanced_accuracy", "f1_macro", "roc_auc", "log_loss"),
    "regression": ("r2", "rmse", "mae"),
}
MIN_GROUP_ROWS = 5
MAX_GROUPS = 20


# ── Cut-off ─────────────────────────────────────────────────────────────


def _f1_macro(y: np.ndarray, pred: np.ndarray) -> float:
    from sklearn.metrics import f1_score

    return float(f1_score(y, pred, average="macro", zero_division=0))


def choose_threshold(y, oof_proba, fixed: float | None = None) -> dict | None:
    """Cut-off for the positive class from out-of-fold probabilities (binary only).

    ``fixed`` (a user setting) is used as given. Otherwise candidates 0.05..0.95 are
    scored by f1_macro on the out-of-fold rows, the curve is smoothed (mean over
    ±0.02) so a lucky spike can't win, and the best replaces 0.5 only when it is
    clearly better: at least ``MIN_GAIN`` higher AND higher than 0.5 in 95% of
    bootstrap resamples of those rows. Balanced, well-calibrated models keep 0.5.
    """
    y = np.asarray(y).astype(int)
    proba = np.asarray(oof_proba, dtype=float) if oof_proba is not None else None
    if proba is None or proba.ndim != 2 or proba.shape[1] != 2:
        return None
    seen = np.isfinite(proba[:, 1])
    if seen.sum() < 10 or len(np.unique(y[seen])) < 2:
        return None
    y, p = y[seen], proba[seen, 1]
    at_default = _f1_macro(y, (p >= 0.5).astype(int))
    if fixed is not None:
        value = float(fixed)
        return {"value": value, "chosen_by": "user", "metric": "f1_macro",
                "oof_at_default": _f(at_default), "oof_at_value": _f(_f1_macro(y, (p >= value).astype(int)))}
    grid = np.round(np.arange(0.05, 0.951, 0.01), 2)
    scores = np.array([_f1_macro(y, (p >= t).astype(int)) for t in grid])
    smooth = np.convolve(np.pad(scores, 2, mode="edge"), np.ones(5) / 5, mode="valid")
    best = int(np.argmax(smooth))
    t_best = float(grid[best])
    gain = scores[best] - at_default
    wins = None
    if gain >= MIN_GAIN:
        rng = np.random.default_rng(RANDOM_STATE)
        pred_best, pred_default = (p >= t_best).astype(int), (p >= 0.5).astype(int)
        diffs = []
        for _ in range(200):
            idx = rng.integers(0, len(y), len(y))
            diffs.append(_f1_macro(y[idx], pred_best[idx]) - _f1_macro(y[idx], pred_default[idx]))
        wins = float(np.mean(np.asarray(diffs) > 0))
    improved = wins is not None and wins >= 0.95
    value = t_best if improved else 0.5
    return {
        "value": value,
        "chosen_by": "out-of-fold f1_macro" if improved else "default (no clear gain)",
        "metric": "f1_macro", "oof_at_default": _f(at_default),
        "oof_at_value": _f(scores[best] if improved else at_default),
        "best_candidate": t_best, "bootstrap_win_rate": _f(wins),
        "curve": [{"threshold": float(t), "f1_macro": _f(s)} for t, s in zip(grid[::5], scores[::5])],
    }


def apply_threshold(proba, threshold: float) -> np.ndarray:
    return (np.asarray(proba, dtype=float)[:, 1] >= threshold).astype(int)


def threshold_table(y_test, proba_pos, chosen: float) -> dict:
    """Precision / recall / share flagged at each cut-off, on the test rows (for the slider)."""
    from sklearn.metrics import precision_score, recall_score

    y = np.asarray(y_test).astype(int)
    p = np.asarray(proba_pos, dtype=float)
    rows = []
    for t in np.round(np.arange(0.05, 0.951, 0.05), 2).tolist() + [round(float(chosen), 2)]:
        pred = (p >= t).astype(int)
        rows.append({
            "threshold": float(t),
            "precision": _f(precision_score(y, pred, zero_division=0)),
            "recall": _f(recall_score(y, pred, zero_division=0)),
            "flagged_share": _f(pred.mean()),
        })
    rows = sorted({r["threshold"]: r for r in rows}.values(), key=lambda r: r["threshold"])
    at = next(r for r in rows if abs(r["threshold"] - round(float(chosen), 2)) < 1e-9)
    return {"chosen": float(chosen), "at_chosen": at, "table": rows}


# ── Bootstrap intervals ─────────────────────────────────────────────────


def metric_intervals(task: str, y_test, y_pred, y_proba=None, n_classes: int | None = None,
                     n_boot: int = BOOTSTRAPS, seed: int = RANDOM_STATE) -> dict:
    """95% percentile-bootstrap ranges of the main test scores (resampling test rows)."""
    y_test = np.asarray(y_test)
    y_pred = np.asarray(y_pred)
    proba = None if y_proba is None else np.asarray(y_proba, dtype=float)
    n = len(y_test)
    if n < 10:
        return {}
    wanted = INTERVAL_METRICS[task]
    rng = np.random.default_rng(seed)
    samples: dict[str, list[float]] = {m: [] for m in wanted}
    for _ in range(n_boot):
        idx = rng.integers(0, n, n)
        if task == "classification":
            m = classification_metrics(y_test[idx], y_pred[idx], None if proba is None else proba[idx], n_classes)
        else:
            m = regression_metrics(y_test[idx], y_pred[idx])
        for name in wanted:
            if m.get(name) is not None:
                samples[name].append(m[name])
    out = {}
    for name, values in samples.items():
        if len(values) >= n_boot * 0.9:
            lo, hi = np.percentile(values, [2.5, 97.5])
            out[name] = {"low": _f(lo), "high": _f(hi), "level": 0.95}
    return {"method": f"percentile bootstrap over the {n} test rows, {n_boot} resamples", "metrics": out}


# ── Groups (fairness) ───────────────────────────────────────────────────


def group_metrics(task: str, groups, y_test, y_pred, n_classes: int | None = None, positive: int = 1) -> dict | None:
    """Scores per value of ``groups`` (aligned with the test rows), and the largest gaps."""
    g = pd.Series(np.asarray(groups, dtype=object)).map(lambda v: "(missing)" if pd.isna(v) else str(v))
    y_test = np.asarray(y_test)
    y_pred = np.asarray(y_pred)
    counts = g.value_counts()
    keep = counts[counts >= MIN_GROUP_ROWS].index[:MAX_GROUPS]
    if len(keep) < 2:
        return None
    primary = PRIMARY_METRIC[task]
    binary = task == "classification" and (n_classes or 0) == 2
    rows = []
    for value in keep:
        mask = (g == value).to_numpy()
        yt, yp = y_test[mask], y_pred[mask]
        if task == "classification":
            m = classification_metrics(yt, yp, None, n_classes)
        else:
            m = regression_metrics(yt, yp)
        row = {"group": value, "rows": int(mask.sum()), primary: m.get(primary)}
        if task == "classification":
            row["accuracy"] = m.get("accuracy")
        else:
            row["mae"] = m.get("mae")
        if binary:
            row["predicted_positive_rate"] = _f(np.mean(yp == positive))
            actual_pos = yt == positive
            row["true_positive_rate"] = _f(np.mean(yp[actual_pos] == positive)) if actual_pos.any() else None
            actual_neg = ~actual_pos
            row["false_positive_rate"] = _f(np.mean(yp[actual_neg] == positive)) if actual_neg.any() else None
        rows.append(row)

    def gap(key):
        vals = [r[key] for r in rows if r.get(key) is not None]
        return _f(max(vals) - min(vals)) if len(vals) >= 2 else None

    def ratio(key):
        vals = [r[key] for r in rows if r.get(key) is not None]
        return _f(min(vals) / max(vals)) if len(vals) >= 2 and max(vals) > 0 else None

    gaps = {primary: gap(primary)}
    if binary:
        gaps.update({
            "predicted_positive_rate": gap("predicted_positive_rate"),  # demographic parity difference
            "true_positive_rate": gap("true_positive_rate"),  # equal opportunity difference
            "false_positive_rate": gap("false_positive_rate"),
        })
    return {
        "groups": rows,
        "gaps": gaps,
        # Four-fifths rule: the lowest group's positive rate under 80% of the highest is a warning sign.
        "positive_rate_ratio": ratio("predicted_positive_rate") if binary else None,
        "left_out": int(len(counts) - len(keep)),
        "note": f"Groups with fewer than {MIN_GROUP_ROWS} test rows are left out; at most {MAX_GROUPS} groups.",
    }


# ── Learning curve ──────────────────────────────────────────────────────


def learning_curve(make_fitted, X_train: pd.DataFrame, y_train, X_test: pd.DataFrame, y_test, task: str,
                   n_classes: int | None = None, shares=(0.1, 0.25, 0.5, 0.75, 1.0), budget: float = 60.0,
                   predict=None) -> dict | None:
    """Test score after training on the first share of the (shuffled) training rows.

    ``make_fitted(X, y)`` returns a fitted pipeline; ``predict(model, X)`` its class
    or value predictions (default ``model.predict``). Stops when ``budget`` seconds are spent.
    """
    primary = PRIMARY_METRIC[task]
    rng = np.random.default_rng(RANDOM_STATE)
    order = rng.permutation(len(X_train))
    y_arr = np.asarray(y_train)
    points = []
    started = time.monotonic()
    for share in shares:
        n = max(int(round(share * len(X_train))), 10)
        idx = order[:n]
        if task == "classification" and len(np.unique(y_arr[idx])) < 2:
            continue
        try:
            model = make_fitted(X_train.iloc[idx], y_arr[idx])
            pred = predict(model, X_test) if predict else model.predict(X_test)
            train_pred = predict(model, X_train.iloc[idx]) if predict else model.predict(X_train.iloc[idx])
        except Exception as e:  # a tiny share can miss a category or class
            logger.info(f"Learning curve point {share} skipped: {e}")
            continue
        score = (classification_metrics(y_test, pred, None, n_classes) if task == "classification"
                 else regression_metrics(y_test, pred)).get(primary)
        train_score = (classification_metrics(y_arr[idx], train_pred, None, n_classes) if task == "classification"
                       else regression_metrics(y_arr[idx], train_pred)).get(primary)
        points.append({"share": share, "rows": int(n), "test": score, "train": train_score})
        if time.monotonic() - started > budget:
            break
    if len(points) < 2:
        return None
    last, first = points[-1]["test"], points[-2]["test"]
    still_improving = None
    if last is not None and first is not None:
        still_improving = (last - first) > 0.01 if HIGHER_IS_BETTER[primary] else (first - last) > 0.01
    return {"metric": primary, "points": points, "still_improving": still_improving}


# ── Permutation importance ──────────────────────────────────────────────


def permutation_importance(score_fn, X_test: pd.DataFrame, features: list[str], repeats: int = 5,
                           budget: float = 60.0) -> dict | None:
    """Drop in ``score_fn(X)`` (higher is better) when each raw column is shuffled.

    Returns columns sorted by mean drop, with the spread over ``repeats`` shuffles.
    """
    rng = np.random.default_rng(RANDOM_STATE)
    try:
        base = float(score_fn(X_test))
    except Exception as e:
        logger.warning(f"Permutation importance skipped: {e}")
        return None
    started = time.monotonic()
    rows = []
    for col in features:
        if col not in X_test.columns:
            continue
        drops = []
        for _ in range(repeats):
            shuffled = X_test.copy()
            shuffled[col] = rng.permutation(shuffled[col].to_numpy())
            drops.append(base - float(score_fn(shuffled)))
        rows.append({"feature": col, "mean": _f(np.mean(drops)), "std": _f(np.std(drops))})
        if time.monotonic() - started > budget:
            break
    rows.sort(key=lambda r: r["mean"] or 0.0, reverse=True)
    return {"baseline_score": _f(base), "repeats": repeats, "features": rows}


# ── Partial dependence / ICE ────────────────────────────────────────────


def partial_dependence(output_fn, X: pd.DataFrame, columns: list[str], numeric: set[str], grid: int = 20,
                       ice_rows: int = 15) -> list[dict]:
    """Average of ``output_fn(X)`` (one number per row) with one column set to each grid value.

    Numeric columns: ``grid`` quantile points; others: their most common values.
    ``ice`` holds the same curve for a few individual rows.
    """
    out = []
    rng = np.random.default_rng(RANDOM_STATE)
    ice_idx = rng.choice(len(X), size=min(ice_rows, len(X)), replace=False) if len(X) else []
    for col in columns:
        if col not in X.columns:
            continue
        values = X[col].dropna()
        if values.empty:
            continue
        if col in numeric:
            nums = pd.to_numeric(values, errors="coerce").dropna()
            if nums.empty:
                continue
            points = np.unique(np.quantile(nums, np.linspace(0.02, 0.98, grid)))
            kind = "numeric"
        else:
            points = values.astype(object).value_counts().index[:grid].to_numpy()
            kind = "categorical"
        averages, ice = [], [[] for _ in ice_idx]
        for v in points:
            Xv = X.copy()
            Xv[col] = v
            try:
                y = np.asarray(output_fn(Xv), dtype=float)
            except Exception as e:
                logger.info(f"Partial dependence for {col} stopped: {e}")
                break
            averages.append(_f(np.mean(y)))
            for i, r in enumerate(ice_idx):
                ice[i].append(_f(y[r]))
        if len(averages) != len(points):
            continue
        out.append({
            "feature": col, "kind": kind,
            "values": [_f(v) if kind == "numeric" else str(v) for v in points],
            "average": averages, "ice": ice,
        })
    return out
