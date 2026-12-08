"""The hosted deployment's background worker: a Vercel Queue push subscriber.

Vercel builds this module into a private, queue-triggered function (``[[tool.vercel.subscribers]]
entrypoint = "app.vercel_worker"`` in the deploy pyproject). Each message is one job sent by
``app.services.jobs.enqueue``. The job runs in a child process (``python -m app.job_runner``):
Vercel stops a function at 300 s without warning, so the child gets ``JOB_TIME_LIMIT`` seconds
and is killed when it overruns, and this process then marks the record failed with a plain
reason. Jobs run one at a time (an instance has one CPU; two jobs at once each run at half speed)
and are never redelivered: a lost job is failed, not repeated.

Not used locally (Celery runs the same tasks there).
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import subprocess
import sys
import uuid
from datetime import datetime, timezone

from vercel.queue import Message, subscribe

from app.core.config import settings
from app.services.jobs import RECORDS, TOPIC

logger = logging.getLogger(__name__)

TIMEOUT = ("This took longer than the {limit} seconds a job may run on this test deployment, so it was "
           "stopped. Try a smaller file, fewer columns or a shorter time budget.")
CRASHED = "The job stopped unexpectedly before it finished (exit code {code}). Nothing from this run was kept."


def _child_env() -> dict:
    env = dict(os.environ)
    # The function's own files are read-only; libraries that cache to disk get /tmp.
    for var, path in (("MPLCONFIGDIR", "/tmp/matplotlib"), ("NUMBA_CACHE_DIR", "/tmp/numba"),
                      ("HOME", "/tmp"), ("XDG_CACHE_HOME", "/tmp/.cache")):
        env.setdefault(var, path)
    # The queue's credentials come with this request; a job that starts another (a Kaggle import
    # analyses its files) sends from the child, which only sees the environment.
    try:
        from vercel.oidc.token import get_vercel_oidc_token_from_context

        env["VERCEL_OIDC_TOKEN"] = get_vercel_oidc_token_from_context()
    except Exception:
        logger.warning("No OIDC token to hand to the job; it can't start other jobs", exc_info=True)
    return env


def run_child(payload: dict, limit: int, env: dict) -> str | None:
    """Run the job; None when it finished, else the reason it didn't."""
    try:
        done = subprocess.run([sys.executable, "-m", "app.job_runner", json.dumps(payload)],
                              timeout=limit, env=env)
    except subprocess.TimeoutExpired:
        return TIMEOUT.format(limit=limit)
    return None if done.returncode == 0 else CRASHED.format(code=done.returncode)


async def _mark_failed(payload: dict, reason: str) -> None:
    from app.db.session import create_async_session
    from app.tasks.watchdog import Running, _fail

    kind, index = RECORDS[payload["job"]]
    record_id = str(uuid.UUID(payload["args"][index]))
    now = datetime.now(timezone.utc)
    async with create_async_session()() as db:
        if await _fail(db, Running(kind, record_id, now), now, reason):
            await db.commit()


@subscribe(topic=TOPIC, max_attempts=1, max_concurrency=1)
async def run_job(message: Message[dict[str, object]]) -> None:
    payload = dict(message.payload)
    if payload.get("job") not in RECORDS:
        logger.error("Unknown job %r", payload.get("job"))
        return
    logger.warning("Job %s %s (delivery %s)", payload["job"], payload.get("args"), message.metadata.delivery_count)
    reason = await asyncio.to_thread(run_child, payload, settings.JOB_TIME_LIMIT, _child_env())
    if reason:
        logger.warning("Job %s failed: %s", payload["job"], reason)
        await _mark_failed(payload, reason)
