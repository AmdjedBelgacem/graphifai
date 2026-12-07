from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models.membership import ALL_PERMISSIONS
from app.schemas.common import TimestampMixin, UUIDMixin


class RoleResponse(UUIDMixin, TimestampMixin):
    workspace_id: uuid.UUID
    name: str
    permissions: list[str]
    is_system: bool
    color: str | None = None
    member_count: int = 0


class RoleCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    permissions: list[str] = Field(default_factory=list)
    color: str | None = Field(None, pattern=r"^#[0-9a-fA-F]{6}$")


class RoleUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=128)
    permissions: list[str] | None = None
    color: str | None = Field(None, pattern=r"^#[0-9a-fA-F]{6}$")


def validate_permissions(perms: list[str]) -> None:
    invalid = [p for p in perms if p not in ALL_PERMISSIONS]
    if invalid:
        raise ValueError(f"Invalid permissions: {invalid}")
