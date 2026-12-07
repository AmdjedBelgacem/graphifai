"""How every column relates to a chosen target, judged the way training will see it.

The task (classification or regression) and the column roles come from
``app.services.features`` — the same functions training uses — so this view
shows which columns training will use, which it leaves out and why.

Per feature:

* a 0..1 strength that fits the pair of types:
  - number vs number: |Spearman| (monotone relationships, robust to outliers),
    with the signed Pearson and Spearman alongside;
  - category vs number (either way round): correlation ratio (eta);
  - category vs category: bias-corrected Cramér's V;
  - date vs target: the date as a number, treated like a number;
* mutual information (scikit-learn), which also catches non-monotone links;
* chart data shaped for the pair (binned means, per-class box summaries,
  per-category means or class shares).

A feature that predicts the target almost perfectly is flagged: it is often
the target in disguise (leakage).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from app.services.features import CLASSIFICATION, detect_column_roles, infer_task
from app.services.profiling import _parse_dates, clean_json, correlation_ratio, cramers_v

MAX_ROWS = 100_000
CHARTED_FEATURES = 12
LEAK_THRESHOLD = 0.98
RANDOM_STATE = 42


class TargetAnalysisError(ValueError):
    pass


def _numeric(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s, errors="coerce").replace([np.inf, -np.inf], np.nan).astype(float)


def _box(values: pd.Series) -> dict | None:
    v = values.dropna()
    if v.empty:
        return None
    q = v.quantile([0.0, 0.25, 0.5, 0.75, 1.0]).tolist()
    return {"min": q[0], "q1": q[1], "median": q[2], "q3": q[3], "max": q[4], "mean": float(v.mean()), "count": int(len(v))}


def analyze_target(df: pd.DataFrame, target: str) -> dict:
    if target not in df.columns:
        raise TargetAnalysisError(f"Column '{target}' is not in the dataset.")
    df = df.copy()
    df.columns = [str(c) for c in df.columns]
    sampled = len(df) > MAX_ROWS
    if sampled:
        df = df.sample(MAX_ROWS, random_state=RANDOM_STATE)
    y_raw = df[target]
    labelled = y_raw.notna()
    if labelled.sum() < 3:
        raise TargetAnalysisError(f"'{target}' has fewer than 3 values.")
    df = df[labelled]
    y_raw = df[target]

    task = infer_task(y_raw)
    is_class = task == CLASSIFICATION
    if not is_class:
        y = _numeric(y_raw)
        if y.isna().any():  # text that training would treat as labels
            task, is_class = CLASSIFICATION, True
    y = y_raw.astype(str) if is_class else _numeric(y_raw)

    X = df.drop(columns=[target])
    roles = detect_column_roles(X)

    features = []
    for col in [c for c in roles.used if c not in roles.text]:
        kind = "numeric" if col in roles.numeric else "date" if col in roles.dates else "categorical"
        x = X[col]
        entry: dict = {"column": col, "kind": kind, "missing_pct": round(float(x.isna().mean() * 100), 2)}
        if kind in ("numeric", "date"):
            xn = _numeric(x) if kind == "numeric" else _parse_dates(x).astype("int64").where(_parse_dates(x).notna())
            xn = xn.astype(float)
            if is_class:
                entry["measure"] = "correlation ratio"
                entry["strength"] = correlation_ratio(y, xn)
            else:
                pair = pd.DataFrame({"x": xn, "y": y}).dropna()
                pearson = pair["x"].corr(pair["y"]) if len(pair) > 2 else None
                spearman = pair["x"].corr(pair["y"], method="spearman") if len(pair) > 2 else None
                entry.update({"measure": "spearman", "pearson": pearson, "spearman": spearman,
                              "strength": None if spearman is None or np.isnan(spearman) else abs(spearman)})
        else:
            xc = x.astype(str).where(x.notna())
            if is_class:
                entry["measure"] = "cramers_v"
                entry["strength"] = cramers_v(xc, y)
            else:
                entry["measure"] = "correlation ratio"
                entry["strength"] = correlation_ratio(xc, y)
        features.append(entry)

    _mutual_information(X, y, roles, features, is_class)
    features.sort(key=lambda f: -(f.get("strength") or 0))
    for f in features[:CHARTED_FEATURES]:
        f["chart"] = _chart(X[f["column"]], y, f["kind"], is_class)
    warnings = [
        f"'{f['column']}' predicts '{target}' almost perfectly (strength {f['strength']:.2f}). "
        "Check that it isn't the target in disguise or only known after the fact."
        for f in features if (f.get("strength") or 0) >= LEAK_THRESHOLD
    ]

    return clean_json({
        "target": target,
        "task": task,
        "rows_used": int(len(df)),
        "sampled": sampled,
        "missing_target": int((~labelled).sum()),
        "target_summary": _target_summary(y, is_class),
        "features": features,
        "left_out": roles.dropped,
        # Free text has no single strength score; training turns it into word features.
        "text_columns": list(roles.text),
        "warnings": warnings,
    })


def _dates_as_numbers(series: pd.Series) -> pd.Series:
    d = _parse_dates(series)
    return pd.Series(np.where(d.notna(), d.astype("int64"), np.nan), index=series.index, dtype=float)


def _mutual_information(X, y, roles, features, is_class) -> None:
    from sklearn.feature_selection import mutual_info_classif, mutual_info_regression

    cols, matrix, discrete = [], [], []
    for f in features:
        col = f["column"]
        if f["kind"] == "categorical":
            codes = X[col].astype(str).where(X[col].notna()).astype("category").cat.codes.astype(float)
            matrix.append(codes.replace(-1, np.nan))
            discrete.append(True)
        else:
            s = _numeric(X[col]) if f["kind"] == "numeric" else _dates_as_numbers(X[col])
            matrix.append(s)
            discrete.append(False)
        cols.append(col)
    if not cols:
        return
    M = pd.concat(matrix, axis=1)
    M = M.fillna(M.median()).fillna(0).to_numpy()
    target = pd.Series(y).astype("category").cat.codes.to_numpy() if is_class else pd.Series(y).to_numpy()
    try:
        fn = mutual_info_classif if is_class else mutual_info_regression
        mi = fn(M, target, discrete_features=np.array(discrete), random_state=RANDOM_STATE)
    except Exception:
        return
    for f, v in zip(features, mi):
        f["mutual_information"] = float(v)


def _target_summary(y: pd.Series, is_class: bool) -> dict:
    if is_class:
        counts = y.value_counts()
        return {
            "classes": [{"label": str(k), "count": int(v), "pct": round(v / len(y) * 100, 2)} for k, v in counts.head(30).items()],
            "n_classes": int(len(counts)),
            "imbalance_ratio": float(counts.iloc[0] / counts.iloc[-1]) if len(counts) > 1 else None,
        }
    hist, edges = np.histogram(y.dropna(), bins=min(30, max(5, int(np.sqrt(len(y))))))
    return {
        "histogram": {"bins": edges.tolist(), "counts": hist.tolist()},
        **(_box(y) or {}),
        "skewness": float(y.skew()) if y.nunique() > 1 else None,
    }


def _chart(x: pd.Series, y: pd.Series, kind: str, is_class: bool) -> dict | None:
    if kind == "categorical":
        xc = x.astype(str).where(x.notna(), "(missing)")
        top = xc.value_counts().head(10).index
        xc = xc.where(xc.isin(top), "Other")
        if is_class:
            classes = y.value_counts().head(8).index.tolist()
            shares = pd.crosstab(xc, y, normalize="index")
            counts = xc.value_counts()
            return {
                "type": "class_shares", "classes": [str(c) for c in classes],
                "groups": [
                    {"label": str(g), "count": int(counts[g]),
                     "shares": [float(shares.loc[g, c]) if c in shares.columns else 0.0 for c in classes]}
                    for g in counts.index
                ],
            }
        grouped = pd.DataFrame({"x": xc, "y": y}).groupby("x")["y"].agg(["mean", "count"]).sort_values("mean")
        return {"type": "group_means", "groups": [
            {"label": str(k), "mean": float(r["mean"]), "count": int(r["count"])} for k, r in grouped.iterrows()
        ], "overall_mean": float(y.mean())}

    xn = _numeric(x) if kind == "numeric" else _parse_dates(x)
    if is_class:
        classes = y.value_counts().head(8).index.tolist()
        if kind == "date":
            xn = xn.astype("int64").where(xn.notna()).astype(float)
        boxes = [{"label": str(c), **(_box(xn[y == c]) or {})} for c in classes]
        return {"type": "class_boxes", "classes": [b for b in boxes if "median" in b],
                "is_date": kind == "date"}
    pair = pd.DataFrame({"x": xn, "y": y}).dropna()
    if pair.empty:
        return None
    if kind == "date":
        pair["x"] = pair["x"].astype("int64").astype(float)
    n_bins = int(min(10, pair["x"].nunique()))
    if n_bins < 2:
        return None
    pair["bin"] = pd.qcut(pair["x"], q=n_bins, duplicates="drop")
    grouped = pair.groupby("bin", observed=True).agg(x=("x", "median"), mean=("y", "mean"), count=("y", "size"))
    return {"type": "binned_means", "is_date": kind == "date", "bins": [
        {"x": float(r["x"]), "mean": float(r["mean"]), "count": int(r["count"])} for _, r in grouped.iterrows()
    ], "overall_mean": float(y.mean())}
