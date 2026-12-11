// Small shared helpers for the scene: easing, colors, glow sprites, materials.
import * as THREE from "three";

export const COLORS = {
  bg: 0x05070d,
  cyan: 0x3fe6ff,     // primary energy color
  violet: 0x9b7bff,   // accent (containment field, qubit ghosts)
  gold: 0xd9a54c,     // quantum hardware
  copper: 0xc07a45,
  up: 0x22c55e,       // market data only
  down: 0xef4444,     // market data only
};

export const clamp01 = (v) => Math.max(0, Math.min(1, v));
// Smoothstep: 0 below a, 1 above b, eased in between.
export const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
// A soft bump that peaks at c with half-width w (used for flashes).
export const bump = (v, c, w) => Math.exp(-(((v - c) / w) ** 2));
export const lerp = (a, b, t) => a + (b - a) * t;
// Local 0..1 progress inside a stage range [a, b] of the story value.
export const stageT = (story, [a, b]) => clamp01((story - a) / (b - a));

let glowTex = null;
// Radial soft-dot texture, generated once (no image files).
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d"), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.2, "rgba(255,255,255,0.65)");
  grd.addColorStop(0.5, "rgba(255,255,255,0.15)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

// A camera-facing additive glow. Cheap stand-in for bloom on emissive parts.
export function glowSprite(color, size, opacity = 1) {
  const m = new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  return s;
}

// Physically based materials shared by the hardware. Reflections come from the
// environment map set on the scene in main.js.
export function makeMaterials() {
  return {
    darkMetal: new THREE.MeshPhysicalMaterial({ color: 0x1a2030, metalness: 0.9, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.18 }),
    satin: new THREE.MeshPhysicalMaterial({ color: 0x2a3244, metalness: 0.75, roughness: 0.45 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0c1220, metalness: 0.1, roughness: 0.05, clearcoat: 1,
      transparent: true, opacity: 0.55, envMapIntensity: 1.6 }),
    gold: new THREE.MeshPhysicalMaterial({ color: COLORS.gold, metalness: 1, roughness: 0.24, clearcoat: 0.6 }),
    copper: new THREE.MeshPhysicalMaterial({ color: COLORS.copper, metalness: 1, roughness: 0.3 }),
    prong: new THREE.MeshPhysicalMaterial({ color: 0xc9ced8, metalness: 1, roughness: 0.18 }),
    black: new THREE.MeshStandardMaterial({ color: 0x020305, roughness: 0.9 }),
  };
}

// Emissive "neon" material whose brightness we drive each frame.
export function neon(color) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false });
}
