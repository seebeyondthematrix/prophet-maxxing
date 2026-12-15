// Statistics engine for the browser. Mirrors quant/models.py so results match the
// Python build (tests/check_engine.js verifies that). Arrays are aligned to data.months;
// missing values are null.
(function (root) {
  const ok = (v) => v !== null && v !== undefined && Number.isFinite(v);

  function fwd(px, h) {
    return px.map((p, i) => (ok(p) && i + h < px.length && ok(px[i + h]) ? (px[i + h] / p - 1) * 100 : null));
  }

  function mean(a) { let s = 0; for (const v of a) s += v; return s / a.length; }
  function sd(a) {
    if (a.length < 2) return NaN;
    const m = mean(a); let s = 0; for (const v of a) s += (v - m) ** 2;
    return Math.sqrt(s / (a.length - 1));
  }

  // Standardize using only past data (expanding window), like pandas expanding(36).
  function expandingZ(col, minPeriods = 36) {
    const out = new Array(col.length).fill(null);
    let n = 0, m = 0, m2 = 0;
    for (let i = 0; i < col.length; i++) {
      const v = col[i];
      if (ok(v)) { n++; const d = v - m; m += d / n; m2 += d * (v - m); }
      if (ok(v) && n >= minPeriods) {
        const s = Math.sqrt(m2 / (n - 1));
        out[i] = s > 0 ? (v - m) / s : null;
      }
    }
    return out;
  }

  function fullZ(col) {
    const vals = col.filter(ok); const m = mean(vals), s = sd(vals);
    return col.map((v) => (ok(v) && s > 0 ? (v - m) / s : null));
  }

  function ffill(col, limit) {
    const out = col.slice(); let last = null, gap = 0;
    for (let i = 0; i < out.length; i++) {
      if (ok(out[i])) { last = out[i]; gap = 0; }
      else if (last !== null && gap < limit) { out[i] = last; gap++; }
      else { gap++; }
    }
    return out;
  }

  function solve(A, b) { // Gaussian elimination with partial pivoting
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r];
    }
    return x;
  }

  function ridge(rows, y, alpha) {
    const n = rows.length, k = rows[0].length;
    const ym = mean(y), zm = Array.from({ length: k }, (_, j) => mean(rows.map((r) => r[j])));
    const A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
    for (let i = 0; i < n; i++) {
      const zc = rows[i].map((v, j) => v - zm[j]), yc = y[i] - ym;
      for (let a = 0; a < k; a++) { b[a] += zc[a] * yc; for (let c = 0; c < k; c++) A[a][c] += zc[a] * zc[c]; }
    }
    for (let a = 0; a < k; a++) A[a][a] += alpha * n;
    const beta = solve(A, b);
    return { b0: ym - zm.reduce((s, v, j) => s + v * beta[j], 0), beta };
  }

  // t-stat of the slope in y = a + b*z for each column, Newey-West errors.
  // Mirrors quant/models.py::hac_slope_t. cols: array of columns (each an array over rows).
  function hacT(cols, y, lags) {
    const n = y.length, ym = mean(y);
    return cols.map((z) => {
      const zm = mean(z); let sxx = 0, sxy = 0;
      for (let i = 0; i < n; i++) { const d = z[i] - zm; sxx += d * d; sxy += d * (y[i] - ym); }
      const b = sxy / sxx, psi = new Array(n);
      for (let i = 0; i < n; i++) { const d = z[i] - zm; psi[i] = d * ((y[i] - ym) - b * d); }
      let s = 0; for (let i = 0; i < n; i++) s += psi[i] * psi[i];
      for (let l = 1; l <= lags; l++) {
        let g = 0; for (let i = l; i < n; i++) g += psi[i] * psi[i - l];
        s += 2 * (1 - l / (lags + 1)) * g;
      }
      return b / (Math.sqrt(s) / sxx);
    });
  }

  function perf(r, cash) {
    const n = r.length, rr = r.map((v) => v / 100);
    let g = 1, peak = 1, mdd = 0;
    for (const v of rr) { g *= 1 + v; peak = Math.max(peak, g); mdd = Math.min(mdd, g / peak - 1); }
    const ex = rr.map((v, i) => v - cash[i] / 100), exSd = sd(ex);
    return { cagr: n ? g ** (12 / n) - 1 : NaN, vol: sd(rr) * Math.sqrt(12),
      sharpe: exSd ? (mean(ex) / exSd) * Math.sqrt(12) : NaN, mdd, months: n };
  }

  // Walk-forward backtest; same rules as quant/models.py::walk_forward.
  // selectT: if set, each month keeps only inputs whose link passes |t| > selectT on past data
  // (data.json's select_t is the cutoff for p < select_p).
  // anchor: required return per month (anchorSeries); when given, weights are learned on
  // return - anchor with no free intercept, and each prediction = anchor + the economy's push.
  function walkForward(Xcols, px, cashRate, h, alpha, minTrain = 60, manual = null, selectT = null, anchor = null) {
    const y = fwd(px, h), r1 = fwd(px, 1);
    const Z = Xcols.map((c) => expandingZ(c));
    const cash = ffill(cashRate, Infinity).map((v) => (ok(v) ? v / 12 : null));
    const dates = [];
    for (let t = 0; t < px.length; t++) if (ok(px[t]) && Z.every((c) => ok(c[t])) && (!anchor || ok(anchor[t]))) dates.push(t);
    const rows = [];
    for (let i = 0; i < dates.length; i++) {
      const t = dates[i];
      if (!ok(r1[t])) continue;
      let fit, used = Z.map((_, j) => j);
      if (!manual) {
        const known = dates.slice(0, Math.max(i - h + 1, 0)).filter((s) => ok(y[s]));
        if (known.length < minTrain) continue;
        const ytr = known.map((s) => (anchor ? y[s] - anchor[s] : y[s]));
        if (selectT !== null) {
          const t = hacT(Z.map((c) => known.map((s) => c[s])), ytr, Math.max(h, 1));
          used = used.filter((j) => Math.abs(t[j]) > selectT);
        }
        const beta = new Array(Z.length).fill(0);
        if (used.length) {
          const f = ridge(known.map((s) => used.map((j) => Z[j][s])), ytr, alpha);
          used.forEach((j, q) => (beta[j] = f.beta[q]));
          fit = { b0: anchor ? f.b0 - mean(ytr) : f.b0, beta };
        } else fit = { b0: anchor ? 0 : mean(ytr), beta };
      } else {
        if (i < minTrain) continue;
        fit = { b0: manual.b0, beta: manual.beta };
      }
      const pred = (anchor ? anchor[t] : 0) + fit.b0 + Z.reduce((s, c, j) => s + c[t] * fit.beta[j], 0);
      const hurdle = ok(cash[t]) ? cash[t] * h : NaN;
      const pos = pred > hurdle ? 1 : 0, c1 = ok(cash[t]) ? cash[t] : 0;
      rows.push({ t, pred, actual: y[t], pos, asset: r1[t], cash: c1, strat: pos * r1[t] + (1 - pos) * c1, used });
    }
    let gS = 1, gB = 1;
    for (const r of rows) { gS *= 1 + r.strat / 100; gB *= 1 + r.asset / 100; r.gS = gS; r.gB = gB; }
    const withActual = rows.filter((r) => ok(r.actual));
    const errs = withActual.map((r) => r.actual - r.pred);
    const hits = withActual.filter((r) => Math.sign(r.pred - r.cash * h) === Math.sign(r.actual - r.cash * h)).length;
    return {
      rows,
      strategy: perf(rows.map((r) => r.strat), rows.map((r) => r.cash)),
      buyHold: perf(rows.map((r) => r.asset), rows.map((r) => r.cash)),
      hitRate: withActual.length ? hits / withActual.length : NaN,
      invested: rows.length ? mean(rows.map((r) => r.pos)) : NaN,
      oosErrSd: sd(errs),
    };
  }

  function corr(a, b) {
    const x = [], y = [];
    for (let i = 0; i < a.length; i++) if (ok(a[i]) && ok(b[i])) { x.push(a[i]); y.push(b[i]); }
    if (x.length < 3) return NaN;
    const mx = mean(x), my = mean(y); let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
    return sxy / Math.sqrt(sxx * syy);
  }

  function shift(a, k) { return a.map((_, i) => (i - k >= 0 ? a[i - k] : null)); }

  function lagCorr(col, y, maxLag = 12) {
    return Array.from({ length: maxLag + 1 }, (_, l) => corr(shift(col, l), y));
  }

  function rollingCorr(col, y, months, win = 60) {
    const idx = []; for (let i = 0; i < col.length; i++) if (ok(col[i]) && ok(y[i])) idx.push(i);
    const xs = [], ys = [];
    for (let j = win - 1; j < idx.length; j++) {
      const w = idx.slice(j - win + 1, j + 1);
      xs.push(months[idx[j]]); ys.push(corr(w.map((i) => col[i]), w.map((i) => y[i])));
    }
    return { x: xs, y: ys };
  }

  // Phi via erf approximation (Abramowitz-Stegun 7.1.26), accurate to ~1e-7.
  function normCdf(z) {
    const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    const e = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
    return z >= 0 ? (1 + e) / 2 : (1 - e) / 2;
  }

  function forecast(Xcols, b0, beta, errSd, anchorNow = 0) {
    const Z = Xcols.map((c) => ffill(fullZ(c), 2));
    let t = Z[0].length - 1; while (t >= 0 && !Z.every((c) => ok(c[t]))) t--;
    const contrib = Z.map((c, j) => c[t] * beta[j]);
    const exp = anchorNow + b0 + contrib.reduce((s, v) => s + v, 0), z80 = 1.2815515655446004;
    const s = ok(errSd) && errSd > 0 ? errSd : NaN;
    return { t, exp, lo: exp - z80 * s, hi: exp + z80 * s, probUp: ok(s) ? 1 - normCdf(-exp / s) : NaN, contrib,
      z: Z.map((c) => c[t]) };
  }

  // ---------- Variable Lab helpers (mirrored in quant/lab.py) ----------

  // The ticker's own 12-month return, in %.
  function momentum(px) {
    return px.map((p, i) => (i >= 12 && ok(p) && ok(px[i - 12]) ? (p / px[i - 12] - 1) * 100 : null));
  }
  // Annualized volatility of the last 12 monthly returns, in %.
  function realVol(px) {
    const r = px.map((p, i) => (i >= 1 && ok(p) && ok(px[i - 1]) ? p / px[i - 1] - 1 : null));
    return r.map((_, i) => {
      if (i < 11) return null;
      const w = r.slice(i - 11, i + 1);
      return w.every(ok) ? sd(w) * Math.sqrt(12) * 100 : null;
    });
  }

  // Full-history fit, like quant/models.py::fit_weights, used when Lab variables are switched on.
  // selectT: keep only inputs with |t| > selectT (null = keep all).
  // anchor: as in walkForward (target = return - anchor, intercept = -mean(z)·weights).
  function fitFull(Xcols, y, h, alpha, selectT = null, anchor = null) {
    const Z = Xcols.map(fullZ), rows = [];
    for (let t = 0; t < y.length; t++) if (ok(y[t]) && Z.every((c) => ok(c[t])) && (!anchor || ok(anchor[t]))) rows.push(t);
    const k = Z.length, ytr = rows.map((t) => (anchor ? y[t] - anchor[t] : y[t]));
    let used = Z.map((_, j) => j);
    if (selectT !== null && rows.length > 3) {
      const tt = hacT(Z.map((c) => rows.map((t) => c[t])), ytr, Math.max(h, 1));
      used = used.filter((j) => Math.abs(tt[j]) > selectT);
    }
    const beta = new Array(k).fill(0); let b0 = mean(ytr);
    if (used.length && rows.length > used.length + 2) {
      const f = ridge(rows.map((t) => used.map((j) => Z[j][t])), ytr, alpha);
      used.forEach((j, q) => (beta[j] = f.beta[q])); b0 = f.b0;
    }
    if (anchor) b0 = used.length && rows.length > used.length + 2 ? b0 - mean(ytr) : 0;
    let ssr = 0, sst = 0;
    const ym = anchor ? 0 : mean(ytr);
    rows.forEach((t, i) => { const p = b0 + Z.reduce((s, c, j) => s + c[t] * beta[j], 0), yy = ytr[i]; ssr += (yy - p) ** 2; sst += (yy - ym) ** 2; });
    return { intercept: b0, weights: beta, used, months: rows.length, r_squared: sst ? 1 - ssr / sst : NaN,
      resid_sd: Math.sqrt(ssr / Math.max(rows.length - used.length - 1, 1)) };
  }

  // Compare two backtests on the months they share, so a variable with a shorter history
  // is judged on the same period. width = 80% range width implied by the forecast misses.
  const Z80 = 1.2815515655446004;
  function scoreOn(bt, keep, h) {
    const rows = bt.rows.filter((r) => keep.has(r.t)), withA = rows.filter((r) => ok(r.actual));
    const errs = withA.map((r) => r.actual - r.pred);
    const hits = withA.filter((r) => Math.sign(r.pred - r.cash * h) === Math.sign(r.actual - r.cash * h)).length;
    return { width: 2 * Z80 * sd(errs), hit: withA.length ? hits / withA.length : NaN,
      cagr: perf(rows.map((r) => r.strat), rows.map((r) => r.cash)).cagr, months: rows.length };
  }
  function compare(btA, btB, h) {
    const inB = new Set(btB.rows.map((r) => r.t)), keep = new Set(btA.rows.map((r) => r.t).filter((t) => inB.has(t)));
    return { a: scoreOn(btA, keep, h), b: scoreOn(btB, keep, h) };
  }

  // Stress-aware 80% range. Forecast misses are measured relative to the ticker's recent
  // bumpiness (realVol); the typical ratio is learned from past misses only, then scaled by
  // today's bumpiness. Calm market -> narrower range, stormy market -> wider.
  // Also scores the plain fixed-width range the same honest way, so the two can be compared.
  // ---------- Stress-aware range ----------
  // How big the forecast misses tend to be, given how bumpy the ticker has been lately.
  // gauge[t] = recent daily-price bumpiness at month t (see quant/lab.py bumpiness).
  // Fit on misses already known at the time:  log(miss^2) = a + b * log(gauge),
  // b kept between 0 (ignore bumpiness) and 2.4, then rescaled so the average squared
  // miss matches. Ranges are best guess +/- z * sd (z = 1.28 for 8 in 10, 0.67 for half).
  const Z50 = 0.6744897501960817;
  // Range for a return with this best guess and spread (both in %). Prices can't fall more
  // than 100%, so instead of a symmetric +/- band we use a log-normal shape with the same
  // average and spread: almost symmetric for small spreads, stretched upward (and never
  // below -100%) for very bumpy tickers.
  function band(exp, sd, z) {
    const m = 1 + exp / 100;
    if (!ok(exp) || !ok(sd)) return [NaN, NaN];
    if (m <= 0.05) return [Math.max(-100, exp - z * sd), exp + z * sd];
    const s2 = Math.log(1 + (sd / 100) ** 2 / (m * m)), s = Math.sqrt(s2), mu = Math.log(m) - s2 / 2;
    return [(Math.exp(mu - z * s) - 1) * 100, (Math.exp(mu + z * s) - 1) * 100];
  }
  function missModel(E, Gl) {
    const n = E.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { const x = Gl[i], y = Math.log(E[i] * E[i] + 1e-6); sx += x; sy += y; sxx += x * x; sxy += x * y; }
    const vx = sxx - (sx * sx) / n;
    let b = vx > 1e-9 ? (sxy - (sx * sy) / n) / vx : 0;
    b = Math.max(0, Math.min(2.4, b));
    const a = (sy - b * sx) / n;
    let c = 0;
    for (let i = 0; i < n; i++) c += (E[i] * E[i]) / Math.exp(a + b * Gl[i]);
    c /= n;
    return { sdAt: (g) => Math.sqrt(c * Math.exp(a + b * Math.log(g))), slope: b / 2 };
  }
  // Student-t version of a normal quantile z with nu degrees of freedom (Cornish-Fisher expansion).
  // Past misses over h months overlap, so n misses hold only about n/h independent ones; with few of
  // them the range must be a little wider (most noticeable at 12 months).
  function tQuant(z, nu) {
    const z2 = z * z;
    return z + (z2 * z + z) / (4 * nu) + (5 * z2 * z2 * z + 16 * z2 * z + 3 * z) / (96 * nu * nu)
      + (3 * z2 * z2 * z2 * z + 19 * z2 * z2 * z + 17 * z2 * z - 15 * z) / (384 * nu * nu * nu);
  }
  const zFor = (z, n, h) => tQuant(z, Math.max(n / Math.max(h, 1) - 1, 3));
  function stressRange(bt, gauge, h, minKnown = 36) {
    const rows = bt.rows.filter((r) => ok(r.actual) && ok(gauge?.[r.t]) && gauge[r.t] > 0);
    const hist = []; // per month: { t, pred, actual, sdS, sdF, s80, f80 } for charting
    const tally = { inS: 0, inF: 0, in50S: 0, in50F: 0, wS: 0, wF: 0, w50S: 0, w50F: 0 };
    let scored = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], E = [], Gl = [];
      for (let j = 0; j < i && rows[j].t + h <= r.t; j++) { E.push(rows[j].actual - rows[j].pred); Gl.push(Math.log(gauge[rows[j].t])); }
      if (E.length < minKnown) continue;
      const sdS = missModel(E, Gl).sdAt(gauge[r.t]);
      const sdF = Math.sqrt(E.reduce((s, e) => s + e * e, 0) / E.length);
      const a = r.actual, inB = ([lo, hi]) => a >= lo && a <= hi, wid = ([lo, hi]) => hi - lo;
      const z8 = zFor(Z80, E.length, h), z5 = zFor(Z50, E.length, h);
      const bS = band(r.pred, sdS, z8), bF = band(r.pred, sdF, z8), cS = band(r.pred, sdS, z5), cF = band(r.pred, sdF, z5);
      tally.inS += inB(bS); tally.inF += inB(bF); tally.in50S += inB(cS); tally.in50F += inB(cF);
      tally.wS += wid(bS); tally.wF += wid(bF); tally.w50S += wid(cS); tally.w50F += wid(cF);
      scored++;
      hist.push({ t: r.t, pred: r.pred, actual: r.actual, sdS, sdF, s80: bS, f80: bF });
    }
    // today's values use every known miss
    let t = gauge ? gauge.length - 1 : -1; while (t >= 0 && !(ok(gauge[t]) && gauge[t] > 0)) t--;
    let sdNow = NaN, slope = NaN;
    if (rows.length >= minKnown && t >= 0) {
      const m = missModel(rows.map((r) => r.actual - r.pred), rows.map((r) => Math.log(gauge[r.t])));
      sdNow = m.sdAt(gauge[t]); slope = m.slope;
    }
    const k = (v) => (scored ? v / scored : NaN);
    return { sdNow, gaugeNow: t >= 0 ? gauge[t] : NaN, slope, scored, band: hist, Z80, Z50,
      z80Now: zFor(Z80, rows.length, h), z50Now: zFor(Z50, rows.length, h), nEff: rows.length / Math.max(h, 1),
      stress: { coverage: k(tally.inS), avgWidth: k(tally.wS), coverage50: k(tally.in50S), avgWidth50: k(tally.w50S) },
      fixed: { coverage: k(tally.inF), avgWidth: k(tally.wF), coverage50: k(tally.in50F), avgWidth50: k(tally.w50F) } };
  }

  // ---------- Layer 1: required return (mirrors quant/anchor.py) ----------
  // anchor = (rf_h + beta_adj * ERP) * h / 12, beta_adj = 0.67 * beta + 0.33 (Blume).
  // rf (annual %, for this horizon), erp (annual %), beta (raw): arrays aligned to data.months.
  const blume = (b) => 0.67 * b + (1 - 0.67);
  function anchorSeries(rf, erp, beta, h) {
    return rf.map((r, i) => (ok(r) && ok(erp[i]) && ok(beta[i]) ? (r + blume(beta[i]) * erp[i]) * h / 12 : null));
  }
  const lastOk = (a) => { for (let i = a.length - 1; i >= 0; i--) if (ok(a[i])) return a[i]; return NaN; };
  // Overweight / Market weight / Underweight; thresholds (12-month points) scaled by h/12.
  function callFor(edge, h, over = 2, under = -2) {
    if (!ok(edge)) return "n/a";
    if (edge >= over * h / 12) return "Overweight";
    if (edge <= under * h / 12) return "Underweight";
    return "Market weight";
  }

  const api = { anchorSeries, blume, callFor, lastOk, momentum, realVol, fitFull, compare, stressRange, Z50, band, tQuant, zFor, fwd, expandingZ, fullZ, ffill, ridge, hacT, walkForward, corr, lagCorr, rollingCorr, forecast, perf, ok, normCdf };
  if (typeof module !== "undefined") module.exports = api; else root.Engine = api;
})(typeof window !== "undefined" ? window : globalThis);
