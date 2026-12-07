import * as THREE from 'three';
import type { WeaponSpec } from '../weapons/specs.ts';

/**
 * V9.0 Physically-Attached Dynamic Weapon Blood System
 *
 * Replaces floating red strip geometry with an object-space projected dynamic
 * 2D surface fluid simulation (`64×128` RGBA DataTexture) blended directly inside
 * the weapon's own PBR `MeshStandardMaterial` via `onBeforeCompile`.
 *
 * Performance safeguards (Ghost of Tsushima / Mordhau / Chivalry 2 style):
 *   - 0 extra draw calls (actually -1 DC after removing the legacy floating bloodStrip).
 *   - Simulation ticks at throttled 30Hz ONLY while wet blood exists (`hasActiveWet`).
 *   - When blade is completely clean (`totalMax < 0.005`), fragment shader early-outs
 *     before any noise or texture work, and CPU simulation does zero work.
 *   - Fully dried stains stay frozen on the GPU texture with 0 CPU cost and 0 uploads.
 */

export type WeaponBloodProfile = 'blade_sword' | 'spear' | 'halberd' | 'axe';

export interface WeaponBloodDropEvent {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  isFling: boolean;
  splatGround: boolean;
}

export interface WeaponBloodStats {
  profile: WeaponBloodProfile;
  wetAvg: number;
  dryAvg: number;
  wetMax: number;
  dryMax: number;
  coatedMeshCount: number;
  dropsEmitted: number;
  flingsEmitted: number;
}

export function classifyWeaponBloodProfile(
  spec: WeaponSpec,
  swordsmithId?: string | null
): WeaponBloodProfile {
  const tag = `${spec.id} ${swordsmithId ?? ''} ${spec.audioClass ?? ''} ${spec.nameEn}`.toLowerCase();
  if (tag.includes('fangtian') || tag.includes('halberd') || tag.includes('ji') && tag.includes('pole')) {
    return 'halberd';
  }
  if (
    spec.audioClass === 'spear' ||
    /spear|serpent_spear|yari|lance|trident|pike/.test(tag)
  ) {
    return 'spear';
  }
  if (
    spec.category === 'axe' ||
    spec.audioClass === 'heavy_axe' ||
    spec.audioClass === 'heavy_blunt' ||
    /axe|chopper|hammer|mace|cleaver/.test(tag)
  ) {
    return 'axe';
  }
  return 'blade_sword';
}

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h % 10000) / 1000;
}

function isStainableWeaponMaterial(mat: THREE.MeshStandardMaterial): boolean {
  // Always allow bare or coated metals (steel, iron, silver, bronze blades)
  if (mat.metalness >= 0.36) {
    // Skip tiny bright pure-gold decorative rings/pommels if low on the haft;
    // still allow bronze/brass blades and collars when inside the head bounding box.
    const c = mat.color;
    const isBrightGold = c.r > 0.84 && c.g > 0.66 && c.b < 0.28 && mat.metalness > 0.85;
    if (isBrightGold) return false;
    return true;
  }
  // Also allow dark forged obsidian/Damascus/matte painted steel with low roughness
  if (mat.roughness <= 0.46) return true;
  return false;
}

// Fast deterministic pseudo-random generator for irregular splatter geometry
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

const GRID_W = 56; // U: across chord (-Z spine/rear edge -> +Z cutting edge)
const GRID_H = 112; // V: along blade head (headMinY socket/guard -> headMaxY tip)
const CELL_COUNT = GRID_W * GRID_H;
const SIM_STEP = 1 / 30; // 30Hz fluid advection throttle

// Scratch math objects shared across calls (zero per-frame GC allocation!)
const _curRootPos = new THREE.Vector3();
const _curRootQuat = new THREE.Quaternion();
const _curRootScale = new THREE.Vector3();
const _invQuat = new THREE.Quaternion();
const _deltaQuat = new THREE.Quaternion();
const _velW = new THREE.Vector3();
const _accelW = new THREE.Vector3();
const _forceW = new THREE.Vector3();
const _forceL = new THREE.Vector3();
const _dropLocal = new THREE.Vector3();
const _dropWorld = new THREE.Vector3();
const _dropVelW = new THREE.Vector3();
const _tipDirL = new THREE.Vector3();
const _tangVelL = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _gravityW = new THREE.Vector3(0, -9.81, 0);

interface SharedBloodUniforms {
  uWbTex: { value: THREE.DataTexture };
  uWbBoundsY: { value: THREE.Vector2 }; // (minY, maxY) in weapon.root space
  uWbBoundsZ: { value: THREE.Vector2 }; // (minZ, maxZ) in weapon.root space
  uWbMaxX: { value: number };
  uWbActive: { value: number }; // 0 when spotless (shader early-out!), 1 when stained
  uWbSeed: { value: number };
  uWbProfile: { value: number }; // 0=blade, 1=spear, 2=halberd, 3=axe
  uWbSym: { value: number }; // 1 if symmetric double-edged, 0 if single-edged (+Z)
}

export class WeaponBloodController {
  public readonly profile: WeaponBloodProfile;
  public readonly coatedMeshCount: number;

  private readonly texData: Uint8Array<ArrayBuffer>;
  private readonly tex: THREE.DataTexture;
  private readonly wet: Float32Array;
  private readonly wetNext: Float32Array;
  private readonly dry: Float32Array;
  private readonly grain: Float32Array; // subtle surface capillary roughness variation
  private readonly ownedMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly uniforms: SharedBloodUniforms;
  private readonly root: THREE.Object3D;
  private readonly isHeroLight: boolean;
  private readonly symEdge: boolean;
  private readonly rng: () => number;

  // Motion tracking for physical inertia & detachment
  private hasPrevMotion = false;
  private prevPos = new THREE.Vector3();
  private prevVel = new THREE.Vector3();
  private prevQuat = new THREE.Quaternion();
  private simAccum = 0;
  private dripCooldown = 0;
  private flingCooldown = 0;
  private dirtyTex = false;
  private hasActiveWet = false;
  private wetMax = 0;
  private dryMax = 0;
  private wetAvg = 0;
  private dryAvg = 0;
  private dropsEmitted = 0;
  private flingsEmitted = 0;

  // Head bounds in weapon.root local coordinates
  private readonly minY: number;
  private readonly maxY: number;
  private readonly minZ: number;
  private readonly maxZ: number;

