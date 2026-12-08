"""The parts of a competition run that the generated notebook repeats word for word.

Competition mode (``app/services/competition.py``) scores every model with the
competition's own metric on the same folds, blends the best out-of-fold
predictions, tunes post-processing (a yes/no cut-off, rating cut-points) on
those predictions, then writes and checks the submission file.

This module has no platform imports besides the three helpers named below, so
``notebook.competition_notebook`` copies its source into the notebook, where
the helpers are defined by an earlier cell. Keep it that way.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, clone

from app.services.features import to_number  # noqa: F401  (also defined in the notebook)
from app.services.inference import _as_text  # noqa: F401  (also defined in the notebook)

RANDOM_STATE = 42


# ── Metrics ─────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class Metric:
    key: str
    label: str
    task: str  # "classification" | "regression"
    higher_is_better: bool
    needs: str  # "value" (numbers), "label" (one class), "proba" (probabilities), "ranked" (top-k classes)
    binary_only: bool = False


METRICS: dict[str, Metric] = {m.key: m for m in (
    Metric("rmse", "Root mean squared error (RMSE)", "regression", False, "value"),
    Metric("mse", "Mean squared error (MSE)", "regression", False, "value"),
    Metric("rmsle", "Root mean squared log error (RMSLE)", "regression", False, "value"),
    Metric("msle", "Mean squared log error (MSLE)", "regression", False, "value"),
    Metric("mae", "Mean absolute error (MAE)", "regression", False, "value"),
    Metric("medae", "Median absolute error", "regression", False, "value"),
    Metric("mape", "Mean absolute percentage error (MAPE)", "regression", False, "value"),
    Metric("smape", "Symmetric MAPE (SMAPE)", "regression", False, "value"),
    Metric("r2", "R² (coefficient of determination)", "regression", True, "value"),
    Metric("accuracy", "Accuracy", "classification", True, "label"),
    Metric("balanced_accuracy", "Balanced accuracy", "classification", True, "label"),
    Metric("f1", "F1 score (positive class)", "classification", True, "label", binary_only=True),
    Metric("f1_macro", "Macro F1", "classification", True, "label"),
    Metric("f1_micro", "Micro F1", "classification", True, "label"),
    Metric("f1_weighted", "Weighted F1", "classification", True, "label"),
    Metric("mcc", "Matthews correlation coefficient", "classification", True, "label"),
    Metric("qwk", "Quadratic weighted kappa", "classification", True, "label"),
    Metric("cohen_kappa", "Cohen's kappa", "classification", True, "label"),
    Metric("roc_auc", "Area under the ROC curve (AUC)", "classification", True, "proba"),
    Metric("pr_auc", "Average precision (PR AUC)", "classification", True, "proba", binary_only=True),
    Metric("log_loss", "Log loss", "classification", False, "proba"),
    Metric("brier", "Brier score", "classification", False, "proba", binary_only=True),
    Metric("map_at_k", "Mean average precision @ k (MAP@k)", "classification", True, "ranked"),
)}

# Brief text → metric. Checked in this order, so specific names come before general ones.
METRIC_PATTERNS: tuple[tuple[str, str], ...] = (
    ("map_at_k", r"\bmap\s*@\s*\d+|mean average precision\s*(?:@|at)\s*\d+"),
    ("rmsle", r"root[- ]mean[- ]squared?[- ]log(?:arithmic)?[- ]error|\brmsle\b"),
    ("msle", r"(?<!root )mean[- ]squared?[- ]log(?:arithmic)?[- ]error|\bmsle\b"),
    ("rmse", r"root[- ]mean[- ]squared?[- ]error|\brmse\b"),
    ("mse", r"\bmean[- ]squared?[- ]error\b|\bmse\b"),
    ("smape", r"symmetric mean absolute percentage|\bsmape\b"),
    ("mape", r"mean absolute percentage error|\bmape\b"),
    ("medae", r"median absolute error"),
    ("mae", r"mean absolute error|\bmae\b"),
    ("r2", r"\br2\b|\br\^2\b|r[- ]squared|coefficient of determination"),
    ("qwk", r"quadratic(?:ally)? weighted kappa|\bqwk\b|quadratic kappa"),
    ("cohen_kappa", r"cohen'?s kappa|\bkappa\b"),
    ("log_loss", r"log[- ]?loss|logarithmic loss|cross[- ]entropy"),
    ("pr_auc", r"average precision|\bpr[- ]auc\b|area under the precision[- ]recall"),
    ("roc_auc", r"roc|\bauc\b|area under the (?:receiver|curve)"),
    ("brier", r"\bbrier\b"),
    ("mcc", r"matthews"),
    ("f1_macro", r"macro[- ](?:averaged? )?f1|f1[- ]macro|macro[- ]f[- ]?score"),
    ("f1_micro", r"micro[- ](?:averaged? )?f1|f1[- ]micro"),
    ("f1_weighted", r"weighted[- ]f1|f1[- ]weighted"),
    ("f1", r"\bf1\b|\bf[- ]?score\b|f[- ]measure"),
    ("balanced_accuracy", r"balanced accuracy"),
    ("accuracy", r"accuracy|classification rate|percentage of correct"),
)


def metric_from_text(text: str) -> tuple[str | None, int | None]:
    """The metric a competition brief names, and k for MAP@k.

    Sentences about evaluation ("Submissions are evaluated on ...") are read
    first, so a metric mentioned in passing elsewhere doesn't win.
    """
    if not text:
        return None, None
    lowered = text.lower()
    sentences = re.split(r"(?<=[.!?\n])\s+", lowered)
    focus = " ".join(s for s in sentences if re.search(r"evaluat|metric|scored|scoring|leaderboard", s))
    for chunk in (focus, lowered):
        if not chunk:
            continue
        for key, pattern in METRIC_PATTERNS:
            found = re.search(pattern, chunk)
            if found:
                k = None
                if key == "map_at_k":
                    digits = re.search(r"\d+", found.group(0))
                    k = int(digits.group(0)) if digits else None
                return key, k
    return None, None


def _rank_average_precision(truth: np.ndarray, ranked: np.ndarray, k: int) -> float:
    total = 0.0
    for t, row in zip(truth, ranked[:, :k]):
        hits = np.flatnonzero(row == t)
        total += 1.0 / (hits[0] + 1) if len(hits) else 0.0
    return total / max(len(truth), 1)


def metric_score(key: str, y_true, output, *, n_classes: int | None = None, k: int | None = None) -> float | None:
    """Score ``output`` (numbers, class indices, a probability matrix, or top-k class indices)."""
    from sklearn import metrics as M

    y = np.asarray(y_true)
    out = np.asarray(output)
    try:
        if key in ("rmse", "mse", "mae", "medae", "r2", "mape", "smape", "rmsle", "msle"):
            y = y.astype(float)
            out = out.astype(float)
            if key == "rmse":
                return float(math.sqrt(M.mean_squared_error(y, out)))
            if key == "mse":
                return float(M.mean_squared_error(y, out))
            if key == "mae":
                return float(M.mean_absolute_error(y, out))
            if key == "medae":
                return float(M.median_absolute_error(y, out))
            if key == "r2":
                return float(M.r2_score(y, out))
            if key == "mape":
                return float(np.mean(np.abs((y - out) / np.where(y == 0, np.nan, y))[y != 0]))
            if key == "smape":
                denom = (np.abs(y) + np.abs(out)) / 2
                ratio = np.where(denom == 0, 0.0, np.abs(y - out) / np.where(denom == 0, 1, denom))
                return float(np.mean(ratio))
            clipped = np.clip(out, 0, None)
            msle = float(np.mean((np.log1p(clipped) - np.log1p(np.clip(y, 0, None))) ** 2))
            return math.sqrt(msle) if key == "rmsle" else msle
        y = y.astype(int)
        if key == "map_at_k":
            return _rank_average_precision(y, out.astype(int), int(k or 3))
        if METRICS[key].needs == "proba":
            proba = np.clip(out.astype(float), 1e-15, 1 - 1e-15)
            labels = list(range(n_classes or proba.shape[1]))
            if key == "log_loss":
                proba = proba / proba.sum(axis=1, keepdims=True)
                return float(M.log_loss(y, proba, labels=labels))
            if key == "roc_auc":
                if proba.shape[1] == 2:
                    return float(M.roc_auc_score(y, proba[:, 1]))
                return float(M.roc_auc_score(y, proba / proba.sum(axis=1, keepdims=True),
                                             multi_class="ovr", average="macro", labels=labels))
            if key == "pr_auc":
                return float(M.average_precision_score(y, proba[:, 1]))
            if key == "brier":
                return float(M.brier_score_loss(y, proba[:, 1]))
        pred = out.astype(int)
        if key == "accuracy":
            return float(M.accuracy_score(y, pred))
        if key == "balanced_accuracy":
            return float(M.balanced_accuracy_score(y, pred))
        if key == "f1":
            return float(M.f1_score(y, pred, pos_label=1, average="binary", zero_division=0))
        if key in ("f1_macro", "f1_micro", "f1_weighted"):
            return float(M.f1_score(y, pred, average=key.split("_")[1], zero_division=0))
        if key == "mcc":
            return float(M.matthews_corrcoef(y, pred))
        if key == "qwk":
            return float(M.cohen_kappa_score(y, pred, weights="quadratic"))
        if key == "cohen_kappa":
            return float(M.cohen_kappa_score(y, pred))
    except ValueError:
        return None
    raise KeyError(f"Unknown metric {key!r}")


def better(key: str, a: float | None, b: float | None) -> bool:
    """Whether score ``a`` beats ``b`` under metric ``key``."""
    if a is None or not np.isfinite(a):
        return False
    if b is None or not np.isfinite(b):
        return True
    return a > b if METRICS[key].higher_is_better else a < b


# ── Rows and folds ──────────────────────────────────────────────────────


def prepare_features(df: pd.DataFrame, columns: dict) -> pd.DataFrame:
    """The model's input columns, typed as in training (numbers coerced, categories as text)."""
    X = df.reindex(columns=columns["features"]).copy()
    for col in columns["numeric"]:
        X[col] = to_number(X[col])
    for col in columns["categorical"] + columns["high_cardinality"]:
        X[col] = X[col].astype(object).map(_as_text)
    for col in columns["text"]:
        X[col] = X[col].astype(object)
    return X


