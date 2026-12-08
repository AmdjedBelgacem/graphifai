"""monitoring_reports table; 'drift' schedules; 'model_alert' notifications

Revision ID: 5c0e0a000002
Revises: 5c0e0a000001
Create Date: 2026-12-07 14:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "5c0e0a000002"
down_revision: Union[str, None] = "5c0e0a000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "monitoring_reports",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("model_id", postgresql.UUID(as_uuid=True),
                  sa.ForeignKey("models.id", ondelete="CASCADE"), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("window_start", sa.DateTime(timezone=True)),
        sa.Column("window_end", sa.DateTime(timezone=True)),
        sa.Column("report", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_monitoring_reports_workspace_id", "monitoring_reports", ["workspace_id"])
    op.create_index("ix_monitoring_model_created", "monitoring_reports", ["model_id", "created_at"])
    # ADD VALUE can't run inside a transaction block on older Postgres; autocommit it.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE scheduletype ADD VALUE IF NOT EXISTS 'drift'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'model_alert'")


def downgrade() -> None:
    op.drop_index("ix_monitoring_model_created", table_name="monitoring_reports")
    op.drop_index("ix_monitoring_reports_workspace_id", table_name="monitoring_reports")
    op.drop_table("monitoring_reports")
    # Postgres can't drop enum values; 'drift' / 'model_alert' stay defined but unused.
