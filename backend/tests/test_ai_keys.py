"""AI provider keys are encrypted at rest (app/core/secrets.py seal / unseal, migration 5c0e0a000006)."""
from __future__ import annotations

import importlib
import json
import types

import pytest
from sqlalchemy import select, text

from app.core import secrets
from app.models.user import User
from app.services.llm import user_llm_kwargs

KEY = "nvapi-abcdefghijklmnopqrstuvwxyz0123456789"


def test_seal_and_unseal():
    sealed = secrets.seal(KEY)
    assert sealed.startswith(secrets.SEALED_PREFIX) and KEY not in sealed
    assert secrets.seal(sealed) == sealed  # never sealed twice
    assert secrets.unseal(sealed) == KEY
    assert secrets.unseal(KEY) == KEY  # a plain value saved before encryption still works
    assert secrets.seal(None) is None and secrets.seal("") == "" and secrets.unseal(None) is None


async def _stored(db, user_id) -> tuple[str | None, list]:
    row = (await db.execute(select(User.llm_api_key, User.llm_configs).where(User.id == user_id))).one()
    return row[0], row[1] or []


@pytest.mark.asyncio
async def test_keys_are_sealed_when_saved_and_masked_from_the_plain_value(client, db, test_user, auth_headers):
    resp = await client.post("/api/v1/auth/me/llm/configs", headers=auth_headers, json={
        "name": "NVIDIA", "base_url": "https://integrate.api.nvidia.com/v1", "api_key": KEY,
        "model": "deepseek-ai/deepseek-v4-pro", "is_default": True})
    assert resp.status_code == 201, resp.text
    assert resp.json()["api_key"] == "nvap***6789"
    resp = await client.patch("/api/v1/auth/me/llm", headers=auth_headers, json={"api_key": KEY + "-single"})
    assert resp.status_code == 200 and resp.json()["api_key_set"] is True

    key, configs = await _stored(db, test_user.id)
    assert KEY not in key and KEY not in json.dumps(configs)
    assert secrets.is_sealed(key) and secrets.is_sealed(configs[0]["api_key"])
    listed = (await client.get("/api/v1/auth/me/llm/configs", headers=auth_headers)).json()
    assert listed[0]["api_key"] == "nvap***6789"

    user = await db.get(User, test_user.id)
    await db.refresh(user)
    assert user_llm_kwargs(user) == {"api_key": KEY, "base_url": "https://integrate.api.nvidia.com/v1",
                                     "model": "deepseek-ai/deepseek-v4-pro"}
    user.llm_configs = []
    assert user_llm_kwargs(user)["api_key"] == KEY + "-single"


def test_a_key_sealed_under_another_secret_falls_back_instead_of_failing(monkeypatch):
    from app.core.config import settings

    user = types.SimpleNamespace(llm_configs=[], llm_api_key=secrets.seal(KEY), llm_base_url=None, llm_model=None)
    monkeypatch.setattr(settings, "JWT_SECRET", settings.JWT_SECRET + "-rotated")
    assert user_llm_kwargs(user) == {}  # the server's key (or the mock) is used
    plain = types.SimpleNamespace(llm_configs=[{"is_default": True, "api_key": KEY, "base_url": "u", "model": "m"}],
                                  llm_api_key=None, llm_base_url=None, llm_model=None)
    assert user_llm_kwargs(plain)["api_key"] == KEY


@pytest.mark.asyncio
async def test_the_migration_seals_old_plain_keys_once_and_downgrade_opens_them(db, test_user, monkeypatch):
    migration = importlib.import_module("app.alembic.versions.5c0e0a000006_encrypt_ai_keys")
    old_configs = [{"id": "a", "name": "x", "base_url": "u", "api_key": KEY, "model": "m", "is_default": True},
                   {"id": "b", "name": "y", "base_url": "u", "api_key": secrets.seal("already"), "model": "m"}]
    await db.execute(text("UPDATE users SET llm_api_key = :k, llm_configs = CAST(:c AS JSONB) WHERE id = :id"),
                     {"k": KEY, "c": json.dumps(old_configs), "id": test_user.id})
    await db.commit()

    async def run(step):
        conn = await db.connection()

        def go(sync_conn):
            monkeypatch.setattr(migration, "op", types.SimpleNamespace(get_bind=lambda: sync_conn))
            step()

        await conn.run_sync(go)
        await db.commit()

    await run(migration.upgrade)
    key, configs = await _stored(db, test_user.id)
    assert secrets.unseal(key) == KEY and KEY not in key
    assert [secrets.unseal(c["api_key"]) for c in configs] == [KEY, "already"]
    assert configs[0]["name"] == "x" and configs[1]["id"] == "b"

    await run(migration.upgrade)  # twice: unchanged
    assert await _stored(db, test_user.id) == (key, configs)

    await run(migration.downgrade)
    key, configs = await _stored(db, test_user.id)
    assert key == KEY and [c["api_key"] for c in configs] == [KEY, "already"]
