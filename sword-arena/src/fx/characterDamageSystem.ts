import * as THREE from 'three';

/**
 * V9.0 Persistent Character Battle Stains & Under-Armor Lining PBR Textures
 *
 * Design principles:
 *   1. Spotless at battle start (zero extra Canvas memory for uninjured heroes — lazy clone on first hit!).
 *   2. Driven strictly by real combat hit events, progressive across 4 stages (clean -> light -> mid -> heavy).
 *   3. Facial stains are strictly localized, sparse & restrained (<6% face area), with hard exclusion zones
 *      preserving eyes, eyebrows, eyepatches, nostrils/nose tip, and mouth center so identity ALWAYS stays sharp.
 *   4. Body/armor/cloth/leather stains use an object-space `onBeforeCompile` shader with up to 8 real local
 *      impact spots (`uHdSpots[8]`) and per-hero unique seed (`uHdSeed`):
 *        - 0 extra draw calls (batched inside `mergeRigidPivotByMaterial` meshes)
 *        - Early-out when uninjured (`uHdSpotCount < 0.5 && uHdAmbient < 0.005`)
 *        - Material-differentiated response:
 *            * Metal armor / bronze: crisp edges, lamellar seam pooling, glossy wet oxblood sheen
 *            * Woven cloth / tunic / cape: soft capillary fiber soak halo, matte dark maroon-brown
 *            * Padded leather / lining: semi-matte umber-crimson + subtle scuffed rim
 *   5. Global cached procedural PBR sets for exposed under-armor Han linen tunic (交领中衣)
 *      and diamond-quilted padded leather lamellar liner (绗缝皮衬) — zero metallic glare!
 */

export type HeroStainMatKind = 'metal' | 'cloth' | 'leather';

export interface HeroDamageStats {
  hitCount: number;
  damageStage: 0 | 1 | 2 | 3;
  faceMarksPainted: number;
  bodySpots: number;
  ambientGrime: number;
  faceCanvasAllocated: boolean;
}

