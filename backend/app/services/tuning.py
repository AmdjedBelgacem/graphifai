"""Hyperparameter search for the manually chosen algorithms (Optuna, TPE).

Every candidate is scored by cross-validation on the TRAINING rows only, with
the same splitter, class weights and primary metric as the reported
cross-validation (f1_macro for classes, r2 for numbers). The defaults are
scored first and kept unless a candidate beats them. The search's best CV
score is optimistic (it is the maximum over many tries); the held-out test
score stays the honest estimate.

Runs one candidate at a time: the estimators thread internally, and the
worker has a history of crashes under extra parallelism.
"""
from __future__ import annotations

import logging
import time

import numpy as np

from app.services import evaluation

logger = logging.getLogger(__name__)

RANDOM_STATE = 42
MAX_FOLDS = 3
PRIMARY = {"classification": "f1_macro", "regression": "r2"}


def _forest(t, task):
    return {
        "n_estimators": t.suggest_int("n_estimators", 100, 500, step=50),
        "max_depth": t.suggest_categorical("max_depth", [None, 4, 6, 8, 12, 16, 24]),
        "min_samples_leaf": t.suggest_int("min_samples_leaf", 1, 20, log=True),
        "max_features": t.suggest_categorical("max_features", ["sqrt", "log2", 0.5, 1.0]),
    }


def _gradient_boosting(t, task):
    return {
        "n_estimators": t.suggest_int("n_estimators", 50, 500, step=50),
        "learning_rate": t.suggest_float("learning_rate", 0.01, 0.3, log=True),
        "max_depth": t.suggest_int("max_depth", 2, 8),
        "subsample": t.suggest_float("subsample", 0.5, 1.0),
        "min_samples_leaf": t.suggest_int("min_samples_leaf", 1, 30, log=True),
    }


def _xgboost(t, task):
    return {
        "n_estimators": t.suggest_int("n_estimators", 50, 600, step=50),
        "learning_rate": t.suggest_float("learning_rate", 0.01, 0.3, log=True),
        "max_depth": t.suggest_int("max_depth", 2, 10),
        "subsample": t.suggest_float("subsample", 0.5, 1.0),
        "colsample_bytree": t.suggest_float("colsample_bytree", 0.5, 1.0),
        "min_child_weight": t.suggest_float("min_child_weight", 1.0, 10.0, log=True),
        "reg_lambda": t.suggest_float("reg_lambda", 1e-3, 10.0, log=True),
    }


def _lightgbm(t, task):
    return {
        "n_estimators": t.suggest_int("n_estimators", 50, 600, step=50),
        "learning_rate": t.suggest_float("learning_rate", 0.01, 0.3, log=True),
        "num_leaves": t.suggest_int("num_leaves", 8, 128, log=True),
        "min_child_samples": t.suggest_int("min_child_samples", 5, 100, log=True),
        "subsample": t.suggest_float("subsample", 0.5, 1.0),
        "subsample_freq": 1,
        "colsample_bytree": t.suggest_float("colsample_bytree", 0.5, 1.0),
        "reg_lambda": t.suggest_float("reg_lambda", 1e-3, 10.0, log=True),
    }


def _logistic(t, task):
    return {"C": t.suggest_float("C", 1e-3, 100.0, log=True)}


def _hist_gradient_boosting(t, task):
    return {
        "max_iter": t.suggest_int("max_iter", 100, 600, step=50),
        "learning_rate": t.suggest_float("learning_rate", 0.01, 0.3, log=True),
        "max_leaf_nodes": t.suggest_int("max_leaf_nodes", 8, 128, log=True),
        "min_samples_leaf": t.suggest_int("min_samples_leaf", 5, 100, log=True),
        "l2_regularization": t.suggest_float("l2_regularization", 1e-4, 10.0, log=True),
    }


def _ridge(t, task):
    return {"alpha": t.suggest_float("alpha", 1e-3, 1e3, log=True)}


def _lasso(t, task):  # standardized target: alpha 1 would drop every column
    return {"alpha": t.suggest_float("alpha", 1e-5, 0.5, log=True)}


def _elastic_net(t, task):
    return {"alpha": t.suggest_float("alpha", 1e-5, 0.5, log=True),
            "l1_ratio": t.suggest_float("l1_ratio", 0.05, 0.95)}


def _svm(t, task):
    params = {"C": t.suggest_float("C", 1e-2, 1e2, log=True),
              "gamma": t.suggest_categorical("gamma", ["scale", "auto"])}
    if task == "regression":
        params["epsilon"] = t.suggest_float("epsilon", 0.01, 0.5, log=True)  # in standardized target units
    return params


