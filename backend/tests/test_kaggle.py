"""Kaggle with the person's own key (app/services/kaggle.py, api/v1/kaggle.py, tasks/kaggle.py).

Kaggle itself is never called: the service functions are replaced by a fake competition. What is checked:
credentials parsing and isolation from the machine's own Kaggle settings, file picking and size limits,
zip safety, plain error messages, encryption at rest, and the routes from connect to import to submit.
"""
from __future__ import annotations

import base64
import io
import json
import uuid
import zipfile

import pytest
import requests

from app.core import secrets
from app.services import kaggle as K
from tests.test_competition import Storage, _files
from tests.test_inference_e2e import _url

TOKEN = "KGAT_" + "a1b2c3d4" * 4
KEY = "0123456789abcdef0123456789abcdef"


# ── credentials ─────────────────────────────────────────────────────────


def test_credentials_from_a_token_a_key_or_kaggle_json():
    assert K.parse_credentials(token=f"  {TOKEN} ").token == TOKEN
    c = K.parse_credentials(username="alice", key=KEY)
    assert (c.username, c.key, c.kind) == ("alice", KEY, "key")
    c = K.parse_credentials(kaggle_json=json.dumps({"username": "bob", "key": KEY}))
    assert (c.username, c.key) == ("bob", KEY)
    assert K.Credentials.from_json(c.to_json()) == c
    for bad in ({}, {"username": "alice"}, {"username": "alice", "key": "short"}, {"token": "x y"},
                {"kaggle_json": "{not json"}, {"kaggle_json": '{"user": "a"}'}, {"username": "a b", "key": KEY}):
        with pytest.raises(K.KaggleError):
            K.parse_credentials(**bad)


@pytest.mark.parametrize("text,slug", [
    ("titanic", "titanic"), ("https://www.kaggle.com/competitions/house-prices-advanced-regression-techniques/data",
                             "house-prices-advanced-regression-techniques"),
    ("kaggle.com/c/Titanic", "titanic"), ("/c/playground-series-s5e1/", "playground-series-s5e1"),
])
def test_competition_slug(text, slug):
    assert K.competition_slug(text) == slug


@pytest.mark.parametrize("text", ["", "https://example.com/titanic", "a/b/c", "../etc", "x" * 150])
def test_bad_competition_addresses_are_refused(text):
    with pytest.raises(K.KaggleError):
        K.competition_slug(text)


def _auth_header(creds: K.Credentials) -> str:
    with K.client(creds) as kc:
        http = kc.http_client()
        http._try_fill_auth()
        prepared = http._session.prepare_request(requests.Request("GET", "https://www.kaggle.com/api/v1/x"))
        return prepared.headers.get("Authorization", "")


def test_only_the_persons_own_key_is_sent(monkeypatch, tmp_path):
    """The machine's KAGGLE_* variables and ~/.kaggle/kaggle.json are never used."""
    (tmp_path / ".kaggle").mkdir()
    (tmp_path / ".kaggle" / "kaggle.json").write_text(json.dumps({"username": "server", "key": "f" * 32}))
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("KAGGLE_API_TOKEN", "KGAT_server_token_000000000000")
    monkeypatch.setenv("KAGGLE_USERNAME", "server")
    monkeypatch.setenv("KAGGLE_KEY", "f" * 32)

    assert _auth_header(K.Credentials(token=TOKEN)) == f"Bearer {TOKEN}"
    basic = _auth_header(K.Credentials(username="alice", key=KEY))
    assert basic == "Basic " + base64.b64encode(f"alice:{KEY}".encode()).decode()


# ── files ───────────────────────────────────────────────────────────────


def _f(name, mb=1):
    return {"name": name, "bytes": int(mb * 1e6)}


def test_pick_files_by_name():
    picked = K.pick_files([_f("train.csv"), _f("test.csv"), _f("sample_submission.csv"), _f("data_description.txt"),
                           _f("images.zip")])
    assert (picked["train"]["name"], picked["test"]["name"], picked["sample"]["name"]) == (
        "train.csv", "test.csv", "sample_submission.csv")
    assert picked["left_out"] == ["data_description.txt", "images.zip"]
    picked = K.pick_files([_f("train.csv.zip"), _f("test.csv.zip"), _f("sampleSubmission.csv")])
    assert picked["train"]["name"] == "train.csv.zip" and picked["sample"]["name"] == "sampleSubmission.csv"
    picked = K.pick_files([_f("train.parquet"), _f("test.parquet")])
    assert picked["sample"] is None and picked["left_out"] == []


