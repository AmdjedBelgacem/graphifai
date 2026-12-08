"""The one prediction and explanation path for trained models.

Training saves a fitted sklearn ``Pipeline`` (preprocessing + estimator) plus,
for classification, the ``LabelEncoder`` used on the target. Every consumer
(batch, realtime, what-if, API serving, SHAP) goes through this module so the
input handling, label decoding and explanations can never drift apart again.

Explanations are reported per ORIGINAL input column: SHAP values of one-hot
columns are summed back into their source column. Summing keeps additivity
(base value + sum of contributions = model output).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import logging

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

CLASSIFICATION = "classification"
REGRESSION = "regression"

# Tree ensembles whose TreeExplainer output is a probability (not log-odds).
_PROBABILITY_TREE_MODELS = (
    "RandomForestClassifier",
    "ExtraTreesClassifier",
    "DecisionTreeClassifier",
)


class ModelArtifactError(ValueError):
    """The stored artifact can't be used (e.g. saved by an old version)."""


class InputError(ValueError):
    """The caller's input doesn't match what the model needs."""


@dataclass
class LoadedModel:
    pipeline: Any
    features: list[str]
    task: str
    target_encoder: Any = None
    numeric_features: list[str] = field(default_factory=list)
    categorical_features: list[str] = field(default_factory=list)
    background: pd.DataFrame | None = None
    artifacts: dict = field(default_factory=dict)
    # Categorical columns whose training categories are all text: input
    # values are compared as text, so 5, 5.0 and "5" all mean "5".
    text_categoricals: list[str] = field(default_factory=list)
    # True/False columns: 1/0, "yes"/"no", "true"/"false" are mapped onto them.
    bool_categoricals: list[str] = field(default_factory=list)

    @property
    def threshold(self) -> float | None:
        """Binary models: probability of the second class at or above which it is predicted."""
        value = self.artifacts.get("threshold")
        return None if value is None else float(value)

    @property
    def environment_warnings(self) -> list[dict]:
        from app.services.environment import mismatches

        return mismatches(self.artifacts.get("environment"))

    @property
    def estimator(self):
        return self.pipeline.steps[-1][1]

    @property
    def transformer(self):
        return self.pipeline[:-1]

    @property
    def is_classification(self) -> bool:
        return self.task == CLASSIFICATION

    @property
    def estimator_classes(self) -> np.ndarray | None:
        classes = getattr(self.pipeline, "classes_", None)
        if classes is None:
            classes = getattr(self.estimator, "classes_", None)
        return None if classes is None else np.asarray(classes)

    @property
    def class_labels(self) -> list[str] | None:
        """Human labels, in the same order as predict_proba columns."""
        if not self.is_classification:
            return None
        classes = self.estimator_classes
        if classes is None:
            return None
        return [_label_for(self, c) for c in classes]


def _label_for(lm: LoadedModel, encoded) -> str:
    if lm.target_encoder is not None:
        try:
            return str(lm.target_encoder.inverse_transform([encoded])[0])
        except Exception:
            pass
    if isinstance(encoded, (np.floating, float)) and float(encoded).is_integer():
        return str(int(encoded))
    return str(encoded.item() if hasattr(encoded, "item") else encoded)


def _input_column_types(pipeline, features: list[str]) -> tuple[list[str], list[str]]:
    """Which raw columns the fitted ColumnTransformer treats as numeric/categorical."""
    numeric: list[str] = []
    categorical: list[str] = []
    try:
        preprocessor = pipeline.named_steps["preprocessor"]
        for name, _, cols in preprocessor.transformers_:
            if name == "remainder" or not isinstance(cols, (list, tuple, np.ndarray)):
                continue
            target = numeric if name == "numeric" else categorical
            target.extend(str(c) for c in cols)
    except Exception:
        pass
    return numeric, categorical


_ENCODED = ("categorical", "high_cardinality")  # branches whose encoder learned category values


def _encoded_categories(pipeline) -> list[tuple[str, list]]:
    """(column, categories seen in training) for every one-hot or target-encoded column."""
    out: list[tuple[str, list]] = []
    try:
        pre = pipeline.named_steps["preprocessor"]
        for name, transformer, cols in pre.transformers_:
            if name not in _ENCODED:
                continue
            encoder = transformer.steps[-1][1] if hasattr(transformer, "steps") else transformer
            out.extend((str(c), list(cats)) for c, cats in zip(cols, encoder.categories_))
    except Exception:
        return []
    return out


