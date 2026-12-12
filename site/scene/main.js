// ============================================================================
// Scene runner. Loaded lazily by app.js after the page's data is on screen.
//
// Efficiency rules:
//  * Render on demand: frames are drawn only while the scroll value is moving,
//    the camera is easing, or at a low "idle shimmer" rate. No 60fps loop while
//    you read.
//  * Quality tiers (high / medium / low) picked from the device, then lowered
//    automatically if frames get slow. Bloom only on "high".
//  * Paused when the tab is hidden. prefers-reduced-motion gets one still frame.
// ============================================================================
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { COLORS, makeMaterials, lerp } from "./util.js";
import { createPlug } from "./Plug.js";
import { createOutlet } from "./Outlet.js";
import { createTraces } from "./CircuitTraces.js";
import { createCore } from "./QuantumCore.js";
import { createDataStream } from "./DataStream.js";
import { createEffects } from "./Effects.js";
import { createBurst } from "./Burst.js";

const cfg = window.SCENE_CONFIG;
const PR = window.ScrollProgress;

function pickTier() {
  const coarse = matchMedia("(pointer: coarse)").matches, small = innerWidth < 760;
  if (coarse || small) return "low";
  return (navigator.hardwareConcurrency || 4) <= 4 ? "medium" : "high";
}

