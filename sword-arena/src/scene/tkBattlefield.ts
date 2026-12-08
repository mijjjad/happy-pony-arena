import * as THREE from 'three';
import type { BattleDef } from '../data/threeKingdoms.ts';
import {
  applyBannerWind,
  createBannerTexture,
  getBambooSailTextures,
  getDrumHeadTexture,
  getFrostIceTextures,
  getSoftParticleSpriteTexture,
  getWaterRippleTextures,
  WIND_UNIFORM,
} from './tkMaterials.ts';
import type { TKMaterialBank } from './tkMaterials.ts';
import { mergeRigidPivotByMaterial } from '../render/staticBatch.ts';
import {
  buildCraggyRock,
  buildInstancedGrassField,
  buildThreeKingdomsTree,
} from './tkFoliage.ts';

/**
 * Monumental Three Kingdoms Battlefield Builder
 *   - 虎牢关 (Hulao Pass): Golden-amber dusk + brooding storm sky, stratified ochre
 *     sandstone canyon cliffs, battered Han gray-brick fortress wall, stone guardian
 *     Bixie beasts, multi-tier Han wooden watchtowers linked by catenary iron chains,
 *     fluttering tattered split-tail faction banners, ancient black pines & bare loess trees.
 *   - 长坂坡 (Changban Slope): Misty jade-amber dawn highland, timber Longban bridge
 *     over sunken misty river, ancient pine & peach-blossom ridge, ruined courtyard gate.
 *   - 官渡 (Guandu Night): Fire-lit timber fortress palisades, glowing burning Wuchao
 *     granary towers on the skyline, war drums, siege barricades, swirling embers.
 */

export interface StrongholdBase {
  id: 'outer' | 'gate' | 'citadel';
  nameZh: string;
  nameEn: string;
  x: number;
  z: number;
  radius: number;
  /** -100 = enemy owned, 0 = neutral, +100 = allied owned */
  control: number;
  owner: 'ally' | 'foe' | 'neutral';
  ringMat: THREE.MeshBasicMaterial;
  flagGroup: THREE.Group;
  allyFlag: THREE.Group;
  foeFlag: THREE.Group;
}

export interface TKBattlefield {
  group: THREE.Group;
  bloodGroup: THREE.Group;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  fillLight: THREE.DirectionalLight;
  gateZ: number;
  mapHalfW: number;
  southLimit: number;
  horizonSoldiers: number;
  gateNameZh: string;
  gateNameEn: string;
  gateHp: number;
  gateMaxHp: number;
  gateOpen: boolean;
  gateDoorWidth: number;
  bases: StrongholdBase[];
  damageGate(amount: number): { breached: boolean; hit: boolean };
  openGateNow(): void;
  clampEntityPos(pos: { x: number; z: number }, margin?: number): void;
  /** O(1) brick-wall / gatehouse pier collision check for long-weapon scrape sparks (擦墙火花) */
  testBladeWallHit(tip: { x: number; y: number; z: number }): boolean;
  updateSunTarget(px: number, pz: number, fwdX?: number, fwdZ?: number): boolean;
  updateBaseVisuals(base: StrongholdBase): void;
  activateRam(): void;
  stepRam(dt: number, escortBoost: number): { active: boolean; arrived: boolean; struck: boolean; z: number };
  readonly ramActive: boolean;
  /** Temporarily hide dynamic siege ram & glowing stronghold rings during close-up CG / Standoff shots to guarantee zero obstruction or clipping */
  setCinematicClean(clean: boolean): void;
  readonly daisPos: { x: number; y: number; z: number };
  heightAt(x: number, z: number): number;
  addBloodSplat(x: number, z: number, scale: number): void;
  setFoliageDensity(ratio: number): void;
  setWeatherDensity(ratio: number): void;
  setShadowConfig(enabled: boolean, mapSize: number, tightFrustum?: boolean): void;
  setBrazierLightBudget(count: number): void;
  /** v9.9 Pulse internal cloud-sheet lightning in the dynamic sky (0..1, auto-decays). */
  setSkyFlash(amount: number): void;
  update(t: number, dt: number, focusX?: number, focusZ?: number): void;
  dispose(): void;
}

/** Deterministic shared tactical terrain heightfield (Grand 460m × 460m expanse + wide Inner Castle Courtyard!) */
export function makeHeightFn(battleId: BattleDef['id']): (x: number, z: number) => number {
  const gZ = battleId === 'guandu' ? -94 : -98;
  return (x: number, z: number): number => {
    const absX = Math.abs(x);
    const northDist = -z;
    // Smoothly flatten the gateway corridor & grand inner fortress courtyard for full cavalry duels inside!
    const inGateCorridor =
      (1 - THREE.MathUtils.smoothstep(absX, 7.0, 15.0)) *
      THREE.MathUtils.smoothstep(northDist, -gZ - 16, -gZ - 4) *
      (1 - THREE.MathUtils.smoothstep(northDist, -gZ + 6, -gZ + 14));
    const inInnerCastle =
      (1 - THREE.MathUtils.smoothstep(absX, 42, 54)) *
      THREE.MathUtils.smoothstep(northDist, -gZ - 2, -gZ + 6) *
      (1 - THREE.MathUtils.smoothstep(northDist, -gZ + 48, -gZ + 62));
    const castleFlat = Math.max(inGateCorridor, inInnerCastle);

    if (battleId === 'hulao') {
      const gentle = Math.sin(x * 0.028) * Math.cos(z * 0.024) * 0.72;
      const flankRidge = THREE.MathUtils.smoothstep(absX, 58, 92) * 4.8;
      const canyonWall = Math.pow(THREE.MathUtils.smoothstep(absX, 88, 170), 1.4) * 38;
      const rearHill = THREE.MathUtils.smoothstep(z, 92, 165) * 16;
      const farNorthPeak = THREE.MathUtils.smoothstep(northDist, 148, 205) * 34;
      const centerFlat = 1 - THREE.MathUtils.smoothstep(Math.hypot(x * 0.45, (z + 15) * 0.25), 26, 58);
      const raw = gentle * (1 - centerFlat * 0.68) + flankRidge + canyonWall + rearHill + farNorthPeak;
      return THREE.MathUtils.lerp(raw, 0.15, castleFlat);
    }
    if (battleId === 'changban') {
      const roll = Math.sin(x * 0.032 + 0.6) * Math.cos(z * 0.028) * 1.15;
      const southSlope = THREE.MathUtils.smoothstep(z, 52, 118) * 5.2;
      const flankHills = THREE.MathUtils.smoothstep(absX, 62, 142) * 22;
      const farNorth = THREE.MathUtils.smoothstep(northDist, 148, 205) * 26;
      return THREE.MathUtils.lerp(roll + southSlope + flankHills + farNorth, 0.25, castleFlat);
    }
    if (battleId === 'tongguan') {
      // Wide open wind-swept snowy cavalry plain ringed by towering Qinling winter peaks!
      const drift = Math.sin(x * 0.022 + 0.3) * Math.cos(z * 0.018) * 0.55;
      const flankSlope = THREE.MathUtils.smoothstep(absX, 74, 158) * 32;
      const northRange = THREE.MathUtils.smoothstep(northDist, 148, 208) * 38;
      const southRise = THREE.MathUtils.smoothstep(z, 96, 168) * 12;
      return THREE.MathUtils.lerp(drift + flankSlope + northRange + southRise, 0.15, castleFlat);
    }
    if (battleId === 'xiaoyaojin') {
      // Gentle Hefei misty river-bank basin opening toward a carved Feishui River channel!
      const bank = Math.sin(x * 0.030 - 0.4) * Math.cos(z * 0.025) * 0.72;
      const southRidge = THREE.MathUtils.smoothstep(z, 62, 134) * 8.5;
      const outerHills = THREE.MathUtils.smoothstep(absX, 72, 155) * 18;
      const riverDip = (1 - THREE.MathUtils.smoothstep(Math.abs(z - (gZ + 12)), 7.5, 13.5)) * 0.85;
      return THREE.MathUtils.lerp(bank + southRidge + outerHills, 0.25, castleFlat) - riverDip * (1 - inGateCorridor * 0.65);
    }
    if (battleId === 'fancheng') {
      // Raised central mud-and-stone siege causeway flanked by smooth sunken Han River floodplains!
      const causeway = (1 - THREE.MathUtils.smoothstep(absX, 18, 30)) * 0.92;
      const rim = THREE.MathUtils.smoothstep(absX, 72, 152) * 22;
      const farNorth = THREE.MathUtils.smoothstep(northDist, 146, 205) * 28;
      const swell = Math.sin(x * 0.022) * Math.cos(z * 0.020) * 0.14;
      const floodDip = THREE.MathUtils.smoothstep(absX, 28, 36);
      const raw = causeway + rim + farNorth + THREE.MathUtils.lerp(swell, -0.35, floodDip);
      return THREE.MathUtils.lerp(raw, 0.72, castleFlat);
    }
    // Guandu: sweeping night Wuchao granary plain
    const und = Math.sin(x * 0.026 - 0.5) * Math.cos(z * 0.030) * 0.78;
    const southBump = THREE.MathUtils.smoothstep(z, 66, 132) * 6.0;
    const flankRise = THREE.MathUtils.smoothstep(absX, 64, 148) * 20;
    return THREE.MathUtils.lerp(und + southBump + flankRise, 0.15, castleFlat);
  };
}

/**
 * v9.6 True Optical-Infinity Cinematic Skybox Shader
 * - Strips camera translation (`mat3(viewMatrix)`) and renders vertices at safe radius 20m
 *   with `depthTest: false, depthWrite: false, renderOrder: -1000`, so NO `camera.far`,
 *   aspect ratio (16:9 / 21:9 / ultrawide / portrait), or player coordinate can EVER clip
 *   the sky into a black circle or void!
 * - Outer geometry radius stays 600m so the camera is ALWAYS strictly inside the sphere,
 *   guaranteeing `FrontSide` override materials (e.g. GTAOPass normals) cull 100% of it.
 * - Multi-layer Rayleigh/Mie scattering, 2-step self-shadowed storm/sunset cumulus banks
 *   (火烧云镶金边), high wispy cirrus streaks, soft crepuscular rays, radiant clamped sun
 *   disc (zero HalfFloat NaN bloom blocks), subtle zenith stars & anti-banding dithering.
 */
function buildAtmosphericSky(mood: BattleDef['mood']): {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  sunDir: THREE.Vector3;
} {
  const presets = {
    dusk_pass: {
      zenith: new THREE.Color('#213657'),
      mid: new THREE.Color('#5a6d8c'),
      horizon: new THREE.Color('#de8a4b'),
      haze: new THREE.Color('#ad805b'),
      cloudDark: new THREE.Color('#303b52'),
      cloudMid: new THREE.Color('#7c646b'),
      cloudLit: new THREE.Color('#ffba66'),
      sunColor: new THREE.Color('#ffe8b4'),
      sunDir: new THREE.Vector3(-0.78, 0.27, -0.56).normalize(),
      cloudAmt: 0.86,
      starAmt: 0.06,
      rayAmt: 0.26,
    },
    misty_dawn: {
      zenith: new THREE.Color('#3f6785'),
      mid: new THREE.Color('#84a6b8'),
      horizon: new THREE.Color('#eadac0'),
      haze: new THREE.Color('#aebec4'),
      cloudDark: new THREE.Color('#627b8c'),
      cloudMid: new THREE.Color('#a4b6be'),
      cloudLit: new THREE.Color('#fff0d2'),
      sunColor: new THREE.Color('#fff6df'),
      sunDir: new THREE.Vector3(0.66, 0.33, -0.67).normalize(),
      cloudAmt: 0.72,
      starAmt: 0.0,
      rayAmt: 0.20,
    },
    ember_camp: {
      zenith: new THREE.Color('#0c1324'),
      mid: new THREE.Color('#232c42'),
      horizon: new THREE.Color('#8f3f20'),
      haze: new THREE.Color('#4a2d20'),
      cloudDark: new THREE.Color('#141926'),
      cloudMid: new THREE.Color('#3d292a'),
      cloudLit: new THREE.Color('#e86d30'),
      sunColor: new THREE.Color('#ffaa5a'),
      sunDir: new THREE.Vector3(-0.46, 0.16, -0.87).normalize(),
      cloudAmt: 0.82,
      starAmt: 0.78,
      rayAmt: 0.14,
    },
    snow_pass: {
      zenith: new THREE.Color('#2e4d73'),
      mid: new THREE.Color('#7494b5'),
      horizon: new THREE.Color('#d4e0ec'),
      haze: new THREE.Color('#b8c8d8'),
      cloudDark: new THREE.Color('#5a728a'),
      cloudMid: new THREE.Color('#9fb2c4'),
      cloudLit: new THREE.Color('#f4f8fc'),
      sunColor: new THREE.Color('#fff1d6'),
      sunDir: new THREE.Vector3(-0.62, 0.32, -0.71).normalize(),
      cloudAmt: 0.78,
      starAmt: 0.0,
      rayAmt: 0.16,
    },
    river_dawn: {
      zenith: new THREE.Color('#265566'),
      mid: new THREE.Color('#669699'),
      horizon: new THREE.Color('#e8c994'),
      haze: new THREE.Color('#a8bcae'),
      cloudDark: new THREE.Color('#47686e'),
      cloudMid: new THREE.Color('#8ca49e'),
      cloudLit: new THREE.Color('#ffdfb0'),
      sunColor: new THREE.Color('#ffefc2'),
      sunDir: new THREE.Vector3(0.68, 0.27, -0.68).normalize(),
      cloudAmt: 0.70,
      starAmt: 0.0,
      rayAmt: 0.22,
    },
    storm_siege: {
      zenith: new THREE.Color('#101824'),
      mid: new THREE.Color('#283645'),
      horizon: new THREE.Color('#546878'),
      haze: new THREE.Color('#3d4e5b'),
      cloudDark: new THREE.Color('#141d27'),
      cloudMid: new THREE.Color('#314150'),
      cloudLit: new THREE.Color('#7c93a6'),
      sunColor: new THREE.Color('#b8cde0'),
      sunDir: new THREE.Vector3(0.42, 0.34, -0.84).normalize(),
      cloudAmt: 0.96,
      starAmt: 0.0,
      rayAmt: 0.10,
    },
  };
  const p = presets[mood];
  const fireGlowAmt = mood === 'ember_camp' ? 0.42 : mood === 'dusk_pass' ? 0.18 : mood === 'storm_siege' ? 0.08 : 0.0;
  const stormAmt = mood === 'storm_siege' ? 1.0 : mood === 'ember_camp' ? 0.25 : 0.0;
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: WIND_UNIFORM.uTime,
    uZenith: { value: p.zenith },
    uMid: { value: p.mid },
    uHorizon: { value: p.horizon },
    uHaze: { value: p.haze },
    uCloudDark: { value: p.cloudDark },
    uCloudMid: { value: p.cloudMid },
    uCloudLit: { value: p.cloudLit },
    uSunColor: { value: p.sunColor },
    uSunDir: { value: p.sunDir },
    uCloudAmt: { value: p.cloudAmt },
    uStarAmt: { value: p.starAmt },
    uRayAmt: { value: p.rayAmt },
    uFlash: { value: 0.0 },
    uFireGlow: { value: fireGlowAmt },
    uStormAmt: { value: stormAmt },
  };

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: true,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(position);
        vDir = dir;
        // True infinity skybox: cancel camera translation and project on a safe r=20 shell
        // strictly inside [near, far] so camera.far can NEVER slice a black hole in the sky!
        vec3 viewPos = mat3(viewMatrix) * (dir * 20.0);
        gl_Position = projectionMatrix * vec4(viewPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uZenith, uMid, uHorizon, uHaze;
      uniform vec3 uCloudDark, uCloudMid, uCloudLit, uSunColor, uSunDir;
      uniform float uCloudAmt, uStarAmt, uRayAmt, uFlash, uFireGlow, uStormAmt;
      varying vec3 vDir;

      float hash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.04 + vec2(1.7, -1.2);
          a *= 0.5;
        }
        return v;
      }
      float fbmLow(vec2 p) {
        float v = 0.0, a = 0.54;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p = rot * p * 2.08;
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        vec3 sunD = normalize(uSunDir);
        float h = clamp(d.y, 0.0, 1.0);
        float sunDot = max(dot(d, sunD), 0.0001);
        float azGlow = pow(max(dot(normalize(vec2(d.x, d.z) + vec2(1e-5)), normalize(vec2(sunD.x, sunD.z) + vec2(1e-5))), 0.0), 2.2);

        // 1. Physically-inspired Rayleigh gradient + warm western sunset azimuth band
        vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, pow(h, 0.78)));
        sky = mix(sky, uZenith, smoothstep(0.20, 0.84, h));
        // Warm glow spreads wide along the sunset side of the horizon while opposite sky stays cool slate-blue
        sky += uCloudLit * azGlow * exp(-h * 5.0) * (0.34 + 0.04 * sin(uTime * 0.45));
        sky = mix(sky, mix(uZenith, uMid, 0.45), (1.0 - azGlow) * smoothstep(0.02, 0.22, h) * 0.22);

        // Subtle breathing far-horizon war-fire radiance on dusk/night/siege campaigns (远天烽烟火光)
        if (uFireGlow > 0.01 && d.y > -0.02 && d.y < 0.34) {
          float northFire = pow(max(-d.z, 0.0), 2.2) * (0.65 + 0.35 * sin(d.x * 5.5 + uTime * 0.6));
          float flick = 0.78 + 0.14 * sin(uTime * 2.3 + d.x * 3.1) + 0.08 * cos(uTime * 4.7 - d.x * 7.2);
          sky += vec3(0.95, 0.34, 0.10) * northFire * exp(-max(d.y, 0.0) * 11.5) * flick * uFireGlow;
        }

        // 2. Crisp circular pinpoint twinkling zenith stars + rare subtle shooting star in dusk/night campaigns
        if (uStarAmt > 0.01 && d.y > 0.18) {
          vec2 sp = (d.xz / (d.y + 0.36)) * 135.0;
          vec2 sg = floor(sp);
          vec2 sf = fract(sp) - 0.5;
          float sr = hash(sg);
          if (sr > 0.988) {
            vec2 jitter = (vec2(hash(sg + 11.3), hash(sg + 27.9)) - 0.5) * 0.62;
            float distStar = length(sf - jitter);
            float pin = smoothstep(0.11, 0.015, distStar);
            float tw = 0.62 + 0.38 * sin(uTime * 2.8 + sr * 620.0);
            float starVis = smoothstep(0.18, 0.58, d.y) * (1.0 - azGlow * 0.72);
            sky += vec3(0.90, 0.94, 1.0) * pin * smoothstep(0.988, 0.999, sr) * tw * starVis * uStarAmt * 0.88;
          }
          // Restrained shooting star gliding high across the night sky once every ~16 seconds
          if (uStarAmt > 0.25 && d.y > 0.26) {
            float cyc = floor(uTime / 16.0);
            float ph = fract(uTime / 16.0);
            if (ph < 0.085) {
              float tStar = ph / 0.085;
              vec2 base = vec2(hash(vec2(cyc, 1.7)) - 0.5, hash(vec2(cyc, 4.3)) - 0.5) * 1.1;
              vec2 mDir = normalize(vec2(0.76, -0.34));
              vec2 head = base + mDir * (tStar * 0.42);
              vec2 mp = d.xz / (d.y + 0.32) - head;
              float along = dot(mp, -mDir);
              float perp = abs(dot(mp, vec2(-mDir.y, mDir.x)));
              float streak = smoothstep(0.0085, 0.001, perp) * smoothstep(0.14, 0.0, along) * step(0.0, along);
              float env = sin(tStar * 3.14159);
              sky += vec3(1.0, 0.96, 0.88) * streak * env * uStarAmt * 1.15;
            }
          }
        }

        // 3. Mie solar scattering halo + living breathing radiant sun disc (strictly clamped against HalfFloat overflow)
        float sunBreath = 1.0 + 0.055 * sin(uTime * 0.95) + 0.025 * cos(uTime * 2.1);
        sky += uCloudLit * pow(sunDot, 4.0) * 0.38 * sunBreath;
        sky += uSunColor * pow(sunDot, 24.0) * 0.54 * sunBreath;
        float sunCorona = pow(sunDot, 150.0) * 0.98 * sunBreath;
        float sunDisc = smoothstep(0.9972, 0.9992, sunDot) * 1.48;
        sky += uSunColor * (sunCorona + sunDisc);

        // 4. v9.9 Living 3-layer drifting & morphing volumetric clouds (cirrus + self-shadowed cumulus + fast low scud)
        if (d.y > 0.004) {
          float proj = 1.0 / (d.y + 0.19);
          float speedBoost = 1.0 + uStormAmt * 0.65;
          vec2 wind1 = vec2(uTime * 0.0195, -uTime * 0.0082) * speedBoost;
          vec2 wind2 = vec2(uTime * 0.0086, uTime * 0.0038) * speedBoost;
          vec2 wind3 = vec2(uTime * 0.036, -uTime * 0.014) * speedBoost;

          // Layer A: High-altitude wispy golden cirrus streaks drifting majestically
          vec2 cirUv = d.xz * proj * 0.72 + wind2;
          cirUv = mat2(0.88, -0.47, 0.47, 0.88) * (cirUv * vec2(1.0, 2.8));
          float cir = fbmLow(cirUv + fbmLow(cirUv * 1.6 + vec2(uTime * 0.006, 0.0)) * 0.58);
          float cirMask = smoothstep(0.52, 0.83, cir) * smoothstep(0.03, 0.24, d.y) * (1.0 - smoothstep(0.68, 0.96, d.y) * 0.45);
          vec3 cirCol = mix(uCloudMid, uCloudLit * 1.12, 0.48 + 0.52 * pow(sunDot, 1.4));
          sky = mix(sky, cirCol, cirMask * 0.38);

          // Layer B: Main dramatic lower cumulus / storm cloud bank with live time-evolving domain warp (clouds actually churn!)
          vec2 cuv = d.xz * proj * 1.32 + wind1;
          vec2 morph = vec2(uTime * 0.009, -uTime * 0.007) * speedBoost;
          float warp = fbmLow(cuv * 0.85 + vec2(4.2, -2.1) + morph);
          float c1 = fbm(cuv + vec2(warp * 0.46, -warp * 0.34));
          float c2 = fbmLow(cuv * 2.35 + vec2(3.1, -5.4) - morph * 1.4 + c1 * 0.58);
          float density = c1 * 0.72 + c2 * 0.36;
          float cov = smoothstep(0.41, 0.81, density);

          // 2-step directional self-shadow march toward the sun for dark bellies + blazing golden rims!
          vec2 sStep = normalize(sunD.xz + vec2(1e-5)) * (0.11 + 0.07 * (1.0 - h));
          float occ1 = fbmLow(cuv + sStep + vec2(warp * 0.38, -warp * 0.26));
          float occ2 = fbmLow(cuv + sStep * 2.3 + vec2(warp * 0.32, -warp * 0.22));
          float transmittance = exp(-max(0.0, (occ1 * 0.65 + occ2 * 0.35) - 0.35) * 3.85);
          float silverLining = pow(sunDot, 4.6) * smoothstep(0.88, 0.34, cov) * transmittance;
          float edgeRim = clamp((density - occ1) * 3.6 + 0.28, 0.0, 1.0);

          // Warm golden-amber sunlit underside & upper ridges vs cool brooding slate-indigo shadow core
          vec3 cCol = mix(uCloudDark, uCloudMid, clamp(transmittance * 0.85 + h * 0.25, 0.0, 1.0));
          float litFactor = clamp(edgeRim * 0.56 + transmittance * 0.54 * (0.35 + 0.65 * pow(sunDot, 1.15)), 0.0, 1.0);
          cCol = mix(cCol, uCloudLit, litFactor * (0.50 + 0.50 * azGlow));
          cCol += uSunColor * silverLining * 0.88;
          // Warm upward ground/fire bounce on lowest distant cloud bellies
          cCol += uHorizon * (1.0 - h) * (0.14 + uFireGlow * 0.28);

          // Internal cloud-sheet lightning glow (live weather thunder uFlash + subtle natural heat-lightning in storm/night skies!)
          float heatPulse = uStormAmt * pow(max(0.0, sin(uTime * 0.41) * sin(uTime * 1.93) * cos(uTime * 3.71)), 12.0) * 0.55;
          float totalFlash = clamp(uFlash + heatPulse, 0.0, 1.2);
          if (totalFlash > 0.005) {
            float boltCell = smoothstep(0.52, 0.84, noise(cuv * 0.9 + vec2(floor(uTime * 0.35) * 3.7, 1.2)));
            float sheetGlow = (0.35 + 0.65 * boltCell) * smoothstep(0.28, 0.78, density);
            cCol += vec3(0.68, 0.82, 1.05) * sheetGlow * totalFlash * 1.15;
          }

          float horizonFade = smoothstep(0.012, 0.17, d.y);
          sky = mix(sky, cCol, cov * uCloudAmt * horizonFade);

          // Layer C: Fast wind-torn low scud wisps streaking across the lower sky for palpable wind motion!
          float lowBand = smoothstep(0.018, 0.11, d.y) * (1.0 - smoothstep(0.18, 0.44, d.y));
          if (lowBand > 0.01) {
            vec2 suv = d.xz * (1.0 / (d.y + 0.14)) * 1.95 + wind3;
            float scud = fbmLow(suv * vec2(1.0, 1.55));
            float scudMask = smoothstep(0.57, 0.84, scud) * lowBand * (0.18 + 0.14 * uStormAmt);
            vec3 scudCol = mix(uHaze, uCloudLit, 0.30 + 0.52 * azGlow);
            sky = mix(sky, scudCol, scudMask);
          }

          // Sweeping breathing crepuscular Tyndall god-rays (动态丁达尔霞光) fanning past moving cloud breaks
          if (uRayAmt > 0.01) {
            float rayAng = atan(d.y - sunD.y, dot(d.xz - sunD.xz, vec2(-sunD.z, sunD.x)));
            float nRay = noise(vec2(rayAng * 4.5 - uTime * 0.08, uTime * 0.11));
            float shafts = pow(0.5 + 0.5 * sin(rayAng * 12.0 + nRay * 3.8 + uTime * 0.14), 2.5);
            float fineShafts = pow(0.5 + 0.5 * sin(rayAng * 23.0 - uTime * 0.19 + nRay * 2.1), 3.4);
            float raySweep = 0.72 + 0.28 * sin(uTime * 0.55 + rayAng * 3.0);
            float rayMask = pow(sunDot, 2.7) * (1.0 - cov * 0.48) * smoothstep(0.0, 0.15, d.y);
            sky += uCloudLit * (shafts * 0.78 + fineShafts * 0.42) * rayMask * raySweep * uRayAmt * 1.38;
          }

          // Subtle ambient thunder sky bounce when lightning cracks
          if (totalFlash > 0.01) {
            sky += vec3(0.22, 0.30, 0.44) * totalFlash * (0.25 + 0.45 * h);
          }

          // Seamless aerial horizon mist band matching scene.fog so distant mountains melt organically into sky!
          float mistBand = exp(-d.y * 15.0);
          sky = mix(sky, mix(uHaze, uHorizon, 0.38 + 0.34 * azGlow), mistBand * 0.82);
        } else {
          // Below horizon: smooth moody mist -> earth shadow (never pitch black!)
          sky = mix(uHaze, uCloudDark * 0.55, smoothstep(0.0, -0.28, d.y));
        }

        // Anti-banding triangular-like screen dither & strict finite HDR clamp (prevents HalfFloat NaN artifacts)
        float dith = (hash(gl_FragCoord.xy + fract(uTime) * 17.0) - 0.5) * (1.6 / 255.0);
        sky = clamp(sky + dith, vec3(0.0), vec3(2.8));
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  // Outer geometry radius 600m keeps camera strictly inside at all map coords so FrontSide GTAO culls it
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), mat);
  mesh.name = 'tk_skybox';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return { mesh, uniforms, sunDir: p.sunDir.clone() };
}

