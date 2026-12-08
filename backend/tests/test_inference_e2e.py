"""End to end: train real pipelines, then predict through every path.

Training runs the real ``_run_training`` task against the test database with
an in-memory object store. Batch, realtime, what-if, API serving and the SHAP
endpoints must all agree, return decoded labels (never swapped), and report
explanations per original column.
"""
from __future__ import annotations

import uuid
from io import BytesIO

import cloudpickle
import numpy as np
import pandas as pd
import pytest
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sqlalchemy import select

from app.api.v1 import serve as serve_api
from app.models.api_key import ApiKey
from app.models.dataset import Dataset, JobStatus
from app.models.model import Model, ModelTask
from app.models.prediction import Prediction, PredictionBatch
from app.services import inference
from app.tasks import prediction as prediction_task
from app.tasks import training as training_task
from tests.conftest import TestSessionLocal

FEATURES = ["income", "city", "tenure"]


class FakeStorage:
    objects: dict[str, bytes] = {}

    @staticmethod
    def compute_hash(data: bytes) -> str:
        import hashlib

        return hashlib.sha256(data).hexdigest()

    async def upload(self, key, data, *args, **kwargs):
        self.objects[key] = bytes(data)
        return key

    async def download(self, key):
        if key not in self.objects:
            raise FileNotFoundError(key)
        return self.objects[key]

    def generate_key(self, workspace_id, kind, filename):
        return f"{kind}/{workspace_id}/{uuid.uuid4()}/{filename}"


@pytest.fixture(autouse=True)
def wiring(monkeypatch, tmp_path):
    FakeStorage.objects = {}
    import app.db.session as session_mod
    import app.services.shap_explainer as shap_explainer
    import app.services.storage as storage_mod
    from app.api.v1 import predictions as predictions_api
    from app.core.config import settings

    for mod in (storage_mod, training_task, prediction_task, shap_explainer, predictions_api):
        monkeypatch.setattr(mod, "StorageService", FakeStorage, raising=False)
    monkeypatch.setattr(training_task, "create_async_session", lambda: TestSessionLocal)
    monkeypatch.setattr(prediction_task, "create_async_session", lambda: TestSessionLocal)
    monkeypatch.setattr(session_mod, "async_session_factory", TestSessionLocal)
    monkeypatch.setattr(training_task, "_publish_progress", lambda *a, **k: None)
    monkeypatch.setattr(settings, "MLFLOW_TRACKING_URI", f"sqlite:///{tmp_path}/mlflow.db")
    monkeypatch.setattr(settings, "MLFLOW_DATA_DIR", str(tmp_path))

    class _Delay:
        @staticmethod
        def delay(*a, **k):
            return None

    monkeypatch.setattr(prediction_task, "run_batch_prediction", _Delay)


def _frame(target: str, n: int = 240, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    income = rng.uniform(0, 100, n)
    df = pd.DataFrame({
        "income": income,
        "city": rng.choice(["north", "south", "east"], n),
        "tenure": rng.integers(1, 30, n).astype(float),
    })
    if target == "churn":  # binary, string labels: "yes" for low income
        df["churn"] = np.where(income < 50, "yes", "no")
    elif target == "tier":  # multiclass; alphabetical order differs from the natural one
        df["tier"] = np.select([income < 33, income < 66], ["bronze", "silver"], "gold")
    elif target == "grade":  # numeric class labels 2 / 5
        df["grade"] = np.where(income < 50, 5, 2)
    else:  # regression
        df["spend"] = 3.0 * income + rng.normal(0, 2, n)
    df.loc[::17, "income"] = np.nan  # some missing values
    return df


async def _train(
    db, user, workspace, df: pd.DataFrame, target: str, task: ModelTask, algorithm: str,
    hyperparameters: dict | None = None, features: list[str] | None = None,
) -> Model:
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=workspace.id, uploader_id=user.id, name="d",
        original_filename="d.csv", file_format="csv", file_size_bytes=1, s3_key=key,
        hash_sha256="0" * 64, status=JobStatus.COMPLETED,
    )
    model = Model(
        id=uuid.uuid4(), workspace_id=workspace.id, creator_id=user.id,
        training_dataset_id=ds.id, name=f"{target}-{algorithm}", task=task,
        target_column=target, feature_columns=features or [c for c in df.columns if c != target],
        algorithm=algorithm, framework="sklearn",
        hyperparameters={"cross_validation_folds": 2, **(hyperparameters or {})},
        is_deployed=True, status=JobStatus.PENDING,
    )
    db.add_all([ds, model])
    await db.commit()

    model_id = model.id
    await training_task._run_training(str(model_id))
    model = await db.get(Model, model_id)
    await db.refresh(model)
    assert model.status == JobStatus.COMPLETED
    return model


