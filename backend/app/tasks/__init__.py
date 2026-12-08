import os
import sys

# Celery's prefork pool runs tasks in forked children. On macOS numpy and scipy use Apple's Accelerate, whose
# multi-threaded BLAS (Grand Central Dispatch) breaks in a forked child: the first matrix product big enough to
# be split across threads segfaults (seen in a competition's final refit, inside LogisticRegression.fit). One
# BLAS thread keeps it in the calling thread. It must be set before numpy loads Accelerate, so here, the first
# module the worker imports. Linux images use OpenBLAS, which survives fork, and are left alone.
if sys.platform == "darwin":
    os.environ.setdefault("VECLIB_MAXIMUM_THREADS", "1")

from app.tasks.celery_app import celery_app as celery  # noqa: F401
from app.tasks.analysis import analyze_dataset  # noqa: F401