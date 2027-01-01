import * as THREE from "three";
import { R, buildSea, clamp, lerp, smooth } from "./wave";
import { seaMaterial } from "./sea";
import { buildLand } from "./islands";
import { BOTTOM, HIGH_LINE, LANDING, LOW_LINE, SHALLOW, SPEED, Surfer, newRide, phaseAt, rideAt } from "./surfer";
import { Gulls, Spray, Wake, buildClouds } from "./effects";

/**
 * Camera stops along the scroll. s is the chapter (0 orbit, 1 face, 2 air, 3 orbit).
 * The camera sits at target + dir × dist. shift moves the picture left by a share of the width;
 * follow is how much of the surfer's own movement the camera keeps up with.
 */
type Stop = { s: number; target: [number, number, number]; dir: [number, number, number]; dist: number; fov: number; shift: number; follow: number };
const STOPS: Stop[] = [
  { s: 0, target: [0, -R, 0], dir: [0.5, 0.66, 0.56], dist: 262, fov: 34, shift: 0.17, follow: 0 },
  { s: 0.4, target: [0, -34, 0], dir: [0.42, 0.8, 0.5], dist: 128, fov: 36, shift: 0.13, follow: 0 },
  { s: 0.72, target: [-1, 1, 0], dir: [0.5, 0.7, 0.6], dist: 25, fov: 42, shift: 0.1, follow: 0.4 },
  { s: 1, target: [-3, 2.3, -0.8], dir: [0.5, -0.04, 0.86], dist: 9, fov: 42, shift: 0.14, follow: 0.5 },
  { s: 1.3, target: [-2.2, 2.3, 0], dir: [1, 0.02, -0.25], dist: 7.5, fov: 52, shift: 0.05, follow: 0.6 },
  { s: 1.5, target: [-3, 2.2, 0.6], dir: [0.62, -0.05, -0.8], dist: 7.6, fov: 60, shift: -0.04, follow: 0.4 },
  { s: 1.68, target: [-2.3, 1.9, 1], dir: [0.1, -0.02, -1], dist: 9.2, fov: 62, shift: -0.02, follow: 0.3 },
  { s: 2, target: [-4, 4.2, 0.4], dir: [0.86, -0.27, -0.42], dist: 10, fov: 46, shift: 0.15, follow: 0.4 },
  { s: 2.36, target: [-1, 2, 0], dir: [0.72, 0.62, -0.35], dist: 30, fov: 42, shift: 0.1, follow: 0.2 },
  { s: 2.66, target: [0, -36, 0], dir: [0.72, 0.5, -0.45], dist: 140, fov: 36, shift: 0.05, follow: 0 },
  { s: 3, target: [0, -R, 0], dir: [0.76, 0.42, -0.5], dist: 296, fov: 34, shift: 0.1, follow: 0 },
];

/** Smooth curve through the stops (cubic Hermite, uneven spacing), for any one number. */
function along(s: number, get: (k: Stop) => number) {
  let i = STOPS.findIndex((k) => k.s > s) - 1;
  if (i < 0) i = s <= 0 ? 0 : STOPS.length - 2;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  const slope = (j: number) => {
    // flat at the chapters, so each one settles
    if (Number.isInteger(STOPS[j].s)) return 0;
    return (get(STOPS[j + 1]) - get(STOPS[j - 1])) / (STOPS[j + 1].s - STOPS[j - 1].s);
  };
  const w = b.s - a.s;
  const t = clamp((s - a.s) / w);
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * get(a) + (t3 - 2 * t2 + t) * w * slope(i) + (3 * t2 - 2 * t3) * get(b) + (t3 - t2) * w * slope(i + 1);
}

const SUN = new THREE.Vector3(0.74, 0.66, 0.12).normalize();
const AHEAD = new THREE.Vector3(0, -0.1, 2.6);
const MEAN = new THREE.Vector3(-3.4, 1.8, 0); // middle of the ride, what "follow" is measured from

