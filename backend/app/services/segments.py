"""Unsupervised views of a dataset: segments (k-means) and unusual rows (isolation forest).

Both work on the same feature space: the columns training would use as
numbers or categories (identifiers, constant, empty, free-text, date and
many-valued columns are left out, with the reason). Categories are one-hot.
For segments, numbers are median-imputed, clipped to their 0.5–99.5
percentile range and Yeo-Johnson transformed to a standardised, roughly
symmetric shape, so one skewed column or a few extreme values can't dominate
distances. (Ranking onto a normal shape was tried and split count columns
at their tied zeros.) For unusual rows they are only centred on the median
and divided by the IQR, so extremes stay extreme.

These are analyses of the uploaded file, not saved models: there is no
scoring of new files.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, TransformerMixin

from app.services.features import detect_column_roles
from app.services.inference import _as_text
from app.services.profiling import clean_json

RANDOM_STATE = 42
MAX_FIT_ROWS = 50_000
SILHOUETTE_ROWS = 5_000
SCATTER_POINTS = 2_000
MAX_K = 8  # one categorical hue per segment; the palette has eight
CLEAR_SILHOUETTE = 0.5  # Kaufman & Rousseeuw: >= 0.5 reasonable structure
WEAK_SILHOUETTE = 0.25  # 0.25..0.5 weak, below 0.25 none (random noise gives ~0.35)
ONE_HOT_MAX = 20
MIN_SEGMENT_SHARE = 0.01
MIN_SEGMENT_ROWS = 5
SILHOUETTE_TIE = 0.02
TOP_ANOMALIES = 50
SHOWN_VALUES = 12


class SegmentError(ValueError):
    pass


class _Clip(BaseEstimator, TransformerMixin):
    """Clip each column to its training 0.5–99.5 percentile range."""

    def fit(self, X, y=None):
        X = np.asarray(X, dtype=float)
        self.low_, self.high_ = np.nanpercentile(X, 0.5, axis=0), np.nanpercentile(X, 99.5, axis=0)
        return self

    def transform(self, X):
        return np.clip(np.asarray(X, dtype=float), self.low_, self.high_)


def _space(df: pd.DataFrame, numbers: str = "shape"):
    """``numbers``: "shape" (segments: clip + Yeo-Johnson, no column dominates) or
    "robust" (anomalies: median/IQR scaling, extremes stay extreme)."""
    roles = detect_column_roles(df)
    left_out = dict(roles.dropped)
    for c in roles.text:
        left_out[c] = "free text"
    for c in roles.dates:
        left_out[c] = "date"
    for c in roles.high_cardinality:
        left_out[c] = "too many categories"
    numeric, categorical = list(roles.numeric), list(roles.categorical)
    if not numeric and not categorical:
        raise SegmentError("No numeric or category columns to work with: "
                           + ", ".join(f"{c} ({r})" for c, r in left_out.items()))
    X = df[numeric + categorical].copy()
    for c in numeric:
        X[c] = pd.to_numeric(X[c], errors="coerce").replace([np.inf, -np.inf], np.nan).astype(float)
    for c in categorical:
        X[c] = X[c].astype(object).map(_as_text)

    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder, PowerTransformer, RobustScaler

    parts = []
    if numeric:
        steps = [("impute", SimpleImputer(strategy="median"))]
        if numbers == "shape":
            steps += [("clip", _Clip()), ("shape", PowerTransformer(method="yeo-johnson", standardize=True))]
        else:
            steps += [("scale", RobustScaler())]
        parts.append(("numeric", Pipeline(steps), numeric))
    if categorical:
        parts.append(("categorical", Pipeline([
            ("impute", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False, max_categories=ONE_HOT_MAX)),
        ]), categorical))
    return X, ColumnTransformer(parts, sparse_threshold=0.0), numeric, categorical, left_out


def _fit_rows(n: int) -> np.ndarray:
    idx = np.arange(n)
    if n > MAX_FIT_ROWS:
        idx = np.sort(np.random.default_rng(RANDOM_STATE).choice(n, MAX_FIT_ROWS, replace=False))
    return idx


def _check(df: pd.DataFrame):
    if len(df) < 20:
        raise SegmentError(f"Need at least 20 rows; the dataset has {len(df)}.")


# ── Segments ────────────────────────────────────────────────────────────


def find_segments(df: pd.DataFrame, k: int | None = None) -> tuple[dict, np.ndarray]:
    """Group similar rows. ``k`` None picks the count with the best silhouette (2..10).

    Returns the report and the segment number (1 = largest) of every row.
    """
    from sklearn.cluster import KMeans
    from sklearn.decomposition import PCA
    from sklearn.metrics import silhouette_score

    _check(df)
    X, transformer, numeric, categorical, left_out = _space(df)
    fit_idx = _fit_rows(len(X))
    Z_fit = transformer.fit_transform(X.iloc[fit_idx])
    rng = np.random.default_rng(RANDOM_STATE)
    sil_idx = rng.choice(len(Z_fit), min(SILHOUETTE_ROWS, len(Z_fit)), replace=False)

    max_k = min(MAX_K, len(Z_fit) - 1)
    candidates = []
    fitted = {}
    for kk in range(2, max_k + 1):
        km = KMeans(n_clusters=kk, n_init=10, random_state=RANDOM_STATE).fit(Z_fit)
        labels = km.labels_[sil_idx]
        sil = float(silhouette_score(Z_fit[sil_idx], labels)) if len(set(labels)) > 1 else None
        smallest = int(np.bincount(km.labels_, minlength=kk).min())
        candidates.append({"k": kk, "silhouette": sil, "inertia": float(km.inertia_), "smallest": smallest})
        fitted[kk] = km
    # A "group" of a handful of outliers is not a segment: when picking, skip
    # splits whose smallest group is under 1% of rows (and under 5 rows), and
    # take the fewest groups whose silhouette is within 0.02 of the best.
    min_size = max(MIN_SEGMENT_ROWS, int(np.ceil(MIN_SEGMENT_SHARE * len(Z_fit))))
    scored = [c for c in candidates if c["silhouette"] is not None and c["smallest"] >= min_size]
    if not scored:
        scored = [c for c in candidates if c["silhouette"] is not None]
    if not scored:
        raise SegmentError("The rows are too alike to split into groups.")
    top = max(c["silhouette"] for c in scored)
    best = min((c for c in scored if c["silhouette"] >= top - SILHOUETTE_TIE), key=lambda c: c["k"])
    if k is not None:
        k = int(k)
        if k not in fitted:
            km = KMeans(n_clusters=k, n_init=10, random_state=RANDOM_STATE).fit(Z_fit)
            fitted[k] = km
        chosen = k
    else:
        chosen = best["k"]
    km = fitted[chosen]

    raw = km.predict(transformer.transform(X))
    sizes = np.bincount(raw, minlength=chosen)
    order = np.argsort(-sizes, kind="stable")  # segment 1 is the largest
    rename = np.empty(chosen, dtype=int)
    rename[order] = np.arange(1, chosen + 1)
    labels = rename[raw]
    sil_chosen = next((c["silhouette"] for c in candidates if c["k"] == chosen), None)
    if sil_chosen is None:
        lab = rename[km.labels_][sil_idx]
        sil_chosen = float(silhouette_score(Z_fit[sil_idx], lab)) if len(set(lab)) > 1 else None

    segments = [_describe_segment(X, labels == s, s, numeric, categorical) for s in range(1, chosen + 1)]

    pca = PCA(n_components=2, random_state=RANDOM_STATE)
    P = pca.fit_transform(Z_fit) if Z_fit.shape[1] >= 2 else np.column_stack([Z_fit[:, 0], np.zeros(len(Z_fit))])
    pts = rng.choice(len(Z_fit), min(SCATTER_POINTS, len(Z_fit)), replace=False)
    fit_labels = labels[fit_idx]
    scatter = [{"x": float(P[i, 0]), "y": float(P[i, 1]), "segment": int(fit_labels[i])} for i in pts]

    sil = sil_chosen if sil_chosen is not None else 0.0
    structure = "clear" if sil >= CLEAR_SILHOUETTE else "weak" if sil >= WEAK_SILHOUETTE else "none"
    report = {
        "k": chosen,
        "picked": "silhouette" if k is None else "requested",
        "silhouette": sil_chosen,
        "structure": structure,
        "clear": structure == "clear",
        "message": {
            "clear": None,
            "weak": "Weak structure: the groups overlap a lot (silhouette "
                    f"{WEAK_SILHOUETTE}–{CLEAR_SILHOUETTE}). Read them as a convenient split, not natural types.",
            "none": "No real groups: rows overlap more than they separate (silhouette below "
                    f"{WEAK_SILHOUETTE}). These segments are an arbitrary split.",
        }[structure],
        "candidates": candidates,
        "segments": segments,
        "scatter": scatter,
        "explained_variance": [float(v) for v in getattr(pca, "explained_variance_ratio_", [])[:2]],
        "columns_used": numeric + categorical,
        "left_out": left_out,
        "rows_total": int(len(df)),
        "rows_fitted": int(len(fit_idx)),
        "sampled": bool(len(fit_idx) < len(df)),
    }
    return clean_json(report), labels


def _describe_segment(X: pd.DataFrame, mask: np.ndarray, number: int, numeric: list[str], categorical: list[str]) -> dict:
    """Size and the traits that set this segment apart from all rows, most distinctive first."""
    part = X[mask]
    traits = []
    for c in numeric:
        overall, inside = X[c], part[c]
        std = overall.std()
        if inside.notna().sum() == 0 or not std or not np.isfinite(std):
            continue
        z = (inside.mean() - overall.mean()) / std
        traits.append({"column": c, "kind": "numeric", "segment_mean": inside.mean(), "segment_median": inside.median(),
                       "overall_mean": overall.mean(), "difference": z, "score": abs(z)})
    for c in categorical:
        inside = part[c].dropna()
        if inside.empty:
            continue
        shares_in = inside.value_counts(normalize=True)
        shares_all = X[c].dropna().value_counts(normalize=True)
        # The value whose share differs most from its share overall.
        diffs = (shares_in.reindex(shares_all.index, fill_value=0) - shares_all)
        value = diffs.abs().idxmax()
        p = shares_all[value]
        score = abs(diffs[value]) / np.sqrt(p * (1 - p)) if 0 < p < 1 else 0.0
        traits.append({"column": c, "kind": "categorical", "value": str(value)[:100],
                       "segment_share": float(shares_in.get(value, 0.0)), "overall_share": float(p),
                       "difference": float(diffs[value]), "score": float(score)})
    traits.sort(key=lambda t: -t["score"])
    return {"segment": number, "rows": int(mask.sum()), "pct": round(float(mask.mean() * 100), 2),
            "traits": traits[:8]}


# ── Unusual rows ────────────────────────────────────────────────────────


def find_anomalies(df: pd.DataFrame, share: float | None = None) -> tuple[dict, np.ndarray, np.ndarray]:
    """Score how unusual each row is (isolation forest; higher = more unusual).

    ``share`` (0.001..0.2) flags that fraction of rows; None lets the forest's
    own cut-off decide. Returns the report, every row's score and its flag.
    """
    from sklearn.ensemble import IsolationForest

    _check(df)
    X, transformer, numeric, categorical, left_out = _space(df, numbers="robust")
    fit_idx = _fit_rows(len(X))
    Z_fit = transformer.fit_transform(X.iloc[fit_idx])
    forest = IsolationForest(n_estimators=200, contamination=share if share else "auto",
                             random_state=RANDOM_STATE, n_jobs=1).fit(Z_fit)
    scores = -forest.score_samples(transformer.transform(X))
    if share:
        threshold, rule = float(-forest.offset_), f"the {share:.1%} most unusual rows"
    else:
        # The forest's own 0.5 cut-off flags far too many rows on grouped data;
        # flag only scores that are outliers among the scores themselves.
        q1, q3 = np.quantile(scores, [0.25, 0.75])
        threshold = float(max(-forest.offset_, q3 + 1.5 * (q3 - q1)))
        rule = "scores far above the rest (upper quartile + 1.5 × IQR of the scores)"
    flagged = scores > threshold

    counts, edges = np.histogram(scores, bins=30)
    hist = [{"start": float(edges[i]), "end": float(edges[i + 1]), "count": int(counts[i])} for i in range(len(counts))]

    q05, q50, q95 = (X[numeric].quantile(q) if numeric else pd.Series(dtype=float) for q in (0.05, 0.5, 0.95))
    iqr = (X[numeric].quantile(0.75) - X[numeric].quantile(0.25)) if numeric else pd.Series(dtype=float)
    shares = {c: X[c].value_counts(normalize=True, dropna=True) for c in categorical}
    missing_rate = X.isna().mean()

    top = np.argsort(-scores, kind="stable")[:TOP_ANOMALIES]
    rows = []
    for i in top:
        if not flagged[i]:
            break
        record = X.iloc[i]
        reasons = []
        for c in numeric:
            v = record[c]
            if pd.isna(v):
                continue
            spread = iqr[c] / 1.349 if iqr[c] else X[c].std()
            if not spread or not np.isfinite(spread):
                continue
            z = (v - q50[c]) / spread
            if abs(z) >= 3:
                reasons.append({"column": c, "kind": "extreme", "value": v, "typical_low": q05[c],
                                "typical_high": q95[c], "score": abs(z)})
        for c in categorical:
            v = record[c]
            if v is not None and not (isinstance(v, float) and np.isnan(v)):
                s = float(shares[c].get(v, 0.0))
                if s < 0.01:
                    reasons.append({"column": c, "kind": "rare", "value": str(v)[:100], "share": s,
                                    "score": 3 + (0.01 - s) * 100})
        for c in numeric + categorical:
            if pd.isna(record[c]) and missing_rate[c] < 0.05:
                reasons.append({"column": c, "kind": "missing", "value": None, "missing_rate": float(missing_rate[c]),
                                "score": 3.0})
        reasons.sort(key=lambda r: -r["score"])
        if not reasons:  # no single value stands out: the combination does
            reasons = [{"column": None, "kind": "combination", "value": None, "score": 0.0}]
        values = {c: (str(df.iloc[i][c])[:100] if not pd.isna(df.iloc[i][c]) else None)
                  for c in list(df.columns)[:SHOWN_VALUES]}
        rows.append({"row": int(i) + 1, "score": float(scores[i]), "reasons": reasons[:4], "values": values})

    report = {
        "method": "isolation forest",
        "share_requested": share,
        "rule": rule,
        "threshold": threshold,
        "flagged": int(flagged.sum()),
        "flagged_pct": round(float(flagged.mean() * 100), 2),
        "histogram": hist,
        "top": rows,
        "shown_columns": list(map(str, df.columns[:SHOWN_VALUES])),
        "columns_used": numeric + categorical,
        "left_out": left_out,
        "rows_total": int(len(df)),
        "rows_fitted": int(len(fit_idx)),
        "sampled": bool(len(fit_idx) < len(df)),
    }
    return clean_json(report), scores, flagged
