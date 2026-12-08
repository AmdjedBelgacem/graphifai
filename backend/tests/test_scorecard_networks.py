"""Scorecard row 16 (docs/scorecard.md): a pretrained convolutional network (ResNet-18) for images and a
pretrained transformer (DistilBERT) for text, optionally fine-tuned, inside the one pipeline.

Needs the weights from ``scripts/fetch_pretrained.py``; without them these tests FAIL (they never skip),
because a skipped test would prove nothing.
"""
from __future__ import annotations

import base64
import hashlib
import io
import uuid

import numpy as np
import pandas as pd
import pytest

from app.models.dataset import Dataset
from app.services import encoders as E
from app.services import inference
from tests.test_data_analysis_step6 import _run_notebook, _scores_match
from tests.test_end_to_end_step8 import _check_shap_views, _predict_every_way, _train, _upload, stack  # noqa: F401
from tests.test_inference_e2e import FakeStorage, fake_key, wiring  # noqa: F401
from tests.test_scorecard_images import KINDS, _picture, _upload_zip, _zip

POSITIVE = ["wonderful", "excellent", "delighted with", "really love", "fantastic", "superb", "very happy with"]
NEGATIVE = ["terrible", "awful", "disappointed by", "really hate", "useless", "broken", "very unhappy with"]
THINGS = ["the blender", "this jacket", "the delivery", "my new phone", "the service", "these shoes"]


def _b64(raw: bytes) -> str:
    return base64.b64encode(raw).decode()


def _reviews(n: int = 160, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    good = rng.random(n) < 0.5
    text = [f"{'I am' if rng.random() < .5 else 'We were'} {rng.choice(POSITIVE if g else NEGATIVE)} "
            f"{rng.choice(THINGS)}." for g in good]
    return pd.DataFrame({"review": text, "price": rng.normal(50, 10, n).round(2),
                         "target": np.where(good, "happy", "unhappy")})


def test_weights_are_present_and_fingerprinted():
    for kind in ("image", "text"):
        assert len(E.fingerprint(kind)) == 64  # fails here (not skipped) without scripts/fetch_pretrained.py


def test_missing_weights_are_a_clear_error(monkeypatch, tmp_path):
    monkeypatch.setenv("PRETRAINED_DIR", str(tmp_path))
    with pytest.raises(E.EncoderError, match="fetch_pretrained"):
        E.CnnImageFeatures().fit(pd.DataFrame({"image": [_b64(_picture("circle", np.random.default_rng(0)))] * 3}))


def test_cnn_branch_is_exact_and_handles_any_input():
    rng = np.random.default_rng(1)
    raws = [_picture(KINDS[i % 3], rng) for i in range(12)]
    frame = pd.DataFrame({"image": [_b64(r) for r in raws]})
    f = E.CnnImageFeatures(components=6).fit(frame)
    assert f.weights_sha256_ == E.fingerprint("image") and set(f.output_sources_) == {"image"}
    assert list(f.get_feature_names_out())[:2] == ["image__cnn_1", "image__cnn_2"]
    together = f.transform(frame)
    alone = np.vstack([f.transform(frame.iloc[[i]]) for i in range(len(frame))])
    assert np.array_equal(together, alone)  # one image at a time, so batch size never matters
    # A full-size picture becomes the same 64×64 thumbnail training stored.
    from app.services.images import thumbnail

    stored = pd.DataFrame({"image": [thumbnail(raws[0])]})
    assert np.allclose(f.transform(stored), together[:1], atol=1e-9)
    odd = f.transform(pd.DataFrame({"image": [None, "garbage", "data:image/png;base64," + _b64(raws[1])]}))
    assert np.allclose(odd[0], odd[1]) and np.allclose(odd[2], together[1], atol=1e-9)


def test_fine_tuning_is_seeded_and_changes_the_last_block():
    rng = np.random.default_rng(2)
    frame = pd.DataFrame({"image": [_b64(_picture(KINDS[i % 3], rng)) for i in range(30)]})
    y = np.array([KINDS[i % 3] for i in range(30)])
    a = E.CnnImageFeatures(components=4, epochs=1).fit(frame, y)
    b = E.CnnImageFeatures(components=4, epochs=1).fit(frame, y)
    assert a.tuned_ and hashlib.sha256(a.tuned_).digest() == hashlib.sha256(b.tuned_).digest()
    frozen = E.CnnImageFeatures(components=4).fit(frame, y)
    assert frozen.tuned_ is None and not np.allclose(a.transform(frame), frozen.transform(frame))


def test_transformer_branch_reads_meaning():
    from sklearn.linear_model import LogisticRegression
    from sklearn.model_selection import cross_val_score

    df = _reviews(120)
    f = E.TransformerTextFeatures().fit(df[["review"]])
    Z = f.transform(df[["review"]])
    # The frozen network (no training on the target) already separates happy from unhappy reviews.
    assert cross_val_score(LogisticRegression(max_iter=2000), Z, df["target"], cv=5).mean() > 0.9
    blank = f.transform(pd.DataFrame({"review": ["", None]}))
    assert np.allclose(blank[0], blank[1])


def test_changed_weights_refuse_to_load(monkeypatch):
    rng = np.random.default_rng(3)
    frame = pd.DataFrame({"image": [_b64(_picture("square", rng)) for _ in range(4)]})
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline

    from app.tasks.training import _build_preprocessor

    pipe = Pipeline([("preprocessor", _build_preprocessor([], [], image_cols=["image"], image_encoder="resnet18")),
                     ("model", LogisticRegression())]).fit(frame, [0, 1, 0, 1])
    art = {"pipeline": pipe, "features": ["image"], "task": "classification"}
    inference.from_artifacts(art)  # fine with the same weights
    monkeypatch.setattr(E, "fingerprint", lambda kind: "0" * 64)
    with pytest.raises(inference.ModelArtifactError, match="differ"):
        inference.from_artifacts(art)


@pytest.mark.e2e
@pytest.mark.asyncio
async def test_resnet_image_classifier_every_path(client, db, test_user, test_workspace, auth_headers, stack,
                                                  fake_key, tmp_path, monkeypatch):
    dataset_id = await _upload_zip(client, test_workspace, auth_headers, _zip(40), monkeypatch)
    ds = await db.get(Dataset, uuid.UUID(dataset_id))
    df = pd.read_csv(io.BytesIO(FakeStorage.objects[ds.s3_key]))
    from tests.test_end_to_end_step8 import Storage

    Storage.objects[ds.s3_key] = FakeStorage.objects[ds.s3_key]
    from app.tasks import analysis as analysis_task

    await analysis_task._run_analysis(dataset_id)
    model = await _train(client, db, test_workspace, auth_headers, stack, ds, "logistic_regression",
                         target_column="label", feature_columns=["image"], image_encoder="resnet18")
    assert model.hyperparameters["image_encoder"] == "resnet18"
    assert model.metrics["f1_macro"] > 0.9, model.metrics
    lm = await inference.load_model(model)
    names = [n for n, *_ in lm.pipeline.named_steps["preprocessor"].transformers_]
    assert "image_cnn_0" in names
    assert lm.artifacts["environment"]["packages"]["torch"]

    rng = np.random.default_rng(7)
    rows = [{"image": _b64(_picture(kind, rng, "JPEG"))} for kind in KINDS] + [{"image": "not a picture"}]
    realtime = await _predict_every_way(client, db, test_user, test_workspace, auth_headers, fake_key, model, lm,
                                        rows, {"image"})
    assert [r["label"] for r in realtime[:3]] == list(KINDS)
    await _check_shap_views(client, test_workspace, auth_headers, model, {"image"}, "image")
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df,
                                query=f"?model_id={model.id}", file="shapes.csv")
    _scores_match(ns, model)


