from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, pagination_params, RBACRequire, resolve_workspace
from app.db.session import get_db as get_db_session
from app.models.api_key import ApiKey
from app.models.membership import Membership
from app.models.user import User
from app.models.workspace import Workspace

router = APIRouter()


class CreateApiKeyRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=256)
    model_id: uuid.UUID | None = None
    permissions: list[str] = Field(default=["predict"])
    rate_limit: int = Field(default=1000, ge=1, le=100000)
    expires_in_days: int | None = Field(default=None, ge=1, le=365)


class ApiKeyResponse(BaseModel):
    id: uuid.UUID
    name: str
    key_prefix: str
    permissions: list[str]
    rate_limit: int
    is_active: bool
    last_used_at: datetime | None = None
    expires_at: datetime | None = None
    created_at: datetime | None = None

    class Config:
        from_attributes = True


class ApiKeyCreatedResponse(ApiKeyResponse):
    raw_key: str


class ApiKeyListItem(BaseModel):
    id: uuid.UUID
    name: str
    key_prefix: str
    permissions: list[str]
    rate_limit: int
    is_active: bool
    last_used_at: datetime | None = None
    created_at: datetime | None = None


@router.post("", status_code=status.HTTP_201_CREATED, response_model=ApiKeyCreatedResponse)
async def create_api_key(
    body: CreateApiKeyRequest,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    user: User = Depends(get_current_user),
    membership: Membership = Depends(RBACRequire("manage_workspace")),
):
    raw_key, key_prefix, key_hash = ApiKey.generate_key()

    from datetime import datetime, timedelta, timezone
    expires_at = None
    if body.expires_in_days:
        expires_at = datetime.now(timezone.utc) + timedelta(days=body.expires_in_days)

    api_key = ApiKey(
        workspace_id=workspace.id,
        model_id=body.model_id,
        name=body.name,
        key_hash=hashlib.sha256(raw_key.encode()).hexdigest(),
        key_prefix=key_prefix,
        permissions=body.permissions,
        rate_limit=body.rate_limit,
        expires_at=expires_at,
    )
    db.add(api_key)
    await db.commit()
    await db.refresh(api_key)

    return ApiKeyCreatedResponse(
        id=api_key.id,
        name=api_key.name,
        key_prefix=api_key.key_prefix,
        permissions=api_key.permissions,
        rate_limit=api_key.rate_limit,
        is_active=api_key.is_active,
        last_used_at=api_key.last_used_at,
        expires_at=api_key.expires_at,
        created_at=api_key.created_at,
        raw_key=raw_key,
    )


@router.get("", response_model=list[ApiKeyListItem])
async def list_api_keys(
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("manage_workspace")),
):
    result = await db.execute(
        select(ApiKey)
        .where(ApiKey.workspace_id == workspace.id)
        .order_by(ApiKey.created_at.desc())
    )
    keys = result.scalars().all()
    return [
        ApiKeyListItem(
            id=k.id, name=k.name, key_prefix=k.key_prefix,
            permissions=k.permissions, rate_limit=k.rate_limit,
            is_active=k.is_active, last_used_at=k.last_used_at,
            created_at=k.created_at,
        )
        for k in keys
    ]


@router.delete("/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_api_key(
    key_id: uuid.UUID,
    workspace: Workspace = Depends(resolve_workspace),
    db: AsyncSession = Depends(get_db_session),
    membership: Membership = Depends(RBACRequire("manage_workspace")),
):
    api_key = await db.get(ApiKey, key_id)
    if not api_key or api_key.workspace_id != workspace.id:
        raise HTTPException(status_code=404, detail="API key not found")

    api_key.is_active = False
    await db.commit()
