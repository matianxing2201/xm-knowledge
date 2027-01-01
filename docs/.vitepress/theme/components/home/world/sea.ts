import * as THREE from "three";
import { ISLANDS } from "./islands";

export const COLORS = {
  skyTop: "#ffb31a",
  skyLow: "#ffe9b0",
  deep: "#057f86",
  sea: "#10b3a6",
  glow: "#4fe0b8",
  shallow: "#6fe8cf",
  foam: "#fffaf0",
};

const N = ISLANDS.length;

/** Value noise with a cheap hash; fbm for texture. */
const NOISE = /* glsl */ `
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

export function seaMaterial() {
  const uniforms = {
    uTime: { value: 0 },
    uTurn: { value: new THREE.Matrix3() }, // world to planet
    uFar: { value: 1 }, // 1 seen from orbit, 0 beside the surfer
    uFlow: { value: 0 }, // metres travelled
    uIslands: { value: ISLANDS.map((i) => new THREE.Vector4(...i.dir.toArray(), i.radius)) },
    uDeep: { value: new THREE.Color(COLORS.deep) },
    uSea: { value: new THREE.Color(COLORS.sea) },
    uGlow: { value: new THREE.Color(COLORS.glow) },
    uShallow: { value: new THREE.Color(COLORS.shallow) },
    uFoam: { value: new THREE.Color(COLORS.foam) },
    uSky: { value: new THREE.Color("#9be8cd") },
  };
  const m = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.34, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        attribute vec3 aFlat; attribute vec4 aInfo;
        uniform float uTime; uniform mat3 uTurn; uniform vec4 uIslands[${N}];
        varying vec3 vSea; varying vec4 vInfo; varying float vCrest; varying float vShore; varying vec3 vWorld;
        ${NOISE}
        // Long swell lines, bent by slow noise, sharp at the crest. d is a unit direction on the planet.
        float swell(vec3 d) {
          vec3 p = d * 60.0;
          float w = noise(p * 0.045) * 9.0 + noise(p * 0.11 + 7.0) * 2.2;
          float a = sin(dot(p, vec3(0.31, 0.12, 0.42)) + w - uTime * 0.7) * 0.5 + 0.5;
          float b = sin(dot(p, vec3(-0.36, 0.47, 0.1)) + w * 0.7 - uTime * 0.55) * 0.5 + 0.5;
          float size = 0.35 + 0.65 * noise(p * 0.07 + 20.0);
          return (a * a * a * 1.15 + b * b * 0.45) * size;
        }`,
      )
      .replace(
        "#include <beginnormal_vertex>",
        /* glsl */ `
        vec3 up = normalize(aFlat);
        vec3 pd = uTurn * up;
        vShore = 9.0;
        float still = 1.0;
        for (int i = 0; i < ${N}; i++) {
          float d = acos(clamp(dot(pd, uIslands[i].xyz), -1.0, 1.0)) * 60.0 - uIslands[i].w;
          vShore = min(vShore, d);
        }
        still = smoothstep(-1.0, 7.0, vShore);
        float amp = (1.0 - aInfo.x) * still;
        vec3 t1 = normalize(cross(up, vec3(0.013, 0.021, 1.0)));
        vec3 t2 = cross(up, t1);
        const float E = 0.012;
        float h0 = swell(pd);
        float h1 = swell(normalize(uTurn * (up + t1 * E)));
        float h2 = swell(normalize(uTurn * (up + t2 * E)));
        vec3 objectNormal = normalize(normal - amp * (t1 * (h1 - h0) + t2 * (h2 - h0)) / (E * 60.0));
        vCrest = h0 * amp; vSea = pd * 60.0; vInfo = aInfo;`,
      )
      .replace("#include <begin_vertex>", "vec3 transformed = position + up * h0 * amp; vWorld = transformed;");
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        uniform float uTime, uFar, uFlow; uniform vec3 uDeep, uSea, uGlow, uShallow, uFoam, uSky;
        varying vec3 vSea; varying vec4 vInfo; varying float vCrest; varying float vShore; varying vec3 vWorld;
        ${NOISE}
        float gFoam;`,
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `
        float calm = vInfo.x, u = vInfo.w;
        float lace = noise(vSea * 0.9 + noise(vSea * 0.5) * 2.0);
        float fine = noise(vSea * 3.1 + uTime * 0.2);
        // open sea: dark troughs, bright crests
        vec3 c = mix(uDeep, uSea, smoothstep(0.0, 0.62, vCrest + lace * mix(0.18, 0.06, uFar)));
        c = mix(c, uGlow, smoothstep(0.5, 1.3, vCrest) * 0.75);
        // the face: light comes through where the water is thin
        float rise = smoothstep(17.2, 9.0, u) * step(0.0, u);
        vec3 face = mix(uSea * 0.8, uGlow, smoothstep(0.1, 0.95, rise) * 0.85);
        c = mix(c, face, calm);
        // water drawn up the face: long streaks, travelling back with the sea
        vec2 st = vec2(vWorld.z + uFlow, u);
        float streak = noise(vec3(st.x * 1.5 + st.y * 0.55, st.y * 0.32 + uTime * 0.9, 3.0));
        float thread = noise(vec3(st.x * 4.2 + st.y * 1.6, st.y * 0.7 + uTime * 1.6, 9.0));
        c = mix(c, c * 0.66, calm * smoothstep(0.42, 0.75, streak) * 0.75);
        c = mix(c, uGlow * 1.12, calm * smoothstep(0.66, 0.86, thread) * 0.42);
        // shallows round the islands
        float shal = smoothstep(4.6, 0.0, vShore + (lace - 0.5) * 1.2);
        c = mix(c, uShallow, shal * 0.92);
        // foam
        float foam = 0.0;
        foam = max(foam, smoothstep(0.98, 1.22, vCrest + (fine - 0.5) * 0.5 + (lace - 0.5) * 0.6) * 0.95);
        float ring = vShore + (lace - 0.5) * 0.9 + sin(uTime * 0.8 + vSea.x) * 0.15;
        foam = max(foam, smoothstep(0.75, 0.45, ring));
        foam = max(foam, smoothstep(0.3, 0.0, abs(ring - 2.0)) * smoothstep(0.35, 0.6, fine) * 0.8);
        // lacework left on the face by the last wave: thin, broken, stretched up the wall
        vec3 wp = vec3(st.x * 1.5 + st.y * 0.5, st.y * 0.95 + uTime * 0.8, 1.0);
        wp.xy += (noise(wp * 2.1) - 0.5) * 1.1;
        float web = smoothstep(0.075, 0.0, abs(noise(wp) - 0.5)) * smoothstep(0.42, 0.72, noise(wp * 0.45 + 5.0)) * smoothstep(0.25, 0.6, noise(wp * 5.0));
        foam = max(foam, calm * web * smoothstep(9.0, 11.0, u) * 0.8 * (1.0 - uFar));
        // the lip and the whitewater: torn at the edges, drawn out in the direction of the throw
        float torn = noise(vec3(st.x * 3.4, u * 2.2 - uTime * 2.2, 4.0)) * 0.6 + noise(vec3(st.x * 9.0, u * 4.5 - uTime * 3.0, 8.0)) * 0.4;
        foam = max(foam, smoothstep(0.3, 0.52, vInfo.y * 1.05 + (torn - 0.55) * 0.95 * step(0.02, vInfo.y)));
        gFoam = clamp(foam, 0.0, 1.0);
        // broken water is never flat white
        vec3 fc = mix(uFoam * vec3(0.62, 0.88, 0.86), uFoam, smoothstep(0.25, 0.62, mix(fine * 0.6 + lace * 0.5, torn, step(0.02, vInfo.y))));
        diffuseColor.rgb = mix(c, fc, gFoam);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = mix(roughness + uFar * 0.16, 0.95, gFoam);",
      )
      .replace(
        "#include <normal_fragment_maps>",
        /* glsl */ `
        {
          float near = (1.0 - gFoam * 0.4) * (1.0 - uFar * 0.75);
          vec3 q = vSea * 2.2 + vec3(0.0, uTime * 0.5, 0.0);
          float n0 = noise(q) + 0.5 * noise(q * 2.3);
          vec3 g = vec3(noise(q + vec3(0.12, 0, 0)) + 0.5 * noise((q + vec3(0.12, 0, 0)) * 2.3),
                        noise(q + vec3(0, 0.12, 0)) + 0.5 * noise((q + vec3(0, 0.12, 0)) * 2.3),
                        noise(q + vec3(0, 0, 0.12)) + 0.5 * noise((q + vec3(0, 0, 0.12)) * 2.3)) - n0;
          normal = normalize(normal - g * near * mix(1.0, 0.55, calm01()));
        }`,
      )
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
        {
          vec3 V = normalize(vViewPosition);
          float fr = pow(1.0 - clamp(dot(V, normal), 0.0, 1.0), 4.0);
          outgoingLight = mix(outgoingLight, uSky, fr * 0.42 * (1.0 - gFoam) * (1.0 - uFar * 0.45));
          // sunlight carried through the thin top of the wave
          outgoingLight += uGlow * vInfo.z * 0.34 * (1.0 - gFoam);
          // shaded foam goes blue-green, not brown
          outgoingLight = mix(outgoingLight, max(outgoingLight, vec3(0.36, 0.74, 0.60)), gFoam * smoothstep(0.02, 0.2, vInfo.y));
        }
        #include <opaque_fragment>`,
      )
      .replace("float gFoam;", "float gFoam; float calm01() { return vInfo.x; }");
  };
  return { material: m, uniforms };
}
