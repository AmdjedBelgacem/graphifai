from __future__ import annotations

import uuid
from datetime import datetime
from enum import Enum as PyEnum

from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class WorkspaceType(str, PyEnum):
    PUBLIC = "public"
    PRIVATE = "private"


class Workspace(TimestampMixin, Base):
    __tablename__ = "workspaces"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    slug: Mapped[str] = mapped_column(String(128), unique=True, index=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    workspace_type: Mapped[WorkspaceType] = mapped_column(
        Enum(WorkspaceType, values_callable=lambda x: [e.value for e in x]),
        default=WorkspaceType.PRIVATE, nullable=False,
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id"), nullable=False
    )
    settings: Mapped[dict] = mapped_column(JSONB, default=dict)
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    owner = relationship("User", back_populates="owned_workspaces", foreign_keys=[owner_id])
    memberships = relationship("Membership", back_populates="workspace", cascade="all, delete-orphan")
    datasets = relationship("Dataset", back_populates="workspace", cascade="all, delete-orphan")
    models = relationship("Model", back_populates="workspace", cascade="all, delete-orphan")
    predictions = relationship("Prediction", back_populates="workspace", cascade="all, delete-orphan")
    prediction_batches = relationship("PredictionBatch", back_populates="workspace", cascade="all, delete-orphan")
    invitations = relationship("Invitation", back_populates="workspace", cascade="all, delete-orphan")
    audit_logs = relationship("AuditLog", back_populates="workspace", cascade="all, delete-orphan")
    api_keys = relationship("ApiKey", back_populates="workspace", cascade="all, delete-orphan")
    roles = relationship("Role", back_populates="workspace", cascade="all, delete-orphan")