def test_missing_or_too_big_files_are_refused():
    with pytest.raises(K.KaggleError, match="test file"):
        K.pick_files([_f("train.csv"), _f("sample_submission.csv")])
    with pytest.raises(K.KaggleError, match="too big"):
        K.pick_files([_f("train.csv", 600), _f("test.csv")])
    with pytest.raises(K.KaggleError, match="too big"):
        K.pick_files([_f("train.csv", 450), _f("test.csv", 450), _f("sample_submission.csv", 200)])


def _zip(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()


def test_zips_hold_exactly_one_table_within_the_limit(monkeypatch):
    content, name = K._unzip(_zip({"folder/train.csv": b"a,b\n1,2\n", "__MACOSX/._train.csv": b"x"}), "train.csv.zip")
    assert (content, name) == (b"a,b\n1,2\n", "train.csv")
    with pytest.raises(K.KaggleError, match="2 tables"):
        K._unzip(_zip({"a.csv": b"a\n1\n", "b.csv": b"b\n2\n"}), "data.zip")
    monkeypatch.setattr(K, "MAX_FILE_BYTES", 1000)
    with pytest.raises(K.KaggleError, match="limit"):
        K._unzip(_zip({"big.csv": b"0" * 5000}), "big.zip")  # compresses to almost nothing


def _http_error(status: int) -> requests.HTTPError:
    response = requests.Response()
    response.status_code = status
    return requests.HTTPError(response=response)


@pytest.mark.parametrize("status,words", [(401, "refused the key"), (403, "accept its rules"), (404, "no competition"),
                                          (429, "limiting"), (500, "(500)")])
def test_errors_say_what_to_do(status, words):
    assert words in str(K._plain(_http_error(status), "titanic"))


def test_connection_errors_are_plain():
    assert "didn't answer" in str(K._plain(requests.ConnectionError("boom")))


def test_secrets_round_trip_and_a_new_server_secret_asks_again(monkeypatch):
    from app.core.config import settings

    sealed = secrets.encrypt("my key")
    assert "my key" not in sealed and secrets.decrypt(sealed) == "my key"
    monkeypatch.setattr(settings, "JWT_SECRET", settings.JWT_SECRET + "-rotated")
    with pytest.raises(secrets.SecretError, match="enter it again"):
        secrets.decrypt(sealed)


# ── routes, with a fake Kaggle ──────────────────────────────────────────


class FakeKaggle:
    """One competition (the churn files of test_competition), as the kaggle service functions return it."""

    def __init__(self):
        train, test, sample, brief = _files("auc")
        self.data = {"train.csv": train.to_csv(index=False).encode(),
                     "test.csv.zip": _zip({"test.csv": test.to_csv(index=False).encode()}),
                     "sample_submission.csv": sample.to_csv(index=False).encode()}
        self.brief, self.sample = brief, sample
        self.sent: list[tuple] = []
        self.calls: list[tuple] = []
        self.kernels_only = False

    def install(self, monkeypatch):
        for name in ("verify", "fetch_competition", "download", "submit", "submissions", "limits"):
            monkeypatch.setattr(K, name, getattr(self, name))

    def verify(self, creds):
        self.calls.append(("verify", creds))
        if creds.key == "0" * 32:
            raise K.KaggleError("Kaggle refused the key. Check it (or enter a new one) in Settings → Kaggle.")

    def fetch_competition(self, creds, slug):
        self.calls.append(("fetch", creds, slug))
        return {"competition": slug, "title": "Churn Cup", "url": f"https://www.kaggle.com/competitions/{slug}",
                "metric": "AUC", "deadline": "2027-01-31T23:59:00", "max_daily_submissions": 5,
                "kernels_only": self.kernels_only, "submissions_disabled": False, "brief": self.brief,
                "files": [{"name": n, "bytes": len(c)} for n, c in self.data.items()] + [{"name": "notes.txt", "bytes": 10}]}

    def download(self, creds, slug, name):
        content = self.data[name]
        return K._unzip(content, name) if content[:2] == b"PK" else (content, name)

    def submit(self, creds, slug, content, message):
        self.sent.append((creds, slug, content, message))
        return {"ref": "123", "message": "Successfully submitted"}

    def submissions(self, creds, slug):
        return [{"ref": "123", "date": "2026-12-08T10:00:00", "description": m, "file_name": "submission.csv",
                 "status": "complete", "public_score": 0.95, "private_score": None, "error": None}
                for *_, m in self.sent]

    def limits(self, creds, slug):
        return {"allowed_now": 5 - len(self.sent), "today": len(self.sent)}


@pytest.fixture
def kaggle(monkeypatch):
    from app.api.v1 import competitions as competitions_api
    from app.api.v1 import datasets as datasets_api
    from app.tasks import analysis
    from app.tasks import competition as competition_task
    from app.tasks import kaggle as kaggle_task
    from tests.conftest import TestSessionLocal

    Storage.objects = {}
    for mod in (datasets_api, competitions_api, competition_task, kaggle_task):
        monkeypatch.setattr(mod, "StorageService", Storage, raising=False)
    monkeypatch.setattr(analysis.analyze_dataset, "delay", lambda *a, **k: None)
    monkeypatch.setattr(kaggle_task, "create_async_session", lambda: TestSessionLocal)
    fake = FakeKaggle()
    fake.install(monkeypatch)
    fake.queued = []
    monkeypatch.setattr(kaggle_task.import_kaggle_competition, "delay", lambda *a: fake.queued.append(a))
    return fake


@pytest.mark.asyncio
async def test_connect_import_and_submit_with_your_own_key(client, db, test_workspace, test_user, auth_headers, kaggle):
    from sqlalchemy import select

    from app.models.competition import Competition
    from app.models.dataset import Dataset
    from app.models.user import User
    from app.tasks import kaggle as kaggle_task

    me = "/api/v1/auth/me/kaggle"
    assert (await client.get(me, headers=auth_headers)).json()["connected"] is False
    resp = await client.post(_url(test_workspace, "/competitions/from-kaggle"), headers=auth_headers,
                             json={"competition": "churn-cup"})
    assert resp.status_code == 400 and "Settings → Kaggle" in resp.json()["detail"]

    resp = await client.put(me, headers=auth_headers, json={"username": "alice", "key": "0" * 32})
    assert resp.status_code == 422 and "refused" in resp.json()["detail"]
    resp = await client.put(me, headers=auth_headers, json={"kaggle_json": json.dumps({"username": "alice", "key": KEY})})
    assert resp.status_code == 200, resp.text
    status = resp.json()
    assert status == {"connected": True, "username": "alice", "kind": "key", "problem": None}
    stored = (await db.execute(select(User.kaggle_credentials).where(User.id == test_user.id))).scalar_one()
    assert KEY not in stored and KEY not in json.dumps((await client.get(me, headers=auth_headers)).json())

    resp = await client.post(_url(test_workspace, "/competitions/from-kaggle"), headers=auth_headers,
                             json={"competition": "https://example.com/x"})
    assert resp.status_code == 422
    resp = await client.post(_url(test_workspace, "/competitions/from-kaggle"), headers=auth_headers,
                             json={"competition": "https://www.kaggle.com/competitions/churn-cup/overview"})
    assert resp.status_code == 201, resp.text
    comp = resp.json()
    assert comp["status"] == "importing" and comp["kaggle"]["competition"] == "churn-cup"
    assert kaggle.queued == [(comp["id"], str(test_user.id))]
    url = _url(test_workspace, f"/competitions/{comp['id']}")
    assert (await client.post(url + "/run", headers=auth_headers, json={"time_budget": 60})).status_code == 409
    assert (await client.delete(url, headers=auth_headers)).status_code == 409

    await kaggle_task._import(comp["id"], str(test_user.id))
    draft = (await client.get(url, headers=auth_headers)).json()
    assert draft["status"] == "draft", draft["error_message"]
    assert draft["name"] == "Churn Cup" and draft["spec"]["metric"] == "roc_auc" and draft["spec"]["target"] == "target"
    assert draft["kaggle"]["picked"] == {"train": "train.csv", "test": "test.csv.zip", "sample": "sample_submission.csv"}
    assert draft["kaggle"]["left_out"] == ["notes.txt"] and draft["brief"] == kaggle.brief
    assert kaggle.calls[-1][1] == K.Credentials(username="alice", key=KEY)  # the importing person's key
    datasets = (await db.execute(select(Dataset).where(Dataset.workspace_id == test_workspace.id))).scalars().all()
    assert sorted(d.name for d in datasets) == ["Churn Cup · sample submission", "Churn Cup · test data",
                                                "Churn Cup · training data"]
    assert {d.original_filename for d in datasets} == {"train.csv", "test.csv", "sample_submission.csv"}

    # Not run yet: nothing can be sent.
    resp = await client.post(url + "/kaggle/submit", headers=auth_headers, json={"confirm": True})
    assert resp.status_code == 409 and "Run the competition first" in resp.json()["detail"]

    # Pretend the run finished (the run itself is covered in test_competition).
    record = await db.get(Competition, uuid.UUID(comp["id"]))
    record.status, record.submission_key = "completed", "competitions/x/submission.csv"
    record.report = {"estimate": {"mean": 0.9512}, "submission": {"valid": True}}
    Storage.objects[record.submission_key] = kaggle.sample.to_csv(index=False).encode()
    await db.commit()

    resp = await client.post(url + "/kaggle/submit", headers=auth_headers, json={"message": "first"})
    assert resp.status_code == 422 and kaggle.sent == []  # no confirm, nothing sent
    resp = await client.post(url + "/kaggle/submit", headers=auth_headers, json={"confirm": True})
    assert resp.status_code == 200, resp.text
    assert len(kaggle.sent) == 1
    creds, slug, content, message = kaggle.sent[0]
    assert slug == "churn-cup" and content == Storage.objects[record.submission_key]
    assert message == "Graphifai: Churn Cup (CV 0.95120)" and creds.username == "alice"

    state = (await client.get(url + "/kaggle", headers=auth_headers)).json()
    assert state["connected"] and state["limits"] == {"allowed_now": 4, "today": 1}
    assert state["submissions"][0]["public_score"] == 0.95 and state["can_submit"]
    done = (await client.get(url, headers=auth_headers)).json()
    assert [s["ref"] for s in done["kaggle"]["submissions"]] == ["123"]

    resp = await client.delete(me, headers=auth_headers)
    assert resp.json()["connected"] is False
    resp = await client.post(url + "/kaggle/submit", headers=auth_headers, json={"confirm": True})
    assert resp.status_code == 400 and len(kaggle.sent) == 1


@pytest.mark.asyncio
async def test_notebook_only_competitions_and_failed_imports(client, db, test_workspace, test_user, auth_headers, kaggle):
    from app.tasks import kaggle as kaggle_task

    await client.put("/api/v1/auth/me/kaggle", headers=auth_headers, json={"token": TOKEN})
    kaggle.kernels_only = True
    comp = (await client.post(_url(test_workspace, "/competitions/from-kaggle"), headers=auth_headers,
                              json={"competition": "churn-cup", "name": "Mine"})).json()
    await kaggle_task._import(comp["id"], str(test_user.id))
    url = _url(test_workspace, f"/competitions/{comp['id']}")
    draft = (await client.get(url, headers=auth_headers)).json()
    assert draft["name"] == "Mine" and draft["kaggle"]["kernels_only"] is True
    state = (await client.get(url + "/kaggle", headers=auth_headers)).json()
    assert state["can_submit"] is False

    # A file that can't be read fails the import with a plain message; the files already fetched are removed.
    kaggle.data["sample_submission.csv"] = _zip({"a.csv": b"a\n1\n", "b.csv": b"b\n2\n"})
    before = set(Storage.objects)
    comp = (await client.post(_url(test_workspace, "/competitions/from-kaggle"), headers=auth_headers,
                              json={"competition": "other-cup"})).json()
    await kaggle_task._import(comp["id"], str(test_user.id))
    failed = (await client.get(_url(test_workspace, f"/competitions/{comp['id']}"), headers=auth_headers)).json()
    assert failed["status"] == "failed" and "2 tables" in failed["error_message"]
    assert set(Storage.objects) == before


def test_a_lost_import_is_failed_by_the_watchdog():
    from datetime import datetime, timedelta, timezone

    from app.tasks import watchdog as W

    assert W.KINDS["import"][1] == "import_kaggle_competition"
    assert W._running_value(W.KINDS["import"][0], "import") == "importing"
    now = datetime.now(timezone.utc)
    run = W.Running("import", "abc", now - timedelta(minutes=5))
    lost, missing = W.decide([run], held="", suspects=set(), now=now)
    assert lost == [] and missing == {"abc"}
    lost, _ = W.decide([run], held="", suspects={"abc"}, now=now)
    assert lost == [run]

