import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clamp, lerp, onWave, smooth, waveNormal } from "./wave";

const V = THREE.Vector3;
const TAU = Math.PI * 2;
export const SPEED = 9; // metres per second along the wave
const PERIOD = 4.8; // one run down the face and back up
const HIGH = 10.3; // u at the top turn
const LOW = 15.9; // u at the bottom turn
const LIP = 8.7; // u where an air leaves the wave
const TOP = 0.34; // share of the loop spent in the air
const RISE = 2.9;
const SPIN = TAU;

export type Ride = {
  pos: THREE.Vector3;
  nose: THREE.Vector3;
  up: THREE.Vector3;
  /** 0–1 while airborne, 0 on the water */
  air: number;
  /** how hard the board is turning; sign = side */
  carve: number;
  crouch: number;
  /** carve again, but late and with some overshoot: what arms and hair follow */
  swing: number;
  /** where the surfer is about to be, as a direction */
  look: THREE.Vector3;
  u: number;
  z: number;
};

const a = new V();
const b = new V();

/** Height in the ride, 0 bottom … 1 top: a long drawn bottom turn, a run up the face, a quick snap. */
const SNAP = 0.055;
const DRAWN = 0.12;
const bend = (d: number, r: number) => (Math.sqrt(d * d + r * r) - r) / (Math.sqrt(0.0625 + r * r) - r) / 2;
function climb(p: number) {
  const low = p > 0.5 ? p - 1 : p; // distance from the bottom, as a phase
  return lerp(bend(low, DRAWN), 1 - bend(p - 0.5, SNAP), smooth(0.12, 0.38, Math.abs(low)));
}

/** Metres up the wave from the flat, for u = 8 … 18: the ride moves by real distance, not by u. */
const STEP = 0.05;
const METRES = [0];
for (let i = 1; i <= 200; i++) METRES.push(METRES[i - 1] + onWave(18 - i * STEP, 0, a).distanceTo(onWave(18 - (i - 1) * STEP, 0, b)));
export const metresAt = (u: number) => {
  const i = clamp((18 - u) / STEP, 0, 199.999);
  return lerp(METRES[Math.floor(i)], METRES[Math.floor(i) + 1], i % 1);
};
export const uAt = (m: number) => {
  let i = 0;
  while (i < 199 && METRES[i + 1] < m) i++;
  return 18 - STEP * (i + clamp((m - METRES[i]) / (METRES[i + 1] - METRES[i])));
};

/** Edges of the flight, as phases. */
export const TAKEOFF = 0.5 - TOP / 2;
export const LANDING = 0.5 + TOP / 2;
/** The line being ridden: u at the top and bottom turns, and 0–1 from a plain run to an air run. */
export type Line = { high: number; low: number; air: number };

/**
 * Where the board is at a moment. Phase 0 = bottom of the wave, 0.5 = top.
 * On the water the two kinds of run blend, so changing between them never moves the board suddenly.
 */
function track(phase: number, { high, low, air }: Line, out: THREE.Vector3) {
  const p = phase - Math.floor(phase);
  const s = climb(p);
  const foot = metresAt(low);
  const uGround = uAt(lerp(foot, metresAt(high), s));
  const z = 1.1 * Math.sin(p * TAU);
  if (air <= 0) {
    onWave(uGround, z, out);
    return { u: uGround, z, fly: 0 };
  }
  // in an air run the climb goes on to the lip, then a true arc, then back down the face
  const t0 = TAKEOFF;
  const t1 = LANDING;
  if (p > t0 && p < t1 && air >= 1) {
    const t = (p - t0) / (t1 - t0);
    onWave(LIP, 1.1 * Math.sin(t0 * TAU), a);
    onWave(LIP + 1.4, 1.1 * Math.sin(t1 * TAU), b);
    out.lerpVectors(a, b, t);
    out.y += 4 * t * (1 - t) * RISE;
    out.x += 4 * t * (1 - t) * 0.5;
    return { u: LIP, z, fly: t };
  }
  const k = p <= t0 ? p / t0 : (1 - p) / (1 - t1);
  const uAir = uAt(lerp(foot, metresAt(p <= t0 ? LIP : LIP + 1.4), clamp(Math.pow(0.5 - 0.5 * Math.cos(Math.PI * clamp(k)), 0.9) * 0.5 + k * k * 0.5)));
  const u = p > t0 && p < t1 ? uGround : lerp(uGround, uAir, smooth(0, 1, air));
  onWave(u, z, out);
  return { u, z, fly: 0 };
}

