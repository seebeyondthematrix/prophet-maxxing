{
const E = window.Engine;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (v, d = 1, suf = "") => (E.ok(v) ? v.toFixed(d) + suf : "—");
const sgn = (v, d = 1, suf = "%") => (E.ok(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) + suf : "—");
const pct = (v, d = 1) => (E.ok(v) ? (v < 0 ? "−" : "") + Math.abs(v * 100).toFixed(d) + "%" : "—");
const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

let D, G, R = null;
const T = {};
const S = { target: "SPY", h: 3, tab: "overview", mode: "sel", manualOn: false, range: "5Y", rc: null, nowPick: null };
try { S.mode = localStorage.getItem("mode") === "all" ? "all" : "sel"; } catch (e) { /* private mode */ }

const tip = (k) => (G && G[k] ? `<button type="button" class="tip" aria-label="${esc(G[k])}" data-tip="${esc(G[k])}">i</button>` : "");

// ---------- chart styling (palette checked for color-blind separation on white) ----------
const C = { blue: "#007AFF", orange: "#E86A00", purple: "#AF52DE", ink: "#1C1C1E", ink2: "#6C6C70", grid: "#E5E5EA", zero: "#C7C7CC", gray: "#8E8E93", band: "#F2F2F7" };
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
    hoverlabel: { font: { family: FONT, size: 13, color: C.ink }, bgcolor: "#FFFFFF", bordercolor: C.zero },
    legend: { orientation: "h", x: 0, y: 1.14, font: { size: 13 } },
  }, extra, { xaxis: axis(extra.xaxis), yaxis: axis(extra.yaxis) });
}
const plot = (id, data, lay) => Plotly.react(id, data, layout(lay), { displayModeBar: false, responsive: true });

