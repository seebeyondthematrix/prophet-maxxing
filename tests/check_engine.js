// Verifies the browser engine reproduces the Python backtest stored in site/data.json.
// Run: node tests/check_engine.js
const E = require("../site/engine.js");
const D = require("../site/data.json");
let worst = 0, n = 0;
for (const tg of D.targets) {
  for (const h of D.horizons) {
    const py = D.stats[tg.symbol][String(h)].check;
    const js = E.walkForward(D.inputs.map((c) => D.X[c]), tg.prices, D.cash_rate, h, D.ridge_alpha);
    const d1 = Math.abs(js.strategy.cagr - py.strategy_cagr), d2 = Math.abs(js.oosErrSd - py.oos_error_sd);
    if (js.rows.length !== py.months) throw new Error(`${tg.symbol} h=${h}: months ${js.rows.length} vs ${py.months}`);
    worst = Math.max(worst, d1, d2 / 100); n++;
  }
}
console.log(`checked ${n} target/horizon pairs, worst difference ${worst.toExponential(2)}`);
if (worst > 1e-6) { console.error("MISMATCH"); process.exit(1); }
