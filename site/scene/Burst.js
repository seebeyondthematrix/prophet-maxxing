// The finale: when the page turns from "The big picture" to "Sources", the quantum core
// releases an explosion of light (flash, two shockwave rings, a spray of particles and a
// brief glow on everything metal), then the haze thins so the whole machine stays visible.
//
// Unlike the rest of the scene this is played in time (about 2.5 seconds), not scrubbed by
// scroll: an explosion should feel like an event. Scrolling back up re-arms it.
import * as THREE from "three";
import { COLORS, glowSprite } from "./util.js";

const DUR = 2.6;                       // seconds
const ease = (u) => 1 - Math.pow(1 - u, 3);

export function createBurst(ctx) {
  const { quality } = ctx;
  const group = new THREE.Group();
  const origin = new THREE.Vector3(0, 2.2, -14);   // centre of the quantum core
  group.visible = false;

  // white-hot flash
  const flash = glowSprite(0xffffff, 3, 0);
  flash.position.copy(origin);
  group.add(flash);
  const halo = glowSprite(COLORS.cyan, 6, 0);
  halo.position.copy(origin);
  group.add(halo);

  // two shockwave rings that always face the camera
  const ringMat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false });
  const rings = [[0xdffaff, 0.0, 22], [COLORS.violet, 0.16, 16]].map(([color, delay, size]) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 160), ringMat(color));
    m.position.copy(origin);
    m.userData = { delay, size };
    group.add(m);
    return m;
  });

  // particle spray, animated on the GPU from one progress value
  const N = { high: 1600, medium: 900, low: 420 }[quality.tier];
  const dir = new Float32Array(N * 3), speed = new Float32Array(N), hue = new Float32Array(N);
  const v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    v.randomDirection();
    v.y = v.y * 0.75 + 0.12;           // a little flatter and upward, like a blast
    dir.set([v.x, v.y, v.z], i * 3);
    speed[i] = 2 + Math.pow(Math.random(), 1.6) * 11;
    hue[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute("aDir", new THREE.BufferAttribute(dir, 3));
  geo.setAttribute("aSpeed", new THREE.BufferAttribute(speed, 1));
  geo.setAttribute("aHue", new THREE.BufferAttribute(hue, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uOrigin: { value: origin }, uScale: { value: innerHeight / 2 } },
    vertexShader: /* glsl */ `
      attribute vec3 aDir; attribute float aSpeed; attribute float aHue;
      uniform float uT; uniform vec3 uOrigin; uniform float uScale;
      varying float vLife; varying float vHue;
      void main() {
        float travel = 1.0 - pow(1.0 - uT, 2.6);           // fast out, gliding to a stop
        vec3 p = uOrigin + aDir * aSpeed * travel + vec3(0.0, -0.6 * uT * uT, 0.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vLife = 1.0 - uT; vHue = aHue;
        gl_PointSize = (0.07 + 0.05 * (aSpeed / 13.0)) * (0.35 + vLife) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vLife; varying float vHue;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * pow(vLife, 1.2);
        vec3 cyan = vec3(0.25, 0.9, 1.0), violet = vec3(0.58, 0.46, 0.93), hot = vec3(1.0, 0.93, 0.78);
        vec3 cool = mix(cyan, violet, step(0.72, vHue));
        gl_FragColor = vec4(mix(cool, hot, vLife * vLife) * a, 1.0);   // white-gold cooling to cyan/violet
      }`,
  });
  const spray = new THREE.Points(geo, mat);
  spray.frustumCulled = false;
  group.add(spray);

  // a real light, so the plug, cable and core catch the blast
  const light = new THREE.PointLight(0xdffaff, 0, 46, 1.6);
  light.position.copy(origin);

  let t0 = -1;
  const api = {
    group, light,
    level: 0,          // 0..1 brightness of the blast right now (drives bloom and exposure)
    get active() { return t0 >= 0; },
    trigger(now) { t0 = now / 1000; group.visible = true; },
    resize() { mat.uniforms.uScale.value = innerHeight / 2; },
    update(f, camera) {
      if (t0 < 0) return;
      const u = (f.time - t0) / DUR;
      if (u >= 1) { t0 = -1; group.visible = false; light.intensity = 0; api.level = 0; return; }
      const peak = u < 0.04 ? u / 0.04 : Math.pow(1 - (u - 0.04) / 0.96, 2.2);
      api.level = peak;
      flash.material.opacity = peak;
      flash.scale.setScalar(3 + 30 * ease(Math.min(1, u * 2.2)));
      halo.material.opacity = 0.55 * Math.pow(1 - u, 1.5);
      halo.scale.setScalar(6 + 18 * ease(u));
      rings.forEach((r) => {
        const k = Math.max(0, (u - r.userData.delay) / (1 - r.userData.delay));
        r.visible = k > 0;
        r.scale.setScalar(0.4 + r.userData.size * ease(k));
        r.material.opacity = 0.9 * Math.pow(1 - k, 1.6);
        r.quaternion.copy(camera.quaternion);
      });
      mat.uniforms.uT.value = Math.min(1, u * 1.05);
      light.intensity = 260 * peak;
    },
  };
  return api;
}
