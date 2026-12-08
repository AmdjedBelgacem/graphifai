"""Data preparation recipes: an ordered list of whitelisted steps applied to a table.

A recipe is plain JSON (``[{"op": "fill_missing", "columns": ["age"], "strategy": "median"}, ...]``).
``apply`` runs it with pandas; ``to_python`` writes the same steps as pandas code so a
recipe can be exported, read and replayed in a notebook. There is no ``eval``: every
operation, operator and aggregation is chosen from fixed sets, user text only ever
becomes a value (never code), and generated code carries user text only as ``repr``
literals.

Applying a recipe never changes the source dataset: the result is saved as a new
dataset that records its parent and the recipe (see ``POST /datasets/{id}/recipe/apply``).
"""
from __future__ import annotations

from typing import Callable

import numpy as np
import pandas as pd

from app.services.features import to_number

MAX_STEPS = 100


class RecipeError(ValueError):
    def __init__(self, message: str, step: int | None = None):
        super().__init__(message if step is None else f"Step {step + 1}: {message}")
        self.step = step


COMPARE = {"==", "!=", ">", ">=", "<", "<=", "in", "not_in", "contains", "not_contains", "starts_with",
           "is_missing", "not_missing", "between"}
ARITHMETIC = {"add": "+", "subtract": "-", "multiply": "*", "divide": "/", "power": "**"}
UNARY = {"log", "log1p", "sqrt", "abs", "round", "negate"}
AGGREGATIONS = {"count", "sum", "mean", "median", "min", "max", "std", "nunique", "first", "last"}
DATE_PARTS = {"year", "quarter", "month", "week", "day", "dayofweek", "dayofyear", "hour", "is_weekend"}
CASTS = {"number", "text", "date", "boolean", "category", "integer"}
FILL = {"mean", "median", "mode", "constant", "ffill", "bfill"}
CASES = {"lower", "upper", "title", "strip"}
JOINS = {"left", "inner", "right", "outer"}
_TRUE = {"true", "yes", "1", "y", "t"}
_FALSE = {"false", "no", "0", "n", "f"}

OPS = {
    "drop_columns": "Remove columns", "keep_columns": "Keep only some columns", "rename": "Rename columns",
    "cast": "Change a column's type", "fill_missing": "Fill missing values", "drop_missing": "Remove rows with blanks",
    "filter_rows": "Keep rows that match a condition", "drop_duplicates": "Remove duplicate rows",
    "clip": "Cap extreme values", "derive": "New column from a calculation", "date_parts": "Split a date into parts",
    "bin": "Group numbers into ranges", "replace": "Replace values", "text_case": "Tidy text",
    "sort": "Sort rows", "sample": "Take a random sample", "join": "Add columns from another dataset",
    "aggregate": "Summarise by group", "one_hot": "One column per category",
}


# ── Validation helpers ──────────────────────────────────────────────────


def _cols(df: pd.DataFrame, step: dict, key: str, i: int, required: bool = True) -> list[str]:
    cols = step.get(key)
    if cols is None:
        if required:
            raise RecipeError(f"'{key}' is required.", i)
        return []
    if isinstance(cols, str):
        cols = [cols]
    if not isinstance(cols, list) or not all(isinstance(c, str) for c in cols):
        raise RecipeError(f"'{key}' must be a list of column names.", i)
    missing = [c for c in cols if c not in df.columns]
    if missing:
        raise RecipeError(f"No column named {', '.join(map(repr, missing))}.", i)
    return cols


def _col(df: pd.DataFrame, step: dict, key: str, i: int) -> str:
    c = step.get(key)
    if not isinstance(c, str):
        raise RecipeError(f"'{key}' must be a column name.", i)
    if c not in df.columns:
        raise RecipeError(f"No column named {c!r}.", i)
    return c


def _name(step: dict, key: str, i: int) -> str:
    n = step.get(key)
    if not isinstance(n, str) or not n.strip():
        raise RecipeError(f"'{key}' must be a non-empty name.", i)
    return n


def _number(value, what: str, i: int) -> float:
    try:
        v = float(value)
    except (TypeError, ValueError):
        raise RecipeError(f"{what} must be a number.", i) from None
    if not np.isfinite(v):
        raise RecipeError(f"{what} must be finite.", i)
    return v


def _plain(value):
    """A JSON-ish scalar or list of scalars, for values compared against."""
    if isinstance(value, list):
        return [_plain(v) for v in value]
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    raise ValueError("unsupported value")


def _to_bool(s: pd.Series) -> pd.Series:
    def one(v):
        if pd.isna(v):
            return pd.NA
        t = str(v).strip().lower()
        return True if t in _TRUE else False if t in _FALSE else pd.NA
    return s.map(one).astype("boolean")


