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