// ---------- data helpers ----------
const nameOf = (id) => D.series.find((s) => s.id === id)?.name || id;
const meta = (id) => D.series.find((s) => s.id === id);
const tgt = () => T[S.target];
const st = () => tgt().stats[String(S.h)];
const Xcols = () => D.inputs.map((c) => D.X[c]);
const N = () => D.inputs.length;
const monthLabel = (m) => new Date(m + "-15").toLocaleString("en-US", { month: "short", year: "numeric" });
const hz = () => plural(S.h, "month");
function addMonths(ym, k) {
  const [y, m] = ym.split("-").map(Number), d = new Date(Date.UTC(y, m - 1 + k, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const curFit = () => (S.mode === "sel" ? st().fit_sel : st().fit);
const manualKey = () => `w:${S.target}:${S.h}`;
function loadManual() { try { return JSON.parse(localStorage.getItem(manualKey()) || "{}"); } catch (e) { return {}; } }
function manualWeights() { const saved = loadManual(), f = curFit(); return D.inputs.map((c) => (E.ok(saved[c]) ? saved[c] : f.weights[c])); }
const activeWeights = () => (S.manualOn ? manualWeights() : D.inputs.map((c) => curFit().weights[c]));
const inModel = (c) => (S.manualOn ? Math.abs(manualWeights()[D.inputs.indexOf(c)]) > 1e-9 : S.mode === "all" || st().selected.includes(c));
const pOf = (c) => st().corr.find((r) => r.series === c)?.p_value;
function latestOf(c) {
  const col = D.X[c]; let t = col.length - 1; while (t >= 0 && !E.ok(col[t])) t--;
  return { v: col[t], m: D.months[t] };
}

function compute() {
  const tg = tgt(), X = Xcols(), fit = curFit();
  const btSel = E.walkForward(X, tg.prices, D.cash_rate, S.h, D.ridge_alpha, 60, null, D.select_p);
  const btAll = E.walkForward(X, tg.prices, D.cash_rate, S.h, D.ridge_alpha);
  const btMine = S.manualOn ? E.walkForward(X, tg.prices, D.cash_rate, S.h, D.ridge_alpha, 60, { b0: fit.intercept, beta: manualWeights() }) : null;
  const bt = btMine || (S.mode === "sel" ? btSel : btAll);
  const errSd = E.ok(bt.oosErrSd) ? bt.oosErrSd : fit.resid_sd;
  return { btSel, btAll, btMine, bt, fc: E.forecast(X, fit.intercept, activeWeights(), errSd) };
}
const modelName = () => (S.manualOn ? "Your weights" : S.mode === "sel" ? "Model (significant inputs)" : "Model (all inputs)");

// ---------- "about this tab" cards ----------
const ABOUT = {
  overview: { t: "Start here", what: "A one-screen summary for the ticker you picked: what today's economy suggests for the months ahead, what's driving that, and how the same approach did in the past.",
    how: ["<b>Price and forecast</b>: the dark line is the past price. The dotted blue line is the model's best guess for the period ahead, and the blue shading is the range the result usually lands in.",
      "<b>What's pushing the forecast</b>: which economic inputs raise (blue) or lower (orange) today's guess.",
      "<b>The economy today</b>: how unusual each input is right now. Dots far from the middle are unusual.",
      "Use the search box to switch tickers, and <b>Look ahead</b> to change how many months ahead to predict."],
    watch: "Economic data explains only a small part of stock moves. Treat the forecast as a gentle tilt, not a prediction." },
  weights: { t: "What this tab shows", what: "The recipe behind the forecast: how much each economic input counts.",
    how: ["A <b>weight</b> is how many percentage points the forecast moves when that input is a typical amount above normal. Positive means higher values have been good for returns.",
      "<b>Only significant ones</b> (recommended) uses just the inputs whose link to returns passed a statistics test. The rest get a weight of zero. <b>All inputs</b> keeps everything but shrinks weak ones.",
      "Turn on <b>Use my own weights</b> to drag the sliders. Every chart on the page updates."],
    watch: "Weights picked after looking at the charts will make the backtest look better than it really would have been." },
  backtest: { t: "What this tab shows", what: "A replay of history. Each month the model only sees data that was public at the time, then either holds the ticker or parks the money in T-bills (cash), and we track how that went.",
    how: ["<b>Growth of $1</b>: what $1 would have become. Higher at the right edge = more money.",
      "<b>Drops from the peak</b>: how far each line fell from its last high. Shallower dips = a smoother ride.",
      "Blue uses only significant inputs, purple uses every input, orange simply buys and holds."],
    watch: "Past results don't guarantee future ones. FRED provides revised data, which flatters backtests a little." },
  corr: { t: "What this tab shows", what: "Which economic inputs have moved together with this ticker's later returns, and how reliable each link is.",
    how: ["<b>Bars</b>: correlation from −1 to +1. Longer = stronger link. Solid bars passed the significance test. Faded bars could easily be luck.",
      "<b>Lead/lag map</b>: does the input from several months earlier line up with returns? Stronger color = stronger link.",
      "<b>Is it stable?</b>: the link measured over rolling 5-year windows. If it keeps flipping above and below zero, don't trust it much."],
    watch: "Correlation isn't cause and effect. With 11 inputs, about one in 20 tests will look significant by luck alone." },
  now: { t: "What this tab shows", what: "Where each economic input stands today compared with its own history since " + "2000" + ".",
    how: ["Dots near 0 are normal. Right of 0 = higher than usual, left = lower. Beyond ±2 is rare.",
      "Filled blue dots are inputs the model currently uses, hollow dots are left out.",
      "Pick an input below to see its full history. The dotted line is its average."],
    watch: "'Unusual' doesn't mean 'bad'. Whether a high reading helps or hurts depends on the input and the ticker." },
  sources: { t: "What this tab shows", what: "Where every number comes from, so you can check it yourself.",
    how: ["Each input links to its source page (FRED or NOAA) and to the agency that publishes it.",
      "<b>As downloaded</b> is the exact file this site pulled. <b>Live</b> fetches today's version from the source.",
      "<b>Lag</b> is how many months the model waits before using a number, because that's how long it takes to be published."],
    watch: null },
};
function about(k) {
  const a = ABOUT[k]; let open = true;
  try { open = localStorage.getItem("about:" + k) !== "closed"; } catch (e) { /* ignore */ }
  return `<details class="about" data-about="${k}" ${open ? "open" : ""}><summary><span class="ico">i</span>${esc(a.t)}</summary><div class="body">
    <p>${a.what}</p><ul>${a.how.map((x) => `<li>${x}</li>`).join("")}</ul>${a.watch || k === "sources" ? `<p class="watch">${esc(a.watch || G.revisions)}</p>` : ""}</div></details>`;
}
document.addEventListener("toggle", (e) => {
  const d = e.target; if (!d.dataset?.about) return;
  try { localStorage.setItem("about:" + d.dataset.about, d.open ? "open" : "closed"); } catch (err) { /* ignore */ }
}, true);

// ---------- rendering ----------
const RENDER = {};
let dirty = new Set();
const panel = (k) => $(`[data-panel="${k}"]`);
function refresh() { R = compute(); renderHeader(); dirty = new Set(Object.keys(RENDER)); renderTab(S.tab); }
function renderTab(k) { if (!dirty.has(k)) return; dirty.delete(k); RENDER[k](); }

function renderHeader() {
  const t = tgt();
  $("#title").textContent = `${t.symbol}`;
  $("#subtitle").textContent = `${t.label} · ${t.group_name} · last close $${fmt(t.latest_raw_value, 2)} (${t.last_obs || ""})`;
  document.title = `${t.symbol} · Econ vs. Markets`;
  history.replaceState(null, "", `#${encodeURIComponent(S.target)}/${S.h}`);
}

const usedList = () => D.inputs.filter(inModel);
function usedSentence() {
  if (S.manualOn) return "Using your own weights from the Weights tab.";
  if (S.mode === "all") return `The model uses all ${N()} inputs, with weak ones shrunk toward zero.`;
  const u = st().selected;
  if (!u.length) return `None of the ${N()} inputs passed the significance test for ${esc(S.target)} over ${hz()}, so the forecast is simply its long-run average return.`;
  return `The model uses the ${plural(u.length, "input")} (of ${N()}) that passed the significance test: ${u.map((c) => esc(nameOf(c))).join(", ")}.`;
}

RENDER.overview = () => {
  const el = panel("overview"), t = tgt(), fc = R.fc, bt = R.bt, has = bt.rows.length > 0;
  el.innerHTML = about("overview") + `
    <div class="card">
      <p class="lead">Over the next ${hz()}, today's economic data points to <span class="num ${cls(fc.exp)}">${sgn(fc.exp)}</span> for ${esc(t.symbol)}.</p>
      <p class="cap">${E.ok(fc.lo) ? `In past tests, results landed between <b>${sgn(fc.lo, 0)}</b> and <b>${sgn(fc.hi, 0)}</b> about 4 times out of 5. ` : ""}${usedSentence()}</p>
    </div>
    <div class="tiles">
      ${tile("Best guess", sgn(fc.exp), `next ${hz()}`, "expected", cls(fc.exp))}
      ${tile("Likely range", E.ok(fc.lo) ? `${sgn(fc.lo, 0)} to ${sgn(fc.hi, 0)}` : "—", "80% of past outcomes", "range")}
      ${tile("Chance of a gain", pct(fc.probUp, 0), "based on past forecast misses", "prob_up")}
      ${tile("Past test: per year", has ? pct(bt.strategy.cagr) : "—", has ? `vs ${pct(bt.buyHold.cagr)} just holding` : "not enough history yet", "backtest")}
    </div>
    <div class="card">
      <div class="card-h"><h2>Price and forecast ${tip("expected")}</h2>
        <div class="seg small" id="rangeSeg">${["5Y", "10Y", "All"].map((r) => `<button data-r="${r}" class="${r === S.range ? "on" : ""}">${r}</button>`).join("")}</div></div>
      <div class="fig" id="heroFig"></div>
      <p class="cap">Month-end price, adjusted for dividends and splits. The shaded cone covers the next ${hz()}.</p>
    </div>
    <div class="grid2">
      <div class="card"><h2>What's pushing the forecast ${tip("contribution")}</h2>
        <p class="cap">Blue raises today's guess, orange lowers it. Starting point (all inputs normal): ${sgn(curFit().intercept)}.</p><div class="fig" id="pushFig"></div></div>
      <div class="card"><h2>The economy today ${tip("zscore")}</h2>
        <p class="cap">How unusual each input is now. The gray band is the normal range.</p><div class="fig" id="ecoFig"></div></div>
    </div>
    <div class="card"><div class="card-h"><h2>How this approach did in the past ${tip("backtest")}</h2><button class="btn-plain" data-go="backtest">Details ›</button></div>
      <div class="fig" id="miniBt"></div></div>`;
  $("#rangeSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.range = b.dataset.r; $$("#rangeSeg button").forEach((x) => x.classList.toggle("on", x === b)); drawHero(); };
  drawHero(); drawPush("pushFig"); drawEco("ecoFig"); drawGrowth("miniBt", false);
};
const tile = (l, v, s, k, c = "") => `<div class="tile"><div class="l">${esc(l)} ${tip(k)}</div><div class="v ${c}">${esc(v)}</div><div class="s">${esc(s)}</div></div>`;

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
      { x: [m0, m1], y: [p0, hi], mode: "lines", line: { width: 0 }, fill: "tonexty", fillcolor: "rgba(0,122,255,0.16)", hoverinfo: "skip" });
  }
  data.push({ x: [m0, m1], y: [p0, p0 * (1 + fc.exp / 100)], mode: "lines+markers", line: { color: C.blue, width: 2, dash: "dot" },
    marker: { size: [0, 10], color: C.blue, line: { color: "#fff", width: 2 } },
    hovertemplate: `Best guess for %{x|%b %Y}: $%{y:,.2f} (${sgn(fc.exp)})<extra></extra>` });
  plot("heroFig", data, {
    margin: { t: 8, r: 70, b: 32, l: 56 },
    xaxis: { type: "date", range: [x0, addMonths(m1, Math.max(2, Math.round(S.h / 2)))], showgrid: false },
    yaxis: { range: [ymin - pad, ymax + pad], tickprefix: "$" },
    annotations: [{ x: m1, y: p0 * (1 + fc.exp / 100), text: `<b>${sgn(fc.exp)}</b>`, showarrow: false, xanchor: "left", xshift: 8, font: { color: C.blue, size: 14 } }],
  });
}

function drawPush(id) {
  const w = activeWeights(), fc = R.fc;
  const items = D.inputs.map((c, j) => ({ c, v: fc.contrib[j], z: fc.z[j], w: w[j] })).filter((i) => Math.abs(i.w) > 1e-9 && E.ok(i.v))
    .sort((a, b) => Math.abs(a.v) - Math.abs(b.v));
  const el = $("#" + id);
  if (!items.length) { Plotly.purge(el); el.style.minHeight = "0"; el.innerHTML = `<p class="empty">No input is in the model right now, so nothing is pushing the forecast away from the long-run average.</p>`; return; }
  el.innerHTML = ""; el.style.minHeight = 50 + 38 * items.length + "px";
  plot(id, [{ type: "bar", orientation: "h", x: items.map((i) => i.v), y: items.map((i) => nameOf(i.c)),
    marker: { color: items.map((i) => (i.v >= 0 ? C.blue : C.orange)), line: { color: "#fff", width: 1 } },
    customdata: items.map((i) => [i.v >= 0 ? "raises" : "lowers", Math.abs(i.v).toFixed(2), sgn(i.z, 1, "")]),
    hovertemplate: "%{y}<br>%{customdata[0]} the guess by %{customdata[1]} points<br>how unusual now: %{customdata[2]}<extra></extra>" }],
  { margin: { t: 4, r: 16, b: 36, l: 8 }, bargap: 0.35, xaxis: { title: "Points added to the forecast", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
}

function drawEco(id) {
  const fc = R.fc;
  const items = D.inputs.map((c, j) => ({ c, z: fc.z[j], used: inModel(c), last: latestOf(c) })).filter((i) => E.ok(i.z)).sort((a, b) => a.z - b.z);
  const mk = (used) => {
    const s = items.filter((i) => i.used === used);
    return { x: s.map((i) => i.z), y: s.map((i) => nameOf(i.c)), mode: "markers", name: used ? "Used by the model" : "Left out",
      marker: { size: 13, color: used ? C.blue : "#FFFFFF", line: { color: used ? "#FFFFFF" : C.gray, width: 2 } },
      customdata: s.map((i) => [fmt(i.last.v, 2), meta(i.c).transform_text.toLowerCase(), monthLabel(i.last.m), i.z > 0 ? "above" : "below"]),
      hovertemplate: "<b>%{y}</b><br>%{x:.1f} typical moves %{customdata[3]} normal<br>latest: %{customdata[0]} (%{customdata[1]}), %{customdata[2]}<extra></extra>" };
  };
  const lim = Math.max(3, Math.ceil(Math.max(...items.map((i) => Math.abs(i.z)))) + 0.3);
  $("#" + id).style.minHeight = 80 + 34 * items.length + "px";
  plot(id, [mk(true), mk(false)], {
    showlegend: true, legend: { orientation: "h", x: 0, y: 1.0, yanchor: "bottom" }, margin: { t: 28, r: 16, b: 36, l: 8 },
    xaxis: { range: [-lim, lim], zeroline: true, zerolinewidth: 1.5, title: "Lower than usual  ←  0 = normal  →  higher than usual", dtick: 1 },
    yaxis: { showgrid: true, categoryorder: "array", categoryarray: items.map((i) => nameOf(i.c)) },
    shapes: [{ type: "rect", xref: "x", yref: "paper", x0: -1, x1: 1, y0: 0, y1: 1, fillcolor: C.band, line: { width: 0 }, layer: "below" }],
  });
}

function growthTraces(full) {
  const tr = [], line = (bt, name, color, dash, key = "gS") => ({ x: bt.rows.map((r) => D.months[r.t]), y: bt.rows.map((r) => r[key]), name, mode: "lines",
    line: { color, width: 2, dash }, hovertemplate: `%{x|%b %Y}: $1 → $%{y:.2f}<extra>${esc(name)}</extra>` });
  if (full) {
    tr.push(line(R.btSel, "Only significant inputs", C.blue), line(R.btAll, "All inputs", C.purple));
    if (R.btMine) tr.push(line(R.btMine, "Your weights", C.ink, "dash"));
  } else tr.push(line(R.bt, modelName(), C.blue));
  const ref = R.btSel.rows.length ? R.btSel : R.bt;
  tr.push(line(ref, `Just hold ${S.target}`, C.orange, undefined, "gB"));
  return tr;
}
function drawGrowth(id, full) {
  const el = $("#" + id);
  if (!R.bt.rows.length) { Plotly.purge(el); el.style.minHeight = "0"; el.innerHTML = `<p class="empty">${esc(S.target)} doesn't have enough price history yet for an honest backtest (it needs about 8 years).</p>`; return; }
  el.innerHTML = "";
  plot(id, growthTraces(full), { showlegend: true, margin: { t: 34, r: 12, b: 32, l: 52 }, hovermode: "x unified",
    yaxis: { type: "log", title: "Growth of $1 (log scale)", tickprefix: "$", dtick: "D2", tickformat: ".2~f" }, xaxis: { type: "date", showgrid: false } });
}

RENDER.weights = () => {
  const el = panel("weights"), s = st(), mw = manualWeights(), fitW = D.inputs.map((c) => curFit().weights[c]);
  const usedPct = (j) => (R.btSel.rows.length ? R.btSel.rows.filter((r) => r.used.includes(j)).length / R.btSel.rows.length : NaN);
  const k = s.selected.length;
  el.innerHTML = about("weights") + `
    <div class="card">
      <h2>Which inputs should the model use? ${tip("selection")}</h2>
      <div class="seg" id="modeSeg" style="margin:10px 0 6px"><button data-mode="sel" class="${S.mode === "sel" ? "on" : ""}">Only significant ones</button><button data-mode="all" class="${S.mode === "all" ? "on" : ""}">All inputs</button></div>
      <p class="cap">${S.mode === "sel"
        ? `An input is used only if its link to ${esc(S.target)}'s returns over the next ${hz()} passed the usual test (p below ${D.select_p}). Right now <b>${k} of ${N()}</b> pass. In the backtest the test is redone every month on past data only.`
        : `Every input gets a weight. Instead of dropping weak inputs, ridge regression ${tip("ridge")} shrinks their weights toward zero.`}</p>
      <p class="cap">Past test, per year: <b>${pct(R.btSel.strategy.cagr)}</b> with only significant inputs vs <b>${pct(R.btAll.strategy.cagr)}</b> with all inputs (just holding: ${pct(R.btSel.buyHold.cagr)}).</p>
      <div class="toggle-row"><div><b>Use my own weights</b><div class="small">Drag the sliders below. Saved only in this browser.</div></div>
        <label class="switch"><input type="checkbox" id="manualOn" ${S.manualOn ? "checked" : ""} aria-label="Use my own weights"><span></span></label></div>
      <button class="btn-plain" id="resetW">Reset my weights to the fitted ones</button>
    </div>
    <div class="card"><h2>${S.manualOn ? "Your weights" : "Fitted weights"} ${tip("weight")}</h2>
      <p class="cap">Points added to the ${hz()} forecast when the input is one typical move above normal. Blue = higher values have been good for returns, orange = bad. Fit on ${curFit().months} months, explains ${pct(curFit().r_squared)} of the ups and downs ${tip("r_squared")}.</p>
      <div class="fig" id="wFig"></div></div>
    <div class="card list">
      <div class="li wli lh"><span>Input</span><span>${S.manualOn ? "Your weight" : "Slider (turn on 'Use my own weights')"}</span><span class="n fw">Fitted</span><span class="n">p-value ${tip("p_value")}</span></div>
      ${D.inputs.map((c, j) => {
        const f = fitW[j], lim = Math.max(3, Math.ceil(Math.max(...fitW.map(Math.abs)) * 2 + 1)), on = inModel(c), up = usedPct(j);
        return `<div class="li wli"><span>${esc(nameOf(c))}<span class="badge ${on ? "in" : "out"}">${on ? "In model" : "Left out"}</span>
            ${S.mode === "sel" && !S.manualOn && E.ok(up) ? `<div class="small">used in ${Math.round(up * 100)}% of backtest months ${j === 0 ? tip("used_pct") : ""}</div>` : ""}</span>
          <span style="display:flex;gap:10px;align-items:center"><input type="range" min="${-lim}" max="${lim}" step="0.05" value="${mw[j]}" data-c="${esc(c)}" ${S.manualOn ? "" : "disabled"} aria-label="Weight for ${esc(nameOf(c))}">
            <output id="o_${esc(c)}" class="n ${cls(mw[j])}" style="min-width:3.6em">${S.manualOn ? sgn(mw[j], 2, "") : ""}</output></span>
          <span class="n fw">${sgn(f, 2, "")}</span><span class="n">${fmt(pOf(c), 3)}</span></div>`;
      }).join("")}
    </div>
    <p class="cap">Heads up: weights picked after looking at history make the backtest look better than it really would have been.</p>`;
  const w = activeWeights(), items = D.inputs.map((c, j) => ({ c, w: w[j] })).sort((a, b) => a.w - b.w);
  $("#wFig").style.minHeight = 50 + 32 * items.length + "px";
  plot("wFig", [{ type: "bar", orientation: "h", x: items.map((i) => i.w), y: items.map((i) => nameOf(i.c)),
    marker: { color: items.map((i) => (Math.abs(i.w) < 1e-9 ? C.zero : i.w > 0 ? C.blue : C.orange)) },
    hovertemplate: "%{y}: %{x:+.2f} points per typical move<extra></extra>" }],
  { margin: { t: 4, r: 16, b: 36, l: 8 }, bargap: 0.35, xaxis: { title: "Weight (points per typical move)", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
  $("#modeSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; S.mode = b.dataset.mode; try { localStorage.setItem("mode", S.mode); } catch (err) { /* ignore */ } refresh(); };
  $("#manualOn").onchange = (e) => { S.manualOn = e.target.checked; refresh(); };
  $("#resetW").onclick = () => { try { localStorage.removeItem(manualKey()); } catch (err) { /* ignore */ } refresh(); };
  $$("input[type=range]", el).forEach((r) => {
    r.oninput = () => { $(`#o_${CSS.escape(r.dataset.c)}`).textContent = sgn(+r.value, 2, ""); };
    r.onchange = () => { const saved = loadManual(); saved[r.dataset.c] = +r.value; try { localStorage.setItem(manualKey(), JSON.stringify(saved)); } catch (err) { /* ignore */ } refresh(); };
  });
};

RENDER.backtest = () => {
  const el = panel("backtest");
  if (!R.bt.rows.length) { el.innerHTML = about("backtest") + `<div class="card"><p class="empty">${esc(S.target)} doesn't have enough price history for an honest backtest (it needs about 8 years: 3 to learn what "normal" is, then 5 to fit).</p></div>`; return; }
  const cols = [["Only significant", R.btSel], ["All inputs", R.btAll]].concat(R.btMine ? [["Your weights", R.btMine]] : []);
  const row = (l, f, hold, k) => `<tr><td>${esc(l)} ${k ? tip(k) : ""}</td>${cols.map(([, b]) => `<td class="n">${f(b)}</td>`).join("")}<td class="n">${hold}</td></tr>`;
  const b0 = R.btSel.rows.length ? R.btSel : R.bt;
  el.innerHTML = about("backtest") + `
    <div class="card"><h2>Growth of $1 ${tip("growth")}</h2>
      <p class="cap">From ${monthLabel(D.months[b0.rows[0].t])}. Each month the model chose ${esc(S.target)} or T-bills using only data public at the time.</p>
      <div class="fig" id="btFig" style="min-height:360px"></div></div>
    <div class="card"><h2>Drops from the peak ${tip("drawdown_chart")}</h2>
      <p class="cap">The deeper the dip, the more painful the ride.</p><div class="fig" id="ddFig" style="min-height:240px"></div></div>
    <div class="card"><h2>Scorecard</h2><div class="scroll"><table><thead><tr><th></th>${cols.map(([n]) => `<th class="n">${esc(n)}</th>`).join("")}<th class="n">Just hold ${esc(S.target)}</th></tr></thead><tbody>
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
    </tbody></table></div></details></div>`;
  drawGrowth("btFig", true);
  const dd = (bt, key, name, color, dash) => {
    let peak = 1; const y = bt.rows.map((r) => { peak = Math.max(peak, r[key]); return (r[key] / peak - 1) * 100; });
    return { x: bt.rows.map((r) => D.months[r.t]), y, name, mode: "lines", line: { color, width: 2, dash }, hovertemplate: `%{x|%b %Y}: %{y:.1f}% below peak<extra>${esc(name)}</extra>` };
  };
  const tr = [dd(R.btSel, "gS", "Only significant inputs", C.blue), dd(R.btAll, "gS", "All inputs", C.purple)];
  if (R.btMine) tr.push(dd(R.btMine, "gS", "Your weights", C.ink, "dash"));
  tr.push(dd(b0, "gB", `Just hold ${S.target}`, C.orange));
  plot("ddFig", tr, { showlegend: true, hovermode: "x unified", margin: { t: 34, r: 12, b: 32, l: 52 }, yaxis: { ticksuffix: "%", title: "Below last high" }, xaxis: { type: "date", showgrid: false } });
};

RENDER.corr = () => {
  const el = panel("corr"), y = E.fwd(tgt().prices, S.h), rows = st().corr.slice().sort((a, b) => a.correlation - b.correlation);
  el.innerHTML = about("corr") + `
    <div class="card"><h2>Link with the next ${hz()} of ${esc(S.target)} ${tip("correlation")}</h2>
      <p class="cap">Solid bars passed the significance test (p below ${D.select_p}) ${tip("p_value")}. Faded bars could easily be luck.</p>
      <div class="fig" id="corrFig"></div>
      <details class="more"><summary>Show as a table</summary><div class="scroll"><table><thead><tr><th>Input</th><th class="n">Correlation</th><th class="n">R² ${tip("r_squared")}</th><th class="n">p-value</th><th class="n">Months</th></tr></thead><tbody>
      ${rows.slice().reverse().map((r) => `<tr><td>${esc(nameOf(r.series))}${r.p_value < D.select_p ? '<span class="badge in">Significant</span>' : ""}</td><td class="n">${fmt(r.correlation, 2)}</td><td class="n">${pct(r.r_squared)}</td><td class="n">${fmt(r.p_value, 3)}</td><td class="n">${r.months}</td></tr>`).join("")}
      </tbody></table></div></details></div>
    <div class="grid2">
      <div class="card"><h2>Lead/lag map ${tip("lag")}</h2><p class="cap">Columns are how many months earlier the input was measured. Blue = moves with returns, orange = against.</p><div class="fig" id="lagFig"></div></div>
      <div class="card"><h2>Is the link stable? ${tip("rolling")}</h2>
        <label class="pick">Input <select id="rcPick">${D.inputs.map((c) => `<option value="${esc(c)}" ${c === S.rc ? "selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
        <div class="fig" id="rcFig"></div></div>
    </div>`;
  $("#corrFig").style.minHeight = 50 + 32 * rows.length + "px";
  plot("corrFig", [{ type: "bar", orientation: "h", x: rows.map((r) => r.correlation), y: rows.map((r) => nameOf(r.series)),
    marker: { color: rows.map((r) => `rgba(${r.correlation >= 0 ? "0,122,255" : "232,106,0"},${r.p_value < D.select_p ? 1 : 0.3})`) },
    customdata: rows.map((r) => [fmt(r.p_value, 3), r.p_value < D.select_p ? "passes the test" : "could be luck"]),
    hovertemplate: "%{y}: correlation %{x:.2f}<br>p = %{customdata[0]} (%{customdata[1]})<extra></extra>" }],
  { margin: { t: 4, r: 16, b: 36, l: 8 }, bargap: 0.35, xaxis: { title: "Correlation (−1 to +1)", zeroline: true, zerolinewidth: 1.5 }, yaxis: { showgrid: false } });
  const z = D.inputs.map((c) => E.lagCorr(D.X[c], y, 12));
  $("#lagFig").style.minHeight = 90 + 30 * D.inputs.length + "px";
  plot("lagFig", [{ type: "heatmap", z, x: [...Array(13).keys()], y: D.inputs.map(nameOf), zmin: -0.5, zmax: 0.5, xgap: 2, ygap: 2,
    colorscale: [[0, C.orange], [0.5, "#F2F2F7"], [1, C.blue]],
    hovertemplate: "%{y}, measured %{x} months earlier: correlation %{z:.2f}<extra></extra>", colorbar: { thickness: 10, outlinewidth: 0, tickfont: { size: 11, color: C.ink2 } } }],
  { margin: { t: 4, r: 8, b: 40, l: 8 }, xaxis: { title: "Months earlier", dtick: 1, showgrid: false }, yaxis: { autorange: "reversed", showgrid: false } });
  S.rc = S.rc || D.inputs[0];
  const drawRc = () => {
    const rc = E.rollingCorr(D.X[S.rc], y, D.months, 60);
    plot("rcFig", [{ x: rc.x, y: rc.y, mode: "lines", line: { color: C.blue, width: 2 }, hovertemplate: "5 years to %{x|%b %Y}: %{y:.2f}<extra></extra>" }],
      { yaxis: { title: "Rolling 5-year correlation", range: [-1.05, 1.05], zeroline: true, zerolinewidth: 1.5 }, xaxis: { type: "date", showgrid: false } });
  };
  $("#rcPick").onchange = (e) => { S.rc = e.target.value; drawRc(); };
  drawRc();
};

RENDER.now = () => {
  const el = panel("now");
  S.nowPick = S.nowPick || D.inputs[0];
  const stats = D.inputs.map((c) => {
    const col = D.X[c], vals = col.filter(E.ok), z = E.ffill(E.fullZ(col), 2), f = E.ffill(col, 2);
    let t = col.length - 1; while (t >= 0 && !E.ok(f[t])) t--;
    const latest = f[t], below = vals.filter((v) => v <= latest).length;
    return { c, latest, avg: vals.reduce((a, b) => a + b, 0) / vals.length, z: z[t], p: (below / vals.length) * 100, m: D.months[t] };
  });
  el.innerHTML = about("now") + `
    <div class="card"><h2>How unusual is each input today? ${tip("zscore")}</h2><p class="cap">Gray band = normal range (within one typical move of average).</p><div class="fig" id="ecoFig2"></div></div>
    <div class="card"><h2>History</h2>
      <label class="pick">Input <select id="nowPick">${D.inputs.map((c) => `<option value="${esc(c)}" ${c === S.nowPick ? "selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
      <div class="fig" id="nowFig"></div><p class="cap" id="nowCap"></p></div>
    <div class="card"><h2>The numbers</h2><div class="scroll"><table><thead><tr><th>Input</th><th class="n">Latest</th><th>Usable from</th><th class="n">Average since ${esc(D.analysis_start.slice(0, 4))}</th><th class="n">How unusual</th><th class="n">Percentile ${tip("percentile")}</th></tr></thead><tbody>
      ${stats.map((s) => `<tr><td>${esc(nameOf(s.c))}<div class="small">${esc(meta(s.c).transform_text)}</div></td><td class="n">${fmt(s.latest, 2)}</td><td>${monthLabel(s.m)}</td><td class="n">${fmt(s.avg, 2)}</td><td class="n">${sgn(s.z, 2, "")}</td><td class="n">${fmt(s.p, 0)}</td></tr>`).join("")}
    </tbody></table></div></div>`;
  drawEco("ecoFig2");
  const draw = () => {
    const c = S.nowPick, m = meta(c), vals = D.X[c].filter(E.ok), avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    plot("nowFig", [{ x: D.months, y: D.X[c], mode: "lines", line: { color: C.blue, width: 2 }, connectgaps: true, hovertemplate: "%{x|%b %Y}: %{y:.2f}<extra></extra>" }],
      { yaxis: { title: m.transform_text.length > 40 ? m.transform_text.slice(0, 38) + "…" : m.transform_text }, xaxis: { type: "date", showgrid: false },
        shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: avg, y1: avg, line: { dash: "dot", color: C.ink2, width: 1.5 } }],
        annotations: [{ xref: "paper", x: 0, y: avg, text: "average", showarrow: false, yshift: 10, xanchor: "left", font: { color: C.ink2, size: 12 } }] });
    $("#nowCap").innerHTML = `${esc(m.plain)} ${m.hint ? esc(m.hint) + " " : ""}Source: ${esc(m.agency)} via <a href="${esc(m.page_url)}" target="_blank" rel="noopener">${esc(m.source)} (${esc(m.id)})</a>.`;
  };
  $("#nowPick").onchange = (e) => { S.nowPick = e.target.value; draw(); };
  draw();
};

RENDER.sources = () => {
  const el = panel("sources"), t = tgt();
  const link = (u, txt) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(txt)}</a>` : "—");
  const card = (title, sub, rows) => `<div class="card src"><h3>${title}</h3><p class="cap">${sub}</p><dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl></div>`;
  el.innerHTML = about("sources") + `
    ${D.errors.length ? `<p class="err">The last refresh had problems: ${D.errors.map(esc).join("; ")}</p>` : ""}
    <p class="cap">Everything below was downloaded on ${esc(D.built_at_utc)}. Transforms ${tip("transform")} and publication lags ${tip("pub_lag")} are explained in the info buttons.</p>
    <div class="grid2">
    ${card(`${esc(t.symbol)} price`, "Adjusted close (includes dividends and splits), daily, turned into month-end values.", [
      ["Source", link(t.source_url, "Yahoo Finance (free, unofficial)")], ["Latest value", `$${fmt(t.latest_raw_value, 2)} on ${esc(t.last_obs)}`],
      ["History from", esc(t.first_obs)], ["Pulled", esc(t.pulled_at_utc)], ["Files", link(t.raw_file, "as downloaded")]])}
    ${D.series.map((s) => card(`${esc(s.name)}${s.is_input ? "" : " <span class=\"badge out\">cash for backtest</span>"}`, esc(s.plain), [
      ["Series", link(s.page_url, `${s.source} · ${s.id}`)], ["Published by", link(s.agency_url, s.agency)], ["How often", esc(s.frequency)],
      ["Transform", esc(s.transform_text)], ["Lag", plural(s.pub_lag_months, "month")], ["Latest raw", `${fmt(s.latest_raw_value, 2)} (${esc(s.latest_raw_date)})`],
      ["Pulled", esc(s.pulled_at_utc)], ["Files", `${link(s.raw_file, "as downloaded")} · ${link(s.csv_url, "live")}`]])).join("")}
    </div>`;
};

// ---------- search ----------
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
    const order = Object.values(D.groups), groups = ql ? [["Matches", list]] : order.map((g) => [g, list.filter((t) => t.group_name === g)]).filter(([, l]) => l.length);
    let i = 0;
    for (const [g, l] of groups) {
      html += `<div class="grp">${esc(g)}</div>` + l.map((t) => `<button role="option" data-sym="${esc(t.symbol)}" data-i="${i++}"><b>${esc(t.symbol)}</b><span class="nm">${esc(t.label)}</span>${t.symbol === S.target ? '<span class="cur">Showing</span>' : ""}</button>`).join("");
    }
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
async function choose(sym) {
  openResults(false); $("#q").value = ""; $("#q").blur();
  await selectTarget(sym);
}
async function selectTarget(sym) {
  if (!D.targets.some((t) => t.symbol === sym)) sym = "SPY";
  if (!T[sym]) {
    $("#title").textContent = sym; $("#subtitle").textContent = "Loading…";
    const r = await fetch(`t/${encodeURIComponent(sym)}.json`, { cache: "no-store" });
    T[sym] = await r.json();
  }
  S.target = sym; S.manualOn = false;
  refresh();
}

// ---------- startup ----------
async function init() {
  try {
    const r = await fetch("data.json", { cache: "no-store" });
    D = await r.json();
  } catch (e) {
    $("#title").textContent = "Couldn't load the data";
    $("#subtitle").textContent = "Run the update workflow on GitHub, or python build.py locally.";
    return;
  }
  G = D.glossary;
  ABOUT.now.what = `Where each economic input stands today compared with its own history since ${D.analysis_start.slice(0, 4)}.`;
  const run = workflowUrl();
  $("#refreshLink").innerHTML = `<span class="small">Updated ${esc(D.built_at_utc)}</span>${run ? ` · <a href="${esc(run)}" target="_blank" rel="noopener">Refresh</a>` : ""}`;
  $("#q").placeholder = `Search ${D.targets.length} tickers or names`;
  $("#hzTip").innerHTML = tip("horizon");
  const [hs, hh] = decodeURIComponent(location.hash.slice(1)).split("/");
  if (D.horizons.includes(+hh)) S.h = +hh;
  $("#horizons").innerHTML = D.horizons.map((h) => `<button data-h="${h}" class="${h === S.h ? "on" : ""}">${h} mo</button>`).join("");
  $("#horizons").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    S.h = +b.dataset.h; S.manualOn = false; $$("#horizons button").forEach((x) => x.classList.toggle("on", x === b)); refresh();
  };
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
  $("#results").onmousedown = (e) => e.preventDefault(); // keep focus while clicking
  $("#results").onclick = (e) => { const b = e.target.closest("button[data-sym]"); if (b) choose(b.dataset.sym); };
  document.addEventListener("click", (e) => { if (!e.target.closest("#searchBox")) openResults(false); });
  $("#tabs").onclick = (e) => { const b = e.target.closest("button"); if (b) goTab(b.dataset.tab); };
  document.addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); if (g) goTab(g.dataset.go); });
  await selectTarget(hs ? hs.toUpperCase() : "SPY");
}
function goTab(k) {
  S.tab = k;
  $$("#tabs button").forEach((x) => x.classList.toggle("on", x.dataset.tab === k));
  $$(".panel").forEach((p) => p.classList.toggle("on", p.dataset.panel === k));
  renderTab(k);
  window.scrollTo({ top: 0 });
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
