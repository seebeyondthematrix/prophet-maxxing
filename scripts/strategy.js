// The prophet-maxxing strategy: a long-only "bucket" of the highest-ranked tickers, tested the
// honest way (every decision uses only what was known at the time), plus a self-tuning version
// that keeps switching to whichever setting has worked best so far.
//
//   node scripts/strategy.js site      -> writes site/strategy.json
//
// How it works, for each holding period H (3 months to 5 years):
//  1. Every ticker gets its own walk-forward forecast of its next-H-month return each month
//     (site/engine.js walkForward: weights learned only from outcomes already known then).
//     Two models: the economy only, and the economy plus "price vs its 5-year average" (PXREL).
//  2. Each month a new "tranche" buys the top N tickers by forecast, equal weight, and holds
//     them for H months. With H tranches overlapping, the portfolio is always fully invested
//     (long only, no borrowing, no shorting). This is the standard way to test a hold period
//     without depending on which month you happened to start in.
//  3. Settings: N = 5, 10 or 20 tickers, times the two models = 6 versions of the strategy.
//  4. Self-tuning: at the start of each month it looks at how each version did over the past
//     36 months (returns already realized), and holds whichever did best. That choice is tested
//     the same honest way, so its record shows whether "learning from its own results" helps.
//  5. Benchmarks over the same months: holding SPY, buying all tickers equally, and "past winners
//     only": the same bucket ranked by each ticker's own past average return with no economic data.
//     The gap between the strategy and "past winners only" is what the economic signals add.
//  6. Two universes: all tickers, and funds/indexes only. The ticker list is today's list, so
//     companies that later failed aren't in it and past winners look like obvious picks
//     (survivorship bias). Funds and sector indexes rarely disappear, so that test is fairer.
const fs = require("fs"), path = require("path");
const site = path.resolve(process.argv[2] || "site");
const E = require(path.join(site, "engine.js"));
const D = JSON.parse(fs.readFileSync(path.join(site, "data.json")));

const HOLDS = [3, 6, 12, 24, 36, 60];
const SIZES = [5, 10, 20];
const MODELS = [
  { id: "econ", label: "Economy only" },
  { id: "px", label: "Economy + price vs its history" },
];
const BASE = { id: "base", label: "Past winners only (no economic data)" };
const UNIVERSES = [
  { id: "all", label: "All tickers", keep: () => true },
  { id: "funds", label: "Funds and indexes only", keep: (k) => k.g !== "stock" },
];
const LOOKBACK = 36, WARM = 12, DEFAULT = "econ|10";
const T = D.months.length, ok = E.ok;
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const r4 = (v, d = 4) => (ok(v) ? +v.toFixed(d) : null);
const ff = (col) => E.ffill(col, 2); // latest published value carried forward up to 2 months
const X = D.inputs.map((c) => ff(D.X[c]));

// one-off fit at the latest month (the same rules as one walk-forward step), for today's bucket
function predictNow(cols, px, h) {
  const y = E.fwd(px, h), Z = cols.map((c) => E.expandingZ(c));
  const dates = [];
  for (let t = 0; t < px.length; t++) if (ok(px[t]) && Z.every((c) => ok(c[t]))) dates.push(t);
  if (!dates.length) return null;
  const i = dates.length - 1, t = dates[i];
  if (t < T - 3) return null; // stale: no recent data for this ticker
  const known = dates.slice(0, Math.max(i - h + 1, 0)).filter((s) => ok(y[s]));
  if (known.length < 60) return null;
  const ytr = known.map((s) => y[s]);
  const tt = E.hacT(Z.map((c) => known.map((s) => c[s])), ytr, Math.max(h, 1));
  const used = Z.map((_, j) => j).filter((j) => Math.abs(tt[j]) > D.select_t);
  if (!used.length) return ytr.reduce((a, b) => a + b, 0) / ytr.length;
  const f = E.ridge(known.map((s) => used.map((j) => Z[j][s])), ytr, D.ridge_alpha);
  return f.b0 + used.reduce((s, j, q) => s + Z[j][t] * f.beta[q], 0);
}

