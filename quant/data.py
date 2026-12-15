"""Download, cache, and align data. Every pull is logged for auditing.

Economic data: FRED's public CSV endpoint (no API key needed). If the env var
FRED_API_KEY is set, the official FRED API is used instead.
Weather: NOAA "Climate at a Glance" national CSVs (no key needed).
Prices: Yahoo Finance via yfinance (free, unofficial; fine for month-end closes).
"""
from __future__ import annotations

import io
import json
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

import pandas as pd
import requests

from .catalog import Series

CACHE_DIR = Path(__file__).resolve().parent.parent / "data" / "cache"
MANIFEST = CACHE_DIR / "manifest.json"
# FRED's CDN is picky about User-Agent strings and can be slow; try a few.
_UAS = ["curl/8.5.0", "python-requests/2.32", "Wget/1.21"]


def _get(url: str) -> requests.Response:
    last = None
    for ua in _UAS:
        try:
            r = requests.get(url, headers={"User-Agent": ua}, timeout=(10, 90))
            if r.ok and r.text.strip():
                return r
            last = RuntimeError(f"HTTP {r.status_code}")
        except requests.RequestException as e:
            last = e
    msg = re.sub(r"api_key=[^&\s'\"]+", "api_key=***", f"Download failed for {url}: {last}")
    raise RuntimeError(msg)


@dataclass
class PullRecord:
    key: str
    url: str
    pulled_at_utc: str
    rows: int
    first_obs: str
    last_obs: str


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def _load_manifest() -> dict:
    if MANIFEST.exists():
        return json.loads(MANIFEST.read_text())
    return {}


def _save_record(rec: PullRecord) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    m = _load_manifest()
    m[rec.key] = rec.__dict__
    MANIFEST.write_text(json.dumps(m, indent=2))


def pull_log() -> pd.DataFrame:
    m = _load_manifest()
    return pd.DataFrame(m.values()) if m else pd.DataFrame(
        columns=["key", "url", "pulled_at_utc", "rows", "first_obs", "last_obs"])


def _cache_path(key: str) -> Path:
    return CACHE_DIR / f"{key.replace('^', '_')}.csv"


def _read_cache(key: str) -> pd.Series | None:
    p = _cache_path(key)
    if not p.exists():
        return None
    s = pd.read_csv(p, index_col=0, parse_dates=True).iloc[:, 0]
    s.name = key
    return s


def _write_cache(key: str, s: pd.Series, url: str) -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    s.to_frame(key).to_csv(_cache_path(key))
    _save_record(PullRecord(key, url, _now(), int(s.size),
                            str(s.index.min().date()), str(s.index.max().date())))


def fetch_fred(series: Series, refresh: bool = False) -> pd.Series:
    """Return the raw series exactly as FRED publishes it (latest vintage)."""
    key = series.fred_id
    if not refresh and (cached := _read_cache(key)) is not None:
        return cached
    api_key = os.environ.get("FRED_API_KEY")
    if api_key:
        url = (f"https://api.stlouisfed.org/fred/series/observations?series_id={key}"
               f"&file_type=json&api_key=***")
        r = _get(url.replace("***", api_key))
        obs = pd.DataFrame(r.json()["observations"])
        s = pd.Series(pd.to_numeric(obs["value"], errors="coerce").values,
                      index=pd.to_datetime(obs["date"]), name=key)
    else:
        url = series.csv_url
        r = _get(url)
        df = pd.read_csv(io.StringIO(r.text))
        s = pd.Series(pd.to_numeric(df.iloc[:, 1], errors="coerce").values,
                      index=pd.to_datetime(df.iloc[:, 0]), name=key)
    s = s.dropna()
    if s.empty:
        raise ValueError(f"FRED returned no data for {key}")
    _write_cache(key, s, url)
    return s


def fetch_noaa(series: Series, refresh: bool = False) -> pd.Series:
    """Monthly NOAA climate series, exactly as published (raw values, not anomalies)."""
    key = series.fred_id
    if not refresh and (cached := _read_cache(key)) is not None:
        return cached
    url = series.csv_url
    r = _get(url)
    lines = [ln for ln in r.text.splitlines() if ln.strip() and not ln.startswith("#")]
    df = pd.read_csv(io.StringIO("\n".join(lines)))
    idx = pd.to_datetime(df["Date"].astype(str), format="%Y%m")
    s = pd.Series(pd.to_numeric(df["Value"], errors="coerce").values, index=idx, name=key)
    s = s[s > -99].dropna()  # NOAA marks missing months with -99.99
    if s.empty:
        raise ValueError(f"NOAA returned no data for {key}")
    _write_cache(key, s, url)
    return s


