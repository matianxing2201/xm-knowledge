import * as THREE from "three";

/** Planet radius. The surfer always rides at the top of the world: the planet turns below. */
export const R = 60;

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * The wave stands still in world space; the sea runs through it. Local axes: x across the wave
 * (the face looks toward +x), y up, z the way the surfer travels.
 * Two cross-sections with the same number of points, back of the wave to the flat in front of it.
 */
const BARREL: [number, number][] = [
  [-26, 0], [-19, 0.5], [-14, 1.7], [-10, 3.4], [-7.4, 4.75], [-5, 5.35], [-2.8, 5.2], [-1.1, 4.4], [-0.25, 3.1],
  [-0.75, 3.35], [-2.2, 4.3], [-4.2, 4.6], [-5.7, 3.8], [-6.2, 2.5], [-5.6, 1.25], [-4, 0.4], [-1.4, 0], [3, -0.05], [9, 0],
];
const SHOULDER: [number, number][] = [
  [-26, 0], [-19, 0.45], [-14, 1.4], [-11, 2.55], [-9.2, 3.35], [-8.4, 3.62], [-8, 3.7], [-7.75, 3.72], [-7.5, 3.7],
  [-7.25, 3.64], [-6.9, 3.5], [-6.4, 3.2], [-5.7, 2.65], [-4.9, 1.95], [-3.9, 1.2], [-2.6, 0.55], [-0.6, 0.1], [3.4, -0.05], [9, 0],
];
export const WAVE_FROM = -26;
export const WAVE_TO = 9;
const LAST = BARREL.length - 1;

const curve = (pts: [number, number][], u: number, k: 0 | 1) => {
  const i = Math.min(LAST - 1, Math.floor(u));
  const t = u - i;
  const p0 = pts[Math.max(0, i - 1)][k];
  const p1 = pts[i][k];
  const p2 = pts[i + 1][k];
  const p3 = pts[Math.min(LAST, i + 2)][k];
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
};

/** How far the lip has thrown: 0 on the open shoulder ahead, 1 in the barrel behind the surfer. */
export const breaking = (z: number) => smooth(1.5, -7.5, z);
/** Whitewater: the wave has fallen over by here. */
export const collapse = (z: number) => smooth(-15, -27, z);
export const envelope = (z: number) => smooth(38, 9, z) * smooth(-52, -30, z);

/** A point on the wave, u = 0 (back) … 18 (flat water in front), in local x, y. */
export function waveAt(u: number, z: number, out: { x: number; y: number }) {
  const b = breaking(z);
  const c = collapse(z);
  const e = envelope(z);
  // The fallen wave is the shoulder shape again, lower and lumpy.
  const k = b * (1 - smooth(0, 0.8, c));
  const flat = lerp(WAVE_FROM, WAVE_TO, u / LAST);
  const x = lerp(curve(SHOULDER, u, 0), curve(BARREL, u, 0), k);
  let y = lerp(curve(SHOULDER, u, 1), curve(BARREL, u, 1), k);
  // where the lip only starts to throw, keep it round: a straight blend would crease it
  y += Math.exp(-(((u - 8.2) / 1.1) ** 2)) * 1.25 * k * (1 - k) ** 2;
  const hump = clamp(y / 3);
  y *= 1 - 0.5 * c;
  y += c * hump * 0.34 * (Math.sin(u * 2.3 + z * 1.1) + Math.sin(z * 2.1 - u * 1.7) + Math.sin(u * 4.1 + z * 0.7) * 0.6);
  // A lip is never a ruler line.
  y += k * hump * 0.12 * Math.sin(z * 1.3 + Math.sin(z * 0.6) * 2);
  out.x = lerp(flat, x, smooth(0, 0.55, e));
  out.y = y * e;
  return out;
}

/** Local (x, y, z) wrapped onto the planet, whose centre is at (0, -R, 0). */
export function wrap(x: number, y: number, z: number, out: THREE.Vector3) {
  const a = x / R;
  const b = z / R;
  const r = R + y;
  return out.set(Math.sin(a) * r, Math.cos(a) * Math.cos(b) * r - R, Math.cos(a) * Math.sin(b) * r);
}

