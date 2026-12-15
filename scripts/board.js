// Leaderboard: today's forecast for every ticker, computed with the page's own engine
// (site/engine.js), so the numbers match what the page shows for that ticker.
//
// For every ticker x horizon x model choice ("sel" = only inputs that passed the luck test,
// "all" = all inputs, shrunk) it records the best guess, the miss sizes behind the ranges,
// the honest-replay track record, and which inputs matter for that ticker (each ticker gets
// its own luck test and its own weights).
//
//   node scripts/board.js site      -> writes site/board.json
const fs = require("fs"), path = require("path");
const site = path.resolve(process.argv[2] || "site");
const E = require(path.join(site, "engine.js"));
const D = JSON.parse(fs.readFileSync(path.join(site, "data.json")));
const X = D.inputs.map((c) => D.X[c]);
const r = (v, d = 3) => (E.ok(v) ? +v.toFixed(d) : null);

const rows = [];
for (const meta of D.targets) {
  const tg = JSON.parse(fs.readFileSync(path.join(site, "t", `${meta.symbol}.json`)));
  const px = tg.prices;
  let last = px.length - 1; while (last >= 0 && !E.ok(px[last])) last--;
  const back = (k) => (last - k >= 0 && E.ok(px[last - k]) ? (px[last] / px[last - k] - 1) * 100 : null);
  const row = { s: meta.symbol, g: meta.group, n: meta.label, r12: r(back(12), 2), r3: r(back(3), 2), h: {} };
  for (const h of D.horizons) {
    const st = tg.stats[String(h)];
    // layer 1: required return per month; the forecast starts here (see engine.anchorSeries)
    const anc = E.anchorSeries(D.rf[String(h)], D.erp, tg.beta, h), aNow = E.lastOk(anc);
    const out = { corr: {} };
    // each ticker's own pattern with each input: correlation and whether it passed the luck test
    for (const c of st.corr) out.corr[c.series] = [r(c.correlation, 2), c.p_value < D.select_p ? 1 : 0];
    for (const mode of ["sel", "all"]) {
      const bt = E.walkForward(X, px, D.cash_rate, h, D.ridge_alpha, 60, null, mode === "sel" ? D.select_t : null, anc);
      const fit = mode === "sel" ? st.fit_sel : st.fit;
      const w = D.inputs.map((c) => fit.weights[c] ?? 0);
      const fixedSd = E.ok(bt.oosErrSd) ? bt.oosErrSd : fit.resid_sd;
      const sr = E.stressRange(bt, tg.gauge, h);
      const fc = E.forecast(X, fit.intercept, w, fixedSd, aNow);
      let top = null, big = 0;
      fc.contrib.forEach((v, j) => { if (E.ok(v) && Math.abs(v) > big) { big = Math.abs(v); top = [D.inputs[j], r(v, 2)]; } });
      out[mode] = { exp: r(fc.exp), a: r(aNow), edge: r(fc.exp - aNow), call: E.callFor(fc.exp - aNow, h, D.call.over, D.call.under), sdS: r(sr.sdNow), sdF: r(fixedSd), z8: r(sr.z80Now, 4), z5: r(sr.z50Now, 4),
        used: mode === "sel" ? st.selected.length : D.inputs.length, top, r2: r(fit.r_squared),
        hit: r(bt.hitRate), cagr: r(bt.strategy?.cagr, 4), hold: r(bt.buyHold?.cagr, 4), months: bt.rows.length };
    }
    row.h[h] = out;
  }
  rows.push(row);
}
fs.writeFileSync(path.join(site, "board.json"), JSON.stringify({ built: D.built_at_iso || D.built_at_utc, inputs: D.inputs, rows }));
console.log(`wrote board.json: ${rows.length} tickers x ${D.horizons.length} horizons`);
