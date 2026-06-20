import uuid
from sqlalchemy import String, Integer, BigInteger, Boolean, Enum, ForeignKey
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base, TimestampMixin, UUIDMixin
from app.models.enums import JobStatus


class Dataset(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "datasets"

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    uploader_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(512), nullable=False)
    file_format: Mapped[str] = mapped_column(String(16))
    file_size_bytes: Mapped[int] = mapped_column(BigInteger)
    s3_key: Mapped[str] = mapped_column(String(1024), nullable=False)
    description_file_key: Mapped[str | None] = mapped_column(String(1024))
    hash_sha256: Mapped[str] = mapped_column(String(64))
    row_count: Mapped[int | None] = mapped_column(Integer)
    column_count: Mapped[int | None] = mapped_column(Integer)
    columns_meta: Mapped[dict | None] = mapped_column(JSONB)
    profile: Mapped[dict | None] = mapped_column(JSONB)
    cleaning_report: Mapped[dict | None] = mapped_column(JSONB)
    ai_summary: Mapped[dict | None] = mapped_column(JSONB)
    is_training: Mapped[bool] = mapped_column(Boolean, default=True)
    status: Mapped[JobStatus] = mapped_column(Enum(JobStatus), default=JobStatus.PENDING)

    workspace = relationship("Workspace", back_populates="datasets")
    uploader = relationship("User", back_populates="datasets")
    models = relationship("Model", back_populates="training_dataset")