def _mask(s: pd.Series, operator: str, value) -> pd.Series:
    """Rows where ``s <operator> value``; numbers compare as numbers when both sides are numeric."""
    if operator == "is_missing":
        return s.isna()
    if operator == "not_missing":
        return s.notna()
    if operator in ("contains", "not_contains", "starts_with"):
        text = s.astype("string")
        hit = text.str.startswith(str(value), na=False) if operator == "starts_with" else text.str.contains(
            str(value), regex=False, na=False)
        return ~hit if operator == "not_contains" else hit
    if operator in ("in", "not_in"):
        values = value if isinstance(value, list) else [value]
        as_text = s.map(lambda v: None if pd.isna(v) else str(v))
        hit = as_text.isin([str(v) for v in values])
        return ~hit if operator == "not_in" else hit
    numeric = to_number(s)
    is_num = numeric.notna().sum() >= max(1, int(0.9 * s.notna().sum()))
    if operator == "between":
        lo, hi = value
        return (numeric >= float(lo)) & (numeric <= float(hi))
    if is_num and isinstance(value, (int, float)) and not isinstance(value, bool):
        left, right = numeric, float(value)
    else:
        left, right = s.map(lambda v: None if pd.isna(v) else str(v)), str(value)
    result = {"==": lambda: left == right, "!=": lambda: left != right, ">": lambda: left > right,
              ">=": lambda: left >= right, "<": lambda: left < right, "<=": lambda: left <= right}[operator]()
    return result.fillna(False).astype(bool) if operator != "!=" else result.fillna(True).astype(bool)


# ── Apply ───────────────────────────────────────────────────────────────


