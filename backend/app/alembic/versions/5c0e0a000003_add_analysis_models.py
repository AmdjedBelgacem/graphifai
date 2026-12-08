"""analysis_models: saved segmentations and unusual-row detectors

Revision ID: 5c0e0a000003
Revises: 5c0e0a000002
Create Date: 2026-12-07 15:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "5c0e0a000003"
down_revision: Union[str, None] = "5c0e0a000002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "analysis_models",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("dataset_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("datasets.id", ondelete="SET NULL")),
        sa.Column("creator_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("name", sa.String(256), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("params", postgresql.JSONB(), nullable=True),
        sa.Column("columns", postgresql.JSONB(), nullable=True),
        sa.Column("report", postgresql.JSONB(), nullable=False),
        sa.Column("artifact_key", sa.String(1024), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_analysis_models_workspace_id", "analysis_models", ["workspace_id"])


def downgrade() -> None:
    op.drop_index("ix_analysis_models_workspace_id", table_name="analysis_models")
    op.drop_table("analysis_models")
