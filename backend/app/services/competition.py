"""Competition mode: from a Kaggle-style brief and its files to a checked submission.

1. **Read the brief** (``infer_spec``): the files decide what they can, the brief text decides
   the rest. Id = the column shared by the test and sample files; target = the train
   column missing from the test file; the sample file's values give the submission
   format (a number, a class, a probability, one probability per class, or top-k
   classes). The metric comes from the brief (``competition_engine.metric_from_text``,
   or the AI provider when one is configured, validated against the known metrics).
   Nothing is guessed silently: every choice is listed with where it came from, and
   the person confirms or edits it before the run.
2. **Validate like the test** (``choose_validation``): groups that never share a fold when
   the test file has unseen groups, time-ordered folds when the test file is later
   than the training file, otherwise shuffled (stratified) folds. Adversarial
   validation measures how different the test rows look.
3. **Search** (``run``): every candidate on the same folds, scored with the competition's
   metric; the best two get an Optuna search; the best out-of-fold predictions
   are blended (ensemble selection); post-processing is tuned on out-of-fold rows.
4. **Submit**: the blend refit on every training row predicts the test file; the
   submission is matched to the sample file by id and checked.

The estimate is the blend's cross-validated score with its spread across folds.
Blend weights and cut-offs are chosen on the same rows, so it runs a little optimistic.
"""
from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from app.services import competition_engine as E
from app.services.features import CLASSIFICATION, REGRESSION, detect_column_roles, infer_task

logger = logging.getLogger(__name__)

RANDOM_STATE = 42
OUTPUTS = ("value", "label", "probability", "probabilities", "ranked")
SCHEMES = ("auto", "kfold", "group", "time")
CANDIDATES = {
    CLASSIFICATION: ("lightgbm", "xgboost", "hist_gradient_boosting", "random_forest", "extra_trees",
                     "logistic_regression"),
    REGRESSION: ("lightgbm", "xgboost", "hist_gradient_boosting", "random_forest", "extra_trees", "ridge"),
}
TUNED = 2  # how many of the best candidates get a hyperparameter search
BLEND_POOL = 5  # how many of the best candidates the blend may use
MAX_TIME_BUDGET = 2700  # the Celery task limit is one hour: leave room for the final fit
DEFAULT_OUTPUT_METRIC = {"value": "rmse", "label": "accuracy", "probability": "roc_auc",
                         "probabilities": "log_loss", "ranked": "map_at_k"}
POSITIVE_NAMES = ("1", "true", "yes", "y", "positive", "pos")


class CompetitionError(ValueError):
    """The files or the confirmed settings can't make a valid submission (shown to the person)."""


# ── 1. Reading the brief ────────────────────────────────────────────────


def _columns(df: pd.DataFrame | None) -> list[str]:
    return [] if df is None else [str(c) for c in df.columns]


def _python(value):
    return value.item() if isinstance(value, np.generic) else value


def target_classes(y: pd.Series) -> list:
    """Sorted class values as the model will number them (0..k-1)."""
    s = y.dropna()
    if pd.api.types.is_float_dtype(s) and np.allclose(s, np.round(s)):
        s = s.round().astype("int64")
    if s.dtype == object:
        s = s.astype(str)
    return [_python(v) for v in sorted(s.unique().tolist(), key=lambda v: (str(type(v)), v))]


def encode_target(y: pd.Series, classes: list) -> np.ndarray:
    s = y.copy()
    if pd.api.types.is_float_dtype(s) and np.allclose(s.dropna(), np.round(s.dropna())):
        s = s.round().astype("int64")
    if s.dtype == object:
        s = s.astype(str)
    index = {c: i for i, c in enumerate(classes)}
    return s.map(index).to_numpy(dtype=int)


def positive_index(classes: list, positive: str | None) -> int:
    names = [str(c).lower() for c in classes]
    if positive is not None and str(positive).lower() in names:
        return names.index(str(positive).lower())
    for name in POSITIVE_NAMES:
        if name in names:
            return names.index(name)
    return len(classes) - 1


def _looks_ranked(values: pd.Series) -> int | None:
    """k when the sample's values are space-separated label lists ("a b c")."""
    s = values.dropna().astype(str)
    if s.empty or not s.str.contains(" ").all():
        return None
    counts = s.str.split().map(len)
    return int(counts.mode().iloc[0]) if counts.nunique() == 1 else None


def _id_column(train: pd.DataFrame, test: pd.DataFrame, sample: pd.DataFrame | None) -> str | None:
    test_cols = _columns(test)
    if sample is not None:
        for col in _columns(sample):
            if col in test_cols:
                return col
    for col in test_cols:
        if col.lower() in ("id", "row_id", "rowid", "index") or col.lower().endswith("_id") or col.lower().endswith("id"):
            if test[col].is_unique:
                return col
    return None


