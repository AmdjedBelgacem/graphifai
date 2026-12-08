"""Scorecard row 15 (docs/scorecard.md): hypothesis tests, A/B analysis, sample size, model comparison."""
from __future__ import annotations

import uuid

import numpy as np
import pandas as pd
import pytest
from scipy import stats as sps

from app.models.dataset import Dataset, JobStatus
from app.models.model import ModelTask
from app.services import statistics as S
from tests.test_inference_e2e import FakeStorage, _train, _url, wiring  # noqa: F401


def _frame(n=300, seed=0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    g = rng.choice(["control", "treatment"], n)
    region = rng.choice(["north", "south", "east"], n)
    spend = rng.normal(100, 15, n) + np.where(g == "treatment", 6, 0) + np.where(region == "north", 10, 0)
    bought = (rng.random(n) < np.where(g == "treatment", 0.30, 0.18)).astype(int)
    return pd.DataFrame({"group": g, "region": region, "spend": spend, "bought": bought,
                         "plan": np.where(region == "north", rng.choice(["pro", "basic"], n, p=[.7, .3]),
                                          rng.choice(["pro", "basic"], n, p=[.3, .7])),
                         "visits": spend / 10 + rng.normal(0, 1, n)})


def test_two_groups_match_scipy_and_report_ci():
    df = _frame()
    r = S.compare(df, "spend", "group")
    a = df.loc[df.group == r["groups"][0]["group"], "spend"]
    b = df.loc[df.group == r["groups"][1]["group"], "spend"]
    assert r["recommended"] == "welch_t"
    assert r["p_value"] == pytest.approx(sps.ttest_ind(a, b, equal_var=False).pvalue)
    d = r["difference"]
    assert d["ci_low"] < d["estimate"] < d["ci_high"] and r["significant"]
    assert "Hedges" in r["sentence"]


def test_small_skewed_groups_use_ranks():
    rng = np.random.default_rng(1)
    df = pd.DataFrame({"v": np.r_[rng.exponential(1, 12) ** 3, rng.exponential(1, 12) ** 3 + 2], "g": ["a"] * 12 + ["b"] * 12})
    assert S.compare(df, "v", "g")["recommended"] == "mann_whitney"


def test_many_groups_holm_pairs():
    r = S.compare(_frame(), "spend", "region")
    assert r["kind"] == "number_by_many_groups" and r["significant"]
    pairs = r["pairwise"]["pairs"]
    assert len(pairs) == 3 and all(p["p_adjusted"] >= p["p_value"] for p in pairs)
    north_pairs = [p for p in pairs if "north" in (p["a"], p["b"])]
    assert all(p["significant"] for p in north_pairs)


def test_holm_adjustment():
    assert S.holm([0.01, 0.04, 0.03]) == pytest.approx([0.03, 0.06, 0.06])


def test_categories_and_correlation():
    r = S.compare(_frame(), "plan", "region")
    assert r["kind"] == "category_by_category" and r["significant"] and r["effect_size"]["value"] > 0.2
    small = pd.DataFrame({"a": ["x"] * 6 + ["y"] * 6, "b": ["p"] * 5 + ["q"] + ["q"] * 5 + ["p"]})
    assert S.compare(small, "a", "b")["recommended"] == "fisher_exact"
    c = S.compare(_frame(), "spend", "visits")
    assert c["kind"] == "number_by_number" and c["difference"]["ci_low"] > 0.5


def test_ab_conversion_matches_textbook():
    r = S.ab_conversion(1000, 100, 1000, 130)
    assert r["p_value"] == pytest.approx(0.0355, abs=5e-4)
    assert r["difference"]["ci_low"] > 0 and 0.95 < r["probability_b_better"] < 0.995
    assert r["relative_lift"] == pytest.approx(0.30)
    with pytest.raises(S.StatsError):
        S.ab_conversion(10, 11, 10, 1)


def test_sample_size_matches_power_tables():
    assert S.sample_size(kind="proportion", baseline_rate=0.10, minimum_effect=0.01)["per_group"]["A"] == pytest.approx(14745, abs=5)
    assert S.sample_size(kind="mean", std=10, minimum_effect=2)["per_group"]["A"] == pytest.approx(394, abs=1)


def test_model_comparison_is_corrected():
    a = [0.80, 0.82, 0.79, 0.81, 0.80]
    b = [0.81, 0.83, 0.79, 0.82, 0.81]
    corrected = S.compare_models(a, b, n_train=400, n_test=100, metric="f1_macro", higher_is_better=True)
    naive_p = sps.ttest_rel(b, a).pvalue
    assert corrected["p_value"] > naive_p  # the correction is more cautious than a plain paired t-test


async def _dataset(db, user, workspace, df):
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(id=uuid.uuid4(), workspace_id=workspace.id, uploader_id=user.id, name="ab", original_filename="ab.csv",
                 file_format="csv", file_size_bytes=1, s3_key=key, hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(ds)
    await db.commit()
    return ds


@pytest.mark.asyncio
async def test_statistics_api(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import datasets as datasets_api

    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    df = _frame()
    ds = await _dataset(db, test_user, test_workspace, df)
    base = _url(test_workspace, "/statistics")

    resp = await client.post(f"{base}/compare", json={"dataset_id": str(ds.id), "column": "spend", "by": "group"},
                             headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["kind"] == "number_by_two_groups"

    resp = await client.post(f"{base}/ab", json={"dataset_id": str(ds.id), "variant_column": "group",
                                                 "metric_column": "bought"}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    counts = df.groupby("group")["bought"].agg(["count", "sum"])
    assert body["variants"][0]["conversions"] == counts.loc["control", "sum"]
    assert body["variant_names"] == {"A": "control", "B": "treatment"}

    resp = await client.post(f"{base}/ab", json={"dataset_id": str(ds.id), "variant_column": "group",
                                                 "metric_column": "spend", "kind": "mean"}, headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["kind"] == "ab_means"

    resp = await client.post(f"{base}/ab", json={"dataset_id": str(ds.id), "variant_column": "region",
                                                 "metric_column": "bought"}, headers=auth_headers)
    assert resp.status_code == 422  # three variants

    resp = await client.post(f"{base}/sample-size", json={"kind": "proportion", "baseline_rate": 0.1,
                                                          "minimum_effect": 0.1, "relative": True}, headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["total"] > 20000

    resp = await client.post(f"{base}/ab/counts", json={"visitors_a": 500, "conversions_a": 50, "visitors_b": 500,
                                                        "conversions_b": 70}, headers=auth_headers)
    assert resp.status_code == 200 and resp.json()["kind"] == "ab_conversion"


@pytest.mark.asyncio
async def test_compare_two_trained_models(client, db, test_user, test_workspace, auth_headers):
    df = _frame(n=300).drop(columns=["bought"])
    a = await _train(db, test_user, test_workspace, df, "spend", ModelTask.REGRESSION, "linear_regression",
                     hyperparameters={"cross_validation_folds": 5})
    b = await _train(db, test_user, test_workspace, df, "spend", ModelTask.REGRESSION, "random_forest",
                     hyperparameters={"cross_validation_folds": 5})
    b.training_dataset_id = a.training_dataset_id  # same data and rows: the helper made two copies of one file
    await db.commit()
    resp = await client.post(_url(test_workspace, "/statistics/models"),
                             json={"model_a": str(a.id), "model_b": str(b.id)}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["folds"] == 5 and body["metric"] == "r2"
    assert body["difference"]["ci_low"] <= body["difference"]["estimate"] <= body["difference"]["ci_high"]
