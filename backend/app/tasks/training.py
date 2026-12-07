from __future__ import annotations

import logging
import uuid
from io import BytesIO

import cloudpickle
import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

# One seed for splits, folds, sampling and every estimator, so a retrain on
# the same data gives the same model.
RANDOM_STATE = 42

# Which manual algorithm fits which task (the single list: /train validates against it).
ALGORITHMS_BY_TASK = {
    "classification": ("random_forest", "gradient_boosting", "xgboost", "lightgbm", "logistic_regression"),
    "regression": ("random_forest", "gradient_boosting", "xgboost", "lightgbm", "linear_regression"),
}
AUTOML_KEYS = ("auto", "flaml")

from app.core.config import settings
from app.db.session import create_async_session
from app.models.dataset import Dataset, JobStatus
from app.models.model import Model, ModelTask
from app.services import evaluation
from app.services.features import DateFeatures, TextFeatures, detect_column_roles
from app.services.inference import _as_text as as_text
from app.services.notification_service import send_notification
from app.services.storage import StorageService
from app.tasks.celery_app import celery_app


def _publish_progress(model_id: str, step: str, progress: int, message: str, metrics: dict | None = None):
    """Publish training progress to Redis pub/sub for SSE streaming."""
    try:
        import json
        import redis

        r = redis.from_url(settings.CELERY_BROKER_URL, socket_connect_timeout=2, socket_timeout=2)
        payload = {"step": step, "progress": min(progress, 100), "message": message}
        if metrics:
            payload["metrics"] = metrics
        r.publish(f"training:progress:{model_id}", json.dumps(payload))
        r.close()
    except Exception:
        pass


async def _record_failure(db, model_record: Model, error: Exception) -> None:
    """Mark the model failed and tell its creator why."""
    _publish_progress(str(model_record.id), "failed", 0, f"Training failed: {str(error)[:200]}")
    model_record.status = JobStatus.FAILED
    try:
        from app.models.notification import NotificationType
        await send_notification(
            db,
            workspace_id=model_record.workspace_id,
            user_id=model_record.creator_id,
            type=NotificationType.TRAINING_COMPLETE,
            title=f"Training Failed: {model_record.name}",
            body=str(error)[:500],
            data={"model_id": str(model_record.id), "error": str(error)[:500]},
        )
    except Exception:
        pass
    await db.commit()


@celery_app.task(bind=True, name="train_model", max_retries=2, default_retry_delay=120)
def train_model(self, model_id: str):
    import asyncio
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        result = loop.run_until_complete(_run_training(model_id))
        return result
    finally:
        loop.close()


