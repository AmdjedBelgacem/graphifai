"""Encrypt the AI provider keys already stored (users.llm_api_key, users.llm_configs[].api_key)

New keys are sealed when saved (app/core/secrets.py: "enc:v1:" + Fernet keyed from JWT_SECRET); this seals
the plain ones saved before. Running it twice changes nothing. Downgrade decrypts them again (a key that
can't be decrypted with the current JWT_SECRET is dropped: it could not be used anyway).

Revision ID: 5c0e0a000006
Revises: 5c0e0a000005
Create Date: 2026-12-08 18:00:00.000000
"""
import json
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "5c0e0a000006"
down_revision: Union[str, None] = "5c0e0a000005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _rewrite(change) -> None:
    conn = op.get_bind()
    rows = conn.execute(sa.text("SELECT id, llm_api_key, llm_configs FROM users "
                                "WHERE llm_api_key IS NOT NULL OR llm_configs IS NOT NULL")).all()
    for user_id, key, configs in rows:
        new_key = change(key)
        new_configs = configs
        if isinstance(configs, list):
            new_configs = [{**c, "api_key": change(c.get("api_key"))} if isinstance(c, dict) else c for c in configs]
        if new_key != key or new_configs != configs:
            conn.execute(sa.text("UPDATE users SET llm_api_key = :key, llm_configs = CAST(:configs AS JSONB) "
                                 "WHERE id = :id"),
                         {"key": new_key, "configs": json.dumps(new_configs) if new_configs is not None else None,
                          "id": user_id})


def upgrade() -> None:
    from app.core.secrets import seal

    _rewrite(seal)


def downgrade() -> None:
    from app.core.secrets import SecretError, unseal

    def open_(value):
        try:
            return unseal(value)
        except SecretError:
            return None

    _rewrite(open_)