def infer_spec(train: pd.DataFrame, test: pd.DataFrame, sample: pd.DataFrame | None, brief: str = "",
               hints: dict | None = None) -> dict:
    """A draft of what to predict and how it is scored, with where each choice came from."""
    hints = {k: v for k, v in (hints or {}).items() if v not in (None, "")}
    train_cols, test_cols = _columns(train), _columns(test)
    notes: list[str] = []
    source: dict[str, str] = {}

    id_col = hints.get("id_column") if hints.get("id_column") in test_cols else _id_column(train, test, sample)
    source["id_column"] = "ai" if id_col and id_col == hints.get("id_column") else "files"
    if sample is not None:
        prediction_columns = [c for c in _columns(sample) if c != id_col]
    else:
        prediction_columns = []

    only_in_train = [c for c in train_cols if c not in test_cols and c != id_col]
    target = None
    if hints.get("target") in only_in_train:
        target, source["target"] = hints["target"], "ai"
    elif len(only_in_train) == 1:
        target, source["target"] = only_in_train[0], "files"
    else:
        named = [c for c in prediction_columns if c in only_in_train]
        if len(named) == 1:
            target, source["target"] = named[0], "files"
        elif only_in_train:
            notes.append(f"Several columns are in the training file but not the test file "
                         f"({', '.join(only_in_train[:6])}); pick the one to predict.")
    if target and not prediction_columns:
        prediction_columns = [target]

    metric, k = E.metric_from_text(brief)
    source["metric"] = "brief" if metric else "default"
    if hints.get("metric") in E.METRICS:
        metric, source["metric"] = hints["metric"], "ai"
        k = hints.get("k") or k

    task = None
    classes: list = []
    if target:
        y = train[target]
        task = E.METRICS[metric].task if metric else infer_task(y)
        if task == CLASSIFICATION:
            classes = target_classes(y)

    output = None
    if task == REGRESSION:
        output = "value"
    elif task == CLASSIFICATION:
        if len(prediction_columns) > 1:
            output = "probabilities"
        elif metric:
            output = {"label": "label", "ranked": "ranked"}.get(E.METRICS[metric].needs,
                                                                  "probability" if len(classes) == 2 else "probabilities")
        elif sample is not None and prediction_columns:
            values = sample[prediction_columns[0]]
            ranked_k = _looks_ranked(values)
            numeric = pd.to_numeric(values, errors="coerce")
            if ranked_k:
                output, k = "ranked", ranked_k
            elif numeric.notna().all() and ((numeric % 1) != 0).any() and numeric.between(0, 1).all():
                output = "probability"
            else:
                output = "label"
        else:
            output = "label"
    if output and not metric:
        metric = DEFAULT_OUTPUT_METRIC[output]
        notes.append(f"The brief doesn't name a metric; using {E.METRICS[metric].label}, "
                     f"the usual one for this kind of submission. Change it if the competition says otherwise.")
    if output == "ranked" and not k:
        k = _looks_ranked(sample[prediction_columns[0]]) if sample is not None and prediction_columns else None
        k = k or 3
    if output == "probabilities" and len(prediction_columns) == 1 and len(classes) > 2:
        notes.append("This metric scores one probability per class, but the sample file has a single prediction "
                     "column; check the submission format.")

    group_col = hints.get("group_column") if hints.get("group_column") in train_cols else None
    time_col = hints.get("time_column") if hints.get("time_column") in train_cols else None
    positive = hints.get("positive_class")
    if positive is None and output == "probability" and classes:
        positive = str(classes[positive_index(classes, None)])

    return {
        "task": task,
        "target": target,
        "id_column": id_col,
        "prediction_columns": prediction_columns,
        "output": output,
        "metric": metric,
        "k": int(k) if output == "ranked" and k else None,
        "positive_class": positive,
        "classes": [str(c) for c in classes[:50]],
        "n_classes": len(classes) or None,
        "validation": {"scheme": "auto", "group_column": group_col, "time_column": time_col},
        "title": (hints.get("title") or "")[:200] or None,
        "summary": (hints.get("summary") or "")[:600] or None,
        "source": source,
        "notes": notes,
        # What the confirmation form offers: each file's columns and row count.
        "files": {name: {"columns": _columns(df)[:500], "rows": int(len(df))}
                  for name, df in (("train", train), ("test", test), ("sample", sample)) if df is not None},
    }


