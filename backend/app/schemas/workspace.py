from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models.membership import Role
from app.models.workspace import WorkspaceType
from app.schemas.common import TimestampMixin, UUIDMixin
from app.schemas.user import UserResponse


class WorkspaceCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=256)
    slug: str = Field(
        ..., min_length=3, max_length=128, pattern=r"^[a-z0-9-]+$"
    )
    workspace_type: WorkspaceType = WorkspaceType.PRIVATE
    description: str | None = Field(None, max_length=2000)


class WorkspaceUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=256)
    description: str | None = Field(None, max_length=2000)
    workspace_type: WorkspaceType | None = None
    settings: dict | None = None


class WorkspaceResponse(UUIDMixin, TimestampMixin):
    name: str
    slug: str
    description: str | None = None
    workspace_type: WorkspaceType
    owner_id: uuid.UUID
    is_archived: bool
    member_count: int = 0
    dataset_count: int = 0
    model_count: int = 0
    prediction_count: int = 0
    data_processed_bytes: int = 0
    role: str | None = None
    permissions: list[str] | None = None


class WorkspaceDetailResponse(WorkspaceResponse):
    settings: dict = {}
    owner: UserResponse | None = None


class MemberResponse(UUIDMixin):
    user_id: uuid.UUID
    workspace_id: uuid.UUID
    role: Role
    custom_role_id: uuid.UUID | None = None
    custom_role_name: str | None = None
    joined_at: datetime
    invited_by: uuid.UUID | None = None
    user: UserResponse | None = None


class MemberUpdate(BaseModel):
    role: Role | None = None
    custom_role_id: uuid.UUID | None = None


class InviteRequest(BaseModel):
    email: str = Field(..., max_length=320)
    role: Role = Role.VIEWER
    custom_role_id: uuid.UUID | None = None
    message: str | None = Field(None, max_length=500)


class InvitationResponse(UUIDMixin, TimestampMixin):
    workspace_id: uuid.UUID
    email: str
    role: Role
    expires_at: datetime
    accepted_at: datetime | None = None
    is_expired: bool = False


class JoinRequest(BaseModel):
    message: str | None = Field(None, max_length=500)
