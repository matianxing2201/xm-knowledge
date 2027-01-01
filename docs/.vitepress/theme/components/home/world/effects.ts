import * as THREE from "three";
import { clamp, collapse, lerp, onWave, smooth, waveNormal } from "./wave";
import { SPEED, metresAt, uAt, type Ride } from "./surfer";

/** Repeatable random numbers, so a stepped recording always gives the same frames. */
let seed = 11;
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const FOAM = new THREE.Color("#fffaf0");
const p = new THREE.Vector3();
const n = new THREE.Vector3();
const a = new THREE.Vector3();

const MAX = 3200;
/** Spray: one pool of round, soft points. */
export class Spray {
  points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private pos = new Float32Array(MAX * 3);
  private look = new Float32Array(MAX * 2); // size, alpha
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private span = new Float32Array(MAX).fill(1);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private next = 0;
  private owed = { rail: 0, lip: 0, fall: 0 };
  private wasAir = false;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("aLook", new THREE.BufferAttribute(this.look, 2));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uScale: { value: 900 }, uColor: { value: FOAM } },
        vertexShader: /* glsl */ `attribute vec2 aLook; uniform float uScale; varying float vA; varying float vSoft;
          void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); vA = aLook.y; vSoft = smoothstep(0.03, 0.1, aLook.x);
            gl_PointSize = clamp(aLook.x * uScale / -v.z, 0.0, 220.0); gl_Position = projectionMatrix * v; }`,
        fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vA; varying float vSoft;
          void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = mix(smoothstep(1.0, 0.35, d), pow(max(0.0, 1.0 - d), 1.6), vSoft) * vA;
            if (a < 0.01) discard; gl_FragColor = vec4(uColor, a);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.points.frustumCulled = false;
  }

  private emit(at: THREE.Vector3, vx: number, vy: number, vz: number, size: number, life: number, alpha = 0.9) {
    const i = this.next;
    this.next = (i + 1) % MAX;
    this.pos.set([at.x, at.y, at.z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = this.span[i] = life;
    this.size[i] = size;
    this.alpha[i] = alpha;
  }

  step(dt: number, r: Ride, near: number) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) { this.look[i * 2 + 1] = 0; continue; }
      this.life[i] -= dt;
      const k = i * 3;
      const drag = Math.exp(-1.1 * dt);
      this.vel[k] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - 7.5 * dt;
      this.vel[k + 2] = lerp(-SPEED, this.vel[k + 2], drag);
      for (let j = 0; j < 3; j++) this.pos[k + j] += this.vel[k + j] * dt;
      const t = clamp(this.life[i] / this.span[i]);
      this.look[i * 2] = this.size[i] * (1.5 - 0.5 * t);
      this.look[i * 2 + 1] = smooth(0, 0.5, t) * this.alpha[i] * near;
    }
    if (near > 0.02) {
      // off the rail and the tail, thrown to the outside of the turn
      const x = new THREE.Vector3().crossVectors(r.up, r.nose);
      const push = Math.abs(r.carve);
      this.owed.rail += r.air ? 0 : dt * (60 + 1500 * push * push);
      while (this.owed.rail > 1) {
        this.owed.rail--;
        const out = -Math.sign(r.carve || 1);
        const back = rnd();
        p.copy(r.pos).addScaledVector(r.nose, 0.35 - back * 1.25).addScaledVector(x, out * 0.24).addScaledVector(r.up, 0.05);
        // a fan: the water leaves low and fast near the fins, high and slow from the rail
        const f = (0.35 + rnd() * 0.9) * (0.6 + push * 4.2);
        this.emit(p, x.x * out * f + r.up.x * f * 0.9 + (rnd() - 0.5) * 0.7, x.y * out * f + 0.5 + f * (0.55 + rnd() * 0.6), -1.6 - rnd() * 3.2,
          0.01 + Math.pow(rnd(), 4) * 0.045, 0.4 + rnd() * 0.6);
        // fine mist inside it
        if (rnd() < 0.16 * push) this.emit(p, x.x * out * f * 0.7, x.y * out * f * 0.7 + f * 0.7, -2.5, 0.25 + rnd() * 0.3, 0.35 + rnd() * 0.3, 0.3);
      }
      // the lip coming apart
      this.owed.lip += dt * 230;
      while (this.owed.lip > 1) {
        this.owed.lip--;
        const z = -1.5 - rnd() * 15;
        onWave(7.3 + rnd() * 0.9, z, p);
        this.emit(p, 0.9 + rnd() * 1.3, 0.5 + rnd() * 1.5, -SPEED * (0.3 + rnd() * 0.5), 0.014 + rnd() * rnd() * 0.065, 0.6 + rnd() * 0.7);
      }
      // whitewater boiling where the wave has fallen
      this.owed.fall += dt * 210;
      while (this.owed.fall > 1) {
        this.owed.fall--;
        const z = -11 - rnd() * 17;
        onWave(9 + rnd() * 6, z, p);
        this.emit(p, 0.6 + rnd() * 1.8, 1.4 + rnd() * 2.6, -SPEED * (0.4 + rnd() * 0.4), 0.05 + rnd() * rnd() * 0.24, 0.5 + rnd() * 0.7);
      }
      const air = r.air > 0;
      if (air !== this.wasAir)
        for (let i = 0; i < 260; i++) {
          p.copy(r.pos).addScaledVector(r.nose, (rnd() - 0.7) * 1.6);
          this.emit(p, (rnd() - 0.4) * 2.8, 1 + rnd() * 3.2, -1.5 - rnd() * 4, 0.012 + Math.pow(rnd(), 3) * 0.05, 0.5 + rnd() * 0.7);
        }
      this.wasAir = air;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aLook.needsUpdate = true;
  }
}

