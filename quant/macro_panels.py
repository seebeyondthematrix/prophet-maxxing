"""Macro panels for the Macro tab: yield curves, curve spreads, and stress/liquidity gauges.

Every public function returns a plain JSON-serializable dict. Pass ``fetch`` (a callable
``fetch(fred_id) -> pd.Series``) to supply data instead of the FRED cache/network; tests use this.
A series that fails to load is skipped and its message is listed under ``"errors"``.
"""
from __future__ import annotations

from typing import Callable

import pandas as pd

from . import data
from .catalog import LAB_CANDIDATES, Series

SINCE = pd.Timestamp("2000-01-01")

# name: (FRED ids, tenor labels, tenor in years, id whose latest date sets as_of)
CURVES = {
    "nominal": (["DGS1MO", "DGS3MO", "DGS6MO", "DGS1", "DGS2", "DGS3", "DGS5", "DGS7", "DGS10", "DGS20", "DGS30"],
                ["1M", "3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"],
                [1 / 12, 0.25, 0.5, 1, 2, 3, 5, 7, 10, 20, 30], "DGS10"),
    "real": (["DFII5", "DFII7", "DFII10", "DFII20", "DFII30"], ["5Y", "7Y", "10Y", "20Y", "30Y"],
             [5, 7, 10, 20, 30], "DFII10"),
    "breakeven": (["T5YIE", "T10YIE", "T5YIFR"], ["5Y", "10Y", "5Y5Y"], [5, 10, 10], "T10YIE"),
}

# spread id: (long leg, short leg). Values are in basis points.
SPREAD_LEGS = {
    "3m10y": ("DGS10", "DGS3MO"),
    "2s10s": ("DGS10", "DGS2"),
    "2s5s": ("DGS5", "DGS2"),
    "5s30s": ("DGS30", "DGS5"),
    "10s30s": ("DGS30", "DGS10"),
    "real 5s30s": ("DFII30", "DFII5"),
}
SPREAD_LABELS = {
    "3m10y": "10Y minus 3M", "2s10s": "10Y minus 2Y", "2s5s": "5Y minus 2Y", "5s30s": "30Y minus 5Y",
    "10s30s": "30Y minus 10Y", "real 5s30s": "Real 30Y minus real 5Y", "10y breakeven": "10Y breakeven inflation",
}

STRESS = {
    "VIXCLS": "VIX (expected stock swings)",
    "BAA10Y": "Corporate bond spread (Baa)",
    "BAMLH0A0HYM2": "High-yield bond spread",
    "NFCI": "Chicago Fed financial conditions",
    "STLFSI4": "St. Louis Fed financial stress",
    "NET_LIQ": "Fed net liquidity ($bn)",
}

FetchFn = Callable[[str], pd.Series]


def _num(x):
    """Float rounded to 4 dp, or None for missing values."""
    if x is None or pd.isna(x):
        return None
    return round(float(x), 4)


def _fred(fred_id: str, refresh: bool) -> pd.Series:
    """A raw FRED series from the cache (or network when not cached)."""
    return data.fetch_fred(Series(fred_id, fred_id, "", "", "level", 0, ""), refresh)


def _net_liq_spec() -> Series:
    """The catalog entry for Fed net liquidity (a computed series)."""
    return next(spec for _, spec in LAB_CANDIDATES if spec.fred_id == "NET_LIQ")


def _load(fid: str, refresh: bool, fetch: FetchFn | None, errors: list[str]) -> pd.Series | None:
    """One series as a sorted, gap-free Series, or None (the failure is appended to errors)."""
    try:
        if fetch is not None:
            s = fetch(fid)
        elif fid == "NET_LIQ":
            s = data.fetch_series(_net_liq_spec(), refresh)
        else:
            s = _fred(fid, refresh)
        s = pd.Series(s).dropna()
        s.index = pd.to_datetime(s.index)
        return s.sort_index()
    except Exception as e:  # one bad download should not sink the whole panel
        errors.append(f"{fid}: {e}")
        return None


def _asof(obj, date):
    """Last value on or before ``date`` (a scalar for a Series, a row for a DataFrame), or None."""
    part = obj.loc[:date]
    return part.iloc[-1] if len(part) else None


def _curve(ids, labels, years, anchor, got) -> dict:
    """One curve: latest value per tenor plus values 1 month, 3 months and 1 year earlier."""
    frame = pd.DataFrame({i: got[i] for i in ids if got.get(i) is not None}, columns=ids).sort_index()
    ff = frame.ffill()  # each tenor carries its last published value forward
    anchor_s = frame[anchor].dropna()
    as_of = anchor_s.index.max() if len(anchor_s) else None

    def at(months: int) -> list:
        if as_of is None:
            return [None] * len(ids)
        date = as_of - pd.DateOffset(months=months) if months else as_of
        row = _asof(ff, date)
        return [None] * len(ids) if row is None else [_num(row[i]) for i in ids]

    return {
        "labels": labels, "years": [_num(y) for y in years], "ids": ids,
        "now": at(0), "m1": at(1), "m3": at(3), "y1": at(12),
        "as_of": None if as_of is None else as_of.strftime("%Y-%m-%d"),
    }


