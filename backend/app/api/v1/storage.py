from __future__ import annotations

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response

from app.services.storage import StorageService

router = APIRouter(tags=["Storage"])


@router.get("/storage/{key:path}")
async def serve_file(key: str):
    storage = StorageService()
    try:
        data = await storage.download(key)
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="File not found")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

    content_type = "application/octet-stream"
    if key.endswith(".png"):
        content_type = "image/png"
    elif key.endswith((".jpg", ".jpeg")):
        content_type = "image/jpeg"
    elif key.endswith(".gif"):
        content_type = "image/gif"
    elif key.endswith(".webp"):
        content_type = "image/webp"
    elif key.endswith(".json"):
        content_type = "application/json"
    elif key.endswith(".csv"):
        content_type = "text/csv"
    elif key.endswith(".pkl"):
        content_type = "application/octet-stream"

    return Response(content=data, media_type=content_type)
