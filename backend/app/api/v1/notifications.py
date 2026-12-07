from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, pagination_params
from app.db.session import get_db as get_db_session
from app.models.notification import Notification
from app.models.user import User
from app.schemas.notification import NotificationListResponse, NotificationResponse
from app.services.notification_service import get_unread_count, mark_all_as_read, mark_as_read

router = APIRouter()


@router.get("")
async def list_notifications(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
    pagination: dict = Depends(pagination_params),
) -> NotificationListResponse:
    limit = pagination.get("limit", 50)
    offset = pagination.get("offset", 0)

    result = await db.execute(
        select(Notification)
        .where(Notification.user_id == user.id)
        .order_by(Notification.created_at.desc())
        .offset(offset)
        .limit(limit)
    )
    notifs = result.scalars().all()

    unread = await get_unread_count(db, user.id)

    return NotificationListResponse(
        data=[
            NotificationResponse(
                id=str(n.id), workspace_id=str(n.workspace_id),
                user_id=str(n.user_id), type=n.type, title=n.title,
                body=n.body, data=n.data, is_read=n.is_read,
                created_at=n.created_at, updated_at=n.updated_at,
            )
            for n in notifs
        ],
        unread_count=unread,
    )


@router.patch("/{notification_id}/read")
async def read_notification(
    notification_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    ok = await mark_as_read(db, notification_id, user.id)
    if not ok:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"ok": True}


@router.post("/read-all")
async def read_all_notifications(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    count = await mark_all_as_read(db, user.id)
    return {"ok": True, "marked_read": count}
