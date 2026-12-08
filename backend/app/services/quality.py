"""Data-quality check: what is wrong with a table, how much, and the recipe step that fixes it.

Each issue has a kind, the column, how many rows it touches, a severity and a suggested
step for ``app/services/recipes.py`` (so the interface can offer "Fix" as a recipe
preview, never a silent change). The score starts at 100 and loses points per issue,
scaled by the share of cells or rows affected:

    penalty = weight[severity] × affected share  (capped per issue), score = 100 − Σ penalty

Weights: high 30, medium 15, low 5; an issue never costs more than its weight. So a
table with 10% of one column missing loses 1.5 points, a fully duplicated half loses 15.
"""
from __future__ import annotations

import re

import numpy as np
import pandas as pd

from app.services.features import _looks_like_dates, to_number

WEIGHTS = {"high": 30.0, "medium": 15.0, "low": 5.0}
_BOOL = {"true", "false", "yes", "no", "y", "n", "t", "f"}


def _share(n: int, total: int) -> float:
    return float(n) / total if total else 0.0


def check(df: pd.DataFrame) -> dict:
    n = len(df)
    issues: list[dict] = []

    def add(kind, severity, message, share, column=None, count=None, fix=None):
        issues.append({
            "kind": kind, "severity": severity, "column": column, "count": count, "share": round(share, 4),
            "message": message, "fix": fix,
            "penalty": round(min(WEIGHTS[severity], WEIGHTS[severity] * share), 2),
        })

    if n == 0:
        return {"score": 0.0, "rows": 0, "columns": int(df.shape[1]), "issues": [], "summary": "The table is empty."}

    dup = int(df.duplicated().sum())
    if dup:
        add("duplicate_rows", "medium", f"{dup} rows are exact copies of an earlier row.", _share(dup, n),
            count=dup, fix={"op": "drop_duplicates"})

    for col in df.columns:
        s = df[col]
        name = str(col)
        missing = int(s.isna().sum())
        non_null = s.dropna()
        if non_null.empty:
            add("empty_column", "medium", f"'{name}' has no values.", 1.0 / df.shape[1], name, n,
                {"op": "drop_columns", "columns": [name]})
            continue
        if non_null.nunique() <= 1 and n > 1:
            add("constant_column", "low", f"'{name}' has the same value in every row: it carries no information.",
                1.0 / df.shape[1], name, n, {"op": "drop_columns", "columns": [name]})
            continue
        if missing:
            share = _share(missing, n)
            numeric = pd.api.types.is_numeric_dtype(s) or to_number(non_null).notna().mean() >= 0.9
            if share > 0.6:
                fix, sev = {"op": "drop_columns", "columns": [name]}, "medium"
                msg = f"'{name}' is {share:.0%} empty: consider dropping it."
            else:
                fix = {"op": "fill_missing", "columns": [name], "strategy": "median" if numeric else "mode"}
                sev = "medium" if share > 0.2 else "low"
                msg = f"'{name}' is missing {missing} values ({share:.1%})."
            add("missing_values", sev, msg, share / df.shape[1] * 5, name, missing, fix)

        if s.dtype == object or pd.api.types.is_string_dtype(s):
            text = non_null.astype(str)
            plain = pd.to_numeric(non_null, errors="coerce").notna().mean()
            parsed = to_number(non_null).notna().mean()
            if parsed >= 0.9 and plain < 0.9:
                bad = int((to_number(non_null).isna()).sum())
                add("numbers_as_text", "medium",
                    f"'{name}' holds numbers written as text (currency signs, thousands separators or %)."
                    + (f" {bad} values can't be read as numbers." if bad else ""),
                    1.0 / df.shape[1], name, int(len(non_null)), {"op": "cast", "column": name, "to": "number"})
            elif 0.5 <= parsed < 0.9:
                add("mixed_types", "medium",
                    f"'{name}' mixes numbers ({parsed:.0%}) and text: check the non-numbers.",
                    (1 - parsed) / df.shape[1], name, int((1 - parsed) * len(non_null)),
                    {"op": "cast", "column": name, "to": "number"})
            elif parsed < 0.5 and _looks_like_dates(s):
                add("dates_as_text", "low", f"'{name}' holds dates stored as text.", 1.0 / df.shape[1], name,
                    int(len(non_null)), {"op": "cast", "column": name, "to": "date"})
            elif set(text.str.strip().str.lower().unique()) <= _BOOL and non_null.nunique() >= 2:
                add("booleans_as_text", "low", f"'{name}' is yes/no stored as text.", 0.5 / df.shape[1], name,
                    int(len(non_null)), {"op": "cast", "column": name, "to": "boolean"})
            else:
                padded = int((text != text.str.strip()).sum())
                variants = text.str.strip().str.lower()
                collapsed = int(non_null.nunique() - variants.nunique())
                if collapsed > 0:
                    # Map every spelling to the most common one of its group (case and spaces ignored).
                    counts = text.value_counts()
                    canonical = {}
                    for _, group in counts.groupby(counts.index.str.strip().str.lower()):
                        best = group.idxmax()
                        canonical.update({v: best for v in group.index if v != best})
                    example = next(iter(canonical.items()))
                    add("inconsistent_text", "medium",
                        f"'{name}' writes the same value in {collapsed} different way(s) (case or spaces), "
                        f"e.g. {example[0]!r} and {example[1]!r}.",
                        _share(collapsed, max(non_null.nunique(), 1)) / df.shape[1] * 5,
                        name, collapsed, {"op": "replace", "column": name, "mapping": canonical})
                elif padded:
                    add("padded_text", "low", f"{padded} values in '{name}' start or end with spaces.",
                        _share(padded, n) / df.shape[1], name, padded,
                        {"op": "text_case", "columns": [name], "case": "strip"})

        if pd.api.types.is_numeric_dtype(s) and s.dtype != bool and non_null.nunique() > 10:
            values = non_null.astype(float)
            q1, q3 = np.percentile(values, [25, 75])
            iqr = q3 - q1
            if iqr > 0:
                far = int(((values < q1 - 3 * iqr) | (values > q3 + 3 * iqr)).sum())
                if far:
                    add("extreme_values", "low",
                        f"{far} values in '{name}' are far outside the usual range (beyond 3×IQR).",
                        _share(far, n) / df.shape[1] * 5, name, far,
                        {"op": "clip", "column": name, "lower": float(q1 - 3 * iqr), "upper": float(q3 + 3 * iqr)})
            if np.isinf(values).any():
                inf = int(np.isinf(values).sum())
                add("infinite_values", "high", f"'{name}' has {inf} infinite values.", _share(inf, n), name, inf,
                    {"op": "clip", "column": name, "lower_quantile": 0.0, "upper_quantile": 1.0})

        if re.search(r"(^|_)(id|uuid)$", name, re.I) and non_null.nunique() < len(non_null) and non_null.nunique() > 0.5 * len(non_null):
            rep = int(len(non_null) - non_null.nunique())
            add("repeated_ids", "medium", f"'{name}' looks like an identifier but {rep} values repeat.",
                _share(rep, n), name, rep, {"op": "drop_duplicates", "columns": [name]})

    issues.sort(key=lambda i: i["penalty"], reverse=True)
    score = max(0.0, 100.0 - sum(i["penalty"] for i in issues))
    worst = issues[0]["message"] if issues else None
    return {
        "score": round(score, 1),
        "rows": int(n), "columns": int(df.shape[1]),
        "issues": issues,
        "summary": ("No problems found." if not issues else
                    f"{len(issues)} issue(s); the biggest: {worst}"),
        "method": "100 minus a penalty per issue (high 30, medium 15, low 5, scaled by the share affected).",
    }
