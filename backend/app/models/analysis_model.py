from __future__ import annotations

import uuid

from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class AnalysisModel(TimestampMixin, Base):
    """A saved segmentation or unusual-row detector (app/services/segments.py) that scores new files."""

    __tablename__ = "analysis_models"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    dataset_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("datasets.id", ondelete="SET NULL"))
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    # "segments" | "anomalies"
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    # {"method", "k"} for segments, {"share"} for anomalies
    params: Mapped[dict] = mapped_column(JSONB, default=dict)
    columns: Mapped[list] = mapped_column(JSONB, default=list)
    report: Mapped[dict] = mapped_column(JSONB, nullable=False)
    artifact_key: Mapped[str] = mapped_column(String(1024), nullable=False)
