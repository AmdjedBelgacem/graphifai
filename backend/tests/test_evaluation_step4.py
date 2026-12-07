"""Evaluation: held-out scores, baseline, cross-validation, curves, conformal ranges."""
from __future__ import annotations

from io import BytesIO

import numpy as np
import pandas as pd
import pytest

from app.models.dataset import JobStatus
from app.models.model import ModelTask
from app.services import evaluation
from tests.test_inference_e2e import (  # noqa: F401  (wiring is an autouse fixture)
    FakeStorage, _key, _run_batch, _train, _url, fake_key, wiring,
)


# ── Pure functions ─────────────────────────────────────────────────────


def test_classification_metrics_perfect_and_baseline():
    y = np.array([0] * 80 + [1] * 20)
    proba = np.column_stack([1 - y, y]).astype(float)
    m = evaluation.classification_metrics(y, y, proba, 2)
    assert m["accuracy"] == 1 and m["f1_macro"] == 1 and m["roc_auc"] == 1 and m["mcc"] == 1
    assert m["log_loss"] < 1e-6

    base = evaluation.baseline("classification", y, y, 2)
    assert base["metrics"]["accuracy"] == pytest.approx(0.8)  # always "0"
    assert base["metrics"]["f1_macro"] < 0.5
    assert "roc_auc" in base["metrics"] and base["metrics"]["roc_auc"] == pytest.approx(0.5)
    assert evaluation.compare_to_baseline("classification", m, base)["beats_baseline"] is True


def test_regression_metrics_and_baseline():
    y = np.array([1.0, 2.0, 3.0, 4.0])
    m = evaluation.regression_metrics(y, y + 0.5)
    assert m["mae"] == pytest.approx(0.5) and m["rmse"] == pytest.approx(0.5)
    assert "mape" in m
    assert "mape" not in evaluation.regression_metrics(np.array([0.0, 1.0]), np.array([0.1, 1.0]))
    base = evaluation.baseline("regression", np.array([1.0, 3.0]), y)
    assert base["metrics"]["r2"] < 0  # predicting 2.0 for everything


def test_conformal_ranges_cover_at_their_level():
    rng = np.random.default_rng(0)
    n = 4000
    noise = rng.normal(0, 1, n)
    y = noise  # model predicts 0; errors are pure noise
    out = evaluation.conformal_ranges(y[:2000], np.zeros(2000), y[2000:], np.zeros(2000))
    for level in out["levels"]:
        assert level["test_coverage"] == pytest.approx(level["level"], abs=0.03)
    ninety = next(l for l in out["levels"] if l["level"] == 0.9)
    assert ninety["half_width"] == pytest.approx(1.645, abs=0.1)
    assert evaluation.interval_for(out, 10.0) == {
        "lower": 10.0 - ninety["half_width"], "upper": 10.0 + ninety["half_width"], "level": 0.9,
    }


def test_calibration_of_a_calibrated_model():
    rng = np.random.default_rng(1)
    p = rng.uniform(0, 1, 20000)
    y = (rng.uniform(0, 1, 20000) < p).astype(int)
    cal = evaluation._calibration(y, np.column_stack([1 - p, p]), 2)
    assert cal["ece"] < 0.02
    assert all(abs(pt["predicted"] - pt["observed"]) < 0.05 for pt in cal["points"])


# ── Trained models ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_classification_evaluation_report(db, test_user, test_workspace):
    rng = np.random.default_rng(2)
    n = 300
    x = rng.normal(size=n)
    df = pd.DataFrame({
        "x": x, "noise": rng.normal(size=n),
        "tier": np.select([x < -0.5, x < 0.5], ["bronze", "silver"], "gold"),
    })
    model = await _train(db, test_user, test_workspace, df, "tier", ModelTask.CLASSIFICATION, "logistic_regression")
    ev = model.evaluation
    assert "direction_accuracy" not in model.metrics
    assert ev["task"] == "classification" and ev["primary_metric"] == "f1_macro"
    assert ev["split"]["test_rows"] == 60
    assert ev["test"] == model.metrics
    cm = ev["plots"]["confusion_matrix"]
    assert cm["labels"] == ["bronze", "gold", "silver"]
    assert sum(map(sum, cm["matrix"])) == 60
    assert {c["label"] for c in ev["plots"]["roc_curves"]} == {"bronze", "gold", "silver"}
    assert ev["plots"]["calibration"]["points"]
    cv = ev["cross_validation"]
    assert cv["folds"] == 2 and cv["metrics"]["f1_macro"]["mean"] > 0.8
    assert len(cv["metrics"]["accuracy"]["values"]) == 2
    assert ev["versus_baseline"]["beats_baseline"] is True
    assert ev["conformal"] is None


