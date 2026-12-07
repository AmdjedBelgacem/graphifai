from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import Notification, NotificationType
from app.models.user import User
from app.services.email_service import EmailService
from app.services.webhook_service import WebhookService


async def send_notification(
    db: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    user_id: uuid.UUID,
    type: NotificationType,
    title: str,
    body: str,
    data: dict | None = None,
) -> Notification:
    notif = Notification(
        workspace_id=workspace_id,
        user_id=user_id,
        type=type,
        title=title,
        body=body,
        data=data or {},
    )
    db.add(notif)
    await db.commit()
    await db.refresh(notif)

    try:
        user = await db.get(User, user_id)
        if user and user.preferences:
            prefs = user.preferences
            notifications_prefs = prefs.get("notifications", {})
            webhook_url = prefs.get("webhook_url")

            if notifications_prefs.get("email_digest", False) and user.email:
                EmailService.send_notification_email(
                    user_email=user.email,
                    notification_type=type.value,
                    title=title,
                    body=body,
                    data=data,
                )

            if webhook_url:
                await WebhookService.dispatch(
                    webhook_url=webhook_url,
                    event=f"notification.{type.value}",
                    payload={
                        "id": str(notif.id),
                        "workspace_id": str(workspace_id),
                        "user_id": str(user_id),
                        "type": type.value,
                        "title": title,
                        "body": body,
                        "data": data,
                    },
                )
    except Exception:
        pass

    return notif


async def get_unread_count(db: AsyncSession, user_id: uuid.UUID) -> int:
    result = await db.execute(
        select(Notification).where(
            Notification.user_id == user_id,
            Notification.is_read == False,  # noqa: E712
        )
    )
    return len(result.scalars().all())


async def mark_as_read(db: AsyncSession, notification_id: uuid.UUID, user_id: uuid.UUID) -> bool:
    result = await db.execute(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == user_id,
        )
    )
    notif = result.scalar_one_or_none()
    if not notif:
        return False
    notif.is_read = True
    await db.commit()
    return True


async def mark_all_as_read(db: AsyncSession, user_id: uuid.UUID) -> int:
    result = await db.execute(
        select(Notification).where(
            Notification.user_id == user_id,
            Notification.is_read == False,  # noqa: E712
        )
    )
    notifs = result.scalars().all()
    for n in notifs:
        n.is_read = True
    await db.commit()
    return len(notifs)
