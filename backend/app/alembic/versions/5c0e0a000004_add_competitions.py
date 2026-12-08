"""competitions: competition-mode runs (brief + files → checked submission)

Revision ID: 5c0e0a000004
Revises: 5c0e0a000003
Create Date: 2026-12-08 10:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "5c0e0a000004"
down_revision: Union[str, None] = "5c0e0a000003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    dataset_fk = lambda: sa.ForeignKey("datasets.id", ondelete="SET NULL")  # noqa: E731
    op.create_table(
        "competitions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("creator_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("name", sa.String(256), nullable=False),
        sa.Column("brief", sa.Text(), nullable=True),
        sa.Column("train_dataset_id", postgresql.UUID(as_uuid=True), dataset_fk()),
        sa.Column("test_dataset_id", postgresql.UUID(as_uuid=True), dataset_fk()),
        sa.Column("sample_dataset_id", postgresql.UUID(as_uuid=True), dataset_fk()),
        sa.Column("spec", postgresql.JSONB(), nullable=True),
        sa.Column("settings", postgresql.JSONB(), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="draft"),
        sa.Column("progress", sa.Integer(), nullable=True),
        sa.Column("message", sa.String(512), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("report", postgresql.JSONB(), nullable=True),
        sa.Column("submission_key", sa.String(1024), nullable=True),
        sa.Column("artifact_key", sa.String(1024), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_competitions_workspace_id", "competitions", ["workspace_id"])


def downgrade() -> None:
    op.drop_index("ix_competitions_workspace_id", table_name="competitions")
    op.drop_table("competitions")
