"""Step 7: text and many-valued columns, class weights in AutoML, hyperparameter tuning."""
from __future__ import annotations

from io import BytesIO

import numpy as np
import pandas as pd
import pytest

from app.models.dataset import JobStatus
from app.models.model import ModelTask
from app.services import inference
from app.services.features import TextFeatures, detect_column_roles
from tests.test_data_analysis_step6 import _run_notebook, _scores_match
from tests.test_inference_e2e import FakeStorage, _key, _run_batch, _train, _url, fake_key, wiring  # noqa: F401

WORDS_GOOD = ["great", "love", "fast", "excellent", "happy", "perfect"]
WORDS_BAD = ["slow", "broken", "refund", "awful", "late", "angry"]


def _reviews(n=360, seed=0, classes=2) -> pd.DataFrame:
    """A review text, a 120-value shop column and a number; the label leans on the words and the shop."""
    rng = np.random.default_rng(seed)
    shop = rng.integers(0, 120, n)
    good = rng.random(n) < 0.5
    texts = [
        " ".join(rng.choice(WORDS_GOOD if g else WORDS_BAD, 4)) + " the order arrived " + str(rng.choice(["today", "monday", "late"]))
        for g in good
    ]
    texts = [t if i % 23 else None for i, t in enumerate(texts)]  # some blanks
    df = pd.DataFrame({"review": texts, "shop": [f"shop-{s}" for s in shop], "amount": rng.normal(50, 10, n)})
    if classes == 2:
        df["label"] = np.where(good ^ (rng.random(n) < 0.08), "happy", "unhappy")
    else:
        df["label"] = np.where(good, "happy", np.where(shop % 2 == 0, "neutral", "unhappy"))
    return df


def test_roles_and_text_features():
    roles = detect_column_roles(_reviews().drop(columns="label"))
    assert roles.text == ["review"] and roles.high_cardinality == ["shop"] and roles.numeric == ["amount"]
    tf = TextFeatures().fit(pd.DataFrame({"t": ["a b", None, "a c", "b"], "empty": [None] * 4}))
    out = tf.transform(pd.DataFrame({"t": [None, "zzz"], "empty": ["x", None]}))
    assert out.shape[0] == 2 and np.isfinite(out).all()
    assert tf.output_sources_[-1] == "empty" and len(tf.output_sources_) == out.shape[1]


@pytest.mark.asyncio
async def test_text_and_high_cardinality_through_every_path(
    client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch, fake_key
):
    df = _reviews()
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, "random_forest")
    roles = model.hyperparameters["column_roles"]
    assert roles["text"] == ["review"] and roles["high_cardinality"] == ["shop"]
    assert model.metrics["f1_macro"] > 0.75
    assert set(model.feature_importance) == {"review", "shop", "amount"}
    assert max(model.feature_importance, key=model.feature_importance.get) == "review"

    row = {"review": "awful slow refund broken", "shop": "never-seen-shop", "amount": 40}
    resp = await client.post(_url(test_workspace, "/predictions/realtime"),
                             json={"model_id": str(model.id), "features": row}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["output_data"]["label"] == "unhappy"
    assert set(body["shap_explanation"]["contributions"]) == {"review", "shop", "amount"}

    resp = await client.post(_url(test_workspace, "/predictions/whatif"),
                             json={"model_id": str(model.id), "features": {"review": None, "shop": 7}},
                             headers=auth_headers)
    assert resp.status_code == 200, resp.text

    fake_key["key"] = _key(test_workspace.id)
    resp = await client.post(f"/api/v1/models/{model.id}/serve",
                             json={"features": {**row, "review": "love it great fast"}, "return_shap": True},
                             headers={"Authorization": "Bearer gfk_x"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["prediction"] == "happy"

    rows = pd.DataFrame([row, {"review": "", "shop": "shop-3", "amount": "n/a"}])
    batch = await _run_batch(db, test_user, test_workspace, model, rows)
    assert batch.status == JobStatus.COMPLETED, batch.error_message
    out = pd.read_csv(BytesIO(FakeStorage.objects[batch.output_s3_key]))
    assert out["prediction"].iloc[0] == "unhappy"

    nb, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)

    # Deep SHAP views name the raw columns too.
    base = _url(test_workspace, f"/models/{model.id}/shap")
    cols = {"review", "shop", "amount"}
    resp = await client.get(f"{base}/global", headers=auth_headers)
    assert resp.status_code == 200 and set(resp.json()["global"]) == cols
    resp = await client.post(f"{base}/waterfall", json={"sample_index": 2}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert {c["feature"] for c in resp.json()["contributions"]} == cols
    resp = await client.post(f"{base}/summary", json={"n_samples": 30}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert {f["feature"] for f in resp.json()["features"]} == cols
    resp = await client.post(f"{base}/dependence", json={"feature_x": "shop", "feature_interaction": "amount"},
                             headers=auth_headers)
    assert resp.status_code == 200, resp.text


@pytest.mark.asyncio
async def test_automl_with_text_and_many_categories(client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch):
    df = _reviews(seed=4)
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, "auto",
                         hyperparameters={"time_budget": 60, "automl_max_iter": 15})
    assert model.framework == "flaml", model.automl_details
    roles = model.hyperparameters["column_roles"]
    assert roles["text"] == ["review"] and roles["high_cardinality"] == ["shop"]
    assert model.metrics["f1_macro"] > 0.75
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)


@pytest.mark.asyncio
@pytest.mark.parametrize("algorithm", ["lightgbm", "logistic_regression"])
async def test_multiclass_target_encoding(algorithm, client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch):
    df = _reviews(classes=3, seed=1)
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, algorithm)
    lm = await inference.load_model(model)
    mapping = inference.processed_to_original(lm)
    assert mapping is not None and mapping.count("shop") == 3  # one target-encoded column per class
    assert set(model.shap_values["global"]) == {"review", "shop", "amount"}
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)