/** Top turn of a normal run, and of a run kept low in front of the barrel. */
export const HIGH_LINE = HIGH;
export const LOW_LINE = 13.6;
/** Bottom turn, and the shallower one that stays in frame when the camera looks up at the lip. */
export const BOTTOM = LOW;
export const SHALLOW = 13.9;
const p0 = new V();
const p1 = new V();
const p2 = new V();
const side = new V();
function onWater(phase: number, line: Line, out: Ride) {
  const e = 0.012;
  const dt = e * PERIOD;
  const m0 = metresAt(track(phase - e, line, p0).u);
  const here = track(phase, line, out.pos);
  const m2 = metresAt(track(phase + e, line, p2).u);
  p1.copy(p2).sub(p0).divideScalar(2 * dt); // sideways and vertical speed
  // how hard it is being turned back up (−) or down (+) the face
  out.carve = Math.tanh((2 * metresAt(here.u) - m0 - m2) / (dt * dt) / 9);
  // the board points well up and down the face, more than its true track, as a surfer drives it
  out.nose.set(p1.x * 1.7, p1.y * 1.7, SPEED * 0.52).normalize();
  waveNormal(here.u, here.z, out.up);
  // compressed in the turns, long between them
  out.crouch = 0.36 + 0.6 * Math.abs(out.carve);
  out.nose.addScaledVector(out.up, -out.nose.dot(out.up)).normalize();
  // the board tips on its rail into the turn
  side.crossVectors(out.up, out.nose);
  out.up.addScaledVector(side, out.carve * 0.78).normalize();
  out.nose.addScaledVector(out.up, -out.nose.dot(out.up)).normalize();
  out.air = 0;
  out.u = here.u;
  out.z = here.z;
}
export const newRide = (): Ride => ({ pos: new V(), nose: new V(0, 0, 1), up: new V(0, 1, 0), air: 0, carve: 0, crouch: 0, swing: 0, look: new V(0, 0, 1), u: 14, z: 0 });
const edge = newRide();
/** The ride is a pure function of phase, so stills and videos are repeatable. */
export function rideAt(phase: number, line: Line, out: Ride) {
  const p = phase - Math.floor(phase);
  // slopes are read over ±0.012: next to the flight, read them from just outside it
  const before = TAKEOFF - 0.0125;
  const after = LANDING + 0.0125;
  if (line.air < 1 || p <= TAKEOFF || p >= LANDING) {
    const read = line.air < 1 ? p : p <= TAKEOFF ? Math.min(p, before) : Math.max(p, after);
    onWater(read, line, out);
    if (read !== p) {
      const here = track(p, line, out.pos);
      out.u = here.u;
      out.z = here.z;
    }
    return out;
  }
  const here = track(phase, line, out.pos);
  const t = here.fly;
  // one full turn under the feet; at both ends exactly the angles the board has on the water
  onWater(t < 0.5 ? before : after, line, edge);
  const w = t < 0.5 ? smooth(0, 0.5, t) : smooth(1, 0.5, t);
  out.nose.copy(edge.nose).lerp(side.set(0.12, 0.08, 1).normalize(), w).normalize();
  out.up.copy(edge.up).lerp(side.set(0.42, 0.95, -0.12).normalize(), w).normalize();
  out.nose.addScaledVector(out.up, -out.nose.dot(out.up)).normalize();
  out.nose.applyAxisAngle(out.up, SPIN * smooth(0.02, 0.93, t));
  out.crouch = lerp(edge.crouch, 1, w);
  out.carve = lerp(edge.carve, 0, w);
  out.air = t;
  out.u = here.u;
  out.z = here.z;
  return out;
}
export const phaseAt = (t: number) => t / PERIOD;

