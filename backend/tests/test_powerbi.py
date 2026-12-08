"""The Power BI project of a competition run (app/services/powerbi.py).

Power BI Desktop can't run here, so these check what can be checked offline:
* every JSON file against Microsoft's published schemas (vendored in fixtures/powerbi_schemas, MIT);
* every field a visual uses, and every column a DAX measure names, exists in model.bim;
* every embedded table decodes the way Power Query will read it, with one value per column;
* file and folder names Windows accepts.
"""
from __future__ import annotations

import base64
import io
import json
import re
import zipfile
import zlib
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from jsonschema import Draft7Validator, Draft202012Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT7

from app.services import competition as C
from app.services import powerbi as P
from tests.test_competition import _files

SCHEMAS = Path(__file__).parent / "fixtures" / "powerbi_schemas"
PREFIX = "https://developer.microsoft.com/json-schemas/fabric/"


def _registry() -> Registry:
    resources = []
    for path in SCHEMAS.rglob("*.json"):
        doc = json.loads(path.read_text())
        url = PREFIX + path.relative_to(SCHEMAS).as_posix()
        resources.append((url, Resource.from_contents(doc, default_specification=DRAFT7)))
    return Registry().with_resources(resources)


REGISTRY = _registry()


def _validate(doc: dict, where: str):
    url = doc["$schema"]
    schema = REGISTRY.contents(url)
    cls = Draft202012Validator if "2020-12" in str(schema.get("$schema", "")) else Draft7Validator
    errors = sorted(cls(schema, registry=REGISTRY).iter_errors(doc), key=lambda e: list(e.path))
    assert not errors, f"{where}: " + "; ".join(f"{list(e.path)}: {e.message[:200]}" for e in errors[:5])


def _run(kind: str):
    train, test, sample, brief = _files(kind)
    spec = C.infer_spec(train, test, sample, brief)
    task = spec["task"]
    settings = C.RunSettings(time_budget=30, max_trials=1, folds=3,
                             candidates=("lightgbm", "logistic_regression" if task == "classification" else "ridge"))
    result = C.run(spec, train, test, sample, settings)
    return result, train, test


@pytest.fixture(scope="module", params=["auc", "log_loss", "rmsle"])
def built(request):
    result, train, test = _run(request.param)
    spec = result.report["spec"]
    test_rows = P.test_predictions(test, result.submission, spec["id_column"])
    project = P.build_project(f"Churn ‘{request.param}’: test/1", result.report, result.rows, train, test_rows)
    return request.param, result, project


def _files_of(project) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(project.zip())) as z:
        return {n: z.read(n) for n in z.namelist()}


def _model(files) -> dict:
    return json.loads(next(v for k, v in files.items() if k.endswith("/model.bim")))


def _decode(partition: dict) -> tuple[list[str], list[list]]:
    m = "\n".join(partition["source"]["expression"])
    blob = re.search(r'Binary\.FromText\("([A-Za-z0-9+/=]+)"', m).group(1)
    rows = json.loads(zlib.decompress(base64.b64decode(blob), -15))
    names = re.findall(r'#"((?:[^"]|"")*)" = _t', m)
    return [n.replace('""', '"') for n in names], rows


def test_every_json_file_matches_microsofts_schema(built):
    _, _, project = built
    files = _files_of(project)
    checked = 0
    for path, content in files.items():
        if not path.endswith((".json", ".pbip", ".pbir", ".pbism", ".platform")) or "/StaticResources/" in path:
            continue
        doc = json.loads(content)
        if "$schema" in doc:
            _validate(doc, path)
            checked += 1
    pages = [p for p in files if p.endswith("/page.json")]
    visuals = [p for p in files if p.endswith("/visual.json")]
    assert len(pages) == 5 and len(visuals) >= 20
    assert checked == 8 + len(pages) + len(visuals)  # pbip, pbism, pbir, 2 × .platform, version, report, pages


def test_the_layout_power_bi_desktop_expects(built):
    _, _, project = built
    files = _files_of(project)
    root = project.name
    assert re.fullmatch(r"[\w\- ]+", root) and len(root) <= 40
    for path in files:
        assert path.startswith(root + "/") and len(path) < 200, path
        assert not re.search(r'[<>:"\\|?*]', path), path
    for need in (f"{root}.pbip", f"{root}.SemanticModel/definition.pbism", f"{root}.SemanticModel/model.bim",
                 f"{root}.Report/definition.pbir", f"{root}.Report/definition/report.json",
                 f"{root}.Report/definition/version.json", f"{root}.Report/definition/pages/pages.json",
                 f"{root}.Report/StaticResources/SharedResources/BaseThemes/{P.BASE_THEME}.json",
                 f"{root}.Report/StaticResources/RegisteredResources/{P.CUSTOM_THEME}", "README.md"):
        assert f"{root}/{need}" in files, need
    pbir = json.loads(files[f"{root}/{root}.Report/definition.pbir"])
    assert pbir["datasetReference"]["byPath"]["path"] == f"../{root}.SemanticModel"
    pages = json.loads(files[f"{root}/{root}.Report/definition/pages/pages.json"])
    folders = {p.split("/")[-2] for p in files if p.endswith("/page.json")}
    assert set(pages["pageOrder"]) == folders
    for path in files:  # page and visual folders: word characters and hyphens only
        for part in re.findall(r"/(?:pages|visuals)/([^/]+)/", path):
            assert re.fullmatch(r"[\w-]+", part), path
    report = json.loads(files[f"{root}/{root}.Report/definition/report.json"])
    shipped = {i["path"] for pkg in report["resourcePackages"] for i in pkg["items"]}
    assert shipped == {f"BaseThemes/{P.BASE_THEME}.json", P.CUSTOM_THEME}


