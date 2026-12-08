"""Scorecard row 7 (docs/scorecard.md): many series in one model, inputs known ahead, a common-date
test cut-off and the seasonal-naive baseline."""
from __future__ import annotations

import uuid

import numpy as np
import pandas as pd
import pytest

from app.models.model import Model
from app.services import inference
from app.services.features import ForecastError
from app.services.forecast_panel import (
    make_panel_spec, panel_frame, prepare_panel, seasonal_naive_column, split_at_common_date, training_rows,
)
from tests.test_data_analysis_step6 import _run_notebook, _scores_match
from tests.test_forecasting_step5 import _seasonal, _train_forecast
from tests.test_inference_e2e import FakeStorage, _url, fake_key, wiring  # noqa: F401

STORES = {"north": 100.0, "south": 40.0, "east": 70.0}
PROMO_LIFT = 15.0


def _stores(n: int = 220, seed: int = 0) -> pd.DataFrame:
    """Daily sales of three stores: own level, a weekly pattern, a planned promotion and noise."""
    rng = np.random.default_rng(seed)
    frames = []
    for store, level in STORES.items():
        t = np.arange(n)
        promo = (rng.random(n) < 0.25).astype(int)
        frames.append(pd.DataFrame({
            "date": pd.date_range("2024-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
            "store": store,
            "promo": promo,
            "sales": level + 8 * np.sin(2 * np.pi * t / 7) + PROMO_LIFT * promo + rng.normal(0, 1.0, n),
        }))
    return pd.concat(frames, ignore_index=True).sample(frac=1, random_state=1).reset_index(drop=True)


def _spec(df, horizon=7, known=("promo",)):
    panel = prepare_panel(df, "date", "sales", "store", [], list(known))
    return make_panel_spec(panel, "date", "sales", horizon, "store", [], list(known))


def test_lags_stay_inside_their_own_series():
    df = _stores()
    spec = _spec(df)
    X, y = training_rows(spec)
    truth = df.assign(date=pd.to_datetime(df["date"])).set_index(["store", "date"])["sales"]
    for i in (0, len(X) // 2, len(X) - 1):
        row = X.iloc[i]
        assert y.iloc[i] == pytest.approx(truth[(row["store"], row["date"])])
        earlier = row["date"] - pd.Timedelta(days=7)
        assert row["sales_lag_7"] == pytest.approx(truth[(row["store"], earlier)])
    # The stores differ by tens; a lag borrowed from another store would show.
    assert X.groupby("store")["sales_lag_7"].mean().round(-1).to_dict() == {"east": 70.0, "north": 100.0, "south": 40.0}


def test_known_ahead_values_are_required_for_future_dates():
    spec = _spec(_stores())
    future = pd.DataFrame({"date": ["2024-08-09"], "store": ["north"]})
    with pytest.raises(ForecastError, match="'promo' is known ahead"):
        panel_frame(spec, future)
    built = panel_frame(spec, future.assign(promo=[1]))
    assert built["promo"].tolist() == [1.0] and built["sales_lag_7"].notna().all()
    inside = panel_frame(spec, pd.DataFrame({"date": ["2024-05-01"], "store": ["south"]}))
    assert inside["promo"].notna().all()  # looked up from the history
    with pytest.raises(ForecastError, match="Unknown series"):
        panel_frame(spec, pd.DataFrame({"date": ["2024-05-01"], "store": ["west"], "promo": [0]}))


def test_series_are_cut_at_one_date():
    spec = _spec(_stores())
    X, _ = training_rows(spec)
    n_train = split_at_common_date(spec, X, 0.2)
    assert X["date"].iloc[:n_train].max() < X["date"].iloc[n_train:].min()
    assert X.iloc[n_train:].groupby("store").size().nunique() == 1  # every store has the same test dates


def test_irregular_series_are_refused():
    df = _stores()
    weekly = df[df["store"] == "east"].copy()
    weekly = weekly[pd.to_datetime(weekly["date"]).dt.dayofweek == 0]
    with pytest.raises(ForecastError, match="same date spacing"):
        _spec(pd.concat([df[df["store"] != "east"], weekly]), known=())


@pytest.mark.asyncio
async def test_seasonal_naive_baseline_when_it_is_stronger(db, test_user, test_workspace):
    model = await _train_forecast(db, test_user, test_workspace, _seasonal(300), "sales", 3)
    base = model.evaluation["baseline"]
    assert base["kind"] == "seasonal_naive" and "one season (7 steps)" in base["description"]
    assert model.evaluation["versus_baseline"]["beats_baseline"] is True
    from app.services.features import make_forecast_spec, prepare_series

    spec = make_forecast_spec(prepare_series(_seasonal(300), "date", "sales"), "date", "sales", 3)
    assert seasonal_naive_column(spec) == "sales_lag_7"


@pytest.mark.asyncio
async def test_panel_with_known_ahead_end_to_end(
        db, test_user, test_workspace, client, auth_headers, tmp_path, monkeypatch):
    df = _stores()
    model = await _train_forecast(db, test_user, test_workspace, df, "sales", 7,
                                  series_column="store", known_columns=["promo"])
    assert model.feature_columns == ["date", "store", "promo"]
    fc = model.hyperparameters["forecast"]
    assert fc["series"] == 3 and fc["series_column"] == "store" and fc["known_ahead"] == ["promo"]
    ev = model.evaluation
    assert ev["test"]["r2"] > 0.95 and ev["versus_baseline"]["beats_baseline"] is True
    assert ev["plots"]["forecast"]["series"] in STORES and ev["plots"]["forecast"]["future"]["dates"] == []

    lm = await inference.load_model(model)
    rows = pd.DataFrame({"date": ["2024-08-09"] * 2, "store": ["north", "north"], "promo": [0, 1]})
    pred = inference.predict(lm, inference.prepare_input(lm, rows, require_all=True)).values
    assert pred[1] - pred[0] == pytest.approx(PROMO_LIFT, abs=4)  # the planned promotion is used
    south = inference.predict(lm, inference.prepare_input(
        lm, {"date": "2024-08-09", "store": "south", "promo": 0}, require_all=True)).values[0]
    assert pred[0] - south == pytest.approx(STORES["north"] - STORES["south"], abs=10)
    with pytest.raises(inference.InputError, match="known ahead"):
        inference.prepare_input(lm, {"date": "2024-08-09", "store": "north"}, require_all=True)
    with pytest.raises(inference.InputError, match="store"):
        inference.prepare_input(lm, {"date": "2024-08-09", "promo": 1}, require_all=True)
    with pytest.raises(inference.InputError, match="send them with each date"):
        inference.forecast(lm)

    resp = await client.post(_url(test_workspace, "/predictions/realtime"), headers=auth_headers,
                             json={"model_id": str(model.id),
                                   "features": {"date": "2024-08-09", "store": "north", "promo": 1}})
    assert resp.status_code == 200, resp.text
    assert resp.json()["output_data"]["prediction"] == pytest.approx(pred[1])

    resp = await client.get(_url(test_workspace, f"/models/{model.id}/schema"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    inputs = {f["name"]: f for f in resp.json()["inputs"]}
    assert set(inputs) == {"date", "store", "promo"} and inputs["store"]["values"] == sorted(STORES)

    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df,
                                file="ts.csv")
    _scores_match(ns, model)


@pytest.mark.asyncio
async def test_panel_without_known_columns_forecasts_every_series(db, test_user, test_workspace):
    df = _stores().drop(columns="promo")
    model = await _train_forecast(db, test_user, test_workspace, df, "sales", 5, series_column="store")
    lm = await inference.load_model(model)
    points = inference.forecast(lm)
    assert len(points) == 15 and {p["series"] for p in points} == set(STORES)
    assert all(p["interval"]["lower"] < p["prediction"] < p["interval"]["upper"] for p in points)
    by_store = {s: np.mean([p["prediction"] for p in points if p["series"] == s]) for s in STORES}
    assert by_store["north"] > by_store["east"] > by_store["south"]
    plot = model.evaluation["plots"]["forecast"]
    assert len(plot["future"]["dates"]) == 5


@pytest.mark.asyncio
async def test_train_endpoint_checks_panel_settings(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import models as models_api
    from app.models.dataset import Dataset, JobStatus
    from app.tasks import training as training_task

    monkeypatch.setattr(models_api, "StorageService", FakeStorage)
    monkeypatch.setattr(training_task.train_model, "delay", lambda model_id: None)
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = _stores().to_csv(index=False).encode()
    ds = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="s",
                 original_filename="s.csv", file_format="csv", file_size_bytes=1, s3_key=key,
                 hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(ds)
    await db.commit()

    async def start(**extra):
        return await client.post(_url(test_workspace, "/models/train"), headers=auth_headers, json={
            "name": "p", "training_dataset_id": str(ds.id), "target_column": "sales", "task": "auto",
            "use_automl": False, "algorithm": "random_forest", "date_column": "date", "forecast_horizon": 7, **extra})

    resp = await start()  # three rows per date without the series column
    assert resp.status_code == 422, resp.text
    resp = await start(series_column="store", known_columns=["store"])
    assert resp.status_code == 422 and "other columns" in resp.json()["detail"]
    resp = await start(series_column="store", known_columns=["promo"])
    assert resp.status_code == 201, resp.text
    saved = await db.get(Model, uuid.UUID(resp.json()["id"]))
    await db.refresh(saved)
    assert saved.hyperparameters["series_column"] == "store" and saved.hyperparameters["known_columns"] == ["promo"]


@pytest.mark.asyncio
async def test_a_model_that_loses_to_the_baseline_is_reported_as_losing(db, test_user, test_workspace):
    """A weekly series with a slight drift: "same day last week" is nearly the best possible forecast, and
    gradient boosting on 260 days can't learn the small remaining drift. The report must say so plainly
    (the end-to-end forecast matrix uses a clearer trend, where learning does pay)."""
    rng = np.random.default_rng(0)
    t = np.arange(260)
    df = pd.DataFrame({"date": pd.date_range("2024-01-01", periods=260, freq="D").strftime("%Y-%m-%d"),
                       "target": 100 + 0.15 * t + 8 * np.sin(2 * np.pi * t / 7) + rng.normal(0, 1, 260)})
    model = await _train_forecast(db, test_user, test_workspace, df, "target", 5, "gradient_boosting")
    ev = model.evaluation
    vs = ev["versus_baseline"]
    assert ev["baseline"]["kind"] == "seasonal_naive"
    assert vs["model"] == pytest.approx(ev["test"]["r2"]) and vs["baseline"] == pytest.approx(ev["baseline"]["metrics"]["r2"])
    assert vs["beats_baseline"] is False and vs["model"] < vs["baseline"]
