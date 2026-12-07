from __future__ import annotations

import uuid
import secrets
from datetime import datetime, timedelta, timezone

import pytz
from fastapi import BackgroundTasks, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.db.session import get_db
from app.models.user import User
from app.core.config import settings
from app.services.email_service import EmailService


class AuthService:
    @staticmethod
    async def get_current_user(
        token: str | None = None,
        db: AsyncSession = Depends(get_db),
    ) -> User:
        from app.api.deps import get_current_user as _get_current_user
        return await _get_current_user(token, db)

    @staticmethod
    async def send_verification_email(email: str, token: str) -> bool:
        return EmailService.send_verification_email(email, token)

    @staticmethod
    async def send_password_reset_email(email: str, token: str) -> bool:
        return EmailService.send_password_reset_email(email, token)
