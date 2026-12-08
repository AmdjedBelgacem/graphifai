"""The guided tutorial's routes (app/api/v1/tutorial.py) and its sample files (app/services/tutorial_data.py)."""
from __future__ import annotations

import io
import uuid
from datetime import datetime, timedelta, timezone

import pandas as pd
import pytest
from sqlalchemy import select, update

from app.models.competition import Competition
from app.models.dataset import Dataset, JobStatus
from app.models.membership import Membership, Role
from app.models.model import Model, ModelTask
from app.models.user import User
from app.services import tutorial_data as T


class Storage:
    objects: dict[str, bytes] = {}

    from app.services.storage import StorageService as _Real

    compute_hash = staticmethod(_Real.compute_hash)

    async def upload(self, key, data, *args, **kwargs):
        self.objects[key] = bytes(data)
        return key

    def generate_key(self, workspace_id, kind, filename):
        return f"{kind}/{workspace_id}/{uuid.uuid4()}/{filename}"


@pytest.fixture
def queued(monkeypatch) -> list[str]:
    from app.api.v1 import tutorial
    from app.tasks import analysis

    Storage.objects = {}
    monkeypatch.setattr(tutorial, "StorageService", Storage)
    jobs: list[str] = []
    monkeypatch.setattr(analysis.analyze_dataset, "delay", lambda dataset_id, **kw: jobs.append(dataset_id))
    return jobs


def _url(ws, path=""):
    return f"/api/v1/workspaces/{ws.slug}/tutorial{path}"


def test_the_sample_files_are_fixed_and_shaped_like_the_tutorial_says():
    churn = pd.read_csv(io.BytesIO(T.files("churn")["churn"]))
    assert len(churn) == 2400
    assert set(churn.columns) == {"customer_id", "tenure_months", "monthly_charges", "contract", "plan", "region",
                                  "support_calls", "churned"}
    assert set(churn["churned"]) == {"yes", "no"}
    assert 0.03 < churn["monthly_charges"].isna().mean() < 0.07
    assert churn["customer_id"].is_unique
    assert T.files("churn") == T.files("churn")  # seeded: the same file every time

    rows = pd.read_csv(io.BytesIO(T.files("new_rows")["new_rows"]))
    assert len(rows) == 300 and "churned" not in rows.columns
    assert not set(rows["customer_id"]) & set(churn["customer_id"])

    contest = {k: pd.read_csv(io.BytesIO(v)) for k, v in T.files("competition").items()}
    train, test, sample = contest["competition_train"], contest["competition_test"], contest["competition_sample"]
    assert (len(train), len(test), len(sample)) == (2000, 1000, 1000)
    assert "churned" in train.columns and "churned" not in test.columns
    assert list(sample.columns) == ["customer_id", "churned"] and list(sample["customer_id"]) == list(test["customer_id"])
    assert "AUC" in T.COMPETITION_BRIEF or "ROC" in T.COMPETITION_BRIEF