def validate_spec(spec: dict, train: pd.DataFrame, test: pd.DataFrame, sample: pd.DataFrame | None) -> dict:
    """Check a (possibly edited) spec against the files; raise ``CompetitionError`` with every problem."""
    problems: list[str] = []
    train_cols, test_cols = _columns(train), _columns(test)
    target, id_col = spec.get("target"), spec.get("id_column")
    metric_key = spec.get("metric")
    metric = E.METRICS.get(metric_key)
    output = spec.get("output")

    if not target or target not in train_cols:
        problems.append("Choose the column to predict (it must be in the training file).")
    elif target in test_cols:
        problems.append(f"'{target}' is also in the test file, so it can't be what the competition asks for.")
    if not id_col or id_col not in test_cols:
        problems.append("Choose the id column (it must be in the test file).")
    if sample is not None and id_col and id_col not in _columns(sample):
        problems.append(f"The sample submission has no '{id_col}' column.")
    if metric is None:
        problems.append(f"Unknown metric '{metric_key}'. Choose one of: {', '.join(E.METRICS)}.")
    if output not in OUTPUTS:
        problems.append("Choose the submission format.")
    pred_cols = list(spec.get("prediction_columns") or [])
    if not pred_cols:
        problems.append("The submission needs at least one prediction column.")
    if sample is not None and pred_cols and [c for c in _columns(sample) if c != id_col] != pred_cols:
        problems.append("The prediction columns must be the sample file's columns, in its order.")
    if problems:
        raise CompetitionError(" ".join(problems))

    y = train[target]
    if y.notna().sum() < 20:
        raise CompetitionError(f"Only {int(y.notna().sum())} training rows have a value in '{target}'; need 20.")
    task = metric.task
    if output == "value" and task != REGRESSION:
        raise CompetitionError(f"{metric.label} scores classes, but the submission format is a number.")
    if output != "value" and task == REGRESSION:
        raise CompetitionError(f"{metric.label} scores numbers; set the submission format to 'number'.")
    classes = target_classes(y) if task == CLASSIFICATION else []
    if task == REGRESSION and pd.to_numeric(y, errors="coerce")[y.notna()].isna().any():
        raise CompetitionError(f"'{target}' has values that aren't numbers, so {metric.label} can't score it.")
    if task == CLASSIFICATION:
        if len(classes) < 2:
            raise CompetitionError(f"'{target}' has a single class.")
        if metric.binary_only and len(classes) != 2:
            raise CompetitionError(f"{metric.label} needs exactly two classes; '{target}' has {len(classes)}.")
        if output == "probability" and len(classes) != 2:
            raise CompetitionError("A single probability column only works for two classes.")
        if output == "probabilities" and E.class_column_map(pred_cols, classes) is None:
            raise CompetitionError("Couldn't match the sample file's columns to the classes "
                                   f"({', '.join(map(str, classes[:8]))}).")
        if metric.needs == "proba" and output not in ("probability", "probabilities"):
            raise CompetitionError(f"{metric.label} scores probabilities; set the submission format to probabilities.")
        if metric.needs == "ranked" and output != "ranked":
            raise CompetitionError("MAP@k scores a ranked list of classes; set the submission format to ranked.")
    if metric_key in ("rmsle", "msle") and (pd.to_numeric(y, errors="coerce") < 0).any():
        raise CompetitionError(f"{metric.label} needs a target ≥ 0; '{target}' has negative values.")
    validation = dict(spec.get("validation") or {})
    if validation.get("scheme", "auto") not in SCHEMES:
        raise CompetitionError("Validation must be auto, kfold, group or time.")
    for key in ("group_column", "time_column"):
        if validation.get(key) and validation[key] not in train_cols:
            raise CompetitionError(f"'{validation[key]}' is not a training column.")
    if validation.get("scheme") == "group" and not validation.get("group_column"):
        raise CompetitionError("Group validation needs a group column.")
    if validation.get("scheme") == "time" and not validation.get("time_column"):
        raise CompetitionError("Time validation needs a date column.")

    out = dict(spec)
    out.update({"task": task, "classes": [str(c) for c in classes[:50]], "n_classes": len(classes) or None,
                "validation": {"scheme": validation.get("scheme", "auto"),
                               "group_column": validation.get("group_column"),
                               "time_column": validation.get("time_column")}})
    if output == "ranked":
        out["k"] = int(spec.get("k") or 3)
    if task == CLASSIFICATION and output == "probability":
        out["positive_class"] = str(classes[positive_index(classes, spec.get("positive_class"))])
    return out


async def read_brief(brief: str, train: pd.DataFrame, test: pd.DataFrame, sample: pd.DataFrame | None) -> dict:
    """``infer_spec`` with hints from the AI provider when one is configured (never required)."""
    hints = None
    try:
        from app.services.llm import LLMService

        hints = await LLMService().read_competition_brief(brief, _file_facts(train, test, sample))
    except Exception:
        logger.warning("Reading the brief with the AI provider failed; using the files and the brief text",
                       exc_info=True)
    spec = infer_spec(train, test, sample, brief, hints)
    spec["source"]["reader"] = "ai" if hints else "rules"
    return spec