/** White shortboard, 1.95 m: pointed nose, squash tail, rocker. y = 0 is the deck. */
function buildBoard() {
  const L = 1.95;
  const W = 0.27;
  const seg = 48;
  const across = 14;
  const outline = (t: number) => W * Math.pow(Math.sin(Math.PI * clamp(0.075 + t * 0.925)), 0.62) * (1 - 0.12 * t);
  const rocker = (t: number) => 0.17 * Math.pow(clamp((t - 0.52) / 0.48), 2.3) + 0.05 * Math.pow(clamp((0.3 - t) / 0.3), 2);
  const v: number[] = [];
  const ix: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    for (let j = 0; j < across * 2; j++) {
      const q = (j / (across * 2)) * TAU;
      const x = Math.cos(q);
      const w = outline(t);
      const thick = 0.034 * Math.pow(clamp(w / W), 0.6);
      v.push(x * w, rocker(t) - thick + Math.sin(q) * thick * (1 - 0.25 * x * x), (t - 0.45) * L);
      if (i < seg) {
        const r = across * 2;
        const m = i * r + j;
        const n = i * r + ((j + 1) % r);
        ix.push(m, m + r, n, n, m + r, n + r);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(ix);
  g.computeVertexNormals();
  const board = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: "#fffcf8", roughness: 0.28, side: THREE.DoubleSide }));
  const fin = new THREE.Shape();
  fin.moveTo(0, 0).lineTo(0.13, 0).quadraticCurveTo(0.03, -0.05, -0.02, -0.14).quadraticCurveTo(-0.03, -0.05, 0, 0);
  const fins = new THREE.MeshStandardMaterial({ color: "#0d2b30", side: THREE.DoubleSide });
  for (const x of [-0.13, 0, 0.13]) {
    const f = new THREE.Mesh(new THREE.ShapeGeometry(fin), fins);
    f.rotation.y = -Math.PI / 2;
    f.position.set(x, -0.03, x ? -0.55 : -0.72);
    board.add(f);
  }
  // Code mark on the curved nose, drawn in deck coordinates.
  const ink = new THREE.MeshBasicMaterial({ color: "#13131c", side: THREE.DoubleSide });
  for (const [x, z, a, b] of [[-0.09, 0, -0.04, 0.04], [-0.09, 0, -0.04, -0.04], [-0.018, -0.055, 0.018, 0.055], [0.09, 0, 0.04, 0.04], [0.09, 0, 0.04, -0.04]]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(Math.hypot(a - x, b - z) + 0.009, 0.017), ink);
    const t = 0.45 + (0.72 + (z + b) / 2) / L;
    line.position.set((x + a) / 2, rocker(t) + 0.003, (t - 0.45) * L);
    line.rotation.set(-Math.PI / 2 - Math.atan((rocker(t + 0.01) - rocker(t - 0.01)) / (0.02 * L)), 0, -Math.atan2(b - z, a - x));
    board.add(line);
  }
  return board;
}

type Bone = { bone: THREE.Object3D; axis: THREE.Vector3; rest: THREE.Quaternion; len: number };

export class Surfer {
  root = new THREE.Group();
  board = buildBoard();
  private figure = new THREE.Group();
  private b: Record<string, Bone> = {};
  private faces: THREE.SkinnedMesh[] = [];
  private ready = false;

  constructor() {
    this.root.add(this.board, this.figure);
    this.board.castShadow = true;
  }