async def _run_training(model_id: str) -> dict:
    import mlflow
    import mlflow.sklearn
    from sklearn.base import clone
    from sklearn.model_selection import train_test_split
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import RobustScaler

    local_session = create_async_session()
    async with local_session() as db:
        model_record = await db.get(Model, uuid.UUID(model_id))
        if not model_record:
            raise ValueError(f"Model {model_id} not found")

        dataset = await db.get(Dataset, model_record.training_dataset_id)
        if not dataset:
            model_record.status = JobStatus.FAILED
            await db.commit()
            raise ValueError(f"Dataset {model_record.training_dataset_id} not found")

        _publish_progress(model_id, "starting", 2, f"Starting training for {model_record.name}")

        try:
            storage = StorageService()
            file_bytes = await storage.download(dataset.s3_key)
            df = _load_dataframe(file_bytes, dataset.file_format)

            target = model_record.target_column

            # Forecasting: rows are dates, features are values at least
            # ``horizon`` steps old, and the split keeps time order.
            is_time_series = bool(model_record.date_column)
            forecast = None
            if is_time_series:
                forecast, X, y, roles, X_train, X_test, y_train, y_test, naive_test = _forecast_data(model_record, df)
                features = forecast.columns
                split_strategy = "time order"
                model_record.task = ModelTask.REGRESSION
                model_record.feature_columns = [forecast.date_column]  # the only input; the rest comes from the stored series
                model_record.hyperparameters = {
                    **(model_record.hyperparameters or {}),
                    "column_roles": roles.summary(), "forecast": forecast.summary(),
                }
            else:
                requested = [c for c in (model_record.feature_columns or []) if c in df.columns and c != target]
                features = requested or [c for c in df.columns if c != target]
                X = df[features].copy()
                y = df[target].copy()

            label_encoders = {}
            if not is_time_series:
                # Rows without a target can't be learned from.
                has_target = y.notna()
                if not has_target.all():
                    X, y = X[has_target], y[has_target]
                if len(X) < 10:
                    raise ValueError(f"Need at least 10 rows with a value in '{target}' to train; found {len(X)}.")

                # Leave out identifiers, constant and free-text columns; dates become
                # calendar features inside the pipeline.
                roles = detect_column_roles(X)
                if not roles.used:
                    raise ValueError(
                        "No usable feature columns: " + ", ".join(f"{c} ({r})" for c, r in roles.dropped.items())
                    )
                features = roles.used
                X = X[features].copy()
                # Same input typing as at prediction time (see inference.prepare_input):
                # numbers coerced (junk -> missing), categories compared as text.
                for col in roles.numeric:
                    X[col] = pd.to_numeric(X[col], errors="coerce").replace([np.inf, -np.inf], np.nan).astype(float)
                for col in roles.categorical + roles.high_cardinality:
                    X[col] = X[col].astype(object).map(as_text)
                for col in roles.text:
                    X[col] = X[col].astype(object)
                model_record.feature_columns = features
                model_record.hyperparameters = {**(model_record.hyperparameters or {}), "column_roles": roles.summary()}

                # Classification targets are always label-encoded (strings AND numbers),
                # so the model's classes are 0..k-1 and the stored encoder is the single
                # source of truth for turning predictions back into labels.
                if model_record.task == ModelTask.REGRESSION and pd.to_numeric(y, errors="coerce").isna().any():
                    model_record.task = ModelTask.CLASSIFICATION  # text labels can't be regressed
                if model_record.task == ModelTask.REGRESSION:
                    y = pd.to_numeric(y).astype(float)
                if model_record.task == ModelTask.CLASSIFICATION:
                    from sklearn.preprocessing import LabelEncoder
                    # Whole-number classes read as floats (a column with blanks) stay whole: "1", not "1.0".
                    if pd.api.types.is_float_dtype(y) and np.allclose(y, np.round(y)):
                        y = y.round().astype("int64")
                    target_le = LabelEncoder()
                    y = pd.Series(target_le.fit_transform(y.astype(str) if y.dtype in ("object", "bool") else y), index=y.index)
                    label_encoders["__target__"] = target_le
                    model_record.class_names = [
                        str(int(c)) if isinstance(c, (float, np.floating)) and float(c).is_integer() else str(c)
                        for c in target_le.classes_.tolist()
                    ]

        except Exception as e:
            await _record_failure(db, model_record, e)
            raise

        model_record.status = JobStatus.RUNNING
        await db.commit()

        _publish_progress(model_id, "data_loading", 5, "Dataset loaded, starting preprocessing")

        tracking_uri = model_record.mlflow_tracking_uri or settings.MLFLOW_TRACKING_URI
        local_uri = f"sqlite:///{settings.MLFLOW_DATA_DIR}/mlflow.db"

        while mlflow.active_run() is not None:  # never nest under a run left open by an earlier task
            mlflow.end_run()
        try:
            mlflow.set_tracking_uri(tracking_uri)
            mlflow.start_run(run_name=f"{model_record.name}-v{model_record.version}")
        except Exception:
            mlflow.set_tracking_uri(local_uri)
            mlflow.start_run(run_name=f"{model_record.name}-v{model_record.version}")

        run = mlflow.active_run()

        try:
            mlflow.log_params({
                "model_type": model_record.algorithm,
                "task": model_record.task.value,
                "target": target,
                "n_features": X.shape[1],
                "n_samples": X.shape[0],
                **model_record.hyperparameters,
            })

            if not is_time_series:
                # Tabular rows are exchangeable: hold out a random (stratified
                # for classes) share. Only forecasting keeps time order.
                test_size = float(model_record.hyperparameters.get("test_split", 0.2) or 0.2)
                stratify = None
                if model_record.task == ModelTask.CLASSIFICATION:
                    counts = y.value_counts()
                    if counts.min() >= 2 and int(round(len(y) * test_size)) >= len(counts):
                        stratify = y
                X_train, X_test, y_train, y_test = train_test_split(
                    X, y, test_size=test_size, random_state=RANDOM_STATE, stratify=stratify,
                )
                split_strategy = "stratified random" if stratify is not None else "random"
                mlflow.log_param("split_strategy", split_strategy)
                mlflow.log_param("test_split", test_size)
            else:
                mlflow.log_params({"split_strategy": split_strategy, "test_rows": len(X_test),
                                   "forecast_horizon": forecast.horizon})

            numeric_cols = roles.numeric
            categorical_cols = roles.categorical
            if model_record.task == ModelTask.CLASSIFICATION:
                target_type = "multiclass" if len(label_encoders["__target__"].classes_) > 2 else "binary"
            else:
                target_type = "continuous"
            preprocessor = _build_preprocessor(numeric_cols, categorical_cols, roles.dates,
                                               roles.text, roles.high_cardinality, target_type)

            # Imbalanced classes: weight each class by its inverse frequency.
            use_balanced = False
            if model_record.task == ModelTask.CLASSIFICATION:
                class_counts = np.bincount(y_train.astype(int))
                min_class_pct = class_counts[class_counts > 0].min() / len(y_train)
                if min_class_pct < 0.15:
                    use_balanced = True
                    mlflow.log_param("class_weight", "balanced")
                    mlflow.log_param("min_class_pct", float(min_class_pct))

            use_automl = model_record.hyperparameters.get("use_automl", False)
            is_automl = model_record.algorithm in ("auto", "flaml", "autogluon")

            _publish_progress(model_id, "preprocessing", 15, "Building preprocessing pipeline")

            fit_params: dict = {}
            if is_automl or use_automl:
                # AutoML searches on the already-encoded matrix, then its best
                # estimator is refit inside the same pipeline as every model.
                search_prep = Pipeline([("preprocessor", clone(preprocessor)), ("scaler", RobustScaler())])
                Xt_train = search_prep.fit_transform(X_train, y_train)
                weights = None
                if use_balanced:
                    from sklearn.utils.class_weight import compute_sample_weight
                    weights = compute_sample_weight("balanced", y_train)
                automl_engine = _run_automl(
                    Xt_train, y_train.to_numpy(), model_record,
                    int(model_record.hyperparameters.get("time_budget", 300)),
                    time_ordered=is_time_series, sample_weight=weights,
                )
                estimator = automl_engine["model"]
                if use_balanced:
                    # The winner is refit with balanced classes too: its own
                    # class_weight where it has one, else sample weights.
                    if _supports_class_weight(estimator):
                        estimator.set_params(class_weight="balanced")
                    else:
                        fit_params["model__sample_weight"] = weights
                model_record.algorithm = automl_engine.get("algorithm", model_record.algorithm)
                model_record.framework = automl_engine.get("framework", "automl")
                model_record.best_model_name = automl_engine.get("best_model_name")
                model_record.ensemble_models = automl_engine.get("ensemble_models")
                model_record.automl_details = automl_engine.get("automl_details")
                _publish_progress(model_id, "automl", 50, f"AutoML picked {model_record.best_model_name or 'a model'}")
            else:
                hp = model_record.hyperparameters
                estimator = _build_model(model_record.algorithm, hp, model_record.task, use_balanced)
                if use_balanced and not _supports_class_weight(estimator):
                    from sklearn.utils.class_weight import compute_sample_weight
                    fit_params["model__sample_weight"] = compute_sample_weight("balanced", y_train)
                if hp.get("tune"):
                    from app.services import tuning

                    if tuning.can_tune(model_record.algorithm):
                        trials = int(hp.get("tuning_trials", 30) or 30)
                        _publish_progress(model_id, "tuning", 18, f"Tuning {model_record.algorithm} ({trials} tries)")
                        fixed = {k for k in hp if k in estimator.get_params()} - {"class_weight"}

                        def make_pipeline(params, _pre=preprocessor):
                            return Pipeline([
                                ("preprocessor", clone(_pre)), ("scaler", RobustScaler()),
                                ("model", _build_model(model_record.algorithm, {**hp, **params},
                                                       model_record.task, use_balanced)),
                            ])

                        summary = tuning.tune(
                            make_pipeline, model_record.algorithm, model_record.task.value, X_train, y_train,
                            fixed=fixed, fit_params=fit_params,
                            folds=int(hp.get("cross_validation_folds", 5) or 5), time_ordered=is_time_series,
                            n_classes=len(label_encoders["__target__"].classes_) if label_encoders else None,
                            trials=trials, timeout=float(hp.get("time_budget", 300) or 300),
                            progress=lambda i, n, best: _publish_progress(
                                model_id, "tuning", 18 + int(12 * i / max(n, 1)), f"Tuning: try {i}/{n}, best CV {best:.4f}"),
                        )
                        if summary:
                            estimator = _build_model(model_record.algorithm, {**hp, **summary["best_params"]},
                                                     model_record.task, use_balanced)
                            mlflow.log_params({f"tuned_{k}": v for k, v in summary["best_params"].items()})
                        model_record.hyperparameters = {**model_record.hyperparameters, "tuning": summary or {
                            "skipped": "the default settings could not be cross-validated"}}
                    else:
                        model_record.hyperparameters = {**model_record.hyperparameters, "tuning": {
                            "skipped": f"{model_record.algorithm} has no hyperparameters to tune"}}

            pipeline = Pipeline([
                ("preprocessor", preprocessor),
                ("scaler", RobustScaler()),
                ("model", estimator),
            ])
            if model_record.task == ModelTask.CLASSIFICATION:
                # What the notebook repeats: how classes were balanced, if at all.
                balance = None
                if "model__sample_weight" in fit_params:
                    balance = "sample_weight"
                elif estimator.get_params().get("class_weight") == "balanced":
                    balance = "class_weight"
                model_record.hyperparameters = {**model_record.hyperparameters, "class_balance": balance}

            is_classification = model_record.task == ModelTask.CLASSIFICATION
            n_classes = len(label_encoders["__target__"].classes_) if is_classification else None

            # Cross-validation on the training share (also gives the
            # out-of-fold predictions that calibrate the prediction ranges).
            _publish_progress(model_id, "cross_validation", 30, "Cross-validating")
            cv_folds = int(model_record.hyperparameters.get("cross_validation_folds", 5) or 5)
            cv = evaluation.cross_validate(
                pipeline, X_train, y_train, model_record.task.value, cv_folds,
                fit_params=fit_params, time_ordered=is_time_series, seed=RANDOM_STATE, n_classes=n_classes,
            )
            if forecast:
                # Level or change since the last known value: keep whichever
                # cross-validates better (change follows trends trees can't).
                from app.services.features import ChangeFromLast

                change = ChangeFromLast(clone(pipeline), f"{target}_lag_{forecast.horizon}")
                cv_change = evaluation.cross_validate(
                    change, X_train, y_train, model_record.task.value, cv_folds,
                    fit_params=fit_params, time_ordered=True, seed=RANDOM_STATE,
                )
                level_r2 = cv["metrics"]["r2"]["mean"] if cv else None
                change_r2 = cv_change["metrics"]["r2"]["mean"] if cv_change else None
                use_change = change_r2 is not None and (level_r2 is None or change_r2 > level_r2)
                if use_change:
                    pipeline, cv = change, cv_change
                model_record.hyperparameters = {
                    **model_record.hyperparameters,
                    "forecast": {
                        **model_record.hyperparameters["forecast"],
                        "learns": "change since last known value" if use_change else "level",
                        "cv_r2": {"level": level_r2, "change": change_r2},
                    },
                }
            if cv:
                mlflow.log_metrics({f"cv_{k}_mean": v["mean"] for k, v in cv["metrics"].items()})

            pipeline.fit(X_train, y_train, **fit_params)
            y_pred = pipeline.predict(X_test)
            y_proba = pipeline.predict_proba(X_test) if (
                is_classification and hasattr(pipeline, "predict_proba")
            ) else None
            if y_proba is not None and y_proba.shape[1] != n_classes:
                # A class absent from the training split has no column: put
                # each column under its class index, zeros for the missing ones.
                full = np.zeros((len(X_test), n_classes))
                full[:, np.asarray(pipeline.classes_).astype(int)] = y_proba
                y_proba = full

            _publish_progress(model_id, "training_complete", 60, f"Training complete with {model_record.algorithm}")

            # ── Evaluation on the held-out rows ──
            conformal = None
            if not is_classification and cv:
                conformal = evaluation.conformal_ranges(y_train, cv["oof_pred"], y_test, y_pred)
            metrics, model_record.evaluation = evaluation.build(
                task=model_record.task.value,
                y_train=y_train, y_test=y_test, y_pred=y_pred, y_proba=y_proba,
                class_labels=model_record.class_names if is_classification else None,
                cv=cv, conformal=conformal, n_train=len(X_train), n_test=len(X_test),
                split=split_strategy,
                base=evaluation.naive_baseline(y_test, naive_test, y_train, forecast.horizon) if forecast else None,
            )
            if forecast:
                model_record.evaluation["plots"]["forecast"] = _forecast_plot(
                    pipeline, forecast, X_train, y_train, X_test, y_test, y_pred, conformal,
                )

            _publish_progress(model_id, "evaluation", 70, f"Evaluation: {metrics}", metrics)

            mlflow.log_metrics(metrics)

            try:
                mlflow.sklearn.log_model(pipeline, name="model", serialization_format="cloudpickle")
            except Exception as mlf_err:
                logger.warning(f"MLflow log_model skipped ({mlf_err})")

            # Importance and SHAP go through the same inference module that
            # serves predictions, so names are always the original columns.
            from app.services import inference
            background = X_train.sample(n=min(200, len(X_train)), random_state=RANDOM_STATE)
            loaded = inference.from_artifacts(
                {"pipeline": pipeline, "features": features, "encoders": label_encoders, "background": background},
                model_record.task,
            )
            imp = inference.feature_importance(loaded)
            mlflow.log_dict({"feature_importance": imp}, "feature_importance.json")

            _publish_progress(model_id, "shap", 85, "Computing SHAP explanations")
            shap_result = _compute_shap_summary(loaded, X_test)
            if shap_result:
                model_record.shap_values = shap_result

            model_record.metrics = metrics
            model_record.feature_importance = imp
            model_record.mlflow_run_id = run.info.run_id
            model_record.status = JobStatus.COMPLETED

            # Save the entire pipeline + analysis artifacts
            model_buffer = BytesIO()
            cloudpickle.dump({
                "format_version": 2,
                "pipeline": pipeline,
                "features": features,
                "target": target,
                "task": model_record.task.value,
                "encoders": label_encoders,
                "background": background,
                "training_stats": {
                    "n_samples": int(len(X)),
                    "n_features": int(X.shape[1]),
                    "feature_distributions": _compute_feature_stats(X_train, numeric_cols),
                    "class_distribution": _compute_class_distribution(y_train) if model_record.task == ModelTask.CLASSIFICATION else None,
                },
                "conformal": conformal,
                "forecast": forecast,
            }, model_buffer)
            model_s3_key = f"models/{model_record.id}/model.pkl"
            await storage.upload(model_s3_key, model_buffer.getvalue())
            model_record.model_s3_key = model_s3_key

            # Send notification
            try:
                from app.models.notification import NotificationType
                await send_notification(
                    db,
                    workspace_id=model_record.workspace_id,
                    user_id=model_record.creator_id,
                    type=NotificationType.TRAINING_COMPLETE,
                    title=f"Training Complete: {model_record.name}",
                    body=f"Model {model_record.name} v{model_record.version} finished training with R²={metrics.get('r2', metrics.get('accuracy', 'N/A'))}.",
                    data={"model_id": str(model_record.id), "metrics": metrics},
                )
            except Exception:
                pass

            _publish_progress(model_id, "completed", 100, "Training complete")
            await db.commit()

            return {"model_id": str(model_record.id), "metrics": metrics}

        except Exception as e:
            await db.rollback()
            model_record = await db.get(Model, uuid.UUID(model_id))
            await _record_failure(db, model_record, e)
            raise
        finally:
            mlflow.end_run()


