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
    source: str = "fred"          # "fred", "noaa", "frbsf", "calc" (built from FRED series) or "cftc"
    download_url: str = ""        # overrides the FRED CSV link
    page_url: str = ""            # overrides the FRED series page

    @property
    def source_name(self) -> str:
        return {"fred": "FRED", "noaa": "NOAA", "frbsf": "SF Fed", "calc": "FRED (computed)",
                "cftc": "CFTC"}.get(self.source, self.source.upper())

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
# 1-year Treasury yield: the risk-free rate for 12-month horizons in the required return (anchor).
GS1_SERIES = Series("GS1", "1-year Treasury yield", "Board of Governors of the Federal Reserve",
                    "https://www.federalreserve.gov/releases/h15/", "level", 0,
                    "What a 1-year U.S. Treasury pays, per year. The safe return for a one-year hold.")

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


# ---------- Variable Lab candidates ----------
# Extra inputs you can try on the Lab section. They are NOT in the model unless you
# switch them on in the browser, or list their id under "promoted" in config.json.
# category: shown as a chip in the Lab. Market series are known the same day (lag 0).
LAB_CANDIDATES: list[tuple[str, Series]] = [
    ("Market stress", Series("VIXCLS", "VIX (fear gauge)", "Cboe Global Markets", "https://www.cboe.com/tradable_products/vix/",
                             "level", 0, "How much stock-market swings traders expect over the next month. High = nervous market.",
                             frequency="Daily")),
    ("Market stress", Series("BAA10Y", "Corporate credit spread", "Moody's via FRED", "https://fred.stlouisfed.org/series/BAA10Y",
                             "level", 0, "Extra interest riskier companies pay vs. the government. Widens when lenders get worried.",
                             frequency="Daily")),
    ("Market stress", Series("NFCI", "Financial conditions index", "Federal Reserve Bank of Chicago",
                             "https://www.chicagofed.org/research/data/nfci/current-data", "level", 1,
                             "One number for how tight or loose borrowing and markets are. Above 0 = tighter than average.",
                             frequency="Weekly")),
    ("Rates", Series("DGS10", "10-year Treasury yield", "U.S. Treasury via the Federal Reserve",
                     "https://www.federalreserve.gov/releases/h15/", "level", 0,
                     "The interest rate on 10-year government bonds, a benchmark for mortgages and company valuations.",
                     frequency="Daily")),
    ("Rates", Series("T10Y3M", "Yield curve (10Y minus 3M)", "Federal Reserve Bank of St. Louis",
                     "https://fred.stlouisfed.org/series/T10Y3M", "level", 0,
                     "Long-term minus very short-term rates. The version of the yield curve the New York Fed uses for recession odds.",
                     frequency="Daily")),
    ("Rates", Series("T10YIE", "Expected inflation (10-year)", "Federal Reserve Bank of St. Louis",
                     "https://fred.stlouisfed.org/series/T10YIE", "level", 0,
                     "Inflation the bond market expects over the next 10 years. Starts in 2003, so it shortens the history.",
                     frequency="Daily")),
    ("Prices", Series("DCOILWTICO", "Oil price change", "U.S. Energy Information Administration",
                      "https://www.eia.gov/petroleum/", "yoy", 0,
                      "Crude oil (WTI) price vs. a year ago. Feeds into gas prices, transport costs and energy profits.",
                      frequency="Daily")),
    ("Prices", Series("DEXUSEU", "Euro vs. dollar", "Board of Governors of the Federal Reserve",
                      "https://www.federalreserve.gov/releases/h10/", "yoy", 0,
                      "Dollars per euro vs. a year ago. Up = weaker dollar, which helps U.S. exporters.", frequency="Daily")),
    ("Prices", Series("MICH", "Consumers' expected inflation", "University of Michigan Surveys of Consumers",
                      "http://www.sca.isr.umich.edu/", "level", 1,
                      "How much prices households expect to rise over the next year.")),
    ("Real economy", Series("INDPRO", "Industrial production", "Board of Governors of the Federal Reserve",
                            "https://www.federalreserve.gov/releases/g17/", "yoy", 1,
                            "Output of factories, mines and utilities vs. a year ago.")),
    ("Real economy", Series("RSAFS", "Retail sales", "U.S. Census Bureau", "https://www.census.gov/retail/", "yoy", 1,
                            "Store and online sales vs. a year ago (not adjusted for inflation).")),
    ("Real economy", Series("HOUST", "Housing starts", "U.S. Census Bureau", "https://www.census.gov/construction/nrc/",
                            "yoy", 1, "New homes started vs. a year ago. Housing often turns before the rest of the economy.")),
    ("Real economy", Series("CFNAI", "Chicago Fed activity index", "Federal Reserve Bank of Chicago",
                            "https://www.chicagofed.org/research/data/cfnai/current-data", "level", 1,
                            "85 economic indicators rolled into one. Above 0 = economy growing faster than usual.")),
    ("Real economy", Series("JTSJOL", "Job openings", "U.S. Bureau of Labor Statistics", "https://www.bls.gov/jlt/",
                            "yoy", 2, "Open jobs vs. a year ago. Published with about a two-month delay. Starts in late 2000.")),
    ("Money and credit", Series("M2SL", "Money supply (M2)", "Board of Governors of the Federal Reserve",
                                "https://www.federalreserve.gov/releases/h6/", "yoy", 1,
                                "Cash, checking and savings balances vs. a year ago.")),
    ("Money and credit", Series("DRTSCILM", "Banks tightening loans", "Board of Governors of the Federal Reserve",
                                "https://www.federalreserve.gov/data/sloos.htm", "level", 1,
                                "Share of banks making business loans harder to get (quarterly survey).", frequency="Quarterly")),
]