const TRAIL = 90;
/** The line the board draws on the face, carried back by the sea. */
export class Wake {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private trail: { u: number; z: number; on: number; flow: number }[] = [];
  private pos = new Float32Array(TRAIL * 6);
  private info = new Float32Array(TRAIL * 6);
  private owed = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("aInfo", new THREE.BufferAttribute(this.info, 3));
    const ix: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(ix);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        uniforms: { uColor: { value: FOAM } },
        vertexShader: `attribute vec3 aInfo; varying vec3 v; void main() { v = aInfo; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `uniform vec3 uColor; varying vec3 v;
          float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
          void main() {
            float e = abs(v.x);
            vec2 q = vec2(v.x * 1.7 + v.z * 0.9, v.z * 2.6 - v.x * 0.8);
            q += (vec2(n(q * 1.7), n(q * 1.7 + 9.0)) - 0.5) * 1.2;
            float t = n(q * 1.3) * 0.6 + n(q * 3.1 + 4.0) * 0.4;
            float rails = smoothstep(0.35, 0.75, e) * smoothstep(1.0, 0.85, e);
            float a = (rails * 0.8 + (1.0 - e) * 0.55) * smoothstep(0.38, 0.62, t + (v.y - 0.55) * 0.55) * min(1.0, v.y * 1.6);
            gl_FragColor = vec4(uColor, a);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  step(dt: number, r: Ride, near: number, flow: number) {
    for (const t of this.trail) t.z -= SPEED * dt;
    this.owed += dt;
    if (this.owed > 0.022 || !this.trail.length) {
      this.owed = 0;
      // it leaves from the tail: 0.75 m behind the feet, wherever the board points on the wave
      onWave(r.u, r.z, p);
      onWave(r.u - 0.1, r.z, a).sub(p).normalize();
      const u = uAt(metresAt(r.u) - 0.75 * r.nose.dot(a));
      this.trail.unshift({ u, z: r.z - 0.75 * r.nose.z, on: r.air ? 0 : 1, flow });
      this.trail.length = Math.min(this.trail.length, TRAIL);
    }
    for (let i = 0; i < TRAIL; i++) {
      const t = this.trail[Math.min(i, this.trail.length - 1)];
      const age = i / TRAIL;
      const w = 0.05 + 0.47 * Math.pow(age, 0.7);
      // across the trail, measured on the water: du and dz are metres turned into wave units
      const q = this.trail[Math.min(i + 1, this.trail.length - 1)];
      const o = this.trail[Math.max(0, Math.min(i, this.trail.length - 1) - 1)];
      onWave(clamp(t.u - 0.1, 8.6, 17.8), t.z, a);
      const metre = onWave(clamp(t.u + 0.1, 8.7, 17.9), t.z, p).distanceTo(a) / 0.2 || 1;
      const alongU = (o.u - q.u) * metre;
      const alongZ = o.z - q.z || 0.01;
      const run = Math.hypot(alongU, alongZ);
      for (const s of [0, 1]) {
        const k = (s ? w : -w) * 0.62;
        const u = clamp(t.u + (k * alongZ) / run / metre, 8.6, 17.8);
        const z = t.z - (k * alongU) / run;
        onWave(u, z, p);
        waveNormal(u, z, n);
        p.addScaledVector(n, 0.03).toArray(this.pos, (i * 2 + s) * 3);
        this.info.set([s ? 1 : -1, t.on * smooth(-1, 5, i) * Math.pow(1 - age, 1.2) * near * (1 - collapse(t.z)), t.flow], (i * 2 + s) * 3);
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aInfo.needsUpdate = true;
  }
}

/** Soft cartoon clouds: blurred discs on a canvas, a few shapes, as sprites. */
export function buildClouds() {
  const group = new THREE.Group();
  const textures = [0, 1, 2].map((k) => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const g = c.getContext("2d")!;
    g.filter = "blur(9px)";
    const puffs = [
      [[130, 160, 52], [200, 120, 66], [285, 112, 74], [360, 150, 56], [245, 168, 62]],
      [[110, 165, 42], [180, 138, 58], [262, 150, 50], [330, 118, 66], [405, 160, 46]],
      [[165, 150, 60], [250, 118, 72], [335, 152, 58]],
    ][k];
    g.fillStyle = "#ffe3a6";
    const disc = (x: number, y: number, r: number) => {
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    };
    for (const [x, y, r] of puffs) disc(x, y + 9, r);
    g.fillStyle = "#fffaf0";
    for (const [x, y, r] of puffs) disc(x, y - 5, r * 0.94);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  // near ring for the shots beside the surfer, wide ones for orbit: x, y, z, width
  const at = [
    [-70, 34, -88, 40], [18, 25, -112, 34], [72, 44, -84, 44], [96, 14, -26, 30], [92, 38, 46, 40], [40, 20, 104, 34],
    [-30, 42, 100, 42], [-92, 24, 44, 36], [-96, 46, -30, 40], [104, -62, 26, 36], [-104, -40, 40, 40], [30, -118, 88, 40], [-60, -110, -84, 44], [88, -96, -66, 38],
  ];
  at.forEach(([x, y, z, w], i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textures[i % 3], transparent: true, depthWrite: false, toneMapped: false }));
    s.position.set(x, y, z);
    s.scale.set(w, w / 2, 1);
    group.add(s);
  });
  return group;
}

/** Gulls: two hinged wings each. */
export class Gulls {
  group = new THREE.Group();
  private birds: { g: THREE.Group; l: THREE.Mesh; r: THREE.Mesh; o: number }[] = [];
  constructor() {
    const wing = new THREE.BufferGeometry();
    wing.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0.16, 0, 0, -0.14, 0.42, 0.07, 0.1, 0.42, 0.07, -0.12, 0.95, 0, -0.2], 3));
    wing.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3]);
    wing.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: "#fffaf0", side: THREE.DoubleSide, roughness: 0.8 });
    const body = new THREE.SphereGeometry(0.1, 10, 8).scale(1, 0.9, 3.2);
    for (let i = 0; i < 6; i++) {
      const g = new THREE.Group();
      const l = new THREE.Mesh(wing, mat);
      const r = new THREE.Mesh(wing, mat);
      r.scale.x = -1;
      g.add(new THREE.Mesh(body, mat), l, r);
      this.group.add(g);
      this.birds.push({ g, l, r, o: i * 1.7 });
    }
  }
  step(t: number) {
    for (const { g, l, r, o } of this.birds) {
      const k = t * 0.22 + o;
      g.position.set(8 + Math.cos(k) * (9 + o), 10 + Math.sin(k * 1.7) * 1.6 + o * 0.35, -30 + Math.sin(k) * (12 + o));
      g.rotation.set(0, -k, 0.35);
      const f = Math.sin(t * 7 + o) * 0.45 * (0.55 + 0.45 * Math.sin(t * 0.8 + o * 2)) + 0.12;
      l.rotation.z = f;
      r.rotation.z = -f;
    }
  }
}