def _forecast_data(model_record: Model, df: pd.DataFrame):
    """Rows, split and naive forecast for a forecasting model.

    Other numeric columns enter only through their value ``horizon`` steps
    back (their value on the forecast date isn't known yet); text and date
    columns are left out for the same reason.
    """
    from app.services.features import ColumnRoles, ForecastError, forecast_frame, make_forecast_spec, prepare_series

    target, date_col = model_record.target_column, model_record.date_column
    horizon = int(model_record.forecast_horizon or 30)
    candidates = [c for c in (model_record.feature_columns or []) if c in df.columns and c not in (target, date_col)]
    found = detect_column_roles(df[candidates]) if candidates else ColumnRoles()
    dropped = dict(found.dropped)
    for col in found.categorical + found.high_cardinality + found.dates + found.text:
        dropped[col] = "not known ahead (forecasting)"

    series = prepare_series(df, date_col, target, found.numeric)
    spec = make_forecast_spec(series, date_col, target, horizon, found.numeric)
    X = forecast_frame(spec, series[date_col])
    y = series[target]
    keep = (np.arange(len(series)) >= spec.warmup) & y.notna().to_numpy()
    X, y = X[keep].reset_index(drop=True), y[keep].reset_index(drop=True)

    test_share = float((model_record.hyperparameters or {}).get("test_split", 0.2) or 0.2)
    n_test = max(horizon, int(round(test_share * len(X))))
    n_train = len(X) - n_test
    if n_train < 20:
        raise ForecastError(
            f"Not enough history to forecast {horizon} steps ahead: {len(series)} rows leave {max(n_train, 0)} "
            f"for training after {spec.warmup} warm-up rows and {n_test} test rows (need at least 20). "
            "Use a shorter horizon or more data."
        )
    roles = ColumnRoles(numeric=spec.lag_columns, dates=[date_col], dropped=dropped)
    naive = X[f"{target}_lag_{horizon}"].iloc[n_train:].to_numpy()
    return (spec, X, y, roles, X.iloc[:n_train], X.iloc[n_train:], y.iloc[:n_train], y.iloc[n_train:], naive)


