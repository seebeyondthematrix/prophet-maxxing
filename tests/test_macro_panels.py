"""Offline tests for quant/macro_panels.py using synthetic series (no network)."""
import json

import numpy as np
import pandas as pd
import pytest

from quant.macro_panels import curve_snapshot, stress_liquidity

DATES = pd.bdate_range("1999-01-01", "2026-12-10")
# Each series is base + slope * (months since 1999-01), so values on any date are easy to work out by hand.
PARAMS = {
    "DGS10": (4.0, 0.01), "DGS2": (3.0, 0.005), "DGS3MO": (1.5, 0.002),
    "DGS5": (3.5, 0.004), "DGS30": (5.0, 0.01),
}


def _synth(fid: str) -> pd.Series:
    base, slope = PARAMS.get(fid, (1.0, 0.0))
    months = (DATES.year - 1999) * 12 + (DATES.month - 1)
    return pd.Series(base + slope * np.asarray(months, dtype=float), index=DATES)


def test_spreads_are_long_minus_short_in_bp_and_pct_in_range():
    out = curve_snapshot(fetch=_synth)
    sp = {x["id"]: x for x in out["spreads"]}
    # 2026-12-10 is month 335 after 1999-01: DGS10 = 7.35, DGS2 = 4.675 -> 267.5 bp
    assert sp["2s10s"]["now"] == pytest.approx(267.5)
    # DGS10 7.35 minus DGS3MO 2.17 = 5.18 -> 518 bp
    assert sp["3m10y"]["now"] == pytest.approx(518.0)
    # the 2s10s slope is 0.5 bp per month and 6 bp per year
    assert sp["2s10s"]["chg_1m"] == pytest.approx(0.5)
    assert sp["2s10s"]["chg_1y"] == pytest.approx(6.0)
    for x in out["spreads"]:
        if x["pct"] is not None:
            assert 0 <= x["pct"] <= 100
    # a steadily rising spread is at its high today
    assert sp["2s10s"]["pct"] == pytest.approx(100.0)
    assert sp["2s10s"]["max"] == pytest.approx(267.5)


def test_month_and_year_changes_pick_the_right_earlier_value():
    out = curve_snapshot(fetch=_synth)
    nom = out["nominal"]
    i = nom["labels"].index("10Y")
    assert nom["as_of"] == "2026-12-10"
    assert nom["now"][i] == pytest.approx(7.35)
    assert nom["m1"][i] == pytest.approx(4 + 0.01 * 334)  # 2026-11-10
    assert nom["m3"][i] == pytest.approx(4 + 0.01 * 332)  # 2026-09-10
    assert nom["y1"][i] == pytest.approx(4 + 0.01 * 323)  # 2025-12-10


def test_output_is_json_clean():
    json.dumps(curve_snapshot(fetch=_synth), allow_nan=False)
    json.dumps(stress_liquidity(fetch=_synth), allow_nan=False)


def test_failed_download_is_reported_not_raised():
    def flaky(fid):
        if fid == "DGS2":
            raise RuntimeError("boom")
        return _synth(fid)

    out = curve_snapshot(fetch=flaky)
    assert any("DGS2" in e and "boom" in e for e in out["errors"])
    sp = {x["id"]: x for x in out["spreads"]}
    assert sp["2s10s"]["now"] is None
    assert sp["10s30s"]["now"] is not None
    nom = out["nominal"]
    assert nom["now"][nom["labels"].index("10Y")] is not None


def test_stress_dates_are_fridays_and_lists_aligned():
    out = stress_liquidity(fetch=_synth)
    dates = out["dates"]
    assert dates and all(pd.Timestamp(d).day_name() == "Friday" for d in dates)
    assert dates[0] >= "2000-01-01"
    assert set(out["series"]) == {"VIXCLS", "BAA10Y", "BAMLH0A0HYM2", "NFCI", "STLFSI4", "NET_LIQ"}
    assert all(len(v) == len(dates) for v in out["series"].values())
    assert out["latest"]["NET_LIQ"]["date"] == dates[-1]
