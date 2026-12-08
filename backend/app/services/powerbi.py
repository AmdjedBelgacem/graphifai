"""A Power BI project (PBIP) of a competition run: semantic model + report, data embedded.

The project opens in Power BI Desktop (``<name>.pbip``) and refreshes with no setup: every table's
rows are embedded in its Power Query step the way Desktop's own "Enter data" tables are (JSON rows,
deflate-compressed, base64). Row tables are capped at ``MAX_ROWS`` (a seeded sample) and at
``MAX_FEATURES`` input columns; the README and the report say so.

Layout (Microsoft's PBIP docs + the published JSON schemas, ``tests/fixtures/powerbi_schemas``)::

    <name>/<name>.pbip
    <name>/<name>.SemanticModel/definition.pbism, model.bim (TMSL, compatibility level 1601), .platform
    <name>/<name>.Report/definition.pbir, .platform, definition/{version,report}.json,
        definition/pages/pages.json, definition/pages/<page>/page.json, .../visuals/<visual>/visual.json,
        StaticResources/SharedResources/BaseThemes/CY23SU04.json, StaticResources/RegisteredResources/Graphifai.json
    <name>/README.md, <name>/.gitignore

Every field a visual uses is a column or measure of the model (``field_refs`` lists them; the tests
check them against ``model.bim``). Pure: no database, no storage.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import uuid
import zipfile
import zlib
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

MAX_ROWS = 50_000
MAX_FEATURES = 25
ASSETS = Path(__file__).parent / "powerbi_assets"
BASE_THEME = "CY23SU04"
BASE_THEME_VERSION = {"visual": "1.8.79", "report": "2.0.79", "page": "1.3.79"}
CUSTOM_THEME = "Graphifai.json"
SCHEMA = "https://developer.microsoft.com/json-schemas/fabric"
S_VISUAL = f"{SCHEMA}/item/report/definition/visualContainer/2.2.0/schema.json"
S_PAGE = f"{SCHEMA}/item/report/definition/page/2.0.0/schema.json"
PAGE_W, PAGE_H = 1280, 720
SCORE_FORMAT = "0.0000"

THEME = {
    "name": "Graphifai",
    "dataColors": ["#257DE0", "#F47230", "#00B894", "#F2A600", "#EE7FAC", "#008A17", "#6A4CE2", "#EC4647"],
    "foreground": "#1D1D1F",
    "foregroundNeutralSecondary": "#6E6E73",
    "background": "#FFFFFF",
    "backgroundLight": "#F5F5F7",
    "tableAccent": "#0071E3",
    "good": "#1E7A35",
    "neutral": "#C93400",
    "bad": "#D70015",
    "maximum": "#0071E3",
    "center": "#8A8A8A",
    "minimum": "#EC4647",
}


# --- model -----------------------------------------------------------------------------------------

@dataclass
class Column:
    name: str
    kind: str  # text / int / number
    format: str | None = None
    sort_by: str | None = None
    hidden: bool = False


@dataclass
class Table:
    name: str
    columns: list[Column]
    rows: list[list]
    measures: list[tuple[str, str, str | None]] = field(default_factory=list)  # (name, DAX, format)

    def has(self, name: str) -> bool:
        return any(c.name == name for c in self.columns) or any(m[0] == name for m in self.measures)


def _id(*parts: str, n: int = 20) -> str:
    return hashlib.sha1("\x1f".join(parts).encode()).hexdigest()[:n]


def _lineage(*parts: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "graphifai-pbip/" + "/".join(parts)))


def safe_name(name: str) -> str:
    """A folder/file name every OS accepts: letters, digits, spaces, - and _; ≤ 40 characters."""
    cleaned = re.sub(r"[^\w\- ]+", " ", name, flags=re.UNICODE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()[:40].strip()
    return cleaned or "Competition"


def _m_text(value: str) -> str:
    """A Power Query text literal ("" escapes a quote; "#(" would start an escape sequence)."""
    return '"' + str(value).replace('"', '""').replace("#(", "# (") + '"'


def _dax_table(name: str) -> str:
    return "'" + name.replace("'", "''") + "'"


def _dax_col(table: str, col: str) -> str:
    return f"{_dax_table(table)}[{col.replace(']', ']]')}]"


def _cell(value, kind: str):
    if value is None or (isinstance(value, float) and not np.isfinite(value)) or value is pd.NA:
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    if kind == "int":
        return str(int(value))
    if kind == "number":
        return repr(float(value))
    return str(value)


def _partition(table: Table) -> list[str]:
    """Power Query: decompress the embedded JSON rows, then type the columns with the en-US culture
    (so "0.5" reads as a half on every Windows locale)."""
    rows = [[_cell(v, c.kind) for v, c in zip(r, table.columns)] for r in table.rows]
    packed = zlib.compressobj(9, zlib.DEFLATED, -15)
    raw = packed.compress(json.dumps(rows, separators=(",", ":"), ensure_ascii=False).encode()) + packed.flush()
    blob = base64.b64encode(raw).decode()
    names = ", ".join(f"#{_m_text(c.name)} = _t" for c in table.columns)
    m_types = {"int": "Int64.Type", "number": "type number", "text": "type text"}
    typed = ", ".join(f"{{{_m_text(c.name)}, {m_types[c.kind]}}}" for c in table.columns)
    return [
        "let",
        f"    Source = Table.FromRows(Json.Document(Binary.Decompress(Binary.FromText({_m_text(blob)}, "
        f"BinaryEncoding.Base64), Compression.Deflate)), let _t = ((type nullable text) meta [Serialized.Text = true]) "
        f"in type table [{names}]),",
        f"    Typed = Table.TransformColumnTypes(Source, {{{typed}}}, \"en-US\")",
        "in",
        "    Typed",
    ]


def model_bim(tables: list[Table], relationships: list[tuple[str, str, str, str]]) -> dict:
    data_type = {"int": "int64", "number": "double", "text": "string"}
    out = []
    for t in tables:
        cols = []
        for c in t.columns:
            col = {"name": c.name, "dataType": data_type[c.kind], "sourceColumn": c.name, "summarizeBy": "none",
                   "lineageTag": _lineage(t.name, c.name)}
            if c.format:
                col["formatString"] = c.format
            if c.sort_by:
                col["sortByColumn"] = c.sort_by
            if c.hidden:
                col["isHidden"] = True
            cols.append(col)
        table = {"name": t.name, "lineageTag": _lineage(t.name), "columns": cols,
                 "partitions": [{"name": t.name, "mode": "import", "source": {"type": "m", "expression": _partition(t)}}]}
        if t.measures:
            table["measures"] = [{"name": n, "expression": e, "lineageTag": _lineage(t.name, "measure", n),
                                  **({"formatString": f} if f else {})} for n, e, f in t.measures]
        out.append(table)
    rels = [{"name": _lineage("rel", ft, fc, tt, tc), "fromTable": ft, "fromColumn": fc, "toTable": tt, "toColumn": tc}
            for ft, fc, tt, tc in relationships]
    return {
        "compatibilityLevel": 1601,
        "model": {
            "culture": "en-US",
            "sourceQueryCulture": "en-US",
            "defaultPowerBIDataSourceVersion": "powerBI_V3",
            "dataAccessOptions": {"legacyRedirects": True, "returnErrorValuesAsNull": True},
            "tables": out,
            "relationships": rels,
            "annotations": [{"name": "__PBI_TimeIntelligenceEnabled", "value": "0"},
                            {"name": "PBI_QueryOrder", "value": json.dumps([t.name for t in tables])}],
        },
    }


# --- tables from a run --------------------------------------------------------------------------------

def _shown(c: dict):
    return c.get("mean") if c.get("mean") is not None else c.get("score")


def _sample(frame: pd.DataFrame, cap: int | None = None) -> pd.DataFrame:
    cap = MAX_ROWS if cap is None else cap
    if len(frame) <= cap:
        return frame
    return frame.sample(cap, random_state=42).sort_index()


def _kind(series: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(series):
        return "text"
    if pd.api.types.is_integer_dtype(series):
        return "int"
    if pd.api.types.is_numeric_dtype(series):
        return "number"
    return "text"


def _bands(values: pd.Series, n: int = 10) -> tuple[list, list]:
    """Equal-width bands of a number: label ("0.10 – 0.20") and its order, for a distribution chart."""
    v = pd.to_numeric(values, errors="coerce")
    lo, hi = v.min(), v.max()
    if not np.isfinite(lo) or not np.isfinite(hi):
        return [None] * len(v), [None] * len(v)
    if hi == lo:
        return [f"{lo:.4g}" if pd.notna(x) else None for x in v], [1 if pd.notna(x) else None for x in v]
    edges = np.linspace(lo, hi, n + 1)
    idx = np.clip(np.searchsorted(edges, v, side="right") - 1, 0, n - 1)
    labels = [f"{edges[i]:.4g} – {edges[i + 1]:.4g}" for i in range(n)]
    return ([labels[int(i)] if pd.notna(x) else None for i, x in zip(idx, v)],
            [int(i) + 1 if pd.notna(x) else None for i, x in zip(idx, v)])


def _add_features(columns: list[Column], data: dict, frame: pd.DataFrame, features: list[str]) -> list[str]:
    """Up to MAX_FEATURES input columns; a name that clashes with ours gets " (input)"."""
    taken = {c.name.casefold() for c in columns}
    added = []
    for f in [f for f in features if f in frame][:MAX_FEATURES]:
        name = str(f) if str(f).casefold() not in taken else f"{f} (input)"
        taken.add(name.casefold())
        kind = _kind(frame[f])
        columns.append(Column(name, kind, SCORE_FORMAT if kind == "number" else None))
        data[name] = frame[f].astype(str).where(frame[f].notna(), None) if kind == "text" else frame[f]
        added.append(name)
    return added


def _frame_table(name: str, columns: list[Column], data: dict, measures=()) -> Table:
    n = len(next(iter(data.values()))) if data else 0
    rows = [[(data[c.name].iloc[i] if isinstance(data[c.name], pd.Series) else data[c.name][i]) for c in columns]
            for i in range(n)]
    return Table(name, columns, rows, list(measures))


@dataclass
class Project:
    name: str
    files: dict[str, bytes]
    tables: list[Table]
    field_refs: list[tuple[str, str]]  # (table, column or measure) used by visuals

    def zip(self) -> bytes:
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
            for path, content in sorted(self.files.items()):
                z.writestr(path, content)
        return buffer.getvalue()


def build_tables(name: str, report: dict, rows: pd.DataFrame | None, train: pd.DataFrame | None,
                 test_rows: pd.DataFrame | None) -> tuple[list[Table], list, dict]:
    metric = report["metric"]
    est = report["estimate"]
    base = est.get("baseline") or {}
    hib = metric["higher_is_better"]
    blend = report.get("blend") or {}
    cands = [c for c in report.get("candidates", []) if _shown(c) is not None]
    labels = {c["name"]: c["label"] for c in report.get("candidates", [])}
    best = blend.get("best_single") or {}
    checks = (report.get("submission") or {}).get("checks") or []
    adv = report.get("adversarial") or {}
    spec = report.get("spec") or {}
    task = spec.get("task")
    info: dict = {"metric": metric["label"], "higher": hib, "task": task}

    summary = Table("Summary", [
        Column("Competition", "text"), Column("Metric", "text"), Column("Better", "text"),
        Column("CV score", "number", SCORE_FORMAT), Column("CV spread", "number", SCORE_FORMAT),
        Column("Baseline", "number", SCORE_FORMAT), Column("Best single model", "text"),
        Column("Best single score", "number", SCORE_FORMAT), Column("Training rows", "int", "#,0"),
        Column("Test rows", "int", "#,0"), Column("Folds", "int"), Column("Validation", "text"),
        Column("Validation reason", "text"), Column("Adversarial AUC", "number", SCORE_FORMAT),
        Column("Estimate note", "text"),
    ], [[
        name, metric["label"], "Higher" if hib else "Lower", est.get("mean"), est.get("std"), base.get("mean"),
        labels.get(best.get("name"), best.get("name")), _shown(best), report["data"]["train_rows"],
        report["data"]["test_rows"], report["validation"].get("folds"), report["validation"].get("scheme"),
        report["validation"].get("reason"), adv.get("auc"), est.get("note"),
    ]], [
        ("Cross-validated score", f"MAX({_dax_col('Summary', 'CV score')})", SCORE_FORMAT),
        ("Spread across folds", f"MAX({_dax_col('Summary', 'CV spread')})", SCORE_FORMAT),
        ("No-skill baseline", f"MAX({_dax_col('Summary', 'Baseline')})", SCORE_FORMAT),
        ("Best single model score", f"MAX({_dax_col('Summary', 'Best single score')})", SCORE_FORMAT),
        ("Train vs test AUC", f"MAX({_dax_col('Summary', 'Adversarial AUC')})", SCORE_FORMAT),
    ])

    weights = {w["name"]: w["weight"] for w in blend.get("weights", [])}
    ordered = sorted(cands, key=lambda c: -_shown(c) if hib else _shown(c))
    models = Table("Models", [
        Column("Model", "text"), Column("Score", "number", SCORE_FORMAT), Column("Spread", "number", SCORE_FORMAT),
        Column("Blend weight", "number", "0.0%"), Column("Tuned", "text"), Column("Seconds", "number", "0.0"),
        Column("Rank", "int"),
    ], [[c["label"], _shown(c), c.get("std"), weights.get(c["name"], 0.0), "Yes" if c.get("tuned") else "No",
         c.get("seconds"), i] for i, c in enumerate(ordered, start=1)], [
        ("Model score", f"MAX({_dax_col('Models', 'Score')})", SCORE_FORMAT),
        ("Blend share", f"SUM({_dax_col('Models', 'Blend weight')})", "0.0%"),
    ])
    models.columns[0].sort_by = "Rank"

    fold_rows = [["Blend", i, s] for i, s in enumerate(est.get("fold_scores") or [], start=1)]
    fold_rows += [["No-skill baseline", i, s] for i, s in enumerate(base.get("fold_scores") or base.get("folds") or [], 1)]
    for c in ordered:
        fold_rows += [[c["label"], i, s] for i, s in enumerate(c.get("fold_scores") or [], start=1)]
    folds = Table("Fold scores", [Column("Model", "text"), Column("Fold", "int"), Column("Score", "number", SCORE_FORMAT)],
                  fold_rows, [("Fold score", f"AVERAGE({_dax_col('Fold scores', 'Score')})", SCORE_FORMAT)])

    roles = (report.get("columns") or {}).get("roles") or {}
    role_of = {c: r for r, cs in roles.items() for c in cs}
    drift = {f["feature"]: f["share"] for f in adv.get("top_features") or []}
    used = (report.get("columns") or {}).get("used") or []
    dropped = (report.get("columns") or {}).get("dropped") or {}
    feature_rows = [[c, "Used", role_of.get(c, "").replace("_", " "), "", drift.get(c, 0.0)] for c in used]
    feature_rows += [[c, "Left out", "", why, 0.0] for c, why in dropped.items()]
    features = Table("Columns", [Column("Column", "text"), Column("Status", "text"), Column("Role", "text"),
                                 Column("Reason", "text"), Column("Train vs test share", "number", "0.0%")],
                     feature_rows, [("Drift share", f"SUM({_dax_col('Columns', 'Train vs test share')})", "0.0%")])

    check_table = Table("Checks", [Column("Check", "text"), Column("Result", "text"), Column("Detail", "text")],
                        [[c["check"], "Pass" if c["ok"] else "Fail", c["detail"]] for c in checks], [
        ("Checks passed", f'FORMAT(COUNTROWS(FILTER({_dax_table("Checks")}, {_dax_col("Checks", "Result")} = "Pass")), "0") '
                          f'& " of " & FORMAT(COUNTROWS({_dax_table("Checks")}), "0")', None),
    ])
    tables = [summary, models, folds, features, check_table]
    relationships: list = []

    if rows is not None and len(rows):
        r = _sample(rows.reset_index(drop=True))
        cols = [Column("Row", "int"), Column("Fold", "int")]
        data = {"Row": r["row"], "Fold": r["fold"]}
        if "id" in r:
            cols.insert(1, Column("Id", "text"))
            data["Id"] = r["id"].astype(str)
        if task == "classification":
            cols += [Column("Actual", "text"), Column("Predicted", "text"), Column("Probability", "number", "0.000"),
                     Column("Correct", "int")]
            data.update(Actual=r["actual"].astype(str), Predicted=r["predicted"], Probability=r["probability"],
                        Correct=r["correct"])
            measures = [("Rows", f"COUNTROWS({_dax_table('Training rows')})", "#,0"),
                        ("Share correct", f"AVERAGE({_dax_col('Training rows', 'Correct')})", "0.0%")]
        else:
            cols += [Column("Actual", "number", SCORE_FORMAT), Column("Predicted", "number", SCORE_FORMAT),
                     Column("Error", "number", SCORE_FORMAT), Column("Absolute error", "number", SCORE_FORMAT)]
            data.update(Actual=r["actual"], Predicted=r["predicted"], Error=r["error"],
                        **{"Absolute error": r["absolute_error"]})
            measures = [("Rows", f"COUNTROWS({_dax_table('Training rows')})", "#,0"),
                        ("Mean absolute error", f"AVERAGE({_dax_col('Training rows', 'Absolute error')})", SCORE_FORMAT),
                        ("Mean error", f"AVERAGE({_dax_col('Training rows', 'Error')})", SCORE_FORMAT)]
        if train is not None:
            labelled = train[train[spec["target"]].notna()].reset_index(drop=True) if spec.get("target") in train else train
            feats = labelled.iloc[r["row"].to_numpy() - 1].reset_index(drop=True)
            info["training_features"] = _add_features(cols, data, feats, used)
        tables.append(_frame_table("Training rows", cols, data, measures))
        info["training_rows"] = (len(r), len(rows))

    if test_rows is not None and len(test_rows):
        t = _sample(test_rows.reset_index(drop=True))
        pred_cols = [c for c in spec.get("prediction_columns") or [] if c in t]
        id_col = spec.get("id_column")
        cols, data = [], {}
        if id_col in t:
            cols.append(Column("Id", "text"))
            data["Id"] = t[id_col].astype(str)
        output = spec.get("output")
        shown_pred = []
        for p in pred_cols:
            kind = "number" if output in ("value", "probability", "probabilities") else "text"
            name = f"Prediction: {p}" if p.casefold() != "id" else f"Prediction: {p} "
            cols.append(Column(name, kind, SCORE_FORMAT if kind == "number" else None))
            data[name] = pd.to_numeric(t[p], errors="coerce") if kind == "number" else t[p].astype(str)
            shown_pred.append(name)
        if output in ("value", "probability") and shown_pred:
            band, order = _bands(data[shown_pred[0]])
            cols += [Column("Prediction band", "text", sort_by="Band order"), Column("Band order", "int", hidden=True)]
            data.update(**{"Prediction band": band, "Band order": order})
            info["test_category"] = "Prediction band"
        elif output == "probabilities" and shown_pred:
            probs = np.column_stack([data[c].to_numpy(dtype=float) for c in shown_pred])
            data["Most likely class"] = [pred_cols[i] for i in np.nan_to_num(probs, nan=-1).argmax(axis=1)]
            cols.append(Column("Most likely class", "text"))
            info["test_category"] = "Most likely class"
        elif output == "ranked" and shown_pred:
            data["Top class"] = data[shown_pred[0]].str.split().str[0]
            cols.append(Column("Top class", "text"))
            info["test_category"] = "Top class"
        elif shown_pred:
            info["test_category"] = shown_pred[0]
        info["test_predictions"] = shown_pred
        info["test_features"] = _add_features(cols, data, t, used)
        measures = [("Test rows", f"COUNTROWS({_dax_table('Test predictions')})", "#,0")]
        if output in ("value", "probability") and shown_pred:
            measures.append(("Mean prediction", f"AVERAGE({_dax_col('Test predictions', shown_pred[0])})", SCORE_FORMAT))
        tables.append(_frame_table("Test predictions", cols, data, measures))
        info["test_rows"] = (len(t), len(test_rows))
    return tables, relationships, info


def test_predictions(test: pd.DataFrame, submission: pd.DataFrame, id_column: str) -> pd.DataFrame:
    """The test file with the submission's prediction columns, matched by id (as text) — never by position."""
    preds = submission.copy()
    preds["_key"] = preds[id_column].astype(str)
    out = test.copy()
    out["_key"] = out[id_column].astype(str)
    clash = [c for c in preds.columns if c in out.columns and c not in (id_column, "_key")]
    out = out.drop(columns=clash)
    return out.merge(preds.drop(columns=[id_column]), on="_key", how="left").drop(columns="_key")


