"""add forecast accuracy ledger (snapshots + rollups, ohlcv source)

Revision ID: c0ffee000003
Revises: c0ffee000002
Create Date: 2026-08-22 12:00:00.000000

- market_ohlcv.source: which connector produced the candle
  ("yahoo" | "sim" | "flat"; NULL = legacy rows, treated as market-verified).
- forecast_snapshots: append-only ledger of the forecast walks the pipeline
  served, settled against finalized minute closes by _settle_predictions.
- forecast_accuracy_rollups: hourly additive counters over the ledger,
  error stats computed from market-verified rows only.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "c0ffee000003"
down_revision = "c0ffee000002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("market_ohlcv", sa.Column("source", sa.String(length=8), nullable=True))

    op.create_table(
        "forecast_snapshots",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("workspaces.id"), nullable=False),
        sa.Column("model_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("models.id", ondelete="SET NULL"), nullable=True),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("prediction_source", sa.String(8), nullable=False),
        sa.Column("candle_timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("predicted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("prediction_value", sa.Float, nullable=False),
        sa.Column("confidence", sa.Float, nullable=True),
        sa.Column("anchor_close", sa.Float, nullable=True),
        sa.Column("steps_ahead", sa.Integer, nullable=False),
        sa.Column("horizon_bucket", sa.String(8), nullable=False),
        sa.Column("actual_value", sa.Float, nullable=True),
        sa.Column("actual_source", sa.String(8), nullable=True),
        sa.Column("error_pct", sa.Float, nullable=True),
        sa.Column("abs_error_pct", sa.Float, nullable=True),
        sa.Column("direction_correct", sa.Boolean, nullable=True),
        sa.Column("rolled_up_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("prediction_meta", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_fs_ws_time", "forecast_snapshots", ["workspace_id", "candle_timestamp"])
    op.create_index("ix_fs_ws_sym_time", "forecast_snapshots", ["workspace_id", "symbol", "candle_timestamp"])
    op.create_index(
        "ix_fs_unrolled", "forecast_snapshots", ["workspace_id"],
        postgresql_where=sa.text("rolled_up_at IS NULL"),
    )

    op.create_table(
        "forecast_accuracy_rollups",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("workspaces.id"), nullable=False),
        sa.Column("symbol", sa.String(32), nullable=False),
        sa.Column("prediction_source", sa.String(8), nullable=False),
        sa.Column("horizon_bucket", sa.String(8), nullable=False),
        sa.Column("bucket_ts", sa.DateTime(timezone=True), nullable=False),
        sa.Column("total", sa.Integer, nullable=False, server_default="0"),
        sa.Column("settled_verified", sa.Integer, nullable=False, server_default="0"),
        sa.Column("settled_unverified", sa.Integer, nullable=False, server_default="0"),
        sa.Column("unresolved", sa.Integer, nullable=False, server_default="0"),
        sa.Column("direction_hits", sa.Integer, nullable=False, server_default="0"),
        sa.Column("sum_err_pct", sa.Float, nullable=False, server_default="0"),
        sa.Column("sum_abs_err_pct", sa.Float, nullable=False, server_default="0"),
        sa.Column("sum_sq_err_pct", sa.Float, nullable=False, server_default="0"),
        sa.Column("within_010", sa.Integer, nullable=False, server_default="0"),
        sa.Column("within_025", sa.Integer, nullable=False, server_default="0"),
        sa.Column("within_050", sa.Integer, nullable=False, server_default="0"),
        sa.Column("within_100", sa.Integer, nullable=False, server_default="0"),
        sa.Column("sum_confidence", sa.Float, nullable=False, server_default="0"),
        sa.Column("confidence_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint(
            "workspace_id", "symbol", "prediction_source", "horizon_bucket", "bucket_ts",
            name="uq_accuracy_rollup_bucket",
        ),
    )


def downgrade() -> None:
    op.drop_table("forecast_accuracy_rollups")
    op.drop_table("forecast_snapshots")
    op.drop_column("market_ohlcv", "source")
