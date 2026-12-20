{
const E = window.Engine, CFG = window.SCENE_CONFIG, PR = window.ScrollProgress, DG = window.Diagram;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (v, d = 1, suf = "") => (E.ok(v) ? v.toFixed(d) + suf : "—");
const sgn = (v, d = 1, suf = "%") => (E.ok(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) + suf : "—");
const pct = (v, d = 1) => (E.ok(v) ? (v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + "%" : "—");
const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
const Z80 = 1.2815515655446004, Z50 = 0.6744897501960817;

let D, G, LAB = null, R = null;
const T = {};
const S = { target: "SPY", h: 3, mode: store.get("mode", "sel") === "all" ? "all" : "sel", manualOn: false, range: "10Y",
  rc: null, nowPick: null, added: store.get("lab:added", []), stressOn: store.get("stressOn", true) };

const tip = (k) => (G && G[k] ? `<button type="button" class="tip" aria-label="${esc(G[k])}" data-tip="${esc(G[k])}">i</button>` : "");

// ---------- chart theme (dark, transparent: charts sit straight on the shaded background) ----------
const C = { model: "#0FA8C4", all: "#9475EE", hold: "#C98C18", up: "#0FA8C4", down: "#C98C18", ink: "#EAF0F8", ink2: "#B3BED0",
  grid: "rgba(148,178,220,.10)", zero: "rgba(148,178,220,.35)", band: "rgba(148,178,220,.07)", mine: "#EAF0F8" };
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", Helvetica, Arial, sans-serif';
function axis(a = {}) {
  const out = Object.assign({ gridcolor: C.grid, zerolinecolor: C.zero, linecolor: C.grid, tickfont: { color: C.ink2, size: 12 }, automargin: true, fixedrange: true }, a);
  if (typeof a.title === "string") out.title = { text: a.title, font: { size: 12, color: C.ink2 } };
  return out;
}
function layout(extra = {}) {
  return Object.assign({
    margin: { t: 8, r: 12, b: 36, l: 52 }, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: FONT, size: 13, color: C.ink }, showlegend: false, dragmode: false,
    hoverlabel: { font: { family: FONT, size: 13, color: C.ink }, bgcolor: "#111a2e", bordercolor: "rgba(148,178,220,.35)" },
    legend: { orientation: "h", x: 0, y: 1.12, font: { size: 13, color: C.ink2 } },
  }, extra, { xaxis: axis(extra.xaxis), yaxis: axis(extra.yaxis) });
}
const plot = (id, data, lay) => { const el = document.getElementById(id); if (el) Plotly.react(el, data, layout(lay), { displayModeBar: false, responsive: true }); };

// ---------- data helpers ----------
const labMeta = (id) => LAB?.candidates.find((c) => c.id === id);
const meta = (id) => D.series.find((s) => s.id === id) || labMeta(id);
const nameOf = (id) => meta(id)?.name || id;
const tgt = () => T[S.target];
const st = () => tgt().stats[String(S.h)];
const hz = () => plural(S.h, "month");
const monthLabel = (m) => new Date(m + "-15").toLocaleString("en-US", { month: "short", year: "numeric" });
function addMonths(ym, k) {
  const [y, m] = ym.split("-").map(Number), d = new Date(Date.UTC(y, m - 1 + k, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const activeAdded = () => S.added.filter((id) => (LAB && (LAB.X[id] || labMeta(id)?.per_ticker)));
const pool = () => D.inputs.concat(activeAdded());
function colOf(id) {
  if (D.X[id]) return D.X[id];
  if (LAB?.X[id]) return LAB.X[id];
  const t = tgt();
  t._pf = t._pf || { MOM12: E.momentum(t.prices), VOL12: E.realVol(t.prices), PXREL: t.pxrel || t.prices.map(() => null) };
  return t._pf[id];
}
const Xcols = () => pool().map(colOf);
const N = () => pool().length;
// All times are shown in New York time (Eastern, EST or EDT as the season dictates).
function etTime(v) {
  if (!v) return "—";
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?\s*(?:UTC|Z)?$/);
  const d = m ? new Date(`${m[1]}T${m[2]}:00Z`) : new Date(v);
  if (isNaN(d)) return String(v);
  return d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
}
const median = (a) => { const s = a.filter(E.ok).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

// Layer 1: the required return ("anchor") for this ticker and horizon, month by month:
// (safe rate for the horizon + adjusted beta × equity risk premium) × h/12. See Engine.anchorSeries.
function anchorArr() {
  const t = tgt(), k = `${S.target}|${S.h}`;
  if (t._anc?.k !== k) t._anc = { k, a: E.anchorSeries(D.rf[String(S.h)], D.erp, t.beta, S.h) };
  return t._anc.a;
}
function anchorNow() {
  const t = tgt(), a = anchorArr(); let i = a.length - 1; while (i >= 0 && !E.ok(a[i])) i--;
  const b = i >= 0 ? t.beta[i] : NaN;
  return { value: i >= 0 ? a[i] : NaN, rf: i >= 0 ? D.rf[String(S.h)][i] : NaN, beta: b, betaAdj: E.blume(b), erp: i >= 0 ? D.erp[i] : NaN,
    src: t.beta_src_now, month: i >= 0 ? D.months[i] : null };
}
const callCls = (c) => (c === "Overweight" ? "pos" : c === "Underweight" ? "neg" : "");
// The fitted model: from Python when only the standard inputs are used, refit in the browser
// (same method) when Lab variables are switched on.
function curFit() {
  const ids = pool();
  if (ids.length === D.inputs.length) {
    const f = S.mode === "sel" ? st().fit_sel : st().fit;
    return { intercept: f.intercept, weights: ids.map((c) => f.weights[c]), months: f.months, r_squared: f.r_squared,
      resid_sd: f.resid_sd, selected: S.mode === "sel" ? st().selected : ids };
  }
  const key = `${S.target}|${S.h}|${S.mode}|${ids.join(",")}`;
  if (tgt()._fit?.key !== key) {
    const f = E.fitFull(Xcols(), E.fwd(tgt().prices, S.h), S.h, D.ridge_alpha, S.mode === "sel" ? D.select_t : null, anchorArr());
    tgt()._fit = { key, f: { ...f, selected: f.used.map((j) => ids[j]) } };
  }
  return tgt()._fit.f;
}
const manualKey = () => `w:${S.target}:${S.h}`;
function manualWeights() { const saved = store.get(manualKey(), {}), f = curFit(); return pool().map((c, j) => (E.ok(saved[c]) ? saved[c] : f.weights[j])); }
const activeWeights = () => (S.manualOn ? manualWeights() : curFit().weights);
const inModel = (c) => (S.manualOn ? Math.abs(manualWeights()[pool().indexOf(c)]) > 1e-9 : curFit().selected.includes(c));
const pOf = (c) => st().corr.find((r) => r.series === c)?.p_value ?? st().lab?.[c]?.p;
function latestOf(c) {
  const col = colOf(c); let t = col.length - 1; while (t >= 0 && !E.ok(col[t])) t--;
  return { v: col[t], m: D.months[t] };
}

function compute() {
  const tg = tgt(), X = Xcols(), fit = curFit(), baseX = D.inputs.map((c) => D.X[c]);
  const anc = anchorArr(), A = anchorNow();
  const run = (cols, selT, manual = null) => E.walkForward(cols, tg.prices, D.cash_rate, S.h, D.ridge_alpha, 60, manual, selT, anc);
  const btSel = run(X, D.select_t), btAll = run(X, null);
  const btMine = S.manualOn ? run(X, null, { b0: fit.intercept, beta: manualWeights() }) : null;
  const bt = btMine || (S.mode === "sel" ? btSel : btAll);
  // the plain model without Lab variables, to show what the Lab changed
  const btBase = activeAdded().length ? run(baseX, S.mode === "sel" ? D.select_t : null) : null;
  const fixedSd = E.ok(bt.oosErrSd) ? bt.oosErrSd : fit.resid_sd;
  const stress = E.stressRange(bt, tg.gauge, S.h);
  const useStress = S.stressOn && E.ok(stress.sdNow);
  const sd = useStress ? stress.sdNow : fixedSd;
  const fc = E.forecast(X, fit.intercept, activeWeights(), sd, A.value);
  // edge = best guess minus the required return; the call comes from the edge (config.json "call")
  Object.assign(fc, { anchor: A.value, A, edge: fc.exp - A.value, call: E.callFor(fc.exp - A.value, S.h, D.call?.over ?? 2, D.call?.under ?? -2) });
  // ranges are log-normal shaped (a price can't fall more than 100%); see Engine.band
  // few independent past misses (long horizons) -> slightly wider, Student-t style (Engine.zFor)
  const z80 = E.ok(stress.z80Now) ? stress.z80Now : Z80, z50 = E.ok(stress.z50Now) ? stress.z50Now : Z50;
  const [lo80, hi80] = E.band(fc.exp, sd, z80), [lo50, hi50] = E.band(fc.exp, sd, z50);
  const m = 1 + fc.exp / 100, s2 = Math.log(1 + (sd / 100) ** 2 / (m * m));
  const probUp = m > 0 && E.ok(s2) ? E.normCdf((Math.log(m) - s2 / 2) / Math.sqrt(s2)) : fc.probUp;
  const [flo, fhi] = E.band(fc.exp, fixedSd, z80);
  Object.assign(fc, { sd, fixedSd, useStress, z80, lo80, hi80, lo50, hi50, probUp, lo: lo80, hi: hi80, fixedWidth: fhi - flo });
  const gMed = median(tg.gauge || []);
  return { btSel, btAll, btMine, btBase, bt, fc, stress, gMed };
}

// themes (from data.json, set in quant/catalog.py)
const themes = () => D.themes || [];
const themeOf = (c) => themes().find(([, , l]) => l.includes(c))?.[0] || (D.X[c] ? "Other" : "Added in the Lab");
const CAP = 12, ECO_CAP = 10;   // most rows a chart on a page shows; the side panels show everything
const gaugeWord = (r) => (r < 0.85 ? "calmer than usual" : r > 1.18 ? "stormier than usual" : "about as bumpy as usual");

// ---------- page shell ----------
const pageCfg = (id) => CFG.pages.find((p) => p.id === id);
const pageIndex = (id) => CFG.pages.findIndex((p) => p.id === id);
const draws = {};              // page id -> function that draws its charts
let pendingDraw = new Set();
function page(id, inner) {
  const el = document.getElementById(id);
  el.dataset.side = pageCfg(id).side;
  el.querySelector(".pin").innerHTML = `<div class="frame"><div class="copy">${inner}</div></div>`;
}
const stepL = (n, t) => `<p class="step">${n ? `Step ${n} · ` : ""}${esc(t)}</p>`;
const why = (t) => `<p class="why"><b>Why it matters:</b> ${t}</p>`;
const more = (drawer, label) => `<button type="button" class="more" data-drawer="${drawer}">${esc(label)}</button>`;
const modeSeg = () => `<div class="seg small modeSeg" role="group" aria-label="Which inputs to use">
  <button data-mode="sel" class="${S.mode === "sel" && !S.manualOn ? "on" : ""}">Only inputs that passed</button><button data-mode="all" class="${S.mode === "all" && !S.manualOn ? "on" : ""}">All inputs, shrunk</button></div>`;
const stressTg = (label = "Stress-aware range") => `<label class="tg"><span class="switch"><input type="checkbox" class="stressTg" ${S.stressOn ? "checked" : ""} aria-label="${esc(label)}"><span></span></span>${esc(label)}</label>`;

const PAGE = {};

// ---------- the forecast, up front ----------
function rangeBar(fc) {
  if (!E.ok(fc.lo80)) return "";
  const lo = Math.min(fc.lo80, 0), hi = Math.max(fc.hi80, 0), span = (hi - lo) || 1, padv = span * 0.08;
  const X = (v) => (((v - lo + padv) / (span + 2 * padv)) * 100).toFixed(2) + "%";
  return `<div class="rbar" aria-hidden="true"><div class="track"><div class="axis"></div>
      <div class="b80" style="left:${X(fc.lo80)};width:calc(${X(fc.hi80)} - ${X(fc.lo80)})"></div>
      <div class="b50" style="left:${X(fc.lo50)};width:calc(${X(fc.hi50)} - ${X(fc.lo50)})"></div>
      <div class="zero" style="left:${X(0)}"></div><div class="mk" style="left:${X(fc.exp)}"></div></div>
    <div class="lbls"><span style="left:${X(fc.lo80)}">${sgn(fc.lo80, 0)}</span><span style="left:${X(0)};color:var(--ink2)">0 = no change</span><span style="left:${X(fc.hi80)}">${sgn(fc.hi80, 0)}</span></div></div>`;
}
PAGE.intro = () => {
  const t = tgt(), fc = R.fc, sym = esc(t.symbol), typical = E.band(fc.exp, fc.sd, 0)[0];
  page("intro", `
    <p class="step">Today's forecast</p>
    <h1 class="hero-t" id="h-intro"><span class="tk">${sym}</span>, next ${hz()}</h1>
    <p class="sub">${esc(t.label)} · ${esc(t.group_name)} · last price $${fmt(t.latest_raw_value, 2)} on ${esc(t.last_obs)}</p>
    <div class="answer" style="margin-top:6px"><div class="l">Edge vs required return ${tip("edge")}</div><div class="bigrow"><div class="big ${cls(fc.edge)}">${sgn(fc.edge, 1, " pts")}</div>
      <div class="callbox ${callCls(fc.call)}">${esc(fc.call)} ${tip("call")}</div></div></div>
    <p class="bridge">Best guess <b class="${cls(fc.exp)}">${sgn(fc.exp)}</b> = required return <b>${sgn(fc.anchor)}</b> ${tip("required_return")} ${fc.edge < 0 ? "−" : "+"} economy's push <b>${fmt(Math.abs(fc.edge), 1)} pts</b> · <button type="button" class="linkbtn" data-drawer="anchor">how it's worked out</button></p>
    ${D.erp_source?.kind === "fallback" ? `<p class="warn">The market's risk premium couldn't be downloaded today, so the required return uses a stand-in of ${fmt(D.erp_source.last_value, 1)}% a year.</p>` : ""}
    ${rangeBar(fc)}
    <dl class="keys">
      <dt><i class="sw s50"></i>Half the time</dt><dd>${sgn(fc.lo50, 0)} to ${sgn(fc.hi50, 0)}</dd>
      <dt><i class="sw s80"></i>8 times in 10</dt><dd>${sgn(fc.lo80, 0)} to ${sgn(fc.hi80, 0)}</dd>
      <dt>Chance of a gain ${tip("prob_up")}</dt><dd>${pct(fc.probUp, 0)}</dd></dl>
    <p>The <b>required return</b> is what ${sym}'s market risk alone should earn: the safe Treasury rate plus its share of the stock market's extra reward. Today's economy pushes the guess above or below it; that push is the <b>edge</b>. The range comes from this method's real past misses.${Math.abs(fc.exp - typical) > 3 ? ` The most typical single outcome is lower, about <b>${sgn(typical)}</b>.` : ""}</p>
    <p class="cue"><i></i><span>Scroll for the price chart and every ticker compared.</span></p>`);
};

// ---------- 1 · the question ----------
PAGE.question = () => {
  const sym = esc(S.target);
  page("question", `${stepL(0, "Where the price could go")}
    <h2 class="title" id="h-question">What the forecast means for the price</h2>
    <p class="lede">A <b>return</b> is just the percent change in price. If ${sym} costs $100 today and $103 in ${hz()}, its ${S.h}-month return is +3%.</p>
    <p>That future return is the one number we try to guess. The line is ${sym}'s real price. The cone on the right is where the next ${hz()} might take it: the bright part is where it lands <b>half the time</b>, the faint part <b>8 times in 10</b>.</p>
    <div class="row"><div class="seg small" id="rangeSeg">${["5Y", "10Y", "All"].map((r) => `<button data-r="${r}" class="${r === S.range ? "on" : ""}">${r === "All" ? "All" : r.replace("Y", " years")}</button>`).join("")}</div></div>
    <div class="fig" id="heroFig"></div>
    `);
  $("#rangeSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.range = b.dataset.r; $$("#rangeSeg button").forEach((x) => x.classList.toggle("on", x === b)); drawHero(); };
  draws.question = drawHero;
};
function drawHero() {
  const t = tgt(), px = t.prices, fc = R.fc, xs = [], ys = [];
  px.forEach((v, i) => { if (E.ok(v)) { xs.push(D.months[i]); ys.push(v); } });
  if (!xs.length) return;
  const m0 = xs[xs.length - 1], p0 = ys[ys.length - 1], m1 = addMonths(m0, S.h);
  const yrs = { "5Y": 5, "10Y": 10 }[S.range], x0 = yrs ? addMonths(m0, -12 * yrs) : xs[0];
  const at = (r) => p0 * (1 + r / 100);
  const vis = ys.filter((_, i) => xs[i] >= x0), lo = at(E.ok(fc.lo80) ? fc.lo80 : fc.exp), hi = at(E.ok(fc.hi80) ? fc.hi80 : fc.exp);
  const ymin = Math.min(...vis, lo), ymax = Math.max(...vis, hi), pad = (ymax - ymin) * 0.06;
  const cone = (a, b, fill) => [{ x: [m0, m1], y: [p0, at(a)], mode: "lines", line: { width: 0 }, hoverinfo: "skip" },
    { x: [m0, m1], y: [p0, at(b)], mode: "lines", line: { width: 0 }, fill: "tonexty", fillcolor: fill, hoverinfo: "skip" }];
  const data = [{ x: xs, y: ys, mode: "lines", line: { color: C.ink, width: 2 }, hovertemplate: "%{x|%b %Y}: $%{y:,.2f}<extra></extra>" }];
  if (E.ok(fc.lo80)) data.push(...cone(fc.lo80, fc.hi80, "rgba(63,230,255,0.13)"), ...cone(fc.lo50, fc.hi50, "rgba(63,230,255,0.38)"));
  data.push({ x: [m0, m1], y: [p0, at(fc.exp)], mode: "lines+markers", line: { color: "#8EEFFF", width: 2, dash: "dot" },
    marker: { size: [0, 10], color: "#8EEFFF", line: { color: "#05070d", width: 2 } },
    hovertemplate: `Best guess for %{x|%b %Y}: $%{y:,.2f} (${sgn(fc.exp)})<extra></extra>` });
  plot("heroFig", data, { margin: { t: 8, r: 64, b: 30, l: 54 },
    xaxis: { type: "date", range: [x0, addMonths(m1, Math.max(2, Math.round(S.h / 2)))], showgrid: false },
    yaxis: { range: [ymin - pad, ymax + pad], tickprefix: "$" },
    annotations: [{ x: m1, y: at(fc.exp), text: `<b>${sgn(fc.exp)}</b>`, showarrow: false, xanchor: "left", xshift: 8, font: { color: "#8EEFFF", size: 14 } }] });
}

// ---------- signals: what goes in, and how unusual each is today ----------
function themeGroups() {
  const ids = pool(), seen = new Set();
  const groups = themes().map(([g, d, list]) => [g, d, list.filter((c) => ids.includes(c))]).filter(([, , l]) => l.length);
  groups.forEach(([, , l]) => l.forEach((c) => seen.add(c)));
  const other = ids.filter((c) => !seen.has(c) && D.X[c]), lab = ids.filter((c) => !D.X[c]);
  if (other.length) groups.push(["Other", "extra series added in config.json", other]);
  if (lab.length) groups.push(["Added in the Lab", "your extra variables (Signals: the Lab)", lab]);
  return groups;
}
PAGE.unusual = () => {
  const ids = pool(), fc = R.fc, nT = themeGroups().length;
  const top = ids.map((c, j) => ({ c, z: fc.z[j] })).filter((i) => E.ok(i.z)).sort((a, b) => Math.abs(b.z) - Math.abs(a.z))[0];
  page("unusual", `${stepL(0, "What goes in")}
    <h2 class="title" id="h-unusual">${N()} economic numbers, and how unusual each is today</h2>
    <p class="lede">Free, public numbers in ${nT} themes, from jobs and prices to the news and the weather, each used only from the date it was published. Each gets the same score: <b>how far is today's reading from its own normal?</b> 0 is normal; beyond ±2 happens about 1 month in 20 ${tip("zscore")}.</p>
    <div class="fig tall" id="ecoFig"></div>
    ${ids.length > ECO_CAP ? `<p class="note">Showing the ${ECO_CAP} most unusual of ${ids.length}.</p>` : ""}
    ${top ? `<p class="take">Most unusual right now: <b>${esc(nameOf(top.c))}</b>, ${fmt(Math.abs(top.z), 1)} typical swings ${top.z > 0 ? "above" : "below"} normal.</p>` : ""}
    <div class="row">${more("inputs", `All ${N()} inputs, by theme`)}${more("history", "Each input's history")}</div>`);
  draws.unusual = () => drawEco("ecoFig");
};
function drawEco(id) {
  const fc = R.fc, ids = pool();
  const all = ids.map((c, j) => ({ c, z: fc.z[j], used: inModel(c), last: latestOf(c) })).filter((i) => E.ok(i.z));
  const items = (id === "ecoFig" ? all.sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, ECO_CAP) : all).sort((a, b) => a.z - b.z);
  const mk = (used) => {
    const s = items.filter((i) => i.used === used);
    return { x: s.map((i) => i.z), y: s.map((i) => nameOf(i.c)), mode: "markers", name: used ? "Used by the model" : "Left out",
      marker: { size: 12, color: used ? C.model : "#0c1120", line: { color: used ? "#05070d" : C.ink2, width: 2 } },
      customdata: s.map((i) => [fmt(i.last.v, 2), (meta(i.c)?.transform_text || "").toLowerCase(), i.last.m ? monthLabel(i.last.m) : "", i.z > 0 ? "above" : "below"]),
      hovertemplate: "<b>%{y}</b><br>%{x:.1f} typical swings %{customdata[3]} normal<br>latest: %{customdata[0]} (%{customdata[1]}), %{customdata[2]}<extra></extra>" };
  };
  const lim = Math.max(3, Math.ceil(Math.max(...items.map((i) => Math.abs(i.z)))) + 0.3);
  plot(id, [mk(true), mk(false)], { showlegend: true, legend: { orientation: "h", x: 0, y: 1.0, yanchor: "bottom", font: { color: C.ink2 } }, margin: { t: 26, r: 14, b: 36, l: 8 },
    xaxis: { range: [-lim, lim], zeroline: true, zerolinewidth: 1.5, title: "← lower than usual   0 = normal   higher than usual →", dtick: 1 },
    // every label shown (Plotly otherwise skips some when the chart is short)
    yaxis: { showgrid: true, categoryorder: "array", categoryarray: items.map((i) => nameOf(i.c)), tickmode: "array", tickvals: items.map((i) => nameOf(i.c)), tickfont: { size: items.length > 8 ? 11 : 12 } },
    shapes: [{ type: "rect", xref: "x", yref: "paper", x0: -1, x1: 1, y0: 0, y1: 1, fillcolor: C.band, line: { width: 0 }, layer: "below" }] });
}

// ---------- signals: where the ticker trades vs its own history ----------
// PXREL = % above (+) or below (-) the ticker's own average price of the past 5 years
// (quant/lab.py price_vs_history; computed from the full price history).
function pxGroups() {
  const t = tgt(), x = t.pxrel || [], y = E.fwd(t.prices, S.h);
  const pairs = x.map((v, i) => [v, y[i]]).filter(([a, b]) => E.ok(a) && E.ok(b));
  if (pairs.length < 50) return null;
  const sorted = pairs.map((p) => p[0]).sort((a, b) => a - b), q = (f) => sorted[Math.floor(f * (sorted.length - 1))];
  const cuts = [q(0.2), q(0.4), q(0.6), q(0.8)];
  const names = ["Cheapest fifth", "Cheap", "Middle", "Pricey", "Priciest fifth"];
  const gi = (v) => cuts.filter((c) => v > c).length;
  const g = names.map((n, i) => ({ n, lo: i ? cuts[i - 1] : sorted[0], hi: i < 4 ? cuts[i] : sorted[sorted.length - 1], r: [] }));
  pairs.forEach(([a, b]) => g[gi(a)].r.push(b));
  g.forEach((x) => (x.avg = x.r.length ? x.r.reduce((s, v) => s + v, 0) / x.r.length : NaN));
  const now = [...x].reverse().find(E.ok);
  return { g, now, nowG: E.ok(now) ? gi(now) : -1, n: pairs.length };
}
PAGE.pxrel = () => {
  const sym = esc(S.target), G = pxGroups(), lab = st().lab?.PXREL;
  if (!G) {
    page("pxrel", `${stepL(0, "Price vs its own history")}<h2 class="title" id="h-pxrel">Is ${sym} cheap or expensive vs its own past?</h2>
      <p class="empty">${sym} doesn't have enough price history for this yet (it needs 5 years before the first reading).</p>`);
    draws.pxrel = null; return;
  }
  const cur = G.g[G.nowG], spread = G.g[4].avg - G.g[0].avg;
  const w = lab ? lab.w1 - lab.w0 : NaN;
  page("pxrel", `${stepL(0, "Price vs its own history")}
    <h2 class="title" id="h-pxrel">Is ${sym} cheap or expensive vs its own past?</h2>
    <p class="lede">This measures how far ${sym}'s price is above or below <b>its own average of the past 5 years</b>. Right now: <b>${sgn(G.now, 0)}</b>${cur ? `, in the "${cur.n.toLowerCase()}" group` : ""}.</p>
    <p>Every past month is sorted into five equal groups by this number; each bar is the average return over the <b>next ${hz()}</b> after months in that group.</p>
    <div class="fig short" id="pxFig"></div>
    <p class="take">${E.ok(spread) ? (spread < -1 ? `For ${sym}, pricier-than-usual months were followed by weaker returns: ${fmt(-spread, 1)} points less than the cheapest months.` : spread > 1 ? `For ${sym}, pricier-than-usual months were actually followed by <i>stronger</i> returns (${fmt(spread, 1)} points more): winners kept winning.` : `For ${sym}, it made little difference whether the price was high or low vs its past.`) : ""}
      ${lab && E.ok(lab.p) ? ` Luck test: ${lab.p < D.select_p ? "<b>passes</b>" : "could be luck"} (p = ${fmt(lab.p, 3)}).` : ""}${E.ok(w) ? (Math.abs(w) < 0.05 ? " Added to the forecast, it barely changes the honest range." : ` Added to the forecast, it makes the honest range ${fmt(Math.abs(w), 1)} points ${w < 0 ? "narrower" : "wider"}.`) : ""}</p>
    <p class="why"><b>How it's used:</b> the strategy's "economy + price vs history" setting adds this to every ticker's forecast; the Lab lets you add it to the forecast above.</p>`);
  draws.pxrel = () => plot("pxFig", [{ type: "bar", x: G.g.map((g) => g.n), y: G.g.map((g) => g.avg),
    marker: { color: G.g.map((g, i) => (i === G.nowG ? C.ink : g.avg >= 0 ? C.up : C.down)) },
    customdata: G.g.map((g) => [sgn(g.lo, 0), sgn(g.hi, 0), g.r.length]),
    hovertemplate: "%{x}: price %{customdata[0]} to %{customdata[1]} vs its 5-year average<br>next " + hz() + ": %{y:+.1f}% on average (%{customdata[2]} months)<extra></extra>" }],
  { margin: { t: 6, r: 12, b: 34, l: 50 }, bargap: 0.3, yaxis: { ticksuffix: "%", zeroline: true, title: `Avg. next ${hz()}` }, xaxis: { showgrid: false } });
};

// ---------- 4 · signal or luck ----------
PAGE.links = () => {
  const rows = st().corr, pass = rows.filter((r) => r.p_value < D.select_p).map((r) => r.series);
  const yrs = Math.round((st().corr[0]?.months || 0) / 12), n = D.inputs.length;
  page("links", `${stepL(0, "Signal or luck?")}
    <h2 class="title" id="h-links">Which ones actually matter?</h2>
    <p class="lede">For each input we look back over about ${yrs} years: when it was high, did ${esc(S.target)} do better or worse over the following ${hz()}? The strength of that pattern is the <b>correlation</b>, from −1 to +1 ${tip("correlation")}.</p>
    <p>Patterns show up by luck all the time, so each gets a <b>luck test</b>: if there were no real connection, how often would a pattern this strong appear anyway? Less than 5% of the time (p below ${D.select_p}) counts as a pass ${tip("p_value")}.</p>
    <div class="fig" id="corrFig"></div>
    ${n > CAP ? `<p class="note">Showing the ${CAP} strongest patterns of ${n}.</p>` : ""}
    <p class="take">${pass.length} of ${n} pass for ${esc(S.target)}, ${hz()} ahead${pass.length ? ": " + pass.map((c) => esc(nameOf(c))).join(", ") : ""}. With ${n} tries, about ${Math.max(1, Math.round(n * 0.05))} could pass by pure luck, so treat a pass as a hint, not proof. Every ticker is tested separately, so a different ticker gets different inputs.</p>
    <div class="row">${more("stability", "Do the patterns hold up over time?")}${more("matrix", "Compare every ticker")}</div>`);
  draws.links = () => {
    const r = rows.slice().sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation)).slice(0, CAP).sort((a, b) => a.correlation - b.correlation);
    plot("corrFig", [{ type: "bar", orientation: "h", x: r.map((x) => x.correlation), y: r.map((x) => nameOf(x.series)),
      marker: { color: r.map((x) => `rgba(${x.correlation >= 0 ? "15,168,196" : "201,140,24"},${x.p_value < D.select_p ? 1 : 0.3})`) },
      customdata: r.map((x) => [fmt(x.p_value, 3), x.p_value < D.select_p ? "passes the luck test" : "could easily be luck"]),
      hovertemplate: "%{y}: correlation %{x:.2f}<br>p = %{customdata[0]} (%{customdata[1]})<extra></extra>" }],
    { margin: { t: 4, r: 14, b: 34, l: 8 }, bargap: 0.35, xaxis: { title: "Correlation · solid = passed, faded = could be luck", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
  };
};

// ---------- 5 · weights ----------
PAGE.weights = () => {
  const fc = R.fc, push = fc.exp - fc.anchor;
  page("weights", `${stepL(0, "Weighing the evidence")}
    <h2 class="title" id="h-weights">Turning signals into one number</h2>
    <p class="lede">Each input in the model gets a <b>weight</b>: how many percentage points it adds to (or takes away from) the forecast when it is one typical swing above normal. The weights are learned from history ${tip("weight")}.</p>
    <p class="formula">forecast = <i>required return</i> + the sum of ( <i>weight</i> × <i>how unusual today</i> )</p>
    <p>With ${N()} inputs, some past patterns are bound to be coincidence. So every weight is deliberately <b>shrunk toward zero</b>: the forecast stays near the required return unless the evidence is strong ${tip("ridge")}. In honest replays this made the misses smaller.</p>
    <div class="row">${modeSeg()} ${tip("selection")}</div>
    <div class="fig short" id="pushFig"></div>
    <p class="take">${S.manualOn ? "Using your own weights. " : ""}Required return (everything normal): <b>${sgn(fc.anchor)}</b>. Today's readings add <b>${sgn(push, 1, " points")}</b>, giving <b>${sgn(fc.exp)}</b>.</p>
    ${more("weights", "Set the weights yourself")}`);
  draws.weights = () => drawPush("pushFig");
};
function drawPush(id) {
  const w = activeWeights(), fc = R.fc, ids = pool();
  const items = ids.map((c, j) => ({ c, v: fc.contrib[j], z: fc.z[j], w: w[j] })).filter((i) => Math.abs(i.w) > 1e-9 && E.ok(i.v)).sort((a, b) => Math.abs(a.v) - Math.abs(b.v));
  const el = document.getElementById(id); if (!el) return;
  if (!items.length) { Plotly.purge(el); el.innerHTML = `<p class="empty">No input is in the model right now, so the forecast is simply the required return.</p>`; return; }
  el.innerHTML = "";
  if (id === "pushFig" && items.length > CAP) {
    const rest = items.slice(0, items.length - CAP + 1), sum = rest.reduce((t, i) => t + i.v, 0);
    items.splice(0, rest.length, { c: null, name: `${rest.length} smaller pushes, combined`, v: sum, z: NaN, w: NaN });
    items.sort((a, b) => Math.abs(a.v) - Math.abs(b.v));
  }
  plot(id, [{ type: "bar", orientation: "h", x: items.map((i) => i.v), y: items.map((i) => i.name || nameOf(i.c)),
    marker: { color: items.map((i) => (i.v >= 0 ? C.up : C.down)) },
    customdata: items.map((i) => [i.v >= 0 ? "raises" : "lowers", Math.abs(i.v).toFixed(2), i.c ? `weight ${sgn(i.w, 2, "")} × how unusual ${sgn(i.z, 1, "")}` : "all the inputs not shown, added together"]),
    hovertemplate: "%{y}<br>%{customdata[2]}<br>%{customdata[0]} the forecast by %{customdata[1]} points<extra></extra>" }],
  { margin: { t: 4, r: 14, b: 34, l: 8 }, bargap: 0.35, xaxis: { title: "Points added to today's forecast (cyan raises, gold lowers)", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
}

// ---------- appendix: the whole method in plain English, and how good it is ----------
PAGE.explain = () => {
  const fit = curFit(), bt = R.bt, sym = esc(S.target), sc = R.stress;
  const rows = bt.rows.filter((r) => E.ok(r.actual)), upShare = rows.length ? rows.filter((r) => r.actual > 0).length / rows.length : NaN;
  const cov = sc.scored ? (S.stressOn ? sc.stress.coverage : sc.fixed.coverage) : NaN;
  page("explain", `${stepL(0, "Appendix · In plain English")}
    <h2 class="title" id="h-explain">How the math works, in four steps</h2>
    <ol class="steps">
      <li><span><b>Score today's economy.</b> Each of the ${N()} numbers gets a score for how unusual it is now (0 = normal).</span></li>
      <li><span><b>Check history.</b> When a number was unusually high or low, did ${sym} tend to rise or fall afterwards? Patterns that could be luck are set aside.</span></li>
      <li><span><b>Add it up, carefully.</b> What's left nudges ${sym}'s required return up or down, kept small so one coincidence can't swing it.</span></li>
      <li><span><b>Measure the error.</b> Replay history month by month without peeking at the future; the real misses set the range.</span></li></ol>
    <h3 class="h3">Is this the best way?</h3>
    <p>It's the standard, careful approach researchers use for this question: honest rather than clever. Fancier methods like machine learning need far more data; with about 25 years of monthly history they tend to memorize the past and do worse on new months.</p>
    <h3 class="h3">How accurate is it for ${sym}?</h3>
    <p>Modestly. The economy explains about <b>${pct(fit.r_squared, 0)}</b> of ${sym}'s ups and downs over ${hz()} beyond its required return.${E.ok(bt.hitRate) ? ` In the honest replay it called the direction right <b>${pct(bt.hitRate, 0)}</b> of the time${E.ok(upShare) ? `, ${bt.hitRate - upShare > 0.02 ? "better than" : bt.hitRate - upShare < -0.02 ? "a little worse than" : "about the same as"} simply always guessing "up" (${pct(upShare, 0)})` : ""}.` : ""}${E.ok(cov) ? ` The 8-in-10 range held the real result <b>${pct(cov, 0)}</b> of the time (the aim is 80%).` : ""} Treat the best guess as a slight tilt; the range is the reliable part.</p>
    <div class="row">${more("method", "The full technical version (copyable)")}</div>`);
};

// ---------- 7 · the honest test ----------
PAGE.test = () => {
  const b0 = R.btSel.rows.length ? R.btSel : R.bt, bt = R.bt;
  if (!bt.rows.length) {
    page("test", `${stepL(0, "Appendix · Would it have worked?")}<h2 class="title" id="h-test">Would it have worked?</h2>
      <p class="empty">${esc(S.target)} doesn't have enough price history for an honest replay yet (it needs about 8 years: 3 to learn what "normal" is, then 5 to fit).</p>`);
    draws.test = null; return;
  }
  const first = monthLabel(D.months[b0.rows[0].t]);
  page("test", `${stepL(0, "Appendix · Would it have worked?")}
    <h2 class="title" id="h-test">Would it have worked?</h2>
    <p class="lede">Any model can be made to fit the past. The fair test is to <b>replay history without letting it peek at the future</b>:</p>
    <ol class="steps"><li>Go back to a past month, starting in ${first}.</li>
      <li>Learn the weights using only data that had been published by then.</li>
      <li>If the forecast beats a safe savings rate (Treasury bills), hold ${esc(S.target)} for a month; otherwise hold cash. Step forward a month and repeat, all the way to today.</li></ol>
    <div class="fig short" id="btFig"></div>
    <div class="stats">
      <div><span class="l">Following the model ${tip("cagr")}</span><span class="v">${pct(bt.strategy.cagr)} <small>a year</small></span></div>
      <div><span class="l">Just holding</span><span class="v">${pct(b0.buyHold.cagr)} <small>a year</small></span></div>
      <div><span class="l">Called the direction ${tip("hit_rate")}</span><span class="v">${pct(bt.hitRate, 0)} <small>right</small></span></div>
      <div><span class="l">Worst drop ${tip("drawdown")}</span><span class="v">${pct(bt.strategy.mdd, 0)} <small>vs ${pct(b0.buyHold.mdd, 0)}</small></span></div></div>
    ${more("scorecard", "Full scorecard")}`);
  draws.test = () => {
    const line = (b, name, color, key = "gS", dash) => ({ x: b.rows.map((r) => D.months[r.t]), y: b.rows.map((r) => r[key]), name, mode: "lines",
      line: { color, width: 2, dash }, hovertemplate: `%{x|%b %Y}: $1 → $%{y:.2f}<extra>${esc(name)}</extra>` });
    const tr = [line(R.btSel, "Only inputs that passed", C.model), line(R.btAll, "All inputs", C.all)];
    if (R.btMine) tr.push(line(R.btMine, "Your weights", C.mine, "gS", "dash"));
    tr.push(line(b0, `Just hold ${S.target}`, C.hold, "gB"));
    plot("btFig", tr, { showlegend: true, margin: { t: 30, r: 12, b: 28, l: 52 }, hovermode: "x unified", legend: { orientation: "h", x: 0, y: 1.14 },
      yaxis: { type: "log", title: "$1 grows to…", tickprefix: "$", dtick: "D2", tickformat: ".2~f" }, xaxis: { type: "date", showgrid: false } });
  };
};

// ---------- 8 · the range ----------
PAGE.range = () => {
  const s = R.stress, fc = R.fc, ratio = s.gaugeNow / R.gMed;
  const wS = (([a, b]) => b - a)(E.band(fc.exp, s.sdNow, fc.z80)), wF = fc.fixedWidth;
  page("range", `${stepL(0, "Appendix · How sure can we be?")}
    <h2 class="title" id="h-range">Making the range honest, and tighter</h2>
    <p class="lede">Every replayed forecast missed by something. Line up those misses and you get the range: 8 in 10 of them were smaller than about <b>${fmt(fc.z80 * fc.fixedSd, 0)} points</b> either way.</p>
    <p>To tighten it we use one reliable pattern: <b>misses are bigger when prices have been jumpy lately</b>. So the range reads the last few weeks of daily price swings: wider in stormy stretches, narrower in calm ones ${tip("stress")}.</p>
    ${s.scored ? `<div class="fig short" id="bandFig"></div>
      <div class="stats" style="align-items:center">
        <div><span class="l">Stress-aware ${tip("coverage")}</span><span class="v">${pct(s.stress.coverage, 0)} <small>contained · ${fmt(s.stress.avgWidth, 0)} pts wide</small></span></div>
        <div><span class="l">Fixed</span><span class="v">${pct(s.fixed.coverage, 0)} <small>contained · ${fmt(s.fixed.avgWidth, 0)} pts wide</small></span></div>
        ${stressTg("Use it")}</div>
      ${E.ok(ratio) ? `<p class="take">Right now ${esc(S.target)} is ${gaugeWord(ratio)} (${fmt(s.gaugeNow, 0)}% a year vs a typical ${fmt(R.gMed, 0)}%), so today's range is ${fmt(wS, 0)} points wide instead of ${fmt(wF, 0)}.</p>` : ""}`
      : `<p class="empty">Not enough replay history for ${esc(S.target)} to judge this yet.</p>`}
    <p class="why">Across all ${D.targets.length} tickers: about 8% narrower than a fixed range on average, still containing 8 in 10 results. That's close to the limit, because over a few months returns are mostly noise.</p>`);
  draws.range = s.scored ? () => {
    const b = s.band, x = b.map((r) => D.months[r.t]);
    plot("bandFig", [
      { x, y: b.map((r) => r.s80[0]), mode: "lines", line: { width: 0 }, showlegend: false, hoverinfo: "skip" },
      { x, y: b.map((r) => r.s80[1]), mode: "lines", line: { width: 0 }, fill: "tonexty", fillcolor: "rgba(63,230,255,.22)", name: "Stress-aware range", hoverinfo: "skip" },
      { x, y: b.map((r) => r.f80[0]), mode: "lines", line: { color: C.ink2, width: 1, dash: "dot" }, name: "Fixed range", hoverinfo: "skip" },
      { x, y: b.map((r) => r.f80[1]), mode: "lines", line: { color: C.ink2, width: 1, dash: "dot" }, showlegend: false, hoverinfo: "skip" },
      { x, y: b.map((r) => r.actual), mode: "markers", name: "What happened", marker: { size: 4, color: C.ink },
        customdata: b.map((r) => [sgn(r.s80[0], 0), sgn(r.s80[1], 0), sgn(r.f80[0], 0), sgn(r.f80[1], 0)]),
        hovertemplate: "%{x|%b %Y}: actual %{y:+.1f}%<br>stress-aware %{customdata[0]} to %{customdata[1]}<br>fixed %{customdata[2]} to %{customdata[3]}<extra></extra>" },
    ], { showlegend: true, legend: { orientation: "h", x: 0, y: 1.16 }, margin: { t: 30, r: 12, b: 28, l: 50 }, yaxis: { ticksuffix: "%", zeroline: true }, xaxis: { type: "date", showgrid: false } });
  } : null;
};

// ---------- 9 · Variable Lab ----------
const dCls = (v, goodWhenNeg) => (!E.ok(v) || Math.abs(v) < 0.05 ? "flat" : (goodWhenNeg ? v < 0 : v > 0) ? "good" : "bad");
const labRows = () => {
  const lab = st().lab || {};
  return (LAB?.candidates || []).map((c) => ({ c, v: lab[c.id] })).filter((r) => r.v)
    .map((r) => ({ ...r, dw: r.v.w1 - r.v.w0, dc: (r.v.c1 - r.v.c0) * 100, dh: (r.v.h1 - r.v.h0) * 100 })).sort((a, b) => a.dw - b.dw);
};
PAGE.lab = () => {
  const rows = labRows(), on = activeAdded(), best = rows[0];
  let combo = "";
  if (on.length && R.btBase) {
    const cmp = E.compare(R.btBase, S.mode === "sel" ? R.btSel : R.btAll, S.h);
    combo = `<p class="take">With your ${plural(on.length, "Lab variable")} the honest 80% range goes from ${fmt(cmp.a.width, 1)} to ${fmt(cmp.b.width, 1)} points (${sgn(cmp.b.width - cmp.a.width, 1, "")}), on the same ${cmp.a.months} months.</p>`;
  }
  page("lab", `${stepL(0, "Variable Lab")}
    <h2 class="title" id="h-lab">Could more data tighten it further?</h2>
    <p class="lede">Every measurement with a full history back to 2000 is already in the model (that's why there are ${D.inputs.length}). The Lab holds <b>${LAB ? LAB.candidates.length : 6} more</b> that start later or come from the ticker's own price, each added on its own and put through the same honest replay.</p>
    ${LAB ? (rows.length ? `<div class="fig tall" id="labFig"></div>
      <p class="take">${best && best.dw < -0.05 ? `Best here: <b>${esc(best.c.name)}</b>, ${fmt(-best.dw, 1)} points narrower (${fmt((-best.dw / best.v.w0) * 100, 0)}%). ` : "None of them tightens the range here. "}Most bars are tiny: extra variables rarely help, and reading recent bumpiness (Appendix: How sure can we be?) did more than any of them.</p>`
      : `<p class="empty">No Lab results for ${esc(S.target)} yet (it may be too new for a fair test).</p>`) : `<p class="empty">Loading the Lab…</p>`}
    ${combo}
    ${more("lab", on.length ? "Open the Lab" : "Open the Lab: add variables to the model")} ${tip("lab_width")}`);
  draws.lab = rows.length ? () => {
    const bars = rows.slice().reverse();
    plot("labFig", [{ type: "bar", orientation: "h", x: bars.map((r) => r.dw), y: bars.map((r) => r.c.name),
      marker: { color: bars.map((r) => (r.dw < 0 ? C.up : C.down)) },
      customdata: bars.map((r) => [fmt(r.v.w0, 1), fmt(r.v.w1, 1), r.v.m]),
      hovertemplate: "%{y}<br>range %{customdata[0]} → %{customdata[1]} pts (%{x:+.2f})<br>on %{customdata[2]} shared months<extra></extra>" }],
    { margin: { t: 4, r: 14, b: 34, l: 8 }, bargap: 0.3, xaxis: { title: "Change in range width, points (left = tighter)", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false, tickfont: { size: 11, color: C.ink2 } } });
  } : null;
};

// ---------- the strategy: a long-only bucket, its honest record, and how it tunes itself ----------
// Data: site/strategy.json, written by scripts/strategy.js in CI (see that file for the method).
let STRAT = null, stratPromise = null;
S.hold = +store.get("hold", 12) || 12;
S.univ = store.get("univ", "funds") === "all" ? "all" : "funds";
function loadStrategy() {
  stratPromise = stratPromise || fetch("strategy.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { STRAT = j?.u ? j : { u: {} }; })
    .catch(() => { STRAT = { u: {} }; });
  return stratPromise;
}
const holdLabel = (h) => (h % 12 === 0 ? plural(h / 12, "year") : plural(h, "month"));
const holdShort = (h) => (h % 12 === 0 ? `${h / 12} yr` : `${h} mo`);
const verLabel = (k) => { const [m, n] = k.split("|"); return `Top ${n} · ${m === "px" ? "economy + price vs history" : "economy only"}`; };
const stratNow = () => STRAT?.u?.[S.univ]?.h?.[S.hold];
const univN = () => STRAT?.u?.[S.univ]?.n || 0;
const univSeg = () => `<div class="seg small univSeg" role="group" aria-label="Which tickers">${[["funds", "Funds and indexes (fairer test)"], ["all", "All tickers"]]
  .map(([k, l]) => `<button data-univ="${k}" class="${S.univ === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
// the all-tickers list is today's list: its past winners were picked with hindsight
const biasNote = () => (S.univ === "all" ? `<p class="warn"><b>Hindsight warning:</b> today's list is full of companies we now know became giants, and none that failed, so this record is flattered: "past winners only" scores almost the same. The funds test is fairer.</p>` : "");
const holdSeg = () => `<div class="seg small holdSeg" role="group" aria-label="How long to hold">${(STRAT?.holds || [3, 6, 12, 24, 36, 60])
  .map((h) => `<button data-hold="${h}" class="${h === S.hold ? "on" : ""}">${holdShort(h)}</button>`).join("")}</div>`;
// a stretch of history this short can't support a firm conclusion
const fewWarn = (s) => (s.independent < 5 ? `<p class="warn">Only about <b>${fmt(s.independent, 1)}</b> separate ${holdLabel(S.hold)} periods since ${monthLabel(s.first)}: too few to trust this record. Treat it as a rough sketch.</p>` : "");
function stratPage(id, inner) {
  if (!STRAT) {
    page(id, `<p class="step">The strategy</p><h2 class="title" id="h-${id}">Loading the strategy…</h2>`);
    draws[id] = null;
    loadStrategy().then(rerenderStrategy);
    return false;
  }
  if (!stratNow()) { page(id, `<p class="step">The strategy</p><h2 class="title" id="h-${id}">The strategy isn't built yet</h2><p class="empty">It's computed during the daily update on GitHub (scripts/strategy.js).</p>`); draws[id] = null; return false; }
  return true;
}
function rerenderStrategy() {
  for (const id of ["plan", "record", "tuning"]) { PAGE[id](); pendingDraw.add(id); }
  PR.layout();
  for (const id of ["plan", "record", "tuning"]) drawPage(id);
}

PAGE.plan = () => {
  if (!stratPage("plan")) return;
  const s = stratNow(), k = s.next, picks = s.today[k] || [], [, n] = k.split("|");
  const nm = (sym) => STRAT.names[sym] || [sym, "", null];
  const avg = picks.length ? picks.reduce((t, [, v]) => t + v, 0) / picks.length : NaN;
  page("plan", `<p class="step">The strategy · today's bucket</p>
    <h1 class="hero-t" id="h-plan">Buy these ${n}. Hold ${holdLabel(S.hold)}.</h1>
    <div class="row">${holdSeg()} ${univSeg()}</div>
    <div class="bucket">${picks.map(([sym, v]) => { const [name, , px] = nm(sym);
      return `<button type="button" class="bk" data-sym="${esc(sym)}" title="${esc(name)}${E.ok(px) ? ` · ${sgn(px, 0)} vs its 5-year average price` : ""}. Click to open its forecast."><b>${esc(sym)}</b><span class="${cls(v)}">${sgn(v, 0)}</span></button>`; }).join("")}</div>
    <p class="note">Each number is that ticker's expected gain over the next ${holdLabel(S.hold)}; the bucket's average is <b>${sgn(avg, 1)}</b>${E.ok(s.spyNow) ? ` vs ${sgn(s.spyNow, 1)} for the market (SPY)` : ""}. Equal amounts in each, long only.</p>
    <p class="take">How it picked: <b>${esc(verLabel(k))}</b>. Of its ${s.keys.length} settings, this one had the best record over the past ${STRAT.lookback / 12} years, so that's what it uses now.</p>
    <div class="stats">
      <div><span class="l">This strategy, tested ${tip("cagr")}</span><span class="v">${pct(s.tuned.cagr)} <small>a year</small></span></div>
      <div><span class="l">Past winners only ${tip("past_winners")}</span><span class="v">${pct(s.base.cagr)} <small>a year</small></span></div>
      <div><span class="l">Just holding SPY</span><span class="v">${pct(s.spy.cagr)} <small>a year</small></span></div></div>
    <p class="small">Tested month by month from ${monthLabel(s.first)} to ${monthLabel(s.last)}, every choice using only what was known at the time. Beat SPY in ${pct(s.tuned.beat, 0)} of all ${holdShort(S.hold)} stretches.</p>
    ${biasNote() || fewWarn(s)}`);
  draws.plan = null;
};

PAGE.record = () => {
  if (!stratPage("record")) return;
  const s = stratNow(), d = s.tuned.cagr - s.spy.cagr;
  page("record", `<p class="step">The strategy · would it have worked?</p>
    <h2 class="title" id="h-record">$1 invested in ${monthLabel(s.first)}</h2>
    <p class="lede">Each month the strategy buys a fresh bucket and holds it ${holdLabel(S.hold)}, so ${S.hold > 1 ? `${S.hold} buckets overlap and ` : ""}the money is always fully invested. No peeking: every pick uses only data published by then.</p>
    <div class="row">${holdSeg()} ${univSeg()}</div>
    <div class="fig short" id="recFig"></div>
    <div class="stats">
      <div><span class="l">Strategy</span><span class="v">$${fmt(s.tuned.end, 2)} <small>${pct(s.tuned.cagr)}/yr · worst drop ${pct(s.tuned.mdd, 0)}</small></span></div>
      <div><span class="l">SPY</span><span class="v">$${fmt(s.spy.end, 2)} <small>${pct(s.spy.cagr)}/yr · worst drop ${pct(s.spy.mdd, 0)}</small></span></div>
      <div><span class="l">Past winners only</span><span class="v">$${fmt(s.base.end, 2)} <small>${pct(s.base.cagr)}/yr</small></span></div>
      <div><span class="l">All ${univN()} equally</span><span class="v">$${fmt(s.ew.end, 2)} <small>${pct(s.ew.cagr)}/yr</small></span></div></div>
    <p class="take">${d > 0.005 ? `Ahead of SPY by ${pct(d)} a year` : d < -0.005 ? `Behind SPY by ${pct(-d)} a year` : "About level with SPY"}. What the economic signals add: <b>${sgn((s.tuned.cagr - s.base.cagr) * 100, 1, " points")}</b> a year over picking past winners the same way.</p>
    ${biasNote() || `<p class="why"><b>Read with care:</b> no trading costs or taxes are included, and the ticker list is today's. ${fewWarn(s).replace(/<\/?p[^>]*>/g, "")}</p>`}`);
  draws.record = () => {
    const x = (st) => st.growth.map((_, i) => D.months[D.months.indexOf(s.first) + i]);
    const line = (st, name, color, width = 2, dash) => ({ x: x(st), y: st.growth, name, mode: "lines", line: { color, width, dash }, hovertemplate: `%{x|%b %Y}: $1 → $%{y:.2f}<extra>${esc(name)}</extra>` });
    plot("recFig", [line(s.ew, `All ${univN()} equally`, C.ink2, 1.5, "dot"), line(s.base, "Past winners only", C.all, 1.5, "dash"), line(s.spy, "Hold SPY", C.hold), line(s.tuned, "The strategy", C.model, 2.5)],
      { showlegend: true, margin: { t: 30, r: 12, b: 28, l: 52 }, hovermode: "x unified", legend: { orientation: "h", x: 0, y: 1.14 },
        yaxis: { type: "log", title: "$1 grows to…", tickprefix: "$", dtick: "D2", tickformat: ".2~f" }, xaxis: { type: "date", showgrid: false } });
  };
};

PAGE.tuning = () => {
  if (!stratPage("tuning")) return;
  const s = stratNow(), keys = s.keys;
  const best = keys.slice().sort((a, b) => s.versions[b].cagr - s.versions[a].cagr)[0];
  const fixedBetter = s.versions[best].cagr - s.tuned.cagr;
  page("tuning", `<p class="step">The strategy · how it improves itself</p>
    <h2 class="title" id="h-tuning">It learns from its own track record</h2>
    <p class="lede">The strategy has ${keys.length} settings: how many tickers to hold (${STRAT.sizes.join(", ")}) and which forecast to rank by (economy only, or economy plus price vs its own history). Every month it checks which setting did best over the <b>past ${STRAT.lookback / 12} years</b> and switches to it.</p>
    <p>That's machine learning in its simplest honest form: it learns from results, but only results it could have seen at the time, and the switching itself is tested the same way.</p>
    <div class="fig short" id="tuneFig"></div>
    <p class="take">${fixedBetter > 0.01 ? `In hindsight one fixed setting (${esc(verLabel(best))}) did ${pct(fixedBetter)} a year better, but nobody could have known that in advance; the self-tuning record is the honest one.` : `Switching did about as well as the best fixed setting, which nobody could have picked in advance.`}</p>
    ${more("versions", "Every setting's record")}`);
  draws.tuning = () => {
    const xs = s.choice.map((_, i) => D.months[D.months.indexOf(s.first) + i]);
    plot("tuneFig", [{ x: xs, y: s.choice.map((c) => verLabel(keys[c])), mode: "markers", marker: { size: 6, color: s.choice.map((c) => (keys[c].startsWith("px") ? C.model : C.all)) },
      hovertemplate: "%{x|%b %Y}: %{y}<extra></extra>" }],
      { margin: { t: 6, r: 12, b: 28, l: 8 }, xaxis: { type: "date", showgrid: false }, yaxis: { showgrid: true, automargin: true, categoryorder: "array", categoryarray: keys.map(verLabel), tickfont: { size: 11, color: C.ink2 } } });
  };
};

// ---------- leaderboard: every ticker, each with its own model ----------
let BOARD = null, boardPromise = null;
function loadBoard() {
  boardPromise = boardPromise || fetch("board.json", { cache: "no-store" }).then((r) => r.json()).then((j) => { BOARD = j; })
    .catch(() => { BOARD = { rows: [] }; });
  return boardPromise;
}
S.boardFilter = "all"; S.boardSort = "econ";
const FUNDS = new Set(["index", "sector", "industry", "intl", "bond", "commodity", "fund"]);
// today's numbers for every ticker under the current horizon, model choice and range setting
function boardRows() {
  if (!BOARD?.rows?.length) return [];
  const mode = S.manualOn ? "sel" : S.mode;
  const out = BOARD.rows.map((row) => {
    const m = row.h[S.h]?.[mode]; if (!m || !E.ok(m.exp)) return null;
    const sd = S.stressOn && E.ok(m.sdS) ? m.sdS : m.sdF;
    const [lo80, hi80] = E.band(m.exp, sd, m.z8 || Z80), [lo50, hi50] = E.band(m.exp, sd, m.z5 || Z50);
    const mm = 1 + m.exp / 100, s2 = Math.log(1 + (sd / 100) ** 2 / (mm * mm));
    const probUp = mm > 0 && E.ok(s2) ? E.normCdf((Math.log(mm) - s2 / 2) / Math.sqrt(s2)) : NaN;
    return { ...row, m, sd, lo80, hi80, lo50, hi50, probUp, econ: m.exp - m.a, call: E.callFor(m.exp - m.a, S.h, D.call?.over ?? 2, D.call?.under ?? -2), corr: row.h[S.h].corr };
  }).filter(Boolean);
  const spy = out.find((r) => r.s === "SPY");
  out.forEach((r) => { r.vs = spy ? r.m.exp - spy.m.exp : NaN; r.vs12 = spy && E.ok(r.r12) ? r.r12 - spy.r12 : NaN; });
  return out;
}
const boardFiltered = (rows) => rows.filter((r) => S.boardFilter === "all" || (S.boardFilter === "stock" ? r.g === "stock" : FUNDS.has(r.g)));
const BSORT = { exp: (r) => r.m.exp, prob: (r) => r.probUp, econ: (r) => r.econ, r12: (r) => r.r12, hit: (r) => r.m.hit, sym: (r) => r.s };
function boardSorted(rows) {
  const f = BSORT[S.boardSort] || BSORT.econ, dir = S.boardSort === "sym" ? 1 : -1;
  return rows.slice().sort((a, b) => { const x = f(a), y = f(b); return (E.ok(x) ? 0 : 1) - (E.ok(y) ? 0 : 1) || (typeof x === "string" ? x.localeCompare(y) : (x - y) * dir); });
}
const boardSeg = () => `<div class="seg small boardSeg" role="group" aria-label="Which tickers">${[["all", "All"], ["stock", "Stocks"], ["fund", "Funds and indexes"]]
  .map(([k, l]) => `<button data-bf="${k}" class="${S.boardFilter === k ? "on" : ""}">${l}</button>`).join("")}</div>`;

PAGE.board = () => {
  if (!BOARD) {
    page("board", `${stepL(0, "Every ticker, compared")}<h2 class="title" id="h-board">Which tickers look best right now?</h2><p class="empty">Loading every ticker's forecast…</p>`);
    draws.board = null; loadBoard().then(() => { PAGE.board(); PR.layout(); pendingDraw.add("board"); drawPage("board"); });
    return;
  }
  const all = boardRows(), rows = boardSorted(boardFiltered(all)), spy = all.find((r) => r.s === "SPY"), top = rows[0];
  const over = all.filter((r) => r.call === "Overweight").length, under = all.filter((r) => r.call === "Underweight").length;
  const avgEcon = all.length ? all.reduce((t, r) => t + Math.abs(r.econ), 0) / all.length : NaN;
  page("board", `${stepL(0, "Every ticker, compared")}
    <h2 class="title" id="h-board">Which tickers look best right now?</h2>
    <p class="lede">The whole analysis, run <b>separately for every ticker</b>, each with its own luck test and weights (a bank and a chip maker react to the economy differently). Ranked by <b>edge</b> ${tip("edge")}: best guess for the next ${hz()} minus that ticker's required return.</p>
    <div class="row">${boardSeg()}</div>
    <div class="fig" id="boardFig"></div>
    ${top ? `<p class="take">Biggest edge: <b>${esc(top.s)}</b> (${esc(top.n)}), <b>${sgn(top.econ, 1, " pts")}</b> (best guess ${sgn(top.m.exp)} vs required ${sgn(top.m.a)}). ${over} Overweight, ${under} Underweight, ${all.length - over - under} Market weight. Click a bar to open it.</p>` : ""}
    <p class="why"><b>Read with care:</b> edges average about ${fmt(avgEcon, 1)} points, and the ranges are wide and overlap: ${top ? `even ${esc(top.s)}'s middle-half range is ${sgn(top.lo50, 0)} to ${sgn(top.hi50, 0)}` : "a higher best guess is no promise"}.</p>
    <div class="row">${more("board", `Full leaderboard: all ${all.length}, sortable`)}${more("matrix", "Which inputs matter for which ticker")}</div>`);
  draws.board = () => {
    const el = document.getElementById("boardFig"); if (!el) return;
    const bars = rows.slice(0, CAP).reverse(), thr = (D.call?.over ?? 2) * S.h / 12;
    plot("boardFig", [{ type: "bar", orientation: "h", x: bars.map((r) => r.econ), y: bars.map((r) => r.s),
      marker: { color: bars.map((r) => (r.s === S.target ? C.ink : r.call === "Overweight" ? C.up : "rgba(148,178,220,.45)")) },
      customdata: bars.map((r) => [r.n, r.call, sgn(r.m.exp), sgn(r.m.a), sgn(r.lo50, 0), sgn(r.hi50, 0), pct(r.probUp, 0)]),
      hovertemplate: "<b>%{y}</b> · %{customdata[0]}<br>edge %{x:+.1f} pts · %{customdata[1]}<br>best guess %{customdata[2]} vs required return %{customdata[3]}<br>half the time %{customdata[4]} to %{customdata[5]} · chance of a gain %{customdata[6]}<extra>click to open</extra>" }],
    { margin: { t: 18, r: 18, b: 34, l: 8 }, bargap: 0.3, xaxis: { title: `Edge vs required return, next ${hz()} (points)`, zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false, dtick: 1, tickfont: { size: 11, color: C.ink2 } },
      shapes: [{ type: "line", xref: "x", yref: "paper", x0: thr, x1: thr, y0: 0, y1: 1, line: { color: C.hold, width: 2, dash: "dot" } }],
      annotations: [{ x: thr, y: 1, xref: "x", yref: "paper", yanchor: "bottom", text: `Overweight from ${sgn(thr, 1, "")}`, showarrow: false, font: { color: C.hold, size: 12 } }] });
    el.removeAllListeners?.("plotly_click");
    el.on?.("plotly_click", (ev) => { const sym = ev.points?.[0]?.y; if (sym) selectTarget(sym).then(() => goTo("forecast")); });
  };
};

// ---------- the big picture ----------
PAGE.diagram = () => {
  page("diagram", `<p class="step">Appendix · The big picture</p>
    <h2 class="title" id="h-diagram">How it all fits together</h2>
    <p class="lede" style="max-width:none">Follow the data from left to right. Each row is a theme of inputs; it lights up when the model is using any of them, and thicker lines push harder. Hover or tap anything for an explanation; click a heading to jump to the page that explains it.</p>
    <div class="row">${modeSeg()} ${stressTg()}
      <span class="legend"><span><i style="background:#3FE6FF"></i>raises the forecast</span><span><i style="background:#E8B65A"></i>lowers it</span><span><i style="background:#9475EE"></i>learned from history</span></span></div>
    <div class="dg-wrap" id="dgHost"></div>`);
  draws.diagram = () => {
    const ids = pool(), w = activeWeights(), fc = R.fc, s = R.stress;
    DG.render($("#dgHost"), {
      ticker: S.target, h: S.h, mode: S.manualOn ? "manual" : S.mode, selectP: D.select_p, stressOn: fc.useStress,
      themeOrder: themes().map(([t]) => t).concat(["Other", "Added in the Lab"]),
      inputs: ids.map((c, j) => ({ id: c, name: nameOf(c), theme: themeOf(c), source: D.X[c] ? (meta(c)?.source || "FRED") : "LAB", z: fc.z[j], used: inModel(c), p: pOf(c), weight: w[j], contrib: fc.contrib[j] })),
      intercept: fc.anchor + curFit().intercept, exp: fc.exp, lo50: fc.lo50, hi50: fc.hi50, lo80: fc.lo80, hi80: fc.hi80, probUp: fc.probUp,
      months: R.bt.rows.length, missSd: fc.z80 * fc.fixedSd, gaugeNow: s.gaugeNow, gaugeNote: E.ok(s.gaugeNow / R.gMed) ? gaugeWord(s.gaugeNow / R.gMed) : "",
    }, (id) => goTo(id));
  };
};

// ---------- sources ----------
PAGE.sources = () => {
  const fred = D.series.filter((s) => s.source === "FRED" && s.is_input), noaa = D.series.filter((s) => s.source === "NOAA"),
    sf = D.series.filter((s) => s.source === "SF Fed");
  const repo = repoUrl();
  page("sources", `<p class="step">Appendix · Sources</p>
    <h2 class="title" id="h-sources">Where every number comes from</h2>
    <p class="lede">Everything is free and public, and it's all downloaded again every weekday at about 8 AM Eastern. Last update: <b>${esc(etTime(D.built_at_iso || D.built_at_utc))}</b>.</p>
    <div class="inlist">
      <div class="g">FRED · Federal Reserve Bank of St. Louis</div><div style="grid-column:1/-1;color:var(--ink2)">${fred.length} economic series from the Bureau of Labor Statistics, the Census Bureau, the Federal Reserve and others (all collected on FRED), plus the Treasury-bill rate used as "cash" in the replay.</div>
      ${sf.length ? `<div class="g">Federal Reserve Bank of San Francisco</div><div style="grid-column:1/-1;color:var(--ink2)">${sf.map((s) => esc(s.name)).join(", ")} (from 24 major newspapers, daily since 1980)</div>` : ""}
      <div class="g">NOAA · National Centers for Environmental Information</div><div style="grid-column:1/-1;color:var(--ink2)">${noaa.length ? noaa.map((s) => esc(s.name)).join(", ") : "—"}</div>
      <div class="g">Yahoo Finance</div><div style="grid-column:1/-1;color:var(--ink2)">Daily prices for all ${D.targets.length} tickers (adjusted for dividends and splits).</div></div>
    ${D.errors.length ? `<p class="err">The last refresh had problems: ${D.errors.map(esc).join("; ")}</p>` : ""}
    <div class="row">${more("sources", "Every source, file and delay")}${repo ? `<a href="${esc(repo)}" target="_blank" rel="noopener">The code, on GitHub</a>` : ""}</div>
    <p>Want a ticker that isn't listed? Type it into the search bar for how to add it.</p>
    <p class="foot-note">Statistical estimates from historical patterns, not investment advice. Links between economic data and stock returns are usually weak and change over time.</p>`);
};

// ---------- drawers (the details) ----------
const DRAWER = {};
let drawerOpen = null;
function openDrawer(k) {
  drawerOpen = k;
  const d = $("#drawer"), back = $("#drawerBack");
  d.hidden = false; back.hidden = false;
  d.classList.toggle("wide", ["board", "matrix", "method"].includes(k));
  const { title, html, draw } = DRAWER[k]();
  $("#drawerTitle").textContent = title;
  $("#drawerBody").innerHTML = html;
  requestAnimationFrame(() => { document.documentElement.classList.add("drawer-open"); draw?.(); });
  document.documentElement.style.overflow = "hidden";
  $("#drawerX").focus({ preventScroll: true });
}
function closeDrawer() {
  drawerOpen = null;
  document.documentElement.classList.remove("drawer-open");
  document.documentElement.style.overflow = "";
  setTimeout(() => { if (!drawerOpen) { $("#drawer").hidden = true; $("#drawerBack").hidden = true; $("#drawerBody").innerHTML = ""; } }, 380);
}
function redrawDrawer() {
  if (!drawerOpen) return;
  const body = $("#drawerBody"), y = body.scrollTop, { title, html, draw } = DRAWER[drawerOpen]();
  $("#drawerTitle").textContent = title; body.innerHTML = html; draw?.(); body.scrollTop = y;
}

DRAWER.sources = () => {
  const t = tgt(), link = (u, txt) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(txt)}</a>` : "—");
  const card = (title, sub, rows) => `<div class="src"><h3>${title}</h3><p class="small">${sub}</p><dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl></div>`;
  const fredCard = (s, extra = "") => card(`${esc(s.name)}${extra}`, esc(s.plain), [
    ["Series", link(s.page_url, `${s.source} · ${s.id}`)], ["Published by", link(s.agency_url, s.agency)], ["How often", esc(s.frequency)],
    ["Turned into", esc(s.transform_text)], ["Waits", `${plural(s.pub_lag_months, "month")} (publication delay)`],
    ["Latest raw", E.ok(s.latest_raw_value) ? `${fmt(s.latest_raw_value, 2)} (${esc(s.latest_raw_date)})` : esc(s.latest_raw_date || "—")],
    ["Pulled", esc(etTime(s.pulled_at_utc))], ["Files", `${link(s.raw_file, "as downloaded")} · ${link(s.csv_url, "live")}`]]);
  return { title: "Every source, file and delay", html: `
    <p>Each input links to its source page and to the agency that publishes it. <b>As downloaded</b> is the exact file this site pulled; <b>live</b> fetches today's version. <b>Waits</b> is how long the model holds a number back so it never uses data before it was public ${tip("pub_lag")}.</p>
    ${card(`${esc(t.symbol)} price`, "Adjusted close (includes dividends and splits), daily, turned into month-end values.", [
      ["Source", link(t.source_url, "Yahoo Finance (free, unofficial)")], ["Latest value", `$${fmt(t.latest_raw_value, 2)} on ${esc(t.last_obs)}`],
      ["History from", esc(t.first_obs)], ["Pulled", esc(etTime(t.pulled_at_utc))], ["Files", link(t.raw_file, "as downloaded")]])}
    ${D.series.map((s) => fredCard(s, s.is_input ? "" : ' <span class="badge out">cash in the replay</span>')).join("")}
    ${LAB ? `<h3>Variable Lab candidates</h3>${LAB.candidates.filter((c) => !c.per_ticker).map((c) => fredCard(c, ' <span class="badge cat">Lab</span>')).join("")}` : ""}` };
};

DRAWER.versions = () => {
  const s = stratNow(); if (!s) return { title: "Every setting", html: `<p class="empty">Not loaded yet.</p>` };
  const row = (name, st, extra = "") => `<tr><td>${name}</td><td class="n">${pct(st.cagr)}</td><td class="n">${pct(st.mdd, 0)}</td><td class="n">${pct(st.beat, 0)}</td><td class="n">$${fmt(st.end, 2)}</td><td class="n">${extra}</td></tr>`;
  return { title: `Every setting, held ${holdLabel(S.hold)} · ${S.univ === "all" ? "all tickers" : "funds and indexes"}`, html: `
    <p class="small">${monthLabel(s.first)} to ${monthLabel(s.last)} (${s.months} months, about ${fmt(s.independent, 1)} separate ${holdLabel(S.hold)} periods). "Beat SPY" is the share of all ${holdShort(S.hold)} stretches where it finished ahead. "Last 3 yrs" is the score the strategy uses to choose: average return over the past 36 months, per year.</p>
    <div class="tscroll"><table class="board"><thead><tr><th>Setting</th><th class="n">Per year</th><th class="n">Worst drop</th><th class="n">Beat SPY</th><th class="n">$1 →</th><th class="n">Last 3 yrs</th></tr></thead><tbody>
      ${row("<b>Self-tuning (the strategy)</b>", s.tuned, `uses ${esc(verLabel(s.next).replace("Top ", ""))}`)}
      ${s.keys.map((k) => row(esc(verLabel(k)) + (k === s.next ? " ✓" : ""), s.versions[k], pct(s.scores[k] / 100, 1))).join("")}
      ${row("Past winners only (no economic data)", s.base)}${row("Hold SPY", s.spy)}${row(`All ${univN()} equally`, s.ew)}</tbody></table></div>
    <h3 style="margin-top:18px">Today's bucket for each setting</h3>
    ${s.keys.map((k) => `<p class="small"><b>${esc(verLabel(k))}</b>: ${(s.today[k] || []).map(([sym, v]) => `${esc(sym)} ${sgn(v, 0)}`).join(" · ")}</p>`).join("")}` };
};
DRAWER.inputs = () => {
  const groups = themeGroups();
  return { title: `All ${N()} inputs, by theme`, html: `
    <p class="small">Hover a name for what it measures. Three come from <b>reading the news</b>: computers count positive, negative and worried words in thousands of newspaper articles. Many numbers come out weeks late, so each is used only from the date it was actually published.</p>
    <div class="themes drawer-themes">${groups.map(([g, d, l]) => `<div class="th"><div class="tn">${esc(g)} <span>${l.length}</span></div><div class="td">${esc(d)}</div>
      <div class="tl">${l.map((c) => `<span title="${esc(meta(c)?.plain || "")}">${esc(nameOf(c))}</span>`).join("")}</div></div>`).join("")}</div>
    <div class="row">${more("sources", "Where each number comes from")}</div>` };
};
DRAWER.history = () => {
  const ids = pool();
  S.nowPick = S.nowPick && ids.includes(S.nowPick) ? S.nowPick : ids[0];
  const stats = ids.map((c) => {
    const col = colOf(c), vals = col.filter(E.ok), z = E.ffill(E.fullZ(col), 2), f = E.ffill(col, 2);
    let t = col.length - 1; while (t >= 0 && !E.ok(f[t])) t--;
    const latest = f[t], below = vals.filter((v) => v <= latest).length;
    return { c, latest, avg: vals.reduce((a, b) => a + b, 0) / vals.length, z: z[t], p: (below / vals.length) * 100, m: D.months[t] };
  });
  return { title: "Each input's history", html: `
    <label class="pick">Input <select id="nowPick">${ids.map((c) => `<option value="${esc(c)}" ${c === S.nowPick ? "selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
    <div class="fig" id="nowFig"></div><p class="small" id="nowCap"></p>
    <h3>The numbers</h3><div class="scroll"><table><thead><tr><th>Input</th><th class="n">Latest</th><th class="n">Average</th><th class="n">How unusual</th><th class="n">Percentile ${tip("percentile")}</th></tr></thead><tbody>
      ${stats.map((s) => `<tr><td>${esc(nameOf(s.c))}<div class="small">${esc(meta(s.c)?.transform_text || "")}${s.m ? " · " + monthLabel(s.m) : ""}</div></td><td class="n">${fmt(s.latest, 2)}</td><td class="n">${fmt(s.avg, 2)}</td><td class="n">${sgn(s.z, 2, "")}</td><td class="n">${fmt(s.p, 0)}</td></tr>`).join("")}
    </tbody></table></div>`,
  draw() {
    const draw = () => {
      const c = S.nowPick, m = meta(c) || {}, col = colOf(c), vals = col.filter(E.ok), avg = vals.reduce((a, b) => a + b, 0) / vals.length, tt = m.transform_text || "";
      plot("nowFig", [{ x: D.months, y: col, mode: "lines", line: { color: C.model, width: 2 }, connectgaps: true, hovertemplate: "%{x|%b %Y}: %{y:.2f}<extra></extra>" }],
        { yaxis: { title: tt.length > 40 ? tt.slice(0, 38) + "…" : tt }, xaxis: { type: "date", showgrid: false },
          shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: avg, y1: avg, line: { dash: "dot", color: C.ink2, width: 1.5 } }],
          annotations: [{ xref: "paper", x: 0, y: avg, text: "average", showarrow: false, yshift: 10, xanchor: "left", font: { color: C.ink2, size: 12 } }] });
      $("#nowCap").innerHTML = `${esc(m.plain || "")} ${m.hint ? esc(m.hint) + " " : ""}${m.page_url ? `Source: ${esc(m.agency)} via <a href="${esc(m.page_url)}" target="_blank" rel="noopener">${esc(m.source)} (${esc(m.id)})</a>.` : ""}`;
    };
    $("#nowPick").onchange = (e) => { S.nowPick = e.target.value; draw(); };
    draw();
  } };
};

DRAWER.stability = () => {
  S.rc = S.rc && D.X[S.rc] ? S.rc : D.inputs[0];
  return { title: "Do the patterns hold up over time?", html: `
    <p>A real pattern should show up consistently, not just in one lucky stretch.</p>
    <h3>Lead/lag map ${tip("lag")}</h3><p>Columns are how many months earlier the input was measured. Cyan = moves with later returns, gold = against.</p>
    <div class="fig" id="lagFig" style="height:${90 + 26 * D.inputs.length}px"></div>
    <h3>Is the link stable? ${tip("rolling")}</h3><p>The correlation measured over rolling 5-year windows. If it keeps flipping between positive and negative, don't trust it much.</p>
    <label class="pick">Input <select id="rcPick">${D.inputs.map((c) => `<option value="${esc(c)}" ${c === S.rc ? "selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
    <div class="fig" id="rcFig"></div>`,
  draw() {
    const y = E.fwd(tgt().prices, S.h);
    plot("lagFig", [{ type: "heatmap", z: D.inputs.map((c) => E.lagCorr(D.X[c], y, 12)), x: [...Array(13).keys()], y: D.inputs.map(nameOf), zmin: -0.5, zmax: 0.5, xgap: 2, ygap: 2,
      colorscale: [[0, C.down], [0.5, "#141b2e"], [1, C.up]], hovertemplate: "%{y}, measured %{x} months earlier: correlation %{z:.2f}<extra></extra>",
      colorbar: { thickness: 10, outlinewidth: 0, tickfont: { size: 11, color: C.ink2 } } }],
    { margin: { t: 4, r: 8, b: 40, l: 8 }, xaxis: { title: "Months earlier", dtick: 1, showgrid: false }, yaxis: { autorange: "reversed", showgrid: false } });
    const drawRc = () => {
      const rc = E.rollingCorr(D.X[S.rc], y, D.months, 60);
      plot("rcFig", [{ x: rc.x, y: rc.y, mode: "lines", line: { color: C.model, width: 2 }, hovertemplate: "5 years to %{x|%b %Y}: %{y:.2f}<extra></extra>" }],
        { yaxis: { title: "Rolling 5-year correlation", range: [-1.05, 1.05], zeroline: true, zerolinewidth: 1.5 }, xaxis: { type: "date", showgrid: false } });
    };
    $("#rcPick").onchange = (e) => { S.rc = e.target.value; drawRc(); };
    drawRc();
  } };
};

DRAWER.weights = () => {
  const ids = pool(), fit = curFit(), mw = manualWeights(), fitW = fit.weights;
  const usedPct = (j) => (R.btSel.rows.length ? R.btSel.rows.filter((r) => r.used.includes(j)).length / R.btSel.rows.length : NaN);
  const lim = Math.max(3, Math.ceil(Math.max(...fitW.map(Math.abs)) * 2 + 1));
  return { title: "Set the weights yourself", html: `
    <p>Turn this on to drag the sliders. Every chart on the page, the diagram and the replay update with your weights. Saved only in this browser.</p>
    <p class="small">Careful: weights picked after looking at the charts will make the replay look better than it really would have been.</p>
    <div class="row"><label class="tg"><span class="switch"><input type="checkbox" id="manualOn" ${S.manualOn ? "checked" : ""}><span></span></span>Use my own weights</label>
      <button class="btn-plain" id="resetW">Reset to the fitted weights</button></div>
    <p class="small">Fitted on ${fit.months} months. ${S.mode === "sel" ? "With “only inputs that passed”, the luck test is redone every month in the replay; the % shows how often each input was in." : "With “all inputs”, ridge regression " + tip("ridge") + " shrinks weak inputs toward zero instead of dropping them."}</p>
    <div class="list"><div class="li wli lh"><span>Input</span><span>${S.manualOn ? "Your weight" : "Slider"}</span><span class="n">Fitted</span></div>
      ${ids.map((c, j) => {
        const on = inModel(c), up = usedPct(j);
        return `<div class="li wli"><span>${esc(nameOf(c))}<span class="badge ${on ? "in" : "out"}">${on ? "In" : "Out"}</span>${D.X[c] ? "" : '<span class="badge cat">Lab</span>'}
            ${S.mode === "sel" && !S.manualOn && E.ok(up) ? `<div class="small">in the model ${Math.round(up * 100)}% of replay months</div>` : ""}</span>
          <span style="display:flex;gap:10px;align-items:center"><input type="range" min="${-lim}" max="${lim}" step="0.05" value="${mw[j]}" data-c="${esc(c)}" ${S.manualOn ? "" : "disabled"} aria-label="Weight for ${esc(nameOf(c))}">
            <output id="o_${esc(c)}" class="n" style="min-width:3.4em">${S.manualOn ? sgn(mw[j], 2, "") : ""}</output></span>
          <span class="n">${sgn(fitW[j], 2, "")}</span></div>`;
      }).join("")}</div>`,
  draw() {
    $("#manualOn").onchange = (e) => { S.manualOn = e.target.checked; refresh(); };
    $("#resetW").onclick = () => { try { localStorage.removeItem(manualKey()); } catch (err) { /* ignore */ } refresh(); };
    $$("#drawerBody input[type=range]").forEach((r) => {
      r.oninput = () => {
        $(`#o_${CSS.escape(r.dataset.c)}`).textContent = sgn(+r.value, 2, "");
        const ids = pool(), w = manualWeights(), j = ids.indexOf(r.dataset.c); w[j] = +r.value;
        const z = R.fc.z, exp = ids.reduce((t, c, k) => t + (E.ok(z[k]) ? w[k] * z[k] : 0), R.fc.anchor + curFit().intercept);
        updateEst(exp);
      };
      r.onchange = () => { const saved = store.get(manualKey(), {}); saved[r.dataset.c] = +r.value; store.set(manualKey(), saved); refresh(); };
    });
  } };
};

// Layer 1: how the required return is built, with every ingredient's source.
DRAWER.anchor = () => {
  const A = R.fc.A, h = S.h, sym = esc(S.target), src = D.erp_source || {}, f = (v, d = 2) => fmt(v, d);
  const rfId = h === 3 ? "TB3MS" : h === 12 ? "GS1" : "TB3MS and GS1", ser = (id) => D.series.find((x) => x.id === id);
  const link = (u, t) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t));
  const annual = A.rf + A.betaAdj * A.erp, over = (D.call?.over ?? 2) * h / 12, under = (D.call?.under ?? -2) * h / 12;
  const past = st().fit?.past_avg;
  return { title: `The required return for ${sym}`, html: `
    <p>Before looking at the economy at all, what should ${sym} earn over ${hz()} just for the risk it carries? Finance's standard answer: <b>the safe rate, plus the stock market's extra reward scaled by how much ${sym} moves with the market</b>. That is the <b>required return</b> ${tip("required_return")}. The economic signals then only have to explain the difference.</p>
    <div class="scroll"><table><thead><tr><th>Ingredient</th><th class="n">Value</th><th>Where it comes from</th></tr></thead><tbody>
      <tr><td>Safe rate for ${hz()} ${tip("risk_free")}</td><td class="n">${f(A.rf)}% a year</td><td>U.S. Treasury yield, ${h === 6 ? "halfway between the 3-month bill (TB3MS) and the 1-year note (GS1)" : rfId === "GS1" ? "1-year note (GS1)" : "3-month bill (TB3MS)"}; Federal Reserve H.15 via ${link(ser(h === 12 ? "GS1" : "TB3MS")?.page_url, "FRED")}</td></tr>
      <tr><td>Beta, raw ${tip("beta")}</td><td class="n">${f(A.beta, 2)}</td><td>${A.src === "own" ? `How much ${sym}'s monthly returns moved with SPY's over the last 60 months (at least 36 needed). Prices: ${link(tgt().source_url, "Yahoo Finance")}` : `${sym} has under 3 years of prices, so this is the median beta of its group (${esc(tgt().group_name)})`}</td></tr>
      <tr><td>Beta, adjusted</td><td class="n">${f(A.betaAdj, 2)}</td><td>0.67 × raw + 0.33. Betas drift toward 1 over time (Blume, 1971), so extreme ones are pulled in a little.</td></tr>
      <tr><td>Market's risk premium ${tip("erp")}</td><td class="n">${f(A.erp)}% a year</td><td>${src.kind === "fallback" ? `<b class="neg">Stand-in value:</b> Damodaran's data couldn't be downloaded.` : `Aswath Damodaran (NYU Stern), implied equity risk premium: what the S&P 500's price implies investors expect above Treasuries. ${link(src.page_url, "Source")}${src.last_date ? `, latest month ${esc(src.last_date.slice(0, 7))}` : ""}.`}</td></tr>
    </tbody></table></div>
    <h3>The math, step by step</h3>
    <ol class="msteps">
      <li>Adjusted beta = 0.67 × ${f(A.beta, 3)} + 0.33 = <b>${f(A.betaAdj, 3)}</b></li>
      <li>Per year: ${f(A.rf)}% + ${f(A.betaAdj, 3)} × ${f(A.erp)}% = <b>${f(annual)}%</b></li>
      <li>Over ${hz()}: ${f(annual)}% × ${h}/12 = <b>${sgn(A.value, 2)}</b> (the required return)</li>
      <li>Best guess ${sgn(R.fc.exp, 2)} − required return ${sgn(A.value, 2)} = edge <b>${sgn(R.fc.edge, 2, " pts")}</b></li>
      <li>Call: Overweight if the edge is ${sgn(over, 2, "")} or more, Underweight if ${sgn(under, 2, "")} or less (2 points a year, scaled to ${hz()}), otherwise Market weight → <b class="${callCls(R.fc.call)}">${esc(R.fc.call)}</b></li>
    </ol>
    <p class="small">Every ingredient is taken as it was known at the time, also in the month-by-month replay: the beta only from past prices, the premium only once Damodaran published it (monthly from September 2008; before that his year-end figure, from the following January). Known simplification: his premium is measured over the 10-year Treasury bond, while the safe rate here is a short-term one, so the required return is a little low when long rates sit above short ones.${E.ok(past) ? ` For reference only: ${sym}'s own average ${S.h}-month return since ${esc(tgt().first_month)} was ${sgn(past)}. The forecast used to start from that number; it no longer does, because a single ticker's past average mostly reflects luck that already happened.` : ""}</p>` };
};

DRAWER.scorecard = () => {
  if (!R.bt.rows.length) return { title: "Scorecard", html: `<p>Not enough history for a replay.</p>` };
  const cols = [["Only inputs that passed", R.btSel], ["All inputs", R.btAll]].concat(R.btMine ? [["Your weights", R.btMine]] : []);
  const b0 = R.btSel.rows.length ? R.btSel : R.bt;
  const row = (l, f, hold, k) => `<tr><td>${esc(l)} ${k ? tip(k) : ""}</td>${cols.map(([, b]) => `<td class="n">${f(b)}</td>`).join("")}<td class="n">${hold}</td></tr>`;
  return { title: "Full scorecard", html: `
    <div class="scroll"><table><thead><tr><th></th>${cols.map(([n]) => `<th class="n">${esc(n)}</th>`).join("")}<th class="n">Just hold</th></tr></thead><tbody>
      ${row("Return per year", (b) => pct(b.strategy.cagr), pct(b0.buyHold.cagr), "cagr")}
      ${row("Bumpiness", (b) => pct(b.strategy.vol), pct(b0.buyHold.vol), "volatility")}
      ${row("Sharpe ratio", (b) => fmt(b.strategy.sharpe, 2), fmt(b0.buyHold.sharpe, 2), "sharpe")}
      ${row("Worst drop", (b) => pct(b.strategy.mdd), pct(b0.buyHold.mdd), "drawdown")}
      ${row("Called the direction", (b) => pct(b.hitRate, 0), "—", "hit_rate")}
      ${row("Time invested", (b) => pct(b.invested, 0), "100%")}
      ${row("Months tested", (b) => b.rows.length, b0.rows.length)}
    </tbody></table></div>
    <h3>Drops from the peak ${tip("drawdown_chart")}</h3><p>How far each approach fell from its last high. Shallower dips = a smoother ride.</p><div class="fig" id="ddFig"></div>
    <details class="det"><summary>Month-by-month decisions</summary><div class="scroll"><table><thead><tr><th>Month</th><th class="n">Predicted</th><th class="n">Actual (${S.h} mo)</th><th>Held</th><th class="n">Month</th></tr></thead><tbody>
      ${R.bt.rows.slice().reverse().map((r) => `<tr><td>${monthLabel(D.months[r.t])}</td><td class="n">${sgn(r.pred)}</td><td class="n">${sgn(r.actual)}</td><td>${r.pos ? esc(S.target) : "T-bills"}</td><td class="n ${cls(r.strat)}">${sgn(r.strat)}</td></tr>`).join("")}
    </tbody></table></div></details>`,
  draw() {
    const dd = (bt, key, name, color, dash) => {
      let peak = 1; const y = bt.rows.map((r) => { peak = Math.max(peak, r[key]); return (r[key] / peak - 1) * 100; });
      return { x: bt.rows.map((r) => D.months[r.t]), y, name, mode: "lines", line: { color, width: 2, dash }, hovertemplate: `%{x|%b %Y}: %{y:.1f}% below peak<extra>${esc(name)}</extra>` };
    };
    const tr = [dd(R.btSel, "gS", "Only inputs that passed", C.model), dd(R.btAll, "gS", "All inputs", C.all)];
    if (R.btMine) tr.push(dd(R.btMine, "gS", "Your weights", C.mine, "dash"));
    tr.push(dd(b0, "gB", `Just hold ${S.target}`, C.hold));
    plot("ddFig", tr, { showlegend: true, hovermode: "x unified", margin: { t: 34, r: 12, b: 32, l: 52 }, yaxis: { ticksuffix: "%" }, xaxis: { type: "date", showgrid: false } });
  } };
};

DRAWER.board = () => {
  const all = boardRows(), rows = boardSorted(boardFiltered(all));
  const th = (k, l, n = true) => `<th class="${n ? "n " : ""}sortable${S.boardSort === k ? " on" : ""}" data-bs="${k}">${l}${S.boardSort === k ? " ↓" : ""}</th>`;
  return { title: "Leaderboard: every ticker", html: `
    <p>Each row is a separate model: that ticker's own luck test, weights and honest replay, ${hz()} ahead, using ${S.mode === "sel" && !S.manualOn ? "only the inputs that passed for it" : "all inputs, shrunk"}${S.stressOn ? " and the stress-aware range" : ""}. Click a column to sort, a row to open that ticker.</p>
    <div class="row">${boardSeg()}</div>
    <div class="tscroll"><table class="board"><thead><tr><th>#</th>${th("sym", "Ticker", false)}${th("exp", "Best guess")}<th class="n">vs SPY</th><th class="n">Half the time</th>${th("prob", "Chance of a gain")}${th("econ", "Edge")}<th>Call</th><th>Biggest driver</th><th class="n">Inputs passed</th>${th("hit", "Replay: right calls")}<th class="n">Replay vs holding /yr</th>${th("r12", "Last 12 months")}</tr></thead>
    <tbody>${rows.map((r, i) => `<tr data-sym="${esc(r.s)}" class="${r.s === S.target ? "cur" : ""}"><td class="n">${i + 1}</td><td><b>${esc(r.s)}</b> <span class="small">${esc(r.n)}</span></td>
      <td class="n ${cls(r.m.exp)}">${sgn(r.m.exp)}</td><td class="n ${cls(r.vs)}">${sgn(r.vs, 1, "")}</td><td class="n">${sgn(r.lo50, 0, "")} to ${sgn(r.hi50, 0)}</td><td class="n">${pct(r.probUp, 0)}</td>
      <td class="n ${cls(r.econ)}">${sgn(r.econ, 1, "")}</td><td class="small ${callCls(r.call)}">${esc(r.call)}</td><td class="small">${r.m.top ? `${esc(nameOf(r.m.top[0]))} (${sgn(r.m.top[1], 1, "")})` : "—"}</td><td class="n">${r.m.used}</td>
      <td class="n">${pct(r.m.hit, 0)}</td><td class="n">${pct(r.m.cagr, 1)} vs ${pct(r.m.hold, 1)}</td><td class="n ${cls(r.r12)}">${sgn(r.r12, 0)}</td></tr>`).join("")}</tbody></table></div>
    <p class="small">"Edge" = best guess minus the ticker's required return (safe rate + its beta × the market's risk premium). Overweight at ${sgn((D.call?.over ?? 2) * S.h / 12, 1, "")} points or more, Underweight at ${sgn((D.call?.under ?? -2) * S.h / 12, 1, "")} or less. "Last 12 months" is what actually happened, not a forecast. Replay numbers come from the honest month-by-month test (Appendix: Would it have worked?).</p>`,
    draw() {
      $$("#drawerBody th.sortable").forEach((h) => (h.onclick = () => { S.boardSort = h.dataset.bs; redrawDrawer(); }));
      $$("#drawerBody tr[data-sym]").forEach((tr) => (tr.onclick = () => { closeDrawer(); selectTarget(tr.dataset.sym).then(() => goTo("forecast")); }));
    } };
};
DRAWER.matrix = () => {
  const rows = boardFiltered(boardRows()).sort((a, b) => a.g.localeCompare(b.g) || a.s.localeCompare(b.s));
  const ids = BOARD?.inputs || D.inputs;
  const passCount = ids.map((c) => rows.filter((r) => r.corr[c]?.[1]).length);
  const often = ids.map((c, j) => [c, passCount[j]]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { title: "Which inputs matter for which ticker", html: `
    <p>Every ticker is tested against every input on its own, ${hz()} ahead. Color is the correlation (cyan: higher readings came before better returns; gold: before worse). A dot means it <b>passed the luck test for that ticker</b>, so that ticker's model uses it. That's why each ticker ends up with different inputs and different weights.</p>
    <p class="small">Passed most often: ${often.map(([c, n]) => `${esc(nameOf(c))} (${n} of ${rows.length})`).join(", ")}. With ${ids.length} inputs, about ${fmt(ids.length * 0.05, 1)} per ticker would pass by luck alone.</p>
    <div class="row">${boardSeg()}</div>
    <div class="fig" id="matrixFig" style="height:${150 + 15 * rows.length}px"></div>`,
    draw() {
      const z = rows.map((r) => ids.map((c) => r.corr[c]?.[0] ?? null)), xs = ids.map(nameOf), ys = rows.map((r) => r.s);
      const px = [], py = [];
      rows.forEach((r) => ids.forEach((c, j) => { if (r.corr[c]?.[1]) { px.push(xs[j]); py.push(r.s); } }));
      plot("matrixFig", [
        { type: "heatmap", z, x: xs, y: ys, zmin: -0.4, zmax: 0.4, xgap: 1, ygap: 1, colorscale: [[0, "#C98C18"], [0.5, "#101828"], [1, "#0FA8C4"]],
          colorbar: { thickness: 10, len: 120, lenmode: "pixels", y: 1, yanchor: "top", tickfont: { color: C.ink2, size: 11 }, title: { text: "corr.", font: { color: C.ink2, size: 11 } } },
          hovertemplate: "<b>%{y}</b> × %{x}<br>correlation %{z:+.2f}<extra></extra>" },
        { type: "scatter", mode: "markers", x: px, y: py, marker: { size: 5, color: "#fff" }, hovertemplate: "<b>%{y}</b> × %{x}<br>passed the luck test<extra></extra>" }],
      { margin: { t: 150, r: 10, b: 10, l: 8 }, xaxis: { tickangle: -60, tickfont: { size: 10, color: C.ink2 }, side: "top", showgrid: false },
        yaxis: { autorange: "reversed", tickfont: { size: 10, color: C.ink2 }, showgrid: false, dtick: 1 } });
    } };
};

// ---------- methodology: the whole calculation, in detail, ready to copy ----------
// the strategy section of the write-up (numbers for the hold period chosen on the Strategy page)
function stratMarkdown() {
  const s = stratNow(); if (!s) return [`## 9b. The strategy`, ``, `- Not built yet (scripts/strategy.js runs in the daily update).`, ``];
  const p = (v) => (E.ok(v) ? (v * 100).toFixed(1) + "%" : "n/a");
  return [`## 9b. The strategy (long-only bucket, held ${holdLabel(S.hold)})`, ``,
    `- **Forecasts:** every ticker gets its own walk-forward forecast of its next-${S.hold}-month return each month (sections 4–6), from two models: the economy only, and the economy plus **price vs its 5-year average** (PXREL = 100 × (log price − average log price of the past 60 months), from the full Yahoo history).`,
    `- **Bucket:** each month a new tranche buys the top N tickers by forecast (N = ${STRAT.sizes.join(", ")}), equal weight, and holds it ${S.hold} months. ${S.hold} tranches overlap, so the money is always fully invested. Long only: no shorting, no borrowing, no cash timing.`,
    `- **Self-tuning:** at the start of each month it computes each of the ${s.keys.length} settings' average monthly return over the previous ${STRAT.lookback} months (already realized; the first ${STRAT.warm} months use the default, ${verLabel(STRAT.default)}), and holds the best one that month. This choice uses only past results, so its record is an honest out-of-sample test of "learning from its own track record".`,
    `- **Universe shown:** ${S.univ === "all" ? "all tickers (today's list, so hindsight flatters past winners)" : "funds and indexes only (fairer: they rarely disappear)"}, ${univN()} tickers.`,
    `- **Record (${monthLabel(s.first)}–${monthLabel(s.last)}, ${s.months} months, about ${s.independent} independent ${S.hold}-month periods):** strategy ${p(s.tuned.cagr)}/yr (worst drop ${p(s.tuned.mdd)}); past winners only (same bucket ranked by each ticker's own past average return, no economic data) ${p(s.base.cagr)}/yr; SPY ${p(s.spy.cagr)}/yr (${p(s.spy.mdd)}); all ${univN()} equally ${p(s.ew.cagr)}/yr. Beat SPY in ${p(s.tuned.beat)} of all ${S.hold}-month stretches. The economic signals add ${((s.tuned.cagr - s.base.cagr) * 100).toFixed(1)} points a year over past winners.`,
    `- **Today's bucket (${verLabel(s.next)}):** ${(s.today[s.next] || []).map(([sym, v]) => `${sym} ${v > 0 ? "+" : ""}${v}%`).join(", ")}.`,
    `- **Caveats:** the ticker list is today's (survivorship bias flatters every line, including the equal-weight benchmark); no trading costs or taxes; long holds have few independent periods (data starts in 2000, so 10- and 15-year holds cannot be tested honestly).`, ``];
}
function methodMarkdown() {
  const t = tgt(), fit = curFit(), fc = R.fc, bt = R.bt, sr = R.stress, ids = pool(), w = activeWeights();
  const used = ids.map((c, j) => ({ c, z: fc.z[j], w: w[j], v: fc.contrib[j], p: pOf(c) })).filter((i) => Math.abs(i.w) > 1e-9);
  const L = [], f2 = (v, d = 2) => (E.ok(v) ? v.toFixed(d) : "n/a");
  const sel = S.mode === "sel" && !S.manualOn, mode = S.manualOn ? "your own weights" : sel ? "only inputs that passed the luck test" : "all inputs, shrunk";
  L.push(`# How prophet-maxxing calculates its forecasts`, ``,
    `Generated ${etTime(new Date().toISOString())} for **${t.symbol}** (${t.label}), **${S.h}-month** horizon, model: ${mode}, range: ${fc.useStress ? "stress-aware" : "fixed"}. Data last refreshed ${etTime(D.built_at_iso || D.built_at_utc)}.`, ``,
    `## Summary`, ``,
    `For each ticker and horizon, we ask: given what the economy looks like today, what return should we expect over the next h months, and how far off could that guess be? We (1) collect ${D.inputs.length} public economic series, using each only after its publication date; (2) convert each to a z-score (how unusual it is); (3) test each input's historical link with the ticker's future returns using a test that corrects for overlapping periods ("the luck test"); (4) fit weights with ridge regression, which deliberately shrinks them toward zero; (5) forecast = required return (safe Treasury rate + the ticker's beta × the market's risk premium) + sum of weight × today's z-score; edge = forecast − required return; (6) replay history month by month, refitting with only data available at the time, to measure honest out-of-sample errors; (7) build the range from those honest errors, scaled by how volatile the ticker is right now. Every ticker gets its own luck test, weights, replay and range.`, ``,
    `## 1. What is predicted`, ``,
    `- The target is the forward return \`y(t) = P(t+h) / P(t) − 1\`, in percent, where P is the month-end closing price adjusted for dividends and splits (Yahoo Finance, daily, collapsed to the last trading day of each month). The current unfinished month is dropped.`,
    `- Horizons: ${D.horizons.join(", ")} months. Analysis starts ${D.analysis_start}.`, ``,
    `## 2. Inputs and how each is prepared`, ``,
    `- ${D.inputs.length} series from FRED (Federal Reserve Bank of St. Louis, which republishes data from the BLS, BEA, Census, the Fed and others), the San Francisco Fed (news sentiment) and NOAA (weather). Downloaded fresh every weekday at about 8 AM Eastern.`,
    `- Daily and weekly series are averaged within each calendar month; a quarterly number is used for the three months after it comes out.`,
    `- Transforms: "level" (as published), "yoy" (percent change vs the same month a year earlier), "anomaly" for weather (difference from the 1901–2000 average for that calendar month).`,
    `- **Publication delay:** each series is shifted forward by the number of months before it is actually public (for example GDP 3, payrolls 1, market rates 0). So at month t the model only sees numbers a real person could have seen at t. This prevents look-ahead bias.`,
    `- Themes and inputs (id · transform · delay):`);
  themes().forEach(([g, , list]) => {
    const l = list.filter((c) => D.X[c]); if (!l.length) return;
    L.push(`  - **${g}:** ` + l.map((c) => { const m = meta(c); return `${m?.name || c} (${c} · ${m?.transform || "?"} · ${m?.pub_lag_months ?? "?"} mo)`; }).join("; "));
  });
  L.push(``, `## 3. Putting inputs on one scale (z-scores)`, ``,
    `- \`z = (x − mean) / standard deviation\`. z = 0 is normal, ±1 is a typical-sized deviation, beyond ±2 happens about 1 month in 20.`,
    `- In the replay (section 6), each month's z-score uses only the mean and standard deviation of data up to that month (an expanding window, at least 36 months), so the scale itself never peeks at the future.`,
    `- For today's fitted weights and forecast, z-scores use the full history. If a series' latest value isn't out yet, its last value is carried forward for up to 2 months.`, ``,
    `## 4. The luck test (statistical significance), per ticker`, ``,
    `- For each input separately, regress the ticker's forward return minus its required return on the input's z-score: \`y − A = a + b·z\`.`,
    `- Forward returns over h months overlap (consecutive 3-month windows share 2 months), which makes ordinary t-tests far too confident. So the t-statistic of b uses **Newey–West (HAC) standard errors** with a Bartlett kernel and h lags.`,
    `- An input **passes** if |t| > ${f2(D.select_t, 3)}, i.e. p < ${D.select_p} two-sided. Inputs that fail get weight zero (in the default mode).`,
    `- This is done **separately for every ticker and horizon**, so each ticker ends up with its own set of inputs. ${t.symbol} at ${S.h} months: ${(st().selected || []).length} of ${D.inputs.length} pass${(st().selected || []).length ? ` (${st().selected.map(nameOf).join(", ")})` : ""}.`,
    `- Caveat: with ${D.inputs.length} inputs, about ${f2(D.inputs.length * D.select_p, 1)} would pass by pure chance even if none mattered. A pass is a hint, not proof.`, ``,
    `## 5. Weights (ridge regression) and today's forecast`, ``,
    `- **Required return (anchor):** \`A = (rf_h + β_adj × ERP) × h/12\`. rf_h = Treasury yield for the horizon (3 months: TB3MS; 12 months: GS1; 6 months: halfway-interpolated), as of that month. β = 60-month beta of monthly returns vs SPY using only past months (needs 36; otherwise the median of its group), β_adj = 0.67β + 0.33 (Blume). ERP = Damodaran's implied equity risk premium (monthly from Sep 2008, his year-end figure before that, each used only once published). Note: his ERP is measured over the 10-year bond, while rf_h is a bill rate.`,
    `- Among the inputs used, fit \`y − A = Σ βj·(zj − mean zj)\` by **ridge regression** (no free intercept, so with every input at its usual level the forecast is the required return): minimize \`Σ (y − A − Σ βj zj − c)² + α·n·Σ βj²\`, with α = ${D.ridge_alpha} and n = number of months. Closed form: \`β = (Zcᵀ Zc + α n I)⁻¹ Zcᵀ yc\` (centered data), \`c = −mean(z)·β\`. The ticker's own past average return is no longer used.`,
    `- α = ${D.ridge_alpha} is strong shrinkage: unless the evidence is strong, weights stay near zero and the forecast stays near the ticker's required return. It was chosen by testing α on replays before 2015 and confirmed on 2015 onward: it shrank out-of-sample errors (narrower honest ranges) and slightly improved the replay's returns and hit rate.`,
    `- A weight is "percentage points of return per one standard deviation of the input". Forecast: \`best guess = A + c + Σ βj × zj(today)\`; **edge** = best guess − A; call: Overweight if edge ≥ ${f2((D.call?.over ?? 2) * S.h / 12)}, Underweight if ≤ ${f2((D.call?.under ?? -2) * S.h / 12)} (±2 points a year, scaled to h).`,
    `- "All inputs, shrunk" mode skips the luck test and lets ridge shrink every input instead.`,
    ``, `**${t.symbol}, ${S.h} months, right now:** required return A = (${f2(fc.A.rf)} + ${f2(fc.A.betaAdj, 3)} × ${f2(fc.A.erp)}) × ${S.h}/12 = ${f2(fc.anchor)}% (raw beta ${f2(fc.A.beta, 3)}, ${fc.A.src === "own" ? "own history" : "group median"}); fit on ${fit.months || "n/a"} months, R² vs the required return = ${f2(fit.r_squared, 3)}${E.ok(st().fit?.past_avg) ? `; past average return ${f2(st().fit.past_avg)}% (reference only)` : ""}.`);
  used.sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).forEach((i) => L.push(`- ${nameOf(i.c)}: z = ${f2(i.z)}, weight = ${f2(i.w, 3)} → ${i.v >= 0 ? "+" : ""}${f2(i.v)} points${E.ok(i.p) ? ` (p = ${f2(i.p, 3)})` : ""}`));
  L.push(`- **Best guess = ${f2(fc.anchor)} + (${f2(fc.exp - fc.anchor)}) = ${f2(fc.exp)}%. Edge ${f2(fc.edge)} points: ${fc.call}.**`, ``,
    `## 6. The honest replay (walk-forward backtest)`, ``,
    `- Go to each past month t in turn. Use only months s whose outcome was already known at t (\`s + h ≤ t\`), and require at least 60 of them.`,
    `- On that training data only: recompute z-scores (expanding window), redo the luck test, refit the ridge weights. Then forecast month t and record the miss \`e(t) = actual − forecast\`.`,
    `- Trading rule used to judge usefulness: if the forecast beats the T-bill rate over the horizon (3-month Treasury bill, FRED TB3MS), hold the ticker for the next month; otherwise hold T-bills. Rebalanced monthly, no costs or taxes.`,
    `- Reported: annualized growth (CAGR), direction hit rate (forecast and outcome on the same side of the T-bill hurdle), worst peak-to-trough drop.`,
    `- **${t.symbol}:** ${bt.rows.length} replayed forecasts since ${bt.rows.length ? monthLabel(D.months[bt.rows[0].t]) : "n/a"}; following the model ${pct(bt.strategy?.cagr)} a year vs holding ${pct(R.btSel.buyHold?.cagr)}; right direction ${pct(bt.hitRate, 0)} of the time; worst drop ${pct(bt.strategy?.mdd, 0)}; typical (RMS) miss ${f2(fc.fixedSd, 1)} points.`,
    `- The browser recomputes all of this live and is checked against the Python pipeline on every update (all tickers, horizons and modes; maximum difference below 0.000001).`, ``,
    `## 7. The range`, ``,
    `- **Fixed range:** the RMS of all known misses, \`sd = sqrt(mean(e²))\`.`,
    `- **Stress-aware range (default):** misses are bigger when prices have been jumpy. "Bumpiness" g = annualized volatility of daily log returns, exponentially weighted (weight 0.06 per day, half-life ≈ 11 trading days), read at month end. On the known misses, fit by least squares \`log(e² + 0.000001) = a + b·log(g)\` with b limited to [0, 2.4], then rescale so the average matches: \`c = mean(e² / exp(a + b·log g))\`. Then \`sd(g) = sqrt(c · exp(a) · g^b)\`. Refit every month using only misses known then (at least 36).`,
    `- **Few independent misses:** h-month misses overlap, so n misses hold only about n/h independent ones. Quantiles use a Student-t distribution with ν = max(n/h − 1, 3) degrees of freedom instead of the normal (Cornish–Fisher approximation). This matters mostly at 12 months.`,
    `- **Shape:** prices can't fall below −100%, so ranges are log-normal: \`m = 1 + best/100\`, \`s² = ln(1 + (sd/100)² / m²)\`, \`μ = ln m − s²/2\`; a range with quantile z is \`(e^(μ − z·s) − 1)·100\` to \`(e^(μ + z·s) − 1)·100\`. "Half the time" uses the 25th–75th percentiles, "8 in 10" the 10th–90th. Chance of a gain = \`Φ(μ/s)\`.`,
    `- **${t.symbol} now:** bumpiness ${f2(sr.gaugeNow, 1)}% a year (typical ${f2(R.gMed, 1)}%), sd ${f2(fc.sd, 1)} points (fixed would be ${f2(fc.fixedSd, 1)}), t-adjusted 80% multiplier ${f2(fc.z80, 3)} (normal: 1.282). Half the time ${f2(fc.lo50, 1)}% to ${f2(fc.hi50, 1)}%; 8 in 10 ${f2(fc.lo80, 1)}% to ${f2(fc.hi80, 1)}%; chance of a gain ${pct(fc.probUp, 0)}.`,
    `- **Is it honest?** In ${t.symbol}'s replay the stress-aware 80% range contained ${pct(sr.stress?.coverage, 0)} of outcomes (fixed: ${pct(sr.fixed?.coverage, 0)}). Across all ${D.targets.length} tickers and 4 horizons: about 81% (79–83% at each horizon) and 52% for the middle-half range; about 8% narrower than the fixed range. The update fails automatically if this drifts.`, ``,
    `## 8. Leaderboard`, ``,
    `- The full procedure above is run separately for every ticker (its own luck test, weights, replay and range), with the page's own calculation code, and ranked by edge (best guess − required return).`,
    `- Most of a best guess is the ticker's required return; the economic push is usually a few points, and ranges overlap heavily. A ranking is a statistical tilt, not a prediction of which ticker will win.`, ``,
    `## 9. Variable Lab`, ``,
    `- Each extra candidate (series that start after 2000, and the ticker's own 12-month trend, volatility and price vs its 5-year average) is added to the inputs on its own and put through the same replay; we compare the honest 80% range width, replay return and hit rate on the same months. Switching candidates on refits the model in the browser.`, ``,
    ...stratMarkdown(),
    `## 10. What was tried to tighten the range (December 2026)`, ``,
    `- 35 candidate variables were each tested across all tickers and horizons, choosing on months before 2015 and checking on 2015 onward. None helped meaningfully alone (best ≈ 1% narrower; most widened the range).`,
    `- Stronger shrinkage (α 0.1 → 20) plus every candidate with history back to 2000 (a rule, not a pick of winners) gave about 2.5% narrower ranges at 3 months, 4–5% at 6, 1.5–3% at 12, vs the earlier 11-input model, with slightly better replay results.`,
    `- Reading recent daily volatility (section 7) gives about 8% narrower ranges than a fixed range. Mixing in the VIX, empirical quantiles, or 12-month volatility did not help.`,
    `- News sentiment (SF Fed: daily tone of economics articles in 24 major newspapers, from counts of positive and negative words) is included; so far it neither helps nor hurts.`, ``,
    `## 11. Limitations`, ``,
    `- Over a few months returns are mostly driven by unpredictable news; economic data typically explains a few percent of the variation (R²).`,
    `- Relationships change over time, and some passes are luck. FRED serves the latest revised data, not what was first published, so the replay is slightly optimistic for revised series (GDP, payrolls).`,
    `- No trading costs, taxes or slippage. Yahoo Finance data is free and unofficial.`,
    `- Statistical estimates from historical patterns, not investment advice.`, ``,
    `## 12. Reproduce it`, ``,
    `- Code and data pipeline: ${repoUrl() || "the project's GitHub repository"}. Python (\`build.py\`, \`quant/\`) downloads and fits; \`site/engine.js\` reruns every calculation in the browser; \`tests/check_engine.js\` checks they match; \`scripts/board.js\` builds the leaderboard.`);
  return L.join("\n");
}
// tiny Markdown -> HTML for the panel (headings, bullets, bold, code)
function mdToHtml(md) {
  const inl = (x) => esc(x).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
  let html = "", list = 0;
  for (const raw of md.split("\n")) {
    const m = raw.match(/^(\s*)- (.*)$/), depth = m ? (m[1].length >= 2 ? 2 : 1) : 0;
    while (list > depth) { html += "</ul>"; list--; }
    while (list < depth) { html += "<ul>"; list++; }
    if (m) html += `<li>${inl(m[2])}</li>`;
    else if (raw.startsWith("## ")) html += `<h3>${inl(raw.slice(3))}</h3>`;
    else if (raw.startsWith("# ")) html += `<h2>${inl(raw.slice(2))}</h2>`;
    else if (raw.trim()) html += `<p>${inl(raw)}</p>`;
  }
  while (list-- > 0) html += "</ul>";
  return html;
}
DRAWER.method = () => {
  const md = methodMarkdown();
  return { title: "How it's calculated", html: `
    <div class="row methodbar"><button type="button" class="more" id="copyMethod">Copy all (Markdown)</button><button type="button" class="more" id="dlMethod">Download .md</button><span id="copied" class="small"></span></div>
    <p class="small">The full method, filled in with ${esc(S.target)}'s current numbers. Pastes cleanly into docs, email, Slack or Notion.</p>
    <div class="method">${mdToHtml(md)}</div>`,
    draw() {
      const say = (t) => { $("#copied").textContent = t; setTimeout(() => { const c = $("#copied"); if (c) c.textContent = ""; }, 2500); };
      $("#copyMethod").onclick = () => {
        // the classic copy works synchronously inside the click; the Clipboard API is the fallback
        const ta = document.createElement("textarea");
        ta.value = md; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-9999px;top:0";
        document.body.appendChild(ta); ta.select();
        let ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
        ta.remove();
        if (ok) { say("Copied. Paste it anywhere."); return; }
        if (navigator.clipboard?.writeText) {
          Promise.race([navigator.clipboard.writeText(md).then(() => true), new Promise((r) => setTimeout(() => r(false), 1500))])
            .then((done) => say(done ? "Copied. Paste it anywhere." : "Couldn't copy here: use Download .md instead.")).catch(() => say("Couldn't copy here: use Download .md instead."));
        } else say("Couldn't copy here: use Download .md instead.");
      };
      $("#dlMethod").onclick = () => {
        const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
        a.download = `prophet-maxxing-method-${S.target}-${S.h}m.md`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
    } };
};

DRAWER.lab = () => {
  const rows = labRows(), on = new Set(activeAdded());
  let combo = "";
  if (on.size && R.btBase) {
    const cmp = E.compare(R.btBase, S.mode === "sel" ? R.btSel : R.btAll, S.h);
    combo = `<table><thead><tr><th></th><th class="n">Standard inputs</th><th class="n">With your Lab variables</th></tr></thead><tbody>
      <tr><td>Honest 80% range width</td><td class="n">${fmt(cmp.a.width, 1)} pts</td><td class="n delta ${dCls(cmp.b.width - cmp.a.width, true)}">${fmt(cmp.b.width, 1)} pts</td></tr>
      <tr><td>Return per year in the replay</td><td class="n">${pct(cmp.a.cagr)}</td><td class="n delta ${dCls((cmp.b.cagr - cmp.a.cagr) * 100)}">${pct(cmp.b.cagr)}</td></tr>
      <tr><td>Called the direction</td><td class="n">${pct(cmp.a.hit, 0)}</td><td class="n">${pct(cmp.b.hit, 0)}</td></tr></tbody></table>
      <p class="small">Compared on the same ${cmp.a.months} months.</p>`;
  }
  return { title: "Variable Lab", html: `
    <p>Each candidate was added to the standard inputs <b>on its own</b> and put through the honest replay for ${esc(S.target)}, ${hz()} ahead. <b>Range width</b> is the change in the honest 80% range (negative = tighter = better). <b>Return/yr</b> and <b>Calls right</b> show what it did to the replay.</p>
    <p class="small">Flip a switch to add a variable to the model. The whole page recalculates with it. Trying many and keeping the best-looking one flatters results, so prefer variables that help across several horizons.</p>
    ${on.size ? `<h3>Your Lab variables</h3><div class="chips">${[...on].map((id) => `<span class="chip">${esc(nameOf(id))}</span>`).join("")}</div>${combo}
      <button class="btn-plain" id="labReset">Remove all Lab variables</button>
      <p class="small">Saved in this browser only. To make one a permanent input for everyone, add its ID (for example <code>${esc([...on][0])}</code>) to <code>"promoted"</code> in config.json.</p>` : ""}
    <h3>Candidates</h3>
    <div class="list"><div class="li lab-li lh"><span>Candidate</span><span class="n m">Range width</span><span class="n m">Return/yr</span><span class="n m">Calls right</span><span class="n">Add</span></div>
      ${rows.map((r) => `<div class="li lab-li">
        <span><span class="badge cat">${esc(r.c.category)}</span> <span class="nm">${esc(r.c.name)}</span>${r.v.p < D.select_p ? '<span class="badge in">Passes luck test</span>' : ""}
          <div class="small">${esc(r.c.plain)} Correlation ${fmt(r.v.r, 2)}, p ${fmt(r.v.p, 3)}, ${r.v.m} months.</div></span>
        <span class="n m delta ${dCls(r.dw, true)}">${sgn(r.dw, 2, " pts")}</span>
        <span class="n m delta ${dCls(r.dc)}">${sgn(r.dc, 2, " pts")}</span>
        <span class="n m delta ${dCls(r.dh)}">${sgn(r.dh, 1, " pts")}</span>
        <span class="n"><label class="switch"><input type="checkbox" data-add="${esc(r.c.id)}" ${on.has(r.c.id) ? "checked" : ""} aria-label="Add ${esc(r.c.name)} to the model"><span></span></label></span></div>`).join("")}
    </div>`,
  draw() {
    $("#labReset")?.addEventListener("click", () => { S.added = []; store.set("lab:added", S.added); refresh(); });
    $$("#drawerBody input[data-add]").forEach((cb) => cb.addEventListener("change", () => {
      const id = cb.dataset.add;
      S.added = cb.checked ? [...new Set([...S.added, id])] : S.added.filter((x) => x !== id);
      store.set("lab:added", S.added);
      S.manualOn = false;
      refresh();
    }));
  } };
};

// ---------- rendering ----------
function renderAll() {
  for (const p of CFG.pages) PAGE[p.id]();
  pendingDraw = new Set(Object.keys(draws).filter((k) => draws[k]));
  PR.layout();
  drawNear();
  idleDraw();
  if (drawerOpen) redrawDrawer();
}
function drawPage(id) {
  if (!pendingDraw.has(id)) return;
  pendingDraw.delete(id);
  try { draws[id]?.(); } catch (e) { console.error("chart", id, e); }
}
function drawNear() {
  const i = pageIndex(PR.get().active);
  for (const j of [i, i + 1, i - 1, i + 2]) if (CFG.pages[j]) drawPage(CFG.pages[j].id);
}
let idleH = 0;
function idleDraw() {
  const next = () => {
    const id = [...pendingDraw][0];
    if (!id) return;
    drawPage(id);
    idleH = (window.requestIdleCallback || setTimeout)(next, { timeout: 400 });
  };
  (window.cancelIdleCallback || clearTimeout)(idleH);
  idleH = (window.requestIdleCallback || setTimeout)(next, { timeout: 400 });
}
// ---------- today's estimate, always visible in the header ----------
let estLast = null, estTimer = 0;
function updateEst(preview = null) {
  const el = $("#est"); if (!el || !R) return;
  const fc = R.fc, exp = preview ?? fc.exp, key = `${S.target}|${S.h}`;
  const d = estLast && estLast.key === key ? exp - estLast.exp : 0;
  el.classList.toggle("preview", preview !== null);
  // headline = edge vs the required return (and the call), not the raw best guess
  const edge = exp - fc.anchor, call = E.callFor(edge, S.h, D.call?.over ?? 2, D.call?.under ?? -2);
  el.innerHTML = `<span class="el">Edge vs required · ${esc(call)}<br><b>${esc(S.target)}</b><span class="l2"> · next ${hz()}</span></span>
    <span class="ev ${cls(edge)}">${sgn(edge, 1, "")}<span class="u"> pts</span></span>
    <span class="ed ${cls(d)}">${Math.abs(d) >= 0.05 ? (d > 0 ? "▲ " : "▼ ") + Math.abs(d).toFixed(1) : ""}</span>`;
  el.setAttribute("aria-label", `${S.target}, next ${hz()}: edge ${sgn(edge, 1, " points")} vs its required return, ${call}; best guess ${sgn(exp)}. Open the full answer.`);
  if (Math.abs(d) >= 0.05) {
    el.classList.add("bump"); clearTimeout(estTimer);
    estTimer = setTimeout(() => el.classList.remove("bump"), 2600);
  }
  if (preview === null) estLast = { key, exp };
  updateInUse();
}

// ---------- "inputs in use": how many variables feed this ticker's forecast, and which ----------
function inUse() {
  const ids = pool(), w = activeWeights(), fc = R.fc;
  return ids.map((c, j) => ({ c, w: w[j], v: fc.contrib[j], z: fc.z[j], p: pOf(c) })).filter((i) => inModel(i.c));
}
function updateInUse() {
  const b = $("#inUse"); if (!b || !R) return;
  const n = inUse().length, N = pool().length;
  b.innerHTML = `<b>${n}</b><span class="iu-x"> of ${N}</span><span class="iu-l"> inputs</span><span class="iu-x"> in use</span> <span class="car">▾</span>`;
  b.setAttribute("aria-label", `${n} of ${N} inputs feed the ${S.target} forecast. Show which.`);
  if (!$("#inUsePop").hidden) renderInUse();
}
function renderInUse() {
  const items = inUse().sort((a, b) => Math.abs(b.v || 0) - Math.abs(a.v || 0)), N = pool().length;
  const why = S.manualOn ? "using your own weights" : S.mode === "sel" ? `passed the luck test for ${esc(S.target)}, ${hz()} ahead` : "all inputs, shrunk";
  $("#inUsePop").innerHTML = `<div class="iu-h"><b>${items.length} of ${N}</b> feed ${esc(S.target)}'s forecast <span>(${why})</span></div>
    ${items.length ? `<table><thead><tr><th>Input</th><th>Theme</th><th class="n">Today</th><th class="n">Weight</th><th class="n">Push</th></tr></thead><tbody>
      ${items.map((i) => `<tr title="${esc(meta(i.c)?.plain || "")}"><td>${esc(nameOf(i.c))}</td><td class="small">${esc(themeOf(i.c))}</td><td class="n">${sgn(i.z, 1, "")}</td><td class="n">${sgn(i.w, 2, "")}</td><td class="n ${cls(i.v)}">${sgn(i.v, 2, "")}</td></tr>`).join("")}</tbody></table>`
      : `<p class="small">None passed for ${esc(S.target)}, so the forecast is just its required return.</p>`}
    <p class="small">"Today" is how unusual the input is (z-score); push = weight × today, in points. ${N - items.length} other inputs aren't used for this ticker.</p>
    <div class="row"><button type="button" class="more" data-drawer="weights">Weights</button><button type="button" class="more" data-drawer="matrix">Compare tickers</button></div>`;
}
// Last code change + a short change log (site/changes.json, written from git history at build time).
let CH = null;
const ago = (d) => {
  const m = Math.round((Date.now() - new Date(d)) / 60000);
  if (m < 1) return "just now"; if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} hr ago`;
  const dd = Math.round(h / 24); return dd < 30 ? `${dd} day${dd > 1 ? "s" : ""} ago` : etTime(d).replace(/,? \d+:\d+ [AP]M ET$/, "");
};
// "New" = changed since this browser last opened the log (first visit: the past 3 days).
const SEEN_KEY = "pm.changesSeen";
let seenAt = +localStorage.getItem(SEEN_KEY) || Date.now() - 3 * 864e5;
const isNew = (c) => new Date(c.date) > seenAt;
async function loadChanges() {
  try { CH = await fetch("changes.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)); } catch { CH = null; }
  const b = $("#upd"); if (!CH?.commits?.length) return;
  const c = CH.commits[0], unseen = CH.commits.filter(isNew).length;
  b.innerHTML = `<span class="dot${unseen ? "" : " old"}"></span><span class="ul">Updated </span><b>${esc(ago(c.date))}</b> <span class="car">▾</span>`;
  b.title = `Code last changed ${etTime(c.date)} by ${c.author}.${unseen ? ` ${unseen} new since you last looked.` : ""} Click for the change log.`;
  b.hidden = false;
}
function renderChanges() {
  const cs = CH.commits, repo = CH.repo, url = (h) => repo ? `https://github.com/${repo}/commit/${h}` : null;
  const short = (t, n = 130) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, "") + "…" : t);
  $("#updPop").innerHTML = `<div class="uh">Last change <b>${esc(etTime(cs[0].date))}</b></div>
    <div class="us">by ${esc(cs[0].author)} · ${cs.filter(isNew).length ? `<b>${cs.filter(isNew).length} new</b> since you last looked · ` : ""}newest first</div>
    <ol>${cs.map((c) => {
      const u = url(c.hash), id = c.hash.slice(0, 7);
      return `<li class="${isNew(c) ? "new" : ""}"><div class="cm"><span class="who">${esc(c.author)}</span><span>${esc(etTime(c.date))}</span>${u ? `<a href="${u}" target="_blank" rel="noopener">${id}</a>` : `<span>${id}</span>`}</div>
        <div class="cs">${esc(c.subject)}</div>${c.detail ? `<div class="cd">${esc(short(c.detail))}</div>` : ""}</li>`;
    }).join("")}</ol>
    ${repo ? `<div class="foot"><a href="https://github.com/${repo}/commits/main" target="_blank" rel="noopener">Full history on GitHub ↗</a></div>` : ""}`;
}
function toggleChanges(open) {
  const pop = $("#updPop"); if (!CH) return;
  const on = open ?? pop.hidden;
  if (on) { renderChanges(); toggleInUse(false); }
  else if (!pop.hidden) { // closing: everything shown now counts as seen
    seenAt = Math.max(Date.now(), ...CH.commits.map((c) => +new Date(c.date)));
    try { localStorage.setItem(SEEN_KEY, String(seenAt)); } catch {}
    $("#upd .dot")?.classList.add("old");
  }
  pop.hidden = !on; $("#upd").setAttribute("aria-expanded", String(on));
}
function toggleInUse(open) {
  const pop = $("#inUsePop"), on = open ?? pop.hidden;
  if (on) { renderInUse(); toggleChanges(false); }
  pop.hidden = !on; $("#inUse").setAttribute("aria-expanded", String(on));
}

function refresh() {
  R = compute();
  renderAll();
  updateEst();
  document.title = `${S.target} · prophet-maxxing`;
  updateUrl();
  window.__sceneData = tgt().prices;
  dispatchEvent(new CustomEvent("scene:data", { detail: tgt().prices }));
}
let labPromise = null;
function loadLab() {
  labPromise = labPromise || fetch("lab.json", { cache: "no-store" }).then((r) => r.json()).then((j) => { LAB = j; }).catch(() => { LAB = { candidates: [], X: {} }; });
  return labPromise;
}

// shared controls on the pages (delegated, so re-rendering pages keeps them working)
document.addEventListener("click", (e) => {
  const d = e.target.closest("[data-drawer]");
  if (d) { toggleInUse(false); openDrawer(d.dataset.drawer); return; }
  const ub = e.target.closest?.(".univSeg button");
  if (ub) { S.univ = ub.dataset.univ; store.set("univ", S.univ); rerenderStrategy(); if (drawerOpen === "versions") redrawDrawer(); return; }
  const hb = e.target.closest?.(".holdSeg button");
  if (hb) { S.hold = +hb.dataset.hold; store.set("hold", S.hold); rerenderStrategy(); if (drawerOpen === "versions") redrawDrawer(); return; }
  const bk = e.target.closest?.(".bucket .bk");
  if (bk) { selectTarget(bk.dataset.sym).then(() => goTo("forecast")); return; }
  const bf = e.target.closest?.(".boardSeg button");
  if (bf) { S.boardFilter = bf.dataset.bf; PAGE.board(); PR.layout(); pendingDraw.add("board"); drawPage("board"); if (drawerOpen === "board" || drawerOpen === "matrix") redrawDrawer(); return; }
  const m = e.target.closest(".modeSeg button");
  if (m) { S.mode = m.dataset.mode; S.manualOn = false; store.set("mode", S.mode); refresh(); }
});
document.addEventListener("change", (e) => {
  if (e.target.classList?.contains("stressTg")) { S.stressOn = e.target.checked; store.set("stressOn", S.stressOn); refresh(); }
});
$("#drawerX").onclick = closeDrawer;
$("#drawerBack").onclick = closeDrawer;
addEventListener("keydown", (e) => { if (e.key === "Escape" && drawerOpen) closeDrawer(); });

// ---------- header: search, horizon, chapters ----------
function repoUrl() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/), repo = location.pathname.split("/").filter(Boolean)[0];
  return m && repo ? `https://github.com/${m[1]}/${repo}` : null;
}
let act = -1;
function renderResults() {
  const q = $("#q").value.trim(), box = $("#results"), ql = q.toLowerCase();
  const match = (t) => !ql || t.symbol.toLowerCase().startsWith(ql) || t.label.toLowerCase().includes(ql);
  const list = D.targets.filter(match).sort((a, b) => (ql ? (b.symbol.toLowerCase() === ql) - (a.symbol.toLowerCase() === ql) || (b.symbol.toLowerCase().startsWith(ql)) - (a.symbol.toLowerCase().startsWith(ql)) : 0));
  let html = "";
  if (list.length) {
    const groups = ql ? [["Matches", list]] : Object.values(D.groups).map((g) => [g, list.filter((t) => t.group_name === g)]).filter(([, l]) => l.length);
    let i = 0;
    for (const [g, l] of groups) html += `<div class="grp">${esc(g)}</div>` + l.map((t) => `<button role="option" data-sym="${esc(t.symbol)}" data-i="${i++}"><b>${esc(t.symbol)}</b><span class="nm">${esc(t.label)}</span>${t.symbol === S.target ? '<span class="cur">Showing</span>' : ""}</button>`).join("");
  }
  if (ql && !list.some((t) => t.symbol.toLowerCase() === ql) && /^[a-z0-9.\-^=]{1,12}$/i.test(q)) {
    const url = repoUrl();
    html += `<div class="addcard"><b>${esc(q.toUpperCase())} isn't tracked yet.</b> The site owner can add any Yahoo Finance ticker:
      <ol><li>Open ${url ? `<a href="${esc(url)}/actions/workflows/update.yml" target="_blank" rel="noopener">the update workflow on GitHub</a>` : "the repo's Actions tab, then “Update data and site”"}.</li>
      <li>Click <b>Run workflow</b>, type <b>${esc(q.toUpperCase())}</b> in “Tickers to add”, then click the green <b>Run workflow</b> button.</li>
      <li>Reload this page in about 10 minutes.</li></ol></div>`;
  }
  box.innerHTML = html || `<div class="addcard">Nothing matches “${esc(q)}”.</div>`;
  act = -1;
}
function openResults(open) { $("#results").hidden = !open; $("#q").setAttribute("aria-expanded", String(open)); if (open) renderResults(); }
async function choose(sym) { openResults(false); $("#q").value = ""; $("#q").blur(); await selectTarget(sym); }
async function selectTarget(sym) {
  if (!D.targets.some((t) => t.symbol === sym)) sym = "SPY";
  if (!T[sym]) T[sym] = await fetch(`t/${encodeURIComponent(sym)}.json`, { cache: "no-store" }).then((r) => r.json());
  S.target = sym; S.manualOn = false;
  refresh();
}
function updateUrl() {
  history.replaceState(null, "", `${location.pathname}?t=${encodeURIComponent(S.target)}&h=${S.h}#${PR.get().active}`);
}
function buildSelectors() {
  $("#selectors").innerHTML = CFG.chapters.map((c, i) => `<button data-ch="${c.id}" class="${i === 0 ? "on" : ""}"><span class="num">${String(i + 1).padStart(2, "0")}</span>${esc(c.label)}</button>`).join("");
  $("#selectors").onclick = (e) => { const b = e.target.closest("button"); if (b) goTo(CFG.pages.find((p) => p.chapter === b.dataset.ch).id); };
}
function goTo(id, instant = false) {
  const p = pageCfg(id) || CFG.pages.find((x) => x.chapter === id);
  if (!p) return;
  if (drawerOpen) closeDrawer();
  drawPage(p.id);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  scrollTo({ top: Math.max(0, PR.topOf(p.id)), behavior: instant || reduced ? "auto" : "smooth" });
}
let shownCh = null, shownPage = null;
function onProgress(p) {
  $("#charge").style.width = (p.global * 100).toFixed(2) + "%";
  if (p.active !== shownPage) {
    shownPage = p.active;
    $$(".page").forEach((el) => el.classList.toggle("live", el.id === p.active));
    if (D && T[S.target]) { drawNear(); updateUrl(); }
  }
  if (p.chapter !== shownCh) {
    shownCh = p.chapter;
    $$("#selectors button").forEach((b) => {
      const on = b.dataset.ch === shownCh;
      b.classList.toggle("on", on);
      // scroll only the selector strip (scrollIntoView would cancel the page's own smooth scroll)
      if (on) { const nav = b.parentElement; nav.scrollLeft = Math.max(0, b.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2); }
    });
  }
}

// ---------- Macro tab: the regime, Treasury yield decomposition, curves, stress, regime history ----------
// Data: site/macro.json (build_macro.py). Every number shown is recomputable from what's on the page.
let MAC = null, macPromise = null;
const MACRO_PAGES = ["mregime", "mdecomp", "mtp", "mcurve", "mstress", "mhistory"];
Object.assign(S, { mten: store.get("mten", "10Y"), mwin: store.get("mwin", 250), mstress: store.get("mstress", "VIXCLS"), mgroup: store.get("mgroup", "quadrant") });
const MC = { short: "#E8963A", tp: "#4DA3FF", own: "#8A93A3", beta: "#4DA3FF", straight: "#EAF0F8", pca: "#A98BFF" };
// regime colors: green-ish good for stocks, amber caution, red bad, blue/grey neutral
const RCOL = { Goldilocks: "#2FD08A", Reflation: "#E8B23A", Stagflation: "#F05A5A", Deflation: "#4DA3FF",
  "Risk-on": "#2FD08A", Neutral: "#7C879A", "Risk-off": "#F05A5A", Easing: "#2FD08A", Tightening: "#F05A5A",
  "Bull steepener": "#2FD08A", "Bear steepener": "#F05A5A", "Bull flattener": "#4DA3FF", "Bear flattener": "#E8963A", "No clear shape change": "#7C879A" };
const bp = (v, d = 1) => sgn(v, d, "bp");
function loadMacro() {
  macPromise = macPromise || fetch("macro.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { MAC = j || {}; }).catch(() => { MAC = {}; });
  return macPromise;
}
function rerenderMacro() {
  for (const id of MACRO_PAGES) { PAGE[id](); pendingDraw.add(id); }
  PR.layout();
  drawNear();
}
function macroPage(id, need) {
  if (!MAC) {
    page(id, `<p class="step">Macro</p><h2 class="title" id="h-${id}">Loading the macro data…</h2>`);
    draws[id] = null;
    loadMacro().then(rerenderMacro);
    return false;
  }
  if (!MAC[need]) {
    page(id, `<p class="step">Macro</p><h2 class="title" id="h-${id}">Not built yet</h2><p class="empty">Run <code>python build_macro.py</code> (the daily update runs it after build.py).${MAC.errors?.length ? ` Errors: ${esc(MAC.errors.join("; "))}` : ""}</p>`);
    draws[id] = null;
    return false;
  }
  return true;
}
const chip = (label) => `<span class="rchip" style="--c:${RCOL[label] || "#7C879A"}">${esc(label || "—")}</span>`;
const seg = (cls, items, on) => `<div class="seg small ${cls}" role="group">${items.map(([k, l]) => `<button data-v="${esc(k)}" class="${String(k) === String(on) ? "on" : ""}">${esc(l)}</button>`).join("")}</div>`;
const lastIdx = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] !== null && a[i] !== undefined) return i; return -1; };
// how many months in a row the latest label has held
function streak(labels) {
  const i = lastIdx(labels); if (i < 0) return { label: null, n: 0, since: null };
  let j = i; while (j > 0 && labels[j - 1] === labels[i]) j--;
  return { label: labels[i], n: i - j + 1, since: MAC.regime.months[j] };
}
// the four reads, in one place
function reads() {
  const r = MAC.regime, i = r.months.length - 1;
  return [
    { k: "quadrant", name: "Growth × inflation", labels: r.quadrant,
      detail: `Growth ${r.growth.dir[i] >= 0 ? "picking up" : "slowing"} (${sgn(r.growth.dir[i], 2, "")}), inflation ${r.inflation.dir[i] >= 0 ? "picking up" : "cooling"} (${sgn(r.inflation.dir[i], 2, "")}).`,
      note: r.quad_text[r.quadrant[i]] || "" },
    { k: "risk", name: "Risk appetite", labels: r.risk.label,
      detail: `Stress score ${sgn(r.risk.score[i], 2, "")} (risk-off above +${r.rules.risk_cut}, risk-on below −${r.rules.risk_cut}).`, note: "VIX, credit spreads, financial conditions" },
    { k: "curve", name: "Yield curve", labels: r.curve.label,
      detail: `2s10s ${bp(r.curve.slope_chg[i], 0)} over 3 months, average of 2Y and 10Y ${bp(r.curve.level_chg[i], 0)}.`, note: "bull = yields falling, bear = rising" },
    { k: "fed", name: "Fed and liquidity", labels: r.fed.label,
      detail: `Tightness score ${sgn(r.fed.score[i], 2, "")} (tightening above +${r.rules.fed_cut}, easing below −${r.rules.fed_cut}).`, note: "rate moves, expected moves, Fed balance sheet" },
  ];
}
const strip = (labels, n = 24) => `<div class="rstrip" aria-hidden="true">${labels.slice(-n).map((l, j, a) =>
  `<i style="--c:${RCOL[l] || "#2a3242"}" title="${esc(MAC.regime.months[MAC.regime.months.length - a.length + j])}: ${esc(l || "—")}"></i>`).join("")}</div>`;

PAGE.mregime = () => {
  if (!macroPage("mregime", "regime")) return;
  const r = MAC.regime, rd = reads(), q = streak(r.quadrant);
  page("mregime", `<p class="step">Macro · Today's regime</p>
    <h1 class="hero-t" id="h-mregime">${esc(q.label || "—")}<span class="hsub"> · ${esc(monthLabel(r.months.at(-1)))}</span></h1>
    <p class="lede">Four separate reads of the economy and markets, each built only from data that was public at the time. This is what will be fed to the price model, so every input is shown: open <b>Check the math</b> to verify it.</p>
    <div class="rcards">${rd.map((x) => { const s = streak(x.labels);
      return `<div class="rcard"><span class="l">${esc(x.name)}</span>${chip(s.label)}
        <p class="small">${x.detail}</p><p class="note">${esc(x.note)} · ${s.n > 1 ? `${s.n} months, since ${esc(monthLabel(s.since))}` : "new this month"}</p>${strip(x.labels)}</div>`; }).join("")}</div>
    <div class="row">${more("regime", "Check the math")} <span class="small">Last 24 months shown as colored blocks, oldest on the left. Built ${esc(etTime(MAC.built_at_utc))}.</span></div>`);
  draws.mregime = null;
};

DRAWER.regime = () => {
  const r = MAC.regime, i = r.months.length - 1;
  const tbl = (title, part, score, signs, extra = "") => `<h3>${title}</h3>
    <table><thead><tr><th>Input</th><th>Value now</th><th>z-score</th><th>Counts as</th></tr></thead><tbody>
    ${Object.keys(part.z).map((k) => { const c = part.z[k][i], sg = r.signs?.[k] ?? 1, z = E.ok(c) ? c * sg : c;
      return `<tr><td>${esc(r.names[k] || k)}${r.lags[k] ? ` <span class="small">(${plural(r.lags[k], "month")} delay)</span>` : ""}</td><td>${fmt(part.raw[k][i], 2)}</td><td>${fmt(z, 2)}${sg < 0 ? ` <span class="small">flipped</span>` : ""}</td><td class="${cls(c)}">${E.ok(c) ? sgn(c, 2, "") : "missing"}</td></tr>`; }).join("")}
    <tr><td><b>Average = score</b></td><td></td><td></td><td class="${cls(score[i])}"><b>${sgn(score[i], 2, "")}</b></td></tr></tbody></table>${extra}`;
  const g = r.growth, f = r.inflation;
  return { title: "How the regime is worked out", html: `
    <p>Every input is turned into a <b>z-score</b>: how many standard deviations it sits from its own average, using only months up to that point (no hindsight; at least ${r.rules.min_z_months} months of history; capped at ±${r.rules.z_cap}). Inputs where a higher number is bad news for that read are flipped. A score is the average of whatever inputs exist that month (at least two).</p>
    <p>Each input is the latest value <b>published</b> by the end of the month (monthly reports wait for their release; daily and weekly numbers are averaged over the month).</p>
    ${tbl("1 · Growth", g, g.score, null, `<p class="small">Direction = change in the 3-month average of the score over the last 3 months: <b>${sgn(g.dir[i], 3, "")}</b> → ${g.dir[i] >= 0 ? "picking up" : "slowing"}.</p>`)}
    ${tbl("2 · Inflation", f, f.score, null, `<p class="small">Direction (same method): <b>${sgn(f.dir[i], 3, "")}</b> → ${f.dir[i] >= 0 ? "picking up" : "cooling"}. Quadrant: growth up + inflation down = Goldilocks, both up = Reflation, growth down + inflation up = Stagflation, both down = Deflation. Now: <b>${esc(r.quadrant[i])}</b>.</p>`)}
    ${tbl("3 · Risk appetite", r.risk, r.risk.score, null, `<p class="small">Above +${r.rules.risk_cut} = Risk-off, below −${r.rules.risk_cut} = Risk-on, otherwise Neutral. Now: <b>${esc(r.risk.label[i])}</b>.</p>`)}
    <h3>4 · Yield curve</h3>
    <table><tbody><tr><td>2-year yield (month average)</td><td>${fmt(r.curve.y2[i], 2)}%</td></tr><tr><td>10-year yield (month average)</td><td>${fmt(r.curve.y10[i], 2)}%</td></tr>
    <tr><td>Change in 10Y minus 2Y over 3 months</td><td class="${cls(r.curve.slope_chg[i])}">${bp(r.curve.slope_chg[i])}</td></tr>
    <tr><td>Change in the average of 2Y and 10Y over 3 months</td><td class="${cls(r.curve.level_chg[i])}">${bp(r.curve.level_chg[i])}</td></tr></tbody></table>
    <p class="small">Slope change beyond ±${r.rules.curve_cut_bp}bp = steepener (up) or flattener (down); otherwise no clear shape change. Bull = average yield fell, Bear = it rose. Now: <b>${esc(r.curve.label[i])}</b>.</p>
    ${tbl("5 · Fed and liquidity", r.fed, r.fed.score, null, `<p class="small">Net liquidity = Fed balance sheet − reverse repo − Treasury's cash account, vs a year ago, flipped (shrinking liquidity counts as tighter). Above +${r.rules.fed_cut} = Tightening, below −${r.rules.fed_cut} = Easing. Now: <b>${esc(r.fed.label[i])}</b>.</p>`)}
    <p class="small">Code: <code>quant/macro.py</code> (regimes). Built ${esc(etTime(MAC.built_at_utc))}.</p>` };
};

// ---- yield decomposition (computed here from daily contributions, so any window adds up exactly)
function decompCalc(ten, W) {
  const d = MAC.decomp, t = d.tenors[ten], ref = t.ref, Y = d.yields[ten], R = d.yields[ref], n = Y.length;
  const cum = (a) => { const c = new Float64Array(n); let s = 0; for (let i = 0; i < n; i++) { s += a[i]; c[i] = s; } return c; };
  const cb = cum(t.beta), c1 = cum(t.short), c2 = cum(t.tp);
  const win = (c, i) => c[i] - c[i - W];
  const x = [], tot = [], sStr = [], tpStr = [], tpBeta = [], p1 = [], p2 = [], own = [];
  for (let i = W; i < n; i++) {
    const T = (Y[i] - Y[i - W]) * 100, sr = (R[i] - R[i - W]) * 100, a = win(c1, i), b = win(c2, i);
    const r2 = (v) => Math.round(v * 100) / 100;
    x.push(d.dates[i]); tot.push(r2(T)); sStr.push(r2(sr)); tpStr.push(r2(T - sr)); tpBeta.push(r2(T - win(cb, i))); p1.push(r2(a)); p2.push(r2(b)); own.push(r2(T - a - b));
  }
  return { x, tot, sStr, tpStr, tpBeta, p1, p2, own, ref, y: Y, dates: d.dates, beta: t.beta_now, b1: t.b_short_now, b2: t.b_tp_now, k: t.k_now };
}
const bp2 = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2) + "bp";
const tenSeg = () => seg("mtenSeg", Object.keys(MAC.decomp.tenors).map((k) => [k, k]), S.mten);
const winSeg = () => seg("mwinSeg", [[60, "60 days"], [125, "125 days"], [250, "250 days"]], S.mwin);
const legend = (items) => `<p class="mleg">${items.map(([c, t, v, dash]) => `<span><i style="--c:${c}" class="${dash || ""}"></i>${t} <b>${v}</b></span>`).join("")}</p>`;
// stacked area that handles positive and negative pieces (positives stack up, negatives stack down)
function stackTraces(x, parts) {
  const out = [];
  for (const sign of [1, -1]) for (const [name, ys, color] of parts)
    out.push({ x, y: ys.map((v) => (sign > 0 ? Math.max(v, 0) : Math.min(v, 0))), name, type: "scatter", mode: "lines", line: { width: 0, color },
      fillcolor: color + "D0", stackgroup: sign > 0 ? "pos" : "neg", hoverinfo: "skip", showlegend: false });
  return out;
}

PAGE.mdecomp = () => {
  if (!macroPage("mdecomp", "decomp")) return;
  const c = decompCalc(S.mten, S.mwin), k = c.x.length - 1;
  page("mdecomp", `<p class="step">Macro · What moved the ${esc(S.mten)} yield</p>
    <h2 class="title" id="h-mdecomp">${esc(S.mten)} Treasury: ${fmt(c.y.at(-1), 2)}%, ${bp(c.tot[k], 1)} in ${S.mwin} days</h2>
    <div class="row">${tenSeg()} ${winSeg()}</div>
    <div class="fig short" id="mYld"></div>
    ${legend([["#EAF0F8", `${S.mwin}-day change`, bp(c.tot[k])], [MC.short, "Short end piece", bp(c.p1[k])], [MC.tp, "Term premia piece", bp(c.p2[k])], [MC.own, "Tenor's own", bp(c.own[k])]])}
    <div class="fig" id="mDec"></div>
    <p class="small">Bars: two factors from daily moves, estimated on the ${MAC.decomp.factor_days} days before each day. The short end piece follows the ${esc(c.ref)} (the policy-rate outlook); the term premia piece follows the ${esc(MAC.decomp.long)}'s move beyond what the ${esc(c.ref)} explains (the long end on its own); the rest is the ${esc(S.mten)}'s own. Last data ${esc(c.x[k])}.</p>`);
  draws.mdecomp = () => {
    plot("mYld", [{ x: c.dates, y: c.y, mode: "lines", line: { color: "#EAF0F8", width: 1.4 }, hovertemplate: "%{x|%b %d, %Y}: %{y:.2f}%<extra></extra>" }],
      { yaxis: { ticksuffix: "%" }, margin: { t: 4, r: 12, b: 22, l: 52 } });
    plot("mDec", [...stackTraces(c.x, [["Short end", c.p1, MC.short], ["Term premia", c.p2, MC.tp], ["Own", c.own, MC.own]]),
      { x: c.x, y: c.tot, mode: "lines", line: { color: "#EAF0F8", width: 1.4 }, name: "Change",
        customdata: c.x.map((_, i) => [bp2(c.tot[i]), bp2(c.p1[i]), bp2(c.p2[i]), bp2(c.own[i])]),
        hovertemplate: "%{x|%b %d, %Y}<br>change %{customdata[0]}<br>short end %{customdata[1]} · term premia %{customdata[2]} · own %{customdata[3]}<extra></extra>" }],
      { yaxis: { ticksuffix: "bp", zeroline: true }, hovermode: "x", margin: { t: 4, r: 12, b: 28, l: 60 } });
  };
};

PAGE.mtp = () => {
  if (!macroPage("mtp", "decomp")) return;
  const c = decompCalc(S.mten, S.mwin), k = c.x.length - 1, D = MAC.decomp;
  page("mtp", `<p class="step">Macro · Term premia, three ways</p>
    <h2 class="title" id="h-mtp">Where the methods agree, and where they don't</h2>
    <div class="row">${tenSeg()} ${winSeg()}</div>
    ${legend([[MC.beta, `Beta to the ${esc(c.ref)}`, bp(c.tpBeta[k])], [MC.straight, `Straight minus the ${esc(c.ref)}`, bp(c.tpStr[k]), "dash"], [MC.pca, "PCA", bp(c.p2[k]), "dot"]])}
    <div class="fig tall" id="mTp"></div>
    <p class="small"><b>Straight:</b> ${esc(S.mten)} change minus the ${esc(c.ref)} change. <b>Beta:</b> minus β × the ${esc(c.ref)} change, β from the last ${MAC.decomp.est_days} days of daily moves (now ${fmt(c.beta, 2)}). <b>PCA:</b> the ${esc(S.mten)} regressed on two factors over the last ${D.factor_days} days, the ${esc(c.ref)} and the part of the ${esc(D.long)} the ${esc(c.ref)} doesn't explain; the term premia piece is the second factor's share (now ${fmt(c.b2, 2)} × (${esc(D.long)} − ${fmt(c.k, 2)} × ${esc(c.ref)})). This is principal components anchored on the ${esc(c.ref)}. When all three agree, the long end is really moving on its own; when they split, the answer depends on how much the ${esc(S.mten)} usually follows the short end.</p>`);
  draws.mtp = () => {
    const ln = (y, name, color, dash) => ({ x: c.x, y, name, mode: "lines", line: { color, width: 1.5, dash }, customdata: y.map(bp2), hovertemplate: `%{x|%b %d, %Y}: %{customdata}<extra>${esc(name)}</extra>` });
    plot("mTp", [ln(c.tpStr, "Straight", MC.straight, "dash"), ln(c.tpBeta, "Beta", MC.beta), ln(c.p2, "PCA", MC.pca, "dot")],
      { yaxis: { ticksuffix: "bp" }, hovermode: "x unified", margin: { t: 4, r: 12, b: 28, l: 60 } });
  };
};

PAGE.mcurve = () => {
  if (!macroPage("mcurve", "curves")) return;
  const cv = MAC.curves, sp = cv.spreads.filter((s) => E.ok(s.now));
  page("mcurve", `<p class="step">Macro · The curve today</p>
    <h2 class="title" id="h-mcurve">Treasury curves vs 3 months and a year ago</h2>
    <div class="mgrid"><div><p class="mh">Nominal yields</p><div class="fig short" id="mCurN"></div></div>
      <div><p class="mh">Real yields (TIPS) and expected inflation</p><div class="fig short" id="mCurR"></div></div></div>
    <table class="mtbl"><thead><tr><th>Spread</th><th>Now</th><th>1 month</th><th>1 year</th><th>Since 2000 ${tip("percentile") || ""}</th></tr></thead><tbody>
    ${sp.map((s) => `<tr><td>${esc(s.label)}</td><td><b>${fmt(s.now, 0)}bp</b></td><td class="${cls(s.chg_1m)}">${bp(s.chg_1m, 0)}</td><td class="${cls(s.chg_1y)}">${bp(s.chg_1y, 0)}</td>
      <td><span class="pbar"><i style="left:${fmt(s.pct, 0)}%"></i></span> ${fmt(s.pct, 0)}th pct</td></tr>`).join("")}</tbody></table>
    <p class="small">Percentile: share of days since 2000 with a lower value. Curves as of ${esc(cv.nominal.as_of)}.</p>`);
  draws.mcurve = () => {
    const tr = (c, key, name, color, dash, w = 2) => ({ x: c.labels, y: c[key], name, mode: "lines+markers", line: { color, width: w, dash }, marker: { size: 5 }, hovertemplate: `%{x}: %{y:.2f}%<extra>${name}</extra>` });
    const lay = { yaxis: { ticksuffix: "%" }, xaxis: { type: "category" }, showlegend: true, legend: { orientation: "h", x: 0, y: 1.18 }, margin: { t: 26, r: 8, b: 26, l: 46 } };
    plot("mCurN", [tr(cv.nominal, "y1", "1 year ago", C.ink2, "dot", 1.4), tr(cv.nominal, "m3", "3 months ago", C.all, "dash", 1.4), tr(cv.nominal, "now", "Now", C.model)], lay);
    const be = cv.breakeven;
    plot("mCurR", [tr(cv.real, "y1", "Real, 1 year ago", C.ink2, "dot", 1.4), tr(cv.real, "now", "Real now", C.model),
      { x: be.labels, y: be.now, name: "Expected inflation now", mode: "markers", marker: { size: 9, color: C.hold, symbol: "diamond" }, hovertemplate: "%{x} breakeven: %{y:.2f}%<extra></extra>" }], lay);
  };
};

PAGE.mstress = () => {
  if (!macroPage("mstress", "stress")) return;
  const s = MAC.stress, ids = Object.keys(s.series).filter((k) => s.series[k].some(E.ok)), id = ids.includes(S.mstress) ? S.mstress : ids[0];
  const lt = s.latest[id] || {};
  const liq = id === "NET_LIQ";
  page("mstress", `<p class="step">Macro · Stress and liquidity</p>
    <h2 class="title" id="h-mstress">${esc(s.names[id])}: ${liq ? "$" + fmt(lt.value, 0) + "bn" : fmt(lt.value, 2)}</h2>
    <div class="row">${seg("mstressSeg", ids.map((k) => [k, s.names[k].replace(/ \(.*\)$/, "")]), id)}</div>
    <div class="stats">${ids.map((k) => { const v = s.latest[k] || {};
      return `<div><span class="l">${esc(s.names[k].replace(/ \(.*\)$/, ""))}</span><span class="v">${k === "NET_LIQ" ? "$" + fmt((v.value || 0) / 1000, 2) + "T" : fmt(v.value, 2)} <small class="${cls(k === "NET_LIQ" ? -v.chg_13w : v.chg_13w)}">${E.ok(v.chg_13w) ? (v.chg_13w > 0 ? "▲" : "▼") + " 13 wk" : ""}</small></span></div>`; }).join("")}</div>
    <div class="fig" id="mStr"></div>
    <p class="small">Weekly (Friday) values since 2000. ${liq ? "Net liquidity = Fed balance sheet − reverse repo − Treasury cash account: money the Fed has put into markets." : `Today sits ${fmt(Math.abs(lt.z), 1)} standard deviations ${lt.z >= 0 ? "above" : "below"} its average since 2000.`} The risk read on the regime page averages VIX, the corporate spread and the two stress indexes.</p>`);
  draws.mstress = () => plot("mStr", [{ x: s.dates, y: s.series[id], mode: "lines", line: { color: C.model, width: 1.4 }, connectgaps: false, hovertemplate: "%{x|%b %d, %Y}: %{y:.2f}<extra></extra>" }],
    { margin: { t: 4, r: 12, b: 28, l: 56 } });
};

PAGE.mhistory = () => {
  if (!macroPage("mhistory", "regime")) return;
  const r = MAC.regime, rr = MAC.regime_returns, rows = rr?.groups?.[S.mgroup] || [], assets = Object.keys(rr?.assets || {});
  const names = { quadrant: "Growth × inflation", risk: "Risk appetite", curve: "Yield curve", fed: "Fed and liquidity" };
  page("mhistory", `<p class="step">Macro · Regime history</p>
    <h2 class="title" id="h-mhistory">${esc(monthLabel(r.months[0]))} to now</h2>
    <div class="fig short" id="mHist"></div>
    <div class="row">${seg("mgroupSeg", Object.entries(names), S.mgroup)}</div>
    <table class="mtbl"><thead><tr><th>${esc(names[S.mgroup])}</th><th>Months</th>${assets.map((a) => `<th>${esc(a)}</th>`).join("")}</tr></thead><tbody>
    ${rows.map((w) => `<tr><td>${chip(w.label)}</td><td>${w.months}</td>${assets.map((a) => { const v = w[a];
      return `<td class="${cls(v?.avg)}">${v && E.ok(v.avg) ? `${sgn(v.avg, 2)} <span class="small">${fmt(v.up, 0)}% up</span>` : "—"}</td>`; }).join("")}</tr>`).join("")}</tbody></table>
    <p class="small">Average return in the month <b>after</b> each label (the label is only known at month end), and how often that month was up. ${assets.map((a) => esc(rr.assets[a])).join(", ")}. Few months per row means a rough guide, not a rule.</p>`);
  draws.mhistory = () => {
    const keys = ["fed", "curve", "risk", "quadrant"], labs = { quadrant: r.quadrant, risk: r.risk.label, curve: r.curve.label, fed: r.fed.label };
    const uniq = [...new Set(keys.flatMap((k) => labs[k]).filter(Boolean))], code = (l) => (l ? uniq.indexOf(l) : null);
    // discrete colors: label j fills the band [j, j+1) of the scale
    const m = uniq.length, cs = uniq.flatMap((l, j) => [[j / m, RCOL[l] || "#7C879A"], [(j + 1) / m, RCOL[l] || "#7C879A"]]);
    plot("mHist", [{ type: "heatmap", x: r.months.map((m) => m + "-15"), y: keys.map((k) => names[k]), z: keys.map((k) => labs[k].map(code)),
      text: keys.map((k) => labs[k].map((l) => l || "—")), hovertemplate: "%{x|%b %Y} · %{y}: %{text}<extra></extra>",
      colorscale: cs, zmin: -0.5, zmax: m - 0.5, showscale: false, xgap: 0, ygap: 3 }],
      { margin: { t: 4, r: 8, b: 24, l: 130 }, yaxis: { automargin: true } });
  };
};

document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".mtenSeg button, .mwinSeg button, .mstressSeg button, .mgroupSeg button");
  if (!b) return;
  const g = b.parentElement.classList;
  if (g.contains("mtenSeg")) { S.mten = b.dataset.v; store.set("mten", S.mten); }
  else if (g.contains("mwinSeg")) { S.mwin = +b.dataset.v; store.set("mwin", S.mwin); }
  else if (g.contains("mstressSeg")) { S.mstress = b.dataset.v; store.set("mstress", S.mstress); }
  else { S.mgroup = b.dataset.v; store.set("mgroup", S.mgroup); }
  const ids = g.contains("mtenSeg") || g.contains("mwinSeg") ? ["mdecomp", "mtp"] : g.contains("mstressSeg") ? ["mstress"] : ["mhistory"];
  for (const id of ids) { PAGE[id](); pendingDraw.add(id); }
  PR.layout();
  for (const id of ids) drawPage(id);
});

// ---------- startup ----------
async function init() {
  buildSelectors();
  PR.layout();
  try { D = await fetch("data.json", { cache: "no-store" }).then((r) => r.json()); }
  catch (e) { $("#intro .pin").innerHTML = `<div class="frame"><div class="copy"><h1 class="hero-t">Couldn't load the data</h1><p>Run the update workflow on GitHub, or python build.py locally.</p></div></div>`; return; }
  G = D.glossary;
  // deep links: ?t=AAPL&h=6#test (a page or chapter id), plus the older #AAPL/6 form
  const qs = new URLSearchParams(location.search), hash = decodeURIComponent(location.hash.slice(1));
  let sym = qs.get("t"), hh = +qs.get("h");
  const want = CFG.pages.some((p) => p.id === hash) || CFG.chapters.some((c) => c.id === hash) ? hash : null;
  if (!want && hash.includes("/")) { const [a, b] = hash.split("/"); sym = a; hh = +b; }
  if (D.horizons.includes(hh)) S.h = hh;
  $("#q").placeholder = `Search ${D.targets.length} tickers or names`;
  $("#hzTip").innerHTML = tip("horizon");
  $("#horizons").innerHTML = D.horizons.map((h) => `<button data-h="${h}" class="${h === S.h ? "on" : ""}">${h} mo</button>`).join("");
  $("#est").onclick = () => goTo("forecast");
  $("#inUse").onclick = (e) => { e.stopPropagation(); toggleInUse(); };
  document.addEventListener("click", (e) => { if (!e.target.closest("#inUsePop, #inUse")) toggleInUse(false); });
  $("#upd").onclick = (e) => { e.stopPropagation(); toggleChanges(); };
  document.addEventListener("click", (e) => { if (!e.target.closest("#updPop, #upd")) toggleChanges(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") { toggleInUse(false); toggleChanges(false); } });
  loadChanges();
  $("#horizons").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.h = +b.dataset.h; S.manualOn = false; $$("#horizons button").forEach((x) => x.classList.toggle("on", x === b)); refresh(); };
  const q = $("#q");
  q.onfocus = () => openResults(true);
  q.oninput = () => openResults(true);
  q.onkeydown = (e) => {
    const opts = $$("#results button");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); act = Math.max(0, Math.min(opts.length - 1, act + (e.key === "ArrowDown" ? 1 : -1)));
      opts.forEach((o, i) => o.classList.toggle("act", i === act)); opts[act]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { const o = opts[act >= 0 ? act : 0]; if (o) choose(o.dataset.sym); }
    else if (e.key === "Escape") { openResults(false); q.blur(); }
  };
  $("#results").onmousedown = (e) => e.preventDefault();
  $("#results").onclick = (e) => { const b = e.target.closest("button[data-sym]"); if (b) choose(b.dataset.sym); };
  document.addEventListener("click", (e) => { if (!e.target.closest("#searchBox")) openResults(false); });
  DG.wireTips($("#diagram"), $("#dtip"));
  loadStrategy();
  await loadLab(); // small (about 60 KB); the Lab page and any saved Lab variables need it
  await selectTarget((sym || "SPY").toUpperCase());
  PR.subscribe(onProgress);
  if (want) requestAnimationFrame(() => goTo(want, true));
  // 3D scene last, once the content is on screen
  const startScene = () => import("./scene/main.js").then((m) => m.start(document.getElementById("scene"))).catch((e) => console.warn("3D scene unavailable:", e));
  if ("requestIdleCallback" in window) requestIdleCallback(startScene, { timeout: 1500 }); else setTimeout(startScene, 300);
}
const placeTip = (e) => {
  const t = e.target.closest?.(".tip"); if (!t) return;
  const x = t.getBoundingClientRect().left;
  t.dataset.side = x > innerWidth - 170 ? "left" : x < 170 ? "right" : "";
};
document.addEventListener("mouseover", placeTip);
document.addEventListener("focusin", placeTip);
init();
}
