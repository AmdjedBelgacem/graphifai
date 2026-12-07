from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from app.models.notification import NotificationType
from app.schemas.common import TimestampMixin, UUIDMixin


class NotificationResponse(UUIDMixin, TimestampMixin):
    workspace_id: str
    user_id: str
    type: NotificationType
    title: str
    body: str
    data: dict | None = None
    is_read: bool


class NotificationListResponse(BaseModel):
    data: list[NotificationResponse]
    unread_count: int


class NotificationReadRequest(BaseModel):
    id: str