const MAX_BODY_SPOTS = 8;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashId(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Sobel height-to-normal generator for tactile cloth weave & quilted leather stitches */
function heightToNormalCanvas(hCanvas: HTMLCanvasElement, strength: number): HTMLCanvasElement {
  const w = hCanvas.width;
  const h = hCanvas.height;
  const src = hCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  const dst = octx.createImageData(w, h);
  const d = dst.data;
  const sample = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const o = (y * w + x) * 4;
      d[o] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      d[o + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      d[o + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      d[o + 3] = 255;
    }
  }
  octx.putImageData(dst, 0, 0);
  return out;
}

export interface LiningTexSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const cachedLinenSets = new Map<string, LiningTexSet>();
let cachedQuiltedLeatherSet: LiningTexSet | null = null;

/**
 * Cached procedural Han woven linen/hemp inner tunic PBR textures (交领中衣).
 * Crisp matte textile weave + natural diagonal chest folds (ZERO metallic glare!).
 */
export function getWovenLinenTunicTextures(baseHex: string): LiningTexSet {
  const hit = cachedLinenSets.get(baseHex);
  if (hit) return hit;

  const S = 256;
  const col = new THREE.Color(baseHex);
  const br = Math.round(col.r * 255);
  const bg = Math.round(col.g * 255);
  const bb = Math.round(col.b * 255);

  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  aC.width = aC.height = hC.width = hC.height = rC.width = rC.height = S;
  const ax = aC.getContext('2d')!;
  const hx = hC.getContext('2d')!;
  const rx = rC.getContext('2d')!;
  const rng = mulberry32(hashId(baseHex) ^ 0x51a7);

  ax.fillStyle = `rgb(${br},${bg},${bb})`;
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = 'rgb(128,128,128)';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = 'rgb(228,228,228)'; // matte linen (~0.89 roughness)
  rx.fillRect(0, 0, S, S);

  // Subtle slubbed Han hemp warp & weft weave
  for (let y = 0; y < S; y += 2) {
    const tone = (rng() - 0.5) * 18;
    ax.fillStyle = tone > 0 ? `rgba(255,250,242,${tone / 220})` : `rgba(28,22,18,${-tone / 180})`;
    ax.fillRect(0, y, S, 1);
    const hv = Math.round(128 + (y % 4 === 0 ? 12 : -10) + tone * 0.4);
    hx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hx.fillRect(0, y, S, 1);
  }
  for (let x = 0; x < S; x += 2) {
    const tone = (rng() - 0.5) * 16;
    ax.fillStyle = tone > 0 ? `rgba(255,250,242,${tone / 240})` : `rgba(24,20,16,${-tone / 200})`;
    ax.fillRect(x, 0, 1, S);
    const hv = Math.round(128 + (x % 4 === 0 ? 10 : -8));
    hx.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
    hx.fillRect(x, 0, 1, S);
  }

  // Sculpted diagonal cloth tension folds (draped inner cross-tunic creases)
  for (let i = 0; i < 10; i++) {
    const y0 = (i / 10) * S;
    const gA = ax.createLinearGradient(0, y0, 32, y0 + 26);
    gA.addColorStop(0, 'rgba(255,250,242,0.09)');
    gA.addColorStop(0.5, 'rgba(20,16,12,0.14)');
    gA.addColorStop(1, 'rgba(0,0,0,0)');
    ax.fillStyle = gA;
    ax.beginPath();
    ax.moveTo(0, y0);
    ax.lineTo(S, y0 + 44);
    ax.lineTo(S, y0 + 62);
    ax.lineTo(0, y0 + 18);
    ax.closePath();
    ax.fill();

    const gH = hx.createLinearGradient(0, y0, 18, y0 + 22);
    gH.addColorStop(0, 'rgba(182,182,182,0.45)');
    gH.addColorStop(0.55, 'rgba(78,78,78,0.45)');
    gH.addColorStop(1, 'rgba(128,128,128,0)');
    hx.fillStyle = gH;
    hx.beginPath();
    hx.moveTo(0, y0);
    hx.lineTo(S, y0 + 44);
    hx.lineTo(S, y0 + 64);
    hx.lineTo(0, y0 + 20);
    hx.closePath();
    hx.fill();
  }

  // Light sweat / armor-rub patina (organic variation, NOT blood)
  for (let i = 0; i < 18; i++) {
    const px = rng() * S;
    const py = rng() * S;
    const rad = 18 + rng() * 34;
    const g = ax.createRadialGradient(px, py, 2, px, py, rad);
    g.addColorStop(0, 'rgba(38,30,22,0.08)');
    g.addColorStop(1, 'rgba(38,30,22,0)');
    ax.fillStyle = g;
    ax.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  const map = new THREE.CanvasTexture(aC);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(heightToNormalCanvas(hC, 1.8));
  const roughnessMap = new THREE.CanvasTexture(rC);
  for (const t of [map, normalMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2.0, 1.8);
    t.needsUpdate = true;
  }
  const set = { map, normalMap, roughnessMap };
  cachedLinenSets.set(baseHex, set);
  return set;
}

/**
 * Cached procedural diamond-quilted padded leather lamellar liner (绗缝软革内衬 / 战袄).
 * Clearly distinct from metal lamellar outer armor — matte stitched brown-umber leather.
 */
export function getQuiltedLeatherLinerTextures(): LiningTexSet {
  if (cachedQuiltedLeatherSet) return cachedQuiltedLeatherSet;

  const S = 256;
  const aC = document.createElement('canvas');
  const hC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  aC.width = aC.height = hC.width = hC.height = rC.width = rC.height = S;
  const ax = aC.getContext('2d')!;
  const hx = hC.getContext('2d')!;
  const rx = rC.getContext('2d')!;
  const rng = mulberry32(0x741d3c);

  ax.fillStyle = 'rgb(74,54,40)';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = 'rgb(168,168,168)';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = 'rgb(202,202,202)'; // soft oiled/matte leather (~0.79)
  rx.fillRect(0, 0, S, S);

  // Fine pebbled leather grain
  for (let i = 0; i < 900; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const r = 1 + rng() * 2.5;
    const dark = rng() > 0.45;
    ax.fillStyle = dark ? 'rgba(28,18,12,0.12)' : 'rgba(130,100,74,0.10)';
    ax.fillRect(x, y, r, r);
    const hv = dark ? 142 : 186;
    hx.fillStyle = `rgba(${hv},${hv},${hv},0.22)`;
    hx.fillRect(x, y, r, r);
  }

  // Padded diamond quilting stitches (every 32px, wrapping cleanly!)
  const step = 32;
  for (let k = -S; k < S * 2; k += step) {
    for (const dir of [-1, 1]) {
      // Recessed padded crease AO
      ax.strokeStyle = 'rgba(20,12,8,0.52)';
      ax.lineWidth = 4.2;
      ax.beginPath();
      ax.moveTo(k, 0);
      ax.lineTo(k + dir * S, S);
      ax.stroke();

      // Deep stitch groove in height map
      hx.strokeStyle = 'rgb(52,52,52)';
      hx.lineWidth = 5.0;
      hx.beginPath();
      hx.moveTo(k, 0);
      hx.lineTo(k + dir * S, S);
      hx.stroke();

      // Rougher matte shadow inside seam
      rx.strokeStyle = 'rgb(242,242,242)';
      rx.lineWidth = 4.5;
      rx.beginPath();
      rx.moveTo(k, 0);
      rx.lineTo(k + dir * S, S);
      rx.stroke();

      // Hemp thread dashed quilting stitches
      ax.save();
      ax.setLineDash([4, 4]);
      ax.strokeStyle = 'rgba(156,132,102,0.52)';
      ax.lineWidth = 1.2;
      ax.beginPath();
      ax.moveTo(k, 0);
      ax.lineTo(k + dir * S, S);
      ax.stroke();
      ax.restore();
    }
  }

  // Subtle pillow highlights at diamond centers
  for (let y = 0; y < S; y += step) {
    for (let x = 0; x < S; x += step) {
      const cx = x + step * 0.5;
      const cy = y + step * 0.5;
      const g = ax.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, step * 0.42);
      g.addColorStop(0, 'rgba(142,110,82,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ax.fillStyle = g;
      ax.fillRect(x, y, step, step);
    }
  }

  const map = new THREE.CanvasTexture(aC);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(heightToNormalCanvas(hC, 2.3));
  const roughnessMap = new THREE.CanvasTexture(rC);
  for (const t of [map, normalMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2.2, 1.8);
    t.needsUpdate = true;
  }
  cachedQuiltedLeatherSet = { map, normalMap, roughnessMap };
  return cachedQuiltedLeatherSet;
}

type FaceMarkSlot =
  | 'cheek_spray'
  | 'brow_nick'
  | 'forehead_graze'
  | 'nose_bridge'
  | 'lip_corner'
  | 'chin_scuff'
  | 'jaw_splatter';

/**
 * Per-hero progressive persistent damage controller:
 * - Lazy-clones the cached clean 512×512 face albedo/roughness ONLY on the hero's first real facial mark.
 * - Drives object-space impact blood/grime spots on every cloned armor/bronze/cloth/leather/lining material.
 */
export class HeroDamageController {
  private readonly rng: () => number;
  private readonly skinMat: THREE.MeshPhysicalMaterial;
  private readonly cleanFaceMap: THREE.CanvasTexture;
  private readonly cleanFaceRough: THREE.CanvasTexture;
  private readonly hasEyepatch: boolean;
  private readonly hasBeard: boolean;
  private readonly hasLowDiadem: boolean;
  private readonly seedFloat: number;

  private dynFaceMap: THREE.CanvasTexture | null = null;
  private dynFaceRough: THREE.CanvasTexture | null = null;
  private faceAx: CanvasRenderingContext2D | null = null;
  private faceRx: CanvasRenderingContext2D | null = null;

  private readonly slotOrder: FaceMarkSlot[];
  private readonly slotSides: Record<FaceMarkSlot, -1 | 1>;
  private readonly paintedSlots = new Set<FaceMarkSlot>();

  private readonly spotsUniform: { value: THREE.Vector4[] };
  private readonly spotCountUniform: { value: number };
  private readonly ambientUniform: { value: number };
  private readonly seedUniform: { value: number };

  private spotWriteIdx = 0;
  private activeSpotCount = 0;
  private hitCount = 0;
  private maxHpLostRatio = 0;
  private damageStage: 0 | 1 | 2 | 3 = 0;

  constructor(
    heroId: string,
    skinMat: THREE.MeshPhysicalMaterial,
    cleanFaceMap: THREE.CanvasTexture,
    cleanFaceRough: THREE.CanvasTexture,
    opts?: { hasEyepatch?: boolean; hasBeard?: boolean; hasLowDiadem?: boolean; instanceSalt?: number }
  ) {
    const salt = opts?.instanceSalt ?? Math.floor(Math.random() * 99991);
    const seedInt = (hashId(heroId) ^ Math.imul(salt + 17, 2654435761)) >>> 0;
    this.rng = mulberry32(seedInt);
    this.seedFloat = (seedInt % 10000) / 1000;
    this.skinMat = skinMat;
    this.cleanFaceMap = cleanFaceMap;
    this.cleanFaceRough = cleanFaceRough;
    this.hasEyepatch = Boolean(opts?.hasEyepatch);
    this.hasBeard = Boolean(opts?.hasBeard);
    this.hasLowDiadem = Boolean(opts?.hasLowDiadem);

    // Deterministic unique shuffle prioritizing highly-visible exposed face zones first
    // (so even the first 1-2 wounds are clearly readable in real combat, never hidden behind Lu Bu's diadem or beards!)
    const frontPriority: FaceMarkSlot[] = this.hasBeard
      ? ['cheek_spray', 'nose_bridge', 'brow_nick', 'forehead_graze', 'jaw_splatter']
      : this.hasLowDiadem
        ? ['cheek_spray', 'lip_corner', 'nose_bridge', 'brow_nick', 'jaw_splatter', 'chin_scuff', 'forehead_graze']
        : ['cheek_spray', 'nose_bridge', 'lip_corner', 'brow_nick', 'jaw_splatter', 'forehead_graze', 'chin_scuff'];
    // Lightly shuffle within early/late groups so every general keeps unique asymmetry while keeping early marks visible!
    for (let i = 2; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = frontPriority[i];
      frontPriority[i] = frontPriority[j];
      frontPriority[j] = tmp;
    }
    for (let i = frontPriority.length - 1; i > 3; i--) {
      const j = 3 + Math.floor(this.rng() * (i - 2));
      const tmp = frontPriority[i];
      frontPriority[i] = frontPriority[j];
      frontPriority[j] = tmp;
    }
    this.slotOrder = frontPriority;

    const pickSide = (preferUnpatched = false): -1 | 1 => {
      // Xiahou Dun's eyepatch is at +X (u > 0.5); keep brow marks away from patch!
      if (preferUnpatched && this.hasEyepatch) return -1;
      return this.rng() < 0.5 ? -1 : 1;
    };
    this.slotSides = {
      cheek_spray: pickSide(false),
      brow_nick: pickSide(true),
      forehead_graze: pickSide(true),
      nose_bridge: pickSide(false),
      lip_corner: pickSide(false),
      chin_scuff: pickSide(false),
      jaw_splatter: pickSide(false),
    };

    const spots: THREE.Vector4[] = [];
    for (let i = 0; i < MAX_BODY_SPOTS; i++) {
      spots.push(new THREE.Vector4(0, -99, 0, 0));
    }
    this.spotsUniform = { value: spots };
    this.spotCountUniform = { value: 0 };
    this.ambientUniform = { value: 0 };
    this.seedUniform = { value: this.seedFloat };
  }

  /**
   * Inject persistent local-space battle stain shader into a per-hero cloned material.
   * Safe across `mergeRigidPivotByMaterial` because merged meshes preserve bone-local coordinates.
   */
  public attachMaterial(
    mat: THREE.MeshStandardMaterial,
    kind: HeroStainMatKind,
    boneOffset?: [number, number, number]
  ): void {
    // Hard guard against accidentally double-wrapping a cloned already-patched material!
    if (mat.userData.__tkHeroStainAttached) return;
    mat.userData.__tkHeroStainAttached = true;

    const kindNum = kind === 'cloth' ? 1.0 : kind === 'leather' ? 2.0 : 0.0;
    const offVec = boneOffset
      ? new THREE.Vector3(boneOffset[0], boneOffset[1], boneOffset[2])
      : new THREE.Vector3(0, 0, 0);
    const prevCompile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => `tk-hero-stain-v91-${kind}-${mat.type}`;
    mat.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) prevCompile.call(mat, shader, renderer);
      shader.uniforms.uHdSpots = this.spotsUniform;
      shader.uniforms.uHdSpotCount = this.spotCountUniform;
      shader.uniforms.uHdAmbient = this.ambientUniform;
      shader.uniforms.uHdSeed = this.seedUniform;
      shader.uniforms.uHdMatKind = { value: kindNum };
      shader.uniforms.uHdBoneOff = { value: offVec };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform vec3 uHdBoneOff;
varying vec3 vHdPos;
varying vec3 vHdNorm;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vHdPos = transformed + uHdBoneOff;
vHdNorm = normalize(objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform vec4 uHdSpots[${MAX_BODY_SPOTS}];
uniform float uHdSpotCount;
uniform float uHdAmbient;
uniform float uHdSeed;
uniform float uHdMatKind;
varying vec3 vHdPos;
varying vec3 vHdNorm;

float hdHash(vec3 p) {
  p = fract(p * vec3(127.1, 311.7, 74.7));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}
float hdNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hdHash(i), hdHash(i + vec3(1,0,0)), f.x),
        mix(hdHash(i + vec3(0,1,0)), hdHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hdHash(i + vec3(0,0,1)), hdHash(i + vec3(1,0,1)), f.x),
        mix(hdHash(i + vec3(0,1,1)), hdHash(i + vec3(1,1,1)), f.x), f.y),
    f.z
  );
}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
float hdBlood = 0.0;
float hdWet = 0.0;
vec3 hdBloodCol = vec3(0.0);
if (uHdSpotCount > 0.5 || uHdAmbient > 0.005) {
  vec3 sp = vHdPos * 16.5 + vec3(uHdSeed * 4.7, uHdSeed * 2.3, uHdSeed * 6.1);
  float n1 = hdNoise(sp);
  float n2 = hdNoise(sp * 2.85 + vec3(5.3, 1.7, 9.2));
  float dripN = hdNoise(vec3(vHdPos.x * 34.0 + uHdSeed * 5.0, vHdPos.y * 6.5, vHdPos.z * 34.0));
  float fbm = n1 * 0.58 + n2 * 0.42;

  // Crisp localized droplet splatter around real impact sites (never giant whole-body blurry slabs!)
  float radMul = uHdMatKind > 0.5 && uHdMatKind < 1.5 ? 1.12 : (uHdMatKind > 1.5 ? 1.04 : 0.90);

  float accum = 0.0;
  float haloField = 0.0;
  for (int i = 0; i < ${MAX_BODY_SPOTS}; i++) {
    vec4 s = uHdSpots[i];
    if (s.w <= 0.001) continue;
    float rad = (0.056 + fract(s.w) * 0.088) * radMul;
    float str = clamp(floor(s.w) * 0.1, 0.22, 1.0);
    vec3 delta = vHdPos - s.xyz;
    // Prevent front chest impacts from bleeding straight through to back armor plates!
    float sameSide = s.z >= 0.0 ? smoothstep(-0.04, 0.05, vHdPos.z) : smoothstep(0.04, -0.05, vHdPos.z);
    // Gravity downward drip elongation below impact center!
    float dripStretch = delta.y < 0.0 ? (uHdMatKind < 0.5 ? 0.46 : 0.64) : 1.14;
    delta.y *= dripStretch;
    float d = length(delta) / rad;
    float warp = (fbm - 0.46) * 0.88 + (delta.y < 0.0 ? (dripN - 0.5) * 0.62 : 0.0);
    float m = (1.0 - smoothstep(0.28, 0.98, d + warp)) * sameSide;
    accum += m * str;
    haloField += (1.0 - smoothstep(0.65, 1.75, d)) * str * sameSide;
  }

  // Fine arterial splatter flecks scattered around impact sites
  float specks = smoothstep(0.73, 0.84, n2 * 0.65 + dripN * 0.45) * smoothstep(0.08, 0.45, haloField);
  // Subtle lamellar seam crimson pooling & battle spatter at late stages (kept restrained!)
  float seamBias = uHdMatKind < 0.5
    ? smoothstep(0.74, 0.96, abs(sin(vHdPos.y * 58.0 + n1 * 1.4))) * 0.28
    : 0.0;
  float ambientSpeck = smoothstep(0.70, 0.86, fbm * 0.68 + dripN * 0.40 + seamBias) * uHdAmbient * 0.56;

  float rawField = min(1.0, accum + specks * 0.82 + ambientSpeck);
  if (uHdMatKind < 0.5) {
    // Metal armor / bronze: deep glossy oxblood-crimson liquid splashes (sweet spot between rust-brown & hot pink!)
    hdBlood = smoothstep(0.18, 0.34, rawField) * 0.94;
    hdWet = hdBlood;
    hdBloodCol = mix(vec3(0.27, 0.0015, 0.0032), vec3(0.072, 0.0006, 0.0014), smoothstep(0.34, 0.80, rawField));
    diffuseColor.rgb = mix(diffuseColor.rgb, hdBloodCol, hdBlood);
  } else if (uHdMatKind < 1.5) {
    // Woven cloth / linen tunic: soft capillary soak in TRUE DEEP CRIMSON (NEVER terracotta brown, never neon pink!)
    float halo = smoothstep(0.14, 0.46, rawField) * 0.60;
    float core = smoothstep(0.30, 0.66, rawField) * 0.90;
    hdBlood = max(halo, core);
    hdWet = core * 0.30;
    vec3 clothHalo = vec3(0.30, 0.0024, 0.0048);
    vec3 clothCore = vec3(0.105, 0.0010, 0.0022);
    hdBloodCol = mix(clothHalo, clothCore, smoothstep(0.28, 0.72, rawField));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.30 + clothHalo * 0.70, halo);
    diffuseColor.rgb = mix(diffuseColor.rgb, clothCore, core * 0.86);
  } else {
    // Padded leather / lining: semi-glossy rich dark ruby-crimson soak (B > G, ZERO rust brown!)
    hdBlood = smoothstep(0.18, 0.42, rawField) * 0.88;
    hdWet = hdBlood * 0.48;
    hdBloodCol = mix(vec3(0.25, 0.0018, 0.0036), vec3(0.078, 0.0007, 0.0016), smoothstep(0.38, 0.80, rawField));
    diffuseColor.rgb = mix(diffuseColor.rgb, hdBloodCol, hdBlood);
  }
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
if (hdBlood > 0.02) {
  float targetR = uHdMatKind < 0.5 ? 0.065 : (uHdMatKind < 1.5 ? 0.78 : 0.36);
  roughnessFactor = mix(roughnessFactor, targetR, hdBlood * 0.90);
}`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
if (hdBlood > 0.02 && uHdMatKind < 0.5) {
  metalnessFactor = mix(metalnessFactor, 0.04, hdBlood * 0.90);
}`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
if (hdBlood > 0.02) {
  // Keep blood unmistakably deep glossy dark crimson (ZERO neon pink UnrealBloom blowout on sunlit bracers/cuirass!)
  vec3 hdN = normalize(normal);
  vec3 hdV = normalize(vViewPosition);
  float hdNdotV = clamp(dot(hdN, hdV), 0.0, 1.0);
  float hdFres = pow(1.0 - hdNdotV, 4.4);
  reflectedLight.indirectSpecular *= (1.0 - hdWet * 0.72);
  reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(0.86, 0.42, 0.48), hdWet * 0.68);
  float hdLit = clamp(reflectedLight.directDiffuse.r * 2.5, 0.0, 1.0);
  float hdShadowLift = mix(1.0, 0.18, hdLit);
  reflectedLight.indirectDiffuse += hdBloodCol * (uHdMatKind < 0.5 ? 0.18 : 0.11) * hdShadowLift * hdBlood;
  if (hdWet > 0.05) {
    vec3 hdRefl = reflect(-hdV, hdN);
    float hdGlint = pow(clamp(hdRefl.y * 0.72 + hdRefl.z * 0.40 + 0.16, 0.0, 1.0), 62.0);
    reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.58))
                                  + vec3(0.95, 0.86, 0.86) * hdWet * (hdFres * 0.11 + hdGlint * 0.22);
  }
}`
        );
    };
    mat.needsUpdate = true;
  }

  /**
   * Record an authentic combat hit and progressively accumulate localized stains
   * strictly matching the actual hit zone, severity, and hero HP loss.
   */
  public recordHit(opts: {
    zone: 'helm' | 'cuirass' | 'rPauldron' | 'lPauldron';
    hpRatioAfter: number;
    severity: number; // 0.15..1.0
    localX?: number; // hero torso-local X (-0.28..+0.28)
    localY?: number; // hero torso-local Y (0..0.55)
    localZ?: number; // hero torso-local Z (-0.18..+0.18)
    isArrow?: boolean;
    brokeZone?: boolean;
  }): void {
    this.hitCount++;
    const lost = THREE.MathUtils.clamp(1 - opts.hpRatioAfter, 0, 1);
    if (lost > this.maxHpLostRatio) this.maxHpLostRatio = lost;
    const sev = THREE.MathUtils.clamp(opts.severity, 0.12, 1.0);

    // Stage progression (clean -> light -> mid -> heavy battle-worn)
    // Tuned so high-HP bosses like Lu Bu (1920 HP) clearly show progressive battle wounds after real hits!
    if (this.maxHpLostRatio >= 0.38 || this.hitCount >= 6) this.damageStage = 3;
    else if (this.maxHpLostRatio >= 0.15 || this.hitCount >= 3) this.damageStage = 2;
    else this.damageStage = 1;

    // 1. Add real localized 3D impact spot to armor / cloth / lining uniform buffer
    let sx = opts.localX ?? (this.rng() - 0.5) * 0.24;
    let sy = opts.localY ?? 0.26 + (this.rng() - 0.5) * 0.22;
    let sz = opts.localZ ?? 0.13 + (this.rng() - 0.5) * 0.04;
    if (opts.zone === 'rPauldron') {
      sx = -0.20 + (this.rng() - 0.5) * 0.10;
      sy = 0.36 + (this.rng() - 0.5) * 0.14;
    } else if (opts.zone === 'lPauldron') {
      sx = 0.20 + (this.rng() - 0.5) * 0.10;
      sy = 0.36 + (this.rng() - 0.5) * 0.14;
    } else if (opts.zone === 'helm') {
      // Neck/collar splatter below a head/helm hit
      sx = (this.rng() - 0.5) * 0.14;
      sy = 0.46 + (this.rng() - 0.5) * 0.06;
      sz = 0.10;
    }
    const radiusFrac = THREE.MathUtils.clamp(
      (opts.isArrow ? 0.18 : 0.30) + sev * 0.46 + (opts.brokeZone ? 0.18 : 0) + (this.rng() - 0.5) * 0.14,
      0.10,
      0.94
    );
    const strengthBucket = Math.min(9, Math.max(2, Math.round((0.32 + sev * 0.48 + (opts.brokeZone ? 0.18 : 0)) * 10)));
    this.addBodySpot(sx, sy, sz, strengthBucket + radiusFrac);

    // Occasional diagonal slash companion spot on heavy blows or armor breaks
    if ((opts.brokeZone || sev > 0.68) && !opts.isArrow) {
      this.addBodySpot(
        sx + (this.rng() - 0.5) * 0.14,
        sy - 0.07 + (this.rng() - 0.5) * 0.10,
        sz * 0.92,
        Math.max(2, strengthBucket - 2) + Math.max(0.12, radiusFrac * 0.72)
      );
    }

    // Subtle overall seam/dust patina — strictly capped at 0.58 so armor colors & identity stay vivid!
    const targetAmb = Math.min(0.58, this.maxHpLostRatio * 0.48 + Math.min(0.16, this.hitCount * 0.018));
    this.ambientUniform.value = Math.max(this.ambientUniform.value, targetAmb);

    // 2. Crisp, readable, localized progressive facial blood marks (eyes/brows/nostrils/center lips stay 100% clear!)
    const maxMarksForStage =
      this.damageStage === 3 ? this.slotOrder.length : this.damageStage === 2 ? 4 : 2;

    const shouldAddFaceMark =
      this.paintedSlots.size < maxMarksForStage &&
      (opts.zone === 'helm' ||
        opts.brokeZone ||
        this.paintedSlots.size === 0 ||
        (this.damageStage === 1 && this.hitCount >= 2) ||
        (this.damageStage === 2 && (this.paintedSlots.size < 3 || sev >= 0.28 || this.rng() < 0.72)) ||
        (this.damageStage === 3 && (sev >= 0.22 || this.rng() < 0.82)));

    if (shouldAddFaceMark) {
      const preferred: FaceMarkSlot[] =
        opts.zone === 'helm'
          ? ['brow_nick', 'forehead_graze', 'nose_bridge', ...this.slotOrder]
          : this.slotOrder;
      for (const slot of preferred) {
        if (!this.paintedSlots.has(slot)) {
          this.paintFaceMark(slot, THREE.MathUtils.clamp(0.72 + sev * 0.28, 0.70, 1.0));
          break;
        }
      }
      // Heavy critical / armor break / high-damage ougi splash can leave a companion second mark immediately
      if ((opts.brokeZone || sev >= 0.78) && this.paintedSlots.size < maxMarksForStage) {
        for (const slot of this.slotOrder) {
          if (!this.paintedSlots.has(slot)) {
            this.paintFaceMark(slot, 0.90);
            break;
          }
        }
      }
    }
  }

  /** Record localized cloth/leather slash seepage the moment an armor piece shatters off */
  public recordArmorBreak(zone: 'helm' | 'cuirass' | 'rPauldron' | 'lPauldron'): void {
    if (zone === 'cuirass') {
      // Diagonal cut trace across the newly revealed inner linen tunic & quilted leather liner
      const dir = this.rng() < 0.5 ? 1 : -1;
      this.addBodySpot(-0.07 * dir, 0.35, 0.11, 7 + 0.52);
      this.addBodySpot(0.05 * dir, 0.24, 0.12, 6 + 0.46);
      this.addBodySpot(0.11 * dir, 0.14, 0.10, 4 + 0.34);
    } else if (zone === 'rPauldron') {
      this.addBodySpot(-0.22, 0.39, 0.05, 6 + 0.44);
    } else if (zone === 'lPauldron') {
      this.addBodySpot(0.22, 0.39, 0.05, 6 + 0.44);
    } else if (zone === 'helm') {
      // Crisp crimson forehead/brow split trickle when a helmet is cleaved off
      for (const s of ['brow_nick', 'forehead_graze', 'nose_bridge'] as FaceMarkSlot[]) {
        if (!this.paintedSlots.has(s) && this.paintedSlots.size < this.slotOrder.length) {
          this.paintFaceMark(s, 0.96);
          break;
        }
      }
    }
    this.ambientUniform.value = Math.min(0.58, Math.max(this.ambientUniform.value, 0.24));
  }

  private addBodySpot(x: number, y: number, z: number, packed: number): void {
    this.spotsUniform.value[this.spotWriteIdx].set(x, y, z, packed);
    this.spotWriteIdx = (this.spotWriteIdx + 1) % MAX_BODY_SPOTS;
    this.activeSpotCount = Math.min(MAX_BODY_SPOTS, this.activeSpotCount + 1);
    this.spotCountUniform.value = this.activeSpotCount;
  }

  private ensureFaceCanvas(): boolean {
    if (this.faceAx && this.faceRx) return true;
    const srcImg = this.cleanFaceMap.image as HTMLCanvasElement | undefined;
    const srcRough = this.cleanFaceRough.image as HTMLCanvasElement | undefined;
    if (!srcImg || !srcRough) return false;
    const w = srcImg.width || 512;
    const h = srcImg.height || 512;

    const aC = document.createElement('canvas');
    aC.width = w;
    aC.height = h;
    const ax = aC.getContext('2d');
    if (!ax) return false;
    ax.drawImage(srcImg, 0, 0);

    const rC = document.createElement('canvas');
    rC.width = w;
    rC.height = h;
    const rx = rC.getContext('2d');
    if (!rx) return false;
    rx.drawImage(srcRough, 0, 0);

    this.dynFaceMap = new THREE.CanvasTexture(aC);
    this.dynFaceMap.colorSpace = THREE.SRGBColorSpace;
    this.dynFaceMap.needsUpdate = true;

    this.dynFaceRough = new THREE.CanvasTexture(rC);
    this.dynFaceRough.needsUpdate = true;

    this.skinMat.map = this.dynFaceMap;
    this.skinMat.roughnessMap = this.dynFaceRough;
    this.skinMat.needsUpdate = true;

    this.faceAx = ax;
    this.faceRx = rx;
    return true;
  }

  /** Hard exclusion guard: NEVER let facial stains cover eyes, eyebrows, nostrils, or mouth center */
  private isSafeFaceUV(u: number, v: number): boolean {
    // Left & right eye sockets + eyelids + lashes (+ Xiahou Dun eyepatch)
    const eyeL = Math.hypot((u - 0.436) / 0.044, (v - 0.488) / 0.032);
    const eyeR = Math.hypot((u - 0.564) / 0.044, (v - 0.488) / 0.032);
    if (eyeL < 1.0 || eyeR < 1.0) return false;
    if (this.hasEyepatch && Math.hypot((u - 0.564) / 0.062, (v - 0.488) / 0.046) < 1.0) return false;
    // Nose tip / nostrils
    if (Math.hypot((u - 0.50) / 0.025, (v - 0.614) / 0.019) < 1.0) return false;
    // Central lips (lip_corner intentionally starts at u = 0.5 ± 0.046, just outside!)
    if (Math.hypot((u - 0.50) / 0.036, (v - 0.680) / 0.016) < 1.0) return false;
    return true;
  }

  private paintFaceMark(slot: FaceMarkSlot, intensity: number): void {
    if (!this.ensureFaceCanvas() || !this.faceAx || !this.faceRx) return;
    const ax = this.faceAx;
    const rx = this.faceRx;
    const W = ax.canvas.width;
    const H = ax.canvas.height;
    const rng = this.rng;
    const side = this.slotSides[slot];
    const alphaMul = THREE.MathUtils.clamp(intensity, 0.68, 1.0);

    // Subtle translucent crimson blood-smear halo (NEVER muddy brown dirt!)
    const drawSmear = (u: number, v: number, rxU: number, ryV: number, a: number) => {
      if (!this.isSafeFaceUV(u, v)) return;
      ax.save();
      ax.translate(u * W, v * H);
      ax.rotate((rng() - 0.5) * 0.75);
      ax.scale(1, ryV / Math.max(0.001, rxU));
      const g = ax.createRadialGradient(0, 0, 0, 0, 0, rxU * W);
      g.addColorStop(0, `rgba(118,6,12,${a})`);
      g.addColorStop(0.58, `rgba(136,8,15,${a * 0.46})`);
      g.addColorStop(1, 'rgba(136,8,15,0)');
      ax.fillStyle = g;
      ax.beginPath();
      ax.arc(0, 0, rxU * W, 0, Math.PI * 2);
      ax.fill();
      ax.restore();
    };

    const drawSpeck = (u: number, v: number, rU: number, a: number, elongateY = 1.0) => {
      if (!this.isSafeFaceUV(u, v)) return;
      const rPx = Math.max(1.5, rU * W);
      ax.save();
      ax.translate(u * W, v * H);
      ax.rotate((rng() - 0.5) * 0.55);
      ax.scale(1, elongateY);
      // Vivid deep arterial crimson wet edge
      ax.fillStyle = `rgba(146,7,14,${a * 0.84})`;
      ax.beginPath();
      ax.arc(0, 0, rPx * 1.18, 0, Math.PI * 2);
      ax.fill();
      // Deep glistening oxblood-crimson blood body
      ax.fillStyle = `rgba(88,3,8,${a * 0.96})`;
      ax.beginPath();
      ax.arc(0, 0, rPx * 0.76, 0, Math.PI * 2);
      ax.fill();
      // Tiny wet liquid specular highlight dot inside larger drops!
      if (rPx >= 2.2) {
        ax.fillStyle = `rgba(255,190,194,${a * 0.42})`;
        ax.beginPath();
        ax.arc(-rPx * 0.24, -rPx * 0.28, rPx * 0.18, 0, Math.PI * 2);
        ax.fill();
      }
      ax.restore();

      // Mirror-wet glossy sheen in roughness map
      rx.fillStyle = `rgba(22,22,22,${a * 0.90})`;
      rx.beginPath();
      rx.arc(u * W, v * H, rPx * 1.2, 0, Math.PI * 2);
      rx.fill();
    };

    const drawTrickle = (u0: number, v0: number, lenV: number, driftU: number, widthPx: number, a: number) => {
      const steps = 12;
      let cu = u0;
      let cv = v0;
      ax.save();
      ax.lineCap = 'round';
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        const nu = cu + (driftU / steps) + (rng() - 0.5) * 0.0024;
        const nv = cv + lenV / steps;
        if (!this.isSafeFaceUV(nu, nv)) break;
        const w = Math.max(1.4, widthPx * (1 - t * 0.48));
        // Vivid deep arterial outer rim
        ax.strokeStyle = `rgba(146,7,14,${a * (0.86 - t * 0.24)})`;
        ax.lineWidth = w * 1.32;
        ax.beginPath();
        ax.moveTo(cu * W, cv * H);
        ax.lineTo(nu * W, nv * H);
        ax.stroke();
        // Rich liquid oxblood-crimson core
        ax.strokeStyle = `rgba(82,3,8,${a * (0.96 - t * 0.22)})`;
        ax.lineWidth = w * 0.74;
        ax.beginPath();
        ax.moveTo(cu * W, cv * H);
        ax.lineTo(nu * W, nv * H);
        ax.stroke();

        rx.strokeStyle = `rgba(20,20,20,${a * 0.88})`;
        rx.lineWidth = w * 1.3;
        rx.beginPath();
        rx.moveTo(cu * W, cv * H);
        rx.lineTo(nu * W, nv * H);
        rx.stroke();
        cu = nu;
        cv = nv;
      }
      // Glossy pooled tear-bead at bottom of every blood trickle!
      if (this.isSafeFaceUV(cu, cv)) {
        drawSpeck(cu, cv, Math.max(0.0046, widthPx / (W * 1.15)), a * 0.94, 1.35);
      }
      ax.restore();
    };

    const drawFineCut = (u0: number, v0: number, u1: number, v1: number, wPx: number, a: number) => {
      if (!this.isSafeFaceUV((u0 + u1) * 0.5, (v0 + v1) * 0.5)) return;
      const mx = ((u0 + u1) * 0.5 + (rng() - 0.5) * 0.004) * W;
      const my = ((v0 + v1) * 0.5 + (rng() - 0.5) * 0.003) * H;
      ax.save();
      ax.lineCap = 'round';
      // Vivid bright arterial bleed halo around cut
      ax.strokeStyle = `rgba(182,14,24,${a * 0.52})`;
      ax.lineWidth = wPx * 2.15;
      ax.beginPath();
      ax.moveTo(u0 * W, v0 * H);
      ax.quadraticCurveTo(mx, my, u1 * W, v1 * H);
      ax.stroke();
      // Deep glossy crimson laceration core
      ax.strokeStyle = `rgba(98,3,10,${a * 0.96})`;
      ax.lineWidth = wPx;
      ax.stroke();
      ax.restore();

      rx.save();
      rx.lineCap = 'round';
      rx.strokeStyle = `rgba(22,22,22,${a * 0.86})`;
      rx.lineWidth = wPx * 1.6;
      rx.beginPath();
      rx.moveTo(u0 * W, v0 * H);
      rx.quadraticCurveTo(mx, my, u1 * W, v1 * H);
      rx.stroke();
      rx.restore();
    };

    if (slot === 'forehead_graze') {
      // Positioned cleanly BELOW helmet rim (and shifted lower under Lu Bu's eagle diadem!) + bold running trickle!
      const u = 0.5 + side * (this.hasLowDiadem ? 0.032 + rng() * 0.018 : 0.048 + rng() * 0.028);
      const v = this.hasLowDiadem ? 0.440 + rng() * 0.008 : 0.408 + rng() * 0.014;
      drawSmear(u, v, 0.024, 0.015, 0.44 * alphaMul);
      drawFineCut(u - 0.018, v - 0.006, u + 0.018, v + 0.007, 3.6, 0.95 * alphaMul);
      drawTrickle(u + side * 0.004, v + 0.004, 0.072 + rng() * 0.024, side * 0.014, 3.2, 0.92 * alphaMul);
      for (let i = 0; i < 6; i++) {
        drawSpeck(u + (rng() - 0.5) * 0.036, v + (rng() - 0.5) * 0.024, 0.0038 + rng() * 0.0042, 0.88 * alphaMul);
      }
    } else if (slot === 'brow_nick') {
      // Crisp outer brow-ridge split with long glossy crimson blood trickle running past outer eye down cheekbone!
      const u = 0.5 + side * (this.hasLowDiadem ? 0.074 + rng() * 0.012 : 0.082 + rng() * 0.014);
      const v = this.hasLowDiadem ? 0.464 + rng() * 0.010 : 0.446 + rng() * 0.012;
      drawSmear(u, v + 0.004, 0.020, 0.014, 0.42 * alphaMul);
      drawFineCut(u - side * 0.012, v - 0.009, u + side * 0.014, v + 0.009, 3.8, 0.96 * alphaMul);
      drawTrickle(u + side * 0.005, v + 0.005, 0.118 + rng() * 0.028, -side * 0.008, 3.4, 0.94 * alphaMul);
      drawTrickle(u - side * 0.003, v + 0.010, 0.068 + rng() * 0.018, side * 0.006, 2.3, 0.82 * alphaMul);
    } else if (slot === 'cheek_spray') {
      // Bold cinematic diagonal arterial battle splatter across exposed mid cheekbone (100% visible in duels!)
      const u = 0.5 + side * (0.056 + rng() * 0.024);
      const v = this.hasBeard ? 0.548 + rng() * 0.018 : 0.580 + rng() * 0.028;
      drawSmear(u, v, 0.032, 0.018, 0.46 * alphaMul);
      drawFineCut(u - side * 0.022, v - 0.012, u + side * 0.024, v + 0.014, 3.4, 0.92 * alphaMul);
      drawTrickle(u, v + 0.005, this.hasBeard ? 0.044 : 0.072, side * 0.006, 2.8, 0.90 * alphaMul);
      const count = 11 + Math.floor(rng() * 5);
      for (let i = 0; i < count; i++) {
        const ang = (rng() - 0.5) * 0.9 + (side > 0 ? 0.42 : -0.42);
        const dist = rng() * 0.046;
        drawSpeck(
          u + Math.cos(ang) * dist,
          v + Math.sin(ang) * dist * 0.72,
          0.0040 + rng() * 0.0062,
          (0.76 + rng() * 0.24) * alphaMul,
          1.15 + rng() * 0.95
        );
      }
    } else if (slot === 'nose_bridge') {
      // Iconic diagonal crimson slash-graze across the nasal bridge + trickling side droplet!
      const v = 0.540 + rng() * 0.018;
      const tilt = side * 0.012;
      drawSmear(0.5, v, 0.020, 0.011, 0.42 * alphaMul);
      drawFineCut(0.474, v - tilt, 0.526, v + tilt, 3.5, 0.95 * alphaMul);
      drawTrickle(0.5 + side * 0.018, v + tilt * 0.7, 0.048, side * 0.010, 2.5, 0.88 * alphaMul);
      drawSpeck(0.5 - side * 0.012, v - tilt * 0.4, 0.0048, 0.88 * alphaMul);
    } else if (slot === 'lip_corner') {
      // Classic martial cinema crimson blood trickle from the corner of the mouth down onto the chin!
      const u = 0.5 + side * 0.046;
      const v = 0.684;
      drawSmear(u + side * 0.004, v + 0.006, 0.016, 0.012, 0.42 * alphaMul);
      drawSpeck(u, v, 0.0062, 0.96 * alphaMul, 1.25);
      drawTrickle(u, v + 0.003, 0.088 + rng() * 0.022, side * 0.006, 3.4, 0.95 * alphaMul);
    } else if (slot === 'chin_scuff') {
      // Distinct lower-chin graze & glossy blood splatter droplets
      const u = 0.5 + side * (0.016 + rng() * 0.020);
      const v = 0.772 + rng() * 0.018;
      drawSmear(u, v, 0.026, 0.016, 0.44 * alphaMul);
      for (let i = 0; i < 7; i++) {
        drawSpeck(u + (rng() - 0.5) * 0.034, v + (rng() - 0.5) * 0.022, 0.0038 + rng() * 0.0048, 0.88 * alphaMul);
      }
    } else {
      // jaw_splatter: vivid opposite-cheek/jaw arterial spray flecks (raised to upper cheekbone on bearded generals!)
      const u = 0.5 + side * (this.hasBeard ? 0.088 + rng() * 0.018 : 0.078 + rng() * 0.022);
      const v = this.hasBeard ? 0.562 + rng() * 0.022 : 0.656 + rng() * 0.028;
      drawSmear(u, v, 0.032, 0.020, 0.44 * alphaMul);
      for (let i = 0; i < 9; i++) {
        drawSpeck(u + (rng() - 0.5) * 0.040, v + (rng() - 0.5) * 0.030, 0.0038 + rng() * 0.0056, 0.86 * alphaMul, 1.35);
      }
    }

    this.paintedSlots.add(slot);
    if (this.dynFaceMap) this.dynFaceMap.needsUpdate = true;
    if (this.dynFaceRough) this.dynFaceRough.needsUpdate = true;
  }

  public getStats(): HeroDamageStats {
    return {
      hitCount: this.hitCount,
      damageStage: this.damageStage,
      faceMarksPainted: this.paintedSlots.size,
      bodySpots: this.activeSpotCount,
      ambientGrime: Number(this.ambientUniform.value.toFixed(3)),
      faceCanvasAllocated: this.dynFaceMap !== null,
    };
  }

  public dispose(): void {
    this.dynFaceMap?.dispose();
    this.dynFaceRough?.dispose();
    this.dynFaceMap = null;
    this.dynFaceRough = null;
    this.faceAx = null;
    this.faceRx = null;
  }
}