def _forecast_plot(pipeline, spec, X_train, y_train, X_test, y_test, y_pred, conformal) -> dict:
    """Recent history, the test period (actual vs forecast) and the next ``horizon`` steps."""
    from app.services.evaluation import interval_for
    from app.services.features import forecast_frame

    def iso(values) -> list[str]:
        return [pd.Timestamp(v).isoformat() for v in values]

    keep = min(len(y_train), max(len(y_test), 3 * spec.horizon, 60))  # enough history for context
    future_dates = spec.future_dates()
    future = [float(v) for v in pipeline.predict(forecast_frame(spec, future_dates))]
    ranges = [interval_for(conformal, v) for v in future]
    return {
        "date_column": spec.date_column,
        "horizon": spec.horizon,
        "history": {"dates": iso(X_train[spec.date_column].iloc[-keep:] if keep else []),
                    "actual": [float(v) for v in (y_train.iloc[-keep:] if keep else [])]},
        "test": {"dates": iso(X_test[spec.date_column]), "actual": [float(v) for v in y_test],
                 "predicted": [float(v) for v in y_pred]},
        "future": {"dates": iso(future_dates), "predicted": future,
                   "lower": [r["lower"] if r else None for r in ranges],
                   "upper": [r["upper"] if r else None for r in ranges]},
    }


