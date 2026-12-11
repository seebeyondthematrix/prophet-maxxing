// Verifies the browser engine reproduces the Python backtests stored by build.py,
// in both modes ("all inputs" and "significant only").
// Run: node tests/check_engine.js
const fs = require("fs"), path = require("path");
const E = require("../site/engine.js");
const site = path.join(__dirname, "..", "site");
const D = JSON.parse(fs.readFileSync(path.join(site, "data.json"), "utf8"));
const X = D.inputs.map((c) => D.X[c]);
const cov = { n: 0, c80: 0, c50: 0 };
let worst = 0, n = 0;
for (const meta of D.targets) {
  const tg = JSON.parse(fs.readFileSync(path.join(site, "t", meta.symbol + ".json"), "utf8"));
  for (const h of D.horizons) {
    for (const [key, sel] of [["check", null], ["check_sel", D.select_t]]) {
      const py = tg.stats[String(h)][key];
      const js = E.walkForward(X, tg.prices, D.cash_rate, h, D.ridge_alpha, 60, null, sel);
      if (sel !== null && h === 3) {   // calibration of the stress-aware range (see engine.stressRange)
        const sr = E.stressRange(js, tg.gauge, h);
        if (sr.scored >= 24) { cov.n++; cov.c80 += sr.stress.coverage; cov.c50 += sr.stress.coverage50; }
      }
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
// Ranges must stay honest: on average, the 80% range should contain about 80% of past outcomes
// and the middle-half range about 50% (3-month horizon, all tickers).
const c80 = cov.c80 / cov.n, c50 = cov.c50 / cov.n;
console.log(`stress-aware range contained ${(c80 * 100).toFixed(1)}% (target 80) and ${(c50 * 100).toFixed(1)}% (target 50) over ${cov.n} tickers`);
if (!(c80 > 0.74 && c80 < 0.88 && c50 > 0.43 && c50 < 0.6)) { console.error("RANGE CALIBRATION OFF"); process.exit(1); }
if (worst > 1e-6) { console.error("MISMATCH"); process.exit(1); }
