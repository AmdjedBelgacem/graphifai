"""add username column

Revision ID: 44d3ed266603
Revises: 0001
Create Date: 2026-06-21 21:07:30.063296
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '44d3ed266603'
down_revision: Union[str, None] = '0001'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('username', sa.String(length=64), nullable=True))
    op.execute(
        "UPDATE users SET username = LOWER(SPLIT_PART(email, '@', 1)) || '_' || md5(id::text)::char(4) "
        "WHERE username IS NULL OR username = ''"
    )
    op.alter_column('users', 'username', nullable=False)
    op.create_index(op.f('ix_users_username'), 'users', ['username'], unique=True)


def downgrade() -> None:
    op.drop_index(op.f('ix_users_username'), table_name='users')
    op.drop_column('users', 'username')
