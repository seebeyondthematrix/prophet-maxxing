"""Download, cache, and align data. Every pull is logged for auditing.

Economic data: FRED's public CSV endpoint (no API key needed). If the env var
FRED_API_KEY is set, the official FRED API is used instead.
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


def fetch_prices(ticker: str, refresh: bool = False) -> pd.Series:
    """Month-end adjusted close (dividends and splits included)."""
    key = f"PX_{ticker.upper()}"
    if not refresh and (cached := _read_cache(key)) is not None:
        return cached
    import yfinance as yf

    df = yf.download(ticker, period="max", interval="1d", auto_adjust=True, progress=False)
    if df is None or df.empty:
        raise ValueError(f"Yahoo Finance returned no prices for {ticker}")
    close = df["Close"]
    if isinstance(close, pd.DataFrame):
        close = close.iloc[:, 0]
    close.index = pd.to_datetime(close.index).tz_localize(None)
    s = close.dropna().rename(key)
    _write_cache(key, s, f"https://finance.yahoo.com/quote/{ticker.upper()}/history")
    return s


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
