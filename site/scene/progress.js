// ============================================================================
// Page flicking + scroll-progress store (the single source the header, the page
// transitions and the 3D scene read).
//
// Two layouts:
//  * "pinned" (wide, tall-enough screens): every page sticks under the header for a
//    stretch of scrolling (its "dwell"). Pages overlap by one screen, so as one page
//    fades up and out, the next rises into the same spot. Only opacity and transform
//    change, which the browser does on the GPU.
//  * "flow" (phones, short windows, or a page too tall to pin): pages scroll normally
//    and each fades in as it arrives and out as it leaves the top.
//
// State:  story 0 -> 1 (3D scene), global 0 -> 1 (header charge meter),
//         active page id, its chapter and side, and per-page progress s.
// ============================================================================
(function () {
  const cfg = window.SCENE_CONFIG;
  const root = document.documentElement;
  const state = { global: 0, story: 0, active: cfg.pages[0].id, chapter: cfg.pages[0].chapter, side: cfg.pages[0].side, pages: {}, mode: "flow" };
  const subs = new Set();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let queued = false, hdr = 100, vh = innerHeight, pinH = 600, D = 600, pages = [];
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  // Decide the layout and set the sizes the CSS uses.
  function layout() {
    vh = innerHeight;
    const h = document.querySelector(".hdr");
    hdr = h ? h.offsetHeight : 100;
    pinH = vh - hdr;
    D = Math.round(vh * cfg.dwell);
    root.style.setProperty("--hdr", hdr + "px");
    root.style.setProperty("--pinH", pinH + "px");
    root.style.setProperty("--dwell", D + "px");
    pages = cfg.pages.map((p) => ({ ...p, el: document.getElementById(p.id) })).filter((p) => p.el);
    // pin only if the screen is wide enough and every page's content fits
    let fits = innerWidth >= 900 && vh >= 620;
    if (fits) {
      root.dataset.layout = "pinned";
      for (const p of pages) {
        const c = p.el.querySelector(".copy");
        if (!c) continue;
        p.el.classList.remove("dense");
        if (c.scrollHeight > pinH - 12) p.el.classList.add("dense");     // first try a tighter version
        if (c.scrollHeight > pinH - 12) { fits = false; break; }          // still too tall: plain scrolling
      }
    }
    if (!fits) pages.forEach((p) => p.el.classList.remove("dense"));
    state.mode = fits ? "pinned" : "flow";
    root.dataset.layout = state.mode;
    queue();
  }

  function measure() {
    queued = false;
    const max = Math.max(1, root.scrollHeight - vh);
    state.global = clamp(scrollY / max);
    let active = pages[0];
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i], r = p.el.getBoundingClientRect();
      let s, fin, fout;
      if (state.mode === "pinned") {
        // s = 0 when the page pins under the header, 1 when it's about to leave
        s = (hdr - r.top) / D;
        fin = i === 0 ? 1 : smooth(-cfg.fadeIn, 0, s);
        fout = i === pages.length - 1 ? 1 : 1 - smooth(1 - cfg.fadeOut, 1, s);
        if (s >= -cfg.fadeIn / 2) active = p; // hand over halfway through the crossfade
      } else {
        // reading line 40% down the visible area
        const line = hdr + (vh - hdr) * 0.4;
        s = (line - r.top) / Math.max(1, r.height);
        fin = i === 0 ? 1 : smooth(vh * 0.98, vh * 0.62, r.top);
        fout = i === pages.length - 1 ? 1 : smooth(hdr + (vh - hdr) * 0.06, hdr + (vh - hdr) * 0.4, r.bottom);
        if (r.top <= line) active = p;
      }
      state.pages[p.id] = s;
      const o = Math.min(fin, fout);
      const c = p.copy || (p.copy = p.el.querySelector(".pin"));
      if (c) {
        const lift = reduced ? 0 : (1 - fin) * 36 - (1 - fout) * 44;
        c.style.opacity = o.toFixed(3);
        c.style.transform = lift ? `translate3d(0,${lift.toFixed(1)}px,0)` : "";
        c.style.visibility = o < 0.01 ? "hidden" : "visible";
      }
    }
    const s = clamp(state.pages[active.id]);
    state.story = active.story[0] + (active.story[1] - active.story[0]) * s;
    if (scrollY >= max - 2) state.story = 1;
    state.active = active.id;
    state.chapter = active.chapter;
    state.side = active.side;
    if (root.dataset.side !== active.side) root.dataset.side = active.side;
    subs.forEach((fn) => fn(state));
  }

  // Gentle settle: if you stop scrolling halfway through a page change, finish it.
  let settleTimer = 0, touching = false;
  function settle() {
    if (state.mode !== "pinned" || touching || reduced || document.documentElement.classList.contains("drawer-open")) return;
    for (let i = 0; i < pages.length - 1; i++) {
      const s = state.pages[pages[i].id];
      if (s > 1 - cfg.fadeOut && s < 1) {
        const back = s < 1 - cfg.fadeOut / 2;
        const target = back ? scrollY - (s - (1 - cfg.fadeOut - 0.02)) * D : scrollY + (1.02 - s) * D;
        scrollTo({ top: Math.round(target), behavior: "smooth" });
        return;
      }
    }
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(measure); } };
  addEventListener("scroll", () => { queue(); clearTimeout(settleTimer); settleTimer = setTimeout(settle, 180); }, { passive: true });
  addEventListener("touchstart", () => { touching = true; }, { passive: true });
  addEventListener("touchend", () => { touching = false; clearTimeout(settleTimer); settleTimer = setTimeout(settle, 220); }, { passive: true });
  let rt = 0;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(layout, 120); });

  window.ScrollProgress = {
    get: () => state,
    subscribe(fn) { subs.add(fn); fn(state); return () => subs.delete(fn); },
    refresh: queue,   // call after content changes
    layout,           // call after content changes height (re-checks whether pages fit)
    // scroll position that shows a page fully (just after it pins)
    topOf(id) {
      const p = pages.find((x) => x.id === id); if (!p) return 0;
      const r = p.el.getBoundingClientRect();
      return state.mode === "pinned" ? scrollY + r.top - hdr + (p === pages[0] ? 0 : 0.02 * D) : scrollY + r.top - hdr;
    },
  };
})();
