from __future__ import annotations

import pandas as pd
import numpy as np


class DataCleaner:
    def analyze(self, df: pd.DataFrame) -> dict:
        return {
            "missing_values": self._missing_value_report(df),
            "outliers": self._outlier_report(df),
            "type_suggestions": self._type_inference(df),
            "duplicates": self._duplicate_report(df),
            "cardinality": self._cardinality_report(df),
            "skewness": self._skewness_report(df),
        }

    def _missing_value_report(self, df: pd.DataFrame) -> list[dict]:
        report = []
        for col in df.columns:
            missing_count = int(df[col].isna().sum())
            if missing_count > 0:
                report.append({
                    "column": col,
                    "missing_count": missing_count,
                    "missing_pct": round(missing_count / max(len(df), 1) * 100, 2),
                    "suggested_action": self._suggest_missing_action(df[col], missing_count),
                })
        return report

    def _suggest_missing_action(self, series: pd.Series, missing_count: int) -> str:
        missing_pct = missing_count / max(len(series), 1)
        if missing_pct > 0.5:
            return "drop_column"
        if pd.api.types.is_numeric_dtype(series):
            return "fill_median"
        if pd.api.types.is_string_dtype(series) or series.dtype == "object":
            return "fill_mode"
        return "fill_mode"

    def _outlier_report(self, df: pd.DataFrame) -> list[dict]:
        report = []
        for col in df.select_dtypes(include=[np.number]).columns:
            series = df[col].replace([np.inf, -np.inf], np.nan).dropna()
            if len(series) < 4:
                continue
            q1 = series.quantile(0.25)
            q3 = series.quantile(0.75)
            iqr = q3 - q1
            lower = q1 - 1.5 * iqr
            upper = q3 + 1.5 * iqr
            outliers = series[(series < lower) | (series > upper)]
            if len(outliers) > 0:
                report.append({
                    "column": col,
                    "outlier_count": len(outliers),
                    "outlier_pct": round(len(outliers) / len(series) * 100, 2),
                    "lower_bound": round(float(lower), 4),
                    "upper_bound": round(float(upper), 4),
                    "suggested_action": "clip" if len(outliers) / len(series) < 0.1 else "review",
                })
        return report

    def _type_inference(self, df: pd.DataFrame) -> list[dict]:
        suggestions = []
        for col in df.columns:
            current_dtype = str(df[col].dtype)
            suggested = self._suggest_type(df[col])
            if suggested and suggested != current_dtype:
                suggestions.append({
                    "column": col,
                    "current_dtype": current_dtype,
                    "suggested_dtype": suggested,
                    "confidence": "high" if suggested in ("datetime64[ns]", "bool") else "medium",
                })
        return suggestions

    def _suggest_type(self, series: pd.Series) -> str | None:
        if series.dtype == "object":
            sample = series.dropna().head(100).astype(str)
            if sample.str.match(r"^\d{4}-\d{2}-\d{2}").all():
                return "datetime64[ns]"
            if sample.str.match(r"^(true|false|yes|no|0|1)$", case=False).all():
                return "bool"
            if sample.str.match(r"^\d+\.?\d*$").all():
                return "float64"
        return None

    def _duplicate_report(self, df: pd.DataFrame) -> dict:
        dup_rows = df.duplicated()
        return {
            "duplicate_row_count": int(dup_rows.sum()),
            "duplicate_pct": round(float(dup_rows.mean() * 100), 2),
        }

    def _cardinality_report(self, df: pd.DataFrame) -> list[dict]:
        report = []
        for col in df.select_dtypes(include=["object", "category"]).columns:
            nunique = df[col].nunique()
            report.append({
                "column": col,
                "unique_values": nunique,
                "cardinality": "high" if nunique > 100 else "medium" if nunique > 10 else "low",
            })
        return report

    def _skewness_report(self, df: pd.DataFrame) -> list[dict]:
        report = []
        for col in df.select_dtypes(include=[np.number]).columns:
            series = df[col].dropna()
            if len(series) < 3:
                continue
            skew = series.replace([np.inf, -np.inf], np.nan).dropna().skew()
            if np.isfinite(skew) and abs(skew) > 1:
                report.append({
                    "column": col,
                    "skewness": round(float(skew), 4),
                    "direction": "right" if skew > 0 else "left",
                    "suggested_transform": "log" if skew > 1 else "sqrt" if skew < -1 else "none",
                })
        return report
