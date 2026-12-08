"""Scorecard rows 9-10 (docs/scorecard.md): data-quality check and preparation recipes."""
from __future__ import annotations

import uuid

import numpy as np
import pandas as pd
import pytest

from app.models.dataset import Dataset, JobStatus
from app.services import quality, recipes
from app.services.recipes import RecipeError
from tests.test_inference_e2e import FakeStorage, _url, wiring  # noqa: F401


def _messy(n=200, seed=0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    df = pd.DataFrame({
        "order_id": np.arange(n),
        "price": [f"${v:,.2f}" for v in rng.gamma(2, 500, n)],
        "city": rng.choice(["Paris", "paris ", "Lyon", " Lyon"], n, p=[.5, .1, .3, .1]),
        "when": pd.date_range("2024-01-01", periods=n, freq="D").astype(str),
        "member": rng.choice(["yes", "no"], n),
        "qty": np.where(rng.random(n) < 0.3, np.nan, rng.integers(1, 9, n)),
        "source": "web",
        "score": np.r_[rng.normal(size=n - 3), [80.0, 95.0, 120.0]],
    })
    return pd.concat([df, df.head(8)], ignore_index=True)


# ── Row 9: quality ──────────────────────────────────────────────────────


def test_quality_finds_each_problem_with_a_fix():
    report = quality.check(_messy())
    kinds = {i["kind"]: i for i in report["issues"]}
    assert {"duplicate_rows", "numbers_as_text", "inconsistent_text", "dates_as_text", "booleans_as_text",
            "missing_values", "constant_column", "extreme_values"} <= set(kinds)
    assert kinds["inconsistent_text"]["fix"] == {"op": "replace", "column": "city",
                                                 "mapping": {"paris ": "Paris", " Lyon": "Lyon"}}
    assert 0 < report["score"] < 100
    assert report["score"] == pytest.approx(100 - sum(i["penalty"] for i in report["issues"]), abs=0.1)


def test_quality_fixes_raise_the_score():
    df = _messy()
    before = quality.check(df)
    fixed, _ = recipes.apply(df, [i["fix"] for i in before["issues"] if i["fix"]])
    after = quality.check(fixed)
    assert after["score"] > before["score"] + 5
    assert set(fixed["city"].unique()) == {"Paris", "Lyon"}
    assert pd.api.types.is_float_dtype(fixed["price"]) and fixed["qty"].notna().all()
    assert not fixed.duplicated().any() and "source" not in fixed.columns


def test_clean_table_scores_100():
    rng = np.random.default_rng(1)
    df = pd.DataFrame({"a": rng.normal(size=100), "b": rng.choice(["x", "y"], 100)})
    assert quality.check(df) == {**quality.check(df), "score": 100.0, "issues": []}


# ── Row 10: recipes ─────────────────────────────────────────────────────


def _python_matches(df, steps, load=None, files=None, tmp_path=None):
    from app.api.v1.recipes import recipe_module_source

    expected, _ = recipes.apply(df, steps, load)
    ns: dict = {}
    exec(compile(recipe_module_source() + "\n\n\n" + recipes.to_python(steps, files), "<recipe>", "exec"), ns)  # noqa: S102
    pd.testing.assert_frame_equal(ns["prepare"](df), expected)
    return expected


@pytest.mark.parametrize("steps", [
    [{"op": "cast", "column": "price", "to": "number"}, {"op": "derive", "name": "per_unit", "operation": "divide",
                                                         "column": "price", "other_column": "qty"}],
    [{"op": "fill_missing", "columns": ["qty"], "strategy": "median"}, {"op": "clip", "column": "score", "upper": 3}],
    [{"op": "filter_rows", "column": "city", "operator": "in", "value": ["Paris", "Lyon"]},
     {"op": "drop_duplicates"}, {"op": "sort", "columns": ["order_id"], "ascending": False}],
    [{"op": "date_parts", "column": "when", "parts": ["year", "month", "dayofweek", "is_weekend", "week"]},
     {"op": "cast", "column": "member", "to": "boolean"}],
    [{"op": "cast", "column": "price", "to": "number"}, {"op": "bin", "column": "price", "bins": 4, "method": "quantile"},
     {"op": "aggregate", "group_by": ["price_bin"], "aggregations": {"qty": ["mean", "count"], "order_id": "nunique"}}],
    [{"op": "replace", "column": "city", "mapping": {"paris ": "Paris", " Lyon": "Lyon"}},
     {"op": "one_hot", "column": "city"}, {"op": "rename", "mapping": {"city_Paris": "is_paris"}},
     {"op": "drop_columns", "columns": ["source"]}, {"op": "keep_columns", "columns": ["order_id", "is_paris"]}],
    [{"op": "text_case", "columns": ["city"], "case": "lower"}, {"op": "drop_missing", "columns": ["qty"]},
     {"op": "filter_rows", "column": "qty", "operator": "between", "value": [2, 5]}, {"op": "sample", "n": 20}],
    [{"op": "fill_missing", "columns": ["qty"], "strategy": "constant", "value": 0},
     {"op": "derive", "name": "log_qty", "operation": "log1p", "column": "qty"},
     {"op": "filter_rows", "column": "city", "operator": "contains", "value": "ari"}],
])
def test_every_step_matches_its_python_export(steps):
    out = _python_matches(_messy(), steps)
    assert len(out) > 0


def test_join_and_its_export(tmp_path, monkeypatch):
    df = _messy()
    cities = pd.DataFrame({"city": ["Paris", "Lyon"], "population": [2.1, 0.5]})
    steps = [{"op": "replace", "column": "city", "mapping": {"paris ": "Paris", " Lyon": "Lyon"}},
             {"op": "join", "dataset_id": "c", "on": ["city"], "how": "left"}]
    cities.to_csv(tmp_path / "cities.csv", index=False)
    monkeypatch.chdir(tmp_path)
    out = _python_matches(df, steps, {"c": cities}.__getitem__, {"c": "cities.csv"})
    assert out["population"].notna().all() and len(out) == len(df)
    with pytest.raises(RecipeError, match="repeated keys"):
        recipes.apply(df, [{"op": "join", "dataset_id": "c", "on": ["city"]}], {"c": pd.concat([cities, cities])}.__getitem__)


def test_bad_steps_are_rejected_with_their_number():
    df = _messy()
    with pytest.raises(RecipeError, match="Step 2: No column named 'nope'"):
        recipes.apply(df, [{"op": "drop_duplicates"}, {"op": "drop_columns", "columns": ["nope"]}])
    with pytest.raises(RecipeError, match="Unknown step"):
        recipes.apply(df, [{"op": "__import__('os').system('ls')"}])
    with pytest.raises(RecipeError, match="operator"):
        recipes.apply(df, [{"op": "filter_rows", "column": "qty", "operator": "; drop table", "value": 1}])
    # User text is only ever a value: a "formula" in a value is compared as plain text.
    out, _ = recipes.apply(df, [{"op": "filter_rows", "column": "city", "operator": "==", "value": "__import__('os')"}])
    assert out.empty


@pytest.mark.asyncio
async def test_recipe_api_preview_apply_and_lineage(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import datasets as datasets_api
    from app.api.v1 import recipes as recipes_api
    from app.tasks import analysis

    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    monkeypatch.setattr(recipes_api, "StorageService", FakeStorage)
    started = []
    monkeypatch.setattr(analysis.analyze_dataset, "delay", lambda *a, **k: started.append(a))
    df = _messy()
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="orders",
                 original_filename="orders.csv", file_format="csv", file_size_bytes=1, s3_key=key,
                 hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(ds)
    await db.commit()
    base = _url(test_workspace, "/datasets")

    resp = await client.get(f"{base}/{ds.id}/quality", headers=auth_headers)
    assert resp.status_code == 200, resp.text
    fixes = [i["fix"] for i in resp.json()["issues"] if i["fix"]]

    resp = await client.post(f"{base}/{ds.id}/recipe/preview", json={"steps": fixes}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["row_count"] < body["source_rows"] and len(body["steps"]) == len(fixes)

    resp = await client.post(f"{base}/{ds.id}/recipe/preview", json={"steps": [{"op": "drop_columns", "columns": ["x"]}]},
                             headers=auth_headers)
    assert resp.status_code == 422 and "Step 1" in resp.json()["detail"]

    resp = await client.post(f"{base}/{ds.id}/recipe/apply", json={"steps": fixes, "name": "orders clean"},
                             headers=auth_headers)
    assert resp.status_code == 201, resp.text
    new_id = resp.json()["id"]
    assert started and started[0][0] == new_id
    resp = await client.get(f"{base}/{new_id}", headers=auth_headers)
    detail = resp.json()
    assert detail["parent_dataset_id"] == str(ds.id) and detail["recipe"]["steps"] == fixes
    # The source is untouched.
    assert FakeStorage.objects[key] == df.to_csv(index=False).encode()

    resp = await client.post(f"{base}/{ds.id}/recipe/python", json={"steps": fixes}, headers=auth_headers)
    assert resp.status_code == 200 and "def prepare(df):" in resp.json()["code"]
    resp = await client.get(f"{base}/recipe/operations", headers=auth_headers)
    assert resp.status_code == 200 and "join" in resp.json()["operations"]


@pytest.mark.asyncio
async def test_notebook_replays_the_recipe(client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch):
    """Row 12: a model trained on a prepared dataset gets a notebook that starts from the original file."""
    from app.api.v1 import datasets as datasets_api
    from app.api.v1 import recipes as recipes_api
    from app.models.model import Model, ModelTask
    from app.tasks import analysis
    from app.tasks import training as training_task
    from tests.test_data_analysis_step6 import _run_notebook, _scores_match

    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    monkeypatch.setattr(recipes_api, "StorageService", FakeStorage)
    monkeypatch.setattr(analysis.analyze_dataset, "delay", lambda *a, **k: None)
    raw = _messy(300, seed=3)
    raw["spend"] = recipes.to_number(raw["price"]) * 0.1 + raw["qty"].fillna(4) * 20 + np.random.default_rng(3).normal(0, 5, len(raw))
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = raw.to_csv(index=False).encode()
    src = Dataset(id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="orders",
                  original_filename="orders.csv", file_format="csv", file_size_bytes=1, s3_key=key,
                  hash_sha256="0" * 64, status=JobStatus.COMPLETED)
    db.add(src)
    await db.commit()
    steps = [
        {"op": "drop_duplicates"},
        {"op": "cast", "column": "price", "to": "number"},
        {"op": "fill_missing", "columns": ["qty"], "strategy": "median"},
        {"op": "text_case", "columns": ["city"], "case": "strip"},
        {"op": "derive", "name": "unit_price", "column": "price", "operation": "divide", "other_column": "qty"},
        {"op": "drop_columns", "columns": ["order_id", "source"]},
    ]
    resp = await client.post(_url(test_workspace, f"/datasets/{src.id}/recipe/apply"), headers=auth_headers,
                             json={"steps": steps, "name": "orders prepared"})
    assert resp.status_code == 201, resp.text
    prepared = await db.get(Dataset, uuid.UUID(resp.json()["id"]))
    prepared.status = JobStatus.COMPLETED
    model = Model(id=uuid.uuid4(), workspace_id=test_workspace.id, creator_id=test_user.id,
                  training_dataset_id=prepared.id, name="spend", task=ModelTask.REGRESSION, target_column="spend",
                  feature_columns=["price", "qty", "city", "unit_price", "member"], algorithm="random_forest",
                  framework="sklearn", hyperparameters={"cross_validation_folds": 2}, status=JobStatus.PENDING)
    db.add(model)
    await db.commit()
    model_id = model.id
    await training_task._run_training(str(model_id))
    model = await db.get(Model, model_id)
    await db.refresh(model)
    assert model.status == JobStatus.COMPLETED

    nb, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, raw,
                                 file="orders.csv")
    text = "".join("".join(c["source"]) for c in nb["cells"])
    assert "def prepare(df):" in text and "SOURCE_FILE = 'orders.csv'" in text
    _scores_match(ns, model)
