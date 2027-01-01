import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { R, clamp, lerp, smooth } from "./wave";

type Kind = "palms" | "light" | "huts" | "stack";
/** side: metres right (+) or left (−) of the surfer's lane. lap: 0–1 round the planet. */
const PLAN: { side: number; lap: number; radius: number; kind: Kind }[] = [
  { side: 25, lap: 0.075, radius: 9.5, kind: "light" },
  { side: 21, lap: 0.27, radius: 7, kind: "palms" },
  { side: 27, lap: 0.45, radius: 11, kind: "huts" },
  { side: 20, lap: 0.63, radius: 5.5, kind: "stack" },
  { side: 26, lap: 0.82, radius: 10, kind: "palms" },
  { side: 55, lap: 0.16, radius: 9, kind: "huts" },
  { side: 58, lap: 0.55, radius: 8, kind: "stack" },
  { side: -42, lap: 0.02, radius: 9, kind: "palms" },
  { side: -40, lap: 0.23, radius: 11, kind: "huts" },
  { side: -45, lap: 0.47, radius: 9.5, kind: "light" },
  { side: -41, lap: 0.7, radius: 8, kind: "stack" },
  { side: -68, lap: 0.35, radius: 10, kind: "palms" },
  { side: -70, lap: 0.86, radius: 9, kind: "stack" },
];

const at = (side: number, lap: number) => {
  const a = side / R;
  const b = lap * Math.PI * 2;
  return new THREE.Vector3(Math.sin(a), Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b));
};
export const ISLANDS = PLAN.map((p) => ({ ...p, dir: at(p.side, p.lap) }));

const SAND = new THREE.Color("#ffdc96");
const ROCK = new THREE.Color("#8f4a4d");
const ROCK_DARK = new THREE.Color("#5c2f40");
const ROCK_TOP = new THREE.Color("#c97a5c");
const GRASS = new THREE.Color("#9dbb3f");
const LEAF = new THREE.Color("#2f8f55");
const LEAF_DARK = new THREE.Color("#17614a");
const TRUNK = new THREE.Color("#8a5a3c");
const THATCH = new THREE.Color("#e7a94a");
const CREAM = new THREE.Color("#fff3d6");
const CORAL = new THREE.Color("#f0442b");
const INK = new THREE.Color("#0d2b30");

let seed = 7;
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const wob = (x: number, y: number, z: number) =>
  (Math.sin(x * 1.7 + y * 2.3) + Math.sin(y * 1.9 - z * 2.1 + 1) + Math.sin(z * 2.7 + x * 1.1 + 2)) / 3;

type Paint = THREE.Color | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color);
/** Bake colour, drop uv, so everything merges into one mesh. */
function paint(g: THREE.BufferGeometry, c: Paint) {
  const out = g.index ? g : g;
  out.deleteAttribute("uv");
  const pos = out.attributes.position;
  const nor = out.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const k = typeof c === "function" ? c(p.fromBufferAttribute(pos, i), n.fromBufferAttribute(nor, i)) : c;
    k.toArray(col, i * 3);
  }
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return out;
}
const move = (g: THREE.BufferGeometry, x: number, y: number, z: number, s = 1, ry = 0) =>
  g.applyMatrix4(
    new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
      new THREE.Vector3(s, s, s),
    ),
  );

/** Weathered block: a squashed ball with flat bedding ledges. */
function rock(x: number, y: number, z: number, w: number, h: number) {
  const g = new THREE.SphereGeometry(1, 26, 20);
  const pos = g.attributes.position;
  const p = new THREE.Vector3();
  const o = rnd() * 50;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const box = 1 / Math.max(Math.pow(Math.pow(Math.abs(p.x), 4) + Math.pow(Math.abs(p.y), 4) + Math.pow(Math.abs(p.z), 4), 0.25), 0.01);
    p.multiplyScalar(lerp(1, box, 0.7));
    const ledge = Math.abs(((p.y * 2.1 + o + 0.12 * wob(p.x * 2, o, p.z * 2)) % 1 + 1) % 1 - 0.5) * 2;
    const k = 1 + 0.16 * wob(p.x * 1.6 + o, p.y * 1.3, p.z * 1.6) - 0.13 * smooth(0.7, 1, ledge) * (Math.abs(p.y) < 0.95 ? 1 : 0);
    pos.setXYZ(i, p.x * k * w, p.y * h * (1 + 0.08 * wob(p.x + o, 0, p.z)), p.z * k * w);
  }
  g.computeVertexNormals();
  paint(g, (q, n) => {
    const t = clamp(0.5 + 0.5 * wob(o, (q.y / h) * 5, o));
    return ROCK.clone().lerp(ROCK_DARK, t * 0.6).lerp(ROCK_TOP, smooth(0.45, 0.9, n.y));
  });
  return move(g, x, y, z, 1, rnd() * 6);
}

