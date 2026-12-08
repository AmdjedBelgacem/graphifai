"""Scorecard row 16 (docs/scorecard.md): text topics and image classification through the one pipeline."""
from __future__ import annotations

import base64
import io
import uuid
import zipfile

import numpy as np
import pandas as pd
import pytest
from PIL import Image, ImageDraw

from app.models.dataset import Dataset, JobStatus
from app.models.model import ModelTask
from app.services import images as I
from tests.test_inference_e2e import FakeStorage, _key, _train, _url, fake_key, wiring  # noqa: F401

KINDS = ("circle", "square", "stripes")


def _picture(kind: str, rng, fmt: str = "PNG") -> bytes:
    """A shape of random size, place and colour on a random light background."""
    w, h = (int(v) for v in rng.integers(80, 160, 2))
    img = Image.new("RGB", (w, h), tuple(int(x) for x in rng.integers(200, 256, 3)))
    d = ImageDraw.Draw(img)
    cx, cy = int(rng.integers(w // 4, 3 * w // 4)), int(rng.integers(h // 4, 3 * h // 4))
    r = int(rng.integers(12, min(w, h) // 3))
    colour = tuple(int(x) for x in rng.integers(0, 120, 3))
    if kind == "circle":
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=colour)
    elif kind == "square":
        d.rectangle([cx - r, cy - r, cx + r, cy + r], fill=colour)
    else:
        for y in range(0, h, 8):
            d.line([0, y, w, y], fill=colour, width=3)
    out = io.BytesIO()
    img.save(out, format=fmt)
    return out.getvalue()


def _zip(per_class=60, seed=0) -> bytes:
    rng = np.random.default_rng(seed)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for kind in KINDS:
            for i in range(per_class):
                fmt = "JPEG" if i % 2 else "PNG"
                zf.writestr(f"shapes/{kind}/{i}.{'jpg' if i % 2 else 'png'}", _picture(kind, rng, fmt))
        zf.writestr("__MACOSX/shapes/._0.png", b"resource fork")
        zf.writestr("shapes/notes.txt", b"not an image")
        zf.writestr("shapes/circle/broken.png", b"\x89PNG not really")
    return buf.getvalue()


def test_zip_becomes_a_table_of_thumbnails():
    df = I.zip_to_frame(_zip(10))
    assert list(df.columns) == ["image", "label", "file"]
    assert df["label"].value_counts().to_dict() == {k: 10 for k in KINDS}
    assert df.attrs["skipped"] == 1  # the broken png
    assert Image.open(io.BytesIO(base64.b64decode(df["image"][0]))).size == (I.THUMB, I.THUMB)
    assert I.looks_like_images(df["image"]) and not I.looks_like_images(pd.Series(["plain words"] * 5))


@pytest.mark.parametrize("bad, message", [
    (b"not a zip", "not a valid zip"),
    ("flat", "folder named after its class"),
    ("one", "at least two"),
])
def test_bad_zips_are_explained(bad, message):
    if isinstance(bad, str):
        buf = io.BytesIO()
        rng = np.random.default_rng(0)
        with zipfile.ZipFile(buf, "w") as zf:
            for i in range(3):
                zf.writestr("a.png" if bad == "flat" and i == 0 else f"only/{i}.png", _picture("circle", rng))
        bad = buf.getvalue()
    with pytest.raises(I.ImageError, match=message):
        I.zip_to_frame(bad)


def test_features_handle_any_size_data_urls_and_blanks():
    rng = np.random.default_rng(1)
    raw = _picture("square", rng)
    frame = pd.DataFrame({"image": [base64.b64encode(raw).decode(),
                                    "data:image/png;base64," + base64.b64encode(raw).decode(), None, "garbage"]})
    f = I.ImageFeatures().fit(frame.head(2))
    out = f.transform(frame)
    assert out.shape == (4, len(I.FEATURE_NAMES)) and np.isfinite(out).all()
    assert np.allclose(out[0], out[1])  # same picture, whichever way it is sent
    assert np.allclose(out[2], f.means_["image"]) and np.allclose(out[3], f.means_["image"])
    assert set(f.output_sources_) == {"image"}


async def _upload_zip(client, workspace, auth_headers, content: bytes, monkeypatch) -> str:
    from app.api.v1 import datasets as datasets_api
    from app.tasks import analysis

    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    monkeypatch.setattr(analysis.analyze_dataset, "delay", lambda *a, **k: None)
    resp = await client.post(_url(workspace, "/datasets/upload"), files={"file": ("shapes.zip", content, "application/zip")},
                             data={"name": "shapes"}, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


@pytest.mark.asyncio
async def test_image_classifier_trains_serves_and_explains(
        client, db, test_user, test_workspace, auth_headers, fake_key, monkeypatch):
    dataset_id = await _upload_zip(client, test_workspace, auth_headers, _zip(60), monkeypatch)
    ds = await db.get(Dataset, uuid.UUID(dataset_id))
    assert ds.file_format == "csv" and "images in 3 classes" in ds.description
    df = pd.read_csv(io.BytesIO(FakeStorage.objects[ds.s3_key]))

    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION,
                         "logistic_regression", features=["image"])
    assert model.hyperparameters["column_roles"]["images"] == ["image"]
    assert model.metrics["accuracy"] > 0.9 and model.metrics["f1_macro"] > 0.9
    assert set(model.feature_importance) == {"image"}

    rng = np.random.default_rng(99)
    fake_key["key"] = _key(test_workspace.id)
    hits = 0
    for kind in KINDS:
        for _ in range(4):
            body = {"features": {"image": base64.b64encode(_picture(kind, rng, "JPEG")).decode()}, "return_shap": True}
            resp = await client.post(f"/api/v1/models/{model.id}/serve", json=body,
                                     headers={"Authorization": "Bearer gfk_x"})
            assert resp.status_code == 200, resp.text
            out = resp.json()
            hits += out["prediction"] == kind
            assert set(out["shap_values"]) == {"image"}
    assert hits >= 10  # of 12 new, full-size pictures


def test_text_topics_option():
    from app.services.features import TextFeatures

    rng = np.random.default_rng(0)
    sport = ["match goal team score win", "team coach league season goal", "player score match win league"]
    money = ["bank rate loan interest market", "market stock price bank fund", "loan interest fund rate price"]
    docs = pd.Series([rng.choice(sport if i % 2 else money) + " " + rng.choice(["today", "news", "report"])
                      for i in range(120)])
    plain = TextFeatures().fit(docs.to_frame("t"))
    topics = TextFeatures(topics=2).fit(docs.to_frame("t"))
    Z = topics.transform(docs.to_frame("t"))
    assert Z.shape == (120, 2) and list(topics.get_feature_names_out()) == ["t__topic_1", "t__topic_2"]
    assert plain.transform(docs.to_frame("t")).shape[1] > 2
    # The first topic separates the two subjects.
    first = Z[:, 0]
    groups = np.arange(120) % 2
    assert abs(first[groups == 0].mean() - first[groups == 1].mean()) > 0.2