# Added 2026-12 (all promoted into the model in config.json except the short-history ones).
_FRBSF_NEWS = "https://www.frbsf.org/wp-content/uploads/news_sentiment_data.xlsx"
LAB_CANDIDATES += [
    ("News and mood", Series("NEWS_SENT", "News sentiment", "Federal Reserve Bank of San Francisco",
                             "https://www.frbsf.org/research-and-insights/data-and-indicators/daily-news-sentiment-index/",
                             "level", 1,
                             "The tone of economics articles in 24 major U.S. newspapers, scored by counting positive and "
                             "negative words. Above 0 = more upbeat than usual.",
                             frequency="Daily", source="frbsf", download_url=_FRBSF_NEWS,
                             page_url="https://www.frbsf.org/research-and-insights/data-and-indicators/daily-news-sentiment-index/")),
    ("News and mood", Series("USEPUINDXM", "Policy uncertainty in the news", "Baker, Bloom and Davis (policyuncertainty.com)",
                             "https://www.policyuncertainty.com/", "level", 1,
                             "Counts newspaper articles that mention the economy, government policy and uncertainty together. "
                             "Higher = more worry in the news.")),
    ("News and mood", Series("EMVOVERALLEMV", "Market swings in the news", "Baker, Bloom, Davis and Kost via FRED",
                             "https://www.policyuncertainty.com/EMV_monthly.html", "level", 1,
                             "Counts newspaper articles about the economy and stock-market swings, scaled to look like the VIX.")),
    ("Market stress", Series("STLFSI4", "Financial stress index", "Federal Reserve Bank of St. Louis",
                             "https://fred.stlouisfed.org/series/STLFSI4", "level", 1,
                             "18 market readings (interest rates, spreads, swings) rolled into one. 0 = normal stress.",
                             frequency="Weekly")),
    ("Money and credit", Series("AAA10Y", "Safest-company bond spread", "Moody's via FRED", "https://fred.stlouisfed.org/series/AAA10Y",
                                "level", 0, "Extra interest the very safest companies pay over the government.",
                                frequency="Daily")),
    ("Money and credit", Series("TOTALSL", "Consumer credit", "Board of Governors of the Federal Reserve",
                                "https://www.federalreserve.gov/releases/g19/", "yoy", 2,
                                "What households owe on credit cards, car loans and student loans, vs. a year ago.")),
    ("Jobs", Series("SAHMREALTIME", "Recession warning (Sahm rule)", "Claudia Sahm via FRED",
                    "https://fred.stlouisfed.org/series/SAHMREALTIME", "level", 1,
                    "How far unemployment has risen from its low of the past year. 0.5 or more has marked the start of "
                    "every recent recession.")),
    ("Jobs", Series("AWHMAN", "Factory workweek", "U.S. Bureau of Labor Statistics", "https://www.bls.gov/ces/", "level", 1,
                    "Average weekly hours of factory workers. Employers usually trim hours before they cut jobs.")),
    ("Prices", Series("PCOPPUSDM", "Copper price change", "International Monetary Fund via FRED",
                      "https://fred.stlouisfed.org/series/PCOPPUSDM", "yoy", 1,
                      "Copper goes into almost everything that gets built, so its price is a rough read on world industry.")),
    ("Real economy", Series("RECPROUSM156N", "Recession probability", "Marcelo Piger (University of Oregon) via FRED",
                            "https://fred.stlouisfed.org/series/RECPROUSM156N", "level", 2,
                            "A model's estimate of the chance the U.S. is in a recession, from jobs, income, output and sales.")),
    ("Real economy", Series("PERMIT", "Building permits", "U.S. Census Bureau", "https://www.census.gov/construction/bps/",
                            "yoy", 1, "Permits for new homes vs. a year ago. They come before construction starts.")),
    ("Real economy", Series("NEWORDER", "Business equipment orders", "U.S. Census Bureau", "https://www.census.gov/manufacturing/m3/",
                            "yoy", 1, "New orders for business equipment (not aircraft or defense) vs. a year ago: a read on "
                            "companies' investment plans.")),
    ("Prices", Series("DTWEXBGS", "Dollar vs. trading partners", "Board of Governors of the Federal Reserve",
                      "https://www.federalreserve.gov/releases/h10/summary/", "yoy", 0,
                      "The dollar against a basket of other currencies, vs. a year ago. Starts in 2006, so it shortens the history.",
                      frequency="Daily")),
    ("Real economy", Series("WEI", "Weekly economic index", "Federal Reserve Bank of New York via FRED",
                            "https://www.newyorkfed.org/research/policy/weekly-economic-index", "level", 0,
                            "Ten weekly readings scaled to look like GDP growth. Starts in 2008, so it shortens the history.",
                            frequency="Weekly")),
]

