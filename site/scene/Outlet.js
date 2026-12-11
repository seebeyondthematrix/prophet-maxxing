// Glowing outlet / socket at the origin. Its contacts warm up as the plug approaches.
import * as THREE from "three";
import { COLORS, glowSprite, neon, smooth, stageT } from "./util.js";

export function createOutlet(ctx) {
  const { mats, cfg } = ctx;
  const group = new THREE.Group();
  group.position.set(0, 1.2, 0);

  group.add(new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.75, 0.25), mats.darkMetal));
  const recess = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.04, 72), mats.satin);
  recess.rotation.x = Math.PI / 2;
  recess.position.z = 0.12;
  group.add(recess);

  const ringMat = neon(COLORS.cyan);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.018, 8, 120), ringMat);
  ring.position.z = 0.13;
  group.add(ring);

  const contactMat = neon(COLORS.cyan), glows = [];
  for (const x of [-0.15, 0.15]) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.25, 0.02), mats.black);
    slot.position.set(x, 0, 0.142);
    group.add(slot);
    const contact = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.02), contactMat);
    contact.position.set(x, 0, 0.15);
    group.add(contact);
    const g = glowSprite(COLORS.cyan, 0.7, 0);
    g.position.set(x, 0, 0.2);
    group.add(g);
    glows.push(g);
  }
  // Corner accent lights.
  const cornerMat = neon(COLORS.cyan);
  for (const [x, y] of [[-0.75, 0.75], [0.75, 0.75], [-0.75, -0.75], [0.75, -0.75]]) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.03, 16), cornerMat);
    d.position.set(x, y, 0.126);
    group.add(d);
  }

  return {
    group,
    update(f) {
      const a = stageT(f.story, cfg.stages.approach), c = stageT(f.story, cfg.stages.connect);
      // contacts glow quadratically as the plug nears, then stay lit once connected
      const warm = Math.max(a * a, smooth(0.35, 0.5, c));
      const flicker = 0.92 + 0.08 * Math.sin(f.time * 13) * Math.sin(f.time * 7.3);
      contactMat.opacity = 0.1 + 0.9 * warm * flicker;
      glows.forEach((g) => (g.material.opacity = 0.85 * warm * flicker));
      ringMat.opacity = 0.15 + 0.6 * warm;
      cornerMat.opacity = 0.2 + 0.6 * warm;
    },
  };
}
