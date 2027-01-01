// XM • procedural mascot for Three.js. All modelling coordinates are in mm.
import * as T from "three";
import fs from "node:fs";
const { sin, cos, PI, pow, sqrt, abs, min, max, exp } = Math;
const tau = 2 * PI;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (x) => max(0, min(1, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const V = (...args) => new T.Vector3(...args);
const joints = [],
  bones = [];
function joint(name, parent, x, y, z) {
  const p = V(x, y, z).multiplyScalar(0.001);
  const offset = p.clone();
  if (parent != null) {
    offset.sub(joints[parent]);
    (bones[parent].children ??= []).push(bones.length);
  }
  joints.push(p);
  bones.push({ name, translation: offset.toArray() });
}
joint("pelvis", null, 0, 950, 0);
joint("spine_01", 0, 0, 1045, -15);
joint("spine_02", 1, 0, 1115, -9);
joint("spine_03", 2, 0, 1180, -6);
for (const s of [1, -1]) {
  const id = bones.length,
    tag = s > 0 ? "l" : "r";
  joint("clavicle_" + tag, 3, s * 48, 1410, 0);
  joint("upperarm_" + tag, id, s * 210, 1405, 0);
  joint("lowerarm_" + tag, id + 1, s * 309, 1152, 10);
  joint("hand_" + tag, id + 2, s * 368, 889, 64);
}
joint("neck_01", 3, 0, 1514, 14);
joint("head", 12, 0, 1618, 36);
joint("hair", 13, 0, 2070, 46);
for (const s of [1, -1]) {
  const id = bones.length,
    tag = s > 0 ? "l" : "r";
  joint("thigh_" + tag, 0, s * 105, 946, 0);
  joint("calf_" + tag, id, s * 131, 515, 30);
  joint("foot_" + tag, id + 1, s * 145, 85, 0);
  joint("ball_" + tag, id + 2, s * 145, 31, 148);
}
const materials = [],
  shapes = [];
let group = 0,
  expression = 0;
function mat(name, hex, rough = 0.63) {
  materials.push({
    name,
    pbrMetallicRoughness: {
      baseColorFactor: [...new T.Color(hex).toArray(), 1],
      roughnessFactor: rough,
      metallicFactor: 0,
    },
    doubleSided: true,
  });
  return materials.length - 1;
}
const skin = mat("Peach", 0xffbb84),
  ear = mat("Apricot", 0xe87a51),
  pink = mat("Blush", 0xff8063);
const hair = mat("Espresso", 0x362d31, 0.58),
  lock = mat("Mocha", 0x413539),
  dark = mat("Licorice", 0x2d2329),
  brow = mat("Brow", 0x24191a);
const white = mat("Ivory", 0xfff8ea),
  iris = mat("Chestnut", 0x803d25, 0.38),
  eye = mat("Coffee", 0x271415, 0.34),
  shine = mat("Catchlight", 0xffffff, 0.23);
const lip = mat("Smile", 0x661c21),
  tongue = mat("Tongue", 0xff776a);
const cloud = mat("Cloud cotton", 0xffffff, 0.86),
  rib = mat("Grey knit", 0xcec7c9, 0.86),
  hem = mat("Seam", 0xaaa2aa),
  rose = mat("Rose tee", 0xea8a94);
const jog = mat("Charcoal", 0x423e43, 0.8),
  ankle = mat("Jersey", 0x373339),
  gold = mat("Mango", 0xffbc09, 0.38),
  metal = mat("Titanium", 0x8a7c80, 0.38),
  black = mat("XM", 0x17141c),
  glass = mat("Obsidian", 0x302b37, 0.19);
const skinMix = (j, k, t) => ({ [j]: 1 - t, [k]: t });
function grid(m, N, M, fn, flip = false, wrap = true) {
  let key = group * 100 + m;
  let mesh = (shapes[key] ??= {
    m,
    group,
    indices: [],
    pts: [[], [], []],
    colors: [],
    joints: [],
    weights: [],
  });
  const pos = mesh.pts[expression],
    base = pos.length / 3,
    cols = wrap ? N : N + 1;
  for (let j = 0; j <= M; j++)
    for (let i = 0; i < cols; i++) {
      const [p, rig = 13, tint = 1] = fn(i / N, j / M);
      pos.push(...p.map((x) => x * 0.001));
      if (expression) continue;
      const weights =
        typeof rig === "number" ? [[rig, 1]] : Object.entries(rig);
      for (let k = 0; k < 4; k++) {
        mesh.joints.push(+(weights[k]?.[0] ?? 0));
        mesh.weights.push(weights[k]?.[1] ?? 0);
      }
      const rgb = typeof tint === "number" ? [tint, tint, tint] : tint;
      mesh.colors.push(...rgb.map((v) => Math.round(255 * clamp(v))));
      if (j && (wrap || i < N)) {
        const c = base + j * cols + i,
          d = base + j * cols + ((i + 1) % cols),
          a = c - cols,
          b = d - cols;
        if (flip) mesh.indices.push(a, c, b, b, c, d);
        else mesh.indices.push(a, b, c, b, d, c);
      }
    }
}
function egg(m, [x, y, z], [rx, ry, rz], rig = 13, N = 20, M = 12, tint = 1) {
  grid(m, N, M, (u, v) => {
    const a = u * tau,
      e = PI * (v - 0.5);
    return [
      [x + rx * sin(a) * cos(e), y + ry * sin(e), z + rz * cos(a) * cos(e)],
      rig,
      tint,
    ];
  });
}
function curve(points, t) {
  const q = t * (points.length - 1),
    i = min(points.length - 2, Math.floor(q)),
    k = q - i;
  const a = points[max(i - 1, 0)],
    b = points[i],
    c = points[i + 1],
    d = points[min(i + 2, points.length - 1)];
  return b.map(
    (x, j) =>
      mix(x, c[j], k * k * (3 - 2 * k)) +
      0.5 * k * (1 - k) * ((1 - k) * (c[j] - a[j]) - k * (d[j] - x)),
  );
}
// Tapered swept sections, with an explicit normal for controlling the sculpted hair.
function sweep(m, points, rig, normal = [0, 0, 1], depth = 1, N = 12, M = 18) {
  const frames = [];
  for (let i = 0; i <= M; i++) {
    const t = i / M,
      p = curve(points, t),
      dir = V(...curve(points, min(1, t + 0.001)))
        .sub(V(...curve(points, max(0, t - 0.001))))
        .normalize();
    let side = dir
      .clone()
      .cross(V(...normal))
      .normalize();
    if (i && frames[i - 1].side.dot(side) < 0) side.negate();
    frames.push({ p, side, out: side.clone().cross(dir).normalize() });
  }
  grid(
    m,
    N,
    M,
    (u, v) => {
      const { p, side, out } = frames[Math.round(v * M)];
      const r = max(0.05, p[3]);
      return [
        V(...p)
          .addScaledVector(side, r * cos(u * tau))
          .addScaledVector(out, r * depth * sin(u * tau))
          .toArray(),
        typeof rig === "function" ? rig(v) : rig,
        0.86 + 0.14 * sin(PI * v),
      ];
    },
    true,
  );
}
const chin = 1576,
  F = 4.12;
const headPoint = (x, y, z) => [F * x, chin + F * y, 42 + F * z];
const profile = [
  [0, 0.08, 1, 16],
  [2, 15, 20, 13],
  [7, 29, 32, 9],
  [16, 42, 43, 4],
  [28, 53, 49, 2],
  [44, 55, 51, 0],
  [60, 56, 52, -1],
  [76, 56, 51, -2],
  [93, 51, 47, -3],
  [110, 40, 38, -2],
  [121, 25, 23, 0],
  [126, 0.1, 0.1, 0],
];
function slice(p, y) {
  let i = 1;
  while (i < p.length - 1 && p[i][0] < y) i++;
  const a = p[i - 1],
    b = p[i];
  return curve(p, (i - 1 + clamp((y - a[0]) / (b[0] - a[0]))) / (p.length - 1));
}
function forehead(x, y) {
  const [, r, d, z] = slice(profile, y);
  return z + d * pow(max(0, 1 - (x * x) / (r * r)), 0.378);
}
grid(skin, 72, 56, (u, v) => {
  const y = 126 * v,
    [, r, d, z] = slice(profile, y),
    a = u * tau,
    c = cos(a);
  const ao = 1 - 0.23 * smooth(59, 94, y) - 0.08 * smooth(17, 0, y);
  return [
    headPoint(r * sin(a), y, z + d * (c > 0 ? pow(c, 0.756) : c)),
    13,
    [ao, ao * 0.97, ao * 0.96],
  ];
});
for (const sign of [-1, 1]) {
  const x = sign * 57;
  egg(skin, headPoint(x, 29, 0), [59, 70, 39], 13, 32, 18);
  egg(ear, headPoint(x + sign * 1.4, 29.5, 7), [34, 43, 16], 13, 24, 16);
  egg(skin, headPoint(x + sign * 2, 25, 9), [22, 26, 11]);
}
egg(skin, headPoint(0, 36, 52.1), [14, 12, 12], 13, 24, 14);
function facePatch(m, x, y, rx, ry, z, bulge, rot = 0, shade = 1) {
  grid(
    m,
    32,
    6,
    (u, v) => {
      const a = tau * u,
        dx = rx * v * cos(a),
        dy = ry * v * sin(a);
      const X = x + dx * cos(rot) - dy * sin(rot),
        Y = y + dy * cos(rot) + dx * sin(rot);
      return [
        headPoint(X, Y, forehead(X, Y) + z + bulge * (1 - v * v)),
        13,
        typeof shade === "function" ? shade(v) : shade,
      ];
    },
    true,
  );
}
function line(m, pts, z) {
  sweep(
    m,
    pts.map(([x, y, w]) => [...headPoint(x, y, forehead(x, y) + z), w * F]),
    13,
    [0, 0, 1],
    0.52,
    8,
    16,
  );
}
// Three facial poses use matching topology. Neutral = happy.
group = 1;
for (expression = 0; expression < 3; expression++) {
  const focus = expression === 1,
    winking = expression === 2;
  for (const sign of [-1, 1]) {
    const shut = winking && sign === 1;
    const x = sign * 24,
      y = 46 + (focus ? -1 : 0),
      s = shut ? 0.006 : 1,
      r = sign * -0.08;
    const Z = shut ? -7 : 0;
    facePatch(white, x, y, 14 * s, 16 * s, Z + 0.55, 2, r);
    facePatch(
      iris,
      x - sign * 2,
      y - 0.9,
      10.7 * s,
      13.7 * s,
      Z + 2.3,
      1.45,
      r,
    );
    facePatch(eye, x - sign * 2, y + 0.6, 8.1 * s, 11.3 * s, Z + 3.67, 1, r);
    facePatch(shine, x + 2, y + 5, 3.25 * s, 4.1 * s, Z + 4.88, 0.48);
    facePatch(shine, x - 4, y - 5, 1.17 * s, 1.35 * s, Z + 4.75, 0.23);
    const upper = shut
      ? [
          [10, 40, 0.16],
          [19, 46, 2.1],
          [26, 47, 2.4],
          [34, 44, 1.6],
          [39, 40, 0.1],
        ]
      : [
          [10, 45, 0.1],
          [13, 55, 1.2],
          [20, 60, 2.1],
          [28, 60, 2.1],
          [36, 55, 1.9],
          [39, 48, 1.3],
          [36, 34, 0.1],
        ];
    line(
      brow,
      upper.map(([X, Y, w]) => [sign * X, Y + (focus ? -1 : 0), w]),
      2.35,
    );
    const arch = focus
      ? [
          [8, 60, 1.4],
          [14, 62, 3.7],
          [26, 68, 4.5],
          [36, 69, 2.7],
          [40, 66, 0.2],
        ]
      : [
          [10, 67, 0.65],
          [18, 72, 3.5],
          [27, 74, 4.15],
          [35, 72, 2.4],
          [39, 68, 0.13],
        ];
    line(
      brow,
      arch.map(([X, Y, w]) => [X * sign, Y + (shut ? 1 : 0), w]),
      1.4,
    );
    for (let i = -1; i <= 1; i++)
      facePatch(pink, sign * 34 + i * 3.2, 27.6, 0.85, 2.8, 0.58, 0.24, -0.5);
  }
  const smile = (m, width, base, top, bottom, z) => {
    grid(
      m,
      32,
      6,
      (u, v) => {
        const a = 2 * u - 1,
          x = width * a,
          h = pow(max(0, 1 - a * a), 0.62);
        const y = base + mix(bottom, top, v) * h;
        return [headPoint(x, y, forehead(x, y) + z)];
      },
      false,
      false,
    );
  };
  const sm = focus ? 0.22 : 1;
  smile(lip, focus ? 13 : 16, 24, focus ? -1.77 : -0.5, -14.5 * sm, 1);
  smile(white, 14.5, 23.5, -0.1, -4.1, focus ? -4 : 1.45);
  smile(tongue, 9.4, 13, 2.3, -2.7, focus ? -4 : 1.56);
}
expression = 0;
group = 0;

// Hair base hugs the temples and covers the nape.
grid(hair, 64, 26, (u, v) => {
  const a = u * tau,
    c = cos(a),
    y0 = 5 + 35 * smooth(-0.72, 0.08, c) + 49 * smooth(0.08, 0.65, c);
  const b = mix(Math.asin((y0 - 71) / 72), PI / 2, v);
  return [
    headPoint(68 * sin(a) * cos(b), 71 + 72 * sin(b), -5 + 69 * c * cos(b)),
  ];
});
function tuft(m, pts, ratio = 0.68, rig = 13, normal = [0, 0, 1]) {
  sweep(
    m,
    pts.map(([x, y, z, r]) => [...headPoint(x, y, z), r * F]),
    rig,
    normal,
    ratio,
    14,
    22,
  );
}
for (const s of [-1, 1]) {
  const mirror = (points) => points.map(([x, ...p]) => [s * x, ...p]);
  tuft(
    dark,
    mirror([
      [40, 103, 15, 8],
      [53, 79, 22, 14],
      [58, 55, 18, 10],
      [55, 34, 15, 1],
    ]),
  );
  tuft(
    hair,
    mirror([
      [44, 107, -4, 14],
      [62, 80, 3, 18],
      [74, 58, 6, 9],
      [71, 42, 4, 0.28],
    ]),
  );
  tuft(
    lock,
    mirror([
      [38, 120, 18, 9],
      [57, 97, 26, 19],
      [73, 74, 21, 17],
      [89, 68, 18, 8],
      [97, 76, 16, 0.35],
    ]),
  );
  tuft(
    hair,
    mirror([
      [9, 119, 30, 10],
      [36, 118, 39, 19],
      [61, 101, 33, 22],
      [85, 91, 20, 12],
      [101, 100, 10, 0.42],
    ]),
  );
  tuft(
    hair,
    mirror([
      [25, 131, 0, 13],
      [55, 126, -6, 17],
      [71, 118, -18, 7],
      [83, 106, -26, 0.2],
    ]),
  );
}
for (let i = -3; i <= 3; i++) {
  const a = i * 0.431;
  const back = (r, y, w, shift) => [
    r * sin(a + shift),
    y,
    -r * cos(a + shift) - 6,
    w,
  ];
  tuft(
    i % 2 ? lock : hair,
    [
      back(17, 135, 8, 0.6),
      back(49, 112, 23, 0.32),
      back(63, 79, 22, 0.09),
      back(55, 53, 15, -0.12),
      back(43, 37, 1, -0.28),
    ],
    0.65,
    13,
    [sin(a), 0, -cos(a)],
  );
  tuft(
    hair,
    [
      back(52, 92, 8, 0.1),
      back(63, 66, 22, 0),
      back(54, 39, 16, -0.21),
      back(32, 15, 0.35, -0.48),
    ],
    0.65,
    13,
    [sin(a), 0, -cos(a)],
  );
}
tuft(hair, [
  [34, 104, 41, 12],
  [14, 128, 42, 21],
  [-11, 136, 33, 18],
  [-42, 132, 20, 13],
  [-62, 143, 14, 10],
  [-66, 159, 10, 0.3],
]);
tuft(lock, [
  [18, 105, 47, 6],
  [0, 116, 55, 17],
  [-26, 118, 54, 18],
  [-56, 111, 45, 13],
  [-73, 117, 35, 6],
  [-82, 124, 29, 0.5],
]);
tuft(hair, [
  [22, 104, 49, 4],
  [9, 113, 59, 14],
  [-10, 108, 64, 17],
  [-31, 92, 60, 17],
  [-53, 88, 45, 12],
  [-69, 99, 33, 0.45],
]);
tuft(lock, [
  [35, 99, 44, 3],
  [25, 114, 54, 12],
  [10, 109, 62, 15],
  [0, 91, 62, 11],
  [-3, 71, 56, 1.2],
]);
tuft(hair, [
  [15, 104, 52, 4],
  [31, 111, 55, 13],
  [46, 100, 52, 14],
  [59, 90, 43, 10],
  [73, 93, 29, 0.4],
]);
tuft(
  lock,
  [
    [10, 127, -1, 10],
    [22, 148, 4, 15],
    [14, 169, 11, 12],
    [-1, 178, 14, 8],
    [-18, 176, 15, 5],
    [-28, 167, 15, 0.62],
  ],
  0.81,
  14,
);

// Soft tailoring and ribbed hems
function band(m, rows, rig, N = 40, steps = 24, ribs = 0) {
  grid(m, N, steps, (u, v) => {
    const [y, rx, rz, x, z] = curve(rows, v),
      a = u * tau;
    const f = 1 + ribs * cos(18 * a);
    return [
      [x + sin(a) * rx * f, y, z + cos(a) * rz * f],
      typeof rig === "function" ? rig(y, v) : rig,
      0.86 + 0.14 * sin(PI * v),
    ];
  });
}
const torso = (y) =>
  y < 1030
    ? skinMix(0, 1, smooth(951, 1030, y))
    : y < 1120
      ? skinMix(1, 2, smooth(1030, 1120, y))
      : skinMix(2, 3, smooth(1120, 1220, y));
const trunk = [
  [932, 173, 126, 0, 0],
  [962, 216, 151, 0, 2],
  [987, 220, 159, 0, 2],
  [1001, 215, 155, 0, 1],
  [1025, 219, 156, 0, 1],
  [1125, 207, 146, 0, 4],
  [1250, 193, 143, 0, 9],
  [1340, 200, 145, 0, 9],
  [1402, 219, 133, 0, 4],
  [1440, 207, 124, 0, 1],
  [1478, 151, 105, 0, 0],
  [1514, 90, 87, 0, 0],
  [1525, 63, 62, 0, 1],
];
const clothZ = (x, y) => {
  const [, w, d, , z] = slice(trunk, y);
  return z + d * sqrt(max(0, 1 - (x * x) / (w * w)));
};
band(cloud, trunk, torso, 64, 60);
band(
  rib,
  [
    [913, 184, 132, 0, 0],
    [918, 201, 148, 0, 0],
    [964, 205, 149, 0, 0],
    [973, 182, 138, 0, 0],
  ],
  torso,
  80,
  10,
  0.006,
);
band(
  skin,
  [
    [1490, 78, 74, 0, 10],
    [1534, 74, 66, 0, 15],
    [1625, 72, 66, 0, 33],
    [1670, 50, 55, 0, 35],
  ],
  (y) => skinMix(12, 13, smooth(1540, 1650, y)),
);
function patch(m, width, y0, y1, depth) {
  grid(
    m,
    28,
    22,
    (u, v) => {
      const y = mix(y0, y1, v),
        x = (u * 2 - 1) * width(v);
      return [[x, y, clothZ(x, y) + depth], torso(y)];
    },
    false,
    false,
  );
}
patch(rose, (v) => 112 * v, 1378, 1495, 5);
patch(cloud, (v) => mix(184, 117, smooth(0.12, 0.96, v)), 980, 1155, 9);
function cord(m, pts, r, z) {
  const path = pts.map(([x, y]) => [x, y, clothZ(x, y) + z, r]);
  sweep(m, path, (t) => torso(curve(path, t)[1]), [0, 0, 1], 0.8, 8, 12);
}
for (const s of [-1, 1]) {
  cord(
    hem,
    [
      [181 * s, 1000],
      [165 * s, 1060],
      [122 * s, 1139],
    ],
    3,
    10,
  );
  cord(
    metal,
    [
      [0, 1376],
      [55 * s, 1436],
      [106 * s, 1491],
    ],
    5,
    8,
  );
}
cord(
  hem,
  [
    [-116, 1154],
    [0, 1154],
    [116, 1154],
  ],
  2.6,
  9,
);
cord(
  metal,
  [
    [0, 1290],
    [0, 1377],
  ],
  6,
  5,
);
band(
  rose,
  [
    [1473, 103, 113, 0, 2],
    [1483, 108, 115, 0, 3],
    [1517, 98, 103, 0, 7],
    [1529, 75, 72, 0, 10],
  ],
  3,
);
band(
  gold,
  [
    [1289, 14, 8, 0, 170],
    [1294, 21, 12, 0, 170],
    [1340, 16, 12, 0, 166],
    [1369, 10, 10, 0, 159],
    [1373, 5, 6, 0, 159],
  ],
  3,
  18,
  14,
);
egg(gold, [0, 1375, 158], [16, 14, 11], 3);
egg(metal, [0, 1350, 177], [6, 10, 3], 3);
function poly(m, verts, depth) {
  const p = verts.map(([x, y]) => [x, y, clothZ(x, y) + depth]);
  for (let i = 1; i < p.length - 1; i++)
    grid(m, 1, 1, (u, v) => [p[v ? i + 1 : u ? i : 0], 3], false, false);
}
for (const pts of [
  [
    [49, 1357],
    [62, 1357],
    [91, 1315],
    [77, 1315],
  ],
  [
    [48, 1315],
    [63, 1315],
    [94, 1357],
    [80, 1357],
  ],
  [
    [89, 1315],
    [97, 1357],
    [108, 1357],
    [101, 1315],
  ],
  [
    [100, 1357],
    [110, 1357],
    [120, 1330],
    [110, 1327],
  ],
  [
    [110, 1327],
    [116, 1327],
    [139, 1357],
    [127, 1357],
  ],
  [
    [124, 1315],
    [131, 1357],
    [142, 1357],
    [136, 1315],
  ],
])
  poly(black, pts, 6);

const hood = (a, v) => {
  const f = (1 - cos(a)) * 0.5,
    front = pow(f, 0.43),
    back = smooth(0.38, 1, f);
  const radius = mix(144, 202, v) + 15 * sin(3 * PI * v) * front;
  const x = sin(a) * radius;
  const y =
    1383 +
    front * 174 -
    back * 6 -
    v * (12 + front * 62 + back * 127 + 40 * back * cos(a) * cos(a));
  const z =
    cos(a) * (146 + 9 * v + 10 * sin(4 * PI * v) * front) +
    12 -
    30 * back -
    35 * v * back +
    12 * front;
  return [x, y, z];
};
grid(cloud, 72, 24, (u, v) => [hood(u * tau, v), 3], true);
grid(rib, 72, 12, (u, v) => {
  const [x, y, z] = hood(u * tau, 0);
  return [[x * (1 - v * 0.59), y - 82 * v, z * (1 - v * 0.49)], 3];
});
grid(cloud, 72, 12, (u, v) => {
  const [x, y, z] = hood(u * tau, 1);
  return [[x * (1 - v * 0.65), y + 56 * v, z * (1 - v * 0.5)], 3];
});
grid(cloud, 80, 12, (u, v) => {
  const a = u * tau,
    b = v * tau,
    [x, y, z] = hood(a, 0),
    r = 5 + 19 * smooth(0, 0.9, 1 - cos(a));
  return [
    [x + r * sin(a) * cos(b), y + sin(b) * r, z + r * cos(a) * cos(b)],
    3,
  ];
});

egg(jog, [0, 875, 0], [205, 146, 140], 0, 32, 20);
for (const s of [1, -1]) {
  const arm = s > 0 ? 5 : 9,
    hand = arm + 2,
    thigh = s > 0 ? 15 : 19,
    calf = thigh + 1,
    foot = thigh + 2;
  const mirror = (rows) => rows.map(([y, w, d, x, z]) => [y, w, d, x * s, z]);
  const limb = (y) =>
    y > 1310
      ? skinMix(arm - 1, arm, smooth(1470, 1310, y))
      : skinMix(arm, arm + 1, smooth(1220, 1090, y));
  band(
    cloud,
    mirror([
      [979, 48, 51, 354, 48],
      [991, 79, 86, 353, 47],
      [1013, 87, 88, 349, 42],
      [1039, 79, 82, 343, 35],
      [1068, 86, 94, 341, 28],
      [1101, 81, 91, 326, 19],
      [1133, 92, 93, 316, 15],
      [1160, 90, 88, 303, 12],
      [1192, 82, 81, 294, 7],
      [1250, 87, 89, 272, 4],
      [1372, 97, 97, 218, 1],
      [1426, 85, 90, 193, 2],
      [1463, 58, 62, 175, 2],
      [1474, 10, 14, 163, 0],
    ]),
    limb,
    32,
    40,
  );
  band(
    rib,
    mirror([
      [930, 53, 55, 362, 55],
      [934, 65, 66, 361, 54],
      [993, 71, 70, 353, 46],
      [997, 52, 55, 351, 45],
    ]),
    arm + 1,
    64,
    10,
    0.009,
  );
  band(
    skin,
    mirror([
      [803, 43, 42, 375, 65],
      [874, 50, 49, 368, 62],
      [980, 57, 50, 352, 48],
    ]),
    (y) => skinMix(arm + 1, hand, smooth(929, 855, y)),
  );
  if (s === 1) {
    band(
      black,
      [
        [861, 51, 55, 372, 64],
        [867, 60, 65, 370, 64],
        [921, 64, 63, 364, 59],
        [926, 53, 54, 364, 59],
      ],
      (y) => skinMix(arm + 1, hand, smooth(929, 855, y)),
    );
    for (const [m, z, w, h] of [
      [metal, 121, 49, 44],
      [glass, 127, 44, 39],
    ]) {
      grid(m, 32, 12, (u, v) => {
        const q = (t) => Math.sign(t) * abs(t) ** 0.42;
        const a = u * tau,
          b = PI * (v - 0.5);
        return [
          [
            378 + w * q(sin(a) * cos(b)),
            893 + h * q(sin(b)),
            z + 16 * q(cos(a) * cos(b)),
          ],
          arm + 1,
        ];
      });
    }
    egg(gold, [430, 896, 120], [5, 9, 8], arm + 1, 12, 8);
  }
  egg(skin, [s * 374, 808, 74], [52, 83, 62], hand);
  // Four soft fingers and a thumb, individually tapered
  for (let i = 0; i < 4; i++) {
    const h = [709, 691, 695, 704][i],
      z = 27 + 30 * i;
    const pts = [
      [382, 789, z, 17],
      [385, h + 46, z + 6, 17],
      [372, h + 13, z + 9, 15],
      [361, h, z + 10, 10],
      [354, h - 1, z + 10, 0.4],
    ];
    sweep(
      skin,
      pts.map(([x, ...p]) => [s * x, ...p]),
      hand,
      [0, 0, 1],
      1,
      10,
      12,
    );
  }
  sweep(
    skin,
    [
      [353 * s, 851, 92, 19],
      [338 * s, 822, 114, 28],
      [319 * s, 787, 137, 22],
      [313 * s, 770, 138, 15],
      [314 * s, 761, 137, 0.1],
    ],
    hand,
    [0, 0, 1],
    1,
    12,
    14,
  );
  band(
    jog,
    mirror([
      [275, 65, 69, 142, 12],
      [302, 88, 92, 143, 10],
      [336, 96, 104, 141, 11],
      [375, 87, 98, 139, 9],
      [430, 98, 104, 138, 20],
      [508, 103, 108, 131, 32],
      [547, 100, 112, 129, 24],
      [665, 111, 121, 120, 14],
      [819, 120, 136, 112, 4],
      [904, 109, 121, 100, 0],
      [944, 80, 88, 91, 0],
    ]),
    (y) =>
      y > 763
        ? skinMix(0, thigh, smooth(947, 771, y))
        : skinMix(thigh, calf, smooth(601, 436, y)),
    32,
    38,
  );
  band(
    ankle,
    mirror([
      [225, 63, 61, 143, 12],
      [230, 75, 75, 143, 12],
      [297, 81, 81, 142, 12],
      [308, 59, 62, 142, 12],
    ]),
    calf,
    64,
    10,
    0.006,
  );
  band(
    skin,
    mirror([
      [51, 52, 59, 145, 17],
      [100, 59, 62, 145, 11],
      [167, 54, 53, 144, 6],
      [256, 66, 58, 143, 12],
    ]),
    (y) => skinMix(calf, foot, smooth(161, 81, y)),
    26,
    18,
  );
  egg(skin, [145 * s, 60, 12], [65, 60, 78], foot);
  egg(skin, [154 * s, 52, 85], [78, 49, 124], foot, 28, 16);
  egg(skin, [160 * s, 41, 147], [83, 40, 64], foot);
  for (let i = 0; i < 5; i++) {
    const r = [26, 22, 20, 18, 16][i];
    egg(
      skin,
      [(100 + i * 32) * s, r + 3, 195 - i * 9],
      [r, r, r + 12],
      foot,
      14,
      10,
    );
  }
}
// Warm, lightly mottled jersey baked into vertex colours
for (const part of shapes.filter(Boolean)) {
  if (part.m !== cloud) continue;
  for (let i = 0; i < part.colors.length; i += 3) {
    const x = part.pts[0][i],
      y = part.pts[0][i + 1],
      z = part.pts[0][i + 2];
    const val =
      sin(x * 30 + z * 21 + sin(29 * y)) +
      sin(42 * y + 19 * z) +
      cos(25 * x - 39 * y + 12 * z) +
      0.7 * sin(x * 69 + y * 73 + z * 68);
    const t = smooth(-1.75, 1.68, val);
    for (let c = 0; c < 3; c++)
      part.colors[i + c] = Math.round(
        part.colors[i + c] *
          mix([0.53, 0.52, 0.56][c], [0.94, 0.905, 0.908][c], t),
      );
  }
}

// Indexed GLB, neutral bind pose, independent face mesh with two blend shapes.
const views = [],
  chunks = [],
  accessors = [],
  meshes = [];
let size = 0;
function attribute(a, type, n, target = 34962, extra = {}) {
  const buf = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
  const id =
    views.push({
      buffer: 0,
      byteOffset: size,
      byteLength: buf.length,
      ...(target ? { target } : {}),
    }) - 1;
  chunks.push(buf);
  size += buf.length;
  if (size % 4) {
    chunks.push(Buffer.alloc(4 - (size % 4)));
    size += 4 - (size % 4);
  }
  return (
    accessors.push({
      bufferView: id,
      componentType:
        a instanceof Float32Array
          ? 5126
          : a instanceof Uint16Array
            ? 5123
            : 5121,
      count: a.length / n,
      type,
      ...extra,
    }) - 1
  );
}
function positions(a) {
  const box = new T.Box3().setFromArray(a);
  return attribute(a, "VEC3", 3, 34962, {
    min: box.min.toArray(),
    max: box.max.toArray(),
  });
}
for (const g of [0, 1]) {
  const primitives = [];
  for (const m of shapes.filter((p) => p && p.group === g)) {
    if (m.pts[0].length > 65535 * 3 || !m.pts[0].every(Number.isFinite))
      throw Error(materials[m.m].name);
    function geo(points) {
      const geometry = new T.BufferGeometry();
      geometry.setAttribute(
        "position",
        new T.Float32BufferAttribute(points, 3),
      );
      geometry.setIndex(m.indices);
      geometry.computeVertexNormals();
      const normals = geometry.attributes.normal.array;
      for (let i = 0; i < normals.length; i += 3)
        if (!normals[i] && !normals[i + 1] && !normals[i + 2])
          normals[i + 2] = 1;
      return [geometry.attributes.position.array, normals];
    }
    const [base, norm] = geo(m.pts[0]);
    const vertex = {
      POSITION: positions(base),
      NORMAL: attribute(norm, "VEC3", 3),
      COLOR_0: attribute(
        new Uint8Array(
          m.colors.flatMap((x, i) => (i % 3 === 2 ? [x, 255] : [x])),
        ),
        "VEC4",
        4,
        34962,
        { normalized: true },
      ),
      JOINTS_0: attribute(new Uint8Array(m.joints), "VEC4", 4),
      WEIGHTS_0: attribute(new Float32Array(m.weights), "VEC4", 4),
    };
    const prim = {
      attributes: vertex,
      indices: attribute(new Uint16Array(m.indices), "SCALAR", 1, 34963),
      material: m.m,
    };
    if (g)
      prim.targets = m.pts.slice(1).map((points) => {
        const [p, n] = geo(points);
        if (p.length !== base.length) throw Error("incompatible pose");
        return {
          POSITION: positions(p.map((v, i) => v - base[i])),
          NORMAL: attribute(
            n.map((v, i) => v - norm[i]),
            "VEC3",
            3,
          ),
        };
      });
    primitives.push(prim);
  }
  meshes.push({
    name: g ? "Expression" : "Mascot",
    primitives,
    ...(g
      ? { weights: [0, 0], extras: { targetNames: ["Focus", "Wink"] } }
      : {}),
  });
}
const bind = attribute(
  new Float32Array(
    joints.flatMap((p) =>
      new T.Matrix4().makeTranslation(-p.x, -p.y, -p.z).toArray(),
    ),
  ),
  "MAT4",
  16,
  null,
);
const nodes = [
  ...bones,
  ...meshes.map((m, i) => ({ name: m.name, mesh: i, skin: 0 })),
];
const gltf = {
  asset: { version: "2.0", generator: "XM mascot studio" },
  scene: 0,
  scenes: [{ name: "XM", nodes: [0, bones.length, bones.length + 1] }],
  nodes,
  skins: [
    {
      name: "XM_Rig",
      skeleton: 0,
      joints: bones.map((_, i) => i),
      inverseBindMatrices: bind,
    },
  ],
  meshes,
  materials,
  accessors,
  bufferViews: views,
  buffers: [{ byteLength: size }],
};
const json = JSON.stringify(gltf),
  text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
function pack(...args) {
  return Buffer.from(new Uint32Array(args).buffer);
}
fs.writeFileSync(
  new URL("../docs/public/assets/surfer.glb", import.meta.url),
  Buffer.concat([
    pack(0x46546c67, 2, 28 + text.length + size, text.length, 0x4e4f534a),
    text,
    pack(size, 0x004e4942),
    ...chunks,
  ]),
);
console.log(
  size,
  "bytes",
  shapes.filter(Boolean).reduce((a, m) => a + m.indices.length / 3, 0),
  "triangles",
);
