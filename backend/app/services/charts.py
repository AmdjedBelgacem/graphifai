"""Chart data for the dataset page: one chart that fits each column's kind.

* numbers: histogram (a bar per value when there are only a few whole values)
* True/False and categories: bar of counts (top 15, the rest as "Other")
* dates: rows per day / week / month
* correlations: signed Pearson and Spearman (diverging scale), Cramér's V (0..1)
* missing values: share missing per column, and which columns go missing together

Colours are left to the frontend (``options.scale`` says which kind of scale).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from app.services.profiling import _parse_dates, clean_json

MAX_HISTOGRAM_BINS = 30
TOP_CATEGORIES = 15


class ChartGenerator:
    def generate_charts(self, df: pd.DataFrame, profile: dict) -> list[dict]:
        charts: list[dict] = []
        for col in profile.get("columns", []):
            name, kind = col.get("name"), col.get("kind")
            if name not in df.columns or col.get("constant"):
                continue
            s = df[name]
            if kind == "numeric":
                charts.append(self._numeric(s, col))
            elif kind in ("boolean", "categorical"):
                charts.append(self._counts(s, kind))
            elif kind == "datetime":
                chart = self._dates(s)
                if chart:
                    charts.append(chart)
        corr = profile.get("correlations", {})
        for key, title, scale in (
            ("pearson", "Correlation (Pearson)", "diverging"),
            ("spearman", "Rank correlation (Spearman)", "diverging"),
            ("cramers_v", "Association between categories (Cramér's V)", "sequential"),
        ):
            if corr.get(key):
                charts.append({
                    "type": "heatmap", "title": title, "data": corr[key],
                    "options": {"method": key, "scale": scale, "z_min": -1 if scale == "diverging" else 0, "z_max": 1},
                })
        charts.extend(self._missing(profile))
        return clean_json([c for c in charts if c])

    @staticmethod
    def _numeric(s: pd.Series, col: dict) -> dict | None:
        x = pd.to_numeric(s, errors="coerce").astype(float)
        x = x[np.isfinite(x)]
        if x.empty:
            return None
        uniques = np.sort(x.unique())
        if col.get("whole_numbers") and len(uniques) <= MAX_HISTOGRAM_BINS:
            counts = x.value_counts().reindex(uniques, fill_value=0)
            return {
                "type": "bar", "title": f"Distribution of {s.name}",
                "data": {"labels": [str(int(v)) for v in uniques], "values": counts.tolist()},
                "options": {"x_label": s.name, "y_label": "Rows", "column": s.name, "kind": "numeric"},
            }
        bins = int(min(MAX_HISTOGRAM_BINS, max(5, np.ceil(np.log2(len(x)) + 1) * 2)))
        hist, edges = np.histogram(x, bins=bins)
        return {
            "type": "histogram", "title": f"Distribution of {s.name}",
            "data": {"bins": edges.tolist(), "counts": hist.tolist()},
            "options": {"x_label": s.name, "y_label": "Rows", "column": s.name, "kind": "numeric",
                        "mean": float(x.mean()), "median": float(x.median())},
        }

    @staticmethod
    def _counts(s: pd.Series, kind: str) -> dict | None:
        values = s.dropna()
        if values.empty:
            return None
        if kind == "boolean":
            values = values.astype(bool).map({True: "True", False: "False"})
        counts = values.astype(str).value_counts()
        top = counts.head(TOP_CATEGORIES)
        labels, data = top.index.tolist(), top.tolist()
        rest = int(counts.iloc[TOP_CATEGORIES:].sum())
        if rest:
            labels.append(f"Other ({len(counts) - TOP_CATEGORIES} values)")
            data.append(rest)
        return {
            "type": "bar", "title": f"{'True / False' if kind == 'boolean' else 'Top values'} in {s.name}",
            "data": {"labels": labels, "values": data},
            "options": {"x_label": s.name, "y_label": "Rows", "column": s.name, "kind": kind},
        }

    @staticmethod
    def _dates(s: pd.Series) -> dict | None:
        dates = _parse_dates(s).dropna()
        if len(dates) < 2:
            return None
        span = (dates.max() - dates.min()).days
        rule, label = ("D", "day") if span <= 120 else ("W", "week") if span <= 3 * 365 else ("MS", "month")
        counts = dates.dt.tz_localize(None) if dates.dt.tz is not None else dates
        counts = counts.to_frame("d").set_index("d").assign(n=1)["n"].resample(rule).sum()
        return {
            "type": "line", "title": f"Rows per {label} ({s.name})",
            "data": {"dates": [d.isoformat() for d in counts.index], "values": counts.astype(int).tolist()},
            "options": {"x_label": s.name, "y_label": "Rows", "column": s.name, "kind": "datetime", "period": label},
        }

    @staticmethod
    def _missing(profile: dict) -> list[dict]:
        missing = [c for c in profile.get("columns", []) if (c.get("missing_pct") or 0) > 0]
        if not missing:
            return []
        missing.sort(key=lambda c: -c["missing_pct"])
        charts = [{
            "type": "bar", "title": "Missing values by column",
            "data": {"labels": [c["name"] for c in missing], "values": [c["missing_pct"] for c in missing]},
            "options": {"x_label": "Column", "y_label": "Missing %", "kind": "missing", "unit": "%"},
        }]
        co = (profile.get("missing_summary") or {}).get("co_missing")
        if co:
            charts.append({
                "type": "heatmap", "title": "Columns missing together",
                "data": co,
                "options": {"method": "co_missing", "scale": "diverging", "z_min": -1, "z_max": 1},
            })
        return charts
