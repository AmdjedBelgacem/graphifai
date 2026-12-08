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


def _expr(value, imports: set, helpers: list, skipped: list, path: str = ""):
    """Python source for ``value``: literals as repr, estimators (also nested ones) as constructor calls."""
    if hasattr(value, "get_params") and isinstance(value, type) is False:
        cls = type(value)
        if cls.__module__ == "app.services.estimators":
            from app.services import estimators as E

            for helper in (E.StandardizedTarget, cls):
                if helper not in helpers:
                    helpers.append(helper)
            imports.add(f"from {_public_module(cls.__mro__[2])} import {cls.__mro__[2].__name__}")
        else:
            imports.add(f"from {_public_module(cls)} import {cls.__name__}")
        args = []
        for key, sub in sorted(value.get_params(deep=False).items()):
            code = _expr(sub, imports, helpers, skipped, f"{path}{key}")
            if code is _Omit:
                skipped.append(f"{path}{key}")
            else:
                args.append(f"{key}={code}")
        return f"{cls.__name__}({', '.join(args)})"
    if isinstance(value, (list, tuple)) and any(hasattr(v, "get_params") or isinstance(v, (list, tuple)) for v in value):
        parts = [_expr(v, imports, helpers, skipped, path) for v in value]
        if _Omit in parts:
            return _Omit
        inner = ", ".join(parts) + ("," if isinstance(value, tuple) and len(parts) == 1 else "")
        return f"({inner})" if isinstance(value, tuple) else f"[{inner}]"
    lit = _literal(value)
    return _Omit if lit is _Omit else repr(lit)


def _estimator_code(estimator) -> tuple[str, list[str]]:
    imports: set = set()
    helpers: list = []
    skipped: list = []
    call = _expr(estimator, imports, helpers, skipped)
    # One argument per line for the top-level call (easier to read and edit).
    cls = type(estimator)
    top = []
    for key, sub in sorted(estimator.get_params(deep=False).items()):
        code = _expr(sub, set(), [], [], key)
        if code is not _Omit:
            top.append(f"{key}={code}")
    call = f"{cls.__name__}(\n    " + ",\n    ".join(top) + ",\n)" if top else f"{cls.__name__}()"
    code = "\n".join(sorted(imports))
    if helpers:
        code += "\n\n\n" + _source(*helpers)
    return f"{code}\n\nestimator = {call}", skipped


def _columns_by_branch(pipeline) -> dict:
    """Column lists per preprocessing branch, read from the fitted transformer (works for old models too)."""
    out: dict = {"numeric": [], "categorical": [], "date": [], "text": [], "high_cardinality": [], "image": [],
                 "target_type": "continuous", "missing_indicator": False, "text_topics": 0,
                 "image_encoder": "handmade", "text_encoder": "tfidf", "encoder_epochs": 0}
    pre = pipeline.named_steps["preprocessor"]
    for name, transformer, cols in pre.transformers_:
        if name.startswith(("image_cnn_", "text_bert_")):  # one pretrained-network branch per column
            branch = "image" if name.startswith("image") else "text"
            out[branch] += [str(c) for c in cols]
            out[f"{branch}_encoder"] = "resnet18" if branch == "image" else "distilbert"
            out["encoder_epochs"] = int(getattr(transformer, "epochs", 0) or 0)
        if name in out:
            out[name] = [str(c) for c in cols]
        if name == "high_cardinality":
            out["target_type"] = transformer.target_type
        if name == "text":
            out["text_topics"] = int(getattr(transformer, "topics", 0) or 0)
        if name == "numeric":
            imputer = transformer.steps[0][1] if hasattr(transformer, "steps") else transformer
            out["missing_indicator"] = bool(getattr(imputer, "add_indicator", False))
    return out


def _network_helpers() -> str:
    """The pretrained-network branches (app/services/encoders.py) and their torch helper process,
    written next to the notebook. The weights are read from PRETRAINED_DIR, as on the platform."""
    import inspect

    from app.services import encoders as E
    from app.services import encoders_worker as W

    source = inspect.getsource(E)
    source = source.split('"""', 2)[2]  # without the module docstring
    keep = []
    for line in source.splitlines():
        if line.startswith(("from __future__", "from app.")):
            continue
        if line.startswith("_BACKEND = "):
            line = f"_BACKEND = Path({str(E._BACKEND)!r})  # where the platform keeps pretrained/"
        if line.startswith("WORKER_SCRIPT = "):
            line = 'WORKER_SCRIPT = str(Path("encoders_worker.py").resolve())  # written below'
        keep.append(line)
    return ("# Pretrained networks: torch runs in a helper process (see the platform's encoders.py).\n"
            f"from pathlib import Path\nPath('encoders_worker.py').write_text({inspect.getsource(W)!r})\n"
            + "\n".join(keep))


