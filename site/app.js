{
const E = window.Engine, CFG = window.SCENE_CONFIG, PR = window.ScrollProgress;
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
const Z80 = 1.2815515655446004;

let D, G, LAB = null, R = null;
const T = {};
const S = { target: "SPY", h: 3, mode: store.get("mode", "sel") === "all" ? "all" : "sel", manualOn: false, range: "5Y",
  rc: null, nowPick: null, added: store.get("lab:added", []), stressOn: store.get("stressOn", true) };

const tip = (k) => (G && G[k] ? `<button type="button" class="tip" aria-label="${esc(G[k])}" data-tip="${esc(G[k])}">i</button>` : "");

// ---------- chart theme (dark; series colors validated for color-blind separation on the panel color) ----------
const C = { model: "#0FA8C4", all: "#9475EE", hold: "#C98C18", up: "#0FA8C4", down: "#C98C18", ink: "#EAF0F8", ink2: "#A9B4C8",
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
    legend: { orientation: "h", x: 0, y: 1.14, font: { size: 13, color: C.ink2 } },
  }, extra, { xaxis: axis(extra.xaxis), yaxis: axis(extra.yaxis) });
}
const plot = (id, data, lay) => Plotly.react(id, data, layout(lay), { displayModeBar: false, responsive: true });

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
  t._pf = t._pf || { MOM12: E.momentum(t.prices), VOL12: E.realVol(t.prices) };
  return t._pf[id];
}
const Xcols = () => pool().map(colOf);
const N = () => pool().length;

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
    const f = E.fitFull(Xcols(), E.fwd(tgt().prices, S.h), S.h, D.ridge_alpha, S.mode === "sel" ? D.select_t : null);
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
  const run = (cols, selT, manual = null) => E.walkForward(cols, tg.prices, D.cash_rate, S.h, D.ridge_alpha, 60, manual, selT);
  const btSel = run(X, D.select_t), btAll = run(X, null);
  const btMine = S.manualOn ? run(X, null, { b0: fit.intercept, beta: manualWeights() }) : null;
  const bt = btMine || (S.mode === "sel" ? btSel : btAll);
  // the plain model without Lab variables, to show what the Lab changed
  const btBase = activeAdded().length ? run(baseX, S.mode === "sel" ? D.select_t : null) : null;
  const errSd = E.ok(bt.oosErrSd) ? bt.oosErrSd : fit.resid_sd;
  const fc = E.forecast(X, fit.intercept, activeWeights(), errSd);
  const stress = E.stressRange(bt, tg.prices, S.h);
  fc.fixed = { lo: fc.lo, hi: fc.hi, probUp: fc.probUp };
  if (S.stressOn && E.ok(stress.sdNow)) {
    fc.lo = fc.exp - Z80 * stress.sdNow; fc.hi = fc.exp + Z80 * stress.sdNow; fc.probUp = 1 - E.normCdf(-fc.exp / stress.sdNow);
  }
  return { btSel, btAll, btMine, btBase, bt, fc, stress };
}
const modelName = () => (S.manualOn ? "Your weights" : S.mode === "sel" ? "Model (significant inputs)" : "Model (all inputs)");

// ---------- "what this section shows" cards ----------
const ABOUT = {
  overview: { t: "Start here", what: "A one-screen summary for the ticker you picked: what today's economy suggests for the months ahead, what's driving that, and how the same approach did in the past.",
    how: ["<b>Price and forecast</b>: the line is the past price. The dotted line is the model's best guess for the period ahead and the shading is the range the result usually lands in.",
      "<b>What's pushing the forecast</b>: which economic inputs raise (cyan) or lower (gold) today's guess.",
      "<b>The economy today</b>: how unusual each input is right now. Dots far from the middle are unusual.",
      "Scroll down through the page, or jump with the buttons at the top. Search switches ticker, <b>Look ahead</b> changes the horizon."],
    watch: "Economic data explains only a small part of stock moves. Treat the forecast as a gentle tilt, not a prediction." },
  weights: { t: "What this section shows", what: "The recipe behind the forecast: how much each economic input counts.",
    how: ["A <b>weight</b> is how many percentage points the forecast moves when that input is a typical amount above normal. Positive means higher values have been good for returns.",
      "<b>Only significant ones</b> (recommended) uses just the inputs whose link to returns passed a statistics test. The rest get a weight of zero. <b>All inputs</b> keeps everything but shrinks weak ones.",
      "Turn on <b>Use my own weights</b> to drag the sliders. Every chart on the page updates."],
    watch: "Weights picked after looking at the charts will make the backtest look better than it really would have been." },
  backtest: { t: "What this section shows", what: "A replay of history. Each month the model only sees data that was public at the time, then either holds the ticker or parks the money in T-bills (cash).",
    how: ["<b>Growth of $1</b>: what $1 would have become. Higher at the right edge = more money.",
      "<b>Drops from the peak</b>: how far each line fell from its last high. Shallower dips = a smoother ride.",
      "Cyan uses only significant inputs, violet uses every input, gold simply buys and holds."],
    watch: "Past results don't guarantee future ones. FRED provides revised data, which flatters backtests a little." },
  corr: { t: "What this section shows", what: "Which economic inputs have moved together with this ticker's later returns, and how reliable each link is.",
    how: ["<b>Bars</b>: correlation from −1 to +1. Longer = stronger link. Solid bars passed the significance test, faded bars could easily be luck.",
      "<b>Lead/lag map</b>: does the input from several months earlier line up with returns?",
      "<b>Is it stable?</b>: the link measured over rolling 5-year windows. If it keeps flipping sign, don't trust it much."],
    watch: "Correlation isn't cause and effect. With 11 inputs, about one in 20 tests will look significant by luck alone." },
  now: { t: "What this section shows", what: "Where each economic input stands today compared with its own history.",
    how: ["Dots near 0 are normal. Right of 0 = higher than usual, left = lower. Beyond ±2 is rare.",
      "Filled dots are inputs the model currently uses, hollow dots are left out.",
      "Pick an input below to see its full history. The dotted line is its average."],
    watch: "'Unusual' doesn't mean 'bad'. Whether a high reading helps or hurts depends on the input and the ticker." },
  lab: { t: "What this section shows", what: "A place to test whether more variables would make the forecast sharper, judged the honest way: by how wrong the model was in backtests, not by how well it fits the past.",
    how: ["<b>Range that adapts to market stress</b>: widens the forecast range when the ticker has been swinging a lot and narrows it when calm. The chart shows how often each version actually contained the result.",
      "<b>Candidate variables</b>: each one was added to the model on its own and re-tested. <b>Range width</b> is the change in the honest 80% range (negative = tighter = better). <b>Return/yr</b> and <b>Calls right</b> show the backtest effect.",
      "Flip a switch to add a variable to the model. The whole page recalculates with it, and the summary shows the combined effect."],
    watch: "Most variables don't help: stock returns are mostly noise. Adding many at once can make the range wider, because each one adds some false signal. Trying lots of variables and keeping the best-looking ones also flatters results, so favor ones that help across several horizons." },
  sources: { t: "What this section shows", what: "Where every number comes from, so you can check it yourself.",
    how: ["Each input links to its source page (FRED or NOAA) and to the agency that publishes it.",
      "<b>As downloaded</b> is the exact file this site pulled. <b>Live</b> fetches today's version from the source.",
      "<b>Lag</b> is how many months the model waits before using a number, because that's how long it takes to be published."],
    watch: null },
};
function about(k) {
  const a = ABOUT[k], open = store.get("about:" + k, "open") !== "closed";
  return `<details class="about" data-about="${k}" ${open ? "open" : ""}><summary><span class="ico">i</span>${esc(a.t)}</summary><div class="body">
    <p>${a.what}</p><ul>${a.how.map((x) => `<li>${x}</li>`).join("")}</ul>${a.watch || k === "sources" ? `<p class="watch">${esc(a.watch || G.revisions)}</p>` : ""}</div></details>`;
}
document.addEventListener("toggle", (e) => { const d = e.target; if (d.dataset?.about) store.set("about:" + d.dataset.about, d.open ? "open" : "closed"); }, true);
const head = (id, i) => `<p class="kicker">${String(i + 1).padStart(2, "0")} · ${esc(CFG.sections[i].label)}</p>`;

