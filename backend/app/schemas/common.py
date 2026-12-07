from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Generic, TypeVar

from pydantic import BaseModel, Field

T = TypeVar("T")


class PaginationMeta(BaseModel):
    total: int
    offset: int = 0
    limit: int = 100


class PaginatedResponse(BaseModel, Generic[T]):
    data: list[T]
    meta: PaginationMeta


class APIResponse(BaseModel, Generic[T]):
    data: T
    meta: dict[str, Any] | None = None


class ErrorResponse(BaseModel):
    detail: str
    code: str | None = None
    errors: dict[str, list[str]] | None = None


class UUIDMixin(BaseModel):
    id: uuid.UUID


class TimestampMixin(BaseModel):
    created_at: datetime
    updated_at: datetime


class PaginationParams(BaseModel):
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=100, ge=1, le=500)
    sort_by: str | None = None
    sort_order: str = Field(default="desc", pattern="^(asc|desc)$")