  constructor(
    root: THREE.Object3D,
    modelGroup: THREE.Object3D,
    spec: WeaponSpec,
    actualBladeLen: number,
    opts?: { swordsmithId?: string | null; lightweight?: boolean; seedSalt?: string }
  ) {
    this.root = root;
    this.isHeroLight = Boolean(opts?.lightweight);
    this.profile = classifyWeaponBloodProfile(spec, opts?.swordsmithId);
    this.symEdge = Boolean(spec.symmetricEdge || this.profile === 'spear' || this.profile === 'halberd');
    const seedStr = `${spec.id}_${opts?.swordsmithId ?? ''}_${opts?.seedSalt ?? ''}`;
    const seedVal = hashSeed(seedStr);
    this.rng = mulberry32(Math.floor(seedVal * 9973) + 1337);

    // Fluid state buffers
    this.wet = new Float32Array(CELL_COUNT);
    this.wetNext = new Float32Array(CELL_COUNT);
    this.dry = new Float32Array(CELL_COUNT);
    this.grain = new Float32Array(CELL_COUNT);
    this.texData = new Uint8Array(new ArrayBuffer(CELL_COUNT * 4));

    // Pre-bake fine anisotropic capillary adhesion grain (longitudinal forging marks)
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const idx = y * GRID_W + x;
        const streak = Math.sin(x * 1.15 + seedVal * 3.1) * 0.14 + Math.cos(y * 0.42 + x * 0.73) * 0.12;
        const jitter = (this.rng() - 0.5) * 0.34;
        this.grain[idx] = THREE.MathUtils.clamp(0.55 + streak + jitter, 0.15, 0.98);
        this.texData[idx * 4 + 3] = Math.round(this.grain[idx] * 255);
      }
    }

    this.tex = new THREE.DataTexture(this.texData, GRID_W, GRID_H, THREE.RGBAFormat);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.wrapS = THREE.ClampToEdgeWrapping;
    this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.generateMipmaps = false;
    this.tex.colorSpace = THREE.NoColorSpace;
    this.tex.needsUpdate = true;

    // 1. Discover head meshes & compute exact cutting-head bounding box in `root` local space
    root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const toRoot = new THREE.Matrix4();
    const headCutoffY =
      spec.category === 'polearm' || this.profile === 'spear' || this.profile === 'halberd'
        ? actualBladeLen * 0.44
        : this.profile === 'axe'
          ? actualBladeLen * 0.36
          : Math.min(0.14, actualBladeLen * 0.14);

    interface CandidateMesh {
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
      slotIndex: number; // -1 for single material
      toRootMat: THREE.Matrix4;
      box: THREE.Box3;
    }

    const candidates: CandidateMesh[] = [];
    const headBox = new THREE.Box3();
    const tmpBox = new THREE.Box3();

    if (!spec.isRanged) {
      modelGroup.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const geo = mesh.geometry;
        if (!geo) return;
        if (!geo.boundingBox) geo.computeBoundingBox();
        if (!geo.boundingBox) return;

        toRoot.multiplyMatrices(invRoot, mesh.matrixWorld);
        tmpBox.copy(geo.boundingBox).applyMatrix4(toRoot);

        // Must extend into the striking/blade region above the grip/haft cutoff
        if (tmpBox.max.y < headCutoffY) return;
        // Skip tiny distant grip rings or pure rear shafts
        const matsArr = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (let si = 0; si < matsArr.length; si++) {
          const m = matsArr[si] as THREE.MeshStandardMaterial;
          if (!m || !m.isMeshStandardMaterial) continue;
          if (!isStainableWeaponMaterial(m)) continue;
          // For very long cylindrical full-length metallic shafts, still allow staining upper portion
          candidates.push({
            mesh,
            mat: m,
            slotIndex: Array.isArray(mesh.material) ? si : -1,
            toRootMat: toRoot.clone(),
            box: tmpBox.clone(),
          });
          // Only grow the tight head bounds with the blade region above cutoff
          const clampedMinY = Math.max(tmpBox.min.y, headCutoffY - 0.04);
          headBox.expandByPoint(new THREE.Vector3(tmpBox.min.x, clampedMinY, tmpBox.min.z));
          headBox.expandByPoint(new THREE.Vector3(tmpBox.max.x, tmpBox.max.y, tmpBox.max.z));
        }
      });
    }

    if (headBox.isEmpty()) {
      this.minY = Math.max(0.08, headCutoffY);
      this.maxY = Math.max(this.minY + 0.25, actualBladeLen);
      this.minZ = -0.05;
      this.maxZ = 0.08;
    } else {
      this.minY = headBox.min.y;
      this.maxY = Math.max(headBox.max.y, this.minY + 0.14);
      const zSpan = Math.max(0.036, headBox.max.z - headBox.min.z);
      this.minZ = headBox.min.z - zSpan * 0.04;
      this.maxZ = headBox.max.z + zSpan * 0.04;
    }

    const maxAbsX = headBox.isEmpty()
      ? 0.025
      : Math.max(0.014, Math.abs(headBox.min.x), Math.abs(headBox.max.x));

    const profileNum =
      this.profile === 'spear'
        ? 1.0
        : this.profile === 'halberd'
          ? 2.0
          : this.profile === 'axe'
            ? 3.0
            : 0.0;

    this.uniforms = {
      uWbTex: { value: this.tex },
      uWbBoundsY: { value: new THREE.Vector2(this.minY, this.maxY) },
      uWbBoundsZ: { value: new THREE.Vector2(this.minZ, this.maxZ) },
      uWbMaxX: { value: maxAbsX },
      uWbActive: { value: 0.0 },
      uWbSeed: { value: seedVal },
      uWbProfile: { value: profileNum },
      uWbSym: { value: this.symEdge ? 1.0 : 0.0 },
    };

    // 2. Clone & patch only the eligible blade/head materials (never mutate shared bank!)
    let coated = 0;
    for (const c of candidates) {
      const cloned = c.mat.clone();
      this.patchMaterial(cloned, c.toRootMat);
      if (c.slotIndex === -1) {
        c.mesh.material = cloned;
      } else {
        const arr = (c.mesh.material as THREE.Material[]).slice();
        arr[c.slotIndex] = cloned;
        c.mesh.material = arr;
      }
      this.ownedMaterials.push(cloned);
      coated++;
    }
    this.coatedMeshCount = coated;
  }

  private patchMaterial(mat: THREE.MeshStandardMaterial, toRootMat: THREE.Matrix4): void {
    const u = this.uniforms;
    const toRootUniform = { value: toRootMat };
    const prevCompile = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => `tk-weapon-blood-v91-${mat.type}`;
    mat.onBeforeCompile = (shader, renderer) => {
      if (prevCompile) prevCompile.call(mat, shader, renderer);
      shader.uniforms.uWbToRoot = toRootUniform;
      shader.uniforms.uWbTex = u.uWbTex;
      shader.uniforms.uWbBoundsY = u.uWbBoundsY;
      shader.uniforms.uWbBoundsZ = u.uWbBoundsZ;
      shader.uniforms.uWbMaxX = u.uWbMaxX;
      shader.uniforms.uWbActive = u.uWbActive;
      shader.uniforms.uWbSeed = u.uWbSeed;
      shader.uniforms.uWbProfile = u.uWbProfile;
      shader.uniforms.uWbSym = u.uWbSym;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform mat4 uWbToRoot;
varying vec3 vWbPos;
varying vec3 vWbNorm;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vWbPos = (uWbToRoot * vec4(transformed, 1.0)).xyz;
vWbNorm = normalize(mat3(uWbToRoot) * objectNormal);`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D uWbTex;
uniform vec2 uWbBoundsY;
uniform vec2 uWbBoundsZ;
uniform float uWbMaxX;
uniform float uWbActive;
uniform float uWbSeed;
uniform float uWbProfile;
uniform float uWbSym;
varying vec3 vWbPos;
varying vec3 vWbNorm;

float wbHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float wbNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = wbHash(i);
  float b = wbHash(i + vec2(1.0, 0.0));
  float c = wbHash(i + vec2(0.0, 1.0));
  float d = wbHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float wbFbm(vec2 p) {
  float v = 0.0;
  v += 0.55 * wbNoise(p);
  v += 0.30 * wbNoise(p * 2.13 + vec2(7.1, 13.7));
  v += 0.15 * wbNoise(p * 4.41 + vec2(19.3, 3.9));
  return v;
}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
float wbWetMask = 0.0;
float wbWetCore = 0.0;
float wbDryMask = 0.0;
float wbThick = 0.0;
float wbBeadRim = 0.0;
vec3 wbWetColor = vec3(0.0);
vec3 wbDryColor = vec3(0.0);
if (uWbActive > 0.004) {
  float spanY = max(0.06, uWbBoundsY.y - uWbBoundsY.x);
  float spanZ = max(0.025, uWbBoundsZ.y - uWbBoundsZ.x);
  float rawV = (vWbPos.y - uWbBoundsY.x) / spanY;
  float rawU = (vWbPos.z - uWbBoundsZ.x) / spanZ;
  if (rawV >= -0.02 && rawV <= 1.03) {
    // Break left/right side symmetry subtly so both blade faces look uniquely organic
    float sideSign = vWbNorm.x >= 0.0 ? 1.0 : -1.0;
    float sideOff = sideSign * 0.045 + uWbSeed * 1.37;
    vec2 nCoord = vec2(vWbPos.z * 36.0 + sideOff * 11.0, vWbPos.y * 22.0 + uWbSeed * 7.3);
    float fbmCoarse = wbFbm(nCoord);
    float fbmFine = wbNoise(nCoord * 3.25 + vec2(sideSign * 5.2, 2.7));
    // Long glossy liquid gravity-drip rivulets running lengthwise along the blade!
    float fbmStreak = wbNoise(vec2(vWbPos.z * 78.0 + sideOff * 9.0, vWbPos.y * 6.8 + fbmCoarse * 1.3));
    // Crisp cellular surface-tension blood droplets clinging near splashed zones
    vec2 cellUv = vec2(vWbPos.z * 58.0 + sideOff * 6.3, vWbPos.y * 34.0 + uWbSeed * 4.1);
    vec2 cellId = floor(cellUv);
    vec2 cellF = fract(cellUv) - 0.5;
    vec2 jitter = vec2(wbHash(cellId) - 0.5, wbHash(cellId + vec2(17.3, 9.1)) - 0.5) * 0.56;
    float dropD = length((cellF - jitter) * vec2(1.0, 0.72));
    float dropRad = 0.14 + 0.16 * wbHash(cellId + vec2(3.7, 29.4));
    float dropBlob = smoothstep(dropRad, dropRad * 0.35, dropD) * step(0.46, wbHash(cellId + vec2(11.1, 5.9)));

    // Wrap around circular/diamond spear cross-sections cleanly using vWbPos.x too
    float xShift = (vWbPos.x / max(0.014, uWbMaxX)) * (uWbProfile > 0.5 && uWbProfile < 1.5 ? 0.16 : 0.04);
    vec2 uvWarp = vec2(
      clamp(rawU + xShift + (fbmCoarse - 0.5) * 0.12 + sideSign * (fbmStreak - 0.5) * 0.055, 0.005, 0.995),
      clamp(rawV + (fbmCoarse - 0.5) * 0.065 + (fbmStreak - 0.5) * 0.065, 0.005, 0.995)
    );

    vec4 wbSamp = texture2D(uWbTex, uvWarp);
    float wetField = wbSamp.r;
    float dryField = wbSamp.g;
    float micro = wbSamp.a;

    // Fade softly right at socket/guard bottom edge so blood never terminates in a razor rectangle
    float guardFade = smoothstep(-0.01, 0.09, rawV);
    // Capillary edge concentration (bevel shoulders & cutting edges hold thick wet liquid beads!)
    float edgeDist = uWbSym > 0.5 ? abs(rawU - 0.5) * 2.0 : rawU;
    float bevelBias = 0.88 + 0.34 * smoothstep(0.50, 0.98, edgeDist);
    float detail = fbmCoarse * 0.48 + fbmFine * 0.24 + fbmStreak * 0.28;

    // Sharp liquid surface-tension boundaries + trailing vertical rivulets + beaded satellite droplets!
    float rivulet = smoothstep(0.42, 0.80, fbmStreak * 0.72 + fbmFine * 0.28);
    float wetVal = wetField * guardFade * bevelBias
      + (detail - 0.48) * 0.34 * smoothstep(0.02, 0.12, wetField)
      + (rivulet - 0.28) * 0.22 * smoothstep(0.04, 0.30, wetField);
    float mainWet = smoothstep(0.11, 0.19, wetVal);
    // Clinging glossy organic satellite droplets strictly OUTSIDE solid pools (no rings/bubbles inside pools!)
    float satDrop = dropBlob * smoothstep(0.03, 0.16, wetField) * (1.0 - mainWet) * guardFade;
    wbWetMask = clamp(max(mainWet, satDrop), 0.0, 1.0);
    wbWetCore = clamp(smoothstep(0.24, 0.62, wetVal) + satDrop * 0.42, 0.0, 1.0);
    // Subtle raised organic meniscus along continuous pool borders & vertical rivulets only (NO geometric circle rings!)
    float poolRim = smoothstep(0.11, 0.18, wetVal) * (1.0 - smoothstep(0.20, 0.34, wetVal));
    wbBeadRim = clamp(poolRim * 0.65 + rivulet * mainWet * 0.38, 0.0, 1.0);

    // Sparse, crisp residual crimson wipe streaks after Chiburi / aging (NEVER a giant muddy brown blanket!)
    float dryStreak = smoothstep(0.42, 0.80, fbmStreak * 0.68 + fbmFine * 0.32);
    float dryVal = dryField * guardFade * (0.68 + 0.44 * dryStreak) * (0.84 + 0.28 * micro)
      + (detail - 0.56) * 0.34 * smoothstep(0.05, 0.18, dryField);
    wbDryMask = smoothstep(0.28, 0.50, dryVal) * 0.68;
    float drySpeck = dropBlob * smoothstep(0.08, 0.28, dryField) * guardFade;
    wbDryMask = clamp(max(wbDryMask, drySpeck * 0.72), 0.0, 0.76);

    // TRUE DEEP GLOSSY ARTERIAL-TO-VENOUS BLOOD RED IN LINEAR SPACE
    // (High R, tiny G, B ≈ 2.0×G — strictly in the sweet spot between rust-brown AND pastel strawberry-pink under ACES Filmic!)
    vec3 colThinDry  = vec3(0.20, 0.0016, 0.0034);
    vec3 colThickDry = vec3(0.068, 0.0007, 0.0015);
    vec3 colWetEdge  = vec3(0.38, 0.0018, 0.0038); // vivid deep arterial crimson where wet film thins over steel
    vec3 colWetPool  = vec3(0.115, 0.0009, 0.0019); // rich glossy dark ruby-oxblood liquid pool

    // Layer 1: delicate translucent wiped/aged ruby-crimson streaks (gleaming forged steel stays clearly legible!)
    wbDryColor = mix(colThinDry, colThickDry, smoothstep(0.28, 0.72, dryVal));
    float dryAlpha = wbDryMask * mix(0.32, 0.66, smoothstep(0.26, 0.68, dryVal));
    diffuseColor.rgb = mix(diffuseColor.rgb, wbDryColor, dryAlpha);

    // Layer 2: fresh glistening liquid crimson blood film, dripping rivulets & pooled beads!
    wbWetColor = mix(colWetEdge, colWetPool, wbWetCore * 0.80);
    float wetAlpha = wbWetMask * mix(0.86, 0.99, wbWetCore);
    diffuseColor.rgb = mix(diffuseColor.rgb, wbWetColor, wetAlpha);

    // Smooth undulating liquid height dome for genuine 3D specular reflection breakup (NO concentric rings!)
    float ripple = fbmCoarse * 0.55 + fbmStreak * 0.45;
    float poolDome = smoothstep(0.10, 0.36, wetVal) * (0.55 + 0.45 * ripple);
    float dropDome = satDrop * smoothstep(dropRad, 0.0, dropD) * 0.85;
    wbThick = clamp(max(poolDome, dropDome) + wbDryMask * 0.06, 0.0, 1.15);
  }
}`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
if (wbDryMask > 0.01) {
  // Semi-glossy residual dried crimson glaze (never chalky dusty mud!)
  roughnessFactor = mix(roughnessFactor, 0.24, wbDryMask * 0.75);
}
if (wbWetMask > 0.01) {
  // Mirror-wet glossy liquid blood film & beads!
  roughnessFactor = mix(roughnessFactor, 0.045, wbWetMask * 0.96);
}`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
if (wbDryMask > 0.01) {
  // Residual ruby stain lets forged steel glint shine through
  metalnessFactor = mix(metalnessFactor, 0.22, wbDryMask * 0.68);
}
if (wbWetMask > 0.01) {
  // Fresh liquid blood behaves as a glossy dielectric liquid coat over steel
  metalnessFactor = mix(metalnessFactor, 0.02, wbWetMask * 0.94);
}`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
{
  // Smooth organic screen-space liquid meniscus derivatives (drives genuine glossy wet reflection ripples!)
  float wbDTx = clamp(dFdx(wbThick), -0.18, 0.18);
  float wbDTy = clamp(dFdy(wbThick), -0.18, 0.18);
  if (wbWetMask > 0.02) {
    vec3 bump = vec3(-wbDTx, -wbDTy, 0.0) * 2.8;
    float bLen = length(normal + bump);
    if (bLen > 0.001) normal = (normal + bump) / bLen;
  }
}`
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
if (wbWetMask > 0.01 || wbDryMask > 0.01) {
  // Optical liquid blood shader: rich jewel-like deep glossy crimson body + crisp narrow wet lacquer specular!
  // Zero frosted white haze, zero polka-dot rings, zero pink blowout, zero brown mud!
  vec3 wbN = normalize(normal);
  vec3 wbV = normalize(vViewPosition);
  float wbNdotV = clamp(dot(wbN, wbV), 0.0, 1.0);
  float wbFres = pow(1.0 - wbNdotV, 4.8);
  vec3 wbRefl = reflect(-wbV, wbN);
  // Two crisp pinpoint overhead sky/sun specular highlights reflecting off the curved liquid normal!
  vec3 wbKeyDir = normalize(vec3(0.32, 0.86, 0.39));
  vec3 wbRimDir = normalize(vec3(-0.48, 0.72, 0.50));
  float wbSpecKey = pow(clamp(dot(wbRefl, wbKeyDir), 0.0, 1.0), 72.0);
  float wbSpecRim = pow(clamp(dot(wbRefl, wbRimDir), 0.0, 1.0), 96.0);
  float wbMeniscus = pow(clamp(dot(wbN, normalize(vec3(0.25, 0.78, 0.57))), 0.0, 1.0), 18.0) * wbBeadRim * 0.24;

  // Strongly suppress blue/grey/white IBL mirror sheet over wet blood so deep crimson body stays 100% rich & saturated!
  reflectedLight.indirectSpecular *= (1.0 - clamp(wbWetMask * 0.86 + wbDryMask * 0.76, 0.0, 0.90));
  reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(0.95, 0.36, 0.42), wbWetMask * 0.78);
  reflectedLight.indirectDiffuse *= (1.0 - clamp(wbWetMask * 0.38 + wbDryMask * 0.30, 0.0, 0.48));

  // Translucent ruby hemoglobin-over-steel bounce so shadowed/backlit faces read rich wet crimson (NEVER black/brown!)
  float wbLit = clamp(reflectedLight.directDiffuse.r * 2.2, 0.0, 1.0);
  float wbShadowLift = mix(1.0, 0.30, wbLit);
  vec3 wbRubyScatter = wbWetColor * (0.28 + 0.20 * (1.0 - wbWetCore)) * wbShadowLift * wbWetMask
                     + wbDryColor * 0.18 * wbShadowLift * wbDryMask * (1.0 - wbWetMask);
  reflectedLight.indirectDiffuse += wbRubyScatter;

  // Taut wet-lacquer specular sparkles (tinted warm ruby-white so mid-tones stay scarlet, ONLY peak pixels gleam white!)
  float wbSharpGlint = wbWetMask * (wbSpecKey * 0.62 + wbSpecRim * 0.44 + wbFres * 0.16);
  reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.46)) * mix(vec3(1.0), vec3(1.12, 0.72, 0.74), wbWetMask * 0.75)
                                + vec3(0.88, 0.08, 0.10) * (wbMeniscus * wbWetMask)
                                + vec3(1.0, 0.88, 0.88) * wbSharpGlint;
}`
        );
    };
    mat.needsUpdate = true;
  }

  /**
   * Stamp fresh irregular blood directly onto the weapon head where an impact happened.
   *
   * @param intensity  0.15 (grazing cut) .. 1.0 (heavy cleave / kill / impale)
   * @param opts       hitFrac (0..1 from guard to tip), edgeSide (+1 = +Z edge, -1 = -Z edge),
   *                   isThrust (piercing drag streak), isKill (heavier pooling + micro-splatter)
   */
  public registerHit(
    intensity: number,
    opts?: { hitFrac?: number; edgeSide?: number; isThrust?: boolean; isKill?: boolean }
  ): void {
    if (this.coatedMeshCount === 0) return;
    const amt = THREE.MathUtils.clamp(intensity, 0.08, 1.0);
    const isThrust = Boolean(opts?.isThrust);
    const isKill = Boolean(opts?.isKill);
    const edgeSide = opts?.edgeSide ?? 1;
    const rng = this.rng;

    const depositBlob = (
      uCenter: number,
      vCenter: number,
      uRad: number,
      vRad: number,
      wetStrength: number,
      dryStrength: number
    ) => {
      const x0 = Math.max(0, Math.floor((uCenter - uRad * 1.45) * (GRID_W - 1)));
      const x1 = Math.min(GRID_W - 1, Math.ceil((uCenter + uRad * 1.45) * (GRID_W - 1)));
      const y0 = Math.max(0, Math.floor((vCenter - vRad * 1.45) * (GRID_H - 1)));
      const y1 = Math.min(GRID_H - 1, Math.ceil((vCenter + vRad * 1.45) * (GRID_H - 1)));
      const invUr = 1 / Math.max(0.012, uRad);
      const invVr = 1 / Math.max(0.012, vRad);
      const skew = (rng() - 0.5) * 0.45;
      for (let y = y0; y <= y1; y++) {
        const v = y / (GRID_H - 1);
        const dv = (v - vCenter) * invVr;
        for (let x = x0; x <= x1; x++) {
          const u = x / (GRID_W - 1);
          const du = (u - uCenter + (v - vCenter) * skew * 0.25) * invUr;
          const idx = y * GRID_W + x;
          const g = this.grain[idx];
          const d2 = du * du + dv * dv * (0.85 + g * 0.35);
          if (d2 >= 1.55) continue;
          const fall = Math.max(0, 1 - d2 / (0.88 + g * 0.62));
          const shape = fall * fall * (0.68 + g * 0.62);
          // Progressive build-up: saturates smoothly below 0.96 so underlying metal stays legible
          const wAdd = wetStrength * shape;
          const dAdd = dryStrength * shape;
          this.wet[idx] = Math.min(0.96, this.wet[idx] + wAdd * (1 - this.wet[idx] * 0.38));
          this.dry[idx] = Math.min(0.84, this.dry[idx] + dAdd * (1 - this.dry[idx] * 0.50));
        }
      }
    };

    const depositStreak = (
      u0: number,
      v0: number,
      u1: number,
      v1: number,
      width: number,
      wetStrength: number,
      dryStrength: number
    ) => {
      const steps = Math.max(5, Math.round(Math.hypot(u1 - u0, v1 - v0) * 52));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const jitterU = (rng() - 0.5) * width * 0.7;
        const jitterV = (rng() - 0.5) * 0.018;
        const taper = (1 - t * 0.58) * (0.65 + 0.55 * rng());
        depositBlob(
          u0 + (u1 - u0) * t + jitterU,
          v0 + (v1 - v0) * t + jitterV,
          width * (0.7 + 0.45 * (1 - t)),
          width * 1.15,
          wetStrength * taper,
          dryStrength * taper
        );
      }
    };

    // Fresh hits deposit rich glossy WET liquid blood with crisp drips & minimal instant dry haze
    const baseWet = (0.56 + amt * 0.44) * (isKill ? 1.24 : 1.0);
    const baseDry = (0.025 + amt * 0.055) * (isKill ? 1.20 : 1.0);

    if (this.profile === 'spear' || (isThrust && this.profile === 'halberd')) {
      // SPEAR: concentrated diamond-tip coat + longitudinal insertion/extraction drag lines
      const depth = THREE.MathUtils.clamp(0.46 - amt * 0.24 - (isKill ? 0.10 : 0) + (rng() - 0.5) * 0.10, 0.14, 0.72);
      depositBlob(0.5 + (rng() - 0.5) * 0.16, 0.88 - rng() * 0.08, 0.42, 0.18 + amt * 0.08, baseWet * 0.95, baseDry * 0.9);
      const streakCount = isKill ? 5 : 3;
      for (let i = 0; i < streakCount; i++) {
        const uS = 0.22 + rng() * 0.56;
        const vTop = 0.80 + rng() * 0.18;
        const vBot = Math.max(0.08, depth + (rng() - 0.35) * 0.22);
        depositStreak(uS, vTop, uS + (rng() - 0.5) * 0.12, vBot, 0.07 + rng() * 0.055, baseWet * 0.68, baseDry * 0.62);
      }
      // Fine droplets spattered lower near spearhead socket
      const specks = isKill ? 6 : 3;
      for (let i = 0; i < specks; i++) {
        depositBlob(0.15 + rng() * 0.70, 0.14 + rng() * 0.42, 0.05 + rng() * 0.05, 0.03 + rng() * 0.04, baseWet * 0.42, baseDry * 0.55);
      }
    } else if (this.profile === 'halberd') {
      // FANGTIAN HALBERD: asymmetric twin crescent ear blades (u ~ 0.08 or 0.92, v ~ 0.25..0.68) + central spire tip
      const useFrontEar = edgeSide >= 0 ? rng() < 0.78 : rng() < 0.22;
      const earU = useFrontEar ? 0.86 + rng() * 0.10 : 0.06 + rng() * 0.10;
      const earV = THREE.MathUtils.clamp(opts?.hitFrac ?? (0.34 + rng() * 0.26), 0.16, 0.72);
      // Sweeping smear curving along crescent belly inward toward socket
      depositBlob(earU, earV, 0.18 + amt * 0.08, 0.14 + amt * 0.07, baseWet * 0.95, baseDry * 0.85);
      depositStreak(
        earU,
        earV + 0.08,
        useFrontEar ? earU - (0.24 + rng() * 0.18) : earU + (0.24 + rng() * 0.18),
        earV - 0.12 - rng() * 0.08,
        0.068,
        baseWet * 0.62,
        baseDry * 0.65
      );
      // Secondary drag along spearhead or opposite horn on wide cleave
      if (amt > 0.42 || isKill) {
        depositStreak(0.5 + (useFrontEar ? 0.09 : -0.09), 0.90, 0.48, 0.58 + rng() * 0.12, 0.085, baseWet * 0.56, baseDry * 0.52);
      }
      for (let i = 0; i < (isKill ? 6 : 3); i++) {
        depositBlob(
          useFrontEar ? 0.52 + rng() * 0.44 : 0.04 + rng() * 0.44,
          0.14 + rng() * 0.76,
          0.045 + rng() * 0.04,
          0.03 + rng() * 0.035,
          baseWet * 0.40,
          baseDry * 0.52
        );
      }
    } else if (this.profile === 'axe') {
      // WAR AXE: heavy curved fan-shaped pooling along forward cutting bit (+Z) + cheek flecks
      const hitU = this.symEdge && edgeSide < 0 ? 0.10 + rng() * 0.08 : 0.84 + rng() * 0.12;
      const hitV = THREE.MathUtils.clamp(opts?.hitFrac ?? (0.50 + rng() * 0.28), 0.24, 0.88);
      depositBlob(hitU, hitV, 0.20 + amt * 0.10, 0.18 + amt * 0.10, baseWet * 0.96, baseDry * 0.92);
      // Diagonal fan drag arcs across the broad axe cheek
      const fanCount = isKill ? 4 : 2;
      for (let i = 0; i < fanCount; i++) {
        const sv = hitV + (rng() - 0.5) * 0.26;
        const endU = hitU > 0.5 ? hitU - (0.24 + rng() * 0.30) : hitU + (0.24 + rng() * 0.30);
        depositStreak(hitU, sv, endU, sv + (rng() - 0.5) * 0.18, 0.075 + rng() * 0.04, baseWet * 0.58, baseDry * 0.64);
      }
      for (let i = 0; i < (isKill ? 7 : 4); i++) {
        depositBlob(0.28 + rng() * 0.66, 0.20 + rng() * 0.70, 0.04 + rng() * 0.045, 0.035 + rng() * 0.04, baseWet * 0.36, baseDry * 0.54);
      }
    } else {
      // BLADE / SWORD / GUANDAO: hugging the cutting edge (+Z, or both edges if symmetric Han Jian)
      // with swept irregular arcs pulling back partway across the bevel face (spine stays metallic!)
      const useRear = this.symEdge && edgeSide < 0;
      const edgeU = useRear ? 0.08 + rng() * 0.08 : 0.84 + rng() * 0.13;
      const hitV = THREE.MathUtils.clamp(
        opts?.hitFrac ?? (isThrust ? 0.84 + rng() * 0.10 : 0.42 + rng() * 0.42),
        0.18,
        0.95
      );
      if (isThrust) {
        depositBlob(0.5 + (useRear ? -0.14 : 0.14), 0.89, 0.32, 0.14, baseWet * 0.92, baseDry * 0.82);
        depositStreak(edgeU, 0.94, 0.55 + (rng() - 0.5) * 0.25, Math.max(0.26, hitV - 0.32), 0.075, baseWet * 0.65, baseDry * 0.6);
      } else {
        // Primary irregular contact zone along cutting edge
        depositBlob(edgeU, hitV, 0.19 + amt * 0.10, 0.13 + amt * 0.09, baseWet * 0.94, baseDry * 0.82);
        // Secondary satellite wipe along edge arc
        const v2 = THREE.MathUtils.clamp(hitV + (rng() > 0.5 ? 1 : -1) * (0.12 + rng() * 0.14), 0.18, 0.94);
        depositBlob(edgeU, v2, 0.14 + amt * 0.07, 0.09 + amt * 0.06, baseWet * 0.72, baseDry * 0.68);
        // Swept oblique drag streaks pulling partway across the flat face toward the fuller/spine
        const drags = isKill ? 4 : 2;
        for (let i = 0; i < drags; i++) {
          const dvStart = THREE.MathUtils.clamp(hitV + (rng() - 0.5) * 0.24, 0.16, 0.95);
          const pull = 0.24 + rng() * 0.34;
          const endU = useRear ? Math.min(0.76, edgeU + pull) : Math.max(0.20, edgeU - pull);
          const endV = THREE.MathUtils.clamp(dvStart - 0.05 + (rng() - 0.5) * 0.12, 0.10, 0.96);
          depositStreak(edgeU, dvStart, endU, endV, 0.052 + rng() * 0.036, baseWet * 0.56, baseDry * 0.58);
        }
        // Fine irregular splatter flecks on mid-face (never uniform paint!)
        for (let i = 0; i < (isKill ? 6 : 3); i++) {
          const fu = useRear ? 0.18 + rng() * 0.58 : 0.22 + rng() * 0.66;
          const fv = 0.16 + rng() * 0.78;
          depositBlob(fu, fv, 0.036 + rng() * 0.038, 0.024 + rng() * 0.028, baseWet * 0.36, baseDry * 0.48);
        }
      }
    }

    this.hasActiveWet = true;
    this.dirtyTex = true;
    this.syncTextureToGPU();
  }

  /**
   * Backward-compatible level setter used by Chiburi wipes or QA scenarios.
   * Gently deposits/reduces blood without ever painting a flat red sheet.
   */
  public setBloodLevel(level: number): void {
    const target = THREE.MathUtils.clamp(level, 0, 1);
    if (target <= 0.005) {
      this.reset();
      return;
    }
    const cur = this.getCoatingLevel();
    if (target > cur + 0.05) {
      const steps = Math.min(5, Math.ceil((target - cur) / 0.18));
      for (let i = 0; i < steps; i++) {
        this.registerHit(0.32 + target * 0.45, {
          hitFrac: 0.32 + this.rng() * 0.56,
          edgeSide: this.symEdge && i % 2 === 1 ? -1 : 1,
          isKill: target > 0.65,
        });
      }
    } else if (target < cur - 0.04) {
      const ratio = target / Math.max(0.05, cur);
      for (let i = 0; i < CELL_COUNT; i++) {
        this.wet[i] *= ratio;
        // Preserve aged dried patina even after wiping wet blood!
        this.dry[i] *= Math.max(0.58, ratio * 0.85 + 0.15);
      }
      this.dirtyTex = true;
      this.syncTextureToGPU();
    }
  }

  /**
   * High-speed Chiburi / wrist-flick blood fling: strips most mobile wet film
   * while leaving authentic dried dark battle patina along the blade!
   */
  public flingOff(strength = 0.72): number {
    const s = THREE.MathUtils.clamp(strength, 0.1, 0.95);
    let removed = 0;
    for (let i = 0; i < CELL_COUNT; i++) {
      const w = this.wet[i];
      if (w > 0.02) {
        // Thick fluid shears cleanly off polished steel during Chiburi, leaving only sparse wispy ruby streaks & edge beads!
        const shedFrac = Math.min(0.985, s * (1.04 + this.grain[i] * 0.24));
        const clamped = Math.min(w, w * shedFrac);
        this.wet[i] = w - clamped;
        this.dry[i] = Math.min(0.46, this.dry[i] + clamped * 0.045);
        removed += clamped;
      }
    }
    if (removed > 0.001) {
      this.flingsEmitted++;
      this.dirtyTex = true;
      this.syncTextureToGPU();
    }
    return removed / CELL_COUNT;
  }

  /** Clear 100% spotless (new battle or freshly forged weapon) */
  public reset(): void {
    this.wet.fill(0);
    this.wetNext.fill(0);
    this.dry.fill(0);
    this.hasActiveWet = false;
    this.wetMax = 0;
    this.dryMax = 0;
    this.wetAvg = 0;
    this.dryAvg = 0;
    this.hasPrevMotion = false;
    this.uniforms.uWbActive.value = 0.0;
    for (let i = 0; i < CELL_COUNT; i++) {
      this.texData[i * 4] = 0;
      this.texData[i * 4 + 1] = 0;
      this.texData[i * 4 + 2] = 0;
    }
    this.tex.needsUpdate = true;
    this.dirtyTex = false;
  }

  public getCoatingLevel(): number {
    return THREE.MathUtils.clamp(this.wetAvg * 3.6 + this.dryAvg * 0.95, 0, 1);
  }

  public getWetAvg(): number {
    return this.wetAvg;
  }

  public getStats(): WeaponBloodStats {
    return {
      profile: this.profile,
      wetAvg: Number(this.wetAvg.toFixed(4)),
      dryAvg: Number(this.dryAvg.toFixed(4)),
      wetMax: Number(this.wetMax.toFixed(4)),
      dryMax: Number(this.dryMax.toFixed(4)),
      coatedMeshCount: this.coatedMeshCount,
      dropsEmitted: this.dropsEmitted,
      flingsEmitted: this.flingsEmitted,
    };
  }

  /**
   * Step surface fluid advection, gravity rivulets, rotational centrifugal creep,
   * wet→dry coagulation, and inertial edge droplet detachment.
   */
  public update(
    dt: number,
    swingSpeed: number,
    onEmitDrop?: (ev: WeaponBloodDropEvent) => void
  ): void {
    if (this.coatedMeshCount === 0 || !Number.isFinite(dt) || dt <= 0) return;
    if (!this.hasActiveWet) {
      this.hasPrevMotion = false;
      if (this.dirtyTex) this.syncTextureToGPU();
      return;
    }

    const safeDt = Math.min(0.06, dt);
    this.dripCooldown = Math.max(0, this.dripCooldown - safeDt);
    this.flingCooldown = Math.max(0, this.flingCooldown - safeDt);

    // Lightweight mode for distant NPC hero weapons: just coagulate slowly without full 2D fluid grid
    if (this.isHeroLight) {
      this.simAccum += safeDt;
      if (this.simAccum < 0.25) return;
      const step = this.simAccum;
      this.simAccum = 0;
      let anyWet = false;
      for (let i = 0; i < CELL_COUNT; i++) {
        const w = this.wet[i];
        if (w > 0.01) {
          const dryRate = w * Math.min(0.25, step * 0.045);
          this.wet[i] = w - dryRate;
          this.dry[i] = Math.min(0.78, this.dry[i] + dryRate * 0.62);
          if (this.wet[i] > 0.015) anyWet = true;
        }
      }
      this.hasActiveWet = anyWet;
      this.syncTextureToGPU();
      return;
    }

    // Measure true world-space linear acceleration & angular speed of weapon root
    this.root.matrixWorld.decompose(_curRootPos, _curRootQuat, _curRootScale);
    let angSpeed = 0;
    _accelW.set(0, 0, 0);
    _velW.set(0, 0, 0);

    if (this.hasPrevMotion && safeDt > 1e-4) {
      _velW.subVectors(_curRootPos, this.prevPos).divideScalar(safeDt);
      _accelW.subVectors(_velW, this.prevVel).divideScalar(safeDt);
      // Clamp sudden teleport/camera resets so blood never jumps absurdly in one frame
      const aLen = _accelW.length();
      if (aLen > 55) _accelW.multiplyScalar(55 / aLen);

      _deltaQuat.copy(this.prevQuat).invert().multiply(_curRootQuat);
      const wClamped = THREE.MathUtils.clamp(Math.abs(_deltaQuat.w), 0, 1);
      const angle = 2 * Math.acos(wClamped);
      angSpeed = Math.min(26, angle / safeDt);
      const s = Math.sqrt(Math.max(0, 1 - wClamped * wClamped));
      if (s > 1e-4) {
        _axis.set(_deltaQuat.x / s, _deltaQuat.y / s, _deltaQuat.z / s);
        if (_deltaQuat.w < 0) _axis.negate();
      } else {
        _axis.set(0, 0, 1);
      }
    }
    this.prevPos.copy(_curRootPos);
    this.prevVel.copy(_velW);
    this.prevQuat.copy(_curRootQuat);
    this.hasPrevMotion = true;

    this.simAccum += safeDt;
    if (this.simAccum < SIM_STEP) return;
    const step = Math.min(0.08, this.simAccum);
    this.simAccum = 0;

    // Effective apparent force on liquid film in weapon-local coordinates:
    //   F_local = R^-1 * (gravity - linearAccel)
    _forceW.copy(_gravityW).addScaledVector(_accelW, -0.34);
    _invQuat.copy(_curRootQuat).invert();
    _forceL.copy(_forceW).applyQuaternion(_invQuat);

    // Combine real angular speed with blade physics tipSpeed for crisp visual coupling
    const effSwing = Math.max(swingSpeed, angSpeed * 0.65);
    const centrifugalY = Math.min(24, effSwing * effSwing * 0.16);
    // Tangential swipe inertia shear across Z chord during fast cuts
    const swipeShearZ = THREE.MathUtils.clamp(-_axis.x * angSpeed * 0.55, -12, 12);

    const flowU = THREE.MathUtils.clamp((_forceL.z + swipeShearZ) * 0.036, -0.44, 0.44);
    const flowVBase = THREE.MathUtils.clamp(_forceL.y * 0.022, -0.32, 0.32);
    const flowVCent = THREE.MathUtils.clamp(centrifugalY * 0.024, 0, 0.48);

    const wet = this.wet;
    const next = this.wetNext;
    const dry = this.dry;
    const grain = this.grain;
    next.fill(0);

    // Slow coagulation: fresh pools stay gleaming, wet & dripping for ~90s so the player clearly sees liquid blood!
    const dryFrac = Math.min(0.03, step * 0.0065);
    // Surface tension threshold: only pools thicker than this actively creep on their own
    const tensionBase = effSwing > 6.8 ? 0.14 : 0.24;

    let shedMass = 0;
    let shedUSum = 0;
    let shedVSum = 0;

    for (let y = 0; y < GRID_H; y++) {
      const vNorm = y / (GRID_H - 1);
      // Centrifugal push grows linearly with radius toward blade tip!
      const vStep = THREE.MathUtils.clamp(flowVBase + flowVCent * (0.25 + vNorm * 0.95), -0.52, 0.62);
      const row = y * GRID_W;

      for (let x = 0; x < GRID_W; x++) {
        const idx = row + x;
        const w = wet[idx];
        if (w < 0.004) continue;

        // Slowly precipitate subtle deep-crimson residual trace underneath thick liquid
        const coag = w * dryFrac * (0.7 + grain[idx] * 0.6);
        const rem = w - coag;
        if (coag > 0) {
          dry[idx] = Math.min(0.58, dry[idx] + coag * 0.42);
        }

        // Only excess mobile liquid above capillary adhesion flows across neighboring texels
        const cap = tensionBase * (0.65 + (1 - grain[idx]) * 0.72);
        if (rem <= cap) {
          next[idx] += rem;
          continue;
        }

        const mobile = rem - cap;
        const moveRatio = Math.min(0.76, (Math.abs(flowU) + Math.abs(vStep)) * (0.55 + grain[idx] * 0.85) * (step / SIM_STEP));
        const flowing = mobile * moveRatio;
        next[idx] += rem - flowing;

        // Leave a very subtle glistening trail behind fast-moving rivulets
        if (flowing > 0.015) {
          dry[idx] = Math.min(0.76, dry[idx] + flowing * 0.032);
        }

        // Split flow along U (chord) and V (length)
        const absU = Math.abs(flowU);
        const absV = Math.abs(vStep);
        const mag = absU + absV;
        if (mag < 1e-4) {
          next[idx] += flowing;
          continue;
        }
        const fU = flowing * (absU / mag);
        const fV = flowing * (absV / mag);

        const nx = x + (flowU >= 0 ? 1 : -1);
        const ny = y + (vStep >= 0 ? 1 : -1);

        if (nx >= 0 && nx < GRID_W) {
          next[row + nx] += fU;
        } else if (effSwing > 8.6) {
          // Detaches cleanly off the cutting edge only on very sharp whip swings (keeps rich wet edge beads in normal play!)
          const detach = fU * Math.min(0.55, (effSwing - 8.2) * 0.09);
          next[idx] += fU - detach;
          shedMass += detach;
          shedUSum += detach * (nx >= GRID_W ? 1 : 0);
          shedVSum += detach * vNorm;
        } else {
          // Beads thickly along the cutting edge without vanishing!
          next[idx] += fU * 0.99;
        }

        if (ny >= 0 && ny < GRID_H) {
          next[ny * GRID_W + x] += fV;
        } else if (ny >= GRID_H && effSwing > 7.8) {
          // Flung off the blade tip by strong centrifugal inertia!
          const detach = fV * Math.min(0.58, (effSwing - 7.4) * 0.10);
          next[idx] += fV - detach;
          shedMass += detach;
          shedUSum += detach * (x / (GRID_W - 1));
          shedVSum += detach * 0.98;
        } else {
          next[idx] += fV * 0.985;
        }
      }
    }

    // Clamp & copy next -> wet
    for (let i = 0; i < CELL_COUNT; i++) {
      wet[i] = Math.min(0.98, next[i]);
    }

    this.syncTextureToGPU();

    // Emit physical detached blood droplets at exact weapon edge/tip world point!
    if (onEmitDrop) {
      if (shedMass > 0.032 && effSwing > 8.0 && this.flingCooldown <= 0) {
        this.flingCooldown = effSwing > 11.5 ? 0.045 : 0.085;
        const uEmit = shedUSum / shedMass;
        const vEmit = shedVSum / shedMass;
        _dropLocal.set(
          (this.rng() - 0.5) * 0.012,
          THREE.MathUtils.lerp(this.minY, this.maxY, vEmit),
          THREE.MathUtils.lerp(this.minZ, this.maxZ, uEmit)
        );
        _dropWorld.copy(_dropLocal).applyMatrix4(this.root.matrixWorld);
        _tipDirL.set((this.rng() - 0.5) * 0.3, 0.72, (uEmit - 0.5) * 1.1).normalize();
        _tangVelL.copy(_tipDirL).multiplyScalar(2.4 + Math.min(5.5, effSwing * 0.45));
        _dropVelW.copy(_tangVelL).applyQuaternion(_curRootQuat).addScaledVector(_velW, 0.35);
        this.dropsEmitted++;
        onEmitDrop({
          position: _dropWorld.clone(),
          velocity: _dropVelW.clone(),
          isFling: true,
          splatGround: shedMass > 0.09,
        });
      } else if (this.wetMax > 0.28 && this.wetAvg > 0.025 && effSwing < 3.6 && this.dripCooldown <= 0) {
        // Stationary gravity drip from the lowest wet portion of the blade!
        this.dripCooldown = THREE.MathUtils.clamp(1.15 - this.wetAvg * 2.8, 0.30, 1.05) * (0.75 + this.rng() * 0.5);
        const lowV = _forceL.y < 0 ? 0.16 + this.rng() * 0.30 : 0.78 + this.rng() * 0.20;
        const lowU = this.symEdge ? 0.3 + this.rng() * 0.4 : 0.85;
        _dropLocal.set(
          0,
          THREE.MathUtils.lerp(this.minY, this.maxY, lowV),
          THREE.MathUtils.lerp(this.minZ, this.maxZ, lowU)
        );
        _dropWorld.copy(_dropLocal).applyMatrix4(this.root.matrixWorld);
        this.dropsEmitted++;
        onEmitDrop({
          position: _dropWorld.clone(),
          velocity: new THREE.Vector3((this.rng() - 0.5) * 0.18, -0.55 - this.rng() * 0.35, (this.rng() - 0.5) * 0.18),
          isFling: false,
          splatGround: true,
        });
      }
    }
  }

  /** Exact blade/head Y-span in weapon-root coordinates (auto-measured from coated meshes). */
  public getHeadBoundsY(): [number, number] {
    return [this.minY, this.maxY];
  }

  private syncTextureToGPU(): void {
    const data = this.texData;
    const wet = this.wet;
    const dry = this.dry;
    let wMax = 0;
    let dMax = 0;
    let wSum = 0;
    let dSum = 0;

    for (let i = 0; i < CELL_COUNT; i++) {
      const w = wet[i];
      const d = dry[i];
      if (w > wMax) wMax = w;
      if (d > dMax) dMax = d;
      wSum += w;
      dSum += d;
      const o = i * 4;
      data[o] = Math.min(255, Math.round(w * 255));
      data[o + 1] = Math.min(255, Math.round(d * 255));
      data[o + 2] = w > 0.08 ? Math.min(255, Math.round((w / (w + d + 0.05)) * 255)) : 0;
    }

    this.wetMax = wMax;
    this.dryMax = dMax;
    this.wetAvg = wSum / CELL_COUNT;
    this.dryAvg = dSum / CELL_COUNT;
    this.hasActiveWet = wMax > 0.014;
    this.uniforms.uWbActive.value = wMax > 0.008 || dMax > 0.008 ? 1.0 : 0.0;
    this.tex.needsUpdate = true;
    this.dirtyTex = false;
  }

  public dispose(): void {
    this.tex.dispose();
    for (const m of this.ownedMaterials) {
      m.dispose();
    }
    this.ownedMaterials.length = 0;
  }
}