/**
 * Sweeping upturned Han Dynasty hip-and-gable roof (庑殿顶 / 四阿顶)
 * with curved concave slope, wide timber eaves, ridge beam, and dragon-tail finials (鸱尾)!
 */
function buildHanRoof(
  width: number,
  depth: number,
  height: number,
  mats: TKMaterialBank
): THREE.Group {
  const g = new THREE.Group();
  const topW = width * 0.44;
  const topD = depth * 0.14;

  // Built from a custom subdivided grid curved upward at eaves (authentic Chinese swoop!)
  const geo = new THREE.BoxGeometry(width, height, depth, 8, 4, 8);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, (y + height * 0.5) / height)); // 0 = eaves, 1 = ridge
    const sx = THREE.MathUtils.lerp(1.0, topW / width, Math.pow(t, 0.72));
    const sz = THREE.MathUtils.lerp(1.0, topD / depth, Math.pow(t, 0.72));
    // Concave sagging slope + upturned corner flying eaves (飞檐)!
    const nx = Math.max(0, Math.min(1, Math.abs(x) / (width * 0.5)));
    const nz = Math.max(0, Math.min(1, Math.abs(z) / (depth * 0.5)));
    const cornerLift = (1 - t) * Math.pow(Math.max(0, nx * nz), 1.5) * height * 0.44;
    const curveSag = -Math.sin(t * Math.PI) * height * 0.14;
    pos.setXYZ(i, x * sx, y + cornerLift + curveSag, z * sz);
  }
  geo.computeVertexNormals();
  const roof = new THREE.Mesh(geo, mats.hanRoofTile);
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Dark lacquered under-eave fascia & bracket cornice (斗拱带)
  const fascia = new THREE.Mesh(
    new THREE.BoxGeometry(width * 0.84, height * 0.18, depth * 0.84),
    mats.lacquerTimber
  );
  fascia.position.y = -height * 0.54;
  g.add(fascia);

  // Main ceramic ridge beam (正脊) + iconic upturned Han finials (鸱尾)
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(topW + 0.35, 0.28, 0.34), mats.darkRock);
  ridge.position.y = height * 0.5 + 0.08;
  g.add(ridge);
  for (const s of [-1, 1]) {
    const chiwei = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.72, 5), mats.agedBronze);
    chiwei.position.set(s * (topW * 0.5 + 0.12), height * 0.5 + 0.34, 0);
    chiwei.rotation.z = -s * 0.42;
    g.add(chiwei);
  }

  return g;
}

/**
 * Multi-tier Han Dynasty wooden watchtower (汉代重楼望楼)
 * Straight from Mingqi pottery watchtower archaeology & our Hulao Gate reference!
 */
function buildHanWatchtower(
  tiers: number,
  baseW: number,
  mats: TKMaterialBank,
  bannerGlyph?: string,
  bannerBg?: string
): THREE.Group {
  const g = new THREE.Group();

  // Heavy battered gray-brick pedestal plinth
  const plinthH = 3.2;
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(baseW * 0.64, baseW * 0.76, plinthH, 4),
    mats.hanWallBrick
  );
  plinth.rotation.y = Math.PI * 0.25;
  plinth.position.y = plinthH * 0.5;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  let curY = plinthH;
  // Shared lantern material across all watchtowers so mergeRigidPivotByMaterial batches every tower together!
  const lanternMat =
    (mats as unknown as { _sharedLanternMat?: THREE.MeshBasicMaterial })._sharedLanternMat ??
    ((mats as unknown as { _sharedLanternMat?: THREE.MeshBasicMaterial })._sharedLanternMat =
      new THREE.MeshBasicMaterial({ color: 0xffb85c }));

  for (let t = 0; t < tiers; t++) {
    const shrink = 1 - t * 0.11;
    const w = baseW * shrink;
    const h = 3.2 - t * 0.22;

    // Whitewashed weathered lime-plaster wall panel core
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, h, w * 0.88), mats.hanPlaster);
    wall.position.y = curY + h * 0.5;
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);

    // Timber cross-frame grid (Han 排叉柱 / 重楼 mullions!)
    const colPos = [-w * 0.46, -w * 0.15, w * 0.15, w * 0.46];
    for (const cx of colPos) {
      for (const cz of [-w * 0.46, w * 0.46]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, h + 0.12, 0.24), mats.lacquerTimber);
        post.position.set(cx, curY + h * 0.5, cz);
        g.add(post);
      }
    }
    for (const cz of [-w * 0.15, w * 0.15]) {
      for (const cx of [-w * 0.46, w * 0.46]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, h + 0.12, 0.24), mats.lacquerTimber);
        post.position.set(cx, curY + h * 0.5, cz);
        g.add(post);
      }
    }
    // Horizontal timber beams & wooden balcony railing
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.26, w * 1.02), mats.hanTimber);
    beam.position.y = curY + h * 0.52;
    g.add(beam);

    // Dark recessed arrow slits / glowing warm window panels
    for (const side of [0, 1, 2, 3]) {
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.24, h * 0.28),
        t === tiers - 1 && side === 0 ? lanternMat : mats.darkLeather
      );
      const a = (side * Math.PI) / 2;
      win.position.set(Math.sin(a) * (w * 0.445), curY + h * 0.66, Math.cos(a) * (w * 0.445));
      win.rotation.y = a;
      g.add(win);
    }

    // Sweeping tile roof for each tier
    const roof = buildHanRoof(w * 1.52, w * 1.48, t === tiers - 1 ? 2.15 : 1.35, mats);
    roof.position.y = curY + h + (t === tiers - 1 ? 0.95 : 0.42);
    g.add(roof);

    // Hanging corner glowing war lanterns on top tier
    if (t === tiers - 1) {
      for (const sx of [-1, 1]) {
        const lan = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.36, 8), lanternMat);
        lan.position.set(sx * w * 0.64, curY + h - 0.18, w * 0.62);
        g.add(lan);
      }
    }

    curY += h + (t === tiers - 1 ? 2.0 : 0.62);
  }

  // Towering fluttering war banner atop the peak tower
  if (bannerGlyph && bannerBg) {
    const flag = buildWarBanner(bannerGlyph, bannerBg, 7.6, 5.2, 2.5, mats, curY * 3.1);
    flag.position.set(0, curY - 0.4, 0);
    g.add(flag);
  }

  return g;
}

/** Sculpted crouching Han Dynasty Stone Guardian Beast (辟邪 / 天禄 — flanking Hulao Gate!) */
function buildHanStoneBeast(mats: TKMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const m = mats.stoneBeast;

  // Carved stone plinth base
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.62, 4.2), mats.hanWallBrick);
  plinth.position.y = 0.31;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  g.add(plinth);

  // Muscular crouching feline-dragon body
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.96, 12, 9), m);
  chest.scale.set(0.95, 1.05, 1.25);
  chest.position.set(0, 1.65, 0.72);
  chest.castShadow = true;
  g.add(chest);

  const haunch = new THREE.Mesh(new THREE.SphereGeometry(0.86, 12, 9), m);
  haunch.scale.set(0.92, 0.82, 1.32);
  haunch.position.set(0, 1.25, -0.78);
  haunch.castShadow = true;
  g.add(haunch);

  // Sculpted proud stone head & roaring jaw
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 1.05, 10), m);
  neck.position.set(0, 2.52, 1.15);
  neck.rotation.x = 0.22;
  g.add(neck);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.78, 1.12), m);
  head.position.set(0, 3.12, 1.42);
  head.rotation.x = -0.18;
  head.castShadow = true;
  g.add(head);

  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.28, 0.85), m);
  jaw.position.set(0, 2.66, 1.62);
  jaw.rotation.x = 0.34;
  g.add(jaw);

  // Swept horns & carved shoulder wings (辟邪翼)
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.72, 6), m);
    horn.position.set(s * 0.34, 3.68, 1.12);
    horn.rotation.set(-0.65, 0, -s * 0.22);
    g.add(horn);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.82, 1.65), m);
    wing.position.set(s * 0.92, 1.88, -0.05);
    wing.rotation.set(0.26, s * 0.16, -s * 0.28);
    g.add(wing);

    const fLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 1.45, 8), m);
    fLeg.position.set(s * 0.56, 1.12, 1.18);
    g.add(fLeg);

    const paw = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.32, 0.78), m);
    paw.position.set(s * 0.56, 0.74, 1.48);
    g.add(paw);
  }

  return g;
}

const _bannerMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getCachedBannerMat(
  glyph: string,
  bgHex: string,
  textHex: string,
  stripeHex: string,
  phase: number
): THREE.MeshStandardMaterial {
  const slot = ((Math.round(phase * 1.3) % 3) + 3) % 3;
  const qPhase = slot * 2.094; // 3 natural out-of-phase wind waves while slashing redundant textures/programs!
  const key = `${glyph}|${bgHex}|${textHex}|${stripeHex}|${slot}`;
  let mat = _bannerMatCache.get(key);
  if (!mat) {
    const tex = createBannerTexture(glyph, bgHex, textHex, stripeHex, slot * 137);
    mat = new THREE.MeshStandardMaterial({
      map: tex,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.05,
    });
    applyBannerWind(mat, qPhase);
    _bannerMatCache.set(key, mat);
  }
  return mat;
}

/** Towering fluttering horizontal split-tail Three Kingdoms war banner (旌旗) */
export function buildWarBanner(
  glyph: string,
  bgHex: string,
  poleH: number,
  flagW: number,
  flagH: number,
  mats: TKMaterialBank,
  phase = 0,
  textHex = '#e6d8b4',
  stripeHex = '#8d2a20'
): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, poleH, 8), mats.lacquerTimber);
  pole.position.y = poleH * 0.5;
  pole.castShadow = true;
  g.add(pole);

  const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.55, 6), mats.agedBronze);
  spearTip.position.y = poleH + 0.25;
  g.add(spearTip);

  const fMat = getCachedBannerMat(glyph, bgHex, textHex, stripeHex, phase);

  const geo = new THREE.PlaneGeometry(flagW, flagH, 16, 4);
  geo.translate(flagW * 0.5, 0, 0); // pin left edge at x=0 against flagpole!
  const flagMesh = new THREE.Mesh(geo, fMat);
  flagMesh.position.set(0.05, poleH - flagH * 0.56, 0);
  flagMesh.castShadow = false; // avoids high-freq banner shadow shimmer & saves ~1 shadow DC per flag
  g.add(flagMesh);

  return g;
}

/** Spiked wooden chevaux-de-frise anti-cavalry barricade (鹿角拒马) */
function buildBarricade(mats: TKMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 3.4, 7), mats.hanTimber);
  beam.rotation.z = Math.PI * 0.5;
  beam.position.y = 0.65;
  beam.castShadow = true;
  g.add(beam);

  for (let i = -2; i <= 2; i++) {
    const x = i * 0.68;
    for (const ang of [0.68, -0.68]) {
      const stake = new THREE.Mesh(new THREE.ConeGeometry(0.058, 1.95, 6), mats.paleBark);
      stake.position.set(x, 0.66, 0);
      stake.rotation.x = ang;
      stake.castShadow = true;
      g.add(stake);
    }
  }
  return g;
}

/** Sagging catenary iron chain / rope linking canyon cliff watchtowers */
function buildCatenarySpan(
  a: THREE.Vector3,
  b: THREE.Vector3,
  sag: number,
  mat: THREE.Material
): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const p = a.clone().lerp(b, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.11, 5, false), mat);
}

/** Raised Han Commander War Drum Platform (点将战鼓台) */
function buildWarDrumPlatform(mats: TKMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.9, 4.2), mats.hanTimber);
  deck.position.y = 0.45;
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);

  // Lacquered A-frame stand
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.18), mats.lacquerTimber);
    post.position.set(s * 0.95, 1.85, 0);
    g.add(post);
  }
  // Huge crimson-lacquered ox-hide war drum (大军战鼓)
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 1.15, 18), mats.lacquerTimber);
  drum.rotation.x = Math.PI * 0.5;
  drum.position.set(0, 2.25, 0);
  drum.castShadow = true;
  g.add(drum);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: getDrumHeadTexture(),
    roughness: 0.76,
    metalness: 0.04,
  });
  for (const s of [-1, 1]) {
    const skin = new THREE.Mesh(new THREE.CircleGeometry(0.84, 18), headMat);
    skin.position.set(0, 2.25, s * 0.582);
    if (s < 0) skin.rotation.y = Math.PI;
    g.add(skin);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.045, 6, 18), mats.agedBronze);
    ring.position.set(0, 2.25, s * 0.56);
    g.add(ring);
  }
  return g;
}