def make_folds(y: np.ndarray, *, task: str, scheme: str, n_folds: int = 5, groups=None, times=None) -> list:
    """``[(train_idx, valid_idx), ...]`` — the same folds for every model.

    * ``group``: rows of one group are never split (GroupKFold, stratified for classes);
    * ``time``: later rows are validated on models fit on earlier ones (rows sorted by time);
    * ``kfold``: shuffled, stratified for classes.
    """
    from sklearn.model_selection import GroupKFold, KFold, StratifiedGroupKFold, StratifiedKFold, TimeSeriesSplit

    y = np.asarray(y)
    n = len(y)
    dummy = np.zeros((n, 1))
    if scheme == "time":
        order = np.argsort(pd.to_datetime(pd.Series(times), errors="coerce").to_numpy(), kind="stable")
        splits = TimeSeriesSplit(n_splits=n_folds).split(dummy)
        return [(order[tr], order[va]) for tr, va in splits]
    if scheme == "group":
        groups = pd.Series(groups).astype(str).to_numpy()
        n_folds = min(n_folds, len(np.unique(groups)))
        if task == "classification":
            try:
                return list(StratifiedGroupKFold(n_splits=n_folds, shuffle=True, random_state=RANDOM_STATE)
                            .split(dummy, y, groups))
            except ValueError:
                pass
        return list(GroupKFold(n_splits=n_folds).split(dummy, y, groups))
    if task == "classification":
        smallest = int(pd.Series(y).value_counts().min())
        if smallest >= 2:
            return list(StratifiedKFold(n_splits=min(n_folds, smallest), shuffle=True, random_state=RANDOM_STATE)
                        .split(dummy, y))
    return list(KFold(n_splits=n_folds, shuffle=True, random_state=RANDOM_STATE).split(dummy))


