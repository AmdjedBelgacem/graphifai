"""Scorecard rows 1-6 (docs/scorecard.md): algorithms, features, cut-off, diagnostics, reproducibility."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.models.model import ModelTask
from app.services import diagnostics, estimators, inference, tuning
from app.services.environment import environment, mismatches
from app.services.features import detect_column_roles, to_number
from tests.test_data_analysis_step6 import _run_notebook, _scores_match
from tests.test_inference_e2e import _train, _url, wiring  # noqa: F401


def _table(n=300, seed=0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    x = rng.normal(size=n)
    region = rng.choice(["north", "south", "east"], n)
    price = rng.gamma(2, 400, n)
    df = pd.DataFrame({
        "x": x,
        "region": region,
        # Prices written as text, as exported from a spreadsheet.
        "price": [f"${p:,.2f}" for p in price],
        "discount": [f"{d:.0f}%" for d in rng.uniform(0, 30, n)],
        "visits": np.where(rng.random(n) < 0.2, np.nan, rng.poisson(5, n)),
    })
    signal = x + (region == "north") * 1.0 + price / 800 + np.where(np.isnan(df["visits"]), 1.5, 0)
    df["bought"] = np.where(signal + rng.normal(0, 0.5, n) > 2.2, "yes", "no")
    df["spend"] = 50 + 20 * x + price / 10 + rng.normal(0, 5, n)
    return df


# ── Row 2: feature handling ─────────────────────────────────────────────


def test_numbers_as_text():
    s = pd.Series(["$1,234.50", "12%", "(300)", "1 234", "EUR 9", "-2.5e3", None, "n/a"])
    assert to_number(s).tolist()[:6] == [1234.5, 12.0, -300.0, 1234.0, 9.0, -2500.0]
    assert to_number(s).iloc[6:].isna().all()
    assert np.isnan(to_number(pd.Series(["1,5"])).iloc[0])  # ambiguous decimal comma: not guessed
    roles = detect_column_roles(_table().drop(columns=["bought", "spend"]))
    assert {"price", "discount", "visits", "x"} <= set(roles.numeric)


@pytest.mark.asyncio
async def test_missing_indicator_and_text_numbers_in_every_path(client, db, test_user, test_workspace, auth_headers,
                                                                 tmp_path, monkeypatch):
    df = _table()
    model = await _train(db, test_user, test_workspace, df.drop(columns="spend"), "bought",
                         ModelTask.CLASSIFICATION, "logistic_regression")
    lm = await inference.load_model(model)
    mapping = inference.processed_to_original(lm)
    assert mapping.count("visits") == 2  # value + "was missing" indicator, both credited to visits
    assert set(model.feature_importance) == {"x", "region", "price", "discount", "visits"}
    # Text prices at prediction time read the same way as in training.
    row = {"x": 0.3, "region": "north", "price": "$2,400.00", "discount": "10%", "visits": None}
    same = {**row, "price": 2400, "discount": 10}
    a = inference.predict(lm, inference.prepare_input(lm, row, require_all=True))
    b = inference.predict(lm, inference.prepare_input(lm, same, require_all=True))
    assert a.values == b.values and np.allclose(a.probabilities, b.probabilities)
    resp = await client.post(_url(test_workspace, "/predictions/realtime"),
                             json={"model_id": str(model.id), "features": row}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert set(resp.json()["shap_explanation"]["contributions"]) == set(model.feature_importance)
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df.drop(columns="spend"))
    _scores_match(ns, model)


# ── Row 3: cut-off and tuning ───────────────────────────────────────────


def test_threshold_is_chosen_out_of_fold_and_kept_when_no_gain():
    rng = np.random.default_rng(0)
    y = (rng.random(400) < 0.2).astype(int)
    p_pos = np.clip(0.35 * y + rng.normal(0.2, 0.1, 400), 0, 1)  # positives score higher, but under 0.5
    proba = np.c_[1 - p_pos, p_pos]
    chosen = diagnostics.choose_threshold(y, proba)
    assert chosen["value"] < 0.5 and chosen["oof_at_value"] > chosen["oof_at_default"] + diagnostics.MIN_GAIN
    calibrated = np.clip(np.where(y == 1, 0.9, 0.1) + rng.normal(0, 0.05, 400), 0, 1)
    assert diagnostics.choose_threshold(y, np.c_[1 - calibrated, calibrated])["value"] == 0.5
    assert diagnostics.choose_threshold(y, proba, fixed=0.3)["chosen_by"] == "user"
    assert diagnostics.choose_threshold(y, np.c_[proba, proba[:, :1]]) is None  # not binary


@pytest.mark.asyncio
async def test_threshold_applied_by_every_prediction_path(client, db, test_user, test_workspace, auth_headers,
                                                         tmp_path, monkeypatch):
    rng = np.random.default_rng(3)
    n = 500
    x = rng.normal(size=n)
    df = pd.DataFrame({"x": x, "z": rng.normal(size=n),
                       "churn": np.where(x + rng.normal(0, 1.2, n) > 1.6, "left", "stayed")})  # ~12% positive
    model = await _train(db, test_user, test_workspace, df, "churn", ModelTask.CLASSIFICATION, "naive_bayes",
                         hyperparameters={"threshold": 0.3})
    lm = await inference.load_model(model)
    assert lm.threshold == 0.3 and model.evaluation["threshold"]["chosen_by"] == "user"
    X = inference.prepare_input(lm, df.drop(columns="churn"), require_all=True)
    result = inference.predict(lm, X)
    expected = np.where(result.probabilities[:, 1] >= 0.3, lm.class_labels[1], lm.class_labels[0])
    assert list(expected) == result.values
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)


class _Lowest:
    """A trial that answers every suggestion with its lowest choice."""

    def suggest_int(self, name, low, high, **kw):
        return low

    def suggest_float(self, name, low, high, **kw):
        return low

    def suggest_categorical(self, name, choices):
        return choices[0]


def test_every_algorithm_tunes():
    """Every algorithm except plain least squares and stacking has a search space that builds."""
    for task, keys in estimators.ALGORITHMS_BY_TASK.items():
        for key in keys:
            if key in ("linear_regression", "stacking"):
                assert not tuning.can_tune(key)
                continue
            assert tuning.can_tune(key), key
            estimators.build(key, tuning.SPACES[key](_Lowest(), task), task)  # every suggested value is accepted


# ── Row 4: range of algorithms ──────────────────────────────────────────


@pytest.mark.asyncio
@pytest.mark.parametrize("task,algorithm", [
    (task, key) for task, keys in estimators.ALGORITHMS_BY_TASK.items() for key in keys
    if key in ("extra_trees", "hist_gradient_boosting", "ridge", "lasso", "elastic_net", "svm", "knn",
               "naive_bayes", "neural_network", "stacking")
])
async def test_every_new_algorithm_trains_predicts_and_explains(task, algorithm, client, db, test_user, test_workspace,
                                                                auth_headers):
    df = _table(n=240, seed=1)
    target = "bought" if task == "classification" else "spend"
    data = df.drop(columns="spend" if target == "bought" else "bought")
    model = await _train(db, test_user, test_workspace, data, target, ModelTask(task), algorithm)
    assert model.status.value == "completed", model.error_message if hasattr(model, "error_message") else ""
    primary = "f1_macro" if task == "classification" else "r2"
    assert model.metrics[primary] > model.evaluation["baseline"]["metrics"][primary], (algorithm, model.metrics)
    resp = await client.post(_url(test_workspace, "/predictions/realtime"),
                             json={"model_id": str(model.id), "features": data.drop(columns=target).iloc[0].to_dict()},
                             headers=auth_headers)
    assert resp.status_code == 200, resp.text
    shap = resp.json()["shap_explanation"]
    assert set(shap["contributions"]) == {"x", "region", "price", "discount", "visits"}
    assert model.shap_values and set(model.shap_values["global"]) == set(shap["contributions"])


@pytest.mark.asyncio
async def test_algorithm_list_endpoint(client, auth_headers, test_workspace):
    resp = await client.get(_url(test_workspace, "/models/algorithms"), headers=auth_headers)
    assert resp.status_code == 200
    keys = {a["key"] for a in resp.json()["data"]}
    assert keys == set(estimators.ALGORITHMS) and len(keys) >= 16


# ── Rows 5-6: evaluation and explainability ─────────────────────────────


def test_metric_intervals_cover_the_score():
    rng = np.random.default_rng(0)
    y = rng.integers(0, 2, 300)
    pred = np.where(rng.random(300) < 0.8, y, 1 - y)
    out = diagnostics.metric_intervals("classification", y, pred, None, 2)
    acc = out["metrics"]["accuracy"]
    assert acc["low"] < np.mean(y == pred) < acc["high"] and acc["high"] - acc["low"] < 0.15


def test_group_metrics_flag_uneven_positive_rate():
    rng = np.random.default_rng(0)
    groups = np.array(["a"] * 100 + ["b"] * 100)
    y = rng.integers(0, 2, 200)
    pred = np.r_[np.ones(100, int), (rng.random(100) < 0.3).astype(int)]
    out = diagnostics.group_metrics("classification", groups, y, pred, 2)
    rates = {g["group"]: g["predicted_positive_rate"] for g in out["groups"]}
    assert rates["a"] == 1.0 and rates["b"] < 0.5 and out["positive_rate_ratio"] < 0.8
    assert out["gaps"]["predicted_positive_rate"] == pytest.approx(1.0 - rates["b"])


@pytest.mark.asyncio
async def test_diagnostics_stored_with_the_model(db, test_user, test_workspace):
    df = _table(n=300, seed=2)
    model = await _train(db, test_user, test_workspace, df.drop(columns="spend"), "bought", ModelTask.CLASSIFICATION,
                         "random_forest", hyperparameters={"group_column": "region"})
    ev = model.evaluation
    assert set(ev["test_intervals"]["metrics"]) >= {"accuracy", "f1_macro"}
    assert ev["groups"]["column"] == "region" and {g["group"] for g in ev["groups"]["groups"]} == {"north", "south", "east"}
    assert len(ev["learning_curve"]["points"]) >= 3
    perm = ev["permutation_importance"]["features"]
    assert {p["feature"] for p in perm} == {"x", "region", "price", "discount", "visits"}
    assert perm[0]["feature"] in ("x", "price")  # the strongest real drivers
    pd_features = ev["partial_dependence"]["features"]
    assert pd_features and all(len(f["values"]) == len(f["average"]) for f in pd_features)
    x_curve = next((f for f in pd_features if f["feature"] == "x"), None)
    assert x_curve is None or x_curve["average"][-1] > x_curve["average"][0]  # more x, more buying


# ── Row 12: reproducibility ─────────────────────────────────────────────


@pytest.mark.asyncio
async def test_environment_recorded(db, test_user, test_workspace):
    df = _table(n=120)
    model = await _train(db, test_user, test_workspace, df.drop(columns="bought"), "spend", ModelTask.REGRESSION, "ridge")
    lm = await inference.load_model(model)
    env = lm.artifacts["environment"]
    assert env["packages"]["scikit-learn"] and lm.environment_warnings == []
    old = {"packages": {"scikit-learn": "0.24.2", "numpy": env["packages"]["numpy"]}}
    assert [m["package"] for m in mismatches(old)] == ["scikit-learn"]
    assert environment()["python"]