# Candidates carried over from the Rates Terminal dashboard. "calc" series are built from FRED
# series in quant/data.py (DERIVED); "cftc" is the CFTC's public Traders in Financial Futures report.
_CFTC_TFF = "https://publicreporting.cftc.gov/resource/gpe5-46if.json"
LAB_CANDIDATES += [
    ("Real economy", Series("GACDFSA066MSFRBPHI", "Philly Fed factory survey", "Federal Reserve Bank of Philadelphia",
                            "https://www.philadelphiafed.org/surveys-and-data/regional-economic-analysis/manufacturing-business-outlook-survey",
                            "level", 0,
                            "Share of Philadelphia-area factories reporting better business minus worse. Tracks the ISM "
                            "factory survey closely and comes out mid-month, before the month ends.")),
    ("Rates", Series("POLICY_GAP", "Market-expected Fed moves", "Federal Reserve Bank of St. Louis (from Treasury yields)",
                     "https://fred.stlouisfed.org/series/DGS2", "level", 0,
                     "2-year Treasury yield minus the Fed's overnight rate. Below zero = the bond market expects rate "
                     "cuts; above zero = hikes.", frequency="Daily", source="calc",
                     page_url="https://fred.stlouisfed.org/series/DGS2")),
    ("Rates", Series("DFII10", "Real 10-year yield", "U.S. Treasury via the Federal Reserve",
                     "https://www.federalreserve.gov/releases/h15/", "level", 0,
                     "The 10-year yield after expected inflation (from inflation-protected bonds). Higher real yields "
                     "make future profits worth less today. Starts in 2003, so it shortens the history.",
                     frequency="Daily")),
    ("Money and credit", Series("NET_LIQ", "Fed net liquidity", "Board of Governors of the Federal Reserve",
                                "https://www.federalreserve.gov/releases/h41/", "yoy", 0,
                                "The Fed's balance sheet minus reverse-repo and the Treasury's cash account, vs. a year "
                                "ago: roughly how much Fed money is out in markets. Starts in 2003.",
                                frequency="Weekly", source="calc", page_url="https://fred.stlouisfed.org/series/WALCL")),
    ("Market stress", Series("COT_SPX_LEV", "Hedge funds' S&P futures bets", "Commodity Futures Trading Commission",
                             "https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm", "level", 0,
                             "Leveraged funds' net long position in E-mini S&P 500 futures, as a share of all open "
                             "contracts. Extremes often reverse. Starts in mid-2006.",
                             frequency="Weekly", source="cftc", download_url=_CFTC_TFF,
                             page_url="https://publicreporting.cftc.gov/stories/s/r4w3-av2u")),
    ("Rates", Series("ECB_GAP", "Europe vs. U.S. rates", "European Central Bank and Federal Reserve via FRED",
                     "https://fred.stlouisfed.org/series/ECBDFR", "level", 0,
                     "ECB deposit rate minus the Fed's overnight rate. Moves money between the euro and the dollar.",
                     frequency="Daily", source="calc", page_url="https://fred.stlouisfed.org/series/ECBDFR")),
    ("Prices", Series("DEXJPUS", "Yen vs. dollar", "Board of Governors of the Federal Reserve",
                      "https://www.federalreserve.gov/releases/h10/", "yoy", 0,
                      "Yen per dollar vs. a year ago. Up = weaker yen, which tends to help Japanese exporters.",
                      frequency="Daily")),
]

