"""Held-out evaluation, a baseline to beat, cross-validation and conformal ranges.

Everything here is computed on data the final model never trained on:

* **test**: the held-out split, scored once with the final model;
* **baseline**: a model that ignores every feature (most frequent class, or
  the training mean) scored on the same test rows — the bar to clear;
* **cross_validation**: per-metric mean and spread over K folds of the
  training split (shuffled; time-ordered for forecasting);
* **conformal** (regression): prediction ranges from out-of-fold residuals,
  with their actual coverage measured on the test rows.

Curves are thinned to at most ``MAX_POINTS`` points so the JSON stays small.
"""
from __future__ import annotations

import logging
import math

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

MAX_POINTS = 100
MAX_SCATTER = 300
CONFORMAL_LEVELS = (0.8, 0.9, 0.95)


def _f(value) -> float | None:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def _thin(*arrays: np.ndarray, limit: int = MAX_POINTS) -> list[np.ndarray]:
    n = len(arrays[0])
    if n <= limit:
        return list(arrays)
    idx = np.unique(np.linspace(0, n - 1, limit).round().astype(int))
    return [a[idx] for a in arrays]


# ── Metrics ─────────────────────────────────────────────────────────────


def classification_metrics(y_true, y_pred, y_proba=None, n_classes: int | None = None) -> dict:
    """Scalar scores. ``y_true``/``y_pred`` are class indices 0..k-1."""
    from sklearn.metrics import (
        accuracy_score, average_precision_score, balanced_accuracy_score, brier_score_loss,
        f1_score, log_loss, matthews_corrcoef, precision_score, recall_score, roc_auc_score,
    )

    y_true = np.asarray(y_true).astype(int)
    y_pred = np.asarray(y_pred).astype(int)
    k = n_classes or int(max(y_true.max(), y_pred.max()) + 1)
    m = {
        "accuracy": accuracy_score(y_true, y_pred),
        "balanced_accuracy": balanced_accuracy_score(y_true, y_pred),
        "precision_macro": precision_score(y_true, y_pred, average="macro", zero_division=0),
        "recall_macro": recall_score(y_true, y_pred, average="macro", zero_division=0),
        "f1_macro": f1_score(y_true, y_pred, average="macro", zero_division=0),
        "f1_weighted": f1_score(y_true, y_pred, average="weighted", zero_division=0),
        "mcc": matthews_corrcoef(y_true, y_pred),
    }
    if y_proba is not None:
        proba = np.clip(np.asarray(y_proba, dtype=float), 1e-15, 1 - 1e-15)
        labels = list(range(k))
        try:
            m["log_loss"] = log_loss(y_true, proba, labels=labels)
        except ValueError:
            pass
        if len(np.unique(y_true)) >= 2:
            try:
                if k == 2:
                    m["roc_auc"] = roc_auc_score(y_true, proba[:, 1])
                    m["average_precision"] = average_precision_score(y_true, proba[:, 1])
                    m["brier"] = brier_score_loss(y_true, proba[:, 1])
                elif len(np.unique(y_true)) == k:
                    m["roc_auc"] = roc_auc_score(y_true, proba, multi_class="ovr", average="macro", labels=labels)
            except ValueError:
                pass
    return {key: _f(v) for key, v in m.items() if _f(v) is not None}


def regression_metrics(y_true, y_pred) -> dict:
    from sklearn.metrics import (
        explained_variance_score, mean_absolute_error, mean_squared_error, median_absolute_error, r2_score,
    )

    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    m = {
        "rmse": math.sqrt(mean_squared_error(y_true, y_pred)),
        "mae": mean_absolute_error(y_true, y_pred),
        "median_ae": median_absolute_error(y_true, y_pred),
        "r2": r2_score(y_true, y_pred) if len(y_true) > 1 else None,
        "explained_variance": explained_variance_score(y_true, y_pred) if len(y_true) > 1 else None,
    }
    # Percentage error only means something when every actual value has the
    # same sign and none is close to zero (prices, counts, durations ...).
    abs_true = np.abs(y_true)
    same_sign = np.all(y_true > 0) or np.all(y_true < 0)
    if len(y_true) and same_sign and abs_true.min() >= 0.05 * np.median(abs_true):
        m["mape"] = float(np.mean(np.abs((y_true - y_pred) / y_true)))
    return {key: _f(v) for key, v in m.items() if _f(v) is not None}


