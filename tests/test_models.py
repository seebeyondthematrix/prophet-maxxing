"""Offline tests with synthetic data (no network)."""
import numpy as np
import pandas as pd

from quant.catalog import Series
from quant.features import build_feature_frame, forward_returns, transform_series
from quant.models import correlation_table, fit_weights, lag_correlations, make_forecast, walk_forward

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
