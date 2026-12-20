# prophet-maxxing

A web page that tests whether 37 economic measurements (inflation, jobs, rates, growth, credit, market stress,
news sentiment, weather)
has historically lined up with future returns of an index, a sector, a bond or commodity fund, or a single stock.
It shows where every number comes from, fits weights from history (and lets you set your
own), runs an honest backtest, and gives a forecast with a range. A Variable Lab tests whether
extra variables would make that range tighter. Hover any (i) for a plain-English explanation.

It's a guided walkthrough you flick through like pages: each step pins in place while you read and lifts
away as the next one rises in, over a 3D scene (a plug charging a quantum core that outputs the ticker's
real price history). The scene is decoration only: it loads after the content, draws only while
something moves, and lowers its own quality on slow devices.

Everything is free: FRED (no key needed), the San Francisco Fed's news sentiment index, NOAA weather, Yahoo Finance
prices, GitHub Actions and GitHub Pages. Today's estimate is always shown at the top right, and updates live as
you change weights, toggles or Lab variables. All times are shown in New York time.
The site is public to anyone who has the link.

## Open it

https://seebeyondthematrix.github.io/prophet-maxxing/

Add `#AAPL/6` to the address to open a specific ticker and horizon.

## Refresh the data

- **On demand:** the "Refresh now (Run workflow)" link at the top of the page, or the repo's
  **Actions** tab, then **Update data and site**, then **Run workflow**. It takes about 3 minutes.
- **Automatically:** weekdays at 8 AM New York time (the workflow has two UTC schedules and a small gate that
  keeps the right one for daylight saving), and whenever code is pushed to `main`.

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

## How it's calculated (copyable)

The **How it's calculated** button at the top opens the complete method (data, publication delays, z-scores,
the luck test, ridge weights, the honest replay, the range math, the leaderboard, what was tried, limitations)
filled in with the current ticker's numbers, with one-click **Copy** (Markdown) and **Download .md**.

## The walkthrough

The buttons at the top jump to a chapter; links like `?t=AAPL&h=6#range` open a ticker, horizon and page
directly. Details (tables, sliders, full lists) open in a side panel so the pages stay short.

Four tabs: the strategy first, then one ticker's forecast, then what drives it, then the reference material.

| Tab · page | What it explains |
| --- | --- |
| **Strategy** · Today's bucket | The long-only bucket to buy today (top 5, 10 or 20 tickers), for holds of 3 months to 5 years, chosen by the self-tuning strategy, with its tested record. Funds-only (fairer) or all tickers. |
| Strategy · Would it have worked? | $1 invested: the strategy vs SPY, "past winners only" (no economic data) and all tickers equally. |
| Strategy · How it improves itself | Which of its 6 settings it used each month, chosen from its own past-3-year results. Panel: every setting's record and today's bucket. |
| **Forecast** · Today's forecast | The edge vs the required return and the call (Overweight / Market weight / Underweight), the best guess, middle-half and 8-in-10 ranges, and chance of a gain, up front. Panel: how the required return is worked out, with sources. |
| Forecast · Where the price could go | The price chart with the forecast cone. |
| Forecast · Every ticker, compared | Every ticker ranked by edge (best guess minus its required return), each from its own model. Panels: full sortable table; a ticker × input grid. |
| **Signals** · What goes in | The 37 inputs and how unusual each is today (z-scores). Panels: all inputs by theme; each input's history. |
| Signals · Price vs its own history | How far the ticker trades above or below its own 5-year average, and how its next returns differed across five groups. |
| Signals · Signal or luck? | Correlations and the luck test (p-values). Panel: lead/lag map and rolling stability. |
| Signals · Weighing the evidence | Weights and what's pushing today's forecast. Panel: set your own weights. |
| Signals · Variable Lab | Extra variables with shorter histories. Panel: switch them into the model. |
| **Appendix** · In plain English | The method in four simple steps, whether it's the best way, and how accurate it is for the chosen ticker. |
| Appendix · Would it have worked? | The walk-forward replay, growth of $1. Panel: full scorecard. |
| Appendix · How sure can we be? | How the range comes from past misses, and the stress-aware range. |
| Appendix · The big picture | An interactive diagram of the whole flow. |
| Appendix · Sources | Where every number comes from. |

## What's in the model, and how the range was tightened

