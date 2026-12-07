from __future__ import annotations

import uuid
from datetime import datetime, timezone
from enum import Enum as PyEnum

from sqlalchemy import Boolean, DateTime, Enum, ForeignKey, Index, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin


class Role(str, PyEnum):
    OWNER = "owner"
    ADMIN = "admin"
    MODELER = "modeler"
    ANALYST = "analyst"
    VIEWER = "viewer"


ALL_PERMISSIONS: list[str] = [
    # Data
    "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
    # Models
    "view_models", "train_models", "deploy_models", "delete_models",
    # Predictions
    "view_predictions", "run_predictions", "export_predictions",
    # Members
    "view_members", "manage_members", "manage_roles",
    # Workspace
    "manage_workspace", "manage_billing", "delete_workspace",
]

ROLE_PERMISSIONS: dict[Role, set[str]] = {
    Role.OWNER: {
        "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
        "view_models", "train_models", "deploy_models", "delete_models",
        "view_predictions", "run_predictions", "export_predictions",
        "view_members", "manage_members", "manage_roles",
        "manage_workspace", "manage_billing", "delete_workspace",
    },
    Role.ADMIN: {
        "view_data", "upload_data", "delete_data", "export_data", "run_analysis",
        "view_models", "train_models", "deploy_models", "delete_models",
        "view_predictions", "run_predictions", "export_predictions",
        "view_members", "manage_members", "manage_roles",
    },
    Role.MODELER: {
        "view_data", "upload_data", "export_data", "run_analysis",
        "view_models", "train_models", "deploy_models",
        "view_predictions", "run_predictions", "export_predictions",
        "view_members",
    },
    Role.ANALYST: {
        "view_data", "upload_data", "export_data", "run_analysis",
        "view_models",
        "view_predictions", "run_predictions", "export_predictions",
        "view_members",
    },
    Role.VIEWER: {
        "view_data",
        "view_models",
        "view_predictions",
        "view_members",
    },
}


class Membership(TimestampMixin, Base):
    __tablename__ = "memberships"
    __table_args__ = (
        UniqueConstraint("user_id", "workspace_id", name="uq_user_workspace"),
        Index("ix_membership_role", "role"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[Role] = mapped_column(
        Enum(Role, values_callable=lambda x: [e.value for e in x]),
        default=Role.VIEWER, nullable=False,
    )
    custom_role_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("roles.id", ondelete="SET NULL"),
        default=None, nullable=True,
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
    invited_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    is_approved: Mapped[bool] = mapped_column(Boolean, default=True)

    user = relationship("User", back_populates="memberships", foreign_keys=[user_id])
    workspace = relationship("Workspace", back_populates="memberships", foreign_keys=[workspace_id])
    inviter = relationship("User", foreign_keys=[invited_by])
    custom_role = relationship("Role", back_populates="memberships", foreign_keys=[custom_role_id])

    def has_permission(self, permission: str) -> bool:
        if self.custom_role_id and self.custom_role:
            return permission in (self.custom_role.permissions or [])
        return permission in ROLE_PERMISSIONS.get(self.role, set())