def _text_categoricals(pipeline) -> list[str]:
    return [col for col, cats in _encoded_categories(pipeline)
            if len(cats) and all(isinstance(c, str) or (isinstance(c, float) and np.isnan(c)) for c in cats)
            and any(isinstance(c, str) for c in cats)]


_BOOL_TEXT = {"true": "True", "1": "True", "yes": "True", "false": "False", "0": "False", "no": "False"}


def _bool_categoricals(pipeline) -> list[str]:
    return [col for col, cats in _encoded_categories(pipeline)
            if {str(c) for c in cats if not (isinstance(c, float) and np.isnan(c))} <= {"True", "False"}]


def _as_text(value):
    if isinstance(value, str) or value is None or (not isinstance(value, (list, dict)) and pd.isna(value)):
        return value
    if isinstance(value, (float, np.floating)) and float(value).is_integer():
        return str(int(value))
    if isinstance(value, (bool, np.bool_)):
        return str(bool(value))
    return str(value.item() if hasattr(value, "item") else value)


def from_artifacts(artifacts: dict, task: str | None = None) -> LoadedModel:
    pipeline = artifacts.get("pipeline")
    if pipeline is None or not hasattr(pipeline, "predict"):
        raise ModelArtifactError(
            "This model was saved by an older version of Graphifai and can't be used for "
            "predictions. Retrain it to continue."
        )
    features = [str(f) for f in artifacts.get("features") or []]
    if not features:
        raise ModelArtifactError("Model artifact has no feature list. Retrain the model.")

    if task is None:
        task = artifacts.get("task")
    if hasattr(task, "value"):
        task = task.value
    if task not in (CLASSIFICATION, REGRESSION):
        task = CLASSIFICATION if hasattr(pipeline, "predict_proba") else REGRESSION

    from app.services.encoders import EncoderError, network_estimators

    try:
        for net in network_estimators(pipeline):
            net.check_weights()  # pretrained weights live outside the model file
    except EncoderError as exc:
        raise ModelArtifactError(str(exc)) from exc
    encoders = artifacts.get("encoders") or {}
    numeric, categorical = _input_column_types(pipeline, features)
    background = artifacts.get("background")
    if background is not None and not isinstance(background, pd.DataFrame):
        background = None
    return LoadedModel(
        pipeline=pipeline,
        features=features,
        task=task,
        target_encoder=encoders.get("__target__"),
        numeric_features=numeric,
        categorical_features=categorical,
        background=background,
        artifacts=artifacts,
        text_categoricals=_text_categoricals(pipeline),
        bool_categoricals=_bool_categoricals(pipeline),
    )


async def load_model(model) -> LoadedModel:
    """Download and unpickle a model's artifact from storage."""
    import cloudpickle

    from app.services.storage import StorageService

    if not model.model_s3_key:
        raise ModelArtifactError("Model artifacts are not available. Retrain the model.")
    raw = await StorageService().download(model.model_s3_key)
    lm = from_artifacts(cloudpickle.loads(raw), getattr(model, "task", None))
    for m in lm.environment_warnings:
        logger.warning(f"Model {getattr(model, 'id', '?')} was trained with {m['package']} {m['trained_with']}, "
                       f"running {m['running']}: predictions may differ. Retrain to be safe.")
    return lm


# ── Input handling ──────────────────────────────────────────────────────