def _apply_step(df: pd.DataFrame, step: dict, i: int, load_dataset: Callable[[str], pd.DataFrame] | None) -> pd.DataFrame:
    op = step.get("op")
    if op not in OPS:
        raise RecipeError(f"Unknown step {op!r}. Known steps: {', '.join(sorted(OPS))}.", i)

    if op == "drop_columns":
        return df.drop(columns=_cols(df, step, "columns", i))
    if op == "keep_columns":
        return df[_cols(df, step, "columns", i)].copy()
    if op == "rename":
        mapping = step.get("mapping")
        if not isinstance(mapping, dict) or not mapping:
            raise RecipeError("'mapping' must be {old name: new name}.", i)
        _cols(df, {"c": list(mapping)}, "c", i)
        new = [str(v) for v in mapping.values()]
        if any(not n.strip() for n in new):
            raise RecipeError("New names can't be empty.", i)
        out = df.rename(columns={k: str(v) for k, v in mapping.items()})
        if out.columns.duplicated().any():
            raise RecipeError("Renaming would create two columns with the same name.", i)
        return out
    if op == "cast":
        col = _col(df, step, "column", i)
        to = step.get("to")
        if to not in CASTS:
            raise RecipeError(f"'to' must be one of {sorted(CASTS)}.", i)
        out = df.copy()
        if to == "number":
            out[col] = to_number(out[col])
        elif to == "integer":
            out[col] = to_number(out[col]).round().astype("Int64")
        elif to == "text":
            out[col] = out[col].map(lambda v: None if pd.isna(v) else str(v)).astype(object)
        elif to == "date":
            out[col] = pd.to_datetime(out[col], errors="coerce", format="mixed")
        elif to == "boolean":
            out[col] = _to_bool(out[col])
        else:
            out[col] = out[col].astype("category")
        return out
    if op == "fill_missing":
        cols = _cols(df, step, "columns", i)
        strategy = step.get("strategy")
        if strategy not in FILL:
            raise RecipeError(f"'strategy' must be one of {sorted(FILL)}.", i)
        out = df.copy()
        for c in cols:
            if strategy in ("mean", "median"):
                nums = to_number(out[c])
                fill = nums.mean() if strategy == "mean" else nums.median()
                out[c] = nums.fillna(fill)
            elif strategy == "mode":
                mode = out[c].mode(dropna=True)
                out[c] = out[c].fillna(mode.iloc[0]) if len(mode) else out[c]
            elif strategy == "constant":
                if "value" not in step:
                    raise RecipeError("'value' is required for a constant fill.", i)
                out[c] = out[c].fillna(_plain(step["value"]))
            elif strategy == "ffill":
                out[c] = out[c].ffill()
            else:
                out[c] = out[c].bfill()
        return out
    if op == "drop_missing":
        cols = _cols(df, step, "columns", i, required=False) or None
        how = step.get("how", "any")
        if how not in ("any", "all"):
            raise RecipeError("'how' must be 'any' or 'all'.", i)
        return df.dropna(subset=cols, how=how).reset_index(drop=True)
    if op == "filter_rows":
        col = _col(df, step, "column", i)
        operator = step.get("operator")
        if operator not in COMPARE:
            raise RecipeError(f"'operator' must be one of {sorted(COMPARE)}.", i)
        value = step.get("value")
        if operator == "between" and not (isinstance(value, list) and len(value) == 2):
            raise RecipeError("'between' needs [low, high].", i)
        try:
            value = _plain(value)
        except ValueError:
            raise RecipeError("'value' must be text, a number, true/false or a list of them.", i) from None
        return df[_mask(df[col], operator, value).to_numpy()].reset_index(drop=True)
    if op == "drop_duplicates":
        cols = _cols(df, step, "columns", i, required=False) or None
        keep = step.get("keep", "first")
        if keep not in ("first", "last"):
            raise RecipeError("'keep' must be 'first' or 'last'.", i)
        return df.drop_duplicates(subset=cols, keep=keep).reset_index(drop=True)
    if op == "clip":
        col = _col(df, step, "column", i)
        nums = to_number(df[col])
        lower, upper = step.get("lower"), step.get("upper")
        if step.get("lower_quantile") is not None:
            lower = float(nums.quantile(_number(step["lower_quantile"], "lower_quantile", i)))
        if step.get("upper_quantile") is not None:
            upper = float(nums.quantile(_number(step["upper_quantile"], "upper_quantile", i)))
        if lower is None and upper is None:
            raise RecipeError("Give a lower and/or upper limit (or quantiles).", i)
        out = df.copy()
        out[col] = nums.clip(lower=None if lower is None else _number(lower, "lower", i),
                             upper=None if upper is None else _number(upper, "upper", i))
        return out
    if op == "derive":
        name = _name(step, "name", i)
        operation = step.get("operation")
        left = to_number(df[_col(df, step, "column", i)])
        out = df.copy()
        if operation in UNARY:
            if operation == "log":
                out[name] = np.log(left.where(left > 0))
            elif operation == "log1p":
                out[name] = np.log1p(left.where(left > -1))
            elif operation == "sqrt":
                out[name] = np.sqrt(left.where(left >= 0))
            elif operation == "abs":
                out[name] = left.abs()
            elif operation == "round":
                out[name] = left.round(int(_number(step.get("digits", 0), "digits", i)))
            else:
                out[name] = -left
            return out
        if operation not in ARITHMETIC:
            raise RecipeError(f"'operation' must be one of {sorted(ARITHMETIC) + sorted(UNARY)}.", i)
        if step.get("other_column") is not None:
            right = to_number(df[_col(df, step, "other_column", i)])
        else:
            right = _number(step.get("value"), "'value' (or 'other_column')", i)
        if operation == "divide":
            denom = right.where(right != 0) if isinstance(right, pd.Series) else (np.nan if right == 0 else right)
            out[name] = left / denom
        else:
            out[name] = {"add": left + right, "subtract": left - right, "multiply": left * right,
                         "power": left ** right}[operation]
        out[name] = out[name].replace([np.inf, -np.inf], np.nan)
        return out
    if op == "date_parts":
        col = _col(df, step, "column", i)
        parts = step.get("parts") or ["year", "month", "day", "dayofweek"]
        bad = [p for p in parts if p not in DATE_PARTS]
        if bad:
            raise RecipeError(f"Unknown date part(s) {bad}; use {sorted(DATE_PARTS)}.", i)
        dates = pd.to_datetime(df[col], errors="coerce", format="mixed")
        out = df.copy()
        for p in parts:
            if p == "week":
                out[f"{col}_week"] = dates.dt.isocalendar().week.astype("Int64")
            elif p == "is_weekend":
                out[f"{col}_is_weekend"] = (dates.dt.dayofweek >= 5).where(dates.notna())
            else:
                out[f"{col}_{p}"] = getattr(dates.dt, p).astype("Int64")
        return out
    if op == "bin":
        col = _col(df, step, "column", i)
        name = step.get("name") or f"{col}_bin"
        nums = to_number(df[col])
        bins = step.get("bins", 5)
        method = step.get("method", "equal_width")
        out = df.copy()
        if isinstance(bins, list):
            edges = sorted(_number(b, "bin edge", i) for b in bins)
            out[name] = pd.cut(nums, bins=edges, include_lowest=True).astype(str).where(nums.notna())
        else:
            k = int(_number(bins, "bins", i))
            if not 2 <= k <= 50:
                raise RecipeError("'bins' must be between 2 and 50.", i)
            if method == "quantile":
                out[name] = pd.qcut(nums, q=k, duplicates="drop").astype(str).where(nums.notna())
            elif method == "equal_width":
                out[name] = pd.cut(nums, bins=k, include_lowest=True).astype(str).where(nums.notna())
            else:
                raise RecipeError("'method' must be 'equal_width' or 'quantile'.", i)
        return out
    if op == "replace":
        col = _col(df, step, "column", i)
        mapping = step.get("mapping")
        if not isinstance(mapping, dict) or not mapping:
            raise RecipeError("'mapping' must be {old value: new value}.", i)
        out = df.copy()
        as_text = out[col].map(lambda v: None if pd.isna(v) else str(v))
        hit = as_text.isin(list(mapping))
        out[col] = out[col].astype(object).where(~hit, as_text.map(lambda v: _plain(mapping.get(v)) if v in mapping else v))
        return out
    if op == "text_case":
        cols = _cols(df, step, "columns", i)
        case = step.get("case")
        if case not in CASES:
            raise RecipeError(f"'case' must be one of {sorted(CASES)}.", i)
        out = df.copy()
        for c in cols:
            text = out[c].astype("string")
            out[c] = getattr(text.str, case)().astype(object).where(out[c].notna(), None)
        return out
    if op == "sort":
        cols = _cols(df, step, "columns", i)
        return df.sort_values(cols, ascending=bool(step.get("ascending", True)), kind="stable").reset_index(drop=True)
    if op == "sample":
        if step.get("fraction") is not None:
            frac = _number(step["fraction"], "fraction", i)
            if not 0 < frac <= 1:
                raise RecipeError("'fraction' must be in (0, 1].", i)
            return df.sample(frac=frac, random_state=42).reset_index(drop=True)
        n = int(_number(step.get("n"), "'n' (or 'fraction')", i))
        return df.sample(n=min(max(n, 1), len(df)), random_state=42).reset_index(drop=True)
    if op == "join":
        if load_dataset is None:
            raise RecipeError("Joins need access to the other dataset.", i)
        other_id = step.get("dataset_id")
        if not isinstance(other_id, str):
            raise RecipeError("'dataset_id' is required.", i)
        other = load_dataset(other_id)
        left_on = _cols(df, {"c": step.get("left_on") or step.get("on")}, "c", i)
        right_on = _cols(other, {"c": step.get("right_on") or step.get("on")}, "c", i)
        if len(left_on) != len(right_on):
            raise RecipeError("Join keys must pair up one to one.", i)
        how = step.get("how", "left")
        if how not in JOINS:
            raise RecipeError(f"'how' must be one of {sorted(JOINS)}.", i)
        if other.duplicated(subset=right_on).any() and how in ("left", "inner"):
            raise RecipeError("The other dataset has repeated keys: the join would duplicate rows. "
                              "Summarise it first (aggregate) or pick unique keys.", i)
        return df.merge(other, left_on=left_on, right_on=right_on, how=how,
                        suffixes=("", str(step.get("suffix") or "_other"))).reset_index(drop=True)
    if op == "aggregate":
        by = _cols(df, step, "group_by", i)
        aggregations = step.get("aggregations")
        if not isinstance(aggregations, dict) or not aggregations:
            raise RecipeError("'aggregations' must be {column: [functions]}.", i)
        _cols(df, {"c": list(aggregations)}, "c", i)
        spec = {}
        for c, funcs in aggregations.items():
            funcs = [funcs] if isinstance(funcs, str) else funcs
            bad = [f for f in funcs if f not in AGGREGATIONS]
            if bad:
                raise RecipeError(f"Unknown aggregation(s) {bad}; use {sorted(AGGREGATIONS)}.", i)
            for f in funcs:
                spec[f"{c}_{f}"] = (c, f)
        source = df.copy()
        for c, f in spec.values():
            if f in ("sum", "mean", "median", "std"):
                source[c] = to_number(source[c])
        return source.groupby(by, dropna=False).agg(**spec).reset_index()
    if op == "one_hot":
        col = _col(df, step, "column", i)
        top = df[col].astype(object).value_counts().index[:int(_number(step.get("max_categories", 20), "max_categories", i))]
        out = df.copy()
        for v in top:
            out[f"{col}_{v}"] = (df[col].astype(object) == v).astype(int)
        return out
    raise RecipeError(f"Step {op!r} is not implemented.", i)  # pragma: no cover


