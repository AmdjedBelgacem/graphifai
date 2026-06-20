#!/usr/bin/env python3
"""Development seed script. Creates test users and workspaces."""

import asyncio
import uuid
from sqlalchemy import select
from app.core.security import hash_password
from app.db.session import async_session_factory
from app.models.user import User
from app.models.workspace import Workspace
from app.models.membership import Membership, Role


async def seed():
    async with async_session_factory() as db:
        existing = await db.execute(select(User).where(User.email == "admin@graphifai.com"))
        if existing.scalar_one_or_none():
            print("Seed data already exists, skipping.")
            return

        admin = User(
            id=uuid.uuid4(),
            email="admin@graphifai.com",
            display_name="Admin User",
            hashed_password=hash_password("Admin123!"),
            is_active=True,
            is_superuser=True,
        )
        db.add(admin)

        workspace = Workspace(
            id=uuid.uuid4(),
            name="Demo Workspace",
            slug="demo",
            description="A demo workspace for testing",
            workspace_type="public",
            owner_id=admin.id,
        )
        db.add(workspace)

        membership = Membership(
            user_id=admin.id,
            workspace_id=workspace.id,
            role=Role.OWNER,
        )
        db.add(membership)
        await db.commit()
        print("Seed data created successfully!")


if __name__ == "__main__":
    asyncio.run(seed())
