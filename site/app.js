{
const E = window.Engine;
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (v, d = 1, suf = "") => (E.ok(v) ? v.toFixed(d) + suf : "—");
const sgn = (v, d = 1, suf = "%") => (E.ok(v) ? (v > 0 ? "+" : "") + v.toFixed(d) + suf : "—");
const pct = (v, d = 1) => (E.ok(v) ? (v * 100).toFixed(d) + "%" : "—");
const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
let D, G;
const tip = (k) => `<button type="button" class="tip" aria-label="${esc(G[k])}" data-tip="${esc(G[k])}">?</button>`;
const S = { group: "fund", target: "SPY", h: 3, tab: "forecast", manualOn: false };

const dark = () => matchMedia("(prefers-color-scheme: dark)").matches;
const layout = (extra = {}) => Object.assign({
  margin: { t: 10, r: 10, b: 40, l: 56 }, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
  font: { family: "Inter, sans-serif", size: 13, color: dark() ? "#e8ecf8" : "#0b0f1c" },
  xaxis: { gridcolor: dark() ? "#232a3f" : "#e6e9f2" }, yaxis: { gridcolor: dark() ? "#232a3f" : "#e6e9f2", zerolinecolor: "#8892a8" },
  legend: { orientation: "h", y: 1.1 }, hoverlabel: { font: { family: "Inter" } },
}, extra);
const plot = (el, data, lay) => Plotly.react(el, data, layout(lay), { displayModeBar: false, responsive: true });

const nameOf = (id) => D.series.find((s) => s.id === id)?.name || id;
const tgt = () => D.targets.find((t) => t.symbol === S.target);
const st = () => D.stats[S.target][String(S.h)];
const Xcols = () => D.inputs.map((c) => D.X[c]);
const monthLabel = (m) => new Date(m + "-15").toLocaleString("en-US", { month: "short", year: "numeric" });

function manualKey() { return `w:${S.target}:${S.h}`; }
function manualWeights() {
  const fit = st().fit; let saved = {};
  try { saved = JSON.parse(localStorage.getItem(manualKey()) || "{}"); } catch (e) { saved = {}; }
  return D.inputs.map((c) => (E.ok(saved[c]) ? saved[c] : fit.weights[c]));
}
function activeWeights() { return S.manualOn ? manualWeights() : D.inputs.map((c) => st().fit.weights[c]); }

function compute() {
  const px = tgt().prices, fit = st().fit;
  const fitted = E.walkForward(Xcols(), px, D.cash_rate, S.h, D.ridge_alpha);
  const bt = S.manualOn ? E.walkForward(Xcols(), px, D.cash_rate, S.h, D.ridge_alpha, 60, { b0: fit.intercept, beta: manualWeights() }) : fitted;
  const errSd = E.ok(bt.oosErrSd) ? bt.oosErrSd : fit.resid_sd;
  const fc = E.forecast(Xcols(), fit.intercept, activeWeights(), errSd);
  return { bt, fc };
}

function renderAll() {
  const t = tgt(), R = compute();
  const asOf = monthLabel(D.months[R.fc.t]);
  $("#headline").textContent = `Next ${S.h} month${S.h > 1 ? "s" : ""} for ${t.symbol}: the economy points to ${sgn(R.fc.exp)}`;
  $("#kpis").innerHTML = [
    ["Expected return", sgn(R.fc.exp), `${t.label}, using data through ${asOf}`, "expected"],
    ["80% range", `${sgn(R.fc.lo, 0)} to ${sgn(R.fc.hi, 0)}`, "from past forecast misses", "range"],
    ["Chance of a gain", pct(R.fc.probUp, 0), S.manualOn ? "with your weights" : "with fitted weights", "prob_up"],
    ["Backtest vs. holding", `${pct(R.bt.strategy.cagr)} vs ${pct(R.bt.buyHold.cagr)}`, `a year, worst drop ${pct(R.bt.strategy.mdd, 0)} vs ${pct(R.bt.buyHold.mdd, 0)}`, "backtest"],
  ].map(([l, v, s, k]) => `<div class="kpi"><div class="l">${esc(l)} ${tip(k)}</div><div class="v">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join("");
  renderForecast(R); renderWeights(); renderBacktest(R); renderCorr(); renderNow(); renderSources();
}

function renderForecast(R) {
  const el = $('[data-panel="forecast"]');
  const items = D.inputs.map((c, j) => ({ c, v: R.fc.contrib[j], z: R.fc.z[j] })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  el.innerHTML = `<h2>What's driving it ${tip("contribution")}</h2>
    <p class="lede">Each bar is weight × how unusual the input is today. Green pushes the forecast up, orange pulls it down. Baseline when everything is average: ${sgn(st().fit.intercept, 2)}.</p>
    <div class="fig" id="fcFig"></div>
    <div class="scroll"><table><thead><tr><th>Input</th><th class="n">How unusual now (z) ${tip("zscore")}</th><th class="n">Weight ${tip("weight")}</th><th class="n">Push (pts)</th></tr></thead><tbody>
    ${items.map((i) => `<tr><td>${esc(nameOf(i.c))}</td><td class="n">${fmt(i.z, 2)}</td><td class="n">${fmt(activeWeights()[D.inputs.indexOf(i.c)], 2)}</td><td class="n ${cls(i.v)}">${sgn(i.v, 2, "")}</td></tr>`).join("")}
    </tbody></table></div>`;
  const rev = items.slice().reverse();
  $("#fcFig").style.minHeight = 60 + 34 * items.length + "px";
  plot("fcFig", [{ type: "bar", orientation: "h", x: rev.map((i) => i.v), y: rev.map((i) => nameOf(i.c)),
    marker: { color: rev.map((i) => (i.v > 0 ? "#178a63" : "#d4502a")) },
    hovertemplate: "%{y}: %{x:+.2f} percentage points<extra></extra>" }],
    { margin: { t: 10, r: 10, b: 40, l: 190 }, xaxis: { title: "Push on expected return (percentage points)", zeroline: true } });
}

function renderWeights() {
  const el = $('[data-panel="weights"]'), fit = st().fit, mw = manualWeights();
  el.innerHTML = `<h2>Under the hood: how much each input counts ${tip("weight")}</h2>
    <p class="lede">Fitted on ${fit.months} months since ${esc(D.analysis_start)} with ridge caution ${D.ridge_alpha} ${tip("ridge")}. Fit R² ${pct(fit.r_squared)} ${tip("r_squared")}. Turn on your own weights to drag the sliders; every number on the page updates.</p>
    <label class="switch"><input type="checkbox" id="manualOn" ${S.manualOn ? "checked" : ""}> Use my own weights</label>
    <button class="btn" id="resetW">Reset to fitted</button>
    <div class="note" style="margin:12px 0">Careful: weights picked after looking at history will make the backtest look better than it really would have been.</div>
    <div class="wrow" style="font-weight:600"><span>Input</span><span>Your weight</span><span class="n fw">Fitted</span><span class="n">t-stat ${tip("t_stat")}</span></div>
    ${D.inputs.map((c, j) => {
      const f = fit.weights[c], lim = Math.max(3, Math.ceil(Math.abs(f) * 2 + 1));
      return `<div class="wrow"><span>${esc(nameOf(c))} <output id="o_${esc(c)}" class="${cls(mw[j])}">${sgn(mw[j], 2, "")}</output></span>
        <input type="range" min="${-lim}" max="${lim}" step="0.05" value="${mw[j]}" data-c="${esc(c)}" ${S.manualOn ? "" : "disabled"} aria-label="Weight for ${esc(nameOf(c))}">
        <span class="n fw">${sgn(f, 2, "")}</span><span class="n">${fmt(fit.t_stats[c], 1)}</span></div>`;
    }).join("")}`;
  $("#manualOn").onchange = (e) => { S.manualOn = e.target.checked; renderAll(); };
  $("#resetW").onclick = () => { try { localStorage.removeItem(manualKey()); } catch (e) {} renderAll(); };
  el.querySelectorAll("input[type=range]").forEach((r) => {
    r.oninput = () => { $(`#o_${r.dataset.c}`).textContent = sgn(+r.value, 2, ""); };
    r.onchange = () => {
      let saved = {}; try { saved = JSON.parse(localStorage.getItem(manualKey()) || "{}"); } catch (e) {}
      saved[r.dataset.c] = +r.value;
      try { localStorage.setItem(manualKey(), JSON.stringify(saved)); } catch (e) {}
      renderAll();
    };
  });
}

