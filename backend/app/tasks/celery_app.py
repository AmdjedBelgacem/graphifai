from __future__ import annotations

from celery import Celery

from app.core.config import settings

celery_app = Celery(
    "graphifai",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
    include=[
        "app.tasks.analysis",
        "app.tasks.training",
        "app.tasks.prediction",
        "app.tasks.schedules",
        "app.tasks.competition",
        "app.tasks.kaggle",
        "app.tasks.watchdog",
    ],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_time_limit=3600,
    task_soft_time_limit=3300,
    # Recycle fork children often: long-lived children accumulate OpenMP /
    # asyncio / aiobotocore state that can SIGSEGV after forks (incident
    # Aug 2026: 144k WorkerLostErrors over ~6h until a clean restart).
    worker_max_tasks_per_child=10,
    worker_prefetch_multiplier=1,
    task_acks_late=True,
    # CRITICAL: never requeue tasks lost to a worker SIGSEGV. With
    # reject_on_worker_lost=True, a poison task (e.g. one whose model load
    # segfaults the child) is instantly requeued forever — a hot loop that
    # starves every other task and forks thousands of children. Lost tasks
    # are dropped rather than retried.
    task_reject_on_worker_lost=False,
    task_default_queue="default",
    result_expires=86400,
)

# Celery Beat (run `celery -A app.tasks.celery_app beat`) checks the pipeline schedules every
# minute; app/tasks/schedules.py claims each due one so it runs exactly once. It also fails runs
# whose worker is gone (app/tasks/watchdog.py), since lost tasks are dropped (see above).
celery_app.conf.beat_schedule = {
    "run-due-schedules": {"task": "run_due_schedules", "schedule": 60.0},
    "fail-lost-runs": {"task": "fail_lost_runs", "schedule": 60.0},
}
