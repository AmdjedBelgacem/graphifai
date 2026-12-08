"""Competition mode: reading the brief, validation that matches the test, the competition's own metric,
a submission matched to the sample file by id, a notebook that writes the same file, and the API."""
from __future__ import annotations

import io
import json
import os
import types
import uuid
import zipfile

import numpy as np
import pandas as pd
import pytest

from app.services import competition as C
from app.services import competition_engine as E
from app.services.notebook import competition_notebook
from tests.test_inference_e2e import FakeStorage, _url

FAST = C.RunSettings(time_budget=30, max_trials=2, folds=3)


# ── Synthetic competitions ──────────────────────────────────────────────


def _files(kind: str, n: int = 500, seed: int = 0):
    rng = np.random.default_rng(seed)

    def frame(rows, start):
        return pd.DataFrame({"id": np.arange(start, start + rows), "a": rng.normal(size=rows),
                             "b": rng.normal(size=rows), "c": rng.choice(["x", "y", "z"], rows),
                             "d": rng.integers(0, 100, rows)})

    train, test = frame(n, 0), frame(160, 50_000)
    z = 1.5 * train.a + (train.c == "x") - train.b + rng.normal(scale=0.7, size=n)
    if kind == "auc":
        train["target"] = (z > 0).astype(int)
        sample = pd.DataFrame({"id": test.id, "target": 0.5})
        brief = "Submissions are evaluated on area under the ROC curve between the predicted probability and the target."
    elif kind == "log_loss":
        train["target"] = np.where(z < -1, "Low", np.where(z < 1, "Mid", "High"))
        sample = pd.DataFrame({"id": test.id, "High": 1 / 3, "Low": 1 / 3, "Mid": 1 / 3})
        brief = "Submissions are evaluated using the multi-class logarithmic loss."
    elif kind == "rmsle":
        train["target"] = np.exp(z / 2) * 10
        sample = pd.DataFrame({"id": test.id, "target": 0.0})
        brief = "The evaluation metric for this competition is Root Mean Squared Logarithmic Error."
    elif kind == "qwk":
        train["target"] = np.clip(np.round(z + 2), 0, 4).astype(int)
        sample = pd.DataFrame({"id": test.id, "target": 0})
        brief = "Submissions are scored based on the quadratic weighted kappa."
    elif kind == "map":
        train["target"] = np.where(z < -1, "Low", np.where(z < 1, "Mid", "High"))
        sample = pd.DataFrame({"id": test.id, "target": "Low Mid High"})
        brief = "Submissions are evaluated according to the Mean Average Precision @ 3 (MAP@3)."
    else:  # labels as text, accuracy
        train["target"] = np.where(z > 0, "yes", "no")
        sample = pd.DataFrame({"id": test.id, "target": "no"})
        brief = "Submissions are evaluated on accuracy."
    return train, test, sample.sample(frac=1, random_state=1).reset_index(drop=True), brief


# ── Reading the brief ───────────────────────────────────────────────────


@pytest.mark.parametrize("text,expected", [
    ("Submissions are evaluated on Root Mean Squared Logarithmic Error.", ("rmsle", None)),
    ("The metric is RMSE between predicted and observed.", ("rmse", None)),
    ("Evaluated on area under the ROC curve.", ("roc_auc", None)),
    ("Scored by multi-class log loss.", ("log_loss", None)),
    ("Submissions are evaluated according to the Mean Average Precision @ 3 (MAP@3).", ("map_at_k", 3)),
    ("Submissions are scored based on the quadratic weighted kappa.", ("qwk", None)),
    ("Evaluation uses the macro F1 score.", ("f1_macro", None)),
    ("We value accuracy. Submissions are evaluated on mean absolute error.", ("mae", None)),
    ("Nothing about scoring here.", (None, None)),
])
def test_metric_from_brief(text, expected):
    assert E.metric_from_text(text) == expected


@pytest.mark.parametrize("kind,output,metric", [
    ("auc", "probability", "roc_auc"), ("log_loss", "probabilities", "log_loss"), ("rmsle", "value", "rmsle"),
    ("qwk", "label", "qwk"), ("map", "ranked", "map_at_k"), ("acc", "label", "accuracy"),
])
def test_spec_from_files_and_brief(kind, output, metric):
    train, test, sample, brief = _files(kind)
    spec = C.infer_spec(train, test, sample, brief)
    assert (spec["target"], spec["id_column"], spec["output"], spec["metric"]) == ("target", "id", output, metric)
    assert spec["prediction_columns"] == [c for c in sample.columns if c != "id"]
    C.validate_spec(spec, train, test, sample)