export class World {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 900);
  private sun = new THREE.DirectionalLight("#fff1cf", 3.1);
  private planet = new THREE.Group();
  private sea = seaMaterial();
  private surfer = new Surfer();
  private spray = new Spray();
  private wake = new Wake();
  private gulls = new Gulls();
  private clouds = buildClouds();
  private raw = newRide();
  private ahead = newRide();
  private pull = 0;
  private ride = newRide();
  private follow = new THREE.Vector3();
  private look = new THREE.Vector3();
  private w = 1;
  private h = 1;
  private time = 0;
  private phase = 0.08;
  private air = 0;
  private line = { high: HIGH_LINE, low: BOTTOM, air: 0 };
  private airs = false;
  private flown = false;
  private hurry = 1;
  private turn = 0.25;
  private flow = 0;
  private raf = 0;
  private disposed = false;
  private last = 0;
  /** share of the full resolution, lowered when frames come slowly */
  private quality = 1;
  private slow = 0;
  /** where the page wants to be, and where the camera has got to */
  goal = 0;
  s = 0;
  still: boolean;

  constructor(canvas: HTMLCanvasElement, opts: { still: boolean }) {
    this.still = opts.still;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0, 0);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const sea = new THREE.Mesh(buildSea(small ? 0.72 : 1), this.sea.material);
    sea.receiveShadow = true;
    sea.castShadow = true;
    const land = new THREE.Mesh(buildLand(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, side: THREE.DoubleSide }));
    land.castShadow = land.receiveShadow = true;
    this.planet.position.y = -R;
    this.planet.add(land);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
    this.scene.add(sea, this.planet, this.surfer.root, this.spray.points, this.wake.mesh, this.gulls.group, this.clouds);
    this.scene.add(this.sun, this.sun.target, new THREE.HemisphereLight("#fff0c4", "#1b8f8f", 1.55));
  }

  async load(url: string) {
    await this.surfer.load(url);
    // A visitor may have opened a note while the model was in flight.
    if (this.disposed) return;
    this.s = this.goal;
    this.advance(0);
    // the first frame compiles every shader; do it before the page is revealed
    this.render();
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    const cap = Math.sqrt(3_200_000 / (w * h));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.max(1, cap)) * this.quality);
    this.renderer.setSize(w, h, false);
    if (this.still) this.frame(0);
  }

  /** Move the world on by dt seconds. */
  private advance(dt: number) {
    if (this.still) {
      this.s = Math.round(this.goal);
      this.air = this.s === 2 ? 1 : 0;
      this.phase = this.s === 2 ? 0.4 : 0.02;
      for (let i = 0; i < 90; i++) this.simulate(1 / 60, 0.0);
      return;
    }
    this.s += (this.goal - this.s) * (1 - Math.exp(-3.4 * dt));
    if (Math.abs(this.goal - this.s) < 0.0005) this.s = this.goal;
    this.simulate(dt, 1);
  }

  private simulate(dt: number, run: number) {
    const dist = Math.exp(along(this.s, (k) => Math.log(k.dist)));
    const near = smooth(90, 26, dist);
    this.time += dt;
    // The page asks for airs in chapter 3. The line changes over half a second, and only where it
    // can finish before the lip. Until the first one the surfer hurries.
    const wants = this.s > 1.66 && this.s < 2.5;
    const f = this.phase - Math.floor(this.phase);
    if (f < 0.14 || f > LANDING + 0.01) this.airs = wants;
    if (run) this.air = clamp(this.air + (this.airs ? dt : -dt) / 0.45);
    if (!wants) this.flown = false;
    else if (this.raw.air > 0.5) this.flown = true;
    this.hurry = lerp(this.hurry, wants && !this.flown && !this.raw.air ? 2.4 : 1, 1 - Math.exp(-6 * dt));
    this.phase += phaseAt(dt) * run * this.hurry;
    const pace = lerp(0.4, 1, near) * dt * SPEED;
    this.turn += pace / R;
    this.flow += pace;
    // seen through the barrel, the surfer stays low, in the opening
    const tube = smooth(1.25, 1.5, this.s) * smooth(1.95, 1.75, this.s);
    const low = lerp(BOTTOM, SHALLOW, smooth(1.6, 1.95, this.s) * smooth(2.45, 2.2, this.s));
    // eased, so a jump through the chapters does not drag the board across the wave
    const settle = this.still ? 1 : 1 - Math.exp(-3.5 * dt);
    this.line.high = lerp(this.line.high, lerp(HIGH_LINE, LOW_LINE, tube), settle);
    this.line.low = lerp(this.line.low, low, settle);
    this.line.air = this.air;
    rideAt(this.phase, this.line, this.raw);
    // take the last corners off: the body answers a moment after the board
    const r = this.ride;
    const quick = this.still ? 1 : 1 - Math.exp(-20 * dt);
    const soft = this.still ? 1 : 1 - Math.exp(-11 * dt);
    r.pos.copy(this.raw.pos);
    r.nose.lerp(this.raw.nose, quick).normalize();
    r.up.lerp(this.raw.up, quick).normalize();
    r.carve = lerp(r.carve, this.raw.carve, soft);
    r.crouch = lerp(r.crouch, this.raw.crouch, soft);
    // a loose spring behind the carve: the arms and hair arrive late and swing past
    for (let i = 0; i < 2 && !this.still; i++) {
      this.pull += ((this.raw.carve - r.swing) * 95 - this.pull * 12) * (dt / 2);
      r.swing += this.pull * (dt / 2);
    }
    if (this.still) r.swing = this.raw.carve;
    rideAt(this.phase + 0.1, this.line, this.ahead);
    r.look.lerp(this.look.copy(this.ahead.pos).sub(this.raw.pos).add(AHEAD).normalize(), this.still ? 1 : 1 - Math.exp(-6 * dt)).normalize();
    r.air = this.raw.air;
    r.u = this.raw.u;
    r.z = this.raw.z;
    this.spray.step(dt, this.ride, near);
    this.wake.step(dt, this.ride, near, this.flow);
    this.follow.lerp(this.look.copy(this.ride.pos).sub(MEAN), this.still ? 1 : 1 - Math.exp(-3 * dt));
  }

  private place() {
    const s = this.s;
    const v = (g: "target" | "dir", i: number) => along(s, (k) => k[g][i]);
    const narrow = clamp((1.35 - this.w / this.h) / 0.75);
    const far = smooth(40, 200, Math.exp(along(s, (k) => Math.log(k.dist))));
    const target = this.look.set(v("target", 0), v("target", 1), v("target", 2)).addScaledVector(this.follow, along(s, (k) => k.follow) + 0.32 * narrow * smooth(0.6, 1, s) * smooth(1.6, 1.2, s));
    const dir = new THREE.Vector3(v("dir", 0), v("dir", 1), v("dir", 2)).normalize();
    const dist = Math.exp(along(s, (k) => Math.log(k.dist))) * lerp(1, lerp(1.12, 1.68, far), narrow);
    this.camera.position.copy(target).addScaledVector(dir, dist);
    // never under the sea
    const c = this.camera.position;
    const alt = Math.hypot(c.x, c.y + R, c.z) - R;
    if (alt < 0.55) c.y += 0.55 - alt;
    this.camera.lookAt(target);
    this.camera.fov = along(s, (k) => k.fov) + narrow * (1 - far) * 12;
    this.camera.near = lerp(0.1, 20, far);
    this.camera.aspect = this.w / this.h;
    // upright screens centre the picture; beside the barrel the surfer needs a little more room on the left
    const shift = along(s, (k) => k.shift) * (1 - narrow) - 0.2 * narrow * (1 - far) * smooth(1.6, 1.2, s);
    this.camera.setViewOffset(this.w, this.h, shift * this.w, -narrow * lerp(0.1, lerp(0.17, 0.09, smooth(2.4, 3, s)), far) * this.h, this.w, this.h);

    // the shadow map covers what the camera sees: a few metres here, half a planet from orbit
    const size = lerp(11, 74, smooth(20, 150, dist));
    const mid = this.sun.target.position.set(-2, 1.5, -1).lerp(new THREE.Vector3(0, -R, 0), smooth(20, 150, dist));
    this.sun.position.copy(mid).addScaledVector(SUN, 120);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -size;
    cam.right = cam.top = size;
    cam.near = 20;
    cam.far = 220;
    cam.updateProjectionMatrix();
    this.sun.shadow.bias = lerp(-0.0004, -0.0012, far);
    this.sun.shadow.normalBias = lerp(0.03, 0.25, far);
    this.sea.uniforms.uFar.value = smooth(18, 120, dist);
    this.spray.points.material.uniforms.uScale.value = (this.h * this.renderer.getPixelRatio()) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  private render() {
    this.place();
    this.planet.rotation.x = -this.turn;
    this.planet.updateMatrixWorld();
    this.sea.uniforms.uTurn.value.setFromMatrix4(this.planet.matrixWorld).transpose();
    this.sea.uniforms.uTime.value = this.time;
    this.sea.uniforms.uFlow.value = this.flow;
    this.surfer.pose(this.ride, this.time);
    this.gulls.step(this.time);
    this.clouds.rotation.y = this.time * 0.008;
    this.renderer.render(this.scene, this.camera);
  }

  frame(dt: number) {
    this.advance(dt);
    this.render();
  }

  start() {
    if (this.still || this.raf) return;
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.slow = dt > 0.024 ? this.slow + 1 : Math.max(0, this.slow - 2);
      if (this.slow > 45 && this.quality > 0.55) {
        this.slow = 0;
        this.quality *= 0.8;
        this.resize(this.w, this.h);
      }
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
  dispose() {
    this.disposed = true;
    this.stop();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const k of [m.material].flat()) k?.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