const q = { x: 0, y: 0 };
export function onWave(u: number, z: number, out: THREE.Vector3) {
  waveAt(u, z, q);
  return wrap(q.x, q.y, z, out);
}
const du = new THREE.Vector3();
const dz = new THREE.Vector3();
const here = new THREE.Vector3();
/** Surface normal, out of the water. */
export function waveNormal(u: number, z: number, out: THREE.Vector3) {
  onWave(u, z, here);
  onWave(Math.min(LAST - 1e-3, u + 0.06), z, du).sub(here);
  onWave(u, z + 0.1, dz).sub(here);
  return out.crossVectors(dz, du).normalize();
}

/** Grid lines, close together near `at`, from a to b. */
const spread = (a: number, b: number, n: number, power: number) =>
  Array.from({ length: n }, (_, i) => lerp(a, b, Math.pow((i + 1) / n, power)));

/**
 * One closed sphere for the whole sea. Rings run round the planet the way the surfer travels and
 * crowd together at the wave, so there is no seam and no level-of-detail step.
 */
export function buildSea(detail: number) {
  const waveRows = Math.round(150 * detail);
  const HALF = (Math.PI / 2) * R;
  // rows: u inside the wave, plain x outside it
  const rows: { u: number; x: number }[] = [];
  for (const x of spread(WAVE_FROM, -HALF + 0.4, Math.round(80 * detail), 1.35).reverse()) rows.push({ u: -1, x });
  for (let i = 0; i <= waveRows; i++) rows.push({ u: (i / waveRows) * LAST, x: 0 });
  for (const x of spread(WAVE_TO, HALF - 0.4, Math.round(110 * detail), 1.4)) rows.push({ u: -1, x });
  // columns: z, dense around the surfer
  const FULL = Math.PI * R;
  const cols = [
    ...spread(-30, -FULL, Math.round(120 * detail), 1.3).reverse(),
    ...Array.from({ length: Math.round(170 * detail) }, (_, i, ) => lerp(-30, 26, (i + 0.5) / Math.round(170 * detail))),
    ...spread(26, FULL, Math.round(120 * detail), 1.3),
  ];

  const W = cols.length;
  const count = rows.length * W;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const flat = new Float32Array(count * 3); // the undisturbed point, for noise and islands
  const info = new Float32Array(count * 4); // calm, foam, thinness of the lip, u
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  let v = 0;
  for (const row of rows)
    for (const z of cols) {
      let foam = 0;
      let thin = 0;
      let calm = 0;
      let x = row.x;
      if (row.u >= 0) {
        x = lerp(WAVE_FROM, WAVE_TO, row.u / LAST);
        onWave(row.u, z, p);
        waveNormal(Math.min(row.u, LAST - 0.07), z, n);
        const e = envelope(z);
        const b = breaking(z);
        const c = collapse(z);
        calm = e * smooth(0, 3, row.u) * smooth(LAST, LAST - 1.2, row.u);
        const lip = Math.exp(-Math.pow((row.u - 8) / 0.75, 2));
        foam = Math.max(lip * smooth(0.18, 0.6, b), c * smooth(3.5, 6, row.u) * smooth(18, 15.5, row.u)) * e;
        thin = smooth(3.4, 7, row.u) * smooth(14, 9.5, row.u) * e;
      } else {
        wrap(x, 0, z, p);
        n.set(p.x, p.y + R, p.z).normalize();
      }
      p.toArray(position, v * 3);
      n.toArray(normal, v * 3);
      wrap(x, 0, z, p);
      flat.set([p.x, p.y + R, p.z], v * 3);
      info.set([calm, foam, thin, row.u], v * 4);
      v++;
    }
  const index: number[] = [];
  for (let r = 0; r < rows.length - 1; r++)
    for (let c = 0; c < W; c++) {
      const a = r * W + c;
      const b = r * W + ((c + 1) % W);
      index.push(a, b, a + W, b, b + W, a + W);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  g.setAttribute("aFlat", new THREE.BufferAttribute(flat, 3));
  g.setAttribute("aInfo", new THREE.BufferAttribute(info, 4));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -R, 0), R + 10);
  return g;
}
