from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta

import pytz
from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy import select, func, delete, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.api.deps import get_current_user, pagination_params, RBACRequire, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.membership import Membership, Role, ROLE_PERMISSIONS
from app.models.notification import Notification, NotificationType
from app.models.workspace import Workspace, WorkspaceType
from app.models.user import User
from app.models.dataset import Dataset
from app.models.model import Model
from app.models.prediction import Prediction
from app.models.invitation import Invitation
from app.models.role import Role as RoleModel
from app.services.notification_service import send_notification
from app.services.storage import StorageService
from app.schemas.user import UserResponse
from app.schemas.role import RoleResponse, RoleCreate, RoleUpdate, validate_permissions
from app.schemas.workspace import (
    InvitationResponse,
    InviteRequest,
    JoinRequest,
    MemberResponse,
    MemberUpdate,
    WorkspaceCreate,
    WorkspaceDetailResponse,
    WorkspaceResponse,
    WorkspaceUpdate,
)
from app.services.workspace import WorkspaceService

router = APIRouter()


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_workspace(
    body: WorkspaceCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> WorkspaceResponse:
    try:
        workspace = await WorkspaceService.create_workspace(db, body, user.id)
        await db.commit()
        return WorkspaceResponse(
            id=workspace.id,
            name=workspace.name,
            slug=workspace.slug,
            description=workspace.description,
            workspace_type=workspace.workspace_type,
            owner_id=workspace.owner_id,
            is_archived=workspace.is_archived,
            created_at=workspace.created_at,
            updated_at=workspace.updated_at,
        )
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e))


@router.get("")
async def list_workspaces(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    pagination: dict = Depends(pagination_params),
) -> dict:
    workspaces, total = await WorkspaceService.list_user_workspaces(
        db, user.id, pagination["offset"], pagination["limit"]
    )

    memberships = {}
    if workspaces:
        ws_ids = [w.id for w in workspaces]
        result = await db.execute(
            select(Membership).where(
                Membership.workspace_id.in_(ws_ids),
                Membership.user_id == user.id,
            )
        )
        for m in result.scalars().all():
            memberships[m.workspace_id] = m.role.value

    return {
        "data": [
            WorkspaceResponse(
                id=w.id,
                name=w.name,
                slug=w.slug,
                description=w.description,
                workspace_type=w.workspace_type,
                owner_id=w.owner_id,
                is_archived=w.is_archived,
                created_at=w.created_at,
                updated_at=w.updated_at,
                role=memberships.get(w.id),
            )
            for w in workspaces
        ],
        "meta": {"total": total, "offset": pagination["offset"], "limit": pagination["limit"]},
    }


@router.get("/{workspace_slug}")
async def get_workspace(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("view_predictions")),
) -> WorkspaceDetailResponse:
    member_count = await db.scalar(
        select(func.count()).select_from(Membership).where(Membership.workspace_id == workspace.id)
    ) or 0
    dataset_count = await db.scalar(
        select(func.count()).select_from(Dataset).where(Dataset.workspace_id == workspace.id)
    ) or 0
    model_count = await db.scalar(
        select(func.count()).select_from(Model).where(Model.workspace_id == workspace.id)
    ) or 0
    prediction_count = await db.scalar(
        select(func.count()).select_from(Prediction).where(Prediction.workspace_id == workspace.id)
    ) or 0
    data_processed_bytes = await db.scalar(
        select(func.coalesce(func.sum(Dataset.file_size_bytes), 0)).where(Dataset.workspace_id == workspace.id)
    ) or 0

    # Compute effective permissions for the requesting user
    if membership.custom_role_id and membership.custom_role:
        effective_perms = membership.custom_role.permissions or []
    else:
        effective_perms = list(ROLE_PERMISSIONS.get(membership.role, set()))

    return WorkspaceDetailResponse(
        id=workspace.id,
        name=workspace.name,
        slug=workspace.slug,
        description=workspace.description,
        workspace_type=workspace.workspace_type,
        owner_id=workspace.owner_id,
        is_archived=workspace.is_archived,
        settings=workspace.settings,
        member_count=member_count,
        dataset_count=dataset_count,
        model_count=model_count,
        prediction_count=prediction_count,
        data_processed_bytes=data_processed_bytes,
        role=membership.role.value,
        permissions=effective_perms,
        created_at=workspace.created_at,
        updated_at=workspace.updated_at,
    )


