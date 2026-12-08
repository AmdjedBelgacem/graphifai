"""datasets.parent_dataset_id + datasets.recipe: prepared datasets remember where they came from

Revision ID: 5c0e0a000001
Revises: e7a1a7000001
Create Date: 2026-12-07 12:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "5c0e0a000001"
down_revision: Union[str, None] = "e7a1a7000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("datasets", sa.Column("parent_dataset_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key("fk_datasets_parent", "datasets", "datasets", ["parent_dataset_id"], ["id"], ondelete="SET NULL")
    op.add_column("datasets", sa.Column("recipe", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("datasets", "recipe")
    op.drop_constraint("fk_datasets_parent", "datasets", type_="foreignkey")
    op.drop_column("datasets", "parent_dataset_id")