The forecast range comes from how wrong the model was in the walk-forward backtest, so a variable only
"tightens the range" if it makes those honest misses smaller. In December 2026 every candidate was tested that
way across all 122 tickers × 4 horizons (35 candidates, chosen on months before 2015 and checked on 2015
onward):

- No single variable helped much on its own: the best narrowed the range by about 1%, and most widened it.
- What did help was **stronger shrinkage** (`ridge_alpha` from 0.1 to 20): forecasts stay near the long-run
  average unless the evidence is strong. With that, adding **every candidate with a full history since 2000**
  (a rule, not a pick of winners) helped a little more. Result vs. the previous model, same months: about 2.5%
  narrower at 3 months, 4–5% at 6 months, 1.5–3% at 12 months, with slightly better returns and hit rates.
- **News sentiment** (San Francisco Fed, words in 24 newspapers' economics articles since 1980) is included; it
  neither helps nor hurts the forecast so far. Two other inputs are also built from newspaper text (policy
  uncertainty, market swings in the news). Per-company news sentiment needs a paid or keyed news service, or
  years of collected headlines, before it can be tested honestly.

So the model now has 37 inputs (`promoted` in `config.json`). The Variable Lab keeps the rest: series that start
later (expected inflation, job openings, the dollar index, the weekly economic index) and the ticker's own
price trend and volatility.

The stress-aware range (on by default) reads the ticker's recent daily price swings (an exponentially
weighted volatility, `quant/lab.py: bumpiness`) and learns, only from misses already known at each date,
how much bigger misses get when that is high. Ranges are log-normal shaped, so they never go below −100%, and
use Student-t multipliers based on how many independent past misses there are (overlapping 12-month windows
hold only about one per year). Across all tickers and horizons it gives ranges about 8% narrower than a fixed
range, still containing about 81% of outcomes (target 80%, and 79–83% at each horizon); the middle-half range
contains 52% (target 50%). `tests/check_engine.js` fails CI if that calibration drifts.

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
- `quant/anchor.py`: layer 1 of the five-layer model, the required return: (Treasury yield for the horizon + Blume-adjusted 60-month beta vs SPY × Damodaran's implied equity risk premium) × h/12, every ingredient point-in-time. The forecast is the required return plus the economy's push; edge = forecast − required return
- `quant/lab.py`: scoring for Variable Lab candidates
- `build_macro.py`: builds `site/macro.json` for the **Macro** tab (run on its own in about 30 seconds, and at the end of `build.py`)
- `quant/macro.py`: Treasury yield decomposition (each tenor's change split into a short end piece and a term premia piece three ways: straight minus the 2-year, beta to the 2-year, and PCA of daily curve moves, all estimated on the 500 days before each day) and the monthly macro regime (growth x inflation quadrant, risk appetite, yield-curve shape, Fed and liquidity stance), every input point-in-time
- `quant/macro_panels.py`: the Macro tab's curve snapshot (nominal, real, breakeven curves and spreads) and stress and liquidity series
- `site/scene/Burst.js`: the explosion of light when the page reaches Sources
- `scripts/board.js`: builds `site/board.json`, every ticker's forecast, using `site/engine.js` (run in CI after `build.py`)
- `scripts/strategy.js`: builds `site/strategy.json`: every ticker's walk-forward forecasts for holds of 3–60 months, the long-only bucket in 6 settings, the self-tuning strategy and its benchmarks (run in CI after the leaderboard)
- `scripts/changelog.js`: builds `site/changes.json` from the last 25 commits (who, when, summary) for the header's "Updated" button and change log. Write a clear first line in each commit message: it is what everyone sees there.
- `site/`: the page (`index.html`, `app.js`, `engine.js` for in-browser math, `diagram.js` for the flow diagram, `style.css`)
- `site/scene/`: the 3D scene (Three.js). `config.js` holds the pages, chapters, story stages and camera path in one place; `progress.js` does the page flicking; one file per object (`Plug`, `Outlet`, `CircuitTraces`, `QuantumCore`, `DataStream`, `Effects`); `main.js` runs it
- `tests/`: Python unit tests, and `check_engine.js`, which confirms the browser math matches Python
- `.github/workflows/update.yml`: the refresh-and-publish job

Run locally (optional): `pip install -r requirements.txt && python build.py && cd site && python -m http.server`, then open http://localhost:8000.

Not investment advice.
