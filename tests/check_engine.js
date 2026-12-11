// Verifies the browser engine reproduces the Python backtests stored by build.py,
// in both modes ("all inputs" and "significant only").
// Run: node tests/check_engine.js
const fs = require("fs"), path = require("path");
const E = require("../site/engine.js");
const site = path.join(__dirname, "..", "site");
const D = JSON.parse(fs.readFileSync(path.join(site, "data.json"), "utf8"));
const X = D.inputs.map((c) => D.X[c]);
let worst = 0, n = 0;
for (const meta of D.targets) {
  const tg = JSON.parse(fs.readFileSync(path.join(site, "t", meta.symbol + ".json"), "utf8"));
  for (const h of D.horizons) {
    for (const [key, sel] of [["check", null], ["check_sel", D.select_t]]) {
      const py = tg.stats[String(h)][key];
      const js = E.walkForward(X, tg.prices, D.cash_rate, h, D.ridge_alpha, 60, null, sel);
      if (js.rows.length !== py.months) throw new Error(`${tg.symbol} h=${h} ${key}: months ${js.rows.length} vs ${py.months}`);
      if (!py.months) continue;
      const d1 = Math.abs(js.strategy.cagr - py.strategy_cagr), d2 = Math.abs(js.oosErrSd - py.oos_error_sd);
      const d = Math.max(d1, d2 / 100);
      if (d > worst) worst = d;
      n++;
    }
  }
}
console.log(`checked ${n} target/horizon/mode backtests, worst difference ${worst.toExponential(2)}`);
if (worst > 1e-6) { console.error("MISMATCH"); process.exit(1); }
