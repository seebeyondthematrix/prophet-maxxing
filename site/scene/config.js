// ============================================================================
// ONE place to retune the scroll story.
//
// The page is one long scroll. Each content section drives one slice of a single
// "story" value that runs 0 -> 1. While a section is on screen, story moves through
// that section's [start, end] range, so the 3D animation always lines up with the
// content you're reading, however tall each section is.
//
//   side: which side the text column sits on (wide screens). The 3D focal point is
//         pushed to the opposite side so effects never sit behind the text.
//   dim:  0..1, how much to darken the 3D background behind data-heavy sections.
// ============================================================================
window.SCENE_CONFIG = {
  sections: [
    { id: "overview", label: "Overview",     story: [0.00, 0.15], side: "left",  dim: 0.10 },
    { id: "weights",  label: "Weights",      story: [0.15, 0.30], side: "right", dim: 0.30 },
    { id: "backtest", label: "Backtest",     story: [0.30, 0.45], side: "left",  dim: 0.35 },
    { id: "corr",     label: "Links",        story: [0.45, 0.65], side: "right", dim: 0.35 },
    { id: "now",      label: "Economy",      story: [0.65, 0.75], side: "left",  dim: 0.30 },
    { id: "lab",      label: "Variable Lab", story: [0.75, 0.85], side: "right", dim: 0.35 },
    { id: "sources",  label: "Sources",      story: [0.85, 1.00], side: "left",  dim: 0.15 },
  ],

  // Storyline stages, as ranges of the 0 -> 1 story value.
  stages: {
    dormant:  [0.00, 0.15], // plug floats, unplugged; core barely visible
    approach: [0.15, 0.30], // plug aligns and glides toward the outlet; contacts warm up
    connect:  [0.30, 0.45], // plug seats: flash, spark burst, arcs
    flow:     [0.45, 0.65], // charge runs along the circuit traces (tied to scroll)
    core:     [0.65, 0.85], // quantum core tiers light up one by one; qubits appear
    output:   [0.85, 1.00], // market data streams out; camera pulls back
  },

  // Camera path: at each story value the camera sits at `pos` and looks at `look`.
  // Positions between keyframes are eased. World units: the outlet is at the origin,
  // the quantum core about 14 units behind it.
  camera: [
    { at: 0.00, pos: [3.8, 2.6, 13.5], look: [0.3, 1.3, 1.5] },
    { at: 0.15, pos: [3.0, 2.1, 10.0], look: [0.0, 1.2, 0.8] },
    { at: 0.30, pos: [4.6, 2.5, 7.8],  look: [0.0, 1.2, 0.3] },
    { at: 0.45, pos: [4.2, 3.8, 3.0],  look: [0.0, 0.2, -5.0] },
    { at: 0.65, pos: [4.2, 3.6, -5.6], look: [0.0, 2.0, -14.0] },
    { at: 0.85, pos: [0.0, 3.0, -7.6], look: [0.0, 2.4, -14.0] },
    { at: 1.00, pos: [0.0, 6.5, 7.5],  look: [0.0, 1.8, -8.0] },
  ],

  // How far (fraction of screen width) to push the focal point away from the text column.
  focalShift: 0.17,
  // Idle shimmer frame rate when not scrolling (0 = render only while scrolling).
  idleFps: { high: 24, medium: 15, low: 8 },
};