# Themes the page uses to group the model's inputs (any input not listed goes under "Other").
THEMES: list[tuple[str, str, list[str]]] = [
    ("Prices", "how fast things are getting more expensive", ["CPIAUCSL", "PCEPILFE", "MICH", "DCOILWTICO", "PCOPPUSDM", "DTWEXBGS"]),
    ("Jobs", "how easy it is to find and keep work", ["PAYEMS", "UNRATE", "ICSA", "SAHMREALTIME", "AWHMAN", "JTSJOL"]),
    ("Interest rates", "what borrowing costs, short and long term", ["FEDFUNDS", "T10Y2Y", "T10Y3M", "DGS10", "T10YIE", "POLICY_GAP", "DFII10", "ECB_GAP"]),
    ("Business activity", "how much factories and companies are producing and planning", ["GDPC1", "INDPRO", "CFNAI", "NEWORDER", "RECPROUSM156N", "WEI", "GACDFSA066MSFRBPHI"]),
    ("Shoppers and homes", "what households are buying and building", ["RSAFS", "HOUST", "PERMIT"]),
    ("Money and credit", "how much money is around and how easy it is to borrow", ["M2SL", "TOTALSL", "DRTSCILM", "BAA10Y", "AAA10Y", "DEXUSEU", "DEXJPUS", "NET_LIQ"]),
    ("Market stress", "how nervous investors and lenders are", ["VIXCLS", "NFCI", "STLFSI4", "COT_SPX_LEV"]),
    ("News and mood", "how people and newspapers feel about the economy", ["UMCSENT", "NEWS_SENT", "USEPUINDXM", "EMVOVERALLEMV"]),
    ("Weather", "how unusual U.S. temperature and rain are for the time of year", ["US_TEMP", "US_RAIN"]),
]

# Per-ticker candidates built from the ticker's own monthly prices (no download needed).
PRICE_CANDIDATES = {
    "MOM12": ("Price trend", "12-month trend (momentum)",
              "The ticker's own return over the past 12 months. Tests whether recent winners keep winning."),
    "VOL12": ("Price trend", "12-month bumpiness",
              "How much the ticker swung month to month over the past year (annualized volatility)."),
    "PXREL": ("Price vs history", "Price vs its 5-year average",
              "How far above (+) or below (-) its own average price of the past 5 years the ticker trades, in %. "
              "Tests whether a ticker that is expensive relative to its own history tends to do worse next, and a cheap one better."),
}
