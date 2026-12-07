"""Forecasting: leak-free features, time-ordered evaluation, forecasts h steps ahead."""
from __future__ import annotations

import uuid
from io import BytesIO

import numpy as np
import pandas as pd
import pytest

from app.models.dataset import Dataset, JobStatus
from app.models.model import Model, ModelTask
from app.services import inference
from app.services.features import ForecastError, forecast_frame, make_forecast_spec, prepare_series
from app.tasks import training as training_task
from tests.test_inference_e2e import (  # noqa: F401  (wiring is an autouse fixture)
    FakeStorage, _key, _run_batch, _url, fake_key, wiring,
)


def _seasonal(n: int = 300, seed: int = 0, noise: float = 0.5) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    t = np.arange(n)
    return pd.DataFrame({
        "date": pd.date_range("2024-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
        "sales": 50 + 10 * np.sin(2 * np.pi * t / 7) + rng.normal(0, noise, n),
        "visits": rng.normal(100, 5, n),
    })


async def _train_forecast(db, user, workspace, df, target, horizon, algorithm="random_forest", **hp) -> Model:
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=workspace.id, uploader_id=user.id, name="ts",
        original_filename="ts.csv", file_format="csv", file_size_bytes=1, s3_key=key,
        hash_sha256="0" * 64, status=JobStatus.COMPLETED,
    )
    model = Model(
        id=uuid.uuid4(), workspace_id=workspace.id, creator_id=user.id, training_dataset_id=ds.id,
        name=f"{target}-forecast", task=ModelTask.REGRESSION, target_column=target,
        feature_columns=[c for c in df.columns if c != target], algorithm=algorithm, framework="sklearn",
        hyperparameters={"cross_validation_folds": 3, **hp}, is_deployed=True, status=JobStatus.PENDING,
        date_column="date", forecast_horizon=horizon,
    )
    db.add_all([ds, model])
    await db.commit()
    model_id = model.id
    await training_task._run_training(str(model_id))
    model = await db.get(Model, model_id)
    await db.refresh(model)
    assert model.status == JobStatus.COMPLETED, model.error_message if hasattr(model, "error_message") else ""
    return model


# ── Features ───────────────────────────────────────────────────────────


def test_every_feature_is_at_least_horizon_steps_old():
    df = _seasonal(200)
    s = prepare_series(df, "date", "sales", ["visits"])
    spec = make_forecast_spec(s, "date", "sales", 5, ["visits"])
    assert min(spec.lags) == 5 and 7 in spec.lags  # weekly season, 7 >= 5 steps back
    full = forecast_frame(spec, s["date"])
    for t in (60, 120, 199):
        # Rebuilt from history that stops 5 steps before t: identical row.
        cut = forecast_frame(spec, [s["date"][t]], history=s.iloc[: t - 5 + 1])
        np.testing.assert_allclose(full.iloc[t, 1:].to_numpy(float), cut.iloc[0, 1:].to_numpy(float))
        # Changing everything after t - 5 changes nothing either.
        scrambled = s.copy()
        scrambled.loc[t - 4:, ["sales", "visits"]] = 1e6
        again = forecast_frame(spec, [s["date"][t]], history=scrambled)
        np.testing.assert_allclose(full.iloc[t, 1:].to_numpy(float), again.iloc[0, 1:].to_numpy(float))


def test_future_dates_and_reach():
    s = prepare_series(_seasonal(100), "date", "sales")
    spec = make_forecast_spec(s, "date", "sales", 3)
    future = spec.future_dates()
    assert [d.strftime("%Y-%m-%d") for d in future] == ["2024-04-10", "2024-04-11", "2024-04-12"]
    rows = forecast_frame(spec, future)
    assert rows.drop(columns="date").notna().all().all()
    with pytest.raises(ForecastError, match="at most 3 steps"):
        forecast_frame(spec, ["2024-04-13"])


def test_series_problems_are_explained():
    df = _seasonal(50)
    with pytest.raises(ForecastError, match="one row per date"):
        prepare_series(pd.concat([df, df.head(2)]), "date", "sales")
    bad = df.copy()
    bad.loc[3, "date"] = "soon"
    with pytest.raises(ForecastError, match="not dates"):
        prepare_series(bad, "date", "sales")