# Which way is better, for the UI and for "beats the baseline".
HIGHER_IS_BETTER = {
    "accuracy": True, "balanced_accuracy": True, "precision_macro": True, "recall_macro": True,
    "f1_macro": True, "f1_weighted": True, "mcc": True, "roc_auc": True, "average_precision": True,
    "log_loss": False, "brier": False,
    "rmse": False, "mae": False, "median_ae": False, "mape": False, "r2": True, "explained_variance": True,
}
PRIMARY_METRIC = {"classification": "f1_macro", "regression": "r2"}


# ── Plots ───────────────────────────────────────────────────────────────


def _classification_plots(y_true, y_pred, y_proba, class_labels: list[str]) -> dict:
    from sklearn.metrics import confusion_matrix, precision_recall_curve, roc_curve

    k = len(class_labels)
    y_true = np.asarray(y_true).astype(int)
    out: dict = {
        "confusion_matrix": {
            "labels": class_labels,
            "matrix": confusion_matrix(y_true, np.asarray(y_pred).astype(int), labels=list(range(k))).tolist(),
        },
        "per_class": [],
    }
    from sklearn.metrics import precision_recall_fscore_support

    p, r, f, s = precision_recall_fscore_support(
        y_true, np.asarray(y_pred).astype(int), labels=list(range(k)), zero_division=0
    )
    out["per_class"] = [
        {"label": class_labels[i], "precision": _f(p[i]), "recall": _f(r[i]), "f1": _f(f[i]), "support": int(s[i])}
        for i in range(k)
    ]
    if y_proba is None:
        return out

    proba = np.asarray(y_proba, dtype=float)
    # One curve per class (one-vs-rest); binary problems show the positive class.
    classes = [1] if k == 2 else list(range(min(k, 10)))
    roc, pr = [], []
    for c in classes:
        positives = (y_true == c).astype(int)
        if positives.min() == positives.max():
            continue
        fpr, tpr, _ = roc_curve(positives, proba[:, c])
        fpr, tpr = _thin(fpr, tpr)
        roc.append({"label": class_labels[c], "fpr": fpr.tolist(), "tpr": tpr.tolist()})
        prec, rec, _ = precision_recall_curve(positives, proba[:, c])
        rec, prec = _thin(rec[::-1], prec[::-1])
        pr.append({
            "label": class_labels[c], "recall": rec.tolist(), "precision": prec.tolist(),
            "prevalence": _f(positives.mean()),
        })
    out["roc_curves"] = roc
    out["pr_curves"] = pr
    out["calibration"] = _calibration(y_true, proba, k)
    return out


def _calibration(y_true: np.ndarray, proba: np.ndarray, k: int, bins: int = 10) -> dict:
    """Reliability: in each band of predicted probability, how often it was right.

    Binary: probability of the positive class vs. how often it was positive.
    Multiclass: top-class confidence vs. how often the top class was correct.
    """
    if k == 2:
        conf, hit, kind = proba[:, 1], (y_true == 1).astype(float), "positive class"
    else:
        conf, hit, kind = proba.max(axis=1), (proba.argmax(axis=1) == y_true).astype(float), "top class"
    edges = np.linspace(0, 1, bins + 1)
    which = np.clip(np.digitize(conf, edges[1:-1]), 0, bins - 1)
    points = []
    for b in range(bins):
        mask = which == b
        if mask.sum() == 0:
            continue
        points.append({
            "predicted": _f(conf[mask].mean()), "observed": _f(hit[mask].mean()), "count": int(mask.sum()),
        })
    # Expected calibration error: average gap, weighted by how many rows fall in each band.
    ece = sum(p["count"] * abs(p["predicted"] - p["observed"]) for p in points) / max(len(conf), 1)
    return {"kind": kind, "points": points, "ece": _f(ece)}


