"""The watchdog fails runs whose Celery worker is gone (app/tasks/watchdog.py)."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, update

from app.models.competition import Competition
from app.models.dataset import Dataset, JobStatus
from app.models.model import Model, ModelTask
from app.models.notification import Notification
from app.models.prediction import PredictionBatch
from app.tasks import watchdog as W
from tests.conftest import TestSessionLocal

NOW = datetime(2026, 12, 8, 12, 0, tzinfo=timezone.utc)


def run(id_: str, minutes_quiet: float, kind: str = "model") -> W.Running:
    return W.Running(kind, id_, NOW - timedelta(minutes=minutes_quiet))


class FakeInspector:
    def __init__(self, active=None, reserved=None, scheduled=None, silent=False):
        self._a, self._r, self._s, self.silent = active or [], reserved or [], scheduled or [], silent

    def active(self):
        return None if self.silent else {"w1@host": self._a}

    def reserved(self):
        return {"w1@host": self._r}

    def scheduled(self):
        return {"w1@host": self._s}


class MemorySuspects:
    def __init__(self):
        self.ids: set[str] = set()

    def load(self):
        return set(self.ids)

    def save(self, ids):
        self.ids = set(ids)


# --- decide -------------------------------------------------------------------------------------

def test_a_held_run_is_kept_however_long_it_trains():
    lost, missing = W.decide([run("a", 50)], "['a']", {"a"}, NOW)
    assert lost == [] and missing == set()


def test_a_missing_run_is_failed_only_on_the_second_check():
    lost, missing = W.decide([run("a", 5)], "", set(), NOW)
    assert lost == [] and missing == {"a"}
    lost, missing = W.decide([run("a", 6)], "", missing, NOW)
    assert [r.id for r in lost] == ["a"] and missing == set()


def test_a_run_that_just_wrote_is_given_time():
    lost, missing = W.decide([run("a", 1)], "", {"a"}, NOW)  # quiet < GRACE: no verdict
    assert lost == [] and missing == set()


def test_past_the_hard_limit_it_is_failed_even_if_a_worker_claims_it():
    lost, _ = W.decide([run("a", W.HARD_LIMIT / 60 + 1)], "['a']", set(), NOW)
    assert [r.id for r in lost] == ["a"]


def test_no_worker_answering_only_the_hard_limit_applies():
    lost, missing = W.decide([run("a", 30), run("b", W.HARD_LIMIT / 60 + 1)], None, {"a"}, NOW)
    assert [r.id for r in lost] == ["b"] and missing == set()


def test_held_ids_reads_active_reserved_and_waiting_retries():
    held = W.held_ids(FakeInspector(
        active=[{"id": "t1", "args": ["m1"], "kwargs": {}}],
        reserved=[{"id": "t2", "args": [], "kwargs": {"batch_id": "b1"}}],
        scheduled=[{"eta": "…", "request": {"id": "t3", "args": ["c1"], "kwargs": {}}}],
    ))
    assert all(i in held for i in ("m1", "b1", "c1")) and "zz" not in held
    assert W.held_ids(FakeInspector(silent=True)) is None


# --- sweep against the database -----------------------------------------------------------------

@pytest.mark.asyncio
async def test_sweep_fails_lost_runs_and_keeps_the_rest(db, test_user, test_workspace):
    ws, user = test_workspace, test_user
    ds = Dataset(id=uuid.uuid4(), workspace_id=ws.id, uploader_id=user.id, name="Lost analysis",
                 original_filename="a.csv", file_format="csv", file_size_bytes=1, s3_key="k",
                 hash_sha256="0" * 64, status=JobStatus.RUNNING)
    db.add(ds)
    await db.flush()

    def model(name, status):
        return Model(id=uuid.uuid4(), workspace_id=ws.id, creator_id=user.id, training_dataset_id=ds.id, name=name,
                     task=ModelTask.CLASSIFICATION, target_column="y", algorithm="logistic_regression",
                     framework="sklearn", status=W._running_value(Model).__class__(status))

    lost_model, live_model, done_model = model("Lost", "running"), model("Live", "running"), model("Done", "completed")
    db.add_all([lost_model, live_model, done_model])
    await db.flush()
    batch = PredictionBatch(id=uuid.uuid4(), workspace_id=ws.id, model_id=done_model.id, creator_id=user.id,
                            name="Lost batch", input_s3_key="k", status=W._running_value(PredictionBatch))
    comp = Competition(id=uuid.uuid4(), workspace_id=ws.id, creator_id=user.id, name="Lost competition",
                       status="running", progress=40, message="Tuning")
    db.add_all([batch, comp])
    await db.commit()
    ids = {"lost": lost_model.id, "live": live_model.id, "done": done_model.id, "ds": ds.id, "batch": batch.id, "comp": comp.id}
    quiet = datetime.now(timezone.utc) - timedelta(minutes=10)
    for table, keys in ((Model, ["lost", "live", "done"]), (Dataset, ["ds"]), (PredictionBatch, ["batch"]), (Competition, ["comp"])):
        await db.execute(update(table).where(table.id.in_([ids[k] for k in keys])).values(updated_at=quiet))
    await db.commit()

    inspector = FakeInspector(active=[{"id": "t", "args": [str(ids["live"])], "kwargs": {}}])
    suspects = MemorySuspects()
    first = await W.sweep(session_factory=TestSessionLocal, inspector=inspector, suspects=suspects)
    assert first == [] and suspects.ids == {str(ids[k]) for k in ("lost", "ds", "batch", "comp")}

    second = await W.sweep(session_factory=TestSessionLocal, inspector=inspector, suspects=suspects)
    assert {f["kind"] for f in second} == {"model", "dataset", "batch", "competition"}
    assert suspects.ids == set()

    async with TestSessionLocal() as s:
        assert (await s.get(Model, ids["lost"])).status == "failed"
        assert (await s.get(Model, ids["live"])).status == "running"
        assert (await s.get(Model, ids["done"])).status == "completed"
        assert (await s.get(Dataset, ids["ds"])).profile == {"error": W.MESSAGE}
        assert (await s.get(PredictionBatch, ids["batch"])).error_message == W.MESSAGE
        c = await s.get(Competition, ids["comp"])
        assert (c.status, c.message, c.error_message) == ("failed", "Failed", W.MESSAGE) and c.finished_at is not None
        titles = sorted(n.title for n in (await s.execute(select(Notification))).scalars().all())
    assert titles == ["Analysis failed: Lost analysis", "Batch prediction failed: Lost batch",
                      "Competition run failed: Lost competition", "Training failed: Lost"]

    # Nothing left to fail: a third check changes nothing.
    assert await W.sweep(session_factory=TestSessionLocal, inspector=inspector, suspects=suspects) == []


@pytest.mark.asyncio
async def test_a_run_that_finishes_between_checks_is_not_overwritten(db, test_user, test_workspace):
    ds = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="d",
                 original_filename="a.csv", file_format="csv", file_size_bytes=1, s3_key="k",
                 hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(ds)
    await db.commit()
    ds_id = ds.id
    async with TestSessionLocal() as s:
        assert await W._fail(s, W.Running("dataset", str(ds_id), NOW), NOW) is False
        await s.commit()
    async with TestSessionLocal() as s:
        assert (await s.get(Dataset, ds_id)).status == JobStatus.COMPLETED
