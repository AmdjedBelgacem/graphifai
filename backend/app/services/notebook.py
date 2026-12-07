"""Jupyter notebooks that reproduce what the platform did.

* With a trained model: the exact training run. Column lists, estimator
  class and parameters come from the saved model file; the helper code
  (date features, text handling, the preprocessor, forecast features) is the
  platform's own source, copied in with ``inspect.getsource``, so the notebook
  cannot drift from training. Running it prints its test scores next to the
  scores the platform stored.
* Without one: exploration only (overview, missing values, distributions,
  correlations). No modelling choices are invented.

Dataset, column and model names are user text: code gets them only as
Python literals (``repr``), markdown only as escaped single-line text.
"""
from __future__ import annotations

import html
import importlib
import inspect
import textwrap

import numpy as np

NOTEBOOK_METADATA = {
    "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
    "language_info": {"name": "python", "version": "3.12"},
}
READERS = {"csv": "read_csv", "parquet": "read_parquet", "json": "read_json", "xlsx": "read_excel", "xls": "read_excel"}
CLASSIFICATION_SCORES = ("accuracy", "balanced_accuracy", "f1_macro")
REGRESSION_SCORES = ("r2", "rmse", "mae")


def md_text(value) -> str:
    return html.escape(" ".join(str(value).split()), quote=True).replace("`", "&#96;")


def _md(*lines: str) -> dict:
    return {"cell_type": "markdown", "metadata": {}, "source": list(lines)}


def _code(source: str) -> dict:
    source = textwrap.dedent(source).strip("\n")
    lines = source.split("\n")
    return {
        "cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [],
        "source": [line + "\n" for line in lines[:-1]] + [lines[-1]],
    }


def _notebook(cells: list[dict]) -> dict:
    return {"nbformat": 4, "nbformat_minor": 5, "metadata": NOTEBOOK_METADATA, "cells": cells}


def _load_cell(dataset_name: str, file_format: str) -> dict:
    fmt = (file_format or "csv").lower()
    reader = READERS.get(fmt, "read_csv")
    ext = "xlsx" if reader == "read_excel" and fmt not in ("xls",) else fmt if fmt in READERS else "csv"
    return _code(f"""
        # Download the dataset from the platform and put it next to this notebook.
        DATA_FILE = {f"{dataset_name}.{ext}"!r}
        df = pd.{reader}(DATA_FILE)
        df.columns = [str(c) for c in df.columns]
        print(df.shape)
        df.head()
    """)


# ── Exploration only ────────────────────────────────────────────────────


def _kind_from_dtype(dtype) -> str:
    """Profiles from before version 2 have no ``kind``; guess it from the pandas dtype."""
    d = str(dtype or "").lower()
    if d.startswith("bool"):
        return "boolean"
    if d.startswith(("int", "uint", "float")):
        return "numeric"
    if "datetime" in d:
        return "datetime"
    return "categorical"


def exploration_notebook(dataset, profile: dict) -> dict:
    columns = profile.get("columns") or []
    kinds = {c.get("name"): c.get("kind") or _kind_from_dtype(c.get("dtype")) for c in columns
             if c.get("name") is not None}
    numeric = [n for n, k in kinds.items() if k == "numeric"]
    categorical = [n for n, k in kinds.items() if k in ("categorical", "boolean")]
    dates = [n for n, k in kinds.items() if k == "datetime"]
    name = md_text(dataset.name or "dataset")
    cells = [
        _md(f"# Exploring {name}\n",
            "\n",
            "Exploration only: train a model on the platform, then download its notebook to get the exact "
            "training code."),
        _code("""
            import numpy as np
            import pandas as pd
            import matplotlib.pyplot as plt
        """),
        _load_cell(dataset.name or "dataset", dataset.file_format),
        _code(f"""
            NUMERIC = {numeric!r}
            CATEGORICAL = {categorical!r}
            DATES = {dates!r}
            df.info()
        """),
        _md("## Missing values\n", "Share missing per column, and the most common combinations of missing columns."),
        _code("""
            missing = df.isna().mean().mul(100).round(2).sort_values(ascending=False)
            print(missing[missing > 0] if (missing > 0).any() else "No missing values")
            patterns = df.isna().apply(lambda r: tuple(df.columns[r.to_numpy()]), axis=1)
            print(patterns[patterns.map(len) > 0].value_counts().head(10))
        """),
        _md("## Distributions"),
        _code("""
            if NUMERIC:
                df[NUMERIC].describe().T
        """),
        _code("""
            for col in NUMERIC[:12]:
                values = pd.to_numeric(df[col], errors="coerce").replace([np.inf, -np.inf], np.nan).dropna()
                if values.nunique() > 1:
                    values.plot.hist(bins=30, title=col)
                    plt.show()
            for col in CATEGORICAL[:12]:
                df[col].astype(str).value_counts().head(15).plot.bar(title=col)
                plt.show()
        """),
        _md("## Correlations\n",
            "Signed: +1 rise together, −1 one rises as the other falls. Spearman uses ranks, so it also "
            "catches curved but steady relationships."),
        _code("""
            if len(NUMERIC) >= 2:
                numbers = df[NUMERIC].apply(pd.to_numeric, errors="coerce").replace([np.inf, -np.inf], np.nan)
                print(numbers.corr(method="pearson").round(2))
                print(numbers.corr(method="spearman").round(2))
        """),
    ]
    if dates:
        cells.append(_code("""
            for col in DATES:
                dates = pd.to_datetime(df[col], errors="coerce", format="mixed").dropna()
                dates.dt.to_period("M").value_counts().sort_index().plot(title=f"Rows per month ({col})")
                plt.show()
        """))
    return _notebook(cells)