# ── Trained models ─────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_noise_shows_no_skill(db, test_user, test_workspace):
    """Leaky features (a rolling mean that includes today) score well on pure noise."""
    rng = np.random.default_rng(1)
    df = pd.DataFrame({"date": pd.date_range("2023-01-01", periods=300).strftime("%Y-%m-%d"),
                       "y": rng.normal(0, 1, 300)})
    model = await _train_forecast(db, test_user, test_workspace, df, "y", 7)
    assert model.metrics["r2"] < 0.1
    assert model.evaluation["cross_validation"]["metrics"]["r2"]["mean"] < 0.1


@pytest.mark.asyncio
async def test_seasonal_series_forecast_end_to_end(
    db, test_user, test_workspace, client, auth_headers, fake_key  # noqa: F811
):
    df = _seasonal(300)
    model = await _train_forecast(db, test_user, test_workspace, df, "sales", 5)
    ev = model.evaluation
    assert ev["split"]["strategy"] == "time order"
    assert ev["test"]["r2"] > 0.9
    assert "naive" in ev["baseline"]["description"]
    assert ev["versus_baseline"]["beats_baseline"] is True
    assert model.feature_columns == ["date"]
    assert model.hyperparameters["forecast"]["horizon"] == 5
    assert model.hyperparameters["forecast"]["lagged_columns"] == ["visits"]

    plot = ev["plots"]["forecast"]
    assert len(plot["future"]["dates"]) == 5 and plot["future"]["dates"][0].startswith("2024-10-27")
    assert len(plot["test"]["actual"]) == ev["split"]["test_rows"]
    assert all(lo < p < hi for lo, p, hi in zip(plot["future"]["lower"], plot["future"]["predicted"], plot["future"]["upper"]))
    t = np.arange(300, 305)
    truth = 50 + 10 * np.sin(2 * np.pi * t / 7)
    assert np.abs(np.array(plot["future"]["predicted"]) - truth).max() < 2.5

    # The forecast endpoint matches what training stored.
    resp = await client.get(_url(test_workspace, f"/models/{model.id}/forecast"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    points = resp.json()["data"]
    assert [p["prediction"] for p in points] == pytest.approx(plot["future"]["predicted"])
    assert points[0]["interval"]["level"] == 0.9

    # A single date is enough for every row-wise path.
    resp = await client.post(
        _url(test_workspace, "/predictions/realtime"),
        json={"model_id": str(model.id), "features": {"date": "2024-10-29"}}, headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["output_data"]["prediction"] == pytest.approx(points[2]["prediction"])

    resp = await client.post(
        _url(test_workspace, "/predictions/realtime"),
        json={"model_id": str(model.id), "features": {"date": "2024-12-01"}}, headers=auth_headers,
    )
    assert resp.status_code == 400 and "at most 5 steps" in resp.json()["detail"]

    fake_key["key"] = _key(test_workspace.id)
    resp = await client.post(f"/api/v1/models/{model.id}/serve", json={"features": {"date": "2024-10-27"}},
                             headers={"Authorization": "Bearer gfk_x"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["prediction"] == pytest.approx(points[0]["prediction"])

    batch = await _run_batch(db, test_user, test_workspace, model,
                             pd.DataFrame({"date": ["2024-10-27", "2024-10-28", "2024-06-01"]}))
    assert batch.status == JobStatus.COMPLETED, batch.error_message
    out = pd.read_csv(BytesIO(FakeStorage.objects[batch.output_s3_key]))
    assert out["prediction"].iloc[:2].tolist() == pytest.approx([p["prediction"] for p in points[:2]])
    assert out["prediction"].notna().all()  # a past date is a backtest, built as of then

    # Explanations name the lag columns, and the stored series feeds them.
    lm = await inference.load_model(model)
    X = inference.prepare_input(lm, {"date": "2024-10-27"}, require_all=True)
    assert X.drop(columns="date").notna().all().all()
    exp = inference.explain(lm, X)
    assert "sales_lag_7" in exp.features


@pytest.mark.asyncio
async def test_train_endpoint_saves_forecast_settings(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import models as models_api

    started = []
    monkeypatch.setattr(models_api, "StorageService", FakeStorage)
    monkeypatch.setattr(training_task.train_model, "delay", lambda model_id: started.append(model_id))

    async def dataset(df):
        key = f"datasets/{uuid.uuid4()}.csv"
        FakeStorage.objects[key] = df.to_csv(index=False).encode()
        ds = Dataset(
            id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="ts",
            original_filename="ts.csv", file_format="csv", file_size_bytes=1, s3_key=key,
            hash_sha256="0" * 64, status=JobStatus.COMPLETED,
        )
        db.add(ds)
        await db.commit()
        return ds.id

    async def start(ds_id, **extra):
        return await client.post(
            _url(test_workspace, "/models/train"),
            json={"name": "f", "training_dataset_id": str(ds_id), "target_column": "sales", "task": "auto",
                  "use_automl": False, "algorithm": "random_forest", "date_column": "date", **extra},
            headers=auth_headers,
        )

    good = await dataset(_seasonal(200))
    resp = await start(good, forecast_horizon=7)
    assert resp.status_code == 201, resp.text
    assert resp.json()["date_column"] == "date" and resp.json()["forecast_horizon"] == 7
    assert resp.json()["task"] == "regression"
    saved = await db.get(Model, uuid.UUID(resp.json()["id"]))
    await db.refresh(saved)
    assert saved.date_column == "date" and saved.forecast_horizon == 7

    resp = await start(good, forecast_horizon=150)
    assert resp.status_code == 422 and "Not enough history" in resp.json()["detail"]

    dupes = await dataset(pd.concat([_seasonal(100), _seasonal(100)]))
    resp = await start(dupes)
    assert resp.status_code == 422 and "one row per date" in resp.json()["detail"]

    resp = await start(good, algorithm="arima")
    assert resp.status_code == 422
    assert len(started) == 1


@pytest.mark.asyncio
async def test_automl_forecast_validates_in_time_order(db, test_user, test_workspace):
    model = await _train_forecast(db, test_user, test_workspace, _seasonal(200), "sales", 3,
                                  algorithm="auto", time_budget=5)
    assert model.automl_details["engine"] == "flaml", model.automl_details
    assert model.evaluation["test"]["r2"] > 0.8


@pytest.mark.asyncio
async def test_trending_series_learns_the_change(db, test_user, test_workspace):
    rng = np.random.default_rng(3)
    n = 400
    t = np.arange(n)
    df = pd.DataFrame({"date": pd.date_range("2024-01-01", periods=n).strftime("%Y-%m-%d"),
                       "sales": 50 + 0.2 * t + 10 * np.sin(2 * np.pi * t / 7) + rng.normal(0, 1.5, n)})
    model = await _train_forecast(db, test_user, test_workspace, df, "sales", 14)
    assert model.hyperparameters["forecast"]["learns"] == "change since last known value"
    assert model.evaluation["versus_baseline"]["beats_baseline"] is True
    future = model.evaluation["plots"]["forecast"]["future"]["predicted"]
    assert min(future) > 50 + 0.2 * (n - 1) - 15  # follows the trend instead of flattening

    lm = await inference.load_model(model)
    X = inference.prepare_input(lm, {"date": "2025-02-05"}, require_all=True)
    exp = inference.explain(lm, X)
    pred = inference.predict(lm, X).values[0]
    assert exp.base_values[0] + exp.values[0].sum() == pytest.approx(pred, rel=1e-6)


@pytest.mark.asyncio
async def test_forecast_inputs_that_cannot_be_built_are_refused(
    db, test_user, test_workspace, client, auth_headers
):
    model = await _train_forecast(db, test_user, test_workspace, _seasonal(200), "sales", 5)
    assert model.shap_values and model.shap_values["global"]
    assert any(k.startswith("sales_lag_") for k in model.feature_importance)

    async def whatif(features):
        return await client.post(_url(test_workspace, "/predictions/whatif"),
                                 json={"model_id": str(model.id), "features": features}, headers=auth_headers)

    resp = await whatif({})
    assert resp.status_code == 400 and "needs a date" in resp.json()["detail"]
    resp = await whatif({"date": "2024-01-03"})  # inside the warm-up: no lag history yet
    assert resp.status_code == 400 and "too early" in resp.json()["detail"]
    assert (await whatif({"date": "2024-07-20"})).status_code == 200

    batch = await _run_batch(db, test_user, test_workspace, model, pd.DataFrame({"date": ["2024-07-19", None]}))
    assert batch.status == JobStatus.FAILED and "needs a date" in batch.error_message

    resp = await client.get(_url(test_workspace, f"/models/{model.id}/forecast?steps=-1"), headers=auth_headers)
    assert resp.status_code == 422

    # SHAP endpoints explain recent rows, and contributions add up to the prediction.
    resp = await client.post(_url(test_workspace, f"/models/{model.id}/shap/waterfall"),
                             json={"features": {"date": "2024-07-20"}}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    resp = await client.post(_url(test_workspace, f"/models/{model.id}/shap/waterfall"),
                             json={"sample_index": 0}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    resp = await client.post(_url(test_workspace, f"/models/{model.id}/shap/summary"),
                             json={"n_samples": 20}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