def _build_preprocessor(numeric_cols: list[str], categorical_cols: list[str], date_cols: list[str] | None = None,
                        text_cols: list[str] | None = None, high_cardinality_cols: list[str] | None = None,
                        target_type: str = "continuous"):
    """ColumnTransformer: numbers (median-imputed), categories (one-hot), dates (calendar parts),
    many-valued categories (target-encoded) and free text (TF-IDF word weights).

    Outliers are left alone: clipping to the IQR erased any sparse column
    (e.g. a 0/1 flag that is 1 in under a quarter of rows), and the model
    families used here are robust to extreme values or regularised.

    Target encoding replaces each category by the target's mean for it (per
    class for several classes). ``TargetEncoder`` fits it with internal
    cross-fitting, so a row's own target never leaks into its encoding;
    unseen categories get the overall mean. ``target_type`` is "continuous",
    "binary" or "multiclass" (set explicitly: whole-number regression targets
    would otherwise be read as classes).
    """
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder, TargetEncoder

    transformers = []

    if numeric_cols:
        numeric_pipe = Pipeline([("imputer", SimpleImputer(strategy="median"))])
        transformers.append(("numeric", numeric_pipe, numeric_cols))

    if categorical_cols:
        categorical_pipe = Pipeline([
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("encoder", OneHotEncoder(handle_unknown="ignore", sparse_output=False, max_categories=50)),
        ])
        transformers.append(("categorical", categorical_pipe, categorical_cols))

    if high_cardinality_cols:
        # Missing values stay a category of their own.
        transformers.append(("high_cardinality",
                             TargetEncoder(target_type=target_type, shuffle=True, random_state=42),
                             high_cardinality_cols))

    if date_cols:
        transformers.append(("date", DateFeatures(), date_cols))

    if text_cols:
        transformers.append(("text", TextFeatures(), text_cols))

    return ColumnTransformer(
        transformers=transformers,
        remainder="drop",
        sparse_threshold=0.0,
    )