@pytest.mark.asyncio
async def test_model_that_learns_nothing_is_flagged(db, test_user, test_workspace):
    rng = np.random.default_rng(3)
    n = 400
    df = pd.DataFrame({"x": rng.normal(size=n), "y": rng.normal(size=n)})  # y unrelated to x
    model = await _train(db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "linear_regression")
    vs = model.evaluation["versus_baseline"]
    assert vs["metric"] == "r2" and vs["model"] < 0.05
    assert vs["baseline"] <= 0


@pytest.mark.asyncio
async def test_regression_ranges_reach_every_prediction_path(
    db, test_user, test_workspace, client, auth_headers, fake_key  # noqa: F811
):
    rng = np.random.default_rng(4)
    n = 600
    x = rng.uniform(0, 10, n)
    df = pd.DataFrame({"x": x, "y": 3 * x + rng.normal(0, 1, n)})
    model = await _train(
        db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "linear_regression",
        hyperparameters={"cross_validation_folds": 5},
    )
    conformal = model.evaluation["conformal"]
    ninety = next(l for l in conformal["levels"] if l["level"] == 0.9)
    assert ninety["half_width"] == pytest.approx(1.645, abs=0.3)  # noise sd is 1
    assert 0.8 <= ninety["test_coverage"] <= 0.98
    assert conformal["calibration_rows"] == 480
    plots = model.evaluation["plots"]
    assert len(plots["scatter"]["actual"]) == 120 and sum(plots["residual_histogram"]["counts"]) == 120

    resp = await client.post(
        _url(test_workspace, "/predictions/whatif"),
        json={"model_id": str(model.id), "features": {"x": 5.0}}, headers=auth_headers,
    )
    body = resp.json()
    assert body["interval"]["level"] == 0.9
    assert body["interval"]["lower"] < body["prediction"] < body["interval"]["upper"]
    assert body["interval"]["upper"] - body["interval"]["lower"] == pytest.approx(2 * ninety["half_width"])

    resp = await client.post(
        _url(test_workspace, "/predictions/realtime"),
        json={"model_id": str(model.id), "features": {"x": 5.0}}, headers=auth_headers,
    )
    assert resp.json()["output_data"]["interval"]["level"] == 0.9

    fake_key["key"] = _key(test_workspace.id)
    resp = await client.post(
        f"/api/v1/models/{model.id}/serve", json={"features": {"x": 5.0}},
        headers={"Authorization": "Bearer gfk_x"},
    )
    assert resp.json()["interval"]["lower"] < 15 < resp.json()["interval"]["upper"]

    batch = await _run_batch(db, test_user, test_workspace, model, pd.DataFrame({"x": [1.0, 9.0]}))
    assert batch.status == JobStatus.COMPLETED, batch.error_message
    out = pd.read_csv(BytesIO(FakeStorage.objects[batch.output_s3_key]))
    assert (out["prediction_lower_90"] < out["prediction"]).all()
    assert (out["prediction"] < out["prediction_upper_90"]).all()


@pytest.mark.asyncio
async def test_detail_endpoint_returns_evaluation(db, test_user, test_workspace, client, auth_headers):
    rng = np.random.default_rng(5)
    df = pd.DataFrame({"x": rng.normal(size=100), "y": rng.choice(["a", "b"], 100)})
    model = await _train(db, test_user, test_workspace, df, "y", ModelTask.CLASSIFICATION, "random_forest")
    resp = await client.get(_url(test_workspace, f"/models/{model.id}"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["evaluation"]["plots"]["confusion_matrix"]["labels"] == ["a", "b"]


def test_build_survives_probabilities_missing_a_class():
    y_test = np.array([0, 1, 2, 2])
    proba = np.array([[0.9, 0.1], [0.2, 0.8], [0.5, 0.5], [0.4, 0.6]])  # no column for class 2
    metrics, report = evaluation.build(
        task="classification", y_train=np.array([0, 1, 0, 1]), y_test=y_test, y_pred=np.array([0, 1, 1, 1]),
        y_proba=proba, class_labels=["a", "b", "c"], cv={}, conformal=None, n_train=4, n_test=4, split="random",
    )
    assert "log_loss" not in metrics and "roc_curves" not in report["plots"]
    assert report["plots"]["confusion_matrix"]["matrix"][2] == [0, 2, 0]


@pytest.mark.asyncio
async def test_training_with_a_single_row_class(db, test_user, test_workspace):
    rng = np.random.default_rng(6)
    n = 200
    x = rng.normal(size=n)
    labels = np.where(x > 0, "up", "down").astype(object)
    labels[0] = "rare"
    df = pd.DataFrame({"x": x, "label": labels})
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, "random_forest")
    assert model.evaluation["plots"]["confusion_matrix"]["labels"] == ["down", "rare", "up"]
