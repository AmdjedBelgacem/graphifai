"""Column roles, task detection and the date transformer used in training.

Kept in its own module so pickled pipelines can always import ``DateFeatures``.
"""
from __future__ import annotations

import re
import warnings
from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, RegressorMixin, TransformerMixin

CLASSIFICATION = "classification"
REGRESSION = "regression"

MAX_ONE_HOT = 50  # categories above this are target-encoded instead of one-hot
_ID_NAME = re.compile(r"(^|[_\s.-])(id|uuid|guid|key|index)$|^(id|uuid|guid)([_\s.-]|$)|^unnamed: ?\d+$", re.I)


# ── Task detection ──────────────────────────────────────────────────────


def infer_task(y: pd.Series) -> str:
    """Classification for labels, regression for measured quantities.

    * text, category and True/False targets are classes;
    * numbers with a fractional part are a quantity;
    * whole numbers are classes only when there are few distinct values, both
      in absolute terms and relative to the number of rows (2 is always
      classes; ``price`` with 15 distinct whole values over 10k rows is not).
    """
    s = y.dropna()
    if s.empty:
        return REGRESSION
    if s.dtype == bool or s.dtype.name in ("object", "category", "string"):
        numeric = pd.to_numeric(s, errors="coerce")
        if numeric.notna().all() and s.dtype.name != "category":
            s = numeric
        else:
            return CLASSIFICATION
    values = s.astype(float)
    n_unique = values.nunique()
    if n_unique <= 2:
        return CLASSIFICATION
    if not np.allclose(values, np.round(values)):
        return REGRESSION
    return CLASSIFICATION if n_unique <= 10 and n_unique <= max(5, 0.05 * len(values)) else REGRESSION


# ── Column roles ────────────────────────────────────────────────────────


@dataclass
class ColumnRoles:
    numeric: list[str] = field(default_factory=list)
    categorical: list[str] = field(default_factory=list)
    dates: list[str] = field(default_factory=list)
    text: list[str] = field(default_factory=list)  # free text -> TF-IDF word features
    high_cardinality: list[str] = field(default_factory=list)  # > MAX_ONE_HOT categories -> target encoding
    dropped: dict[str, str] = field(default_factory=dict)  # column -> reason
    images: list[str] = field(default_factory=list)  # base64 images -> images.ImageFeatures

    @property
    def used(self) -> list[str]:
        return self.numeric + self.categorical + self.high_cardinality + self.dates + self.text + self.images

    def summary(self) -> dict:
        return {"dates": list(self.dates), "text": list(self.text), "images": list(self.images),
                "high_cardinality": list(self.high_cardinality), "dropped": dict(self.dropped)}


_CURRENCY = re.compile(r"^[\s$€£¥₹]+|[\s$€£¥₹]+$|^(?:USD|EUR|GBP|JPY|CHF|CAD|AUD)\s*|\s*(?:USD|EUR|GBP|JPY|CHF|CAD|AUD)$", re.I)
_GROUPED = re.compile(r"^[+-]?\d{1,3}([, '\u00a0\u202f]\d{3})+(\.\d+)?$")


def _clean_number(text: str) -> str:
    t = _CURRENCY.sub("", text.strip())
    negative = t.startswith("(") and t.endswith(")")
    if negative:
        t = t[1:-1].strip()
    if t.endswith("%"):
        t = t[:-1].strip()
    t = _CURRENCY.sub("", t)
    if _GROUPED.match(t):  # 1,234,567.89 / 1 234 / 1'234: thousands separators
        t = re.sub(r"[, '\u00a0\u202f]", "", t)
    return f"-{t}" if negative and not t.startswith("-") else t