export function start(host) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const quality = { tier: pickTier() };
  const DPR = { high: 1.75, medium: 1.4, low: 1 };

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: quality.tier !== "low", powerPreference: "high-performance" });
  } catch (e) { return null; } // no WebGL: the static gradient stays
  renderer.setPixelRatio(Math.min(devicePixelRatio, DPR[quality.tier]));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(COLORS.bg, 1);
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(COLORS.bg, 0.03);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; // real-looking reflections
  scene.add(new THREE.HemisphereLight(0x5f7da8, 0x05070d, 0.35));
  const key = new THREE.DirectionalLight(0xbfe9ff, 1.2);
  key.position.set(4, 6, 6);
  scene.add(key);
  const rim = new THREE.PointLight(COLORS.violet, 12, 18, 2);
  rim.position.set(-3, 3, -2);
  scene.add(rim);

  const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 120);
  const ctx = { cfg, quality, mats: makeMaterials() };
  const parts = [createEffects(ctx), createOutlet(ctx), createPlug(ctx), createTraces(ctx), createCore(ctx), createDataStream(ctx)];
  const [effects, , , , , data] = parts;
  parts.forEach((p) => scene.add(p.group));
  // the finale: an explosion of light when the page turns to "Sources" (see Burst.js)
  const burst = createBurst(ctx);
  scene.add(burst.group, burst.light);
  const burstAt = cfg.burstAt ?? 0.94;
  let armed = true, reveal = 0;
  if (window.__sceneData) data.setPrices(window.__sceneData);
  addEventListener("scene:data", (e) => { data.setPrices(e.detail); dirty = true; });

  // Bloom (high tier only), at reduced resolution to keep it cheap.
  let composer = null, bloom = null;
  function setupBloom(on) {
    if (composer) { composer.dispose(); composer = null; bloom = null; }
    if (!on) return;
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.55, 0.55, 0.78);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }
  setupBloom(quality.tier === "high" && !reduced);

  // Camera path: ease between the keyframes in config.js.
  const P = new THREE.Vector3(), L = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3();
  function cameraAt(story) {
    const ks = cfg.camera;
    let i = 0;
    while (i < ks.length - 2 && story > ks[i + 1].at) i++;
    const k0 = ks[i], k1 = ks[i + 1];
    let u = Math.max(0, Math.min(1, (story - k0.at) / (k1.at - k0.at)));
    u = u * u * u * (u * (u * 6 - 15) + 10); // smootherstep
    P.lerpVectors(A.fromArray(k0.pos), B.fromArray(k1.pos), u);
    L.lerpVectors(A.fromArray(k0.look), B.fromArray(k1.look), u);
  }

  // Mouse parallax (fine pointers only).
  const parallaxOn = !reduced && quality.tier !== "low" && matchMedia("(pointer: fine)").matches;
  const mouse = { x: 0, y: 0, cx: 0, cy: 0 };
  if (parallaxOn) addEventListener("pointermove", (e) => { mouse.x = e.clientX / innerWidth - 0.5; mouse.y = e.clientY / innerHeight - 0.5; }, { passive: true });

  let story = reduced ? 1 : PR.get().story, shift = 0, dirty = true, lastIdle = 0, lastT = performance.now();
  const samples = [];
  let rendered = 0, slowWindows = 0;

  function resize() {
    camera.aspect = innerWidth / innerHeight;
    renderer.setSize(innerWidth, innerHeight);
    if (composer) { composer.setSize(innerWidth, innerHeight); bloom.resolution.set(innerWidth / 2, innerHeight / 2); }
    effects.resize();
    burst.resize();
    dirty = true;
  }
  addEventListener("resize", resize);

  function lowerQuality() {
    if (quality.tier === "high") { quality.tier = "medium"; setupBloom(false); }
    else if (quality.tier === "medium") { quality.tier = "low"; effects.lowerQuality(); }
    else return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, DPR[quality.tier]));
    resize();
    document.documentElement.dataset.quality = quality.tier;
  }

  function frame(now) {
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    const st = PR.get(), target = reduced ? 1 : st.story;
    // ease toward the scroll value: smooth without a scroll-hijacking library
    const prev = story;
    story += (target - story) * Math.min(1, dt * 3.2);
    if (Math.abs(target - story) < 1e-4) story = target;
    // push the focal point away from the text column on wide screens
    const dir = st.side === "left" ? -1 : st.side === "right" ? 1 : 0;
    const wantShift = innerWidth >= 900 && !reduced ? dir * cfg.focalShift : 0;
    const prevShift = shift;
    shift += (wantShift - shift) * Math.min(1, dt * 2.2);
    // fire the burst once each time the page reaches Sources; re-arm when scrolling back
    if (!reduced && armed && target >= burstAt) { burst.trigger(now); armed = false; }
    if (target < burstAt - 0.03) armed = true;
    const prevReveal = reveal, wantReveal = target >= burstAt && !reduced ? 1 : 0;
    reveal += (wantReveal - reveal) * Math.min(1, dt * (wantReveal ? 1.1 : 2.5));
    if (Math.abs(wantReveal - reveal) < 1e-3) reveal = wantReveal;
    mouse.cx += (mouse.x - mouse.cx) * Math.min(1, dt * 3);
    mouse.cy += (mouse.y - mouse.cy) * Math.min(1, dt * 3);

    const moving = dirty || burst.active || reveal !== prevReveal || Math.abs(story - prev) > 1e-5 || Math.abs(shift - prevShift) > 1e-4 ||
      (parallaxOn && (Math.abs(mouse.x - mouse.cx) > 1e-3 || Math.abs(mouse.y - mouse.cy) > 1e-3));
    const idleFps = reduced ? 0 : cfg.idleFps[quality.tier];
    const idleDue = idleFps > 0 && now - lastIdle > 1000 / idleFps;
    if (!moving && !idleDue) return;
    lastIdle = now;
    dirty = false;

    const f = { story, time: now / 1000 };
    parts.forEach((p) => p.update(f));
    cameraAt(story);
    camera.position.copy(P);
    if (parallaxOn) camera.position.add(A.set(mouse.cx * 0.6, -mouse.cy * 0.35, 0));
    camera.lookAt(L);
    const w = innerWidth, h = innerHeight;
    camera.setViewOffset(w, h, shift * w, 0, w, h);
    burst.update(f, camera);
    // after the blast the haze thins, so the whole machine stays visible on the last page
    scene.fog.density = 0.03 - 0.017 * reveal;
    renderer.toneMappingExposure = 1.05 + 0.55 * burst.level + 0.1 * reveal;

    const t0 = performance.now();
    if (composer) { bloom.strength = 0.55 + 0.7 * effects.flash + 1.5 * burst.level; composer.render(); }
    else renderer.render(scene, camera);
    // adaptive quality: if frames get slow, step down a tier
    // (skip the first frames: they include one-time shader compilation)
    if (moving && ++rendered > 60) {
      samples.push(performance.now() - t0);
      if (samples.length >= 45) {
        samples.sort((a, b) => a - b);
        const typical = samples[Math.floor(samples.length / 2)]; // median ignores one-off hitches
        samples.length = 0;
        slowWindows = typical > 12 ? slowWindows + 1 : 0;
        if (slowWindows >= 2) { slowWindows = 0; lowerQuality(); }
      }
    }
  }

  let raf = 0;
  const loop = (now) => { raf = requestAnimationFrame(loop); frame(now); };
  function play() { if (!raf) { lastT = performance.now(); raf = requestAnimationFrame(loop); } }
  function pause() { cancelAnimationFrame(raf); raf = 0; }
  document.addEventListener("visibilitychange", () => (document.hidden ? pause() : play()));

  if (reduced) { frame(performance.now()); addEventListener("resize", () => frame(performance.now())); }
  else play();
  document.documentElement.dataset.quality = quality.tier;
  requestAnimationFrame(() => host.classList.add("ready"));
  return { quality, renderer };
}
