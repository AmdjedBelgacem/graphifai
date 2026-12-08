"""Scorecard rows 13-14 (docs/scorecard.md): monitoring, scheduling and deployment."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
import pytest
from sqlalchemy import select

from app.models.dataset import Dataset, JobStatus
from app.models.model import Model, ModelTask
from app.models.monitoring import MonitoringReport
from app.models.notification import Notification
from app.models.pipeline_schedule import PipelineSchedule, ScheduleType
from app.models.prediction import Prediction, PredictionBatch
from app.services import monitoring
from app.tasks import schedules as schedules_task
from app.tasks import training as training_task
from tests.conftest import TestSessionLocal
from tests.test_inference_e2e import (  # noqa: F401
    LOW, FakeStorage, _frame, _key, _train, _url, fake_key, wiring,
)

# ── The statistics ──────────────────────────────────────────────────────


def _rows(n, shift=0.0, seed=0, cities=("north", "south", "east")):
    rng = np.random.default_rng(seed)
    return pd.DataFrame({"income": rng.uniform(0, 100, n) + shift, "city": rng.choice(list(cities), n),
                         "tenure": rng.integers(1, 30, n).astype(float)})


def test_same_distribution_is_stable():
    report = monitoring.drift_report(_rows(1000), _rows(400, seed=1), ["income", "city", "tenure"])
    assert report["status"] == "ok" and report["drifted"] == []
    assert all(f["level"] == "stable" for f in report["features"])


def test_shifted_column_is_flagged_and_explained():
    report = monitoring.drift_report(_rows(1000), _rows(400, shift=40, seed=1), ["income", "city", "tenure"],
                                     importance={"income": 0.8, "city": 0.1, "tenure": 0.1})
    first = report["features"][0]
    assert first["column"] == "income" and first["level"] == "major" and first["key_feature"]
    assert first["psi"] > 0.25 and first["p_value"] < 1e-6
    assert report["status"] == "alert" and report["drifted"] == ["income"]
    assert sum(b["reference"] for b in first["bins"]) == pytest.approx(1)


def test_new_category_missing_column_and_too_few_rows():
    cur = _rows(300, seed=2, cities=("west",)).drop(columns=["tenure"])
    report = monitoring.drift_report(_rows(1000), cur, ["income", "city", "tenure"])
    by = {f["column"]: f for f in report["features"]}
    assert by["city"]["level"] == "major" and by["city"]["unseen_values"] == ["west"]
    assert by["tenure"]["level"] == "major" and "missing" in by["tenure"]["note"]
    assert by["income"]["level"] == "stable"
    assert monitoring.drift_report(_rows(1000), _rows(10), ["income"])["status"] == "insufficient"


def test_small_shift_on_many_rows_is_not_drift():
    # Significant (p tiny with 50k rows) but too small to matter: PSI stays under 0.1.
    report = monitoring.drift_report(_rows(50000), _rows(50000, shift=1.5, seed=3), ["income"])
    assert report["features"][0]["p_value"] < 0.01 and report["status"] == "ok"


def test_performance_drop_beyond_tolerance_is_an_alert():
    y = list(np.random.default_rng(0).normal(size=200))
    good = monitoring.performance_report("regression", y, [v + 0.05 for v in y], stored={"r2": 0.99},
                                         cv={"metrics": {"r2": {"std": 0.01}}})
    assert good["status"] == "ok" and not good["degraded"]
    bad = monitoring.performance_report("regression", y, list(np.zeros(200)), stored={"r2": 0.99})
    assert bad["status"] == "alert" and bad["degraded"] and bad["tolerance"] == 0.05
    labels = ["a", "b"] * 50
    clf = monitoring.performance_report("classification", labels, labels[::-1], class_labels=["a", "b"],
                                        stored={"f1_macro": 0.9})
    assert clf["status"] == "alert" and clf["current"] == pytest.approx(0)


# ── Through the API ─────────────────────────────────────────────────────


async def _dataset(db, user, workspace, df: pd.DataFrame, name="new rows") -> Dataset:
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(id=uuid.uuid4(), workspace_id=workspace.id, uploader_id=user.id, name=name,
                 original_filename=f"{name}.csv", file_format="csv", file_size_bytes=1, s3_key=key,
                 hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(ds)
    await db.commit()
    return ds


async def _log(db, model, user, df: pd.DataFrame, days_ago: float = 1):
    when = datetime.now(timezone.utc) - timedelta(days=days_ago)
    for row in df.to_dict("records"):
        db.add(Prediction(model_id=model.id, workspace_id=model.workspace_id, creator_id=user.id,
                          input_data=row, output_data={"prediction": 3.0 * row["income"]}, created_at=when))
    await db.commit()


@pytest.mark.asyncio
async def test_drift_from_logged_predictions_and_overview(client, db, test_user, test_workspace, auth_headers):
    model = await _train(db, test_user, test_workspace, _frame("spend"), "spend", ModelTask.REGRESSION,
                         "random_forest")
    await _log(db, model, test_user, _rows(80, shift=60, seed=5), days_ago=1)
    await _log(db, model, test_user, _rows(80, seed=6), days_ago=20)  # outside the 7-day window
    base = _url(test_workspace, f"/models/{model.id}")

    resp = await client.post(f"{base}/monitoring/drift", json={"days": 7}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["current_rows"] == 80 and body["status"] == "alert"
    assert body["features"][0]["column"] == "income" and body["prediction"]["level"] == "major"

    resp = await client.post(f"{base}/monitoring/drift", json={"days": 30}, headers=auth_headers)
    assert resp.json()["current_rows"] == 160

    resp = await client.get(f"{base}/monitoring?days=30", headers=auth_headers)
    assert resp.status_code == 200, resp.text
    over = resp.json()
    assert over["total_predictions"] == 160 and len(over["traffic"]) == 2
    assert over["latest_drift"]["report"]["current_rows"] == 160 and over["deployed_version"] == model.version

    resp = await client.get(f"{base}/monitoring/reports?kind=drift", headers=auth_headers)
    assert resp.json()["meta"]["total"] == 2


@pytest.mark.asyncio
async def test_performance_on_labelled_rows(client, db, test_user, test_workspace, auth_headers):
    model = await _train(db, test_user, test_workspace, _frame("churn"), "churn", ModelTask.CLASSIFICATION,
                         "logistic_regression")
    base = _url(test_workspace, f"/models/{model.id}")
    same = await _dataset(db, test_user, test_workspace, _frame("churn", seed=11))
    resp = await client.post(f"{base}/monitoring/performance", json={"dataset_id": str(same.id)}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "ok", resp.json()["summary"]

    flipped = _frame("churn", seed=12)
    flipped["churn"] = flipped["churn"].map({"yes": "no", "no": "yes"})  # the relationship changed
    changed = await _dataset(db, test_user, test_workspace, flipped)
    resp = await client.post(f"{base}/monitoring/performance", json={"dataset_id": str(changed.id)},
                             headers=auth_headers)
    body = resp.json()
    assert body["status"] == "alert" and body["degraded"] and body["change"] < -0.5

    unlabelled = await _dataset(db, test_user, test_workspace, _frame("churn").drop(columns=["churn"]))
    resp = await client.post(f"{base}/monitoring/performance", json={"dataset_id": str(unlabelled.id)},
                             headers=auth_headers)
    assert resp.status_code == 422 and "churn" in resp.json()["detail"]


@pytest.mark.asyncio
async def test_schema_example_is_a_valid_request_and_serving_is_logged(
        client, db, test_user, test_workspace, auth_headers, fake_key):
    model = await _train(db, test_user, test_workspace, _frame("tier"), "tier", ModelTask.CLASSIFICATION,
                         "random_forest")
    resp = await client.get(_url(test_workspace, f"/models/{model.id}/schema"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    schema = resp.json()
    kinds = {f["name"]: f["kind"] for f in schema["inputs"]}
    assert kinds == {"income": "number", "city": "category", "tenure": "number"}
    assert set(schema["output"]["probabilities"]) == {"bronze", "silver", "gold"}
    assert "Authorization: Bearer" in schema["curl"]

    realtime = schema["requests"]["realtime"]["body"]
    resp = await client.post(_url(test_workspace, "/predictions/realtime"), json=realtime, headers=auth_headers)
    assert resp.status_code == 200, resp.text

    fake_key["key"] = _key(test_workspace.id)
    resp = await client.post(f"/api/v1/models/{model.id}/serve", json=schema["requests"]["serve"]["body"],
                             headers={"Authorization": "Bearer gfk_x"})
    assert resp.status_code == 200, resp.text
    logged = (await db.execute(select(Prediction).where(Prediction.model_id == model.id))).scalars().all()
    assert len(logged) == 2 and {p.output_data.get("source") for p in logged} == {None, "serve"}


@pytest.mark.asyncio
async def test_rollback_deploys_the_previous_version(client, db, test_user, test_workspace, auth_headers):
    v1 = await _train(db, test_user, test_workspace, _frame("spend"), "spend", ModelTask.REGRESSION, "random_forest")
    v2 = await _train(db, test_user, test_workspace, _frame("spend", seed=3), "spend", ModelTask.REGRESSION,
                      "random_forest")
    v1.version, v1.is_deployed, v2.version, v2.is_deployed = 1, False, 2, True
    await db.commit()
    resp = await client.post(_url(test_workspace, f"/models/{v2.id}/rollback"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["deployed_version"] == 1
    await db.refresh(v1)
    await db.refresh(v2)
    assert v1.is_deployed and not v2.is_deployed
    resp = await client.post(_url(test_workspace, f"/models/{v2.id}/rollback"), headers=auth_headers)
    assert resp.status_code == 400 and "oldest" in resp.json()["detail"]


# ── Schedules ───────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_due_schedules_run_once_and_record_the_outcome(
        client, db, test_user, test_workspace, auth_headers, monkeypatch):
    model = await _train(db, test_user, test_workspace, _frame("spend"), "spend", ModelTask.REGRESSION,
                         "random_forest")
    await _log(db, model, test_user, _rows(60, shift=60, seed=7), days_ago=0.5)
    fresh = await _dataset(db, test_user, test_workspace, _frame("spend", seed=9).drop(columns=["spend"]))
    started = []
    monkeypatch.setattr(training_task.train_model, "delay", lambda model_id: started.append(model_id))
    base = _url(test_workspace, "/schedules")

    resp = await client.post(base, json={"model_id": str(model.id), "name": "p", "schedule_type": "prediction",
                                         "cron_expression": "0 6 * * *", "config": {}}, headers=auth_headers)
    assert resp.status_code == 422 and "dataset_id" in resp.json()["detail"]
    ids = {}
    for kind, config in (("drift", {"days": 3}), ("prediction", {"dataset_id": str(fresh.id)}),
                         ("training", {"auto_deploy": True})):
        resp = await client.post(base, json={"model_id": str(model.id), "name": kind, "schedule_type": kind,
                                             "cron_expression": "0 6 * * *", "config": config}, headers=auth_headers)
        assert resp.status_code == 201, resp.text
        ids[kind] = uuid.UUID(resp.json()["id"])
    broken = PipelineSchedule(workspace_id=test_workspace.id, model_id=model.id, created_by=test_user.id,
                              name="broken", schedule_type=ScheduleType.PREDICTION, cron_expression="0 6 * * *",
                              config={"dataset_id": str(uuid.uuid4())})
    db.add(broken)
    await db.commit()

    now = datetime.now(timezone.utc)
    for s in (await db.execute(select(PipelineSchedule))).scalars().all():
        s.next_run_at = now - timedelta(minutes=1)
    await db.commit()

    results = await schedules_task.run_due(now, session_factory=TestSessionLocal)
    assert len(results) == 4
    assert await schedules_task.run_due(now, session_factory=TestSessionLocal) == []  # already claimed

    by_type = {r["type"]: r for r in results if r["error"] is None}
    assert by_type["drift"]["drift_status"] == "alert"
    batch = await db.get(PredictionBatch, uuid.UUID(by_type["prediction"]["batch_id"]))
    assert batch.input_s3_key == fresh.s3_key and batch.model_id == model.id
    new = await db.get(Model, uuid.UUID(by_type["training"]["model_id"]))
    assert started == [str(new.id)] and new.version == model.version + 1
    assert new.hyperparameters["auto_deploy"] is True and new.parent_model_id == model.id

    user_id = test_user.id  # read before expire_all (a lazy refresh would need IO)
    db.expire_all()
    for s in (await db.execute(select(PipelineSchedule))).scalars().all():
        assert s.last_run_at is not None and s.next_run_at > now
        assert (s.error_message is not None) == (s.name == "broken")
    alerts = (await db.execute(select(Notification).where(Notification.user_id == user_id))).scalars().all()
    assert any(n.type.value == "model_alert" for n in alerts)
    reports = (await db.execute(select(MonitoringReport))).scalars().all()
    assert [r.kind for r in reports] == ["drift"] and reports[0].window_end is not None


@pytest.mark.asyncio
async def test_auto_deploy_keeps_the_better_version(db, test_user, test_workspace):
    champion = await _train(db, test_user, test_workspace, _frame("spend"), "spend", ModelTask.REGRESSION,
                            "random_forest")
    champion.version = 1
    noisy = _frame("spend", seed=4)
    noisy["spend"] = np.random.default_rng(0).normal(size=len(noisy))  # unlearnable
    challenger = await _train(db, test_user, test_workspace, noisy, "spend", ModelTask.REGRESSION,
                              "random_forest", hyperparameters={"auto_deploy": True})
    await db.refresh(champion)
    assert champion.is_deployed and not challenger.is_deployed
    assert "kept" in challenger.hyperparameters["auto_deploy_result"]

    better = await _train(db, test_user, test_workspace, _frame("spend", seed=5), "spend", ModelTask.REGRESSION,
                          "random_forest", hyperparameters={"auto_deploy": True})
    await db.refresh(champion)
    assert better.is_deployed and not champion.is_deployed


@pytest.mark.asyncio
async def test_drift_reads_columns_the_way_the_model_does(client, db, test_user, test_workspace, auth_headers):
    """'$1,234.50' prices are numbers to the model, so a 3x price rise must show; dates are not compared."""
    rng = np.random.default_rng(0)
    n = 300
    price = rng.gamma(2, 500, n)
    df = pd.DataFrame({"price": [f"${v:,.2f}" for v in price], "city": rng.choice(["a", "b"], n),
                       "when": pd.date_range("2024-01-01", periods=n, freq="D").astype(str)})
    df["spend"] = 0.01 * price + rng.normal(0, 1, n)
    model = await _train(db, test_user, test_workspace, df, "spend", ModelTask.REGRESSION, "random_forest")
    new = pd.DataFrame({"price": [f"${v:,.2f}" for v in rng.gamma(2, 1500, 80)], "city": rng.choice(["a", "b"], 80),
                        "when": pd.date_range("2026-01-01", periods=80, freq="D").astype(str)})
    await _log(db, model, test_user, new.assign(income=0.0), days_ago=1)
    resp = await client.post(_url(test_workspace, f"/models/{model.id}/monitoring/drift"), json={"days": 7},
                             headers=auth_headers)
    assert resp.status_code == 200, resp.text
    by = {f["column"]: f for f in resp.json()["features"]}
    assert by["price"]["type"] == "numeric" and by["price"]["level"] == "major"
    assert by["price"]["current"]["mean"] > 2 * by["price"]["reference"]["mean"]
    assert by["city"]["level"] == "stable"
    if "when" in by:
        assert by["when"]["type"] == "date" and by["when"]["level"] == "stable"