from sklearn.base import BaseEstimator, TransformerMixin


class OutlierClipper(BaseEstimator, TransformerMixin):
    """Clip outliers to IQR bounds (1.5 * IQR).

    No longer used in new pipelines; kept so models saved with it still load.
    """

    def __init__(self, factor: float = 1.5):
        self.factor = factor

    def fit(self, X, y=None):
        X_arr = np.asarray(X, dtype=float)
        q1 = np.nanpercentile(X_arr, 25, axis=0)
        q3 = np.nanpercentile(X_arr, 75, axis=0)
        iqr = q3 - q1
        self.lower_ = q1 - self.factor * iqr
        self.upper_ = q3 + self.factor * iqr
        self.n_features_in_ = X_arr.shape[1]
        return self

    def transform(self, X):
        X_arr = np.asarray(X, dtype=float)
        return np.clip(X_arr, self.lower_, self.upper_)

    def get_feature_names_out(self, input_features=None):
        return input_features


def _compute_feature_stats(X: pd.DataFrame, numeric_cols: list[str]) -> dict:
    """Store training feature distributions for drift detection."""
    stats = {}
    for col in numeric_cols:
        if col in X.columns:
            series = X[col].dropna()
            if len(series) > 0:
                stats[col] = {
                    "mean": float(series.mean()),
                    "std": float(series.std()),
                    "min": float(series.min()),
                    "max": float(series.max()),
                    "q25": float(series.quantile(0.25)),
                    "q75": float(series.quantile(0.75)),
                }
    return stats