function renderBacktest(R) {
  const el = $('[data-panel="backtest"]'), bt = R.bt;
  if (!bt.rows.length) { el.innerHTML = "<p>Not enough history for a backtest.</p>"; return; }
  const row = (l, a, b, k) => `<tr><td>${esc(l)} ${k ? tip(k) : ""}</td><td class="n">${a}</td><td class="n">${b}</td></tr>`;
  el.innerHTML = `<h2>Would this have worked? ${tip("backtest")}</h2>
    <p class="lede">Growth of $1 from ${monthLabel(D.months[bt.rows[0].t])}. Each month the model only used data that was public at the time${S.manualOn ? " (here with your fixed weights)" : ""}, then chose ${esc(S.target)} or T-bills.</p>
    <div class="fig" id="btFig"></div>
    <div class="scroll"><table><thead><tr><th></th><th class="n">Model strategy</th><th class="n">Just hold ${esc(S.target)}</th></tr></thead><tbody>
    ${row("Annual return", pct(bt.strategy.cagr), pct(bt.buyHold.cagr), "cagr")}
    ${row("Volatility", pct(bt.strategy.vol), pct(bt.buyHold.vol), "volatility")}
    ${row("Sharpe ratio", fmt(bt.strategy.sharpe, 2), fmt(bt.buyHold.sharpe, 2), "sharpe")}
    ${row("Worst drawdown", pct(bt.strategy.mdd), pct(bt.buyHold.mdd), "drawdown")}
    ${row("Direction hit rate", pct(bt.hitRate, 0), "—", "hit_rate")}
    ${row("Time invested", pct(bt.invested, 0), "100%")}
    ${row("Months", bt.rows.length, bt.rows.length)}
    </tbody></table></div>
    <details><summary>Month-by-month decisions</summary><div class="scroll"><table><thead><tr><th>Month</th><th class="n">Predicted</th><th class="n">Actual (${S.h} mo)</th><th>Held</th><th class="n">Month return</th></tr></thead><tbody>
    ${bt.rows.slice().reverse().map((r) => `<tr><td>${monthLabel(D.months[r.t])}</td><td class="n">${sgn(r.pred)}</td><td class="n">${sgn(r.actual)}</td><td>${r.pos ? esc(S.target) : "T-bills"}</td><td class="n ${cls(r.strat)}">${sgn(r.strat)}</td></tr>`).join("")}
    </tbody></table></div></details>`;
  const x = bt.rows.map((r) => D.months[r.t]);
  plot("btFig", [
    { x, y: bt.rows.map((r) => r.gS), name: "Model strategy", line: { color: "#1240e0", width: 2.5 }, hovertemplate: "%{x|%b %Y}: $1 grew to $%{y:.2f}<extra>Model</extra>" },
    { x, y: bt.rows.map((r) => r.gB), name: `Just hold ${S.target}`, line: { color: "#ff7a1a", width: 2 }, hovertemplate: "%{x|%b %Y}: $1 grew to $%{y:.2f}<extra>Hold</extra>" },
  ], { yaxis: { type: "log", title: "Growth of $1 (log scale)" } });
}