def _file_facts(train, test, sample) -> dict:
    def describe(df):
        return [{"name": str(c), "dtype": str(df[c].dtype), "unique": int(df[c].nunique()),
                 "example": str(df[c].dropna().iloc[0])[:40] if df[c].notna().any() else None}
                for c in df.columns[:80]]

    return {
        "train": {"rows": len(train), "columns": describe(train)},
        "test": {"rows": len(test), "columns": describe(test)},
        "sample": {"rows": len(sample), "columns": describe(sample)} if sample is not None else None,
        "metrics": {k: m.label for k, m in E.METRICS.items()},
    }


# ── 2. Validation that matches the test ─────────────────────────────────


def _as_dates(s: pd.Series) -> pd.Series | None:
    if pd.api.types.is_datetime64_any_dtype(s):
        return s
    if pd.api.types.is_numeric_dtype(s) or s.dtype == bool:
        return None
    parsed = pd.to_datetime(s, errors="coerce", format="mixed")
    return parsed if parsed.notna().mean() >= 0.9 else None


def choose_validation(spec: dict, train: pd.DataFrame, test: pd.DataFrame) -> dict:
    """The fold scheme and why. ``auto`` looks for a date where the test file comes later, then
    for a column whose test values never occur in training (unseen groups)."""
    v = spec.get("validation") or {}
    scheme = v.get("scheme", "auto")
    exclude = {spec["target"], spec["id_column"]}
    if scheme == "time":
        return {"scheme": "time", "time_column": v["time_column"],
                "reason": f"Chosen: later rows are validated on models fit on earlier ones ('{v['time_column']}')."}
    if scheme == "group":
        return {"scheme": "group", "group_column": v["group_column"],
                "reason": f"Chosen: rows with the same '{v['group_column']}' are never split across folds."}
    if scheme == "kfold":
        return {"scheme": "kfold", "reason": "Chosen: shuffled folds."}

    common = [c for c in _columns(train) if c in _columns(test) and c not in exclude]
    candidates = [v.get("time_column")] if v.get("time_column") else common
    for col in candidates:
        tr, te = _as_dates(train[col]), _as_dates(test[col])
        if tr is None or te is None or tr.dropna().empty or te.dropna().empty:
            continue
        if te.dropna().min() >= tr.dropna().quantile(0.95):
            return {"scheme": "time", "time_column": col,
                    "reason": f"The test file starts after the training file ('{col}' from "
                              f"{te.dropna().min().date()}), so later rows are validated on models fit on earlier ones."}
    best = None
    candidates = [v.get("group_column")] if v.get("group_column") else common
    for col in candidates:
        s_tr, s_te = train[col].dropna(), test[col].dropna()
        if s_tr.empty or s_te.empty:
            continue
        if pd.api.types.is_float_dtype(s_tr) and not np.allclose(s_tr, np.round(s_tr)):
            continue
        n_groups = s_tr.nunique()
        if not (2 <= n_groups <= 0.5 * len(s_tr)) or s_te.nunique() < 2:
            continue
        unseen = 1 - s_te.astype(str).isin(set(s_tr.astype(str))).mean()
        if unseen >= 0.95 and (best is None or n_groups > best[1]):
            best = (col, n_groups)
    if best:
        return {"scheme": "group", "group_column": best[0],
                "reason": f"The test file has '{best[0]}' values never seen in training, so rows of one "
                          f"'{best[0]}' are never split across folds ({best[1]:,} groups)."}
    return {"scheme": "kfold",
            "reason": "The test rows look like a random share of the data, so shuffled folds"
                      + (" (stratified by class)." if spec["task"] == CLASSIFICATION else ".")}


