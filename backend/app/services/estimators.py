"""The algorithms a model can be trained with, in one place.

``ALGORITHMS`` is the single registry: training, tuning, the API and the end-to-end
test matrix all read it. Every entry builds a plain scikit-learn compatible estimator
that sits as the ``model`` step of the standard pipeline, so every algorithm is served,
explained and reproduced the same way.

Kept in its own module so pickled models can always import the wrapper classes.
"""
from __future__ import annotations

import inspect
from dataclasses import dataclass

import numpy as np
from sklearn.linear_model import ElasticNet, Lasso
from sklearn.neural_network import MLPRegressor
from sklearn.svm import SVR

RANDOM_STATE = 42
CLASSIFICATION = "classification"
REGRESSION = "regression"


class StandardizedTarget:
    """Fit on the target scaled to mean 0 / spread 1; predict back in target units.

    Neural networks and support-vector regression are sensitive to the target's scale
    (a price in the 100 000s would make the network's steps and SVR's margin
    meaningless). Mixed in ahead of the estimator class, so parameters, cloning
    and pickling are the estimator's own.
    """

    def fit(self, X, y, sample_weight=None):
        y = np.asarray(y, dtype=float)
        self.y_mean_ = float(np.mean(y))
        scale = float(np.std(y))
        self.y_scale_ = scale if scale > 0 else 1.0
        kwargs = {"sample_weight": sample_weight} if sample_weight is not None else {}
        super().fit(X, (y - self.y_mean_) / self.y_scale_, **kwargs)
        return self

    def predict(self, X):
        return np.asarray(super().predict(X), dtype=float) * self.y_scale_ + self.y_mean_


class NeuralNetRegressor(StandardizedTarget, MLPRegressor):
    """``MLPRegressor`` trained on the standardized target."""


class SupportVectorRegressor(StandardizedTarget, SVR):
    """``SVR`` trained on the standardized target."""


class LassoRegressor(StandardizedTarget, Lasso):
    """``Lasso`` on the standardized target, so ``alpha`` means the same for any target scale."""


class ElasticNetRegressor(StandardizedTarget, ElasticNet):
    """``ElasticNet`` on the standardized target, so ``alpha`` means the same for any target scale."""


@dataclass(frozen=True)
class Algorithm:
    key: str
    label: str
    tasks: tuple[str, ...]
    family: str  # tree / boosting / linear / kernel / neighbors / probabilistic / neural / ensemble
    note: str = ""


ALGORITHMS: dict[str, Algorithm] = {a.key: a for a in (
    Algorithm("random_forest", "Random Forest", (CLASSIFICATION, REGRESSION), "tree",
              "Many deep trees on random rows and columns; strong default."),
    Algorithm("extra_trees", "Extra Trees", (CLASSIFICATION, REGRESSION), "tree",
              "Like Random Forest with random split points: faster, often smoother."),
    Algorithm("gradient_boosting", "Gradient Boosting", (CLASSIFICATION, REGRESSION), "boosting",
              "Shallow trees added one at a time, each fixing the last."),
    Algorithm("hist_gradient_boosting", "Histogram Gradient Boosting", (CLASSIFICATION, REGRESSION), "boosting",
              "Fast boosting on binned values; good for large tables."),
    Algorithm("xgboost", "XGBoost", (CLASSIFICATION, REGRESSION), "boosting", "Regularised boosting."),
    Algorithm("lightgbm", "LightGBM", (CLASSIFICATION, REGRESSION), "boosting", "Leaf-wise boosting; fast."),
    Algorithm("logistic_regression", "Logistic Regression", (CLASSIFICATION,), "linear",
              "Linear model of the log-odds; easy to read."),
    Algorithm("linear_regression", "Linear Regression", (REGRESSION,), "linear", "Ordinary least squares."),
    Algorithm("ridge", "Ridge", (REGRESSION,), "linear", "Linear with an L2 penalty: stable with related columns."),
    Algorithm("lasso", "Lasso", (REGRESSION,), "linear", "Linear with an L1 penalty: sets weak columns to zero."),
    Algorithm("elastic_net", "Elastic Net", (REGRESSION,), "linear", "Mix of Ridge and Lasso penalties."),
    Algorithm("svm", "Support Vector Machine", (CLASSIFICATION, REGRESSION), "kernel",
              "RBF-kernel SVM; strong on small to mid-sized tables, slow past ~20k rows."),
    Algorithm("knn", "k-Nearest Neighbours", (CLASSIFICATION, REGRESSION), "neighbors",
              "Predicts from the most similar training rows."),
    Algorithm("naive_bayes", "Naive Bayes", (CLASSIFICATION,), "probabilistic",
              "Gaussian Naive Bayes; a fast, simple baseline."),
    Algorithm("neural_network", "Neural Network (MLP)", (CLASSIFICATION, REGRESSION), "neural",
              "Two hidden layers with early stopping."),
    Algorithm("stacking", "Stacking Ensemble", (CLASSIFICATION, REGRESSION), "ensemble",
              "Random Forest + Histogram Gradient Boosting + a linear model, combined by a linear model "
              "trained on their cross-validated predictions."),
)}

