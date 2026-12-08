"""Dataset profile: per-column summaries, correlations and missing-data patterns.

Everything returned is JSON-safe (``clean_json``): NaN and infinity become
null, numpy and pandas scalars become plain Python values. Postgres JSONB
rejects NaN, and a single bad value would fail the whole analysis.

Existing keys (``columns`` entries with ``dtype``/``min``/``max``/``mean``/
``top_values``, ``missing_summary``, ``correlations.high_correlations``) keep
their shape; consumers branch on them. New information is added beside them
(``kind``, ``correlations.pearson`` …).
"""
from __future__ import annotations

import datetime as _dt
import math
import warnings

import numpy as np
import pandas as pd

PROFILE_VERSION = 2
MAX_PAIR_ROWS = 50_000  # rows used for correlations (seeded sample above this)
MAX_CORR_COLUMNS = 40
MAX_CRAMER_CATEGORIES = 50
HIGH_CORRELATION = 0.8
RANDOM_STATE = 42


# ── JSON safety ─────────────────────────────────────────────────────────


def clean_json(value):
    """Recursively turn a structure into plain, finite, JSON-serialisable values."""
    if isinstance(value, dict):
        return {str(k): clean_json(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, np.ndarray, pd.Index, pd.Series)):
        return [clean_json(v) for v in list(value)]
    if value is None or isinstance(value, (str, bool)):
        return value
    if isinstance(value, np.bool_):
        return bool(value)
    if isinstance(value, (int, np.integer)):
        return int(value)
    if isinstance(value, (float, np.floating)):
        return float(value) if math.isfinite(float(value)) else None
    if isinstance(value, (pd.Timestamp, _dt.datetime, _dt.date)):
        return None if pd.isna(value) else value.isoformat()
    if isinstance(value, (pd.Timedelta, _dt.timedelta)):
        return None if pd.isna(value) else str(value)
    if value is pd.NaT or (not isinstance(value, (list, dict)) and pd.isna(value)):
        return None
    return str(value)


def _num(value) -> float | None:
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


# ── Column kinds ────────────────────────────────────────────────────────


def _hashable(s: pd.Series) -> pd.Series:
    """Lists and dicts (JSON columns) become text so they can be counted."""
    if s.dtype == object and s.map(lambda v: isinstance(v, (list, dict, set))).any():
        return s.map(lambda v: str(v) if isinstance(v, (list, dict, set)) else v)
    return s


def column_kind(s: pd.Series) -> str:
    """numeric, boolean, datetime, categorical, text, image or empty."""
    from app.services.features import _looks_like_dates

    non_null = s.dropna()
    if non_null.empty:
        return "empty"
    if s.dtype == bool or (s.dtype == object and non_null.map(lambda v: isinstance(v, (bool, np.bool_))).all()):
        return "boolean"
    if pd.api.types.is_numeric_dtype(s):
        return "numeric"
    if pd.api.types.is_datetime64_any_dtype(s):
        return "datetime"
    if _looks_like_dates(s):
        return "datetime"
    from app.services.images import looks_like_images

    if looks_like_images(non_null):
        return "image"
    text = non_null.astype(str)
    unique_ratio = non_null.nunique() / max(len(non_null), 1)
    if unique_ratio > 0.5 and (text.str.split().str.len().mean() >= 4 or text.str.len().mean() >= 40):
        return "text"
    return "categorical"


def _parse_dates(s: pd.Series) -> pd.Series:
    if pd.api.types.is_datetime64_any_dtype(s):
        return s
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return pd.to_datetime(s, errors="coerce", format="mixed")


def _date_frequency(dates: pd.Series) -> str | None:
    unique = pd.DatetimeIndex(dates.dropna().drop_duplicates().sort_values())
    if len(unique) < 3:
        return None
    try:
        freq = pd.infer_freq(unique[:500])
    except (TypeError, ValueError):
        freq = None
    return freq