def prepare_input(lm: LoadedModel, data: pd.DataFrame | dict | list[dict], *, require_all: bool) -> pd.DataFrame:
    """Shape raw input into exactly the columns the pipeline was trained on.

    * Missing columns: an ``InputError`` when ``require_all``; otherwise they
      are left empty and the pipeline's imputer fills them, as in training.
    * Numeric columns: text such as "N/A" or "" becomes missing instead of
      crashing; infinities become missing.
    * Extra columns are ignored.
    """
    if isinstance(data, dict):
        df = pd.DataFrame([data])
    elif isinstance(data, list):
        df = pd.DataFrame(data)
    else:
        df = data

    spec = lm.artifacts.get("forecast")
    # A forecasting model needs only the date (and, for a panel, the series; known-ahead
    # columns are checked per date): its other columns are built from the stored series.
    if spec is None:
        required = lm.features
    else:
        required = [spec.date_column] + ([spec.series_column] if getattr(spec, "series_column", None) else [])
    missing = [f for f in required if f not in df.columns]
    if missing and require_all:
        shown = ", ".join(missing[:10]) + (" …" if len(missing) > 10 else "")
        raise InputError(f"Missing required feature(s): {shown}")

    X = df.reindex(columns=lm.features).copy()
    from app.services.features import to_number

    for col in lm.numeric_features:
        if col in X.columns:
            X[col] = to_number(X[col])
    for col in lm.categorical_features:
        if col in X.columns:
            X[col] = X[col].astype(object).where(X[col].notna(), np.nan)
            if col in lm.text_categoricals:
                X[col] = X[col].map(_as_text)
                if col in lm.bool_categoricals:
                    X[col] = X[col].map(lambda v: _BOOL_TEXT.get(v.strip().lower(), v) if isinstance(v, str) else v)
    if spec is not None:
        X = _fill_forecast_columns(spec, X)
    return X


def _fill_forecast_columns(spec, X: pd.DataFrame) -> pd.DataFrame:
    """Lag and trailing-mean columns from the stored series, for each row's date.

    Values the caller gave explicitly are kept (a what-if on last week's
    value); missing ones are looked up, never left for the imputer to guess.
    """
    from app.services.features import ForecastError, forecast_frame

    dates = X[spec.date_column]
    has_date = dates.notna().to_numpy()
    if not has_date.all():
        raise InputError(f"Every row needs a date in '{spec.date_column}' for a forecasting model.")
    panel = hasattr(spec, "specs")
    try:
        if panel:
            from app.services.forecast_panel import _key, panel_frame

            series_col = spec.series_column
            if series_col and X[series_col].isna().any():
                raise InputError(f"Every row needs a value in '{series_col}' (which series to forecast).")
            built = panel_frame(spec, X[spec.input_columns])
            names = X[series_col].map(_key) if series_col else pd.Series([""] * len(X), index=X.index)
            histories = {name: spec.specs[name].history for name in names.unique()}
        else:
            built = forecast_frame(spec, dates)
            names = pd.Series([""] * len(X), index=X.index)
            histories = {"": spec.history}
    except ForecastError as e:
        raise InputError(str(e)) from e
    built_dates = pd.to_datetime(built[spec.date_column]).to_numpy()
    for name, history in histories.items():
        hist_dates = history[spec.date_column]
        earliest = hist_dates.iloc[min(spec.warmup, len(hist_dates) - 1)]
        too_early = (names.to_numpy() == name) & (built_dates < np.datetime64(pd.Timestamp(earliest)))
        if too_early.any():
            where = f" for series '{name}'" if panel and spec.series_column else ""
            raise InputError(
                f"{pd.Timestamp(built_dates[too_early][0]).date()} is too early{where}: forecasts need "
                f"{spec.warmup} earlier values, so the first usable date is {pd.Timestamp(earliest).date()}."
            )
    if panel:
        for col in spec.known:
            X[col] = built[col].to_numpy(dtype=float)
        X[spec.date_column] = built[spec.date_column].to_numpy()
    for col in spec.lag_columns:
        current = X.loc[has_date, col].to_numpy(dtype=float)
        X.loc[has_date, col] = np.where(np.isnan(current), built[col].to_numpy(dtype=float), current)
    return X


def forecast(lm: LoadedModel, steps: int | None = None) -> list[dict]:
    """The next ``steps`` (default: the horizon) values after the stored series, with 90% ranges."""
    spec = lm.artifacts.get("forecast")
    if spec is None:
        raise InputError("This model is not a forecasting model.")
    steps = min(int(steps or spec.horizon), spec.horizon)
    if hasattr(spec, "specs"):  # a panel: the next steps of every series
        if spec.known:
            raise InputError(
                f"This model uses values known ahead ({', '.join(spec.known)}): send them with each date "
                "to the prediction endpoint instead."
            )
        frames = []
        for name, s in spec.specs.items():
            part = pd.DataFrame({spec.date_column: s.future_dates(steps)})
            if spec.series_column:
                part[spec.series_column] = name
            frames.append(part)
        rows = pd.concat(frames, ignore_index=True)
        result = predict(lm, prepare_input(lm, rows, require_all=True))
        out = []
        for i, (d, v, r) in enumerate(zip(rows[spec.date_column], result.values, result.intervals)):
            point = {"date": pd.Timestamp(d).isoformat(), "prediction": v, "interval": r}
            if spec.series_column:
                point["series"] = rows[spec.series_column].iloc[i]
            out.append(point)
        return out
    dates = spec.future_dates(steps)
    result = predict(lm, prepare_input(lm, pd.DataFrame({spec.date_column: dates}), require_all=True))
    return [
        {"date": d.isoformat(), "prediction": v, "interval": r}
        for d, v, r in zip(dates, result.values, result.intervals)
    ]


