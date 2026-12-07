"""Step 6: crash-free profiling, signed correlations, target views, notebooks that reproduce training."""
from __future__ import annotations

import json
import uuid

import numpy as np
import pandas as pd
import pytest

from app.models.dataset import Dataset, JobStatus
from app.models.model import ModelTask
from app.services.charts import ChartGenerator
from app.services.profiling import DataProfiler, cramers_v
from app.services.target_analysis import TargetAnalysisError, analyze_target
from tests.test_forecasting_step5 import _seasonal, _train_forecast
from tests.test_inference_e2e import FakeStorage, _train, _url, wiring  # noqa: F401


def _strict(value):
    json.dumps(value, allow_nan=False)  # what Postgres JSONB will accept
    return value


def _nasty() -> pd.DataFrame:
    return pd.DataFrame({
        "flag": [True, False, True, None] * 5,
        "always": [True] * 20,
        "empty": [None] * 20,
        "const": [3] * 20,
        "inf": [1.0, np.inf, -np.inf, 2.5] * 5,
        "nested": [[1, 2], {"a": 1}, "x", None] * 5,
        "when": pd.date_range("2024-01-01", periods=20).astype(str),
        "city": list("aabbc") * 4,
    })


# ── Profiling ──────────────────────────────────────────────────────────


@pytest.mark.parametrize("df", [
    _nasty(),
    pd.DataFrame({"a": [1], "b": ["x"]}),
    pd.DataFrame({"a": pd.Series([], dtype=float), "b": pd.Series([], dtype=object)}),
], ids=["nasty", "one-row", "empty"])
def test_profile_and_charts_are_json_safe(df):
    from app.services.profiling import _hashable

    for col in df.columns:
        df[col] = _hashable(df[col])
    profile = _strict(DataProfiler().profile(df))
    _strict(ChartGenerator().generate_charts(df, profile))


def test_column_kinds_and_bool_stats():
    df = _nasty()
    from app.services.profiling import _hashable
    df["nested"] = _hashable(df["nested"])
    cols = {c["name"]: c for c in DataProfiler().profile(df)["columns"]}
    assert {n: c["kind"] for n, c in cols.items()} == {
        "flag": "boolean", "always": "boolean", "empty": "empty", "const": "numeric", "inf": "numeric",
        "nested": "categorical", "when": "datetime", "city": "categorical",
    }
    assert cols["flag"]["true_count"] == 10 and cols["flag"]["false_count"] == 5
    assert cols["always"]["constant"] is True
    assert cols["inf"]["infinite_count"] == 10 and cols["inf"]["max"] == 2.5
    assert cols["const"]["skewness"] is None
    assert cols["when"]["frequency"] == "D"


def test_correlations_keep_their_sign_and_type():
    x = np.arange(200.0)
    rng = np.random.default_rng(0)
    df = pd.DataFrame({
        "x": x, "down": -x, "curve": np.exp(x / 20),
        "a": np.where(x % 2, "odd", "even"), "a_copy": np.where(x % 2, "o", "e"),
        "noise": rng.choice(list("pqr"), 200), "const": 1,
    })
    corr = DataProfiler().profile(df)["correlations"]
    cols = corr["pearson"]["columns"]
    p, s = corr["pearson"]["values"], corr["spearman"]["values"]
    i, j, k = cols.index("x"), cols.index("down"), cols.index("curve")
    assert p[i][j] == pytest.approx(-1) and s[i][k] == pytest.approx(1) and p[i][k] < 0.9
    assert "const" not in cols
    v = corr["cramers_v"]
    assert v["values"][v["columns"].index("a")][v["columns"].index("a_copy")] == pytest.approx(1, abs=0.02)
    assert v["values"][v["columns"].index("a")][v["columns"].index("noise")] < 0.15
    signed = {(h["col1"], h["col2"], h["method"]): h["correlation"] for h in corr["high_correlations"]}
    assert signed[("x", "down", "pearson")] == pytest.approx(-1)
    assert cramers_v(pd.Series(["a"] * 10), pd.Series(list("ab") * 5)) is None  # constant: undefined


