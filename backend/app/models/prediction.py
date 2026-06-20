import uuid
from sqlalchemy import String, Integer, Float, Enum, ForeignKey, Text
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base, TimestampMixin, UUIDMixin
from app.models.enums import JobStatus


class PredictionBatch(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "prediction_batches"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("models.id"), nullable=False)
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(256))
    input_s3_key: Mapped[str] = mapped_column(String(1024))
    output_s3_key: Mapped[str | None] = mapped_column(String(1024))
    row_count: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[JobStatus] = mapped_column(Enum(JobStatus), default=JobStatus.PENDING)
    error_message: Mapped[str | None] = mapped_column(Text)

    workspace = relationship("Workspace", back_populates="prediction_batches")
    model = relationship("Model")
    creator = relationship("User", back_populates="prediction_batches")
    predictions = relationship("Prediction", back_populates="batch", cascade="all, delete-orphan")


class Prediction(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "predictions"

    batch_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("prediction_batches.id", ondelete="CASCADE"), nullable=False
    )
    model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("models.id"), nullable=False)
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    input_data: Mapped[dict] = mapped_column(JSONB)
    output_data: Mapped[dict] = mapped_column(JSONB)
    confidence: Mapped[float | None] = mapped_column(Float)
    shap_explanation: Mapped[dict | None] = mapped_column(JSONB)

    batch = relationship("PredictionBatch", back_populates="predictions")
    model = relationship("Model", back_populates="predictions")
    workspace = relationship("Workspace", back_populates="predictions")
    creator = relationship("User", back_populates="predictions")