def to_number(s: pd.Series) -> pd.Series:
    """Numbers, also when written as text: "$1,234.50", "12%", "(300)", "1 234", "EUR 9".

    Percentages keep the number as written (12% -> 12). A comma is a thousands
    separator only in groups of three ("1,234"); "1,5" stays unreadable rather
    than being guessed. Anything else unreadable becomes missing; infinities too.
    Used by training and by every prediction path, so both read input the same way.
    """
    if pd.api.types.is_bool_dtype(s):
        return s.astype(float)
    out = pd.to_numeric(s, errors="coerce")
    failed = out.isna() & s.notna()
    if failed.any():
        cleaned = s[failed].astype(str).map(_clean_number)
        out = out.astype(float)
        out[failed] = pd.to_numeric(cleaned, errors="coerce")
    return out.replace([np.inf, -np.inf], np.nan).astype(float)


def _parse_dates(s: pd.Series) -> pd.Series:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return pd.to_datetime(s, errors="coerce", format="mixed")


def _looks_like_dates(s: pd.Series) -> bool:
    sample = s.dropna().astype(str).head(500)
    if sample.empty or pd.to_numeric(sample, errors="coerce").notna().mean() > 0.5:
        return False  # plain numbers are not dates
    if not sample.str.contains(r"\d", regex=True).all():
        return False
    return _parse_dates(sample).notna().mean() >= 0.9


def _is_row_number(values: pd.Series) -> bool:
    """0..n-1 or 1..n: a saved row index. (1920..2019 is a year column, not an index.)"""
    v = np.sort(values.to_numpy())
    return len(v) > 1 and v[0] in (0, 1) and bool(np.all(np.diff(v) == 1))


def detect_column_roles(X: pd.DataFrame) -> ColumnRoles:
    """Decide what each column is, and which ones to leave out."""
    roles = ColumnRoles()
    n = len(X)
    for col in X.columns:
        s = X[col]
        non_null = s.dropna()
        n_unique = non_null.nunique()
        name = str(col)

        if non_null.empty:
            roles.dropped[name] = "empty"
            continue
        if n_unique <= 1:
            roles.dropped[name] = "constant"
            continue

        if pd.api.types.is_datetime64_any_dtype(s):
            roles.dates.append(name)
            continue

        if s.dtype == bool:
            roles.categorical.append(name)
            continue

        unique_ratio = n_unique / max(len(non_null), 1)
        if pd.api.types.is_numeric_dtype(s):
            whole = pd.api.types.is_integer_dtype(s) or np.allclose(non_null, np.round(non_null))
            if whole and unique_ratio >= 0.95 and n >= 20 and (_ID_NAME.search(name) or _is_row_number(non_null)):
                roles.dropped[name] = "identifier"
            else:
                roles.numeric.append(name)
            continue

        from app.services.images import looks_like_images

        if looks_like_images(non_null):
            roles.images.append(name)
            continue
        # Text-like columns. Mostly numbers with a few junk entries ("N/A",
        # "?") is a numeric column; the junk becomes missing.
        as_number = to_number(non_null)
        if as_number.notna().mean() >= 0.9:
            roles.numeric.append(name)
            continue
        if _looks_like_dates(s):
            roles.dates.append(name)
            continue
        text = non_null.astype(str)
        words = text.str.split().str.len().mean()
        if unique_ratio > 0.5 and (words >= 4 or text.str.len().mean() >= 40):
            roles.text.append(name)  # word features (TF-IDF)
            continue
        if n >= 20 and (unique_ratio >= 0.95 or (_ID_NAME.search(name) and unique_ratio >= 0.5)):
            roles.dropped[name] = "identifier"
            continue
        if n_unique > MAX_ONE_HOT:
            roles.high_cardinality.append(name)
            continue
        roles.categorical.append(name)
    return roles


# ── Date features ───────────────────────────────────────────────────────