# ── Predictions ─────────────────────────────────────────────────────────


@dataclass
class PredictionResult:
    values: list  # decoded class labels (str) or floats
    probabilities: np.ndarray | None  # (n, k), columns follow class_labels
    class_labels: list[str] | None
    confidence: list[float | None]
    # Regression: 90% conformal range per row ({"lower", "upper", "level"}), when calibrated.
    intervals: list[dict | None] = field(default_factory=list)

    def probability_dict(self, row: int) -> dict[str, float] | None:
        if self.probabilities is None or not self.class_labels:
            return None
        return {label: float(p) for label, p in zip(self.class_labels, self.probabilities[row])}


def predict(lm: LoadedModel, X: pd.DataFrame) -> PredictionResult:
    raw = np.asarray(lm.pipeline.predict(X))
    if not lm.is_classification:
        from app.services.evaluation import interval_for

        values = [None if not np.isfinite(v) else float(v) for v in raw.astype(float)]
        conformal = lm.artifacts.get("conformal")
        return PredictionResult(
            values=values, probabilities=None, class_labels=None, confidence=[None] * len(values),
            intervals=[interval_for(conformal, v) for v in values],
        )

    proba = None
    if hasattr(lm.pipeline, "predict_proba"):
        try:
            proba = np.asarray(lm.pipeline.predict_proba(X), dtype=float)
        except Exception:
            proba = None
    class_labels = lm.class_labels
    if proba is not None and (class_labels is None or proba.shape[1] != len(class_labels)):
        proba = None
    if lm.threshold is not None and proba is not None and proba.shape[1] == 2:
        # The cut-off chosen at training time (see diagnostics.choose_threshold).
        raw = lm.estimator_classes[(proba[:, 1] >= lm.threshold).astype(int)]
    labels = [_label_for(lm, v) for v in raw]
    confidence = [float(row.max()) for row in proba] if proba is not None else [None] * len(labels)
    return PredictionResult(values=labels, probabilities=proba, class_labels=class_labels, confidence=confidence)


# ── Explanations ────────────────────────────────────────────────────────


def processed_to_original(lm: LoadedModel) -> list[str] | None:
    """For each column the estimator sees, the raw input column it came from."""
    try:
        preprocessor = lm.pipeline.named_steps["preprocessor"]
    except Exception:
        return None
    mapping: list[str] = []
    for name, transformer, cols in preprocessor.transformers_:
        if name == "remainder" or transformer == "drop" or not isinstance(cols, (list, tuple, np.ndarray)):
            continue
        cols = [str(c) for c in cols]
        if name == "numeric":
            mapping.extend(cols)
            # Missing-value indicators follow the imputed values, one per column that had blanks.
            imputer = transformer.steps[0][1] if hasattr(transformer, "steps") else transformer
            indicator = getattr(imputer, "indicator_", None)
            if indicator is not None:
                mapping.extend(cols[int(i)] for i in indicator.features_)
            continue
        if hasattr(transformer, "output_sources_"):  # DateFeatures / TextFeatures: several outputs per column
            mapping.extend(str(c) for c in transformer.output_sources_)
            continue
        if type(transformer).__name__ == "TargetEncoder":
            # One output per column, or one per class (column-major) for several classes.
            per = len(transformer.classes_) if getattr(transformer, "target_type_", "") == "multiclass" else 1
            mapping.extend(c for c in cols for _ in range(per))
            continue
        encoder = transformer.steps[-1][1] if hasattr(transformer, "steps") else transformer
        if hasattr(encoder, "categories_") and hasattr(encoder, "feature_name_combiner"):
            # Tag every one-hot output with its source column index, so column
            # names that share a prefix ("color" / "color_x") can't be confused.
            original_combiner = encoder.feature_name_combiner
            def _tag(feat, cat, _c=cols):
                # sklearn dry-runs the combiner with ("feature", "category").
                idx = _c.index(str(feat)) if str(feat) in _c else "x"
                return f"\x00{idx}\x00{cat}"

            encoder.feature_name_combiner = _tag
            try:
                out = transformer.get_feature_names_out(cols)
            except Exception:
                return None
            finally:
                encoder.feature_name_combiner = original_combiner
            for out_name in out:
                tag = str(out_name).split("\x00")
                if len(tag) < 3 or not tag[1].isdigit():
                    return None
                mapping.append(cols[int(tag[1])])
        else:
            try:
                n_out = len(transformer.get_feature_names_out(cols))
            except Exception:
                return None
            if n_out != len(cols):
                return None
            mapping.extend(cols)
    return mapping


