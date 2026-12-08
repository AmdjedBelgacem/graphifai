"""MLflow, or a stand-in that records nothing when MLflow isn't installed.

Local and Docker installs have MLflow (requirements.txt) and log every training run. The hosted
deployment leaves it out: it is large, and a function's disk is thrown away after each call, so
there would be nowhere to keep the runs. Training calls the same functions either way.
"""
from __future__ import annotations

import types


try:
    import mlflow  # noqa: F401
    import mlflow.sklearn  # noqa: F401

    HAS_MLFLOW = True
except ImportError:
    HAS_MLFLOW = False


class _Run:
    def __init__(self):
        self.info = types.SimpleNamespace(run_id=None)


class _NullMlflow:
    """The part of mlflow's API that training uses; every call does nothing."""

    def __init__(self):
        self._run = None
        self.sklearn = types.SimpleNamespace(log_model=lambda *a, **k: None, autolog=lambda *a, **k: None)

    def active_run(self):
        return self._run

    def start_run(self, *a, **k):
        self._run = _Run()
        return self._run

    def end_run(self, *a, **k):
        self._run = None

    def __getattr__(self, name):  # set_tracking_uri, log_param(s), log_metric(s), log_dict, …
        if name.startswith("set_") or name.startswith("log_"):
            return lambda *a, **k: None
        raise AttributeError(name)


if HAS_MLFLOW:
    import mlflow as tracker  # noqa: F811
else:
    tracker = _NullMlflow()
