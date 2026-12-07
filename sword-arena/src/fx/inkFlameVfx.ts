import * as THREE from 'three';
import { getSoftParticleSpriteTexture } from '../scene/tkMaterials.ts';

/**
 * AAA Stylized Ink-Wash × Thermodynamic Flame GLSL VFX Engine (`v8.0`)
 *
 * Replaces bare additive geometric primitives (`RingGeometry` donuts & `SphereGeometry` bubbles)
 * with layered procedural FBM noise + sumi-e dry-brush (`飞白`) GLSL shaders, sculpted 3D crescent
 * ribbons, true 3D erupting earth rock spikes, jagged lightning chains, ghost afterimages,
 * billowing dust puffs, 4-point parry cross-glints, inward-sucking charge needles, overhead boss
 * charge rings, blazing phantom Red Hare, and a bounded dynamic `PointLight` impact pool.
 */

export type TelegraphFlashKind = 'white' | 'red' | 'gold';

const GLSL_NOISE_LIB = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm3(vec2 p) {
  float v = 0.0;
  float amp = 0.54;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += amp * vnoise(p);
    p = rot * p * 2.07 + vec2(13.1, 7.7);
    amp *= 0.48;
  }
  return v;
}
`;

/** Derive 4-stop thermodynamic + sumi-e color ramp from a hero signature hex color */
export function deriveElementRamp(colorHex: number): {
  ink: THREE.Color;
  mid: THREE.Color;
  hot: THREE.Color;
  core: THREE.Color;
} {
  const base = new THREE.Color(colorHex);
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);

  // Dark sumi-e tinted charcoal edge (deep crimson-black, teal-black, indigo-black, umber-black)
  const ink = new THREE.Color().setHSL(hsl.h, Math.min(0.65, hsl.s * 0.72), 0.045);
  const mid = base.clone();
  // Shift warm flames toward molten gold, cool colors toward icy cyan-white!
  const isWarm = hsl.h < 0.14 || hsl.h > 0.86;
  const hotH = isWarm ? (hsl.h > 0.86 ? 0.07 : Math.min(0.135, hsl.h + 0.065)) : hsl.h;
  const hot = new THREE.Color().setHSL(hotH, Math.max(0.25, hsl.s * 0.88), Math.min(0.84, hsl.l + 0.28));
  const core = new THREE.Color(isWarm ? 0xfff8e6 : 0xf2fbff);
  return { ink, mid, hot, core };
}

/**
 * Sculpted 3D tapered crescent slash ribbon (`u`: 0..1 along arc length, `v`: 0 outer leading razor -> 1 inner trailing ink).
 * Unlike a flat `RingGeometry`, its outer edge sweeps slightly forward and carries a beveled 3D ridge.
 */
export function buildSculptedSlashGeo(
  innerR: number,
  outerR: number,
  spanRad: number,
  segArc = 32,
  segRad = 4,
  cupHeight = 0.24
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segArc; i++) {
    const u = i / segArc; // 0..1 head->tail along arc
    const ang = (u - 0.5) * spanRad;
    // Taper crescent width smoothly to sharp dagger tips at both ends!
    const env = Math.pow(Math.sin(u * Math.PI), 0.52);
    // Slightly thicker at the front cutting half (u ~ 0.58)
    const bias = 0.78 + 0.34 * Math.sin(Math.pow(u, 0.82) * Math.PI);
    const width = (outerR - innerR) * env * bias;
    const tipR = outerR - (1 - env) * (outerR - innerR) * 0.14;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);

    for (let j = 0; j <= segRad; j++) {
      const v = j / segRad; // 0 = sharp leading edge, 1 = inner feathered tail
      const r = tipR - v * width;
      // Subtle 3D curved ridge gives volume from any camera angle!
      const yLift = Math.sin(v * Math.PI) * cupHeight * env + (1 - v) * cupHeight * 0.18 * env;
      // Oriented pointing toward +Z (`x = sin(ang)*r, z = cos(ang)*r`)
      positions.push(sa * r, yLift, ca * r);
      uvs.push(u, v);
    }
  }

  const stride = segRad + 1;
  for (let i = 0; i < segArc; i++) {
    for (let j = 0; j < segRad; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Custom GLSL Sumi-e Ink & Thermodynamic Slash Ribbon Material */
export function createInkSlashMaterial(
  colorHex: number,
  darkUnderlay = false,
  seed = 0
): THREE.ShaderMaterial {
  const ramp = deriveElementRamp(colorHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uOpacity: { value: darkUnderlay ? 0.78 : 1.0 },
      uSeed: { value: seed },
      uInk: { value: ramp.ink },
      uMid: { value: ramp.mid },
      uHot: { value: ramp.hot },
      uCore: { value: ramp.core },
      uDarkMode: { value: darkUnderlay ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uOpacity;
      uniform float uSeed;
      uniform vec3 uInk;
      uniform vec3 uMid;
      uniform vec3 uHot;
      uniform vec3 uCore;
      uniform float uDarkMode;
      varying vec2 vUv;
      ${GLSL_NOISE_LIB}

      void main() {
        // Directional streak UV stretched along arc length for authentic ink dry-brush (飞白)
        vec2 streakUv = vec2(vUv.x * 5.2 - uTime * 3.4 + uSeed * 7.1, vUv.y * 14.0 + uSeed * 3.7);
        float nStreak = fbm3(streakUv);
        float nDetail = vnoise(vec2(vUv.x * 16.0 - uTime * 5.8, vUv.y * 28.0 + uSeed));
        float brush = mix(nStreak, nDetail, 0.36);

        // Taper arc head & tail sharply; wipe gently as slash ages
        float headTail = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        float edgeSharp = smoothstep(0.0, 0.065, vUv.y);
        float tailFade = pow(max(0.0, 1.0 - vUv.y), mix(1.05, 2.2, uProgress));

        // Dry-brush ragged erosion along the trailing inner edge
        float erode = vUv.y * 0.72 + uProgress * 0.68;
        float dryMask = smoothstep(erode - 0.18, erode + 0.24, brush + (1.0 - vUv.y) * 0.42);
        float razorCore = exp(-pow(max(0.0, vUv.y - 0.09) / 0.11, 2.0));

        if (uDarkMode > 0.5) {
          float inkAlpha = headTail * edgeSharp * dryMask * (0.45 + 0.55 * (1.0 - vUv.y));
          inkAlpha *= (1.0 - smoothstep(0.48, 1.0, uProgress)) * uOpacity;
          if (inkAlpha < 0.02) discard;
          vec3 col = mix(uInk, uMid * 0.32, smoothstep(0.62, 0.95, brush) * (1.0 - vUv.y));
          gl_FragColor = vec4(col, clamp(inkAlpha, 0.0, 0.86));
          return;
        }

        // 4-stop thermodynamic energy ramp: mid -> molten hot -> incandescent white razor edge
        float heat = clamp(razorCore * 1.18 + (1.0 - vUv.y) * brush * 0.95 - uProgress * 0.35, 0.0, 1.25);
        vec3 col = mix(uMid * 0.75, uMid * 1.35, smoothstep(0.05, 0.36, heat));
        col = mix(col, uHot * 1.25, smoothstep(0.36, 0.74, heat));
        col = mix(col, uCore * 1.35, smoothstep(0.76, 1.08, heat));

        // Extra fiery hairline sparks embedded in the slash wake
        float spark = smoothstep(0.80, 0.94, nDetail) * smoothstep(0.15, 0.78, vUv.y) * (1.0 - uProgress);
        col += uCore * spark * 1.1;

        float alpha = headTail * edgeSharp * max(razorCore * (1.0 - uProgress * 0.85), dryMask * tailFade);
        alpha *= (1.0 - smoothstep(0.55, 1.0, uProgress)) * uOpacity;
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: darkUnderlay ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
}

/** Custom GLSL Ground Impact Shockwave (turbulent jagged blast front, dark ink or molten core) */
function createShockwaveDiscMaterial(colorHex: number, darkUnderlay: boolean, seed: number): THREE.ShaderMaterial {
  const ramp = deriveElementRamp(colorHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uSeed: { value: seed },
      uInk: { value: ramp.ink },
      uMid: { value: ramp.mid },
      uHot: { value: ramp.hot },
      uCore: { value: ramp.core },
      uDarkMode: { value: darkUnderlay ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uSeed;
      uniform vec3 uInk;
      uniform vec3 uMid;
      uniform vec3 uHot;
      uniform vec3 uCore;
      uniform float uDarkMode;
      varying vec2 vLocal;
      ${GLSL_NOISE_LIB}

      void main() {
        float r = length(vLocal);
        if (r > 1.0 || r < 0.001) discard;
        float ang = atan(vLocal.y, vLocal.x);

        // Seamless periodic radial coordinates (no atan seam at +-PI!)
        vec2 radialDir = vLocal / r;
        float n1 = fbm3(radialDir * 4.5 + vec2(r * 3.2 - uTime * 2.4, uSeed * 5.3));
        float n2 = fbm3(radialDir * 9.5 + vec2(r * 6.0 - uTime * 4.2, uSeed * 9.1));
        float rays = vnoise(radialDir * 14.0 + vec2(uSeed * 3.1, -uProgress * 2.0));

        // Ease-out expanding jagged ring radius
        float front = mix(0.14, 0.89, 1.0 - pow(1.0 - uProgress, 2.35));
        float jag = (n1 - 0.5) * 0.14 + (n2 - 0.5) * 0.07;
        float dist = r - (front + jag);

        float thickness = mix(0.24, 0.09, uProgress);
        float outerCut = 1.0 - smoothstep(-0.015, 0.055, dist);
        float innerTail = smoothstep(-thickness * (1.2 + rays * 0.8), 0.0, dist);
        float band = outerCut * innerTail;

        // Secondary cracked radial shock streaks shooting behind the front
        float crackRays = smoothstep(0.60, 0.90, rays) * smoothstep(front - 0.36, front, r) * outerCut;
        float fadeOut = 1.0 - smoothstep(0.32, 1.0, uProgress);
        float rimFade = 1.0 - smoothstep(0.86, 1.0, r);

        if (uDarkMode > 0.5) {
          float inkMask = band * smoothstep(0.26, 0.72, n1 + (1.0 - abs(dist) / max(0.04, thickness)) * 0.45);
          inkMask = max(inkMask, crackRays * 0.48);
          float a = inkMask * fadeOut * rimFade * 0.72;
          if (a < 0.02) discard;
          vec3 c = mix(uInk, vec3(0.12, 0.10, 0.09), n2 * 0.35);
          gl_FragColor = vec4(c, a);
          return;
        }

        float ridge = exp(-pow(dist / max(0.018, thickness * 0.24), 2.0));
        float heat = clamp(ridge * 1.15 + band * n2 * 0.92 + crackRays * 0.55 - uProgress * 0.28, 0.0, 1.3);
        vec3 col = mix(uMid, uHot * 1.28, smoothstep(0.28, 0.68, heat));
        col = mix(col, uCore * 1.38, smoothstep(0.72, 1.08, heat));
        float a = clamp((band * (0.45 + 0.55 * n1) + ridge * 0.85 + crackRays * 0.5) * fadeOut * rimFade, 0.0, 1.0);
        // Subtle crisp angle modulation avoids sterile circle look
        a *= 0.84 + 0.16 * sin(ang * 5.0 + uSeed * 6.0);
        if (a < 0.015) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: darkUnderlay ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
}

/** Custom GLSL Helical Flame & Ink Vortex Pillar (replaces soap-bubble Musou domes!) */
function createFlamePillarMaterial(colorHex: number, darkUnderlay: boolean, seed: number): THREE.ShaderMaterial {
  const ramp = deriveElementRamp(colorHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uSeed: { value: seed },
      uInk: { value: ramp.ink },
      uMid: { value: ramp.mid },
      uHot: { value: ramp.hot },
      uCore: { value: ramp.core },
      uDarkMode: { value: darkUnderlay ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        // Flare top outward dramatically as eruption blossoms + subtle helical wave
        float flare = 1.0 + pow(uv.y, 1.45) * (0.55 + uProgress * 0.95);
        float ang = uv.y * 2.6 - uTime * 3.8;
        float ca = cos(ang), sa = sin(ang);
        vec2 xz = vec2(p.x * ca - p.z * sa, p.x * sa + p.z * ca) * flare;
        p.x = xz.x;
        p.z = xz.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform float uSeed;
      uniform vec3 uInk;
      uniform vec3 uMid;
      uniform vec3 uHot;
      uniform vec3 uCore;
      uniform float uDarkMode;
      varying vec2 vUv;
      ${GLSL_NOISE_LIB}

      void main() {
        // Seamless horizontal wrapping via sin/cos of u*2PI
        float a = vUv.x * 6.2831853;
        vec2 ring = vec2(cos(a), sin(a));
        float spiral = vUv.y * 4.2 - uTime * 5.2;
        float n1 = fbm3(ring * 2.6 + vec2(spiral, uSeed * 4.3));
        float n2 = fbm3(ring * 5.4 + vec2(vUv.y * 7.5 - uTime * 8.4, uSeed * 8.1));
        float tongues = mix(n1, n2, 0.44);

        // Strong base, ragged licking flame tongues vanishing toward top
        float baseMask = smoothstep(0.0, 0.14, vUv.y);
        float topFade = pow(max(0.0, 1.0 - vUv.y), 0.85);
        float erode = vUv.y * 0.78 + uProgress * 0.62;
        float mask = smoothstep(erode - 0.16, erode + 0.24, tongues + (1.0 - vUv.y) * 0.36);
        float lifeFade = (1.0 - smoothstep(0.42, 1.0, uProgress));

        if (uDarkMode > 0.5) {
          float al = baseMask * topFade * mask * lifeFade * 0.62;
          if (al < 0.02) discard;
          gl_FragColor = vec4(uInk, al);
          return;
        }

        float heat = clamp((1.0 - vUv.y * 0.65) * tongues * 1.45 - uProgress * 0.35, 0.0, 1.3);
        vec3 col = mix(uMid, uHot * 1.25, smoothstep(0.28, 0.66, heat));
        col = mix(col, uCore * 1.35, smoothstep(0.70, 1.05, heat));
        float al = baseMask * topFade * mask * lifeFade * 0.92;
        if (al < 0.015) discard;
        gl_FragColor = vec4(col, clamp(al, 0.0, 0.95));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: darkUnderlay ? THREE.NormalBlending : THREE.AdditiveBlending,
  });
}

/** Custom GLSL Telegraph Ground Hazard Ring (crisp brush/rune ticks + inward charge pulse!) */
export function createTelegraphShaderMaterial(colorHex: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uCore: { value: new THREE.Color(0xfff6dc) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uProgress;
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec2 vLocal;
      ${GLSL_NOISE_LIB}

      void main() {
        float r = length(vLocal);
        if (r > 1.0 || r < 0.001) discard;
        float ang = atan(vLocal.y, vLocal.x);
        vec2 dir = vLocal / r;

        float brush = vnoise(dir * 10.0 + vec2(uTime * 1.2, r * 4.0));
        // Crisp outer brush-painted boundary ring with subtle segmented ticks
        float outerRim = smoothstep(0.89, 0.95, r) * (1.0 - smoothstep(0.96, 1.0, r));
        float ticks = 0.62 + 0.38 * smoothstep(0.15, 0.5, sin(ang * 16.0 - uTime * 3.2));
        outerRim *= (0.75 + 0.25 * brush) * ticks;

        // Expanding inner timing circle that meets the rim right at impact (progress = 1.0!)
        float fillR = mix(0.08, 0.95, clamp(uProgress, 0.0, 1.0));
        float innerFill = (1.0 - smoothstep(fillR - 0.02, fillR + 0.01, r)) * (0.10 + 0.20 * uProgress);
        float fillFront = exp(-pow((r - fillR) / 0.032, 2.0)) * (0.55 + 0.45 * uProgress);

        // Final 25% anticipation flash so dodge/parry timing is razor readable!
        float flash = smoothstep(0.74, 0.98, uProgress) * (0.55 + 0.45 * sin(uTime * 42.0));
        float smokeTex = 0.72 + 0.28 * fbm3(dir * 3.6 + vec2(r * 3.0 - uTime * 2.2, 1.7));

        vec3 col = mix(uColor, uCore, clamp(fillFront * 0.7 + flash * 0.45, 0.0, 1.0));
        float alpha = (outerRim * 0.95 + fillFront * 0.85 + innerFill * smokeTex);
        alpha *= (0.75 + 0.35 * flash);
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/** Custom GLSL Billowing Dust / Ember-Smoke Cloud Sprite */
function createDustPuffMaterial(colorHex: number, darkInk: boolean): THREE.ShaderMaterial {
  const c = new THREE.Color(colorHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uProgress: { value: 0 },
      uSeed: { value: Math.random() * 10 },
      uColor: { value: darkInk ? new THREE.Color(0x161210) : c },
      uRim: { value: c },
      uDark: { value: darkInk ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vLocal;
      void main() {
        vLocal = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uProgress;
      uniform float uSeed;
      uniform vec3 uColor;
      uniform vec3 uRim;
      uniform float uDark;
      varying vec2 vLocal;
      ${GLSL_NOISE_LIB}

      void main() {
        float r = length(vLocal);
        if (r > 1.0) discard;
        float n = fbm3(vLocal * 2.4 + vec2(uSeed, uProgress * 1.4));
        float soft = pow(max(0.0, 1.0 - r), 1.35) * smoothstep(0.18 + uProgress * 0.45, 0.78, n + (1.0 - r) * 0.48);
        float env = smoothstep(0.0, 0.14, uProgress) * (1.0 - smoothstep(0.32, 1.0, uProgress));
        float a = soft * env * (uDark > 0.5 ? 0.56 : 0.44);
        if (a < 0.015) discard;
        vec3 col = uDark > 0.5
          ? mix(uColor, uRim * 0.55, smoothstep(0.58, 0.92, n) * (1.0 - uProgress))
          : mix(uColor, vec3(0.78, 0.72, 0.62), 0.55);
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}

/** Custom GLSL Blade Weapon Flame Aura (for Lu Bu's Demon Flame Halberd buff!) */
export function createWeaponFlameMaterial(colorHex = 0xff3214): THREE.ShaderMaterial {
  const ramp = deriveElementRamp(colorHex);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uMid: { value: ramp.mid },
      uHot: { value: ramp.hot },
      uCore: { value: ramp.core },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float sway = sin(uv.y * 8.0 - uTime * 16.0) * 0.025 * uv.y;
        p.x += sway;
        p.z += cos(uv.y * 6.5 - uTime * 14.0) * 0.02 * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uMid;
      uniform vec3 uHot;
      uniform vec3 uCore;
      varying vec2 vUv;
      ${GLSL_NOISE_LIB}

      void main() {
        float n = fbm3(vec2(vUv.x * 4.0, vUv.y * 5.5 - uTime * 7.5));
        float edge = sin(vUv.x * 3.1415926);
        float tip = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
        float mask = smoothstep(0.28, 0.78, n * tip * (0.45 + 0.75 * edge));
        float heat = clamp(n * 1.25 * (1.0 - vUv.y * 0.35), 0.0, 1.2);
        vec3 col = mix(uMid, uHot * 1.3, smoothstep(0.25, 0.65, heat));
        col = mix(col, uCore * 1.4, smoothstep(0.68, 1.05, heat));
        float a = mask * tip * edge * uIntensity * 0.92;
        if (a < 0.02) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

interface ActiveShaderFx {
  mesh: THREE.Object3D;
  mats: THREE.ShaderMaterial[];
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  scaleYMult?: number;
  spinY: number;
  riseSpeed: number;
  ownedGeo?: THREE.BufferGeometry;
  billboard?: boolean;
  vel?: THREE.Vector3;
}

interface ActiveRockSpike {
  mesh: THREE.Group;
  baseY: number;
  maxRise: number;
  age: number;
  maxAge: number;
  delay: number;
  glowMat: THREE.MeshBasicMaterial;
}

interface ActiveFlashLight {
  light: THREE.PointLight;
  active: boolean;
  age: number;
  maxAge: number;
  peak: number;
}

interface ActiveEmber {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  r: number;
  g: number;
  b: number;
  size: number;
}

interface ActiveGhost {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

interface ActivePhantomHare {
  group: THREE.Group;
  x: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
  age: number;
  maxAge: number;
  fireCd: number;
  hitPlayer: boolean;
  legs: THREE.Object3D[];
  flameMats: THREE.ShaderMaterial[];
  onTrail?: (x: number, z: number) => void;
  onTickHit?: (x: number, z: number, dx: number, dz: number, hitPlayerAlready: boolean) => boolean;
}

/** Pooled AAA Shader VFX manager attached inside `SiegePhysicsAndMusouFX` */
export class InkFlameFXSystem {
  public readonly group = new THREE.Group();
  private shaderFx: ActiveShaderFx[] = [];
  private spikes: ActiveRockSpike[] = [];
  private lights: ActiveFlashLight[] = [];
  private ghosts: ActiveGhost[] = [];
  private phares: ActivePhantomHare[] = [];
  private seedCounter = 1;
  /** Persistent hidden keep-alive materials so expired skill FX never drop WebGLProgram refcount to 0 */
  private keepAliveGroup = new THREE.Group();
  private keepAliveMats: THREE.Material[] = [];
  private maxLightSlots = 3;
  private vfxScale = 1.0;

  // Shared reusable geometries (disposed cleanly on dispose())
  private planeGeo = new THREE.PlaneGeometry(2, 2, 1, 1);
  private pillarGeo = new THREE.CylinderGeometry(0.68, 0.52, 1.0, 24, 10, true);
  private spikeGeo: THREE.BufferGeometry;
  private rockMat: THREE.MeshStandardMaterial;

  // GPU-lightweight rising incandescent ember pool (single Points draw call!)
  private readonly maxEmbers = 240;
  private embers: ActiveEmber[] = [];
  private emberPos: Float32Array;
  private emberCol: Float32Array;
  private emberGeo: THREE.BufferGeometry;
  private emberPoints: THREE.Points;

  // Shared sculpted 3D ghost humanoid geometry
  private ghostTorsoGeo = new THREE.CylinderGeometry(0.24, 0.19, 0.72, 7);
  private ghostHeadGeo = new THREE.SphereGeometry(0.13, 7, 6);
  private ghostCapeGeo = new THREE.PlaneGeometry(0.56, 1.05);

  // Per-hero overhead charge ring pools (`灭世赤环`)
  private chargeRings = new Map<string, { group: THREE.Group; mats: THREE.MeshBasicMaterial[]; lastFrame: number }>();
  private frameCounter = 0;

  constructor(private heightAt: (x: number, z: number) => number) {
    this.group.name = 'InkFlameFXSystem';
    this.pillarGeo.translate(0, 0.5, 0);

    // Sculpted irregular jagged obsidian/earth rock shard for erupting spikes
    this.spikeGeo = new THREE.ConeGeometry(0.32, 1.55, 6, 3);
    this.spikeGeo.translate(0, 0.62, 0);
    const pa = this.spikeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pa.count; i++) {
      const vx = pa.getX(i);
      const vy = pa.getY(i);
      const vz = pa.getZ(i);
      const n = Math.sin(i * 4.3 + vy * 5.1) * 0.16;
      const kink = vy > 0.8 ? 0.08 * Math.sin(vy * 3.0) : 0;
      pa.setXYZ(i, vx * (1 + n) + kink, vy, vz * (1 - n * 0.7));
    }
    this.spikeGeo.computeVertexNormals();
    this.rockMat = new THREE.MeshStandardMaterial({
      color: 0x3b332c,
      roughness: 0.92,
      metalness: 0.08,
      flatShading: true,
    });

    // Pooled dynamic impact PointLights — ALWAYS keep active tier visible=true with intensity=0
    // so casting skills NEVER flips Three.js NUM_POINT_LIGHTS and triggers mid-combat shader recompilation!
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 18, 1.7);
      l.position.set(0, -100, 0);
      l.visible = true;
      this.group.add(l);
      this.lights.push({ light: l, active: false, age: 1, maxAge: 1, peak: 0 });
    }

    // Hidden shader keep-alive meshes: renderer.compile() pre-warms every custom GLSL skill variant
    // during level load, and keeping refcount >= 1 stops gl.deleteProgram + first-cast stall mid-fight!
    this.keepAliveGroup.visible = false;
    this.keepAliveGroup.position.set(0, -500, 0);
    const warmMats: THREE.Material[] = [
      createInkSlashMaterial(0xff3814, false, 0),
      createInkSlashMaterial(0xff3814, true, 0),
      createShockwaveDiscMaterial(0xff3814, false, 0),
      createShockwaveDiscMaterial(0xff3814, true, 0),
      createFlamePillarMaterial(0xff3814, false, 0),
      createFlamePillarMaterial(0xff3814, true, 0),
      createTelegraphShaderMaterial(0xff3814),
      createDustPuffMaterial(0x9a8c7a, false),
      createDustPuffMaterial(0x181412, true),
      createWeaponFlameMaterial(0xff3814),
    ];
    for (const m of warmMats) {
      const dummy = new THREE.Mesh(this.planeGeo, m);
      dummy.frustumCulled = false;
      this.keepAliveGroup.add(dummy);
      this.keepAliveMats.push(m);
    }
    this.group.add(this.keepAliveGroup);

    // Incandescent ember Points pool
    this.emberPos = new Float32Array(this.maxEmbers * 3);
    this.emberCol = new Float32Array(this.maxEmbers * 3);
    for (let i = 0; i < this.maxEmbers; i++) {
      this.embers.push({ alive: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, age: 0, maxAge: 1, r: 1, g: 0.6, b: 0.2, size: 1 });
      this.emberPos[i * 3 + 1] = -999;
    }
    this.emberGeo = new THREE.BufferGeometry();
    this.emberGeo.setAttribute('position', new THREE.BufferAttribute(this.emberPos, 3));
    this.emberGeo.setAttribute('color', new THREE.BufferAttribute(this.emberCol, 3));
    const emberMat = new THREE.PointsMaterial({
      size: 0.28,
      map: getSoftParticleSpriteTexture(),
      alphaTest: 0.02,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.emberPoints = new THREE.Points(this.emberGeo, emberMat);
    this.emberPoints.frustumCulled = false;
    this.group.add(this.emberPoints);
  }

  private nextSeed(): number {
    this.seedCounter = (this.seedCounter + 1.37) % 97.0;
    return this.seedCounter;
  }

  /** Adjust max simultaneous dynamic skill PointLights (only changed from Settings — never mid-cast!) */
  setLightBudget(count: number): void {
    const cap = THREE.MathUtils.clamp(Math.round(count), 0, this.lights.length);
    this.maxLightSlots = cap;
    for (let i = 0; i < this.lights.length; i++) {
      const slot = this.lights[i];
      const allowed = i < cap;
      slot.light.visible = allowed;
      if (!allowed) {
        slot.active = false;
        slot.light.intensity = 0;
      }
    }
  }

  /** Borrow pooled skill lights briefly (e.g., during close-up executions) without changing scene NUM_POINT_LIGHTS */
  setBorrowedLight(idx: number, x: number, y: number, z: number, colorHex: number, intensity: number, distance = 14): void {
    if (idx < 0 || idx >= this.maxLightSlots) return;
    const slot = this.lights[idx];
    slot.active = intensity > 0.01;
    slot.age = 0;
    slot.maxAge = 0.12;
    slot.peak = intensity;
    slot.light.color.setHex(colorHex);
    slot.light.distance = distance;
    slot.light.position.set(x, y, z);
    slot.light.intensity = intensity;
  }

  /** Scale non-essential particle density (embers/sparks) from Settings without touching telegraph clarity */
  setVfxScale(scale: number): void {
    this.vfxScale = THREE.MathUtils.clamp(scale, 0.25, 1.0);
  }

  /** Trigger a transient physical PointLight illuminating nearby terrain, armor & soldiers */
  spawnFlashLight(x: number, y: number, z: number, colorHex: number, peak = 16, distance = 18, duration = 0.28): void {
    if (this.maxLightSlots <= 0) return;
    let slot: ActiveFlashLight | undefined;
    for (let i = 0; i < this.maxLightSlots; i++) {
      if (!this.lights[i].active) { slot = this.lights[i]; break; }
    }
    if (!slot) {
      slot = this.lights[0];
      for (let i = 1; i < this.maxLightSlots; i++) {
        if (this.lights[i].age / this.lights[i].maxAge > slot.age / slot.maxAge) slot = this.lights[i];
      }
    }
    slot.light.color.setHex(colorHex);
    slot.light.distance = distance;
    slot.light.intensity = peak;
    slot.light.position.set(x, y, z);
    slot.active = true;
    slot.age = 0;
    slot.maxAge = duration;
    slot.peak = peak;
  }

  /** Emit swirling incandescent embers / lightning sparks into the single-draw Points pool */
  spawnEmbers(origin: THREE.Vector3, count: number, colorHex: number, speed = 6.5, upBias = 4.2, spreadR = 0.8): void {
    const targetCount = Math.max(1, Math.round(count * this.vfxScale));
    const ramp = deriveElementRamp(colorHex);
    let spawned = 0;
    for (let i = 0; i < this.maxEmbers && spawned < targetCount; i++) {
      const e = this.embers[i];
      if (e.alive) continue;
      e.alive = true;
      const a = Math.random() * Math.PI * 2;
      const sr = Math.random() * spreadR;
      const spd = speed * (0.35 + Math.random() * 0.95);
      e.x = origin.x + Math.cos(a) * sr;
      e.y = origin.y + Math.random() * 0.6;
      e.z = origin.z + Math.sin(a) * sr;
      e.vx = Math.cos(a) * spd;
      e.vy = upBias * (0.4 + Math.random() * 1.15);
      e.vz = Math.sin(a) * spd;
      e.age = 0;
      e.maxAge = 0.45 + Math.random() * 0.72;
      const pick = Math.random();
      const c = pick < 0.35 ? ramp.core : pick < 0.78 ? ramp.hot : ramp.mid;
      e.r = c.r;
      e.g = c.g;
      e.b = c.b;
      e.size = 1;
      spawned++;
    }
  }

  /** Billowing sumi-e smoke / battlefield dust clouds around an impact or dash */
  spawnDustRing(origin: THREE.Vector3, radius: number, colorHex: number, count = 6, darkInk = false): void {
    if (this.shaderFx.length > 90) return;
    const gy = this.heightAt(origin.x, origin.z);
    const n = Math.min(count, 10);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const mat = createDustPuffMaterial(colorHex, darkInk && i % 2 === 0);
      const mesh = new THREE.Mesh(this.planeGeo, mat);
      const r0 = radius * (0.28 + Math.random() * 0.25);
      mesh.position.set(origin.x + Math.cos(ang) * r0, gy + 0.45 + Math.random() * 0.55, origin.z + Math.sin(ang) * r0);
      this.group.add(mesh);
      const outSpd = radius * (0.9 + Math.random() * 0.7);
      this.shaderFx.push({
        mesh,
        mats: [mat],
        age: 0,
        maxAge: 0.62 + Math.random() * 0.42,
        startScale: Math.max(0.55, radius * 0.22),
        endScale: Math.max(1.3, radius * 0.58),
        spinY: 0,
        riseSpeed: 0,
        billboard: true,
        vel: new THREE.Vector3(Math.cos(ang) * outSpd, 1.2 + Math.random() * 1.4, Math.sin(ang) * outSpd),
      });
    }
  }

  /**
   * Dual-pass turbulent ground shockwave (dark sumi-e ink underlay + blazing FBM molten rim +
   * low rising dust puffs + ember shower + dynamic PointLight!).
   */
  spawnSlamShockwave(origin: THREE.Vector3, radius: number, colorHex: number, duration = 0.56): void {
    const gy = this.heightAt(origin.x, origin.z);
    const seed = this.nextSeed();

    // Pass 1: Dark sumi-e ink & charcoal blast underlay (creates fierce contrast even on snow/mist!)
    const darkMat = createShockwaveDiscMaterial(colorHex, true, seed);
    const darkMesh = new THREE.Mesh(this.planeGeo, darkMat);
    darkMesh.rotation.x = -Math.PI * 0.5;
    darkMesh.rotation.z = Math.random() * Math.PI * 2;
    darkMesh.position.set(origin.x, gy + 0.14, origin.z);
    this.group.add(darkMesh);
    this.shaderFx.push({
      mesh: darkMesh,
      mats: [darkMat],
      age: 0,
      maxAge: duration * 1.18,
      startScale: radius * 0.92,
      endScale: radius * 1.26,
      spinY: 0,
      riseSpeed: 0,
    });

    // Pass 2: Additive 4-stop thermodynamic plasma/flame shockwave rim
    const hotMat = createShockwaveDiscMaterial(colorHex, false, seed);
    const hotMesh = new THREE.Mesh(this.planeGeo, hotMat);
    hotMesh.rotation.x = -Math.PI * 0.5;
    hotMesh.rotation.z = darkMesh.rotation.z + 0.18;
    hotMesh.position.set(origin.x, gy + 0.19, origin.z);
    this.group.add(hotMesh);
    this.shaderFx.push({
      mesh: hotMesh,
      mats: [hotMat],
      age: 0,
      maxAge: duration,
      startScale: radius * 0.85,
      endScale: radius * 1.22,
      spinY: 0,
      riseSpeed: 0.15,
    });

    // Low flared splash skirt ring right on ground for 3D depth on big slams
    if (radius >= 4.2) {
      const skirtMat = createFlamePillarMaterial(colorHex, false, seed + 2.1);
      const skirt = new THREE.Mesh(this.pillarGeo, skirtMat);
      skirt.position.set(origin.x, gy + 0.05, origin.z);
      skirt.scale.set(radius * 0.45, Math.min(2.6, radius * 0.34), radius * 0.45);
      this.group.add(skirt);
      this.shaderFx.push({
        mesh: skirt,
        mats: [skirtMat],
        age: 0,
        maxAge: duration * 0.78,
        startScale: radius * 0.42,
        endScale: radius * 0.95,
        scaleYMult: 0.42,
        spinY: 3.2,
        riseSpeed: 0,
      });
    }

    this.spawnDustRing(origin, Math.min(7.5, radius * 0.85), colorHex, radius >= 5 ? 7 : 4, true);
    this.spawnEmbers(
      new THREE.Vector3(origin.x, gy + 0.35, origin.z),
      Math.min(34, Math.round(radius * 4.2)),
      colorHex,
      Math.max(4.5, radius * 1.35),
      4.5,
      radius * 0.35
    );
    this.spawnFlashLight(
      origin.x,
      gy + 1.4,
      origin.z,
      colorHex,
      Math.min(26, 8 + radius * 2.1),
      Math.min(28, 10 + radius * 2.4),
      Math.min(0.36, duration * 0.55)
    );
  }

  /** Towering helical flame & dark sumi-e smoke pillar (replaces flat soap-bubble Musou domes!) */
  spawnFlamePillar(origin: THREE.Vector3, radius: number, colorHex: number, duration = 0.82): void {
    const gy = this.heightAt(origin.x, origin.z);
    const seed = this.nextSeed();

    // Outer dark sumi-e billowing smoke shroud
    const inkMat = createFlamePillarMaterial(colorHex, true, seed);
    const inkMesh = new THREE.Mesh(this.pillarGeo, inkMat);
    inkMesh.position.set(origin.x, gy, origin.z);
    this.group.add(inkMesh);
    this.shaderFx.push({
      mesh: inkMesh,
      mats: [inkMat],
      age: 0,
      maxAge: duration * 1.15,
      startScale: radius * 0.30,
      endScale: radius * 0.88,
      scaleYMult: 1.45,
      spinY: -2.4,
      riseSpeed: 0,
    });

    // Inner blazing helical flame core
    const fireMat = createFlamePillarMaterial(colorHex, false, seed + 1.4);
    const fireMesh = new THREE.Mesh(this.pillarGeo, fireMat);
    fireMesh.position.set(origin.x, gy + 0.05, origin.z);
    this.group.add(fireMesh);
    this.shaderFx.push({
      mesh: fireMesh,
      mats: [fireMat],
      age: 0,
      maxAge: duration,
      startScale: radius * 0.24,
      endScale: radius * 0.76,
      scaleYMult: 1.65,
      spinY: 4.8,
      riseSpeed: 0,
    });

    // Vertical tall incandescent spire flash
    const spireMat = createFlamePillarMaterial(colorHex, false, seed + 4.8);
    const spire = new THREE.Mesh(this.pillarGeo, spireMat);
    spire.position.set(origin.x, gy, origin.z);
    this.group.add(spire);
    this.shaderFx.push({
      mesh: spire,
      mats: [spireMat],
      age: 0,
      maxAge: duration * 0.65,
      startScale: radius * 0.22,
      endScale: radius * 0.52,
      scaleYMult: 3.1,
      spinY: 7.5,
      riseSpeed: 0.8,
    });

    // Double ground shockwaves + heavy embers + intense dynamic flash
    this.spawnSlamShockwave(origin, radius * 1.18, colorHex, duration * 0.92);
    this.spawnEmbers(new THREE.Vector3(origin.x, gy + 0.6, origin.z), 48, colorHex, radius * 1.7, 9.2, radius * 0.4);
    this.spawnFlashLight(origin.x, gy + 2.6, origin.z, colorHex, 34, radius * 4.2, 0.45);
  }

  /** True 3D sculpted jagged obsidian/earth rock shards erupting along a ring or traveling fissure line! */
  spawnEarthSpikes(
    origin: THREE.Vector3,
    radius: number,
    colorHex: number,
    count = 9,
    style: 'ring' | 'line' = 'ring',
    dirX = 0,
    dirZ = 1
  ): void {
    const cap = Math.max(0, 36 - this.spikes.length);
    const n = Math.min(count, cap);
    const ramp = deriveElementRamp(colorHex);
    const len = Math.hypot(dirX, dirZ) || 1;
    const fx = dirX / len;
    const fz = dirZ / len;
    const rx = -fz;
    const rz = fx;

    for (let i = 0; i < n; i++) {
      let sx: number;
      let sz: number;
      let tiltOutAng: number;
      let delay = 0;
      let scaleH = 0.85 + Math.random() * 0.72;

      if (style === 'ring') {
        const ang = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
        const rr = radius * (0.48 + Math.random() * 0.44);
        sx = origin.x + Math.cos(ang) * rr;
        sz = origin.z + Math.sin(ang) * rr;
        tiltOutAng = Math.atan2(Math.cos(ang), Math.sin(ang));
        delay = (rr / Math.max(1, radius)) * 0.11;
      } else {
        const t = (i + 0.5) / Math.max(1, n);
        const sideOff = (Math.random() - 0.5) * 1.65;
        sx = origin.x + fx * (1.2 + t * radius) + rx * sideOff;
        sz = origin.z + fz * (1.2 + t * radius) + rz * sideOff;
        tiltOutAng = Math.atan2(fx, fz) + (Math.random() - 0.5) * 0.4;
        delay = t * 0.22;
        scaleH = (0.75 + t * 0.75) * (0.85 + Math.random() * 0.35);
      }

      const gy = this.heightAt(sx, sz);
      const g = new THREE.Group();
      const shard = new THREE.Mesh(this.spikeGeo, this.rockMat);
      shard.scale.set(0.85 + Math.random() * 0.65, scaleH, 0.85 + Math.random() * 0.65);
      shard.rotation.y = Math.random() * Math.PI * 2;
      g.add(shard);

      // Glowing molten fissure root ring wrapping the erupting shard base
      const glowMat = new THREE.MeshBasicMaterial({
        color: ramp.hot,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const baseGlow = new THREE.Mesh(this.planeGeo, glowMat);
      baseGlow.rotation.x = -Math.PI * 0.5;
      baseGlow.scale.setScalar(0.55 + Math.random() * 0.35);
      baseGlow.position.y = 0.09;
      g.add(baseGlow);

      const riseH = 1.15 * scaleH;
      g.position.set(sx, gy - riseH * 1.05, sz);
      // Tilt rock dramatically outward along blast direction!
      g.rotation.order = 'YXZ';
      g.rotation.y = tiltOutAng;
      g.rotation.x = 0.26 + Math.random() * 0.24;
      this.group.add(g);

      this.spikes.push({
        mesh: g,
        baseY: gy,
        maxRise: riseH,
        age: 0,
        maxAge: 1.45 + Math.random() * 0.55,
        delay,
        glowMat,
      });
    }
  }

  /** Instant huge 3D sweeping ink-flame crescent slash arc (triad strikes, Wushuang flurry, vengeance cleave!) */
  spawnSlashBurst(
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    radius: number,
    colorHex: number,
    rollRad = 0,
    duration = 0.34,
    spanRad = Math.PI * 1.15
  ): void {
    const geo = buildSculptedSlashGeo(radius * 0.42, radius, spanRad, 28, 4, radius * 0.08);
    const seed = this.nextSeed();
    const darkMat = createInkSlashMaterial(colorHex, true, seed);
    const hotMat = createInkSlashMaterial(colorHex, false, seed);

    const holder = new THREE.Group();
    const inkMesh = new THREE.Mesh(geo, darkMat);
    inkMesh.scale.set(1.04, 1.0, 1.04);
    inkMesh.position.y = -0.04;
    const hotMesh = new THREE.Mesh(geo, hotMat);
    holder.add(inkMesh, hotMesh);

    holder.position.copy(origin);
    holder.rotation.order = 'YXZ';
    holder.rotation.y = Math.atan2(dirX, dirZ) - 0.35;
    holder.rotation.z = rollRad;
    this.group.add(holder);

    this.shaderFx.push({
      mesh: holder,
      mats: [darkMat, hotMat],
      age: 0,
      maxAge: duration,
      startScale: 0.72,
      endScale: 1.18,
      spinY: 2.8,
      riseSpeed: 0.1,
      ownedGeo: geo,
    });

    this.spawnEmbers(origin, Math.min(18, Math.round(radius * 3.5)), colorHex, 7.2, 2.5, radius * 0.4);
    this.spawnFlashLight(origin.x, origin.y + 0.5, origin.z, colorHex, 14, 14, 0.16);
  }

  /** Multi-ribbon sculpted 3D spinning cyclone vortex (replaces flat RingGeometry hula-hoops!) */
  spawnCycloneVortex(origin: THREE.Vector3, radius: number, colorHex: number): void {
    for (let k = 0; k < 3; k++) {
      const geo = buildSculptedSlashGeo(radius * 0.38, radius * (0.86 + k * 0.1), Math.PI * 1.48, 30, 4, 0.28);
      const seed = this.nextSeed();
      const darkMat = createInkSlashMaterial(colorHex, true, seed);
      const hotMat = createInkSlashMaterial(colorHex, false, seed);
      const holder = new THREE.Group();
      const inkM = new THREE.Mesh(geo, darkMat);
      inkM.scale.setScalar(1.05);
      holder.add(inkM, new THREE.Mesh(geo, hotMat));
      holder.position.set(origin.x, origin.y + 0.65 + k * 0.48, origin.z);
      holder.rotation.order = 'YXZ';
      holder.rotation.y = (k * Math.PI * 2) / 3;
      holder.rotation.z = (k - 1) * 0.19;
      holder.rotation.x = (k % 2 === 0 ? 1 : -1) * 0.12;
      this.group.add(holder);
      this.shaderFx.push({
        mesh: holder,
        mats: [darkMat, hotMat],
        age: 0,
        maxAge: 0.42,
        startScale: 0.68,
        endScale: 1.18,
        spinY: k % 2 === 0 ? 14.5 : -12.5,
        riseSpeed: 0.45,
        ownedGeo: geo,
      });
    }
    this.spawnDustRing(origin, radius * 0.9, colorHex, 5, true);
    this.spawnEmbers(origin.clone().add(new THREE.Vector3(0, 1.0, 0)), 18, colorHex, radius * 1.8, 3.8, radius * 0.5);
    this.spawnFlashLight(origin.x, origin.y + 1.4, origin.z, colorHex, 15, 16, 0.22);
  }

  /** Build a sculpted dual-layer GLSL traveling shockwave crescent (or giant X-cross wave!) */
  buildTravelingArcGroup(
    width: number,
    colorHex: number,
    style: 'horizontal' | 'vertical' | 'cross' = 'horizontal'
  ): { group: THREE.Group; mats: THREE.ShaderMaterial[]; geos: THREE.BufferGeometry[] } {
    const group = new THREE.Group();
    const mats: THREE.ShaderMaterial[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const rolls = style === 'cross' ? [-0.68, 0.68] : style === 'vertical' ? [Math.PI * 0.5] : [0];

    for (let i = 0; i < rolls.length; i++) {
      const geo = buildSculptedSlashGeo(width * 0.34, width * 0.86, Math.PI * 0.82, 24, 4, 0.24);
      geos.push(geo);
      const seed = this.nextSeed();
      const darkMat = createInkSlashMaterial(colorHex, true, seed);
      const hotMat = createInkSlashMaterial(colorHex, false, seed);
      mats.push(darkMat, hotMat);

      const blade = new THREE.Group();
      const darkMesh = new THREE.Mesh(geo, darkMat);
      darkMesh.scale.set(1.06, 1.0, 1.08);
      darkMesh.position.z = -0.14;
      const hotMesh = new THREE.Mesh(geo, hotMat);
      blade.add(darkMesh, hotMesh);
      blade.position.y = style === 'horizontal' ? 1.08 : 1.55;
      blade.rotation.z = rolls[i];
      group.add(blade);
    }

    // Ground-carving fiery wake streak below the flying blade arc!
    const wakeGeo = buildSculptedSlashGeo(0.2, width * 0.42, Math.PI * 0.42, 12, 2, 0.14);
    geos.push(wakeGeo);
    const wakeMat = createInkSlashMaterial(colorHex, false, this.nextSeed());
    mats.push(wakeMat);
    const wake = new THREE.Mesh(wakeGeo, wakeMat);
    wake.position.set(0, 0.14, 0.18);
    group.add(wake);

    return { group, mats, geos };
  }

  /** Jagged multi-branch crackling 3D lightning chain (`Zhang Liao` thunder blink, `Lu Bu` demon thunder!) */
  spawnLightningChain(from: THREE.Vector3, to: THREE.Vector3, colorHex: number, duration = 0.28): void {
    const ramp = deriveElementRamp(colorHex);
    const group = new THREE.Group();
    const dist = from.distanceTo(to);
    const segs = Math.max(6, Math.min(18, Math.round(dist * 1.4)));
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = new THREE.Vector3().lerpVectors(from, to, t);
      if (i > 0 && i < segs) {
        const amp = Math.sin(t * Math.PI) * Math.min(0.95, dist * 0.12);
        p.x += (Math.random() - 0.5) * amp * 2;
        p.y += (Math.random() - 0.35) * amp * 1.5;
        p.z += (Math.random() - 0.5) * amp * 2;
      }
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const coreGeo = new THREE.TubeGeometry(curve, segs * 2, 0.045, 4, false);
    const glowGeo = new THREE.TubeGeometry(curve, segs * 2, 0.135, 4, false);
    const coreMat = new THREE.MeshBasicMaterial({
      color: ramp.core,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: ramp.mid,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(glowGeo, glowMat), new THREE.Mesh(coreGeo, coreMat));
    this.group.add(group);

    this.ghosts.push({ group, mat: glowMat, age: 0, maxAge: duration });
    // Store coreMat cleanup alongside
    group.userData.extraMats = [coreMat];
    group.userData.extraGeos = [coreGeo, glowGeo];
    this.spawnFlashLight(
      (from.x + to.x) * 0.5,
      (from.y + to.y) * 0.5 + 0.8,
      (from.z + to.z) * 0.5,
      colorHex,
      14,
      14,
      0.14
    );
  }

  /** Stylized sumi-e / elemental afterimage silhouette left behind by blink dashes! */
  spawnAfterimageGhost(pos: THREE.Vector3, facing: number, colorHex: number, duration = 0.42, scale = 1.05): void {
    if (this.ghosts.length > 24) return;
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const g = new THREE.Group();
    const torso = new THREE.Mesh(this.ghostTorsoGeo, mat);
    torso.position.y = 1.15;
    torso.rotation.x = 0.24; // forward-leaning dash silhouette!
    const head = new THREE.Mesh(this.ghostHeadGeo, mat);
    head.position.set(0, 1.66, 0.12);
    const cape = new THREE.Mesh(this.ghostCapeGeo, mat);
    cape.position.set(0, 1.05, -0.28);
    cape.rotation.x = 0.52;
    g.add(torso, head, cape);
    g.position.copy(pos);
    g.rotation.y = facing;
    g.scale.setScalar(scale);
    this.group.add(g);
    this.ghosts.push({ group: g, mat, age: 0, maxAge: duration });
  }

  /** Rapid piercing light-needle lance rays (`Zhao Yun` 百鸟朝凤 / `Lu Bu` 百烈画戟刺!) */
  spawnSpearStarburst(origin: THREE.Vector3, dirX: number, dirZ: number, colorHex: number, count = 6): void {
    const ramp = deriveElementRamp(colorHex);
    const baseYaw = Math.atan2(dirX, dirZ);
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: ramp.core,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: ramp.mid,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < count; i++) {
      const len = 2.6 + Math.random() * 2.2;
      const cone = new THREE.ConeGeometry(0.065, len, 4);
      cone.rotateX(Math.PI * 0.5);
      cone.translate(0, 0, len * 0.5);
      geos.push(cone);
      const m = new THREE.Mesh(cone, i % 2 === 0 ? mat : glowMat);
      m.position.set((Math.random() - 0.5) * 0.9, 0.9 + (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.5);
      m.rotation.y = (Math.random() - 0.5) * 0.42;
      m.rotation.x = (Math.random() - 0.5) * 0.24;
      g.add(m);
    }
    g.position.copy(origin);
    g.rotation.y = baseYaw;
    g.userData.extraMats = [glowMat];
    g.userData.extraGeos = geos;
    this.group.add(g);
    this.ghosts.push({ group: g, mat, age: 0, maxAge: 0.22 });
    this.spawnEmbers(origin.clone().add(new THREE.Vector3(dirX * 1.4, 1.0, dirZ * 1.4)), 14, colorHex, 9.0, 1.8, 0.4);
  }

  /** Crisp 4-point cross-glint diamond star (`四芒星闪`) for perfect parries & 3-color flashes! */
  spawnParryStarburst(pos: THREE.Vector3, colorHex = 0xfff0b8, scale = 1.0, duration = 0.24): void {
    const ramp = deriveElementRamp(colorHex);
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: ramp.core,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const tintMat = new THREE.MeshBasicMaterial({
      color: ramp.mid,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rayH = new THREE.PlaneGeometry(2.1 * scale, 0.14 * scale);
    const rayV = new THREE.PlaneGeometry(0.14 * scale, 1.55 * scale);
    const rayD = new THREE.PlaneGeometry(1.15 * scale, 0.09 * scale);
    const m1 = new THREE.Mesh(rayH, mat);
    const m2 = new THREE.Mesh(rayV, mat);
    const m3 = new THREE.Mesh(rayD, tintMat);
    m3.rotation.z = Math.PI * 0.25;
    const m4 = new THREE.Mesh(rayD, tintMat);
    m4.rotation.z = -Math.PI * 0.25;
    g.add(m1, m2, m3, m4);
    g.position.copy(pos);
    g.userData.billboard = true;
    g.userData.extraMats = [tintMat];
    g.userData.extraGeos = [rayH, rayV, rayD];
    this.group.add(g);
    this.ghosts.push({ group: g, mat, age: 0, maxAge: duration });
    this.spawnFlashLight(pos.x, pos.y, pos.z, colorHex, 18 * scale, 12 * scale, duration * 0.85);
  }

  /** Directional stacked sonic distortion cone (`Zhang Fei` 当阳怒吼断桥!) */
  spawnRoarCone(origin: THREE.Vector3, dirX: number, dirZ: number, range: number, colorHex: number): void {
    const yaw = Math.atan2(dirX, dirZ);
    const len = Math.hypot(dirX, dirZ) || 1;
    const fx = dirX / len;
    const fz = dirZ / len;
    for (let k = 0; k < 4; k++) {
      const geo = buildSculptedSlashGeo(0.55 + k * 0.35, 1.8 + k * 0.95, Math.PI * 0.65, 22, 3, 0.35);
      const seed = this.nextSeed();
      const darkMat = createInkSlashMaterial(colorHex, true, seed);
      const hotMat = createInkSlashMaterial(colorHex, false, seed);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, darkMat), new THREE.Mesh(geo, hotMat));
      g.position.set(origin.x + fx * (1.2 + k * 0.7), origin.y + 1.25, origin.z + fz * (1.2 + k * 0.7));
      g.rotation.order = 'YXZ';
      g.rotation.y = yaw;
      g.rotation.x = Math.PI * 0.5 * 0.32;
      this.group.add(g);
      this.shaderFx.push({
        mesh: g,
        mats: [darkMat, hotMat],
        age: 0,
        maxAge: 0.42 + k * 0.08,
        startScale: 0.55,
        endScale: 1.85 + k * 0.35,
        spinY: 0,
        riseSpeed: 0,
        ownedGeo: geo,
        vel: new THREE.Vector3(fx * (range * 1.45), 0.15, fz * (range * 1.45)),
      });
    }
    this.spawnDustRing(origin.clone().add(new THREE.Vector3(fx * 3.2, 0, fz * 3.2)), 5.2, colorHex, 8, true);
    this.spawnFlashLight(origin.x + fx * 2, origin.y + 1.6, origin.z + fz * 2, colorHex, 20, 20, 0.32);
  }

  /** Hovering crimson-gold charge rings above a boss's head (Lu Bu `灭世赤环`!) */
  showOverheadChargeRings(key: string, x: number, y: number, z: number, progress: number, colorHex = 0xff3b1f): void {
    let entry = this.chargeRings.get(key);
    if (!entry) {
      const group = new THREE.Group();
      const mats: THREE.MeshBasicMaterial[] = [];
      for (let i = 0; i < 3; i++) {
        const m = new THREE.MeshBasicMaterial({
          color: i === 1 ? 0xffd25a : colorHex,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42 + i * 0.24, 0.032, 6, 28), m);
        ring.rotation.x = Math.PI * 0.5 + (i - 1) * 0.22;
        ring.position.y = i * 0.28;
        group.add(ring);
        mats.push(m);
      }
      this.group.add(group);
      entry = { group, mats, lastFrame: this.frameCounter };
      this.chargeRings.set(key, entry);
    }
    entry.lastFrame = this.frameCounter;
    entry.group.visible = true;
    entry.group.position.set(x, y + 2.55, z);
    entry.group.children.forEach((child, idx) => {
      const active = progress >= idx * 0.28;
      child.visible = active;
      const localP = THREE.MathUtils.clamp((progress - idx * 0.28) / 0.32, 0, 1);
      child.scale.setScalar(0.45 + localP * 0.85);
      child.rotation.z += (idx % 2 === 0 ? 0.08 : -0.09);
      entry!.mats[idx].opacity = 0.35 + localP * 0.65;
    });
  }

  /** Spawn a blazing spectral Red Hare warhorse charging across the battlefield (`啸召赤兔`!) */
  spawnPhantomRedHare(opts: {
    origin: THREE.Vector3;
    dirX: number;
    dirZ: number;
    speed: number;
    range: number;
    onTrail?: (x: number, z: number) => void;
    onTickHit?: (x: number, z: number, dx: number, dz: number, hitPlayerAlready: boolean) => boolean;
  }): void {
    const len = Math.hypot(opts.dirX, opts.dirZ) || 1;
    const dx = opts.dirX / len;
    const dz = opts.dirZ / len;
    const g = new THREE.Group();

    const bodyMat = new THREE.MeshBasicMaterial({
      color: 0xff3b18,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffd26e,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    // Muscular stylized horse silhouette + blazing GLSL mane/tail aura!
    const barrel = new THREE.Mesh(new THREE.CapsuleGeometry(0.44, 1.35, 6, 10), bodyMat);
    barrel.rotation.x = Math.PI * 0.5;
    barrel.position.set(0, 1.32, 0);
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.48, 8, 7), coreMat);
    chest.position.set(0, 1.36, 0.66);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.32, 0.92, 7), bodyMat);
    neck.position.set(0, 1.82, 0.94);
    neck.rotation.x = 0.42;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.64, 6), coreMat);
    head.position.set(0, 2.18, 1.30);
    head.rotation.x = Math.PI * 0.62;
    g.add(barrel, chest, neck, head);

    const flameMats: THREE.ShaderMaterial[] = [];
    const auraGeo = new THREE.CylinderGeometry(0.55, 0.78, 2.2, 12, 4, true);
    auraGeo.rotateX(-Math.PI * 0.5);
    const auraMat = createFlamePillarMaterial(0xff2e14, false, this.nextSeed());
    flameMats.push(auraMat);
    const aura = new THREE.Mesh(auraGeo, auraMat);
    aura.position.set(0, 1.35, -0.35);
    g.add(aura);

    const legs: THREE.Object3D[] = [];
    const legGeo = new THREE.CylinderGeometry(0.09, 0.06, 1.05, 5);
    legGeo.translate(0, -0.5, 0);
    for (const [lx, lz] of [[-0.26, 0.62], [0.26, 0.62], [-0.26, -0.62], [0.26, -0.62]]) {
      const leg = new THREE.Mesh(legGeo, bodyMat);
      leg.position.set(lx, 1.12, lz);
      g.add(leg);
      legs.push(leg);
    }

    const gy = this.heightAt(opts.origin.x, opts.origin.z);
    g.position.set(opts.origin.x, gy, opts.origin.z);
    g.rotation.y = Math.atan2(dx, dz);
    g.scale.setScalar(1.25);
    this.group.add(g);

    this.phares.push({
      group: g,
      x: opts.origin.x,
      z: opts.origin.z,
      dx,
      dz,
      speed: opts.speed,
      age: 0,
      maxAge: opts.range / Math.max(4, opts.speed),
      fireCd: 0,
      hitPlayer: false,
      legs,
      flameMats,
      onTrail: opts.onTrail,
      onTickHit: opts.onTickHit,
    });
    this.spawnFlamePillar(opts.origin, 3.8, 0xff2e14, 0.55);
  }

  /** Step all active GLSL shaders, earth spikes, point lights, embers, ghosts & phantom Red Hares */
  update(dt: number, t: number, cameraPos?: THREE.Vector3): void {
    this.frameCounter++;

    // Shader effects
    for (let i = this.shaderFx.length - 1; i >= 0; i--) {
      const fx = this.shaderFx[i];
      fx.age += dt;
      if (fx.age >= fx.maxAge) {
        this.group.remove(fx.mesh);
        for (const m of fx.mats) m.dispose();
        fx.ownedGeo?.dispose();
        this.shaderFx.splice(i, 1);
        continue;
      }
      const p = fx.age / fx.maxAge;
      const ease = 1 - Math.pow(1 - p, 2.2);
      const sc = THREE.MathUtils.lerp(fx.startScale, fx.endScale, ease);
      if (fx.scaleYMult !== undefined) {
        fx.mesh.scale.set(sc, sc * fx.scaleYMult, sc);
      } else {
        fx.mesh.scale.setScalar(sc);
      }
      if (fx.spinY !== 0) fx.mesh.rotation.y += fx.spinY * dt;
      if (fx.riseSpeed !== 0) fx.mesh.position.y += fx.riseSpeed * dt;
      if (fx.vel) {
        fx.mesh.position.addScaledVector(fx.vel, dt);
        fx.vel.multiplyScalar(Math.exp(-dt * 2.8));
      }
      if (fx.billboard && cameraPos) {
        fx.mesh.lookAt(cameraPos);
      }
      for (const m of fx.mats) {
        if (m.uniforms.uTime) m.uniforms.uTime.value = t;
        if (m.uniforms.uProgress) m.uniforms.uProgress.value = p;
      }
    }

    // 3D erupting earth spikes (violent pop-up with slight overshoot, hold, then sink!)
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i];
      s.age += dt;
      const eff = s.age - s.delay;
      if (eff < 0) continue;
      if (eff >= s.maxAge) {
        this.group.remove(s.mesh);
        s.glowMat.dispose();
        this.spikes.splice(i, 1);
        continue;
      }
      const p = eff / s.maxAge;
      let hFrac = 1.0;
      if (p < 0.12) {
        const u = p / 0.12;
        hFrac = Math.sin(u * Math.PI * 0.62) * 1.12; // snappy eruption overshoot!
      } else if (p < 0.22) {
        hFrac = THREE.MathUtils.lerp(1.04, 1.0, (p - 0.12) / 0.1);
      } else if (p > 0.72) {
        const u = (p - 0.72) / 0.28;
        hFrac = 1 - u * u;
      }
      s.mesh.position.y = s.baseY - s.maxRise * (1 - hFrac);
      s.glowMat.opacity = Math.max(0, (1 - p * 1.35) * 0.9);
    }

    // Transient dynamic PointLights (intensity-only decay — keeps NUM_POINT_LIGHTS constant!)
    for (const slot of this.lights) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= slot.maxAge) {
        slot.active = false;
        slot.light.intensity = 0;
      } else {
        const p = slot.age / slot.maxAge;
        slot.light.intensity = slot.peak * Math.pow(1 - p, 1.9);
      }
    }

    // Ghosts, lightning bolts, parry starbursts, spear needles
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i];
      g.age += dt;
      if (g.age >= g.maxAge) {
        this.group.remove(g.group);
        g.mat.dispose();
        const extraMats = g.group.userData.extraMats as THREE.Material[] | undefined;
        const extraGeos = g.group.userData.extraGeos as THREE.BufferGeometry[] | undefined;
        extraMats?.forEach((m) => m.dispose());
        extraGeos?.forEach((geo) => geo.dispose());
        this.ghosts.splice(i, 1);
        continue;
      }
      const p = g.age / g.maxAge;
      g.mat.opacity = (1 - p) * (1 - p) * 0.85;
      const extraMats = g.group.userData.extraMats as THREE.MeshBasicMaterial[] | undefined;
      if (extraMats) {
        for (const em of extraMats) em.opacity = (1 - p) * 0.95;
      }
      if (g.group.userData.billboard && cameraPos) {
        g.group.lookAt(cameraPos);
        const pop = p < 0.22 ? 0.55 + (p / 0.22) * 0.85 : 1.4 - (p - 0.22) * 0.9;
        g.group.scale.setScalar(Math.max(0.1, pop));
      }
    }

    // Phantom Red Hares (`啸召赤兔`)
    for (let i = this.phares.length - 1; i >= 0; i--) {
      const ph = this.phares[i];
      ph.age += dt;
      if (ph.age >= ph.maxAge) {
        this.spawnEmbers(ph.group.position.clone().add(new THREE.Vector3(0, 1.3, 0)), 26, 0xff3b18, 7.5, 5.5, 1.1);
        this.group.remove(ph.group);
        ph.flameMats.forEach((m) => m.dispose());
        this.phares.splice(i, 1);
        continue;
      }
      ph.x += ph.dx * ph.speed * dt;
      ph.z += ph.dz * ph.speed * dt;
      const gy = this.heightAt(ph.x, ph.z);
      ph.group.position.set(ph.x, gy + Math.abs(Math.sin(t * 22)) * 0.24, ph.z);
      // Galloping leg animation!
      ph.legs.forEach((leg, idx) => {
        const phase = idx < 2 ? 0 : Math.PI * 0.85;
        const offset = idx % 2 === 0 ? 0 : 0.35;
        leg.rotation.x = Math.sin(t * 24 + phase + offset) * 0.88;
      });
      for (const fm of ph.flameMats) {
        fm.uniforms.uTime.value = t;
        fm.uniforms.uProgress.value = (ph.age / ph.maxAge) * 0.55;
      }
      ph.fireCd -= dt;
      if (ph.fireCd <= 0) {
        ph.fireCd = 0.14;
        ph.onTrail?.(ph.x, ph.z);
        this.spawnEmbers(new THREE.Vector3(ph.x, gy + 0.5, ph.z), 6, 0xff3a14, 4.5, 3.8, 0.7);
      }
      if (ph.onTickHit) {
        ph.hitPlayer = ph.onTickHit(ph.x, ph.z, ph.dx, ph.dz, ph.hitPlayer);
      }
    }

    // Auto-hide stale overhead charge rings
    for (const [, entry] of this.chargeRings) {
      if (entry.lastFrame < this.frameCounter - 1) entry.group.visible = false;
    }

    // Incandescent embers Points pool
    let anyEmber = false;
    for (let i = 0; i < this.maxEmbers; i++) {
      const e = this.embers[i];
      if (!e.alive) continue;
      anyEmber = true;
      e.age += dt;
      if (e.age >= e.maxAge) {
        e.alive = false;
        this.emberPos[i * 3 + 1] = -999;
        continue;
      }
      // Subtle upward buoyancy + swirling air drag
      e.vx *= Math.exp(-dt * 1.9);
      e.vz *= Math.exp(-dt * 1.9);
      e.vy += (1.2 - 3.6 * (e.age / e.maxAge)) * dt;
      e.x += (e.vx + Math.sin(t * 7 + i) * 0.65) * dt;
      e.y += e.vy * dt;
      e.z += (e.vz + Math.cos(t * 6.5 + i * 1.3) * 0.65) * dt;
      const fade = 1 - Math.pow(e.age / e.maxAge, 1.5);
      this.emberPos[i * 3] = e.x;
      this.emberPos[i * 3 + 1] = e.y;
      this.emberPos[i * 3 + 2] = e.z;
      this.emberCol[i * 3] = e.r * fade;
      this.emberCol[i * 3 + 1] = e.g * fade;
      this.emberCol[i * 3 + 2] = e.b * fade;
    }
    if (anyEmber) {
      (this.emberGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.emberGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    for (const fx of this.shaderFx) {
      fx.mats.forEach((m) => m.dispose());
      fx.ownedGeo?.dispose();
    }
    this.shaderFx.length = 0;
    for (const s of this.spikes) s.glowMat.dispose();
    this.spikes.length = 0;
    for (const g of this.ghosts) {
      g.mat.dispose();
      (g.group.userData.extraMats as THREE.Material[] | undefined)?.forEach((m) => m.dispose());
      (g.group.userData.extraGeos as THREE.BufferGeometry[] | undefined)?.forEach((geo) => geo.dispose());
    }
    this.ghosts.length = 0;
    for (const ph of this.phares) ph.flameMats.forEach((m) => m.dispose());
    this.phares.length = 0;
    for (const m of this.keepAliveMats) m.dispose();
    this.keepAliveMats.length = 0;
    this.planeGeo.dispose();
    this.pillarGeo.dispose();
    this.spikeGeo.dispose();
    this.rockMat.dispose();
    this.emberGeo.dispose();
    (this.emberPoints.material as THREE.Material).dispose();
    this.ghostTorsoGeo.dispose();
    this.ghostHeadGeo.dispose();
    this.ghostCapeGeo.dispose();
  }
}
