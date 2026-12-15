// Verifies the browser engine reproduces the Python backtests stored by build.py,
// in both modes ("all inputs" and "significant only"), plus layer 1: the required return
// (anchor), today's best guess, edge and call.
// Run: node tests/check_engine.js
const fs = require("fs"), path = require("path");
const E = require("../site/engine.js");
const site = path.join(__dirname, "..", "site");
const D = JSON.parse(fs.readFileSync(path.join(site, "data.json"), "utf8"));
const X = D.inputs.map((c) => D.X[c]);
const cov = { n: 0, c80: 0, c50: 0 };
let worst = 0, n = 0, nA = 0;
for (const meta of D.targets) {
  const tg = JSON.parse(fs.readFileSync(path.join(site, "t", meta.symbol + ".json"), "utf8"));
  for (const h of D.horizons) {
    const st = tg.stats[String(h)];
    const anc = E.anchorSeries(D.rf[String(h)], D.erp, tg.beta, h), aNow = E.lastOk(anc);
    const bump = (d, what) => { if (!(d <= 1e-6)) throw new Error(`${tg.symbol} h=${h} ${what}: off by ${d}`); if (d > worst) worst = d; };
    bump(Math.abs(aNow - st.anchor.value), "anchor");
    bump(Math.abs(E.blume(st.anchor.beta_raw) - st.anchor.beta_adj), "beta_adj");
    for (const [bk, fk] of [["blend", "fit_sel"], ["blend_all", "fit"]]) {
      const f = st[fk], fc = E.forecast(X, f.intercept, D.inputs.map((c) => f.weights[c] ?? 0), 1, aNow);
      const py = st[bk];
      bump(Math.abs(fc.exp - py.expected), bk + " expected");
      bump(Math.abs(fc.exp - aNow - py.edge), bk + " edge");
      const call = E.callFor(fc.exp - aNow, h, D.call.over, D.call.under);
      if (call !== py.call) throw new Error(`${tg.symbol} h=${h} ${bk} call ${call} vs ${py.call}`);
      nA++;
    }
    for (const [key, sel] of [["check", null], ["check_sel", D.select_t]]) {
      const py = st[key];
      const js = E.walkForward(X, tg.prices, D.cash_rate, h, D.ridge_alpha, 60, null, sel, anc);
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
console.log(`checked ${n} target/horizon/mode backtests and ${nA} anchor/best-guess/edge/call sets, worst difference ${worst.toExponential(2)}`);
// Ranges must stay honest: on average, the 80% range should contain about 80% of past outcomes
// and the middle-half range about 50% (3-month horizon, all tickers).
const c80 = cov.c80 / cov.n, c50 = cov.c50 / cov.n;
console.log(`stress-aware range contained ${(c80 * 100).toFixed(1)}% (target 80) and ${(c50 * 100).toFixed(1)}% (target 50) over ${cov.n} tickers`);
if (!(c80 > 0.74 && c80 < 0.88 && c50 > 0.43 && c50 < 0.6)) { console.error("RANGE CALIBRATION OFF"); process.exit(1); }
if (worst > 1e-6) { console.error("MISMATCH"); process.exit(1); }