# ── Reproduce a trained model ───────────────────────────────────────────


def _source(*objects) -> str:
    return "\n\n".join(textwrap.dedent(inspect.getsource(o)) for o in objects)


def _literal(value):
    """``value`` if it round-trips through repr as a plain literal, else a marker."""
    if value is None or isinstance(value, (bool, int, float, str)):
        if isinstance(value, float) and not np.isfinite(value):
            return _Omit
        return value
    if isinstance(value, (np.integer, np.floating, np.bool_)):
        return _literal(value.item())
    if isinstance(value, (list, tuple)):
        items = [_literal(v) for v in value]
        return _Omit if _Omit in items else type(value)(items)
    if isinstance(value, dict):
        items = {k: _literal(v) for k, v in value.items()}
        ok = all(isinstance(k, (str, int)) for k in items) and _Omit not in items.values()
        return items if ok else _Omit
    return _Omit


class _Omit:  # marker for parameters that can't be written as literals
    pass


def _public_module(cls) -> str:
    """Shortest importable module path that exposes ``cls`` (sklearn.ensemble, not sklearn.ensemble._forest)."""
    parts = cls.__module__.split(".")
    for i in range(1, len(parts) + 1):
        candidate = ".".join(parts[:i])
        try:
            if getattr(importlib.import_module(candidate), cls.__name__, None) is cls:
                return candidate
        except Exception:
            continue
    return cls.__module__


def _estimator_code(estimator) -> tuple[str, list[str]]:
    cls = type(estimator)
    params, skipped = {}, []
    for key, value in sorted(estimator.get_params(deep=False).items()):
        lit = _literal(value)
        if lit is _Omit:
            skipped.append(key)
        else:
            params[key] = lit
    args = ",\n    ".join(f"{k}={v!r}" for k, v in params.items())
    code = f"from {_public_module(cls)} import {cls.__name__}\n\nestimator = {cls.__name__}(\n    {args},\n)"
    return code, skipped


def _columns_by_branch(pipeline) -> dict:
    """Column lists per preprocessing branch, read from the fitted transformer (works for old models too)."""
    out: dict = {"numeric": [], "categorical": [], "date": [], "text": [], "high_cardinality": [],
                 "target_type": "continuous"}
    pre = pipeline.named_steps["preprocessor"]
    for name, transformer, cols in pre.transformers_:
        if name in out:
            out[name] = [str(c) for c in cols]
        if name == "high_cardinality":
            out["target_type"] = transformer.target_type
    return out


