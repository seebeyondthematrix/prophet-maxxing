// Glowing circuit traces that carry the charge from the outlet to the quantum core.
// Each trace is a tube along a 3D curve. A small shader lights the tube up to
// `uProgress` (0 = nothing charged, 1 = charge reached the core) and slides bright
// pulses along the charged part. uProgress is tied to scroll, so scrolling back
// pulls the charge back.
import * as THREE from "three";
import { COLORS, glowSprite, stageT } from "./util.js";

// Reusable "flowing energy" material (also used by the market data streams).
export function flowMaterial(color, { dim = 0.06, pulses = 10, speed = 0.8 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uProgress: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(color) },
      uDim: { value: dim }, uPulses: { value: pulses }, uSpeed: { value: speed }, uFade: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;                       // TubeGeometry: uv.x runs 0 -> 1 along the curve
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uProgress;  // how far the charge has travelled (0..1 along the curve)
      uniform float uTime;      // seconds, for idle pulse motion only
      uniform vec3  uColor;
      uniform float uDim;       // faint glow of the uncharged trace
      uniform float uPulses;    // number of pulse bands along the trace
      uniform float uSpeed;     // pulse speed
      uniform float uFade;      // overall brightness
      varying vec2 vUv;
      void main() {
        float along = vUv.x;
        float charged = step(along, uProgress);                           // 1 behind the charge front
        float pulse = pow(fract(along * uPulses - uTime * uSpeed), 10.0);  // sharp bands moving forward
        float front = exp(-abs(uProgress - along) * 70.0)                  // bright leading edge
                    * step(0.002, uProgress) * (1.0 - 0.7 * step(0.995, uProgress));
        float a = uDim + charged * (0.28 + 0.9 * pulse) + front * 1.8;
        gl_FragColor = vec4(uColor * a * uFade, 1.0);                      // additive: color = light
      }`,
  });
}

export function createTraces(ctx) {
  const { cfg } = ctx;
  const group = new THREE.Group(), mats = [], nodes = [];
  const N = 7;
  for (let i = 0; i < N; i++) {
    const s = (i - (N - 1) / 2) * 0.55, a = i * 0.9;
    // From the outlet's back, down to the floor, fanning out, then converging on the core's chip.
    const pts = [[0, 1.2, -0.15], [s * 0.2, 0.55, -0.6], [s * 0.6, -1.12, -1.7], [s * 1.7, -1.12, -5.2],
      [s * 1.25 + Math.sin(i * 1.7) * 0.8, -1.12, -9.6], [s * 0.55, -1.12, -12.4],
      [Math.cos(a) * 0.9, -0.2, -13.55], [Math.cos(a) * 0.3, 0.5, -14 + Math.sin(a) * 0.3]].map((p) => new THREE.Vector3(...p));
    const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    const m = flowMaterial(i % 3 === 2 ? COLORS.violet : COLORS.cyan);
    mats.push(m);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 220, i % 2 ? 0.022 : 0.032, 6), m));
    // junction node halfway along, lights when the charge passes
    const node = glowSprite(COLORS.cyan, 0.45, 0);
    node.position.copy(curve.getPoint(0.5));
    group.add(node);
    nodes.push(node);
  }
  return {
    group,
    update(f) {
      const p = stageT(f.story, cfg.stages.flow);
      mats.forEach((m, i) => {
        // traces start a little staggered so the charge looks like it branches
        m.uniforms.uProgress.value = Math.max(0, Math.min(1, p * 1.18 - i * 0.025));
        m.uniforms.uTime.value = f.time;
      });
      nodes.forEach((n, i) => (n.material.opacity = mats[i].uniforms.uProgress.value > 0.5 ? 0.8 : 0));
    },
  };
}