@pytest.mark.e2e
@pytest.mark.asyncio
async def test_fine_tuned_distilbert_text_model_every_path(client, db, test_user, test_workspace, auth_headers, stack,
                                                           fake_key, tmp_path, monkeypatch):
    df = _reviews()
    ds = await _upload(client, db, test_workspace, auth_headers, stack, df, "reviews")
    model = await _train(client, db, test_workspace, auth_headers, stack, ds, "random_forest",
                         text_encoder="distilbert", encoder_epochs=1)
    assert model.hyperparameters["text_encoder"] == "distilbert" and model.hyperparameters["encoder_epochs"] == 1
    assert model.metrics["f1_macro"] > 0.9, model.metrics
    lm = await inference.load_model(model)
    bert = lm.pipeline.named_steps["preprocessor"].named_transformers_["text_bert_0"]
    assert bert.tuned_  # the fine-tuned last layer is part of the model file

    rows = [{"review": "We were delighted with the jacket, superb.", "price": 40},
            {"review": "Awful. The phone arrived broken.", "price": 60},
            {"review": "", "price": "n/a"}]
    realtime = await _predict_every_way(client, db, test_user, test_workspace, auth_headers, fake_key, model, lm,
                                        rows, {"review", "price"})
    assert [r["label"] for r in realtime[:2]] == ["happy", "unhappy"]
    await _check_shap_views(client, test_workspace, auth_headers, model, {"review", "price"}, "price")
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df,
                                query=f"?model_id={model.id}", file="reviews.csv")
    _scores_match(ns, model)


@pytest.mark.asyncio
async def test_train_endpoint_refuses_networks_without_weights(client, db, test_user, test_workspace, auth_headers,
                                                               monkeypatch, tmp_path):
    from app.api.v1 import models as models_api
    from app.models.dataset import JobStatus
    from app.tasks import training as training_task

    monkeypatch.setattr(models_api, "StorageService", FakeStorage)
    monkeypatch.setattr(training_task.train_model, "delay", lambda model_id: None)
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = _reviews(30).to_csv(index=False).encode()
    ds = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="r",
                 original_filename="r.csv", file_format="csv", file_size_bytes=1, s3_key=key,
                 hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(ds)
    await db.commit()
    monkeypatch.setenv("PRETRAINED_DIR", str(tmp_path))
    from tests.test_inference_e2e import _url

    resp = await client.post(_url(test_workspace, "/models/train"), headers=auth_headers, json={
        "name": "r", "training_dataset_id": str(ds.id), "target_column": "target", "algorithm": "random_forest",
        "use_automl": False, "text_encoder": "distilbert"})
    assert resp.status_code == 422 and "fetch_pretrained" in resp.json()["detail"]
