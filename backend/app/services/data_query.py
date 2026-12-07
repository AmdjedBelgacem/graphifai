"""Safe, structured questions over a whole dataset, for the dataset chat.

The model asks through a fixed set of tools with validated arguments: column
names must exist, operators and aggregations come from fixed lists, and
filters are applied as pandas boolean masks. Nothing the model writes is ever
evaluated as code (no ``eval``, no ``DataFrame.query``).
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from app.services.profiling import clean_json

MAX_GROUPS = 50
MAX_TEXT = 200
OPERATORS = ["==", "!=", ">", ">=", "<", "<=", "in", "not_in", "is_null", "not_null", "contains"]
AGGREGATIONS = ["count", "mean", "median", "sum", "min", "max", "std", "nunique"]

_FILTERS = {
    "type": "array",
    "description": "Optional row filters, all must hold (AND).",
    "items": {
        "type": "object",
        "properties": {
            "column": {"type": "string"},
            "op": {"type": "string", "enum": OPERATORS},
            "value": {"description": "Value to compare with (a list for in / not_in; omit for is_null / not_null)."},
        },
        "required": ["column", "op"],
    },
}

TOOLS = [
    {"type": "function", "function": {
        "name": "describe_column",
        "description": "Statistics of one column over all rows: count, missing, and mean/median/std/min/max/"
                       "quantiles for numbers or the most common values for text.",
        "parameters": {"type": "object", "properties": {
            "column": {"type": "string"}, "filters": _FILTERS,
        }, "required": ["column"]},
    }},
    {"type": "function", "function": {
        "name": "value_counts",
        "description": "How many rows have each value of a column (most common first).",
        "parameters": {"type": "object", "properties": {
            "column": {"type": "string"}, "top": {"type": "integer", "minimum": 1, "maximum": MAX_GROUPS},
            "filters": _FILTERS,
        }, "required": ["column"]},
    }},
    {"type": "function", "function": {
        "name": "aggregate",
        "description": "An aggregate of a column over all (filtered) rows, optionally per group of another column.",
        "parameters": {"type": "object", "properties": {
            "column": {"type": "string"}, "agg": {"type": "string", "enum": AGGREGATIONS},
            "group_by": {"type": "string"}, "top": {"type": "integer", "minimum": 1, "maximum": MAX_GROUPS},
            "ascending": {"type": "boolean"}, "filters": _FILTERS,
        }, "required": ["column", "agg"]},
    }},
    {"type": "function", "function": {
        "name": "count_rows",
        "description": "Number of rows matching the filters (all rows when there are none).",
        "parameters": {"type": "object", "properties": {"filters": _FILTERS}},
    }},
    {"type": "function", "function": {
        "name": "correlation",
        "description": "Correlation between two numeric columns over all rows (signed, -1..1).",
        "parameters": {"type": "object", "properties": {
            "column_a": {"type": "string"}, "column_b": {"type": "string"},
            "method": {"type": "string", "enum": ["pearson", "spearman"]}, "filters": _FILTERS,
        }, "required": ["column_a", "column_b"]},
    }},
]


class QueryError(ValueError):
    pass


def _column(df: pd.DataFrame, name) -> str:
    if not isinstance(name, str) or name not in df.columns:
        raise QueryError(f"Unknown column {name!r}. Columns: {', '.join(map(str, df.columns[:60]))}")
    return name


def _coerce(series: pd.Series, value):
    if pd.api.types.is_numeric_dtype(series) and not isinstance(value, bool):
        try:
            return float(value)
        except (TypeError, ValueError):
            raise QueryError(f"'{series.name}' is numeric; {value!r} is not a number.")
    if pd.api.types.is_datetime64_any_dtype(series):
        return pd.to_datetime(value)
    return value


def _mask(df: pd.DataFrame, filters) -> pd.Series:
    mask = pd.Series(True, index=df.index)
    for f in filters or []:
        if not isinstance(f, dict):
            raise QueryError("Each filter must be an object with column and op.")
        col = _column(df, f.get("column"))
        op = f.get("op")
        if op not in OPERATORS:
            raise QueryError(f"Unknown operator {op!r}. Use one of {OPERATORS}.")
        s = df[col]
        if op == "is_null":
            m = s.isna()
        elif op == "not_null":
            m = s.notna()
        elif op in ("in", "not_in"):
            values = f.get("value")
            if not isinstance(values, list):
                raise QueryError(f"'{op}' needs a list of values.")
            values = [_coerce(s, v) for v in values]
            m = s.isin(values) if op == "in" else ~s.isin(values)
        elif op == "contains":
            m = s.astype(str).str.contains(str(f.get("value", "")), case=False, regex=False, na=False)
        else:
            v = _coerce(s, f.get("value"))
            try:
                m = {"==": s == v, "!=": s != v, ">": s > v, ">=": s >= v, "<": s < v, "<=": s <= v}[op]
            except TypeError:
                raise QueryError(f"Can't compare '{col}' with {f.get('value')!r} using {op}.")
        mask &= m.fillna(False).astype(bool)
    return mask


def _numbers(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s, errors="coerce").replace([np.inf, -np.inf], np.nan)


def _short(value):
    return value[:MAX_TEXT] if isinstance(value, str) else value


def run_tool(df: pd.DataFrame, name: str, args: dict) -> dict:
    """Run one tool call; errors come back as ``{"error": ...}`` for the model to correct."""
    try:
        if not isinstance(args, dict):
            raise QueryError("Arguments must be an object.")
        rows = df[_mask(df, args.get("filters"))]
        out: dict = {"rows_considered": int(len(rows)), "total_rows": int(len(df))}
        if name == "count_rows":
            out["count"] = int(len(rows))
        elif name == "describe_column":
            col = _column(df, args.get("column"))
            s = rows[col]
            out.update({"column": col, "non_missing": int(s.notna().sum()), "missing": int(s.isna().sum()),
                        "distinct": int(s.nunique())})
            nums = _numbers(s)
            if pd.api.types.is_numeric_dtype(s) and s.dtype != bool:
                q = nums.quantile([0.05, 0.25, 0.5, 0.75, 0.95])
                out.update({"mean": nums.mean(), "std": nums.std(), "min": nums.min(), "max": nums.max(),
                            "median": nums.median(), "quantiles": {f"p{int(k * 100)}": v for k, v in q.items()}})
            else:
                out["top_values"] = {_short(str(k)): int(v) for k, v in s.astype(str).where(s.notna()).value_counts().head(10).items()}
        elif name == "value_counts":
            col = _column(df, args.get("column"))
            top = int(min(max(int(args.get("top") or 10), 1), MAX_GROUPS))
            counts = rows[col].astype(str).where(rows[col].notna(), "(missing)").value_counts()
            out.update({"column": col, "distinct": int(len(counts)),
                        "counts": {_short(k): int(v) for k, v in counts.head(top).items()}})
        elif name == "aggregate":
            col = _column(df, args.get("column"))
            agg = args.get("agg")
            if agg not in AGGREGATIONS:
                raise QueryError(f"Unknown aggregation {agg!r}. Use one of {AGGREGATIONS}.")
            values = rows[col] if agg in ("count", "nunique") else _numbers(rows[col])
            if agg not in ("count", "nunique") and values.notna().sum() == 0:
                raise QueryError(f"'{col}' has no numeric values for {agg}.")
            group_by = args.get("group_by")
            if group_by:
                g = _column(df, group_by)
                keys = rows[g].astype(str).where(rows[g].notna(), "(missing)")
                result = values.groupby(keys).agg(agg).sort_values(ascending=bool(args.get("ascending", False)))
                top = int(min(max(int(args.get("top") or 20), 1), MAX_GROUPS))
                out.update({"column": col, "agg": agg, "group_by": g, "groups": int(len(result)),
                            "values": {_short(k): v for k, v in result.head(top).items()}})
            else:
                out.update({"column": col, "agg": agg, "value": values.agg(agg)})
        elif name == "correlation":
            a, b = _column(df, args.get("column_a")), _column(df, args.get("column_b"))
            method = args.get("method") or "pearson"
            if method not in ("pearson", "spearman"):
                raise QueryError("method must be pearson or spearman.")
            pair = pd.DataFrame({"a": _numbers(rows[a]), "b": _numbers(rows[b])}).dropna()
            if len(pair) < 3:
                raise QueryError("Fewer than 3 rows have numbers in both columns.")
            out.update({"column_a": a, "column_b": b, "method": method, "rows_used": int(len(pair)),
                        "correlation": pair["a"].corr(pair["b"], method=method)})
        else:
            raise QueryError(f"Unknown tool {name!r}.")
        return clean_json(out)
    except QueryError as e:
        return {"error": str(e)}


def parse_arguments(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    try:
        value = json.loads(raw or "{}")
    except (TypeError, ValueError):
        return {"__invalid__": True}
    return value if isinstance(value, dict) else {"__invalid__": True}
