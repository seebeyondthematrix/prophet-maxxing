// ============================================================================
// ONE place to retune the scroll story.
//
// The page is a series of "pages" you flick through by scrolling. Each page pins in
// place while you read it, then fades up and away as the next one rises in. Each page
// also drives one slice of a single "story" value (0 -> 1) for the 3D scene, so the
// animation always moves in step with what you're reading.
//
//   side:  where the text sits on wide screens ("left", "right" or "center").
//          The 3D focal point is pushed to the other side so the scene never sits
//          behind the words.
//   story: [start, end] slice of the 0 -> 1 storyline this page drives.
// ============================================================================
window.SCENE_CONFIG = {
  // header buttons: each jumps to the first page of its chapter
  chapters: [
    { id: "forecast", label: "Forecast" },
    { id: "signals", label: "Signals" },
    { id: "appendix", label: "Appendix" },
  ],
  pages: [
    // Forecast: the answer first, the price chart, then every ticker side by side
    { id: "intro",    chapter: "forecast", side: "left",   story: [0.00, 0.07] },
    { id: "question", chapter: "forecast", side: "right",  story: [0.07, 0.14] },
    { id: "board",    chapter: "forecast", side: "left",   story: [0.14, 0.22] },
    // Signals: what goes in, which inputs matter, how they're combined, and the Lab
    { id: "unusual",  chapter: "signals",  side: "right",  story: [0.22, 0.32] },
    { id: "links",    chapter: "signals",  side: "left",   story: [0.32, 0.42] },
    { id: "weights",  chapter: "signals",  side: "right",  story: [0.42, 0.52] },
    { id: "lab",      chapter: "signals",  side: "left",   story: [0.52, 0.60] },
    // Appendix: the plain-English explanation, the track record, the range, the map, the sources
    { id: "explain",  chapter: "appendix", side: "right",  story: [0.60, 0.70] },
    { id: "test",     chapter: "appendix", side: "left",   story: [0.70, 0.78] },
    { id: "range",    chapter: "appendix", side: "right",  story: [0.78, 0.86] },
    { id: "diagram",  chapter: "appendix", side: "center", story: [0.86, 0.94] },
    { id: "sources",  chapter: "appendix", side: "left",   story: [0.94, 1.00] },
  ],

  // How much scrolling each page stays pinned for, as a fraction of the screen height.
  dwell: 0.9,
  // Fade zones, in units of a page's dwell: a page fades in over the last `fadeIn`
  // before it pins, and fades out over the last `fadeOut` of its dwell.
  fadeIn: 0.22,
  fadeOut: 0.22,

  // Storyline stages, as ranges of the 0 -> 1 story value.
  stages: {
    dormant:  [0.00, 0.13], // plug floats, unplugged; core barely visible
    approach: [0.13, 0.30], // plug aligns and glides toward the outlet; contacts warm up
    connect:  [0.30, 0.42], // plug seats: flash, spark burst, arcs
    flow:     [0.42, 0.60], // charge runs along the circuit traces (tied to scroll)
    core:     [0.60, 0.85], // quantum core tiers light up one by one; qubits appear
    output:   [0.85, 1.00], // market data streams out; camera pulls back
  },

  // Camera path: at each story value the camera sits at `pos` and looks at `look`.
  // Positions between keyframes are eased. World units: the outlet is at the origin,
  // the quantum core about 14 units behind it.
  camera: [
    { at: 0.00, pos: [3.8, 2.6, 13.5], look: [0.3, 1.3, 1.5] },
    { at: 0.13, pos: [3.0, 2.1, 10.0], look: [0.0, 1.2, 0.8] },
    { at: 0.30, pos: [4.6, 2.5, 7.8],  look: [0.0, 1.2, 0.3] },
    { at: 0.42, pos: [4.2, 3.8, 3.0],  look: [0.0, 0.2, -5.0] },
    { at: 0.60, pos: [4.2, 3.6, -5.6], look: [0.0, 2.0, -14.0] },
    { at: 0.85, pos: [0.0, 3.0, -7.6], look: [0.0, 2.4, -14.0] },
    { at: 1.00, pos: [0.0, 6.5, 7.5],  look: [0.0, 1.8, -8.0] },
  ],

  // How far (fraction of screen width) to push the focal point away from the text.
  burstAt: 0.94,     // story value where "Sources" begins: the core's explosion of light (Burst.js)
  focalShift: 0.2,
  // Idle shimmer frame rate when not scrolling (0 = render only while scrolling).
  idleFps: { high: 24, medium: 15, low: 8 },
};
