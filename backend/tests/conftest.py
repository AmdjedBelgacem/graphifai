from __future__ import annotations

import asyncio
import uuid
from collections.abc import AsyncGenerator
from typing import Any

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine, async_sessionmaker
from sqlalchemy.pool import NullPool

from app.core.config import settings
from app.core.security import create_access_token, hash_password
from app.db.session import get_db
from app.main import app
from app.models.base import Base
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceType
from app.models.membership import Membership, Role

TEST_DATABASE_URL = settings.DATABASE_URL + "_test"

engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
TestSessionLocal = async_sessionmaker(engine, expire_on_commit=False)


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(autouse=True)
def no_outside_ai(monkeypatch):
    """Tests never call a real AI provider: without a key every LLM path uses its offline fallback.
    (Tests that exercise the AI paths set a key and script the client themselves.)"""
    monkeypatch.setattr(settings, "LLM_API_KEY", "")


@pytest_asyncio.fixture(autouse=True)
async def setup_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)


async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
    async with TestSessionLocal() as session:
        yield session


app.dependency_overrides[get_db] = override_get_db


@pytest_asyncio.fixture
async def db() -> AsyncGenerator[AsyncSession, None]:
    async with TestSessionLocal() as session:
        yield session


@pytest_asyncio.fixture
async def client() -> AsyncGenerator[AsyncClient, None]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest_asyncio.fixture
async def test_user(db: AsyncSession) -> User:
    user = User(
        id=uuid.uuid4(),
        email="test@example.com",
        username="testuser",
        display_name="Test User",
        hashed_password=hash_password("Test1234!"),
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    await db.commit()
    return user


@pytest_asyncio.fixture
async def test_workspace(db: AsyncSession, test_user: User) -> Workspace:
    ws = Workspace(
        id=uuid.uuid4(),
        name="Test Workspace",
        slug="test-workspace",
        workspace_type=WorkspaceType.PRIVATE,
        owner_id=test_user.id,
    )
    db.add(ws)
    membership = Membership(
        id=uuid.uuid4(),
        user_id=test_user.id,
        workspace_id=ws.id,
        role=Role.OWNER,
    )
    db.add(membership)
    await db.commit()
    return ws


@pytest_asyncio.fixture
async def auth_headers(test_user: User) -> dict[str, str]:
    token = create_access_token(str(test_user.id))
    return {"Authorization": f"Bearer {token}"}


@pytest_asyncio.fixture
async def workspace_id(test_workspace: Workspace) -> str:
    return str(test_workspace.id)
