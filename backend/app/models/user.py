from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str | None] = mapped_column(String(256))
    display_name: Mapped[str] = mapped_column(String(128), nullable=False)
    avatar_url: Mapped[str | None] = mapped_column(String(1024))
    bio: Mapped[str | None] = mapped_column(String(500))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_superuser: Mapped[bool] = mapped_column(Boolean, default=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    oauth_provider: Mapped[str | None] = mapped_column(String(32))
    oauth_id: Mapped[str | None] = mapped_column(String(256))
    last_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    preferences: Mapped[dict] = mapped_column(JSONB, default=dict)

    # Per-user LLM config (overrides global .env defaults)
    llm_api_key: Mapped[str | None] = mapped_column(Text)
    llm_base_url: Mapped[str | None] = mapped_column(String(1024))
    llm_model: Mapped[str | None] = mapped_column(String(256))
    # Multiple LLM provider configs: [{id, name, base_url, api_key, model, is_default}]
    llm_configs: Mapped[dict] = mapped_column(JSONB, default=list)
    # Kaggle API credentials (app.services.kaggle.Credentials JSON), encrypted with app.core.secrets
    kaggle_credentials: Mapped[str | None] = mapped_column(Text)
    kaggle_username: Mapped[str | None] = mapped_column(String(64))

    memberships = relationship("Membership", back_populates="user", foreign_keys="Membership.user_id", cascade="all, delete-orphan")
    owned_workspaces = relationship("Workspace", back_populates="owner", foreign_keys="Workspace.owner_id")
    datasets = relationship("Dataset", back_populates="uploader")
    models = relationship("Model", back_populates="creator")
    predictions = relationship("Prediction", back_populates="creator")
    prediction_batches = relationship("PredictionBatch", back_populates="creator")
    audit_logs = relationship("AuditLog", back_populates="user")
    invitations_sent = relationship("Invitation", back_populates="inviter", foreign_keys="Invitation.invited_by")
    sessions = relationship("Session", back_populates="user", cascade="all, delete-orphan")
