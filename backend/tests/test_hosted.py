"""The hosted test deployment (Vercel + Supabase): what switches when VERCEL=1, and that nothing
switches locally. The platform itself (queues, storage, the 300 s limit) is checked on a deploy.
"""
from __future__ import annotations

import subprocess
import sys
import types
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.core.config import Settings, asyncpg_url, settings, sync_url
from app.models.dataset import Dataset, JobStatus
from app.models.invitation import Invitation
from app.models.membership import Role
from app.services import jobs, uploads
from tests.conftest import TestSessionLocal

SUPABASE = ("postgres://postgres.abcd:p%40ss@aws-0-us-east-1.pooler.supabase.com:6543/postgres"
            "?sslmode=require&supa=base-pooler.x")


@pytest.fixture
def hosted(monkeypatch):
    monkeypatch.setattr(settings, "VERCEL", True)
    return settings


# --- settings -----------------------------------------------------------------------------------

def test_supabase_urls_are_rebuilt_for_each_driver():
    assert asyncpg_url(SUPABASE) == ("postgresql+asyncpg://postgres.abcd:p%40ss@aws-0-us-east-1.pooler.supabase.com"
                                     ":6543/postgres?ssl=require")
    assert sync_url(SUPABASE) == ("postgresql://postgres.abcd:p%40ss@aws-0-us-east-1.pooler.supabase.com"
                                  ":6543/postgres?sslmode=require")


def test_hosted_settings_need_a_real_jwt_secret_and_take_the_supabase_url(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("POSTGRES_URL", SUPABASE)
    monkeypatch.delenv("JWT_SECRET", raising=False)
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        Settings(_env_file=None)
    monkeypatch.setenv("JWT_SECRET", "x" * 40)
    s = Settings(_env_file=None)
    assert s.hosted and s.DATABASE_URL.startswith("postgresql+asyncpg://") and s.job_time_limit == 270


def test_local_settings_are_unchanged(monkeypatch):
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setenv("POSTGRES_URL", SUPABASE)
    s = Settings(_env_file=None)
    assert not s.hosted and "supabase" not in s.DATABASE_URL and s.job_time_limit is None
    assert s.capped_train_budget(1800) == 1800 and s.capped_competition(2700, 10) == (2700, 10)


def test_hosted_budgets_are_lowered_not_refused(hosted):
    assert hosted.capped_train_budget(300) == hosted.HOSTED_TRAIN_BUDGET
    assert hosted.capped_train_budget(60) == 60
    assert hosted.capped_competition(600, 10) == (hosted.HOSTED_COMPETITION_BUDGET, hosted.HOSTED_COMPETITION_FOLDS)


# --- jobs ---------------------------------------------------------------------------------------

class FakeTask:
    name = "train_model"

    def __init__(self):
        self.calls = []

    def delay(self, *args, **kwargs):
        self.calls.append((args, kwargs))


@pytest.mark.asyncio
async def test_enqueue_uses_celery_locally():
    task = FakeTask()
    await jobs.enqueue(task, "abc", user_id="u")
    assert task.calls == [(("abc",), {"user_id": "u"})]


@pytest.mark.asyncio
async def test_enqueue_sends_to_the_queue_when_hosted(hosted, monkeypatch):
    sent = []

    async def send(topic, payload):
        sent.append((topic, payload))

    monkeypatch.setitem(sys.modules, "vercel", types.ModuleType("vercel"))
    monkeypatch.setitem(sys.modules, "vercel.queue", types.SimpleNamespace(send=send))
    task = FakeTask()
    mid = uuid.uuid4()
    await jobs.enqueue(task, mid, user_id=None)
    assert task.calls == []
    assert sent == [(jobs.TOPIC, {"job": "train_model", "args": [str(mid)], "kwargs": {"user_id": None}})]

    other = FakeTask()
    other.name = "run_due_schedules"
    with pytest.raises(ValueError):
        await jobs.enqueue(other)


def _fake_vercel_queue(monkeypatch):
    def subscribe(**kwargs):
        return lambda fn: fn

    module = types.SimpleNamespace(Message=dict, subscribe=subscribe)
    monkeypatch.setitem(sys.modules, "vercel", types.ModuleType("vercel"))
    monkeypatch.setitem(sys.modules, "vercel.queue", module)
    sys.modules.pop("app.vercel_worker", None)
    import app.vercel_worker as worker

    return worker


def test_worker_kills_a_job_at_the_limit(monkeypatch):
    worker = _fake_vercel_queue(monkeypatch)

    def run(*a, **k):
        raise subprocess.TimeoutExpired(a[0], k["timeout"])

    monkeypatch.setattr(worker.subprocess, "run", run)
    assert "270 seconds" in worker.run_child({"job": "train_model", "args": ["x"]}, 270, {})
    monkeypatch.setattr(worker.subprocess, "run", lambda *a, **k: types.SimpleNamespace(returncode=-11))
    assert "exit code -11" in worker.run_child({"job": "train_model", "args": ["x"]}, 270, {})
    monkeypatch.setattr(worker.subprocess, "run", lambda *a, **k: types.SimpleNamespace(returncode=0))
    assert worker.run_child({"job": "train_model", "args": ["x"]}, 270, {}) is None


@pytest.mark.asyncio
async def test_worker_marks_an_overrun_job_failed(db, test_user, test_workspace, monkeypatch):
    worker = _fake_vercel_queue(monkeypatch)
    import app.db.session as session

    monkeypatch.setattr(session, "create_async_session", lambda: TestSessionLocal)
    ds = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="Big file",
                 original_filename="a.csv", file_format="csv", file_size_bytes=1, s3_key="k",
                 hash_sha256="0" * 64, status=JobStatus.RUNNING)
    db.add(ds)
    await db.commit()
    reason = worker.TIMEOUT.format(limit=270)
    await worker._mark_failed({"job": "analyze_dataset", "args": [str(ds.id)], "kwargs": {}}, reason)
    async with TestSessionLocal() as s:
        row = await s.get(Dataset, ds.id)
        assert row.status == JobStatus.FAILED and row.profile == {"error": reason}