@pytest.mark.parametrize("kind,output,metric", [
    ("auc", "probability", "roc_auc"), ("log_loss", "probabilities", "log_loss"), ("rmsle", "value", "rmse"),
    ("map", "ranked", "map_at_k"), ("acc", "label", "accuracy"),
])
def test_without_a_brief_the_sample_file_decides_and_says_so(kind, output, metric):
    train, test, sample, _ = _files(kind)
    if kind == "auc":
        sample["target"] = np.linspace(0.1, 0.9, len(sample))
    spec = C.infer_spec(train, test, sample, "")
    assert (spec["output"], spec["metric"], spec["source"]["metric"]) == (output, metric, "default")
    assert any("doesn't name a metric" in n for n in spec["notes"])


def test_spec_problems_are_refused():
    train, test, sample, brief = _files("rmsle")
    spec = C.infer_spec(train, test, sample, brief)
    with pytest.raises(C.CompetitionError, match="Unknown metric"):
        C.validate_spec({**spec, "metric": "made_up"}, train, test, sample)
    with pytest.raises(C.CompetitionError, match="classes"):
        C.validate_spec({**spec, "metric": "accuracy"}, train, test, sample)
    negative = train.assign(target=train.target - 100)
    with pytest.raises(C.CompetitionError, match="≥ 0"):
        C.validate_spec(spec, negative, test, sample)
    train3, test3, sample3, _ = _files("log_loss")
    spec3 = C.infer_spec(train3, test3, sample3, "")
    with pytest.raises(C.CompetitionError, match="exactly two classes"):
        C.validate_spec({**spec3, "metric": "pr_auc"}, train3, test3, sample3)
    with pytest.raises(C.CompetitionError, match="sample file's columns"):
        C.validate_spec({**spec3, "prediction_columns": ["High", "Mid", "Low"]}, train3, test3, sample3)


# ── Validation like the test ────────────────────────────────────────────


def test_unseen_groups_and_later_dates_change_the_folds():
    train, test, sample, brief = _files("auc")
    rng = np.random.default_rng(3)
    train["patient"] = rng.integers(0, 60, len(train)).astype(str)
    test["patient"] = (rng.integers(0, 20, len(test)) + 1000).astype(str)
    spec = C.infer_spec(train, test, sample, brief)
    chosen = C.choose_validation(spec, train, test)
    assert chosen["scheme"] == "group" and chosen["group_column"] == "patient"
    folds = E.make_folds(train.target.to_numpy(), task="classification", scheme="group", n_folds=3,
                         groups=train.patient)
    for tr, va in folds:
        assert not set(train.patient.iloc[tr]) & set(train.patient.iloc[va])

    train["day"] = pd.date_range("2024-01-01", periods=len(train), freq="D").astype(str)
    test["day"] = pd.date_range("2026-01-01", periods=len(test), freq="D").astype(str)
    chosen = C.choose_validation(spec, train, test)
    assert chosen["scheme"] == "time" and chosen["time_column"] == "day"
    folds = E.make_folds(train.target.to_numpy(), task="classification", scheme="time", n_folds=3,
                         times=train.day)
    for tr, va in folds:
        assert pd.to_datetime(train.day.iloc[tr]).max() < pd.to_datetime(train.day.iloc[va]).min()

    shuffled = C.choose_validation({**spec, "validation": {"scheme": "kfold"}}, train, test)
    assert shuffled["scheme"] == "kfold"


# ── Submission ──────────────────────────────────────────────────────────


def test_submission_follows_the_sample_file_by_id_and_checks_catch_mistakes():
    test = pd.DataFrame({"id": [10, 11, 12, 13]})
    sample = pd.DataFrame({"id": [13, 10, 12, 11], "label": ["a", "a", "a", "a"]})
    spec = {"id_column": "id", "prediction_columns": ["label"], "output": "label", "metric": "accuracy"}
    sub = E.build_submission(spec, test["id"], np.array([0, 1, 1, 0]), ["a", "b"], sample)
    assert sub.to_dict("list") == {"id": [13, 10, 12, 11], "label": ["a", "a", "b", "b"]}
    checks = {c["check"]: c["ok"] for c in E.check_submission(sub, spec, test_ids=test["id"], sample=sample,
                                                                classes=["a", "b"])}
    assert all(checks.values()), checks

    sample_extra = pd.concat([sample, pd.DataFrame({"id": [99], "label": ["a"]})], ignore_index=True)
    sub = E.build_submission(spec, test["id"], np.array([0, 1, 1, 0]), ["a", "b"], sample_extra)
    checks = {c["check"]: c["ok"] for c in E.check_submission(sub, spec, test_ids=test["id"], sample=sample_extra,
                                                                classes=["a", "b"])}
    assert not checks["No blanks"] and not checks["Ids found in the test file"]

    # Whole-number classes are written as the sample writes them: 1, not 1.0.
    spec_num = {**spec, "prediction_columns": ["label"]}
    sub = E.build_submission(spec_num, test["id"], np.array([1, 0, 1, 0]), [0, 1],
                             sample.assign(label=0))
    assert sub["label"].tolist() == [0, 1, 1, 0] and sub["label"].dtype.kind == "i"