def _spread_data(sid: str, got) -> pd.Series | None:
    """Spread in basis points on dates where both legs exist (10Y breakeven is a level)."""
    if sid == "10y breakeven":
        s = got.get("T10YIE")
        return None if s is None else s * 100
    a, b = (got.get(leg) for leg in SPREAD_LEGS[sid])
    if a is None or b is None:
        return None
    return (a - b).dropna() * 100


def _spread_stats(sid: str, s: pd.Series | None) -> dict:
    """Latest value, 1-month and 1-year changes, and where today sits in history since 2000."""
    base = {"id": sid, "label": SPREAD_LABELS[sid]}
    if s is None or s.empty:
        return {**base, "now": None, "chg_1m": None, "chg_1y": None, "pct": None, "min": None, "max": None}
    now, last = s.iloc[-1], s.index[-1]

    def chg(months: int):
        prev = _asof(s, last - pd.DateOffset(months=months))
        return None if prev is None else _num(now - prev)

    hist = s[s.index >= SINCE]
    return {**base, "now": _num(now), "chg_1m": chg(1), "chg_1y": chg(12),
            "pct": _num((hist <= now).mean() * 100) if len(hist) else None,
            "min": _num(hist.min()), "max": _num(hist.max())}


def _weekly_spreads(got) -> dict:
    """Weekly (Friday) history since 2000 of the three spreads the chart uses."""
    empty = pd.Series(dtype="float64", index=pd.DatetimeIndex([]))
    cols = {}
    for sid in ("2s10s", "3m10y", "5s30s"):
        s = _spread_data(sid, got)
        cols[sid] = empty if s is None else s.resample("W-FRI").last()
    wk = pd.DataFrame(cols)
    wk = wk[wk.index >= SINCE].dropna(how="all")
    return {"dates": [d.strftime("%Y-%m-%d") for d in wk.index],
            **{sid: [_num(v) for v in wk[sid]] for sid in cols}}


def curve_snapshot(refresh: bool = False, fetch: FetchFn | None = None) -> dict:
    """Nominal, real and breakeven curves, curve spreads (bp), and weekly spread history."""
    errors: list[str] = []
    needed = {i for ids, _, _, _ in CURVES.values() for i in ids}
    needed |= {leg for pair in SPREAD_LEGS.values() for leg in pair}
    got = {fid: _load(fid, refresh, fetch, errors) for fid in sorted(needed)}

    out = {name: _curve(ids, labels, years, anchor, got) for name, (ids, labels, years, anchor) in CURVES.items()}
    spreads = []
    for sid in [*SPREAD_LEGS, "10y breakeven"]:
        spreads.append(_spread_stats(sid, _spread_data(sid, got)))
    out["spreads"] = spreads
    out["spreads_series"] = _weekly_spreads(got)
    out["errors"] = errors
    return out


def _latest(w: pd.Series) -> dict | None:
    """Latest weekly value, its date, z-score vs all weeks since 2000, and 13-week change."""
    w = w.dropna()
    if w.empty:
        return None
    last, now = w.index[-1], w.iloc[-1]
    sd = w.std()
    prev = _asof(w, last - pd.Timedelta(weeks=13))
    z = (now - w.mean()) / sd if len(w) > 1 and sd > 0 else None
    return {"value": _num(now), "date": last.strftime("%Y-%m-%d"), "z": _num(z),
            "chg_13w": None if prev is None else _num(now - prev)}


def stress_liquidity(refresh: bool = False, fetch: FetchFn | None = None) -> dict:
    """Weekly (Friday) history since 2000 of volatility, credit, financial stress and Fed liquidity."""
    errors: list[str] = []
    cols = {}
    for fid in STRESS:
        s = _load(fid, refresh, fetch, errors)
        if s is None or s.empty:
            continue
        w = s.resample("W-FRI").last()
        cols[fid] = w[w.index >= SINCE].ffill(limit=1)  # bridge a single missing week only
    wk = pd.DataFrame(cols).reindex(columns=list(STRESS)).dropna(how="all")
    return {
        "dates": [d.strftime("%Y-%m-%d") for d in wk.index],
        "series": {fid: [_num(v) for v in wk[fid]] for fid in STRESS},
        "names": dict(STRESS),
        "latest": {fid: _latest(wk[fid]) for fid in STRESS},
        "errors": errors,
    }