# --- report ---------------------------------------------------------------------------------------------

def _lit(value) -> dict:
    if isinstance(value, bool):
        text = "true" if value else "false"
    elif isinstance(value, int):
        text = f"{value}L"
    elif isinstance(value, float):
        text = f"{value}D"
    else:
        text = "'" + str(value).replace("'", "''") + "'"
    return {"expr": {"Literal": {"Value": text}}}


def _source(entity: str) -> dict:
    return {"Expression": {"SourceRef": {"Entity": entity}}}


class Report:
    def __init__(self, project: str):
        self.project = project
        self.pages: list[dict] = []
        self.refs: list[tuple[str, str]] = []

    def column(self, table: str, col: str, active: bool = False) -> dict:
        self.refs.append((table, col))
        p = {"field": {"Column": {**_source(table), "Property": col}}, "queryRef": f"{table}.{col}", "nativeQueryRef": col}
        if active:
            p["active"] = True
        return p

    def measure(self, table: str, name: str) -> dict:
        self.refs.append((table, name))
        return {"field": {"Measure": {**_source(table), "Property": name}}, "queryRef": f"{table}.{name}",
                "nativeQueryRef": name}

    def total(self, table: str, col: str) -> dict:
        """A column summed (scatter axes)."""
        self.refs.append((table, col))
        return {"field": {"Aggregation": {"Expression": {"Column": {**_source(table), "Property": col}}, "Function": 0}},
                "queryRef": f"Sum({table}.{col})", "nativeQueryRef": f"Sum of {col}"}

    def page(self, title: str) -> list:
        visuals: list = []
        self.pages.append({"name": _id(self.project, "page", title), "title": title, "visuals": visuals})
        return visuals

    @staticmethod
    def _container(page: dict, kind: str, x, y, w, h, title: str | None = None) -> dict:
        n = len(page["visuals"])
        visual = {"visualType": kind, "drillFilterOtherVisuals": True}
        if title:
            visual["visualContainerObjects"] = {"title": [{"properties": {"show": _lit(True), "text": _lit(title)}}]}
        container = {"$schema": S_VISUAL, "name": _id(page["name"], str(n), kind),
                     "position": {"x": x, "y": y, "z": (n + 1) * 1000, "height": h, "width": w, "tabOrder": (n + 1) * 1000},
                     "visual": visual}
        page["visuals"].append(container)
        return visual

    def chart(self, kind: str, at: tuple, title: str | None, roles: dict, sort: tuple | None = None):
        page = self.pages[-1]
        visual = self._container(page, kind, *at, title=title)
        visual["query"] = {"queryState": {role: {"projections": projs} for role, projs in roles.items()}}
        if sort:
            proj, direction = sort
            visual["query"]["sortDefinition"] = {"sort": [{"field": proj["field"], "direction": direction}]}
        return visual

    def text(self, at: tuple, runs: list[tuple[str, dict]]):
        page = self.pages[-1]
        visual = self._container(page, "textbox", *at)
        visual["objects"] = {"general": [{"properties": {"paragraphs": [
            {"textRuns": [{"value": value, "textStyle": style}]} for value, style in runs]}}]}

    def card(self, at: tuple, table: str, name: str, title: str):
        self.chart("card", at, title, {"Values": [self.measure(table, name)]})


