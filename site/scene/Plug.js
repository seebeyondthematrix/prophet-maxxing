// Futuristic power plug: dark metal body, glass band, cyan edge rings, two prongs, cable.
// Built procedurally. To use a real model later, load a .glb with GLTFLoader and add
// it to `group` in place of the meshes below; update() only moves `group`.
import * as THREE from "three";
import { COLORS, glowSprite, lerp, neon, smooth, stageT } from "./util.js";

export function createPlug(ctx) {
  const { mats, cfg } = ctx;
  const group = new THREE.Group();

  // Body: a lathe (turned) profile, axis along +y, then turned so the prongs face -z.
  const profile = [[0, -0.75], [0.34, -0.75], [0.43, -0.69], [0.46, -0.5], [0.46, 0.32], [0.41, 0.52],
    [0.24, 0.74], [0.17, 1.05], [0, 1.05]].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 72), mats.darkMetal);
  body.rotation.x = Math.PI / 2;
  group.add(body);

  // Dark glass band around the middle.
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.475, 0.475, 0.3, 72, 1, true), mats.glass);
  band.rotation.x = Math.PI / 2;
  band.position.z = -0.12;
  group.add(band);

  // Cyan edge-light rings (these glow brighter as the plug powers up).
  const ringMat = neon(COLORS.cyan);
  for (const z of [-0.62, 0.3]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.468, 0.011, 8, 120), ringMat);
    ring.position.z = z;
    group.add(ring);
  }

  // Face plate and prongs.
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.34, 48), mats.satin);
  face.position.z = -0.752;
  face.rotation.y = Math.PI;
  group.add(face);
  for (const x of [-0.15, 0.15]) {
    const prong = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.2, 0.56), mats.prong);
    prong.position.set(x, 0, -1.02);
    group.add(prong);
  }

  // Cable trailing out the back.
  const cablePath = new THREE.CatmullRomCurve3([[0, 0, 1.0], [0, 0, 1.9], [0.35, -0.6, 2.7], [1.3, -1.2, 3.6], [2.8, -1.25, 5.2]]
    .map((p) => new THREE.Vector3(...p)));
  group.add(new THREE.Mesh(new THREE.TubeGeometry(cablePath, 80, 0.07, 12), mats.satin));

  const tipGlow = glowSprite(COLORS.cyan, 0.5, 0);
  tipGlow.position.z = -1.3;
  group.add(tipGlow);

  // Key poses. Outlet face is at z = 0.125; seated = plug front touching it.
  const P0 = new THREE.Vector3(0.95, 1.35, 3.7), PN = new THREE.Vector3(0, 1.2, 1.55), PS = new THREE.Vector3(0, 1.2, 0.88);

  return {
    group,
    // f: { story, time }. All motion is a function of story; time adds idle drift only.
    update(f) {
      const a = smooth(0, 1, stageT(f.story, cfg.stages.approach)); // aligning and approaching
      const c = smooth(0, 0.4, stageT(f.story, cfg.stages.connect)); // final push into the socket
      group.position.lerpVectors(P0, PN, a).lerp(PS, c);
      const idle = 1 - a; // floating motion fades out as it aligns
      group.position.y += Math.sin(f.time * 0.9) * 0.05 * idle;
      // A fixed three-quarter pose that eases straight as it approaches, plus a slow,
      // small sway while idle. Nothing here is tied to scroll speed, so the plug and its
      // long cable never whip around when you scroll quickly.
      group.rotation.set(lerp(0.22, 0, a) + Math.sin(f.time * 0.5) * 0.03 * idle,
        lerp(0.55, 0, a) + Math.sin(f.time * 0.23) * 0.05 * idle, lerp(0.1, 0, a));
      const power = 0.25 + 0.75 * Math.max(a * 0.5, c);
      ringMat.opacity = 0.25 + 0.75 * power * (0.9 + 0.1 * Math.sin(f.time * 3));
      tipGlow.material.opacity = 0.6 * a * (1 - c * 0.6);
    },
  };
}
