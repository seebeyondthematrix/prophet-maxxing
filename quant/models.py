"""Statistics: correlations, fitted weights, walk-forward backtest, forecast.

Notes on honesty:
- Forward returns over several months overlap, which makes ordinary p-values
  look better than they are. We use Newey-West (HAC) standard errors.
- The backtest only fits on data whose outcome was already known at the time,
  and inputs are standardized with expanding (past-only) means.
- "Significant only" mode drops inputs whose link to returns fails a p < 0.05
  test. In the backtest that test is re-run every month on past data only, so
  choosing inputs never peeks at the future.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd
import statsmodels.api as sm
from scipy.stats import norm

from .features import expanding_zscore, forward_returns, full_zscore


# ---------- correlations ----------

def correlation_table(X: pd.DataFrame, y: pd.Series, horizon: int) -> pd.DataFrame:
    rows = []
    for c in X.columns:
        d = pd.concat([X[c], y], axis=1).dropna()
        if len(d) < 24:
            continue
        r = d.iloc[:, 0].corr(d.iloc[:, 1])
        zx = (d.iloc[:, 0] - d.iloc[:, 0].mean()) / d.iloc[:, 0].std()
        res = sm.OLS(d.iloc[:, 1], sm.add_constant(zx)).fit(
            cov_type="HAC", cov_kwds={"maxlags": max(horizon, 1)})
        rows.append({"series": c, "correlation": r, "r_squared": r * r,
                     "p_value": float(res.pvalues.iloc[1]), "months": len(d),
                     "from": d.index.min().date(), "to": d.index.max().date()})
    out = pd.DataFrame(rows)
    return out.sort_values("correlation", key=np.abs, ascending=False) if len(out) else out


def lag_correlations(X: pd.DataFrame, y: pd.Series, max_lag: int = 12) -> pd.DataFrame:
    """Correlation of the input from `lag` months earlier with the forward return."""
    out = {}
    for c in X.columns:
        out[c] = [X[c].shift(lag).corr(y) for lag in range(max_lag + 1)]
    return pd.DataFrame(out, index=pd.Index(range(max_lag + 1), name="lag_months")).T


def rolling_correlation(x: pd.Series, y: pd.Series, window: int = 60) -> pd.Series:
    d = pd.concat([x, y], axis=1).dropna()
    return d.iloc[:, 0].rolling(window).corr(d.iloc[:, 1])


def hac_slope_t(Z: np.ndarray, y: np.ndarray, lags: int) -> np.ndarray:
    """t-stat of the slope in y = a + b*z, run separately for each column of Z.

    Newey-West (Bartlett kernel) standard errors; the same numbers statsmodels
    gives for OLS(...).fit(cov_type="HAC", maxlags=lags). Mirrored in site/engine.js.
    """
    Z = np.asarray(Z, float)
    y = np.asarray(y, float)
    zc = Z - Z.mean(axis=0)
    sxx = (zc ** 2).sum(axis=0)
    b = (zc * (y - y.mean())[:, None]).sum(axis=0) / sxx
    u = (y - y.mean())[:, None] - b * zc
    psi = zc * u
    s = (psi ** 2).sum(axis=0)
    for lag in range(1, lags + 1):
        s = s + 2 * (1 - lag / (lags + 1)) * (psi[lag:] * psi[:-lag]).sum(axis=0)
    return b / (np.sqrt(s) / sxx)


def hac_slope_p(Z: np.ndarray, y: np.ndarray, lags: int) -> np.ndarray:
    """Two-sided p-value for hac_slope_t (normal approximation, as statsmodels uses)."""
    return 2 * norm.sf(np.abs(hac_slope_t(Z, y, lags)))


def critical_t(p: float) -> float:
    """|t| above this value means p < `p`. Comparing t-stats (not p-values) keeps Python
    and the browser exactly in step, since the browser has no exact normal CDF."""
    return round(float(norm.isf(p / 2)), 6)  # rounded the same way data.json stores it


# ---------- weights ----------

@dataclass
class Fit:
    intercept: float
    weights: pd.Series         # per 1 standard deviation of each input, in % return
    t_stats: pd.Series
    r_squared: float
    months: int
    resid_sd: float
    past_avg: float = float("nan")   # the ticker's own average return over the fit months (reference only)


def _ridge(Z: np.ndarray, y: np.ndarray, alpha: float) -> tuple[float, np.ndarray]:
    ym = y.mean()
    zm = Z.mean(axis=0)
    Zc, yc = Z - zm, y - ym
    n, k = Zc.shape
    beta = np.linalg.solve(Zc.T @ Zc + alpha * n * np.eye(k), Zc.T @ yc)
    return float(ym - zm @ beta), beta


def fit_weights(X: pd.DataFrame, y: pd.Series, horizon: int, alpha: float = 0.1,
                use: list[str] | None = None, anchor: pd.Series | None = None) -> Fit:
    """Ridge fit on standardized inputs. With `use`, only those inputs get a weight (others are 0).

    With `anchor` (the required return), the target is return - anchor and there is no free
    intercept: forecast = anchor + intercept + sum(weight * z), where intercept = -mean(z)*weights
    (so "everything at its usual level" means forecast = anchor). The ticker's own past average
    then plays no part; `past_avg` keeps it for reference."""
    Z = full_zscore(X)
    yy = y if anchor is None else (y - anchor.reindex(y.index))
    d = pd.concat([Z, yy.rename("_y"), y.rename("_raw")], axis=1).dropna()
    Zm, yv = d[X.columns].values, d["_y"].values
    cols = [i for i, c in enumerate(X.columns) if use is None or c in use]
    beta = np.zeros(len(X.columns))
    if cols:
        b0, beta[cols] = _ridge(Zm[:, cols], yv, alpha)
    else:  # nothing passed the test: fall back to the average return
        b0 = float(yv.mean())
    if anchor is not None:
        b0 = b0 - float(yv.mean())   # = -mean(z)·beta; 0 when nothing passed
    pred = b0 + Zm @ beta
    ss_res = float(((yv - pred) ** 2).sum())
    ss_tot = float(((yv - (yv.mean() if anchor is None else 0)) ** 2).sum())
    ols = sm.OLS(yv, sm.add_constant(Zm)).fit(cov_type="HAC", cov_kwds={"maxlags": max(horizon, 1)})
    return Fit(b0, pd.Series(beta, index=X.columns), pd.Series(ols.tvalues[1:], index=X.columns),
               1 - ss_res / ss_tot if ss_tot else float("nan"), len(d),
               float(np.sqrt(ss_res / max(len(d) - len(cols) - 1, 1))), float(d["_raw"].mean()))


# ---------- backtest ----------

@dataclass
class Backtest:
    table: pd.DataFrame        # monthly: prediction, position, returns, equity curves
    stats: pd.DataFrame        # strategy vs buy-and-hold summary
    oos_error_sd: float        # spread of out-of-sample prediction errors


def walk_forward(X: pd.DataFrame, px_m: pd.Series, cash_rate_m: pd.Series | None, horizon: int,
                 alpha: float = 0.1, min_train: int = 60,
                 manual: tuple[float, pd.Series] | None = None,
                 select_p: float | None = None, anchor: pd.Series | None = None) -> Backtest:
    """Each month, fit only on history whose outcome is already known, then decide.

    Position: fully invested when the predicted return beats cash over the
    horizon, otherwise in T-bills. P&L is booked monthly. With `select_p`, each
    month keeps only the inputs whose link passed p < select_p on that month's
    training data. With `anchor` (required return per month, known at that month), the
    weights are learned on return - anchor with no free intercept, and each prediction is
    anchor + the economy's push (see fit_weights). Mirrored in site/engine.js
    (tests/check_engine.js checks it).
    """
    y = forward_returns(px_m, horizon)
    r1 = forward_returns(px_m, 1)
    Zx = expanding_zscore(X)
    cash = (cash_rate_m.reindex(px_m.index).ffill() / 12) if cash_rate_m is not None else pd.Series(0.0, index=px_m.index)
    dates = Zx.dropna().index.intersection(px_m.index)
    if anchor is not None:
        dates = dates[anchor.reindex(dates).notna().values]
    av = anchor.reindex(dates).values if anchor is not None else np.zeros(len(dates))
    Zv = Zx.loc[dates, X.columns].values
    yv = y.reindex(dates).values
    r1v = r1.reindex(dates).values
    cv = cash.reindex(dates).values
    k = Zv.shape[1]
    rows = []
    for i, t in enumerate(dates):
        if np.isnan(r1v[i]):
            continue
        used = list(range(k))
        if manual is None:
            known = np.arange(max(i - horizon + 1, 0))  # outcome of month s known at t if s+h <= t
            known = known[~np.isnan(yv[known])]
            if len(known) < min_train:
                continue
            Ztr, ytr = Zv[known], yv[known] - av[known]
            if select_p is not None:
                tcrit = critical_t(select_p)
                used = [int(j) for j in np.flatnonzero(np.abs(hac_slope_t(Ztr, ytr, max(horizon, 1))) > tcrit)]
            beta = np.zeros(k)
            if used:
                b0, beta[used] = _ridge(Ztr[:, used], ytr, alpha)
                if anchor is not None:
                    b0 = b0 - float(ytr.mean())
            else:
                b0 = 0.0 if anchor is not None else float(ytr.mean())
        else:
            if i < min_train:
                continue
            b0, beta = manual[0], manual[1].reindex(X.columns).fillna(0).values
        pred = float(av[i]) + b0 + float(Zv[i] @ beta)
        hurdle = float(cv[i]) * horizon
        pos = 1.0 if pred > hurdle else 0.0
        rows.append({"date": t, "predicted_%": pred, "actual_%": yv[i], "position": pos,
                     "asset_1m_%": r1v[i], "cash_1m_%": float(cv[i]), "inputs_used": len(used)})
    tab = pd.DataFrame(rows).set_index("date") if rows else pd.DataFrame()
    if tab.empty:
        return Backtest(tab, pd.DataFrame(), float("nan"))
    tab["strategy_1m_%"] = tab["position"] * tab["asset_1m_%"] + (1 - tab["position"]) * tab["cash_1m_%"]
    tab["strategy_growth"] = (1 + tab["strategy_1m_%"] / 100).cumprod()
    tab["buy_hold_growth"] = (1 + tab["asset_1m_%"] / 100).cumprod()
    err = (tab["actual_%"] - tab["predicted_%"]).dropna()
    hit = (np.sign(tab["predicted_%"] - tab["cash_1m_%"] * horizon)
           == np.sign(tab["actual_%"] - tab["cash_1m_%"] * horizon)).loc[tab["actual_%"].notna()].mean()
    stats = pd.DataFrame({
        "Strategy": _perf(tab["strategy_1m_%"], tab["cash_1m_%"]),
        "Buy and hold": _perf(tab["asset_1m_%"], tab["cash_1m_%"]),
    })
    stats.loc["Direction hit rate"] = [hit, np.nan]
    stats.loc["Time invested"] = [tab["position"].mean(), 1.0]
    return Backtest(tab, stats, float(err.std()))


def _perf(r_pct: pd.Series, cash_pct: pd.Series) -> pd.Series:
    r = r_pct / 100
    n = len(r)
    growth = (1 + r).prod()
    cagr = growth ** (12 / n) - 1 if n else np.nan
    vol = r.std() * np.sqrt(12)
    excess = r - cash_pct / 100
    sharpe = excess.mean() / excess.std() * np.sqrt(12) if excess.std() else np.nan
    curve = (1 + r).cumprod()
    mdd = (curve / curve.cummax() - 1).min()
    return pd.Series({"Annual return": cagr, "Volatility": vol, "Sharpe ratio": sharpe,
                      "Worst drawdown": mdd, "Months": n})


# ---------- forecast ----------

@dataclass
class Forecast:
    as_of: pd.Timestamp
    expected_pct: float
    low_pct: float
    high_pct: float
    prob_up: float
    contributions: pd.Series


def make_forecast(X: pd.DataFrame, intercept: float, weights: pd.Series, error_sd: float,
                  anchor_now: float = 0.0) -> Forecast:
    Z = full_zscore(X).ffill(limit=2).dropna()
    last = Z.iloc[-1]
    contrib = last * weights.reindex(last.index).fillna(0)
    exp = anchor_now + intercept + float(contrib.sum())
    sd = error_sd if np.isfinite(error_sd) and error_sd > 0 else float("nan")
    z80 = norm.ppf(0.9)
    return Forecast(Z.index[-1], exp, exp - z80 * sd, exp + z80 * sd,
                    float(1 - norm.cdf(0, loc=exp, scale=sd)) if np.isfinite(sd) else float("nan"),
                    contrib.sort_values(key=np.abs, ascending=False))