@router.patch("/{workspace_slug}")
async def update_workspace(
    workspace: Workspace = Depends(resolve_workspace),
    body: WorkspaceUpdate = Depends(),
    membership: Membership = Depends(RBACRequire("manage_workspace")),
    db: AsyncSession = Depends(get_db_session),
) -> WorkspaceResponse:
    workspace = await WorkspaceService.update_workspace(db, workspace, body)
    await db.commit()
    return WorkspaceResponse(
        id=workspace.id,
        name=workspace.name,
        slug=workspace.slug,
        description=workspace.description,
        workspace_type=workspace.workspace_type,
        owner_id=workspace.owner_id,
        is_archived=workspace.is_archived,
        created_at=workspace.created_at,
        updated_at=workspace.updated_at,
    )


@router.delete("/{workspace_slug}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_workspace(
    workspace: Workspace = Depends(resolve_workspace),
    membership: Membership = Depends(RBACRequire("manage_workspace")),
    db: AsyncSession = Depends(get_db_session),
):
    await WorkspaceService.delete_workspace(db, workspace)
    await db.commit()


async def _resolve_avatar_url(key: str | None) -> str | None:
    if not key or key.startswith("http://") or key.startswith("https://"):
        return key
    storage = StorageService()
    try:
        return await storage.get_public_url(key)
    except Exception:
        return key


# ---- Role CRUD ----


@router.get("/{workspace_slug}/roles")
async def list_roles(
    workspace: Workspace = Depends(resolve_workspace),
    membership: Membership = Depends(RBACRequire("manage_roles")),
    db: AsyncSession = Depends(get_db_session),
) -> list[RoleResponse]:
    result = await db.execute(
        select(RoleModel).where(RoleModel.workspace_id == workspace.id).order_by(RoleModel.name)
    )
    roles = result.scalars().all()

    # Count members per role
    member_counts: dict[uuid.UUID, int] = {}
    if roles:
        role_ids = [r.id for r in roles]
        count_result = await db.execute(
            select(RoleModel.id, func.count(Membership.id))
            .outerjoin(Membership, Membership.custom_role_id == RoleModel.id)
            .where(RoleModel.id.in_(role_ids))
            .group_by(RoleModel.id)
        )
        for row in count_result.all():
            member_counts[row[0]] = row[1]

    return [
        RoleResponse(
            id=r.id,
            workspace_id=r.workspace_id,
            name=r.name,
            permissions=r.permissions,
            is_system=r.is_system,
            color=r.color,
            member_count=member_counts.get(r.id, 0),
            created_at=r.created_at,
            updated_at=r.updated_at,
        )
        for r in roles
    ]


@router.post("/{workspace_slug}/roles", status_code=status.HTTP_201_CREATED)
async def create_role(
    workspace: Workspace = Depends(resolve_workspace),
    body: RoleCreate = Body(),
    membership: Membership = Depends(RBACRequire("manage_roles")),
    db: AsyncSession = Depends(get_db_session),
) -> RoleResponse:
    validate_permissions(body.permissions)
    existing = await db.scalar(
        select(RoleModel).where(
            RoleModel.workspace_id == workspace.id,
            RoleModel.name == body.name,
        )
    )
    if existing:
        raise HTTPException(status_code=409, detail="Role with this name already exists")

    role = RoleModel(
        workspace_id=workspace.id,
        name=body.name,
        permissions=body.permissions,
        is_system=False,
        color=body.color,
    )
    db.add(role)
    await db.commit()
    await db.refresh(role)
    return RoleResponse(
        id=role.id,
        workspace_id=role.workspace_id,
        name=role.name,
        permissions=role.permissions,
        is_system=role.is_system,
        color=role.color,
        member_count=0,
        created_at=role.created_at,
        updated_at=role.updated_at,
    )