def transform_folds(make_preprocessor, X: pd.DataFrame, y: np.ndarray, folds: list) -> list:
    """Encode each fold once (fit on its training rows only); every model then reuses the matrices."""
    out = []
    for tr, va in folds:
        prep = make_preprocessor()
        Xt_tr = prep.fit_transform(X.iloc[tr], y[tr])
        out.append((Xt_tr, prep.transform(X.iloc[va])))
    return out


def _sample_weight(y: np.ndarray, balanced: bool):
    if not balanced:
        return None
    from sklearn.utils.class_weight import compute_sample_weight

    return compute_sample_weight("balanced", y)


def _fit(estimator, X, y, *, task: str, log_target: bool, balanced: bool):
    import inspect

    model = clone(estimator)
    y_fit = np.log1p(np.clip(y.astype(float), 0, None)) if (task == "regression" and log_target) else y
    weights = _sample_weight(y, balanced and task == "classification")
    takes_weight = "sample_weight" in inspect.signature(model.fit).parameters
    if weights is not None and takes_weight:
        model.fit(X, y_fit, sample_weight=weights)
    else:
        model.fit(X, y_fit)
    return model


def _predict(model, X, *, task: str, n_classes: int | None, log_target: bool) -> np.ndarray:
    """Numbers for regression; a full (rows × classes) probability matrix for classification."""
    if task == "regression":
        pred = np.asarray(model.predict(X), dtype=float)
        return np.clip(np.expm1(pred), 0, None) if log_target else pred
    proba = np.asarray(model.predict_proba(X), dtype=float)
    full = np.zeros((len(proba), n_classes))
    full[:, np.asarray(model.classes_).astype(int)] = proba  # a class missing from a fold keeps 0
    return full


