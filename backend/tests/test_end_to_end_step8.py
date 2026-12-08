"""Step 8: every algorithm, every task, every prediction path, through the API.

Each case does what a user does: upload a messy file, let analysis run, look
at the target, train through ``/train``, deploy, then predict the same rows
through realtime, What-If, API serving, a batch file and the saved pipeline
itself. All paths must give the SAME numbers. SHAP must use the raw column
names and add up, and the generated notebook must reproduce the stored test
scores. The algorithm matrix is read from the training module, so a new
algorithm can't be left out.

Celery is replaced by calling the task functions directly; storage is an
in-memory fake. Marked ``e2e`` (``-m "not e2e"`` skips it).
"""
from __future__ import annotations

import math
import uuid
from io import BytesIO

import numpy as np
import pandas as pd
import pytest

from app.models.dataset import Dataset, JobStatus
from app.models.model import Model
from app.services import inference
from app.tasks import training as training_task
from app.tasks.training import ALGORITHMS_BY_TASK
from tests.test_data_analysis_step6 import _run_notebook, _scores_match
from tests.test_inference_e2e import FakeStorage, _key, _url, fake_key, wiring  # noqa: F401

pytestmark = [pytest.mark.e2e, pytest.mark.asyncio]

ESTIMATOR = {
    ("classification", "random_forest"): "RandomForestClassifier",
    ("classification", "extra_trees"): "ExtraTreesClassifier",
    ("classification", "gradient_boosting"): "GradientBoostingClassifier",
    ("classification", "hist_gradient_boosting"): "HistGradientBoostingClassifier",
    ("classification", "xgboost"): "XGBClassifier",
    ("classification", "lightgbm"): "LGBMClassifier",
    ("classification", "logistic_regression"): "LogisticRegression",
    ("classification", "svm"): "SVC",
    ("classification", "knn"): "KNeighborsClassifier",
    ("classification", "naive_bayes"): "GaussianNB",
    ("classification", "neural_network"): "MLPClassifier",
    ("classification", "stacking"): "StackingClassifier",
    ("regression", "random_forest"): "RandomForestRegressor",
    ("regression", "extra_trees"): "ExtraTreesRegressor",
    ("regression", "gradient_boosting"): "GradientBoostingRegressor",
    ("regression", "hist_gradient_boosting"): "HistGradientBoostingRegressor",
    ("regression", "xgboost"): "XGBRegressor",
    ("regression", "lightgbm"): "LGBMRegressor",
    ("regression", "linear_regression"): "LinearRegression",
    # The scaled-target wrappers in estimators.py (fit on a standardised target).
    ("regression", "ridge"): "Ridge",
    ("regression", "lasso"): "LassoRegressor",
    ("regression", "elastic_net"): "ElasticNetRegressor",
    ("regression", "svm"): "SupportVectorRegressor",
    ("regression", "knn"): "KNeighborsRegressor",
    ("regression", "neural_network"): "NeuralNetRegressor",
    ("regression", "stacking"): "StackingRegressor",
}
RAW = {"income", "city", "member", "signup", "comment", "shop"}  # what training should use
GOOD, BAD = ["great", "fast", "friendly", "love"], ["slow", "broken", "rude", "late"]
FILLER = ["the", "store", "order", "staff", "delivery", "price", "app", "visit", "weekend", "today", "again",
          "online", "parking", "queue", "manager", "product", "size", "colour", "refund", "box"]


def test_matrix_covers_every_algorithm():
    from app.api.v1.models import SUPPORTED_ALGORITHMS

    assert {a for (_, a) in ESTIMATOR} == SUPPORTED_ALGORITHMS
    assert set(ESTIMATOR) == {(t, a) for t, algos in ALGORITHMS_BY_TASK.items() for a in algos}


# ── Wiring ─────────────────────────────────────────────────────────────


class Storage(FakeStorage):
    """The in-memory fake plus the real (pure) helpers the upload endpoint uses."""

    from app.services.storage import StorageService as _Real

    compute_hash = staticmethod(_Real.compute_hash)