// ---------- lazy section rendering ----------
const RENDER = {};
let dirty = new Set();
const sec = (k) => document.getElementById(k);
function nearView(el) { const r = el.getBoundingClientRect(); return r.top < innerHeight * 2 && r.bottom > -innerHeight; }
function refresh() {
  R = compute();
  dirty = new Set(Object.keys(RENDER));
  for (const k of Object.keys(RENDER)) if (nearView(sec(k))) renderSec(k);
  document.title = `${S.target} · Econ vs. Markets`;
  updateUrl();
  window.__sceneData = tgt().prices;
  dispatchEvent(new CustomEvent("scene:data", { detail: tgt().prices }));
  PR.refresh();
}
function renderSec(k) {
  if (!dirty.has(k) || !R) return;
  if (k === "lab" && !LAB) { loadLab().then(() => { dirty.add("lab"); renderSec("lab"); }); return; }
  dirty.delete(k);
  RENDER[k]();
  sec(k).classList.remove("pending");
  PR.refresh();
}
const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && renderSec(e.target.id)), { rootMargin: "120% 0px 120% 0px" });
let labPromise = null;
function loadLab() {
  labPromise = labPromise || fetch("lab.json", { cache: "no-store" }).then((r) => r.json()).then((j) => { LAB = j; }).catch(() => { LAB = { candidates: [], X: {} }; });
  return labPromise;
}

