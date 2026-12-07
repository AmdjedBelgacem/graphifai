"""Training correctness: splits, algorithms, AutoML, column roles, seeds."""
from __future__ import annotations

import cloudpickle
import numpy as np
import pandas as pd
import pytest

from app.models.dataset import JobStatus
from app.models.model import Model, ModelTask
from app.services import inference
from app.services.features import DateFeatures, detect_column_roles, infer_task
from tests.test_inference_e2e import FakeStorage, _train, _url, wiring  # noqa: F401  (autouse fixture)


def _artifact(model: Model) -> dict:
    return cloudpickle.loads(FakeStorage.objects[model.model_s3_key])


# ── Task detection and column roles (no training) ──────────────────────


@pytest.mark.parametrize(
    "values, expected",
    [
        (["a", "b", "a"] * 10, "classification"),
        ([True, False] * 15, "classification"),
        ([0, 1] * 15, "classification"),
        ([1, 2, 3, 4, 5] * 40, "classification"),  # a 1-5 rating
        (list(range(15)) * 20, "regression"),  # 15 distinct whole values, e.g. prices
        ([1.5, 2.25, 3.0] * 10, "regression"),
        (["1", "2", "3.5", "4"] * 10, "regression"),  # numbers stored as text
    ],
)
def test_infer_task(values, expected):
    assert infer_task(pd.Series(values)) == expected


def test_detect_column_roles():
    rng = np.random.default_rng(0)
    n = 100
    df = pd.DataFrame({
        "customer_id": np.arange(1000, 1000 + n),
        "Unnamed: 0": np.arange(n),
        "code": [f"C-{i:05d}" for i in rng.permutation(n)],
        "age": rng.integers(18, 80, n),
        "income": rng.normal(50, 10, n),
        "plan": rng.choice(["basic", "pro"], n),
        "signup": pd.date_range("2024-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
        "comment": [f"customer said the product was great number {i}" for i in range(n)],
        "constant": 1,
        "empty": np.nan,
        "flag": rng.random(n) < 0.1,
    })
    roles = detect_column_roles(df)
    assert roles.numeric == ["age", "income"]
    assert roles.categorical == ["plan", "flag"]
    assert roles.dates == ["signup"]
    assert roles.text == ["comment"]  # word features (Step 7)
    assert roles.dropped == {
        "customer_id": "identifier", "Unnamed: 0": "identifier", "code": "identifier",
        "constant": "constant", "empty": "empty",
    }


def test_real_features_are_not_mistaken_for_identifiers_or_dates():
    rng = np.random.default_rng(1)
    n = 120
    roles = detect_column_roles(pd.DataFrame({
        "salary": rng.integers(20_000, 200_000, n),
        "year": np.arange(1900, 1900 + n),  # consecutive, but a year, not a row number
        "reading": [str(v) for v in rng.normal(size=n - 3)] + ["N/A", "?", "--"],
        "age_band": rng.choice(["18-25", "26-35"], n),
        "version": rng.choice(["1.2.3", "2.0.1"], n),
        "ratio": rng.choice(["10/12", "3/4"], n),
    }))
    assert roles.numeric == ["salary", "year", "reading"]
    assert roles.categorical == ["age_band", "version", "ratio"]
    assert roles.dropped == {} and roles.dates == []


def test_date_features_handle_bad_and_missing_dates():
    tf = DateFeatures().fit(pd.DataFrame({"d": ["2024-01-05", "2024-06-30 13:45", None]}))
    out = tf.transform(pd.DataFrame({"d": ["2025-03-02 08:00", "not a date", None]}))
    assert out.shape == (3, 5)  # year, month, day, dayofweek, hour
    assert out[0].tolist() == [2025, 3, 2, 6, 8]
    assert np.isfinite(out).all()
    assert list(tf.output_sources_) == ["d"] * 5


# ── Training ───────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_sparse_binary_feature_is_not_erased(db, test_user, test_workspace):
    """The old IQR clipping turned a 10%-ones flag into a constant 0."""
    rng = np.random.default_rng(2)
    n = 400
    flag = (rng.random(n) < 0.1).astype(int)
    df = pd.DataFrame({"flag": flag, "noise": rng.normal(size=n), "fraud": np.where(flag == 1, "yes", "no")})
    model = await _train(db, test_user, test_workspace, df, "fraud", ModelTask.CLASSIFICATION, "logistic_regression")
    assert model.metrics["accuracy"] == 1.0
    assert max(model.feature_importance, key=model.feature_importance.get) == "flag"


@pytest.mark.asyncio
async def test_sorted_regression_data_uses_a_random_split(db, test_user, test_workspace):
    """Holding out the last 20% of a file sorted by the target scored R² ≈ -2."""
    rng = np.random.default_rng(3)
    x = rng.uniform(0, 100, 300)
    df = pd.DataFrame({"x": x, "y": 2 * x + rng.normal(0, 1, 300)}).sort_values("y")
    model = await _train(
        db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "random_forest",
        hyperparameters={"test_split": 0.3},
    )
    assert model.metrics["r2"] > 0.95
    assert model.evaluation["split"] == {"strategy": "random", "train_rows": 210, "test_rows": 90}  # 30% of 300


@pytest.mark.asyncio
@pytest.mark.parametrize("algorithm", ["lightgbm", "xgboost", "gradient_boosting", "random_forest", "logistic_regression"])
async def test_every_classifier_trains_on_imbalanced_data(algorithm, db, test_user, test_workspace):
    rng = np.random.default_rng(4)
    n = 400
    x = rng.normal(size=n)
    df = pd.DataFrame({"x": x, "z": rng.normal(size=n), "label": np.where(x > 1.4, "rare", "common")})
    assert (df["label"] == "rare").mean() < 0.15
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, algorithm)
    assert model.metrics["recall_macro"] > 0.8  # the rare class is found, not ignored


