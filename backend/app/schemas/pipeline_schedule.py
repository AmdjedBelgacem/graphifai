from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.models.pipeline_schedule import ScheduleType
from app.schemas.common import TimestampMixin, UUIDMixin


class ScheduleConfig(BaseModel):
    model_id: uuid.UUID
    name: str = Field(..., min_length=1, max_length=256)
    schedule_type: ScheduleType
    cron_expression: str = Field(..., pattern=r"^(\S+\s+){4}\S+$")
    config: dict = Field(default_factory=dict)
    is_active: bool = True


class ScheduleResponse(UUIDMixin, TimestampMixin):
    workspace_id: uuid.UUID
    model_id: uuid.UUID
    name: str
    schedule_type: ScheduleType
    cron_expression: str
    config: dict
    is_active: bool
    last_run_at: datetime | None = None
    next_run_at: datetime | None = None
    error_message: str | None = None
