"""remove the trading module (market data, live predictions, decisions)

The platform is now data-science only. This drops every table that belonged
to the trading terminal and the trading-only ``models.symbol`` column.

IRREVERSIBLE: the dropped rows (candles, live predictions, forecast ledger,
decisions, broker connections) cannot be restored by ``downgrade``. Back the
database up before running ``alembic upgrade head`` if you need that data.

Revision ID: d5c1ea000001
Revises: dec1de000001
Create Date: 2026-12-06 22:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "d5c1ea000001"
down_revision: Union[str, None] = "dec1de000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Children before parents (stream_subscriptions -> broker_connections).
TRADING_TABLES = (
    "market_decisions",
    "forecast_accuracy_rollups",
    "forecast_snapshots",
    "live_predictions",
    "training_schedules",
    "market_ohlcv",
    "stream_subscriptions",
    "broker_connections",
)


def upgrade() -> None:
    for table in TRADING_TABLES:
        op.execute(f'DROP TABLE IF EXISTS "{table}" CASCADE')
    op.execute('ALTER TABLE models DROP COLUMN IF EXISTS symbol')


def downgrade() -> None:
    # Only the schema shape can come back; the trading tables and their data
    # are gone. Re-adding the column keeps the earlier revisions consistent.
    op.add_column("models", sa.Column("symbol", sa.String(length=32), nullable=True))
