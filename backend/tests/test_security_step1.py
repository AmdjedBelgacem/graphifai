"""Security fixes: no AI code execution, safe notebook export, locked-down serving."""
from __future__ import annotations

import ast
import json
import uuid

import pytest
from pptx import Presentation

from app.api.v1 import datasets as datasets_api
from app.api.v1 import serve as serve_api
from app.models.api_key import ApiKey
from app.models.dataset import Dataset, JobStatus
from app.models.model import Model, ModelTask
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceType
from app.services import presentation
from app.services.presentation import _slides_ai_narrative, sanitize_ai_narrative


# ── AI presentation: text only, never code ──────────────────────────────


def test_ai_code_execution_path_is_gone():
    assert not hasattr(presentation, "execute_ai_presentation_code")
    from app.services.llm import LLMService

    assert not hasattr(LLMService, "generate_presentation_code")


def test_sanitize_ai_narrative_keeps_only_capped_plain_text():
    raw = {
        "headline": "Churn\x00 is   driven by tenure\n",
        "summary": "x" * 5000,
        "key_findings": ["ok", 42, {"nested": "no"}, "", "  spaced \t out  "] + ["more"] * 20,
        "recommendations": "not a list",
        "__import__('os').system('id')": "ignored key",
    }
    out = sanitize_ai_narrative(raw)
    assert out["headline"] == "Churn is driven by tenure"
    assert len(out["summary"]) <= 600
    assert out["key_findings"][:2] == ["ok", "spaced out"]
    assert len(out["key_findings"]) == 6
    assert out["recommendations"] == []
    assert set(out) == {"headline", "summary", "key_findings", "model_insights", "recommendations"}


@pytest.mark.parametrize("raw", [None, "print('hi')", [], {"headline": "only a headline"}, {"key_findings": [1, 2]}])
def test_sanitize_ai_narrative_rejects_unusable_input(raw):
    assert sanitize_ai_narrative(raw) is None


def test_ai_narrative_slides_render_text():
    prs = Presentation()
    narrative = sanitize_ai_narrative({
        "headline": "Tenure drives churn",
        "summary": "Customers leave early.",
        "key_findings": ["Finding A"],
        "model_insights": ["Insight B"],
        "recommendations": ["Do C"],
    })
    _slides_ai_narrative(prs, narrative, 13)
    text = " ".join(
        shape.text_frame.text for slide in prs.slides for shape in slide.shapes if shape.has_text_frame
    )
    assert len(prs.slides) == 2
    for expected in ("Tenure drives churn", "Customers leave early.", "Finding A", "Insight B", "Do C"):
        assert expected in text


# ── Notebook export: user text can't become code ────────────────────────

EVIL_NAME = "x.csv');import os;print('INJECTED');df=pd.read_csv('iris"
EVIL_COLUMN = "y'); import os; os.system('id'); ('"


@pytest.mark.asyncio
async def test_notebook_cannot_be_injected_through_names(client, db, test_user, test_workspace, auth_headers):
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id,
        name=EVIL_NAME, original_filename="d.csv", file_format="csv", file_size_bytes=10,
        s3_key="k", hash_sha256="0" * 64, row_count=3, column_count=2,
        status=JobStatus.COMPLETED,
        profile={"columns": [
            {"name": "feature", "dtype": "float64", "kind": "numeric"},
            {"name": EVIL_COLUMN, "dtype": "float64", "kind": "numeric"},
        ]},
    )
    db.add(ds)
    await db.commit()

    resp = await client.get(
        f"/api/v1/workspaces/{test_workspace.slug}/datasets/{ds.id}/notebook", headers=auth_headers
    )
    assert resp.status_code == 200
    assert "\n" not in resp.headers["content-disposition"]
    nb = json.loads(resp.content)

    code = "\n".join("".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "code")
    tree = ast.parse(code)  # every code cell is still valid Python
    imported = {
        alias.name
        for node in ast.walk(tree)
        if isinstance(node, (ast.Import, ast.ImportFrom))
        for alias in node.names
    }
    assert "os" not in imported
    assert not any(
        isinstance(n, ast.Attribute) and n.attr == "system" for n in ast.walk(tree)
    )
    data_file = next(
        n for n in ast.walk(tree)
        if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", None) == "DATA_FILE"
    )
    assert data_file.value.value == f"{EVIL_NAME}.csv"
    numeric = next(
        n for n in ast.walk(tree)
        if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", None) == "NUMERIC"
    )
    assert [e.value for e in numeric.value.elts] == ["feature", EVIL_COLUMN]

    markdown = "".join("".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "markdown")
    assert "<script" not in markdown.lower()


def test_attachment_header_cannot_be_broken():
    header = datasets_api._attachment_header('evil"\r\nSet-Cookie: x=1;.ipynb')
    assert "\r" not in header and "\n" not in header
    ascii_part = header.split("filename=", 1)[1].split(";", 1)[0]
    assert ascii_part.count('"') == 2