  async load(url: string) {
    const gltf = await new GLTFLoader().loadAsync(url);
    this.figure.add(gltf.scene);
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) {
        o.castShadow = o.receiveShadow = true;
        if (o.morphTargetDictionary?.Focus !== undefined && o.morphTargetDictionary.Wink !== undefined) this.faces.push(o);
        o.frustumCulled = false;
      }
    });
    const get = (n: string) => gltf.scene.getObjectByName(n)!;
    const child: Record<string, string> = { pelvis: "spine_01", spine_01: "spine_02", spine_02: "spine_03", spine_03: "neck_01", neck_01: "head" };
    for (const s of ["l", "r"]) Object.assign(child, {
      [`clavicle_${s}`]: `upperarm_${s}`, [`upperarm_${s}`]: `lowerarm_${s}`, [`lowerarm_${s}`]: `hand_${s}`,
      [`thigh_${s}`]: `calf_${s}`, [`calf_${s}`]: `foot_${s}`, [`foot_${s}`]: `ball_${s}`,
    });
    const inv = gltf.scene.matrixWorld.clone().invert();
    const at = (n: string) => get(n).getWorldPosition(new V()).applyMatrix4(inv);
    for (const n of [...Object.keys(child), "head", "hair", "hand_l", "hand_r"]) {
      const bone = get(n);
      const to = child[n] ? at(child[n]) : at(n).add(n === "head" || n === "hair" ? new V(0, 0.2, 0) : new V(n.endsWith("l") ? 0.1 : -0.1, -0.1, 0.02));
      const axis = to.sub(at(n));
      const len = axis.length();
      // rest rotation in figure space: every pose below is a figure-space turn applied on top of it
      this.b[n] = { bone, axis: axis.normalize(), len, rest: bone.getWorldQuaternion(new THREE.Quaternion()) };
    }
    this.ready = true;
  }

  /** Turn a bone so its figure-space rotation is `turn` × rest. Parents must be set first. */
  private set(name: string, turn: THREE.Quaternion) {
    const { bone, rest } = this.b[name];
    const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
    const root = this.figure.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parent.invert().multiply(root).multiply(turn).multiply(rest));
    bone.updateMatrixWorld(true);
  }

  private where(name: string) {
    return this.figure.worldToLocal(this.b[name].bone.getWorldPosition(new V()));
  }

  /** Two-bone reach: upper + lower limb to a target, bending toward `pole`. */
  private reach(upper: string, lower: string, target: THREE.Vector3, pole: THREE.Vector3, base: THREE.Quaternion) {
    const from = this.where(upper);
    const d = target.clone().sub(from);
    const l1 = this.b[upper].len;
    const l2 = this.b[lower].len;
    const dist = clamp(d.length(), 0.12, (l1 + l2) * 0.995);
    d.normalize();
    const bend = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    const cos = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    const knee = d.clone().multiplyScalar(cos).addScaledVector(bend, Math.sqrt(1 - cos * cos));
    const end = from.clone().addScaledVector(d, dist);
    const mid = from.clone().addScaledVector(knee, l1);
    const aim = (n: string, dir: THREE.Vector3) => {
      const r = this.b[n].axis.clone().applyQuaternion(base);
      return new THREE.Quaternion().setFromUnitVectors(r, dir).multiply(base);
    };
    this.set(upper, aim(upper, knee));
    this.set(lower, aim(lower, end.sub(mid).normalize()));
  }

  pose(r: Ride, t: number) {
    // root frame: x across the deck, y up off the deck, z to the nose
    const x = new V().crossVectors(r.up, r.nose);
    this.root.matrixAutoUpdate = true;
    this.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, r.up, r.nose));
    this.root.position.copy(r.pos).addScaledVector(r.up, r.air ? 0.05 : 0.075);
    this.root.updateMatrixWorld(true);
    if (!this.ready) return;

    const Q = () => new THREE.Quaternion();
    const Y = new V(0, 1, 0);
    const fly = r.air ? Math.sin(Math.PI * r.air) : 0;
    // c > 0: the snap at the top, over the toes. c < 0: the bottom turn, leaning back to the wave.
    const c = r.carve;
    const snap = Math.max(0, r.swing);
    const drawn = Math.max(0, -r.swing);
    const grab = smooth(0.3, 0.8, fly);
    const wink = smooth(0.19, 0.06, Math.abs((t % 5.6) - 4.7));
    const focus = clamp((r.crouch - 0.45) * 1.7) * (1 - wink) * (1 - grab);
    for (const face of this.faces) {
      const keys = face.morphTargetDictionary!;
      face.morphTargetInfluences![keys.Focus] = focus;
      face.morphTargetInfluences![keys.Wink] = wink;
    }
    const breathe = Math.sin(t * 2.4) * 0.012;
    // Side-on stance: right foot forward, back to the wave, chest out to the open sea (+x).
    const chest = Math.PI * 0.4;
    // Balance is between the deck and world up plus the pull of the turn.
    const inv = this.root.quaternion.clone().invert();
    const stand = new V(c * 0.75, 1, 0).applyQuaternion(inv).normalize();
    stand.lerp(Y, lerp(0.45, 0.85, fly)).normalize();
    const tilt = Q().setFromUnitVectors(Y, stand);

    // low hips do the work: the knees fold, the back stays fairly straight
    const hip = 0.84 - 0.4 * r.crouch - 0.05 * grab + breathe;
    const pelvis = new V(-0.09 - 0.05 * r.crouch, 0, -0.07 + drawn * 0.08 - snap * 0.06).add(stand.clone().multiplyScalar(hip));
    const facing = Q().setFromAxisAngle(Y, chest);
    const chestSide = new V(0, 0, 1).applyQuaternion(facing); // where the chest points
    const right = new V(1, 0, 0).applyQuaternion(facing); // figure's own +x
    const fold = (k: number) => Q().setFromAxisAngle(right, k);
    const base = tilt.clone().multiply(facing);

    const twist = (k: number) => Q().setFromAxisAngle(Y, -k);
    // shoulders lead: open to the wave in the bottom turn, thrown across in the snap
    const lead = clamp(0.4 - r.swing * 0.75 + fly * 0.2, -0.45, 1.15);
    const stoop = 0.3 + 0.32 * r.crouch + grab * 0.75;
    const trunk = (n: string, turn: number, bow: number) => this.set(n, tilt.clone().multiply(twist(turn)).multiply(fold(bow)).multiply(facing));
    trunk("pelvis", lead * 0.2, stoop * 0.75);
    // move the pelvis bone so its joint sits at the wanted place
    const P = this.b.pelvis;
    P.bone.position.copy(P.bone.parent!.worldToLocal(this.figure.localToWorld(pelvis)));
    P.bone.updateMatrixWorld(true);
    trunk("spine_01", lead * 0.4, stoop);
    trunk("spine_02", lead * 0.7, stoop * 1.05);
    trunk("spine_03", lead, stoop * 0.8);
    const torso = tilt.clone().multiply(twist(lead)).multiply(fold(stoop * 0.6)).multiply(facing);

    // the head stays nearly level and looks where the board is going next
    const eyes = r.look.clone().applyQuaternion(inv);
    // during a spin that direction passes behind the board: let the head come back to the shoulders there
    const bearing = Math.atan2(eyes.x, eyes.z);
    const yaw = lead + clamp(chest - bearing - lead, -1.15, 1.15) * smooth(Math.PI, 1.7, Math.abs(bearing));
    const level = Q().setFromUnitVectors(Y, new V(c * 0.2, 1, 0).applyQuaternion(inv).normalize());
    const neck = tilt.clone().slerp(level, 0.35).multiply(twist(lerp(lead, yaw, 0.45))).multiply(fold(stoop * 0.35)).multiply(facing);
    this.set("neck_01", neck);
    const head = tilt.clone().slerp(level, 0.6).multiply(twist(yaw)).multiply(Q().setFromAxisAngle(right, clamp(0.05 - eyes.y * 0.3, -0.25, 0.4))).multiply(facing);
    this.set("head", head);
    // Wave-shaped curl: blown back, late into every turn
    const blow = Math.sin(t * 9.1) * 0.05 + Math.sin(t * 14.3) * 0.03;
    this.set("hair", Q().setFromEuler(new THREE.Euler(-0.04 + blow * 0.6 - fly * 0.14, 0, (r.swing - c) * 0.4 + blow * 0.6)).premultiply(head));

    // feet stay on the deck: right forward, left on the tail pad with the knee dropped in
    const deck = (s: "l" | "r", z: number, turn: number, toNose: number) => {
      const ankle = new V(-0.05, 0.085, z);
      this.reach(`thigh_${s}`, `calf_${s}`, ankle, chestSide.clone().add(new V(0, 0.25, toNose)), base);
      this.set(`foot_${s}`, Q().setFromAxisAngle(Y, chest + turn));
    };
    deck("r", 0.38, -0.4, 0.45);
    deck("l", -0.5, 0.12, 0.3);

    const chestAt = this.where("spine_03");
    const arm = (s: "l" | "r", to: THREE.Vector3, open: number) => {
      this.set(`clavicle_${s}`, torso);
      this.reach(`upperarm_${s}`, `lowerarm_${s}`, to, new V(0, -0.7, 0).addScaledVector(chestSide, open), torso);
      const d = to.clone().sub(this.where(`lowerarm_${s}`)).normalize();
      this.set(`hand_${s}`, Q().setFromUnitVectors(this.b[`lowerarm_${s}`].axis.clone().applyQuaternion(torso), d).multiply(torso));
    };
    const sway = Math.sin(t * 1.9) * 0.03;
    // front hand: points the way in the bottom turn, drops over the toes in the snap, up for the spin
    const front = chestAt.clone().add(new V(0.2 - drawn * 0.42 + snap * 0.22 - fly * 0.25, -0.1 + sway + drawn * 0.12 - snap * 0.28 + fly * 0.3, 0.7 - snap * 0.24));
    // back hand: trails in the face behind in the bottom turn, swings up high in the snap
    const back = chestAt.clone().add(new V(0.1 - drawn * 0.55 - snap * 0.3, 0.02 - sway - drawn * 0.5 + snap * 0.42, -0.5 + drawn * 0.12));
    // in the air it takes the toe-side rail between the feet
    arm("r", front, -0.5);
    arm("l", back.lerp(new V(0.235, 0.03, -0.06), grab), lerp(-0.5, 0.2, grab));
  }
}