def _compute_class_distribution(y) -> dict:
    """Store class distribution for imbalance detection."""
    unique, counts = np.unique(y, return_counts=True)
    total = len(y)
    return {str(c): {"count": int(n), "pct": float(n / total)} for c, n in zip(unique, counts)}


def _build_model(algorithm: str, params: dict, task: ModelTask, use_balanced: bool = False):
    """Build estimator with class_weight support for imbalanced data."""
    from lightgbm import LGBMClassifier, LGBMRegressor
    from sklearn.ensemble import (
        GradientBoostingClassifier,
        GradientBoostingRegressor,
        RandomForestClassifier,
        RandomForestRegressor,
    )
    from sklearn.linear_model import LinearRegression, LogisticRegression
    from xgboost import XGBClassifier, XGBRegressor

    classifiers = {
        "random_forest": RandomForestClassifier,
        "gradient_boosting": GradientBoostingClassifier,
        "xgboost": XGBClassifier,
        "lightgbm": LGBMClassifier,
        "logistic_regression": LogisticRegression,
    }
    regressors = {
        "random_forest": RandomForestRegressor,
        "gradient_boosting": GradientBoostingRegressor,
        "xgboost": XGBRegressor,
        "lightgbm": LGBMRegressor,
        "linear_regression": LinearRegression,
    }

    mapping = classifiers if task == ModelTask.CLASSIFICATION else regressors
    if algorithm not in mapping:
        raise ValueError(f"Unknown algorithm '{algorithm}' for task {task.value}")

    # ``hyperparameters`` also carries training settings (time budget, test
    # split, column roles ...): pass on only what this estimator accepts.
    accepted = set(mapping[algorithm]().get_params())
    clean_params = {k: v for k, v in (params or {}).items() if k in accepted}
    ignored = sorted(set(params or {}) - accepted - {
        "time_budget", "use_automl", "test_split", "cross_validation_folds", "column_roles",
        "class_balance", "forecast", "tune", "tuning_trials", "tuning", "automl_max_iter",
    })
    if ignored:
        logger.warning(f"Ignoring settings not used by {algorithm}: {ignored}")

    # Imbalanced classes: estimators with class_weight use it; the others
    # (gradient boosting, XGBoost) get balanced sample weights at fit time.
    if use_balanced and task == ModelTask.CLASSIFICATION and algorithm in (
        "random_forest", "logistic_regression", "lightgbm",
    ):
        clean_params.setdefault("class_weight", "balanced")

    estimator = mapping[algorithm](**clean_params)
    if "random_state" in estimator.get_params() and "random_state" not in clean_params:
        estimator.set_params(random_state=RANDOM_STATE)
    if algorithm == "logistic_regression" and "max_iter" not in clean_params:
        estimator.set_params(max_iter=2000)

    # For XGBoost/LightGBM, set eval_metric to suppress warnings
    if algorithm == "xgboost":
        if task == ModelTask.CLASSIFICATION:
            estimator.set_params(eval_metric="logloss")
        else:
            estimator.set_params(eval_metric="rmse")
    elif algorithm == "lightgbm":
        estimator.set_params(verbosity=-1)

    return estimator


def _supports_class_weight(estimator) -> bool:
    return "class_weight" in estimator.get_params()