def apply(df: pd.DataFrame, steps: list[dict], load_dataset: Callable[[str], pd.DataFrame] | None = None) -> tuple[pd.DataFrame, list[dict]]:
    """Run ``steps`` in order; returns the result and one report entry per step."""
    if not isinstance(steps, list) or not steps:
        raise RecipeError("A recipe needs at least one step.")
    if len(steps) > MAX_STEPS:
        raise RecipeError(f"At most {MAX_STEPS} steps.")
    report = []
    current = df
    for i, step in enumerate(steps):
        if not isinstance(step, dict):
            raise RecipeError("Each step must be an object with an 'op'.", i)
        before_cols, before_rows = list(current.columns), len(current)
        before_missing = int(current.isna().sum().sum())
        current = _apply_step(current, step, i, load_dataset)
        report.append({
            "step": i + 1, "op": step["op"], "label": OPS[step["op"]],
            "rows_before": before_rows, "rows_after": int(len(current)),
            "columns_added": [c for c in current.columns if c not in before_cols],
            "columns_removed": [c for c in before_cols if c not in current.columns],
            "missing_before": before_missing, "missing_after": int(current.isna().sum().sum()),
        })
    return current, report


# ── Python export ───────────────────────────────────────────────────────


def to_python(steps: list[dict], dataset_files: dict[str, str] | None = None) -> str:
    """The recipe as a ``prepare(df)`` pandas function (needs ``to_number`` and ``_to_bool`` from this module).

    ``dataset_files`` maps joined dataset ids to the file names the code should read.
    """
    files = dataset_files or {}
    lines = []
    if files:
        lines += [f"JOINED_FILES = {files!r}  # other datasets this recipe joins, by id", "",
                  "def load_dataset(dataset_id):", "    return pd.read_csv(JOINED_FILES[dataset_id])", "", ""]
    else:
        lines += ["load_dataset = None", "", ""]
    lines += ["def prepare(df):", "    df = df.copy()"]
    for i, s in enumerate(steps):
        op = s["op"]
        lines.append(f"    # {i + 1}. {OPS.get(op, op)}")
        r = repr
        if op == "drop_columns":
            lines.append(f"    df = df.drop(columns={r(_listify(s['columns']))})")
        elif op == "keep_columns":
            lines.append(f"    df = df[{r(_listify(s['columns']))}].copy()")
        elif op == "rename":
            lines.append(f"    df = df.rename(columns={r({k: str(v) for k, v in s['mapping'].items()})})")
        elif op == "cast":
            c, to = r(s["column"]), s["to"]
            expr = {"number": f"to_number(df[{c}])", "integer": f"to_number(df[{c}]).round().astype('Int64')",
                    "text": f"df[{c}].map(lambda v: None if pd.isna(v) else str(v)).astype(object)",
                    "date": f"pd.to_datetime(df[{c}], errors='coerce', format='mixed')",
                    "boolean": f"_to_bool(df[{c}])", "category": f"df[{c}].astype('category')"}[to]
            lines.append(f"    df[{c}] = {expr}")
        elif op == "fill_missing":
            for col in _listify(s["columns"]):
                c, st = r(col), s["strategy"]
                if st in ("mean", "median"):
                    lines.append(f"    df[{c}] = to_number(df[{c}]).fillna(to_number(df[{c}]).{st}())")
                elif st == "mode":
                    lines.append(f"    if df[{c}].notna().any(): df[{c}] = df[{c}].fillna(df[{c}].mode(dropna=True).iloc[0])")
                elif st == "constant":
                    lines.append(f"    df[{c}] = df[{c}].fillna({r(s['value'])})")
                else:
                    lines.append(f"    df[{c}] = df[{c}].{st}()")
        elif op == "drop_missing":
            cols = _listify(s.get("columns")) or None
            lines.append(f"    df = df.dropna(subset={r(cols)}, how={r(s.get('how', 'any'))}).reset_index(drop=True)")
        elif op == "filter_rows":
            lines.append(f"    df = df[_mask(df[{r(s['column'])}], {r(s['operator'])}, {r(s.get('value'))}).to_numpy()].reset_index(drop=True)")
        elif op == "drop_duplicates":
            cols = _listify(s.get("columns")) or None
            lines.append(f"    df = df.drop_duplicates(subset={r(cols)}, keep={r(s.get('keep', 'first'))}).reset_index(drop=True)")
        else:
            # The remaining steps reuse the platform's step code verbatim (copied into the notebook).
            lines.append(f"    df = _apply_step(df, {r(s)}, {i}, load_dataset)")
    lines.append("    return df")
    return "\n".join(lines)


def _listify(v):
    if v is None:
        return []
    return [v] if isinstance(v, str) else list(v)
