"""Build site/macro.json for the Macro tab: yield decomposition, regime, curves, stress and liquidity.

Runs on its own in under a minute (python build_macro.py, add --cached to skip downloads) and is
also called at the end of build.py. A failure here never stops the main build.
"""
from __future__ import annotations

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

from quant import macro
from quant.macro_panels import curve_snapshot, stress_liquidity

SITE = Path(__file__).resolve().parent / "site"


def _clean(o):
    if isinstance(o, float):
        return None if math.isnan(o) or math.isinf(o) else o
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    return o


def main(refresh: bool = True) -> dict:
    out = {"built_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "errors": []}
    steps = [("decomp", lambda: macro.decompose(macro.load_curve(refresh))),
             ("regime", lambda: macro.regimes(refresh)),
             ("curves", lambda: curve_snapshot(refresh)),
             ("stress", lambda: stress_liquidity(refresh))]
    for key, fn in steps:
        try:
            out[key] = fn()
            print("ok macro", key, flush=True)
        except Exception as e:  # keep going; the page shows what is missing
            out["errors"].append(f"{key}: {e}")
            print("FAILED macro", key, e, flush=True)
    if "regime" in out:
        try:
            out["regime_returns"] = macro.regime_returns(out["regime"], refresh=False)
        except Exception as e:
            out["errors"].append(f"regime_returns: {e}")
    for key in ("curves", "stress"):
        out["errors"] += [f"{key}: {m}" for m in (out.get(key) or {}).get("errors", [])]
    (SITE / "macro.json").write_text(json.dumps(_clean(out), separators=(",", ":"), allow_nan=False))
    print(f"wrote site/macro.json ({(SITE / 'macro.json').stat().st_size // 1024} KB), {len(out['errors'])} errors")
    return out


if __name__ == "__main__":
    main(refresh="--cached" not in sys.argv)