# ── Profile ─────────────────────────────────────────────────────────────


class DataProfiler:
    def profile(self, df: pd.DataFrame) -> dict:
        df = df.copy()
        df.columns = [str(c) for c in df.columns]
        for col in df.columns:
            df[col] = _hashable(df[col])
        kinds = {col: column_kind(df[col]) for col in df.columns}
        result = {
            "version": PROFILE_VERSION,
            "row_count": len(df),
            "column_count": len(df.columns),
            "columns": [self._column(df[col], kinds[col]) for col in df.columns],
            "missing_summary": self._missing_summary(df),
            "statistics": self._basic_statistics(kinds),
            "correlations": correlations(df, kinds),
            "duplicate_rows": int(df.duplicated().sum()) if len(df.columns) else 0,
            "memory_usage_bytes": int(df.memory_usage(deep=True).sum()),
        }
        return clean_json(result)

    # Columns -----------------------------------------------------------

    def _column(self, s: pd.Series, kind: str) -> dict:
        n = len(s)
        missing = int(s.isna().sum())
        n_unique = int(s.nunique())
        info: dict = {
            "name": s.name,
            "dtype": str(s.dtype),
            "kind": kind,
            "missing_count": missing,
            "missing_pct": round(missing / n * 100, 2) if n else 0.0,
            "unique_count": n_unique,
            "constant": n_unique == 1,
        }
        if kind == "numeric":
            info.update(self._numeric(s))
        elif kind == "boolean":
            values = s.dropna().astype(bool)
            true = int(values.sum())
            info.update({
                "true_count": true,
                "false_count": int(len(values) - true),
                "true_pct": round(true / len(values) * 100, 2) if len(values) else None,
                "top_values": {"True": true, "False": int(len(values) - true)},
            })
        elif kind == "datetime":
            dates = _parse_dates(s)
            valid = dates.dropna()
            info.update({
                "min_date": valid.min().isoformat() if len(valid) else None,
                "max_date": valid.max().isoformat() if len(valid) else None,
                "date_range_days": int((valid.max() - valid.min()).days) if len(valid) else None,
                "unparsed_count": int(dates.isna().sum() - missing),
                "frequency": _date_frequency(valid),
                "has_time": bool(len(valid) and ((valid.dt.hour != 0) | (valid.dt.minute != 0)).any()),
            })
            if s.dtype == object:
                info["top_values"] = self._top_values(s)
        elif kind == "image":
            info["note"] = "Images (base64 PNG/JPEG): modelled through colour, edge and layout features."
        elif kind in ("categorical", "text"):
            counts = s.value_counts()
            info["top_values"] = self._top_values(s, counts)
            info["is_balanced"] = bool(len(counts) > 1 and counts.iloc[0] / max(n - missing, 1) < 0.8)
            if kind == "text":
                text = s.dropna().astype(str)
                info["avg_length"] = _num(text.str.len().mean())
                info["avg_words"] = _num(text.str.split().str.len().mean())
        return info

    @staticmethod
    def _top_values(s: pd.Series, counts: pd.Series | None = None) -> dict:
        counts = s.value_counts() if counts is None else counts
        return {str(k): int(v) for k, v in counts.head(20).items()}

    def _numeric(self, s: pd.Series) -> dict:
        raw = pd.to_numeric(s, errors="coerce").astype(float)
        infinite = int(np.isinf(raw).sum())
        x = raw[np.isfinite(raw)]
        out: dict = {"infinite_count": infinite}
        if x.empty:
            return {**out, **dict.fromkeys(
                ("min", "max", "mean", "median", "std", "skewness", "kurtosis", "q1", "q3"), None), "outlier_count": 0}
        varied = x.nunique() > 1
        q1, q3 = x.quantile(0.25), x.quantile(0.75)
        iqr = q3 - q1
        out.update({
            "min": _num(x.min()), "max": _num(x.max()), "mean": _num(x.mean()), "median": _num(x.median()),
            "std": _num(x.std()) if len(x) > 1 else None,
            "skewness": _num(x.skew()) if varied and len(x) > 2 else None,
            "kurtosis": _num(x.kurtosis()) if varied and len(x) > 3 else None,
            "q1": _num(q1), "q3": _num(q3),
            "outlier_count": int(((x < q1 - 1.5 * iqr) | (x > q3 + 1.5 * iqr)).sum()) if iqr > 0 else 0,
            "zero_count": int((x == 0).sum()),
            "negative_count": int((x < 0).sum()),
            "whole_numbers": bool(np.allclose(x, np.round(x))),
        })
        return out

    # Missing values ----------------------------------------------------

    def _missing_summary(self, df: pd.DataFrame) -> dict:
        total_cells = int(df.size)
        isna = df.isna()
        total_missing = int(isna.to_numpy().sum())
        with_missing = [c for c in df.columns if isna[c].any()]
        summary = {
            "total_cells": total_cells,
            "total_missing": total_missing,
            "overall_missing_pct": round(total_missing / total_cells * 100, 2) if total_cells else 0,
            "columns_with_missing": with_missing,
            "rows_with_missing": int(isna.any(axis=1).sum()) if len(df.columns) else 0,
            "complete_rows": int((~isna.any(axis=1)).sum()) if len(df.columns) else len(df),
            "patterns": [],
            "co_missing": None,
        }
        if with_missing:
            # Which columns go missing together, as row patterns…
            pattern = isna[with_missing]
            counts = pattern[pattern.any(axis=1)].value_counts().head(10)
            summary["patterns"] = [
                {"columns": [c for c, m in zip(with_missing, k) if m], "rows": int(v),
                 "pct": round(v / len(df) * 100, 2)}
                for k, v in counts.items()
            ]
        varied = [c for c in with_missing if 0 < isna[c].mean() < 1][:MAX_CORR_COLUMNS]
        if len(varied) >= 2:
            # …and as a correlation of the "is missing" indicators.
            m = isna[varied].astype(float).corr()
            summary["co_missing"] = {"columns": varied, "values": m.round(3).to_numpy().tolist()}
        return summary

    @staticmethod
    def _basic_statistics(kinds: dict[str, str]) -> dict:
        count = lambda k: sum(1 for v in kinds.values() if v == k)  # noqa: E731
        return {
            "numeric_columns": count("numeric"),
            "categorical_columns": count("categorical"),
            "text_columns": count("text"),
            "datetime_columns": count("datetime"),
            "boolean_columns": count("boolean"),
            "empty_columns": count("empty"),
        }