function renderCorr() {
  const el = $('[data-panel="corr"]'), y = E.fwd(tgt().prices, S.h);
  const rows = st().corr;
  el.innerHTML = `<h2>Does each input line up with the next ${S.h} month${S.h > 1 ? "s" : ""} of ${esc(S.target)}?</h2>
    <div class="scroll"><table><thead><tr><th>Input</th><th class="n">Correlation ${tip("correlation")}</th><th class="n">R² ${tip("r_squared")}</th><th class="n">p-value ${tip("p_value")}</th><th class="n">Months</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(nameOf(r.series))}</td><td class="n ${cls(r.correlation)}">${fmt(r.correlation, 2)}</td><td class="n">${pct(r.r_squared)}</td><td class="n">${fmt(r.p_value, 3)}${r.p_value < 0.05 ? " ✓" : ""}</td><td class="n">${r.months}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="grid2" style="margin-top:22px">
      <div><h3>Lead/lag map ${tip("lag")}</h3><div class="fig" id="lagFig"></div></div>
      <div><h3>Is the relationship stable? ${tip("rolling")}</h3>
        <label>Input <select id="rcPick">${D.inputs.map((c) => `<option value="${esc(c)}" ${c === S.rc ? "selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
        <div class="fig" id="rcFig"></div></div></div>`;
  const z = D.inputs.map((c) => E.lagCorr(D.X[c], y, 12));
  $("#lagFig").style.minHeight = 90 + 30 * D.inputs.length + "px";
  plot("lagFig", [{ type: "heatmap", z, x: [...Array(13).keys()], y: D.inputs.map(nameOf), zmin: -0.5, zmax: 0.5, colorscale: [[0, "#d4502a"], [0.5, dark() ? "#1b2238" : "#f3f4f8"], [1, "#178a63"]],
    hovertemplate: "%{y}, measured %{x} months earlier: correlation %{z:.2f}<extra></extra>", colorbar: { thickness: 10 } }],
    { margin: { t: 10, r: 10, b: 44, l: 170 }, xaxis: { title: "Months earlier", dtick: 1 }, yaxis: { autorange: "reversed" } });
  S.rc = S.rc || D.inputs[0];
  const drawRc = () => {
    const rc = E.rollingCorr(D.X[S.rc], y, D.months, 60);
    plot("rcFig", [{ x: rc.x, y: rc.y, line: { color: "#1240e0" }, hovertemplate: "5 years to %{x|%b %Y}: %{y:.2f}<extra></extra>" }],
      { yaxis: { title: "Rolling 5-year correlation", range: [-1.05, 1.05] }, shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 0, y1: 0, line: { color: "#8892a8" } }] });
  };
  $("#rcPick").onchange = (e) => { S.rc = e.target.value; drawRc(); };
  drawRc();
}

function renderNow() {
  const el = $('[data-panel="now"]');
  S.nowPick = S.nowPick || D.inputs[0];
  const stats = D.inputs.map((c) => {
    const col = D.X[c], vals = col.filter(E.ok), z = E.ffill(E.fullZ(col), 2), f = E.ffill(col, 2);
    let t = col.length - 1; while (t >= 0 && !E.ok(f[t])) t--;
    const latest = f[t], below = vals.filter((v) => v <= latest).length;
    return { c, latest, avg: vals.reduce((a, b) => a + b, 0) / vals.length, z: z[t], p: (below / vals.length) * 100, m: D.months[t] };
  });
  const sMeta = (c) => D.series.find((s) => s.id === c);
  el.innerHTML = `<h2>Where each input sits today vs. its own history</h2>
    <div class="scroll"><table><thead><tr><th>Input</th><th class="n">Latest</th><th>Usable from</th><th class="n">Average since ${esc(D.analysis_start.slice(0, 4))}</th><th class="n">How unusual (z) ${tip("zscore")}</th><th class="n">Percentile ${tip("percentile")}</th></tr></thead><tbody>
    ${stats.map((s) => `<tr><td>${esc(nameOf(s.c))}<br><small style="color:var(--mute)">${esc(sMeta(s.c).transform_text)}</small></td><td class="n">${fmt(s.latest, 2)}</td><td>${monthLabel(s.m)}</td><td class="n">${fmt(s.avg, 2)}</td><td class="n ${cls(s.z)}">${fmt(s.z, 2)}</td><td class="n">${fmt(s.p, 0)}</td></tr>`).join("")}
    </tbody></table></div>
    <label style="margin-top:18px">Chart <select id="nowPick">${D.inputs.map((c) => `<option value="${esc(c)}" ${c === S.nowPick ? "selected" : ""}>${esc(nameOf(c))}</option>`).join("")}</select></label>
    <div class="fig" id="nowFig"></div><p class="lede" id="nowCap"></p>`;
  const draw = () => {
    const c = S.nowPick, m = sMeta(c), vals = D.X[c].filter(E.ok), avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    plot("nowFig", [{ x: D.months, y: D.X[c], line: { color: "#1240e0" }, connectgaps: true, hovertemplate: "%{x|%b %Y}: %{y:.2f}<extra></extra>" }],
      { yaxis: { title: m.transform_text }, shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: avg, y1: avg, line: { dash: "dot", color: "#ff7a1a" } }],
        annotations: [{ xref: "paper", x: 0, y: avg, text: "average", showarrow: false, yshift: 10, xanchor: "left", font: { color: "#ff7a1a" } }] });
    $("#nowCap").innerHTML = `Source: ${esc(m.agency)}, FRED series <a href="${esc(m.fred_url)}">${esc(m.id)}</a>. ${esc(m.plain)}`;
  };
  $("#nowPick").onchange = (e) => { S.nowPick = e.target.value; draw(); };
  draw();
}

function renderSources() {
  const el = $('[data-panel="sources"]'), t = tgt();
  const link = (u, txt) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(txt)}</a>` : "—");
  el.innerHTML = `<h2>Where every number comes from</h2>
    <p class="lede">Every input below links to its FRED page, the agency that publishes it, and the exact file this site downloaded on ${esc(D.built_at_utc)}.</p>
    ${D.errors.length ? `<p class="err">Last refresh had problems: ${D.errors.map(esc).join("; ")}</p>` : ""}
    <div class="scroll"><table><thead><tr><th>Input</th><th>FRED ID</th><th>Original source</th><th>Frequency</th><th>Transform ${tip("transform")}</th><th class="n">Lag (mo) ${tip("pub_lag")}</th><th class="n">Latest raw value</th><th>Latest obs.</th><th>Pulled</th><th>Files</th></tr></thead><tbody>
    ${D.series.map((s) => `<tr><td>${esc(s.name)}${s.is_input ? "" : " <small>(cash for backtest)</small>"}<br><small style="color:var(--mute)">${esc(s.plain)}</small></td>
      <td>${link(s.fred_url, s.id)}</td><td>${link(s.agency_url, s.agency)}</td><td>${esc(s.frequency)}</td><td>${esc(s.transform_text)}</td>
      <td class="n">${s.pub_lag_months}</td><td class="n">${fmt(s.latest_raw_value, 2)}</td><td>${esc(s.latest_raw_date)}</td><td>${esc(s.pulled_at_utc)}</td>
      <td>${link(s.raw_file, "as downloaded")} · ${link(s.csv_url, "live")}</td></tr>`).join("")}
    <tr><td>${esc(t.symbol)} price<br><small style="color:var(--mute)">Adjusted close (includes dividends and splits), month-end</small></td><td>—</td>
      <td>${link(t.source_url, "Yahoo Finance (free, unofficial)")}</td><td>Daily</td><td>Forward % return</td><td class="n">0</td>
      <td class="n">${fmt(t.latest_raw_value, 2)}</td><td>${esc(t.last_obs)}</td><td>${esc(t.pulled_at_utc)}</td><td>${link(t.raw_file, "as downloaded")}</td></tr>
    </tbody></table></div>
    <p class="note" style="margin-top:16px">${esc(G.revisions)}</p>`;
}

