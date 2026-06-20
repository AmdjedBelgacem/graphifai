import uuid
from datetime import datetime
from sqlalchemy import String, Boolean, DateTime, Text
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base, TimestampMixin, UUIDMixin


class User(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str | None] = mapped_column(String(256))
    display_name: Mapped[str] = mapped_column(String(128), nullable=False)
    avatar_url: Mapped[str | None] = mapped_column(String(1024))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_superuser: Mapped[bool] = mapped_column(Boolean, default=False)
    oauth_provider: Mapped[str | None] = mapped_column(String(32))
    oauth_id: Mapped[str | None] = mapped_column(String(256))
    last_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    preferences: Mapped[dict] = mapped_column(JSONB, default=dict)

    memberships = relationship("Membership", back_populates="user", cascade="all, delete-orphan")
    datasets = relationship("Dataset", back_populates="uploader")
    models = relationship("Model", back_populates="creator")
    predictions = relationship("Prediction", back_populates="creator")
    prediction_batches = relationship("PredictionBatch", back_populates="creator")
    audit_logs = relationship("AuditLog", back_populates="user")