ALGORITHMS_BY_TASK = {
    task: tuple(k for k, a in ALGORITHMS.items() if task in a.tasks) for task in (CLASSIFICATION, REGRESSION)
}

# Settings that live in ``hyperparameters`` but are not estimator parameters.
TRAINING_SETTINGS = frozenset({
    "time_budget", "use_automl", "test_split", "cross_validation_folds", "column_roles", "class_balance",
    "forecast", "tune", "tuning_trials", "tuning", "automl_max_iter", "threshold", "group_column",
    "series_column", "known_ahead", "known_columns", "text_topics", "image_encoder", "text_encoder",
    "encoder_epochs", "auto_deploy", "auto_deploy_result",
    "scheduled_by",
})


def _classes(task: str) -> dict:
    from lightgbm import LGBMClassifier, LGBMRegressor
    from sklearn.ensemble import (
        ExtraTreesClassifier, ExtraTreesRegressor, GradientBoostingClassifier, GradientBoostingRegressor,
        HistGradientBoostingClassifier, HistGradientBoostingRegressor, RandomForestClassifier,
        RandomForestRegressor, StackingClassifier, StackingRegressor,
    )
    from sklearn.linear_model import LinearRegression, LogisticRegression, Ridge
    from sklearn.naive_bayes import GaussianNB
    from sklearn.neighbors import KNeighborsClassifier, KNeighborsRegressor
    from sklearn.neural_network import MLPClassifier
    from sklearn.svm import SVC
    from xgboost import XGBClassifier, XGBRegressor

    if task == CLASSIFICATION:
        return {
            "random_forest": RandomForestClassifier, "extra_trees": ExtraTreesClassifier,
            "gradient_boosting": GradientBoostingClassifier, "hist_gradient_boosting": HistGradientBoostingClassifier,
            "xgboost": XGBClassifier, "lightgbm": LGBMClassifier, "logistic_regression": LogisticRegression,
            "svm": SVC, "knn": KNeighborsClassifier, "naive_bayes": GaussianNB, "neural_network": MLPClassifier,
            "stacking": StackingClassifier,
        }
    return {
        "random_forest": RandomForestRegressor, "extra_trees": ExtraTreesRegressor,
        "gradient_boosting": GradientBoostingRegressor, "hist_gradient_boosting": HistGradientBoostingRegressor,
        "xgboost": XGBRegressor, "lightgbm": LGBMRegressor, "linear_regression": LinearRegression,
        "ridge": Ridge, "lasso": LassoRegressor, "elastic_net": ElasticNetRegressor, "svm": SupportVectorRegressor,
        "knn": KNeighborsRegressor, "neural_network": NeuralNetRegressor, "stacking": StackingRegressor,
    }


