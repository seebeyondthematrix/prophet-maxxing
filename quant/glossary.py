"""Plain-English explanations shown when you hover over the (?) icons."""

HELP = {
    "target": "The stock or index we're trying to explain. Prices come from Yahoo Finance and include dividends.",
    "horizon": "How far ahead we look. '3 months' asks: does today's data say anything about the next 3 months of returns?",
    "correlation": "From -1 to +1. Near +1: when this input is high, returns tend to be high. Near -1: the opposite. "
                   "Near 0: no straight-line link. Correlation alone never proves cause and effect.",
    "r_squared": "Share of the ups and downs in returns that this input 'explains'. 0.05 means 5%. "
                 "For stock returns, even a few percent is notable.",
    "p_value": "Rough odds of seeing a link this strong by pure luck. Below 0.05 is the usual bar. "
               "Adjusted for overlapping months so it isn't overconfident.",
    "lag": "How many months earlier the input is measured. A strong value at lag 6 means the input from 6 months "
           "ago lined up with returns, suggesting it may lead the market.",
    "rolling": "The correlation recalculated over a moving 5-year window. If it flips sign a lot, the relationship "
               "isn't stable and shouldn't be trusted much.",
    "weight": "How many percentage points of expected return the model adds when this input is one 'standard "
              "deviation' above its usual level (a typical-sized move). Positive: high values are bullish.",
    "t_stat": "How confident the fit is that the weight isn't zero. Roughly, beyond +2 or -2 is meaningful.",
    "ridge": "Shrinks all weights toward zero so the forecast stays near the long-run average unless the evidence is "
             "strong. With many inputs, some patterns in the past are just coincidence; shrinking keeps them from "
             "swinging the forecast. In honest replays across all tickers, strong shrinkage gave smaller misses "
             "(narrower ranges) and slightly better results than barely shrinking.",
    "zscore": "How unusual today's value is: 0 is average, +1 is a typical high, +2 is rare.",
    "percentile": "Where today's value ranks in its own history. 90 means higher than 90% of past months.",
    "backtest": "Replays history month by month. Each month the model is fit only on data that was public "
                "at the time, then decides: hold the target or hold cash (T-bills).",
    "cagr": "Average yearly growth rate, compounded.",
    "past_winners": "The same bucket and rules, but ranking tickers only by their own past average return, with no "
                    "economic data. The gap between the strategy and this line is what the economic signals add.",
    "volatility": "How bumpy the ride was (yearly standard deviation of returns). Lower is smoother.",
    "sharpe": "Return above cash per unit of bumpiness. Above 0.5 is decent, above 1 is very good.",
    "drawdown": "Largest drop from a peak to a later low.",
    "hit_rate": "How often the model called the direction (beat cash or not) correctly. 50% is a coin flip.",
    "expected": "The model's best guess for the return over the horizon, given today's inputs and the weights.",
    "range": "80% range: based on how wrong the model was in the backtest, the outcome landed inside a range "
             "this wide about 4 times out of 5.",
    "prob_up": "The model's estimated chance the return is above zero.",
    "contribution": "How much each input is pushing today's forecast up or down: weight × how unusual it is today.",
    "pub_lag": "Months we assume pass before a number is public. CPI for March comes out in mid-April, so it's "
               "only usable from the end of April. Keeps the backtest honest.",
    "transform": "How the raw number is converted. Year-over-year (%) removes seasonal patterns and growth trends.",
    "revisions": "FRED gives today's revised numbers, which can differ from what was first reported. This makes "
                 "backtests look slightly better than they would have in real time.",
    "selection": "Should weak inputs be used at all? 'Only significant ones' gives a weight only to inputs whose link "
                 "to later returns passed the usual test (p below 0.05). In the backtest the test is redone every "
                 "month using only past data, so choosing inputs can't peek at the future.",
    "in_model": "'In model' means this input passed the significance test and gets a weight. 'Left out' means its "
                "link could easily be luck, so its weight is zero.",
    "used_pct": "In the backtest the significance test is redone every month. This is the share of months in which "
                "the input passed and was used.",
    "growth": "If you had put $1 in at the start, what it would be worth at each point. Log scale: equal steps up "
              "mean equal percentage gains.",
    "drawdown_chart": "How far below its last high each strategy was at each point. 0% means at a new high.",
    "search": "Type a ticker (like AAPL) or a name (like Apple). If it isn't listed, the site owner can add it "
              "from GitHub in a few minutes.",
    "weather": "Weather comes from NOAA: monthly temperature and rain+snow across the lower 48 states, compared "
               "with the usual for that month so the normal seasons don't count as a signal.",
    "stress": "Instead of one fixed range, this one reads how much the price has been swinging day to day over the "
              "last few weeks. Misses tend to be bigger after jumpy stretches, so the range widens then and narrows when "
              "things are calm. How strongly it reacts is learned only from past misses.",
    "coverage": "Out of all past forecasts, how often the actual result landed inside the 80% range given at the "
                "time. Close to 80% means the range is honest; much higher means it was wider than needed.",
    "lab_width": "Width of the 80% forecast range, in percentage points, measured on honest backtests. If adding a "
                 "variable makes the model's misses smaller, the range gets narrower (a negative change).",
    "required_return": "What this ticker should earn over the period just for the market risk it carries, before "
                       "looking at the economy: the safe Treasury rate plus its beta times the stock market's extra "
                       "reward (the equity risk premium). The forecast starts here.",
    "beta": "How much the ticker tends to move when the whole market (SPY) moves 1%. 1 = in step with the market, "
            "1.5 = 50% more, 0 = unrelated (like many bond funds). Measured on the last 60 months of returns.",
    "erp": "Equity risk premium: the extra return per year investors expect from stocks over safe Treasury bonds. We "
           "use Aswath Damodaran's monthly estimate, worked out from what S&P 500 prices imply.",
    "risk_free": "What a U.S. Treasury of about the same length pays per year. You could earn this with almost no risk.",
    "edge": "Best guess minus the required return, in percentage points over the period. Positive: today's economy "
            "points to more than the ticker's risk alone would earn. Edges are usually small; big ones deserve doubt.",
    "call": "Overweight: edge of at least +2 points a year (scaled to the period), so hold more than its normal share. "
            "Underweight: -2 or below, hold less. Market weight: in between, hold the normal share.",
}