@router.patch("/{workspace_slug}/roles/{role_id}")
async def update_role(
    workspace: Workspace = Depends(resolve_workspace),
    role_id: uuid.UUID = Depends(),
    body: RoleUpdate = Body(),
    membership: Membership = Depends(RBACRequire("manage_roles")),
    db: AsyncSession = Depends(get_db_session),
) -> RoleResponse:
    role = await db.scalar(
        select(RoleModel).where(RoleModel.id == role_id, RoleModel.workspace_id == workspace.id)
    )
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")

    if body.name is not None:
        existing = await db.scalar(
            select(RoleModel).where(
                RoleModel.workspace_id == workspace.id,
                RoleModel.name == body.name,
                RoleModel.id != role_id,
            )
        )
        if existing:
            raise HTTPException(status_code=409, detail="Role with this name already exists")
        role.name = body.name
    if body.permissions is not None:
        role.permissions = body.permissions
    if body.color is not None:
        role.color = body.color

    await db.commit()
    await db.refresh(role)

    member_count = await db.scalar(
        select(func.count()).select_from(Membership).where(Membership.custom_role_id == role.id)
    ) or 0

    return RoleResponse(
        id=role.id,
        workspace_id=role.workspace_id,
        name=role.name,
        permissions=role.permissions,
        is_system=role.is_system,
        color=role.color,
        member_count=member_count,
        created_at=role.created_at,
        updated_at=role.updated_at,
    )


@router.delete("/{workspace_slug}/roles/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(
    workspace: Workspace = Depends(resolve_workspace),
    role_id: uuid.UUID = Depends(),
    membership: Membership = Depends(RBACRequire("manage_roles")),
    db: AsyncSession = Depends(get_db_session),
):
    role = await db.scalar(
        select(RoleModel).where(RoleModel.id == role_id, RoleModel.workspace_id == workspace.id)
    )
    if not role:
        raise HTTPException(status_code=404, detail="Role not found")
    if role.is_system:
        raise HTTPException(status_code=403, detail="Cannot delete a system role")

    # Unlink members with this role
    await db.execute(
        update(Membership)
        .where(Membership.custom_role_id == role.id)
        .values(custom_role_id=None)
    )
    await db.delete(role)
    await db.commit()


# ---- Members ----


@router.get("/{workspace_slug}/members")
async def list_members(
    workspace: Workspace = Depends(resolve_workspace),
    membership: Membership = Depends(RBACRequire("view_predictions")),
    db: AsyncSession = Depends(get_db_session),
) -> list[MemberResponse]:
    result = await db.execute(
        select(Membership)
        .options(selectinload(Membership.user), selectinload(Membership.custom_role))
        .where(Membership.workspace_id == workspace.id)
        .order_by(Membership.joined_at)
    )
    members = result.scalars().all()
    return [
        MemberResponse(
            id=m.id,
            user_id=m.user_id,
            workspace_id=m.workspace_id,
            role=m.role,
            custom_role_id=m.custom_role_id,
            custom_role_name=m.custom_role.name if m.custom_role else None,
            joined_at=m.joined_at,
            invited_by=m.invited_by,
            user=UserResponse(
                id=m.user.id,
                email=m.user.email,
                username=m.user.username,
                display_name=m.user.display_name,
                avatar_url=await _resolve_avatar_url(m.user.avatar_url),
                bio=m.user.bio,
                preferences=m.user.preferences or {},
                is_active=m.user.is_active,
                is_verified=m.user.is_verified,
                last_login=m.user.last_login,
                created_at=m.user.created_at,
                updated_at=m.user.updated_at,
            ) if m.user else None,
        )
        for m in members
    ]


