"""add market_decisions table (decision engine)

Revision ID: dec1de000001
Revises: c0ffee000003
Create Date: 2026-09-22 12:00:00.000000

Append-only decision ledger for the Jev-style decision engine:
- one row per (workspace, symbol) per cycle from the fast path
  (source="fast_decision")
- one optional refined row per cycle when the ML ensemble lands
  (source="ensemble_decision")
Rows are never mutated after insert; the newest row per symbol is the
served action. Uses a CHECK constraint instead of a Postgres ENUM type so
alembic stamp/downgrade cycles stay simple and future action values do not
require a type migration.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "dec1de000001"
down_revision = "c0ffee000003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "market_decisions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("cycle_id", sa.String(64), nullable=True),
        sa.Column(
            "action",
            sa.String(8),
            nullable=False,
        ),
        sa.Column("confidence", sa.Float, nullable=False),
        sa.Column("probability_bullish", sa.Float, nullable=True),
        sa.Column("size_fraction", sa.Float, nullable=True),
        sa.Column("stop_atr_mult", sa.Float, nullable=True),
        sa.Column("reason_codes", postgresql.JSONB(), nullable=True),
        sa.Column("source", sa.String(24), nullable=False),
        sa.Column("model_versions", postgresql.JSONB(), nullable=True),
        sa.Column("latency_ms", sa.Float, nullable=True),
        sa.Column("features_hash", sa.String(32), nullable=True),
        sa.Column("anchor_close", sa.Float, nullable=True),
        sa.Column("decision_meta", postgresql.JSONB(), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(
            "action IN ('BULLISH', 'BEARISH', 'HOLD')",
            name="ck_md_action",
        ),
    )
    op.create_index("ix_md_ws_sym_created", "market_decisions", ["workspace_id", "symbol", "created_at"])
    op.create_index("ix_md_cycle", "market_decisions", ["cycle_id"])
    op.create_index("ix_md_created", "market_decisions", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_md_created", table_name="market_decisions")
    op.drop_index("ix_md_cycle", table_name="market_decisions")
    op.drop_index("ix_md_ws_sym_created", table_name="market_decisions")
    op.drop_table("market_decisions")