def test_missing_patterns():
    df = pd.DataFrame({"a": [1, None, None, 4, 5, 6], "b": [1, None, None, 4, 5, None], "c": range(6)})
    ms = DataProfiler().profile(df)["missing_summary"]
    assert ms["patterns"][0] == {"columns": ["a", "b"], "rows": 2, "pct": 33.33}
    assert ms["complete_rows"] == 3 and ms["co_missing"]["columns"] == ["a", "b"]


@pytest.mark.asyncio
async def test_analysis_task_stores_a_profile_with_bool_and_empty_columns(db, test_user, test_workspace, monkeypatch):
    from app.tasks import analysis as analysis_task
    from tests.conftest import TestSessionLocal

    mp = monkeypatch
    mp.setattr(analysis_task, "create_async_session", lambda: TestSessionLocal)
    mp.setattr(analysis_task, "StorageService", FakeStorage)
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = _nasty().drop(columns="nested").to_csv(index=False).encode()
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="nasty",
        original_filename="n.csv", file_format="csv", file_size_bytes=1, s3_key=key,
        hash_sha256="0" * 64, status=JobStatus.PENDING,
    )
    db.add(ds)
    await db.commit()
    ds_id = ds.id
    await analysis_task._run_analysis(str(ds_id))
    ds = await db.get(Dataset, ds_id)
    await db.refresh(ds)
    assert ds.status == JobStatus.COMPLETED, ds.profile
    kinds = {c["name"]: c["kind"] for c in ds.columns_meta}
    assert kinds["flag"] == "boolean" and kinds["empty"] == "empty"
    assert {c["type"] for c in ds.profile["charts"]} >= {"bar", "line"}


# ── Target analysis ────────────────────────────────────────────────────


def _drivers(n=600, seed=0):
    rng = np.random.default_rng(seed)
    x = rng.normal(size=n)
    city = rng.choice(list("abc"), n)
    df = pd.DataFrame({
        "row_id": range(n), "x": x, "noise": rng.normal(size=n), "city": city,
        "price": 3 * x + (city == "a") * 2 + rng.normal(0, 0.5, n),
    })
    df["price_copy"] = df["price"] * 2
    return df


def test_target_analysis_regression():
    out = _strict(analyze_target(_drivers(), "price"))
    assert out["task"] == "regression"
    ranked = [f["column"] for f in out["features"]]
    assert ranked[:3] == ["price_copy", "x", "city"]
    assert out["left_out"] == {"row_id": "identifier"}
    assert any("price_copy" in w for w in out["warnings"])
    x = next(f for f in out["features"] if f["column"] == "x")
    assert x["pearson"] > 0.9 and x["chart"]["type"] == "binned_means"
    assert next(f for f in out["features"] if f["column"] == "city")["chart"]["type"] == "group_means"


def test_target_analysis_classification():
    df = _drivers()
    df["tier"] = np.where(df["price"] > 1, "high", "low")
    out = _strict(analyze_target(df.drop(columns=["price", "price_copy"]), "tier"))
    assert out["task"] == "classification"
    assert out["features"][0]["column"] == "x"
    assert out["features"][0]["chart"]["type"] == "class_boxes"
    assert {c["label"] for c in out["target_summary"]["classes"]} == {"high", "low"}
    with pytest.raises(TargetAnalysisError):
        analyze_target(df, "nope")


@pytest.mark.asyncio
async def test_target_analysis_endpoint(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import datasets as datasets_api

    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = _drivers().to_csv(index=False).encode()
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="d",
        original_filename="d.csv", file_format="csv", file_size_bytes=1, s3_key=key,
        hash_sha256="0" * 64, status=JobStatus.COMPLETED,
    )
    db.add(ds)
    await db.commit()
    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/target-analysis?target=price"), headers=auth_headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["features"][1]["column"] == "x"
    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/target-analysis?target=zzz"), headers=auth_headers)
    assert resp.status_code == 422


# ── Notebook ───────────────────────────────────────────────────────────