@router.get("/{workspace_slug}/invitations")
async def list_invitations(
    workspace: Workspace = Depends(resolve_workspace),
    membership: Membership = Depends(RBACRequire("view_predictions")),
    db: AsyncSession = Depends(get_db_session),
) -> list[InvitationResponse]:
    result = await db.execute(
        select(Invitation)
        .where(
            Invitation.workspace_id == workspace.id,
            Invitation.accepted_at.is_(None),
        )
        .order_by(Invitation.created_at.desc())
    )
    invitations = result.scalars().all()
    return [
        InvitationResponse(
            id=inv.id,
            workspace_id=inv.workspace_id,
            email=inv.email,
            role=inv.role,
            expires_at=inv.expires_at,
            accepted_at=inv.accepted_at,
            is_expired=inv.is_expired,
            created_at=inv.created_at,
            updated_at=inv.updated_at,
        )
        for inv in invitations
    ]


@router.post("/{workspace_slug}/invite")
async def invite_member(
    workspace: Workspace = Depends(resolve_workspace),
    body: InviteRequest = Depends(),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("manage_members")),
) -> InvitationResponse:
    token = secrets.token_urlsafe(48)
    invitation = Invitation(
        workspace_id=workspace.id,
        email=body.email,
        role=body.role,
        token=token,
        expires_at=datetime.now(pytz.UTC) + timedelta(days=7),
        invited_by=membership.user_id,
    )
    db.add(invitation)
    await db.commit()
    await db.refresh(invitation)
    return InvitationResponse(
        id=invitation.id,
        workspace_id=invitation.workspace_id,
        email=invitation.email,
        role=invitation.role,
        expires_at=invitation.expires_at,
        accepted_at=invitation.accepted_at,
        created_at=invitation.created_at,
        updated_at=invitation.updated_at,
    )


@router.patch("/{workspace_slug}/members/{user_id}")
async def update_member_role(
    workspace: Workspace = Depends(resolve_workspace),
    user_id: uuid.UUID = Depends(),
    body: MemberUpdate = Body(),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("manage_members")),
) -> MemberResponse:
    result = await db.execute(
        select(Membership)
        .options(selectinload(Membership.custom_role))
        .where(
            Membership.user_id == user_id,
            Membership.workspace_id == workspace.id,
        )
    )
    member = result.scalar_one_or_none()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    if body.custom_role_id is not None:
        custom_role = await db.get(RoleModel, body.custom_role_id)
        if not custom_role or custom_role.workspace_id != workspace.id:
            raise HTTPException(status_code=404, detail="Role not found in workspace")
        member.custom_role_id = custom_role.id
    elif body.role is not None:
        member.role = body.role
        role = await db.scalar(
            select(RoleModel).where(
                RoleModel.workspace_id == workspace.id,
                RoleModel.name == body.role.value,
                RoleModel.is_system == True,
            )
        )
        if role:
            member.custom_role_id = role.id

    await db.commit()
    await db.refresh(member)
    return MemberResponse(
        id=member.id,
        user_id=member.user_id,
        workspace_id=member.workspace_id,
        role=member.role,
        custom_role_id=member.custom_role_id,
        custom_role_name=member.custom_role.name if member.custom_role else None,
        joined_at=member.joined_at,
        invited_by=member.invited_by,
    )


@router.delete("/{workspace_slug}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(
    workspace: Workspace = Depends(resolve_workspace),
    user_id: uuid.UUID = Depends(),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("manage_members")),
):
    await db.execute(
        delete(Membership).where(
            Membership.user_id == user_id,
            Membership.workspace_id == workspace.id,
        )
    )
    await db.commit()


@router.post("/{workspace_slug}/join")
async def join_workspace(
    workspace: Workspace = Depends(resolve_workspace),
    body: JoinRequest | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    if workspace.workspace_type == WorkspaceType.PUBLIC:
        await WorkspaceService.add_member(db, workspace.id, user.id)
        await send_notification(
            db,
            workspace_id=workspace.id,
            user_id=user.id,
            type=NotificationType.MEMBER_JOINED,
            title=f"Welcome to {workspace.name}",
            body=f"You have joined the workspace {workspace.name}.",
            data={"workspace_id": str(workspace.id)},
        )
        await db.commit()
        return {"message": "Joined workspace successfully"}
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Private workspace. You need an invitation.",
        )