def _transform(lm: LoadedModel, X: pd.DataFrame) -> np.ndarray:
    Xt = lm.transformer.transform(X)
    if hasattr(Xt, "toarray"):
        Xt = Xt.toarray()
    return np.asarray(Xt, dtype=float)


def _aggregate(values: np.ndarray, mapping: list[str] | None, features: list[str]) -> tuple[np.ndarray, list[str]]:
    """Sum processed-column SHAP values into original columns. values: (n, p)."""
    if mapping is None or len(mapping) != values.shape[1]:
        return values, [f"feature_{i}" for i in range(values.shape[1])]
    order = [f for f in features if f in set(mapping)]
    index = {f: i for i, f in enumerate(order)}
    out = np.zeros((values.shape[0], len(order)))
    for j, src in enumerate(mapping):
        out[:, index[src]] += values[:, j]
    return out, order


def _output_space(lm: LoadedModel, kind: str) -> str:
    if not lm.is_classification:
        return "target"
    if kind == "permutation":
        return "probability"
    if kind == "tree" and type(lm.estimator).__name__ in _PROBABILITY_TREE_MODELS:
        return "probability"
    return "log-odds"


@dataclass
class Explanation:
    features: list[str]  # original columns, in input order
    values: np.ndarray  # (n, len(features)) contributions for explained_class
    base_values: np.ndarray  # (n,)
    explained_class: str | None
    output_space: str  # "target", "probability" or "log-odds"

    def row(self, i: int) -> dict[str, float]:
        return {f: float(v) for f, v in zip(self.features, self.values[i])}

    def mean_abs(self) -> dict[str, float]:
        return {f: float(v) for f, v in zip(self.features, np.abs(self.values).mean(axis=0))}


def _make_explainer(lm: LoadedModel, background_t: np.ndarray | None):
    import shap

    est = lm.estimator
    if hasattr(est, "feature_importances_") or hasattr(est, "estimators_") or hasattr(est, "_predictors"):
        try:
            return shap.TreeExplainer(est), "tree"
        except Exception:
            pass
    if hasattr(est, "coef_") and background_t is not None and len(background_t) >= 2:
        try:
            model = est
            if hasattr(est, "y_scale_"):  # StandardizedTarget: coefficients are in standardized units
                scale, mean = float(est.y_scale_), float(est.y_mean_)
                model = (np.asarray(est.coef_, dtype=float) * scale,
                         float(np.ravel(est.intercept_)[0]) * scale + mean)
            return shap.LinearExplainer(model, background_t), "linear"
        except Exception:
            pass
    if background_t is None or len(background_t) < 2:
        raise ModelArtifactError("Not enough reference data to explain this model.")
    fn = est.predict_proba if (lm.is_classification and hasattr(est, "predict_proba")) else est.predict
    # Each permutation's attributions add up exactly to prediction minus average,
    # so a few antithetic permutations over 25 reference rows keep explanations
    # additive while making them affordable for slow models (SVM, ensembles).
    return shap.explainers.Permutation(fn, background_t[:25]), "permutation"