# ── Model serving: workspace, permission, rate limit, health ────────────


@pytest.fixture
def fake_key(monkeypatch):
    """Make validate_api_key return a key we control (it uses its own DB session)."""
    holder: dict = {}

    async def _validate(raw_key: str):
        return holder.get("key")

    monkeypatch.setattr(serve_api, "validate_api_key", _validate)
    return holder


async def _model_in(db, owner: User, workspace: Workspace) -> Model:
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=workspace.id, uploader_id=owner.id, name="d",
        original_filename="d.csv", file_format="csv", file_size_bytes=1, s3_key="k",
        hash_sha256="0" * 64, status=JobStatus.COMPLETED,
    )
    model = Model(
        id=uuid.uuid4(), workspace_id=workspace.id, creator_id=owner.id,
        training_dataset_id=ds.id, name="m", task=ModelTask.REGRESSION,
        target_column="y", feature_columns=["a"], algorithm="random_forest",
        framework="sklearn", is_deployed=True,
    )
    db.add_all([ds, model])
    await db.commit()
    return model


def _key(workspace_id, *, model_id=None, permissions=("predict",), rate_limit=1000) -> ApiKey:
    return ApiKey(
        id=uuid.uuid4(), workspace_id=workspace_id, model_id=model_id, name="k",
        key_hash="h", key_prefix="gfk_", permissions=list(permissions), rate_limit=rate_limit,
        is_active=True,
    )


@pytest.mark.asyncio
async def test_health_requires_api_key(client, db, test_user, test_workspace):
    model = await _model_in(db, test_user, test_workspace)
    resp = await client.get(f"/api/v1/models/{model.id}/serve/health")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_key_from_another_workspace_is_rejected(client, db, test_user, test_workspace, fake_key):
    model = await _model_in(db, test_user, test_workspace)
    other_ws = Workspace(
        id=uuid.uuid4(), name="Other", slug="other", workspace_type=WorkspaceType.PRIVATE,
        owner_id=test_user.id,
    )
    db.add(other_ws)
    await db.commit()
    fake_key["key"] = _key(other_ws.id)  # unscoped key, wrong workspace

    headers = {"Authorization": "Bearer gfk_other"}
    health = await client.get(f"/api/v1/models/{model.id}/serve/health", headers=headers)
    predict = await client.post(
        f"/api/v1/models/{model.id}/serve", json={"features": {"a": 1}}, headers=headers
    )
    assert health.status_code == 404
    assert predict.status_code == 404


@pytest.mark.asyncio
async def test_key_without_predict_permission_is_rejected(client, db, test_user, test_workspace, fake_key):
    model = await _model_in(db, test_user, test_workspace)
    fake_key["key"] = _key(test_workspace.id, permissions=("read",))
    resp = await client.post(
        f"/api/v1/models/{model.id}/serve", json={"features": {"a": 1}},
        headers={"Authorization": "Bearer gfk_x"},
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_rate_limit_returns_429(client, db, test_user, test_workspace, fake_key, monkeypatch):
    model = await _model_in(db, test_user, test_workspace)
    fake_key["key"] = _key(test_workspace.id, rate_limit=5)

    async def _exhausted(api_key):
        return False, 120

    monkeypatch.setattr(serve_api, "consume_rate_limit", _exhausted)
    resp = await client.post(
        f"/api/v1/models/{model.id}/serve", json={"features": {"a": 1}},
        headers={"Authorization": "Bearer gfk_x"},
    )
    assert resp.status_code == 429
    assert resp.headers["retry-after"] == "120"


@pytest.mark.asyncio
async def test_same_workspace_key_can_read_health(client, db, test_user, test_workspace, fake_key):
    model = await _model_in(db, test_user, test_workspace)
    fake_key["key"] = _key(test_workspace.id, model_id=model.id)
    resp = await client.get(
        f"/api/v1/models/{model.id}/serve/health", headers={"Authorization": "Bearer gfk_x"}
    )
    assert resp.status_code == 200
    assert resp.json()["features"] == ["a"]


@pytest.mark.asyncio
async def test_rate_limiter_counts_per_key(monkeypatch):
    """consume_rate_limit allows up to rate_limit calls in a window, then refuses."""
    from app.services import api_key as api_key_service

    store: dict[str, int] = {}

    class _Pipe:
        def __init__(self):
            self.ops = []

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        def incr(self, key):
            self.ops.append(key)

        def expire(self, key, ttl):
            pass

        async def execute(self):
            key = self.ops[0]
            store[key] = store.get(key, 0) + 1
            return [store[key], True]

    class _Client:
        def pipeline(self, transaction=True):
            return _Pipe()

        async def aclose(self):
            pass

    import redis.asyncio as aioredis

    monkeypatch.setattr(aioredis, "from_url", lambda *a, **k: _Client())
    key = _key(uuid.uuid4(), rate_limit=3)
    results = [(await api_key_service.consume_rate_limit(key))[0] for _ in range(4)]
    assert results == [True, True, True, False]
