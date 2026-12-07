from __future__ import annotations

import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_create_workspace(client: AsyncClient, auth_headers: dict):
    resp = await client.post(
        "/api/v1/workspaces",
        json={
            "name": "My Workspace",
            "slug": "my-workspace",
            "workspace_type": "private",
        },
        headers=auth_headers,
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["name"] == "My Workspace"
    assert data["slug"] == "my-workspace"


@pytest.mark.asyncio
async def test_list_workspaces(client: AsyncClient, auth_headers: dict, test_user):
    # Create one workspace first
    await client.post(
        "/api/v1/workspaces",
        json={"name": "WS1", "slug": "ws1", "workspace_type": "private"},
        headers=auth_headers,
    )

    resp = await client.get("/api/v1/workspaces", headers=auth_headers)
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["data"]) >= 1


@pytest.mark.asyncio
async def test_create_workspace_duplicate_slug(
    client: AsyncClient,
    auth_headers: dict,
):
    await client.post(
        "/api/v1/workspaces",
        json={"name": "WS1", "slug": "dup-slug", "workspace_type": "private"},
        headers=auth_headers,
    )
    resp = await client.post(
        "/api/v1/workspaces",
        json={"name": "WS2", "slug": "dup-slug", "workspace_type": "private"},
        headers=auth_headers,
    )
    assert resp.status_code == 409
