"""Kaggle: a person's encrypted API credentials; a competition's Kaggle source and submissions

Revision ID: 5c0e0a000005
Revises: 5c0e0a000004
Create Date: 2026-12-08 14:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "5c0e0a000005"
down_revision: Union[str, None] = "5c0e0a000004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("kaggle_credentials", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("kaggle_username", sa.String(64), nullable=True))
    op.add_column("competitions", sa.Column("kaggle", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("competitions", "kaggle")
    op.drop_column("users", "kaggle_username")
    op.drop_column("users", "kaggle_credentials")
