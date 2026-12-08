"""Start a background job: Celery locally, a Vercel Queue on the hosted deployment.

Every place that starts work calls ``await enqueue(task, *args)`` with the Celery task object.
Locally that is ``task.delay(*args)``, exactly as before. On Vercel there is no worker process:
the job's name and arguments go to the ``graphifai-jobs`` topic, and ``app.vercel_worker`` (a
queue-triggered function) runs the same task body in a child process with a time limit
(``settings.JOB_TIME_LIMIT``), so a job either finishes or is marked failed.

Commit the record before calling this: the worker may start before the request returns.
"""
from __future__ import annotations

from app.core.config import settings

TOPIC = "graphifai-jobs"

# task name -> (watchdog kind, index of the record id in args) — used to fail a job that overran.
RECORDS = {
    "analyze_dataset": ("dataset", 0),
    "train_model": ("model", 0),
    "run_batch_prediction": ("batch", 0),
    "run_competition": ("competition", 0),
    "import_kaggle_competition": ("import", 0),
}


async def enqueue(task, *args, **kwargs) -> None:
    if not settings.hosted:
        task.delay(*args, **kwargs)
        return
    if task.name not in RECORDS:
        raise ValueError(f"{task.name} can't run on the hosted deployment")
    from vercel.queue import send

    await send(TOPIC, {"job": task.name, "args": [str(a) for a in args],
                       "kwargs": {k: (None if v is None else str(v)) for k, v in kwargs.items()}})
