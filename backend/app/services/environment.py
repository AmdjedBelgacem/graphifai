"""Library versions a model was trained with, and a check when it is loaded again.

A model file pickled by one scikit-learn version may load under another and quietly
predict differently. Every artifact records the versions below; loading compares them
with the running ones and reports what differs.
"""
from __future__ import annotations

import platform

PACKAGES = ("scikit-learn", "numpy", "pandas", "scipy", "xgboost", "lightgbm", "shap", "cloudpickle",
            "torch", "torchvision", "transformers")


def _version(package: str) -> str | None:
    from importlib.metadata import PackageNotFoundError, version

    try:
        return version(package)
    except PackageNotFoundError:
        return None


def environment() -> dict:
    return {"python": platform.python_version(), "packages": {p: _version(p) for p in PACKAGES}}


def mismatches(recorded: dict | None) -> list[dict]:
    """Packages whose major.minor differs from the recorded ones (patch releases don't change models)."""
    if not recorded:
        return []
    out = []
    for package, then in (recorded.get("packages") or {}).items():
        now = _version(package)
        if then and now and then.split(".")[:2] != now.split(".")[:2]:
            out.append({"package": package, "trained_with": then, "running": now})
    return out
