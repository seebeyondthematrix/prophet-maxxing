"""Variable Lab: score candidate inputs by what they do to honest backtests.

For each candidate we rerun the walk-forward backtest with the candidate added to the
normal inputs and compare it with the plain model ON THE SAME MONTHS (a candidate with
a shorter history would otherwise be judged on a different period). Mirrors the
browser's Engine.compare in site/engine.js.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .models import Backtest, hac_slope_p

Z80 = 1.2815515655446004


def price_features(px: pd.Series) -> dict[str, pd.Series]:
    """MOM12 and VOL12 from month-end prices already aligned to the analysis months."""
    r = px.pct_change(fill_method=None)
    return {"MOM12": (px / px.shift(12) - 1) * 100,
            "VOL12": r.rolling(12).std() * np.sqrt(12) * 100}


def _score(tab: pd.DataFrame, keep: pd.Index, h: int) -> dict:
    t = tab.loc[keep]
    a = t.dropna(subset=["actual_%"])
    err = a["actual_%"] - a["predicted_%"]
    hurdle = a["cash_1m_%"] * h
    hit = float((np.sign(a["predicted_%"] - hurdle) == np.sign(a["actual_%"] - hurdle)).mean()) if len(a) else np.nan
    r = t["strategy_1m_%"] / 100
    cagr = float((1 + r).prod() ** (12 / len(r)) - 1) if len(r) else np.nan
    return {"width": float(2 * Z80 * err.std()), "hit": hit, "cagr": cagr, "months": int(len(t))}


def compare(base: Backtest, cand: Backtest, h: int) -> tuple[dict, dict] | None:
    if base.table.empty or cand.table.empty:
        return None
    keep = base.table.index.intersection(cand.table.index)
    if len(keep) < 24:
        return None
    return _score(base.table, keep, h), _score(cand.table, keep, h)


def link(x: pd.Series, y: pd.Series, h: int) -> tuple[float, float]:
    """Correlation and Newey-West p-value of a candidate with forward returns."""
    d = pd.concat([x, y], axis=1).dropna()
    if len(d) < 24:
        return np.nan, np.nan
    return float(d.iloc[:, 0].corr(d.iloc[:, 1])), float(hac_slope_p(d.iloc[:, [0]].values, d.iloc[:, 1].values, max(h, 1))[0])
