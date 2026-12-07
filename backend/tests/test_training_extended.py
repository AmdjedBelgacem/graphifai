"""Tests for the training service (model building, metrics)."""
import pytest
import numpy as np
import pandas as pd


def _build_model(algorithm, task):
    """Import the internal _build_model from tasks."""
    from app.tasks.training import _build_model
    return _build_model(algorithm, {}, task)


def test_build_classifier():
    """Test building a random forest classifier."""
    model = _build_model("random_forest", "classification")
    assert model is not None
    assert hasattr(model, "fit")
    assert hasattr(model, "predict")


def test_build_regressor():
    """Test building a random forest regressor."""
    model = _build_model("random_forest", "regression")
    assert model is not None
    assert hasattr(model, "fit")
    assert hasattr(model, "predict")


def test_build_xgboost():
    """Test building an XGBoost classifier."""
    model = _build_model("xgboost", "classification")
    assert model is not None


def test_build_lightgbm():
    """Test building a LightGBM classifier."""
    model = _build_model("lightgbm", "classification")
    assert model is not None


def test_build_logistic_regression():
    """Test building a logistic regression model."""
    model = _build_model("logistic_regression", "classification")
    assert model is not None


def test_build_linear_regression():
    """Test building a linear regression model."""
    model = _build_model("linear_regression", "regression")
    assert model is not None


def test_build_gradient_boosting():
    """Test building a gradient boosting model."""
    model = _build_model("gradient_boosting", "classification")
    assert model is not None


def test_build_unknown_algorithm():
    """Test that unknown algorithm raises ValueError."""
    from app.models.enums import ModelTask
    with pytest.raises(ValueError):
        _build_model("unknown_algo", ModelTask.CLASSIFICATION)


def test_classification_metrics():
    """Test computing classification metrics."""
    from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score

    y_true = np.array([0, 1, 1, 0, 1, 0, 1, 1])
    y_pred = np.array([0, 1, 0, 0, 1, 1, 1, 0])

    accuracy = accuracy_score(y_true, y_pred)
    precision = precision_score(y_true, y_pred, zero_division=0)
    recall = recall_score(y_true, y_pred, zero_division=0)
    f1 = f1_score(y_true, y_pred, zero_division=0)

    assert 0 <= accuracy <= 1
    assert 0 <= precision <= 1
    assert 0 <= recall <= 1
    assert 0 <= f1 <= 1


def test_regression_metrics():
    """Test computing regression metrics."""
    from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score

    y_true = np.array([1.0, 2.0, 3.0, 4.0, 5.0])
    y_pred = np.array([1.1, 2.2, 2.8, 4.1, 5.3])

    rmse = np.sqrt(mean_squared_error(y_true, y_pred))
    mae = mean_absolute_error(y_true, y_pred)
    r2 = r2_score(y_true, y_pred)

    assert rmse >= 0
    assert mae >= 0
    assert r2 <= 1.0


def test_model_fit_predict():
    """Test that a model can fit and predict."""
    model = _build_model("random_forest", "classification")
    X = np.random.rand(100, 3)
    y = (X[:, 0] > 0.5).astype(int)

    model.fit(X, y)
    preds = model.predict(X[:10])

    assert len(preds) == 10
    assert all(p in [0, 1] for p in preds)


def test_feature_importance():
    """Test extracting feature importance from a tree model."""
    model = _build_model("random_forest", "classification")
    X = np.random.rand(100, 3)
    y = (X[:, 0] > 0.5).astype(int)

    model.fit(X, y)

    if hasattr(model, "feature_importances_"):
        importance = model.feature_importances_
        assert len(importance) == 3
        assert all(v >= 0 for v in importance)
    else:
        pytest.skip("Model does not expose feature_importances_")
