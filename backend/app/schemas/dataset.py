from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models.dataset import JobStatus
from app.schemas.common import TimestampMixin, UUIDMixin
from app.schemas.user import UserResponse


class DatasetResponse(UUIDMixin, TimestampMixin):
    workspace_id: uuid.UUID
    uploader_id: uuid.UUID
    name: str
    original_filename: str
    file_format: str
    file_size_bytes: int | None = None
    description: str | None = None
    row_count: int | None = None
    column_count: int | None = None
    columns_meta: list | dict | None = None
    is_training: bool
    status: JobStatus
    uploader: UserResponse | None = None
    parent_dataset_id: uuid.UUID | None = None
    recipe: dict | None = None


class DatasetDetailResponse(DatasetResponse):
    profile: dict | None = None
    cleaning_report: dict | None = None
    ai_summary: dict | None = None
    hash_sha256: str | None = None
    chat_history: list | None = None


class DatasetUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=256)
    is_training: bool | None = None
    description_content: str | None = None


class DatasetUploadResponse(BaseModel):
    id: uuid.UUID
    name: str
    status: JobStatus
    message: str = "Upload successful. Analysis pipeline starting."


class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=5000)


class ChatMessage(BaseModel):
    role: str
    content: str
    timestamp: str


class ChatResponse(BaseModel):
    reply: str
    history: list[ChatMessage]