def out_of_fold(estimator, cache: list, y: np.ndarray, folds: list, *, task: str, n_classes: int | None,
                log_target: bool = False, balanced: bool = False) -> np.ndarray:
    """Out-of-fold predictions (NaN for rows never validated, e.g. the first time block)."""
    shape = (len(y),) if task == "regression" else (len(y), n_classes)
    oof = np.full(shape, np.nan)
    for (tr, va), (Xt_tr, Xt_va) in zip(folds, cache):
        model = _fit(estimator, Xt_tr, y[tr], task=task, log_target=log_target, balanced=balanced)
        oof[va] = _predict(model, Xt_va, task=task, n_classes=n_classes, log_target=log_target)
    return oof


def validated_rows(oof: np.ndarray) -> np.ndarray:
    return np.isfinite(oof if oof.ndim == 1 else oof[:, 0])


# ── Turning predictions into what the metric scores ─────────────────────


def decide(metric: str, pred: np.ndarray, post: dict | None = None, k: int | None = None) -> np.ndarray:
    """What gets scored and submitted: numbers, probabilities, a class index, or top-k class indices."""
    needs = METRICS[metric].needs
    post = post or {}
    if needs in ("value", "proba"):
        return pred
    if needs == "ranked":
        return np.argsort(-pred, axis=1, kind="stable")[:, : int(k or 3)]
    if post.get("kind") == "threshold":
        return (pred[:, 1] >= post["value"]).astype(int)
    if post.get("kind") == "cutpoints":
        expected = pred @ np.arange(pred.shape[1])
        return np.searchsorted(np.asarray(post["values"]), expected, side="right")
    return pred.argmax(axis=1)


def score_folds(metric: str, y: np.ndarray, pred: np.ndarray, folds: list, *, n_classes: int | None,
                k: int | None, post: dict | None = None) -> dict:
    """The metric on all validated rows and on each fold's rows."""
    seen = validated_rows(pred)
    out = decide(metric, pred[seen], post, k)
    overall = metric_score(metric, y[seen], out, n_classes=n_classes, k=k)
    per_fold = []
    for _, va in folds:
        if len(va) and validated_rows(pred[va]).all():
            per_fold.append(metric_score(metric, y[va], decide(metric, pred[va], post, k), n_classes=n_classes, k=k))
    values = [v for v in per_fold if v is not None and np.isfinite(v)]
    return {
        "score": overall,
        "mean": float(np.mean(values)) if values else overall,
        "std": float(np.std(values)) if len(values) > 1 else None,
        "folds": values,
    }


