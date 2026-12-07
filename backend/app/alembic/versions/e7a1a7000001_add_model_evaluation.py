"""add models.evaluation (full held-out evaluation, baseline, CV, conformal ranges)

Revision ID: e7a1a7000001
Revises: d5c1ea000001
Create Date: 2026-12-07 10:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "e7a1a7000001"
down_revision: Union[str, None] = "d5c1ea000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("models", sa.Column("evaluation", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("models", "evaluation")
