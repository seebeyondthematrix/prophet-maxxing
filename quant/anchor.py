"""Layer 1 of the five-layer model: the required return (the "anchor").

    anchor(h) = (rf_h + beta_adj * ERP) * h / 12          (percent over h months)

- rf_h: Treasury yield matching the horizon, as of month t (annual %). 3 months: TB3MS,
  12 months: GS1, 6 months: straight-line between them.
- beta: 60-month OLS beta of monthly returns vs SPY, using only months <= t; needs at least
  36 months, otherwise the median beta of the ticker's group that month (1.0 if none).
- beta_adj = 0.67 * beta + 0.33 (Blume: betas drift toward 1 over time).
- ERP: Damodaran's implied equity risk premium (annual %), the value public at month t.
  Monthly values (from Sep 2008) are dated "start of month M" and count as public at the end
  of month M; before that, his year-end value for year Y counts from the end of January Y+1.

The spec writes "rf_h + beta_adj * ERP * (h/12)"; rf_h is an annual yield, so it is scaled
by h/12 as well (otherwise a 3-month anchor would carry a full year of interest).
Mirrored in site/engine.js (anchorSeries, callFor).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

BLUME_W = 0.67
BETA_WINDOW, BETA_MIN = 60, 36


def blume(beta):
    return BLUME_W * beta + (1 - BLUME_W)


def monthly_returns(px_m: pd.Series) -> pd.Series:
    return px_m.pct_change(fill_method=None) * 100


def rolling_beta(px_m: pd.Series, mkt_m: pd.Series, window: int = BETA_WINDOW, min_months: int = BETA_MIN) -> pd.Series:
    """Beta at month t from the monthly returns of months <= t (return of month t is known at its end)."""
    d = pd.concat([monthly_returns(px_m).rename("a"), monthly_returns(mkt_m).rename("m")], axis=1).dropna()
    cov = d["a"].rolling(window, min_periods=min_months).cov(d["m"])
    var = d["m"].rolling(window, min_periods=min_months).var()
    return (cov / var).rename("beta")


def fill_with_group(betas: dict[str, pd.Series], groups: dict[str, str], months: pd.DatetimeIndex
                    ) -> tuple[dict[str, pd.Series], dict[str, pd.Series]]:
    """Where a ticker has too little history, use its group's median beta that month (else 1.0).

    Returns (filled betas, source per month: "own" / "group" / "default")."""
    # carry the last known beta forward (e.g. into the current, unfinished month)
    own = {k: b.reindex(b.index.union(months)).ffill().reindex(months) for k, b in betas.items()}
    med = {}
    for g in set(groups.values()):
        cols = [own[k] for k in own if groups[k] == g]
        med[g] = pd.concat(cols, axis=1).median(axis=1, skipna=True) if cols else pd.Series(np.nan, index=months)
    out, src = {}, {}
    for k, b in own.items():
        gm = med[groups[k]]
        filled = b.where(b.notna(), gm).fillna(1.0)
        out[k] = filled
        src[k] = pd.Series(np.where(b.notna(), "own", np.where(gm.notna(), "group", "default")), index=months)
    return out, src


def horizon_rf(tb3: pd.Series, gs1: pd.Series, months: pd.DatetimeIndex) -> dict[int, pd.Series]:
    """Annual % yields for 3, 6 and 12 months, as of each month end (last known value carried forward)."""
    r3 = tb3.reindex(tb3.index.union(months)).ffill().reindex(months)
    r12 = gs1.reindex(gs1.index.union(months)).ffill().reindex(months)
    return {3: r3, 6: r3 + (r12 - r3) * (3 / 9), 12: r12}


def erp_point_in_time(monthly: pd.Series | None, annual: pd.Series | None, months: pd.DatetimeIndex) -> pd.Series:
    """Damodaran's ERP (annual %) as public at each month end.

    monthly: indexed by the 'start of month' date he gives (decimal, e.g. 0.0397).
    annual: indexed by year (int), the year-end value (decimal)."""
    parts = []
    first_monthly = None
    if monthly is not None and len(monthly):
        m = monthly.dropna().copy()
        m.index = pd.to_datetime(m.index) + pd.offsets.MonthEnd(0)
        first_monthly = m.index.min()
        parts.append(m * 100)
    if annual is not None and len(annual):
        a = annual.dropna().copy()
        a.index = pd.to_datetime([f"{int(y) + 1}-01-31" for y in a.index])
        if first_monthly is not None:
            a = a[a.index < first_monthly]
        parts.append(a * 100)
    if not parts:
        return pd.Series(np.nan, index=months, name="erp")
    s = pd.concat(parts).sort_index()
    s = s[~s.index.duplicated(keep="last")]
    return s.reindex(s.index.union(months)).ffill().reindex(months).rename("erp")


def anchor_series(rf_h: pd.Series, erp: pd.Series, beta_raw: pd.Series, h: int) -> pd.Series:
    """Required return over h months, in %. Same arithmetic order as engine.js anchorSeries."""
    return (rf_h + blume(beta_raw) * erp) * h / 12


def call_for(edge: float, h: int, over: float = 2.0, under: float = -2.0) -> str:
    """Overweight / Market weight / Underweight from the edge; thresholds are 12-month points, scaled by h/12."""
    if not np.isfinite(edge):
        return "n/a"
    if edge >= over * h / 12:
        return "Overweight"
    if edge <= under * h / 12:
        return "Underweight"
    return "Market weight"