def greedy_blend(oofs: dict, y: np.ndarray, metric: str, *, n_classes: int | None, k: int | None,
                 rounds: int = 25) -> dict:
    """Ensemble selection (Caruana et al., 2004): add, with replacement, the model whose
    predictions most improve the blend's out-of-fold score; stop when nothing helps.

    Returns ``{name: weight}`` with weights summing to 1. Weights are chosen on the
    same out-of-fold rows they are scored on, so the blend's score runs a little optimistic.
    """
    names = list(oofs)
    seen = np.all([validated_rows(oofs[n]) for n in names], axis=0)
    y_seen = y[seen]

    def score(pred):
        return metric_score(metric, y_seen, decide(metric, pred, None, k), n_classes=n_classes, k=k)

    counts = {n: 0 for n in names}
    total = None
    best = None
    for _ in range(rounds):
        step = None
        for n in names:
            candidate = oofs[n][seen] if total is None else (total + oofs[n][seen])
            blended = candidate / (sum(counts.values()) + 1)
            value = score(blended)
            if step is None or better(metric, value, step[1]):
                step = (n, value)
        if step is None or (best is not None and not better(metric, step[1], best)):
            break
        counts[step[0]] += 1
        total = oofs[step[0]][seen] if total is None else total + oofs[step[0]][seen]
        best = step[1]
    used = sum(counts.values()) or 1
    return {n: c / used for n, c in counts.items() if c}


def blend(preds: dict, weights: dict) -> np.ndarray:
    return sum(preds[n] * w for n, w in weights.items())


def tune_post_process(metric: str, y: np.ndarray, pred: np.ndarray, *, n_classes: int | None,
                      ordinal: bool = False) -> dict | None:
    """Turn probabilities into the label the metric rewards, using out-of-fold rows only.

    * Binary label metrics (F1, MCC, accuracy …): the probability cut-off for the positive class.
    * Quadratic weighted kappa on ordered classes: cut-points on the expected class
      (the usual trick for rating competitions) instead of the most likely class.
    Kept only when it beats the plain most-likely class on those rows.
    """
    needs = METRICS[metric].needs
    if needs != "label" or pred.ndim != 2:
        return None
    seen = validated_rows(pred)
    y, pred = y[seen], pred[seen]
    plain = metric_score(metric, y, pred.argmax(axis=1), n_classes=n_classes)
    if n_classes == 2:
        grid = np.round(np.arange(0.05, 0.951, 0.01), 2)
        scores = [metric_score(metric, y, (pred[:, 1] >= t).astype(int), n_classes=2) for t in grid]
        values = np.array([s if s is not None else np.nan for s in scores], dtype=float)
        if np.all(np.isnan(values)):
            return None
        # Smooth over ±0.02 so a lucky spike on a few rows can't win.
        signed = np.where(np.isnan(values), -np.inf, values if METRICS[metric].higher_is_better else -values)
        smooth = np.convolve(np.pad(signed, 2, mode="edge"), np.ones(5) / 5, mode="valid")
        best = int(np.argmax(smooth))
        tuned = values[best]
        if better(metric, tuned, plain):
            return {"kind": "threshold", "value": float(grid[best]), "oof_before": plain, "oof_after": float(tuned)}
        return None
    if metric in ("qwk", "cohen_kappa") and ordinal and n_classes and n_classes > 2:
        from scipy.optimize import minimize

        expected = pred @ np.arange(n_classes)

        def loss(cuts):
            cuts = np.sort(cuts)
            labels = np.searchsorted(cuts, expected, side="right")
            value = metric_score(metric, y, labels, n_classes=n_classes)
            return -(value if value is not None else -1.0)

        start = np.arange(n_classes - 1) + 0.5
        found = minimize(loss, start, method="Nelder-Mead", options={"maxiter": 400, "xatol": 1e-3, "fatol": 1e-5})
        cuts = np.sort(found.x)
        tuned = -loss(cuts)
        if better(metric, tuned, plain):
            return {"kind": "cutpoints", "values": [float(c) for c in cuts], "oof_before": plain,
                    "oof_after": float(tuned)}
    return None


