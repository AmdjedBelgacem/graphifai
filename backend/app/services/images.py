"""Images as table columns: a zip of class folders becomes a dataset, and ``ImageFeatures`` turns an
image column into numbers inside the one sklearn Pipeline (so training, every prediction path,
SHAP and the notebook treat images like any other column).

Storage: each image is a 64x64 RGB PNG thumbnail, base64-encoded, in an ``image`` column
(``label`` = its folder, ``file`` = its path in the zip). A prediction sends the same: base64
PNG/JPEG bytes or a ``data:image/...;base64,`` URL, any size.

Features (hand-made, no neural network; the Docker image has no torch, see docs/scorecard.md):

* colour: an 8-bin histogram of each of hue, saturation and value (24 numbers);
* shape and texture: a histogram of oriented gradients, 9 orientations in each cell of a 4x4
  grid on the 32x32 grey image, magnitude-weighted and L2-normalised per cell (144 numbers);
* layout: the 8x8 grey thumbnail (64 numbers).

That separates images by colour, texture, simple shapes and layout (documents, product photos,
defects on a fixed background, sketches); it is far below a convolutional network on natural
photos where the object can be anywhere, at any scale.
"""
from __future__ import annotations

import base64
import binascii
import io
import posixpath
import zipfile

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

THUMB = 64
GRID = 4
ORIENTATIONS = 9
HUE_BINS = 8
LAYOUT = 8
MAX_IMAGES = 5000
MAX_ZIP_BYTES = 200 * 1024 * 1024
MAX_IMAGE_BYTES = 20 * 1024 * 1024
EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp", ".tif", ".tiff"}
_MAGIC = (b"\x89PNG", b"\xff\xd8\xff", b"GIF8", b"BM", b"RIFF", b"II*\x00", b"MM\x00*")


class ImageError(ValueError):
    """A zip or an image that can't be used: the message says why."""


def _decode(value) -> bytes | None:
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return None
    if isinstance(value, (bytes, bytearray)):
        return bytes(value)
    text = str(value).strip()
    if text.startswith("data:"):
        text = text.split(",", 1)[-1]
    try:
        return base64.b64decode(text, validate=False)
    except (binascii.Error, ValueError):
        return None


def _open(value):
    from PIL import Image

    raw = _decode(value)
    if not raw:
        return None
    try:
        img = Image.open(io.BytesIO(raw))
        img.load()
        return img.convert("RGB")
    except Exception:
        return None


def looks_like_images(values: pd.Series, sample: int = 20) -> bool:
    """True when (almost) every non-empty value is base64 image bytes or an image data URL."""
    vals = values.dropna()
    if vals.empty or not (vals.map(type) == str).all():
        return False
    vals = vals.head(sample)
    if vals.str.len().min() < 64:
        return False
    hits = 0
    for v in vals:
        if v.startswith("data:image") or (_decode(v[:64]) or b"").startswith(_MAGIC):
            hits += 1
    return hits >= 0.9 * len(vals)