def _run_automl(Xt_train: np.ndarray, y_train: np.ndarray, model_record: Model, time_budget: int,
                time_ordered: bool = False, sample_weight: np.ndarray | None = None) -> dict:
    """Search for the best estimator on the encoded training matrix.

    Returns an *unfitted* copy of the winner; the caller fits it inside the
    standard pipeline so predictions, SHAP and serving work like any model.

    AutoGluon is not used: its models live in a folder on local disk that
    does not travel with the saved model file, and it cannot sit inside a
    scikit-learn pipeline, so its models could not be served or explained.
    """
    from sklearn.base import clone

    import mlflow.sklearn

    is_classification = model_record.task == ModelTask.CLASSIFICATION
    mlflow.sklearn.autolog(disable=True)

    try:
        from flaml import AutoML

        automl = AutoML()
        automl.fit(
            Xt_train, y_train,
            task="classification" if is_classification else "regression",
            metric="log_loss" if is_classification else "r2",
            time_budget=time_budget, seed=RANDOM_STATE, verbose=0,
            eval_method="cv", n_splits=3, mlflow_logging=False,
            # Forecast rows are in date order: validate on later rows only.
            **({"split_type": "time"} if time_ordered else {}),
            # Imbalanced classes: the search scores candidates with balanced weights.
            **({"sample_weight": sample_weight} if sample_weight is not None else {}),
            # A cap on tries makes the search repeatable (a time limit alone
            # depends on machine load); the time budget still applies.
            **({"max_iter": int(max_iter)} if (max_iter := (model_record.hyperparameters or {}).get("automl_max_iter")) else {}),
        )
        best = clone(automl.model.estimator)
        if "random_state" in best.get_params():
            best.set_params(random_state=RANDOM_STATE)
        best_name = type(best).__name__
        tried = sorted(getattr(automl, "best_loss_per_estimator", {}) or {})
        return {
            "model": best,
            "algorithm": f"flaml:{automl.best_estimator}",
            "framework": "flaml",
            "best_model_name": best_name,
            "ensemble_models": tried,
            "automl_details": {
                "engine": "flaml",
                "best_model": best_name,
                "best_config": {k: to_plain(v) for k, v in (automl.best_config or {}).items()},
                "best_cv_loss": to_plain(automl.best_loss),
                "metric": "log_loss" if is_classification else "r2",
                # Best cross-validated score of each algorithm FLAML tried
                # (log-loss: lower is better; r2: higher is better).
                "leaderboard": sorted(
                    (
                        {"model": k, "score_val": to_plain(v if is_classification else 1 - v)}
                        for k, v in (getattr(automl, "best_loss_per_estimator", {}) or {}).items()
                        if v is not None and np.isfinite(v)
                    ),
                    key=lambda e: e["score_val"] if is_classification else -e["score_val"],
                ),
                "num_models_tried": len(tried),
                "time_budget": time_budget,
            },
        }
    except Exception as e:
        logger.warning(f"FLAML failed: {e}. Falling back to RandomForest.")

    from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor

    cls = RandomForestClassifier if is_classification else RandomForestRegressor
    return {
        "model": cls(n_estimators=200, random_state=RANDOM_STATE, n_jobs=-1),
        "algorithm": "random_forest",
        "framework": "sklearn",
        "best_model_name": "RandomForest",
        "ensemble_models": [],
        "automl_details": {
            "engine": "fallback", "best_model": "RandomForest",
            "num_models_tried": 0, "reason": "FLAML unavailable or failed", "time_budget": time_budget,
        },
    }


def to_plain(value):
    """JSON-safe scalar (FLAML returns numpy numbers and inf losses)."""
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (float, np.floating)):
        return float(value) if np.isfinite(value) else None
    if isinstance(value, (str, int, bool)) or value is None:
        return value
    return str(value)


def _load_dataframe(data: bytes, fmt: str) -> pd.DataFrame:
    if fmt == "csv":
        return pd.read_csv(BytesIO(data))
    elif fmt == "parquet":
        return pd.read_parquet(BytesIO(data))
    elif fmt in ("xlsx", "xls"):
        return pd.read_excel(BytesIO(data))
    elif fmt == "json":
        return pd.read_json(BytesIO(data))
    raise ValueError(f"Unsupported format: {fmt}")


def _compute_shap_summary(loaded, X_eval: pd.DataFrame) -> dict | None:
    """Global mean |SHAP| per original column plus five example rows."""
    import logging

    from app.services import inference

    try:
        sample = X_eval.head(100)
        X = inference.prepare_input(loaded, sample, require_all=False)
        explanation = inference.explain(loaded, X, per_row_predicted_class=True)
        global_shap = dict(sorted(explanation.mean_abs().items(), key=lambda kv: kv[1], reverse=True))
        samples = [
            {
                "features": {f: inference.to_jsonable(sample.iloc[i][f]) for f in loaded.features},
                "values": explanation.row(i),
            }
            for i in range(min(5, len(sample)))
        ]
        return {
            "global": global_shap,
            "samples": samples,
            "explained_class": explanation.explained_class,
            "output_space": explanation.output_space,
        }
    except Exception:
        logging.getLogger(__name__).warning("SHAP summary failed", exc_info=True)
        return None