def adversarial_validation(X_train: pd.DataFrame, X_test: pd.DataFrame, make_preprocessor, columns: list[str]) -> dict | None:
    """Can a model tell training rows from test rows? AUC 0.5 = they look alike."""
    from lightgbm import LGBMClassifier
    from sklearn.metrics import roc_auc_score
    from sklearn.model_selection import StratifiedKFold, cross_val_predict
    from sklearn.pipeline import Pipeline

    try:
        a = X_train.sample(n=min(len(X_train), 10_000), random_state=RANDOM_STATE)
        b = X_test.sample(n=min(len(X_test), 10_000), random_state=RANDOM_STATE)
        X = pd.concat([a, b], ignore_index=True)
        y = np.r_[np.zeros(len(a), dtype=int), np.ones(len(b), dtype=int)]
        model = Pipeline([("prep", make_preprocessor()), ("model", LGBMClassifier(
            n_estimators=150, learning_rate=0.05, num_leaves=31, random_state=RANDOM_STATE, verbosity=-1))])
        proba = cross_val_predict(model, X, y, cv=StratifiedKFold(3, shuffle=True, random_state=RANDOM_STATE),
                                  method="predict_proba")[:, 1]
        auc = float(roc_auc_score(y, proba))
        model.fit(X, y)
        names = model.named_steps["prep"].named_steps["preprocessor"].get_feature_names_out()
        importance: dict[str, float] = {}
        for name, value in zip(names, model.named_steps["model"].feature_importances_):
            raw = str(name).split("__", 1)[-1]
            owner = max((c for c in columns if raw == c or raw.startswith(c + "_") or raw.startswith(c)),
                        key=len, default=raw)
            importance[owner] = importance.get(owner, 0.0) + float(value)
        total = sum(importance.values()) or 1.0
        top = sorted(importance.items(), key=lambda kv: kv[1], reverse=True)[:6]
    except Exception:
        logger.warning("Adversarial validation failed", exc_info=True)
        return None
    if auc < 0.6:
        verdict, detail = "alike", "Training and test rows look alike: the cross-validated score should carry over."
    elif auc < 0.75:
        verdict, detail = "slightly different", "Test rows differ a little; expect the leaderboard score to move somewhat."
    elif auc < 0.9:
        verdict, detail = "different", "Test rows differ clearly; the columns below drive it. Expect a gap to the leaderboard."
    else:
        verdict, detail = "very different", ("Test rows are easy to tell apart (often a date or an id). If that column "
                                             "drifts over time, time-based validation is the honest choice.")
    return {"auc": auc, "verdict": verdict, "detail": detail, "rows": [len(a), len(b)],
            "top_features": [{"feature": k, "share": v / total} for k, v in top]}


# ── 3. The run ──────────────────────────────────────────────────────────


@dataclass
class RunSettings:
    time_budget: int = 600  # seconds for the search (the final fit comes on top)
    max_trials: int | None = None  # cap per tuned model (repeatable runs; tests)
    folds: int = 5
    candidates: tuple[str, ...] | None = None


@dataclass
class RunResult:
    report: dict
    submission: pd.DataFrame
    artifacts: dict
    timings: dict = field(default_factory=dict)
    rows: pd.DataFrame | None = None  # out-of-fold prediction per training row (oof_rows)


def oof_rows(data: pd.DataFrame, spec: dict, task: str, classes: list, y: np.ndarray, blended: np.ndarray,
             folds: list, metric_key: str, post: dict | None) -> pd.DataFrame:
    """One line per training row: its fold and the blend's out-of-fold prediction (from models that never saw
    it). Classification: ``predicted`` is the class the submission's rule picks (cut-off / cut-points included;
    the most likely class for probability and top-k metrics), ``probability`` the positive class's (binary) or
    the predicted class's. Rows a time split never validates have no fold and no prediction."""
    fold = np.full(len(y), np.nan)
    for i, (_, va) in enumerate(folds, start=1):
        fold[va] = i
    seen = E.validated_rows(blended)
    out = pd.DataFrame({"row": np.arange(1, len(y) + 1)})
    id_col = spec.get("id_column")
    if id_col and id_col in data:
        out["id"] = data[id_col].astype(str).to_numpy()
    out["fold"] = pd.array(np.where(seen, fold, np.nan), dtype="Int64")
    if task == CLASSIFICATION:
        idx = np.full(len(y), -1)
        if seen.any():
            picked = E.decide(metric_key, blended[seen], post) if E.METRICS[metric_key].needs == "label" else None
            idx[seen] = picked if picked is not None else blended[seen].argmax(axis=1)
        names = [str(c) for c in classes]
        out["actual"] = [names[int(v)] for v in y]
        out["predicted"] = [names[int(v)] if v >= 0 else None for v in idx]
        if len(classes) == 2:
            prob = blended[:, 1]
        else:
            prob = np.take_along_axis(blended, np.clip(idx, 0, None)[:, None], axis=1)[:, 0]
        out["probability"] = np.where(seen, prob, np.nan)
        out["correct"] = pd.array(np.where(seen, (idx == y).astype(float), np.nan), dtype="Int64")
    else:
        pred = np.where(seen, blended, np.nan)
        out["actual"] = y
        out["predicted"] = pred
        out["error"] = pred - y
        out["absolute_error"] = np.abs(pred - y)
    return out


