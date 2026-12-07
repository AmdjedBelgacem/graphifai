from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.common import TimestampMixin, UUIDMixin


class DatasetVersionResponse(UUIDMixin, TimestampMixin):
    dataset_id: uuid.UUID
    version_number: int
    file_format: str
    file_size_bytes: int | None = None
    row_count: int | None = None
    column_count: int | None = None
    columns_meta: list | dict | None = None
    hash_sha256: str | None = None
    change_summary: str | None = None
    created_by: uuid.UUID | None = None


class VersionDiffResponse(BaseModel):
    version_a: int
    version_b: int
    row_count_changed: int | None = None
    column_count_changed: int | None = None
    columns_added: list[str] = []
    columns_removed: list[str] = []
    columns_changed: list[str] = []
    profile_changes: dict = {}