class DateFeatures(BaseEstimator, TransformerMixin):
    """Turn date columns into year, month, day, weekday (and hour if timed).

    Unparseable or missing dates become the training median for each part.
    """

    PARTS = ("year", "month", "day", "dayofweek")

    def fit(self, X, y=None):
        df = pd.DataFrame(X)
        self.columns_ = [str(c) for c in df.columns]
        self.parts_: dict[str, list[str]] = {}
        self.medians_: dict[str, list[float]] = {}
        for col in df.columns:
            dt = _parse_dates(df[col])
            parts = list(self.PARTS)
            valid = dt.dropna()
            if len(valid) and ((valid.dt.hour != 0) | (valid.dt.minute != 0)).any():
                parts.append("hour")
            frame = self._parts(dt, parts)
            self.parts_[str(col)] = parts
            self.medians_[str(col)] = [float(v) if np.isfinite(v) else 0.0 for v in frame.median().to_numpy()]
        self.n_features_in_ = df.shape[1]
        self.output_sources_ = [c for c in self.columns_ for _ in self.parts_[c]]
        return self

    @staticmethod
    def _parts(dt: pd.Series, parts: list[str]) -> pd.DataFrame:
        return pd.DataFrame({p: getattr(dt.dt, p).astype(float) for p in parts})

    def transform(self, X):
        df = pd.DataFrame(X)
        df.columns = self.columns_
        blocks = []
        for col in self.columns_:
            frame = self._parts(_parse_dates(df[col]), self.parts_[col])
            blocks.append(frame.fillna(dict(zip(self.parts_[col], self.medians_[col]))).to_numpy(dtype=float))
        return np.hstack(blocks) if blocks else np.empty((len(df), 0))

    def get_feature_names_out(self, input_features=None):
        return np.array([f"{c}__{p}" for c in self.columns_ for p in self.parts_[c]], dtype=object)


class TextFeatures(BaseEstimator, TransformerMixin):
    """Free-text columns as TF-IDF word and word-pair weights, one vocabulary per column.

    Blanks become empty text. A column whose vocabulary comes out empty (all
    blank, or too few repeated words in a small fold) gives one zero column,
    so every input column always has at least one output.

    ``topics`` > 0 (hyperparameter ``text_topics``) replaces the word weights with that many
    LSA topics (truncated SVD of the TF-IDF matrix, seeded): fewer, denser features that
    group words used together, for small datasets or long texts. Kept only when the
    vocabulary is larger than the number of topics.
    """

    def __init__(self, max_features: int = 200, min_df: int = 2, ngram_max: int = 2, topics: int = 0):
        self.max_features = max_features
        self.min_df = min_df
        self.ngram_max = ngram_max
        self.topics = topics

    @staticmethod
    def _docs(values: pd.Series) -> pd.Series:
        return values.where(values.notna(), "").astype(str)

    def _vectorizer(self, min_df: int):
        from sklearn.feature_extraction.text import TfidfVectorizer

        return TfidfVectorizer(max_features=self.max_features, min_df=min_df, ngram_range=(1, self.ngram_max),
                               sublinear_tf=True, strip_accents="unicode", dtype=np.float64)

    def fit(self, X, y=None):
        df = pd.DataFrame(X)
        self.columns_ = [str(c) for c in df.columns]
        self.vectorizers_: dict[str, object] = {}
        for col, values in zip(self.columns_, (df[c] for c in df.columns)):
            docs = self._docs(values)
            vec = None
            for min_df in dict.fromkeys((min(self.min_df, max(len(docs), 1)), 1)):
                try:
                    vec = self._vectorizer(min_df).fit(docs)
                    break
                except ValueError:  # empty vocabulary
                    vec = None
            self.vectorizers_[col] = vec
        self.svd_: dict[str, object] = {}
        for col, values in zip(self.columns_, (df[c] for c in df.columns)):
            vec = self.vectorizers_[col]
            if self.topics and vec is not None and len(vec.get_feature_names_out()) > self.topics:
                from sklearn.decomposition import TruncatedSVD

                self.svd_[col] = TruncatedSVD(n_components=int(self.topics), random_state=42).fit(
                    vec.transform(self._docs(values)))
        self.n_features_in_ = df.shape[1]
        self.output_sources_ = [c for c in self.columns_ for _ in self._names(c)]
        return self

    def _names(self, col: str) -> list[str]:
        if col in getattr(self, "svd_", {}):
            return [f"topic_{k + 1}" for k in range(int(self.topics))]
        vec = self.vectorizers_[col]
        return list(vec.get_feature_names_out()) if vec is not None else ["(no words)"]

    def transform(self, X):
        df = pd.DataFrame(X)
        df.columns = self.columns_
        blocks = []
        for col in self.columns_:
            vec = self.vectorizers_[col]
            if vec is None:
                blocks.append(np.zeros((len(df), 1)))
            elif col in getattr(self, "svd_", {}):
                blocks.append(self.svd_[col].transform(vec.transform(self._docs(df[col]))))
            else:
                blocks.append(vec.transform(self._docs(df[col])).toarray())
        return np.hstack(blocks) if blocks else np.empty((len(df), 0))

    def get_feature_names_out(self, input_features=None):
        return np.array([f"{c}__{w}" for c in self.columns_ for w in self._names(c)], dtype=object)


