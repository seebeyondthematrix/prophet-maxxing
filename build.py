"""Pull fresh data, compute the statistics, and write the static site's data.

Usage:  python build.py            (re-downloads everything)
        python build.py --cached   (reuse files in data/cache, for quick local edits)

Output: site/data.json (shared data + the list of targets), site/t/<SYMBOL>.json
(one file per target, loaded when you pick it) and site/raw/*.csv (the files
exactly as downloaded).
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
from quant.anchor import anchor_series, blume, call_for, erp_point_in_time, fill_with_group, horizon_rf, rolling_beta
from quant.catalog import (CASH_SERIES, GS1_SERIES, LAB_CANDIDATES, PRICE_CANDIDATES, STARTER_SERIES, THEMES, TRANSFORMS,
                           WEATHER_SERIES, custom_series)
from quant.features import build_feature_frame, forward_returns, transform_series
from quant.glossary import HELP
from quant.lab import bumpiness, compare as lab_compare, link as lab_link, price_features, price_vs_history
from quant.models import correlation_table, critical_t, fit_weights, make_forecast, walk_forward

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


def _round6(s: pd.Series | pd.DataFrame):
    """Round exactly like data.json does, so Python computes on the numbers the browser sees."""
    f = lambda v: v if pd.isna(v) else round(float(v), 6)
    return s.map(f) if isinstance(s, pd.DataFrame) else s.map(f)


def _aligned(s: pd.Series | None, months: pd.DatetimeIndex) -> list:
    if s is None:
        return [None] * len(months)
    return [None if pd.isna(v) else float(v) for v in s.reindex(months).values]


GROUPS = {"index": "Indexes", "sector": "Sectors", "industry": "Industries", "intl": "International",
          "bond": "Bonds", "commodity": "Commodities", "fund": "Other funds", "stock": "Stocks"}


def _fit_json(fit) -> dict:
    return {"intercept": fit.intercept, "weights": fit.weights.to_dict(), "t_stats": fit.t_stats.to_dict(),
            "r_squared": fit.r_squared, "months": fit.months, "resid_sd": fit.resid_sd, "past_avg": fit.past_avg}


def _last(s: pd.Series):
    s = s.dropna()
    return float(s.iloc[-1]) if len(s) else float("nan")


def _check_json(bt) -> dict:
    return {"strategy_cagr": float(bt.stats.loc["Annual return", "Strategy"]) if len(bt.stats) else None,
            "oos_error_sd": bt.oos_error_sd, "months": int(len(bt.table))}


def main(refresh: bool = True) -> dict:
    cfg = json.loads((ROOT / "config.json").read_text())
    select_p = float(cfg.get("select_p", 0.05))
    specs = {s.fred_id: s for s in STARTER_SERIES}
    for e in cfg.get("extra_fred_series", []):
        s = custom_series(e["id"], e.get("transform", "yoy"), int(e.get("pub_lag_months", 1)), e.get("name", ""))
        if e.get("agency"):
            s = replace(s, agency=e["agency"], agency_url=e.get("agency_url", s.agency_url),
                        plain_english=e.get("plain", s.plain_english))
        specs[s.fred_id] = s
    for w in cfg.get("weather_inputs", []):
        s = WEATHER_SERIES[w]
        specs[s.fred_id] = s
    promoted = set(cfg.get("promoted", []))
    lab_specs = {}
    for cat, s in LAB_CANDIDATES:
        if s.fred_id in promoted:
            specs[s.fred_id] = s          # promoted: a normal model input from now on
        else:
            lab_specs[s.fred_id] = (cat, s)

    errors: list[str] = []
    raws = {}
    for k, s in specs.items():
        try:
            raws[k] = data.fetch_series(s, refresh=refresh)
            print("ok", k, flush=True)
        except Exception as e:  # keep going; report on the page
            errors.append(f"{k}: {e}")
            print("FAILED", k, e, flush=True)
    cash_raw = data.fetch_fred(CASH_SERIES, refresh=refresh)
    gs1_raw = data.fetch_fred(GS1_SERIES, refresh=refresh)
    erp_monthly, erp_annual = data.fetch_damodaran_erp(refresh=refresh)
    specs = {k: specs[k] for k in raws}
    lab_raws = {}
    for k, (cat, s) in lab_specs.items():
        try:
            lab_raws[k] = data.fetch_series(s, refresh=refresh)
            print("ok lab", k, flush=True)
        except Exception as e:
            errors.append(f"Lab {k}: {e}")
            print("FAILED lab", k, e, flush=True)

    start = pd.Timestamp(f"{int(cfg['analysis_start_year'])}-01-01")
    X = build_feature_frame(raws, specs)
    X = _round6(X[X.index >= start])
    months = X.index
    cash_m = _round6(transform_series(cash_raw, CASH_SERIES))
    # ---- layer 1: required return (anchor) ingredients, each as public at month t ----
    gs1_m = _round6(transform_series(gs1_raw, GS1_SERIES))
    rf = {h: _round6(v) for h, v in horizon_rf(cash_m, gs1_m, months).items()}
    erp = erp_point_in_time(erp_monthly, erp_annual, months)
    erp_kind = "damodaran"
    if erp.isna().all():
        erp_kind = "fallback"
        erp = pd.Series(float(cfg.get("erp_fallback", 4.5)), index=months)
        errors.append("Damodaran equity risk premium unavailable: using a constant 4.5%")
    erp = _round6(erp.ffill())
    call_cfg = {"over": float(cfg.get("call", {}).get("over", 2)), "under": float(cfg.get("call", {}).get("under", -2))}
    lab_X = {k: _round6(transform_series(r, lab_specs[k][1]).reindex(months)) for k, r in lab_raws.items()}
    lab_X = {k: v for k, v in lab_X.items() if v.notna().sum() >= 60}

    symbols = list(cfg["targets"])
    fresh = data.prefetch_prices(symbols) if refresh else set()
    print(f"batch-downloaded {len(fresh)}/{len(symbols)} tickers", flush=True)

    log = data.pull_log().set_index("key")

    def pulled(key):
        return {c: (log.loc[key, c] if key in log.index else None)
                for c in ["pulled_at_utc", "first_obs", "last_obs", "rows", "url"]}

    series_meta = []
    for k, s in list(specs.items()) + [(CASH_SERIES.fred_id, CASH_SERIES), (GS1_SERIES.fred_id, GS1_SERIES)]:
        raw = raws.get(k, {CASH_SERIES.fred_id: cash_raw, GS1_SERIES.fred_id: gs1_raw}.get(k))
        series_meta.append({
            "id": k, "name": s.name, "agency": s.agency, "agency_url": s.agency_url,
            "source": s.source_name, "page_url": s.fred_url, "csv_url": s.csv_url, "frequency": s.frequency,
            "transform": s.transform, "transform_text": TRANSFORMS[s.transform],
            "pub_lag_months": s.pub_lag_months, "plain": s.plain_english, "hint": s.sign_hint,
            "raw_file": f"raw/{k}.csv", "latest_raw_value": float(raw.iloc[-1]),
            "latest_raw_date": raw.index[-1].strftime("%Y-%m-%d"),
            "is_input": k not in (CASH_SERIES.fred_id, GS1_SERIES.fred_id), **pulled(k)})

    tdir = SITE / "t"
    shutil.rmtree(tdir, ignore_errors=True)
    tdir.mkdir(parents=True)
    targets = []
    # pass 1: prices for every ticker, then betas vs SPY (group median where history is short)
    loaded = {}
    for sym, (group, label) in cfg["targets"].items():
        try:
            px_raw = data.fetch_prices(sym, refresh=refresh and sym not in fresh)
            px_full = data.monthly_prices(px_raw)
            px_m = _round6(px_full[px_full.index >= start])
            if len(px_m) < 24:
                raise ValueError("less than 2 years of monthly prices")
            loaded[sym] = (px_raw, px_full, px_m)
        except Exception as e:
            errors.append(f"{sym}: {e}")
            print("FAILED", sym, e, flush=True)
    mkt = loaded["SPY"][1]
    own_beta = {sym: rolling_beta(v[1], mkt) for sym, v in loaded.items()}
    betas, beta_src = fill_with_group(own_beta, {s: cfg["targets"][s][0] for s in loaded}, months)
    betas = {k: _round6(v) for k, v in betas.items()}

    for sym, (group, label) in cfg["targets"].items():
        if sym not in loaded:
            continue
        px_raw, px_full, px_m = loaded[sym]
        beta = betas[sym]
        stats = {}
        pfeat = {k: _round6(v) for k, v in price_features(px_m.reindex(months)).items()}
        pfeat["PXREL"] = _round6(price_vs_history(px_full).reindex(months))
        cands = {**lab_X, **pfeat}
        for h in cfg["horizons"]:
            y = forward_returns(px_m, h)
            anc = anchor_series(rf[h], erp, beta, h)          # required return per month (layer 1)
            ye = y - anc.reindex(y.index)                     # what the economy has to explain
            ct = correlation_table(X, ye, h)
            keep = [r["series"] for _, r in ct.iterrows() if r["p_value"] < select_p] if len(ct) else []
            keep = [c for c in X.columns if c in keep]
            bt_all = walk_forward(X, px_m, cash_m, h, cfg["ridge_alpha"], anchor=anc)
            bt_sel = walk_forward(X, px_m, cash_m, h, cfg["ridge_alpha"], select_p=select_p, anchor=anc)
            f_all = fit_weights(X, y, h, cfg["ridge_alpha"], anchor=anc)
            f_sel = fit_weights(X, y, h, cfg["ridge_alpha"], use=keep, anchor=anc)
            a_now, b_now = _last(anc), _last(beta)
            blends = {}
            for nm, f in [("blend", f_sel), ("blend_all", f_all)]:
                # use the numbers exactly as stored in the JSON (rounded), as the browser does
                exp = make_forecast(X, round(float(f.intercept), 6), _round6(f.weights), 1.0, a_now).expected_pct
                blends[nm] = {"expected": exp, "edge": exp - a_now,
                              "call": call_for(exp - a_now, h, call_cfg["over"], call_cfg["under"]), "size": None}
            stats[str(h)] = {
                "corr": ct.drop(columns=["from", "to"]).to_dict(orient="records") if len(ct) else [],
                "selected": keep,
                "fit": _fit_json(f_all),
                "fit_sel": _fit_json(f_sel),
                "anchor": {"rf": _last(rf[h]), "beta_raw": b_now, "beta_adj": blume(b_now), "erp": _last(erp), "value": a_now},
                "past_avg": f_all.past_avg, **blends,
                # Python's own backtest results; the page recomputes them live and tests check they match.
                "check": _check_json(bt_all), "check_sel": _check_json(bt_sel),
                "lab": {},
            }
            # Variable Lab: add each candidate on its own and compare on the same months.
            for cid, col in cands.items():
                bt_c = walk_forward(X.assign(**{cid: col}), px_m, cash_m, h, cfg["ridge_alpha"], select_p=select_p, anchor=anc)
                cmp = lab_compare(bt_sel, bt_c, h)
                r, pv = lab_link(col, ye, h)
                if cmp is None:
                    continue
                a, b = cmp
                stats[str(h)]["lab"][cid] = {"w0": a["width"], "w1": b["width"], "c0": a["cagr"], "c1": b["cagr"],
                                             "h0": a["hit"], "h1": b["hit"], "m": a["months"], "r": r, "p": pv}
        backtest_months = stats[str(cfg["horizons"][0])]["check"]["months"]
        meta = {"symbol": sym, "group": group, "group_name": GROUPS.get(group, group.title()), "label": label,
                "first_month": px_m.index[0].strftime("%Y-%m"), "backtest_months": backtest_months,
                "source_url": f"https://finance.yahoo.com/quote/{sym}/history",
                "raw_file": f"raw/PX_{sym}.csv", "latest_raw_value": float(px_raw.iloc[-1]),
                **pulled(f"PX_{sym}")}
        targets.append(meta)
        (tdir / f"{sym}.json").write_text(json.dumps(_clean(
            {**meta, "prices": _aligned(px_m, months), "pxrel": _aligned(pfeat["PXREL"], months), "gauge": _aligned(_round6(bumpiness(px_raw, months)), months),
             "beta": _aligned(beta, months), "beta_src_now": str(beta_src[sym].dropna().iloc[-1]),
             "stats": stats}), separators=(",", ":")))
        print("ok", sym, flush=True)

    raw_dir = SITE / "raw"
    shutil.rmtree(raw_dir, ignore_errors=True)
    raw_dir.mkdir()
    wanted = {f"{k}.csv" for k in list(specs) + list(lab_raws) + [CASH_SERIES.fred_id, GS1_SERIES.fred_id, "ERP_MONTHLY", "ERP_ANNUAL"]} | {f"PX_{t['symbol']}.csv" for t in targets}
    for f in data.CACHE_DIR.glob("*.csv"):
        if f.name in wanted:
            shutil.copy(f, raw_dir / f.name)

    out = {
        "built_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "built_at_iso": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "analysis_start": start.strftime("%Y-%m"),
        "ridge_alpha": cfg["ridge_alpha"], "select_p": select_p, "select_t": critical_t(select_p), "horizons": cfg["horizons"],
        "months": [m.strftime("%Y-%m") for m in months],
        "inputs": list(X.columns),
        "X": {c: _aligned(X[c], months) for c in X.columns},
        "cash_rate": _aligned(cash_m.reindex(months).ffill(), months),
        # layer 1 (required return): risk-free rate per horizon and equity risk premium, annual %
        "rf": {str(h): _aligned(rf[h], months) for h in cfg["horizons"]},
        "erp": _aligned(erp, months), "call": call_cfg,
        "erp_source": {"kind": erp_kind, "page_url": data.ERP_PAGE_URL, "monthly_url": data.ERP_MONTHLY_URL,
                       "annual_url": data.ERP_ANNUAL_URL, "last_value": _last(erp),
                       "last_date": (erp_monthly.dropna().index.max().strftime("%Y-%m-%d") if erp_monthly is not None and len(erp_monthly) else None),
                       "raw_files": ["raw/ERP_MONTHLY.csv", "raw/ERP_ANNUAL.csv"], **pulled("ERP_MONTHLY")},
        "series": series_meta, "targets": targets, "groups": GROUPS,
        "glossary": HELP, "errors": errors,
        "themes": [[n, d, [c for c in ids if c in X.columns]] for n, d, ids in THEMES],
    }
    (SITE / "data.json").write_text(json.dumps(_clean(out), separators=(",", ":")))

    # Variable Lab data, loaded by the page only when needed.
    lab_meta = []
    for k in lab_X:
        cat, s = lab_specs[k]
        lab_meta.append({"id": k, "name": s.name, "category": cat, "plain": s.plain_english, "agency": s.agency,
                         "agency_url": s.agency_url, "source": s.source_name, "page_url": s.fred_url, "csv_url": s.csv_url,
                         "frequency": s.frequency, "transform_text": TRANSFORMS[s.transform],
                         "pub_lag_months": s.pub_lag_months, "raw_file": f"raw/{k}.csv",
                         "latest_raw_date": lab_raws[k].index[-1].strftime("%Y-%m-%d"), **pulled(k)})
    for k, (cat, name, plain) in PRICE_CANDIDATES.items():
        lab_meta.append({"id": k, "name": name, "category": cat, "plain": plain, "agency": "Computed from the ticker's own prices",
                         "source": "Yahoo Finance", "frequency": "Monthly", "transform_text": "Computed from month-end prices",
                         "pub_lag_months": 0, "per_ticker": True})
    lab = {"months": out["months"], "candidates": lab_meta, "X": {k: _aligned(v, months) for k, v in lab_X.items()}}
    (SITE / "lab.json").write_text(json.dumps(_clean(lab), separators=(",", ":")))
    print(f"wrote site/data.json ({(SITE / 'data.json').stat().st_size // 1024} KB) and {len(targets)} target files, "
          f"{len(X.columns)} inputs, {len(errors)} errors")
    return out


if __name__ == "__main__":
    main(refresh="--cached" not in sys.argv)
    try:  # the Macro tab's data; never fails the main build
        import build_macro
        build_macro.main(refresh="--cached" not in sys.argv)
    except Exception as e:
        print("FAILED macro build", e, flush=True)