def explain(
    lm: LoadedModel,
    X: pd.DataFrame,
    *,
    background: pd.DataFrame | None = None,
    class_label: str | None = None,
    per_row_predicted_class: bool = False,
) -> Explanation:
    """SHAP contributions per original column.

    For classification the contributions are for one class: ``class_label`` if
    given; else each row's predicted class when ``per_row_predicted_class``;
    else the positive class (binary) or the first class (multiclass).
    """
    ref = background if background is not None else lm.background
    background_t = _transform(lm, prepare_input(lm, ref, require_all=False)) if ref is not None and len(ref) else None
    Xt = _transform(lm, X)

    explainer, kind = _make_explainer(lm, background_t)
    if kind == "permutation":
        sv = explainer(Xt, max_evals=min(500, 6 * Xt.shape[1] + 1), silent=True)
    else:
        sv = explainer(Xt)
    values = np.asarray(sv.values, dtype=float)
    base = np.asarray(sv.base_values, dtype=float)
    labels = lm.class_labels or []
    explained = None

    if values.ndim == 3:  # (n, p, classes)
        n_classes = values.shape[2]
        if class_label is not None and class_label in labels:
            cols = np.full(len(Xt), labels.index(class_label))
        elif per_row_predicted_class and lm.is_classification:
            pred = predict(lm, X).values
            cols = np.array([labels.index(p) if p in labels else 0 for p in pred])
        else:
            cols = np.full(len(Xt), 1 if n_classes == 2 else 0)
        rows = np.arange(len(Xt))
        values = values[rows, :, cols]
        base = base.reshape(len(Xt), -1)[rows, cols] if base.ndim > 1 else base
        if labels:
            picked = {labels[c] for c in cols}
            explained = picked.pop() if len(picked) == 1 else "predicted class"
    elif lm.is_classification and labels:
        # Single-output binary models explain the positive (second) class.
        # The negative class is its mirror image: negate the contributions
        # (log-odds: base -> -base; probability: base -> 1 - base).
        explained = labels[1] if len(labels) == 2 else labels[0]
        if len(labels) == 2 and values.ndim == 2:
            if class_label is not None and class_label in labels:
                negative = np.full(len(Xt), labels.index(class_label) == 0)
            elif per_row_predicted_class:
                negative = np.array([p == labels[0] for p in predict(lm, X).values])
            else:
                negative = np.zeros(len(Xt), dtype=bool)
            if negative.any():
                space = _output_space(lm, kind)
                base = np.broadcast_to(base.reshape(-1) if base.ndim else base, (len(Xt),)).astype(float).copy()
                values = values.copy()
                values[negative] *= -1
                base[negative] = (1.0 - base[negative]) if space == "probability" else -base[negative]
                picked = {labels[0] if n else labels[1] for n in negative}
                explained = picked.pop() if len(picked) == 1 else "predicted class"

    base = np.broadcast_to(base.reshape(-1) if base.ndim else base, (len(Xt),)).astype(float)
    agg, names = _aggregate(values, processed_to_original(lm), lm.features)
    base_column = getattr(lm.pipeline, "base_column", None)
    if base_column in names:
        # The model learned the change since the last known value; the
        # prediction adds that value back. Credit its deviation from the
        # reference average to its own column so the sum is the forecast.
        known = lm.pipeline._base(X)
        ref_mean = float(np.mean(lm.pipeline._base(prepare_input(lm, ref, require_all=False)))) if (
            ref is not None and len(ref)) else 0.0
        agg = agg.copy()
        agg[:, names.index(base_column)] += known - ref_mean
        base = base + ref_mean
    return Explanation(
        features=names, values=agg, base_values=base,
        explained_class=explained, output_space=_output_space(lm, kind),
    )


def feature_importance(lm: LoadedModel) -> dict[str, float]:
    """Model-native importance summed back to original columns, sorted, sums to 1."""
    est = lm.estimator
    if hasattr(est, "feature_importances_"):
        imp = np.abs(np.asarray(est.feature_importances_, dtype=float))
    elif hasattr(est, "coef_"):
        coef = np.asarray(est.coef_, dtype=float)
        imp = np.abs(coef).mean(axis=0) if coef.ndim > 1 else np.abs(coef)
    else:
        return {}
    agg, names = _aggregate(imp.reshape(1, -1), processed_to_original(lm), lm.features)
    total = float(agg.sum()) or 1.0
    pairs = sorted(zip(names, agg[0] / total), key=lambda x: x[1], reverse=True)
    return {name: float(v) for name, v in pairs}


def to_jsonable(value: Any) -> Any:
    """Plain Python value for JSON/JSONB (NaN and infinities become None)."""
    if value is None:
        return None
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        f = float(value)
        return f if np.isfinite(f) else None
    if isinstance(value, (np.bool_,)):
        return bool(value)
    if isinstance(value, (pd.Timestamp,)):
        return value.isoformat()
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    return value
