from __future__ import annotations

from fastapi import FastAPI, Request
import time
import logging

logger = logging.getLogger("graphifai.middleware")


async def audit_middleware(request: Request, call_next):
    start_time = time.time()
    response = await call_next(request)
    process_time = time.time() - start_time
    logger.info(
        "%s %s %s %.3fms",
        request.method,
        request.url.path,
        response.status_code,
        process_time * 1000,
    )
    return response
