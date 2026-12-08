"""Unsupervised views of a dataset: segments and unusual rows (isolation forest).

Segments can be found five ways (``METHODS``):

* ``kmeans`` (default): round groups of similar size; the count is picked by silhouette.
* ``gmm``: a Gaussian mixture; groups may be elongated or of different spread, every row gets
  a membership probability; the count is picked by BIC (lowest).
* ``hierarchical``: Ward agglomerative clustering (fitted on at most ``HIER_ROWS`` rows, the
  others joined to the nearest group centre); the count is picked by silhouette.
* ``density``: HDBSCAN; finds the count itself and leaves rows that belong to no dense
  group as noise (segment 0). Rows outside the fitted sample are given the majority label
  of their 5 nearest fitted rows.
* ``dbscan``: classic DBSCAN. ``min_samples`` = the smallest segment size (1% / 5 rows);
  ``eps`` is read off the knee of the sorted distances to the ``min_samples``-th neighbour
  (the usual k-distance plot), so nothing has to be typed in. Rows farther than ``eps``
  from every core row are noise (segment 0). New rows follow DBSCAN's own rule: the
  segment of the nearest core row within ``eps``, otherwise noise.

Both work on the same feature space: the columns training would use as
numbers or categories (identifiers, constant, empty, free-text, date and
many-valued columns are left out, with the reason). Categories are one-hot.
For segments, numbers are median-imputed, clipped to their 0.5–99.5
percentile range and Yeo-Johnson transformed to a standardised, roughly
symmetric shape, so one skewed column or a few extreme values can't dominate
distances. (Ranking onto a normal shape was tried and split count columns
at their tied zeros.) For unusual rows they are only centred on the median
and divided by the IQR, so extremes stay extreme.

``fit_segments`` / ``fit_anomalies`` also return a ``SegmentModel`` / ``AnomalyModel`` that
scores new rows like the fitted ones (same column preparation, transform, segment numbers and
cut-off; exactly for every method but ``density``, whose new rows take the majority segment of
their 5 nearest fitted rows); app/api/v1/analysis_models.py saves them for scoring new files.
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
METHODS = ("kmeans", "gmm", "hierarchical", "density", "dbscan")
DENSITY_METHODS = ("density", "dbscan")
HIER_ROWS = 5_000
NEIGHBOURS = 5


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


def _frame(df: pd.DataFrame, numeric: list[str], categorical: list[str]) -> pd.DataFrame:
    """The columns used, numbers as floats and categories as text (fit and scoring alike)."""
    missing = [c for c in numeric + categorical if c not in df.columns]
    if missing:
        raise SegmentError("Missing columns: " + ", ".join(map(str, missing)))
    X = df[numeric + categorical].copy()
    for c in numeric:
        X[c] = pd.to_numeric(X[c], errors="coerce").replace([np.inf, -np.inf], np.nan).astype(float)
    for c in categorical:
        X[c] = X[c].astype(object).map(_as_text)
    return X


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
    X = _frame(df, numeric, categorical)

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


class SegmentModel:
    """A fitted segmentation that numbers new rows like the fitted ones (0 = noise, density only)."""

    def __init__(self, transformer, numeric, categorical, method, assigner, rename, k, columns_left_out):
        self.transformer, self.numeric, self.categorical = transformer, numeric, categorical
        self.method, self.assigner, self.rename, self.k = method, assigner, rename, k
        self.left_out = columns_left_out

    @property
    def columns(self) -> list[str]:
        return self.numeric + self.categorical

    def _raw(self, Z: np.ndarray) -> np.ndarray:
        if self.method == "hierarchical":
            d = ((Z[:, None, :] - self.assigner[None, :, :]) ** 2).sum(-1)
            return d.argmin(1)
        return np.asarray(self.assigner.predict(Z))

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        Z = self.transformer.transform(_frame(df, self.numeric, self.categorical))
        raw = self._raw(Z)
        return np.array([self.rename.get(int(r), 0) for r in raw], dtype=int)

    def membership(self, df: pd.DataFrame) -> np.ndarray | None:
        """Gaussian mixture only: the probability of the row's own segment."""
        if self.method != "gmm":
            return None
        Z = self.transformer.transform(_frame(df, self.numeric, self.categorical))
        return self.assigner.predict_proba(Z).max(1)


