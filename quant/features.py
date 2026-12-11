"""Turn raw series into monthly model inputs, aligned to when they were public."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .catalog import Series


def _native_periods_per_year(s: pd.Series) -> str:
    gap = s.index.to_series().diff().dt.days.median()
    if gap is None or np.isnan(gap):
        return "monthly"
    if gap < 20:
        return "high"  # daily or weekly
    if gap > 80:
        return "quarterly"
    return "monthly"


def transform_series(raw: pd.Series, spec: Series) -> pd.Series:
    """Apply the transform, then shift by the publication lag.

    The result is indexed at month end, and the value at month M is the most
    recent number that was actually published by the end of month M.
    """
    kind = _native_periods_per_year(raw)
    s = raw.copy()
    s.index = pd.to_datetime(s.index)
    if kind == "high":
        s = s.resample("ME").mean()
        per_year = 12
    elif kind == "quarterly":
        s.index = s.index + pd.offsets.MonthEnd(0)  # quarter's first month end
        per_year = 4
    else:
        s.index = s.index + pd.offsets.MonthEnd(0)
        per_year = 12

    if spec.transform == "yoy":
        out = s.pct_change(per_year, fill_method=None) * 100
    elif spec.transform == "mom_diff":
        out = s.diff(1)
    elif spec.transform == "diff12":
        out = s.diff(per_year)
    elif spec.transform == "anomaly":
        # Remove the seasons: subtract the 1901-2000 average for each calendar month.
        # The baseline ends in 2000, so it never uses information from the analysis period.
        base = s[(s.index.year >= 1901) & (s.index.year <= 2000)]
        normal = base.groupby(base.index.month).mean()
        out = s - normal.reindex(s.index.month).values
    else:
        out = s

    out = out.dropna()
    out.index = out.index + pd.offsets.MonthEnd(spec.pub_lag_months)
    out = out.resample("ME").last().ffill(limit=3 if kind == "quarterly" else 1)
    return out.rename(spec.fred_id)


def build_feature_frame(raws: dict[str, pd.Series], specs: dict[str, Series]) -> pd.DataFrame:
    cols = {k: transform_series(raws[k], specs[k]) for k in raws}
    df = pd.DataFrame(cols).sort_index()
    # Lags push dates forward; never show months that haven't started yet.
    df = df[df.index <= pd.Timestamp.today().normalize() + pd.offsets.MonthEnd(0)]
    df.index.name = "month"
    return df


def forward_returns(px_m: pd.Series, horizon: int) -> pd.Series:
    """Return (in %) from the close of month t to the close of month t+horizon."""
    return (px_m.shift(-horizon) / px_m - 1).mul(100).rename(f"fwd_{horizon}m")


def expanding_zscore(df: pd.DataFrame, min_periods: int = 36) -> pd.DataFrame:
    """Standardize using only data available up to each date (no peeking)."""
    mu = df.expanding(min_periods).mean()
    sd = df.expanding(min_periods).std()
    return (df - mu) / sd.replace(0, np.nan)


def full_zscore(df: pd.DataFrame) -> pd.DataFrame:
    return (df - df.mean()) / df.std().replace(0, np.nan)
