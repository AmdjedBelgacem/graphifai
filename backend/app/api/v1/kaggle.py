"""Your Kaggle connection (``/auth/me/kaggle``): save, check, remove your own API credentials.

The key is checked with Kaggle before it is saved, stored encrypted (``app.core.secrets``) and never sent
back. Competitions use it to import a Kaggle competition and to submit (``api/v1/competitions.py``).
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.secrets import SecretError, decrypt, encrypt
from app.db.session import get_db
from app.models.user import User
from app.services import kaggle as K

router = APIRouter()


class KaggleConnectBody(BaseModel):
    token: str | None = Field(None, max_length=512, description="A Kaggle API token (KGAT_…)")
    username: str | None = Field(None, max_length=64)
    key: str | None = Field(None, max_length=256, description="The API key from kaggle.json")
    kaggle_json: str | None = Field(None, max_length=1024, description="The contents of kaggle.json")


def _status(user: User) -> dict:
    connected = bool(user.kaggle_credentials)
    kind = None
    if connected:
        try:
            kind = K.Credentials.from_json(decrypt(user.kaggle_credentials)).kind
        except (SecretError, ValueError, TypeError):
            return {"connected": False, "username": user.kaggle_username, "kind": None,
                    "problem": "The saved key can't be read any more; enter it again."}
    return {"connected": connected, "username": user.kaggle_username, "kind": kind, "problem": None}


def user_credentials(user: User) -> K.Credentials:
    """The person's own Kaggle credentials, or a 400 that says where to add them."""
    if not user.kaggle_credentials:
        raise HTTPException(status_code=400, detail="Connect your Kaggle account first: Settings → Kaggle.")
    try:
        return K.Credentials.from_json(decrypt(user.kaggle_credentials))
    except (SecretError, ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Your saved Kaggle key can't be read any more; enter it again in "
                                                    "Settings → Kaggle.")


@router.get("", summary="Whether your Kaggle account is connected (the key is never returned)")
async def get_connection(user: User = Depends(get_current_user)) -> dict:
    return _status(user)


@router.put("", summary="Check your Kaggle credentials with Kaggle, then save them encrypted")
async def connect(body: KaggleConnectBody, user: User = Depends(get_current_user),
                  db: AsyncSession = Depends(get_db)) -> dict:
    try:
        creds = K.parse_credentials(username=body.username, key=body.key, token=body.token, kaggle_json=body.kaggle_json)
        await run_in_threadpool(K.verify, creds)
    except K.KaggleError as e:
        raise HTTPException(status_code=422, detail=str(e))
    user.kaggle_credentials = encrypt(creds.to_json())
    user.kaggle_username = creds.username
    await db.commit()
    await db.refresh(user)
    return _status(user)


@router.delete("", summary="Forget your Kaggle credentials")
async def disconnect(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict:
    user.kaggle_credentials = None
    user.kaggle_username = None
    await db.commit()
    await db.refresh(user)
    return _status(user)
