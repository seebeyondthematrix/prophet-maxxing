// ============================================================================
// "How it all fits together": a live flow diagram of the model, drawn as SVG.
//
// Reads left to right, one row per economic input:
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

  function render(host, m, onNav) {
    const n = m.inputs.length, rowH = 32, y0 = 80, W = 1240;
    const rowsBottom = y0 + n * rowH;
    const yMid = y0 + (n * rowH) / 2 - rowH / 2 + 8;
    const bandY = rowsBottom + 46, H = bandY + 150;
    const xS = 800, maxC = Math.max(0.05, ...m.inputs.filter((i) => i.used).map((i) => Math.abs(i.contrib || 0)));
    const out = [];

    out.push(`<defs><filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${VI}"/></marker></defs>`);

    // column headings (click to jump to the step that explains each one)
    const heads = [[10, "", "Source", "sources"], [80, "Step 2", "Measurement", "inputs"], [330, "Step 3", "How unusual", "unusual"],
      [462, "Step 4", "Luck test", "links"], [552, "Step 5", "Weight → push", "weights"], [xS - 26, "", "Add up", "weights"], [872, "Step 6", "Forecast", "forecast"], [1060, "", "Answer", "forecast"]];
    heads.forEach(([x, stp, t, nav]) => out.push(`<g data-nav="${nav}" data-tip="Jump to the step that explains this" style="cursor:pointer">
      ${stp ? `<text class="hd" x="${x}" y="30" style="fill:#3FE6FF">${esc(stp)}</text>` : ""}<text class="hd" x="${x}" y="46">${esc(t)}</text></g>`));
    out.push(`<line x1="10" x2="${W - 10}" y1="58" y2="58" stroke="rgba(148,178,220,.14)"/>`);

    // one row per input
    m.inputs.forEach((it, i) => {
      const y = y0 + i * rowH, cy = y + 10;
      const zc = Math.max(-3, Math.min(3, it.z ?? 0)), zx = 380 + zc * (50 / 3);
      const used = it.used;
      const why = used
        ? `<b>${esc(it.name)}</b><br>Today it is ${sg(it.z, 1)} typical swings from normal. Weight ${sg(it.weight, 2)} → pushes the forecast ${sg(it.contrib, 2)} points.`
        : m.mode === "sel"
          ? `<b>${esc(it.name)}</b><br>Failed the luck test (p = ${ok(it.p) ? it.p.toFixed(3) : "—"}; needs below ${m.selectP}), so the model ignores it.`
          : `<b>${esc(it.name)}</b><br>Weight set to zero.`;
      out.push(`<g class="row${used ? "" : " off"}" data-tip="${esc(why)}">`);
      out.push(`<rect x="10" y="${cy - 9}" width="58" height="18" rx="9" class="pill"/><text class="pill-t" x="39" y="${cy + 4}" text-anchor="middle">${esc(it.source)}</text>`);
      out.push(`<text class="nm" x="80" y="${cy + 5}">${esc(it.name.length > 30 ? it.name.slice(0, 29) + "…" : it.name)}</text>`);
      out.push(`<line class="trk" x1="330" x2="430" y1="${cy}" y2="${cy}"/><line x1="380" x2="380" y1="${cy - 6}" y2="${cy + 6}" stroke="rgba(148,178,220,.4)"/>`);
      if (ok(it.z)) out.push(`<circle cx="${zx.toFixed(1)}" cy="${cy}" r="5.5" fill="${used ? CY : "#0c1120"}" stroke="${used ? "#05070d" : "#8591A8"}" stroke-width="1.6"/>`);
      // luck-test gate
      if (m.mode === "sel" || !used) {
        out.push(`<circle cx="478" cy="${cy}" r="10" fill="${used ? "rgba(63,230,255,.16)" : "rgba(255,255,255,.04)"}" stroke="${used ? CY : "rgba(148,178,220,.35)"}"/>`);
        out.push(`<text x="478" y="${cy + 4.5}" text-anchor="middle" style="font-size:12px;font-weight:700;fill:${used ? CY : "#8591A8"}">${used ? "✓" : "✕"}</text>`);
        out.push(`<text x="494" y="${cy + 4}" style="font-size:11px">${ok(it.p) ? "p " + it.p.toFixed(2) : ""}</text>`);
      } else {
        out.push(`<text x="478" y="${cy + 4}" text-anchor="middle" style="font-size:11px">all in</text>`);
      }
      if (used) {
        const c = it.contrib || 0, col = c >= 0 ? CY : GO, w = 1.2 + 6 * Math.abs(c) / maxC;
        out.push(`<text x="552" y="${cy + 4}" style="font-variant-numeric:tabular-nums;fill:${col}">×${sg(it.weight, 2)}</text>`);
        out.push(`<text x="612" y="${cy + 4}" style="font-variant-numeric:tabular-nums;fill:#EAF0F8">= ${sg(c, 2)}</text>`);
        out.push(edge(`M672 ${cy} C 730 ${cy}, 730 ${yMid}, ${xS - 32} ${yMid}`, col, w, true));
      } else {
        out.push(`<text x="552" y="${cy + 4}">left out</text>`);
      }
      out.push(`</g>`);
    });

    // starting point -> add up -> forecast -> answer
    const sp = { x: xS - 62, y: Math.max(60, yMid - 120), w: 124, h: 50 };
    out.push(node(sp.x, sp.y, sp.w, sp.h, "Starting point", sg(m.intercept, 1, "%"), "",
      "The forecast when every input is exactly normal: roughly the ticker's average return over this horizon."));
    out.push(edge(`M${xS} ${sp.y + sp.h} L ${xS} ${yMid - 30}`, CY, 1.6, true));
    out.push(`<g class="node" data-tip="Adds the starting point and every input's push into one number."><circle cx="${xS}" cy="${yMid}" r="30"/>
      <text x="${xS}" y="${yMid + 9}" text-anchor="middle" style="font-size:26px;fill:#EAF0F8;font-weight:300">Σ</text></g>`);
    out.push(edge(`M${xS + 30} ${yMid} L 870 ${yMid}`, CY, 3, true));
    const fy = yMid - 34;
    out.push(node(872, fy, 160, 68, "Best guess", sg(m.exp, 1, "%"), `next ${m.h} months`,
      "Starting point plus every push. This is the single most likely number, but on its own it says nothing about how sure we are."));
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
    out.push(`<text class="hd" x="10" y="${b - 16}" data-nav="test" data-tip="Jump to the step that explains this">How the weights and the range are learned (from history only)</text>`);
    out.push(node(10, b, 170, 60, "Yahoo Finance", `${m.ticker} prices`, "daily, since the 1990s",
      "Daily closing prices (adjusted for dividends and splits), turned into month-end prices."));
    out.push(node(220, b, 180, 60, "Past returns", `${m.h}-month changes`, "what we try to predict",
      `For every past month: how much ${m.ticker} rose or fell over the following ${m.h} months.`));
    out.push(node(440, b, 200, 60, "Step 7 · Replay", `${m.months || "—"} forecasts`, "each made with past data only",
      "Goes month by month through history, refits the weights using only what was public then, and records each forecast and its miss."));
    out.push(node(680, b, 160, 60, "Step 8 · Miss size", ok(m.missSd) ? `±${m.missSd.toFixed(1)} pts` : "—", "from the replay",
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
