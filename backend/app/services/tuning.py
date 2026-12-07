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


SPACES = {
    "random_forest": _forest,
    "gradient_boosting": _gradient_boosting,
    "xgboost": _xgboost,
    "lightgbm": _lightgbm,
    "logistic_regression": _logistic,
    # linear_regression has nothing to tune.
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
