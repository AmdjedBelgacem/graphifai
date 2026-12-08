from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class Competition(TimestampMixin, Base):
    """A competition-mode run (app/services/competition.py): brief + train/test/sample files → submission."""

    __tablename__ = "competitions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    brief: Mapped[str] = mapped_column(Text, default="")
    train_dataset_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("datasets.id", ondelete="SET NULL"))
    test_dataset_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("datasets.id", ondelete="SET NULL"))
    sample_dataset_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("datasets.id", ondelete="SET NULL"))
    # What to predict and how it is scored (competition.infer_spec / validate_spec), confirmed by the person.
    spec: Mapped[dict] = mapped_column(JSONB, default=dict)
    # {"time_budget", "max_trials", "folds"}
    settings: Mapped[dict] = mapped_column(JSONB, default=dict)
    # draft | queued | running | completed | failed
    status: Mapped[str] = mapped_column(String(16), default="draft", nullable=False)
    progress: Mapped[int] = mapped_column(Integer, default=0)
    message: Mapped[str | None] = mapped_column(String(512))
    error_message: Mapped[str | None] = mapped_column(Text)
    report: Mapped[dict | None] = mapped_column(JSONB)
    submission_key: Mapped[str | None] = mapped_column(String(1024))
    artifact_key: Mapped[str | None] = mapped_column(String(1024))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Imported from Kaggle: {competition, title, url, metric, deadline, files, left_out, submissions: [...]}
    kaggle: Mapped[dict | None] = mapped_column(JSONB)