async def _run_notebook(client, auth_headers, workspace, model, tmp_path, monkeypatch, df, query="", file="d.csv"):
    import matplotlib

    from app.api.v1 import datasets as datasets_api

    matplotlib.use("Agg")
    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    resp = await client.get(
        _url(workspace, f"/datasets/{model.training_dataset_id}/notebook{query}"), headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    nb = json.loads(resp.content)
    df.to_csv(tmp_path / file, index=False)
    monkeypatch.chdir(tmp_path)
    ns: dict = {}
    for cell in nb["cells"]:
        if cell["cell_type"] == "code":
            exec(compile("".join(cell["source"]), "<cell>", "exec"), ns)  # noqa: S102 - our own generated code
    return nb, ns


def _scores_match(ns, model):
    for key, value in ns["metrics"].items():
        assert value == pytest.approx(model.metrics[key], rel=1e-6, abs=1e-9), key


@pytest.mark.asyncio
async def test_notebook_reproduces_classification_with_text_and_imbalance(
    client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch
):
    rng = np.random.default_rng(1)
    n = 400
    x = rng.normal(size=n)
    df = pd.DataFrame({
        "x": x, "plan": rng.choice(["basic", "pro", None], n),
        "label": np.where(x > 1.1, "churn", "stay"),  # ~14% minority
    })
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, "gradient_boosting")
    nb, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)
    assert "sample_weight" in "".join("".join(c["source"]) for c in nb["cells"])


@pytest.mark.asyncio
async def test_notebook_reproduces_regression_with_dates(
    client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch
):
    rng = np.random.default_rng(2)
    n = 300
    df = pd.DataFrame({
        "when": pd.date_range("2023-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
        "size": rng.uniform(1, 10, n), "zone": rng.choice(list("nsew"), n),
    })
    df["price"] = 5 * df["size"] + (df["zone"] == "n") * 3 + rng.normal(0, 1, n)
    model = await _train(db, test_user, test_workspace, df, "price", ModelTask.REGRESSION, "random_forest")
    _, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df,
                                query=f"?model_id={model.id}")
    _scores_match(ns, model)


@pytest.mark.asyncio
async def test_notebook_reproduces_automl_and_forecast(
    client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch
):
    rng = np.random.default_rng(3)
    df = pd.DataFrame({"a": rng.normal(size=200), "b": rng.normal(size=200)})
    df["y"] = 2 * df["a"] - df["b"] + rng.normal(0, 0.3, 200)
    automl = await _train(db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "auto",
                          hyperparameters={"time_budget": 3})
    _, ns = await _run_notebook(client, auth_headers, test_workspace, automl, tmp_path, monkeypatch, df)
    _scores_match(ns, automl)

    t = np.arange(300)
    series = _seasonal(300)
    series["sales"] = series["sales"] + 0.1 * t  # trend: the model learns the change
    forecast = await _train_forecast(db, test_user, test_workspace, series, "sales", 7)
    _, ns = await _run_notebook(client, auth_headers, test_workspace, forecast, tmp_path, monkeypatch, series,
                                file="ts.csv")
    assert forecast.hyperparameters["forecast"]["learns"] == "change since last known value"
    _scores_match(ns, forecast)


@pytest.mark.asyncio
async def test_notebook_without_a_model_explores_only(client, db, test_user, test_workspace, auth_headers):
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="plain",
        original_filename="p.csv", file_format="csv", file_size_bytes=1, s3_key="k",
        hash_sha256="0" * 64, status=JobStatus.COMPLETED,
        profile={"columns": [{"name": "a", "kind": "numeric"}, {"name": "b", "kind": "categorical"}]},
    )
    db.add(ds)
    await db.commit()
    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/notebook"), headers=auth_headers)
    assert resp.status_code == 200
    code = "".join("".join(c["source"]) for c in json.loads(resp.content)["cells"] if c["cell_type"] == "code")
    assert "fit(" not in code and "NUMERIC = ['a']" in code
    other = uuid.uuid4()
    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/notebook?model_id={other}"), headers=auth_headers)
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_model_notebook_cannot_be_injected(client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch):
    import ast

    from tests.test_security_step1 import EVIL_COLUMN, EVIL_NAME

    rng = np.random.default_rng(4)
    n = 120
    df = pd.DataFrame({EVIL_COLUMN: rng.normal(size=n)})
    df["label"] = np.where(df[EVIL_COLUMN] > 0, "a'); import os; ('", "b")
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, "random_forest")
    ds = await db.get(Dataset, model.training_dataset_id)
    ds.name = EVIL_NAME
    model.name = "<script>alert(1)</script>"
    await db.commit()
    nb, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df,
                                 file=f"{EVIL_NAME}.csv")
    assert "os" not in ns  # nothing smuggled in ran
    _scores_match(ns, model)
    code = "\n".join("".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "code")
    tree = ast.parse(code)
    assert not any(isinstance(n, (ast.Import, ast.ImportFrom)) and any(a.name == "os" for a in n.names)
                   for n in ast.walk(tree))
    markdown = "".join("".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "markdown")
    assert "<script" not in markdown