def _column_plan(train: pd.DataFrame, test: pd.DataFrame, spec: dict) -> dict:
    exclude = {spec["target"], spec["id_column"]}
    common = [c for c in _columns(train) if c in _columns(test) and c not in exclude]
    dropped = {c: "not in the test file" for c in _columns(train) if c not in _columns(test) and c not in exclude}
    if not common:
        raise CompetitionError("The training and test files share no columns besides the id.")
    roles = detect_column_roles(train[common])
    dropped.update(roles.dropped)
    if not roles.used:
        raise CompetitionError("No usable columns: " + ", ".join(f"{c} ({r})" for c, r in list(dropped.items())[:8]))
    return {"features": roles.used, "numeric": roles.numeric, "categorical": roles.categorical,
            "high_cardinality": roles.high_cardinality, "dates": roles.dates, "text": roles.text,
            "images": roles.images, "dropped": dropped}


def _preprocessor_factory(columns: dict, target_type: str):
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import RobustScaler

    from app.tasks.training import _build_preprocessor

    def make():
        return Pipeline([
            ("preprocessor", _build_preprocessor(columns["numeric"], columns["categorical"], columns["dates"],
                                                 columns["text"], columns["high_cardinality"], target_type,
                                                 image_cols=columns["images"])),
            ("scaler", RobustScaler()),
        ])
    return make


def _baseline(metric: str, y: np.ndarray, folds: list, task: str, n_classes: int | None, k: int | None) -> dict:
    """A model that ignores every column, on the same folds: class shares, or the training mean."""
    pred = np.full((len(y),) if task == REGRESSION else (len(y), n_classes), np.nan)
    for tr, va in folds:
        if task == REGRESSION:
            pred[va] = np.median(y[tr]) if metric in ("mae", "medae") else np.mean(y[tr])
        else:
            counts = np.bincount(y[tr], minlength=n_classes).astype(float)
            pred[va] = counts / counts.sum()
    out = E.score_folds(metric, y, pred, folds, n_classes=n_classes, k=k)
    out["description"] = ("Always predicts the class shares of the training rows" if task == CLASSIFICATION
                          else "Always predicts the training " + ("median" if metric in ("mae", "medae") else "average"))
    return out


def _shown(result: dict):
    """The number the report shows for a model: the mean of its fold scores (pooled score if there is none)."""
    value = result.get("mean")
    return result.get("score") if value is None else value