def fetch_frbsf(series: Series, refresh: bool = False) -> pd.Series:
    """San Francisco Fed Daily News Sentiment Index (an Excel file, sheet "Data": date, value)."""
    key = series.fred_id
    if not refresh and (cached := _read_cache(key)) is not None:
        return cached
    url = series.csv_url
    r = _get(url)
    df = pd.read_excel(io.BytesIO(r.content), sheet_name="Data")
    s = pd.Series(pd.to_numeric(df.iloc[:, 1], errors="coerce").values,
                  index=pd.to_datetime(df.iloc[:, 0]), name=key).dropna()
    if s.empty:
        raise ValueError(f"SF Fed returned no data for {key}")
    _write_cache(key, s, url)
    return s


def _fred_part(fred_id: str, refresh: bool, release_lag_days: int = 0) -> pd.Series:
    """A FRED series used as an ingredient, re-dated to when each value was published."""
    s = fetch_fred(Series(fred_id, fred_id, "", "", "level", 0, ""), refresh)
    s.index = s.index + pd.Timedelta(days=release_lag_days)
    return s


def _combine(parts: list[pd.Series], how) -> pd.Series:
    """Line up ingredients on every publication date, carrying the last known value forward."""
    df = pd.concat(parts, axis=1).sort_index().ffill().dropna()
    return how(*[df.iloc[:, i] for i in range(df.shape[1])])


# Series built from FRED ingredients. Dates are publication dates: the Fed's H.4.1 balance sheet
# (Wednesday values) comes out Thursday; the effective fed funds rate the next business day.
DERIVED = {
    "POLICY_GAP": lambda r: _combine([_fred_part("DGS2", r), _fred_part("DFF", r, 1)], lambda y2, ff: y2 - ff),
    "ECB_GAP": lambda r: _combine([_fred_part("ECBDFR", r), _fred_part("DFF", r, 1)], lambda ecb, ff: ecb - ff),
    # Billions of dollars: WALCL and WTREGEN are in millions, RRPONTSYD in billions.
    "NET_LIQ": lambda r: _combine([_fred_part("WALCL", r, 1), _fred_part("RRPONTSYD", r), _fred_part("WTREGEN", r, 1)],
                                  lambda bs, rrp, tga: bs / 1000 - rrp - tga / 1000),
}


def fetch_calc(series: Series, refresh: bool = False) -> pd.Series:
    key = series.fred_id
    if not refresh and (cached := _read_cache(key)) is not None:
        return cached
    s = DERIVED[key](refresh).rename(key).round(6)
    if s.empty:
        raise ValueError(f"no data for computed series {key}")
    _write_cache(key, s, series.fred_url)
    return s


# CFTC Traders in Financial Futures: positions as of Tuesday, published Friday.
_CFTC_CONTRACT = {"COT_SPX_LEV": "E-MINI S&P 500"}


def fetch_cftc(series: Series, refresh: bool = False) -> pd.Series:
    """Leveraged funds' net position as % of open interest, dated by publication (Tuesday + 3 days)."""
    key = series.fred_id
    if not refresh and (cached := _read_cache(key)) is not None:
        return cached
    contract = _CFTC_CONTRACT[key]
    cols = "report_date_as_yyyy_mm_dd,lev_money_positions_long,lev_money_positions_short,open_interest_all"
    query = {"$select": cols, "$where": f"contract_market_name='{contract}'",
             "$order": "report_date_as_yyyy_mm_dd", "$limit": "50000"}
    url = f"{series.csv_url}?{urlencode(query)}"  # encodes the '&' in "S&P"
    df = pd.DataFrame(_get(url).json())
    for c in cols.split(",")[1:]:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    df = df.groupby("report_date_as_yyyy_mm_dd").sum(numeric_only=True)
    net = (df["lev_money_positions_long"] - df["lev_money_positions_short"]) / df["open_interest_all"] * 100
    net.index = pd.to_datetime(net.index) + pd.Timedelta(days=3)
    s = net.dropna().round(4).rename(key)
    if s.empty:
        raise ValueError(f"CFTC returned no data for {key}")
    _write_cache(key, s, url)
    return s


def fetch_series(series: Series, refresh: bool = False) -> pd.Series:
    if series.source == "noaa":
        return fetch_noaa(series, refresh)
    if series.source == "frbsf":
        return fetch_frbsf(series, refresh)
    if series.source == "calc":
        return fetch_calc(series, refresh)
    if series.source == "cftc":
        return fetch_cftc(series, refresh)
    return fetch_fred(series, refresh)


def _price_key(ticker: str) -> str:
    return f"PX_{ticker.upper()}"


def _store_prices(ticker: str, close: pd.Series) -> pd.Series:
    close = close.copy()
    close.index = pd.to_datetime(close.index).tz_localize(None)
    s = close.dropna().round(4).rename(_price_key(ticker))
    if s.empty:
        raise ValueError(f"Yahoo Finance returned no prices for {ticker}")
    _write_cache(_price_key(ticker), s, f"https://finance.yahoo.com/quote/{ticker.upper()}/history")
    return s