# ── Dataset chat ───────────────────────────────────────────────────────


class _Msg:
    def __init__(self, content=None, tool_calls=None):
        self.content, self.tool_calls = content, tool_calls


class _Call:
    def __init__(self, id, name, arguments):
        from types import SimpleNamespace
        self.id, self.function = id, SimpleNamespace(name=name, arguments=arguments)


class _ScriptedClient:
    """Asks for the mean of 'amount', then answers with whatever the tool returned."""

    def __init__(self, reject_tools=False):
        from types import SimpleNamespace
        self.calls: list[dict] = []
        self.reject_tools = reject_tools
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    async def _create(self, **kwargs):
        from types import SimpleNamespace
        self.calls.append(kwargs)
        if "tools" in kwargs and self.reject_tools:
            raise RuntimeError("400 tools are not supported by this model")
        msgs = kwargs["messages"]
        if "tools" in kwargs and msgs[-1]["role"] == "user":
            msg = _Msg(tool_calls=[_Call("c1", "aggregate", json.dumps(
                {"column": "amount", "agg": "mean", "filters": [{"column": "region", "op": "==", "value": "west"}]}))])
        elif msgs[-1]["role"] == "tool":
            msg = _Msg(content="Mean is " + str(json.loads(msgs[-1]["content"])["value"]))
        else:
            msg = _Msg(content="From the summary only.")
        return SimpleNamespace(choices=[SimpleNamespace(message=msg)])


@pytest.mark.asyncio
@pytest.mark.parametrize("reject_tools", [False, True])
async def test_chat_computes_on_every_row(client, db, test_user, test_workspace, auth_headers, monkeypatch, reject_tools):
    from app.api.v1 import datasets as datasets_api
    from app.core.config import settings
    from app.services import llm as llm_mod

    scripted = _ScriptedClient(reject_tools=reject_tools)
    monkeypatch.setattr(llm_mod, "create_llm_client", lambda **k: scripted)
    monkeypatch.setattr(settings, "LLM_API_KEY", "test-key")
    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)

    # The first 15 rows are nothing like the rest.
    df = pd.DataFrame({"amount": [1000.0] * 15 + [10.0] * 985, "region": ["west"] * 500 + ["east"] * 500})
    key = f"datasets/{uuid.uuid4()}.csv"
    FakeStorage.objects[key] = df.to_csv(index=False).encode()
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="sales",
        original_filename="s.csv", file_format="csv", file_size_bytes=1, s3_key=key,
        hash_sha256="0" * 64, status=JobStatus.COMPLETED, row_count=1000, column_count=2,
        profile=DataProfiler().profile(df),
    )
    db.add(ds)
    await db.commit()
    resp = await client.post(_url(test_workspace, f"/datasets/{ds.id}/chat"),
                             json={"message": "Average amount in the west?"}, headers=auth_headers)
    assert resp.status_code == 200, resp.text
    reply = resp.json()["reply"]
    if reject_tools:
        assert reply == "From the summary only."
        assert "cannot run queries" in scripted.calls[-1]["messages"][0]["content"]
    else:
        expected = (15 * 1000 + 485 * 10) / 500
        assert reply == f"Mean is {expected}"
    assert [m["role"] for m in resp.json()["history"]] == ["user", "assistant"]


def test_query_tools_validate_everything():
    from app.services.data_query import run_tool

    df = pd.DataFrame({"x": [1.0, 2.0, 3.0, None], "g": ["a", "a", "b", None]})
    assert run_tool(df, "aggregate", {"column": "x", "agg": "sum", "group_by": "g"})["values"] == {"a": 3.0, "b": 3.0, "(missing)": 0.0}
    assert run_tool(df, "count_rows", {"filters": [{"column": "x", "op": ">", "value": 1}]})["count"] == 2
    assert "error" in run_tool(df, "aggregate", {"column": "__import__('os')", "agg": "mean"})
    assert "error" in run_tool(df, "count_rows", {"filters": [{"column": "x", "op": "__eq__", "value": 1}]})
    assert "error" in run_tool(df, "aggregate", {"column": "x", "agg": "eval"})
    assert "error" in run_tool(df, "count_rows", {"filters": [{"column": "x", "op": ">", "value": "abc"}]})
    assert run_tool(df, "correlation", {"column_a": "x", "column_b": "x"})["correlation"] == pytest.approx(1)


