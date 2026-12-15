"""Offline tests with synthetic data (no network)."""
import numpy as np
import pandas as pd

from quant.catalog import Series
from quant.features import build_feature_frame, forward_returns, transform_series
import statsmodels.api as sm

from quant.models import (correlation_table, fit_weights, hac_slope_p, lag_correlations, make_forecast,
                          walk_forward)

IDX = pd.date_range("2000-01-31", periods=300, freq="ME")


def _synthetic(seed=0):
    rng = np.random.default_rng(seed)
    signal = pd.Series(np.cumsum(rng.normal(0, 1, len(IDX))) * 0.3, index=IDX)
    noise = pd.Series(rng.normal(0, 1, len(IDX)), index=IDX)
    # next month's return depends on this month's signal
    ret = 0.5 + 1.5 * (signal - signal.mean()) / signal.std() + rng.normal(0, 2, len(IDX))
    px = 100 * (1 + pd.Series(ret, index=IDX).shift(1).fillna(0) / 100).cumprod()
    X = pd.DataFrame({"SIG": signal, "NOISE": noise})
    return X, px


def test_publication_lag_shifts_forward():
    raw = pd.Series(range(1, 25), index=pd.date_range("2020-01-01", periods=24, freq="MS"), dtype=float)
    spec = Series("X", "x", "a", "u", "level", 2, "e")
    out = transform_series(raw, spec)
    # January 2020 value becomes usable at end of March 2020
    assert out.index[0] == pd.Timestamp("2020-03-31") and out.iloc[0] == 1


def test_quarterly_is_filled_monthly():
    raw = pd.Series(np.arange(100, 120, dtype=float), index=pd.date_range("2015-01-01", periods=20, freq="QS"))
    spec = Series("G", "g", "a", "u", "yoy", 3, "e")
    out = transform_series(raw, spec)
    assert out.index.freqstr in ("ME", None) and out.isna().sum() == 0
    assert len(out) >= (20 - 4) * 3 - 2


def test_weekly_collapses_to_monthly():
    raw = pd.Series(1.0, index=pd.date_range("2018-01-05", periods=200, freq="W-FRI"))
    out = transform_series(raw, Series("W", "w", "a", "u", "level", 0, "e"))
    assert (out.index == out.index + pd.offsets.MonthEnd(0)).all()


def test_signal_is_found_and_noise_is_not():
    X, px = _synthetic()
    y = forward_returns(px, 1)
    ct = correlation_table(X, y, 1).set_index("series")
    assert ct.loc["SIG", "correlation"] > 0.4 and ct.loc["SIG", "p_value"] < 0.01
    assert abs(ct.loc["NOISE", "correlation"]) < 0.2
    fit = fit_weights(X, y, 1)
    assert fit.weights["SIG"] > 3 * abs(fit.weights["NOISE"])
    assert lag_correlations(X, y, 3).loc["SIG", 0] > lag_correlations(X, y, 3).loc["SIG", 3]


def test_backtest_runs_and_has_no_lookahead():
    X, px = _synthetic()
    bt = walk_forward(X, px, None, horizon=3, min_train=60)
    assert len(bt.table) > 100 and {"Strategy", "Buy and hold"} <= set(bt.stats.columns)
    # Future-only change must not alter past decisions
    X2 = X.copy()
    X2.iloc[-20:] = X2.iloc[-20:] * 50
    bt2 = walk_forward(X2, px, None, horizon=3, min_train=60)
    early = bt.table.index[: len(bt.table) - 25]
    pd.testing.assert_series_equal(bt.table.loc[early, "position"], bt2.table.loc[early, "position"])


def test_forecast_contributions_add_up():
    X, px = _synthetic()
    y = forward_returns(px, 1)
    fit = fit_weights(X, y, 1)
    fc = make_forecast(X, fit.intercept, fit.weights, 2.0)
    assert abs(fit.intercept + fc.contributions.sum() - fc.expected_pct) < 1e-9
    assert fc.low_pct < fc.expected_pct < fc.high_pct and 0 <= fc.prob_up <= 1


def test_build_frame():
    raws = {"A": pd.Series(np.arange(1, 61, dtype=float), index=pd.date_range("2010-01-01", periods=60, freq="MS"))}
    specs = {"A": Series("A", "a", "x", "u", "yoy", 1, "e")}
    df = build_feature_frame(raws, specs)
    assert list(df.columns) == ["A"] and df["A"].notna().sum() > 40


def test_hac_p_matches_statsmodels():
    X, px = _synthetic(3)
    y = forward_returns(px, 3)
    d = pd.concat([X, y.rename("y")], axis=1).dropna()
    mine = hac_slope_p(d[["SIG", "NOISE"]].values, d["y"].values, 3)
    for j, c in enumerate(["SIG", "NOISE"]):
        ref = sm.OLS(d["y"], sm.add_constant(d[c])).fit(cov_type="HAC", cov_kwds={"maxlags": 3}).pvalues.iloc[1]
        assert abs(mine[j] - ref) < 1e-9, (c, mine[j], ref)


