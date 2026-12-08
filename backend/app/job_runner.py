"""Run one background job in this process (the hosted worker starts it as a child process).

usage: python -m app.job_runner '{"job": "train_model", "args": ["<id>"], "kwargs": {}}'
"""
from __future__ import annotations

import json
import sys


def main() -> int:
    payload = json.loads(sys.argv[1])
    import importlib

    import app.tasks  # noqa: F401  (sets the BLAS thread limit first on macOS)
    from app.tasks.celery_app import celery_app

    for module in celery_app.conf.include:  # registers every task
        importlib.import_module(module)

    celery_app.tasks[payload["job"]](*payload.get("args", []), **payload.get("kwargs", {}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