def _recipe_cells(dataset, parent, joined_files: dict[str, str]) -> list[dict]:
    """Rebuild a prepared dataset from the file it was made from, with the same recipe steps."""
    from app.api.v1.recipes import recipe_module_source
    from app.services import recipes as R

    steps = (dataset.recipe or {}).get("steps") or []
    fmt = (parent.file_format or "csv").lower()
    reader = READERS.get(fmt, "read_csv")
    ext = "xlsx" if reader == "read_excel" and fmt not in ("xls",) else fmt if fmt in READERS else "csv"
    return [
        _md("## Data preparation\n",
            f"{md_text(dataset.name or 'This dataset')} was prepared on the platform from "
            f"{md_text(parent.name or 'another dataset')} with {len(steps)} recipe step(s). "
            "The next cells repeat those steps on the original file, so the preparation is part of the "
            "reproduction too (the platform's step code is copied below)."),
        _code(recipe_module_source()),
        _code(R.to_python(steps, joined_files)),
        _code(f"""
            import io
            import os

            SOURCE_FILE = {f"{parent.name}.{ext}"!r}  # the dataset the recipe started from
            source = pd.{reader}(SOURCE_FILE)
            source.columns = [str(c) for c in source.columns]
            # The platform stored the prepared table as CSV and trained on that file: read it back the same way.
            df = pd.read_csv(io.StringIO(prepare(source).to_csv(index=False)))
            PREPARED_FILE = {f"{dataset.name}.csv"!r}
            if os.path.exists(PREPARED_FILE):  # optional check against the platform's prepared file
                pd.testing.assert_frame_equal(df, pd.read_csv(PREPARED_FILE), check_dtype=False)
                print("Prepared table matches", PREPARED_FILE)
            print(df.shape)
            df.head()
        """),
    ]


