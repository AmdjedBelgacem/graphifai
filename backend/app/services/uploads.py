"""Files the browser sends straight to storage (hosted deployment).

A Vercel function accepts at most 4.5 MB per request, so on the hosted deployment the page asks
for a signed upload URL (``POST …/datasets/upload-url``), PUTs the file to Supabase Storage, then
sends only the returned key to the usual upload endpoint, which reads the file back from storage.
Keys are made here, under ``uploads/<workspace id>/``, and an endpoint accepts only keys under its
own workspace, so nobody can point an upload at another workspace's files.
"""
from __future__ import annotations

import re
import uuid

from fastapi import HTTPException

from app.core.config import settings

PREFIX = "uploads"


def safe_name(filename: str) -> str:
    base = (filename or "upload.csv").replace("\\", "/").rsplit("/", 1)[-1]
    base = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._") or "upload.csv"
    return base[:120]


def new_key(workspace_id: uuid.UUID, filename: str) -> str:
    return f"{PREFIX}/{workspace_id}/{uuid.uuid4().hex}/{safe_name(filename)}"


def check_key(workspace_id: uuid.UUID, key: str) -> str:
    parts = (key or "").split("/")
    if (len(parts) != 4 or parts[0] != PREFIX or parts[1] != str(workspace_id)
            or not re.fullmatch(r"[0-9a-f]{32}", parts[2]) or parts[3] != safe_name(parts[3])):
        raise HTTPException(status_code=422, detail="Unknown upload: send the file again.")
    return key


def filename_of(key: str) -> str:
    return key.rsplit("/", 1)[-1]


async def read(workspace_id: uuid.UUID, key: str) -> bytes:
    from app.services.storage import StorageService

    check_key(workspace_id, key)
    try:
        content = await StorageService().download(key)
    except FileNotFoundError:
        raise HTTPException(status_code=422, detail="The uploaded file wasn't found: send it again.")
    if len(content) > settings.SUPABASE_MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"Files can be at most {settings.SUPABASE_MAX_UPLOAD_MB} MB here.")
    return content


async def signed_url(workspace_id: uuid.UUID, filename: str) -> dict:
    from app.services.storage import SupabaseStorage

    if not settings.hosted:
        raise HTTPException(status_code=404, detail="Upload the file to the upload endpoint directly.")
    key = new_key(workspace_id, filename)
    return {"upload_url": await SupabaseStorage().signed_upload(key), "upload_key": key,
            "max_mb": settings.SUPABASE_MAX_UPLOAD_MB}
