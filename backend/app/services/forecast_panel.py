"""Forecasting many series at once, and inputs known ahead of time.

``PanelSpec`` extends the single-series direct forecast (``features.ForecastSpec``) in two ways,
used only when a model sets them (a plain date + target model keeps ``ForecastSpec``):

* a **series column** (store, product, region ...): one global model learns from every series;
  each series keeps its own history, so lags and trailing means never cross from one series
  into another. The series name is an input (one-hot), so the model can learn level
  differences. Every series must share the date spacing; all are cut at the same date for the
  test period.
* **known-ahead columns** (a planned promotion, a price set in advance, a holiday flag): numeric
  columns whose value *on the forecast date* is known when the forecast is made. They are used
  at time t itself - the one exception to "never a same-day value" - and so must be supplied
  for every future date asked for. Inside the history they are looked up.

Lags, windows and the frequency come from one template (the shortest series), so every series
has the same feature columns.
"""
from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from app.services.features import (
    ForecastError, ForecastSpec, _parse_dates, _season, forecast_frame, make_forecast_spec, prepare_series,
)

MAX_SERIES = 500


@dataclass
class PanelSpec:
    date_column: str
    target: str
    horizon: int
    lags: list[int]
    windows: list[int]
    exog: list[str]
    freq: str | None
    step_seconds: float
    series_column: str | None
    known: list[str]
    specs: dict[str, ForecastSpec] = field(default_factory=dict)  # series name -> its own history

    @property
    def lag_columns(self) -> list[str]:
        return (
            [f"{self.target}_lag_{lag}" for lag in self.lags]
            + [f"{self.target}_mean_{w}" for w in self.windows]
            + [f"{c}_lag_{self.horizon}" for c in self.exog]
        )

    @property
    def input_columns(self) -> list[str]:
        """What a prediction must send (known columns only for dates past the history)."""
        return [self.date_column] + ([self.series_column] if self.series_column else []) + list(self.known)

    @property
    def columns(self) -> list[str]:
        """Pipeline input columns, in order."""
        return self.input_columns + self.lag_columns

    @property
    def warmup(self) -> int:
        return max([max(self.lags)] + [self.horizon + w - 1 for w in self.windows])

    @property
    def history(self) -> pd.DataFrame:
        frames = []
        for name, spec in self.specs.items():
            h = spec.history.copy()
            if self.series_column:
                h.insert(1, self.series_column, name)
            frames.append(h)
        return pd.concat(frames, ignore_index=True)

    @property
    def season(self) -> int | None:
        return _season(self.freq)

    def future_dates(self, steps: int | None = None) -> pd.DatetimeIndex:
        """The next dates after the latest series end (used for a single-series known-ahead model)."""
        return next(iter(self.specs.values())).future_dates(steps)

    def summary(self) -> dict:
        h = self.history[self.date_column]
        return {
            "date_column": self.date_column, "horizon": self.horizon, "lags": list(self.lags),
            "windows": list(self.windows), "lagged_columns": list(self.exog), "frequency": self.freq,
            "first_date": h.min().isoformat(), "last_date": h.max().isoformat(), "rows": int(len(h)),
            "series_column": self.series_column, "series": len(self.specs), "known_ahead": list(self.known),
        }


def _key(value) -> str:
    return "" if value is None else str(value)


def prepare_panel(df: pd.DataFrame, date_column: str, target: str, series_column: str | None,
                  exog: list[str], known: list[str]) -> dict[str, pd.DataFrame]:
    """Each series as one sorted row per date (``prepare_series`` per series) plus its known columns."""
    if series_column and series_column not in df.columns:
        raise ForecastError(f"Series column '{series_column}' is not in the dataset.")
    for col in known:
        if col not in df.columns:
            raise ForecastError(f"Known-ahead column '{col}' is not in the dataset.")
        values = pd.to_numeric(df[col].map(lambda v: {True: 1, False: 0}.get(v, v) if isinstance(v, bool) else v),
                               errors="coerce")
        if (values.isna() & df[col].notna()).any():
            raise ForecastError(f"Known-ahead column '{col}' must be numeric (or True/False).")
    if series_column and df[series_column].isna().any():
        raise ForecastError(f"Every row needs a value in the series column '{series_column}'.")
    groups = df.groupby(df[series_column].map(_key), sort=True) if series_column else [("", df)]
    out: dict[str, pd.DataFrame] = {}
    for name, part in groups:
        try:
            series = prepare_series(part, date_column, target, exog)
        except ForecastError as e:
            raise ForecastError(f"Series '{name}': {e}" if series_column else str(e)) from e
        order = _parse_dates(part[date_column]).sort_values(kind="stable").index
        for col in known:
            raw = part.loc[order, col].map(lambda v: {True: 1, False: 0}.get(v, v) if isinstance(v, bool) else v)
            series[col] = pd.to_numeric(raw, errors="coerce").to_numpy(dtype=float)
        out[name] = series
    if len(out) > MAX_SERIES:
        raise ForecastError(f"{len(out)} series; at most {MAX_SERIES} are supported in one model.")
    return out