def _url(workspace, path: str) -> str:
    return f"/api/v1/workspaces/{workspace.slug}{path}"


LOW = {"income": 5.0, "city": "north", "tenure": 10.0}
HIGH = {"income": 95.0, "city": "south", "tenure": 10.0}


@pytest.fixture
def fake_key(monkeypatch):
    holder: dict = {}

    async def _validate(raw_key: str):
        return holder.get("key")

    async def _unlimited(api_key):
        return True, 0

    monkeypatch.setattr(serve_api, "validate_api_key", _validate)
    monkeypatch.setattr(serve_api, "consume_rate_limit", _unlimited)
    return holder


def _key(workspace_id) -> ApiKey:
    return ApiKey(
        id=uuid.uuid4(), workspace_id=workspace_id, name="k", key_hash="h", key_prefix="gfk_",
        permissions=["predict"], rate_limit=1000, is_active=True,
    )


async def _run_batch(db, user, workspace, model: Model, rows: pd.DataFrame) -> PredictionBatch:
    key = f"predictions/in/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = rows.to_csv(index=False).encode()
    batch = PredictionBatch(
        workspace_id=workspace.id, model_id=model.id, creator_id=user.id, name="b",
        input_s3_key=key, input_file_format="csv", status=JobStatus.PENDING,
    )
    db.add(batch)
    await db.commit()
    batch_id = batch.id
    try:
        await prediction_task._run_batch_prediction(str(batch_id))
    except Exception:
        pass  # the task re-raises after recording the failure
    batch = await db.get(PredictionBatch, batch_id)
    await db.refresh(batch)
    return batch


# ── Classification ─────────────────────────────────────────────────────


