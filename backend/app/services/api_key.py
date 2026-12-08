from __future__ import annotations

import uuid
from datetime import datetime, timedelta

import pytz
from sqlalchemy import select, update

from app.db.session import async_session_factory
from app.models.api_key import ApiKey


async def validate_api_key(raw_key: str) -> ApiKey | None:
    import hashlib
    key_hash = hashlib.sha256(raw_key.encode()).hexdigest()

    async with async_session_factory() as db:
        result = await db.execute(
            select(ApiKey).where(
                ApiKey.key_hash == key_hash,
                ApiKey.is_active == True,
            )
        )
        api_key = result.scalar_one_or_none()

        if not api_key:
            return None

        if api_key.expires_at and api_key.expires_at < datetime.now(pytz.UTC):
            return None

        await db.execute(
            update(ApiKey)
            .where(ApiKey.id == api_key.id)
            .values(last_used_at=datetime.now(pytz.UTC))
        )
        await db.commit()

        return api_key


RATE_LIMIT_WINDOW_SECONDS = 3600


async def consume_rate_limit(api_key: ApiKey) -> tuple[bool, int]:
    """Count one request against the key's hourly budget.

    Fixed one-hour window per key, stored in Redis. Returns (allowed,
    seconds_until_reset). If Redis is unreachable the request is allowed and
    a warning is logged, so a cache outage does not take serving down.
    """
    import logging

    import redis.asyncio as aioredis

    from app.core.config import settings

    if settings.hosted:  # no Redis there; the test deployment's callers are known people
        return True, RATE_LIMIT_WINDOW_SECONDS
    window = int(datetime.now(pytz.UTC).timestamp()) // RATE_LIMIT_WINDOW_SECONDS
    redis_key = f"ratelimit:apikey:{api_key.id}:{window}"
    reset_in = RATE_LIMIT_WINDOW_SECONDS - int(datetime.now(pytz.UTC).timestamp()) % RATE_LIMIT_WINDOW_SECONDS
    client = aioredis.from_url(settings.REDIS_URL, socket_connect_timeout=2, socket_timeout=2)
    try:
        async with client.pipeline(transaction=True) as pipe:
            pipe.incr(redis_key)
            pipe.expire(redis_key, RATE_LIMIT_WINDOW_SECONDS + 60)
            count, _ = await pipe.execute()
    except Exception:
        logging.getLogger(__name__).warning("API key rate limit check skipped: Redis unavailable", exc_info=True)
        return True, reset_in
    finally:
        await client.aclose()
    return int(count) <= int(api_key.rate_limit or 0), reset_in