@pytest.mark.asyncio
async def test_adding_the_sample_uploads_once_and_queues_the_analysis(client, db, test_workspace, auth_headers, queued):
    resp = await client.post(_url(test_workspace, "/sample"), headers=auth_headers, json={"kind": "churn"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    dataset_id = body["datasets"]["churn"]["id"]
    assert body["created"] == [dataset_id] and queued == [dataset_id]
    assert body["datasets"]["churn"]["name"] == T.NAMES["churn"] and body["brief"] is None

    dataset = await db.get(Dataset, uuid.UUID(dataset_id))
    assert dataset.status == JobStatus.PENDING and dataset.is_training and dataset.original_filename == "churn.csv"
    assert Storage.objects[dataset.s3_key] == T.files("churn")["churn"]

    # Asking again (a double click, a second person) reuses it.
    again = (await client.post(_url(test_workspace, "/sample"), headers=auth_headers, json={"kind": "churn"})).json()
    assert again["created"] == [] and again["datasets"]["churn"]["id"] == dataset_id and queued == [dataset_id]
    count = (await db.execute(select(Dataset).where(Dataset.workspace_id == test_workspace.id))).scalars().all()
    assert len(count) == 1

    # A failed upload doesn't count: the next ask adds a fresh one.
    await db.execute(update(Dataset).where(Dataset.id == dataset.id).values(status=JobStatus.FAILED))
    await db.commit()
    third = (await client.post(_url(test_workspace, "/sample"), headers=auth_headers, json={"kind": "churn"})).json()
    assert len(third["created"]) == 1 and third["created"][0] != dataset_id


@pytest.mark.asyncio
async def test_the_competition_sample_is_three_files_and_the_brief(client, test_workspace, auth_headers, queued):
    resp = await client.post(_url(test_workspace, "/sample"), headers=auth_headers, json={"kind": "competition"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert set(body["datasets"]) == {"competition_train", "competition_test", "competition_sample"}
    assert len(body["created"]) == 3 and len(queued) == 3
    assert body["brief"] == T.COMPETITION_BRIEF
    assert sorted(Storage.objects[k].split(b"\n")[0] for k in Storage.objects)[0].startswith(b"customer_id")

    resp = await client.post(_url(test_workspace, "/sample"), headers=auth_headers, json={"kind": "new_rows"})
    assert resp.status_code == 422  # the file to score is a download, not a dataset


@pytest.mark.asyncio
async def test_the_file_to_score_downloads_as_csv(client, test_workspace, auth_headers):
    resp = await client.get(_url(test_workspace, "/sample-file?kind=new_rows"), headers=auth_headers)
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/csv")
    assert "tutorial_new_subscribers.csv" in resp.headers["content-disposition"]
    assert resp.content == T.files("new_rows")["new_rows"]
    assert (await client.get(_url(test_workspace, "/sample-file?kind=churn"), headers=auth_headers)).status_code == 422


@pytest.mark.asyncio
async def test_a_viewer_can_read_but_not_add_the_sample(client, db, test_user, test_workspace, auth_headers, queued):
    await db.execute(update(Membership).where(Membership.user_id == test_user.id).values(role=Role.VIEWER))
    await db.commit()
    resp = await client.post(_url(test_workspace, "/sample"), headers=auth_headers, json={"kind": "churn"})
    assert resp.status_code == 403 and queued == []
    assert (await client.get(_url(test_workspace, "/refs"), headers=auth_headers)).status_code == 200
    assert (await client.get(_url(test_workspace, "/sample-file?kind=new_rows"), headers=auth_headers)).status_code == 200


@pytest.mark.asyncio
async def test_refs_prefer_the_tutorial_items_and_only_usable_ones(client, db, test_user, test_workspace, auth_headers):
    empty = (await client.get(_url(test_workspace, "/refs"), headers=auth_headers)).json()
    assert empty == {"dataset": None, "model": None, "deployedModel": None, "batch": None, "competition": None,
                     "sample": {}}

    now = datetime.now(timezone.utc)

    def dataset(name, status, age):
        return Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name=name,
                       original_filename="x.csv", file_format="csv", file_size_bytes=1, s3_key=f"k/{name}", hash_sha256="0",
                       status=status, created_at=now - timedelta(minutes=age))

    other = dataset("Other data", JobStatus.COMPLETED, 1)  # newer than the sample
    sample = dataset(T.NAMES["churn"], JobStatus.RUNNING, 5)
    broken = dataset("Broken", JobStatus.FAILED, 0)
    db.add_all([other, sample, broken])
    await db.commit()

    refs = (await client.get(_url(test_workspace, "/refs"), headers=auth_headers)).json()
    assert refs["dataset"] == str(other.id)  # the sample isn't analysed yet: the newest usable one
    assert refs["sample"] == {"churn": {"id": str(sample.id), "name": T.NAMES["churn"], "status": "running"}}

    sample.status = JobStatus.COMPLETED
    await db.commit()

    def model(on, status, age, deployed=False):
        return Model(id=uuid.uuid4(), workspace_id=test_workspace.id, creator_id=test_user.id,
                     training_dataset_id=on.id, name=f"m{age}", task=ModelTask.CLASSIFICATION,
                     target_column="churned", algorithm="random_forest", framework="sklearn", status=status,
                     is_deployed=deployed, created_at=now - timedelta(minutes=age))

    on_other = model(other, JobStatus.COMPLETED, 1, deployed=True)
    on_sample = model(sample, JobStatus.COMPLETED, 3)
    training = model(sample, JobStatus.RUNNING, 0)
    db.add_all([on_other, on_sample, training])
    draft = Competition(id=uuid.uuid4(), workspace_id=test_workspace.id, creator_id=test_user.id, name="new",
                        status="draft", created_at=now)
    done = Competition(id=uuid.uuid4(), workspace_id=test_workspace.id, creator_id=test_user.id, name="old",
                       status="completed", created_at=now - timedelta(hours=1))
    db.add_all([draft, done])
    await db.commit()

    refs = (await client.get(_url(test_workspace, "/refs"), headers=auth_headers)).json()
    assert refs["dataset"] == str(sample.id)
    assert refs["model"] == str(on_sample.id)  # trained on the sample, and finished (not the one still training)
    assert refs["deployedModel"] == str(on_other.id)
    assert refs["competition"] == str(done.id)  # a finished one has results to read

    done.status = "running"
    await db.commit()
    refs = (await client.get(_url(test_workspace, "/refs"), headers=auth_headers)).json()
    assert refs["competition"] is None  # a draft or a running one has none
    assert refs["batch"] is None


@pytest.mark.asyncio
async def test_progress_is_merged_into_preferences(client, db, test_user, auth_headers):
    test_user.preferences = {"timezone": "Europe/Paris", "notifications": {"training_complete": False}}
    await db.commit()
    url = "/api/v1/auth/me/tutorial"

    assert (await client.get(url, headers=auth_headers)).json() == {"status": None, "completed": []}
    resp = await client.put(url, headers=auth_headers, json={"status": "in_progress", "completed": ["data", "workbench"]})
    assert resp.status_code == 200
    assert resp.json()["status"] == "in_progress" and resp.json()["completed"] == ["data", "workbench"]

    # Leaving a field out keeps it; status alone doesn't wipe the chapters.
    resp = await client.put(url, headers=auth_headers, json={"status": "skipped"})
    assert resp.json()["status"] == "skipped" and resp.json()["completed"] == ["data", "workbench"]

    await db.refresh(test_user)
    stored = (await db.execute(select(User.preferences).where(User.id == test_user.id))).scalar_one()
    assert stored["timezone"] == "Europe/Paris" and stored["notifications"] == {"training_complete": False}
    assert stored["tutorial"]["status"] == "skipped" and "updated_at" in stored["tutorial"]

    assert (await client.put(url, headers=auth_headers, json={"status": "finished"})).status_code == 422
    assert (await client.get(url)).status_code in (401, 403)