TITLE = {"fontFamily": "Segoe UI Semibold", "fontSize": "20pt", "color": "#1D1D1F"}
BODY = {"fontFamily": "Segoe UI", "fontSize": "11pt", "color": "#6E6E73"}


def build_report(name: str, tables: list[Table], info: dict) -> Report:
    by = {t.name: t for t in tables}
    rep = Report(name)
    hib = info["higher"]
    better = "Higher is better" if hib else "Lower is better"
    m = 24  # margin
    full = PAGE_W - 2 * m

    # 1. Overview
    rep.page("Overview")
    rep.text((m, 12, full, 70), [(name, TITLE), (f"{info['metric']} · {better} · cross-validated on the training rows", BODY)])
    w = (full - 3 * 16) / 4
    for i, (meas, title) in enumerate([("Cross-validated score", "Cross-validated score"),
                                        ("No-skill baseline", "No-skill baseline"),
                                        ("Best single model score", "Best single model"),
                                        ("Spread across folds", "Spread across folds")]):
        rep.card((m + i * (w + 16), 96, w, 110), "Summary", meas, title)
    score = rep.measure("Models", "Model score")
    rep.chart("clusteredBarChart", (m, 222, full * 0.62, 470), "Score per model",
              {"Category": [rep.column("Models", "Model", active=True)], "Y": [score]},
              sort=(score, "Descending" if hib else "Ascending"))
    rep.card((m + full * 0.62 + 16, 222, full * 0.38 - 16, 110), "Checks", "Checks passed", "Submission checks passed")
    rep.chart("tableEx", (m + full * 0.62 + 16, 348, full * 0.38 - 16, 344), "Blend",
              {"Values": [rep.column("Models", "Model"), rep.column("Models", "Blend weight")]})

    # 2. Models
    rep.page("Models")
    rep.text((m, 12, full, 60), [("Models", TITLE), ("Every candidate scored on the same folds; the blend mixes the best.", BODY)])
    rep.chart("tableEx", (m, 84, full * 0.45, 608), "Candidates",
              {"Values": [rep.column("Models", c) for c in ("Model", "Score", "Spread", "Blend weight", "Tuned", "Seconds")]})
    rep.chart("lineChart", (m + full * 0.45 + 16, 84, full * 0.55 - 16, 608), "Score on each fold",
              {"Category": [rep.column("Fold scores", "Fold", active=True)],
               "Y": [rep.measure("Fold scores", "Fold score")],
               "Series": [rep.column("Fold scores", "Model")]})

    # 3. Validation
    rep.page("Validation")
    reason = by["Summary"].rows[0][12] or ""
    rep.text((m, 12, full, 76), [("Validation", TITLE), (str(reason), BODY)])
    rep.card((m, 100, 280, 110), "Summary", "Train vs test AUC", "Train vs test AUC (0.5 = same)")
    share = rep.measure("Columns", "Drift share")
    rep.chart("clusteredBarChart", (m, 226, 520, 466), "What tells training and test rows apart",
              {"Category": [rep.column("Columns", "Column", active=True)], "Y": [share]}, sort=(share, "Descending"))
    rep.chart("tableEx", (m + 536, 100, full - 536, 280), "Submission checks",
              {"Values": [rep.column("Checks", c) for c in ("Check", "Result", "Detail")]})
    rep.chart("tableEx", (m + 536, 396, full - 536, 296), "Columns",
              {"Values": [rep.column("Columns", c) for c in ("Column", "Status", "Role", "Reason")]})

    # 4. Training rows (out-of-fold)
    if "Training rows" in by:
        shown, total = info["training_rows"]
        note = "Each row predicted by models that never saw it" + (
            f" · {shown:,} of {total:,} rows (seeded sample)" if shown < total else f" · {total:,} rows")
        rep.page("Training rows")
        rep.text((m, 12, full, 60), [("Out-of-fold predictions", TITLE), (note, BODY)])
        if info["task"] == "classification":
            rep.card((m, 84, 280, 110), "Training rows", "Share correct", "Share predicted correctly")
            rep.chart("pivotTable", (m, 210, 600, 482), "Actual (rows) by predicted (columns)",
                      {"Rows": [rep.column("Training rows", "Actual", active=True)],
                       "Columns": [rep.column("Training rows", "Predicted", active=True)],
                       "Values": [rep.measure("Training rows", "Rows")]})
            rep.chart("clusteredColumnChart", (m + 616, 84, full - 616, 608), "Share correct per fold",
                      {"Category": [rep.column("Training rows", "Fold", active=True)],
                       "Y": [rep.measure("Training rows", "Share correct")]})
        else:
            rep.card((m, 84, 280, 110), "Training rows", "Mean absolute error", "Mean absolute error")
            rep.card((m + 296, 84, 280, 110), "Training rows", "Mean error", "Mean error (bias)")
            rep.chart("scatterChart", (m, 210, 700, 482), "Predicted against actual",
                      {"Category": [rep.column("Training rows", "Row", active=True)],
                       "X": [rep.total("Training rows", "Actual")], "Y": [rep.total("Training rows", "Predicted")]})
            rep.chart("clusteredColumnChart", (m + 716, 84, full - 716, 608), "Mean absolute error per fold",
                      {"Category": [rep.column("Training rows", "Fold", active=True)],
                       "Y": [rep.measure("Training rows", "Mean absolute error")]})

    # 5. Test predictions
    if "Test predictions" in by:
        shown, total = info["test_rows"]
        note = "The submission's predictions" + (
            f" · {shown:,} of {total:,} rows (seeded sample)" if shown < total else f" · {total:,} rows")
        rep.page("Test predictions")
        rep.text((m, 12, full, 60), [("Test predictions", TITLE), (note, BODY)])
        rep.card((m, 84, 280, 110), "Test predictions", "Test rows", "Rows predicted")
        if by["Test predictions"].has("Mean prediction"):
            rep.card((m + 296, 84, 280, 110), "Test predictions", "Mean prediction", "Mean prediction")
        if info.get("test_category"):
            rep.chart("clusteredColumnChart", (m, 210, full * 0.5, 482), "How the predictions spread",
                      {"Category": [rep.column("Test predictions", info["test_category"], active=True)],
                       "Y": [rep.measure("Test predictions", "Test rows")]})
        table_cols = [c.name for c in by["Test predictions"].columns if not c.hidden][:8]
        rep.chart("tableEx", (m + full * 0.5 + 16, 84, full * 0.5 - 16, 608), "Rows",
                  {"Values": [rep.column("Test predictions", c) for c in table_cols]})
    return rep


