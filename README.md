# Econ vs. markets

A web page that tests whether economic data (inflation, jobs, rates, growth, sentiment, weather)
has historically lined up with future returns of an index, a sector, a bond or commodity fund, or a single stock.
It shows where every number comes from, fits weights from history (and lets you set your
own), runs an honest backtest, and gives a forecast with a range. A Variable Lab tests whether
extra variables would make that range tighter. Hover any (i) for a plain-English explanation.

It is one scrolling page over a 3D scene (a plug charging a quantum core that outputs the
ticker's real price history). The scene is decoration only: it loads after the content,
renders only while something moves, and lowers its own quality on slow devices.

Everything is free: FRED (no key needed), NOAA weather, Yahoo Finance prices, GitHub Actions and GitHub Pages.
The site is public to anyone who has the link.

## Open it

https://seebeyondthematrix.github.io/econ-quant-dashboard/

Add `#AAPL/6` to the address to open a specific ticker and horizon.

## Refresh the data

- **On demand:** the "Refresh now (Run workflow)" link at the top of the page, or the repo's
  **Actions** tab, then **Update data and site**, then **Run workflow**. It takes about 3 minutes.
- **Automatically:** weekdays at 13:00 UTC, and whenever code is pushed to `main`.

Each run downloads fresh data, runs the tests, recomputes everything and republishes the page.

## Add a ticker

About 120 tickers are built in (indexes, sectors, industries, international, bonds, commodities, large stocks).
Use the search box to find one. To add any other Yahoo Finance ticker:

1. Repo **Actions** tab, then **Update data and site**, then **Run workflow**.
2. Type tickers in **Tickers to add** (for example `PLTR, SHOP`), then click **Run workflow**.
3. The workflow checks each ticker exists, saves it to `config.json`, and rebuilds the site (about 5 minutes).

## Change what it tracks

Edit `config.json` on GitHub (pencil icon), commit, and the site rebuilds itself:

- `targets`: tickers to analyze. Group `stock` shows under "Single stocks", anything else under "Indexes and sectors".
- `extra_fred_series`: any FRED series ID, with a transform (`level`, `yoy`, `mom_diff`, `diff12`) and publication lag in months.
- `weather_inputs`: `tavg` (temperature) and `pcp` (rain and snow), from NOAA, as differences from the normal for that month.
- `select_p`: how strict the "significant only" test is (0.05 is the usual bar).
- `analysis_start_year`, `horizons`, `ridge_alpha` (how cautious the fitted weights are).
- `promoted`: IDs of Variable Lab candidates (for example `"NFCI"`) to make permanent model inputs for everyone.

## One-time GitHub setup

1. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. **Actions** tab: if asked, enable workflows. Then run **Update data and site** once.

## Sections of the page

One page; the buttons at the top jump to a section and links like `?t=AAPL&h=6#lab` open a ticker,
horizon and section directly. Every section starts with a short "What this section shows" card.

| Section | What it shows |
| --- | --- |
| Overview | Price chart with a forecast cone, what's pushing the forecast, and how unusual the economy is today. |
| Weights | Choose "only significant inputs" or "all inputs", see the weights as a chart, and drag sliders for your own (saved in your browser). |
| Backtest | Growth of $1 and drops from the peak for significant-only, all-inputs and buy-and-hold, plus a scorecard. |
| Links | Correlation of each input with later returns (faded = could be luck), a 0–12 month lead/lag map, and a rolling 5-year correlation. |
| Economy | Where each input sits today vs. its history, with a chart of any input. |
| Variable Lab | The stress-aware range, and 18 candidate variables, each scored by how much it narrows the honest backtest range. Switch any on to add it to the model. |
| Sources | Source, agency, transform, publication lag, latest value, pull time and the exact downloaded file for every number. |

## Variable Lab and the stress-aware range

The forecast range comes from how wrong the model was in the walk-forward backtest, so a variable only
"tightens the range" if it makes those honest misses smaller. Each candidate (VIX, credit spreads,
financial conditions, rates, oil, the dollar, housing, job openings, M2, lending standards, price momentum
and volatility) is added to the standard inputs on its own and the backtest is rerun; the Lab shows the
change in range width, return per year and hit rate on the same months. Expect most changes to be tiny.

The stress-aware range (on by default, switch in the Lab) scales the range by the ticker's past-12-month
volatility, with the ratio learned only from misses known at the time. Across tested tickers it was about
10% narrower on average while landing closer to the 80% target.

## Only significant inputs

By default the model only gives a weight to inputs whose link to later returns passes a p < 0.05 test
(Newey-West, so overlapping months don't make it overconfident). Others get a weight of zero. In the
backtest that test is redone every month using only past data, so choosing inputs never peeks at the future.
Switch to "All inputs" on the Weights tab to compare: ridge regression then shrinks weak inputs instead of dropping them.

## How the backtest avoids cheating

- **Publication lag:** each series is shifted by the months it takes to be released (CPI 1, GDP 3 after the quarter starts).
- **No future fitting:** at month *t*, the model only trains on months whose outcome was already known.
- **No future scaling:** inputs are standardized with past-only averages.
- **Known gap:** FRED serves today's revised numbers, not first-print values, which flatters results slightly.

## Code layout

- `build.py`: pulls data, computes stats, writes `site/data.json`, one `site/t/<TICKER>.json` per ticker, `site/lab.json` (Lab candidates) and `site/raw/*.csv`
- `scripts/add_tickers.py`: adds tickers to `config.json` (used by the workflow's "Tickers to add" box)
- `quant/`: data download (FRED, NOAA, Yahoo) and pull log, transforms, statistics, plain-English glossary
- `quant/lab.py`: scoring for Variable Lab candidates
- `site/`: the page (`index.html`, `app.js`, `engine.js` for in-browser math, `style.css`)
- `site/scene/`: the 3D scene (Three.js). `config.js` holds the section ranges, story stages and camera path in one place; one file per object (`Plug`, `Outlet`, `CircuitTraces`, `QuantumCore`, `DataStream`, `Effects`); `main.js` runs it
- `tests/`: Python unit tests, and `check_engine.js`, which confirms the browser math matches Python
- `.github/workflows/update.yml`: the refresh-and-publish job

Run locally (optional): `pip install -r requirements.txt && python build.py && cd site && python -m http.server`, then open http://localhost:8000.

Not investment advice.