def _stacking_members(task: str, balanced: bool) -> dict:
    from sklearn.ensemble import (
        HistGradientBoostingClassifier, HistGradientBoostingRegressor, RandomForestClassifier, RandomForestRegressor,
    )
    from sklearn.linear_model import LogisticRegression, RidgeCV

    weight = {"class_weight": "balanced"} if balanced else {}
    if task == CLASSIFICATION:
        return {
            "estimators": [
                ("random_forest", RandomForestClassifier(n_estimators=200, random_state=RANDOM_STATE, **weight)),
                ("hist_gradient_boosting", HistGradientBoostingClassifier(random_state=RANDOM_STATE, **weight)),
                ("logistic_regression", LogisticRegression(max_iter=2000, **weight)),
            ],
            "final_estimator": LogisticRegression(max_iter=2000, **weight),
            "cv": 5,
            "stack_method": "predict_proba",
        }
    return {
        "estimators": [
            ("random_forest", RandomForestRegressor(n_estimators=200, random_state=RANDOM_STATE)),
            ("hist_gradient_boosting", HistGradientBoostingRegressor(random_state=RANDOM_STATE)),
            ("ridge", RidgeCV()),
        ],
        "final_estimator": RidgeCV(),
        "cv": 5,
    }


# Defaults that differ from the library's, chosen for tabular data of any size.
def _defaults(key: str, task: str) -> dict:
    return {
        "logistic_regression": {"max_iter": 2000},
        "svm": {"probability": True} if task == CLASSIFICATION else {},
        "knn": {"n_neighbors": 15},
        "neural_network": {"hidden_layer_sizes": (64, 32), "early_stopping": True, "max_iter": 500,
                           "n_iter_no_change": 15},
        # Penalties in standardized-target units: 0.01 keeps every real effect, drops pure noise.
        "lasso": {"alpha": 0.01, "max_iter": 20000},
        "elastic_net": {"alpha": 0.01, "l1_ratio": 0.5, "max_iter": 20000},
        "xgboost": {"eval_metric": "logloss" if task == CLASSIFICATION else "rmse"},
        "lightgbm": {"verbosity": -1},
    }.get(key, {})


def estimator_class(key: str, task: str):
    mapping = _classes(task)
    if key not in mapping:
        raise ValueError(f"Unknown algorithm '{key}' for task {task}")
    return mapping[key]


def build(key: str, params: dict | None, task: str, balanced: bool = False):
    """The unfitted estimator for ``key`` with the accepted ``params`` (others are ignored)."""
    cls = estimator_class(key, task)
    if key == "stacking":
        base = _stacking_members(task, balanced)
        accepted = set(cls(**base).get_params(deep=False))
    else:
        base = {}
        accepted = set(cls().get_params())
    params = {k: v for k, v in (params or {}).items() if k in accepted}
    if key == "neural_network" and isinstance(params.get("hidden_layer_sizes"), list):
        params["hidden_layer_sizes"] = tuple(params["hidden_layer_sizes"])  # JSON turns tuples into lists
    merged = {**base, **_defaults(key, task), **params}
    estimator = cls(**merged)
    names = estimator.get_params(deep=False)
    if "random_state" in names and "random_state" not in params:
        estimator.set_params(random_state=RANDOM_STATE)
    # Imbalanced classes: estimators with class_weight use it; the others get
    # balanced sample weights at fit time when they accept them (see sample_weight_ok).
    if balanced and task == CLASSIFICATION and "class_weight" in names and "class_weight" not in params:
        estimator.set_params(class_weight="balanced")
    return estimator


def ignored_settings(key: str, params: dict | None, task: str) -> list[str]:
    """User settings that ``key`` does not accept (for a warning)."""
    estimator = build(key, {}, task)
    accepted = set(estimator.get_params(deep=key != "stacking"))
    return sorted(set(params or {}) - accepted - TRAINING_SETTINGS)


def sample_weight_ok(estimator) -> bool:
    """Whether ``estimator.fit`` takes ``sample_weight`` (k-NN does not)."""
    try:
        return "sample_weight" in inspect.signature(estimator.fit).parameters
    except (TypeError, ValueError):
        return False


def balanced_by_class_weight(estimator) -> bool:
    """True when the estimator (or every member of a stacking ensemble) already weights classes."""
    params = estimator.get_params(deep=True)
    if params.get("class_weight") == "balanced":
        return True
    members = getattr(estimator, "estimators", None)
    if members:
        return all(m.get_params().get("class_weight") == "balanced" for _, m in members)
    return False