def make_panel_spec(panel: dict[str, pd.DataFrame], date_column: str, target: str, horizon: int,
                    series_column: str | None, exog: list[str], known: list[str]) -> PanelSpec:
    shortest = min(panel.values(), key=len)
    template = make_forecast_spec(shortest, date_column, target, horizon, exog)
    specs = {}
    for name, series in panel.items():
        own = make_forecast_spec(series, date_column, target, horizon, exog)
        if len(series) >= 3 and own.freq != template.freq and not (own.freq is None and template.freq is None):
            raise ForecastError(
                f"Series '{name}' is spaced {own.freq or 'irregularly'}, others {template.freq or 'irregularly'}: "
                "every series needs the same date spacing."
            )
        specs[name] = dataclasses.replace(template, history=series.reset_index(drop=True))
    return PanelSpec(
        date_column=date_column, target=target, horizon=int(horizon), lags=list(template.lags),
        windows=list(template.windows), exog=list(exog), freq=template.freq, step_seconds=template.step_seconds,
        series_column=series_column, known=list(known), specs=specs,
    )


def panel_frame(spec: PanelSpec, rows: pd.DataFrame) -> pd.DataFrame:
    """Pipeline input rows for ``rows`` (date, series, known columns), from each series' own history.

    Known values given in ``rows`` are kept; missing ones are looked up in the history, and a
    date past the history without them is a ``ForecastError``.
    """
    rows = rows.reset_index(drop=True)
    dates = _parse_dates(rows[spec.date_column])
    if dates.isna().any():
        raise ForecastError(f"'{spec.date_column}' must be a date for a forecasting model.")
    names = rows[spec.series_column].map(_key) if spec.series_column else pd.Series([""] * len(rows))
    unknown = sorted(set(names) - set(spec.specs))
    if unknown:
        raise ForecastError(f"Unknown series: {', '.join(unknown[:5])}. The model knows {len(spec.specs)} series.")
    out = pd.DataFrame(index=rows.index, columns=spec.columns, dtype=object)
    for name, idx in names.groupby(names).groups.items():
        s = spec.specs[name]
        built = forecast_frame(s, dates[idx].reset_index(drop=True))
        built.index = idx
        for col in [spec.date_column] + spec.lag_columns:
            out.loc[idx, col] = built[col].to_numpy()
        hist = s.history.set_index(s.date_column)
        for col in spec.known:
            given = pd.to_numeric(rows.loc[idx, col], errors="coerce") if col in rows.columns else pd.Series(np.nan, index=idx)
            looked_up = pd.Series(hist[col].reindex(pd.DatetimeIndex(dates[idx])).to_numpy(), index=idx)
            value = given.where(given.notna(), looked_up)
            if value.isna().any():
                first = pd.Timestamp(dates[idx][value.isna()].iloc[0]).date()
                raise ForecastError(f"'{col}' is known ahead, so it must be given for {first}"
                                    + (f" (series '{name}')" if spec.series_column else "") + ".")
            out.loc[idx, col] = value.to_numpy(dtype=float)
    if spec.series_column:
        out[spec.series_column] = names.to_numpy()
    for col in spec.lag_columns + spec.known:
        out[col] = pd.to_numeric(out[col], errors="coerce").astype(float)
    out[spec.date_column] = pd.to_datetime(out[spec.date_column])
    return out[spec.columns]


def training_rows(spec: PanelSpec) -> tuple[pd.DataFrame, pd.Series]:
    """Every series' rows past the warm-up, sorted by date then series."""
    frames, targets = [], []
    for name, s in spec.specs.items():
        h = s.history
        rows = pd.DataFrame({spec.date_column: h[spec.date_column]})
        if spec.series_column:
            rows[spec.series_column] = name
        for col in spec.known:
            rows[col] = h[col]
        X = panel_frame(spec, rows)
        keep = (np.arange(len(h)) >= spec.warmup) & h[spec.target].notna().to_numpy()
        frames.append(X[keep])
        targets.append(h[spec.target][keep])
    X = pd.concat(frames, ignore_index=True)
    y = pd.concat(targets, ignore_index=True).astype(float)
    order = np.lexsort(((X[spec.series_column].astype(str).to_numpy() if spec.series_column
                         else np.zeros(len(X))), X[spec.date_column].to_numpy()))
    return X.iloc[order].reset_index(drop=True), y.iloc[order].reset_index(drop=True)


def split_at_common_date(spec: PanelSpec, X: pd.DataFrame, test_share: float) -> int:
    """Rows before this position are training rows: every series is cut at the same date, and the
    test period covers the last ``max(horizon, test_share x distinct dates)`` dates."""
    dates = pd.DatetimeIndex(X[spec.date_column])
    unique = dates.unique().sort_values()
    n_test = max(spec.horizon, int(round(test_share * len(unique))))
    if n_test >= len(unique):
        raise ForecastError("Not enough distinct dates for a test period.")
    cut = unique[len(unique) - n_test]
    return int((dates < cut).sum())


def seasonal_naive_column(spec) -> str | None:
    """The lag column holding the value one whole season (>= horizon) back, if the model has it."""
    season = _season(spec.freq)
    if not season or season <= 1:
        return None
    lag = season * int(np.ceil(spec.horizon / season))
    name = f"{spec.target}_lag_{lag}"
    return name if lag in spec.lags else None
