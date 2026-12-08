"""Scorecard row 8 (docs/scorecard.md): segmentation methods and saved models that score new files."""
from __future__ import annotations

import io
import uuid

import numpy as np
import pandas as pd
import pytest
from sklearn.metrics import adjusted_rand_score

from app.models.dataset import Dataset, JobStatus
from app.services import segments as S
from tests.test_inference_e2e import FakeStorage, _url, wiring  # noqa: F401


def _blobs(n=600, seed=0):
    rng = np.random.default_rng(seed)
    g = rng.integers(0, 3, n)
    df = pd.DataFrame({"x": rng.normal(g * 6, 1), "y": rng.normal(-g * 5, 1),
                       "kind": np.array(["a", "b", "c"])[g]})
    return df, g


@pytest.mark.parametrize("method", S.METHODS)
def test_every_method_recovers_clear_groups(method):
    df, truth = _blobs()
    report, labels, model = S.fit_segments(df, None, method)
    assert report["method"] == method and report["k"] == 3 and report["structure"] == "clear"
    clustered = labels > 0
    assert clustered.mean() > 0.95
    assert adjusted_rand_score(truth[clustered], labels[clustered]) > 0.95
    # A saved model numbers the same rows the same way.
    again = model.predict(df)
    assert (again == labels).mean() >= (0.97 if method in S.DENSITY_METHODS else 1.0)
    sizes = [s["rows"] for s in report["segments"]]
    assert sizes == sorted(sizes, reverse=True)


def test_gmm_finds_elongated_groups_kmeans_splits_wrongly():
    rng = np.random.default_rng(1)
    n = 400
    t = rng.normal(0, 6, n)
    a = pd.DataFrame({"x": t, "y": 0.15 * t + rng.normal(0, 0.3, n)})
    b = pd.DataFrame({"x": t, "y": 0.15 * t + 4 + rng.normal(0, 0.3, n)})
    df = pd.concat([a, b], ignore_index=True)
    truth = np.r_[np.zeros(n), np.ones(n)]
    _, gmm, model = S.fit_segments(df, 2, "gmm")
    _, km = S.find_segments(df, 2, "kmeans")
    assert adjusted_rand_score(truth, gmm) > 0.9 > adjusted_rand_score(truth, km)
    assert model.membership(df).min() > 0.5


@pytest.mark.parametrize("method", S.DENSITY_METHODS)
def test_density_marks_scattered_rows_as_noise(method):
    df, _ = _blobs(500)
    rng = np.random.default_rng(3)
    noise = pd.DataFrame({"x": rng.uniform(-30, 40, 25), "y": rng.uniform(-40, 30, 25), "kind": "a"})
    report, labels, _ = S.fit_segments(pd.concat([df, noise], ignore_index=True), None, method)
    assert report["noise"]["rows"] >= 15 and (labels[-25:] == 0).mean() > 0.6
    with pytest.raises(S.SegmentError, match="leave k empty"):
        S.fit_segments(df, 3, method)


def test_dbscan_reads_eps_off_the_k_distance_knee_and_scores_new_rows_by_its_own_rule():
    from sklearn.cluster import DBSCAN

    df, truth = _blobs()
    report, labels, model = S.fit_segments(df, None, "dbscan")
    params = report["candidates"][0]
    assert params["min_samples"] == 6 and params["eps"] > 0
    # Exactly sklearn's DBSCAN with those settings on the same prepared rows.
    Z = model.transformer.transform(S._frame(df, model.numeric, model.categorical))
    ref = DBSCAN(eps=params["eps"] + 1e-9, min_samples=params["min_samples"]).fit_predict(Z)
    assert adjusted_rand_score(ref, labels) > 0.99
    # New rows: inside a group take its number; far from every core row they are noise.
    far = pd.DataFrame({"x": [200.0], "y": [200.0], "kind": ["a"]})
    assert model.predict(far).tolist() == [0]
    assert model.predict(df.iloc[:50]).tolist() == labels[:50].tolist()