def model_notebook(dataset, model, artifacts: dict, parent=None, joined_files: dict[str, str] | None = None) -> dict:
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
        f"_CURRENCY = {F._CURRENCY!r}\n_GROUPED = {F._GROUPED!r}\n\n"
        + _source(F._clean_number, F.to_number, F._parse_dates, F.DateFeatures, F.TextFeatures, _as_text,
                  _build_preprocessor),
    ]
    networks = branches["image_encoder"] != "handmade" or branches["text_encoder"] != "tfidf"
    if branches["image"] or networks:
        from app.services import images as IM

        helpers.append(
            "import base64\nimport binascii\nimport io\n\n"
            + "\n".join(f"{n} = {getattr(IM, n)!r}" for n in ("THUMB", "GRID", "ORIENTATIONS", "HUE_BINS", "LAYOUT"))
            + "\n\n" + _source(IM._decode, IM._open, IM._hog, IM.image_vector, IM.thumbnail)
            + f"\n\nFEATURE_NAMES = {IM.FEATURE_NAMES!r}\n\n" + _source(IM.ImageFeatures)
        )
    if networks:
        helpers.append(_network_helpers())
    is_panel = forecast is not None and hasattr(forecast, "specs")
    if forecast is not None:
        helpers.append(
            f"BASE_LAGS = {F.BASE_LAGS!r}\nWINDOWS = {F.WINDOWS!r}\n_SEASONS = {F._SEASONS!r}\n\n"
            + _source(F.ForecastError, F.ForecastSpec, F.prepare_series, F._season, F.make_forecast_spec,
                      F._steps_after, F.forecast_frame, F.ChangeFromLast)
        )
    if is_panel:
        from app.services import forecast_panel as FP

        helpers.append(
            "import dataclasses\nfrom dataclasses import field\n\n"
            f"MAX_SERIES = {FP.MAX_SERIES!r}\n\n"
            + _source(FP.PanelSpec, FP._key, FP.prepare_panel, FP.make_panel_spec, FP.panel_frame,
                      FP.training_rows, FP.split_at_common_date)
        )
    cells.append(_code("\n\n".join(helpers)))
    if parent is not None and (dataset.recipe or {}).get("steps"):
        cells.extend(_recipe_cells(dataset, parent, joined_files or {}))
    else:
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
        MISSING_INDICATOR = {branches['missing_indicator']!r}  # 0/1 "was missing" columns for numbers with blanks
        IMAGES = {branches['image']!r}  # base64 images: colour, edge and layout features
        TEXT_TOPICS = {branches['text_topics']!r}  # > 0: LSA topics instead of TF-IDF word weights
        IMAGE_ENCODER = {branches['image_encoder']!r}  # "resnet18": pretrained convolutional network
        TEXT_ENCODER = {branches['text_encoder']!r}  # "distilbert": pretrained transformer
        ENCODER_EPOCHS = {branches['encoder_epochs']!r}  # > 0: the network's last block is fine-tuned first
        TEST_SIZE = {test_size!r}
    """))

    if is_panel:
        cells.append(_md("## Forecast rows\n",
                         f"Every feature is at least {int(forecast.horizon)} steps old, except the known-ahead "
                         "columns; each series keeps its own history and all are cut at the same date for the test period."))
        cells.append(_code(f"""
            DATE_COLUMN = {forecast.date_column!r}
            HORIZON = {int(forecast.horizon)!r}
            LAGGED = {list(forecast.exog)!r}
            SERIES_COLUMN = {forecast.series_column!r}
            KNOWN_AHEAD = {list(forecast.known)!r}

            panel = prepare_panel(df, DATE_COLUMN, TARGET, SERIES_COLUMN, LAGGED, KNOWN_AHEAD)
            spec = make_panel_spec(panel, DATE_COLUMN, TARGET, HORIZON, SERIES_COLUMN, LAGGED, KNOWN_AHEAD)
            X, y = training_rows(spec)
            n_train = split_at_common_date(spec, X, TEST_SIZE)
            X_train, X_test = X.iloc[:n_train], X.iloc[n_train:]
            y_train, y_test = y.iloc[:n_train], y.iloc[n_train:]
            print(len(spec.specs), "series,", len(X_train), "training rows,", len(X_test), "test rows")
        """))
    elif forecast is not None:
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
                X[col] = to_number(X[col])  # "$1,234", "12%" and "(300)" read as numbers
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
            ("preprocessor", _build_preprocessor(NUMERIC, CATEGORICAL, DATES, TEXT, HIGH_CARDINALITY, TARGET_TYPE,
                                                 MISSING_INDICATOR, IMAGES, TEXT_TOPICS,
                                                 IMAGE_ENCODER, TEXT_ENCODER, ENCODER_EPOCHS)),
            ("scaler", RobustScaler()),
            ("model", estimator),
        ])
    """
    if learns_change:
        fit_code += f"""
        # The model learns the change since this earlier value (follows trends; one season back also removes the cycle).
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

    threshold = artifacts.get("threshold")
    if is_class and threshold is not None:
        cells.append(_md("## Yes/no cut-off\n",
                         f"The platform predicts the second class when its probability is at least {float(threshold):.2f}, "
                         "a cut-off chosen on out-of-fold predictions of the training rows (0.50 unless another "
                         "value clearly scored better)."))
        score_code = f"""
            THRESHOLD = {float(threshold)!r}
            y_pred = (pipeline.predict_proba(X_test)[:, 1] >= THRESHOLD).astype(int)
            metrics = {{
                "accuracy": accuracy_score(y_test, y_pred),
                "balanced_accuracy": balanced_accuracy_score(y_test, y_pred),
                "f1_macro": f1_score(y_test, y_pred, average="macro", zero_division=0),
            }}
        """
    elif is_class:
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


# ── Competition mode ────────────────────────────────────────────────────


def _engine_source() -> str:
    """``competition_engine`` without its docstring and platform imports (the helpers are defined above it)."""
    from app.services import competition_engine as CE

    source = inspect.getsource(CE).split('"""', 2)[2]
    return "\n".join(line for line in source.splitlines()
                     if not line.startswith(("from __future__", "from app.")))


def _file_name(dataset, fallback: str) -> str:
    if dataset is None:
        return f"{fallback}.csv"
    fmt = (dataset.file_format or "csv").lower()
    reader = READERS.get(fmt, "read_csv")
    ext = "xlsx" if reader == "read_excel" and fmt not in ("xls",) else fmt if fmt in READERS else "csv"
    return f"{dataset.name}.{ext}"