@pytest.fixture
def stack(monkeypatch):
    """The API, the analysis task and the training task on the test database and fake storage."""
    from app.api.v1 import datasets as datasets_api
    from app.api.v1 import models as models_api
    from app.tasks import analysis as analysis_task
    from tests.conftest import TestSessionLocal

    for mod in (datasets_api, models_api, analysis_task):
        monkeypatch.setattr(mod, "StorageService", Storage, raising=False)
    monkeypatch.setattr(analysis_task, "create_async_session", lambda: TestSessionLocal)
    sent: dict[str, list] = {"analysis": [], "training": []}
    monkeypatch.setattr(datasets_api.analyze_dataset, "delay", lambda i, **k: sent["analysis"].append(i))
    monkeypatch.setattr(training_task.train_model, "delay", lambda i: sent["training"].append(i))
    return sent


# ── Data ───────────────────────────────────────────────────────────────


def _table(kind: str, n: int = 360, seed: int = 0) -> pd.DataFrame:
    """A messy customer table whose target every algorithm can learn (a linear score)."""
    rng = np.random.default_rng(seed)
    income = rng.normal(50, 15, n)
    city = rng.choice(["north", "south", "east", "west"], n)
    member = rng.random(n) < 0.4
    good = rng.random(n) < 0.5
    score = (0.08 * (income - 50) + np.select([city == "north", city == "south"], [1.2, -1.0], 0.0)
             + 0.9 * member + 1.1 * good + rng.normal(0, 0.35, n))
    df = pd.DataFrame({
        "customer_id": np.arange(1000, 1000 + n),
        "income": np.round(income, 2).astype(object),
        "city": city.astype(object),
        "member": member,
        "signup": pd.date_range("2023-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
        "comment": [" ".join([*rng.choice(GOOD if g else BAD, 3), *rng.choice(FILLER, 5)]) for g in good],
        "shop": [f"shop-{i}" for i in rng.integers(0, 80, n)],
        "constant": 1,
        "empty": np.nan,
    })
    df.loc[::29, "income"] = "N/A"  # junk in a numeric column
    df.loc[3::31, "city"] = None
    df.loc[5::37, "comment"] = None
    if kind == "binary":
        df["target"] = np.where(score > np.median(score), "yes", "no")
    elif kind == "multiclass":
        df["target"] = pd.qcut(score, 3, labels=["low", "mid", "high"]).astype(str)
    else:
        df["target"] = np.round(100 + 10 * score, 3)
    return df


def _probe_rows(df: pd.DataFrame) -> list[dict]:
    """Three rows from the file plus a dirty one (junk number, unseen category, blank text)."""
    rows = []
    for _, r in df.drop(columns="target").iloc[[0, 10, 20]].iterrows():
        rows.append({k: (None if isinstance(v, float) and math.isnan(v) else v.item() if hasattr(v, "item") else v)
                     for k, v in r.items()})
    rows.append({**rows[0], "income": "n/a", "city": "atlantis", "comment": None, "shop": "shop-new", "member": "yes"})
    return rows


# ── Flow ───────────────────────────────────────────────────────────────


async def _upload(client, db, workspace, auth_headers, stack, df: pd.DataFrame, name: str) -> Dataset:
    from app.tasks import analysis as analysis_task

    resp = await client.post(
        _url(workspace, "/datasets/upload"), headers=auth_headers,
        files={"file": (f"{name}.csv", df.to_csv(index=False).encode(), "text/csv")}, data={"name": name},
    )
    assert resp.status_code == 201, resp.text
    dataset_id = resp.json()["id"]
    assert stack["analysis"][-1] == dataset_id
    await analysis_task._run_analysis(dataset_id)
    ds = await db.get(Dataset, uuid.UUID(dataset_id))
    await db.refresh(ds)
    assert ds.status == JobStatus.COMPLETED, ds.profile
    assert ds.profile["version"] == 2
    return ds


async def _train(client, db, workspace, auth_headers, stack, ds: Dataset, algorithm: str, **body) -> Model:
    payload = {"name": f"{ds.name}-{algorithm}", "training_dataset_id": str(ds.id), "target_column": "target",
               "algorithm": algorithm, "cross_validation_folds": 2, "time_budget": 60, **body}
    if algorithm == "auto":
        payload["hyperparameters"] = {"automl_max_iter": 12, **payload.get("hyperparameters", {})}
    resp = await client.post(_url(workspace, "/models/train"), headers=auth_headers, json=payload)
    assert resp.status_code == 201, resp.text
    model_id = resp.json()["id"]
    assert stack["training"][-1] == model_id
    await training_task._run_training(model_id)
    model = await db.get(Model, uuid.UUID(model_id))
    await db.refresh(model)
    assert model.status == JobStatus.COMPLETED, model.evaluation
    return model


def _estimator(lm: inference.LoadedModel):
    pipeline = lm.pipeline
    inner = getattr(pipeline, "pipeline", pipeline)  # ChangeFromLast wraps the pipeline
    return inner.named_steps["model"]


def _check_training(model: Model, lm, task: str, algorithm: str, forecast: bool = False):
    est = type(_estimator(lm)).__name__
    if algorithm == "auto":
        assert model.framework == "flaml", model.automl_details
    else:
        assert est == ESTIMATOR[(task, algorithm)], est
    for k, v in model.metrics.items():
        assert isinstance(v, (int, float)) and math.isfinite(v), (k, v)
    ev = model.evaluation
    assert {"test", "baseline", "versus_baseline", "cross_validation"} <= set(ev)
    assert ev["versus_baseline"]["beats_baseline"] is True, (ev["versus_baseline"], model.hyperparameters.get("forecast"))
    if not forecast:
        roles = model.hyperparameters["column_roles"]
        assert roles["text"] == ["comment"] and roles["high_cardinality"] == ["shop"], roles
        assert roles["dropped"] == {"customer_id": "identifier", "constant": "constant", "empty": "empty"}
        assert set(model.feature_columns) == RAW
        assert set(model.feature_importance) <= RAW
        assert set(model.shap_values["global"]) <= RAW


def _same(a, b, tol=1e-6):
    if isinstance(a, str) or isinstance(b, str):
        return str(a) == str(b)
    return a == pytest.approx(b, rel=tol, abs=tol)


def _check_additive(shap: dict, out: dict):
    total = shap["base_value"] + sum(shap["contributions"].values())
    if "probabilities" in out:
        p = out["probabilities"][shap["explained_class"]]
        if shap["output_space"] == "probability":
            assert total == pytest.approx(p, abs=1e-3)
        elif shap["output_space"] == "log_odds":
            p = min(max(p, 1e-12), 1 - 1e-12)
            assert total == pytest.approx(math.log(p / (1 - p)), abs=1e-2)
    else:
        assert total == pytest.approx(out["prediction"], rel=1e-4, abs=1e-3)


async def _predict_every_way(client, db, user, workspace, auth_headers, fake_key, model: Model, lm, rows: list[dict],
                             columns: set[str]):
    """Realtime, What-If, serve, batch and the loaded pipeline agree on every row."""
    from app.tasks import prediction as prediction_task

    base = {"model_id": str(model.id)}
    resp = await client.post(_url(workspace, "/predictions/realtime"), headers=auth_headers,
                             json={**base, "features": rows[0]})
    assert resp.status_code == 400 and "not deployed" in resp.json()["detail"]
    resp = await client.post(_url(workspace, f"/models/{model.id}/deploy"), headers=auth_headers)
    assert resp.status_code == 200, resp.text

    fake_key["key"] = _key(workspace.id)
    realtime = []
    for row in rows:
        resp = await client.post(_url(workspace, "/predictions/realtime"), headers=auth_headers,
                                 json={**base, "features": row})
        assert resp.status_code == 200, resp.text
        out = resp.json()["output_data"]
        realtime.append(out)
        shap = resp.json()["shap_explanation"]
        assert shap is not None and set(shap["contributions"]) <= columns
        _check_additive(shap, out)

        resp = await client.post(_url(workspace, "/predictions/whatif"), headers=auth_headers,
                                 json={**base, "features": row})
        assert resp.status_code == 200, resp.text
        wi = resp.json()
        assert _same(wi["prediction"], out["prediction"])
        for cls, p in (out.get("probabilities") or {}).items():
            assert _same(wi["probabilities"][cls], p)
        if out.get("interval"):
            assert _same(wi["interval"]["lower"], out["interval"]["lower"])

        resp = await client.post(f"/api/v1/models/{model.id}/serve", headers={"Authorization": "Bearer gfk_x"},
                                 json={"features": row, "return_shap": True})
        assert resp.status_code == 200, resp.text
        sv = resp.json()
        assert _same(sv["prediction"], out["prediction"])
        for cls, p in (out.get("probabilities") or {}).items():
            assert _same(sv["probabilities"][cls], p)
        if out.get("interval"):
            assert _same(sv["interval"]["upper"], out["interval"]["upper"])
            assert out["interval"]["lower"] <= out["prediction"] <= out["interval"]["upper"]
        assert set(sv["shap_values"]) <= columns

    # Batch file through the API, processed by the batch task.
    resp = await client.post(_url(workspace, "/predictions/batch"), headers=auth_headers,
                             files={"files": ("rows.csv", pd.DataFrame(rows).to_csv(index=False).encode(), "text/csv")},
                             data={"model_id": str(model.id)})
    assert resp.status_code in (200, 201, 202), resp.text
    batch_id = resp.json()["id"]
    await prediction_task._run_batch_prediction(batch_id)
    resp = await client.get(_url(workspace, f"/predictions/batches/{batch_id}"), headers=auth_headers)
    assert resp.json()["status"] == "completed", resp.text
    from app.models.prediction import PredictionBatch

    batch = await db.get(PredictionBatch, uuid.UUID(batch_id))
    await db.refresh(batch)
    out_csv = pd.read_csv(BytesIO(FakeStorage.objects[batch.output_s3_key]))
    for i, rt in enumerate(realtime):
        assert _same(out_csv["prediction"].iloc[i], rt["prediction"], tol=1e-5)
        for cls, p in (rt.get("probabilities") or {}).items():
            assert _same(out_csv[f"probability_{cls}"].iloc[i], p, tol=1e-5)
        if rt.get("interval"):
            assert _same(out_csv["prediction_lower_90"].iloc[i], rt["interval"]["lower"], tol=1e-5)

    # The saved pipeline, loaded directly.
    X = inference.prepare_input(lm, rows, require_all=False)
    direct = inference.predict(lm, X)
    for i, rt in enumerate(realtime):
        assert _same(direct.values[i], rt["prediction"])
    return realtime


async def _check_shap_views(client, workspace, auth_headers, model: Model, columns: set[str], feature: str):
    base = _url(workspace, f"/models/{model.id}/shap")
    resp = await client.get(f"{base}/global", headers=auth_headers)
    assert resp.status_code == 200 and set(resp.json()["global"]) <= columns, resp.text
    resp = await client.post(f"{base}/waterfall", json={"sample_index": 1}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    wf = resp.json()
    assert {c["feature"] for c in wf["contributions"]} <= columns
    resp = await client.post(f"{base}/summary", json={"n_samples": 25}, headers=auth_headers)
    assert resp.status_code == 200 and {f["feature"] for f in resp.json()["features"]} <= columns, resp.text
    resp = await client.post(f"{base}/dependence", json={"feature_x": feature}, headers=auth_headers)
    assert resp.status_code == 200, resp.text


# ── Tabular matrix ─────────────────────────────────────────────────────


CASES = (
    [("binary", a) for a in ALGORITHMS_BY_TASK["classification"] + ("auto",)]
    + [("multiclass", a) for a in ALGORITHMS_BY_TASK["classification"] + ("auto",)]
    + [("regression", a) for a in ALGORITHMS_BY_TASK["regression"] + ("auto",)]
)


@pytest.mark.parametrize("kind,algorithm", CASES, ids=[f"{k}-{a}" for k, a in CASES])
async def test_tabular_end_to_end(kind, algorithm, client, db, test_user, test_workspace, auth_headers, stack,
                                  fake_key, tmp_path, monkeypatch):
    task = "regression" if kind == "regression" else "classification"
    df = _table(kind, seed={"binary": 1, "multiclass": 2, "regression": 3}[kind])
    name = f"{kind}_data"
    ds = await _upload(client, db, test_workspace, auth_headers, stack, df, name)

    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/target-analysis?target=target"),
                            headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["task"] == task, resp.text

    model = await _train(client, db, test_workspace, auth_headers, stack, ds, algorithm)
    assert model.task.value == task
    if task == "classification":
        expected = {"binary": ["no", "yes"], "multiclass": ["high", "low", "mid"]}[kind]
        assert model.class_names == expected
    lm = await inference.load_model(model)
    _check_training(model, lm, task, algorithm)

    realtime = await _predict_every_way(client, db, test_user, test_workspace, auth_headers, fake_key, model, lm,
                                        _probe_rows(df), RAW)
    if task == "classification":
        for out in realtime:
            assert out["label"] in model.class_names
            assert sum(out["probabilities"].values()) == pytest.approx(1, abs=1e-6)
    else:
        assert all(out["interval"]["level"] == 0.9 for out in realtime)

    await _check_shap_views(client, test_workspace, auth_headers, model, RAW, "city")

    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df,
                                query=f"?model_id={model.id}", file=f"{name}.csv")
    _scores_match(ns, model)


# ── Forecast matrix ────────────────────────────────────────────────────


def _daily(n: int = 260, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    t = np.arange(n)
    return pd.DataFrame({
        "date": pd.date_range("2024-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
        "target": 100 + 0.6 * t + 8 * np.sin(2 * np.pi * t / 7) + rng.normal(0, 1, n),
        "price": 10 + rng.normal(0, 0.5, n),
        "note": [f"store note for day {i} about the weather" for i in range(n)],
    })


@pytest.mark.parametrize("algorithm", ALGORITHMS_BY_TASK["regression"] + ("auto",))
async def test_forecast_end_to_end(algorithm, client, db, test_user, test_workspace, auth_headers, stack, fake_key,
                                   tmp_path, monkeypatch):
    df = _daily()
    name = "daily_sales"
    ds = await _upload(client, db, test_workspace, auth_headers, stack, df, name)
    # Not the weekly period: with horizon 7 "same as a week ago" already captures the whole
    # cycle and is near-optimal, so a flexible learner can only tie it.
    horizon = 5
    model = await _train(client, db, test_workspace, auth_headers, stack, ds, algorithm,
                         date_column="date", forecast_horizon=horizon)
    lm = await inference.load_model(model)
    _check_training(model, lm, "regression", algorithm, forecast=True)
    assert model.feature_columns == ["date"]
    assert model.hyperparameters["column_roles"]["dropped"]["note"] == "not known ahead (forecasting)"

    resp = await client.get(_url(test_workspace, f"/models/{model.id}/forecast"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    points = resp.json()["data"]
    assert len(points) == horizon
    assert all(p["interval"]["lower"] <= p["prediction"] <= p["interval"]["upper"] for p in points), points[0]

    dates = [p["date"][:10] for p in points]
    realtime = await _predict_every_way(client, db, test_user, test_workspace, auth_headers, fake_key, model, lm,
                                        [{"date": d} for d in dates[:3]], {"date", "target", "price"} | set(
                                            lm.features))
    for p, out in zip(points[:3], realtime):
        assert _same(out["prediction"], p["prediction"])

    too_far = (pd.Timestamp(dates[-1]) + pd.Timedelta(days=5)).strftime("%Y-%m-%d")
    resp = await client.post(_url(test_workspace, "/predictions/realtime"), headers=auth_headers,
                             json={"model_id": str(model.id), "features": {"date": too_far}})
    assert resp.status_code in (400, 422), resp.text

    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df,
                                query=f"?model_id={model.id}", file=f"{name}.csv")
    _scores_match(ns, model)


# ── The /train contract ────────────────────────────────────────────────


async def test_train_endpoint_contract(client, db, test_user, test_workspace, auth_headers, stack):
    reg = await _upload(client, db, test_workspace, auth_headers, stack, _table("regression", n=120), "reg")
    cls = await _upload(client, db, test_workspace, auth_headers, stack, _table("binary", n=120), "cls")
    url = _url(test_workspace, "/models/train")

    def body(ds, **kw):
        return {"name": "m", "training_dataset_id": str(ds.id), "target_column": "target", **kw}

    resp = await client.post(url, headers=auth_headers, json=body(reg, algorithm="logistic_regression"))
    assert resp.status_code == 422 and "can't do regression" in resp.json()["detail"]
    resp = await client.post(url, headers=auth_headers, json=body(cls, algorithm="linear_regression"))
    assert resp.status_code == 422 and "can't do classification" in resp.json()["detail"]
    resp = await client.post(url, headers=auth_headers, json=body(reg, algorithm="naive_bayes"))
    assert resp.status_code == 422

    # A named algorithm is trained as named, even though use_automl defaults to true.
    resp = await client.post(url, headers=auth_headers, json=body(cls, algorithm="xgboost"))
    assert resp.status_code == 201 and resp.json()["algorithm"] == "xgboost"
    assert resp.json()["hyperparameters"]["use_automl"] is False
    # Explicit AutoML wins, and "flaml" means AutoML.
    resp = await client.post(url, headers=auth_headers, json=body(cls, algorithm="xgboost", use_automl=True))
    assert resp.json()["algorithm"] == "auto"
    resp = await client.post(url, headers=auth_headers, json=body(cls, algorithm="flaml"))
    assert resp.status_code == 201 and resp.json()["algorithm"] == "auto"


async def test_tuned_model_through_the_api(client, db, test_user, test_workspace, auth_headers, stack, fake_key,
                                           tmp_path, monkeypatch):
    df = _table("regression", seed=7)
    ds = await _upload(client, db, test_workspace, auth_headers, stack, df, "tuned")
    model = await _train(client, db, test_workspace, auth_headers, stack, ds, "lightgbm",
                         use_automl=False, tune=True, tuning_trials=5)
    tuning = model.hyperparameters["tuning"]
    assert tuning["trials"] == 5 and tuning["best_cv_score"] >= tuning["default_cv_score"]
    lm = await inference.load_model(model)
    for k, v in tuning["best_params"].items():
        assert _estimator(lm).get_params()[k] == v
    await _predict_every_way(client, db, test_user, test_workspace, auth_headers, fake_key, model, lm,
                             _probe_rows(df), RAW)
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df,
                                query=f"?model_id={model.id}", file="tuned.csv")
    _scores_match(ns, model)


async def test_compare_exports_and_dataset_views(client, db, test_user, test_workspace, auth_headers, stack):
    from app.api.v1 import datasets as datasets_api  # noqa: F401  (patched by stack)

    df = _table("binary", seed=3)
    ds = await _upload(client, db, test_workspace, auth_headers, stack, df, "views")
    a = await _train(client, db, test_workspace, auth_headers, stack, ds, "random_forest")
    b = await _train(client, db, test_workspace, auth_headers, stack, ds, "logistic_regression")

    resp = await client.post(_url(test_workspace, "/models/compare"), headers=auth_headers,
                             json={"model_ids": [str(a.id), str(b.id)]})
    assert resp.status_code == 200, resp.text

    for path in ("export/pptx", "export/pptx-ai", "export/powerbi"):
        resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/{path}?model_id={a.id}"), headers=auth_headers)
        assert resp.status_code == 200 and len(resp.content) > 1000, (path, resp.text[:300])
    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/notebook?exploration=true"), headers=auth_headers)
    assert resp.status_code == 200

    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/segments"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert "comment" in resp.json()["left_out"] and "customer_id" in resp.json()["left_out"]
    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/anomalies"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