@pytest.mark.asyncio
async def test_whole_number_regression_target_is_continuous(client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch):
    rng = np.random.default_rng(2)
    n = 300
    zone = rng.integers(0, 80, n)
    df = pd.DataFrame({"zone": [f"z{z}" for z in zone], "rooms": rng.integers(1, 6, n)})
    df["price"] = (zone % 7) * 10 + df["rooms"] * 5 + rng.integers(0, 3, n)  # whole numbers
    model = await _train(db, test_user, test_workspace, df, "price", ModelTask.REGRESSION, "gradient_boosting")
    lm = await inference.load_model(model)
    assert lm.pipeline.named_steps["preprocessor"].named_transformers_["high_cardinality"].target_type_ == "continuous"
    assert model.metrics["r2"] > 0.7
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)


@pytest.mark.asyncio
async def test_tuning(client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch):
    rng = np.random.default_rng(3)
    n = 300
    df = pd.DataFrame({"a": rng.normal(size=n), "b": rng.normal(size=n), "c": rng.choice(list("xyz"), n)})
    df["y"] = np.sin(2 * df["a"]) * 3 + df["b"] ** 2 + (df["c"] == "x") + rng.normal(0, 0.2, n)
    model = await _train(db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "gradient_boosting",
                         hyperparameters={"tune": True, "tuning_trials": 6, "max_depth": 3, "time_budget": 120})
    t = model.hyperparameters["tuning"]
    assert t["metric"] == "r2" and t["trials"] == 6 and "max_depth" in t["fixed"]
    assert t["best_cv_score"] >= t["default_cv_score"]
    assert "max_depth" not in t["best_params"]
    lm = await inference.load_model(model)
    est = lm.pipeline.named_steps["model"]
    assert est.max_depth == 3
    for k, v in t["best_params"].items():
        assert est.get_params()[k] == v
    assert all(isinstance(m, (int, float)) for m in model.metrics.values())
    nb, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)

    linear = await _train(db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "linear_regression",
                          hyperparameters={"tune": True, "tuning_trials": 5})
    assert "no hyperparameters" in linear.hyperparameters["tuning"]["skipped"]


@pytest.mark.asyncio
async def test_tune_flag_from_the_api(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import models as models_api
    from app.models.dataset import Dataset
    import uuid

    sent = {}
    monkeypatch.setattr(models_api, "StorageService", FakeStorage, raising=False)
    from app.tasks import training as training_task
    monkeypatch.setattr(training_task.train_model, "delay", lambda *a, **k: sent.setdefault("id", a))
    df = _reviews(n=60)
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="r",
                 original_filename="r.csv", file_format="csv", file_size_bytes=1, s3_key=key,
                 hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(ds)
    await db.commit()
    resp = await client.post(_url(test_workspace, "/models/train"), headers=auth_headers, json={
        "name": "t", "training_dataset_id": str(ds.id), "target_column": "label",
        "use_automl": False, "algorithm": "xgboost", "tune": True, "tuning_trials": 12,
    })
    assert resp.status_code in (200, 201, 202), resp.text
    hp = resp.json()["hyperparameters"]
    assert hp["tune"] is True and hp["tuning_trials"] == 12


@pytest.mark.asyncio
async def test_automl_balances_imbalanced_classes(client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch):
    rng = np.random.default_rng(5)
    n = 400
    x = rng.normal(size=n)
    df = pd.DataFrame({"x": x, "z": rng.normal(size=n), "label": np.where(x > 1.1, "rare", "common")})
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, "auto",
                         hyperparameters={"time_budget": 60, "automl_max_iter": 15})
    assert model.framework == "flaml", model.automl_details  # not the Random Forest fallback
    assert model.hyperparameters["class_balance"] in ("class_weight", "sample_weight")
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)


