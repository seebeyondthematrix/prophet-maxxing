# Econ vs. markets

A web page that tests whether economic data (inflation, jobs, rates, growth, sentiment)
has historically lined up with future returns of an index, a sector, or a single stock.
It shows where every number comes from, fits weights from history (and lets you set your
own), runs an honest backtest, and gives a forecast with a range. Hover any (?) for a
plain-English explanation.

Everything is free: FRED (no key needed), Yahoo Finance prices, GitHub Actions and GitHub Pages.
The site is public to anyone who has the link.

## Open it

`https://<your-github-username>.github.io/econ-quant-dashboard/`

## Refresh the data

- **On demand:** the "Refresh now (Run workflow)" link at the top of the page, or the repo's
  **Actions** tab, then **Update data and site**, then **Run workflow**. It takes about 3 minutes.
- **Automatically:** weekdays at 13:00 UTC, and whenever code is pushed to `main`.

Each run downloads fresh data, runs the tests, recomputes everything and republishes the page.

## Change what it tracks

Edit `config.json` on GitHub (pencil icon), commit, and the site rebuilds itself:

- `targets`: tickers to analyze. Group `stock` shows under "Single stocks", anything else under "Indexes and sectors".
- `extra_fred_series`: any FRED series ID, with a transform (`level`, `yoy`, `mom_diff`, `diff12`) and publication lag in months.
- `analysis_start_year`, `horizons`, `ridge_alpha` (how cautious the fitted weights are).

## One-time GitHub setup

1. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. **Actions** tab: if asked, enable workflows. Then run **Update data and site** once.

## Sections of the page

| Section | What it shows |
| --- | --- |
| Forecast | Expected return, 80% range, chance of a gain, and what's pushing it up or down. |
| Weights | Fitted weights (ridge regression on standardized inputs) with t-stats, plus sliders for your own (saved in your browser). |
| Backtest | Walk-forward: each month, refit only on data public at the time; hold the target if the forecast beats T-bills, else T-bills. Compared with buy-and-hold. |
| Correlations | Correlation with forward returns (overlap-adjusted p-values), a 0–12 month lead/lag map, and a rolling 5-year correlation. |
| Now vs. history | Latest value, long-run average, z-score and percentile for each input. |
| Sources | FRED ID, original agency, transform, publication lag, latest observation, pull time, and the exact files downloaded. |

## How the backtest avoids cheating

- **Publication lag:** each series is shifted by the months it takes to be released (CPI 1, GDP 3 after the quarter starts).
- **No future fitting:** at month *t*, the model only trains on months whose outcome was already known.
- **No future scaling:** inputs are standardized with past-only averages.
- **Known gap:** FRED serves today's revised numbers, not first-print values, which flatters results slightly.

## Code layout

- `build.py`: pulls data, computes stats, writes `site/data.json` and `site/raw/*.csv`
- `quant/`: data download and pull log, transforms, statistics, plain-English glossary
- `site/`: the page (`index.html`, `app.js`, `engine.js` for in-browser math, `style.css`)
- `tests/`: Python unit tests, and `check_engine.js`, which confirms the browser math matches Python
- `.github/workflows/update.yml`: the refresh-and-publish job

Run locally (optional): `pip install -r requirements.txt && python build.py && cd site && python -m http.server`, then open http://localhost:8000.

Not investment advice.
