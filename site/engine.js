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
  function walkForward(Xcols, px, cashRate, h, alpha, minTrain = 60, manual = null, selectT = null) {
    const y = fwd(px, h), r1 = fwd(px, 1);
    const Z = Xcols.map((c) => expandingZ(c));
    const cash = ffill(cashRate, Infinity).map((v) => (ok(v) ? v / 12 : null));
    const dates = [];
    for (let t = 0; t < px.length; t++) if (ok(px[t]) && Z.every((c) => ok(c[t]))) dates.push(t);
    const rows = [];
    for (let i = 0; i < dates.length; i++) {
      const t = dates[i];
      if (!ok(r1[t])) continue;
      let fit, used = Z.map((_, j) => j);
      if (!manual) {
        const known = dates.slice(0, Math.max(i - h + 1, 0)).filter((s) => ok(y[s]));
        if (known.length < minTrain) continue;
        const ytr = known.map((s) => y[s]);
        if (selectT !== null) {
          const t = hacT(Z.map((c) => known.map((s) => c[s])), ytr, Math.max(h, 1));
          used = used.filter((j) => Math.abs(t[j]) > selectT);
        }
        const beta = new Array(Z.length).fill(0);
        if (used.length) {
          const f = ridge(known.map((s) => used.map((j) => Z[j][s])), ytr, alpha);
          used.forEach((j, q) => (beta[j] = f.beta[q]));
          fit = { b0: f.b0, beta };
        } else fit = { b0: mean(ytr), beta };
      } else {
        if (i < minTrain) continue;
        fit = { b0: manual.b0, beta: manual.beta };
      }
      const pred = fit.b0 + Z.reduce((s, c, j) => s + c[t] * fit.beta[j], 0);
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

  function forecast(Xcols, b0, beta, errSd) {
    const Z = Xcols.map((c) => ffill(fullZ(c), 2));
    let t = Z[0].length - 1; while (t >= 0 && !Z.every((c) => ok(c[t]))) t--;
    const contrib = Z.map((c, j) => c[t] * beta[j]);
    const exp = b0 + contrib.reduce((s, v) => s + v, 0), z80 = 1.2815515655446004;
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
  function fitFull(Xcols, y, h, alpha, selectT = null) {
    const Z = Xcols.map(fullZ), rows = [];
    for (let t = 0; t < y.length; t++) if (ok(y[t]) && Z.every((c) => ok(c[t]))) rows.push(t);
    const k = Z.length, ytr = rows.map((t) => y[t]);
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
    let ssr = 0, sst = 0;
    for (const t of rows) { const p = b0 + Z.reduce((s, c, j) => s + c[t] * beta[j], 0), yy = y[t]; ssr += (yy - p) ** 2; sst += (yy - mean(ytr)) ** 2; }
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
  function stressRange(bt, px, h, minKnown = 24) {
    const rv = realVol(px), rows = bt.rows.filter((r) => ok(r.actual));
    let n = 0, sumRatio2 = 0, nAll = 0, sumErr = 0, sumErr2 = 0, q = 0;
    let inS = 0, inF = 0, wS = 0, wF = 0, scored = 0;
    const band = []; // per month: { t, pred, actual, sdS, sdF } for charting
    for (const r of rows) {
      // add every past row whose h-month outcome was known by month r.t
      while (q < rows.length && rows[q].t + h <= r.t) {
        const e = rows[q].actual - rows[q].pred, v = rv[rows[q].t];
        nAll++; sumErr += e; sumErr2 += e * e;
        if (ok(v) && v > 0) { n++; sumRatio2 += (e / v) ** 2; }
        q++;
      }
      const v = rv[r.t];
      if (n < minKnown || nAll < minKnown || !ok(v)) continue;
      const sdS = Math.sqrt(sumRatio2 / n) * v;
      const m = sumErr / nAll, sdF = Math.sqrt(Math.max(sumErr2 / nAll - m * m, 0) * nAll / (nAll - 1));
      const e = r.actual - r.pred;
      if (Math.abs(e) <= Z80 * sdS) inS++;
      if (Math.abs(e) <= Z80 * sdF) inF++;
      wS += 2 * Z80 * sdS; wF += 2 * Z80 * sdF; scored++;
      band.push({ t: r.t, pred: r.pred, actual: r.actual, sdS, sdF });
    }
    // today's values use every known miss
    let nn = 0, rr = 0;
    for (const r of rows) { const v = rv[r.t]; if (ok(v) && v > 0) { nn++; rr += ((r.actual - r.pred) / v) ** 2; } }
    let t = rv.length - 1; while (t >= 0 && !ok(rv[t])) t--;
    const sdNow = nn >= minKnown && t >= 0 ? Math.sqrt(rr / nn) * rv[t] : NaN;
    return { sdNow, volNow: t >= 0 ? rv[t] : NaN, scored, band, Z80,
      stress: { coverage: scored ? inS / scored : NaN, avgWidth: scored ? wS / scored : NaN },
      fixed: { coverage: scored ? inF / scored : NaN, avgWidth: scored ? wF / scored : NaN } };
  }

  const api = { momentum, realVol, fitFull, compare, stressRange, fwd, expandingZ, fullZ, ffill, ridge, hacT, walkForward, corr, lagCorr, rollingCorr, forecast, perf, ok, normCdf };
  if (typeof module !== "undefined") module.exports = api; else root.Engine = api;
})(typeof window !== "undefined" ? window : globalThis);