# --- uploads ------------------------------------------------------------------------------------

def test_upload_keys_stay_in_their_workspace():
    ws = uuid.uuid4()
    key = uploads.new_key(ws, "../My data (1).csv")
    assert key.startswith(f"uploads/{ws}/") and key.endswith("/My_data_1_.csv")
    assert uploads.check_key(ws, key) == key
    from fastapi import HTTPException

    for bad in (key.replace(str(ws), str(uuid.uuid4())), "datasets/x/y/z.csv", key + "/..",
                f"uploads/{ws}/notahex/x.csv", f"uploads/{ws}/{'a' * 32}/a b.csv"):
        with pytest.raises(HTTPException):
            uploads.check_key(ws, bad)


@pytest.mark.asyncio
async def test_signed_upload_url_is_hosted_only(client, auth_headers, test_workspace):
    r = await client.post(f"/api/v1/workspaces/{test_workspace.slug}/datasets/upload-url",
                          json={"filename": "a.csv"}, headers=auth_headers)
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_upload_by_key_reads_the_file_from_storage(hosted, client, auth_headers, test_workspace, monkeypatch):
    from app.api.v1 import datasets as datasets_api
    from app.services.storage import StorageService

    key = uploads.new_key(test_workspace.id, "churn.csv")
    stored = {key: b"a,b\n1,2\n3,4\n"}
    queued = []

    async def download(self, k):
        return stored[k]

    async def enqueue(task, *args, **kwargs):
        queued.append((task.name, args))

    monkeypatch.setattr(StorageService, "download", download)
    monkeypatch.setattr(datasets_api, "enqueue", enqueue)
    r = await client.post(f"/api/v1/workspaces/{test_workspace.slug}/datasets/upload",
                          data={"name": "Churn", "upload_key": key, "upload_filename": "churn.csv"}, headers=auth_headers)
    assert r.status_code == 201, r.text
    async with TestSessionLocal() as s:
        row = await s.get(Dataset, uuid.UUID(r.json()["id"]))
        assert (row.s3_key, row.original_filename, row.file_size_bytes) == (key, "churn.csv", 12)
    assert queued == [("analyze_dataset", (r.json()["id"],))]

    other = uploads.new_key(uuid.uuid4(), "churn.csv")
    r = await client.post(f"/api/v1/workspaces/{test_workspace.slug}/datasets/upload",
                          data={"name": "Theirs", "upload_key": other}, headers=auth_headers)
    assert r.status_code == 422