// ---------- Overview ----------
function usedSentence() {
  if (S.manualOn) return "Using your own weights from the Weights section.";
  if (S.mode === "all") return `The model uses all ${N()} inputs, with weak ones shrunk toward zero.`;
  const u = curFit().selected;
  if (!u.length) return `None of the ${N()} inputs passed the significance test for ${esc(S.target)} over ${hz()}, so the forecast is simply its long-run average return.`;
  return `The model uses the ${plural(u.length, "input")} (of ${N()}) that passed the significance test: ${u.map((c) => esc(nameOf(c))).join(", ")}.`;
}
const tile = (l, v, s, k, c = "") => `<div class="tile"><div class="l">${esc(l)} ${tip(k)}</div><div class="v ${c}">${esc(v)}</div><div class="s">${esc(s)}</div></div>`;
RENDER.overview = () => {
  const t = tgt(), fc = R.fc, bt = R.bt, has = bt.rows.length > 0;
  sec("overview").innerHTML = `<div class="col">
    <div class="hero">
      ${head("overview", 0)}
      <h1 class="ticker" id="h-overview">${esc(t.symbol)}</h1>
      <p class="sub">${esc(t.label)} · ${esc(t.group_name)} · last close $${fmt(t.latest_raw_value, 2)} (${esc(t.last_obs || "")})</p>
      <p class="lead">Over the next ${hz()}, today's economic data points to <span class="num ${cls(fc.exp)}">${sgn(fc.exp)}</span>.</p>
      <p class="cap">${E.ok(fc.lo) ? `Likely range <b>${sgn(fc.lo, 0)}</b> to <b>${sgn(fc.hi, 0)}</b>${S.stressOn && E.ok(R.stress.sdNow) ? " (adjusted for current market stress)" : ""}. ` : ""}${usedSentence()}${activeAdded().length ? ` Includes ${plural(activeAdded().length, "Lab variable")}.` : ""}</p>
      <div class="tiles">
        ${tile("Best guess", sgn(fc.exp), `next ${hz()}`, "expected", cls(fc.exp))}
        ${tile("Likely range", E.ok(fc.lo) ? `${sgn(fc.lo, 0)} to ${sgn(fc.hi, 0)}` : "—", S.stressOn ? "stress-aware, 80% of outcomes" : "80% of past outcomes", "range")}
        ${tile("Chance of a gain", pct(fc.probUp, 0), "based on past forecast misses", "prob_up")}
        ${tile("Past test: per year", has ? pct(bt.strategy.cagr) : "—", has ? `vs ${pct(bt.buyHold.cagr)} just holding` : "not enough history yet", "backtest")}
      </div>
      <p class="scroll-cue"><i></i>Scroll to power it up</p>
    </div>
    ${about("overview")}
    <div class="glass">
      <div class="card-h"><h2>Price and forecast ${tip("expected")}</h2>
        <div class="seg small" id="rangeSeg">${["5Y", "10Y", "All"].map((r) => `<button data-r="${r}" class="${r === S.range ? "on" : ""}">${r}</button>`).join("")}</div></div>
      <div class="fig" id="heroFig"></div>
      <p class="cap">Month-end price, adjusted for dividends and splits. The shaded cone covers the next ${hz()}.</p>
    </div>
    <div class="grid2">
      <div class="glass"><h2>What's pushing the forecast ${tip("contribution")}</h2>
        <p class="cap">Cyan raises today's guess, gold lowers it. Starting point (all inputs normal): ${sgn(curFit().intercept)}.</p><div class="fig" id="pushFig"></div></div>
      <div class="glass"><h2>The economy today ${tip("zscore")}</h2>
        <p class="cap">How unusual each input is now. The shaded band is the normal range.</p><div class="fig" id="ecoFig"></div></div>
    </div></div>`;
  $("#rangeSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.range = b.dataset.r; $$("#rangeSeg button").forEach((x) => x.classList.toggle("on", x === b)); drawHero(); };
  drawHero(); drawPush("pushFig"); drawEco("ecoFig");
};

function drawHero() {
  const t = tgt(), px = t.prices, fc = R.fc, xs = [], ys = [];
  px.forEach((v, i) => { if (E.ok(v)) { xs.push(D.months[i]); ys.push(v); } });
  if (!xs.length) return;
  const m0 = xs[xs.length - 1], p0 = ys[ys.length - 1], m1 = addMonths(m0, S.h);
  const yrs = { "5Y": 5, "10Y": 10 }[S.range], x0 = yrs ? addMonths(m0, -12 * yrs) : xs[0];
  const vis = ys.filter((_, i) => xs[i] >= x0), lo = p0 * (1 + (E.ok(fc.lo) ? fc.lo : fc.exp) / 100), hi = p0 * (1 + (E.ok(fc.hi) ? fc.hi : fc.exp) / 100);
  const ymin = Math.min(...vis, lo), ymax = Math.max(...vis, hi), pad = (ymax - ymin) * 0.06;
  const data = [{ x: xs, y: ys, mode: "lines", line: { color: C.ink, width: 2 }, name: "Price", hovertemplate: "%{x|%b %Y}: $%{y:,.2f}<extra></extra>" }];
  if (E.ok(fc.lo)) {
    data.push({ x: [m0, m1], y: [p0, lo], mode: "lines", line: { width: 0 }, hoverinfo: "skip" },
      { x: [m0, m1], y: [p0, hi], mode: "lines", line: { width: 0 }, fill: "tonexty", fillcolor: "rgba(63,230,255,0.18)", hoverinfo: "skip" });
  }
  data.push({ x: [m0, m1], y: [p0, p0 * (1 + fc.exp / 100)], mode: "lines+markers", line: { color: C.model, width: 2, dash: "dot" },
    marker: { size: [0, 10], color: C.model, line: { color: "#05070d", width: 2 } },
    hovertemplate: `Best guess for %{x|%b %Y}: $%{y:,.2f} (${sgn(fc.exp)})<extra></extra>` });
  plot("heroFig", data, { margin: { t: 8, r: 70, b: 32, l: 56 },
    xaxis: { type: "date", range: [x0, addMonths(m1, Math.max(2, Math.round(S.h / 2)))], showgrid: false },
    yaxis: { range: [ymin - pad, ymax + pad], tickprefix: "$" },
    annotations: [{ x: m1, y: p0 * (1 + fc.exp / 100), text: `<b>${sgn(fc.exp)}</b>`, showarrow: false, xanchor: "left", xshift: 8, font: { color: "#8EEFFF", size: 14 } }] });
}

function drawPush(id) {
  const w = activeWeights(), fc = R.fc, ids = pool();
  const items = ids.map((c, j) => ({ c, v: fc.contrib[j], z: fc.z[j], w: w[j] })).filter((i) => Math.abs(i.w) > 1e-9 && E.ok(i.v)).sort((a, b) => Math.abs(a.v) - Math.abs(b.v));
  const el = $("#" + id);
  if (!items.length) { Plotly.purge(el); el.style.minHeight = "0"; el.innerHTML = `<p class="empty">No input is in the model right now, so nothing is pushing the forecast away from the long-run average.</p>`; return; }
  el.innerHTML = ""; el.style.minHeight = 50 + 38 * items.length + "px";
  plot(id, [{ type: "bar", orientation: "h", x: items.map((i) => i.v), y: items.map((i) => nameOf(i.c)),
    marker: { color: items.map((i) => (i.v >= 0 ? C.up : C.down)) },
    customdata: items.map((i) => [i.v >= 0 ? "raises" : "lowers", Math.abs(i.v).toFixed(2), sgn(i.z, 1, "")]),
    hovertemplate: "%{y}<br>%{customdata[0]} the guess by %{customdata[1]} points<br>how unusual now: %{customdata[2]}<extra></extra>" }],
  { margin: { t: 4, r: 16, b: 36, l: 8 }, bargap: 0.35, xaxis: { title: "Points added to the forecast", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
}

function drawEco(id) {
  const fc = R.fc, ids = pool();
  const items = ids.map((c, j) => ({ c, z: fc.z[j], used: inModel(c), last: latestOf(c) })).filter((i) => E.ok(i.z)).sort((a, b) => a.z - b.z);
  const mk = (used) => {
    const s = items.filter((i) => i.used === used);
    return { x: s.map((i) => i.z), y: s.map((i) => nameOf(i.c)), mode: "markers", name: used ? "Used by the model" : "Left out",
      marker: { size: 13, color: used ? C.model : "#0c1120", line: { color: used ? "#05070d" : C.ink2, width: 2 } },
      customdata: s.map((i) => [fmt(i.last.v, 2), (meta(i.c)?.transform_text || "").toLowerCase(), i.last.m ? monthLabel(i.last.m) : "", i.z > 0 ? "above" : "below"]),
      hovertemplate: "<b>%{y}</b><br>%{x:.1f} typical moves %{customdata[3]} normal<br>latest: %{customdata[0]} (%{customdata[1]}), %{customdata[2]}<extra></extra>" };
  };
  const lim = Math.max(3, Math.ceil(Math.max(...items.map((i) => Math.abs(i.z)))) + 0.3);
  $("#" + id).style.minHeight = 80 + 32 * items.length + "px";
  plot(id, [mk(true), mk(false)], { showlegend: true, legend: { orientation: "h", x: 0, y: 1.0, yanchor: "bottom", font: { color: C.ink2 } }, margin: { t: 28, r: 16, b: 36, l: 8 },
    xaxis: { range: [-lim, lim], zeroline: true, zerolinewidth: 1.5, title: "Lower than usual  ←  0 = normal  →  higher than usual", dtick: 1 },
    yaxis: { showgrid: true, categoryorder: "array", categoryarray: items.map((i) => nameOf(i.c)) },
    shapes: [{ type: "rect", xref: "x", yref: "paper", x0: -1, x1: 1, y0: 0, y1: 1, fillcolor: C.band, line: { width: 0 }, layer: "below" }] });
}

function growthTraces() {
  const tr = [], line = (bt, name, color, dash, key = "gS") => ({ x: bt.rows.map((r) => D.months[r.t]), y: bt.rows.map((r) => r[key]), name, mode: "lines",
    line: { color, width: 2, dash }, hovertemplate: `%{x|%b %Y}: $1 → $%{y:.2f}<extra>${esc(name)}</extra>` });
  tr.push(line(R.btSel, "Only significant inputs", C.model), line(R.btAll, "All inputs", C.all));
  if (R.btMine) tr.push(line(R.btMine, "Your weights", C.mine, "dash"));
  tr.push(line(R.btSel.rows.length ? R.btSel : R.bt, `Just hold ${S.target}`, C.hold, undefined, "gB"));
  return tr;
}

// ---------- Weights ----------
RENDER.weights = () => {
  const ids = pool(), fit = curFit(), mw = manualWeights(), fitW = fit.weights, k = fit.selected.length;
  const usedPct = (j) => (R.btSel.rows.length ? R.btSel.rows.filter((r) => r.used.includes(j)).length / R.btSel.rows.length : NaN);
  sec("weights").innerHTML = `<div class="col">${head("weights", 1)}<h2 class="sec-title" id="h-weights">Under the hood</h2>${about("weights")}
    <div class="glass">
      <h2>Which inputs should the model use? ${tip("selection")}</h2>
      <div class="seg" id="modeSeg" style="margin:10px 0 6px"><button data-mode="sel" class="${S.mode === "sel" ? "on" : ""}">Only significant ones</button><button data-mode="all" class="${S.mode === "all" ? "on" : ""}">All inputs</button></div>
      <p class="cap">${S.mode === "sel"
        ? `An input is used only if its link to ${esc(S.target)}'s returns over the next ${hz()} passed the usual test (p below ${D.select_p}). Right now <b>${k} of ${ids.length}</b> pass. In the backtest the test is redone every month on past data only.`
        : `Every input gets a weight. Instead of dropping weak inputs, ridge regression ${tip("ridge")} shrinks their weights toward zero.`}</p>
      <p class="cap">Past test, per year: <b>${pct(R.btSel.strategy.cagr)}</b> with only significant inputs vs <b>${pct(R.btAll.strategy.cagr)}</b> with all inputs (just holding: ${pct(R.btSel.buyHold.cagr)}).</p>
      <div class="toggle-row"><div><b>Use my own weights</b><div class="small">Drag the sliders below. Saved only in this browser.</div></div>
        <label class="switch"><input type="checkbox" id="manualOn" ${S.manualOn ? "checked" : ""} aria-label="Use my own weights"><span></span></label></div>
      <button class="btn-plain" id="resetW">Reset my weights to the fitted ones</button>
    </div>
    <div class="glass"><h2>${S.manualOn ? "Your weights" : "Fitted weights"} ${tip("weight")}</h2>
      <p class="cap">Points added to the ${hz()} forecast when the input is one typical move above normal. Cyan = higher values have been good for returns, gold = bad. Fit on ${fit.months} months, explains ${pct(fit.r_squared)} of the ups and downs ${tip("r_squared")}.</p>
      <div class="fig" id="wFig"></div></div>
    <div class="glass list">
      <div class="li wli lh"><span>Input</span><span>${S.manualOn ? "Your weight" : "Slider (turn on 'Use my own weights')"}</span><span class="n fw">Fitted</span><span class="n">p-value ${tip("p_value")}</span></div>
      ${ids.map((c, j) => {
        const f = fitW[j], lim = Math.max(3, Math.ceil(Math.max(...fitW.map(Math.abs)) * 2 + 1)), on = inModel(c), up = usedPct(j);
        return `<div class="li wli"><span>${esc(nameOf(c))}<span class="badge ${on ? "in" : "out"}">${on ? "In model" : "Left out"}</span>${D.X[c] ? "" : '<span class="badge cat">Lab</span>'}
            ${S.mode === "sel" && !S.manualOn && E.ok(up) ? `<div class="small">used in ${Math.round(up * 100)}% of backtest months ${j === 0 ? tip("used_pct") : ""}</div>` : ""}</span>
          <span style="display:flex;gap:10px;align-items:center"><input type="range" min="${-lim}" max="${lim}" step="0.05" value="${mw[j]}" data-c="${esc(c)}" ${S.manualOn ? "" : "disabled"} aria-label="Weight for ${esc(nameOf(c))}">
            <output id="o_${esc(c)}" class="n ${cls(mw[j])}" style="min-width:3.6em">${S.manualOn ? sgn(mw[j], 2, "") : ""}</output></span>
          <span class="n fw">${sgn(f, 2, "")}</span><span class="n">${fmt(pOf(c), 3)}</span></div>`;
      }).join("")}
    </div></div>`;
  const w = activeWeights(), items = ids.map((c, j) => ({ c, w: w[j] })).sort((a, b) => a.w - b.w);
  $("#wFig").style.minHeight = 50 + 30 * items.length + "px";
  plot("wFig", [{ type: "bar", orientation: "h", x: items.map((i) => i.w), y: items.map((i) => nameOf(i.c)),
    marker: { color: items.map((i) => (Math.abs(i.w) < 1e-9 ? "rgba(148,178,220,.3)" : i.w > 0 ? C.up : C.down)) },
    hovertemplate: "%{y}: %{x:+.2f} points per typical move<extra></extra>" }],
  { margin: { t: 4, r: 16, b: 36, l: 8 }, bargap: 0.35, xaxis: { title: "Weight (points per typical move)", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
  $("#modeSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.mode = b.dataset.mode; store.set("mode", S.mode); refresh(); };
  $("#manualOn").onchange = (e) => { S.manualOn = e.target.checked; refresh(); };
  $("#resetW").onclick = () => { try { localStorage.removeItem(manualKey()); } catch (err) { /* ignore */ } refresh(); };
  $$("input[type=range]", sec("weights")).forEach((r) => {
    r.oninput = () => { $(`#o_${CSS.escape(r.dataset.c)}`).textContent = sgn(+r.value, 2, ""); };
    r.onchange = () => { const saved = store.get(manualKey(), {}); saved[r.dataset.c] = +r.value; store.set(manualKey(), saved); refresh(); };
  });
};

// ---------- Backtest ----------
RENDER.backtest = () => {
  const el = sec("backtest"), top = `<div class="col">${head("backtest", 2)}<h2 class="sec-title" id="h-backtest">Would it have worked?</h2>${about("backtest")}`;
  if (!R.bt.rows.length) { el.innerHTML = top + `<div class="glass"><p class="empty">${esc(S.target)} doesn't have enough price history for an honest backtest (it needs about 8 years: 3 to learn what "normal" is, then 5 to fit).</p></div></div>`; return; }
  const cols = [["Only significant", R.btSel], ["All inputs", R.btAll]].concat(R.btMine ? [["Your weights", R.btMine]] : []);
  const row = (l, f, hold, k) => `<tr><td>${esc(l)} ${k ? tip(k) : ""}</td>${cols.map(([, b]) => `<td class="n">${f(b)}</td>`).join("")}<td class="n">${hold}</td></tr>`;
  const b0 = R.btSel.rows.length ? R.btSel : R.bt;
  el.innerHTML = top + `
    <div class="glass"><h2>Growth of $1 ${tip("growth")}</h2>
      <p class="cap">From ${monthLabel(D.months[b0.rows[0].t])}. Each month the model chose ${esc(S.target)} or T-bills using only data public at the time.</p>
      <div class="fig" id="btFig" style="min-height:360px"></div></div>
    <div class="glass"><h2>Drops from the peak ${tip("drawdown_chart")}</h2>
      <p class="cap">The deeper the dip, the more painful the ride.</p><div class="fig" id="ddFig" style="min-height:240px"></div></div>
    <div class="glass"><h2>Scorecard</h2><div class="scroll"><table><thead><tr><th></th>${cols.map(([n]) => `<th class="n">${esc(n)}</th>`).join("")}<th class="n">Just hold ${esc(S.target)}</th></tr></thead><tbody>
      ${row("Return per year", (b) => pct(b.strategy.cagr), pct(b0.buyHold.cagr), "cagr")}
      ${row("Bumpiness", (b) => pct(b.strategy.vol), pct(b0.buyHold.vol), "volatility")}
      ${row("Sharpe ratio", (b) => fmt(b.strategy.sharpe, 2), fmt(b0.buyHold.sharpe, 2), "sharpe")}
      ${row("Worst drop", (b) => pct(b.strategy.mdd), pct(b0.buyHold.mdd), "drawdown")}
      ${row("Called direction right", (b) => pct(b.hitRate, 0), "—", "hit_rate")}
      ${row("Time invested", (b) => pct(b.invested, 0), "100%")}
      ${row("Months tested", (b) => b.rows.length, b0.rows.length)}
    </tbody></table></div>
    <details class="more"><summary>Month-by-month decisions (${esc(modelName())})</summary><div class="scroll"><table><thead><tr><th>Month</th><th class="n">Predicted</th><th class="n">Actual (${S.h} mo)</th><th>Held</th><th class="n">Month return</th></tr></thead><tbody>
      ${R.bt.rows.slice().reverse().map((r) => `<tr><td>${monthLabel(D.months[r.t])}</td><td class="n">${sgn(r.pred)}</td><td class="n">${sgn(r.actual)}</td><td>${r.pos ? esc(S.target) : "T-bills"}</td><td class="n ${cls(r.strat)}">${sgn(r.strat)}</td></tr>`).join("")}
    </tbody></table></div></details></div></div>`;
  plot("btFig", growthTraces(), { showlegend: true, margin: { t: 34, r: 12, b: 32, l: 52 }, hovermode: "x unified",
    yaxis: { type: "log", title: "Growth of $1 (log scale)", tickprefix: "$", dtick: "D2", tickformat: ".2~f" }, xaxis: { type: "date", showgrid: false } });
  const dd = (bt, key, name, color, dash) => {
    let peak = 1; const y = bt.rows.map((r) => { peak = Math.max(peak, r[key]); return (r[key] / peak - 1) * 100; });
    return { x: bt.rows.map((r) => D.months[r.t]), y, name, mode: "lines", line: { color, width: 2, dash }, hovertemplate: `%{x|%b %Y}: %{y:.1f}% below peak<extra>${esc(name)}</extra>` };
  };
  const tr = [dd(R.btSel, "gS", "Only significant inputs", C.model), dd(R.btAll, "gS", "All inputs", C.all)];
  if (R.btMine) tr.push(dd(R.btMine, "gS", "Your weights", C.mine, "dash"));
  tr.push(dd(b0, "gB", `Just hold ${S.target}`, C.hold));
  plot("ddFig", tr, { showlegend: true, hovermode: "x unified", margin: { t: 34, r: 12, b: 32, l: 52 }, yaxis: { ticksuffix: "%", title: "Below last high" }, xaxis: { type: "date", showgrid: false } });
};

// ---------- Links ----------
RENDER.corr = () => {
  const y = E.fwd(tgt().prices, S.h), rows = st().corr.slice().sort((a, b) => a.correlation - b.correlation);
  S.rc = S.rc && D.X[S.rc] ? S.rc : D.inputs[0];
  sec("corr").innerHTML = `<div class="col">${head("corr", 3)}<h2 class="sec-title" id="h-corr">Which links are real?</h2>${about("corr")}
    <div class="glass"><h2>Link with the next ${hz()} of ${esc(S.target)} ${tip("correlation")}</h2>
      <p class="cap">Solid bars passed the significance test (p below ${D.select_p}) ${tip("p_value")}. Faded bars could easily be luck.</p>
      <div class="fig" id="corrFig"></div>
      <details class="more"><summary>Show as a table</summary><div class="scroll"><table><thead><tr><th>Input</th><th class="n">Correlation</th><th class="n">R² ${tip("r_squared")}</th><th class="n">p-value</th><th class="n">Months</th></tr></thead><tbody>
      ${rows.slice().reverse().map((r) => `<tr><td>${esc(nameOf(r.series))}${r.p_value < D.select_p ? '<span class="badge in">Significant</span>' : ""}</td><td class="n">${fmt(r.correlation, 2)}</td><td class="n">${pct(r.r_squared)}</td><td class="n">${fmt(r.p_value, 3)}</td><td class="n">${r.months}</td></tr>`).join("")}
      </tbody></table></div></details></div>
    <div class="glass"><h2>Lead/lag map ${tip("lag")}</h2><p class="cap">Columns are how many months earlier the input was measured. Cyan = moves with returns, gold = against.</p><div class="fig" id="lagFig"></div></div>
    <div class="glass"><h2>Is the link stable? ${tip("rolling")}</h2>
      <label class="pick">Input <select id="rcPick">${D.inputs.map((c) => `<option value="${esc(c)}" ${c === S.rc ? "selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
      <div class="fig" id="rcFig"></div></div></div>`;
  $("#corrFig").style.minHeight = 50 + 30 * rows.length + "px";
  plot("corrFig", [{ type: "bar", orientation: "h", x: rows.map((r) => r.correlation), y: rows.map((r) => nameOf(r.series)),
    marker: { color: rows.map((r) => `rgba(${r.correlation >= 0 ? "15,168,196" : "201,140,24"},${r.p_value < D.select_p ? 1 : 0.32})`) },
    customdata: rows.map((r) => [fmt(r.p_value, 3), r.p_value < D.select_p ? "passes the test" : "could be luck"]),
    hovertemplate: "%{y}: correlation %{x:.2f}<br>p = %{customdata[0]} (%{customdata[1]})<extra></extra>" }],
  { margin: { t: 4, r: 16, b: 36, l: 8 }, bargap: 0.35, xaxis: { title: "Correlation (−1 to +1)", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
  const z = D.inputs.map((c) => E.lagCorr(D.X[c], y, 12));
  $("#lagFig").style.minHeight = 90 + 28 * D.inputs.length + "px";
  plot("lagFig", [{ type: "heatmap", z, x: [...Array(13).keys()], y: D.inputs.map(nameOf), zmin: -0.5, zmax: 0.5, xgap: 2, ygap: 2,
    colorscale: [[0, C.down], [0.5, "#141b2e"], [1, C.up]],
    hovertemplate: "%{y}, measured %{x} months earlier: correlation %{z:.2f}<extra></extra>", colorbar: { thickness: 10, outlinewidth: 0, tickfont: { size: 11, color: C.ink2 } } }],
  { margin: { t: 4, r: 8, b: 40, l: 8 }, xaxis: { title: "Months earlier", dtick: 1, showgrid: false }, yaxis: { autorange: "reversed", showgrid: false } });
  const drawRc = () => {
    const rc = E.rollingCorr(D.X[S.rc], y, D.months, 60);
    plot("rcFig", [{ x: rc.x, y: rc.y, mode: "lines", line: { color: C.model, width: 2 }, hovertemplate: "5 years to %{x|%b %Y}: %{y:.2f}<extra></extra>" }],
      { yaxis: { title: "Rolling 5-year correlation", range: [-1.05, 1.05], zeroline: true, zerolinewidth: 1.5 }, xaxis: { type: "date", showgrid: false } });
  };
  $("#rcPick").onchange = (e) => { S.rc = e.target.value; drawRc(); };
  drawRc();
};

// ---------- Economy ----------
RENDER.now = () => {
  const ids = pool();
  S.nowPick = S.nowPick && ids.includes(S.nowPick) ? S.nowPick : ids[0];
  const stats = ids.map((c) => {
    const col = colOf(c), vals = col.filter(E.ok), z = E.ffill(E.fullZ(col), 2), f = E.ffill(col, 2);
    let t = col.length - 1; while (t >= 0 && !E.ok(f[t])) t--;
    const latest = f[t], below = vals.filter((v) => v <= latest).length;
    return { c, latest, avg: vals.reduce((a, b) => a + b, 0) / vals.length, z: z[t], p: (below / vals.length) * 100, m: D.months[t] };
  });
  sec("now").innerHTML = `<div class="col">${head("now", 4)}<h2 class="sec-title" id="h-now">The economy right now</h2>${about("now")}
    <div class="glass"><h2>How unusual is each input today? ${tip("zscore")}</h2><p class="cap">Shaded band = normal range (within one typical move of average).</p><div class="fig" id="ecoFig2"></div></div>
    <div class="glass"><h2>History</h2>
      <label class="pick">Input <select id="nowPick">${ids.map((c) => `<option value="${esc(c)}" ${c === S.nowPick ? "selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
      <div class="fig" id="nowFig"></div><p class="cap" id="nowCap"></p></div>
    <div class="glass"><h2>The numbers</h2><div class="scroll"><table><thead><tr><th>Input</th><th class="n">Latest</th><th>Usable from</th><th class="n">Average since ${esc(D.analysis_start.slice(0, 4))}</th><th class="n">How unusual</th><th class="n">Percentile ${tip("percentile")}</th></tr></thead><tbody>
      ${stats.map((s) => `<tr><td>${esc(nameOf(s.c))}<div class="small">${esc(meta(s.c)?.transform_text || "")}</div></td><td class="n">${fmt(s.latest, 2)}</td><td>${s.m ? monthLabel(s.m) : "—"}</td><td class="n">${fmt(s.avg, 2)}</td><td class="n">${sgn(s.z, 2, "")}</td><td class="n">${fmt(s.p, 0)}</td></tr>`).join("")}
    </tbody></table></div></div></div>`;
  drawEco("ecoFig2");
  const draw = () => {
    const c = S.nowPick, m = meta(c) || {}, col = colOf(c), vals = col.filter(E.ok), avg = vals.reduce((a, b) => a + b, 0) / vals.length, tt = m.transform_text || "";
    plot("nowFig", [{ x: D.months, y: col, mode: "lines", line: { color: C.model, width: 2 }, connectgaps: true, hovertemplate: "%{x|%b %Y}: %{y:.2f}<extra></extra>" }],
      { yaxis: { title: tt.length > 40 ? tt.slice(0, 38) + "…" : tt }, xaxis: { type: "date", showgrid: false },
        shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: avg, y1: avg, line: { dash: "dot", color: C.ink2, width: 1.5 } }],
        annotations: [{ xref: "paper", x: 0, y: avg, text: "average", showarrow: false, yshift: 10, xanchor: "left", font: { color: C.ink2, size: 12 } }] });
    $("#nowCap").innerHTML = `${esc(m.plain || "")} ${m.hint ? esc(m.hint) + " " : ""}${m.page_url ? `Source: ${esc(m.agency)} via <a href="${esc(m.page_url)}" target="_blank" rel="noopener">${esc(m.source)} (${esc(m.id)})</a>.` : esc(m.agency || "")}`;
  };
  $("#nowPick").onchange = (e) => { S.nowPick = e.target.value; draw(); };
  draw();
};

// ---------- Variable Lab ----------
const dCls = (v, goodWhenNeg) => (!E.ok(v) || Math.abs(v) < 0.05 ? "flat" : (goodWhenNeg ? v < 0 : v > 0) ? "good" : "bad");
RENDER.lab = () => {
  const lab = st().lab || {}, s = R.stress;
  const rows = LAB.candidates.map((c) => ({ c, v: lab[c.id] })).filter((r) => r.v)
    .map((r) => ({ ...r, dw: r.v.w1 - r.v.w0, dc: (r.v.c1 - r.v.c0) * 100, dh: (r.v.h1 - r.v.h0) * 100 })).sort((a, b) => a.dw - b.dw);
  const on = new Set(activeAdded());
  let combo = "";
  if (on.size && R.btBase) {
    const cmp = E.compare(R.btBase, S.mode === "sel" ? R.btSel : R.btAll, S.h);
    combo = `<div class="stat-row">
      <div class="stat"><div class="l">Range width</div><div class="v">${fmt(cmp.a.width, 1)} → ${fmt(cmp.b.width, 1)} pts</div><div class="small delta ${dCls(cmp.b.width - cmp.a.width, true)}">${sgn(cmp.b.width - cmp.a.width, 1, " pts")}</div></div>
      <div class="stat"><div class="l">Return per year</div><div class="v">${pct(cmp.a.cagr)} → ${pct(cmp.b.cagr)}</div><div class="small delta ${dCls((cmp.b.cagr - cmp.a.cagr) * 100)}">${sgn((cmp.b.cagr - cmp.a.cagr) * 100, 1, " pts")}</div></div>
      <div class="stat"><div class="l">Calls direction right</div><div class="v">${pct(cmp.a.hit, 0)} → ${pct(cmp.b.hit, 0)}</div><div class="small">compared on the same ${cmp.a.months} months</div></div></div>`;
  }
  sec("lab").innerHTML = `<div class="col">${head("lab", 5)}<h2 class="sec-title" id="h-lab">Variable Lab</h2>${about("lab")}
    <div class="glass">
      <div class="card-h"><h2>A range that adapts to market stress ${tip("stress")}</h2>
        <label class="switch"><input type="checkbox" id="stressOn" ${S.stressOn ? "checked" : ""} aria-label="Use the stress-aware range"><span></span></label></div>
      <p class="cap">The forecast range is set by how wrong the model has been. This version scales it by how bumpy ${esc(S.target)} has been over the past year, so it's narrower in calm markets and wider in stormy ones.</p>
      ${s.scored ? `<div class="stat-row">
        <div class="stat"><div class="l">Today's range</div><div class="v">${fmt(2 * Z80 * s.sdNow, 0)} vs ${fmt(2 * Z80 * R.bt.oosErrSd, 0)} pts</div><div class="small">stress-aware vs fixed width</div></div>
        <div class="stat"><div class="l">Contained the result</div><div class="v">${pct(s.stress.coverage, 0)} vs ${pct(s.fixed.coverage, 0)}</div><div class="small">target is 80% ${tip("coverage")}</div></div>
        <div class="stat"><div class="l">Average width in tests</div><div class="v">${fmt(s.stress.avgWidth, 0)} vs ${fmt(s.fixed.avgWidth, 0)} pts</div><div class="small">narrower is sharper</div></div></div>
      <div class="fig" id="bandFig" style="min-height:300px"></div>
      <p class="cap">Cyan band: the stress-aware range given at the time. Dotted lines: the fixed range. Dots: what actually happened over the next ${hz()}. Both ranges only use misses that were already known at the time.</p>`
      : `<p class="empty">Not enough backtest history for ${esc(S.target)} to judge the stress-aware range yet.</p>`}
    </div>
    <div class="glass"><h2>Your Lab variables</h2>
      ${on.size ? `<div class="chips">${[...on].map((id) => `<span class="chip">${esc(nameOf(id))}</span>`).join("")}</div>
        <p class="cap">Combined effect on ${esc(S.target)}, ${hz()} ahead, vs. the standard inputs:</p>${combo}
        <button class="btn-plain" id="labReset">Remove all Lab variables</button>
        <p class="small">These are saved in this browser only. To make one a permanent model input for everyone, add its ID (for example <code>${esc([...on][0])}</code>) to <code>"promoted"</code> in config.json.</p>`
      : `<p class="cap">None yet. Switch on a candidate below to add it to the model. Everything on the page, including the forecast range, recalculates with it.</p>`}
    </div>
    <div class="glass"><h2>Which candidates tighten the range? ${tip("lab_width")}</h2>
      <p class="cap">Change in the honest 80% range width when each variable is added on its own (${esc(S.target)}, ${hz()} ahead, only-significant model). Left of zero = tighter. Most bars are tiny: that's the honest answer for most variables.</p>
      <div class="fig" id="labFig"></div></div>
    <div class="glass list">
      <div class="li lab-li lh"><span>Candidate</span><span class="n m">Range width</span><span class="n m">Return/yr</span><span class="n m">Calls right</span><span class="n">Add</span></div>
      ${rows.length ? rows.map((r) => `<div class="li lab-li">
        <span><span class="badge cat">${esc(r.c.category)}</span> <span class="nm">${esc(r.c.name)}</span>${r.v.p < D.select_p ? '<span class="badge in">Significant link</span>' : ""}
          <div class="small">${esc(r.c.plain)} Correlation ${fmt(r.v.r, 2)}, p ${fmt(r.v.p, 3)}, compared on ${r.v.m} months.</div></span>
        <span class="n m delta ${dCls(r.dw, true)}">${sgn(r.dw, 2, " pts")}</span>
        <span class="n m delta ${dCls(r.dc)}">${sgn(r.dc, 2, " pts")}</span>
        <span class="n m delta ${dCls(r.dh)}">${sgn(r.dh, 1, " pts")}</span>
        <span class="n"><label class="switch"><input type="checkbox" data-add="${esc(r.c.id)}" ${on.has(r.c.id) ? "checked" : ""} aria-label="Add ${esc(r.c.name)} to the model"><span></span></label></span></div>`).join("")
      : `<p class="empty">No Lab results for this ticker yet (it may be too new for a fair test).</p>`}
    </div></div>`;
  if (s.scored) {
    const b = s.band, x = b.map((r) => D.months[r.t]);
    plot("bandFig", [
      { x, y: b.map((r) => r.pred - Z80 * r.sdS), mode: "lines", line: { width: 0 }, showlegend: false, hoverinfo: "skip" },
      { x, y: b.map((r) => r.pred + Z80 * r.sdS), mode: "lines", line: { width: 0 }, fill: "tonexty", fillcolor: "rgba(63,230,255,.20)", name: "Stress-aware range", hoverinfo: "skip" },
      { x, y: b.map((r) => r.pred - Z80 * r.sdF), mode: "lines", line: { color: C.ink2, width: 1, dash: "dot" }, name: "Fixed range", hoverinfo: "skip" },
      { x, y: b.map((r) => r.pred + Z80 * r.sdF), mode: "lines", line: { color: C.ink2, width: 1, dash: "dot" }, showlegend: false, hoverinfo: "skip" },
      { x, y: b.map((r) => r.actual), mode: "markers", name: "What happened", marker: { size: 5, color: C.ink, line: { width: 0 } },
        customdata: b.map((r) => [sgn(r.pred - Z80 * r.sdS, 0), sgn(r.pred + Z80 * r.sdS, 0), sgn(r.pred - Z80 * r.sdF, 0), sgn(r.pred + Z80 * r.sdF, 0)]),
        hovertemplate: "%{x|%b %Y}: actual %{y:+.1f}%<br>stress-aware %{customdata[0]} to %{customdata[1]}<br>fixed %{customdata[2]} to %{customdata[3]}<extra></extra>" },
    ], { showlegend: true, legend: { orientation: "h", x: 0, y: 1.14 }, margin: { t: 34, r: 12, b: 32, l: 52 }, yaxis: { ticksuffix: "%", title: `Return over ${hz()}`, zeroline: true }, xaxis: { type: "date", showgrid: false } });
  }
  if (rows.length) {
    const bars = rows.slice().reverse();
    $("#labFig").style.minHeight = 50 + 26 * bars.length + "px";
    plot("labFig", [{ type: "bar", orientation: "h", x: bars.map((r) => r.dw), y: bars.map((r) => r.c.name),
      marker: { color: bars.map((r) => (r.dw < 0 ? C.up : C.down)) },
      customdata: bars.map((r) => [fmt(r.v.w0, 1), fmt(r.v.w1, 1), r.v.m]),
      hovertemplate: "%{y}<br>range width %{customdata[0]} → %{customdata[1]} pts (%{x:+.2f})<br>on %{customdata[2]} shared months<extra></extra>" }],
    { margin: { t: 4, r: 16, b: 36, l: 8 }, bargap: 0.3, xaxis: { title: "Change in 80% range width (points; negative = tighter)", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
  }
  $("#stressOn")?.addEventListener("change", (e) => { S.stressOn = e.target.checked; store.set("stressOn", S.stressOn); refresh(); });
  $("#labReset")?.addEventListener("click", () => { S.added = []; store.set("lab:added", S.added); refresh(); });
  $$("input[data-add]", sec("lab")).forEach((cb) => cb.addEventListener("change", () => {
    const id = cb.dataset.add;
    S.added = cb.checked ? [...new Set([...S.added, id])] : S.added.filter((x) => x !== id);
    store.set("lab:added", S.added);
    S.manualOn = false;
    refresh();
  }));
};

// ---------- Sources ----------
RENDER.sources = () => {
  const t = tgt();
  const link = (u, txt) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(txt)}</a>` : "—");
  const card = (title, sub, rows) => `<div class="glass src"><h3>${title}</h3><p class="cap">${sub}</p><dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl></div>`;
  const fredCard = (s, extra = "") => card(`${esc(s.name)}${extra}`, esc(s.plain), [
    ["Series", link(s.page_url, `${s.source} · ${s.id}`)], ["Published by", link(s.agency_url, s.agency)], ["How often", esc(s.frequency)],
    ["Transform", esc(s.transform_text)], ["Lag", plural(s.pub_lag_months, "month")],
    ["Latest raw", E.ok(s.latest_raw_value) ? `${fmt(s.latest_raw_value, 2)} (${esc(s.latest_raw_date)})` : esc(s.latest_raw_date || "—")],
    ["Pulled", esc(s.pulled_at_utc || "—")], ["Files", `${link(s.raw_file, "as downloaded")} · ${link(s.csv_url, "live")}`]]);
  sec("sources").innerHTML = `<div class="col">${head("sources", 6)}<h2 class="sec-title" id="h-sources">Where every number comes from</h2>${about("sources")}
    ${D.errors.length ? `<p class="err">The last refresh had problems: ${D.errors.map(esc).join("; ")}</p>` : ""}
    <p class="cap">Everything below was downloaded on ${esc(D.built_at_utc)}. Transforms ${tip("transform")} and publication lags ${tip("pub_lag")} are explained in the info buttons.</p>
    <div class="grid2">
    ${card(`${esc(t.symbol)} price`, "Adjusted close (includes dividends and splits), daily, turned into month-end values.", [
      ["Source", link(t.source_url, "Yahoo Finance (free, unofficial)")], ["Latest value", `$${fmt(t.latest_raw_value, 2)} on ${esc(t.last_obs)}`],
      ["History from", esc(t.first_obs)], ["Pulled", esc(t.pulled_at_utc)], ["Files", link(t.raw_file, "as downloaded")]])}
    ${D.series.map((s) => fredCard(s, s.is_input ? "" : ' <span class="badge out">cash for backtest</span>')).join("")}
    </div>
    ${LAB ? `<details class="more"><summary>Variable Lab sources (${LAB.candidates.length})</summary><div class="grid2">${LAB.candidates.filter((c) => !c.per_ticker).map((c) => fredCard(c, ' <span class="badge cat">Lab</span>')).join("")}</div></details>` : ""}
    </div>`;
};

// ---------- header: search, horizon, selectors, scroll-spy ----------
function workflowUrl() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/), repo = location.pathname.split("/").filter(Boolean)[0];
  return m && repo ? `https://github.com/${m[1]}/${repo}/actions/workflows/update.yml` : null;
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
    const url = workflowUrl();
    html += `<div class="addcard"><b>${esc(q.toUpperCase())} isn't tracked yet.</b> The site owner can add any Yahoo Finance ticker:
      <ol><li>Open ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">the update workflow on GitHub</a>` : "the repo's Actions tab, then “Update data and site”"}.</li>
      <li>Click <b>Run workflow</b>, type <b>${esc(q.toUpperCase())}</b> in “Tickers to add”, then click the green <b>Run workflow</b> button.</li>
      <li>Reload this page in about 5 minutes.</li></ol></div>`;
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
let activeSec = "overview", shownSec = null; // shownSec = the highlighted selector
function updateUrl() {
  history.replaceState(null, "", `${location.pathname}?t=${encodeURIComponent(S.target)}&h=${S.h}#${activeSec}`);
}
function buildSelectors() {
  $("#selectors").innerHTML = CFG.sections.map((s, i) => `<button data-sec="${s.id}" class="${i === 0 ? "on" : ""}"><span class="num">${String(i + 1).padStart(2, "0")}</span>${esc(s.label)}</button>`).join("");
  $("#selectors").onclick = (e) => { const b = e.target.closest("button"); if (b) goTo(b.dataset.sec); };
}
async function goTo(id, instant = false) {
  const el = sec(id); if (!el) return;
  // render every section up to the target first, so nothing above it grows mid-scroll and pushes it away
  const ids = CFG.sections.map((s) => s.id), upto = ids.slice(0, ids.indexOf(id) + 1);
  if (upto.includes("lab")) await loadLab();
  upto.forEach(renderSec);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const y = el.getBoundingClientRect().top + scrollY - $(".hdr").offsetHeight + 1;
  scrollTo({ top: y, behavior: instant || reduced ? "auto" : "smooth" });
}
function onProgress(p) {
  $("#charge").style.width = (p.global * 100).toFixed(2) + "%";
  document.documentElement.style.setProperty("--dim", String(p.dim));
  if (p.active !== shownSec) {
    activeSec = shownSec = p.active;
    $$("#selectors button").forEach((b) => {
      const on = b.dataset.sec === activeSec;
      b.classList.toggle("on", on);
      // scroll only the selector strip (scrollIntoView would cancel the page's own smooth scroll)
      if (on) { const nav = b.parentElement; nav.scrollLeft = Math.max(0, b.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2); }
    });
    if (D && tgt()) updateUrl();
  }
}

// ---------- startup ----------
async function init() {
  buildSelectors();
  $$(".sec").forEach((s) => s.classList.add("pending"));
  try { D = await fetch("data.json", { cache: "no-store" }).then((r) => r.json()); }
  catch (e) { sec("overview").innerHTML = `<div class="col"><div class="hero"><h1 class="ticker">Couldn't load the data</h1><p class="sub">Run the update workflow on GitHub, or python build.py locally.</p></div></div>`; sec("overview").classList.remove("pending"); return; }
  G = D.glossary;
  // deep links: ?t=AAPL&h=6#backtest, plus the older #AAPL/6 form
  const qs = new URLSearchParams(location.search), hash = decodeURIComponent(location.hash.slice(1));
  let sym = qs.get("t"), hh = +qs.get("h");
  const want = CFG.sections.some((s) => s.id === hash) ? hash : null;
  if (!want && hash.includes("/")) { const [a, b] = hash.split("/"); sym = a; hh = +b; }
  if (D.horizons.includes(hh)) S.h = hh;
  $("#q").placeholder = `Search ${D.targets.length} tickers or names`;
  $("#hzTip").innerHTML = tip("horizon");
  $("#horizons").innerHTML = D.horizons.map((h) => `<button data-h="${h}" class="${h === S.h ? "on" : ""}">${h} mo</button>`).join("");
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
  if (S.added.length) await loadLab(); // saved Lab variables are part of the model, so load them first
  if (want) activeSec = want;
  await selectTarget((sym || "SPY").toUpperCase());
  $$(".sec").forEach((s) => io.observe(s));
  PR.subscribe(onProgress);
  if (want) { renderSec(want); requestAnimationFrame(() => goTo(want, true)); }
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