class CoreAssigner:
    """DBSCAN's rule for new rows: the label of the nearest core row if it is within ``eps``, else -1."""

    def __init__(self, cores: np.ndarray, labels: np.ndarray, eps: float):
        from sklearn.neighbors import NearestNeighbors

        self.labels, self.eps = labels, float(eps)
        self.nn = NearestNeighbors(n_neighbors=1).fit(cores)

    def predict(self, Z: np.ndarray) -> np.ndarray:
        dist, idx = self.nn.kneighbors(Z)
        return np.where(dist[:, 0] <= self.eps, self.labels[idx[:, 0]], -1)


def knee_eps(Z: np.ndarray, min_samples: int) -> float:
    """``eps`` at the knee of the sorted k-distance curve (farthest point from the chord)."""
    from sklearn.neighbors import NearestNeighbors

    k = min(min_samples, len(Z) - 1)
    d = np.sort(NearestNeighbors(n_neighbors=k + 1).fit(Z).kneighbors(Z)[0][:, k])
    x = np.linspace(0.0, 1.0, len(d))
    span = d[-1] - d[0]
    if span <= 0:
        return float(d[0]) or 1e-6
    y = (d - d[0]) / span
    return float(d[int(np.argmax(x - y))]) or 1e-6


class AnomalyModel:
    """A fitted isolation forest with its cut-off: scores new rows like the fitted ones."""

    def __init__(self, transformer, numeric, categorical, forest, threshold, rule):
        self.transformer, self.numeric, self.categorical = transformer, numeric, categorical
        self.forest, self.threshold, self.rule = forest, threshold, rule

    @property
    def columns(self) -> list[str]:
        return self.numeric + self.categorical

    def score(self, df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        Z = self.transformer.transform(_frame(df, self.numeric, self.categorical))
        scores = -self.forest.score_samples(Z)
        return scores, scores > self.threshold


def _fit_rows(n: int) -> np.ndarray:
    idx = np.arange(n)
    if n > MAX_FIT_ROWS:
        idx = np.sort(np.random.default_rng(RANDOM_STATE).choice(n, MAX_FIT_ROWS, replace=False))
    return idx


def _check(df: pd.DataFrame):
    if len(df) < 20:
        raise SegmentError(f"Need at least 20 rows; the dataset has {len(df)}.")


# ── Segments ────────────────────────────────────────────────────────────


def find_segments(df: pd.DataFrame, k: int | None = None, method: str = "kmeans") -> tuple[dict, np.ndarray]:
    """Group similar rows; returns the report and the segment number (1 = largest, 0 = noise) of every row."""
    report, labels, _ = fit_segments(df, k, method)
    return report, labels


def _choose(candidates: list[dict], n_fit: int, key: str = "silhouette", lower_is_better: bool = False) -> dict:
    """Skip splits with a group under 1% of rows (and under 5 rows), then the best ``key``;
    for silhouette, the fewest groups within 0.02 of the best."""
    min_size = max(MIN_SEGMENT_ROWS, int(np.ceil(MIN_SEGMENT_SHARE * n_fit)))
    scored = [c for c in candidates if c.get(key) is not None and c["smallest"] >= min_size]
    if not scored:
        scored = [c for c in candidates if c.get(key) is not None]
    if not scored:
        raise SegmentError("The rows are too alike to split into groups.")
    if lower_is_better:
        return min(scored, key=lambda c: c[key])
    top = max(c[key] for c in scored)
    return min((c for c in scored if c[key] >= top - SILHOUETTE_TIE), key=lambda c: c["k"])


def fit_segments(df: pd.DataFrame, k: int | None = None, method: str = "kmeans") -> tuple[dict, np.ndarray, SegmentModel]:
    """Group similar rows with ``method`` (see ``METHODS``). ``k`` None picks the count
    (silhouette, or BIC for ``gmm``; ``density`` always finds its own)."""
    from sklearn.cluster import DBSCAN, HDBSCAN, AgglomerativeClustering, KMeans
    from sklearn.decomposition import PCA
    from sklearn.metrics import silhouette_score
    from sklearn.mixture import GaussianMixture
    from sklearn.neighbors import KNeighborsClassifier

    if method not in METHODS:
        raise SegmentError(f"Unknown method '{method}'. Use one of: {', '.join(METHODS)}.")
    if method in DENSITY_METHODS and k is not None:
        raise SegmentError("Density-based segments find the number of groups themselves; leave k empty.")
    _check(df)
    X, transformer, numeric, categorical, left_out = _space(df)
    fit_idx = _fit_rows(len(X))
    Z_fit = transformer.fit_transform(X.iloc[fit_idx])
    rng = np.random.default_rng(RANDOM_STATE)
    sil_idx = rng.choice(len(Z_fit), min(SILHOUETTE_ROWS, len(Z_fit)), replace=False)

    def silhouette(labels_fit: np.ndarray) -> float | None:
        lab = labels_fit[sil_idx]
        keep = lab >= 0
        if len(set(lab[keep])) < 2:
            return None
        return float(silhouette_score(Z_fit[sil_idx][keep], lab[keep]))

    max_k = min(MAX_K, len(Z_fit) - 1)
    candidates: list[dict] = []
    fitted: dict = {}
    sub = None  # rows the hierarchical / density fit used (indices into Z_fit)

    if method == "kmeans":
        def fit_k(kk):
            km = KMeans(n_clusters=kk, n_init=10, random_state=RANDOM_STATE).fit(Z_fit)
            return km, km.labels_, {"inertia": float(km.inertia_)}
    elif method == "gmm":
        def fit_k(kk):
            gm = GaussianMixture(n_components=kk, covariance_type="full", reg_covar=1e-3, n_init=3,
                                 random_state=RANDOM_STATE).fit(Z_fit)
            return gm, gm.predict(Z_fit), {"bic": float(gm.bic(Z_fit))}
    elif method == "hierarchical":
        sub = np.sort(rng.choice(len(Z_fit), min(HIER_ROWS, len(Z_fit)), replace=False))

        def fit_k(kk):
            lab_sub = AgglomerativeClustering(n_clusters=kk, linkage="ward").fit_predict(Z_fit[sub])
            centres = np.vstack([Z_fit[sub][lab_sub == j].mean(0) for j in range(kk)])
            lab = ((Z_fit[:, None, :] - centres[None, :, :]) ** 2).sum(-1).argmin(1)
            return centres, lab, {}

    if method not in DENSITY_METHODS:
        for kk in range(2, max_k + 1):
            est, lab, extra = fit_k(kk)
            candidates.append({"k": kk, "silhouette": silhouette(lab),
                               "smallest": int(np.bincount(lab, minlength=kk).min()), **extra})
            fitted[kk] = (est, lab)
        if k is not None:
            k = int(k)
            if k not in fitted:
                fitted[k] = fit_k(k)[:2]
            chosen = k
        else:
            chosen = _choose(candidates, len(Z_fit), *(("bic", True) if method == "gmm" else ("silhouette", False)))["k"]
        assigner, fit_labels_raw = fitted[chosen]
        n_groups = chosen
    else:
        sub = np.sort(rng.choice(len(Z_fit), min(HIER_ROWS, len(Z_fit)), replace=False))
        min_size = max(MIN_SEGMENT_ROWS, int(np.ceil(MIN_SEGMENT_SHARE * len(sub))))
        density_params: dict = {}
        if method == "dbscan":
            eps = knee_eps(Z_fit[sub], min_size)
            db = DBSCAN(eps=eps, min_samples=min_size).fit(Z_fit[sub])
            lab_sub = db.labels_
            density_params = {"eps": round(eps, 4), "min_samples": min_size}
        else:
            lab_sub = HDBSCAN(min_cluster_size=min_size, copy=True).fit_predict(Z_fit[sub])
        found = sorted(set(lab_sub) - {-1}, key=lambda j: -(lab_sub == j).sum())
        if not found:
            raise SegmentError("No dense groups found: the rows spread out evenly. Try k-means instead.")
        kept = found[:MAX_K]  # one colour per segment: smaller groups join the noise
        lab_sub = np.where(np.isin(lab_sub, kept), lab_sub, -1)
        remap = {old: new for new, old in enumerate(kept)}
        lab_sub = np.array([remap.get(int(v), -1) for v in lab_sub])
        if method == "dbscan":
            core = np.zeros(len(sub), dtype=bool)
            core[db.core_sample_indices_] = True
            core &= lab_sub >= 0
            assigner = CoreAssigner(Z_fit[sub][core], lab_sub[core], eps)
        else:
            assigner = KNeighborsClassifier(n_neighbors=min(NEIGHBOURS, len(sub))).fit(Z_fit[sub], lab_sub)
        fit_labels_raw = assigner.predict(Z_fit)
        fit_labels_raw[sub] = lab_sub
        n_groups = len(kept)
        candidates.append({"k": n_groups, "silhouette": silhouette(fit_labels_raw),
                           "smallest": int(min((lab_sub == j).sum() for j in range(n_groups))),
                           "found": len(found), **density_params})
        chosen = n_groups

    # Number the groups 1..k by size over all rows (largest first); noise stays 0.
    model = SegmentModel(transformer, numeric, categorical, method, assigner, {}, n_groups, left_out)
    raw_all = model._raw(transformer.transform(X))
    if method in DENSITY_METHODS:
        raw_all[fit_idx] = fit_labels_raw
    sizes = np.array([(raw_all == j).sum() for j in range(n_groups)])
    order = np.argsort(-sizes, kind="stable")
    model.rename = {int(old): int(new) for new, old in enumerate(order, start=1)}
    labels = np.array([model.rename.get(int(r), 0) for r in raw_all], dtype=int)
    fit_labels = labels[fit_idx]
    sil_chosen = silhouette(np.where(fit_labels > 0, fit_labels, -1))

    segments = [_describe_segment(X, labels == s, s, numeric, categorical) for s in range(1, n_groups + 1)]

    pca = PCA(n_components=2, random_state=RANDOM_STATE)
    P = pca.fit_transform(Z_fit) if Z_fit.shape[1] >= 2 else np.column_stack([Z_fit[:, 0], np.zeros(len(Z_fit))])
    pts = rng.choice(len(Z_fit), min(SCATTER_POINTS, len(Z_fit)), replace=False)
    scatter = [{"x": float(P[i, 0]), "y": float(P[i, 1]), "segment": int(fit_labels[i])} for i in pts]

    sil = sil_chosen if sil_chosen is not None else 0.0
    structure = "clear" if sil >= CLEAR_SILHOUETTE else "weak" if sil >= WEAK_SILHOUETTE else "none"
    noise = int((labels == 0).sum())
    report = {
        "method": method,
        "k": chosen,
        "picked": ("density" if method in DENSITY_METHODS else "requested" if k is not None
                   else "bic" if method == "gmm" else "silhouette"),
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
        "noise": {"rows": noise, "pct": round(noise / len(labels) * 100, 2)} if method in DENSITY_METHODS else None,
        "membership": (float(np.mean(model.membership(df))) if method == "gmm" else None),
        "scatter": scatter,
        "explained_variance": [float(v) for v in getattr(pca, "explained_variance_ratio_", [])[:2]],
        "columns_used": numeric + categorical,
        "left_out": left_out,
        "rows_total": int(len(df)),
        "rows_fitted": int(len(fit_idx) if sub is None else len(sub)),
        "sampled": bool((len(fit_idx) if sub is None else len(sub)) < len(df)),
    }
    if method in DENSITY_METHODS and candidates[0]["found"] > n_groups:
        report["message"] = ((report["message"] or "") + f" {candidates[0]['found']} dense groups were found; "
                             f"the {n_groups} largest are shown, the rest counted as noise.").strip()
    return clean_json(report), labels, model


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
    report, scores, flagged, _ = fit_anomalies(df, share)
    return report, scores, flagged


def fit_anomalies(df: pd.DataFrame, share: float | None = None) -> tuple[dict, np.ndarray, np.ndarray, AnomalyModel]:
    """Score how unusual each row is (isolation forest; higher = more unusual).

    ``share`` (0.001..0.2) flags that fraction of rows; None lets the forest's
    own cut-off decide. Returns the report, every row's score, its flag and the model.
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
    model = AnomalyModel(transformer, numeric, categorical, forest, threshold, rule)
    return clean_json(report), scores, flagged, model
