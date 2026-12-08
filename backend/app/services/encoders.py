"""Pretrained networks as pipeline branches: a convolutional network for images (ResNet-18,
ImageNet weights) and a transformer for text (DistilBERT).

``CnnImageFeatures`` / ``TransformerTextFeatures`` are drop-in alternatives to
``images.ImageFeatures`` / ``features.TextFeatures`` (same ``output_sources_`` contract, so
explanations map back to the raw column). Each turns a column into the network's embedding,
optionally after fine-tuning the network's last block on the training target
(``epochs`` > 0), then folds it into at most ``components`` numbers with PCA (seed 42).

Torch runs in a helper process (``encoders_worker``), never in this one: on macOS torch's
bundled OpenMP and the one LightGBM / XGBoost load crash when both are in one process, and a
Celery worker (a daemon) may not start ``multiprocessing`` children. The helper is a plain
subprocess spoken to over pipes; it embeds one item at a time at a fixed shape, single-threaded,
so every path gives the same numbers for the same input.

The pretrained weights are NOT in the model file (they are large and the same for every model);
they are read from ``PRETRAINED_DIR`` (``scripts/fetch_pretrained.py`` puts them there, the
Docker image does it at build time). Their sha256 is stored with the model, and loading fails
clearly if the files are missing or different. What a model learned (the fine-tuned block,
the PCA) is in the model file.
"""
from __future__ import annotations

import hashlib
import os
import pickle
import struct
import subprocess
import sys
import threading
from collections import OrderedDict
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

from app.services.images import _decode, _open, thumbnail

RANDOM_STATE = 42
RESNET = "resnet18.pth"
DISTILBERT = "distilbert"
IMAGE_SIZE = 112  # thumbnails are 64×64; ResNet features are stable from 112 up
TEXT_TOKENS = 128
DEFAULT_COMPONENTS = 32
IMAGE_ENCODERS = ("handmade", "resnet18")
TEXT_ENCODERS = ("tfidf", "distilbert")
_BACKEND = Path(__file__).resolve().parents[2]
WORKER_SCRIPT = str(Path(__file__).resolve().with_name("encoders_worker.py"))  # standalone: no app imports


class EncoderError(RuntimeError):
    pass


def pretrained_dir() -> Path:
    return Path(os.environ.get("PRETRAINED_DIR") or (_BACKEND / "pretrained"))  # scripts/fetch_pretrained.py


def _weights_file(kind: str) -> Path:
    base = pretrained_dir()
    return base / RESNET if kind == "image" else base / DISTILBERT / "model.safetensors"


_FINGERPRINTS: dict[str, str] = {}


def fingerprint(kind: str) -> str:
    """sha256 of the pretrained weights a model was built on."""
    path = _weights_file(kind)
    if not path.exists():
        raise EncoderError(f"The pretrained {'ResNet-18' if kind == 'image' else 'DistilBERT'} weights are missing "
                           f"from {pretrained_dir()}. Run scripts/fetch_pretrained.py.")
    key = f"{path}:{path.stat().st_mtime_ns}"
    if key not in _FINGERPRINTS:
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        _FINGERPRINTS[key] = h.hexdigest()
    return _FINGERPRINTS[key]


# ── the helper process ──────────────────────────────────────────────────────────

class _Worker:
    """One long-lived ``python encoders_worker.py``; length-prefixed pickles over pipes."""

    def __init__(self):
        self.proc: subprocess.Popen | None = None
        self.lock = threading.Lock()
        self.pid = None

    def _start(self):
        env = dict(os.environ, OMP_NUM_THREADS="1", MKL_NUM_THREADS="1", TOKENIZERS_PARALLELISM="false",
                   HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", TRANSFORMERS_VERBOSITY="error",
                   HF_HUB_DISABLE_PROGRESS_BARS="1", PRETRAINED_DIR=str(pretrained_dir()))
        self.proc = subprocess.Popen([sys.executable, WORKER_SCRIPT], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     env=env)
        self.pid = os.getpid()

    def call(self, op: str, **kwargs):
        with self.lock:
            if self.proc is None or self.proc.poll() is not None or self.pid != os.getpid():
                self._start()  # first use, after a crash, or in a forked child
            data = pickle.dumps((op, kwargs), protocol=pickle.HIGHEST_PROTOCOL)
            try:
                self.proc.stdin.write(struct.pack("<Q", len(data)) + data)
                self.proc.stdin.flush()
                head = self.proc.stdout.read(8)
                if len(head) < 8:
                    raise EOFError
                ok, value = pickle.loads(self.proc.stdout.read(struct.unpack("<Q", head)[0]))
            except (BrokenPipeError, EOFError) as exc:
                self.proc = None
                raise EncoderError("The network helper process stopped unexpectedly.") from exc
        if not ok:
            raise EncoderError(value)
        return value


_WORKER = _Worker()


def _call(op: str, **kwargs):
    return _WORKER.call(op, **kwargs)


# ── embeddings, cached by content ──────────────────────────────────────────────

_CACHE: OrderedDict = OrderedDict()
_CACHE_MAX = 50_000


