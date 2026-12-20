"""Macro tab: Treasury yield decomposition and the macro regime.

Yield decomposition (daily). A tenor's change over a window is split three ways:
  - straight:  short end piece = change in the reference yield; term premia piece = the rest.
  - beta:      short end piece = beta x change in the reference yield, beta from a regression of
               the tenor's daily changes on the reference's daily changes over the past 500 days;
               term premia piece = the rest.
  - factor ("PCA" on the page): two factors from daily changes. Factor 1 is the reference
               yield's move (the short end); factor 2 is the 30-year's move minus the part the
               reference explains (the long end on its own). The tenor's daily changes are
               regressed on both over the past 1,000 days (at least 500): short end piece =
               coefficient 1 x factor 1, term premia piece = coefficient 2 x factor 2, the rest is
               the tenor's own. This is principal components rotated so factor 1 is anchored on the
               reference yield; plain components were tested and matched the reference chart much
               worse, because the "level" component loads as much on the 10Y as on the 2Y.
The reference yield is the 2-year (the 3-month for the 2-year itself). Every estimate uses only
days before the one it is applied to. We ship daily contributions; the page sums them over the
chosen window, so pieces always add up to the total change exactly.

Regime (monthly, point-in-time). Four separate reads, each a score built from z-scores that use
only data published by that month (expanding mean and standard deviation, at least 36 months):
  - growth x inflation: quadrant from the 3-month direction of a growth score and an inflation score
  - risk: average z of VIX, corporate spread, financial conditions and financial stress
  - curve: 3-month change in the 2s10s spread and in the average of 2Y and 10Y yields
  - Fed and liquidity: average z of the 6-month change in fed funds, market-expected Fed moves
    (2Y minus fed funds) and the fall in Fed net liquidity (minus its year-over-year change)
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import data
from .catalog import LAB_CANDIDATES, STARTER_SERIES, Series
from .features import transform_series

# ---------------------------------------------------------------- yield decomposition
CURVE_IDS = ["DGS3MO", "DGS2", "DGS5", "DGS10", "DGS30"]
CURVE_LABELS = ["3M", "2Y", "5Y", "10Y", "30Y"]
DECOMP_TENORS = {"2Y": "3M", "5Y": "2Y", "10Y": "2Y", "30Y": "2Y"}   # tenor -> its reference
EST_DAYS = 500          # trailing days used to estimate betas (and the minimum for the factor model)
FACTOR_DAYS = 1000      # trailing days used to estimate the two-factor model (fewer at the start)
LONG = "30Y"            # the long-end anchor for factor 2
DAILY_START = "2006-02-09"   # the 30-year was not issued from 2002 until February 2006


def _spec(fid: str, transform: str = "level", lag: int = 0, name: str = "") -> Series:
    return Series(fid, name or fid, "", "", transform, lag, "")


def load_curve(refresh: bool = False, fetch=None) -> pd.DataFrame:
    """Daily yields (percent) for the five tenors, on days all five were published."""
    get = fetch or (lambda f: data.fetch_fred(_spec(f), refresh))
    df = pd.concat({lab: get(f) for f, lab in zip(CURVE_IDS, CURVE_LABELS)}, axis=1).sort_index()
    df.index = pd.to_datetime(df.index)
    return df[df.index >= DAILY_START].dropna()


def _factor_coefs(C: np.ndarray) -> tuple[float, float, float]:
    """From the covariance of [reference, long end, tenor] daily changes: (k, b1, b2) where
    factor 2 = long - k x reference (uncorrelated with the reference in the window), and the
    tenor = b1 x reference + b2 x factor 2 + rest. Factor 2 is uncorrelated with factor 1, so b1 is
    the plain beta to the reference."""
    vr, vl = C[0, 0], C[1, 1]
    if vr <= 0:
        return 0.0, 0.0, 0.0
    k = C[1, 0] / vr
    b1 = C[2, 0] / vr
    var_f2 = vl - 2 * k * C[1, 0] + k * k * vr
    b2 = (C[2, 1] - k * C[2, 0]) / var_f2 if var_f2 > 1e-12 else 0.0
    return float(k), float(b1), float(b2)


def decompose(curve: pd.DataFrame, est_days: int = EST_DAYS, factor_days: int = FACTOR_DAYS) -> dict:
    """Daily contributions (basis points) for each tenor in DECOMP_TENORS.

    Returns arrays aligned to curve.index[est_days + 1:]: the yields themselves, and per tenor
    'beta' (beta x reference change), 'short' and 'tp' (the factor model's short end and term
    premia pieces). The straight method and the tenor's own piece follow from these and the yields.
    Every estimate uses only days before the one it is applied to.
    """
    dy = curve.diff().mul(100)                     # daily changes in basis points
    X = dy.values
    cols = list(curve.columns)
    li = cols.index(LONG)
    n = len(curve)
    res = {t: {"beta": [], "short": [], "tp": []} for t in DECOMP_TENORS}
    now = {}
    for t in range(est_days + 1, n):
        Wb = X[t - est_days:t]                     # beta: the 500 days before day t
        Wf = X[max(1, t - factor_days):t]          # factor model: up to 1,000 days before day t
        x = X[t]
        for ten, ref in DECOMP_TENORS.items():
            j, r = cols.index(ten), cols.index(ref)
            vb = Wb[:, r].var(ddof=1)
            b = np.cov(Wb[:, j], Wb[:, r])[0, 1] / vb if vb > 0 else 1.0
            k, b1, b2 = _factor_coefs(np.cov(Wf[:, [r, li, j]], rowvar=False))
            res[ten]["beta"].append(b * x[r])
            res[ten]["short"].append(b1 * x[r])
            res[ten]["tp"].append(b2 * (x[li] - k * x[r]))
            now[ten] = {"beta_now": b, "b_short_now": b1, "b_tp_now": b2, "k_now": k}
    idx = curve.index[est_days + 1:]
    return {
        "dates": [d.strftime("%Y-%m-%d") for d in idx],
        "yields": {c: curve[c].iloc[est_days + 1:].round(4).tolist() for c in cols},
        # the day before the first date, so the first window's change can be computed
        "y0": {c: round(float(curve[c].iloc[est_days]), 4) for c in cols},
        "tenors": {ten: {"ref": ref, **{k: np.round(v, 3).tolist() for k, v in res[ten].items()},
                         **{k: round(v, 3) for k, v in now[ten].items()}}
                   for ten, ref in DECOMP_TENORS.items()},
        "long": LONG,
        "est_days": est_days,
        "factor_days": factor_days,
    }


# ---------------------------------------------------------------- regime
_ALL = {s.fred_id: s for s in STARTER_SERIES} | {s.fred_id: s for _, s in LAB_CANDIDATES}

# (id, sign, label). sign = +1 if a higher value means more of the thing being scored.
GROWTH = [("CFNAI", 1, "Chicago Fed activity index"), ("GACDFSA066MSFRBPHI", 1, "Philly Fed factory survey"),
          ("INDPRO", 1, "Industrial production, vs a year ago"), ("PAYEMS", 1, "Payrolls, vs a year ago"),
          ("ICSA", -1, "Jobless claims, vs a year ago (inverted)"), ("PERMIT", 1, "Building permits, vs a year ago")]
INFLATION = [("CPIAUCSL", 1, "CPI inflation"), ("PCEPILFE", 1, "Core PCE inflation"),
             ("MICH", 1, "Consumers' expected inflation"), ("T5YIE", 1, "Bond market's 5-year expected inflation")]
RISK = [("VIXCLS", 1, "VIX"), ("BAA10Y", 1, "Corporate bond spread"), ("NFCI", 1, "Financial conditions (tight = high)"),
        ("STLFSI4", 1, "Financial stress")]
EXTRA_SPECS = {"T5YIE": _spec("T5YIE", name="5-year breakeven inflation"), "DGS2": _spec("DGS2"),
               "DGS10": _spec("DGS10"), "DFF": _spec("DFF")}

QUADRANTS = {(1, -1): "Goldilocks", (1, 1): "Reflation", (-1, 1): "Stagflation", (-1, -1): "Deflation"}
QUAD_TEXT = {"Goldilocks": "growth picking up, inflation cooling", "Reflation": "growth and inflation both picking up",
             "Stagflation": "growth slowing, inflation picking up", "Deflation": "growth and inflation both slowing"}
RISK_CUT = 0.5          # risk composite above +0.5 = risk-off, below -0.5 = risk-on
CURVE_CUT = 10.0        # bp change in 2s10s over 3 months needed to call a steepener/flattener
FED_CUT = 0.3           # Fed/liquidity composite above +0.3 = tightening, below -0.3 = easing
                        # (0.5 missed most of the 2004-06 and 2017-18 hiking cycles)
MIN_Z = 36              # months of history before a z-score counts
ZCAP = 3.0              # cap each z so one extreme input cannot decide a composite alone


def _monthly(fid: str, refresh: bool, fetch=None) -> pd.Series:
    spec = EXTRA_SPECS.get(fid) or _ALL[fid]
    raw = fetch(fid) if fetch else data.fetch_series(spec, refresh)
    s = transform_series(raw, spec)
    # carry the latest published value forward up to 2 months (to today), so the current month
    # is scored on everything known now rather than only on what came out this month
    end = pd.Timestamp.today().normalize() + pd.offsets.MonthEnd(0)
    full = pd.date_range(s.index[0], max(end, s.index[-1]), freq="ME")
    return s.reindex(full).ffill(limit=2)


def _z(s: pd.Series) -> pd.Series:
    """Point-in-time z-score: mean and SD of everything up to and including that month."""
    mu, sd = s.expanding(MIN_Z).mean(), s.expanding(MIN_Z).std()
    return ((s - mu) / sd.replace(0, np.nan)).clip(-ZCAP, ZCAP)


def _composite(parts: dict[str, pd.Series], signs: dict[str, int]) -> tuple[pd.Series, pd.DataFrame]:
    z = pd.DataFrame({k: _z(v) * signs[k] for k, v in parts.items()})
    return z.mean(axis=1, skipna=True).where(z.notna().sum(axis=1) >= 2), z


def regimes(refresh: bool = False, start: str = "2000-01-31", fetch=None) -> dict:
    """Monthly regime scores and labels, plus every ingredient so the page can show the math."""
    m = lambda f: _monthly(f, refresh, fetch)                          # noqa: E731
    g_parts = {k: m(k) for k, _, _ in GROWTH}
    i_parts = {k: m(k) for k, _, _ in INFLATION}
    r_parts = {k: m(k) for k, _, _ in RISK}
    growth, gz = _composite(g_parts, {k: s for k, s, _ in GROWTH})
    infl, iz = _composite(i_parts, {k: s for k, s, _ in INFLATION})
    risk, rz = _composite(r_parts, {k: s for k, s, _ in RISK})

    # direction: 3-month change of each composite (smoothed over 3 months so one print can't flip it)
    g_dir = growth.rolling(3).mean().diff(3)
    i_dir = infl.rolling(3).mean().diff(3)

    # curve: month-average yields; 3-month changes in basis points
    y2, y10 = m("DGS2"), m("DGS10")
    slope_chg = ((y10 - y2) - (y10 - y2).shift(3)) * 100
    level_chg = (((y10 + y2) / 2) - ((y10 + y2) / 2).shift(3)) * 100

    # Fed and liquidity: higher = tighter
    ff = m("DFF")
    f_parts = {"FF_CHG6": ff.diff(6), "POLICY_GAP": m("POLICY_GAP"), "NET_LIQ": m("NET_LIQ")}
    fed, fz = _composite(f_parts, {"FF_CHG6": 1, "POLICY_GAP": 1, "NET_LIQ": -1})

    idx = growth.index[(growth.index >= start)]
    idx = idx[idx <= pd.Timestamp.today() + pd.offsets.MonthEnd(0)]

    def quad(t):
        a, b = g_dir.get(t), i_dir.get(t)
        if pd.isna(a) or pd.isna(b):
            return None
        return QUADRANTS[(1 if a >= 0 else -1, 1 if b >= 0 else -1)]

    def risk_lab(v):
        return None if pd.isna(v) else "Risk-off" if v > RISK_CUT else "Risk-on" if v < -RISK_CUT else "Neutral"

    def curve_lab(s, lv):
        if pd.isna(s) or pd.isna(lv):
            return None
        if abs(s) < CURVE_CUT:
            return "No clear shape change"
        return f"{'Bull' if lv < 0 else 'Bear'} {'steepener' if s > 0 else 'flattener'}"

    def fed_lab(v):
        return None if pd.isna(v) else "Tightening" if v > FED_CUT else "Easing" if v < -FED_CUT else "Neutral"

    r = lambda s: [None if pd.isna(v) else round(float(v), 4) for v in s.reindex(idx)]  # noqa: E731
    out = {
        "months": [t.strftime("%Y-%m") for t in idx],
        "growth": {"score": r(growth), "dir": r(g_dir), "z": {k: r(gz[k]) for k in gz}, "raw": {k: r(v) for k, v in g_parts.items()}},
        "inflation": {"score": r(infl), "dir": r(i_dir), "z": {k: r(iz[k]) for k in iz}, "raw": {k: r(v) for k, v in i_parts.items()}},
        "quadrant": [quad(t) for t in idx],
        "risk": {"score": r(risk), "z": {k: r(rz[k]) for k in rz}, "raw": {k: r(v) for k, v in r_parts.items()},
                 "label": [risk_lab(risk.get(t)) for t in idx]},
        "curve": {"slope_chg": r(slope_chg), "level_chg": r(level_chg), "y2": r(y2), "y10": r(y10),
                  "label": [curve_lab(slope_chg.get(t), level_chg.get(t)) for t in idx]},
        "fed": {"score": r(fed), "z": {k: r(fz[k]) for k in fz}, "raw": {k: r(v) for k, v in f_parts.items()},
                "label": [fed_lab(fed.get(t)) for t in idx]},
        "names": {**{k: n for k, _, n in GROWTH + INFLATION + RISK},
                  "FF_CHG6": "Fed funds rate, change over 6 months", "POLICY_GAP": "Market-expected Fed moves (2Y minus fed funds)",
                  "NET_LIQ": "Fed net liquidity, vs a year ago (inverted)"},
        "signs": {**{k: s for k, s, _ in GROWTH + INFLATION + RISK}, "FF_CHG6": 1, "POLICY_GAP": 1, "NET_LIQ": -1},
        "lags": {k: (EXTRA_SPECS.get(k) or _ALL[k]).pub_lag_months for k, _, _ in GROWTH + INFLATION + RISK},
        "rules": {"risk_cut": RISK_CUT, "curve_cut_bp": CURVE_CUT, "fed_cut": FED_CUT, "min_z_months": MIN_Z, "z_cap": ZCAP},
        "quad_text": QUAD_TEXT,
    }
    return out


# ---------------------------------------------------------------- how assets did in each regime
ASSETS = {"SPY": "U.S. stocks (SPY)", "TLT": "Long Treasuries (TLT)", "GLD": "Gold (GLD)", "IWM": "Small companies (IWM)"}


def regime_returns(reg: dict, refresh: bool = False) -> dict:
    """Average NEXT-month return of each asset after a month labeled with each regime.

    Uses next month's return because the label is only known at the end of the month.
    """
    months = pd.PeriodIndex(reg["months"], freq="M").to_timestamp("M")
    fwd = {}
    for sym in ASSETS:
        try:
            px = data.monthly_prices(data.fetch_prices(sym, refresh=refresh))
            px.index = px.index + pd.offsets.MonthEnd(0)
            fwd[sym] = (px.shift(-1) / px - 1).mul(100).reindex(months)
        except Exception as e:  # keep going without that asset
            print("FAILED regime asset", sym, e, flush=True)
    out = {"assets": {k: v for k, v in ASSETS.items() if k in fwd}, "groups": {}}
    for key, labels in [("quadrant", reg["quadrant"]), ("risk", reg["risk"]["label"]),
                        ("curve", reg["curve"]["label"]), ("fed", reg["fed"]["label"])]:
        lab = pd.Series(labels, index=months)
        rows = []
        for name in sorted(lab.dropna().unique()):
            sel = lab == name
            row = {"label": name, "months": int(sel.sum())}
            for sym, f in fwd.items():
                v = f[sel].dropna()
                row[sym] = {"avg": round(float(v.mean()), 3) if len(v) else None,
                            "up": round(float((v > 0).mean() * 100), 1) if len(v) else None, "n": int(len(v))}
            rows.append(row)
        out["groups"][key] = rows
    return out