# --- files -----------------------------------------------------------------------------------------------

def _json(obj) -> bytes:
    return (json.dumps(obj, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


def _platform(kind: str, display: str) -> dict:
    return {"$schema": f"{SCHEMA}/gitIntegration/platformProperties/2.0.0/schema.json",
            "metadata": {"type": kind, "displayName": display},
            "config": {"version": "2.0", "logicalId": _lineage("platform", kind, display)}}


def build_project(name: str, report: dict, rows: pd.DataFrame | None = None, train: pd.DataFrame | None = None,
                  test_rows: pd.DataFrame | None = None) -> Project:
    """``rows``: ``competition.oof_rows`` (its ``row`` numbers the labelled training rows, from 1); ``train``: the
    training file (adds its input columns to those rows); ``test_rows``: the test file's columns plus the
    submission's prediction columns, matched by id (``test_predictions``)."""
    folder = safe_name(name)
    tables, relationships, info = build_tables(name, report, rows, train, test_rows)
    rep = build_report(name, tables, info)
    sm, rp = f"{folder}.SemanticModel", f"{folder}.Report"
    files: dict[str, bytes] = {}
    put = lambda path, content: files.__setitem__(f"{folder}/{path}", content)  # noqa: E731

    put(f"{folder}.pbip", _json({"$schema": f"{SCHEMA}/pbip/pbipProperties/1.0.0/schema.json", "version": "1.0",
                                 "artifacts": [{"report": {"path": rp}}], "settings": {"enableAutoRecovery": True}}))
    put(".gitignore", b"**/.pbi/localSettings.json\n**/.pbi/cache.abf\n")
    put(f"{sm}/definition.pbism", _json({"$schema": f"{SCHEMA}/item/semanticModel/definitionProperties/1.0.0/schema.json",
                                         "version": "4.2", "settings": {}}))
    put(f"{sm}/model.bim", _json(model_bim(tables, relationships)))
    put(f"{sm}/.platform", _json(_platform("SemanticModel", folder)))

    put(f"{rp}/definition.pbir", _json({"$schema": f"{SCHEMA}/item/report/definitionProperties/2.0.0/schema.json",
                                        "version": "4.0", "datasetReference": {"byPath": {"path": f"../{sm}"}}}))
    put(f"{rp}/.platform", _json(_platform("Report", folder)))
    put(f"{rp}/definition/version.json", _json({"$schema": f"{SCHEMA}/item/report/definition/versionMetadata/1.0.0/schema.json",
                                                "version": "2.0.0"}))
    put(f"{rp}/definition/report.json", _json({
        "$schema": f"{SCHEMA}/item/report/definition/report/3.0.0/schema.json",
        "themeCollection": {
            "baseTheme": {"name": BASE_THEME, "reportVersionAtImport": BASE_THEME_VERSION, "type": "SharedResources"},
            "customTheme": {"name": CUSTOM_THEME, "reportVersionAtImport": BASE_THEME_VERSION, "type": "RegisteredResources"},
        },
        "resourcePackages": [
            {"name": "SharedResources", "type": "SharedResources",
             "items": [{"name": BASE_THEME, "path": f"BaseThemes/{BASE_THEME}.json", "type": "BaseTheme"}]},
            {"name": "RegisteredResources", "type": "RegisteredResources",
             "items": [{"name": CUSTOM_THEME, "path": CUSTOM_THEME, "type": "CustomTheme"}]},
        ],
        "settings": {"useStylableVisualContainerHeader": True, "defaultFilterActionIsDataFilter": True,
                     "defaultDrillFilterOtherVisuals": True, "allowChangeFilterTypes": True,
                     "useEnhancedTooltips": True},
    }))
    put(f"{rp}/StaticResources/SharedResources/BaseThemes/{BASE_THEME}.json", (ASSETS / f"{BASE_THEME}.json").read_bytes())
    put(f"{rp}/StaticResources/RegisteredResources/{CUSTOM_THEME}", _json(THEME))
    put(f"{rp}/definition/pages/pages.json", _json({
        "$schema": f"{SCHEMA}/item/report/definition/pagesMetadata/1.0.0/schema.json",
        "pageOrder": [p["name"] for p in rep.pages], "activePageName": rep.pages[0]["name"]}))
    for p in rep.pages:
        put(f"{rp}/definition/pages/{p['name']}/page.json", _json({
            "$schema": S_PAGE, "name": p["name"], "displayName": p["title"], "displayOption": "FitToPage",
            "height": PAGE_H, "width": PAGE_W}))
        for v in p["visuals"]:
            put(f"{rp}/definition/pages/{p['name']}/visuals/{v['name']}/visual.json", _json(v))

    capped = [f"{t.name}: {len(t.rows):,} rows" for t in tables if t.name in ("Training rows", "Test predictions")]
    put("README.md", "\n".join([
        f"# {name} — Power BI project",
        "",
        "Made by Graphifai from the competition run. Open it in Power BI Desktop (Windows), a release that reads",
        "Power BI Project files (PBIP) with the PBIR report format (the default since 2026):",
        "",
        f"1. Unzip this folder and open `{folder}.pbip`.",
        "2. The project carries no cached data: press **Refresh** (Home ribbon) once. The rows are embedded in the",
        "   queries, so there are no file paths or credentials to set.",
        "",
        "Pages: Overview, Models, Validation" + (", Training rows" if "Training rows" in [t.name for t in tables] else "")
        + (", Test predictions" if "Test predictions" in [t.name for t in tables] else "") + ".",
        "",
        f"Row tables hold at most {MAX_ROWS:,} rows (a seeded sample beyond that) and {MAX_FEATURES} input columns."
        + (" " + "; ".join(capped) + "." if capped else ""),
        "Scores are cross-validated on the training rows with the competition's metric; the leaderboard is the final word.",
        "",
    ]).encode("utf-8"))
    return Project(folder, files, tables, rep.refs)