def prefetch_prices(tickers: list[str], chunk: int = 40) -> set[str]:
    """Download many tickers in a few batched requests (kinder to Yahoo than one call each).

    Returns the tickers that were saved; callers fetch any others one by one.
    """
    import yfinance as yf

    done: set[str] = set()
    for i in range(0, len(tickers), chunk):
        part = tickers[i:i + chunk]
        try:
            df = yf.download(part, period="max", interval="1d", auto_adjust=True, progress=False,
                             group_by="ticker", threads=True)
        except Exception as e:  # fall back to single downloads
            print("batch download failed:", e, flush=True)
            continue
        if df is None or df.empty:
            continue
        for t in part:
            try:
                close = df[t]["Close"] if isinstance(df.columns, pd.MultiIndex) else df["Close"]
                if isinstance(close, pd.DataFrame):
                    close = close.iloc[:, 0]
                _store_prices(t, close)
                done.add(t)
            except Exception:
                pass
    return done


def fetch_prices(ticker: str, refresh: bool = False) -> pd.Series:
    """Month-end adjusted close (dividends and splits included)."""
    key = _price_key(ticker)
    if not refresh and (cached := _read_cache(key)) is not None:
        return cached
    import yfinance as yf

    df = yf.download(ticker, period="max", interval="1d", auto_adjust=True, progress=False)
    if df is None or df.empty:
        raise ValueError(f"Yahoo Finance returned no prices for {ticker}")
    close = df["Close"]
    if isinstance(close, pd.DataFrame):
        close = close.iloc[:, 0]
    return _store_prices(ticker, close)


def to_month_end(s: pd.Series, how: str = "mean") -> pd.Series:
    """Collapse any frequency to one value per calendar month (indexed at month end)."""
    s = s.copy()
    s.index = pd.to_datetime(s.index)
    grp = s.resample("ME")
    return (grp.mean() if how == "mean" else grp.last()).dropna()


def monthly_prices(px: pd.Series) -> pd.Series:
    # Drop the current, unfinished month so returns are always full months.
    m = to_month_end(px, how="last")
    if len(m) and m.index[-1] > pd.Timestamp.today().normalize():
        m = m.iloc[:-1]
    return m


# ---------- Damodaran implied equity risk premium (layer 1 anchor) ----------
# Aswath Damodaran, NYU Stern, "Implied Equity Risk Premiums" (free to use with citation).
ERP_MONTHLY_URL = "https://pages.stern.nyu.edu/~adamodar/pc/implprem/ERPbymonth.xlsx"
ERP_ANNUAL_URL = "https://pages.stern.nyu.edu/~adamodar/pc/datasets/histimpl.xls"
ERP_PAGE_URL = "https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/implpr.html"


def _find_col(df: pd.DataFrame, header_row: int, name: str) -> int:
    hdr = [str(v).strip() for v in df.iloc[header_row].tolist()]
    return hdr.index(name)


def fetch_damodaran_erp(refresh: bool = False) -> tuple[pd.Series | None, pd.Series | None]:
    """(monthly, annual) implied ERP as decimals. monthly: indexed by 'start of month' date
    (Sep 2008 on, column "ERP (T12m)"); annual: indexed by year (1960 on, "Implied ERP (FCFE)").
    Either may be None if it could not be downloaded and is not cached."""
    out = []
    for key, url in [("ERP_MONTHLY", ERP_MONTHLY_URL), ("ERP_ANNUAL", ERP_ANNUAL_URL)]:
        s = None if refresh else _read_cache(key)
        if s is None:
            try:
                df = pd.read_excel(io.BytesIO(_get(url).content), sheet_name=0, header=None)
                if key == "ERP_MONTHLY":
                    hr = int(df.index[df.iloc[:, 0].astype(str).str.strip() == "Start of month"][0])
                    c = _find_col(df, hr, "ERP (T12m)")
                    body = df.iloc[hr + 1:]
                    s = pd.Series(pd.to_numeric(body.iloc[:, c], errors="coerce").values,
                                  index=pd.to_datetime(body.iloc[:, 0], errors="coerce"), name=key)
                    s = s[s.index.notna()]
                else:
                    hr = int(df.index[df.iloc[:, 0].astype(str).str.strip() == "Year"][0])
                    c = _find_col(df, hr, "Implied ERP (FCFE)")
                    body = df.iloc[hr + 1:]
                    yrs = pd.to_numeric(body.iloc[:, 0], errors="coerce")
                    s = pd.Series(pd.to_numeric(body.iloc[:, c], errors="coerce").values,
                                  index=pd.to_datetime([f"{int(y)}-12-31" if pd.notna(y) else None for y in yrs]), name=key)
                    s = s[s.index.notna()]
                s = s.dropna()
                if s.empty or not s.between(-0.05, 0.2).all():
                    raise ValueError("unexpected values")
                _write_cache(key, s, url)
            except Exception as e:  # cached copy if we have one; else the caller falls back
                print("FAILED", key, e, flush=True)
                s = _read_cache(key)
        if s is not None and key == "ERP_ANNUAL":
            s = pd.Series(s.values, index=pd.DatetimeIndex(s.index).year, name=key)
        out.append(s)
    return out[0], out[1]