# ── Forecasting ─────────────────────────────────────────────────────────
#
# A forecast model predicts the target ``horizon`` steps after the last known
# value. It is one *direct* model: every feature of the row for date t is a
# value from t - horizon or earlier (target lags, a trailing mean, lagged
# numeric columns) or the calendar parts of t itself. The row for any of the
# next ``horizon`` dates can therefore be built from known history alone, so
# one model serves every step without feeding predictions back in.
#
# The same ``forecast_frame`` builds the rows for training, evaluation and
# every prediction, from the series stored with the model.

BASE_LAGS = (1, 2, 3, 7, 14)  # counted back from t - horizon (1 = the value at t - horizon)
WINDOWS = (3, 7, 14)  # trailing means ending at t - horizon
_SEASONS = {"D": 7, "B": 5, "h": 24, "H": 24, "W": 52, "M": 12, "MS": 12, "ME": 12, "Q": 4, "QS": 4, "QE": 4}


class ForecastError(ValueError):
    """The series can't be forecast as configured (or a date is out of reach)."""


@dataclass
class ForecastSpec:
    date_column: str
    target: str
    horizon: int
    lags: list[int]  # absolute lags, every one >= horizon
    windows: list[int]
    exog: list[str]  # numeric columns used through their value at t - horizon
    freq: str | None  # pandas frequency of the dates, when regular
    step_seconds: float  # median spacing, used when ``freq`` is None
    history: pd.DataFrame  # date, target, exog: the whole series, sorted by date

    @property
    def lag_columns(self) -> list[str]:
        return (
            [f"{self.target}_lag_{lag}" for lag in self.lags]
            + [f"{self.target}_mean_{w}" for w in self.windows]
            + [f"{c}_lag_{self.horizon}" for c in self.exog]
        )

    @property
    def columns(self) -> list[str]:
        """Pipeline input columns, in order."""
        return [self.date_column] + self.lag_columns

    @property
    def warmup(self) -> int:
        """Rows at the start whose lag features don't exist yet."""
        return max([max(self.lags)] + [self.horizon + w - 1 for w in self.windows])

    def future_dates(self, steps: int | None = None) -> pd.DatetimeIndex:
        steps = steps or self.horizon
        last = self.history[self.date_column].iloc[-1]
        if self.freq:
            return pd.date_range(last, periods=steps + 1, freq=self.freq)[1:]
        return pd.DatetimeIndex([last + pd.Timedelta(seconds=self.step_seconds * k) for k in range(1, steps + 1)])

    def summary(self) -> dict:
        h = self.history[self.date_column]
        return {
            "date_column": self.date_column, "horizon": self.horizon, "lags": list(self.lags),
            "windows": list(self.windows), "lagged_columns": list(self.exog), "frequency": self.freq,
            "first_date": h.iloc[0].isoformat(), "last_date": h.iloc[-1].isoformat(), "rows": int(len(h)),
        }