def run(spec: dict, train: pd.DataFrame, test: pd.DataFrame, sample: pd.DataFrame | None,
        settings: RunSettings | None = None, progress=None) -> RunResult:
    """Search, blend, refit and write the submission. ``progress(percent, message)``."""
    from app.services import estimators, tuning
    from app.services.profiling import clean_json

    settings = settings or RunSettings()
    say = progress or (lambda p, m: None)
    started = time.monotonic()
    budget = float(min(max(int(settings.time_budget), 30), MAX_TIME_BUDGET))
    spec = validate_spec(spec, train, test, sample)
    task, metric_key, k = spec["task"], spec["metric"], spec.get("k")
    metric = E.METRICS[metric_key]
    timings: dict = {}

    data = train[train[spec["target"]].notna()].reset_index(drop=True)
    columns = _column_plan(data, test, spec)
    classes: list = []
    if task == CLASSIFICATION:
        classes = target_classes(data[spec["target"]])
        y = encode_target(data[spec["target"]], classes)
        n_classes = len(classes)
        target_type = "binary" if n_classes == 2 else "multiclass"
    else:
        y = pd.to_numeric(data[spec["target"]]).to_numpy(dtype=float)
        n_classes = None
        target_type = "continuous"
    log_target = metric_key in ("rmsle", "msle")
    smallest = (np.bincount(y).min() / len(y)) if task == CLASSIFICATION else 1.0
    balanced = metric_key in ("f1_macro", "balanced_accuracy") and smallest < 0.15
    ordinal = task == CLASSIFICATION and all(isinstance(c, (int, float)) and not isinstance(c, bool) for c in classes)

    validation = choose_validation(spec, data, test)
    folds = E.make_folds(y, task=task, scheme=validation["scheme"], n_folds=int(settings.folds),
                         groups=data[validation["group_column"]] if validation["scheme"] == "group" else None,
                         times=data[validation["time_column"]] if validation["scheme"] == "time" else None)
    validation["folds"] = len(folds)
    X = E.prepare_features(data, columns)
    X_test = E.prepare_features(test, columns)
    make_prep = _preprocessor_factory(columns, target_type)

    say(5, f"Encoding {len(folds)} folds")
    t0 = time.monotonic()
    cache = E.transform_folds(make_prep, X, y, folds)
    timings["encode_folds"] = time.monotonic() - t0

    say(10, "Comparing training and test rows")
    t0 = time.monotonic()
    adversarial = adversarial_validation(X, X_test, _preprocessor_factory(columns, "binary"), columns["features"])
    timings["adversarial"] = time.monotonic() - t0

    def evaluate(estimator) -> tuple[np.ndarray, dict]:
        oof = E.out_of_fold(estimator, cache, y, folds, task=task, n_classes=n_classes,
                            log_target=log_target, balanced=balanced)
        return oof, E.score_folds(metric_key, y, oof, folds, n_classes=n_classes, k=k)

    # Every candidate with its defaults, on the same folds.
    keys = [c for c in (settings.candidates or CANDIDATES[task]) if c in estimators.ALGORITHMS_BY_TASK[task]]
    results: dict[str, dict] = {}
    oofs: dict[str, np.ndarray] = {}
    for i, key in enumerate(keys):
        spent = time.monotonic() - started
        if i >= 2 and spent > 0.45 * budget:
            results[key] = {"key": key, "skipped": "time budget"}
            continue
        say(15 + int(35 * i / len(keys)), f"Cross-validating {estimators.ALGORITHMS[key].label}")
        t0 = time.monotonic()
        try:
            oof, scored = evaluate(estimators.build(key, {}, task))
        except Exception as e:  # one failing algorithm never stops the run
            logger.warning("Candidate %s failed", key, exc_info=True)
            results[key] = {"key": key, "error": str(e)[:200]}
            continue
        oofs[key] = oof
        results[key] = {"key": key, "params": {}, **scored, "seconds": time.monotonic() - t0}

    def rank(names):
        signed = [(n, results[n]["score"]) for n in names if results[n].get("score") is not None]
        return [n for n, _ in sorted(signed, key=lambda kv: -kv[1] if metric.higher_is_better else kv[1])]

    ranked = rank(oofs)
    if not ranked:
        raise CompetitionError("No algorithm could be cross-validated on these files.")

    # A hyperparameter search for the best two, scored with the competition metric.
    import optuna

    optuna.logging.set_verbosity(optuna.logging.WARNING)
    to_tune = [n for n in ranked if tuning.can_tune(n)][:TUNED]
    for j, key in enumerate(to_tune):
        remaining = budget - (time.monotonic() - started)
        share = remaining * 0.85 / (len(to_tune) - j)
        if share < 10:
            break
        say(50 + 15 * j, f"Tuning {estimators.ALGORITHMS[key].label}")
        trials: list[dict] = []

        def objective(trial, _key=key):
            params = tuning.SPACES[_key](trial, task)
            oof, scored = evaluate(estimators.build(_key, params, task))
            value = scored["score"]
            if value is None or not np.isfinite(value):
                raise optuna.TrialPruned()
            trials.append({"params": params, "oof": oof, "scored": scored})
            return value

        study = optuna.create_study(direction="maximize" if metric.higher_is_better else "minimize",
                                    sampler=optuna.samplers.TPESampler(seed=RANDOM_STATE))
        t0 = time.monotonic()
        label = estimators.ALGORITHMS[key].label

        def tick(study_, _trial, _j=j, _t0=t0, _share=share, _label=label):
            done = min(1.0, (time.monotonic() - _t0) / _share)
            best_txt = ""
            try:
                best_txt = f", best {study_.best_value:.4g}"
            except ValueError:
                pass
            say(50 + int(15 * (_j + done)), f"Tuning {_label}: {len(study_.trials)} tries{best_txt}")

        study.optimize(objective, n_trials=int(settings.max_trials or 200), timeout=share, catch=(Exception,),
                       callbacks=[tick])
        best = None
        for t in trials:
            if best is None or E.better(metric_key, t["scored"]["score"], best["scored"]["score"]):
                best = t
        default_score = results[key]["score"]
        info = {"trials": len(trials), "seconds": time.monotonic() - t0, "default_score": default_score}
        if best and E.better(metric_key, best["scored"]["score"], default_score):
            tuned_key = f"{key}_tuned"
            oofs[tuned_key] = best["oof"]
            results[tuned_key] = {"key": key, "params": {kk: _python(vv) for kk, vv in best["params"].items()},
                                  **best["scored"], "seconds": info["seconds"], "tuned": {**info, "improved": True}}
        else:
            results[key]["tuned"] = {**info, "improved": False}

    # Blend the best out-of-fold predictions.
    say(80, "Blending the best models")
    pool = rank(oofs)[:BLEND_POOL]
    weights = E.greedy_blend({n: oofs[n] for n in pool}, y, metric_key, n_classes=n_classes, k=k)
    blended = E.blend(oofs, weights)
    post = E.tune_post_process(metric_key, y, blended, n_classes=n_classes, ordinal=ordinal) if task == CLASSIFICATION else None
    estimate = E.score_folds(metric_key, y, blended, folds, n_classes=n_classes, k=k, post=post)
    best_single = rank(oofs)[0]
    baseline = _baseline(metric_key, y, folds, task, n_classes, k)

    # Refit the blend on every training row and predict the test file.
    say(88, "Refitting on all training rows")
    t0 = time.monotonic()
    prep = make_prep()
    Xt = prep.fit_transform(X, y)
    members = [(name, estimators.build(results[name]["key"], results[name].get("params") or {}, task))
               for name in weights]
    model = E.WeightedBlend(members=members, weights=[weights[n] for n in weights], task=task,
                            n_classes=n_classes, log_target=log_target).fit(Xt, y, balanced=balanced)
    test_pred = model.predict_proba(prep.transform(X_test))
    final = E.decide(metric_key, test_pred, post, k)
    timings["final_fit"] = time.monotonic() - t0

    say(95, "Writing and checking the submission")
    spec_out = dict(spec)
    if spec["output"] == "probability":
        spec_out["positive_index"] = positive_index(classes, spec.get("positive_class"))
    submission = E.build_submission(spec_out, test[spec["id_column"]], final, classes or None, sample)
    checks = E.check_submission(submission, spec_out, test_ids=test[spec["id_column"]], sample=sample,
                                classes=classes or None)

    from sklearn.pipeline import Pipeline

    pipeline = Pipeline([("preprocessor", prep.named_steps["preprocessor"]),
                         ("scaler", prep.named_steps["scaler"]), ("model", model)])
    timings["total"] = time.monotonic() - started
    spread = estimate.get("std")
    report = {
        "version": 1,
        "spec": spec_out,
        "metric": {"key": metric_key, "label": metric.label, "higher_is_better": metric.higher_is_better},
        "data": {"train_rows": int(len(data)), "test_rows": int(len(test)),
                 "dropped_rows": int(len(train) - len(data)),
                 "class_counts": ({str(c): int(n) for c, n in zip(classes, np.bincount(y, minlength=len(classes)))}
                                  if task == CLASSIFICATION else None)},
        "columns": {"used": columns["features"], "dropped": columns["dropped"],
                    "roles": {r: columns[r] for r in ("numeric", "categorical", "high_cardinality", "dates", "text",
                                                      "images")}},
        "validation": validation,
        "adversarial": adversarial,
        "candidates": [
            {"name": n, "label": estimators.ALGORITHMS[r["key"]].label + (" (tuned)" if n.endswith("_tuned") else ""),
             **{kk: vv for kk, vv in r.items() if kk != "folds"}, "fold_scores": r.get("folds")}
            for n, r in sorted(results.items(), key=lambda kv: (_shown(kv[1]) is None,
                                                                -(_shown(kv[1]) or 0) if metric.higher_is_better
                                                                else (_shown(kv[1]) or 0)))
        ],
        "blend": {"weights": [{"name": n, "label": estimators.ALGORITHMS[results[n]["key"]].label
                               + (" (tuned)" if n.endswith("_tuned") else ""), "weight": w}
                              for n, w in sorted(weights.items(), key=lambda kv: -kv[1])],
                  "best_single": {"name": best_single, "score": results[best_single]["score"],
                                  "mean": results[best_single].get("mean")},
                  "post_process": post, "balanced_classes": balanced, "log_target": log_target},
        "estimate": {
            "score": estimate["score"], "mean": estimate["mean"], "std": spread, "fold_scores": estimate["folds"],
            "low": (estimate["mean"] - spread) if spread is not None else None,
            "high": (estimate["mean"] + spread) if spread is not None else None,
            "baseline": baseline,
            "note": "Cross-validated on the training rows with the competition's metric. The blend weights"
                    + (" and the cut-off" if post else "") + " were chosen on the same rows, so it runs a little "
                    "optimistic; the leaderboard is the final word"
                    + (", and the test rows differ from training" if adversarial and adversarial["auc"] >= 0.75 else "")
                    + ".",
        },
        "submission": {"rows": int(len(submission)), "columns": [str(c) for c in submission.columns],
                       "checks": checks, "valid": all(c["ok"] for c in checks),
                       "preview": submission.head(10).to_dict(orient="records")},
        "timings": timings,
    }
    artifacts = {
        "format_version": 2,
        "kind": "competition",
        "pipeline": pipeline,
        "features": columns["features"],
        "target": spec["target"],
        "task": task,
        "classes": classes,
        "spec": spec_out,
        "columns": columns,
        "validation": validation,
        "members": [{"name": n, "key": results[n]["key"], "params": results[n].get("params") or {}} for n in weights],
        "weights": weights,
        "post_process": post,
        "balanced": balanced,
        "log_target": log_target,
        "folds": int(settings.folds),
        "estimate": estimate,
    }
    say(100, "Done")
    rows = oof_rows(data, spec, task, classes, y, blended, folds, metric_key, post)
    return RunResult(report=clean_json(report), submission=submission, artifacts=artifacts, timings=timings, rows=rows)
