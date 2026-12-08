import json
import asyncio
import logging
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from app.core.config import settings
from app.api.deps import get_current_user
from app.models.user import User

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/workspaces/progress", tags=["Training Progress"])


async def _progress_event_generator(model_id: str):
    """Yields SSE events from Redis pub/sub channel for a model's training progress."""
    import redis.asyncio as aioredis

    channel = f"training:progress:{model_id}"
    r = None
    try:
        r = aioredis.from_url(
            settings.CELERY_BROKER_URL,
            decode_responses=True,
            socket_connect_timeout=2,
            socket_timeout=2,
        )
        pubsub = r.pubsub()
        await pubsub.subscribe(channel)

        yield "event: connected\ndata: {}\n\n"

        timeout = settings.TRAINING_PROGRESS_TIMEOUT or 3600
        start = asyncio.get_event_loop().time()

        while True:
            if asyncio.get_event_loop().time() - start > timeout:
                yield "event: timeout\ndata: {}\n\n"
                break

            try:
                message = await asyncio.wait_for(pubsub.get_message(ignore_subscribe_messages=True), timeout=30.0)
            except asyncio.TimeoutError:
                yield f"event: heartbeat\ndata: {json.dumps({'ts': asyncio.get_event_loop().time()})}\n\n"
                continue

            if message and message.get("type") == "message":
                data = message.get("data", "")
                yield f"data: {data}\n\n"
                parsed = json.loads(data)
                if parsed.get("status") in ("completed", "failed"):
                    break

    except Exception as e:
        logger.warning(f"SSE progress error for {model_id}: {e}")
        yield f"event: error\ndata: {json.dumps({'error': str(e)})}\n\n"
    finally:
        if r:
            try:
                await r.aclose()
            except Exception:
                pass


@router.get("/{model_id}")
async def stream_training_progress(
    model_id: str,
    user: User = Depends(get_current_user),
):
    """SSE endpoint that streams training progress events for a given model."""
    if settings.hosted:
        # No Redis on the hosted deployment, and a stream would keep a function running for up to
        # an hour; the pages read progress from the model record instead.
        raise HTTPException(status_code=410, detail="Live progress isn't available on this deployment.")
    return StreamingResponse(
        _progress_event_generator(model_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