def _regression_plots(y_true, y_pred) -> dict:
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    resid = y_true - y_pred
    rng = np.random.default_rng(0)
    idx = np.arange(len(y_true)) if len(y_true) <= MAX_SCATTER else np.sort(rng.choice(len(y_true), MAX_SCATTER, replace=False))
    counts, edges = np.histogram(resid, bins=min(30, max(5, len(resid) // 5)))
    return {
        "scatter": {
            "actual": y_true[idx].tolist(), "predicted": y_pred[idx].tolist(), "residual": resid[idx].tolist(),
        },
        "residual_histogram": {"edges": edges.tolist(), "counts": counts.tolist()},
        "residual_summary": {
            "mean": _f(resid.mean()), "std": _f(resid.std()),
            "skew": _f(pd.Series(resid).skew()) if len(resid) > 2 else None,
        },
    }


# ── Cross-validation and conformal ranges ───────────────────────────────


def _splitter(task: str, n_folds: int, time_ordered: bool, seed: int):
    from sklearn.model_selection import KFold, StratifiedKFold, TimeSeriesSplit

    if time_ordered:
        return TimeSeriesSplit(n_splits=n_folds)
    if task == "classification":
        return StratifiedKFold(n_splits=n_folds, shuffle=True, random_state=seed)
    return KFold(n_splits=n_folds, shuffle=True, random_state=seed)


def cross_validate(pipeline, X: pd.DataFrame, y: pd.Series, task: str, folds: int, *, fit_params: dict | None = None,
                   time_ordered: bool = False, seed: int = 42, n_classes: int | None = None) -> dict:
    """Fit one clone per fold; score each fold; keep out-of-fold predictions.

    Returns ``{"folds", "metrics": {name: {"mean", "std", "values"}}, "oof_pred"[, "oof_proba"]}``
    (``oof_pred`` is NaN for rows never held out, e.g. the first time-ordered fold).
    """
    from sklearn.base import clone

    n_folds = min(int(folds), len(X) // 2)
    if task == "classification":
        n_folds = min(n_folds, int(pd.Series(y).value_counts().min()))
    if n_folds < 2:
        return {}

    y_arr = np.asarray(y)
    oof = np.full(len(X), np.nan)
    oof_proba = np.full((len(X), n_classes), np.nan) if (task == "classification" and n_classes) else None
    per_fold: list[dict] = []
    weights = (fit_params or {}).get("model__sample_weight")
    try:
        for train_idx, test_idx in _splitter(task, n_folds, time_ordered, seed).split(X, y_arr):
            model = clone(pipeline)
            params = {}
            if weights is not None:
                params["model__sample_weight"] = np.asarray(weights)[train_idx]
            model.fit(X.iloc[train_idx], y_arr[train_idx], **params)
            pred = model.predict(X.iloc[test_idx])
            oof[test_idx] = pred
            if task == "classification":
                proba = model.predict_proba(X.iloc[test_idx]) if hasattr(model, "predict_proba") else None
                if proba is not None and n_classes and proba.shape[1] != n_classes:
                    proba = None  # a fold missed a class
                if proba is not None and oof_proba is not None:
                    oof_proba[test_idx] = proba
                per_fold.append(classification_metrics(y_arr[test_idx], pred, proba, n_classes))
            else:
                per_fold.append(regression_metrics(y_arr[test_idx], pred))
    except Exception as e:
        logger.warning(f"Cross-validation failed: {e}")
        return {}

    names = sorted(set().union(*per_fold)) if per_fold else []
    metrics = {}
    for name in names:
        values = [fold[name] for fold in per_fold if name in fold]
        if len(values) == len(per_fold):
            metrics[name] = {"mean": _f(np.mean(values)), "std": _f(np.std(values)), "values": values}
    out = {"folds": len(per_fold), "metrics": metrics, "oof_pred": oof}
    if oof_proba is not None and np.isfinite(oof_proba).any():
        out["oof_proba"] = oof_proba
    return out


def conformal_ranges(y_train, oof_pred: np.ndarray, y_test, test_pred) -> dict | None:
    """Split-conformal widths from out-of-fold absolute residuals.

    For level L the half-width is the ceil((n+1)L)/n quantile of |y - ŷ_oof|,
    which gives at least L coverage for new rows exchangeable with training
    rows. The coverage actually achieved on the test rows is reported too.
    """
    y_train = np.asarray(y_train, dtype=float)
    mask = np.isfinite(oof_pred)
    scores = np.abs(y_train[mask] - oof_pred[mask])
    n = len(scores)
    if n < 20:
        return None
    y_test = np.asarray(y_test, dtype=float)
    test_pred = np.asarray(test_pred, dtype=float)
    levels = []
    for level in CONFORMAL_LEVELS:
        q_level = min(1.0, math.ceil((n + 1) * level) / n)
        width = float(np.quantile(scores, q_level, method="higher"))
        covered = float(np.mean(np.abs(y_test - test_pred) <= width)) if len(y_test) else None
        levels.append({"level": level, "half_width": _f(width), "test_coverage": _f(covered)})
    return {
        "method": "split conformal on out-of-fold residuals",
        "calibration_rows": n,
        "levels": levels,
    }


def interval_for(conformal: dict | None, value: float | None, level: float = 0.9) -> dict | None:
    """``{"lower", "upper", "level"}`` around a prediction, or None."""
    if not conformal or value is None:
        return None
    match = next((l for l in conformal.get("levels", []) if abs(l["level"] - level) < 1e-9), None)
    if not match or match.get("half_width") is None:
        return None
    w = match["half_width"]
    return {"lower": value - w, "upper": value + w, "level": level}


# ── Baseline ────────────────────────────────────────────────────────────


def baseline(task: str, y_train, y_test, n_classes: int | None = None) -> dict:
    """Score of a model that ignores every feature, on the same test rows."""
    from sklearn.dummy import DummyClassifier, DummyRegressor

    dummy_X_train = np.zeros((len(y_train), 1))
    dummy_X_test = np.zeros((len(y_test), 1))
    if task == "classification":
        model = DummyClassifier(strategy="prior").fit(dummy_X_train, y_train)
        proba = np.zeros((len(y_test), n_classes or len(model.classes_)))
        proba[:, model.classes_.astype(int)] = model.predict_proba(dummy_X_test)
        metrics = classification_metrics(y_test, model.predict(dummy_X_test), proba, n_classes)
        description = "Always predicts the most common class (probabilities = class frequencies)"
    else:
        model = DummyRegressor(strategy="mean").fit(dummy_X_train, y_train)
        metrics = regression_metrics(y_test, model.predict(dummy_X_test))
        description = "Always predicts the training average"
    return {"description": description, "metrics": metrics}


def naive_baseline(y_test, naive_pred, y_train, horizon: int, season_lag: int | None = None) -> dict:
    """Forecasting baseline: repeat the value ``horizon`` steps earlier, or (``season_lag``) the
    value one whole season earlier when that was more accurate on the training rows.

    Beating the training average is easy on a trending series; beating the
    last known value (or last season's) is what makes a forecast worth having.
    """
    pred = np.asarray(naive_pred, dtype=float)
    pred = np.where(np.isfinite(pred), pred, float(np.mean(y_train)))
    if season_lag:
        description = (f"Repeats the value one season ({season_lag} steps) earlier (seasonal naive forecast; "
                       "more accurate than the plain naive one on the training rows)")
    else:
        description = f"Repeats the value {horizon} step{'s' if horizon != 1 else ''} earlier (naive forecast)"
    return {"description": description, "metrics": regression_metrics(y_test, pred),
            "kind": "seasonal_naive" if season_lag else "naive"}


def compare_to_baseline(task: str, test: dict, base: dict) -> dict:
    primary = PRIMARY_METRIC[task]
    model_v, base_v = test.get(primary), base["metrics"].get(primary)
    beats = None
    if model_v is not None and base_v is not None:
        beats = model_v > base_v if HIGHER_IS_BETTER[primary] else model_v < base_v
    return {"metric": primary, "model": model_v, "baseline": base_v, "beats_baseline": beats}


# ── Assembly ────────────────────────────────────────────────────────────


def build(
    *, task: str, y_train, y_test, y_pred, y_proba, class_labels: list[str] | None,
    cv: dict, conformal: dict | None, n_train: int, n_test: int, split: str, base: dict | None = None,
) -> tuple[dict, dict]:
    """Return ``(metrics, evaluation)``: flat test scores and the full report."""
    n_classes = len(class_labels) if class_labels else None
    if y_proba is not None and n_classes and np.asarray(y_proba).shape[1] != n_classes:
        logger.warning("Probability columns do not match the classes; probability-based scores skipped")
        y_proba = None
    if task == "classification":
        test = classification_metrics(y_test, y_pred, y_proba, n_classes)
        plots = _classification_plots(y_test, y_pred, y_proba, class_labels or [])
    else:
        test = regression_metrics(y_test, y_pred)
        plots = _regression_plots(y_test, y_pred)
    if base is None:
        base = baseline(task, y_train, y_test, n_classes)
    evaluation = {
        "version": 1,
        "task": task,
        "primary_metric": PRIMARY_METRIC[task],
        "higher_is_better": {k: v for k, v in HIGHER_IS_BETTER.items() if k in test},
        "split": {"strategy": split, "train_rows": int(n_train), "test_rows": int(n_test)},
        "test": test,
        "baseline": base,
        "versus_baseline": compare_to_baseline(task, test, base),
        "cross_validation": {"folds": cv.get("folds"), "metrics": cv.get("metrics", {})} if cv else None,
        "conformal": conformal,
        "plots": plots,
    }
    return test, evaluation