function populateTargets() {
  const list = D.targets.filter((t) => (S.group === "stock" ? t.group === "stock" : t.group !== "stock"));
  if (!list.some((t) => t.symbol === S.target)) S.target = list[0]?.symbol;
  $("#target").innerHTML = list.map((t) => `<option value="${esc(t.symbol)}" ${t.symbol === S.target ? "selected" : ""}>${esc(t.symbol)} · ${esc(t.label)}</option>`).join("");
}

function repoLinks() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/), repo = location.pathname.split("/").filter(Boolean)[0];
  return m && repo ? `https://github.com/${m[1]}/${repo}/actions/workflows/update.yml` : null;
}

async function init() {
  try {
    const r = await fetch("data.json", { cache: "no-store" });
    D = await r.json();
  } catch (e) {
    $("#headline").textContent = "Couldn't load data.json. Run the update workflow, or python build.py locally.";
    return;
  }
  G = D.glossary;
  const run = repoLinks();
  $("#meta").innerHTML = `Data refreshed ${esc(D.built_at_utc)} · ${D.inputs.length} economic inputs from FRED · prices from Yahoo Finance` +
    (run ? ` · <a href="${esc(run)}" target="_blank" rel="noopener">Refresh now (Run workflow)</a>` : "");
  $("#horizons").innerHTML = D.horizons.map((h) => `<button data-h="${h}" class="${h === S.h ? "on" : ""}">${h} mo</button>`).join("");
  $("#hzTip").innerHTML = tip("horizon");
  populateTargets();
  document.querySelectorAll("[data-group]").forEach((b) => (b.onclick = () => {
    S.group = b.dataset.group; document.querySelectorAll("[data-group]").forEach((x) => x.classList.toggle("on", x === b));
    populateTargets(); renderAll();
  }));
  $("#target").onchange = (e) => { S.target = e.target.value; renderAll(); };
  $("#horizons").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    S.h = +b.dataset.h; $("#horizons").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); renderAll();
  };
  $("#tabs").onclick = (e) => {
    const b = e.target.closest("button"); if (!b) return;
    S.tab = b.dataset.tab;
    $("#tabs").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("on", p.dataset.panel === S.tab));
    window.dispatchEvent(new Event("resize"));
  };
  renderAll();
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