class WeightedBlend(BaseEstimator):
    """A weighted average of several estimators' predictions (probabilities for classes).

    The ``model`` step of a competition pipeline: fit on the encoded matrix like any estimator.
    ``log_target`` fits every member on log(1 + y) and returns exp(pred) − 1 (for RMSLE).
    """

    def __init__(self, members=(), weights=(), task="classification", n_classes=None, log_target=False):
        self.members = members
        self.weights = weights
        self.task = task
        self.n_classes = n_classes
        self.log_target = log_target

    def fit(self, X, y, balanced=False):
        y = np.asarray(y)
        self.members_ = [_fit(est, X, y, task=self.task, log_target=self.log_target, balanced=balanced)
                         for _, est in self.members]
        if self.task == "classification":
            self.classes_ = np.arange(self.n_classes)
        return self

    def _combined(self, X):
        parts = [_predict(m, X, task=self.task, n_classes=self.n_classes, log_target=self.log_target)
                 for m in self.members_]
        return sum(p * w for p, w in zip(parts, self.weights))

    def predict_proba(self, X):
        return self._combined(X)

    def predict(self, X):
        combined = self._combined(X)
        return combined if self.task == "regression" else combined.argmax(axis=1)


# ── Submission ──────────────────────────────────────────────────────────


def _formatted_labels(classes: list, sample_values: pd.Series | None) -> list:
    """Class labels written the way the sample file writes them (1, not 1.0; True, not "True")."""
    out = []
    numeric_sample = sample_values is not None and pd.api.types.is_numeric_dtype(sample_values)
    for c in classes:
        if isinstance(c, (bool, np.bool_)):
            out.append(int(c) if numeric_sample else bool(c))
        elif isinstance(c, (int, np.integer)):
            out.append(int(c))
        elif isinstance(c, (float, np.floating)) and float(c).is_integer():
            out.append(int(c))
        else:
            out.append(c)
    return out


def class_column_map(columns: list[str], classes: list) -> dict | None:
    """Sample-file column → class index, for one-probability-per-class submissions."""
    names = [str(_formatted_labels([c], None)[0]) for c in classes]
    out = {}
    for col in columns:
        match = [i for i, n in enumerate(names) if col == n or col.lower() == n.lower()
                 or col.lower().endswith(("_" + n.lower(), " " + n.lower()))]
        if len(match) != 1:
            return None
        out[col] = match[0]
    return out if len(set(out.values())) == len(out) else None


def build_submission(spec: dict, test_ids: pd.Series, final: np.ndarray, classes: list | None,
                     sample: pd.DataFrame | None) -> pd.DataFrame:
    """The submission table: the sample file's rows and columns, filled in.

    Rows are matched to the test file by id, never by position.
    ``final`` is what ``decide`` returned for the test rows.
    """
    id_col = spec["id_column"]
    output = spec["output"]
    pred_cols = spec["prediction_columns"]
    sample_values = sample[pred_cols[0]] if sample is not None and pred_cols[0] in sample else None
    frame = pd.DataFrame({id_col: test_ids.to_numpy()})
    if output == "value":
        frame[pred_cols[0]] = np.asarray(final, dtype=float)
    elif output == "label":
        labels = _formatted_labels(classes, sample_values)
        frame[pred_cols[0]] = [labels[int(i)] for i in final]
    elif output == "probability":
        frame[pred_cols[0]] = np.asarray(final, dtype=float)[:, int(spec["positive_index"])]
    elif output == "probabilities":
        mapping = class_column_map(pred_cols, classes)
        for col in pred_cols:
            frame[col] = np.asarray(final, dtype=float)[:, mapping[col]]
    elif output == "ranked":
        labels = [str(x) for x in _formatted_labels(classes, None)]
        frame[pred_cols[0]] = [" ".join(labels[int(i)] for i in row) for row in final]
    else:
        raise ValueError(f"Unknown output kind {output!r}")
    if sample is None:
        return frame[[id_col] + pred_cols]
    keyed = frame.assign(_key=frame[id_col].map(_id_key)).drop_duplicates("_key").set_index("_key")
    out = pd.DataFrame({id_col: sample[id_col].to_numpy()})
    keys = sample[id_col].map(_id_key)
    for col in pred_cols:
        out[col] = keys.map(keyed[col]).to_numpy()
    return out[list(sample.columns)]


def _id_key(value) -> str:
    """Ids compared as text, with whole floats written as integers (12.0 and 12 are the same row)."""
    if isinstance(value, (float, np.floating)) and np.isfinite(value) and float(value).is_integer():
        return str(int(value))
    return str(value).strip()