def test_saved_anomaly_detector_scores_new_rows_like_the_fit():
    df, _ = _blobs(500)
    report, scores, flagged, model = S.fit_anomalies(df, 0.02)
    new_scores, new_flags = model.score(df)
    assert np.allclose(new_scores, scores) and (new_flags == flagged).all()
    odd = pd.DataFrame({"x": [80.0, 6.0], "y": [80.0, -5.0], "kind": ["b", "b"]})
    _, odd_flags = model.score(odd)
    assert odd_flags.tolist() == [True, False]
    with pytest.raises(S.SegmentError, match="Missing columns: y"):
        model.score(odd.drop(columns=["y"]))


@pytest.mark.asyncio
async def test_save_and_score_through_the_api(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import analysis_models as api
    from app.api.v1 import datasets as datasets_api

    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    monkeypatch.setattr(api, "StorageService", FakeStorage)
    df, truth = _blobs(300)
    ids = []
    for frame, name in ((df, "train"), (_blobs(120, seed=5)[0], "new")):
        key = f"datasets/{uuid.uuid4()}.csv"
        FakeStorage.objects[key] = frame.to_csv(index=False).encode()
        ds = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name=name,
                     original_filename=f"{name}.csv", file_format="csv", file_size_bytes=1, s3_key=key,
                     hash_sha256="0" * 64, status=JobStatus.COMPLETED)
        db.add(ds)
        ids.append(ds.id)
    await db.commit()
    base = _url(test_workspace, "/analysis-models")

    resp = await client.get(_url(test_workspace, f"/datasets/{ids[0]}/segments?method=hierarchical"), headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["method"] == "hierarchical"
    resp = await client.get(_url(test_workspace, f"/datasets/{ids[0]}/segments?method=dbscan"), headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["method"] == "dbscan" and resp.json()["k"] == 3

    resp = await client.post(base, json={"dataset_id": str(ids[0]), "name": "dense groups", "kind": "segments",
                                         "method": "dbscan"}, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    resp = await client.post(f"{base}/{resp.json()['id']}/score",
                             json={"rows": [{"x": 0, "y": 0, "kind": "a"}, {"x": 500, "y": 500, "kind": "a"}]},
                             headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["segment"][0] > 0 and resp.json()["segment"][1] == 0  # far away = noise

    resp = await client.post(base, json={"dataset_id": str(ids[0]), "name": "customer groups", "kind": "segments",
                                         "method": "gmm"}, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    seg = resp.json()
    assert seg["report"]["k"] == 3 and seg["columns"] == ["x", "y", "kind"]

    resp = await client.post(f"{base}/{seg['id']}/score", json={"rows": [{"x": 0, "y": 0, "kind": "a"},
                                                                         {"x": 12, "y": -10, "kind": "c"}]},
                             headers=auth_headers)
    assert resp.status_code == 200, resp.text
    out = resp.json()
    assert len(set(out["segment"])) == 2 and all(p > 0.9 for p in out["membership"])

    resp = await client.post(f"{base}/{seg['id']}/score-file", json={"dataset_id": str(ids[1])}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    scored = pd.read_csv(io.StringIO(resp.text))
    assert len(scored) == 120 and set(scored["segment"]) == {1, 2, 3}

    resp = await client.post(base, json={"dataset_id": str(ids[0]), "name": "odd rows", "kind": "anomalies",
                                         "share": 0.05}, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    det = resp.json()
    resp = await client.post(f"{base}/{det['id']}/score", json={"rows": [{"x": 99, "y": 99, "kind": "a"}]},
                             headers=auth_headers)
    assert resp.json()["is_anomaly"] == [True]
    resp = await client.post(f"{base}/{det['id']}/score", json={"rows": [{"x": 1}]}, headers=auth_headers)
    assert resp.status_code == 422 and "Missing columns" in resp.json()["detail"]

    resp = await client.get(base, headers=auth_headers)
    assert {m["kind"] for m in resp.json()["data"]} == {"segments", "anomalies"}
    resp = await client.delete(f"{base}/{det['id']}", headers=auth_headers)
    assert resp.status_code == 204