// ---------- every ticker's honest monthly forecasts ----------
const tickers = [];
const t0 = Date.now();
for (const meta of D.targets) {
  const tg = JSON.parse(fs.readFileSync(path.join(site, "t", `${meta.symbol}.json`)));
  const px = tg.prices, pxrel = ff(tg.pxrel || px.map(() => null));
  const r1 = E.fwd(px, 1);
  const tk = { s: meta.symbol, n: meta.label, g: meta.group, r1, pxNow: [...pxrel].reverse().find(ok) ?? null, pred: {}, now: {} };
  for (const h of HOLDS) {
    const bt = E.walkForward([], px, D.cash_rate, h, D.ridge_alpha, 60, null, null);
    const p = new Array(T).fill(null);
    for (const r of bt.rows) p[r.t] = r.pred;
    tk.pred[`base|${h}`] = p;
    const y = E.fwd(px, h), known = [];
    for (let t = 0; t + h < T; t++) if (ok(y[t]) && t <= T - 1 - h) known.push(y[t]);
    tk.now[`base|${h}`] = known.length >= 60 ? mean(known) : null;
  }
  for (const m of MODELS) {
    const cols = m.id === "px" ? [...X, pxrel] : X;
    for (const h of HOLDS) {
      const bt = E.walkForward(cols, px, D.cash_rate, h, D.ridge_alpha, 60, null, D.select_t);
      const p = new Array(T).fill(null);
      for (const r of bt.rows) p[r.t] = r.pred;
      tk.pred[`${m.id}|${h}`] = p;
      tk.now[`${m.id}|${h}`] = predictNow(cols, px, h);
    }
  }
  tickers.push(tk);
}
console.log(`forecasts: ${tickers.length} tickers x ${HOLDS.length} holds x ${MODELS.length} models in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

const spy = tickers.find((t) => t.s === "SPY");
const cashM = E.ffill(D.cash_rate, Infinity).map((v) => (ok(v) ? v / 12 : 0));

// ---------- one version of the strategy: monthly returns of the overlapping tranches ----------
function runVersion(univ, h, model, n) {
  const key = `${model}|${h}`, picks = new Array(T).fill(null), ret = new Array(T).fill(null);
  for (let t = 0; t < T; t++) {
    const c = univ.filter((k) => ok(k.pred[key][t]) && ok(k.r1[t])).sort((a, b) => b.pred[key][t] - a.pred[key][t]);
    if (c.length >= n) picks[t] = c.slice(0, n);
  }
  for (let t = 0; t < T; t++) {
    const tr = [];
    for (let k = Math.max(0, t - h + 1); k <= t; k++) {
      if (!picks[k]) continue;
      const rs = picks[k].map((x) => x.r1[t]).filter(ok);
      if (rs.length) tr.push(mean(rs));
    }
    if (tr.length) ret[t] = mean(tr);
  }
  return { ret, picks };
}

function stats(r, bench, months, h) {
  const p = E.perf(r, months.map((t) => cashM[t]));
  // share of all H-month stretches (starting any month) where this beat the benchmark
  let wins = 0, n = 0;
  for (let i = 0; i + h <= r.length; i++) {
    let a = 1, b = 1;
    for (let j = i; j < i + h; j++) { a *= 1 + r[j] / 100; b *= 1 + bench[j] / 100; }
    n++; if (a > b) wins++;
  }
  let g = 1;
  return { cagr: r4(p.cagr), vol: r4(p.vol), mdd: r4(p.mdd), sharpe: r4(p.sharpe, 2), beat: n ? r4(wins / n, 3) : null, windows: n,
    end: r4(r.reduce((x, v) => x * (1 + v / 100), 1), 3), growth: r.map((v) => r4((g *= 1 + v / 100), 4)) };
}

const out = { built: D.built_at_iso || D.built_at_utc, holds: HOLDS, sizes: SIZES, models: MODELS, base: BASE, lookback: LOOKBACK, warm: WARM,
  default: DEFAULT, universes: UNIVERSES.map(({ id, label }) => ({ id, label })), u: {} };
for (const U of UNIVERSES) {
const univ = tickers.filter(U.keep);
out.u[U.id] = { n: univ.length, h: {} };
for (const h of HOLDS) {
  const versions = {};
  for (const m of MODELS) for (const n of SIZES) versions[`${m.id}|${n}`] = runVersion(univ, h, m.id, n);
  const keys = Object.keys(versions);
  const baseV = runVersion(univ, h, "base", 10);
  // common window: every version and the benchmarks have a return
  let start = baseV.ret.findIndex(ok); for (const k of keys) start = Math.max(start, versions[k].ret.findIndex(ok));
  let end = T - 1; while (end > start && !(ok(spy.r1[end]) && ok(baseV.ret[end]) && keys.every((k) => ok(versions[k].ret[end])))) end--;
  const months = []; for (let t = start; t <= end; t++) months.push(t);
  const ew = months.map((t) => mean(univ.map((k) => k.r1[t]).filter(ok)));
  const sp = months.map((t) => spy.r1[t] ?? 0);
  const bs = months.map((t) => baseV.ret[t] ?? 0);
  const rv = Object.fromEntries(keys.map((k) => [k, months.map((t) => versions[k].ret[t] ?? 0)]));

  // self-tuning: each month, hold the version with the best average return over the past 36 months
  const choice = [], tuned = [];
  const pick = (i) => {
    const lo = Math.max(0, i - LOOKBACK);
    if (i - lo < WARM) return DEFAULT;
    let best = DEFAULT, bv = -Infinity;
    for (const k of keys) { const v = mean(rv[k].slice(lo, i)); if (v > bv) { bv = v; best = k; } }
    return best;
  };
  months.forEach((t, i) => { const k = pick(i); choice.push(keys.indexOf(k)); tuned.push(rv[k][i]); });
  const nextChoice = pick(months.length);
  const scores = Object.fromEntries(keys.map((k) => [k, r4(mean(rv[k].slice(Math.max(0, months.length - LOOKBACK))) * 12, 2)]));

  // today's buckets: the latest forecasts, every version
  const today = {};
  for (const m of [...MODELS, BASE]) for (const n of SIZES) {
    const key = `${m.id}|${h}`;
    today[`${m.id}|${n}`] = univ.filter((k) => ok(k.now[key])).sort((a, b) => b.now[key] - a.now[key]).slice(0, n)
      .map((k) => [k.s, r4(k.now[key], 2)]);
  }
  const spyNow = spy.now[`econ|${h}`];
  out.u[U.id].h[h] = {
    first: D.months[start], last: D.months[end], months: months.length, independent: r4(months.length / h, 1),
    keys, choice, next: nextChoice, scores,
    tuned: stats(tuned, sp, months, h), spy: { ...stats(sp, sp, months, h), beat: null }, ew: stats(ew, sp, months, h), base: stats(bs, sp, months, h),
    versions: Object.fromEntries(keys.map((k) => [k, stats(rv[k], sp, months, h)])),
    today, spyNow: r4(spyNow, 2),
  };
  const s = out.u[U.id].h[h], P = (v) => (v * 100).toFixed(1) + "%";
  console.log(`${U.id} hold ${h}m: ${s.first}..${s.last} (~${s.independent} independent) strategy ${P(s.tuned.cagr)}/yr, past winners ${P(s.base.cagr)}, SPY ${P(s.spy.cagr)}, all-equal ${P(s.ew.cagr)}; next: ${nextChoice}`);
}
}
// names and today's price-vs-history for every ticker in any bucket
out.names = Object.fromEntries(tickers.map((k) => [k.s, [k.n, k.g, r4(k.pxNow, 1)]]));
fs.writeFileSync(path.join(site, "strategy.json"), JSON.stringify(out));
console.log(`wrote strategy.json in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
