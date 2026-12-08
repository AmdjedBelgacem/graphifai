"""Encrypt per-user secrets (a Kaggle key) at rest: Fernet with a key derived from ``JWT_SECRET``.

Rotating ``JWT_SECRET`` makes stored secrets unreadable; ``decrypt`` then raises ``SecretError`` and the
person is asked to enter the key again. Plain values are never logged or returned by the API.
"""
from __future__ import annotations

import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from app.core.config import settings


class SecretError(ValueError):
    pass


def _fernet() -> Fernet:
    digest = hashlib.sha256(("graphifai-secrets\x1f" + settings.JWT_SECRET).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except (InvalidToken, ValueError) as e:
        raise SecretError("The saved key can't be read any more; enter it again.") from e


# Values kept in columns that once held plain text (the AI provider keys) carry a prefix, so stored
# plain values from before encryption are recognised and still work until the migration seals them.
SEALED_PREFIX = "enc:v1:"


def is_sealed(value: str | None) -> bool:
    return bool(value) and value.startswith(SEALED_PREFIX)


def seal(value: str | None) -> str | None:
    """Encrypt for storage (None / "" stay as they are; an already sealed value is not sealed twice)."""
    if not value or is_sealed(value):
        return value
    return SEALED_PREFIX + encrypt(value)


def unseal(value: str | None) -> str | None:
    """The plain value: decrypts a sealed one, passes an old plain one through. Raises SecretError."""
    if not is_sealed(value):
        return value
    return decrypt(value[len(SEALED_PREFIX):])