@pytest.mark.asyncio
@pytest.mark.parametrize("algorithm", ["lightgbm", "xgboost", "gradient_boosting", "linear_regression"])
async def test_every_regressor_trains(algorithm, db, test_user, test_workspace):
    rng = np.random.default_rng(5)
    x = rng.uniform(0, 10, 300)
    df = pd.DataFrame({"x": x, "c": rng.choice(["a", "b"], 300), "y": 3 * x + rng.normal(0, 0.5, 300)})
    model = await _train(db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, algorithm)
    assert model.metrics["r2"] > 0.9


@pytest.mark.asyncio
async def test_automl_with_text_and_date_columns(db, test_user, test_workspace, client, auth_headers):
    rng = np.random.default_rng(6)
    n = 300
    month = rng.integers(1, 13, n)
    df = pd.DataFrame({
        "order_id": np.arange(n),
        "region": rng.choice(["north", "south"], n),
        "ordered_on": [f"2024-{m:02d}-15" for m in month],
        "amount": rng.uniform(10, 100, n),
        "season": np.where(month >= 6, "summer", "winter"),
    })
    model = await _train(
        db, test_user, test_workspace, df, "season", ModelTask.CLASSIFICATION, "auto",
        hyperparameters={"use_automl": True, "time_budget": 60, "automl_max_iter": 25},  # repeatable search
    )
    assert model.framework == "flaml", model.automl_details
    board = model.automl_details["leaderboard"]
    assert board and board == sorted(board, key=lambda e: e["score_val"])  # log-loss, best first
    assert model.feature_columns == ["amount", "region", "ordered_on"]
    assert model.hyperparameters["column_roles"]["dropped"] == {"order_id": "identifier"}
    assert model.metrics["accuracy"] > 0.95  # learned from the date's month
    assert "ordered_on" in model.feature_importance or model.feature_importance == {}

    resp = await client.post(
        _url(test_workspace, "/predictions/whatif"),
        json={"model_id": str(model.id), "features": {"ordered_on": "2025-08-01", "region": "north", "amount": 20}},
        headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["label"] == "summer"
    assert "ordered_on" in resp.json()["shap_explanation"]["contributions"]


@pytest.mark.asyncio
async def test_chosen_features_are_used(db, test_user, test_workspace):
    rng = np.random.default_rng(7)
    df = pd.DataFrame({"a": rng.normal(size=100), "b": rng.normal(size=100), "y": rng.normal(size=100)})
    model = await _train(db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "random_forest", features=["a"])
    assert model.feature_columns == ["a"]
    assert _artifact(model)["features"] == ["a"]


@pytest.mark.asyncio
async def test_retraining_is_reproducible(db, test_user, test_workspace):
    rng = np.random.default_rng(8)
    x = rng.normal(size=200)
    df = pd.DataFrame({"x": x, "z": rng.normal(size=200), "y": np.where(x + rng.normal(0, 0.5, 200) > 0, "a", "b")})
    first = await _train(db, test_user, test_workspace, df, "y", ModelTask.CLASSIFICATION, "random_forest")
    second = await _train(db, test_user, test_workspace, df, "y", ModelTask.CLASSIFICATION, "random_forest")
    assert first.metrics == second.metrics
    assert first.feature_importance == second.feature_importance


@pytest.mark.asyncio
async def test_unknown_hyperparameters_are_ignored(db, test_user, test_workspace):
    rng = np.random.default_rng(9)
    df = pd.DataFrame({"x": rng.normal(size=100), "y": rng.normal(size=100)})
    model = await _train(
        db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "random_forest",
        hyperparameters={"n_estimators": 20, "not_a_setting": 3},
    )
    assert _artifact(model)["pipeline"].named_steps["model"].n_estimators == 20


@pytest.mark.asyncio
async def test_unusable_data_marks_the_model_failed(db, test_user, test_workspace):
    df = pd.DataFrame({"x": range(30), "y": [1.0] * 5 + [None] * 25})
    from sqlalchemy import select

    with pytest.raises(ValueError, match="at least 10 rows"):
        await _train(db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "random_forest")
    status = (await db.execute(select(Model.status).where(Model.target_column == "y"))).scalar_one()
    assert status == JobStatus.FAILED


def test_inference_maps_date_outputs_to_the_date_column():
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import RobustScaler

    from app.tasks.training import _build_preprocessor

    X = pd.DataFrame({"d": pd.date_range("2024-01-01", periods=60, freq="W").astype(str), "v": np.arange(60.0)})
    y = (pd.to_datetime(X["d"]).dt.month > 6).astype(int)
    pipe = Pipeline([
        ("preprocessor", _build_preprocessor(["v"], [], ["d"])), ("scaler", RobustScaler()),
        ("model", LogisticRegression(max_iter=2000)),
    ]).fit(X, y)
    lm = inference.from_artifacts({"pipeline": pipe, "features": ["v", "d"]}, "classification")
    assert inference.processed_to_original(lm) == ["v", "d", "d", "d", "d"]
    assert set(inference.feature_importance(lm)) == {"v", "d"}


@pytest.mark.asyncio
async def test_automl_regression(db, test_user, test_workspace):
    rng = np.random.default_rng(10)
    x = rng.uniform(0, 10, 300)
    df = pd.DataFrame({"x": x, "kind": rng.choice(["a", "b"], 300), "y": 4 * x + rng.normal(0, 0.5, 300)})
    model = await _train(
        db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "auto",
        hyperparameters={"use_automl": True, "time_budget": 60, "automl_max_iter": 25},  # repeatable search
    )
    assert model.framework == "flaml", model.automl_details
    assert model.metrics["r2"] > 0.95
    board = model.automl_details["leaderboard"]
    assert board == sorted(board, key=lambda e: -e["score_val"])  # r2, best first


@pytest.mark.asyncio
async def test_bool_feature_junk_numbers_and_integer_classes_with_blanks(db, test_user, test_workspace, client, auth_headers):
    rng = np.random.default_rng(11)
    n = 200
    member = rng.random(n) < 0.5
    score = rng.normal(size=n)
    df = pd.DataFrame({
        "member": member,
        "score": [str(v) for v in score],
        "tier": np.where(member, 1, 0).astype(float),
    })
    df.loc[[3, 50], "score"] = "N/A"
    df.loc[[7, 9], "tier"] = np.nan  # blanks make the 0/1 class column float
    model = await _train(db, test_user, test_workspace, df, "tier", ModelTask.CLASSIFICATION, "random_forest")
    assert model.class_names == ["0", "1"]
    assert model.feature_columns == ["score", "member"]

    for member_value, expected in ((True, "1"), ("False", "0"), (0, "0")):
        resp = await client.post(
            _url(test_workspace, "/predictions/whatif"),
            json={"model_id": str(model.id), "features": {"member": member_value, "score": "oops"}},
            headers=auth_headers,
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["label"] == expected, member_value
        assert set(body["probabilities"]) == {"0", "1"}


@pytest.mark.asyncio
async def test_train_endpoint_detects_task_and_saves_features(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    import uuid

    from app.api.v1 import models as models_api
    from app.models.dataset import Dataset
    from app.tasks import training as training_task

    started = []
    monkeypatch.setattr(models_api, "StorageService", FakeStorage)
    monkeypatch.setattr(training_task.train_model, "delay", lambda model_id: started.append(model_id))

    rng = np.random.default_rng(12)
    n = 500
    df = pd.DataFrame({
        "rooms": rng.integers(1, 6, n),
        "area": rng.uniform(30, 200, n),
        "price": rng.choice(np.arange(100, 115), n),  # 15 whole-number prices
        "rating": rng.integers(1, 6, n),  # 1-5 stars
    })
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="homes",
        original_filename="homes.csv", file_format="csv", file_size_bytes=1, s3_key=key,
        hash_sha256="0" * 64, status=JobStatus.COMPLETED,
    )
    db.add(ds)
    await db.commit()

    async def start(target, **extra):
        resp = await client.post(
            _url(test_workspace, "/models/train"),
            json={"name": f"m-{target}", "training_dataset_id": str(ds.id), "target_column": target,
                  "task": "auto", "use_automl": False, "algorithm": "random_forest", **extra},
            headers=auth_headers,
        )
        assert resp.status_code == 201, resp.text
        return resp.json()

    assert (await start("price"))["task"] == "regression"
    body = await start("rating", feature_columns=["rooms", "area"], test_split=0.3)
    assert body["task"] == "classification"
    assert body["feature_columns"] == ["rooms", "area"]
    assert body["hyperparameters"]["test_split"] == 0.3
    assert len(started) == 2
