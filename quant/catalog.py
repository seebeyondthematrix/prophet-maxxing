"""Catalog of economic series and market targets.

Every series carries enough metadata to audit it: where it comes from, the
exact FRED ID, how it is transformed, and how many months we assume pass
before the number is public (the "publication lag"). The lag stops the
backtest from using data before it was actually released.
"""
from dataclasses import dataclass, field
from datetime import date

# How a raw series is turned into a model input.
TRANSFORMS = {
    "level": "Raw value as published",
    "yoy": "Percent change vs. the same month a year earlier",
    "mom_diff": "Change vs. the previous month (same units)",
    "diff12": "Change vs. 12 months earlier (same units)",
    "anomaly": "Difference from the 1901-2000 average for that calendar month (removes the seasons)",
}


@dataclass(frozen=True)
class Series:
    fred_id: str
    name: str
    agency: str
    agency_url: str
    transform: str
    pub_lag_months: int
    plain_english: str
    sign_hint: str = ""  # what people usually expect, for the tooltip
    frequency: str = "Monthly"
    source: str = "fred"          # "fred" or "noaa"
    download_url: str = ""        # overrides the FRED CSV link
    page_url: str = ""            # overrides the FRED series page

    @property
    def source_name(self) -> str:
        return {"fred": "FRED", "noaa": "NOAA"}.get(self.source, self.source.upper())

    @property
    def fred_url(self) -> str:
        """The series' public web page (FRED, or the source's own page)."""
        return self.page_url or f"https://fred.stlouisfed.org/series/{self.fred_id}"

    @property
    def csv_url(self) -> str:
        return self.download_url or f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={self.fred_id}"

    @property
    def label(self) -> str:
        return f"{self.name} ({self.fred_id})"


STARTER_SERIES: list[Series] = [
    Series("CPIAUCSL", "CPI inflation", "U.S. Bureau of Labor Statistics",
           "https://www.bls.gov/cpi/", "yoy", 1,
           "How fast consumer prices are rising, compared with a year ago.",
           "Hotter inflation often pressures stocks because it pushes rates up."),
    Series("PCEPILFE", "Core PCE inflation", "U.S. Bureau of Economic Analysis",
           "https://www.bea.gov/data/personal-consumption-expenditures-price-index-excluding-food-and-energy",
           "yoy", 1,
           "The Fed's preferred inflation gauge, leaving out volatile food and energy prices."),
    Series("PAYEMS", "Nonfarm payrolls growth", "U.S. Bureau of Labor Statistics",
           "https://www.bls.gov/ces/", "yoy", 1,
           "How many more people have jobs than a year ago, in percent."),
    Series("UNRATE", "Unemployment rate", "U.S. Bureau of Labor Statistics",
           "https://www.bls.gov/cps/", "level", 1,
           "Share of people looking for work who can't find it."),
    Series("ICSA", "Initial jobless claims", "U.S. Department of Labor",
           "https://www.dol.gov/ui/data.pdf", "yoy", 1,
           "New unemployment-benefit filings (weekly, averaged per month), vs. a year ago.",
           "Rising claims are an early warning sign for the job market.", "Weekly"),
    Series("FEDFUNDS", "Fed funds rate", "Board of Governors of the Federal Reserve",
           "https://www.federalreserve.gov/releases/h15/", "level", 0,
           "The short-term interest rate the Fed sets."),
    Series("T10Y2Y", "Yield curve (10Y minus 2Y)", "Federal Reserve Bank of St. Louis (from Treasury yields)",
           "https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics",
           "level", 0,
           "Long-term minus short-term Treasury yields. Below zero ('inverted') has often come before recessions.",
           frequency="Daily"),
    Series("GDPC1", "Real GDP growth", "U.S. Bureau of Economic Analysis",
           "https://www.bea.gov/data/gdp/gross-domestic-product", "yoy", 3,
           "Size of the economy after inflation, vs. a year ago.",
           frequency="Quarterly"),
]

# Weather: NOAA "Climate at a Glance", contiguous U.S. (lower 48), monthly. Free, no key.
_NOAA = ("https://www.ncei.noaa.gov/access/monitoring/climate-at-a-glance/national/time-series/"
         "110/{param}/1/0/1895-" + str(date.today().year) + "/data.csv")
_NOAA_PAGE = "https://www.ncei.noaa.gov/access/monitoring/climate-at-a-glance/national/time-series"
WEATHER_SERIES: dict[str, Series] = {
    "tavg": Series("US_TEMP", "U.S. temperature vs. normal", "NOAA National Centers for Environmental Information",
                   "https://www.ncei.noaa.gov/", "anomaly", 1,
                   "Average temperature across the lower 48 states, minus the usual for that month (°F). "
                   "Above zero = warmer than normal.",
                   "Unusual heat or cold shifts energy use, shopping trips, construction and farming.",
                   source="noaa", download_url=_NOAA.format(param="tavg"), page_url=_NOAA_PAGE),
    "pcp": Series("US_RAIN", "U.S. rain and snow vs. normal", "NOAA National Centers for Environmental Information",
                  "https://www.ncei.noaa.gov/", "anomaly", 1,
                  "Total rain and melted snow across the lower 48 states, minus the usual for that month (inches). "
                  "Above zero = wetter than normal.",
                  "Very wet or very dry months can hit crops, construction and store traffic.",
                  source="noaa", download_url=_NOAA.format(param="pcp"), page_url=_NOAA_PAGE),
}

# Used for the backtest's "cash" leg. Not a model input by default.
CASH_SERIES = Series("TB3MS", "3-month T-bill rate", "Board of Governors of the Federal Reserve",
                     "https://www.federalreserve.gov/releases/h15/", "level", 0,
                     "What you earn holding cash in short-term Treasury bills.")

TARGET_PRESETS: dict[str, str] = {
    "SPY": "S&P 500 (large U.S. companies)",
    "QQQ": "Nasdaq-100 (large tech-heavy)",
    "DIA": "Dow Jones Industrial Average",
    "IWM": "Russell 2000 (small companies)",
    "XLK": "Technology sector",
    "XLF": "Financials sector",
    "XLE": "Energy sector",
    "XLV": "Health care sector",
    "XLY": "Consumer discretionary sector",
    "XLP": "Consumer staples sector",
    "XLI": "Industrials sector",
    "XLU": "Utilities sector",
    "XLB": "Materials sector",
}


def custom_series(fred_id: str, transform: str = "yoy", pub_lag_months: int = 1, name: str = "") -> Series:
    fred_id = fred_id.strip().upper()
    return Series(fred_id, name or fred_id, "See FRED page for original source",
                  f"https://fred.stlouisfed.org/series/{fred_id}", transform, pub_lag_months,
                  "A series you added. Check its FRED page for what it measures.")
