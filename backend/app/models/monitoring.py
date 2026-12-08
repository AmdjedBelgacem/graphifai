from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class MonitoringReport(TimestampMixin, Base):
    """A saved drift or performance check of a model (see app/services/monitoring.py)."""

    __tablename__ = "monitoring_reports"
    __table_args__ = (Index("ix_monitoring_model_created", "model_id", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("models.id", ondelete="CASCADE"), nullable=False)
    # "drift" | "performance"
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    # "ok" | "warning" | "alert"
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    # Where the new rows came from: "logged" (predictions made) or "dataset".
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    window_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    window_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    report: Mapped[dict] = mapped_column(JSONB, nullable=False)