function palm(x: number, y: number, z: number, h: number) {
  const parts: THREE.BufferGeometry[] = [];
  const lean = 0.16 + rnd() * 0.22;
  const spine = (t: number) => new THREE.Vector3(lean * h * t * t, h * t, 0);
  const trunk = new THREE.CylinderGeometry(1, 1, 1, 7, 10, true);
  const pos = trunk.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) + 0.5;
    const c = spine(t);
    const w = h * lerp(0.05, 0.026, t) * (1 + 0.12 * Math.sin(t * 63));
    pos.setXYZ(i, c.x + pos.getX(i) * w, c.y, pos.getZ(i) * w);
  }
  trunk.computeVertexNormals();
  parts.push(paint(trunk, TRUNK));
  const top = spine(1);
  const n = 10;
  for (let f = 0; f < n; f++) {
    // a frond: a folded, drooping blade with a cut edge
    const len = h * (0.5 + rnd() * 0.14);
    const seg = 12;
    const v: number[] = [];
    const ix: number[] = [];
    const up = 0.35 + 0.5 * ((f % 3) / 2);
    for (let i = 0; i <= seg; i++) {
      const t = i / seg;
      const cx = len * t * (1 - 0.18 * t);
      const cy = len * (up * t - (0.55 + up * 0.75) * t * t);
      const wide = len * 0.17 * Math.sin(Math.PI * Math.pow(t, 0.7)) * (i % 2 ? 1 : 0.42);
      v.push(cx, cy, 0, cx + len * 0.04, cy - wide * 0.55, wide, cx + len * 0.04, cy - wide * 0.55, -wide);
      if (i < seg) {
        const a = i * 3;
        ix.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a, a + 3, a + 2, a + 2, a + 3, a + 5);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    const dark = rnd();
    paint(g, (p) => LEAF_DARK.clone().lerp(LEAF, clamp(p.x / len + dark * 0.4)));
    parts.push(move(g, top.x, top.y, top.z, 1, (f / n) * Math.PI * 2 + rnd() * 0.3));
  }
  return move(mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p))!, x, y, z, 1, rnd() * 6);
}

function hut(x: number, y: number, z: number, s: number) {
  const parts = [
    move(paint(new THREE.CylinderGeometry(0.95, 0.95, 1.2, 14), CREAM), 0, 1.05, 0),
    move(paint(new THREE.CylinderGeometry(1.35, 1.35, 0.14, 14), TRUNK), 0, 0.42, 0),
    move(paint(new THREE.BoxGeometry(0.5, 0.85, 0.1), INK), 0, 0.9, 0.93),
  ];
  const roof = new THREE.ConeGeometry(1.75, 1.5, 18, 5);
  const pos = roof.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 1 - 0.1 * Math.sin((pos.getY(i) + 0.75) * 2.1) + (i % 2) * 0.03;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k);
  }
  roof.computeVertexNormals();
  parts.push(move(paint(roof, (p) => THATCH.clone().multiplyScalar(0.82 + 0.18 * Math.sin(p.y * 16))), 0, 2.35, 0));
  for (let i = 0; i < 5; i++) parts.push(move(paint(new THREE.CylinderGeometry(0.07, 0.07, 1.4, 6), TRUNK), Math.cos(i * 1.257) * 1.1, -0.2, Math.sin(i * 1.257) * 1.1));
  return move(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, x, y, z, s, rnd() * 6);
}