# --- platform, schedules, sign-up ---------------------------------------------------------------

@pytest.mark.asyncio
async def test_platform_tells_the_pages_what_is_on(client, monkeypatch):
    local = (await client.get("/api/v1/platform")).json()
    assert local["hosted"] is False and local["features"]["schedules"] and local["limits"]["job_seconds_max"] is None
    monkeypatch.setattr(settings, "VERCEL", True)
    hosted = (await client.get("/api/v1/platform")).json()
    assert hosted["hosted"] and not hosted["features"]["schedules"] and hosted["features"]["direct_upload"]
    assert hosted["limits"]["train_time_budget_max"] == settings.HOSTED_TRAIN_BUDGET
    assert hosted["limits"]["upload_mb_max"] == settings.SUPABASE_MAX_UPLOAD_MB


@pytest.mark.asyncio
async def test_schedules_are_refused_when_hosted(hosted, client, auth_headers, test_workspace):
    body = {"model_id": str(uuid.uuid4()), "name": "Nightly", "schedule_type": "drift", "cron_expression": "0 6 * * *"}
    r = await client.post(f"/api/v1/workspaces/{test_workspace.slug}/schedules", json=body, headers=auth_headers)
    assert r.status_code == 409 and "turned off" in r.json()["detail"]


SIGNUP = {"username": "tester1", "password": "Str0ng!pass", "display_name": "Tester"}


@pytest.mark.asyncio
async def test_hosted_sign_up_is_by_invitation(hosted, client, db, test_user, test_workspace, monkeypatch):
    monkeypatch.setattr(settings, "ALLOWED_SIGNUP_EMAILS", "friend@example.org, @lab.example")
    refused = await client.post("/api/v1/auth/register", json={**SIGNUP, "email": "stranger@example.net"})
    assert refused.status_code == 403
    listed = await client.post("/api/v1/auth/register", json={**SIGNUP, "email": "Friend@example.org"})
    assert listed.status_code == 201, listed.text
    domain = await client.post("/api/v1/auth/register", json={**SIGNUP, "username": "tester2", "email": "a@lab.example"})
    assert domain.status_code == 201, domain.text

    db.add(Invitation(id=uuid.uuid4(), workspace_id=test_workspace.id, email="Invited@Example.net", role=Role.ANALYST,
                      token=uuid.uuid4().hex, expires_at=datetime.now(timezone.utc) + timedelta(days=3),
                      invited_by=test_user.id))
    await db.commit()
    invited = await client.post("/api/v1/auth/register", json={**SIGNUP, "username": "tester3", "email": "invited@example.net"})
    assert invited.status_code == 201, invited.text

    monkeypatch.setattr(settings, "ALLOWED_SIGNUP_EMAILS", "*")
    anyone = await client.post("/api/v1/auth/register", json={**SIGNUP, "username": "tester4", "email": "stranger@example.net"})
    assert anyone.status_code == 201, anyone.text


@pytest.mark.asyncio
async def test_local_sign_up_stays_open(client):
    r = await client.post("/api/v1/auth/register", json={**SIGNUP, "email": "anyone@example.net"})
    assert r.status_code == 201, r.text
