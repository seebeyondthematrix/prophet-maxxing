// Quantum processor in the "chandelier" style: stacked gold tiers joined by rods and
// thin coiled wires, a glowing chip at the bottom, qubits in a containment field.
// Tiers light up from the bottom as charge arrives (core stage); it slowly rotates.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { COLORS, glowSprite, neon, smooth, stageT } from "./util.js";

// A wire coiled around the straight line from `a` to `b`.
class Coil extends THREE.Curve {
  constructor(a, b, turns, radius) { super(); this.a = a; this.b = b; this.turns = turns; this.r = radius; }
  getPoint(t, out = new THREE.Vector3()) {
    const ang = t * this.turns * Math.PI * 2;
    return out.lerpVectors(this.a, this.b, t).add(new THREE.Vector3(Math.cos(ang) * this.r, 0, Math.sin(ang) * this.r));
  }
}

export function createCore(ctx) {
  const { mats, cfg, quality } = ctx;
  const group = new THREE.Group();
  group.position.set(0, 0, -14);
  const spin = new THREE.Group();
  group.add(spin);

  // Tiers from the bottom (index 0) to the top.
  const TIERS = [{ r: 0.9, y: 1.0 }, { r: 1.15, y: 1.8 }, { r: 1.35, y: 2.6 }, { r: 1.5, y: 3.4 }, { r: 1.65, y: 4.25 }];
  const tierMats = [], ringMats = [];
  TIERS.forEach((t) => {
    const m = mats.gold.clone();
    m.emissive = new THREE.Color(COLORS.gold);
    m.emissiveIntensity = 0;
    tierMats.push(m);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(t.r, t.r, 0.09, 72), m);
    disc.position.y = t.y;
    spin.add(disc);
    const rm = neon(COLORS.cyan);
    ringMats.push(rm);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(t.r + 0.02, 0.014, 6, 120), rm);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = t.y;
    spin.add(ring);
  });
  // Mount plate and stem at the top.
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.2, 24), mats.gold);
  stem.position.y = 5.4;
  spin.add(stem);

  // Rods between tiers: one instanced mesh for all of them.
  const rodGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 8), RODS = 6;
  const rods = new THREE.InstancedMesh(rodGeo, mats.gold, (TIERS.length - 1) * RODS);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  let k = 0;
  for (let i = 0; i < TIERS.length - 1; i++) {
    const lo = TIERS[i], hi = TIERS[i + 1], len = hi.y - lo.y, r = lo.r * 0.78;
    for (let j = 0; j < RODS; j++) {
      const a = (j / RODS) * Math.PI * 2;
      m4.compose(new THREE.Vector3(Math.cos(a) * r, lo.y + len / 2, Math.sin(a) * r), q, sc.set(1, len, 1));
      rods.setMatrixAt(k++, m4);
    }
  }
  spin.add(rods);

  // Coiled wires, merged into a single mesh (one draw call).
  const coils = [], COILS = quality.tier === "low" ? 3 : 6;
  for (let i = 0; i < TIERS.length - 1; i++) {
    const lo = TIERS[i], hi = TIERS[i + 1];
    for (let j = 0; j < COILS; j++) {
      const a = ((j + 0.5) / COILS) * Math.PI * 2 + i * 0.3, r = lo.r * 0.5;
      const A = new THREE.Vector3(Math.cos(a) * r, lo.y + 0.05, Math.sin(a) * r);
      const B = new THREE.Vector3(Math.cos(a + 0.4) * r * 1.1, hi.y - 0.05, Math.sin(a + 0.4) * r * 1.1);
      coils.push(new THREE.TubeGeometry(new Coil(A, B, 9, 0.045), 140, 0.008, 4));
    }
  }
  spin.add(new THREE.Mesh(mergeGeometries(coils), mats.copper));

  // The chip at the bottom: an emissive grid texture drawn on a canvas.
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#000";
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "#7ff3ff";
  g.lineWidth = 2;
  for (let i = 8; i < 128; i += 15) { g.beginPath(); g.moveTo(i, 4); g.lineTo(i, 124); g.moveTo(4, i); g.lineTo(124, i); g.stroke(); }
  const chipTex = new THREE.CanvasTexture(c);
  chipTex.colorSpace = THREE.SRGBColorSpace;
  const chipMat = new THREE.MeshStandardMaterial({ color: 0x111622, metalness: 0.6, roughness: 0.4, emissive: 0xffffff,
    emissiveMap: chipTex, emissiveIntensity: 0 });
  const chip = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.08, 0.85), chipMat);
  chip.position.y = 0.55;
  group.add(chip);
  const chipGlow = glowSprite(COLORS.cyan, 2.2, 0);
  chipGlow.position.y = 0.5;
  group.add(chipGlow);

  // Containment field: an open cylinder with a rim-glow (fresnel) shader.
  const fieldMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uI: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color(COLORS.violet) } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main() {
        vUv = uv;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uI; uniform float uTime; uniform vec3 uColor;
      varying vec3 vN; varying vec3 vV; varying vec2 vUv;
      void main() {
        float rim = pow(1.0 - abs(dot(vN, vV)), 3.0);              // glow where we see the surface edge-on
        float bands = 0.75 + 0.25 * sin(vUv.y * 70.0 - uTime * 2.0); // slow scanning bands
        gl_FragColor = vec4(uColor * rim * bands * uI, 1.0);
      }`,
  });
  const field = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, 5.4, 64, 1, true), fieldMat);
  field.position.y = 2.6;
  group.add(field);

  // Qubits: glowing orbs with "superposition" ghosts that drift and split.
  const qubits = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, home = new THREE.Vector3(Math.cos(a) * 1.05, 2.2 + (i % 2) * 0.5, Math.sin(a) * 1.05);
    const core = glowSprite(0xcff8ff, 0.42, 0), ghosts = [glowSprite(COLORS.violet, 0.36, 0), glowSprite(COLORS.cyan, 0.36, 0)];
    [core, ...ghosts].forEach((s) => { s.position.copy(home); spin.add(s); });
    qubits.push({ home, core, ghosts, phase: i * 1.3 });
  }

  const light = new THREE.PointLight(COLORS.cyan, 0, 9, 2);
  light.position.y = 1.2;
  group.add(light);

  return {
    group,
    update(f) {
      const k = stageT(f.story, cfg.stages.core);
      const after = stageT(f.story, cfg.stages.output);
      spin.rotation.y = f.time * 0.06; // slow constant turn, not tied to scrolling
      // the chip wakes first, then tiers light one by one from the bottom up
      const chipOn = smooth(0, 0.18, k);
      chipMat.emissiveIntensity = 1.6 * chipOn;
      chipGlow.material.opacity = 0.9 * chipOn;
      tierMats.forEach((m, i) => {
        const lit = smooth(0.12 + i * 0.13, 0.25 + i * 0.13, k);
        m.emissiveIntensity = 0.35 * lit;
        ringMats[i].opacity = 0.05 + 0.95 * lit * (0.85 + 0.15 * Math.sin(f.time * 2 + i));
      });
      // faint outline before activation so the core is "barely visible" early on
      const field = smooth(0.4, 0.8, k);
      fieldMat.uniforms.uI.value = 0.12 + 0.9 * field + 0.3 * after;
      fieldMat.uniforms.uTime.value = f.time;
      light.intensity = 6 * chipOn + 6 * after;
      const qOn = smooth(0.5, 0.85, k);
      qubits.forEach((qb) => {
        const t = f.time * 1.6 + qb.phase, split = 0.5 + 0.5 * Math.sin(t * 0.7); // how far apart the ghosts drift
        qb.core.material.opacity = qOn * (0.75 + 0.25 * Math.sin(t * 5));
        qb.core.scale.setScalar(0.38 + 0.06 * Math.sin(t * 3));
        qb.ghosts.forEach((gh, j) => {
          const s = j ? 1 : -1;
          gh.position.set(qb.home.x + s * Math.sin(t) * 0.16 * split, qb.home.y + s * Math.cos(t * 1.3) * 0.12 * split, qb.home.z);
          gh.material.opacity = qOn * 0.45 * split;
        });
      });
    },
  };
}