def thumbnail(raw: bytes) -> str:
    """The 64x64 RGB PNG (base64) the platform stores for an image (aspect kept, padded)."""
    from PIL import Image

    img = Image.open(io.BytesIO(raw))
    img.load()
    img = img.convert("RGB")
    img.thumbnail((THUMB, THUMB))
    canvas = Image.new("RGB", (THUMB, THUMB), (0, 0, 0))
    canvas.paste(img, ((THUMB - img.width) // 2, (THUMB - img.height) // 2))
    out = io.BytesIO()
    canvas.save(out, format="PNG", optimize=True)
    return base64.b64encode(out.getvalue()).decode()


def zip_to_frame(content: bytes) -> pd.DataFrame:
    """A zip whose folders are the classes (``cat/1.jpg``, ``dog/2.png``; one extra top folder is
    fine) as a table: ``image`` (base64 PNG thumbnail), ``label`` (folder), ``file``.
    Nothing is written to disk; unreadable files are skipped and counted."""
    if len(content) > MAX_ZIP_BYTES:
        raise ImageError(f"The zip is larger than {MAX_ZIP_BYTES // (1024 * 1024)} MB.")
    try:
        archive = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile:
        raise ImageError("The file is not a valid zip archive.")
    entries = []
    for info in archive.infolist():
        name = info.filename.replace("\\", "/")
        parts = [p for p in name.split("/") if p]
        if info.is_dir() or not parts or any(p.startswith(".") or p == "__MACOSX" for p in parts):
            continue
        if posixpath.splitext(parts[-1])[1].lower() not in EXTENSIONS:
            continue
        if info.file_size > MAX_IMAGE_BYTES:
            continue
        entries.append((parts, info))
    if not entries:
        raise ImageError("No images found (png, jpg, gif, bmp, webp, tif) in the zip.")
    # Drop one shared top folder (zip of "photos/" containing the class folders).
    while all(len(p) > 2 for p, _ in entries) and len({p[0] for p, _ in entries}) == 1:
        entries = [(p[1:], i) for p, i in entries]
    if any(len(p) < 2 for p, _ in entries):
        raise ImageError("Put each image in a folder named after its class, e.g. cat/1.jpg and dog/2.jpg.")
    if len(entries) > MAX_IMAGES:
        raise ImageError(f"{len(entries)} images; at most {MAX_IMAGES} are supported.")
    rows, skipped = [], 0
    for parts, info in sorted(entries, key=lambda e: e[1].filename):
        try:
            rows.append({"image": thumbnail(archive.read(info)), "label": parts[-2], "file": "/".join(parts)})
        except Exception:
            skipped += 1
    if not rows:
        raise ImageError("None of the images could be read.")
    df = pd.DataFrame(rows)
    if df["label"].nunique() < 2:
        raise ImageError("Only one class folder found: image classification needs at least two.")
    df.attrs["skipped"] = skipped
    return df


def _hog(gray: np.ndarray) -> np.ndarray:
    gy, gx = np.gradient(gray)
    mag = np.hypot(gx, gy)
    ang = np.mod(np.arctan2(gy, gx), np.pi)  # unsigned orientation
    bins = np.minimum((ang / np.pi * ORIENTATIONS).astype(int), ORIENTATIONS - 1)
    size = gray.shape[0] // GRID
    out = []
    for i in range(GRID):
        for j in range(GRID):
            sl = (slice(i * size, (i + 1) * size), slice(j * size, (j + 1) * size))
            h = np.bincount(bins[sl].ravel(), weights=mag[sl].ravel(), minlength=ORIENTATIONS)
            out.append(h / (np.linalg.norm(h) + 1e-6))
    return np.concatenate(out)


def image_vector(img) -> np.ndarray:
    hsv = np.asarray(img.convert("HSV").resize((32, 32)), dtype=float) / 255.0
    colour = np.concatenate([np.histogram(hsv[..., k], bins=HUE_BINS, range=(0, 1))[0] / (32 * 32) for k in range(3)])
    gray = np.asarray(img.convert("L").resize((32, 32)), dtype=float) / 255.0
    layout = np.asarray(img.convert("L").resize((LAYOUT, LAYOUT)), dtype=float).ravel() / 255.0
    return np.concatenate([colour, _hog(gray), layout])


FEATURE_NAMES = (
    [f"{ch}_{b}" for ch in ("hue", "saturation", "brightness") for b in range(HUE_BINS)]
    + [f"edges_r{i}c{j}_o{o}" for i in range(GRID) for j in range(GRID) for o in range(ORIENTATIONS)]
    + [f"pixel_{i}_{j}" for i in range(LAYOUT) for j in range(LAYOUT)]
)


class ImageFeatures(BaseEstimator, TransformerMixin):
    """Image columns (base64 bytes / data URLs) as colour, edge-orientation and layout numbers.
    An empty or unreadable image gives the training images' average vector."""

    def fit(self, X, y=None):
        df = pd.DataFrame(X)
        self.columns_ = [str(c) for c in df.columns]
        self.means_ = {}
        for col, values in zip(self.columns_, (df[c] for c in df.columns)):
            vecs = [v for v in (self._vec(x) for x in values) if v is not None]
            self.means_[col] = np.mean(vecs, axis=0) if vecs else np.zeros(len(FEATURE_NAMES))
        self.n_features_in_ = df.shape[1]
        self.output_sources_ = [c for c in self.columns_ for _ in FEATURE_NAMES]
        return self

    @staticmethod
    def _vec(value):
        img = _open(value)
        return None if img is None else image_vector(img)

    def transform(self, X):
        df = pd.DataFrame(X)
        df.columns = self.columns_
        blocks = []
        for col in self.columns_:
            rows = [self._vec(v) for v in df[col]]
            blocks.append(np.vstack([r if r is not None else self.means_[col] for r in rows])
                          if len(rows) else np.empty((0, len(FEATURE_NAMES))))
        return np.hstack(blocks) if blocks else np.empty((len(df), 0))

    def get_feature_names_out(self, input_features=None):
        return np.array([f"{c}__{n}" for c in self.columns_ for n in FEATURE_NAMES], dtype=object)