def test_metrics_match_their_definitions():
    y = np.array([0, 1, 2, 2, 1])
    proba = np.array([[.7, .2, .1], [.1, .8, .1], [.2, .2, .6], [.1, .5, .4], [.3, .4, .3]])
    ranked = E.decide("map_at_k", proba, None, 3)
    # Ranks of the truth: 1, 1, 1, 2, 1 → (1 + 1 + 1 + 1/2 + 1) / 5
    assert E.metric_score("map_at_k", y, ranked, k=3) == pytest.approx(0.9)
    assert E.metric_score("rmsle", [0, 9], [0, 99]) == pytest.approx(np.sqrt(np.log(10) ** 2 / 2))
    assert E.better("log_loss", 0.3, 0.4) and E.better("roc_auc", 0.9, 0.8)


# ── Runs, reproduced by the notebook ────────────────────────────────────


def _exec_notebook(nb: dict, folder) -> dict:
    ns: dict = {}
    cwd = os.getcwd()
    os.chdir(folder)
    try:
        for cell in nb["cells"]:
            if cell["cell_type"] == "code":
                exec(compile("".join(cell["source"]), "<cell>", "exec"), ns)  # noqa: S102 - our own generated code
    finally:
        os.chdir(cwd)
    return ns


@pytest.mark.parametrize("kind", ["auc", "log_loss", "rmsle", "qwk", "map"])
def test_run_beats_the_baseline_and_the_notebook_writes_the_same_submission(kind, tmp_path):
    import matplotlib

    matplotlib.use("Agg")
    train, test, sample, brief = _files(kind)
    spec = C.infer_spec(train, test, sample, brief)
    task = spec["task"]
    settings = C.RunSettings(time_budget=30, max_trials=2, folds=3,
                             candidates=("lightgbm", "logistic_regression" if task == "classification" else "ridge"))
    result = C.run(spec, train, test, sample, settings)
    report = result.report
    assert report["submission"]["valid"], report["submission"]["checks"]
    est, base = report["estimate"]["mean"], report["estimate"]["baseline"]["mean"]
    assert E.better(spec["metric"], est, base), (est, base)
    assert len(report["estimate"]["fold_scores"]) == 3 and report["estimate"]["std"] is not None
    assert result.submission["id"].tolist() == sample["id"].tolist()
    assert result.submission.isna().sum().sum() == 0
    if kind == "rmsle":
        assert (result.submission["target"] >= 0).all() and report["blend"]["log_target"]
    if kind == "log_loss":
        assert np.allclose(result.submission[["High", "Low", "Mid"]].sum(axis=1), 1)
    if kind == "map":
        assert result.submission["target"].str.split().map(len).eq(3).all()

    for name, df in (("train", train), ("test", test), ("sample", sample)):
        df.to_csv(tmp_path / f"{name}.csv", index=False)
    datasets = {role: types.SimpleNamespace(name=role, file_format="csv") for role in ("train", "test", "sample")}
    nb = competition_notebook(types.SimpleNamespace(name="Demo 'quoted' <b>name</b>"), result.artifacts, datasets)
    ns = _exec_notebook(nb, tmp_path)
    assert ns["scored"]["mean"] == pytest.approx(est, rel=1e-9, abs=1e-12)
    mine = pd.read_csv(tmp_path / "submission.csv")
    platform = pd.read_csv(io.StringIO(result.submission.to_csv(index=False)))
    assert list(mine.columns) == list(platform.columns)
    for col in mine.columns:
        if pd.api.types.is_numeric_dtype(platform[col]):
            assert np.allclose(mine[col], platform[col], rtol=1e-9, atol=1e-12)
        else:
            assert mine[col].tolist() == platform[col].tolist()

    from app.services.competition_deck import build_competition_deck

    deck = build_competition_deck("Demo", brief, report)
    with zipfile.ZipFile(io.BytesIO(deck)) as z:
        slides = [n for n in z.namelist() if n.startswith("ppt/slides/slide")]
    assert len(slides) == 10


# ── API ─────────────────────────────────────────────────────────────────


class Storage(FakeStorage):
    from app.services.storage import StorageService as _Real

    compute_hash = staticmethod(_Real.compute_hash)

    async def delete(self, key):
        self.objects.pop(key, None)