def _embed(kind: str, items: list, tuned: bytes | None) -> np.ndarray:
    """One embedding per item (None items are skipped by the caller); cached so cross-validation,
    learning curves and permutation importance don't run the network again."""
    tag = hashlib.sha256(tuned).hexdigest() if tuned else "base"
    keys = [(kind, tag, hashlib.sha256(x if isinstance(x, bytes) else x.encode("utf-8")).hexdigest())
            for x in items]
    missing = {k: x for k, x in zip(keys, items) if k not in _CACHE}
    if missing:
        vecs = _call(f"{kind}_embed", items=list(missing.values()), tuned=tuned,
                     weights=str(_weights_file(kind)))
        for k, v in zip(missing, vecs):
            _CACHE[k] = v
            if len(_CACHE) > _CACHE_MAX:
                _CACHE.popitem(last=False)
    out = [_CACHE[k] for k in keys]
    for k in keys:
        _CACHE.move_to_end(k)
    return np.vstack(out) if out else np.empty((0, 0))


def _task_of(y) -> tuple[str, np.ndarray]:
    y = pd.Series(np.asarray(y).ravel())
    if pd.api.types.is_float_dtype(y) and y.nunique() > 20:
        v = y.to_numpy(dtype=float)
        return "regression", (v - v.mean()) / (v.std() or 1.0)
    codes, _ = pd.factorize(y.astype(str), sort=True)
    return "classification", codes


class _NetworkFeatures(BaseEstimator, TransformerMixin):
    kind = ""
    suffix = ""

    def __init__(self, components: int = DEFAULT_COMPONENTS, epochs: int = 0):
        self.components = components
        self.epochs = epochs

    # items: what the network reads (bytes for images, str for text); None = unreadable/empty
    def _items(self, values) -> list:
        raise NotImplementedError

    def _vectors(self, values) -> np.ndarray:
        items = self._items(values)
        good = [i for i, x in enumerate(items) if x is not None]
        dim = None
        out = None
        if good:
            emb = _embed(self.kind, [items[i] for i in good], self.tuned_)
            dim = emb.shape[1]
            out = np.empty((len(items), dim))
            out[good] = emb
        if out is None:
            out = np.empty((len(items), len(self.fill_))) if hasattr(self, "fill_") else np.zeros((len(items), 0))
        bad = [i for i, x in enumerate(items) if x is None]
        if bad and hasattr(self, "fill_"):
            out[bad] = self.fill_
        return out

    def fit(self, X, y=None):
        from sklearn.decomposition import PCA

        df = pd.DataFrame(X)
        if df.shape[1] != 1:
            raise EncoderError("One column per network branch.")
        self.columns_ = [str(df.columns[0])]
        self.weights_sha256_ = fingerprint(self.kind)
        self.tuned_ = None
        values = df.iloc[:, 0].tolist()
        if self.epochs and y is not None:
            items = self._items(values)
            keep = [i for i, x in enumerate(items) if x is not None]
            task, target = _task_of(np.asarray(y)[keep])
            self.tuned_ = _call(f"{self.kind}_finetune", items=[items[i] for i in keep], y=target, task=task,
                                epochs=int(self.epochs), seed=RANDOM_STATE, weights=str(_weights_file(self.kind)))
        items = self._items(values)
        good = [x for x in items if x is not None]
        if not good:
            raise EncoderError(f"Column '{self.columns_[0]}' has nothing the network can read.")
        emb = _embed(self.kind, good, self.tuned_)
        self.fill_ = emb.mean(0)
        full = self._vectors(values)
        n = max(1, min(int(self.components), full.shape[0] - 1, full.shape[1]))
        self.pca_ = PCA(n_components=n, random_state=RANDOM_STATE).fit(full)
        self.n_features_in_ = 1
        self.output_sources_ = self.columns_ * n
        return self

    def check_weights(self):
        found = fingerprint(self.kind)
        if found != self.weights_sha256_:
            raise EncoderError("The pretrained weights on this server differ from the ones this model was "
                               "trained with; predictions would not match. Restore the original files.")

    def transform(self, X):
        df = pd.DataFrame(X)
        return self.pca_.transform(self._vectors(df.iloc[:, 0].tolist()))

    def get_feature_names_out(self, input_features=None):
        return np.array([f"{self.columns_[0]}__{self.suffix}_{i + 1}" for i in range(self.pca_.n_components_)],
                        dtype=object)


class CnnImageFeatures(_NetworkFeatures):
    """ResNet-18 (ImageNet) embedding of an image column: the 512 numbers before the classifier,
    from the image as a 64×64 thumbnail (the stored form) resized to 112×112."""

    kind = "image"
    suffix = "cnn"

    def _items(self, values) -> list:
        out = []
        for v in values:
            raw = _decode(v)
            if raw is None or _open(v) is None:
                out.append(None)
                continue
            # The same 64×64 thumbnail training stored, whatever size the request sent.
            out.append(_decode(thumbnail(raw)))
        return out


class TransformerTextFeatures(_NetworkFeatures):
    """DistilBERT embedding of a text column: the mean of the last layer over the words
    (first 128 tokens). Blank text gives the training texts' average."""

    kind = "text"
    suffix = "bert"

    def _items(self, values) -> list:
        out = []
        for v in values:
            s = "" if v is None or (isinstance(v, float) and np.isnan(v)) else str(v).strip()
            out.append(s or None)
        return out


def network_estimators(est) -> list[_NetworkFeatures]:
    """Network branches inside a fitted pipeline (to check their weights at load time)."""
    found = []
    pre = getattr(est, "named_steps", {}).get("preprocessor") if hasattr(est, "named_steps") else None
    for _, tr, _ in getattr(pre, "transformers_", []) or []:
        steps = getattr(tr, "steps", None) or [(None, tr)]
        found += [s for _, s in steps if isinstance(s, _NetworkFeatures)]
    return found
