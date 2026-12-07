"""add symbol column to models

Revision ID: c0ffee000001
Revises: 6baf883ee4b9
Create Date: 2026-08-07 02:10:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "c0ffee000001"
down_revision: Union[str, None] = "6baf883ee4b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("models", sa.Column("symbol", sa.String(length=32), nullable=True))

    # Backfill from the "{conn_name} - {symbol}" naming convention for
    # existing live-trading models. Symbol may contain "/" (e.g. EUR/USD),
    # so split on the LAST " - " separator.
    op.execute(
        """
        UPDATE models
        SET symbol = split_part(name, ' - ', array_length(string_to_array(name, ' - '), 1))
        WHERE name LIKE '% - %'
        """
    )


def downgrade() -> None:
    op.drop_column("models", "symbol")