def prepare_series(df: pd.DataFrame, date_column: str, target: str, exog: list[str] | None = None) -> pd.DataFrame:
    """One row per date, sorted, with a numeric target. Raises ``ForecastError``."""
    if date_column not in df.columns:
        raise ForecastError(f"Date column '{date_column}' is not in the dataset.")
    dates = _parse_dates(df[date_column])
    bad = int(dates.isna().sum())
    if bad:
        raise ForecastError(f"{bad} row(s) of '{date_column}' are not dates. Fix or remove them to forecast.")
    y = pd.to_numeric(df[target], errors="coerce")
    if y.notna().sum() == 0 or (y.isna() & df[target].notna()).any():
        raise ForecastError(f"Forecasting needs a numeric target; '{target}' has non-numeric values.")
    out = pd.DataFrame({date_column: dates, target: y.astype(float)})
    for col in exog or []:
        out[col] = pd.to_numeric(df[col], errors="coerce").replace([np.inf, -np.inf], np.nan).astype(float)
    dupes = int(out[date_column].duplicated().sum())
    if dupes:
        raise ForecastError(
            f"'{date_column}' repeats {dupes} date(s). Forecasting needs one row per date: "
            "aggregate the data (for example a daily total) first."
        )
    return out.sort_values(date_column, kind="stable").reset_index(drop=True)


def _season(freq: str | None) -> int | None:
    if not freq:
        return None
    base = re.sub(r"^\d+", "", freq).split("-")[0]
    return _SEASONS.get(base)


def make_forecast_spec(series: pd.DataFrame, date_column: str, target: str, horizon: int,
                       exog: list[str] | None = None) -> ForecastSpec:
    dates = pd.DatetimeIndex(series[date_column])
    freq = None
    if len(dates) >= 3:
        try:
            freq = pd.infer_freq(dates)
        except (TypeError, ValueError):
            freq = None
    diffs = np.diff(dates.asi8) / 1e9
    step = float(np.median(diffs)) if len(diffs) else 86400.0

    n = len(series)
    budget = n // 3  # lags may reach back at most a third of the series
    lags = sorted({horizon + b - 1 for b in BASE_LAGS if horizon + b - 1 <= max(budget, horizon)})
    season = _season(freq)
    if season and season > 1:
        seasonal = season * int(np.ceil(horizon / season))  # same point in the cycle, >= horizon back
        if seasonal <= budget:
            lags = sorted(set(lags) | {seasonal})
    windows = [w for w in WINDOWS if horizon + w - 1 <= budget]
    return ForecastSpec(
        date_column=date_column, target=target, horizon=int(horizon), lags=lags, windows=windows,
        exog=list(exog or []), freq=freq, step_seconds=step, history=series.reset_index(drop=True),
    )


def _steps_after(spec: ForecastSpec, last: pd.Timestamp, dates: pd.Series) -> np.ndarray:
    """How many steps after ``last`` each date is (dates after the history only)."""
    if spec.freq:
        grid = pd.date_range(last, periods=spec.horizon + 1, freq=spec.freq)
        pos = grid.get_indexer(pd.DatetimeIndex(dates))
        if (pos < 0).any():
            far = dates[pos < 0].iloc[0]
            if far > grid[-1]:
                raise ForecastError(
                    f"{far.date()} is more than {spec.horizon} steps after the last known date "
                    f"({last.date()}); this model forecasts at most {spec.horizon} steps ahead."
                )
            raise ForecastError(f"{far} is not on the series' {spec.freq} schedule.")
        return pos
    k = np.rint((pd.DatetimeIndex(dates).asi8 - last.value) / 1e9 / spec.step_seconds).astype(int)
    if (k > spec.horizon).any():
        raise ForecastError(f"A date is more than {spec.horizon} steps after the last known date ({last.date()}).")
    return np.maximum(k, 1)