def check_submission(submission: pd.DataFrame, spec: dict, *, test_ids: pd.Series,
                     sample: pd.DataFrame | None, classes: list | None) -> list[dict]:
    """Every check Kaggle runs before scoring, plus the type of the values."""
    checks: list[dict] = []

    def add(name, ok, detail):
        checks.append({"check": name, "ok": bool(ok), "detail": detail})

    id_col = spec["id_column"]
    pred_cols = spec["prediction_columns"]
    expected_cols = list(sample.columns) if sample is not None else [id_col] + pred_cols
    add("Columns", list(submission.columns) == expected_cols,
        f"{', '.join(map(str, submission.columns))}" + ("" if list(submission.columns) == expected_cols
                                                        else f" (expected {', '.join(map(str, expected_cols))})"))
    expected_rows = len(sample) if sample is not None else len(test_ids)
    add("Row count", len(submission) == expected_rows, f"{len(submission):,} rows (expected {expected_rows:,})")
    ids = submission[id_col].map(_id_key)
    want = (sample[id_col] if sample is not None else test_ids).map(_id_key)
    missing = sorted(set(want) - set(ids))
    extra = sorted(set(ids) - set(want))
    add("Ids", not missing and not extra,
        "Every id once" if not missing and not extra
        else f"{len(missing)} missing, {len(extra)} unexpected (e.g. {', '.join((missing + extra)[:3])})")
    add("Unique ids", not ids.duplicated().any(), f"{int(ids.duplicated().sum())} duplicated")
    if sample is not None:
        add("Row order", ids.tolist() == want.tolist(), "Same order as the sample file" if ids.tolist() == want.tolist()
            else "Rows are not in the sample file's order")
        not_in_test = sorted(set(want) - set(test_ids.map(_id_key)))
        add("Ids found in the test file", not not_in_test,
            "Every sample id is in the test file" if not not_in_test
            else f"{len(not_in_test)} sample id(s) are not in the test file (e.g. {', '.join(not_in_test[:3])})")
    blanks = int(submission[pred_cols].isna().sum().sum())
    add("No blanks", blanks == 0, "No empty predictions" if blanks == 0 else f"{blanks} empty prediction{'' if blanks == 1 else 's'}")

    output = spec["output"]
    values = submission[pred_cols]
    if output == "value":
        numeric = values.apply(pd.to_numeric, errors="coerce")
        ok = numeric.notna().all().all() and np.isfinite(numeric.to_numpy(dtype=float)).all()
        add("Numbers", ok, "Every prediction is a finite number" if ok else "Some predictions are not numbers")
        if spec.get("metric") in ("rmsle", "msle"):
            add("Not negative", (numeric >= 0).all().all(), "RMSLE needs predictions ≥ 0")
    elif output in ("probability", "probabilities"):
        numeric = values.apply(pd.to_numeric, errors="coerce").to_numpy(dtype=float)
        in_range = np.isfinite(numeric).all() and (numeric >= 0).all() and (numeric <= 1).all()
        add("Probabilities", in_range, "Every value between 0 and 1" if in_range else "Values outside 0–1")
        if output == "probabilities":
            sums = numeric.sum(axis=1)
            ok = np.allclose(sums, 1, atol=1e-6)
            add("Rows sum to 1", ok, f"Row sums {sums.min():.4f}–{sums.max():.4f}")
    elif output == "label":
        allowed = {str(v) for v in _formatted_labels(classes or [], None)}
        bad = sorted({str(v) for v in values.iloc[:, 0].dropna()} - allowed)
        add("Known classes", not bad, "Every prediction is a training class" if not bad
            else f"Unknown values: {', '.join(bad[:3])}")
        if sample is not None:
            same = pd.api.types.is_numeric_dtype(values.iloc[:, 0]) == pd.api.types.is_numeric_dtype(sample[pred_cols[0]])
            add("Value type", same, "Written like the sample file" if same else
                "The sample file writes these values differently (numbers vs text)")
    elif output == "ranked":
        k = int(spec.get("k") or 3)
        counts = values.iloc[:, 0].astype(str).str.split().map(len)
        add(f"{k} labels per row", (counts == k).all(), f"{int((counts != k).sum())} row(s) with another count")
    return checks
