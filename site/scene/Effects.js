// Atmosphere and one-off effects: dust, floor grid, the connection flash, sparks and arcs.
import * as THREE from "three";
import { COLORS, bump, glowSprite, glowTexture, smooth, stageT } from "./util.js";

export function createEffects(ctx) {
  const { cfg, quality } = ctx;
  const group = new THREE.Group();

  // --- floating dust (one draw call; count depends on device quality) ---
  const DUST = { high: 2600, medium: 1500, low: 600 }[quality.tier];
  const pos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 34;
    pos[i * 3 + 1] = Math.random() * 11 - 1.2;
    pos[i * 3 + 2] = Math.random() * -40 + 13;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ size: 0.05, map: glowTexture(), color: 0x9fe8ff,
    transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  group.add(dust);

  // --- floor grid fading into the fog ---
  const grid = new THREE.GridHelper(140, 140, 0x0f4152, 0x0a1d29);
  grid.position.y = -1.2;
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  group.add(grid);

  // --- connection flash ---
  const outletFace = new THREE.Vector3(0, 1.2, 0.3);
  const flash = glowSprite(0xdffaff, 3, 0);
  flash.position.copy(outletFace);
  group.add(flash);

  // --- spark burst: points flying out from the socket, animated in the vertex shader ---
  const SP = quality.tier === "low" ? 140 : 360;
  const dir = new Float32Array(SP * 3), speed = new Float32Array(SP);
  for (let i = 0; i < SP; i++) {
    const v = new THREE.Vector3().randomDirection();
    v.z = Math.abs(v.z) * 0.8 + 0.2; // mostly outward from the wall
    dir.set([v.x, v.y, v.z], i * 3);
    speed[i] = 0.6 + Math.random() * 2.2;
  }
  const spGeo = new THREE.BufferGeometry();
  spGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SP * 3), 3));
  spGeo.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  spGeo.setAttribute("aSpeed", new THREE.BufferAttribute(speed, 1));
  const spMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uOrigin: { value: outletFace }, uScale: { value: innerHeight / 2 } },
    vertexShader: /* glsl */ `
      attribute vec3 aDir; attribute float aSpeed;
      uniform float uT;        // burst progress 0..1 (scroll driven)
      uniform vec3 uOrigin; uniform float uScale;
      varying float vLife;
      void main() {
        // fly outward, slow down (sqrt), and fall a little (gravity)
        vec3 p = uOrigin + aDir * aSpeed * sqrt(uT) * 1.4 + vec3(0.0, -0.9 * uT * uT, 0.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vLife = 1.0 - uT;
        gl_PointSize = (0.05 + 0.04 * aSpeed) * vLife * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vLife;
        vec3 hot = mix(vec3(0.25, 0.9, 1.0), vec3(1.0, 0.85, 0.5), vLife * vLife); // gold-white cooling to cyan
        gl_FragColor = vec4(hot * a, 1.0);
      }`,
  });
  const sparks = new THREE.Points(spGeo, spMat);
  sparks.frustumCulled = false;
  group.add(sparks);

  // --- electric arcs between prongs and contacts (jittered lines) ---
  const arcs = [], ARC_PTS = 14;
  for (let i = 0; i < 4; i++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ARC_PTS * 3), 3));
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: COLORS.cyan, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false }));
    arcs.push(line);
    group.add(line);
  }
  const a0 = new THREE.Vector3(), a1 = new THREE.Vector3();

  return {
    group,
    flash: 0,
    resize() { spMat.uniforms.uScale.value = innerHeight / 2; },
    update(f) {
      dust.rotation.y = f.time * 0.008 + f.story * 0.25;
      dust.position.y = Math.sin(f.time * 0.15) * 0.15;
      const c = stageT(f.story, cfg.stages.connect);
      // flash peaks right as the plug seats (~40% into the connect stage)
      this.flash = bump(c, 0.42, 0.07);
      flash.material.opacity = 0.85 * this.flash;
      flash.scale.setScalar(1.5 + 2.5 * this.flash);
      const burst = smooth(0.38, 0.95, c);
      sparks.visible = burst > 0 && burst < 1;
      spMat.uniforms.uT.value = burst;
      // arcs crackle briefly after the connection
      const arcOn = c > 0.36 && c < 0.85 ? bump(c, 0.5, 0.18) : 0;
      arcs.forEach((line, i) => {
        line.visible = arcOn > 0.02;
        if (!line.visible) return;
        const x = i < 2 ? -0.15 : 0.15;
        a0.set(x + (Math.random() - 0.5) * 0.5, 1.2 + (Math.random() - 0.5) * 0.5, 0.15);
        a1.set(x, 1.2 + (Math.random() - 0.5) * 0.15, 0.4);
        const arr = line.geometry.attributes.position.array;
        for (let k = 0; k < ARC_PTS; k++) {
          const t = k / (ARC_PTS - 1), j = Math.sin(t * Math.PI) * 0.09;
          arr[k * 3] = a0.x + (a1.x - a0.x) * t + (Math.random() - 0.5) * j;
          arr[k * 3 + 1] = a0.y + (a1.y - a0.y) * t + (Math.random() - 0.5) * j;
          arr[k * 3 + 2] = a0.z + (a1.z - a0.z) * t + (Math.random() - 0.5) * j;
        }
        line.geometry.attributes.position.needsUpdate = true;
        line.material.opacity = arcOn * (0.4 + 0.6 * Math.random());
      });
    },
    lowerQuality() { dustGeo.setDrawRange(0, Math.floor(DUST / 2)); },
  };
}
