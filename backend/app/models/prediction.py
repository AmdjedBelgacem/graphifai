from __future__ import annotations

import uuid

from sqlalchemy import Enum, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin
from app.models.dataset import JobStatus


class PredictionBatch(TimestampMixin, Base):
    __tablename__ = "prediction_batches"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    model_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("models.id"), nullable=False
    )
    creator_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    name: Mapped[str | None] = mapped_column(String(256))
    input_s3_key: Mapped[str] = mapped_column(String(1024), nullable=False)
    output_s3_key: Mapped[str | None] = mapped_column(String(1024))
    input_file_format: Mapped[str | None] = mapped_column(String(16))
    row_count: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[JobStatus] = mapped_column(
        Enum(JobStatus, values_callable=lambda x: [e.value for e in x]),
        default=JobStatus.PENDING, nullable=False,
    )
    error_message: Mapped[str | None] = mapped_column(Text)

    workspace = relationship("Workspace", back_populates="prediction_batches")
    model = relationship("Model", back_populates="prediction_batches")
    creator = relationship("User", back_populates="prediction_batches")
    predictions = relationship("Prediction", back_populates="batch", cascade="all, delete-orphan")


class Prediction(TimestampMixin, Base):
    __tablename__ = "predictions"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    batch_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("prediction_batches.id", ondelete="SET NULL"), nullable=True
    )
    model_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("models.id"), nullable=False
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    creator_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    row_index: Mapped[int | None] = mapped_column(Integer)
    input_data: Mapped[dict] = mapped_column(JSONB, nullable=False)
    output_data: Mapped[dict] = mapped_column(JSONB, nullable=False)
    confidence: Mapped[float | None] = mapped_column(Float)
    shap_explanation: Mapped[dict | None] = mapped_column(JSONB)

    batch = relationship("PredictionBatch", back_populates="predictions")
    model = relationship("Model", back_populates="predictions")
    workspace = relationship("Workspace", back_populates="predictions")
    creator = relationship("User", back_populates="predictions")