@pytest.mark.asyncio
async def test_api_from_brief_to_submission(client, db, test_workspace, auth_headers, monkeypatch):
    from app.api.v1 import competitions as competitions_api
    from app.api.v1 import datasets as datasets_api
    from app.tasks import competition as competition_task
    from tests.conftest import TestSessionLocal

    Storage.objects = {}
    for mod in (datasets_api, competitions_api, competition_task):
        monkeypatch.setattr(mod, "StorageService", Storage, raising=False)
    monkeypatch.setattr(datasets_api.analyze_dataset, "delay", lambda *a, **k: None)
    monkeypatch.setattr(competition_task, "create_async_session", lambda: TestSessionLocal)
    queued: list[str] = []
    monkeypatch.setattr(competition_task.run_competition, "delay", lambda i: queued.append(i))
    monkeypatch.setattr(C, "CANDIDATES", {"classification": ("lightgbm", "logistic_regression"),
                                          "regression": ("lightgbm", "ridge")})

    train, test, sample, brief = _files("auc")
    ids = {}
    for name, df in (("train", train), ("test", test), ("sample", sample)):
        resp = await client.post(_url(test_workspace, "/datasets/upload"), headers=auth_headers,
                                 files={"file": (f"{name}.csv", df.to_csv(index=False).encode(), "text/csv")},
                                 data={"name": name})
        assert resp.status_code == 201, resp.text
        ids[name] = resp.json()["id"]

    resp = await client.get(_url(test_workspace, "/competitions/metrics"), headers=auth_headers)
    assert {"roc_auc", "rmsle", "map_at_k", "qwk"} <= {m["key"] for m in resp.json()["data"]}

    resp = await client.post(_url(test_workspace, "/competitions"), headers=auth_headers, json={
        "name": "Churn challenge", "brief": brief, "train_dataset_id": ids["train"],
        "test_dataset_id": ids["test"], "sample_dataset_id": ids["sample"]})
    assert resp.status_code == 201, resp.text
    comp = resp.json()
    assert comp["status"] == "draft" and comp["spec"]["metric"] == "roc_auc"
    assert comp["spec"]["output"] == "probability" and comp["spec"]["source"]["reader"] == "rules"
    url = _url(test_workspace, f"/competitions/{comp['id']}")

    resp = await client.patch(url, headers=auth_headers, json={"spec": {"metric": "rmse"}})
    assert resp.status_code == 422, resp.text
    resp = await client.patch(url, headers=auth_headers, json={"spec": {"metric": "log_loss"}})
    assert resp.status_code == 200 and resp.json()["spec"]["metric"] == "log_loss"

    resp = await client.get(url + "/submission", headers=auth_headers)
    assert resp.status_code == 404

    resp = await client.post(url + "/run", headers=auth_headers, json={"time_budget": 60, "folds": 3, "max_trials": 2})
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "queued" and queued == [comp["id"]]
    resp = await client.post(url + "/run", headers=auth_headers, json={"time_budget": 60})
    assert resp.status_code == 409

    await competition_task._run(comp["id"])
    resp = await client.get(url, headers=auth_headers)
    done = resp.json()
    assert done["status"] == "completed", done["error_message"]
    assert done["submission_valid"] and done["metric"] == "log_loss" and done["higher_is_better"] is False
    assert done["report"]["estimate"]["mean"] < done["report"]["estimate"]["baseline"]["mean"]

    resp = await client.get(url + "/submission", headers=auth_headers)
    assert resp.status_code == 200 and "attachment" in resp.headers["content-disposition"]
    submission = pd.read_csv(io.BytesIO(resp.content))
    assert submission["id"].tolist() == sample["id"].tolist() and submission["target"].between(0, 1).all()

    resp = await client.get(url + "/notebook", headers=auth_headers)
    assert resp.status_code == 200
    nb = json.loads(resp.content)
    assert any("submission.csv" in "".join(c["source"]) for c in nb["cells"])

    resp = await client.get(url + "/presentation", headers=auth_headers)
    assert resp.status_code == 200 and resp.content[:2] == b"PK"

    resp = await client.get(url + "/powerbi", headers=auth_headers)
    assert resp.status_code == 200 and "Power BI" in resp.headers["content-disposition"]
    with zipfile.ZipFile(io.BytesIO(resp.content)) as z:
        names = z.namelist()
        model = json.loads(z.read(next(n for n in names if n.endswith("/model.bim"))))
    tables = {t["name"] for t in model["model"]["tables"]}
    assert {"Summary", "Models", "Training rows", "Test predictions"} <= tables  # the stored rows file was read
    assert "Churn challenge/Churn challenge.pbip" in names

    resp = await client.get(_url(test_workspace, "/competitions"), headers=auth_headers)
    assert [c["id"] for c in resp.json()["data"]] == [comp["id"]]

    other = str(uuid.uuid4())
    assert (await client.get(_url(test_workspace, f"/competitions/{other}"), headers=auth_headers)).status_code == 404
    assert (await client.delete(url, headers=auth_headers)).status_code == 204
    assert (await client.get(url, headers=auth_headers)).status_code == 404