# ── Correlations ────────────────────────────────────────────────────────


def cramers_v(a: pd.Series, b: pd.Series) -> float | None:
    """Bias-corrected Cramér's V (Bergsma 2013): 0 = unrelated, 1 = one determines the other."""
    from scipy.stats import chi2_contingency

    pair = pd.DataFrame({"a": a, "b": b}).dropna()
    if len(pair) < 2:
        return None
    table = pd.crosstab(pair["a"], pair["b"])
    r, k = table.shape
    if r < 2 or k < 2:
        return None
    n = table.to_numpy().sum()
    chi2 = chi2_contingency(table, correction=False)[0]
    phi2 = chi2 / n
    phi2c = max(0.0, phi2 - (k - 1) * (r - 1) / (n - 1))
    rc = r - (r - 1) ** 2 / (n - 1)
    kc = k - (k - 1) ** 2 / (n - 1)
    denom = min(kc - 1, rc - 1)
    return float(np.sqrt(phi2c / denom)) if denom > 0 else None


def correlation_ratio(categories: pd.Series, values: pd.Series) -> float | None:
    """Eta: how much of a number's spread is explained by a category (0..1)."""
    pair = pd.DataFrame({"c": categories, "v": pd.to_numeric(values, errors="coerce")}).dropna()
    pair = pair[np.isfinite(pair["v"])]
    if len(pair) < 3 or pair["c"].nunique() < 2:
        return None
    total = ((pair["v"] - pair["v"].mean()) ** 2).sum()
    if total == 0:
        return None
    groups = pair.groupby("c", observed=True)["v"]
    between = (groups.count() * (groups.mean() - pair["v"].mean()) ** 2).sum()
    return float(np.sqrt(between / total))


