// ============================================================================
// Scroll-progress store: the single source the header, scroll-spy and 3D scene read.
//   global:   0 -> 1 over the whole page (drives the header charge meter)
//   story:    0 -> 1 storyline value (see config.js), drives the 3D scene
//   sections: { id: 0..1 } how far you've scrolled through each section
//   active:   id of the section at the reading line (35% down the screen)
// ============================================================================
(function () {
  const cfg = window.SCENE_CONFIG;
  const state = { global: 0, story: 0, sections: {}, active: cfg.sections[0].id, side: "left", dim: 0 };
  const subs = new Set();
  let queued = false;
  const clamp = (v) => Math.max(0, Math.min(1, v));

  function measure() {
    queued = false;
    const vh = innerHeight, doc = document.documentElement;
    const max = Math.max(1, doc.scrollHeight - vh);
    state.global = clamp(scrollY / max);
    const line = vh * 0.35;
    let story = 0, active = cfg.sections[0];
    for (const s of cfg.sections) {
      const el = document.getElementById(s.id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const p = clamp((line - r.top) / Math.max(1, r.height));
      state.sections[s.id] = p;
      if (r.top <= line) { active = s; story = s.story[0] + (s.story[1] - s.story[0]) * p; }
    }
    // the very bottom of the page always completes the story
    if (scrollY >= max - 2) story = 1;
    state.story = story;
    state.active = active.id;
    state.side = active.side;
    state.dim = active.dim;
    subs.forEach((fn) => fn(state));
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(measure); } };
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  window.ScrollProgress = {
    get: () => state,
    subscribe(fn) { subs.add(fn); fn(state); return () => subs.delete(fn); },
    refresh: queue, // call after content changes height
  };
})();