def model_notebook(dataset, model, artifacts: dict) -> dict:
    from app.services import features as F
    from app.services.inference import _as_text
    from app.tasks.training import _build_preprocessor

    pipeline = artifacts["pipeline"]
    estimator = pipeline.steps[-1][1]
    branches = _columns_by_branch(pipeline)
    task = artifacts.get("task") or getattr(model.task, "value", model.task)
    is_class = task == "classification"
    forecast = artifacts.get("forecast")
    learns_change = isinstance(pipeline, F.ChangeFromLast)
    hp = model.hyperparameters or {}
    test_size = float(hp.get("test_split", 0.2) or 0.2)
    scores = CLASSIFICATION_SCORES if is_class else REGRESSION_SCORES
    expected = {k: (model.metrics or {}).get(k) for k in scores}
    estimator_code, skipped = _estimator_code(estimator)

    title = f"{md_text(model.name)} v{int(model.version or 1)}"
    cells = [
        _md(f"# Reproducing {title}\n",
            "\n",
            f"Trained on {md_text(dataset.name or 'dataset')} to predict {md_text(model.target_column)} "
            f"({task}{', forecasting' if forecast else ''}). This notebook repeats the platform's training run: "
            "same columns, same preprocessing, same estimator and parameters, same split and seed. "
            "The last cell compares its test scores with the ones the platform stored."),
        _code("""
            import numpy as np
            import pandas as pd
            import matplotlib.pyplot as plt
            from sklearn.metrics import (accuracy_score, balanced_accuracy_score, f1_score,
                                         mean_absolute_error, mean_squared_error, r2_score)
            from sklearn.model_selection import train_test_split
            from sklearn.pipeline import Pipeline
            from sklearn.preprocessing import LabelEncoder, RobustScaler
            from sklearn.utils.class_weight import compute_sample_weight

            RANDOM_STATE = 42
        """),
        _md("## Platform helpers\n", "Copied from the platform's source so the preprocessing is identical."),
    ]

    helpers = [
        "import re\nimport warnings\nfrom dataclasses import dataclass\n"
        "from sklearn.base import BaseEstimator, RegressorMixin, TransformerMixin",
        _source(F._parse_dates, F.DateFeatures, F.TextFeatures, _as_text, _build_preprocessor),
    ]
    if forecast is not None:
        helpers.append(
            f"BASE_LAGS = {F.BASE_LAGS!r}\nWINDOWS = {F.WINDOWS!r}\n_SEASONS = {F._SEASONS!r}\n\n"
            + _source(F.ForecastError, F.ForecastSpec, F.prepare_series, F._season, F.make_forecast_spec,
                      F._steps_after, F.forecast_frame, F.ChangeFromLast)
        )
    cells.append(_code("\n\n".join(helpers)))
    cells.append(_load_cell(dataset.name or "dataset", dataset.file_format))

    cells.append(_md("## Columns\n",
                     "As decided at training time. Left out: "
                     + (", ".join(f"{md_text(c)} ({md_text(r)})" for c, r in
                                  ((hp.get("column_roles") or {}).get("dropped") or {}).items()) or "nothing")
                     + "."))
    cells.append(_code(f"""
        TARGET = {str(model.target_column)!r}
        FEATURES = {[str(f) for f in artifacts['features']]!r}
        NUMERIC = {branches['numeric']!r}
        CATEGORICAL = {branches['categorical']!r}
        DATES = {branches['date']!r}
        TEXT = {branches['text']!r}  # free text: TF-IDF word features
        HIGH_CARDINALITY = {branches['high_cardinality']!r}  # many categories: target encoding
        TARGET_TYPE = {branches['target_type']!r}
        TEST_SIZE = {test_size!r}
    """))

    if forecast is not None:
        cells.append(_md("## Forecast rows\n",
                         f"Every feature is at least {int(forecast.horizon)} steps old; the test set is the latest rows."))
        cells.append(_code(f"""
            DATE_COLUMN = {forecast.date_column!r}
            HORIZON = {int(forecast.horizon)!r}
            LAGGED = {list(forecast.exog)!r}

            series = prepare_series(df, DATE_COLUMN, TARGET, LAGGED)
            spec = make_forecast_spec(series, DATE_COLUMN, TARGET, HORIZON, LAGGED)
            X = forecast_frame(spec, series[DATE_COLUMN])
            y = series[TARGET]
            keep = (np.arange(len(series)) >= spec.warmup) & y.notna().to_numpy()
            X, y = X[keep].reset_index(drop=True), y[keep].reset_index(drop=True)
            n_test = max(HORIZON, int(round(TEST_SIZE * len(X))))
            X_train, X_test = X.iloc[:-n_test], X.iloc[-n_test:]
            y_train, y_test = y.iloc[:-n_test], y.iloc[-n_test:]
            print(len(X_train), "training rows,", len(X_test), "test rows")
        """))
    else:
        target_code = (
            """
            # Classes are encoded 0..k-1; whole numbers stored as floats stay whole ("1", not "1.0").
            if pd.api.types.is_float_dtype(y) and np.allclose(y, np.round(y)):
                y = y.round().astype("int64")
            target_encoder = LabelEncoder()
            y = pd.Series(target_encoder.fit_transform(y.astype(str) if y.dtype in ("object", "bool") else y), index=y.index)
            stratify = None
            counts = y.value_counts()
            if counts.min() >= 2 and int(round(len(y) * TEST_SIZE)) >= len(counts):
                stratify = y
            """ if is_class else """
            y = pd.to_numeric(y).astype(float)
            stratify = None
            """
        )
        cells.append(_md("## Prepare and split\n",
                         "Rows without a target are dropped; numbers are coerced (junk becomes missing); "
                         "categories are compared as text. A shuffled split"
                         + (", stratified by class when every class has 2+ rows." if is_class else ".")))
        cells.append(_code(f"""
            data = df[df[TARGET].notna()]
            X = data[FEATURES].copy()
            y = data[TARGET].copy()
            for col in NUMERIC:
                X[col] = pd.to_numeric(X[col], errors="coerce").replace([np.inf, -np.inf], np.nan).astype(float)
            for col in CATEGORICAL + HIGH_CARDINALITY:
                X[col] = X[col].astype(object).map(_as_text)
            for col in TEXT:
                X[col] = X[col].astype(object)
            {textwrap.indent(textwrap.dedent(target_code).strip(), " " * 12).lstrip()}
            X_train, X_test, y_train, y_test = train_test_split(
                X, y, test_size=TEST_SIZE, random_state=RANDOM_STATE, stratify=stratify,
            )
            print(len(X_train), "training rows,", len(X_test), "test rows")
        """))

    note = f" Parameters that can't be written as plain values were left at their defaults: {', '.join(skipped)}." if skipped else ""
    cells.append(_md("## Model\n",
                     f"The estimator the platform trained ({md_text(model.best_model_name or type(estimator).__name__)})"
                     + (", picked by AutoML and refit here with its winning settings" if model.automl_details else "")
                     + (f", with settings found by a hyperparameter search ({int(tuned['trials'])} tries, "
                        f"cross-validated {md_text(tuned['metric'])} {tuned['default_cv_score']:.4f} → {tuned['best_cv_score']:.4f})"
                        if (tuned := hp.get("tuning") or {}).get("improved") else "")
                     + "." + md_text(note)))
    fit_code = f"""
        {textwrap.indent(estimator_code, " " * 8).lstrip()}

        pipeline = Pipeline([
            ("preprocessor", _build_preprocessor(NUMERIC, CATEGORICAL, DATES, TEXT, HIGH_CARDINALITY, TARGET_TYPE)),
            ("scaler", RobustScaler()),
            ("model", estimator),
        ])
    """
    if learns_change:
        fit_code += f"""
        # The model learns the change since the value HORIZON steps earlier (follows trends).
        pipeline = ChangeFromLast(pipeline, {pipeline.base_column!r})
    """
    balance = hp.get("class_balance", "unrecorded")
    if is_class and balance == "sample_weight":
        fit_code += """
        # Imbalanced classes: balanced sample weights, as on the platform.
        pipeline.fit(X_train, y_train, model__sample_weight=compute_sample_weight("balanced", y_train))
    """
    elif is_class and (balance != "unrecorded" or model.automl_details):
        # Balanced through the estimator's class_weight (in its parameters above), or not at all;
        # AutoML models trained before the weighting was recorded were refit without weights.
        fit_code += """
        pipeline.fit(X_train, y_train)
    """
    elif is_class:
        fit_code += """
        fit_params = {}
        class_counts = np.bincount(y_train.astype(int))
        if class_counts[class_counts > 0].min() / len(y_train) < 0.15:  # imbalanced classes
            if "class_weight" not in estimator.get_params():
                fit_params["model__sample_weight"] = compute_sample_weight("balanced", y_train)
        pipeline.fit(X_train, y_train, **fit_params)
    """
    else:
        fit_code += """
        pipeline.fit(X_train, y_train)
    """
    cells.append(_code(fit_code))

    if is_class:
        score_code = """
            y_pred = pipeline.predict(X_test)
            metrics = {
                "accuracy": accuracy_score(y_test, y_pred),
                "balanced_accuracy": balanced_accuracy_score(y_test, y_pred),
                "f1_macro": f1_score(y_test, y_pred, average="macro", zero_division=0),
            }
        """
    else:
        score_code = """
            y_pred = pipeline.predict(X_test)
            metrics = {
                "r2": r2_score(y_test, y_pred),
                "rmse": float(np.sqrt(mean_squared_error(y_test, y_pred))),
                "mae": mean_absolute_error(y_test, y_pred),
            }
        """
    cells.append(_md("## Test scores\n", "Next to the scores the platform stored for this model."))
    cells.append(_code(score_code + f"""
            PLATFORM = {expected!r}
            pd.DataFrame({{"notebook": metrics, "platform": PLATFORM}}).round(4)
    """))
    cells.append(_code("""
        model = pipeline.steps[-1][1]
        if hasattr(model, "feature_importances_"):
            names = pipeline.named_steps["preprocessor"].get_feature_names_out()
            pd.Series(model.feature_importances_, index=names).sort_values().tail(15).plot.barh(
                title="Feature importance (encoded columns)")
            plt.show()
    """))
    return _notebook(cells)
