import uuid
from datetime import datetime, timezone

import pytz
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.membership import Membership, Role as RoleEnum, ALL_PERMISSIONS
from app.models.workspace import Workspace
from app.models.role import Role
from app.schemas.workspace import WorkspaceCreate, WorkspaceUpdate


BUILTIN_ROLES_DATA: list[dict] = [
    {
        "name": "owner",
        "permissions": [
            "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
            "view_models", "train_models", "deploy_models", "delete_models",
            "view_predictions", "run_predictions", "export_predictions",
            "view_members", "manage_members", "manage_roles",
            "manage_workspace", "manage_billing", "delete_workspace",
        ],
        "color": "#f59e0b",
    },
    {
        "name": "admin",
        "permissions": [
            "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
            "view_models", "train_models", "deploy_models", "delete_models",
            "view_predictions", "run_predictions", "export_predictions",
            "view_members", "manage_members", "manage_roles",
        ],
        "color": "#8b5cf6",
    },
    {
        "name": "modeler",
        "permissions": [
            "view_data", "upload_data", "export_data", "run_analysis",
            "view_models", "train_models", "deploy_models",
            "view_predictions", "run_predictions", "export_predictions",
            "view_members",
        ],
        "color": "#0ea5e9",
    },
    {
        "name": "analyst",
        "permissions": [
            "view_data", "upload_data", "export_data", "run_analysis",
            "view_models",
            "view_predictions", "run_predictions", "export_predictions",
            "view_members",
        ],
        "color": "#14b8a6",
    },
    {
        "name": "viewer",
        "permissions": [
            "view_data", "view_models", "view_predictions", "view_members",
        ],
        "color": "#6b7280",
    },
]


class WorkspaceService:
    @staticmethod
    async def create_workspace(
        db: AsyncSession,
        data: WorkspaceCreate,
        owner_id: uuid.UUID,
    ) -> Workspace:
        slug = data.slug
        existing = await db.scalar(
            select(Workspace).where(Workspace.slug == slug)
        )
        if existing:
            raise ValueError(f"Slug '{slug}' is already taken")

        workspace = Workspace(
            name=data.name,
            slug=slug,
            description=data.description,
            workspace_type=data.workspace_type,
            owner_id=owner_id,
        )
        db.add(workspace)
        await db.flush()

        # Seed built-in roles
        role_map: dict[str, Role] = {}
        for rd in BUILTIN_ROLES_DATA:
            role = Role(
                workspace_id=workspace.id,
                name=rd["name"],
                permissions=rd["permissions"],
                is_system=True,
                color=rd["color"],
            )
            db.add(role)
            role_map[rd["name"]] = role
        await db.flush()

        owner_role = role_map["owner"]
        membership = Membership(
            user_id=owner_id,
            workspace_id=workspace.id,
            role=RoleEnum.OWNER,
            custom_role_id=owner_role.id,
        )
        db.add(membership)
        await db.flush()
        return workspace

    @staticmethod
    async def get_workspace(db: AsyncSession, workspace_id: uuid.UUID) -> Workspace | None:
        return await db.get(Workspace, workspace_id)

    @staticmethod
    async def update_workspace(
        db: AsyncSession, workspace: Workspace, data: WorkspaceUpdate
    ) -> Workspace:
        update_data = data.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(workspace, field, value)
        await db.flush()
        return workspace

    @staticmethod
    async def delete_workspace(db: AsyncSession, workspace: Workspace) -> None:
        workspace.is_archived = True
        workspace.archived_at = datetime.now(pytz.UTC)
        await db.flush()

    @staticmethod
    async def list_user_workspaces(
        db: AsyncSession, user_id: uuid.UUID, offset: int = 0, limit: int = 100
    ) -> tuple[list[Workspace], int]:
        count_q = (
            select(func.count())
            .select_from(Membership)
            .where(Membership.user_id == user_id)
        )
        total = await db.scalar(count_q) or 0

        q = (
            select(Workspace)
            .join(Membership, Membership.workspace_id == Workspace.id)
            .where(Membership.user_id == user_id)
            .where(Workspace.is_archived == False)
            .offset(offset)
            .limit(limit)
            .order_by(Workspace.updated_at.desc())
        )
        result = await db.execute(q)
        workspaces = result.scalars().all()
        return list(workspaces), total

    @staticmethod
    async def add_member(
        db: AsyncSession,
        workspace_id: uuid.UUID,
        user_id: uuid.UUID,
        role: str = "viewer",
        invited_by: uuid.UUID | None = None,
    ) -> Membership:
        existing = await db.scalar(
            select(Membership).where(
                Membership.user_id == user_id,
                Membership.workspace_id == workspace_id,
            )
        )
        if existing:
            raise ValueError("User is already a member")

        # Find the matching built-in role for the custom_role_id
        role_obj = await db.scalar(
            select(Role).where(
                Role.workspace_id == workspace_id,
                Role.name == role,
                Role.is_system == True,
            )
        )

        membership = Membership(
            user_id=user_id,
            workspace_id=workspace_id,
            role=role,
            custom_role_id=role_obj.id if role_obj else None,
            invited_by=invited_by,
        )
        db.add(membership)
        await db.flush()
        return membership
