"""Add tickers to config.json (used by the workflow's "Tickers to add" box).

Usage: python scripts/add_tickers.py "PLTR, SHOP, VNQ"
Each ticker is checked against Yahoo Finance first; unknown ones are skipped.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

CONFIG = Path(__file__).resolve().parent.parent / "config.json"
FUND_GROUP = {"ETF": "fund", "MUTUALFUND": "fund", "INDEX": "index"}


def format_config(cfg: dict) -> str:
    """Same layout as the hand-written file: one target per line."""
    head = {k: v for k, v in cfg.items() if k != "targets"}
    body = json.dumps(head, indent=2, ensure_ascii=False)[:-2]
    rows = ",\n".join(f"    {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in cfg["targets"].items())
    return body + ',\n  "targets": {\n' + rows + "\n  }\n}\n"


def main(raw: str) -> list[str]:
    import yfinance as yf

    cfg = json.loads(CONFIG.read_text())
    added = []
    for sym in [s.strip().upper() for s in re.split(r"[,\s]+", raw) if s.strip()]:
        if not re.fullmatch(r"[A-Z0-9.\-^=]{1,12}", sym):
            print(f"skip {sym!r}: doesn't look like a ticker")
            continue
        if sym in cfg["targets"]:
            print(f"skip {sym}: already tracked")
            continue
        hist = yf.download(sym, period="5y", interval="1mo", auto_adjust=True, progress=False)
        if hist is None or hist.dropna(how="all").empty:
            print(f"skip {sym}: Yahoo Finance has no prices for it")
            continue
        label, group = sym, "stock"
        try:
            info = yf.Ticker(sym).info or {}
            label = info.get("shortName") or info.get("longName") or sym
            group = FUND_GROUP.get(str(info.get("quoteType", "")).upper(), "stock")
        except Exception as e:  # the name is nice to have, not required
            print(f"note {sym}: couldn't look up its name ({e})")
        cfg["targets"][sym] = [group, label]
        added.append(sym)
        print(f"added {sym}: {label} ({group})")
    if added:
        CONFIG.write_text(format_config(cfg))
    return added


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