def test_significant_only_mode_keeps_signal_and_drops_noise():
    X, px = _synthetic()
    y = forward_returns(px, 1)
    fit = fit_weights(X, y, 1, use=["SIG"])
    assert fit.weights["NOISE"] == 0 and fit.weights["SIG"] > 0
    empty = fit_weights(X, y, 1, use=[])
    assert (empty.weights == 0).all() and abs(empty.intercept - y.dropna().mean()) < 1e-6
    bt = walk_forward(X, px, None, horizon=1, min_train=60, select_p=0.05)
    assert len(bt.table) > 100 and bt.table["inputs_used"].between(0, 2).all()
    assert bt.table["inputs_used"].mean() >= 1  # the real signal is almost always kept


def test_weather_anomaly_removes_seasons():
    idx = pd.date_range("1990-01-01", "2010-12-01", freq="MS")
    season = pd.Series(np.tile(np.arange(12) * 5.0, len(idx) // 12), index=idx)
    raw = season + 1.5  # every month is 1.5 above its usual level
    out = transform_series(raw, Series("T", "t", "a", "u", "anomaly", 1, "e", source="noaa"))
    assert np.allclose(out.values, 0.0)  # constant offset vs. the 1901-2000 normal of the same data
    raw2 = raw.copy()
    raw2[raw2.index.year > 2000] += 2.0
    out2 = transform_series(raw2, Series("T", "t", "a", "u", "anomaly", 1, "e", source="noaa"))
    assert np.allclose(out2[out2.index.year >= 2002].values, 2.0)


def test_lab_compares_on_shared_months_and_price_features():
    from quant.lab import compare, price_features
    X, px = _synthetic()
    pf = price_features(px)
    assert abs(pf["MOM12"].iloc[24] - (px.iloc[24] / px.iloc[12] - 1) * 100) < 1e-9
    assert pf["VOL12"].iloc[:12].isna().all() and pf["VOL12"].iloc[12:].notna().all()
    base = walk_forward(X[["NOISE"]], px, None, horizon=1, min_train=60)
    late = X["SIG"].copy()
    late.iloc[:60] = np.nan  # a candidate with a shorter history
    cand = walk_forward(X[["NOISE"]].assign(SIG=late), px, None, horizon=1, min_train=60)
    a, b = compare(base, cand, 1)
    assert a["months"] == b["months"] == len(cand.table)  # judged on the same months
    assert b["width"] < a["width"]  # the real signal narrows the range


def test_bumpiness_reads_recent_daily_swings_at_month_end():
    import numpy as np
    import pandas as pd
    from quant.lab import bumpiness
    rng = np.random.default_rng(1)
    days = pd.bdate_range("2020-01-01", "2021-12-31")
    # calm year (1% daily moves) then a stormy year (3% daily moves)
    r = np.r_[rng.normal(0, 0.01, 261), rng.normal(0, 0.03, len(days) - 261)]
    px = pd.Series(100 * np.exp(np.cumsum(r)), index=days)
    months = pd.date_range("2020-01-31", "2021-12-31", freq="ME")
    g = bumpiness(px, months)
    assert list(g.index) == list(months)
    calm, stormy = g["2020-06":"2020-12"].mean(), g["2021-06":"2021-12"].mean()
    assert 10 < calm < 22 and 35 < stormy < 60  # annualized %: 1% a day ~ 16, 3% ~ 48


# ---------- Layer 1: required return (anchor) ----------

def test_anchor_hand_calculation():
    from quant.anchor import anchor_series, blume
    assert abs(blume(1.2) - 1.134) < 1e-12
    one = lambda v: pd.Series([v], index=IDX[:1])
    # rf 4%, beta 1.2 (adjusted 1.134), ERP 5%, 6 months: (4 + 1.134*5) * 6/12 = 4.835
    a = anchor_series(one(4.0), one(5.0), one(1.2), 6)
    assert abs(a.iloc[0] - 4.835) < 1e-12
    # a bond-like ticker (beta 0) earns the risk-free rate plus a third of the premium (Blume pull to 1)
    assert abs(anchor_series(one(4.0), one(5.0), one(0.0), 12).iloc[0] - (4 + 0.33 * 5)) < 1e-12


def test_rolling_beta_recovers_planted_beta_and_falls_back_to_group():
    from quant.anchor import fill_with_group, rolling_beta
    rng = np.random.default_rng(5)
    m = rng.normal(0.8, 4, len(IDX))
    a = 0.2 + 1.5 * m + rng.normal(0, 1, len(IDX))
    mkt = pd.Series(100 * np.cumprod(1 + m / 100), index=IDX)
    px = pd.Series(100 * np.cumprod(1 + a / 100), index=IDX)
    b = rolling_beta(px, mkt)
    assert b.iloc[:35].isna().all() and b.iloc[36:].notna().all()   # needs 36 months of returns
    assert abs(b.iloc[-1] - 1.5) < 0.15
    young = px.copy(); young.iloc[:250] = np.nan                       # only 50 months of history
    bb = {"OLD": b, "YOUNG": rolling_beta(young, mkt)}
    filled, src = fill_with_group(bb, {"OLD": "stock", "YOUNG": "stock"}, IDX)
    t = IDX[260]
    assert src["YOUNG"][t] == "group" and filled["YOUNG"][t] == b[t]
    assert src["OLD"][t] == "own"


def test_erp_point_in_time_splice():
    from quant.anchor import erp_point_in_time
    months = pd.date_range("2007-01-31", "2009-03-31", freq="ME")
    annual = pd.Series([0.05, 0.06, 0.07], index=[2006, 2007, 2008])
    monthly = pd.Series([0.042, 0.045], index=pd.to_datetime(["2008-09-01", "2008-10-01"]))
    e = erp_point_in_time(monthly, annual, months)
    assert e["2007-01-31"] == 5.0                      # 2006 year-end value, public end of Jan 2007
    assert e["2007-12-31"] == 5.0 and e["2008-01-31"] == 6.0
    assert e["2008-08-31"] == 6.0 and e["2008-09-30"] == 4.2   # monthly series takes over
    assert e["2009-02-28"] == 4.5                      # 2008 annual value is ignored once monthly exists
    assert erp_point_in_time(None, None, months).isna().all()  # caller then uses the 4.5% fallback


def test_anchor_has_no_lookahead():
    """Delaying when an input becomes public, or changing anything after month t, never changes
    the anchor or the replay forecasts made before t."""
    from quant.anchor import anchor_series, erp_point_in_time, rolling_beta
    X, px = _synthetic()
    rng = np.random.default_rng(9)
    mkt = px * np.exp(np.cumsum(rng.normal(0, 0.02, len(IDX))))
    rf = pd.Series(2 + np.sin(np.arange(len(IDX)) / 20), index=IDX)
    annual = pd.Series(np.linspace(0.04, 0.06, 30), index=range(1975, 2005))
    monthly = pd.Series(np.linspace(0.05, 0.04, 120), index=pd.date_range("2008-09-01", periods=120, freq="MS"))

    def run(px_, mkt_, rf_, monthly_):
        anc = anchor_series(rf_, erp_point_in_time(monthly_, annual, IDX), rolling_beta(px_, mkt_).reindex(IDX), 3)
        return anc, walk_forward(X, px_, None, horizon=3, min_train=60, anchor=anc).table["predicted_%"]

    a0, p0 = run(px, mkt, rf, monthly)
    cut = IDX[200]
    late_mkt, late_rf = mkt.copy(), rf.copy()
    late_mkt[late_mkt.index > cut] *= 1.7
    late_rf[late_rf.index > cut] += 3
    late_monthly = monthly.copy()
    late_monthly.index = late_monthly.index + pd.offsets.MonthBegin(2)   # published two months later
    a1, p1 = run(px, late_mkt, late_rf, monthly)
    early = a0.index[a0.index <= cut]
    pd.testing.assert_series_equal(a0[early], a1[early])
    pe = p0.index[p0.index <= cut - pd.offsets.MonthEnd(3)]
    pd.testing.assert_series_equal(p0[pe], p1[pe])
    a2, _ = run(px, mkt, rf, late_monthly)
    before = a0.index[a0.index < pd.Timestamp("2008-09-30")]
    pd.testing.assert_series_equal(a0[before], a2[before])   # later publication can't move earlier values


def test_replay_with_no_inputs_equals_anchor():
    X, px = _synthetic()
    anc = pd.Series(np.linspace(1, 3, len(IDX)), index=IDX)
    noise = X[["NOISE"]] * 0 + np.random.default_rng(2).normal(0, 1, (len(IDX), 1)) * 1e-9
    bt = walk_forward(noise, px, None, horizon=3, min_train=60, select_p=1e-12, anchor=anc)  # nothing passes
    assert (bt.table["inputs_used"] == 0).all()
    assert np.allclose(bt.table["predicted_%"], anc.reindex(bt.table.index))
    fit = fit_weights(X, forward_returns(px, 3), 3, anchor=anc, use=[])
    assert fit.intercept == 0 and (fit.weights == 0).all()
    assert abs(fit.past_avg - forward_returns(px, 3).dropna().mean()) < 1e-9   # kept for reference only


def test_call_thresholds_scale_with_horizon():
    from quant.anchor import call_for
    assert call_for(2.0, 12) == "Overweight" and call_for(1.99, 12) == "Market weight"
    assert call_for(-2.0, 12) == "Underweight"
    assert call_for(0.5, 3) == "Overweight" and call_for(0.49, 3) == "Market weight"   # 2 * 3/12
    assert call_for(float("nan"), 6) == "n/a"