def _knn(t, task):
    return {"n_neighbors": t.suggest_int("n_neighbors", 3, 50, log=True),
            "weights": t.suggest_categorical("weights", ["uniform", "distance"]),
            "p": t.suggest_categorical("p", [1, 2])}


def _naive_bayes(t, task):
    return {"var_smoothing": t.suggest_float("var_smoothing", 1e-12, 1e-2, log=True)}


_LAYERS = {"32": (32,), "64": (64,), "64-32": (64, 32), "128-64": (128, 64), "128-64-32": (128, 64, 32)}


def _neural_network(t, task):
    return {
        # Optuna stores only plain values: the layer shape is picked by name.
        "hidden_layer_sizes": _LAYERS[t.suggest_categorical("layers", list(_LAYERS))],
        "alpha": t.suggest_float("alpha", 1e-6, 1e-1, log=True),
        "learning_rate_init": t.suggest_float("learning_rate_init", 1e-4, 1e-2, log=True),
    }


SPACES = {
    "random_forest": _forest,
    "extra_trees": _forest,
    "gradient_boosting": _gradient_boosting,
    "hist_gradient_boosting": _hist_gradient_boosting,
    "xgboost": _xgboost,
    "lightgbm": _lightgbm,
    "logistic_regression": _logistic,
    "ridge": _ridge,
    "lasso": _lasso,
    "elastic_net": _elastic_net,
    "svm": _svm,
    "knn": _knn,
    "naive_bayes": _naive_bayes,
    "neural_network": _neural_network,
    # linear_regression has nothing to tune; stacking's members keep their defaults.
}


def can_tune(algorithm: str) -> bool:
    return algorithm in SPACES


def _plain(v):
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        return float(v)
    return v


def tune(make_pipeline, algorithm: str, task: str, X, y, *, fixed: dict, fit_params: dict, folds: int,
         time_ordered: bool, n_classes: int | None, trials: int, timeout: float, progress=None) -> dict | None:
    """Search ``algorithm``'s space; returns the summary (``best_params`` = what to train with).

    ``make_pipeline(params)`` builds an unfitted pipeline with those estimator
    params. ``fixed`` are the user's explicit settings: never searched.
    """
    import optuna

    if algorithm not in SPACES:
        return None
    metric = PRIMARY[task]
    folds = max(2, min(int(folds), MAX_FOLDS))

    def score(params: dict) -> float | None:
        cv = evaluation.cross_validate(make_pipeline(params), X, y, task, folds, fit_params=fit_params,
                                       time_ordered=time_ordered, seed=RANDOM_STATE, n_classes=n_classes)
        value = (cv.get("metrics") or {}).get(metric, {}).get("mean") if cv else None
        return None if value is None or not np.isfinite(value) else float(value)

    started = time.monotonic()
    default_score = score({})
    if default_score is None:
        logger.warning("Tuning skipped: the default settings could not be cross-validated.")
        return None

    history: list[dict] = []

    def objective(trial):
        params = {k: v for k, v in SPACES[algorithm](trial, task).items() if k not in fixed}
        value = score(params)
        if value is None:
            raise optuna.TrialPruned()
        history.append({"trial": trial.number + 1, "score": value})
        if progress:
            progress(trial.number + 1, trials, max([default_score] + [h["score"] for h in history]))
        return value

    optuna.logging.set_verbosity(optuna.logging.WARNING)
    study = optuna.create_study(direction="maximize", sampler=optuna.samplers.TPESampler(seed=RANDOM_STATE))
    remaining = max(1.0, timeout - (time.monotonic() - started))
    study.optimize(objective, n_trials=int(trials), timeout=remaining, catch=(Exception,))

    completed = [t for t in study.trials if t.state == optuna.trial.TrialState.COMPLETE]
    improved = bool(completed) and study.best_value > default_score
    best_params = {}
    if improved:
        best_params = {k: _plain(v) for k, v in SPACES[algorithm](optuna.trial.FixedTrial(study.best_params), task).items()
                       if k not in fixed}
    best = study.best_value if improved else default_score
    running = default_score
    for h in history:
        running = max(running, h["score"])
        h["best"] = running
    return {
        "metric": metric,
        "folds": folds,
        "trials": len(completed),
        "requested_trials": int(trials),
        "seconds": round(time.monotonic() - started, 1),
        "default_cv_score": default_score,
        "best_cv_score": best,
        "improved": improved,
        "best_params": best_params,
        "fixed": sorted(fixed),
        "history": history[:200],
        "note": "Cross-validated on the training rows; the best score is the top of many tries, "
                "so it runs optimistic. The test score is the unbiased one.",
    }