@pytest.mark.asyncio
async def test_forecast_leaves_text_out(db, test_user, test_workspace):
    from tests.test_forecasting_step5 import _seasonal, _train_forecast

    series = _seasonal(200)
    series["note"] = [f"note number {i} about the day and the weather" for i in range(200)]
    model = await _train_forecast(db, test_user, test_workspace, series, "sales", 7)
    assert model.hyperparameters["column_roles"]["dropped"]["note"] == "not known ahead (forecasting)"


# ── Segments and unusual rows ──────────────────────────────────────────


def _groups(n=600, seed=0):
    rng = np.random.default_rng(seed)
    g = rng.integers(0, 3, n)
    df = pd.DataFrame({
        "customer_id": range(n),
        "income": np.array([30, 60, 120])[g] + rng.normal(0, 5, n),
        "age": np.array([25, 45, 65])[g] + rng.normal(0, 3, n),
        "plan": np.array(["basic", "pro", "gold"])[g],
    })
    df.loc[5, "income"] = 900
    df.loc[9, "age"] = -50
    return df, g


def test_segments_find_the_groups():
    import json

    from app.services.segments import find_segments

    df, g = _groups()
    report, labels = find_segments(df)
    json.dumps(report, allow_nan=False)
    assert report["k"] == 3 and report["structure"] == "clear"
    assert report["left_out"] == {"customer_id": "identifier"}
    assert sum(s["rows"] for s in report["segments"]) == len(df)
    assert [s["segment"] for s in report["segments"]] == [1, 2, 3]
    # Every true group lands (almost) entirely in one segment.
    table = pd.crosstab(g, labels)
    assert (table.max(axis=1) / table.sum(axis=1)).min() > 0.98
    gold = next(s for s in report["segments"] if any(t.get("value") == "gold" for t in s["traits"][:2]))
    assert any(t["column"] == "income" and t["difference"] > 0 for t in gold["traits"])

    rare = df.assign(vip=(np.arange(len(df)) % 300 == 0).astype(int))  # 1 in 0.33% of rows: clipped to constant
    report, _ = find_segments(rare)
    json.dumps(report, allow_nan=False)
    assert report["k"] == 3

    noise = pd.DataFrame({"a": np.random.default_rng(1).normal(size=400), "b": np.random.default_rng(2).normal(size=400)})
    assert find_segments(noise)[0]["structure"] != "clear"
    assert find_segments(df, k=5)[0]["k"] == 5


def test_anomalies_flag_planted_rows():
    from app.services.segments import SegmentError, find_anomalies

    df, _ = _groups()
    report, scores, flagged = find_anomalies(df)
    top = [r["row"] for r in report["top"][:2]]
    assert sorted(top) == [6, 10]
    assert report["top"][0]["reasons"][0]["kind"] == "extreme"
    assert 0 < report["flagged_pct"] < 5
    assert len(scores) == len(df) and flagged[5] and flagged[9]
    report, _, flagged = find_anomalies(df, share=0.05)
    assert abs(flagged.mean() - 0.05) < 0.01
    with pytest.raises(SegmentError):
        find_anomalies(pd.DataFrame({"t": [f"a long sentence about thing {i}" for i in range(50)]}))


@pytest.mark.asyncio
async def test_segment_and_anomaly_endpoints(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    import uuid

    from app.api.v1 import datasets as datasets_api
    from app.models.dataset import Dataset

    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    df, _ = _groups()
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="crm",
                 original_filename="crm.csv", file_format="csv", file_size_bytes=1, s3_key=key,
                 hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(ds)
    await db.commit()
    base = _url(test_workspace, f"/datasets/{ds.id}")
    resp = await client.get(f"{base}/segments", headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["k"] == 3 and len(resp.json()["scatter"]) > 100
    resp = await client.get(f"{base}/segments/export?k=4", headers=auth_headers)
    assert resp.status_code == 200
    out = pd.read_csv(BytesIO(resp.content))
    assert list(out.columns) == list(df.columns) + ["segment"] and set(out["segment"]) == {1, 2, 3, 4}
    resp = await client.get(f"{base}/anomalies?share=0.02", headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["flagged"] == 12
    resp = await client.get(f"{base}/anomalies/export", headers=auth_headers)
    out = pd.read_csv(BytesIO(resp.content))
    assert {"anomaly_score", "is_anomaly"} <= set(out.columns) and out["is_anomaly"].iloc[5]
    resp = await client.get(f"{base}/anomalies?share=0.9", headers=auth_headers)
    assert resp.status_code == 422