def _sample(df: pd.DataFrame) -> tuple[pd.DataFrame, bool]:
    if len(df) > MAX_PAIR_ROWS:
        return df.sample(MAX_PAIR_ROWS, random_state=RANDOM_STATE), True
    return df, False


def _matrix(frame: pd.DataFrame, method: str) -> dict:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        m = frame.corr(method=method, min_periods=3)
    return {"columns": list(frame.columns), "values": m.round(4).to_numpy().tolist()}


def correlations(df: pd.DataFrame, kinds: dict[str, str]) -> dict:
    """Signed Pearson and Spearman between numbers (True/False counts as 0/1),
    Cramér's V between categories, and the strongest pairs of each."""
    data, sampled = _sample(df)
    numeric_cols = [
        c for c in df.columns if kinds[c] in ("numeric", "boolean") and df[c].nunique() > 1
    ]
    truncated = len(numeric_cols) > MAX_CORR_COLUMNS
    numeric_cols = numeric_cols[:MAX_CORR_COLUMNS]
    result: dict = {
        "rows_used": int(len(data)), "sampled": sampled, "truncated": truncated,
        "high_correlations": [],
    }

    if len(numeric_cols) >= 2:
        frame = pd.DataFrame({
            c: pd.to_numeric(data[c].astype(float) if kinds[c] == "boolean" else data[c], errors="coerce")
            for c in numeric_cols
        }).replace([np.inf, -np.inf], np.nan)
        result["pearson"] = _matrix(frame, "pearson")
        result["spearman"] = _matrix(frame, "spearman")
        for method in ("pearson", "spearman"):
            vals = result[method]["values"]
            for i in range(len(numeric_cols)):
                for j in range(i + 1, len(numeric_cols)):
                    v = vals[i][j]
                    if v is not None and math.isfinite(v) and abs(v) >= HIGH_CORRELATION:
                        result["high_correlations"].append({
                            "col1": numeric_cols[i], "col2": numeric_cols[j],
                            "correlation": round(v, 4), "method": method,
                        })

    # Categories: skip identifiers (near-unique) and very wide columns.
    cat_cols = []
    for c in df.columns:
        if kinds[c] not in ("categorical", "boolean"):
            continue
        u = df[c].nunique()
        if 2 <= u <= MAX_CRAMER_CATEGORIES and u / max(df[c].notna().sum(), 1) < 0.5:
            cat_cols.append(c)
    cat_cols = cat_cols[:MAX_CORR_COLUMNS]
    if len(cat_cols) >= 2:
        values = [[1.0 if i == j else None for j in range(len(cat_cols))] for i in range(len(cat_cols))]
        for i in range(len(cat_cols)):
            for j in range(i + 1, len(cat_cols)):
                v = cramers_v(data[cat_cols[i]].astype(str).where(data[cat_cols[i]].notna()),
                              data[cat_cols[j]].astype(str).where(data[cat_cols[j]].notna()))
                v = None if v is None else round(v, 4)
                values[i][j] = values[j][i] = v
                if v is not None and v >= HIGH_CORRELATION:
                    result["high_correlations"].append({
                        "col1": cat_cols[i], "col2": cat_cols[j], "correlation": v, "method": "cramers_v",
                    })
        result["cramers_v"] = {"columns": cat_cols, "values": values}

    result["high_correlations"].sort(key=lambda h: -abs(h["correlation"]))
    return result
