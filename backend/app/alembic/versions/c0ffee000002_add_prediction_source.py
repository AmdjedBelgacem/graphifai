"""add prediction_source to live_predictions

Revision ID: c0ffee000002
Revises: c0ffee000001
Create Date: 2026-08-07 02:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "c0ffee000002"
down_revision: Union[str, None] = "c0ffee000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "live_predictions",
        sa.Column("prediction_source", sa.String(length=8),
                  server_default="fast", nullable=False),
    )

    # Backfill: rows written by the ML ensemble task have no "fallback" flag
    # in prediction_meta; fast statistical rows carry fallback: true.
    op.execute(
        """
        UPDATE live_predictions
        SET prediction_source = 'ml'
        WHERE prediction_meta IS NOT NULL
          AND (prediction_meta->>'fallback') IS DISTINCT FROM 'true'
        """
    )


def downgrade() -> None:
    op.drop_column("live_predictions", "prediction_source")