# ── Review follow-ups ──────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_notebook_reproduces_automl_with_imbalanced_classes(
    client, db, test_user, test_workspace, auth_headers, tmp_path, monkeypatch
):
    rng = np.random.default_rng(5)
    n = 400
    x = rng.normal(size=n)
    df = pd.DataFrame({"x": x, "z": rng.normal(size=n), "label": np.where(x > 1.1, "rare", "common")})
    model = await _train(db, test_user, test_workspace, df, "label", ModelTask.CLASSIFICATION, "auto",
                         hyperparameters={"time_budget": 60, "automl_max_iter": 15})
    nb, ns = await _run_notebook(client, auth_headers, test_workspace, model, tmp_path, monkeypatch, df)
    _scores_match(ns, model)


@pytest.mark.asyncio
async def test_exploration_notebook_reads_old_profiles(client, db, test_user, test_workspace, auth_headers):
    ds = Dataset(
        id=uuid.uuid4(), workspace_id=test_workspace.id, uploader_id=test_user.id, name="old",
        original_filename="o.csv", file_format="csv", file_size_bytes=1, s3_key="k",
        hash_sha256="0" * 64, status=JobStatus.COMPLETED,
        profile={"columns": [{"name": "a", "dtype": "float64"}, {"name": "b", "dtype": "object"},
                             {"name": "c", "dtype": "bool"}, {"name": "d", "dtype": "datetime64[ns]"}]},
    )
    db.add(ds)
    await db.commit()
    resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/notebook"), headers=auth_headers)
    code = "".join("".join(c["source"]) for c in json.loads(resp.content)["cells"] if c["cell_type"] == "code")
    assert "NUMERIC = ['a']" in code and "CATEGORICAL = ['b', 'c']" in code and "DATES = ['d']" in code


def test_target_analysis_with_blank_dates():
    df = _drivers()
    df["when"] = pd.date_range("2024-01-01", periods=len(df)).astype(str)
    df.loc[::5, "when"] = None
    out = _strict(analyze_target(df, "price"))
    assert "when" in [f["column"] for f in out["features"]]


def test_summary_prompt_drops_matrices_and_charts():
    from app.services.llm import _profile_for_prompt

    df = _drivers()
    profile = DataProfiler().profile(df)
    profile["charts"] = ChartGenerator().generate_charts(df, profile)
    slim = _profile_for_prompt(profile)
    assert "charts" not in slim and "pearson" not in slim["correlations"]
    assert slim["correlations"]["high_correlations"] and slim["columns"]


@pytest.mark.asyncio
async def test_exports_accept_the_new_profile(client, db, test_user, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import datasets as datasets_api
    from app.core.config import settings

    monkeypatch.setattr(datasets_api, "StorageService", FakeStorage)
    monkeypatch.setattr(settings, "LLM_API_KEY", "")
    rng = np.random.default_rng(6)
    n = 120
    df = pd.DataFrame({
        "x": rng.normal(size=n), "flag": rng.choice([True, False], n), "const": 1,
        "empty": [None] * n, "city": rng.choice(list("abc"), n),
    })
    df["y"] = 2 * df["x"] + df["flag"] + rng.normal(0, 0.2, n)
    model = await _train(db, test_user, test_workspace, df, "y", ModelTask.REGRESSION, "random_forest")
    ds = await db.get(Dataset, model.training_dataset_id)
    profile = DataProfiler().profile(df)
    profile["charts"] = ChartGenerator().generate_charts(df, profile)
    ds.profile = _strict(profile)
    ds.columns_meta = profile["columns"]
    ds.row_count, ds.column_count = len(df), len(df.columns)
    await db.commit()
    for path in ("export/pptx", "export/pptx-ai", "export/powerbi"):
        resp = await client.get(_url(test_workspace, f"/datasets/{ds.id}/{path}?model_id={model.id}"),
                                headers=auth_headers)
        assert resp.status_code == 200, (path, resp.text[:500])
        assert len(resp.content) > 1000
