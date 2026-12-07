from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.db.session import get_db as get_db_session
from app.models.audit import AuditLog
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.user import UserResponse

router = APIRouter()


async def require_superuser(
    user: User = Depends(get_current_user),
) -> User:
    if not user.is_superuser:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    return user


@router.get("/users")
async def list_users(
    db: AsyncSession = Depends(get_db_session),
    admin: User = Depends(require_superuser),
) -> list[UserResponse]:
    result = await db.execute(select(User).order_by(User.created_at.desc()))
    users = result.scalars().all()
    return [
        UserResponse(
            id=u.id, email=u.email, display_name=u.display_name,
            avatar_url=u.avatar_url, bio=u.bio, is_active=u.is_active,
            is_verified=u.is_verified, last_login=u.last_login,
            created_at=u.created_at, updated_at=u.updated_at,
        )
        for u in users
    ]


@router.get("/workspaces")
async def list_all_workspaces(
    db: AsyncSession = Depends(get_db_session),
    admin: User = Depends(require_superuser),
) -> list[dict]:
    result = await db.execute(select(Workspace).order_by(Workspace.created_at.desc()))
    workspaces = result.scalars().all()
    return [
        {
            "id": str(w.id),
            "name": w.name,
            "slug": w.slug,
            "type": w.workspace_type.value,
            "owner_id": str(w.owner_id),
            "is_archived": w.is_archived,
            "created_at": w.created_at.isoformat(),
            "updated_at": w.updated_at.isoformat(),
        }
        for w in workspaces
    ]


@router.get("/audit-logs")
async def get_audit_logs(
    db: AsyncSession = Depends(get_db_session),
    admin: User = Depends(require_superuser),
    limit: int = 100,
    offset: int = 0,
) -> dict:
    total = await db.scalar(select(func.count()).select_from(AuditLog)) or 0
    result = await db.execute(
        select(AuditLog)
        .order_by(AuditLog.created_at.desc())
        .offset(offset)
        .limit(limit)
    )
    logs = result.scalars().all()
    return {
        "data": [
            {
                "id": str(log.id),
                "workspace_id": str(log.workspace_id) if log.workspace_id else None,
                "user_id": str(log.user_id) if log.user_id else None,
                "action": log.action,
                "resource_type": log.resource_type,
                "resource_id": log.resource_id,
                "details": log.details,
                "ip_address": log.ip_address,
                "created_at": log.created_at.isoformat(),
            }
            for log in logs
        ],
        "meta": {"total": total, "offset": offset, "limit": limit},
    }


@router.get("/stats")
async def get_platform_stats(
    db: AsyncSession = Depends(get_db_session),
    admin: User = Depends(require_superuser),
) -> dict:
    user_count = await db.scalar(select(func.count()).select_from(User)) or 0
    workspace_count = await db.scalar(select(func.count()).select_from(Workspace)) or 0
    return {
        "total_users": user_count,
        "total_workspaces": workspace_count,
        "active_workspaces": workspace_count,
    }