def test_every_field_and_measure_reference_exists_in_the_model(built):
    _, _, project = built
    model = _model(_files_of(project))["model"]
    fields = {(t["name"], c["name"]) for t in model["tables"] for c in t["columns"]}
    measures = {(t["name"], m["name"]) for t in model["tables"] for m in t.get("measures", [])}
    for ref in project.field_refs:
        assert ref in fields | measures, ref
    for t in model["tables"]:
        names = [c["name"].casefold() for c in t["columns"]] + [m["name"].casefold() for m in t.get("measures", [])]
        assert len(names) == len(set(names)), t["name"]
        for c in t["columns"]:
            if "sortByColumn" in c:
                assert (t["name"], c["sortByColumn"]) in fields
        for m in t.get("measures", []):
            for table, col in re.findall(r"'((?:[^']|'')+)'\[((?:[^\]]|\]\])+)\]", m["expression"]):
                assert (table.replace("''", "'"), col.replace("]]", "]")) in fields, (m["name"], table, col)
    assert len({t["name"] for t in model["tables"]}) == len(model["tables"])


def test_embedded_rows_decode_with_one_typed_value_per_column(built):
    kind, result, project = built
    model = _model(_files_of(project))["model"]
    by = {}
    for t in model["tables"]:
        names, rows = _decode(t["partitions"][0])
        assert names == [c["name"] for c in t["columns"]]
        for row in rows:
            assert len(row) == len(names)
            for value, col in zip(row, t["columns"]):
                if value is None:
                    continue
                assert isinstance(value, str)
                if col["dataType"] == "double":
                    float(value)
                elif col["dataType"] == "int64":
                    int(value)
        assert all(line.count('"') % 2 == 0 for line in t["partitions"][0]["source"]["expression"]), t["name"]
        by[t["name"]] = (names, rows)

    summary = dict(zip(*[by["Summary"][0], by["Summary"][1][0]]))
    assert float(summary["CV score"]) == pytest.approx(result.report["estimate"]["mean"])
    names, rows = by["Training rows"]
    assert len(rows) == len(result.rows)
    assert {"a", "b", "c", "d"} <= set(names)  # the inputs ride along
    names, rows = by["Test predictions"]
    assert len(rows) == len(result.submission)
    if kind == "auc":
        assert "Prediction band" in names and "Correct" in by["Training rows"][0]
        at = by["Training rows"][0].index("Correct")
        correct = [int(r[at]) for r in by["Training rows"][1] if r[at] is not None]
        assert 0.6 < np.mean(correct) <= 1
    if kind == "log_loss":
        assert "Most likely class" in names
    if kind == "rmsle":
        assert "Absolute error" in by["Training rows"][0]


def test_out_of_fold_rows_follow_the_folds_and_the_reported_score():
    result, train, _ = _run("auc")
    rows = result.rows
    assert len(rows) == len(train) and rows["fold"].notna().all()
    assert sorted(rows["fold"].unique().tolist()) == [1, 2, 3]
    from sklearn.metrics import roc_auc_score

    auc = roc_auc_score((rows["actual"] == "1").astype(int), rows["probability"])
    assert auc == pytest.approx(result.report["estimate"]["score"], abs=1e-9)


def test_an_older_run_without_rows_still_exports_and_big_tables_are_sampled(monkeypatch):
    result, train, test = _run("rmsle")
    old = P.build_project("Old run", result.report)
    names = {t.name for t in old.tables}
    assert names == {"Summary", "Models", "Fold scores", "Columns", "Checks"}
    assert len([p for p in _files_of(old) if p.endswith("/page.json")]) == 3

    monkeypatch.setattr(P, "MAX_ROWS", 100)
    spec = result.report["spec"]
    small = P.build_project("Sampled", result.report, result.rows, train,
                            P.test_predictions(test, result.submission, spec["id_column"]))
    sizes = {t.name: len(t.rows) for t in small.tables}
    assert sizes["Training rows"] == 100 and sizes["Test predictions"] == 100
    readme = _files_of(small)["Sampled/README.md"].decode()
    assert "Training rows: 100 rows" in readme


def test_test_predictions_match_by_id_not_position():
    test = pd.DataFrame({"id": [3, 1, 2], "x": [30, 10, 20]})
    submission = pd.DataFrame({"id": ["1", "2", "3"], "target": [0.1, 0.2, 0.3]})
    joined = P.test_predictions(test, submission, "id")
    assert joined["target"].tolist() == [0.3, 0.1, 0.2] and joined["x"].tolist() == [30, 10, 20]


@pytest.mark.parametrize("name,expected", [("Customer churn", "Customer churn"), ('a/b:c*"d"', "a b c d"),
                                           ("   ", "Competition"), ("x" * 60, "x" * 40)])
def test_safe_names(name, expected):
    assert P.safe_name(name) == expected
