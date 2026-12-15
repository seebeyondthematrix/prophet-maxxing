// ============================================================================
// "How it all fits together": a live flow diagram of the model, drawn as SVG.
//
// Reads left to right, one row per theme of economic inputs (hover a row for each input):
//   source -> measurement -> how unusual today -> luck test -> weight -> push
//   -> add up -> forecast -> answer
// and underneath, the learning loop that sets the weights and the range:
//   prices -> past returns -> honest replay -> typical miss + current bumpiness -> range
//
// Everything reflects the current state of the page (ticker, horizon, model choice,
// Lab variables, stress-aware range). Hover or tap any part for a plain explanation;
// click a column heading to jump to the step that explains it.
// ============================================================================
(function () {
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ok = (v) => v !== null && v !== undefined && Number.isFinite(v);
  const sg = (v, d = 1, suf = "") => (ok(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) + suf : "—");
  const CY = "#3FE6FF", GO = "#E8B65A", VI = "#9475EE";

  function node(x, y, w, h, t1, t2, t3, tip, hot = false) {
    return `<g class="node${hot ? " hot" : ""}" data-tip="${esc(tip)}">
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/>
      <text class="t1" x="${x + 12}" y="${y + 18}">${esc(t1)}</text>
      ${t2 ? `<text class="t2" x="${x + 12}" y="${y + 38}">${esc(t2)}</text>` : ""}
      ${t3 ? `<text class="t3" x="${x + 12}" y="${y + 55}">${esc(t3)}</text>` : ""}</g>`;
  }
  // an edge plus, when active, a moving dash on top (the "current")
  function edge(d, color, width, active = true, opacity = 0.85) {
    return `<path class="edge" d="${d}" stroke="${color}" stroke-width="${width.toFixed(2)}" opacity="${opacity}"/>` +
      (active ? `<path class="edge flow" d="${d}" stroke="#fff" stroke-width="${Math.max(1, width * 0.45).toFixed(2)}" opacity=".55"/>` : "");
  }

  // Inputs are grouped into themes (one row each) so 37 inputs stay readable;
  // hovering a row lists every input in it with its own numbers.
  function groupRows(m) {
    const order = [], by = new Map();
    m.inputs.forEach((it) => {
      const k = it.theme || "Other";
      if (!by.has(k)) { by.set(k, []); order.push(k); }
      by.get(k).push(it);
    });
    const rank = (k) => { const i = (m.themeOrder || []).indexOf(k); return i < 0 ? 99 : i; };
    return order.sort((a, b) => rank(a) - rank(b)).map((k) => {
      const list = by.get(k), used = list.filter((i) => i.used);
      const push = used.reduce((t, i) => t + (ok(i.contrib) ? i.contrib : 0), 0);
      const srcs = [...new Set(list.map((i) => i.source))];
      return { name: k, list, used, push, srcs };
    });
  }

  function render(host, m, onNav) {
    const G = groupRows(m), n = G.length, rowH = 40, y0 = 80, W = 1240;
    const rowsBottom = y0 + n * rowH;
    const yMid = Math.max(y0 + 150, y0 + (n * rowH) / 2 - rowH / 2 + 10);
    const bandY = Math.max(rowsBottom, yMid + 90) + 46, H = bandY + 150;
    const xS = 800, maxC = Math.max(0.05, ...G.map((g) => Math.abs(g.push)));
    const out = [];

    out.push(`<defs><filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${VI}"/></marker></defs>`);

    // column headings (click to jump to the step that explains each one)
    const heads = [[10, "", "Source", "sources"], [92, "Signals", "Theme · inputs", "unusual"], [330, "Signals", "How unusual", "unusual"],
      [462, "Signals", "Luck test", "links"], [570, "Signals", "Combined push", "weights"], [xS - 26, "", "Add up", "weights"], [872, "Forecast", "Forecast", "intro"], [1060, "", "Answer", "intro"]];
    heads.forEach(([x, stp, t, nav]) => out.push(`<g data-nav="${nav}" data-tip="Jump to the page that explains this" style="cursor:pointer">
      ${stp ? `<text class="hd" x="${x}" y="30" style="fill:#3FE6FF">${esc(stp)}</text>` : ""}<text class="hd" x="${x}" y="46">${esc(t)}</text></g>`));
    out.push(`<line x1="10" x2="${W - 10}" y1="58" y2="58" stroke="rgba(148,178,220,.14)"/>`);

    // one row per theme
    G.forEach((g, i) => {
      const y = y0 + i * rowH, cy = y + 12, on = g.used.length > 0;
      const lines = g.list.map((it) => it.used
        ? `<span style="color:#3FE6FF">✓</span> ${esc(it.name)}: ${sg(it.z, 1)} swings from normal × weight ${sg(it.weight, 2)} = <b>${sg(it.contrib, 2)}</b>`
        : `<span style="color:#8591A8">✕</span> ${esc(it.name)}: ${m.mode === "sel" ? `failed the luck test (p ${ok(it.p) ? it.p.toFixed(2) : "—"})` : "weight zero"}`).join("<br>");
      const tipTxt = `<b>${esc(g.name)}</b> · ${g.used.length} of ${g.list.length} in use · combined push ${sg(g.push, 2)} points<br>${lines}`;
      out.push(`<g class="row${on ? "" : " off"}" data-tip="${esc(tipTxt)}">`);
      out.push(`<rect x="0" y="${y - 6}" width="${xS - 40}" height="${rowH - 4}" fill="transparent"/>`);
      const src = g.srcs.length > 1 ? `${g.srcs[0]} +${g.srcs.length - 1}` : g.srcs[0];
      out.push(`<rect x="10" y="${cy - 9}" width="70" height="18" rx="9" class="pill"/><text class="pill-t" x="45" y="${cy + 4}" text-anchor="middle">${esc(src)}</text>`);
      out.push(`<text class="nm" x="92" y="${cy + 1}">${esc(g.name)}</text>`);
      out.push(`<text x="92" y="${cy + 16}" style="font-size:11px">${g.list.length} input${g.list.length === 1 ? "" : "s"}${on ? ` · ${g.used.length} in use` : ""}</text>`);
      // every input as a dot on the "how unusual" track
      out.push(`<line class="trk" x1="330" x2="430" y1="${cy}" y2="${cy}"/><line x1="380" x2="380" y1="${cy - 6}" y2="${cy + 6}" stroke="rgba(148,178,220,.4)"/>`);
      g.list.forEach((it) => {
        if (!ok(it.z)) return;
        const zx = 380 + Math.max(-3, Math.min(3, it.z)) * (50 / 3);
        out.push(`<circle cx="${zx.toFixed(1)}" cy="${cy}" r="4.5" fill="${it.used ? CY : "#0c1120"}" stroke="${it.used ? "#05070d" : "#8591A8"}" stroke-width="1.4" opacity=".95"/>`);
      });
      // luck-test tally
      if (m.mode === "sel") {
        out.push(`<text x="462" y="${cy + 4}" style="font-size:12.5px;font-variant-numeric:tabular-nums"><tspan style="fill:${on ? CY : "#8591A8"};font-weight:700">✓ ${g.used.length}</tspan><tspan dx="10" style="fill:#8591A8">✕ ${g.list.length - g.used.length}</tspan></text>`);
      } else {
        out.push(`<text x="462" y="${cy + 4}" style="font-size:11px">${m.mode === "manual" ? "your weights" : "all in, shrunk"}</text>`);
      }
      if (on) {
        const col = g.push >= 0 ? CY : GO, w = 1.2 + 7 * Math.abs(g.push) / maxC;
        out.push(`<text x="570" y="${cy + 4}" style="font-variant-numeric:tabular-nums;fill:${col};font-weight:600">${sg(g.push, 2)} pts</text>`);
        out.push(edge(`M672 ${cy} C 730 ${cy}, 730 ${yMid}, ${xS - 32} ${yMid}`, col, w, true));
      } else {
        out.push(`<text x="570" y="${cy + 4}">left out</text>`);
      }
      out.push(`</g>`);
    });

    // required return -> add up -> forecast -> answer
    const sp = { x: xS - 62, y: Math.max(60, yMid - 120), w: 124, h: 50 };
    out.push(node(sp.x, sp.y, sp.w, sp.h, "Required return", sg(m.intercept, 1, "%"), "",
      "The forecast when every input is exactly normal: the safe Treasury rate plus the ticker's beta times the market's risk premium, over this horizon."));
    out.push(edge(`M${xS} ${sp.y + sp.h} L ${xS} ${yMid - 30}`, CY, 1.6, true));
    out.push(`<g class="node" data-tip="Adds the required return and every input's push into one number."><circle cx="${xS}" cy="${yMid}" r="30"/>
      <text x="${xS}" y="${yMid + 9}" text-anchor="middle" style="font-size:26px;fill:#EAF0F8;font-weight:300">Σ</text></g>`);
    out.push(edge(`M${xS + 30} ${yMid} L 870 ${yMid}`, CY, 3, true));
    const fy = yMid - 34;
    out.push(node(872, fy, 160, 68, "Best guess", sg(m.exp, 1, "%"), `next ${m.h} months`,
      "Required return plus every push. This is the single most likely number, but on its own it says nothing about how sure we are."));
    // answer
    const ay = yMid - 62, ah = 124;
    out.push(`<g class="node hot" data-tip="The full answer: best guess, the range it usually lands in, and the chance of a gain."><rect x="1060" y="${ay}" width="172" height="${ah}" rx="14"/>
      <text class="t1" x="1072" y="${ay + 20}">Answer</text>
      <text class="t2" x="1072" y="${ay + 42}">${esc(sg(m.exp, 1, "%"))}</text>
      <text class="t3" x="1072" y="${ay + 62}">Half the time: ${esc(sg(m.lo50, 0))} to ${esc(sg(m.hi50, 0, "%"))}</text>
      <text class="t3" x="1072" y="${ay + 80}">8 in 10: ${esc(sg(m.lo80, 0))} to ${esc(sg(m.hi80, 0, "%"))}</text>
      <text class="t3" x="1072" y="${ay + 98}">Chance of a gain: ${ok(m.probUp) ? Math.round(m.probUp * 100) + "%" : "—"}</text>
      <text class="t3" x="1072" y="${ay + 114}" style="fill:#8591A8;font-size:11px">${esc(m.ticker)}, ${m.h} months ahead</text></g>`);
    out.push(edge(`M1032 ${yMid} L 1060 ${yMid}`, CY, 3, true));

    // learning loop underneath
    const b = bandY;
    out.push(`<text class="hd" x="10" y="${b - 16}" data-nav="test" data-tip="Jump to the page that explains this">How the weights and the range are learned (from history only)</text>`);
    out.push(node(10, b, 170, 60, "Yahoo Finance", `${m.ticker} prices`, "daily, since the 1990s",
      "Daily closing prices (adjusted for dividends and splits), turned into month-end prices."));
    out.push(node(220, b, 180, 60, "Past returns", `${m.h}-month changes`, "what we try to predict",
      `For every past month: how much ${m.ticker} rose or fell over the following ${m.h} months.`));
    out.push(node(440, b, 200, 60, "Replay", `${m.months || "—"} forecasts`, "each made with past data only",
      "Goes month by month through history, refits the weights using only what was public then, and records each forecast and its miss."));
    out.push(node(680, b, 160, 60, "Miss size", ok(m.missSd) ? `±${m.missSd.toFixed(1)} pts` : "—", "from the replay",
      "How far off the replayed forecasts usually were. This sets the width of the range."));
    out.push(node(680, b + 74, 160, 60, "Bumpiness now", ok(m.gaugeNow) ? `${m.gaugeNow.toFixed(0)}% a year` : "—", m.stressOn ? (m.gaugeNote || "") : "not used (switched off)",
      "How much the price has been swinging day to day lately. Misses tend to be bigger when it's high, so the range widens; calmer means narrower."));
    out.push(node(880, b + 30, 152, 66, m.stressOn ? "Range (stress-aware)" : "Range (fixed)", ok(m.lo80) ? `${sg(m.lo80, 0)} to ${sg(m.hi80, 0, "%")}` : "—", "8 in 10 outcomes",
      m.stressOn ? "Typical miss, scaled by how bumpy the price is right now." : "Typical miss only (the stress-aware version is switched off)."));
    // loop arrows
    const L = (d) => `<path class="loop" d="${d}" marker-end="url(#arr)"/>`;
    out.push(L(`M180 ${b + 30} L 218 ${b + 30}`));
    out.push(L(`M400 ${b + 30} L 438 ${b + 30}`));
    out.push(L(`M640 ${b + 30} L 678 ${b + 30}`));
    out.push(L(`M310 ${b} C 310 ${b - 34}, 478 ${b - 20}, 478 ${rowsBottom - 12}`));
    out.push(`<text x="488" y="${rowsBottom + 6}" style="font-size:11px;fill:#B9A8F5">↑ past returns set the luck test and the weights</text>`);
    out.push(L(`M95 ${b + 60} L 95 ${b + 104} L 678 ${b + 104}`));
    out.push(L(`M840 ${b + 30} C 860 ${b + 30}, 860 ${b + 60}, 878 ${b + 60}`));
    if (m.stressOn) out.push(L(`M840 ${b + 104} C 860 ${b + 104}, 860 ${b + 66}, 878 ${b + 66}`));
    out.push(edge(`M1032 ${b + 63} C 1130 ${b + 63}, 1146 ${ay + ah + 40}, 1146 ${ay + ah + 2}`, CY, 2, true));

    host.innerHTML = `<svg class="dg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Flow diagram of how the forecast is built">${out.join("")}</svg>`;
    const svg = host.querySelector("svg");
    svg.querySelectorAll("[data-nav]").forEach((el) => el.addEventListener("click", (e) => { e.stopPropagation(); onNav?.(el.dataset.nav); }));
  }

  // one shared tooltip for the diagram
  function wireTips(host, tipEl) {
    const show = (e) => {
      const t = e.target.closest("[data-tip]");
      if (!t || !host.contains(t)) { tipEl.hidden = true; return; }
      tipEl.innerHTML = t.dataset.tip;
      tipEl.hidden = false;
      const x = Math.min(innerWidth - tipEl.offsetWidth - 12, e.clientX + 14), y = Math.min(innerHeight - tipEl.offsetHeight - 12, e.clientY + 14);
      tipEl.style.left = Math.max(8, x) + "px"; tipEl.style.top = Math.max(8, y) + "px";
    };
    host.addEventListener("mousemove", show);
    host.addEventListener("click", show);
    host.addEventListener("mouseleave", () => (tipEl.hidden = true));
    addEventListener("scroll", () => (tipEl.hidden = true), { passive: true });
  }

  window.Diagram = { render, wireTips };
})();
