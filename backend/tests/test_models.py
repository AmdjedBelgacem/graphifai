from __future__ import annotations

import uuid

import pytest
from sqlalchemy import select

from app.models.membership import Membership, ROLE_PERMISSIONS, Role
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceType


class TestModels:
    async def test_create_user(self, db):
        user = User(
            id=uuid.uuid4(),
            email="model-test@example.com",
            username="modeltest",
            display_name="Model Test",
            hashed_password="hashed",
            is_active=True,
        )
        db.add(user)
        await db.commit()

        result = await db.execute(select(User).where(User.email == "model-test@example.com"))
        saved = result.scalar_one()
        assert saved.email == "model-test@example.com"
        assert saved.is_active is True

    async def test_create_workspace(self, db, test_user):
        ws = Workspace(
            id=uuid.uuid4(),
            name="Model WS",
            slug="model-ws",
            workspace_type=WorkspaceType.PUBLIC,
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

        result = await db.execute(select(Workspace).where(Workspace.slug == "model-ws"))
        saved = result.scalar_one()
        assert saved.name == "Model WS"
        assert saved.workspace_type == WorkspaceType.PUBLIC

    def test_role_permissions(self):
        assert "manage_members" in ROLE_PERMISSIONS[Role.ADMIN]
        assert "manage_workspace" not in ROLE_PERMISSIONS[Role.ADMIN]
        assert "manage_workspace" in ROLE_PERMISSIONS[Role.OWNER]
        assert "train_models" in ROLE_PERMISSIONS[Role.MODELER]
        assert "train_models" not in ROLE_PERMISSIONS[Role.ANALYST]
        assert "upload_data" in ROLE_PERMISSIONS[Role.ANALYST]
        assert "upload_data" not in ROLE_PERMISSIONS[Role.VIEWER]
        assert "view_predictions" in ROLE_PERMISSIONS[Role.VIEWER]