function lighthouse(x: number, y: number, z: number, s: number) {
  const parts: THREE.BufferGeometry[] = [];
  const r = (t: number) => lerp(1.15, 0.72, t);
  for (let i = 0; i < 5; i++)
    parts.push(move(paint(new THREE.CylinderGeometry(r((i + 1) / 5), r(i / 5), 1.5, 20), i % 2 ? CORAL : CREAM), 0, i * 1.5 + 0.75, 0));
  parts.push(move(paint(new THREE.CylinderGeometry(1.1, 0.95, 0.22, 20), INK), 0, 7.6, 0));
  parts.push(move(paint(new THREE.CylinderGeometry(0.55, 0.55, 0.95, 12), new THREE.Color("#ffd04a")), 0, 8.15, 0));
  parts.push(move(paint(new THREE.ConeGeometry(0.85, 0.75, 20), CORAL), 0, 9, 0));
  for (let i = 0; i < 8; i++) parts.push(move(paint(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5), INK), Math.cos(i * 0.785), 7.95, Math.sin(i * 0.785)));
  return move(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, x, y, z, s);
}

/** Ground of an island: beach, a bluff, a grassy top. Returns the mesh and its height function. */
function ground(radius: number, kind: Kind) {
  const o = rnd() * 40;
  const edge = (a: number) => 1 + 0.16 * Math.sin(a * 2 + o) + 0.1 * Math.sin(a * 3 + o * 2) + 0.045 * Math.sin(a * 7 + o * 3);
  const high = kind === "stack" ? 0.7 : radius * 0.17;
  const height = (x: number, z: number) => {
    const a = Math.atan2(z, x);
    const d = Math.hypot(x, z) / (radius * edge(a));
    const beach = lerp(-1.4, 0.5, smooth(1.12, 0.72, d));
    // the bluff opens to the beach on one side
    const open = smooth(0.1, 0.9, Math.cos(a - o));
    const bluff = smooth(0.7 - open * 0.22, 0.6 - open * 0.5, d);
    return beach + high * bluff * (1 + 0.1 * wob(x * 0.4 + o, 0, z * 0.4));
  };
  const rings = 44;
  const spokes = 84;
  const v: number[] = [];
  const ix: number[] = [];
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j < spokes; j++) {
      const a = (j / spokes) * Math.PI * 2;
      const d = (i / rings) * 1.22 * radius;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      v.push(x, height(x, z), z);
      if (i < rings) {
        const p = i * spokes + j;
        const q = i * spokes + ((j + 1) % spokes);
        ix.push(p, q, p + spokes, q, q + spokes, p + spokes);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  paint(g, (p, n) => {
    const top = smooth(0.7, 1.15, p.y) * smooth(0.8, 0.93, n.y);
    const cliff = smooth(0.9, 0.72, n.y) * smooth(0.45, 0.8, p.y);
    return SAND.clone().lerp(GRASS, kind === "stack" ? 0 : top).lerp(ROCK.clone().lerp(ROCK_TOP, 0.5 + 0.5 * Math.sin(p.y * 9)), cliff);
  });
  return { g: g.toNonIndexed(), height };
}

function island(radius: number, kind: Kind) {
  const { g, height } = ground(radius, kind);
  const parts = [g];
  const spot = (d0: number, d1: number) => {
    const a = rnd() * Math.PI * 2;
    const d = lerp(d0, d1, rnd()) * radius;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    return [x, height(x, z), z] as const;
  };
  const stone = (d0: number, d1: number, w: number, h: number) => {
    const [x, y, z] = spot(d0, d1);
    parts.push(rock(x, y + h * 0.3, z, w, h).toNonIndexed());
  };
  const n = Math.round(radius);
  if (kind === "stack") {
    stone(0, 0.1, radius * 0.38, radius * 0.75);
    stone(0.35, 0.5, radius * 0.24, radius * 0.45);
    stone(0.4, 0.6, radius * 0.2, radius * 0.24);
    for (let i = 0; i < 5; i++) stone(0.7, 1.05, 0.4 + rnd() * 0.7, 0.4 + rnd() * 0.5);
    parts.push(palm(...spot(0.5, 0.7), 4.2));
  } else {
    for (let i = 0; i < 4; i++) stone(0.45, 0.72, radius * (0.09 + rnd() * 0.1), radius * (0.08 + rnd() * 0.13));
    for (let i = 0; i < 7; i++) stone(0.75, 1.1, 0.3 + rnd() * 0.65, 0.25 + rnd() * 0.5);
    for (let i = 0; i < (kind === "palms" ? n * 1.5 : n * 0.8); i++) parts.push(palm(...spot(0.18, 0.86), 3.4 + rnd() * 2.6));
    if (kind === "light") parts.push(lighthouse(0, height(0, 0) - 0.2, 0, 1.15));
    if (kind === "huts") for (let i = 0; i < 4; i++) {
      const a = i * 1.5 + 0.4;
      const x = Math.cos(a) * radius * 0.42;
      const z = Math.sin(a) * radius * 0.42;
      parts.push(hut(x, height(x, z) + 0.15, z, 1.15));
    }
    if (kind === "palms") parts.push(hut(radius * 0.1, height(0, 0) + 0.1, 0, 1.1));
  }
  return mergeGeometries(parts)!;
}

function boat() {
  const hull = new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  hull.scale(0.62, 0.6, 1.9);
  const sail = (w: number, h: number, dir: number) => {
    const g = new THREE.BufferGeometry();
    const v: number[] = [];
    const ix: number[] = [];
    const k = 7;
    for (let i = 0; i <= k; i++)
      for (let j = 0; j <= k; j++) {
        const t = i / k;
        const s = (j / k) * (1 - t);
        v.push(0.35 * Math.sin(Math.PI * s) * (1 - t * 0.6), 0.55 + h * t, dir * (0.08 + w * s));
        if (i < k && j < k) {
          const a = i * (k + 1) + j;
          ix.push(a, a + 1, a + k + 1, a + 1, a + k + 2, a + k + 1);
        }
      }
    g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    return g;
  };
  return mergeGeometries(
    [
      paint(hull, (p) => (p.y > -0.18 ? CORAL : CREAM)),
      move(paint(new THREE.CylinderGeometry(0.6, 0.6, 0.06, 18).scale(1, 1, 3.05), THATCH), 0, 0, 0),
      move(paint(new THREE.CylinderGeometry(0.045, 0.06, 4.4, 6), TRUNK), 0, 2.2, 0),
      paint(sail(1.7, 3.6, -1), CREAM),
      paint(sail(1.35, 2.9, 1), CORAL),
    ].map((g) => (g.index ? g.toNonIndexed() : g)),
  )!;
}

/** Everything that turns with the planet, as one mesh. Origin at the planet's centre. */
export function buildLand() {
  seed = 7;
  const UP = new THREE.Vector3(0, 1, 0);
  const all: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry, dir: THREE.Vector3, turn: number, sink = 0, bend = false) => {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir).multiply(new THREE.Quaternion().setFromAxisAngle(UP, turn));
    if (bend) {
      // islands follow the curve of the planet
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        pos.setY(i, pos.getY(i) - (x * x + z * z) / (2 * R));
      }
    }
    g.applyMatrix4(new THREE.Matrix4().compose(dir.clone().multiplyScalar(R - sink), q, new THREE.Vector3(1, 1, 1)));
    all.push(g);
  };
  for (const i of ISLANDS) put(island(i.radius, i.kind), i.dir, 0, 0, true);
  // lone rocks and small boats between them, clear of the lane and the wave
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? lerp(14, 75, rnd()) : -lerp(34, 78, rnd());
    const dir = at(side, rnd());
    if (ISLANDS.some((k) => k.dir.angleTo(dir) * R < k.radius + 3)) continue;
    const w = 0.5 + rnd() * 1.1;
    put(rock(0, 0.1, 0, w, w * (0.8 + rnd())).toNonIndexed(), dir, 0);
  }
  for (const [side, lap, turn] of [[13, 0.17, 0.5], [15, 0.36, 2.6], [12.5, 0.72, 1], [38, 0.95, 2], [-36, 0.35, 1.2], [-37, 0.6, 3], [40, 0.66, 0.2], [-60, 0.12, 4]] as const)
    put(boat().scale(1.15, 1.15, 1.15), at(side, lap), turn, -0.55);
  return mergeGeometries(all)!;
}