/** Builds a Han war pavilion / command tent (中军帅帐) */
function buildCommandTent(mats: TKMaterialBank, colorHex: string): THREE.Group {
  const g = new THREE.Group();
  const cloth = mats.makeBrocade(colorHex, '#c8a258', 709);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.8, 2.6, 8), cloth);
  body.position.y = 1.3;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.3, 2.3, 8), mats.makeBrocade('#cfc4aa', '#8b7355', 710));
  roof.position.y = 3.7;
  roof.castShadow = true;
  g.add(roof);
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.9, 6), mats.agedBronze);
  finial.position.y = 5.1;
  g.add(finial);
  return g;
}

/** Builds the complete atmospheric Three Kingdoms battlefield for the selected campaign */
export function buildTKBattlefield(
  scene: THREE.Scene,
  battle: BattleDef,
  mats: TKMaterialBank,
  horizonSoldierCount = 1600,
  soloMode = false
): TKBattlefield {
  const group = new THREE.Group();
  group.name = `battlefield-${battle.id}`;
  scene.add(group);

  const bloodGroup = new THREE.Group();
  bloodGroup.name = 'battle-blood';
  group.add(bloodGroup);

  const rawHeightAt = makeHeightFn(battle.id);
  interface SolidDeck {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    topY: number;
    rampSouth?: number;
    rampNorth?: number;
  }
  const solidDecks: SolidDeck[] = [];
  const heightAt = (x: number, z: number): number => {
    let y = rawHeightAt(x, z);
    for (let i = 0; i < solidDecks.length; i++) {
      const d = solidDecks[i];
      const padX = 0.45;
      const padZN = d.rampNorth ? 0 : 0.45;
      const padZS = d.rampSouth ? 0 : 0.45;
      if (x >= d.minX - padX && x <= d.maxX + padX && z >= d.minZ - padZN && z <= d.maxZ + padZS) {
        let dy = d.topY;
        if (d.rampSouth && z > d.maxZ - d.rampSouth) {
          const t = THREE.MathUtils.clamp((d.maxZ - z) / d.rampSouth, 0, 1);
          dy = THREE.MathUtils.lerp(y, d.topY, t);
        } else if (d.rampNorth && z < d.minZ + d.rampNorth) {
          const t = THREE.MathUtils.clamp((z - d.minZ) / d.rampNorth, 0, 1);
          dy = THREE.MathUtils.lerp(y, d.topY, t);
        }
        if (padZN > 0 && z < d.minZ) {
          dy = THREE.MathUtils.lerp(y, dy, THREE.MathUtils.smoothstep(z, d.minZ - padZN, d.minZ));
        } else if (padZS > 0 && z > d.maxZ) {
          dy = THREE.MathUtils.lerp(y, dy, THREE.MathUtils.smoothstep(z, d.maxZ + padZS, d.maxZ));
        }
        // Smooth lateral transition off bridge/platform edges to prevent vertical camera snap when riding alongside
        if (x < d.minX) {
          const tx = THREE.MathUtils.smoothstep(x, d.minX - padX, d.minX);
          dy = THREE.MathUtils.lerp(y, dy, tx);
        } else if (x > d.maxX) {
          const tx = THREE.MathUtils.smoothstep(x, d.maxX + padX, d.maxX);
          dy = THREE.MathUtils.lerp(y, dy, tx);
        }
        if (dy > y) y = dy;
      }
    }
    return y;
  };
  const flames: Array<{ mesh: THREE.Mesh; x: number; y: number; z: number; baseY: number; phase: number; flick: number }> = [];
  const smokePuffs: Array<{ mesh: THREE.Mesh; origin: THREE.Vector3; speed: number; phase: number }> = [];
  const instDummy = new THREE.Object3D();
  const addInstanced = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    transforms: Array<{ x: number; y: number; z: number; sx?: number; sy?: number; sz?: number }>,
    castShadow = false,
    receiveShadow = false
  ): THREE.InstancedMesh | null => {
    if (transforms.length === 0) { geo.dispose(); return null; }
    const im = new THREE.InstancedMesh(geo, mat, transforms.length);
    im.castShadow = castShadow;
    im.receiveShadow = receiveShadow;
    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      instDummy.position.set(t.x, t.y, t.z);
      instDummy.rotation.set(0, 0, 0);
      instDummy.scale.set(t.sx ?? 1, t.sy ?? 1, t.sz ?? 1);
      instDummy.updateMatrix();
      im.setMatrixAt(i, instDummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
    return im;
  };

  // 1. Optical-infinity atmospheric skybox + matching horizon fog (fallback scene.background eliminates any black clear void!)
  const sky = buildAtmosphericSky(battle.mood);
  group.add(sky.mesh);

  const fogConfig = {
    dusk_pass: { color: 0xa67c5a, density: 0.0020 },
    misty_dawn: { color: 0xb2c3c8, density: 0.0024 },
    ember_camp: { color: 0x452b20, density: 0.0026 },
    snow_pass: { color: 0xc0d0e0, density: 0.0023 },
    river_dawn: { color: 0xaec2b5, density: 0.0024 },
    storm_siege: { color: 0x435664, density: 0.0029 },
  }[battle.mood];
  scene.background = new THREE.Color(fogConfig.color);
  scene.fog = new THREE.FogExp2(fogConfig.color, fogConfig.density);

  // 2. Physically Coherent Side-Raking Golden-Hour Lighting (29.5° elevation — consistent with skybox sunset/dawn azimuth!)
  //    Grazing 3/4 side-light sculpts brick mortar, hero faces, lamellar armor & cliff strata while sweeping
  //    LONG, BOLD, CRISP DIAGONAL SHADOWS (~2.8:1 sunlit:shadow ratio!) across ground, road, walls, watchtowers & infantry!
  const isEastKey = battle.mood === 'misty_dawn' || battle.mood === 'river_dawn' || battle.mood === 'storm_siege';
  const sunOffset = new THREE.Vector3(
    isEastKey ? 104 : -104,
    battle.mood === 'ember_camp' ? 54 : 62,
    battle.mood === 'ember_camp' ? 24 : 34
  );
  const sunColorMap: Record<BattleDef['mood'], number> = {
    dusk_pass: 0xffc378,
    misty_dawn: 0xfff0d0,
    ember_camp: 0xff9a56,
    snow_pass: 0xf0f6ff,
    river_dawn: 0xffe3a8,
    storm_siege: 0xb0c6dc,
  };
  const sunIntMap: Record<BattleDef['mood'], number> = {
    dusk_pass: 3.45,
    misty_dawn: 3.10,
    ember_camp: 2.35,
    snow_pass: 2.85,
    river_dawn: 3.15,
    storm_siege: 2.05,
  };
  const sunLight = new THREE.DirectionalLight(sunColorMap[battle.mood], sunIntMap[battle.mood]);
  sunLight.position.copy(sunOffset);
  sunLight.castShadow = true;
  // Crisp forward-shifted texel-snapped directional shadow frustum (±64m = sharp contact shadows + sweeping fortress shadows!)
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -64;
  sunLight.shadow.camera.right = 64;
  sunLight.shadow.camera.top = 64;
  sunLight.shadow.camera.bottom = -64;
  sunLight.shadow.camera.near = 6;
  sunLight.shadow.camera.far = 285;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.036;
  group.add(sunLight);
  group.add(sunLight.target);

  // Balanced cool sky / deep earth hemisphere: luminous readable shadows WITHOUT washing out shadow contrast!
  const hemiSkyMap: Record<BattleDef['mood'], number> = {
    dusk_pass: 0x8aa6d0,
    misty_dawn: 0xbad2e0,
    ember_camp: 0x4b6088,
    snow_pass: 0xbcd4ef,
    river_dawn: 0xa6ccca,
    storm_siege: 0x5c748c,
  };
  const hemiGndMap: Record<BattleDef['mood'], number> = {
    dusk_pass: 0x4f3a29,
    misty_dawn: 0x4e5e40,
    ember_camp: 0x4a2716,
    snow_pass: 0x7a8a9a,
    river_dawn: 0x3f5240,
    storm_siege: 0x2a3640,
  };
  const hemiIntMap: Record<BattleDef['mood'], number> = {
    dusk_pass: 0.78,
    misty_dawn: 0.96,
    ember_camp: 0.48,
    snow_pass: 0.98,
    river_dawn: 0.88,
    storm_siege: 0.74,
  };
  const hemiLight = new THREE.HemisphereLight(
    hemiSkyMap[battle.mood],
    hemiGndMap[battle.mood],
    hemiIntMap[battle.mood]
  );
  group.add(hemiLight);

  // Restrained opposite-side twilight sky bounce (~1/3 of old 1.55 so cast shadows stay BOLD & ~2.8:1 crisp!)
  const fillColorMap: Record<BattleDef['mood'], number> = {
    dusk_pass: 0x8aa6d4,
    misty_dawn: 0xcce0ee,
    ember_camp: 0xe0783c,
    snow_pass: 0xaac6e6,
    river_dawn: 0xa8cecf,
    storm_siege: 0x7b96b0,
  };
  const fillIntMap: Record<BattleDef['mood'], number> = {
    dusk_pass: 0.48,
    misty_dawn: 0.50,
    ember_camp: 0.46,
    snow_pass: 0.46,
    river_dawn: 0.48,
    storm_siege: 0.44,
  };
  const fillLight = new THREE.DirectionalLight(fillColorMap[battle.mood], fillIntMap[battle.mood]);
  fillLight.position.set(isEastKey ? -72 : 72, 32, 22);
  group.add(fillLight);

  // 3. Sculpted Vertex-Colored Continuous GRAND Terrain Mesh (460m × 460m — 5.4× playable expanse for real warhorse charges!)
  const TSIZE = 460;
  const TSEGS = 144;
  const tGeo = new THREE.PlaneGeometry(TSIZE, TSIZE, TSEGS, TSEGS);
  tGeo.rotateX(-Math.PI * 0.5);
  const tPos = tGeo.attributes.position;
  const tCols = new Float32Array(tPos.count * 3);
  const cRoad = new THREE.Color(
    battle.mood === 'snow_pass' ? '#a4b0bc' : battle.mood === 'storm_siege' ? '#58626a' : battle.mood === 'river_dawn' ? '#b4a282' : battle.mood === 'misty_dawn' ? '#749258' : battle.mood === 'ember_camp' ? '#7c644c' : '#b29472'
  );
  const cPlain = new THREE.Color(
    battle.mood === 'snow_pass' ? '#d0dce8' : battle.mood === 'storm_siege' ? '#4b575e' : battle.mood === 'river_dawn' ? '#7a9a68' : battle.mood === 'misty_dawn' ? '#7ea256' : battle.mood === 'ember_camp' ? '#665240' : '#937b5d'
  );
  const cMeadow = new THREE.Color(
    battle.mood === 'snow_pass' ? '#b5c1cc' : battle.mood === 'storm_siege' ? '#384a41' : battle.mood === 'river_dawn' ? '#547a46' : battle.mood === 'misty_dawn' ? '#507634' : battle.mood === 'ember_camp' ? '#4f462f' : '#68663d'
  );
  const cCliff = new THREE.Color(
    battle.mood === 'snow_pass' ? '#a6b8ca' : battle.mood === 'storm_siege' ? '#46545e' : battle.mood === 'river_dawn' ? '#72867c' : battle.mood === 'misty_dawn' ? '#7f8c88' : battle.mood === 'ember_camp' ? '#6a4f38' : '#987553'
  );
  const cTmp = new THREE.Color();

  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    const y = heightAt(x, z);
    tPos.setY(i, y);

    // Wide imperial chariot avenue winding through the grand canyon valley (with subtle twin wheel-rut shading!)
    const roadOffset = x - Math.sin(z * 0.026) * 7.5;
    const roadDist = Math.abs(roadOffset);
    const roadMask = 1 - THREE.MathUtils.smoothstep(roadDist, 4.2, 16.5);
    const rutShadow = roadDist < 5.5 ? 1 - Math.exp(-Math.pow(Math.abs(roadDist - 2.3), 2) * 1.6) * 0.14 : 1;
    const slopeMask = THREE.MathUtils.smoothstep(y, 3.6, 16.0);
    // Natural rolling meadow/moss patches that align with our 3D grass clump density!
    const meadowPatch = THREE.MathUtils.clamp(
      0.5 + 0.45 * Math.sin(x * 0.095 + Math.cos(z * 0.08) * 1.2) * Math.cos(z * 0.092) +
      0.22 * Math.sin((x - z) * 0.17),
      0,
      1
    );
    const grime = 0.84 + Math.sin(x * 0.09) * Math.cos(z * 0.08) * 0.14 + Math.cos(x * 0.21 + z * 0.19) * 0.05;

    const roadTintAmt = battle.id === 'changban' ? 0.24 : 0.78;
    const meadowTintAmt = battle.id === 'changban' ? 0.88 : 0.72;
    cTmp
      .copy(cPlain)
      .lerp(cMeadow, meadowPatch * (1 - roadMask * (battle.id === 'changban' ? 0.25 : 1)) * meadowTintAmt)
      .lerp(cRoad, roadMask * roadTintAmt)
      .lerp(cCliff, slopeMask * 0.90)
      .multiplyScalar(grime * (battle.id === 'changban' ? 1 : rutShadow));
    tCols[i * 3] = cTmp.r;
    tCols[i * 3 + 1] = cTmp.g;
    tCols[i * 3 + 2] = cTmp.b;
  }
  tGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
  tGeo.computeVertexNormals();
  const ground = new THREE.Mesh(tGeo, mats.groundMat);
  ground.receiveShadow = true;
  group.add(ground);

  const gateZ = battle.id === 'guandu' ? -94 : -98;
  const mapHalfW = 86;
  const southLimit = 104;

  // Paved Han imperial flagstone road leading up to the monumental fortress gate
  const gateRoad = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 44), mats.stonePaving);
  gateRoad.rotation.x = -Math.PI * 0.5;
  gateRoad.position.set(0, heightAt(0, gateZ + 18) + 0.04, gateZ + 21);
  gateRoad.receiveShadow = true;
  group.add(gateRoad);

  // 4. Stratified Flanking Grand Canyon Cliffs framing the 172m-wide valley & Inner Citadel!
  const cliffCoords: Array<[number, number, number, number, number]> = [
    [-106, gateZ + 2, 28, 36, 1.0],
    [106, gateZ + 2, 29, 38, 2.0],
    [-98, gateZ - 44, 28, 42, 3.0],
    [98, gateZ - 44, 28, 44, 4.0],
    [-114, -44, 30, 28, 5.0],
    [114, -40, 29, 30, 6.0],
    [-118, 12, 30, 24, 7.0],
    [118, 18, 32, 26, 8.0],
    [-116, 72, 28, 22, 11.0],
    [116, 76, 28, 22, 12.0],
    [-46, gateZ - 82, 30, 44, 9.0],
    [46, gateZ - 82, 30, 44, 10.0],
  ];
  for (const [cx, cz, rad, h, sd] of cliffCoords) {
    const rock = buildCraggyRock(rad, mats.cliffRock, sd * 13.7, h / rad);
    rock.position.set(cx, heightAt(cx, cz) + h * 0.22 - 4.0, cz);
    rock.rotation.y = sd * 1.1;
    // Outer perimeter cliffs self-shade dramatically via dot(N, L) without blanketing the whole playable valley floor
    // in one solid flat cliff shadow (keeps crisp golden-hour sunlight + tower/wall/army/horse cast shadows visible!)
    rock.castShadow = false;
    rock.receiveShadow = true;
    group.add(rock);
  }

  // Distant layered Chinese ink-wash mountain ranges encircling the grand 460m horizon (smooth sweeping ridges, not blocky cones!)
  const distBaseHex: Record<BattleDef['mood'], number> = {
    dusk_pass: 0x7e5f4a,
    misty_dawn: 0x9fb2b8,
    ember_camp: 0x35221b,
    snow_pass: 0xaabccd,
    river_dawn: 0x91a89f,
    storm_siege: 0x384854,
  };
  const distCrestHex: Record<BattleDef['mood'], number> = {
    dusk_pass: 0x3b3545,
    misty_dawn: 0x556c78,
    ember_camp: 0x161620,
    snow_pass: 0x627a94,
    river_dawn: 0x3f5d61,
    storm_siege: 0x1b2630,
  };
  const distMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: mats.cliffRock.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: mats.cliffRock.roughnessMap,
    roughness: 0.96,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  const cDistBase = new THREE.Color(distBaseHex[battle.mood]);
  const cDistCrest = new THREE.Color(distCrestHex[battle.mood]);
  const cDistTmp = new THREE.Color();
  const ridgeCount = 22;
  for (let i = 0; i < ridgeCount; i++) {
    const a = (i / ridgeCount) * Math.PI * 2 + 0.14;
    const isOuter = i % 2 === 1;
    const dist = isOuter ? 298 + (i % 3) * 26 : 246 + (i % 3) * 18;
    const mh = isOuter ? 62 + ((i * 19) % 34) : 44 + ((i * 23) % 28);
    const mr = isOuter ? 74 + ((i * 13) % 24) : 56 + ((i * 11) % 22);
    const g = new THREE.IcosahedronGeometry(mr, 2);
    const pos = g.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    const seed = i * 41.3;
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k);
      const ang = Math.atan2(v.z, v.x);
      // Elongate tangentially into wide sweeping mountain ridges with subtle stepped strata
      const ridgeNoise =
        1.0 +
        Math.sin(ang * 3.0 + seed) * 0.22 +
        Math.cos(v.x * 0.045 - v.z * 0.038 + seed) * 0.16 +
        Math.sin(v.y * 0.14 + seed) * 0.08;
      v.x *= ridgeNoise * 1.28;
      v.z *= ridgeNoise * 0.76;
      const ny = (v.y / mr + 1.0) * 0.5; // 0..1 bottom->top
      // Broad soft shoulder tapering gently to natural undulating crest (kills sharp artificial pyramid points!)
      const hShape = Math.pow(Math.max(0, ny), 0.92) * (0.85 + 0.22 * Math.sin(v.x * 0.035 + seed));
      v.y = (hShape * 2.0 - 0.85) * (mh * 0.58);
      pos.setXYZ(k, v.x, v.y, v.z);
      const mistMix = THREE.MathUtils.clamp(ny * (isOuter ? 0.62 : 0.90), 0, 1);
      cDistTmp.copy(cDistBase).lerp(cDistCrest, mistMix);
      cols[k * 3] = cDistTmp.r;
      cols[k * 3 + 1] = cDistTmp.g;
      cols[k * 3 + 2] = cDistTmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.computeVertexNormals();
    const peak = new THREE.Mesh(g, distMat);
    peak.position.set(Math.cos(a) * dist, mh * 0.14 - 8, Math.sin(a) * dist);
    peak.rotation.y = -a + Math.PI * 0.5;
    peak.castShadow = false;
    peak.receiveShadow = false;
    group.add(peak);
  }

  // 5. Monumental Enterable Fortress Gate + Wide Cavalry-Friendly Inner Castle Courtyard!
  const gateDoorWidth = 8.8;
  const gateMaxHp =
    battle.id === 'hulao' || battle.id === 'fancheng'
      ? 600
      : battle.id === 'tongguan'
        ? 540
        : battle.id === 'guandu'
          ? 500
          : 460;
  const gateNameZhMap: Record<BattleDef['id'], string> = {
    hulao: '虎牢关城门',
    changban: '长坂桥头关门',
    guandu: '乌巢粮仓寨门',
    tongguan: '潼关泼水冰城门',
    xiaoyaojin: '逍遥津江坞寨门',
    fancheng: '樊城重石水门',
  };
  const gateNameEnMap: Record<BattleDef['id'], string> = {
    hulao: 'Hulao Pass Gate',
    changban: 'Changban Fort Gate',
    guandu: 'Wuchao Granary Gate',
    tongguan: 'Tongguan Ice Fort Gate',
    xiaoyaojin: 'Xiaoyaojin Dock Gate',
    fancheng: 'Fancheng Water Gate',
  };
  const extraMats: THREE.Material[] = [];
  const gateNameZh = gateNameZhMap[battle.id];
  const gateNameEn = gateNameEnMap[battle.id];

  let gateHp = gateMaxHp;
  let gateOpen = false;
  let gateSwingAngle = 0; // 0 = shut, ~1.92 rad = crashed inward!
  let gateShake = 0;
  const leftGatePivot = new THREE.Group();
  const rightGatePivot = new THREE.Group();
  leftGatePivot.position.set(-4.35, 0, gateZ - 0.6);
  rightGatePivot.position.set(4.35, 0, gateZ - 0.6);

  const buildGateLeaf = (side: -1 | 1): THREE.Group => {
    const leaf = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(4.32, 6.2, 0.72), mats.lacquerTimber);
    panel.position.set(side * -2.16, 3.1, 0);
    panel.castShadow = true;
    panel.receiveShadow = true;
    leaf.add(panel);
    // Horizontal bronze binding straps + hammered Han studs (门钉)
    for (const sy of [1.2, 3.1, 4.9]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(4.36, 0.24, 0.80), mats.agedBronze);
      strap.position.set(side * -2.16, sy, 0);
      leaf.add(strap);
      for (let k = 0; k < 4; k++) {
        const stud = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), mats.brightGold);
        stud.position.set(side * -(0.65 + k * 1.02), sy, 0.42);
        leaf.add(stud);
      }
    }
    // Iconic gilded bronze beast-ring door knocker (铺首衔环)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.065, 8, 16), mats.brightGold);
    ring.position.set(side * -3.65, 2.55, 0.45);
    leaf.add(ring);
    return leaf;
  };
  leftGatePivot.add(buildGateLeaf(-1));
  rightGatePivot.add(buildGateLeaf(1));
  const gateBar = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.34, 0.34), mats.agedBronze);
  gateBar.position.set(0, 2.9, gateZ - 0.08);
  group.add(leftGatePivot, rightGatePivot, gateBar);

  // Inner paved imperial flagstone plaza (expanded 84m × 52m so mounted Lu Bu duels feel spacious!)
  const courtyardFloor = new THREE.Mesh(new THREE.PlaneGeometry(86, 54), mats.stonePaving);
  courtyardFloor.rotation.x = -Math.PI * 0.5;
  courtyardFloor.position.set(0, 0.20, gateZ - 26);
  courtyardFloor.receiveShadow = true;
  group.add(courtyardFloor);
  const tunnelFloor = new THREE.Mesh(new THREE.PlaneGeometry(12.5, 16), mats.stonePaving);
  tunnelFloor.rotation.x = -Math.PI * 0.5;
  tunnelFloor.position.set(0, 0.21, gateZ);
  tunnelFloor.receiveShadow = true;
  group.add(tunnelFloor);

  if (battle.id === 'hulao') {
    const wallZ = gateZ;
    // Left & right monumental battered curtain wall wings spanning the entire 200m canyon!
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(92, 12.2, 6.8), mats.hanWallBrick);
      wing.position.set(side * 52, 5.6, wallZ);
      wing.castShadow = true;
      wing.receiveShadow = true;
      group.add(wing);

      // Sloped stone wall batter skirt
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(92.4, 3.8, 8.6), mats.hanWallBrick);
      skirt.position.set(side * 52, 1.5, wallZ + 0.4);
      group.add(skirt);

      // Outer flank watchtowers perched along the grand wall wings!
      for (const fx of [42, 76]) {
        const fwt = buildHanWatchtower(fx > 60 ? 3 : 2, 5.2, mats, side < 0 ? '董' : '吕', '#2a1212');
        fwt.position.set(side * fx, 11.4, wallZ);
        group.add(fwt);
      }

      // Crenelations (垛口 battlements across wide pass — instanced per wing!)
      const hlMerlons: Array<{ x: number; y: number; z: number }> = [];
      for (let b = 0; b < 22; b++) {
        hlMerlons.push({ x: side * (9 + b * 4.0), y: 12.4, z: wallZ + 2.75 });
      }
      addInstanced(new THREE.BoxGeometry(2.1, 1.75, 1.15), mats.hanWallBrick, hlMerlons);

      // Flanking bastion piers (马面)
      const pier = new THREE.Mesh(new THREE.BoxGeometry(5.6, 12.8, 8.8), mats.hanWallBrick);
      pier.position.set(side * 8.6, 5.9, wallZ + 1.0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      group.add(pier);

      // WIDE INNER CITADEL WALLED COURTYARD (瓮城左右城墙 x = ±44, z = gateZ..-50 for epic Red Hare Boss duel!)
      const innerSide = new THREE.Mesh(new THREE.BoxGeometry(4.4, 10.2, 52), mats.hanWallBrick);
      innerSide.position.set(side * 44, 4.9, wallZ - 26);
      innerSide.castShadow = true;
      innerSide.receiveShadow = true;
      group.add(innerSide);
      for (let b = 0; b < 12; b++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.35, 2.0), mats.hanWallBrick);
        m.position.set(side * 42.2, 10.6, wallZ - 4 - b * 4.0);
        group.add(m);
      }
      // Corner watchtowers inside the castle courtyard
      const cwt = buildHanWatchtower(2, 5.2, mats, side < 0 ? '董' : '吕', '#261414');
      cwt.position.set(side * 43, 9.8, wallZ - 50);
      group.add(cwt);
      // Inner courtyard barracks tents
      const ct = buildCommandTent(mats, '#4d1816');
      ct.position.set(side * 32, 0.2, wallZ - 32);
      ct.rotation.y = side * -Math.PI * 0.5;
      group.add(ct);
    }

    // Inner northern curtain wall & monumental 董卓中军帅殿 (Inner Fortress Command Hall!)
    const rearWall = new THREE.Mesh(new THREE.BoxGeometry(92, 11.2, 5.0), mats.hanWallBrick);
    rearWall.position.set(0, 5.4, wallZ - 52);
    rearWall.castShadow = true;
    rearWall.receiveShadow = true;
    group.add(rearWall);
    const dais = new THREE.Mesh(new THREE.BoxGeometry(24, 1.5, 10.5), mats.hanWallBrick);
    dais.position.set(0, 0.75, wallZ - 45.5);
    dais.receiveShadow = true;
    group.add(dais);
    const palaceHall = new THREE.Mesh(new THREE.BoxGeometry(19.5, 5.8, 8.2), mats.lacquerTimber);
    palaceHall.position.set(0, 4.3, wallZ - 45.5);
    palaceHall.castShadow = true;
    group.add(palaceHall);
    const palaceRoof = buildHanRoof(25.0, 12.2, 4.6, mats);
    palaceRoof.position.set(0, 8.8, wallZ - 45.5);
    group.add(palaceRoof);
    for (const s of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 5.4, 8), mats.lacquerTimber);
      col.position.set(s * 7.2, 4.0, wallZ - 41.0);
      group.add(col);
      const col2 = col.clone();
      col2.position.set(s * 2.9, 4.0, wallZ - 41.0);
      group.add(col2);
      const idrum = buildWarDrumPlatform(mats);
      idrum.position.set(s * 16.5, 0.15, wallZ - 42.5);
      idrum.rotation.y = s * -0.35;
      group.add(idrum);
      const ib = buildWarBanner(s < 0 ? '吕' : '董', '#521210', 9.8, 5.0, 2.4, mats, s * 2.1, '#f4d98c', '#1e1414');
      ib.position.set(s * 10.6, 0.2, wallZ - 39.8);
      group.add(ib);
    }

    // Central recessed Han post-and-lintel gatehouse bridge (虎牢关城门) — OPEN ARCHWAY when doors swing!
    const lintelWall = new THREE.Mesh(new THREE.BoxGeometry(12.8, 5.6, 7.6), mats.hanWallBrick);
    lintelWall.position.set(0, 8.9, wallZ);
    lintelWall.castShadow = true;
    group.add(lintelWall);

    // Han timber gate-post frame (排叉柱)
    for (const s of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.75, 6.4, 0.9), mats.lacquerTimber);
      col.position.set(s * 4.5, 3.1, wallZ + 2.6);
      group.add(col);
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.8, 1.1), mats.lacquerTimber);
    crossBeam.position.set(0, 6.1, wallZ + 2.6);
    group.add(crossBeam);

    // Engraved golden plaque above gate: "虎牢关"
    const [pc, px] = (() => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 160;
      return [c, c.getContext('2d')!];
    })();
    px.fillStyle = '#241411';
    px.fillRect(0, 0, 512, 160);
    px.strokeStyle = '#c8a258';
    px.lineWidth = 10;
    px.strokeRect(10, 10, 492, 140);
    px.fillStyle = '#e8cf8a';
    px.font = '900 84px "Noto Serif SC", "Songti SC", serif';
    px.textAlign = 'center';
    px.textBaseline = 'middle';
    px.fillText('虎 牢 关', 256, 84);
    const plaqueTex = new THREE.CanvasTexture(pc);
    plaqueTex.colorSpace = THREE.SRGBColorSpace;
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 1.75, 0.25),
      new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.55, metalness: 0.25 })
    );
    plaque.position.set(0, 8.8, wallZ + 3.9);
    group.add(plaque);

    // Grand central gatehouse pavilion atop the wall
    const gateHall = new THREE.Mesh(new THREE.BoxGeometry(14.5, 4.2, 6.6), mats.lacquerTimber);
    gateHall.position.set(0, 13.4, wallZ);
    gateHall.castShadow = true;
    group.add(gateHall);
    const gateRoof = buildHanRoof(19.6, 10.4, 3.8, mats);
    gateRoof.position.set(0, 17.2, wallZ);
    group.add(gateRoof);

    // Twin crouching Han Stone Guardian Beasts (辟邪) flanking the pass gate!
    for (const s of [-1, 1]) {
      const beast = buildHanStoneBeast(mats);
      beast.position.set(s * 6.8, heightAt(s * 6.8, wallZ + 5.6), wallZ + 5.6);
      beast.rotation.y = s * -0.06;
      group.add(beast);
    }

    // Stepped multi-tier Han Watchtowers marching up BOTH widened sandstone canyon cliffs (grounded with stone plinths!)
    const lPeakY = Math.max(15.5, heightAt(-98, wallZ - 6) + 1.5);
    const rPeakY = Math.max(15.5, heightAt(98, wallZ - 6) + 1.5);
    const lOutY = Math.max(19.0, heightAt(-114, wallZ + 22) + 1.5);
    const rOutY = Math.max(19.0, heightAt(114, wallZ + 22) + 1.5);
    const towerPlacements: Array<[number, number, number, number, number, string?, boolean?]> = [
      [-14, 10.6, wallZ, 2, 5.2, '董', false],
      [14, 10.6, wallZ, 2, 5.2, '吕', false],
      [-32, 11.2, wallZ - 2, 3, 5.8, '董', false],
      [32, 11.2, wallZ - 2, 3, 5.8, '董', false],
      [-98, lPeakY, wallZ - 6, 3, 6.4, '董', true],
      [98, rPeakY, wallZ - 6, 3, 6.4, '吕', true],
      [-114, lOutY, wallZ + 22, 2, 5.8, '董', true],
      [114, rOutY, wallZ + 22, 2, 5.8, '董', true],
    ];
    for (const [tx, ty, tz, tiers, bw, gl, needPlinth] of towerPlacements) {
      if (needPlinth) {
        const plinthH = Math.max(8, ty + 6);
        const plinth = new THREE.Mesh(
          new THREE.BoxGeometry(bw * 1.48, plinthH, bw * 1.48),
          mats.hanWallBrick
        );
        plinth.position.set(tx, ty - plinthH * 0.5 + 0.4, tz);
        plinth.receiveShadow = true;
        group.add(plinth);
      }
      const wt = buildHanWatchtower(tiers, bw, mats, gl, '#261414');
      wt.position.set(tx, ty, tz);
      group.add(wt);
    }

    // Dramatic sagging iron-chain catenary spans linking peak fortress & cliff watchtowers!
    group.add(
      buildCatenarySpan(
        new THREE.Vector3(-32, 22.8, wallZ - 2),
        new THREE.Vector3(32, 22.8, wallZ - 2),
        4.6,
        mats.darkLeather
      )
    );
    group.add(
      buildCatenarySpan(
        new THREE.Vector3(-97, lPeakY + 12.2, wallZ - 6),
        new THREE.Vector3(-32, 22.5, wallZ - 2),
        5.8,
        mats.darkLeather
      )
    );
    group.add(
      buildCatenarySpan(
        new THREE.Vector3(97, rPeakY + 12.2, wallZ - 6),
        new THREE.Vector3(32, 22.5, wallZ - 2),
        5.8,
        mats.darkLeather
      )
    );
    group.add(
      buildCatenarySpan(
        new THREE.Vector3(-113, lOutY + 9.4, wallZ + 22),
        new THREE.Vector3(-98, lPeakY + 11.5, wallZ - 6),
        2.6,
        mats.darkLeather
      )
    );
    group.add(
      buildCatenarySpan(
        new THREE.Vector3(113, rOutY + 9.4, wallZ + 22),
        new THREE.Vector3(98, rPeakY + 11.5, wallZ - 6),
        2.6,
        mats.darkLeather
      )
    );

    // Gatehouse giant tattered banners
    const mainFlag = buildWarBanner('董', '#1e1616', 11.5, 7.2, 3.4, mats, 0.4, '#e0d3b0', '#7e1d19');
    mainFlag.position.set(-4.2, 18.6, wallZ + 0.6);
    group.add(mainFlag);
    const luFlag = buildWarBanner('吕', '#4d1110', 10.5, 6.2, 3.0, mats, 1.9, '#f0d285', '#1d1515');
    luFlag.position.set(5.4, 18.2, wallZ + 0.6);
    group.add(luFlag);
  } else if (battle.id === 'changban') {
    // Timber Longban Bridge + Enterable Northern Wei Bridgehead Fortification!
    const bridge = new THREE.Group();
    bridge.position.set(0, 0.2, gateZ + 9);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(15, 0.65, 18), mats.hanTimber);
    deck.position.y = 0.05;
    deck.castShadow = true;
    deck.receiveShadow = true;
    bridge.add(deck);
    solidDecks.push({ minX: -7.4, maxX: 7.4, minZ: gateZ, maxZ: gateZ + 18, topY: 0.42, rampSouth: 2.4, rampNorth: 2.4 });
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.15, 18), mats.lacquerTimber);
      rail.position.set(s * 7.2, 0.85, 0);
      bridge.add(rail);
      for (let p = -7; p <= 7; p += 3.5) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.75, 0.42), mats.lacquerTimber);
        post.position.set(s * 7.2, 1.0, p);
        bridge.add(post);
      }
    }
    group.add(bridge);
    const cbWaterTex = getWaterRippleTextures();
    const cbWaterMat = new THREE.MeshStandardMaterial({
      color: 0x3b5966,
      normalMap: cbWaterTex.normalMap,
      normalScale: new THREE.Vector2(0.46, 0.46),
      roughnessMap: cbWaterTex.roughnessMap,
      roughness: 0.24,
      metalness: 0.56,
      envMapIntensity: 1.4,
    });
    extraMats.push(cbWaterMat);
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(260, 16),
      cbWaterMat
    );
    water.rotation.x = -Math.PI * 0.5;
    water.position.set(0, -0.35, gateZ + 9);
    group.add(water);

    // Bridgehead timber palisade walls spanning wide Changban north bank (1 InstancedMesh draw call!)
    const cbLogs: Array<{ x: number; y: number; z: number; sx?: number; sy?: number; sz?: number }> = [];
    for (let x = -88; x <= 88; x += 2.35) {
      if (Math.abs(x) < 4.9) continue;
      cbLogs.push({ x, y: heightAt(x, gateZ) + 3.0, z: gateZ, sx: 0.56, sy: 6.6, sz: 0.56 });
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(11.6, 1.3, 2.0), mats.lacquerTimber);
    lintel.position.set(0, 6.6, gateZ);
    group.add(lintel);
    const cbRoof = buildHanRoof(14.8, 5.4, 2.8, mats);
    cbRoof.position.set(0, 8.8, gateZ);
    group.add(cbRoof);

    for (const s of [-1, 1]) {
      for (let z = gateZ - 2; z >= gateZ - 50; z -= 2.6) {
        cbLogs.push({ x: s * 42.5, y: 2.8, z, sx: 0.52, sy: 5.8, sz: 0.52 });
      }
      const tentW = buildCommandTent(mats, '#1f3557');
      tentW.position.set(s * 29, 0.25, gateZ - 30);
      tentW.rotation.y = s * -Math.PI * 0.5;
      group.add(tentW);
    }
    for (let x = -42; x <= 42; x += 2.5) {
      cbLogs.push({ x, y: 2.9, z: gateZ - 50, sx: 0.52, sy: 6.2, sz: 0.52 });
    }
    addInstanced(new THREE.ConeGeometry(1, 1, 6), mats.hanTimber, cbLogs);
    const caoPav = buildCommandTent(mats, '#1b2b45');
    caoPav.scale.set(1.8, 1.5, 1.6);
    caoPav.position.set(0, 0.25, gateZ - 42);
    group.add(caoPav);

    for (const [tx, tz, tiers] of [[-14, gateZ, 2], [14, gateZ, 2], [-54, gateZ, 2], [54, gateZ, 2], [-42, gateZ - 48, 2], [42, gateZ - 48, 3], [-68, 42, 2], [68, 42, 2]] as Array<[number, number, number]>) {
      const wt = buildHanWatchtower(tiers, 5.4, mats, tz < 0 ? '曹' : '刘', tz < 0 ? '#1b2b45' : '#1b4735');
      wt.position.set(tx, heightAt(tx, tz) - 0.2, tz);
      group.add(wt);
    }
  } else if (battle.id === 'tongguan') {
    // TONG-GUAN (211 AD): Cao Cao's legendary "泼水成冰" Frozen Sand Citadel + Textured Ice-Brick Ramparts!
    const iceWallMat = mats.hanWallBrick.clone();
    iceWallMat.color.set('#89acc9');
    iceWallMat.roughness = 0.42;
    iceWallMat.metalness = 0.14;
    iceWallMat.emissive.set('#223c54');
    iceWallMat.emissiveIntensity = 0.12;
    const frostTex = getFrostIceTextures();
    const frozenMoatMat = new THREE.MeshStandardMaterial({
      color: '#6ca0c4',
      map: frostTex.map,
      normalMap: frostTex.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: frostTex.roughnessMap,
      roughness: 0.22,
      metalness: 0.34,
      envMapIntensity: 1.5,
      transparent: true,
      opacity: 0.86,
    });
    const snowCapMat = new THREE.MeshStandardMaterial({
      color: '#dce7f2',
      map: frostTex.map,
      normalMap: frostTex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.86,
      metalness: 0.04,
    });

    // Wide frozen river moat in front of the ice-citadel (playable cavalry ice crossing!)
    const moat = new THREE.Mesh(new THREE.PlaneGeometry(340, 18), frozenMoatMat);
    moat.rotation.x = -Math.PI * 0.5;
    moat.position.set(0, 0.22, gateZ + 12);
    moat.receiveShadow = true;
    group.add(moat);

    // Timber causeway plank rails marking the gate ford across the frozen moat
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.9, 19.5), mats.hanTimber);
      rail.position.set(s * 6.8, 0.55, gateZ + 11);
      group.add(rail);
    }

    // Thick frosted-ice fortress curtain walls (batched instanced merlons & buttresses!)
    const tgMerlons: Array<{ x: number; y: number; z: number }> = [];
    const tgButts: Array<{ x: number; y: number; z: number }> = [];
    for (const s of [-1, 1]) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(86, 11.2, 7.6), iceWallMat);
      seg.position.set(s * 48.5, 5.4, gateZ);
      seg.castShadow = true;
      seg.receiveShadow = true;
      group.add(seg);
      // Crisp snow drift cornice topping the wall
      const cap = new THREE.Mesh(new THREE.BoxGeometry(86.4, 0.9, 8.2), snowCapMat);
      cap.position.set(s * 48.5, 11.3, gateZ);
      cap.receiveShadow = true;
      group.add(cap);
      // Crenelated ice merlons along parapet
      for (let mx = 8; mx <= 86; mx += 4.2) {
        tgMerlons.push({ x: s * mx, y: 12.2, z: gateZ + 3.2 });
      }
      // Jutting glacis ice buttresses
      for (const bx of [16, 36, 58, 80]) {
        tgButts.push({ x: s * bx, y: 5.1, z: gateZ + 4.1 });
      }
      // Inner courtyard snow-fort perimeter walls
      const sideW = new THREE.Mesh(new THREE.BoxGeometry(4.4, 8.2, 54), iceWallMat);
      sideW.position.set(s * 46, 4.0, gateZ - 27);
      group.add(sideW);
      const tent = buildCommandTent(mats, '#1f3557');
      tent.position.set(s * 28, 0.15, gateZ - 28);
      tent.rotation.y = s * -Math.PI * 0.5;
      group.add(tent);
    }
    addInstanced(new THREE.BoxGeometry(2.2, 1.85, 1.3), iceWallMat, tgMerlons);
    addInstanced(new THREE.CylinderGeometry(1.8, 3.3, 10.8, 6), iceWallMat, tgButts, true, false);
    const rearW = new THREE.Mesh(new THREE.BoxGeometry(96, 8.6, 4.8), iceWallMat);
    rearW.position.set(0, 4.2, gateZ - 54);
    group.add(rearW);
    const gateBridge = new THREE.Mesh(new THREE.BoxGeometry(12.2, 4.0, 8.4), iceWallMat);
    gateBridge.position.set(0, 8.8, gateZ);
    group.add(gateBridge);
    const gateTower = buildHanWatchtower(3, 8.8, mats, '曹', '#1b2e52');
    gateTower.position.set(0, 10.7, gateZ);
    group.add(gateTower);
    const weiPav = buildCommandTent(mats, '#1b2b45');
    weiPav.scale.set(1.85, 1.55, 1.65);
    weiPav.position.set(0, 0.15, gateZ - 42);
    group.add(weiPav);

    // Massive grounded snow-ridge watchtowers with frozen plinths
    for (const [tx, tz, tiers, bw, gl, col] of [
      [-26, gateZ, 2, 6.2, '许', '#1b2e52'],
      [26, gateZ, 2, 6.2, '曹', '#1b2e52'],
      [-64, gateZ, 3, 6.8, '曹', '#1b2e52'],
      [64, gateZ, 3, 6.8, '辽', '#1b2e52'],
      [-46, gateZ - 52, 2, 5.8, '曹', '#1b2e52'],
      [46, gateZ - 52, 2, 5.8, '曹', '#1b2e52'],
      [-74, 34, 2, 5.6, '马', '#244b66'],
      [74, 34, 2, 5.6, '马', '#244b66'],
    ] as Array<[number, number, number, number, string, string]>) {
      const gy = tz === gateZ ? 11.2 : heightAt(tx, tz);
      if (tz !== gateZ && gy > 1.2) {
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(bw + 2.4, 8, bw + 2.4), iceWallMat);
        plinth.position.set(tx, gy - 3.8, tz);
        group.add(plinth);
      }
      const wt = buildHanWatchtower(tiers, bw, mats, gl, col);
      wt.position.set(tx, gy - 0.15, tz);
      group.add(wt);
    }

    // Scattered frost boulders flanking the snowy plain (batched into 2 InstancedMesh draws!)
    const iceRocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
    const snowRocks: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const rx = side * (66 + (i * 5.7) % 36);
      const rz = -72 + i * 10.5;
      const rSize = 2.0 + (i % 4) * 1.1;
      const t = { x: rx, y: heightAt(rx, rz) + rSize * 0.42, z: rz, sx: rSize * 1.3, sy: rSize * 0.72, sz: rSize * 1.1 };
      if (i % 3 === 0) iceRocks.push(t);
      else snowRocks.push(t);
    }
    addInstanced(new THREE.DodecahedronGeometry(1, 0), iceWallMat, iceRocks);
    addInstanced(new THREE.DodecahedronGeometry(1, 0), snowCapMat, snowRocks);
    extraMats.push(iceWallMat, frozenMoatMat, snowCapMat);
  } else if (battle.id === 'xiaoyaojin') {
    // XIAOYAOJIN (215 AD): Hefei misty Feishui river crossing, Xiaoshi Bridge & Moored Eastern Wu War-Junks!
    const xyWaterTex = getWaterRippleTextures();
    const riverMat = new THREE.MeshStandardMaterial({
      color: '#226573',
      normalMap: xyWaterTex.normalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      roughnessMap: xyWaterTex.roughnessMap,
      roughness: 0.24,
      metalness: 0.42,
      envMapIntensity: 1.4,
      transparent: true,
      opacity: 0.91,
    });
    const plasterMat = mats.hanWallBrick.clone();
    plasterMat.color.set('#cfc2a8');
    plasterMat.roughness = 0.86;
    plasterMat.metalness = 0.04;
    const sailTex = getBambooSailTextures();
    const sailMat = new THREE.MeshStandardMaterial({
      color: '#f2e8d2',
      map: sailTex.map,
      normalMap: sailTex.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.86,
      side: THREE.DoubleSide,
    });
    applyBannerWind(sailMat, 2.2);
    const wuRedMat = new THREE.MeshStandardMaterial({
      color: '#8f252a',
      map: mats.lacquerTimber.map,
      normalMap: mats.lacquerTimber.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: mats.lacquerTimber.roughnessMap,
      roughness: 0.56,
      metalness: 0.10,
    });

    // Shimmering Feishui River clearly carved across the front of the Wu dockyard!
    const river = new THREE.Mesh(new THREE.PlaneGeometry(360, 24), riverMat);
    river.rotation.x = -Math.PI * 0.5;
    river.position.set(0, 0.14, gateZ + 12);
    group.add(river);

    // Historic Xiaoshi Bridge (小师桥) + 2 wide flanking pontoon assault bridges!
    for (const bx of [0, -30, 30]) {
      const bw = bx === 0 ? 13.8 : 8.6;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.65, 26), mats.hanTimber);
      deck.position.set(bx, 0.48, gateZ + 12);
      deck.receiveShadow = true;
      group.add(deck);
      solidDecks.push({
        minX: bx - bw * 0.48,
        maxX: bx + bw * 0.48,
        minZ: gateZ - 1.2,
        maxZ: gateZ + 25.2,
        topY: 0.81,
        rampSouth: 2.2,
        rampNorth: 2.2,
      });
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.15, 26), wuRedMat);
        rail.position.set(bx + s * (bw * 0.5 - 0.3), 1.12, gateZ + 12);
        group.add(rail);
      }
    }

    // Two iconic moored Eastern Wu River War-Junks (楼船) prominently framing the Xiaoshi Bridge!
    for (const [jx, rot, bannerGlyph] of [
      [-48, 0.24, '吴'],
      [48, -0.24, '甘'],
    ] as Array<[number, number, string]>) {
      const junk = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(24, 3.6, 8.2), mats.hanTimber);
      hull.position.y = 1.6;
      hull.castShadow = true;
      junk.add(hull);
      const prow = new THREE.Mesh(new THREE.ConeGeometry(4.4, 7.5, 4), wuRedMat);
      prow.rotation.z = -Math.PI * 0.5;
      prow.position.set(14.5, 2.7, 0);
      junk.add(prow);
      const stern = new THREE.Mesh(new THREE.BoxGeometry(6.5, 5.2, 7.8), wuRedMat);
      stern.position.set(-10.5, 3.4, 0);
      junk.add(stern);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(11.5, 4.2, 6.2), plasterMat);
      cabin.position.set(0, 5.2, 0);
      junk.add(cabin);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(7.6, 2.5, 4), mats.hanRoofTile);
      roof.rotation.y = Math.PI * 0.25;
      roof.scale.set(1.3, 1, 0.85);
      roof.position.set(0, 8.5, 0);
      junk.add(roof);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 22, 8), mats.hanTimber);
      mast.position.set(3.5, 12.2, 0);
      junk.add(mast);
      const sail = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 12.2), sailMat);
      sail.position.set(3.5, 15.2, 0.55);
      junk.add(sail);
      const mastFlag = buildHanWatchtower(1, 2.2, mats, bannerGlyph, '#7c1a20');
      mastFlag.position.set(-10.5, 5.8, 0);
      junk.add(mastFlag);
      junk.position.set(jx, 0.0, gateZ + 12);
      junk.rotation.y = rot;
      group.add(junk);
    }

    // Jiangdong white-plaster & vermilion-lacquer dockside stockade wall
    for (const s of [-1, 1]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(84, 7.8, 4.8), plasterMat);
      base.position.set(s * 47.5, 3.8, gateZ);
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(84.4, 1.2, 5.4), wuRedMat);
      trim.position.set(s * 47.5, 8.1, gateZ);
      group.add(trim);
      const eave = new THREE.Mesh(new THREE.BoxGeometry(84.8, 0.8, 6.8), mats.hanRoofTile);
      eave.position.set(s * 47.5, 9.0, gateZ);
      group.add(eave);
      // Inner dockyard stockade logs & Wu crimson command tents (instanced per wing!)
      const xyLogs: Array<{ x: number; y: number; z: number }> = [];
      for (let z = gateZ - 3; z >= gateZ - 50; z -= 2.8) {
        xyLogs.push({ x: s * 44, y: 2.9, z });
      }
      addInstanced(new THREE.ConeGeometry(0.5, 6.0, 6), mats.hanTimber, xyLogs);
      const tent = buildCommandTent(mats, '#7a1c21');
      tent.position.set(s * 28, 0.22, gateZ - 29);
      tent.rotation.y = s * -Math.PI * 0.5;
      group.add(tent);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.2, 5.8), wuRedMat);
    lintel.position.set(0, 7.6, gateZ);
    group.add(lintel);
    const wuGateTower = buildHanWatchtower(3, 8.2, mats, '吴', '#7a1c21');
    wuGateTower.position.set(0, 8.6, gateZ);
    group.add(wuGateTower);
    const sunPav = buildCommandTent(mats, '#8b1e24');
    sunPav.scale.set(1.85, 1.55, 1.65);
    sunPav.position.set(0, 0.22, gateZ - 42);
    group.add(sunPav);

    for (const [tx, tz, tiers, gl, col] of [
      [-18, gateZ, 2, '吴', '#7a1c21'],
      [18, gateZ, 2, '甘', '#7a1c21'],
      [-52, gateZ, 2, '吴', '#7a1c21'],
      [52, gateZ, 2, '吴', '#7a1c21'],
      [-44, gateZ - 48, 2, '吴', '#7a1c21'],
      [44, gateZ - 48, 2, '吴', '#7a1c21'],
      [-68, 40, 2, '辽', '#1c3a5e'],
      [68, 40, 2, '曹', '#1c3a5e'],
    ] as Array<[number, number, number, string, string]>) {
      const wt = buildHanWatchtower(tiers, 5.5, mats, gl, col);
      wt.position.set(tx, heightAt(tx, tz) - 0.15, tz);
      group.add(wt);
    }
    extraMats.push(riverMat, plasterMat, sailMat, wuRedMat);
  } else if (battle.id === 'fancheng') {
    // FANCHENG (219 AD): Double-bastion textured wet granite water-gate citadel + clean flanking flood basins!
    const wetStoneMat = mats.hanWallBrick.clone();
    wetStoneMat.color.set('#647482');
    wetStoneMat.roughness = 0.52;
    wetStoneMat.metalness = 0.18;
    const fcWaterTex = getWaterRippleTextures();
    const floodMat = new THREE.MeshStandardMaterial({
      color: '#294657',
      normalMap: fcWaterTex.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: fcWaterTex.roughnessMap,
      roughness: 0.22,
      metalness: 0.46,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.86,
    });

    // Clean deep-sunken flanking Han River floodwater sheets (zero ground z-interleaving on center causeway!)
    const flood = new THREE.Mesh(new THREE.PlaneGeometry(360, 210), floodMat);
    flood.rotation.x = -Math.PI * 0.5;
    flood.position.set(0, 0.04, 10);
    group.add(flood);
    // Raised stone embankment curbs lining the central dry siege causeway
    for (const s of [-1, 1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 168), wetStoneMat);
      curb.position.set(s * 20.5, 0.72, -10);
      group.add(curb);
    }

    // Towering double-bastion granite walls with recessed water-gate sluice arches (batched merlons!)
    const fcMerlons: Array<{ x: number; y: number; z: number }> = [];
    for (const s of [-1, 1]) {
      const mainWall = new THREE.Mesh(new THREE.BoxGeometry(88, 13.8, 8.6), wetStoneMat);
      mainWall.position.set(s * 49.5, 6.7, gateZ);
      mainWall.castShadow = true;
      mainWall.receiveShadow = true;
      group.add(mainWall);
      for (let mx = 8; mx <= 88; mx += 4.0) {
        fcMerlons.push({ x: s * mx, y: 14.5, z: gateZ + 3.6 });
      }
      // Jutting octagonal granite barbican bastions + dark drainage sluice arches
      for (const bx of [17, 44, 72]) {
        const bast = new THREE.Mesh(new THREE.BoxGeometry(9.6, 15.0, 12.2), wetStoneMat);
        bast.position.set(s * bx, 7.3, gateZ + 2.4);
        bast.castShadow = true;
        group.add(bast);
        const sluice = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.2, 1.4), mats.darkRock);
        sluice.position.set(s * bx, 2.0, gateZ + 8.1);
        group.add(sluice);
      }
      // Heavy granite inner citadel walls
      const sideW = new THREE.Mesh(new THREE.BoxGeometry(5.0, 10.2, 54), wetStoneMat);
      sideW.position.set(s * 46, 5.0, gateZ - 27);
      group.add(sideW);
      const tent = buildCommandTent(mats, '#1f2d40');
      tent.position.set(s * 28, 0.32, gateZ - 30);
      tent.rotation.y = s * -Math.PI * 0.5;
      group.add(tent);
    }
    const rearW = new THREE.Mesh(new THREE.BoxGeometry(97, 10.6, 5.2), wetStoneMat);
    rearW.position.set(0, 5.2, gateZ - 54);
    group.add(rearW);
    addInstanced(new THREE.BoxGeometry(2.3, 2.0, 1.5), wetStoneMat, fcMerlons);
    const gateSpan = new THREE.Mesh(new THREE.BoxGeometry(13.0, 5.6, 9.2), wetStoneMat);
    gateSpan.position.set(0, 10.9, gateZ);
    group.add(gateSpan);
    const keepTower = buildHanWatchtower(3, 9.8, mats, '曹', '#1c293d');
    keepTower.position.set(0, 13.6, gateZ);
    group.add(keepTower);
    const caoKeep = buildCommandTent(mats, '#1a2738');
    caoKeep.scale.set(1.9, 1.6, 1.7);
    caoKeep.position.set(0, 0.32, gateZ - 42);
    group.add(caoKeep);

    for (const [tx, tz, tiers, bw, gl, col] of [
      [-17, gateZ + 2, 2, 6.2, '曹', '#1c293d'],
      [17, gateZ + 2, 2, 6.2, '辽', '#1c293d'],
      [-44, gateZ + 2, 3, 7.0, '曹', '#1c293d'],
      [44, gateZ + 2, 3, 7.0, '许', '#1c293d'],
      [-72, gateZ + 2, 2, 6.2, '曹', '#1c293d'],
      [72, gateZ + 2, 2, 6.2, '曹', '#1c293d'],
      [-46, gateZ - 52, 2, 5.8, '曹', '#1c293d'],
      [46, gateZ - 52, 2, 5.8, '曹', '#1c293d'],
      [-70, 38, 2, 5.6, '关', '#184a37'],
      [70, 38, 2, 5.6, '汉', '#184a37'],
    ] as Array<[number, number, number, number, string, string]>) {
      const onWall = tz === gateZ + 2;
      const gy = onWall ? 14.8 : heightAt(tx, tz);
      if (!onWall && gy > 1.2) {
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(bw + 2.4, 8, bw + 2.4), wetStoneMat);
        plinth.position.set(tx, gy - 3.8, tz);
        group.add(plinth);
      }
      const wt = buildHanWatchtower(tiers, bw, mats, gl, col);
      wt.position.set(tx, gy - 0.15, tz);
      group.add(wt);
    }
    extraMats.push(wetStoneMat, floodMat);
  } else {
    // Guandu Night: Wide Wuchao Granary Palisade Gate + Enterable Burning Granary Courtyard (1 InstancedMesh draw!)
    const gdLogs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
    for (let x = -88; x <= 88; x += 2.3) {
      if (Math.abs(x) < 4.9) continue;
      gdLogs.push({ x, y: heightAt(x, gateZ) + 3.0, z: gateZ, sx: 0.56, sy: 6.6 + (Math.abs(x * 7) % 3) * 0.45, sz: 0.56 });
    }
    const gLintel = new THREE.Mesh(new THREE.BoxGeometry(11.8, 1.35, 2.1), mats.lacquerTimber);
    gLintel.position.set(0, 6.6, gateZ);
    group.add(gLintel);
    const gRoof = buildHanRoof(15.0, 5.8, 2.9, mats);
    gRoof.position.set(0, 8.8, gateZ);
    group.add(gRoof);

    // Wide Inner Wuchao granary walls & burning storehouses
    for (const s of [-1, 1]) {
      for (let z = gateZ - 2; z >= gateZ - 50; z -= 2.6) {
        gdLogs.push({ x: s * 42.5, y: 2.8, z, sx: 0.52, sy: 5.8, sz: 0.52 });
      }
      const barn = new THREE.Mesh(new THREE.BoxGeometry(8.6, 4.8, 16.5), mats.lacquerTimber);
      barn.position.set(s * 29, 2.4, gateZ - 27);
      barn.castShadow = true;
      group.add(barn);
      const bRoof = buildHanRoof(11.0, 19.0, 2.9, mats);
      bRoof.position.set(s * 29, 5.9, gateZ - 27);
      group.add(bRoof);
    }
    for (let x = -42; x <= 42; x += 2.5) {
      gdLogs.push({ x, y: 2.9, z: gateZ - 50, sx: 0.52, sy: 6.2, sz: 0.52 });
    }
    addInstanced(new THREE.ConeGeometry(1, 1, 6), mats.hanTimber, gdLogs);
    const mainBarn = new THREE.Mesh(new THREE.BoxGeometry(20, 5.4, 8.8), mats.lacquerTimber);
    mainBarn.position.set(0, 2.7, gateZ - 43);
    group.add(mainBarn);
    const mbRoof = buildHanRoof(24.0, 11.4, 3.6, mats);
    mbRoof.position.set(0, 6.8, gateZ - 43);
    group.add(mbRoof);

    for (const [tx, tz, tiers] of [[-14, gateZ - 1, 3], [14, gateZ - 1, 3], [-54, gateZ - 1, 2], [54, gateZ - 1, 2], [-42, gateZ - 48, 2], [42, gateZ - 48, 2]] as Array<[number, number, number]>) {
      const wt = buildHanWatchtower(tiers, 5.4, mats, '袁', '#453418');
      wt.position.set(tx, heightAt(tx, tz) - 0.2, tz);
      group.add(wt);
    }
  }

  // 5B. THREE INTERACTIVE STRONGHOLD BASES spread cleanly across the grand 460m battlefield!
  const baseDefs: Array<{ id: StrongholdBase['id']; nameZh: string; nameEn: string; x: number; z: number; radius: number; initCtrl: number }> = [
    { id: 'outer', nameZh: '中路前哨', nameEn: 'Outer Outpost', x: 0, z: -12, radius: 11.5, initCtrl: -20 },
    { id: 'gate', nameZh: '关前门楼', nameEn: 'Gatehouse Post', x: 0, z: gateZ + 18.0, radius: 11.5, initCtrl: -80 },
    {
      id: 'citadel',
      nameZh:
        battle.id === 'hulao'
          ? '内城帅旗'
          : battle.id === 'guandu'
            ? '乌巢粮仓'
            : battle.id === 'tongguan'
              ? '冰城中军'
              : battle.id === 'xiaoyaojin'
                ? '东吴水师大营'
                : battle.id === 'fancheng'
                  ? '樊城内城'
                  : '北岸中军',
      nameEn: 'Inner Citadel',
      x: 0,
      z: gateZ - 26,
      radius: 13.0,
      initCtrl: -100,
    },
  ];
  const bases: StrongholdBase[] = baseDefs.map((bd, idx) => {
    const by = heightAt(bd.x, bd.z);
    const ringMat = new THREE.MeshBasicMaterial({
      color: bd.initCtrl > 15 ? 0x45d68e : bd.initCtrl < -15 ? 0xd94836 : 0xe5c16c,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(bd.radius - 0.32, bd.radius, 48), ringMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.set(bd.x, by + 0.10, bd.z);
    group.add(ring);

    // Tall bronze flagpole base slightly offset so it never blocks central charge sightline
    const poleX = bd.id === 'citadel' ? 0 : bd.x + (idx % 2 === 0 ? -bd.radius + 1.2 : bd.radius - 1.2);
    const poleZ = bd.id === 'citadel' ? bd.z - 5.2 : bd.z;
    const py = heightAt(poleX, poleZ);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.15, 0.65, 8), mats.hanWallBrick);
    plinth.position.set(poleX, py + 0.32, poleZ);
    group.add(plinth);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 8.6, 8), mats.agedBronze);
    pole.position.set(poleX, py + 4.3, poleZ);
    group.add(pole);

    const flagGroup = new THREE.Group();
    flagGroup.position.set(poleX, py + 2.2, poleZ);
    const allyFlag = buildWarBanner(battle.allyGlyph, battle.allyColor, 0.5, 3.2, 1.65, mats, idx * 1.1, '#f4e6c2', '#c8a258');
    const foeFlag = buildWarBanner(battle.foeGlyph, battle.foeColor, 0.5, 3.2, 1.65, mats, idx * 1.1 + 2.0, '#f4d6a8', '#241212');
    allyFlag.position.y = -0.3;
    foeFlag.position.y = -0.3;
    allyFlag.visible = bd.initCtrl >= 0;
    foeFlag.visible = bd.initCtrl < 0;
    flagGroup.add(allyFlag, foeFlag);
    group.add(flagGroup);

    return {
      id: bd.id,
      nameZh: bd.nameZh,
      nameEn: bd.nameEn,
      x: bd.x,
      z: bd.z,
      radius: bd.radius,
      control: bd.initCtrl,
      owner: bd.initCtrl >= 60 ? 'ally' : bd.initCtrl <= -60 ? 'foe' : 'neutral',
      ringMat,
      flagGroup,
      allyFlag,
      foeFlag,
    };
  });

  const updateBaseVisuals = (b: StrongholdBase) => {
    const absNorm = Math.min(1, Math.abs(b.control) / 100);
    const py = heightAt(b.flagGroup.position.x, b.flagGroup.position.z);
    b.flagGroup.position.y = py + 1.8 + absNorm * 5.8;
    b.allyFlag.visible = b.control >= 0;
    b.foeFlag.visible = b.control < 0;
    if (b.owner === 'ally') b.ringMat.color.setHex(0x49e096);
    else if (b.owner === 'foe') b.ringMat.color.setHex(0xe04832);
    else b.ringMat.color.setHex(0xedc972);
    b.ringMat.opacity = 0.34 + absNorm * 0.24;
  };
  bases.forEach(updateBaseVisuals);

  // 6. Allied Grand Southern Coalition Camp (z = +88..+98 — plenty of runway for warhorse muster!)
  const drumBaseY = rawHeightAt(-22, 88) - 0.1;
  const drum = buildWarDrumPlatform(mats);
  drum.position.set(-22, drumBaseY, 88);
  drum.rotation.y = 0.25;
  group.add(drum);
  solidDecks.push({ minX: -24.7, maxX: -19.3, minZ: 85.8, maxZ: 90.2, topY: drumBaseY + 0.90, rampSouth: 1.0, rampNorth: 1.0 });

  for (const [tx, tz] of [[24, 92], [-44, 94], [48, 95]] as Array<[number, number]>) {
    const t = buildCommandTent(mats, battle.allyColor);
    t.position.set(tx, heightAt(tx, tz) - 0.2, tz);
    t.rotation.y = tx < 0 ? 0.3 : -0.3;
    group.add(t);
  }

  const allyBannerCoords: Array<[number, number, string]> = [
    [-42, 84, battle.allyGlyph],
    [-20, 86, '关'],
    [-8, 92, '刘'],
    [12, 92, '张'],
    [28, 86, '赵'],
    [48, 84, '马'],
  ];
  allyBannerCoords.forEach(([bx, bz, gl], i) => {
    const b = buildWarBanner(gl, battle.allyColor, 9.6, 4.8, 2.4, mats, i * 1.4, '#efe2be', '#b89048');
    b.position.set(bx, heightAt(bx, bz), bz);
    group.add(b);
  });

  // Forward foe banners across the wide pass approach!
  [[-46, gateZ + 26], [-20, gateZ + 18], [20, gateZ + 18], [46, gateZ + 26]].forEach(([bx, bz], i) => {
    const b = buildWarBanner(battle.foeGlyph, battle.foeColor, 9.2, 4.6, 2.3, mats, 4.1 + i * 1.7);
    b.position.set(bx, heightAt(bx, bz), bz);
    group.add(b);
  });

  // 7. Flanking Signal Beacon Towers (烽火台) + Chevaux-de-frise Barricades + Flaming Braziers!
  for (const [bx, bz, gl, col] of [
    [-82, -40, battle.foeGlyph, battle.foeColor],
    [82, -40, battle.foeGlyph, battle.foeColor],
    [-80, 42, battle.allyGlyph, battle.allyColor],
    [80, 42, battle.allyGlyph, battle.allyColor],
  ] as Array<[number, number, string, string]>) {
    const bt = buildHanWatchtower(2, 4.8, mats, gl, col);
    bt.position.set(bx, heightAt(bx, bz) - 0.3, bz);
    group.add(bt);
  }

  const barricadeSpots: Array<[number, number, number]> = [
    [-42, gateZ + 32, 0.28],
    [42, gateZ + 32, -0.28],
    [-58, -18, 0.45],
    [58, -18, -0.45],
    [-44, 62, -0.22],
    [44, 62, 0.22],
  ];
  for (const [bx, bz, rot] of barricadeSpots) {
    const bar = buildBarricade(mats);
    bar.position.set(bx, heightAt(bx, bz), bz);
    bar.rotation.y = rot;
    group.add(bar);
  }

  // Scattered ground boulders along canyon edges & tactical ridges
  const rockSpots: Array<[number, number, number, number]> = [
    [-29, 4, 2.1, 1],
    [32, -2, 2.6, 2],
    [-36, 22, 3.2, 3],
    [35, 16, 2.8, 4],
    [-24, -14, 1.7, 5],
    [28, -18, 2.0, 6],
    [-34, -30, 3.6, 7],
    [36, -31, 3.3, 8],
    [-19, 32, 1.5, 9],
    [22, 29, 1.4, 10],
  ];
  for (const [rx, rz, rad, sd] of rockSpots) {
    const r = buildCraggyRock(rad, mats.darkRock, sd * 23.1, 0.62);
    r.position.set(rx, heightAt(rx, rz) + rad * 0.22, rz);
    r.rotation.y = sd * 1.7;
    group.add(r);
  }

  // Flaming bronze war braziers (青铜篝火盆) + rising beacon smoke columns (狼烟)!
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffa638,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const smokeMat = new THREE.MeshBasicMaterial({
    color: battle.mood === 'ember_camp' ? 0x2a1f1a : 0x524f4d,
    transparent: true,
    opacity: 0.10,
    depthWrite: false,
  });

  const brazierSpots: Array<[number, number, boolean]> = [
    [-10.5, gateZ + 10, true],
    [10.5, gateZ + 10, true],
    [-38, gateZ + 28, false],
    [38, gateZ + 28, false],
    [-16, 78, true],
    [18, 78, false],
    [-48, 12, false],
    [48, 12, false],
    ...(battle.id === 'guandu' || battle.id === 'fancheng'
      ? ([[-22, -24, true], [22, -24, true], [-14, gateZ + 12, true], [14, gateZ + 12, true], [-9.5, gateZ + 24, false], [9.5, gateZ + 24, false]] as Array<[number, number, boolean]>)
      : []),
  ];
  // Shared brazier geometries & materials (eliminates redundant GPU buffers & shaders!)
  const brBowlGeo = new THREE.CylinderGeometry(0.68, 0.36, 0.62, 8);
  const brLegGeo = new THREE.CylinderGeometry(0.06, 0.05, 0.9, 5);
  const brCoalGeo = new THREE.DodecahedronGeometry(0.46, 0);
  const brFlameGeo = new THREE.SphereGeometry(0.42, 8, 6);
  const brLickGeo = new THREE.SphereGeometry(0.24, 6, 5);
  const brSmokeGeo = new THREE.DodecahedronGeometry(0.9, 0);
  const brCoalMat = new THREE.MeshBasicMaterial({ color: 0xcc380c });
  const brFlameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xff5a18,
    transparent: true,
    opacity: 0.62,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  // Soft radial warm ground bounce-light pool beneath EVERY brazier (looks lit even beyond PointLight pool!)
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = glowCanvas.height = 64;
  const gctx = glowCanvas.getContext('2d')!;
  const gg = gctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  gg.addColorStop(0, 'rgba(255, 138, 48, 0.55)');
  gg.addColorStop(0.45, 'rgba(255, 92, 24, 0.22)');
  gg.addColorStop(1, 'rgba(255, 70, 14, 0)');
  gctx.fillStyle = gg;
  gctx.fillRect(0, 0, 64, 64);
  const brGlowTex = new THREE.CanvasTexture(glowCanvas);
  const brGlowMat = new THREE.MeshBasicMaterial({
    map: brGlowTex,
    transparent: true,
    opacity: battle.mood === 'ember_camp' ? 0.82 : 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const brGlowGeo = new THREE.PlaneGeometry(battle.mood === 'ember_camp' ? 12.5 : 9.0, battle.mood === 'ember_camp' ? 12.5 : 9.0);
  brGlowGeo.rotateX(-Math.PI * 0.5);
  extraMats.push(flameMat, smokeMat, brCoalMat, brFlameCoreMat, brGlowMat);

  brazierSpots.forEach(([bx, bz], i) => {
    const y = heightAt(bx, bz);
    const bowl = new THREE.Mesh(brBowlGeo, mats.agedBronze);
    bowl.position.set(bx, y + 0.85, bz);
    bowl.castShadow = true;
    group.add(bowl);
    for (let l = 0; l < 3; l++) {
      const a = (l / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(brLegGeo, mats.ironLamellar);
      leg.position.set(bx + Math.cos(a) * 0.42, y + 0.42, bz + Math.sin(a) * 0.42);
      leg.rotation.set(Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2);
      group.add(leg);
    }
    const coal = new THREE.Mesh(brCoalGeo, brCoalMat);
    coal.scale.set(1, 0.34, 1);
    coal.position.set(bx, y + 1.12, bz);
    group.add(coal);
    const groundPool = new THREE.Mesh(brGlowGeo, brGlowMat);
    groundPool.position.set(bx, y + 0.12, bz);
    group.add(groundPool);
    const flame = new THREE.Mesh(brFlameGeo, brFlameCoreMat);
    flame.scale.set(0.88, 1.85, 0.88);
    flame.position.set(bx, y + 1.48, bz);
    for (let t = 0; t < 3; t++) {
      const a = (t / 3) * Math.PI * 2;
      const lick = new THREE.Mesh(brLickGeo, flameMat);
      lick.scale.set(0.75, 1.9, 0.75);
      lick.position.set(Math.cos(a) * 0.14, 0.06 + t * 0.04, Math.sin(a) * 0.14);
      lick.rotation.z = Math.cos(a) * 0.28;
      flame.add(lick);
    }
    group.add(flame);

    flames.push({ mesh: flame, x: bx, y: y + 2.2, z: bz, baseY: y + 1.55, phase: i * 1.9, flick: 1 });

    // Rising wolf-smoke puffs above key braziers (kept well above eye level so duels stay crystal clear)
    if (i < 4) {
      for (let p = 0; p < 5; p++) {
        const puff = new THREE.Mesh(brSmokeGeo, smokeMat);
        group.add(puff);
        smokePuffs.push({
          mesh: puff,
          origin: new THREE.Vector3(bx, y + 4.2, bz),
          speed: 1.4 + (p % 3) * 0.4,
          phase: p * 0.2 + i * 0.31,
        });
      }
    }
  });

  // Fixed-count Dynamic Proximity Brazier PointLight Pool (4 max across ALL 6 campaigns!)
  // Keeps Three.js NUM_POINT_LIGHTS identical on every map so switching to Guandu/Fancheng/Tongguan
  // NEVER triggers a 12-light PBR shader recompilation storm, while the nearest braziers to the player always cast real firelight!
  const MAX_BRAZIER_LIGHTS = 4;
  const brazierLightIntensity = battle.mood === 'ember_camp' ? 19.5 : battle.mood === 'storm_siege' ? 13.5 : 11.5;
  const brazierLightPool: THREE.PointLight[] = [];
  const brazierLightSlotIdx = new Int16Array(MAX_BRAZIER_LIGHTS);
  for (let k = 0; k < MAX_BRAZIER_LIGHTS; k++) {
    const pt = new THREE.PointLight(0xff7e2e, brazierLightIntensity, battle.mood === 'ember_camp' ? 28 : 25, 1.55);
    const f0 = flames[Math.min(k, Math.max(0, flames.length - 1))];
    if (f0) {
      pt.position.set(f0.x, f0.y, f0.z);
      brazierLightSlotIdx[k] = Math.min(k, flames.length - 1);
    } else {
      pt.intensity = 0;
      brazierLightSlotIdx[k] = -1;
    }
    group.add(pt);
    brazierLightPool.push(pt);
  }
  let brazierLightBudget = MAX_BRAZIER_LIGHTS;
  let lastLightSortT = -99;
  const sortUsed = new Uint8Array(Math.max(1, flames.length));
  const reassignNearestBrazierLights = (fx: number, fz: number) => {
    const n = flames.length;
    if (n === 0 || brazierLightBudget <= 0) return;
    sortUsed.fill(0);
    for (let k = 0; k < brazierLightBudget; k++) {
      let best = -1;
      let bestD2 = Infinity;
      for (let i = 0; i < n; i++) {
        if (sortUsed[i]) continue;
        const dx = flames[i].x - fx;
        const dz = flames[i].z - fz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) { bestD2 = d2; best = i; }
      }
      brazierLightSlotIdx[k] = best;
      if (best >= 0) {
        sortUsed[best] = 1;
        const fl = flames[best];
        brazierLightPool[k].position.set(fl.x, fl.y, fl.z);
      } else {
        brazierLightPool[k].intensity = 0;
      }
    }
  };

  // 8. AAA Sculpted Three Kingdoms Trees (Ancient Chinese Black Pines, Bare Loess Trees, Peach Blossoms!)
  // ZERO green cones, ZERO floating square stickers!
  const treeSpecs: Array<[number, number, 'chinese_pine' | 'autumn_pine' | 'bare_loess' | 'peach_blossom', number, number]> =
    battle.id === 'changban'
      ? [
          [-64, 24, 'chinese_pine', 1.45, 101],
          [-76, 48, 'chinese_pine', 1.55, 102],
          [-52, 72, 'peach_blossom', 1.25, 103],
          [64, 22, 'chinese_pine', 1.45, 104],
          [74, 46, 'autumn_pine', 1.4, 105],
          [56, 74, 'peach_blossom', 1.3, 106],
          [-66, -24, 'chinese_pine', 1.5, 107],
          [66, -26, 'chinese_pine', 1.45, 108],
          [-76, -62, 'autumn_pine', 1.6, 109],
          [76, -62, 'chinese_pine', 1.55, 110],
          [-44, -68, 'bare_loess', 1.25, 111],
          [42, 86, 'chinese_pine', 1.35, 112],
          [-38, 92, 'chinese_pine', 1.42, 113],
          [82, 4, 'autumn_pine', 1.5, 114],
          [-82, 2, 'chinese_pine', 1.55, 115],
        ]
      : [
          [-62, -68, 'bare_loess', 1.48, 201],
          [64, -66, 'bare_loess', 1.38, 202],
          [-70, -24, 'chinese_pine', 1.5, 203],
          [72, -22, 'autumn_pine', 1.45, 204],
          [-74, 24, 'chinese_pine', 1.58, 205],
          [74, 28, 'chinese_pine', 1.48, 206],
          [-64, 64, 'autumn_pine', 1.38, 207],
          [66, 66, 'chinese_pine', 1.42, 208],
          [-82, 56, 'chinese_pine', 1.62, 209],
          [82, 54, 'autumn_pine', 1.58, 210],
          [-46, 94, 'peach_blossom', 1.28, 211],
          [48, 96, 'chinese_pine', 1.45, 212],
          [-76, -46, 'bare_loess', 1.32, 213],
          [76, -46, 'chinese_pine', 1.46, 214],
        ];

  for (const [tx, tz, sp, sc, sd] of treeSpecs) {
    const tree = buildThreeKingdomsTree(sp, mats, sd, sc);
    tree.position.set(tx, heightAt(tx, tz) - 0.12, tz);
    tree.rotation.y = (sd * 1.618) % (Math.PI * 2);
    group.add(tree);
  }

  // 9. TWO-LAYER Interactive Wind-Wave & Trample-Physics Wild Grass + Pampas Reeds (ONLY 2 GPU draw calls!)
  const isChangbanMeadow = battle.id === 'changban';
  const isLushRiver = battle.id === 'changban' || battle.id === 'xiaoyaojin';
  const isSnowPass = battle.id === 'tongguan';
  const grassBundle = buildInstancedGrassField(mats, heightAt, {
    turfCount: isChangbanMeadow ? 18500 : isLushRiver ? 9600 : isSnowPass ? 5200 : 7200,
    tallGrassCount: isChangbanMeadow ? 9200 : 0,
    flowerCount: isChangbanMeadow ? 4600 : battle.id === 'xiaoyaojin' ? 1200 : 0,
    reedCount: isChangbanMeadow ? 1900 : isLushRiver ? 1650 : isSnowPass ? 900 : 1180,
    halfW: isChangbanMeadow ? 96 : 92,
    gateZ,
    minZ: isChangbanMeadow ? gateZ - 42 : gateZ + 4,
    maxZ: isChangbanMeadow ? 114 : 104,
    battleId: battle.id,
  });
  group.add(grassBundle.group);

  // ── 9B. Ultra-Light Distant Reserve Phalanx (`horizonSoldierCount` = 900..2,200 warriors in ONLY 3 GPU draw calls!) ──
  const horizonGroup = new THREE.Group();
  horizonGroup.name = 'distant-horizon-legions';
  const hCount = Math.max(0, Math.min(2600, Math.round(horizonSoldierCount)));
  const hGeos: THREE.BufferGeometry[] = [];
  const hMats: THREE.Material[] = [];
  if (hCount > 0) {
    const bodyGeo = new THREE.BoxGeometry(0.46, 1.32, 0.30);
    bodyGeo.translate(0, 0.66, 0);
    const helmGeo = new THREE.SphereGeometry(0.145, 5, 4);
    helmGeo.translate(0, 1.48, 0);
    const spearGeo = new THREE.CylinderGeometry(0.024, 0.028, 3.35, 4);
    spearGeo.translate(0.24, 1.72, 0);
    hGeos.push(bodyGeo, helmGeo, spearGeo);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: mats.ironLamellar.map,
      normalMap: mats.ironLamellar.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.76,
      metalness: 0.34,
    });
    const helmMat = new THREE.MeshStandardMaterial({
      color: 0xc2beb4,
      map: mats.forgedSteel.map,
      normalMap: mats.forgedSteel.normalMap,
      roughness: 0.42,
      metalness: 0.68,
    });
    const spearMat = new THREE.MeshStandardMaterial({
      color: 0x6e543a,
      map: mats.hanTimber.map,
      roughness: 0.85,
      metalness: 0.12,
    });
    hMats.push(bodyMat, helmMat, spearMat);

    const imHBody = new THREE.InstancedMesh(bodyGeo, bodyMat, hCount);
    const imHHelm = new THREE.InstancedMesh(helmGeo, helmMat, hCount);
    const imHSpear = new THREE.InstancedMesh(spearGeo, spearMat, hCount);
    imHBody.castShadow = imHHelm.castShadow = imHSpear.castShadow = false;
    imHBody.receiveShadow = false;

    const allyC = new THREE.Color(battle.allyColor);
    const foeC = new THREE.Color(battle.foeColor);
    const tmpC = new THREE.Color();
    const dum = new THREE.Object3D();

    // Place crisp historical phalanx blocks along:
    //  - Enemy rampart/flank hills (west/east ridges north of z = -10, + northern pass wall!)
    //  - Allied grand southern reserve camp hills (z = +108..+136) + west/east rear ridges!
    const noAllyBg = soloMode || Boolean(battle.noAllyReserves);
    const blocks: Array<{ x0: number; z0: number; cols: number; rows: number; sx: number; sz: number; side: 'ally' | 'foe'; onWall?: boolean }> = [
      // Foe battlements along the grand curtain wall (epic archers/spearmen lining Hulao Pass!)
      { x0: -52, z0: gateZ, cols: 38, rows: 2, sx: 1.9, sz: 1.8, side: 'foe', onWall: battle.id === 'hulao' || battle.id === 'tongguan' || battle.id === 'fancheng' },
      { x0: 52, z0: gateZ, cols: 38, rows: 2, sx: 1.9, sz: 1.8, side: 'foe', onWall: battle.id === 'hulao' || battle.id === 'tongguan' || battle.id === 'fancheng' },
      // Foe distant eastern & western ridge legions
      { x0: -92, z0: -58, cols: 16, rows: 14, sx: 1.85, sz: 1.95, side: 'foe' },
      { x0: 92, z0: -58, cols: 16, rows: 14, sx: 1.85, sz: 1.95, side: 'foe' },
      { x0: -94, z0: -18, cols: 14, rows: 12, sx: 1.9, sz: 2.0, side: 'foe' },
      { x0: 94, z0: -18, cols: 14, rows: 12, sx: 1.9, sz: 2.0, side: 'foe' },
      // Foe northern rear mountain reserve camp
      { x0: -56, z0: gateZ - 26, cols: 14, rows: 12, sx: 1.85, sz: 1.9, side: 'foe' },
      { x0: 56, z0: gateZ - 26, cols: 14, rows: 12, sx: 1.85, sz: 1.9, side: 'foe' },
      ...(noAllyBg
        ? [
            // Historical desperate encirclement: ZERO allied distant reserves — enemy Tiger-Leopard hordes line ALL ridges!
            { x0: 0, z0: gateZ - 58, cols: 26, rows: 14, sx: 1.85, sz: 1.9, side: 'foe' as const },
            { x0: -92, z0: 18, cols: 14, rows: 12, sx: 1.9, sz: 2.0, side: 'foe' as const },
            { x0: 92, z0: 18, cols: 14, rows: 12, sx: 1.9, sz: 2.0, side: 'foe' as const },
            { x0: -78, z0: -88, cols: 14, rows: 10, sx: 1.85, sz: 1.9, side: 'foe' as const },
            { x0: 78, z0: -88, cols: 14, rows: 10, sx: 1.85, sz: 1.9, side: 'foe' as const },
          ]
        : [
            // Allied grand southern coalition reserve army
            { x0: -48, z0: 118, cols: 22, rows: 12, sx: 1.85, sz: 1.95, side: 'ally' as const },
            { x0: 0, z0: 122, cols: 22, rows: 12, sx: 1.85, sz: 1.95, side: 'ally' as const },
            { x0: 48, z0: 118, cols: 22, rows: 12, sx: 1.85, sz: 1.95, side: 'ally' as const },
            // Allied flanking ridge reserves
            { x0: -92, z0: 66, cols: 14, rows: 12, sx: 1.9, sz: 2.0, side: 'ally' as const },
            { x0: 92, z0: 66, cols: 14, rows: 12, sx: 1.9, sz: 2.0, side: 'ally' as const },
          ]),
    ];
    let idx = 0;
    const totalSlots = blocks.reduce((a, b) => a + b.cols * b.rows, 0);
    const keepProb = Math.min(1, hCount / Math.max(1, totalSlots));
    let seed = 190;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (const blk of blocks) {
      for (let r = 0; r < blk.rows && idx < hCount; r++) {
        for (let c = 0; c < blk.cols && idx < hCount; c++) {
          if (rand() > keepProb * 1.18 && idx + (totalSlots - r * blk.cols - c) > hCount) continue;
          const px = blk.x0 + (c - (blk.cols - 1) * 0.5) * blk.sx + (rand() - 0.5) * 0.35;
          const pz = blk.z0 + (r - (blk.rows - 1) * 0.5) * blk.sz + (rand() - 0.5) * 0.35;
          const py = blk.onWall ? 11.7 : heightAt(px, pz);
          dum.position.set(px, py, pz);
          dum.rotation.set(0, blk.side === 'ally' ? Math.PI : 0, (rand() - 0.5) * 0.05);
          const sc = 0.96 + rand() * 0.16;
          dum.scale.set(sc, sc, sc);
          dum.updateMatrix();
          imHBody.setMatrixAt(idx, dum.matrix);
          imHHelm.setMatrixAt(idx, dum.matrix);
          dum.rotation.x = (rand() - 0.5) * 0.14;
          dum.updateMatrix();
          imHSpear.setMatrixAt(idx, dum.matrix);
          tmpC.copy(blk.side === 'ally' ? allyC : foeC).multiplyScalar(0.82 + rand() * 0.34);
          imHBody.setColorAt(idx, tmpC);
          idx++;
        }
      }
    }
    imHBody.count = imHHelm.count = imHSpear.count = idx;
    imHBody.instanceMatrix.needsUpdate = true;
    imHHelm.instanceMatrix.needsUpdate = true;
    imHSpear.instanceMatrix.needsUpdate = true;
    if (imHBody.instanceColor) imHBody.instanceColor.needsUpdate = true;
    horizonGroup.add(imHBody, imHHelm, imHSpear);
    group.add(horizonGroup);

    // Tall ridge war banners standing above the distant reserve blocks!
    const ridgeBanners: Array<[number, number, 'ally' | 'foe']> = noAllyBg
      ? [
          [-92, -58, 'foe'],
          [92, -58, 'foe'],
          [-94, -18, 'foe'],
          [94, -18, 'foe'],
          [-92, 18, 'foe'],
          [92, 18, 'foe'],
          [0, gateZ - 58, 'foe'],
          [-56, gateZ - 26, 'foe'],
          [56, gateZ - 26, 'foe'],
        ]
      : [
          [-92, -58, 'foe'],
          [92, -58, 'foe'],
          [-94, -18, 'foe'],
          [94, -18, 'foe'],
          [-48, 118, 'ally'],
          [0, 122, 'ally'],
          [48, 118, 'ally'],
          [-92, 66, 'ally'],
          [92, 66, 'ally'],
        ];
    for (const [fx, fz, sd] of ridgeBanners) {
      const fb = buildWarBanner(
        sd === 'ally' ? battle.allyGlyph : battle.foeGlyph,
        sd === 'ally' ? battle.allyColor : battle.foeColor,
        11.2,
        5.2,
        2.5,
        mats,
        fx * 0.17 + fz * 0.11
      );
      fb.position.set(fx, heightAt(fx, fz), fz);
      group.add(fb);
    }
  }

  // ── 9C. Historical Rout Aftermath Props (leaning wind-fluttering tattered banners, abandoned shields, overturned crates & snapped wagon wheels!) ──
  if (soloMode || battle.noAllyReserves) {
    const shieldGeo = new THREE.BoxGeometry(0.68, 0.08, 1.05);
    const crateGeo = new THREE.BoxGeometry(1.18, 0.72, 0.88);
    const wheelRimGeo = new THREE.TorusGeometry(0.62, 0.075, 6, 12);
    hGeos.push(shieldGeo, crateGeo, wheelRimGeo);

    const shieldMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(battle.allyColor).multiplyScalar(0.82),
      map: mats.hanTimber.map,
      normalMap: mats.agedBronze.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.82,
      metalness: 0.18,
    });
    extraMats.push(shieldMat);

    // Leaning abandoned standards fluttering lonely in the reed sea behind the player
    const bannerSpots: Array<[number, number, number, number]> = [
      [-11.5, 58, 0.28, -0.22],
      [13.2, 64, -0.34, 0.18],
      [-21.0, 72, 0.42, 0.25],
      [18.8, 76, -0.26, -0.30],
      [-7.4, 86, 0.36, -0.15],
      [25.5, 52, -0.45, 0.22],
    ];
    for (const [bx, bz, tiltX, tiltZ] of bannerSpots) {
      const fb = buildWarBanner(battle.allyGlyph, battle.allyColor, 4.5, 1.7, 1.05, mats, bx * 0.27 + bz * 0.13);
      fb.position.set(bx, heightAt(bx, bz) - 0.18, bz);
      fb.rotation.set(tiltX, bx * 0.43 + bz * 0.17, tiltZ);
      group.add(fb);
    }

    // Scattered abandoned wooden shields along the southern rout path
    const debrisSpots: Array<[number, number, number]> = [
      [-5.2, 54, 0.4], [6.8, 56, 1.9], [-9.6, 62, 2.7], [11.4, 60, 0.9],
      [-14.2, 68, 1.3], [4.5, 68, 2.2], [-3.8, 73, 0.6], [15.5, 70, 1.6],
      [-18.0, 62, 2.9], [9.2, 82, 0.3], [-12.8, 82, 1.7], [21.0, 66, 2.4],
    ];
    for (const [dx, dz, yaw] of debrisSpots) {
      const sh = new THREE.Mesh(shieldGeo, shieldMat);
      sh.position.set(dx, heightAt(dx, dz) + 0.05, dz);
      sh.rotation.set(Math.sin(dx) * 0.22, yaw, Math.cos(dz) * 0.18);
      sh.receiveShadow = true;
      group.add(sh);
    }

    // Overturned supply crates & broken baggage wagon wheels ("弃辎重南走" environmental storytelling!)
    const baggageSpots: Array<[number, number, number]> = [
      [-14.8, 55, 0.5], [16.4, 59, 1.8], [-19.5, 78, 2.4], [14.2, 84, 1.1],
    ];
    for (const [cx, cz, yaw] of baggageSpots) {
      const cy = heightAt(cx, cz);
      const cr = new THREE.Mesh(crateGeo, mats.hanTimber);
      cr.position.set(cx, cy + 0.28, cz);
      cr.rotation.set(0.32, yaw, -0.26);
      cr.castShadow = true;
      cr.receiveShadow = true;
      group.add(cr);

      const wh = new THREE.Mesh(wheelRimGeo, mats.hanTimber);
      wh.position.set(cx + 1.15, cy + 0.14, cz + 0.72);
      wh.rotation.set(Math.PI * 0.46, yaw * 0.5, 0.18);
      wh.receiveShadow = true;
      group.add(wh);
    }
  }

  // 10. Drifting Atmospheric Weather Particles (1 draw call: Embers / Snowflakes / Monsoon Rain / Dawn Mist!)
  const isSnow = battle.mood === 'snow_pass';
  const isRain = battle.mood === 'storm_siege';
  const emberCount = isRain ? 440 : isSnow ? 360 : battle.id === 'guandu' ? 320 : 180;
  let activeEmberCount = emberCount;
  const ePos = new Float32Array(emberCount * 3);
  const ePhase = new Float32Array(emberCount);
  for (let i = 0; i < emberCount; i++) {
    ePos[i * 3] = (Math.sin(i * 19.3) * 0.5) * 116;
    ePos[i * 3 + 1] = 0.4 + ((i * 7.13) % 20);
    ePos[i * 3 + 2] = (Math.cos(i * 11.7) * 0.5) * 116;
    ePhase[i] = i * 0.73;
  }
  const eGeo = new THREE.BufferGeometry();
  eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  const eMat = new THREE.PointsMaterial({
    color: isSnow ? 0xf4f9ff : isRain ? 0xc2d8eb : battle.mood === 'misty_dawn' || battle.mood === 'river_dawn' ? 0xf5ebd2 : 0xff9b42,
    size: isSnow ? 0.36 : isRain ? 0.24 : battle.id === 'guandu' ? 0.28 : 0.20,
    map: getSoftParticleSpriteTexture(),
    alphaTest: 0.02,
    transparent: true,
    opacity: isSnow ? 0.88 : isRain ? 0.64 : battle.mood === 'misty_dawn' || battle.mood === 'river_dawn' ? 0.48 : 0.78,
    blending: isSnow || isRain ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: false,
  });
  const embers = new THREE.Points(eGeo, eMat);
  group.add(embers);

  // Blood splat pool decals (true rich crimson in sRGB, never muddy brown!)
  const splatTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 29);
    g.addColorStop(0, 'rgba(138,6,14,0.90)');
    g.addColorStop(0.58, 'rgba(104,4,10,0.68)');
    g.addColorStop(1, 'rgba(72,2,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  })();
  const splatMat = new THREE.MeshBasicMaterial({
    map: splatTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const splatGeo = new THREE.PlaneGeometry(1, 1);
  splatGeo.rotateX(-Math.PI * 0.5);
  // Single ring-buffered InstancedMesh replaces up to 140 individual THREE.Mesh draw calls mid-battle!
  const MAX_BLOOD_SPLATS = 140;
  const splatInst = new THREE.InstancedMesh(splatGeo, splatMat, MAX_BLOOD_SPLATS);
  splatInst.name = 'battle-blood-instanced';
  splatInst.count = 0;
  splatInst.frustumCulled = false;
  splatInst.castShadow = false;
  splatInst.receiveShadow = false;
  splatInst.userData.skipAO = true;
  splatInst.userData.noBatch = true;
  bloodGroup.add(splatInst);
  const splatDummy = new THREE.Object3D();
  let splatCursor = 0;
  let splatCount = 0;

  // ═══ Elevated Stone Command Dais inside wide Inner Courtyard (v7.0 SOLID walkable 3-step stone stairs + dais!) ═══
  const daisZ = gateZ - 36.5;
  const daisH = 1.65;
  const daisGroundY = rawHeightAt(0, daisZ);
  const daisBase = new THREE.Mesh(
    new THREE.BoxGeometry(10.5, daisH, 5.8),
    mats.hanWallBrick
  );
  daisBase.position.set(0, daisGroundY + daisH * 0.5, daisZ);
  daisBase.receiveShadow = true;
  daisBase.castShadow = true;
  group.add(daisBase);
  const daisTrim = new THREE.Mesh(
    new THREE.BoxGeometry(10.9, 0.22, 6.2),
    mats.agedBronze
  );
  daisTrim.position.set(0, daisGroundY + daisH, daisZ);
  group.add(daisTrim);
  for (let st = 0; st < 3; st++) {
    const stepTop = daisGroundY + (2 - st) * 0.48 + 0.445;
    const sz = daisZ + 3.15 + st * 0.68;
    const step = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.45, 0.74), mats.stonePaving);
    step.position.set(0, stepTop - 0.225, sz);
    step.castShadow = true;
    step.receiveShadow = true;
    group.add(step);
    solidDecks.push({
      minX: -2.45,
      maxX: 2.45,
      minZ: sz - 0.38,
      maxZ: sz + 0.40,
      topY: stepTop,
    });
  }
  solidDecks.push({
    minX: -5.35,
    maxX: 5.35,
    minZ: daisZ - 2.95,
    maxZ: daisZ + 2.98,
    topY: daisGroundY + daisH + 0.11,
  });
  const daisPos = { x: 0, y: daisGroundY + daisH + 0.11, z: daisZ };

  // ═══ Handcrafted 3D Han Iron-Shod Siege Battering Ram (攻城冲车 — rolls up in Act 2!) ═══
  const ramGroup = new THREE.Group();
  ramGroup.name = 'han-battering-ram';
  ramGroup.visible = false;
  let ramActive = false;
  let ramZ = Math.min(-10, gateZ + 30);
  let ramCycle = 0;
  const ramWheels: THREE.Mesh[] = [];
  const wheelGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.22, 12);
  wheelGeo.rotateZ(Math.PI * 0.5);
  for (const wx of [-1.42, 1.42]) {
    for (const wz of [-1.35, 1.35]) {
      const w = new THREE.Mesh(wheelGeo, mats.lacquerTimber);
      w.position.set(wx, 0.68, wz);
      w.castShadow = true;
      ramGroup.add(w);
      ramWheels.push(w);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.28, 8), mats.agedBronze);
      hub.rotation.z = Math.PI * 0.5;
      w.add(hub);
    }
  }
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.34, 4.1), mats.hanTimber);
  chassis.position.set(0, 0.85, 0);
  chassis.castShadow = true;
  ramGroup.add(chassis);
  for (const px of [-1.18, 1.18]) {
    for (const pz of [-1.55, 1.55]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.35, 0.22), mats.lacquerTimber);
      post.position.set(px, 2.02, pz);
      post.castShadow = true;
      ramGroup.add(post);
    }
  }
  for (const side of [-1, 1]) {
    const roofSlope = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.16, 4.45), mats.lacquerTimber);
    roofSlope.position.set(side * 0.72, 3.42, 0);
    roofSlope.rotation.z = -side * 0.52;
    roofSlope.castShadow = true;
    ramGroup.add(roofSlope);
  }
  const ramLogGroup = new THREE.Group();
  ramLogGroup.position.set(0, 1.72, 0);
  const ramLog = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 5.2, 10), mats.hanTimber);
  ramLog.rotation.x = Math.PI * 0.5;
  ramLog.castShadow = true;
  ramLogGroup.add(ramLog);
  const ramHead = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.92, 8), mats.agedBronze);
  ramHead.rotation.x = Math.PI * 0.5;
  ramHead.position.z = -2.65;
  ramLogGroup.add(ramHead);
  const ramBand = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.045, 6, 12), mats.brightGold);
  ramBand.position.z = -2.25;
  ramLogGroup.add(ramBand);
  ramGroup.add(ramLogGroup);
  const ramPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 2.2, 6), mats.hanTimber);
  ramPole.position.set(0, 4.5, 1.2);
  ramGroup.add(ramPole);
  const ramFlagTex = mats.crimsonSilk.normalMap
    ? createBannerTexture(battle.allyGlyph || '汉', battle.allyColor || '#235e43', '#e2c074')
    : null;
  const ramFlagMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: ramFlagTex,
    roughness: 0.74,
    side: THREE.DoubleSide,
  });
  applyBannerWind(ramFlagMat, 0.7);
  extraMats.push(ramFlagMat);
  const ramFlag = new THREE.Mesh(
    new THREE.PlaneGeometry(1.3, 0.8, 4, 2),
    ramFlagMat
  );
  ramFlag.position.set(0.65, 5.1, 1.2);
  ramGroup.add(ramFlag);
  group.add(ramGroup);

  // Lossless static battlefield batching: merges walls, towers, tents, braziers, bridges, palisades & props
  // sharing the exact same material & shadow flags into unified meshes (cuts hundreds of draw calls -> ~30!)
  const bfStopGroups = new Set<THREE.Object3D>([
    leftGatePivot,
    rightGatePivot,
    ramGroup,
    bloodGroup,
    grassBundle.group,
    ...bases.map((b) => b.flagGroup),
  ]);
  const bfSkipMeshes = new Set<THREE.Object3D>([
    sky.mesh,
    gateBar,
    embers,
    ...flames.map((f) => f.mesh),
    ...smokePuffs.map((s) => s.mesh),
    ...ramWheels,
    ramLogGroup,
  ]);
  const bfSkipMats = new Set<THREE.Material>(bases.map((b) => b.ringMat));
  mergeRigidPivotByMaterial(group, {
    stopGroups: bfStopGroups,
    skipMeshes: bfSkipMeshes,
    skipMats: bfSkipMats,
  });
  // v9.0 Freeze static world matrices on merged architecture/terrain chunks (skips thousands of matrix multiplies/frame)
  group.updateMatrixWorld(true);
  for (const ch of group.children) {
    if ((ch as THREE.Mesh).isMesh && !bfSkipMeshes.has(ch) && !bfStopGroups.has(ch)) {
      ch.matrixAutoUpdate = false;
    }
  }

  // ── v9.9 Living Atmosphere Layer A: Soaring Distant War-Birds / Geese (长空掠鸦, 1 InstancedMesh = +1 draw call!) ──
  const BIRD_COUNT = 14;
  const birdGeo = new THREE.BufferGeometry();
  // Crisp minimalist twin-wing gull/crow V-silhouette (6 tris total, looks sharp against dusk/dawn clouds!)
  birdGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        // Left wing (inner + outer tip)
        0, 0, -0.35, -0.95, 0.24, 0.08, 0, 0, 0.42,
        -0.95, 0.24, 0.08, -1.85, 0.06, 0.36, -0.25, 0.06, 0.32,
        // Right wing (inner + outer tip)
        0, 0, -0.35, 0, 0, 0.42, 0.95, 0.24, 0.08,
        0.95, 0.24, 0.08, 0.25, 0.06, 0.32, 1.85, 0.06, 0.36,
        // Slender tail wedge
        0, 0, 0.30, -0.24, 0.02, 0.85, 0.24, 0.02, 0.85,
      ],
      3
    )
  );
  birdGeo.computeVertexNormals();
  const birdColorHex =
    battle.mood === 'snow_pass' ? 0x1e2833 : battle.mood === 'ember_camp' || battle.mood === 'storm_siege' ? 0x0b0e14 : 0x1a1412;
  const birdMat = new THREE.MeshBasicMaterial({
    color: birdColorHex,
    side: THREE.DoubleSide,
    fog: true,
    transparent: true,
    opacity: 0.84,
  });
  extraMats.push(birdMat);
  const birdInst = new THREE.InstancedMesh(birdGeo, birdMat, BIRD_COUNT);
  birdInst.name = 'tk_sky_birds';
  birdInst.frustumCulled = false;
  birdInst.castShadow = false;
  birdInst.receiveShadow = false;
  birdInst.userData.skipAO = true;
  const birdSpecs = Array.from({ length: BIRD_COUNT }, (_, i) => ({
    cx: (i % 2 === 0 ? -1 : 1) * (18 + (i * 11) % 58),
    cz: gateZ + 8 + ((i * 29) % 110) - 32,
    rx: 28 + (i % 5) * 14,
    rz: 20 + ((i + 2) % 4) * 12,
    y: 29 + (i % 6) * 5.2,
    spd: (0.11 + (i % 4) * 0.032) * (i % 3 === 0 ? -1 : 1),
    phase: i * 1.37,
    flapRate: 4.8 + (i % 5) * 0.65,
    scale: 0.72 + (i % 4) * 0.18,
  }));
  const birdDummy = new THREE.Object3D();
  // Populate initial frame-0 transforms so birds never stack at origin before first update()
  for (let i = 0; i < BIRD_COUNT; i++) {
    const bs = birdSpecs[i];
    birdDummy.position.set(bs.cx + Math.cos(bs.phase) * bs.rx, bs.y, bs.cz + Math.sin(bs.phase) * bs.rz);
    birdDummy.scale.setScalar(bs.scale);
    birdDummy.updateMatrix();
    birdInst.setMatrixAt(i, birdDummy.matrix);
  }
  birdInst.instanceMatrix.needsUpdate = true;
  group.add(birdInst);

  // NOTE: Removed eye-level horizontal mist cards (tk_ground_mist) — stacking flat transparent discs
  // near gateZ+12..32 overlapped vanguard duel areas (e.g. Xu Chu at gateZ+22), washed out contrast
  // into grey haze up close, and polluted GTAOPass depth buffers. Atmospheric depth is handled cleanly
  // by FogExp2 + the sky shader horizon mistBand with zero close-range haze clutter and -1 draw call.

  const hasAnimatedWater = battle.id === 'changban' || battle.id === 'xiaoyaojin' || battle.id === 'fancheng';
  const sharedWaterTex = hasAnimatedWater ? getWaterRippleTextures() : null;
  let skyFlashVal = 0;

  let cinematicClean = false;
  let ramWasVisible = false;

  const bfObj: TKBattlefield = {
    group,
    bloodGroup,
    sunLight,
    hemiLight,
    fillLight,
    gateZ,
    mapHalfW,
    southLimit,
    horizonSoldiers: hCount,
    gateNameZh,
    gateNameEn,
    get gateHp() {
      return gateHp;
    },
    set gateHp(v: number) {
      gateHp = v;
    },
    gateMaxHp,
    get gateOpen() {
      return gateOpen;
    },
    set gateOpen(v: boolean) {
      gateOpen = v;
    },
    gateDoorWidth,
    bases,
    damageGate(amount: number) {
      if (gateOpen || amount <= 0) return { breached: false, hit: false };
      gateHp = Math.max(0, gateHp - amount);
      gateShake = 0.24;
      if (gateHp <= 0) {
        gateOpen = true;
        gateBar.visible = false;
        return { breached: true, hit: true };
      }
      return { breached: false, hit: true };
    },
    openGateNow() {
      gateHp = 0;
      gateOpen = true;
      gateBar.visible = false;
    },
    clampEntityPos(pos: { x: number; z: number }, margin = 0.8) {
      // Allow players & generals to climb the 3 solid stone steps straight up onto the elevated commander dais!
      const onDaisLane = Math.abs(pos.x) <= 5.05 && pos.z <= daisZ + 5.1;
      const onStairsCorridor = Math.abs(pos.x) <= 2.35;
      const northLimit = onDaisLane ? daisZ - 2.45 : gateZ - 31.8;
      // Block walking sideways straight through the vertical 1.65m brick front face outside the 3 stairs
      if (pos.z < daisZ + 3.1 + margin && !onStairsCorridor && Math.abs(pos.x) <= 5.35 + margin && Math.abs(pos.x) > 2.35) {
        // Allow roaming atop the dais if already past the stair top (`pos.z < daisZ + 2.85`)
        if (pos.z > daisZ + 2.75) {
          pos.z = daisZ + 3.1 + margin;
        }
      }
      pos.z = THREE.MathUtils.clamp(pos.z, northLimit, southLimit);
      const wallFront = gateZ + 3.6 + margin;
      const wallBack = gateZ - 3.6 - margin;
      const halfArch = 4.05 - margin * 0.35;
      const inArchCorridor = Math.abs(pos.x) < halfArch;
      const doorFront = gateZ + 0.45 + margin;
      const doorBack = gateZ - 1.35 - margin;

      if (pos.z < wallFront && pos.z > wallBack) {
        if (inArchCorridor) {
          if (!gateOpen) {
            if (pos.z >= gateZ - 0.45 && pos.z < doorFront) {
              pos.z = doorFront;
            } else if (pos.z < gateZ - 0.45 && pos.z > doorBack) {
              pos.z = doorBack;
            }
          }
        } else {
          const nearSideArch = Math.abs(pos.x) < halfArch + 0.9 && pos.z < wallFront - 0.6 && pos.z > wallBack + 0.6;
          if (nearSideArch) {
            pos.x = Math.sign(pos.x) * halfArch;
          } else {
            pos.z = pos.z >= gateZ ? wallFront : wallBack;
          }
        }
      } else if (pos.z <= wallBack) {
        // Wide walled Inner Castle Courtyard (80m wide for mounted Lu Bu on Red Hare!)
        pos.x = THREE.MathUtils.clamp(pos.x, -40.0 + margin, 40.0 - margin);
      } else {
        // Grand 172m-wide outer battlefield canyon plains!
        pos.x = THREE.MathUtils.clamp(pos.x, -mapHalfW + margin, mapHalfW - margin);
      }
    },
    updateSunTarget(px: number, pz: number, fwdX = 0, fwdZ = 0): boolean {
      // Forward-biased texel-snapped shadow frustum so shadows stay crisp both at your boots AND far downrange!
      const snap = 1.5;
      const biasDist = 18.0;
      const tx = px + fwdX * biasDist;
      const tz = pz + fwdZ * biasDist;
      const sx = Math.round(tx / snap) * snap;
      const sz = Math.round(tz / snap) * snap;
      const moved = sunLight.target.position.x !== sx || sunLight.target.position.z !== sz;
      if (moved) {
        sunLight.target.position.set(sx, 0, sz);
        sunLight.target.updateMatrixWorld();
        sunLight.position.set(sx + sunOffset.x, sunOffset.y, sz + sunOffset.z);
      }
      return moved;
    },
    get ramActive() {
      return ramActive;
    },
    setCinematicClean(clean: boolean) {
      if (clean === cinematicClean) return;
      cinematicClean = clean;
      if (clean) {
        ramWasVisible = ramGroup.visible;
        ramGroup.visible = false;
      } else {
        ramGroup.visible = ramWasVisible || ramActive;
      }
      for (const b of bases) {
        b.ringMat.visible = !clean;
      }
    },
    daisPos,
    activateRam() {
      if (ramActive || gateOpen) return;
      ramActive = true;
      ramZ = gateZ + 44;
      ramCycle = 0;
      if (cinematicClean) {
        ramWasVisible = true;
      } else {
        ramGroup.visible = true;
      }
      ramGroup.position.set(0, heightAt(0, ramZ), ramZ);
    },
    stepRam(dt: number, escortBoost: number) {
      if (!ramActive || gateOpen) {
        if (gateOpen && ramGroup.visible) {
          // Park ram cleanly to rest once doors fly open
          ramLogGroup.position.z = THREE.MathUtils.lerp(ramLogGroup.position.z, 0, Math.min(1, dt * 4));
        }
        return { active: ramActive, arrived: false, struck: false, z: ramZ };
      }
      const stopZ = gateZ + 3.45;
      if (ramZ > stopZ) {
        const rollSpeed = (2.15 + escortBoost * 1.45) * dt;
        ramZ = Math.max(stopZ, ramZ - rollSpeed);
        ramGroup.position.set(0, heightAt(0, ramZ), ramZ);
        for (const w of ramWheels) w.rotation.x -= rollSpeed / 0.68;
        ramLogGroup.position.z = Math.sin(ramZ * 2.5) * 0.12;
        return { active: true, arrived: false, struck: false, z: ramZ };
      }
      // Arrived right before the twin gate doors — swing heavy bronze-capped ram log & THUNDER into the gate!
      const prev = ramCycle;
      ramCycle += dt * (0.34 + escortBoost * 0.16);
      const u = ramCycle % 1;
      // Draw back smoothly (0..0.72), slam forward violently (0.72..0.88), recoil (0.88..1.0)
      if (u < 0.72) {
        ramLogGroup.position.z = (u / 0.72) * 1.15;
      } else if (u < 0.88) {
        const s = (u - 0.72) / 0.16;
        ramLogGroup.position.z = THREE.MathUtils.lerp(1.15, -0.78, s * s);
      } else {
        const r = (u - 0.88) / 0.12;
        ramLogGroup.position.z = THREE.MathUtils.lerp(-0.78, 0, r);
      }
      const struck = (prev % 1) < 0.86 && u >= 0.86;
      return { active: true, arrived: true, struck, z: ramZ };
    },
    updateBaseVisuals,
    heightAt,
    testBladeWallHit(tip: { x: number; y: number; z: number }): boolean {
      // Main fortress curtain wall & archway piers (excluding open central archway corridor!)
      if (tip.z <= gateZ + 3.9 && tip.z >= gateZ - 3.9 && tip.y <= 11.5) {
        if (Math.abs(tip.x) >= 3.95) return true;
        if (!gateOpen && tip.z <= gateZ + 0.75 && tip.z >= gateZ - 1.45) return true;
      }
      // Inner courtyard stone flank walls
      if (tip.z < gateZ - 3.5 && Math.abs(tip.x) >= 39.2 && tip.y <= 9.0) return true;
      // Vertical brick front face of the inner commander dais (outside the 3 front steps)
      if (
        tip.z <= daisZ + 3.05 &&
        tip.z >= daisZ - 2.95 &&
        Math.abs(tip.x) <= 5.35 &&
        Math.abs(tip.x) >= 2.4 &&
        tip.y <= daisGroundY + daisH
      ) {
        return true;
      }
      return false;
    },
    addBloodSplat(x: number, z: number, scale: number) {
      const slot = splatCursor;
      splatCursor = (splatCursor + 1) % MAX_BLOOD_SPLATS;
      if (splatCount < MAX_BLOOD_SPLATS) splatCount++;
      splatDummy.position.set(x, heightAt(x, z) + 0.04, z);
      splatDummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      const s = 0.55 + scale * 1.1;
      splatDummy.scale.set(s, 1, s * (0.78 + Math.random() * 0.4));
      splatDummy.updateMatrix();
      splatInst.setMatrixAt(slot, splatDummy.matrix);
      splatInst.count = splatCount;
      splatInst.instanceMatrix.addUpdateRange(slot * 16, 16);
      splatInst.instanceMatrix.needsUpdate = true;
    },
    setFoliageDensity(ratio: number) {
      grassBundle.setDensity(ratio);
    },
    setWeatherDensity(ratio: number) {
      const r = THREE.MathUtils.clamp(ratio, 0, 1);
      activeEmberCount = Math.round(emberCount * r);
      embers.visible = activeEmberCount > 0;
      eGeo.setDrawRange(0, activeEmberCount);
      // Trim secondary additive flame licks & excess rising smoke puffs on low/mobile tiers (huge DC & fill-rate win!)
      const showAllLicks = r >= 0.55;
      const showOneLick = r >= 0.3;
      for (const f of flames) {
        for (let ci = 0; ci < f.mesh.children.length; ci++) {
          f.mesh.children[ci].visible = showAllLicks || (showOneLick && ci === 0);
        }
      }
      for (let si = 0; si < smokePuffs.length; si++) {
        smokePuffs[si].mesh.visible = r >= 0.55 ? true : si % 3 === 0;
      }
    },
    setShadowConfig(enabled: boolean, mapSize: number, tightFrustum = false) {
      sunLight.castShadow = enabled;
      const sz = Math.max(512, Math.min(2048, mapSize));
      // Tighter ortho frustum on 1024/static_hero (+93% shadow texel density per m² with ZERO extra GPU cost!)
      const halfSpan = tightFrustum || sz <= 1024 ? 46 : 64;
      if (sunLight.shadow.camera.right !== halfSpan) {
        sunLight.shadow.camera.left = -halfSpan;
        sunLight.shadow.camera.right = halfSpan;
        sunLight.shadow.camera.top = halfSpan;
        sunLight.shadow.camera.bottom = -halfSpan;
        sunLight.shadow.camera.updateProjectionMatrix();
        sunLight.shadow.needsUpdate = true;
      }
      if (sunLight.shadow.mapSize.x !== sz || sunLight.shadow.mapSize.y !== sz) {
        sunLight.shadow.mapSize.set(sz, sz);
        if (sunLight.shadow.map) {
          sunLight.shadow.map.dispose();
          sunLight.shadow.map = null;
        }
        sunLight.shadow.needsUpdate = true;
      }
    },
    setBrazierLightBudget(count: number) {
      brazierLightBudget = THREE.MathUtils.clamp(Math.round(count), 0, MAX_BRAZIER_LIGHTS);
      for (let k = 0; k < MAX_BRAZIER_LIGHTS; k++) {
        const on = k < brazierLightBudget;
        brazierLightPool[k].visible = on;
        if (!on) brazierLightPool[k].intensity = 0;
      }
      lastLightSortT = -99;
    },
    setSkyFlash(amount: number) {
      skyFlashVal = Math.max(skyFlashVal, Math.max(0, Math.min(1.2, amount)));
      if (sky.uniforms.uFlash) sky.uniforms.uFlash.value = skyFlashVal;
    },
    update(t: number, dt: number, focusX = 0, focusZ = 24) {
      WIND_UNIFORM.uTime.value = t;
      // Smoothly decay dynamic cloud-sheet lightning flash
      if (skyFlashVal > 0.001) {
        skyFlashVal = Math.max(0, skyFlashVal - dt * 2.8);
        if (sky.uniforms.uFlash) sky.uniforms.uFlash.value = skyFlashVal;
      }
      // Smooth animated river / floodwater ripple flow (zero extra draw calls!)
      if (sharedWaterTex) {
        sharedWaterTex.normalMap.offset.set((t * 0.032) % 1, (t * 0.014) % 1);
        sharedWaterTex.roughnessMap.offset.set((t * 0.024) % 1, (-t * 0.011) % 1);
      }
      // Update 14 soaring distant battlefield war-birds (gentle banking & wing flap)
      for (let i = 0; i < BIRD_COUNT; i++) {
        const bs = birdSpecs[i];
        const ang = t * bs.spd + bs.phase;
        const bx = bs.cx + Math.cos(ang) * bs.rx;
        const bz = bs.cz + Math.sin(ang) * bs.rz;
        const vx = -Math.sin(ang) * bs.rx * bs.spd;
        const vz = Math.cos(ang) * bs.rz * bs.spd;
        const glideCycle = Math.sin(t * 0.55 + bs.phase);
        const flap = glideCycle > -0.25 ? Math.sin(t * bs.flapRate + bs.phase * 2.3) : 0.15;
        birdDummy.position.set(bx, bs.y + Math.sin(t * 0.7 + bs.phase) * 1.4, bz);
        birdDummy.rotation.set(flap * 0.08, Math.atan2(-vx, -vz), bs.spd > 0 ? 0.24 : -0.24);
        birdDummy.scale.set(bs.scale, bs.scale * (0.45 + 0.95 * Math.abs(flap) * (flap >= 0 ? 1 : -0.55)), bs.scale);
        birdDummy.updateMatrix();
        birdInst.setMatrixAt(i, birdDummy.matrix);
      }
      birdInst.instanceMatrix.needsUpdate = true;
      // Smooth inward swing animation when city gate is breached + hit shudder when struck!
      if (gateOpen && gateSwingAngle < 1.88) {
        gateSwingAngle = Math.min(1.88, gateSwingAngle + dt * 2.65);
      }
      const jitter = gateShake > 0 ? Math.sin(t * 72) * gateShake * 0.08 : 0;
      if (gateShake > 0) gateShake = Math.max(0, gateShake - dt);
      leftGatePivot.rotation.y = gateSwingAngle + jitter;
      rightGatePivot.rotation.y = -gateSwingAngle - jitter;

      for (const f of flames) {
        const flick = 0.85 + Math.sin(t * 14.5 + f.phase) * 0.16 + Math.cos(t * 23.1 + f.phase) * 0.08;
        f.flick = flick;
        f.mesh.scale.set(0.9 + flick * 0.15, flick * 1.15, 0.9 + flick * 0.15);
        f.mesh.position.y = f.baseY + (flick - 1) * 0.28;
      }
      if (brazierLightBudget > 0) {
        if (t - lastLightSortT > 0.18 || lastLightSortT < 0) {
          lastLightSortT = t;
          reassignNearestBrazierLights(focusX, focusZ);
        }
        for (let k = 0; k < brazierLightBudget; k++) {
          const fi = brazierLightSlotIdx[k];
          brazierLightPool[k].intensity = fi >= 0 ? brazierLightIntensity * flames[fi].flick : 0;
        }
      }
      for (const sp of smokePuffs) {
        const cycle = (t * 0.11 * sp.speed + sp.phase) % 1;
        sp.mesh.position.set(
          sp.origin.x + cycle * 4.2 + Math.sin(t * 0.9 + sp.phase * 9) * 0.5,
          sp.origin.y + cycle * 15.0,
          sp.origin.z + cycle * 1.1
        );
        const s = 0.55 + cycle * 1.85;
        sp.mesh.scale.set(s, s * 0.82, s);
      }
      if (activeEmberCount > 0) {
        const attr = embers.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < activeEmberCount; i++) {
          let x = attr.getX(i);
          let y = attr.getY(i);
          if (isRain) {
            y -= dt * (15.5 + (i % 5) * 2.2);
            x += dt * 4.2;
            if (y < 0.2) y = 20.5;
            if (x > 58) x = -58;
          } else if (isSnow) {
            y -= dt * (1.85 + (i % 4) * 0.42);
            x += Math.sin(t * 1.15 + ePhase[i]) * dt * 2.1 + dt * 1.25;
            if (y < 0.2) y = 20.5;
            if (x > 58) x = -58;
          } else {
            y += dt * (0.85 + (i % 4) * 0.28);
            x += Math.sin(t * 0.9 + ePhase[i]) * dt * 1.2 + dt * 0.9;
            if (y > 18) y = 0.5;
            if (x > 58) x = -58;
          }
          attr.setX(i, x);
          attr.setY(i, y);
        }
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, activeEmberCount * 3);
        attr.needsUpdate = true;
      }
    },
    dispose() {
      scene.remove(group);
      grassBundle.dispose();
      // Free every owned BufferGeometry in the battlefield group so campaign switches never leak VRAM
      const seenGeos = new Set<THREE.BufferGeometry>();
      group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry && !seenGeos.has(m.geometry)) {
          seenGeos.add(m.geometry);
          m.geometry.dispose();
        }
      });
      if (sunLight.shadow.map) {
        sunLight.shadow.map.dispose();
        sunLight.shadow.map = null;
      }
      brGlowTex.dispose();
      ramFlagTex?.dispose();
      eMat.dispose();
      splatInst.dispose();
      splatTex.dispose();
      splatMat.dispose();
      splatGeo.dispose();
      for (const g of hGeos) g.dispose();
      for (const m of hMats) m.dispose();
      for (const m of extraMats) m.dispose();
    },
  };
  return bfObj;
}
