import uuid
from datetime import datetime
from sqlalchemy import String, Boolean, DateTime, Enum, ForeignKey, UniqueConstraint, Index
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.models.base import Base, TimestampMixin, UUIDMixin
from app.models.enums import Role


class Membership(UUIDMixin, TimestampMixin, Base):
    __tablename__ = "memberships"
    __table_args__ = (
        UniqueConstraint("user_id", "workspace_id", name="uq_user_workspace"),
        Index("ix_membership_role", "role"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
    )
    role: Mapped[Role] = mapped_column(Enum(Role), default=Role.VIEWER)
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=datetime.now
    )
    invited_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    is_approved: Mapped[bool] = mapped_column(Boolean, default=True)

    user = relationship("User", back_populates="memberships", foreign_keys=[user_id])
    workspace = relationship("Workspace", back_populates="memberships", foreign_keys=[workspace_id])
    inviter = relationship("User", foreign_keys=[invited_by])
