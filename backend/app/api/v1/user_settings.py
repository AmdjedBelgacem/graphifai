from __future__ import annotations

import uuid
from datetime import datetime

import pytz
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, decode_token
from app.db.session import get_db
from app.models.audit import AuditLog
from app.models.user import User
from app.schemas.user import LoginHistoryItem, SessionItem, UserResponse, UserUpdateRequest
from app.api.deps import get_current_user as _get_current_user

router = APIRouter()


def _parse_device_name(ua: str | None) -> str | None:
    if not ua:
        return None
    ua_lower = ua.lower()
    if "iphone" in ua_lower:
        return "iPhone"
    if "ipad" in ua_lower:
        return "iPad"
    if "macintosh" in ua_lower or "mac os" in ua_lower:
        return "macOS"
    if "android" in ua_lower:
        return "Android"
    if "linux" in ua_lower:
        return "Linux"
    if "windows" in ua_lower:
        return "Windows"
    return None


@router.get("/sessions")
async def list_sessions(
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SessionItem]:
    result = await db.execute(
        text("SELECT id, user_id, ip_address, user_agent, device_name, is_active, created_at, last_used_at FROM sessions WHERE user_id = :uid ORDER BY created_at DESC"),
        {"uid": current_user.id},
    )
    rows = result.fetchall()
    return [
        SessionItem(
            id=str(row[0]),
            ip_address=row[2],
            user_agent=row[3],
            device_name=row[4],
            is_active=row[5],
            created_at=row[6],
            last_used_at=row[7],
        )
        for row in rows
    ]


@router.delete("/sessions/{session_id}")
async def revoke_session(
    session_id: str,
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    result = await db.execute(
        text("UPDATE sessions SET is_active = false WHERE id = :sid AND user_id = :uid RETURNING id"),
        {"sid": uuid.UUID(session_id), "uid": current_user.id},
    )
    if not result.fetchone():
        raise HTTPException(status_code=404, detail="Session not found")
    await db.commit()
    return {"message": "Session revoked"}


@router.delete("/sessions")
async def revoke_other_sessions(
    current_user: User = Depends(_get_current_user),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
) -> dict:
    current_ip = request.client.host if request and request.client else None
    current_ua = request.headers.get("user-agent") if request else None
    await db.execute(
        text("UPDATE sessions SET is_active = false WHERE user_id = :uid AND is_active = true AND (ip_address != :ip OR user_agent != :ua)"),
        {"uid": current_user.id, "ip": current_ip, "ua": current_ua},
    )
    await db.commit()
    return {"message": "Other sessions revoked"}


@router.get("/login-history")
async def login_history(
    limit: int = 10,
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LoginHistoryItem]:
    result = await db.execute(
        text("SELECT id, ip_address, user_agent, created_at FROM audit_logs WHERE user_id = :uid AND action = 'login' ORDER BY created_at DESC LIMIT :lim"),
        {"uid": current_user.id, "lim": limit},
    )
    rows = result.fetchall()
    return [
        LoginHistoryItem(
            id=str(row[0]),
            ip_address=row[1],
            user_agent=row[2],
            created_at=row[3],
        )
        for row in rows
    ]


@router.get("/export")
async def export_user_data(
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    from app.services.storage import StorageService
    import json

    data = {
        "user": {
            "id": str(current_user.id),
            "email": current_user.email,
            "username": current_user.username,
            "display_name": current_user.display_name,
            "bio": current_user.bio,
            "created_at": current_user.created_at.isoformat() if current_user.created_at else None,
        },
        "workspaces": [],
        "datasets": [],
        "models": [],
    }

    result = await db.execute(
        text("SELECT m.workspace_id, m.role, w.name, w.slug FROM memberships m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = :uid"),
        {"uid": current_user.id},
    )
    for row in result.fetchall():
        data["workspaces"].append({
            "id": str(row[0]),
            "role": row[1],
            "name": row[2],
            "slug": row[3],
        })

    result = await db.execute(
        text("SELECT id, name, status, created_at FROM datasets WHERE uploader_id = :uid"),
        {"uid": current_user.id},
    )
    for row in result.fetchall():
        data["datasets"].append({
            "id": str(row[0]),
            "name": row[1],
            "status": row[2],
            "created_at": row[3].isoformat() if row[3] else None,
        })

    result = await db.execute(
        text("SELECT id, name, algorithm, status, created_at FROM models WHERE creator_id = :uid"),
        {"uid": current_user.id},
    )
    for row in result.fetchall():
        data["models"].append({
            "id": str(row[0]),
            "name": row[1],
            "algorithm": row[2],
            "status": row[3],
            "created_at": row[4].isoformat() if row[4] else None,
        })

    payload = json.dumps(data, indent=2).encode("utf-8")
    storage = StorageService()
    key = f"exports/{current_user.id}/{uuid.uuid4().hex}.json"
    await storage.upload(key, payload, content_type="application/json")

    return {"message": "Export ready", "download_url": key}


@router.delete("/account", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(
    current_user: User = Depends(_get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    user = current_user
    user.is_active = False
    user.email = f"deleted-{user.id}@graphifai.com"
    user.username = f"deleted-{user.id.hex[:8]}"
    user.display_name = "Deleted User"
    user.hashed_password = None
    await db.execute(
        text("UPDATE sessions SET is_active = false WHERE user_id = :uid AND is_active = true"),
        {"uid": user.id},
    )
    await db.commit()
