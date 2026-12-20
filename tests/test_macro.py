"""Tests for the Macro tab math: yield decomposition and regime labels."""
import json

import numpy as np
import pandas as pd

from quant import macro


def _curve(n=700, seed=0):
    rng = np.random.default_rng(seed)
    idx = pd.bdate_range("2010-01-01", periods=n)
    level = np.cumsum(rng.normal(0, 0.05, n))
    slope = np.cumsum(rng.normal(0, 0.02, n))
    cols = {}
    for lab, load in zip(macro.CURVE_LABELS, [-1.0, -0.4, 0.1, 0.5, 0.9]):
        cols[lab] = 3 + level + load * slope + rng.normal(0, 0.005, n)
    return pd.DataFrame(cols, index=idx)


def test_decomposition_pieces_add_up_and_beta_is_point_in_time():
    c = _curve()
    d = macro.decompose(c, est_days=250)
    n = len(d["dates"])
    assert n == len(c) - 251
    y = np.array(d["yields"]["10Y"])
    dy = np.diff(np.concatenate([[d["y0"]["10Y"]], y])) * 100
    t = d["tenors"]["10Y"]
    # straight / beta / factor pieces: total = sum of pieces by construction, own = remainder
    own = dy - np.array(t["short"]) - np.array(t["tp"])
    assert np.isfinite(own).all()
    # the two factors should explain most of a curve built from level and slope
    assert np.abs(own).mean() < 0.25 * np.abs(dy).mean()
    # changing a FUTURE day must not change earlier contributions (no look-ahead)
    c2 = c.copy()
    c2.iloc[-1] += 1.0
    d2 = macro.decompose(c2, est_days=250)
    assert d2["tenors"]["10Y"]["beta"][:-1] == t["beta"][:-1]
    assert d2["tenors"]["10Y"]["short"][:-1] == t["short"][:-1]
    assert d2["tenors"]["10Y"]["tp"][:-1] == t["tp"][:-1]
    json.dumps(d, allow_nan=False)


def test_factor_model_coefficients():
    rng = np.random.default_rng(1)
    ref = rng.normal(0, 5, 2000)
    long_own = rng.normal(0, 3, 2000)
    lng = 0.6 * ref + long_own
    ten = 0.8 * ref + 0.5 * long_own + rng.normal(0, 0.5, 2000)
    k, b1, b2 = macro._factor_coefs(np.cov(np.vstack([ref, lng, ten])))
    assert abs(k - 0.6) < 0.05 and abs(b2 - 0.5) < 0.05
    # factor 2 is uncorrelated with the reference, so b1 is the plain beta (0.8 + 0.5 x 0 own part)
    assert abs(b1 - np.cov(ten, ref)[0, 1] / ref.var(ddof=1)) < 1e-9
    # the long end itself loads exactly 1 on its own factor
    assert abs(macro._factor_coefs(np.cov(np.vstack([ref, lng, lng])))[2] - 1.0) < 1e-9


def _monthly_fetch(series):
    def fetch(fid):
        return series[fid]
    return fetch


def test_regime_labels_follow_the_rules():
    idx = pd.date_range("1995-01-01", "2024-12-01", freq="MS")
    n = len(idx)
    t = np.arange(n)
    wave = np.sin(t / 9.0)
    fake = {}
    for fid, _, _ in macro.GROWTH + macro.INFLATION:
        fake[fid] = pd.Series(100 * np.exp(0.002 * t) * (1 + 0.02 * wave), index=idx)
    for fid in ["CFNAI", "GACDFSA066MSFRBPHI", "MICH", "T5YIE"]:
        fake[fid] = pd.Series(wave, index=idx)
    daily = pd.bdate_range("1995-01-01", "2024-12-31")
    for fid, _, _ in macro.RISK:
        fake[fid] = pd.Series(np.sin(np.arange(len(daily)) / 200.0), index=daily)
    fake["DGS2"] = pd.Series(3 + np.sin(np.arange(len(daily)) / 150.0), index=daily)
    fake["DGS10"] = pd.Series(4 + 0.5 * np.sin(np.arange(len(daily)) / 150.0), index=daily)
    fake["DFF"] = pd.Series(2 + np.sin(np.arange(len(daily)) / 300.0), index=daily)
    fake["POLICY_GAP"] = fake["DGS2"] - fake["DFF"]
    fake["NET_LIQ"] = pd.Series(1000 + np.arange(len(daily)) * 0.5, index=daily)
    r = macro.regimes(fetch=_monthly_fetch(fake), start="2000-01-31")
    rules = r["rules"]
    for i, m in enumerate(r["months"]):
        g, f = r["growth"]["dir"][i], r["inflation"]["dir"][i]
        if g is not None and f is not None:
            want = macro.QUADRANTS[(1 if g >= 0 else -1, 1 if f >= 0 else -1)]
            assert r["quadrant"][i] == want
        s = r["risk"]["score"][i]
        if s is not None:
            assert r["risk"]["label"][i] == ("Risk-off" if s > rules["risk_cut"] else "Risk-on" if s < -rules["risk_cut"] else "Neutral")
        sc, lv = r["curve"]["slope_chg"][i], r["curve"]["level_chg"][i]
        if sc is not None and abs(sc) >= rules["curve_cut_bp"]:
            assert r["curve"]["label"][i].endswith("steepener" if sc > 0 else "flattener")
            assert r["curve"]["label"][i].startswith("Bull" if lv < 0 else "Bear")
    assert set(filter(None, r["quadrant"])) <= set(macro.QUADRANTS.values())
    json.dumps(r, allow_nan=False)


def test_zscore_uses_only_the_past():
    s = pd.Series(np.arange(60, dtype=float), index=pd.date_range("2000-01-31", periods=60, freq="ME"))
    z1 = macro._z(s)
    s2 = s.copy()
    s2.iloc[-1] = 1e6
    z2 = macro._z(s2)
    pd.testing.assert_series_equal(z1.iloc[:-1], z2.iloc[:-1])