def competition_notebook(competition, artifacts: dict, files: dict) -> dict:
    """Repeat a competition run: same folds, models, blend and post-processing; writes submission.csv.

    ``files`` maps "train" / "test" / "sample" to their Dataset rows (sample may be None).
    """
    from app.services import competition as C
    from app.services import estimators
    from app.services import features as F
    from app.services.competition_engine import METRICS
    from app.services.inference import _as_text
    from app.tasks.training import _build_preprocessor

    spec = artifacts["spec"]
    columns = artifacts["columns"]
    validation = artifacts["validation"]
    metric = METRICS[spec["metric"]]
    task = artifacts["task"]
    estimate = artifacts.get("estimate") or {}
    readers = {}
    for role in ("train", "test", "sample"):
        dataset = files.get(role)
        fmt = ((dataset.file_format if dataset is not None else None) or "csv").lower()
        readers[role] = (_file_name(dataset, role), READERS.get(fmt, "read_csv")) if dataset is not None or role != "sample" else None

    cells = [
        _md(f"# {md_text(competition.name)}\n",
            "\n",
            f"Competition mode on the platform: predict {md_text(spec['target'])} ({task}), scored with "
            f"{md_text(metric.label)} ({'higher' if metric.higher_is_better else 'lower'} is better). "
            "This notebook repeats the run: the same columns, folds, models, blend weights and post-processing. "
            "It prints its cross-validated score next to the platform's, then refits on every training row "
            "and writes `submission.csv`."),
        _code("""
            import numpy as np
            import pandas as pd
            from sklearn.pipeline import Pipeline
            from sklearn.preprocessing import RobustScaler
        """),
        _md("## Platform helpers\n", "Copied from the platform's source: column typing, dates, text and the "
            "preprocessor, then the competition engine (metrics, folds, blending, submission checks)."),
    ]
    helpers = [
        "import re\nimport warnings\nfrom dataclasses import dataclass\n"
        "from sklearn.base import BaseEstimator, RegressorMixin, TransformerMixin",
        f"_CURRENCY = {F._CURRENCY!r}\n_GROUPED = {F._GROUPED!r}\n\n"
        + _source(F._clean_number, F.to_number, F._parse_dates, F.DateFeatures, F.TextFeatures, _as_text,
                  _build_preprocessor),
    ]
    if columns.get("images"):
        from app.services import images as IM

        helpers.append(
            "import base64\nimport binascii\nimport io\n\n"
            + "\n".join(f"{n} = {getattr(IM, n)!r}" for n in ("THUMB", "GRID", "ORIENTATIONS", "HUE_BINS", "LAYOUT"))
            + "\n\n" + _source(IM._decode, IM._open, IM._hog, IM.image_vector, IM.thumbnail)
            + f"\n\nFEATURE_NAMES = {IM.FEATURE_NAMES!r}\n\n" + _source(IM.ImageFeatures)
        )
    cells.append(_code("\n\n".join(helpers)))
    cells.append(_code(_engine_source() + "\n\n\n" + _source(C._python, C.target_classes, C.encode_target)))

    load = [f"# Download the competition files from the platform and put them next to this notebook."]
    for role in ("train", "test", "sample"):
        if readers[role] is None:
            load.append("sample = None  # no sample submission was given: the submission follows the test file")
            continue
        name, reader = readers[role]
        load.append(f"{role} = pd.{reader}({name!r})")
        load.append(f"{role}.columns = [str(c) for c in {role}.columns]")
    load.append("print(train.shape, test.shape, None if sample is None else sample.shape)")
    cells.append(_code("\n".join(load)))

    dropped = columns.get("dropped") or {}
    cells.append(_md("## What the brief asks for\n",
                     f"Target {md_text(spec['target'])}, id {md_text(spec['id_column'])}, submission format "
                     f"{md_text(spec['output'])}. Columns left out: "
                     + (", ".join(f"{md_text(c)} ({md_text(r)})" for c, r in list(dropped.items())[:30]) or "none")
                     + "."))
    plain_columns = {k: list(v) for k, v in columns.items() if k != "dropped"}
    cells.append(_code(f"""
        SPEC = {_literal(spec)!r}
        COLUMNS = {plain_columns!r}
        METRIC = SPEC["metric"]
        K = SPEC.get("k")
        TASK = {task!r}
        LOG_TARGET = {bool(artifacts.get('log_target'))!r}  # RMSLE: models learn log(1 + y)
        BALANCED = {bool(artifacts.get('balanced'))!r}  # balanced class weights (macro F1 / balanced accuracy)

        data = train[train[SPEC["target"]].notna()].reset_index(drop=True)
        if TASK == "classification":
            CLASSES = target_classes(data[SPEC["target"]])
            y = encode_target(data[SPEC["target"]], CLASSES)
            N_CLASSES = len(CLASSES)
            TARGET_TYPE = "binary" if N_CLASSES == 2 else "multiclass"
        else:
            CLASSES, N_CLASSES, TARGET_TYPE = None, None, "continuous"
            y = pd.to_numeric(data[SPEC["target"]]).to_numpy(dtype=float)
        X = prepare_features(data, COLUMNS)
        X_test = prepare_features(test, COLUMNS)


        def make_preprocessor():
            return Pipeline([
                ("preprocessor", _build_preprocessor(COLUMNS["numeric"], COLUMNS["categorical"], COLUMNS["dates"],
                                                     COLUMNS["text"], COLUMNS["high_cardinality"], TARGET_TYPE,
                                                     image_cols=COLUMNS["images"])),
                ("scaler", RobustScaler()),
            ])
    """))

    scheme = validation["scheme"]
    cells.append(_md("## Validation\n", md_text(validation.get("reason") or "")))
    group = f'data[{validation.get("group_column")!r}]' if scheme == "group" else "None"
    times = f'data[{validation.get("time_column")!r}]' if scheme == "time" else "None"
    cells.append(_code(f"""
        folds = make_folds(y, task=TASK, scheme={scheme!r}, n_folds={int(artifacts.get('folds') or 5)!r},
                           groups={group}, times={times})
        cache = transform_folds(make_preprocessor, X, y, folds)
        print(len(folds), "folds")
    """))

    member_code = ["MEMBERS = []"]
    skipped_all: list[str] = []
    for m in artifacts["members"]:
        code, skipped = _estimator_code(estimators.build(m["key"], m.get("params") or {}, task))
        skipped_all += skipped
        member_code.append(f"\n# {m['name']}\n{code}\nMEMBERS.append(({m['name']!r}, estimator))")
    weights = {n: float(w) for n, w in artifacts["weights"].items()}
    cells.append(_md("## Models and blend\n",
                     "The models in the blend, with the settings the search found, and their weights "
                     "(chosen by ensemble selection on out-of-fold predictions)."
                     + (f" Left at their defaults (not writable as plain values): {md_text(', '.join(skipped_all))}."
                        if skipped_all else "")))
    cells.append(_code("\n".join(member_code) + f"\n\nWEIGHTS = {weights!r}\nPOST = {_literal(artifacts.get('post_process'))!r}"))
    cells.append(_md("## Cross-validated score\n", "Next to the platform's."))
    cells.append(_code(f"""
        oofs = {{name: out_of_fold(est, cache, y, folds, task=TASK, n_classes=N_CLASSES,
                                   log_target=LOG_TARGET, balanced=BALANCED)
                for name, est in MEMBERS}}
        blended = blend(oofs, WEIGHTS)
        scored = score_folds(METRIC, y, blended, folds, n_classes=N_CLASSES, k=K, post=POST)
        PLATFORM = {_literal(estimate.get('mean'))!r}
        print(METRIC, "notebook", round(scored["mean"], 5), "± ", round(scored["std"] or 0, 5), " platform", PLATFORM)
    """))
    cells.append(_md("## Submission\n", "Refit on every training row, predict the test file, match the sample "
                     "file by id and run the same checks as the platform."))
    cells.append(_code("""
        prep = make_preprocessor()
        Xt = prep.fit_transform(X, y)
        model = WeightedBlend(members=MEMBERS, weights=[WEIGHTS[n] for n, _ in MEMBERS], task=TASK,
                              n_classes=N_CLASSES, log_target=LOG_TARGET).fit(Xt, y, balanced=BALANCED)
        final = decide(METRIC, model.predict_proba(prep.transform(X_test)), POST, K)
        submission = build_submission(SPEC, test[SPEC["id_column"]], final, CLASSES, sample)
        checks = check_submission(submission, SPEC, test_ids=test[SPEC["id_column"]], sample=sample, classes=CLASSES)
        for c in checks:
            print("OK  " if c["ok"] else "FAIL", c["check"], "-", c["detail"])
        submission.to_csv("submission.csv", index=False)
        submission.head()
    """))
    return _notebook(cells)
