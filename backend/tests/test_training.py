from __future__ import annotations

import numpy as np
import pytest
from sklearn.datasets import make_classification, make_regression
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor

from app.models.model import ModelTask
from app.services.evaluation import classification_metrics as _evaluate_classification
from app.services.evaluation import regression_metrics as _evaluate_regression
from app.tasks.training import _build_model


class TestModelBuild:
    def test_build_classifier(self):
        model = _build_model("random_forest", {"n_estimators": 50}, ModelTask.CLASSIFICATION)
        assert isinstance(model, RandomForestClassifier)
        assert model.n_estimators == 50

    def test_build_regressor(self):
        model = _build_model("random_forest", {"n_estimators": 100}, ModelTask.REGRESSION)
        assert isinstance(model, RandomForestRegressor)
        assert model.n_estimators == 100

    def test_build_default_params(self):
        model = _build_model("random_forest", {}, ModelTask.CLASSIFICATION)
        assert isinstance(model, RandomForestClassifier)


class TestMetrics:
    def test_classification_metrics(self):
        y_true = np.array([0, 1, 0, 1, 0])
        y_pred = np.array([0, 1, 0, 1, 1])
        y_proba = np.array([[0.9, 0.1], [0.2, 0.8], [0.85, 0.15], [0.3, 0.7], [0.4, 0.6]])
        metrics = _evaluate_classification(y_true, y_pred, y_proba)
        assert "accuracy" in metrics
        assert "precision_macro" in metrics
        assert "recall_macro" in metrics
        assert "f1_macro" in metrics
        assert "roc_auc" in metrics
        assert 0 <= metrics["accuracy"] <= 1
        assert 0 <= metrics["roc_auc"] <= 1

    def test_regression_metrics(self):
        y_true = np.array([1.0, 2.0, 3.0, 4.0, 5.0])
        y_pred = np.array([1.1, 2.2, 2.9, 4.1, 4.8])
        metrics = _evaluate_regression(y_true, y_pred)
        assert "rmse" in metrics
        assert "mae" in metrics
        assert "r2" in metrics
        assert metrics["rmse"] > 0
        assert metrics["r2"] < 1


class TestFeatureImportance:
    """Importance is reported per original column and sums to 1."""

    @staticmethod
    def _importance(estimator, X, y):
        import pandas as pd
        from sklearn.pipeline import Pipeline
        from sklearn.preprocessing import RobustScaler

        from app.services import inference
        from app.tasks.training import _build_preprocessor

        cols = [f"feat_{i}" for i in range(X.shape[1])]
        df = pd.DataFrame(X, columns=cols)
        pipe = Pipeline([("preprocessor", _build_preprocessor(cols, [])), ("scaler", RobustScaler()), ("model", estimator)])
        pipe.fit(df, y)
        return inference.feature_importance(inference.from_artifacts({"pipeline": pipe, "features": cols}))

    def test_extract_feature_importance(self):
        X, y = make_classification(n_samples=100, n_features=5, random_state=42)
        importance = self._importance(RandomForestClassifier(n_estimators=10, random_state=42), X, y)
        assert set(importance) == {f"feat_{i}" for i in range(5)}
        assert all(0 <= v <= 1 for v in importance.values())
        assert abs(sum(importance.values()) - 1.0) < 0.01

    def test_extract_feature_importance_regression(self):
        X, y = make_regression(n_samples=100, n_features=5, random_state=42)
        importance = self._importance(RandomForestRegressor(n_estimators=10, random_state=42), X, y)
        assert len(importance) == 5
        assert all(v >= 0 for v in importance.values())

