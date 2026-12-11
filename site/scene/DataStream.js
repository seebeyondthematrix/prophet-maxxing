// Market output: 3D candlesticks built from the selected ticker's real monthly prices,
// a glowing line chart rising through space, and light streams flowing from the core.
// Green/red appear only here, on market data.
import * as THREE from "three";
import { COLORS, smooth, stageT } from "./util.js";
import { flowMaterial } from "./CircuitTraces.js";

export function createDataStream(ctx) {
  const { cfg } = ctx;
  const group = new THREE.Group();
  const N = 48, box = new THREE.BoxGeometry(0.16, 1, 0.16);
  const candles = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ toneMapped: false }), N);
  candles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  candles.count = 0;
  group.add(candles);
  let bars = [];
  let line = null, lineMat = null;

  // Light streams from the top of the core outward.
  const streams = [], streamMats = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3([[0, 5.2, -14], [Math.cos(a) * 2.5, 6.2, -14 + Math.sin(a) * 2],
      [Math.cos(a) * 7, 5 + (i % 3), -11 + Math.sin(a) * 3], [Math.cos(a) * 12, 4 + (i % 2) * 2, -6]].map((p) => new THREE.Vector3(...p)));
    const m = flowMaterial(i % 2 ? COLORS.cyan : COLORS.violet, { dim: 0, pulses: 6, speed: 1.2 });
    streamMats.push(m);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.018, 5), m);
    streams.push(mesh);
    group.add(mesh);
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();

  return {
    group,
    // prices: month-end closes (nulls allowed), oldest first.
    setPrices(prices) {
      const px = prices.filter((p) => Number.isFinite(p));
      if (px.length < 14) { candles.count = 0; bars = []; return; }
      // candles: each month's open is the previous month's close (we only have closes; no made-up wicks)
      const last = px.slice(-(N + 1));
      const lo = Math.min(...last), hi = Math.max(...last), span = hi - lo || 1, H = 3.2;
      bars = [];
      for (let i = 1; i < last.length; i++) {
        const o = last[i - 1], c = last[i], u = (i - 1) / (last.length - 2);
        bars.push({ x: -6 + 12 * u, z: -10.2 + 1.6 * Math.sin(u * Math.PI),
          y: 1.4 + ((o + c) / 2 - lo) / span * H, h: Math.max(0.03, Math.abs(c - o) / span * H), up: c >= o, u });
      }
      candles.count = bars.length;
      bars.forEach((b, i) => candles.setColorAt(i, col.set(b.up ? COLORS.up : COLORS.down)));
      if (candles.instanceColor) candles.instanceColor.needsUpdate = true;
      // line chart: the last 10 years, rising through space behind the candles
      const longer = px.slice(-120), l2 = Math.min(...longer), s2 = Math.max(...longer) - l2 || 1;
      const pts = longer.map((p, i) => new THREE.Vector3(-8 + 16 * (i / (longer.length - 1)), 1.2 + (p - l2) / s2 * 5, -12.6 + Math.sin(i / 20) * 0.4));
      if (line) { group.remove(line); line.geometry.dispose(); }
      lineMat = lineMat || flowMaterial(COLORS.cyan, { dim: 0, pulses: 4, speed: 0.4 });
      line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 400, 0.03, 6), lineMat);
      group.add(line);
    },
    update(f) {
      const o = stageT(f.story, cfg.stages.output);
      group.visible = o > 0;
      if (!group.visible) return;
      bars.forEach((b, i) => {
        const grow = smooth(b.u * 0.55, b.u * 0.55 + 0.35, o);   // candles rise left to right
        v.set(b.x, b.y, b.z);
        s.set(1, Math.max(0.001, b.h * grow), 1);
        m4.compose(v, q, s);
        candles.setMatrixAt(i, m4);
      });
      candles.instanceMatrix.needsUpdate = true;
      if (lineMat) { lineMat.uniforms.uProgress.value = smooth(0.1, 0.9, o); lineMat.uniforms.uTime.value = f.time; }
      streamMats.forEach((m) => { m.uniforms.uProgress.value = smooth(0, 0.6, o); m.uniforms.uTime.value = f.time; });
    },
  };
}