def forecast_frame(spec: ForecastSpec, dates, history: pd.DataFrame | None = None) -> pd.DataFrame:
    """Pipeline input rows for ``dates``, built only from ``history`` (default: the stored series).

    Dates inside the history are rebuilt as of then (backtesting); dates after
    it must be at most ``horizon`` steps past its end.
    """
    hist = spec.history if history is None else history
    hist_dates = pd.DatetimeIndex(hist[spec.date_column])
    query = _parse_dates(pd.Series(list(dates) if not isinstance(dates, pd.Series) else dates.to_list()))
    if query.isna().any():
        raise ForecastError(f"'{spec.date_column}' must be a date for a forecasting model.")
    query = query.reset_index(drop=True)

    n = len(hist)
    pos = np.full(len(query), -1, dtype=int)
    inside = query <= hist_dates[-1] if n else pd.Series(False, index=query.index)
    if inside.any():
        idx = hist_dates.get_indexer(pd.DatetimeIndex(query[inside]))
        if (idx < 0).any():
            # Not a recorded date: use the last recorded date before it.
            idx = np.where(idx < 0, hist_dates.searchsorted(pd.DatetimeIndex(query[inside]), side="right") - 1, idx)
        pos[inside.to_numpy()] = idx
    if (~inside).any():
        pos[(~inside).to_numpy()] = n - 1 + _steps_after(spec, hist_dates[-1], query[~inside])

    length = max(n, int(pos.max()) + 1 if len(pos) else n)
    def extended(col: str) -> pd.Series:
        values = np.full(length, np.nan)
        values[:n] = hist[col].to_numpy(dtype=float)
        return pd.Series(values)

    y = extended(spec.target)
    cols: dict[str, np.ndarray] = {}
    for lag in spec.lags:
        cols[f"{spec.target}_lag_{lag}"] = y.shift(lag).to_numpy()
    back = y.shift(spec.horizon)
    for w in spec.windows:
        cols[f"{spec.target}_mean_{w}"] = back.rolling(w, min_periods=max(1, w // 2)).mean().to_numpy()
    for col in spec.exog:
        cols[f"{col}_lag_{spec.horizon}"] = extended(col).shift(spec.horizon).to_numpy()

    safe = np.clip(pos, 0, None)
    out = pd.DataFrame({name: np.where(pos >= 0, values[safe], np.nan) for name, values in cols.items()})
    out.insert(0, spec.date_column, query.to_numpy())
    return out[spec.columns]


class ChangeFromLast(BaseEstimator, RegressorMixin):
    """A forecast pipeline that learns the change since the last known value.

    Trees can't predict beyond the values they were trained on, so on a
    trending series they flatten out. Learning ``y[t] - y[t - horizon]`` and
    adding the known ``y[t - horizon]`` back follows the trend. Training
    keeps whichever form (level or change) cross-validates better.

    Behaves like the wrapped ``Pipeline`` for everything that inspects it
    (steps, named_steps, slicing); only ``fit``/``predict`` add the offset.
    """

    def __init__(self, pipeline=None, base_column: str | None = None):
        self.pipeline = pipeline
        self.base_column = base_column

    def _base(self, X) -> np.ndarray:
        base = pd.to_numeric(pd.DataFrame(X)[self.base_column], errors="coerce").to_numpy(dtype=float)
        return np.where(np.isfinite(base), base, self.base_fill_)

    def fit(self, X, y, **fit_params):
        raw = pd.to_numeric(pd.DataFrame(X)[self.base_column], errors="coerce").to_numpy(dtype=float)
        finite = raw[np.isfinite(raw)]
        self.base_fill_ = float(np.median(finite)) if len(finite) else float(np.nanmedian(np.asarray(y, float)))
        self.pipeline.fit(X, np.asarray(y, dtype=float) - self._base(X), **fit_params)
        return self

    def predict(self, X):
        return np.asarray(self.pipeline.predict(X), dtype=float) + self._base(X)

    @property
    def steps(self):
        return self.pipeline.steps

    @property
    def named_steps(self):
        return self.pipeline.named_steps

    def __getitem__(self, item):
        return self.pipeline[item]

    def __len__(self):
        return len(self.pipeline)
