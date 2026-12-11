"""Pull fresh data, compute the statistics, and write the static site's data.

Usage:  python build.py            (re-downloads everything)
        python build.py --cached   (reuse files in data/cache, for quick local edits)

Output: site/data.json plus site/raw/*.csv (the files exactly as downloaded).
"""
from __future__ import annotations

import json
from dataclasses import replace
import math
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

from quant import data
from quant.catalog import CASH_SERIES, STARTER_SERIES, TRANSFORMS, custom_series
from quant.features import build_feature_frame, forward_returns, transform_series
from quant.glossary import HELP
from quant.models import correlation_table, fit_weights, walk_forward

ROOT = Path(__file__).resolve().parent
SITE = ROOT / "site"


def _clean(v):
    if isinstance(v, (float, np.floating)):
        return None if not math.isfinite(float(v)) else round(float(v), 6)
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    if isinstance(v, (pd.Timestamp,)):
        return v.strftime("%Y-%m-%d")
    return v


def _aligned(s: pd.Series | None, months: pd.DatetimeIndex) -> list:
    if s is None:
        return [None] * len(months)
    return [None if pd.isna(v) else float(v) for v in s.reindex(months).values]


def main(refresh: bool = True) -> dict:
    cfg = json.loads((ROOT / "config.json").read_text())
    specs = {s.fred_id: s for s in STARTER_SERIES}
    for e in cfg.get("extra_fred_series", []):
        s = custom_series(e["id"], e.get("transform", "yoy"), int(e.get("pub_lag_months", 1)), e.get("name", ""))
        if e.get("agency"):
            s = replace(s, agency=e["agency"], agency_url=e.get("agency_url", s.agency_url),
                        plain_english=e.get("plain", s.plain_english))
        specs[s.fred_id] = s

    errors: list[str] = []
    raws = {}
    for k, s in specs.items():
        try:
            raws[k] = data.fetch_fred(s, refresh=refresh)
            print("ok", k, flush=True)
        except Exception as e:  # keep going; report on the page
            errors.append(f"{k}: {e}")
            print("FAILED", k, e, flush=True)
    cash_raw = data.fetch_fred(CASH_SERIES, refresh=refresh)
    specs = {k: specs[k] for k in raws}

    start = pd.Timestamp(f"{int(cfg['analysis_start_year'])}-01-01")
    X = build_feature_frame(raws, specs)
    X = X[X.index >= start]
    months = X.index
    cash_m = transform_series(cash_raw, CASH_SERIES)

    log = data.pull_log().set_index("key")

    def pulled(key):
        return {c: (log.loc[key, c] if key in log.index else None)
                for c in ["pulled_at_utc", "first_obs", "last_obs", "rows", "url"]}

    series_meta = []
    for k, s in list(specs.items()) + [(CASH_SERIES.fred_id, CASH_SERIES)]:
        raw = raws.get(k, cash_raw if k == CASH_SERIES.fred_id else None)
        series_meta.append({
            "id": k, "name": s.name, "agency": s.agency, "agency_url": s.agency_url,
            "fred_url": s.fred_url, "csv_url": s.csv_url, "frequency": s.frequency,
            "transform": s.transform, "transform_text": TRANSFORMS[s.transform],
            "pub_lag_months": s.pub_lag_months, "plain": s.plain_english,
            "raw_file": f"raw/{k}.csv", "latest_raw_value": float(raw.iloc[-1]),
            "latest_raw_date": raw.index[-1].strftime("%Y-%m-%d"),
            "is_input": k != CASH_SERIES.fred_id, **pulled(k)})

    targets, stats = [], {}
    for sym, (group, label) in cfg["targets"].items():
        try:
            px_raw = data.fetch_prices(sym, refresh=refresh)
            px_m = data.monthly_prices(px_raw)
            print("ok", sym, flush=True)
        except Exception as e:
            errors.append(f"{sym}: {e}")
            print("FAILED", sym, e, flush=True)
            continue
        px_m = px_m[px_m.index >= start]
        targets.append({"symbol": sym, "group": group, "label": label,
                        "source_url": f"https://finance.yahoo.com/quote/{sym}/history",
                        "raw_file": f"raw/PX_{sym}.csv", "prices": _aligned(px_m, months),
                        "latest_raw_value": float(px_raw.iloc[-1]),
                        **pulled(f"PX_{sym}")})
        stats[sym] = {}
        for h in cfg["horizons"]:
            y = forward_returns(px_m, h)
            ct = correlation_table(X, y, h)
            fit = fit_weights(X, y, h, cfg["ridge_alpha"])
            bt = walk_forward(X, px_m, cash_m, h, cfg["ridge_alpha"])
            stats[sym][str(h)] = {
                "corr": ct.drop(columns=["from", "to"]).to_dict(orient="records"),
                "fit": {"intercept": fit.intercept, "weights": fit.weights.to_dict(),
                        "t_stats": fit.t_stats.to_dict(), "r_squared": fit.r_squared,
                        "months": fit.months, "resid_sd": fit.resid_sd},
                # Python's own backtest result; the page recomputes it live and checks it matches.
                "check": {"strategy_cagr": float(bt.stats.loc["Annual return", "Strategy"]) if len(bt.stats) else None,
                          "oos_error_sd": bt.oos_error_sd, "months": int(len(bt.table))},
            }

    SITE.mkdir(exist_ok=True)
    raw_dir = SITE / "raw"
    shutil.rmtree(raw_dir, ignore_errors=True)
    raw_dir.mkdir()
    for f in data.CACHE_DIR.glob("*.csv"):
        shutil.copy(f, raw_dir / f.name)

    out = {
        "built_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "analysis_start": start.strftime("%Y-%m"),
        "ridge_alpha": cfg["ridge_alpha"], "horizons": cfg["horizons"],
        "months": [m.strftime("%Y-%m") for m in months],
        "inputs": list(X.columns),
        "X": {c: _aligned(X[c], months) for c in X.columns},
        "cash_rate": _aligned(cash_m.reindex(months).ffill(), months),
        "series": series_meta, "targets": targets, "stats": stats,
        "glossary": HELP, "errors": errors,
    }
    (SITE / "data.json").write_text(json.dumps(_clean(out), separators=(",", ":")))
    print(f"wrote site/data.json ({(SITE / 'data.json').stat().st_size // 1024} KB), "
          f"{len(targets)} targets, {len(X.columns)} inputs, {len(errors)} errors")
    return out


if __name__ == "__main__":
    main(refresh="--cached" not in sys.argv)