@pytest.mark.asyncio
@pytest.mark.parametrize("algorithm", ["random_forest", "logistic_regression", "gradient_boosting"])
async def test_binary_labels_agree_across_every_path(
    algorithm, client, db, test_user, test_workspace, auth_headers, fake_key
):
    model = await _train(db, test_user, test_workspace, _frame("churn"), "churn", ModelTask.CLASSIFICATION, algorithm)
    assert model.class_names == ["no", "yes"]
    assert set(model.feature_importance) == set(FEATURES)
    assert abs(sum(model.feature_importance.values()) - 1) < 1e-6
    assert max(model.feature_importance, key=model.feature_importance.get) == "income"
    assert set(model.shap_values["global"]) == set(FEATURES)

    # Realtime
    for row, expected in ((LOW, "yes"), (HIGH, "no")):
        resp = await client.post(
            _url(test_workspace, "/predictions/realtime"),
            json={"model_id": str(model.id), "features": row}, headers=auth_headers,
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["output_data"]["label"] == expected
        assert body["output_data"]["prediction"] == expected
        assert set(body["output_data"]["probabilities"]) == {"no", "yes"}
        assert body["confidence"] == pytest.approx(body["output_data"]["probabilities"][expected])
        shap = body["shap_explanation"]
        assert set(shap["contributions"]) == set(FEATURES)
        assert shap["explained_class"] == expected
        p = body["output_data"]["probabilities"][expected]
        total = shap["base_value"] + sum(shap["contributions"].values())
        if shap["output_space"] == "probability":
            assert total == pytest.approx(p, abs=1e-4)
        else:
            assert total == pytest.approx(np.log(p / (1 - p)), abs=1e-3)

    # What-if tolerates a missing column (the imputer fills it, as in training)
    resp = await client.post(
        _url(test_workspace, "/predictions/whatif"),
        json={"model_id": str(model.id), "features": {"income": 3.0}}, headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["label"] == "yes"

    # Realtime requires every column, with a clear message
    resp = await client.post(
        _url(test_workspace, "/predictions/realtime"),
        json={"model_id": str(model.id), "features": {"income": 3.0}}, headers=auth_headers,
    )
    assert resp.status_code == 400
    assert "city" in resp.json()["detail"] and "tenure" in resp.json()["detail"]

    # API serving
    fake_key["key"] = _key(test_workspace.id)
    resp = await client.post(
        f"/api/v1/models/{model.id}/serve",
        json={"features": HIGH, "return_shap": True}, headers={"Authorization": "Bearer gfk_x"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["prediction"] == "no"
    assert body["probabilities"]["no"] > body["probabilities"]["yes"]
    assert set(body["shap_values"]) == set(FEATURES)

    # Batch, including dirty values the pipeline must survive
    rows = pd.DataFrame([LOW, HIGH, {"income": "not-a-number", "city": "unseen-city", "tenure": 4.0}])
    batch = await _run_batch(db, test_user, test_workspace, model, rows)
    assert batch.status == JobStatus.COMPLETED, batch.error_message
    out = pd.read_csv(BytesIO(FakeStorage.objects[batch.output_s3_key]))
    assert out["prediction"].tolist()[:2] == ["yes", "no"]
    assert {"probability_no", "probability_yes"} <= set(out.columns)
    preds = (await db.execute(
        select(Prediction).where(Prediction.batch_id == batch.id).order_by(Prediction.row_index)
    )).scalars().all()
    assert [p.output_data["label"] for p in preds[:2]] == ["yes", "no"]
    assert preds[2].input_data["income"] == "not-a-number"
    assert all(0.5 <= p.confidence <= 1 for p in preds)


@pytest.mark.asyncio
async def test_multiclass_and_numeric_labels(client, db, test_user, test_workspace, auth_headers):
    model = await _train(db, test_user, test_workspace, _frame("tier"), "tier", ModelTask.CLASSIFICATION, "random_forest")
    assert model.class_names == ["bronze", "gold", "silver"]
    for income, expected in ((5.0, "bronze"), (50.0, "silver"), (95.0, "gold")):
        resp = await client.post(
            _url(test_workspace, "/predictions/whatif"),
            json={"model_id": str(model.id), "features": {**LOW, "income": income}}, headers=auth_headers,
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["label"] == expected
        assert set(resp.json()["probabilities"]) == {"bronze", "gold", "silver"}

    model = await _train(db, test_user, test_workspace, _frame("grade"), "grade", ModelTask.CLASSIFICATION, "logistic_regression")
    assert model.class_names == ["2", "5"]
    batch = await _run_batch(db, test_user, test_workspace, model, pd.DataFrame([LOW, HIGH]))
    assert batch.status == JobStatus.COMPLETED, batch.error_message
    out = pd.read_csv(BytesIO(FakeStorage.objects[batch.output_s3_key]))
    assert out["prediction"].astype(str).tolist() == ["5", "2"]
    assert {"probability_2", "probability_5"} <= set(out.columns)


# ── Regression ─────────────────────────────────────────────────────────


@pytest.mark.asyncio
@pytest.mark.parametrize("algorithm", ["random_forest", "linear_regression"])
async def test_regression_paths(algorithm, client, db, test_user, test_workspace, auth_headers, fake_key):
    model = await _train(db, test_user, test_workspace, _frame("spend"), "spend", ModelTask.REGRESSION, algorithm)
    assert set(model.feature_importance) == set(FEATURES)

    resp = await client.post(
        _url(test_workspace, "/predictions/realtime"),
        json={"model_id": str(model.id), "features": HIGH}, headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["output_data"]["prediction"] == pytest.approx(285, abs=25)
    assert body["confidence"] is None
    shap = body["shap_explanation"]
    assert shap["base_value"] + sum(shap["contributions"].values()) == pytest.approx(
        body["output_data"]["prediction"], abs=1e-3
    )

    fake_key["key"] = _key(test_workspace.id)
    resp = await client.post(
        f"/api/v1/models/{model.id}/serve", json={"features": LOW},
        headers={"Authorization": "Bearer gfk_x"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["prediction"] == pytest.approx(15, abs=25)
    assert resp.json()["probabilities"] is None

    batch = await _run_batch(db, test_user, test_workspace, model, pd.DataFrame([LOW, HIGH]))
    assert batch.status == JobStatus.COMPLETED, batch.error_message
    out = pd.read_csv(BytesIO(FakeStorage.objects[batch.output_s3_key]))
    assert out["prediction"].iloc[1] > out["prediction"].iloc[0]


# ── SHAP endpoints ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_shap_endpoints_use_original_columns(client, db, test_user, test_workspace, auth_headers):
    model = await _train(db, test_user, test_workspace, _frame("churn"), "churn", ModelTask.CLASSIFICATION, "random_forest")
    base = _url(test_workspace, f"/models/{model.id}/shap")

    resp = await client.get(f"{base}/global", headers=auth_headers)
    assert resp.status_code == 200
    assert set(resp.json()["global"]) == set(FEATURES)

    resp = await client.post(f"{base}/waterfall", json={"sample_index": 3}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    wf = resp.json()
    assert {c["feature"] for c in wf["contributions"]} == set(FEATURES)
    assert wf["base_value"] + sum(c["shap_value"] for c in wf["contributions"]) == pytest.approx(wf["prediction"])
    city = next(c for c in wf["contributions"] if c["feature"] == "city")
    assert city["value"] is None and city["input_value"] in {"north", "south", "east"}

    resp = await client.post(f"{base}/summary", json={"n_samples": 40}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    feats = {f["feature"]: f for f in resp.json()["features"]}
    assert set(feats) == set(FEATURES)
    assert len(feats["income"]["shap_values"]) == 40
    assert all(v is None for v in feats["city"]["values"])

    resp = await client.post(
        f"{base}/dependence", json={"feature_x": "city", "feature_interaction": "income"}, headers=auth_headers
    )
    assert resp.status_code == 200, resp.text
    dep = resp.json()
    assert dep["x_categories"] == ["east", "north", "south"]
    assert {p["feature_value"] for p in dep["points"]} <= {0.0, 1.0, 2.0}

    resp = await client.post(f"{base}/dependence", json={"feature_x": "nope"}, headers=auth_headers)
    assert resp.status_code == 400


# ── Failures are clear ────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_legacy_artifact_asks_for_retrain(client, db, test_user, test_workspace, auth_headers):
    model = await _train(db, test_user, test_workspace, _frame("churn"), "churn", ModelTask.CLASSIFICATION, "logistic_regression")
    X = np.random.default_rng(0).normal(size=(20, 2))
    legacy = {
        "model": LogisticRegression().fit(X, (X[:, 0] > 0).astype(int)),
        "scaler": StandardScaler().fit(X),
        "features": ["a", "b"],
    }
    FakeStorage.objects[model.model_s3_key] = cloudpickle.dumps(legacy)

    resp = await client.post(
        _url(test_workspace, "/predictions/whatif"),
        json={"model_id": str(model.id), "features": {"a": 1, "b": 2}}, headers=auth_headers,
    )
    assert resp.status_code == 400
    assert "Retrain" in resp.json()["detail"]

    batch = await _run_batch(db, test_user, test_workspace, model, pd.DataFrame([{"a": 1, "b": 2}]))
    assert batch.status == JobStatus.FAILED
    assert "Retrain" in batch.error_message


@pytest.mark.asyncio
async def test_batch_missing_columns_fails_with_names(db, test_user, test_workspace):
    model = await _train(db, test_user, test_workspace, _frame("churn"), "churn", ModelTask.CLASSIFICATION, "random_forest")
    batch = await _run_batch(db, test_user, test_workspace, model, pd.DataFrame([{"income": 3.0}]))
    assert batch.status == JobStatus.FAILED
    assert "city" in batch.error_message and "tenure" in batch.error_message
    count = (await db.execute(select(Prediction).where(Prediction.batch_id == batch.id))).scalars().all()
    assert count == []


def test_inference_rejects_artifacts_without_pipeline():
    with pytest.raises(inference.ModelArtifactError):
        inference.from_artifacts({"model": object(), "features": ["a"]})


# ── Older artifacts, uncached SHAP, input typing ───────────────────────


@pytest.mark.asyncio
async def test_uncached_global_and_row_waterfall(client, db, test_user, test_workspace, auth_headers):
    model = await _train(db, test_user, test_workspace, _frame("churn"), "churn", ModelTask.CLASSIFICATION, "gradient_boosting")
    # An explanation cached by an older version has no output_space: recompute.
    model.shap_values = {"global": {"num__income": 1.0}}
    await db.commit()
    base = _url(test_workspace, f"/models/{model.id}/shap")

    resp = await client.get(f"{base}/global", headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert set(resp.json()["global"]) == set(FEATURES)
    await db.refresh(model)
    assert "output_space" in model.shap_values

    # Explaining a given input row (what the batch page sends)
    resp = await client.post(f"{base}/waterfall", json={"features": HIGH}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    wf = resp.json()
    assert wf["predicted"] == "no" and wf["explained_class"] == "no"
    assert wf["base_value"] + sum(c["shap_value"] for c in wf["contributions"]) == pytest.approx(wf["prediction"])


@pytest.mark.asyncio
async def test_artifact_without_background_or_task(client, db, test_user, test_workspace, auth_headers):
    model = await _train(db, test_user, test_workspace, _frame("churn"), "churn", ModelTask.CLASSIFICATION, "logistic_regression")
    artifacts = cloudpickle.loads(FakeStorage.objects[model.model_s3_key])
    for key in ("background", "task", "format_version"):
        artifacts.pop(key)
    FakeStorage.objects[model.model_s3_key] = cloudpickle.dumps(artifacts)

    resp = await client.post(
        _url(test_workspace, "/predictions/realtime"),
        json={"model_id": str(model.id), "features": LOW}, headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["output_data"]["label"] == "yes"
    assert set(resp.json()["shap_explanation"]["contributions"]) == set(FEATURES)

    # The SHAP pages fall back to the training dataset as reference data.
    resp = await client.post(
        _url(test_workspace, f"/models/{model.id}/shap/waterfall"), json={"sample_index": 0}, headers=auth_headers
    )
    assert resp.status_code == 200, resp.text


@pytest.mark.asyncio
async def test_numbers_sent_to_a_text_column_match_its_categories(db, test_user, test_workspace, client, auth_headers):
    rng = np.random.default_rng(3)
    n = 240
    store = rng.choice(["7", "9", "x9"], n)
    df = pd.DataFrame({"store": store, "income": rng.uniform(0, 100, n), "churn": np.where(store == "7", "yes", "no")})
    model = await _train(db, test_user, test_workspace, df, "churn", ModelTask.CLASSIFICATION, "random_forest")

    # A batch file holding only digits is read back as integers.
    batch = await _run_batch(db, test_user, test_workspace, model, pd.DataFrame({"store": [7, 9], "income": [50.0, 50.0]}))
    assert batch.status == JobStatus.COMPLETED, batch.error_message
    out = pd.read_csv(BytesIO(FakeStorage.objects[batch.output_s3_key]))
    assert out["prediction"].tolist() == ["yes", "no"]

    for value in (7, 7.0, "7"):
        resp = await client.post(
            _url(test_workspace, "/predictions/whatif"),
            json={"model_id": str(model.id), "features": {"store": value, "income": 50}}, headers=auth_headers,
        )
        assert resp.json()["label"] == "yes", value
