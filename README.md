# Econ vs. markets

A web page that tests whether economic data (inflation, jobs, rates, growth, sentiment, weather)
has historically lined up with future returns of an index, a sector, a bond or commodity fund, or a single stock.
It shows where every number comes from, fits weights from history (and lets you set your
own), runs an honest backtest, and gives a forecast with a range. Hover any (?) for a
plain-English explanation.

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

## One-time GitHub setup

1. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. **Actions** tab: if asked, enable workflows. Then run **Update data and site** once.

## Sections of the page

Every tab starts with a short "What this tab shows" card, and every (i) button explains a term in plain English.

| Tab | What it shows |
| --- | --- |
| Overview | Price chart with a forecast cone, what's pushing the forecast, how unusual the economy is today, and a mini backtest. |
| Weights | Choose "only significant inputs" or "all inputs", see the weights as a chart, and drag sliders for your own (saved in your browser). |
| Backtest | Growth of $1 and drops from the peak for significant-only, all-inputs and buy-and-hold, plus a scorecard. |
| Links | Correlation of each input with later returns (faded = could be luck), a 0–12 month lead/lag map, and a rolling 5-year correlation. |
| Economy | Where each input sits today vs. its history, with a chart of any input. |
| Sources | Source, agency, transform, publication lag, latest value, pull time and the exact downloaded file for every number. |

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

- `build.py`: pulls data, computes stats, writes `site/data.json`, one `site/t/<TICKER>.json` per ticker, and `site/raw/*.csv`
- `scripts/add_tickers.py`: adds tickers to `config.json` (used by the workflow's "Tickers to add" box)
- `quant/`: data download (FRED, NOAA, Yahoo) and pull log, transforms, statistics, plain-English glossary
- `site/`: the page (`index.html`, `app.js`, `engine.js` for in-browser math, `style.css`)
- `tests/`: Python unit tests, and `check_engine.js`, which confirms the browser math matches Python
- `.github/workflows/update.yml`: the refresh-and-publish job

Run locally (optional): `pip install -r requirements.txt && python build.py && cd site && python -m http.server`, then open http://localhost:8000.

Not investment advice.
