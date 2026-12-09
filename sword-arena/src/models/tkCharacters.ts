import * as THREE from 'three';
import { heightToNormalTexture } from '../scene/humanMaterials.ts';
import type { HeroVisualProfile } from '../data/threeKingdoms.ts';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';
import { createTKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';
import type { TKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';
import { dedupeMaterials, mergeRigidPivotByMaterial } from '../render/staticBatch.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  HeroDamageController,
  getQuiltedLeatherLinerTextures,
  getWovenLinenTunicTextures,
} from '../fx/characterDamageSystem.ts';
import type { HeroDamageStats } from '../fx/characterDamageSystem.ts';

/**
 * Realistic, heavily textured, anatomically proportioned Three Kingdoms
 * Hero Generals (zero smooth Lego capsules, zero ping-pong-ball shoulders!).
 *
 * Sculpt language modeled after Total War: Three Kingdoms (Mauro Bonelli's
 * Guan Yu & Lulu Zhang's Lu Bu): weathered Han iron/silver/bronze lamellar
 * armor (札甲 / 鱼鳞甲 / 板链甲), sculpted beast-head shoulder devourers (兽面吞头),
 * asymmetric embroidered silk robes (云纹战袍), braised crimson war sashes (勒甲绦),
 * upturned iron-toed Han war boots, and sculpted East-Asian faces with
 * multi-strand flowing beards.
 */

export type ArmorZoneId = 'helm' | 'cuirass' | 'rPauldron' | 'lPauldron';

/**
 * Material for the far-field silhouette proxy (one draw call per general). Deliberately cheap and
 * UNLIT-ish: at the distance the proxy kicks in a whole general is 8–12 px tall, so the only thing
 * that survives is the colour blocking, which is baked into vertex colours. Plain Lambert keeps the
 * sun/shadow response of the surrounding scene without a PBR lobe nobody can see.
 */
export const PROXY_MATERIAL = new THREE.MeshStandardMaterial({
  vertexColors: true,
  // Matches the hero-material average: polished iron with cloth. Keeps the proxy's response to the
  // scene's sun/env identical in *tone* to the real rig, so a general does not change brightness or
  // colour when it crosses the tier-2 threshold.
  roughness: 0.62,
  metalness: 0.35,
});

/**
 * Average colour of a texture, cached per texture. Almost every hero material carries its albedo in
 * the map and leaves `material.color` white, so baking the base colour alone would paint a general
 * light grey at distance instead of iron-black. Averaging an 8×8 downsample is far cheaper than it
 * sounds and only ever runs once per texture.
 */
const avgMapColorCache = new Map<string, THREE.Color>();
function averageMapColor(map: THREE.Texture | null | undefined): THREE.Color | null {
  const img = map?.image as (CanvasImageSource & { width?: number; height?: number }) | undefined;
  if (!map || !img) return null;
  const cached = avgMapColorCache.get(map.uuid);
  if (cached) return cached;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, 8, 8);
    const px = ctx.getImageData(0, 0, 8, 8).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < px.length; i += 4) {
      r += px[i];
      g += px[i + 1];
      b += px[i + 2];
    }
    const n = px.length / 4;
    // Sampled texels are sRGB-encoded; three stores vertex colours in linear space.
    const col = new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
    avgMapColorCache.set(map.uuid, col);
    return col;
  } catch {
    return null;
  }
}

export interface HeroCharacterRig {
  root: THREE.Group;
  profile: HeroVisualProfile;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  rShoulder: THREE.Group;
  rElbow: THREE.Group;
  lShoulder: THREE.Group;
  lElbow: THREE.Group;
  rHip: THREE.Group;
  rKnee: THREE.Group;
  lHip: THREE.Group;
  lKnee: THREE.Group;
  capePivot: THREE.Group;
  beardPivot: THREE.Group | null;
  featherPivots: THREE.Group[];
  weapon: TKWeaponRig;
  armorZones: Record<ArmorZoneId, THREE.Group>;
  /** World-space anchor for telegraph spark glint near weapon head */
  telegraphGlint: THREE.Mesh;
  /** Soft ground contact shadow disc */
  shadowDisc: THREE.Mesh;
  /** Subtle crimson/elemental eye ember glow (e.g. Lu Bu Phase 3 Demon God!) */
  setEyeGlow(amount: number, colorHex?: number): void;
  /** Update cloth cape, beard, feathers, subtle breathing */
  animateSecondary(t: number, moveSpeed: number, swingVel: number): void;
  /**
   * Screen-space LOD. 0 = full detail (default), 1 = drop sub-pixel micro-pieces (plumes,
   * beard flutter, break-reveal liners), 2 = silhouette only (also drops the cape).
   * Only ever hides things that are smaller than a pixel at the distance that triggers the tier.
   */
  setLodTier(tier: number): void;
  /** Visibly shatter an armor piece & reveal layered under-armor lining */
  breakArmorZone(zone: ArmorZoneId): THREE.Vector3;
  /** V9.0 Apply progressive, event-driven localized battle stain (face + body/armor/lining) */
  applyDamageStain(opts: {
    zone: ArmorZoneId;
    hpRatioAfter: number;
    severity: number;
    localX?: number;
    localY?: number;
    localZ?: number;
    isArrow?: boolean;
    brokeZone?: boolean;
  }): void;
  /** Inspect persistent damage state for QA */
  getDamageStats(): HeroDamageStats;
  dispose(): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function rnd(s: number): number {
  const x = Math.sin(s * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Cache painted 512x512 face PBR maps per hero id so switching/restarting battles skips redundant Sobel normal builds. */
const cachedHeroFaceTex = new Map<string, {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}>();

/** Smooth C1 polynomial maximum — rounds off the submental plane smoothly without sharp kinks or concave undershoot. */
function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

/** Paints a high-res 512x512 weathered East-Asian warrior face texture (albedo + pore/wrinkle normal) */
function createHeroFaceTextures(profile: HeroVisualProfile): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const hit = cachedHeroFaceTex.get(profile.id);
  if (hit) return hit;

  const W = 512;
  const H = 512;
  const [ac, ax] = makeCanvas(W, H);
  const [hc, hx] = makeCanvas(W, H);
  const [rc, rx] = makeCanvas(W, H);

  const [br, bg, bb] = profile.skinBase;
  const [fr, fg, fb] = profile.skinFlush;

  // Base warm weathered skin
  ax.fillStyle = `rgb(${br},${bg},${bb})`;
  ax.fillRect(0, 0, W, H);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, W, H);
  rx.fillStyle = '#a8a8a8';
  rx.fillRect(0, 0, W, H);

  const archetype = getFaceArchetype(profile.id);
  const isSharp = archetype === 'handsome_sharp';

  // Subtle organic skin mottling (ultra-smooth youthful complexion for handsome_sharp like DW Origins Zhao Yun!)
  const mottleMul = isSharp ? 0.28 : 1.0;
  for (let i = 0; i < 190; i++) {
    const x = rnd(i * 3.1 + 1) * W;
    const y = rnd(i * 4.7 + 2) * H;
    const rad = 10 + rnd(i * 2.3) * 42;
    const g = ax.createRadialGradient(x, y, 0, x, y, rad);
    const warm = rnd(i * 7.1) > 0.45;
    g.addColorStop(
      0,
      warm
        ? `rgba(${fr},${fg},${fb},${(0.13 * mottleMul).toFixed(3)})`
        : `rgba(${Math.max(20, br - 42)},${Math.max(16, bg - 36)},${Math.max(12, bb - 30)},${(0.12 * mottleMul).toFixed(3)})`
    );
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ax.fillStyle = g;
    ax.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // UV convention: u = 0.5 is center front of face (+Z); v=0 top of head, v=1 bottom of chin
  // Cheek & nose-bridge crimson/bronze warmth (especially iconic on Guan Yu!)
  const paintBlush = (u: number, v: number, rxR: number, ryR: number, alpha: number, rgb = [fr, fg, fb]) => {
    const cx = u * W;
    const cy = v * H;
    ax.save();
    ax.translate(cx, cy);
    ax.scale(1, ryR / rxR);
    const g = ax.createRadialGradient(0, 0, 0, 0, 0, rxR * W);
    g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`);
    g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
    ax.fillStyle = g;
    ax.beginPath();
    ax.arc(0, 0, rxR * W, 0, Math.PI * 2);
    ax.fill();
    ax.restore();
  };

  const hiR = Math.min(255, br + 26);
  const hiG = Math.min(255, bg + 21);
  const hiB = Math.min(255, bb + 16);

  // Subtle cheekbone & nose crimson/bronze vitality (soft healthy youthful glow on Zhao Yun; iconic jujube-red on Guan Yu!)
  paintBlush(0.415, 0.56, 0.068, 0.048, isSharp ? 0.16 : 0.34);
  paintBlush(0.585, 0.56, 0.068, 0.048, isSharp ? 0.16 : 0.34);
  paintBlush(0.50, 0.58, 0.045, 0.065, isSharp ? 0.10 : 0.24);

  // ASARO HARD-PLANE HIGHLIGHT FACETS (soft seamless youthful modeling on handsome_sharp!)
  paintBlush(0.50, 0.37, 0.095, 0.042, isSharp ? 0.24 : 0.32, [hiR, hiG, hiB]);
  paintBlush(0.50, 0.535, 0.014, 0.068, isSharp ? 0.28 : 0.32, [hiR, hiG, hiB]); // sleek dorsal nose bridge
  paintBlush(0.50, 0.594, 0.020, 0.015, isSharp ? 0.30 : 0.36, [hiR, hiG, hiB]); // refined nose tip
  paintBlush(0.415, 0.555, 0.052, 0.028, isSharp ? 0.20 : 0.28, [hiR, hiG, hiB]); // smooth youthful cheeks
  paintBlush(0.585, 0.555, 0.052, 0.028, isSharp ? 0.20 : 0.28, [hiR, hiG, hiB]);
  paintBlush(0.50, isSharp ? 0.778 : 0.782, isSharp ? 0.052 : 0.046, 0.026, isSharp ? 0.22 : 0.30, [hiR, hiG, hiB]);
  if (isSharp) {
    // Soft luminous lower-cheek fill so jaw looks full, healthy, and youthful (NOT gaunt/sunken!)
    paintBlush(0.425, 0.735, 0.056, 0.036, 0.16, [hiR, hiG, hiB]);
    paintBlush(0.575, 0.735, 0.056, 0.036, 0.16, [hiR, hiG, hiB]);
  }

  // Soft sculpted orbital eye-socket & under-brow AO (paired with real 3D brow shelf & curved eyelids!)
  paintBlush(0.436, 0.488, 0.050, 0.026, isSharp ? 0.25 : 0.30, [48, 28, 22]);
  paintBlush(0.564, 0.488, 0.050, 0.026, isSharp ? 0.25 : 0.30, [48, 28, 22]);
  // Soft tapered shadow sidewalls flanking nose bridge (eliminates harsh vertical charcoal bars!)
  paintBlush(isSharp ? 0.481 : 0.474, 0.545, isSharp ? 0.010 : 0.014, 0.056, isSharp ? 0.12 : 0.22, [68, 44, 34]);
  paintBlush(isSharp ? 0.519 : 0.526, 0.545, isSharp ? 0.010 : 0.014, 0.056, isSharp ? 0.12 : 0.22, [68, 44, 34]);
  // Clean delicate under-nose septum shadow & refined small oval nostrils on Zhao Yun
  paintBlush(0.50, isSharp ? 0.618 : 0.624, isSharp ? 0.020 : 0.030, isSharp ? 0.0075 : 0.010, isSharp ? 0.22 : 0.42, [58, 34, 26]);
  ax.fillStyle = isSharp ? 'rgba(46,26,20,0.48)' : 'rgba(28,15,12,0.70)';
  for (const side of [-1, 1]) {
    ax.beginPath();
    ax.ellipse(
      (0.5 + side * (isSharp ? 0.0105 : 0.014)) * W,
      (isSharp ? 0.614 : 0.619) * H,
      (isSharp ? 0.0046 : 0.0068) * W,
      (isSharp ? 0.0024 : 0.0034) * H,
      side * -0.22,
      0,
      Math.PI * 2
    );
    ax.fill();
  }

  // Soft warm youthful cheek contour (ZERO dark gaunt cheek hollow shadows on Zhao Yun!)
  const cheekShadowA = archetype === 'fierce_hawk' ? 0.32 : isSharp ? 0.05 : 0.24;
  paintBlush(0.346, 0.635, 0.064, 0.095, cheekShadowA, [48, 30, 22]);
  paintBlush(0.654, 0.635, 0.064, 0.095, cheekShadowA, [48, 30, 22]);
  paintBlush(0.34, 0.40, 0.052, 0.052, isSharp ? 0.10 : 0.24, [48, 30, 22]); // left temple
  paintBlush(0.66, 0.40, 0.052, 0.052, isSharp ? 0.10 : 0.24, [48, 30, 22]); // right temple
  paintBlush(0.50, isSharp ? 0.890 : 0.895, isSharp ? 0.28 : 0.25, 0.068, isSharp ? 0.14 : 0.38, [44, 26, 20]);
  paintBlush(0.50, 0.728, 0.030, 0.0085, isSharp ? 0.06 : 0.24, [48, 28, 22]); // ultra-soft labiomental shading (no concave dent!)

  // Smooth tapered nose bridge height relief in normal map (no hard rectangular step edges!)
  const nGrad = hx.createLinearGradient(0.478 * W, 0, 0.522 * W, 0);
  nGrad.addColorStop(0, 'rgba(128,128,128,0)');
  nGrad.addColorStop(0.5, 'rgba(225,225,225,0.42)');
  nGrad.addColorStop(1, 'rgba(128,128,128,0)');
  hx.fillStyle = nGrad;
  hx.fillRect(0.478 * W, 0.47 * H, 0.044 * W, 0.135 * H);

  // Natural smooth charcoal hairline around upper skull & back of head (ZERO jagged staircase!)
  const hairGrad = ax.createLinearGradient(0, 0, 0, H * 0.35);
  hairGrad.addColorStop(0, 'rgb(20,17,16)');
  hairGrad.addColorStop(0.68, 'rgb(24,20,19)');
  hairGrad.addColorStop(0.86, 'rgba(28,22,20,0.85)');
  hairGrad.addColorStop(1, 'rgba(28,22,20,0)');
  ax.fillStyle = hairGrad;
  ax.fillRect(0, 0, W, H * 0.35);
  // Sides & back hair (keep behind ear on handsome_sharp so the crisp youthful jaw angle / gonion is cleanly visible!)
  ax.fillStyle = 'rgb(20,17,16)';
  if (isSharp) {
    // Soft feathered back hairline behind the ear (ZERO hard rectangular black box cut above the nape!)
    const backHairG = ax.createLinearGradient(0, H * 0.56, 0, H * 0.73);
    backHairG.addColorStop(0, 'rgba(20,17,16,0.98)');
    backHairG.addColorStop(0.70, 'rgba(22,18,17,0.88)');
    backHairG.addColorStop(1, 'rgba(22,18,17,0)');
    ax.fillStyle = backHairG;
    ax.fillRect(0, 0, W * 0.205, H * 0.73);
    ax.fillRect(W * 0.795, 0, W * 0.205, H * 0.73);
    // Clean tapered temple hair strictly ABOVE the earlobe (never painting a black box over the jaw angle!)
    for (const side of [-1, 1]) {
      const sx = (0.5 + side * 0.242) * W;
      const sg = ax.createLinearGradient(sx, 0, sx + side * W * 0.045, 0);
      sg.addColorStop(0, 'rgba(20,17,16,0)');
      sg.addColorStop(1, 'rgba(20,17,16,0.92)');
      ax.fillStyle = sg;
      ax.fillRect(Math.min(sx, sx + side * W * 0.045), H * 0.24, W * 0.045, H * 0.27);
    }
  } else {
    ax.fillRect(0, 0, W * 0.24, H * 0.82);
    ax.fillRect(W * 0.76, 0, W * 0.24, H * 0.82);
    // Tapered warrior sideburn blend
    for (const side of [-1, 1]) {
      const sx = (0.5 + side * 0.205) * W;
      const sg = ax.createLinearGradient(sx, 0, sx + side * W * 0.06, 0);
      sg.addColorStop(0, 'rgba(20,17,16,0)');
      sg.addColorStop(1, 'rgba(20,17,16,0.94)');
      ax.fillStyle = sg;
      ax.fillRect(Math.min(sx, sx + side * W * 0.06), H * 0.24, W * 0.06, H * 0.44);
    }
  }

  // Fierce arched eyebrows (skip heavy duplicate painted strokes on handsome_sharp — real 3D sword-brows sit cleanly there without double-eyebrows!)
  const browTilt = archetype === 'fierce_hawk' ? 0.021 : archetype === 'handsome_sharp' ? 0.011 : 0.013;
  if (isSharp) {
    // Subtle natural orbital brow-bone shadow tint behind the sculpted 3D eyebrows
    paintBlush(0.436, 0.456, 0.044, 0.011, 0.14, [42, 28, 22]);
    paintBlush(0.564, 0.456, 0.044, 0.011, 0.14, [42, 28, 22]);
  } else {
    for (const side of [-1, 1]) {
      ax.save();
      ax.strokeStyle = 'rgba(16,12,11,0.95)';
      ax.lineCap = 'round';
      for (let s = 0; s < 16; s++) {
        const t = s / 15;
        const x0 = (0.5 + side * (0.022 + t * 0.075)) * W;
        const y0 = (0.442 - Math.sin(t * Math.PI * 0.78) * 0.011 - t * browTilt) * H;
        ax.lineWidth = (1 - t * 0.58) * (archetype === 'broad_titan' ? 5.6 : 4.2);
        ax.beginPath();
        ax.moveTo(x0, y0);
        ax.lineTo(x0 + side * 7, y0 - 4.5);
        ax.stroke();
      }
      ax.restore();
    }
  }

  // Stern glabella furrow creases between brows (subtle & youthful on Zhao Yun / Ma Chao!)
  const creaseAlpha = isSharp ? 0.10 : 0.34;
  ax.strokeStyle = `rgba(48,26,18,${creaseAlpha})`;
  hx.strokeStyle = isSharp ? 'rgba(92,92,92,0.38)' : 'rgba(48,48,48,0.68)';
  for (const off of [-0.0105, 0.0105]) {
    ax.lineWidth = isSharp ? 1.5 : 2.0;
    hx.lineWidth = isSharp ? 1.8 : 2.6;
    ax.beginPath();
    hx.beginPath();
    ax.moveTo((0.5 + off) * W, 0.408 * H);
    ax.lineTo((0.5 + off * 0.65) * W, 0.452 * H);
    hx.moveTo((0.5 + off) * W, 0.408 * H);
    hx.lineTo((0.5 + off * 0.65) * W, 0.452 * H);
    ax.stroke();
    hx.stroke();
  }
  // Subtle forehead determination crease for seasoned generals
  if (!isSharp) {
    ax.strokeStyle = 'rgba(46,24,18,0.22)';
    ax.lineWidth = 1.8;
    ax.beginPath();
    ax.moveTo(0.42 * W, 0.375 * H);
    ax.quadraticCurveTo(0.50 * W, 0.368 * H, 0.58 * W, 0.375 * H);
    ax.stroke();
  }
  // Nasolabial warrior contour: skip aged harsh parentheses on clean-shaven youthful generals!
  if (isSharp) {
    for (const side of [-1, 1]) {
      paintBlush(0.5 + side * 0.031, 0.635, 0.011, 0.022, 0.07, [58, 34, 24]);
    }
  } else {
    for (const side of [-1, 1]) {
      ax.strokeStyle = 'rgba(46,24,18,0.28)';
      ax.lineWidth = 2.2;
      ax.beginPath();
      ax.moveTo((0.5 + side * 0.032) * W, 0.616 * H);
      ax.quadraticCurveTo((0.5 + side * 0.050) * W, 0.654 * H, (0.5 + side * 0.052) * W, 0.692 * H);
      ax.stroke();
    }
  }

  // Firm resolute martial male lips — natural warm dusty-rose sculpted youthful lips on handsome_sharp (DW Origins ref!)
  const lipV = 0.680;
  const cornerDrop = isSharp ? -0.0005 : 0.0025;
  ax.fillStyle = isSharp
    ? 'rgba(154,84,74,0.78)'
    : `rgba(${Math.max(36, fr - 42)},${Math.max(20, fg - 32)},${Math.max(16, fb - 26)},0.56)`;
  ax.beginPath();
  ax.moveTo((isSharp ? 0.452 : 0.456) * W, (lipV + cornerDrop) * H);
  ax.quadraticCurveTo(0.482 * W, (lipV - (isSharp ? 0.0145 : 0.013)) * H, 0.50 * W, (lipV - (isSharp ? 0.009 : 0.0085)) * H);
  ax.quadraticCurveTo(0.518 * W, (lipV - (isSharp ? 0.0145 : 0.013)) * H, (isSharp ? 0.548 : 0.544) * W, (lipV + cornerDrop) * H);
  ax.closePath();
  ax.fill();
  paintBlush(
    0.50,
    lipV + (isSharp ? 0.0135 : 0.013),
    isSharp ? 0.039 : 0.035,
    isSharp ? 0.0135 : 0.011,
    isSharp ? 0.72 : 0.36,
    isSharp
      ? [186, 114, 102]
      : [Math.min(255, Math.max(55, fr - 6)), Math.max(40, fg - 10), Math.max(36, fb - 10)]
  );
  if (isSharp) {
    // Soft natural center sheen on lower lip + tiny gentle dip shadow right below it (classic handsome mouth modeling!)
    paintBlush(0.50, lipV + 0.012, 0.020, 0.005, 0.36, [238, 194, 178]);
    paintBlush(0.50, lipV + 0.028, 0.022, 0.0055, 0.22, [82, 46, 38]);
    // Delicate natural double-eyelid crease lines above each eye socket (DW Origins almond gaze!)
    ax.strokeStyle = 'rgba(72,42,32,0.34)';
    ax.lineWidth = 1.6;
    for (const side of [-1, 1]) {
      ax.beginPath();
      ax.moveTo((0.5 + side * 0.028) * W, 0.483 * H);
      ax.quadraticCurveTo((0.5 + side * 0.058) * W, 0.471 * H, (0.5 + side * 0.088) * W, 0.478 * H);
      ax.stroke();
    }
  }
  ax.strokeStyle = isSharp ? 'rgba(78,34,30,0.82)' : 'rgba(28,12,10,0.84)';
  ax.lineWidth = isSharp ? 2.0 : 2.5;
  ax.beginPath();
  ax.moveTo((isSharp ? 0.451 : 0.454) * W, (lipV + cornerDrop) * H);
  ax.quadraticCurveTo(0.480 * W, (lipV - 0.0022) * H, 0.50 * W, (lipV + 0.0012) * H);
  ax.quadraticCurveTo(0.520 * W, (lipV - 0.0022) * H, (isSharp ? 0.549 : 0.546) * W, (lipV + cornerDrop) * H);
  ax.stroke();
  // Crisp subtle mouth-corner occlusion dimples
  for (const side of [-1, 1]) {
    paintBlush(0.5 + side * 0.047, lipV + cornerDrop + 0.001, 0.0085, 0.006, isSharp ? 0.24 : 0.36, [38, 20, 16]);
  }

  // Beard-root & rugged 5-o'clock jaw stubble shading (including gritty Wo Long stubble on Lu Bu!)
  if (profile.beardStyle !== 'none' || profile.id === 'lubu' || profile.id === 'xuchu' || profile.id === 'ganning') {
    const stubAlpha = profile.beardStyle !== 'none' ? 0.56 : 0.28;
    paintBlush(0.5, 0.785, 0.145, 0.105, stubAlpha, [26, 20, 18]);
    paintBlush(0.5, 0.650, 0.064, 0.022, stubAlpha * 0.85, [26, 20, 18]);
    ax.fillStyle = `rgba(22,16,14,${stubAlpha * 0.75})`;
    for (let i = 0; i < 1600; i++) {
      const su = 0.34 + rnd(i * 3.1 + 7) * 0.32;
      const sv = 0.64 + rnd(i * 5.7 + 19) * 0.24;
      if (Math.abs(su - 0.5) < 0.05 && sv > 0.662 && sv < 0.708) continue;
      ax.fillRect(su * W, sv * H, 1.3, 1.3);
    }
  }

  // Optional battle scar across cheek/brow
  if (profile.scar) {
    ax.strokeStyle = 'rgba(136,68,62,0.78)';
    ax.lineWidth = 3.2;
    ax.beginPath();
    ax.moveTo(0.555 * W, 0.41 * H);
    ax.quadraticCurveTo(0.585 * W, 0.53 * H, 0.605 * W, 0.65 * H);
    ax.stroke();
    hx.strokeStyle = 'rgba(24,24,24,0.85)';
    hx.lineWidth = 3.6;
    hx.beginPath();
    hx.moveTo(0.555 * W, 0.41 * H);
    hx.quadraticCurveTo(0.585 * W, 0.53 * H, 0.605 * W, 0.65 * H);
    hx.stroke();
  }

  // Micro skin pores (silky smooth youthful complexion on handsome_sharp — NO orange-peel pitting!)
  const poreCount = isSharp ? 1600 : 6000;
  const poreDarkA = isSharp ? 0.08 : 0.35;
  const poreLightA = isSharp ? 0.06 : 0.28;
  const poreAlbA = isSharp ? 0.015 : 0.06;
  for (let i = 0; i < poreCount; i++) {
    const px = rnd(i * 1.7 + 9) * W;
    const py = (0.30 + rnd(i * 2.9 + 3) * 0.65) * H;
    hx.fillStyle = rnd(i * 5.3) > 0.5 ? `rgba(96,96,96,${poreDarkA})` : `rgba(155,155,155,${poreLightA})`;
    hx.fillRect(px, py, 1.4, 1.4);
    ax.fillStyle = `rgba(30,18,12,${poreAlbA})`;
    ax.fillRect(px, py, 1.3, 1.3);
  }
  // Slightly lower roughness on nose bridge, cheekbones, brow for subtle realistic skin sheen
  const sheen = (u: number, v: number, r: number) => {
    const g = rx.createRadialGradient(u * W, v * H, 0, u * W, v * H, r * W);
    g.addColorStop(0, 'rgba(110,110,110,0.65)');
    g.addColorStop(1, 'rgba(110,110,110,0)');
    rx.fillStyle = g;
    rx.fillRect((u - r) * W, (v - r) * H, r * 2 * W, r * 2 * H);
  };
  sheen(0.5, 0.55, 0.045);
  sheen(0.42, 0.55, 0.05);
  sheen(0.58, 0.55, 0.05);
  sheen(0.5, 0.39, 0.08);

  const map = new THREE.CanvasTexture(ac);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const normalMap = heightToNormalTexture(hc, 1.45);
  const roughnessMap = new THREE.CanvasTexture(rc);
  const res = { map, normalMap, roughnessMap };
  cachedHeroFaceTex.set(profile.id, res);
  return res;
}

/** Fibrous charcoal hair texture so beards & plumes read like real strands */
let cachedHairMat: THREE.MeshStandardMaterial | null = null;
function getHairMaterial(): THREE.MeshStandardMaterial {
  if (cachedHairMat) return cachedHairMat;
  const S = 256;
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  ax.fillStyle = '#181514';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#606060';
  hx.fillRect(0, 0, S, S);
  for (let i = 0; i < 420; i++) {
    const x = rnd(i * 3.3) * S;
    const b = 18 + Math.floor(rnd(i * 7.7) * 38);
    ax.strokeStyle = `rgb(${b + 4},${b + 1},${b})`;
    ax.lineWidth = 1 + rnd(i * 2.1) * 2.2;
    ax.beginPath();
    ax.moveTo(x, 0);
    ax.bezierCurveTo(x + (rnd(i) - 0.5) * 10, S * 0.33, x + (rnd(i + 2) - 0.5) * 10, S * 0.66, x, S);
    ax.stroke();
    const hv = 80 + Math.floor(rnd(i * 5.9) * 165);
    hx.strokeStyle = `rgb(${hv},${hv},${hv})`;
    hx.lineWidth = 1.6;
    hx.beginPath();
    hx.moveTo(x, 0);
    hx.lineTo(x, S);
    hx.stroke();
  }
  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(hc, 2.2);
  cachedHairMat = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.58,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  return cachedHairMat;
}

type FaceArchetype = 'handsome_sharp' | 'noble_square' | 'fierce_hawk' | 'broad_titan';

function getFaceArchetype(id: string): FaceArchetype {
  if (id === 'zhaoyun' || id === 'machao' || id === 'zhangliao' || id === 'zhuge') return 'handsome_sharp';
  if (id === 'lubu' || id === 'ganning') return 'fierce_hawk';
  if (id === 'zhangfei' || id === 'xuchu' || id === 'huaxiong' || id === 'wenchou') return 'broad_titan';
  return 'noble_square';
}

const planeRidge = (v: number, c: number, halfW: number, sharp = 1.35): number => {
  const t = Math.max(0, 1 - Math.abs(v - c) / Math.max(0.0001, halfW));
  return Math.pow(t, sharp);
};

/** Hard-plane painterly chiaroscuro warrior face highlights/AO (Total War: Three Kingdoms style!) */
const cachedSkullGeos = new Map<FaceArchetype, THREE.BufferGeometry>();
function getWarriorSkullGeo(archetype: FaceArchetype = 'noble_square'): THREE.BufferGeometry {
  const cached = cachedSkullGeos.get(archetype);
  if (cached) return cached;

  const isSharp = archetype === 'handsome_sharp';
  const isHawk = archetype === 'fierce_hawk';
  const isTitan = archetype === 'broad_titan';

  const segU = isSharp ? 72 : 60;
  const segV = isSharp ? 80 : 50;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const skullH = isSharp ? 0.112 : isHawk ? 0.118 : isTitan ? 0.110 : 0.114;
  const widthMul = isSharp ? 0.935 : isHawk ? 0.97 : isTitan ? 1.10 : 1.01;
  // Smooth, natural, solid young warrior skull (no hard jawRow knife cut, no concave underside scoop, no drooping sphere bulge!)
  const jawTaper = isSharp ? 0.190 : isHawk ? 0.20 : isTitan ? 0.08 : 0.15;
  const jawFlare = isSharp ? 0.0014 : isHawk ? 0.0068 : isTitan ? 0.0110 : 0.0072;
  const cheekOut = isSharp ? 0.0048 : isHawk ? 0.0115 : isTitan ? 0.0130 : 0.0110;
  const cheekHollow = isSharp ? 0.0 : isHawk ? 0.0036 : isTitan ? 0.0010 : 0.0020;
  const browHeavy = isSharp ? 0.0066 : isHawk ? 0.0145 : isTitan ? 0.0155 : 0.0125;
  const noseLen = isSharp ? 0.0162 : isHawk ? 0.0270 : isTitan ? 0.0210 : 0.0245;
  const noseBaseW = isSharp ? 0.0044 : isHawk ? 0.0080 : isTitan ? 0.0122 : 0.0092;
  const chinJut = isSharp ? 0.0032 : isHawk ? 0.0146 : isTitan ? 0.0148 : 0.0138;
  const jawLift = isSharp ? 0.0046 : isHawk ? 0.0134 : isTitan ? 0.0128 : 0.0124;

  const evalVertex = (u: number, v: number): [number, number, number] => {
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    const baseY = cosP * skullH + 0.006;
    const jawFactor = THREE.MathUtils.smoothstep(v, isSharp ? 0.54 : 0.56, 0.88);
    const chinV = THREE.MathUtils.smoothstep(v, isSharp ? 0.74 : 0.72, 0.96);
    const baseW = 0.081 * widthMul * sinP * (1.0 - jawFactor * jawTaper - chinV * (isSharp ? 0.17 : isHawk ? 0.20 : isTitan ? 0.12 : 0.17));
    const baseD = (isSharp ? 0.094 : 0.095) * sinP * (1.0 - jawFactor * (isSharp ? 0.0 : 0.03));
    const faceForward = THREE.MathUtils.smoothstep(v, isSharp ? 0.35 : 0.48, isSharp ? 0.54 : 0.67) * (1 - THREE.MathUtils.smoothstep(v, isSharp ? 0.82 : 0.78, isSharp ? 0.96 : 0.94));

    const theta = (u - 0.5) * Math.PI * 2;
    const sx = Math.sin(theta);
    const cz = Math.cos(theta);
    const absSx = Math.abs(sx);

    const midBand = THREE.MathUtils.smoothstep(v, 0.24, isSharp ? 0.38 : 0.40) * (1 - THREE.MathUtils.smoothstep(v, isSharp ? 0.54 : 0.64, isSharp ? 0.68 : 0.82));
    const sqFactor = cz > 0 ? THREE.MathUtils.smoothstep(cz, 0.05, 0.52) * midBand : 0;
    const planarSx = Math.sign(sx) * THREE.MathUtils.lerp(absSx, Math.pow(absSx, isSharp ? 0.92 : 0.90), sqFactor * (isSharp ? 0.28 : 0.40));
    const planarCz = cz > 0 ? THREE.MathUtils.lerp(cz, Math.pow(cz, 0.90), sqFactor * (isSharp ? 0.30 : 0.32)) : cz;

    let x = planarSx * baseW;
    let y = baseY;
    let z = planarCz * baseD;

    if (isSharp && absSx > 0.76 && cz > -0.20 && v > 0.28 && v < 0.72) {
      x -= Math.sign(x) * THREE.MathUtils.smoothstep(absSx, 0.76, 0.98) * 0.0020;
    } else if (!isSharp && absSx > 0.76 && cz > -0.25 && v > 0.28 && v < 0.78) {
      const sideFlat = THREE.MathUtils.smoothstep(absSx, 0.76, 0.96);
      x -= Math.sign(x) * sideFlat * (isTitan ? 0.0020 : 0.0036);
    }

    // Smoothly curve rear occiput behind the ear into the back of the neck (no sharp horizontal shelf!)
    if (isSharp && cz < -0.05 && v > 0.58) {
      const napeT = THREE.MathUtils.smoothstep(-cz, 0.05, 0.68) * THREE.MathUtils.smoothstep(v, 0.58, 0.84);
      x *= THREE.MathUtils.lerp(1.0, 0.80, napeT);
      z = THREE.MathUtils.lerp(z, -0.064, napeT * 0.38);
    }

    if (isSharp && v > 0.48 && cz > -0.20) {
      const backT = cz < 0 ? THREE.MathUtils.smoothstep(-cz, 0, 0.40) : 0;
      // Uniform smooth vertical facial support counteracting sphere falloff from nose base to rounded chin (strictly convex!)
      const maxillaFill = THREE.MathUtils.smoothstep(v, 0.48, 0.65) * (1.0 - THREE.MathUtils.smoothstep(v, 0.75, 0.88)) * Math.pow(Math.max(0, cz), 0.95);
      const falloffFill = THREE.MathUtils.smoothstep(v, 0.60, 0.81) * (1.0 - THREE.MathUtils.smoothstep(v, 0.82, 0.95)) * Math.pow(Math.max(0, cz), 1.18);
      const chinFull = THREE.MathUtils.smoothstep(v, 0.69, 0.80) * (1.0 - THREE.MathUtils.smoothstep(v, 0.81, 0.92)) * Math.pow(Math.max(0, cz), 2.1);
      // Subtle slender youthful jaw angle right under earlobe (NO wide masseter!)
      const gonion = planeRidge(absSx, 0.93, 0.20, 1.35) * planeRidge(v, 0.715, 0.065, 1.35) * THREE.MathUtils.smoothstep(cz, -0.10, 0.32);
      z += maxillaFill * 0.0052 + falloffFill * 0.0195 + chinFull * 0.0050;
      x += Math.sign(x) * gonion * 0.0024 * (1 - backT);
    } else if (!isSharp && v > 0.60 && v < 0.90 && cz > -0.24) {
      const jCorner = planeRidge(absSx, 0.76, 0.24, 1.30) * planeRidge(v, 0.705, 0.088, 1.35);
      x += Math.sign(x) * jCorner * jawFlare;
      z += jCorner * 0.0062;
    }

    if (cz > 0) {
      const frontMask = Math.pow(cz, 0.62);
      const jawMask = Math.pow(cz, isSharp ? 0.82 : 0.85);
      const ax = Math.abs(x);

      // 0. Smooth heroic forward facial plane supporting maxilla, lips & chin
      z += jawLift * faceForward * jawMask;

      // 1. Crisp angular forehead glabella & smooth brow shelf
      const browSlant = isHawk ? -0.0055 : isSharp ? -0.0024 : -0.0018;
      const browY = 0.025 + ax * (browSlant / 0.045) * -1.0;
      const browShelf = planeRidge(y, browY, isSharp ? 0.0125 : 0.0115, 1.35) * planeRidge(ax, 0.021, isSharp ? 0.044 : 0.042, 1.15);
      let d = browHeavy * browShelf;
      if (isSharp) {
        d += 0.0030 * planeRidge(y, 0.036, 0.016, 1.3) * planeRidge(ax, 0, 0.046, 1.2);
      }
      d += (isSharp ? 0.0012 : 0.0042) * planeRidge(y, 0.021, 0.009, 1.3) * planeRidge(ax, 0.007, 0.009, 1.2);
      d -= (isSharp ? 0.0008 : 0.0028) * planeRidge(y, 0.020, 0.010, 1.2) * planeRidge(ax, 0, 0.0038, 1.1);

      // 2. Architectural eye sockets
      const sockX = isSharp ? 0.0285 : isTitan ? 0.032 : 0.030;
      const sock =
        (planeRidge(x, sockX, 0.022, 1.5) + planeRidge(x, -sockX, 0.022, 1.5)) *
        planeRidge(y, 0.0055, 0.0155, 1.35);
      d -= (isHawk ? 0.0155 : isSharp ? 0.0094 : 0.0135) * sock;

      // 3. Nasal root dip
      d -= (isSharp ? 0.0030 : 0.0056) * planeRidge(y, isSharp ? 0.0135 : 0.0145, isSharp ? 0.0082 : 0.0085, 1.3) * planeRidge(ax, 0, isSharp ? 0.011 : 0.012, 1.2);

      // 4. Refined straight Han nose bridge
      const noseBot = isSharp ? -0.031 : -0.036;
      const noseT = THREE.MathUtils.clamp(((isSharp ? 0.013 : 0.014) - y) / (isSharp ? 0.038 : 0.044), 0, 1);
      const inNoseY = y < (isSharp ? 0.014 : 0.016) && y > noseBot;
      if (inNoseY) {
        const nw = noseBaseW + noseT * (isTitan ? 0.0095 : isSharp ? 0.0040 : 0.0064);
        const ridgeX = THREE.MathUtils.clamp(1 - Math.max(0, ax - nw * 0.32) / (nw * 1.08), 0, 1);
        const ridgeProfile =
          THREE.MathUtils.smoothstep(y, noseBot, isSharp ? -0.024 : -0.0285) *
          (1 - THREE.MathUtils.smoothstep(y, -0.001, isSharp ? 0.014 : 0.016));
        const hump = isHawk ? Math.sin(noseT * Math.PI) * 0.0030 : 0;
        const proj = (0.24 + 0.76 * Math.pow(noseT, isSharp ? 0.82 : 0.78)) * noseLen + hump;
        d += Math.pow(ridgeX, isSharp ? 1.28 : 1.18) * ridgeProfile * proj;
      }
      d -= (isSharp ? 0.0012 : 0.0040) * planeRidge(y, isSharp ? -0.0345 : -0.0375, 0.0048, 1.3) * planeRidge(ax, 0, isSharp ? 0.012 : 0.015, 1.2);
      const wingX = isTitan ? 0.0175 : isSharp ? 0.0104 : 0.0148;
      d += (isTitan ? 0.0095 : isSharp ? 0.0036 : 0.0076) *
        (planeRidge(x, wingX, isSharp ? 0.0064 : 0.0082, 1.35) + planeRidge(x, -wingX, isSharp ? 0.0064 : 0.0082, 1.35)) *
        planeRidge(y, isSharp ? -0.0252 : -0.029, isSharp ? 0.0056 : 0.0065, 1.3);

      // 5. High East-Asian cheekbones
      const ckX = isTitan ? 0.048 : isSharp ? 0.038 : 0.045;
      const ck =
        (planeRidge(x, ckX, isSharp ? 0.026 : 0.021, isSharp ? 1.35 : 1.25) + planeRidge(x, -ckX, isSharp ? 0.026 : 0.021, isSharp ? 1.35 : 1.25)) *
        planeRidge(y, (isSharp ? -0.013 : -0.011) + (ax - 0.035) * (isSharp ? 0.14 : 0.22), isSharp ? 0.024 : 0.0155, 1.35);
      d += cheekOut * ck;

      // 5b. Continuous smooth oral barrel / maxilla support (no sunken dent under nose or below lower lip!)
      d += (isSharp ? 0.0046 : 0.0040) * planeRidge(y, isSharp ? -0.052 : -0.056, isSharp ? 0.024 : 0.022, 1.35) * planeRidge(ax, 0, isSharp ? 0.034 : 0.038, 1.35);

      // 6. Sub-malar cheek plane
      const hollow =
        (planeRidge(x, ckX + 0.002, 0.017, 1.2) + planeRidge(x, -(ckX + 0.002), 0.017, 1.2)) *
        planeRidge(y, isSharp ? -0.042 : -0.041, 0.018, 1.25);
      d -= cheekHollow * hollow;

      // 7. Natural, subtle, smooth 3D lips (aligned 1:1 with painted mouth at v=0.680 -> y=-0.0540; strictly convex, zero deep notch/cave-in!)
      d -= (isSharp ? 0.0006 : 0.0016) * planeRidge(ax, 0, isSharp ? 0.0055 : 0.0042, 1.2) * planeRidge(y, isSharp ? -0.041 : -0.0445, isSharp ? 0.0055 : 0.0052, 1.2);
      d += (isSharp ? 0.0038 : 0.0045) * planeRidge(y, isSharp ? -0.0480 : -0.0512, isSharp ? 0.0058 : 0.0050, 1.25) * planeRidge(ax, 0, isSharp ? 0.019 : 0.022, 1.45);
      d -= (isSharp ? 0.0015 : 0.0036) * planeRidge(y, isSharp ? -0.0540 : -0.0562, isSharp ? 0.0034 : 0.0026, 1.20) * planeRidge(ax, 0, isSharp ? 0.018 : 0.021, 1.4);
      d += (isSharp ? 0.0032 : 0.0042) * planeRidge(y, isSharp ? -0.0600 : -0.0616, isSharp ? 0.0058 : 0.0054, 1.25) * planeRidge(ax, 0, isSharp ? 0.017 : 0.019, 1.4);
      d -= (isSharp ? 0.0009 : 0.0032) * planeRidge(y, isSharp ? -0.0680 : -0.0715, isSharp ? 0.0060 : 0.0048, 1.30) * planeRidge(ax, 0, isSharp ? 0.016 : 0.017, 1.35);

      // 8. Full, natural, softly rounded chin pad (strictly convex, zero protruding spike, zero concave notch above!)
      const chinW = isSharp ? 0.0180 : isHawk ? 0.019 : isTitan ? 0.026 : 0.021;
      const chinY = isSharp ? -0.0775 : -0.080;
      d += chinJut * planeRidge(ax, 0, chinW * 1.28, 1.38) * planeRidge(y, chinY, isSharp ? 0.0155 : 0.0150, 1.25);

      // 9. Recessed temporal hollows
      d -= (isSharp ? 0.0050 : 0.0055) * planeRidge(ax, 0.066, 0.014, 1.25) * planeRidge(y, 0.037, 0.020, 1.2);

      z += d * frontMask;
    }

    // Single global C1-smooth submental floor (`smoothMax`) for `handsome_sharp`:
    // watertight smooth bottom pole, flat taut horizontal underside (chin -87mm -> throat -86mm, ZERO drooping bulge & ZERO concave hollow scoop!),
    // clean ~19° diagonal jawline along the sides (under-ear gonion -65mm -> chin -87mm) rounded with a natural ~12mm bone fillet!
    if (isSharp && v > 0.58) {
      const zFront = THREE.MathUtils.smoothstep(z, -0.005, 0.088);
      const zBack = THREE.MathUtils.smoothstep(-z, 0.005, 0.065);
      const xSide = THREE.MathUtils.smoothstep(Math.abs(x), 0.010, 0.054);
      const centerY = THREE.MathUtils.lerp(-0.0840, -0.0885, zFront);
      const sideY = THREE.MathUtils.lerp(-0.0650, -0.0880, Math.pow(zFront, 0.90));
      let floorY = THREE.MathUtils.lerp(centerY, sideY, Math.pow(xSide, 1.45) * (1.0 - zFront * 0.55));
      floorY = THREE.MathUtils.lerp(floorY, -0.072, zBack * 0.85);
      y = smoothMax(y, floorY, THREE.MathUtils.lerp(0.0125, 0.0105, xSide));
      if (v > 0.86) {
        const poleT = THREE.MathUtils.smoothstep(v, 0.86, 1.0);
        z = THREE.MathUtils.lerp(z, -0.018, poleT * 0.85);
      }
    }
    return [x, y, z];
  };

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU; // 0.5 = dead center front (+Z)
      const [x, y, z] = evalVertex(u, v);
      positions.push(x, y, z);
      uvs.push(u, 1 - v);
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = (iv + 1) * stride + iu;
      const c = (iv + 1) * stride + (iu + 1);
      const d = iv * stride + (iu + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  cachedSkullGeos.set(archetype, geo);
  return geo;
}

/** Sculpted anatomical flaring neck with baked sub-chin cast AO shadow (zero bright bare Lego cylinder!) */
let cachedNeckGeo: THREE.BufferGeometry | null = null;
function getWarriorNeckGeo(): THREE.BufferGeometry {
  if (cachedNeckGeo) return cachedNeckGeo;
  const pts = [
    new THREE.Vector2(0.076, -0.068), // flares into trapezius / clavicle base inside collar
    new THREE.Vector2(0.062, -0.032),
    new THREE.Vector2(0.053, 0.005),  // athletic tapered mid-neck
    new THREE.Vector2(0.052, 0.042),
    new THREE.Vector2(0.056, 0.068),  // seats cleanly under jaw / occiput
  ];
  const geo = new THREE.LatheGeometry(pts, 18);
  const pa = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pa.count * 3);
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i);
    const y = pa.getY(i);
    const z = pa.getZ(i);
    const trapFlare = y < 0 ? 1 + (-y / 0.068) * 0.20 : 1;
    const adam = z > 0.035 ? Math.exp(-Math.pow((y - 0.012) / 0.016, 2)) * Math.exp(-Math.pow(x / 0.013, 2)) * 0.0055 : 0;
    pa.setXYZ(i, x * trapFlare, y, z * 0.92 + adam);
    // Warm deep sub-mental AO shadow right beneath jaw (y > 0.025) & inside collar (y < -0.04)
    const tY = THREE.MathUtils.clamp((y + 0.068) / 0.136, 0, 1);
    const chinAO = THREE.MathUtils.smoothstep(tY, 0.52, 0.96);
    const collarAO = 1 - THREE.MathUtils.smoothstep(tY, 0.0, 0.24);
    const backAO = z < 0 ? Math.min(1, -z / 0.06) * 0.18 : 0;
    const shade = THREE.MathUtils.clamp(0.76 - chinAO * 0.34 - collarAO * 0.18 - backAO, 0.34, 0.78);
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade * 0.90;
    colors[i * 3 + 2] = shade * 0.84;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  cachedNeckGeo = geo;
  return geo;
}

/** Build a curved tapered hair/beard strand along 3D control points */
function buildBeardLock(pts: THREE.Vector3[], r0: number, r1: number, flatZ = 0.45): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const segT = 9;
  const segR = 6;
  const frames = curve.computeFrenetFrames(segT, false);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= segT; i++) {
    const t = i / segT;
    const p = curve.getPointAt(t);
    const r = THREE.MathUtils.lerp(r0, r1, Math.pow(Math.max(0, t), 0.78));
    for (let j = 0; j <= segR; j++) {
      const a = (j / segR) * Math.PI * 2;
      const lx = Math.cos(a) * r;
      const lz = Math.sin(a) * r * flatZ;
      pos.push(
        p.x + lx * frames.binormals[i].x + lz * frames.normals[i].x,
        p.y + lx * frames.binormals[i].y + lz * frames.normals[i].y,
        p.z + lx * frames.binormals[i].z + lz * frames.normals[i].z
      );
      uv.push(j / segR, t);
    }
  }
  const s = segR + 1;
  for (let i = 0; i < segT; i++) {
    for (let j = 0; j < segR; j++) {
      const a = i * s + j;
      idx.push(a, a + s, a + 1, a + s, a + s + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Create barred pheasant tail feather texture for Lu Bu's iconic twin plumes (雉鸡尾) */
function createPheasantFeatherMat(): THREE.MeshStandardMaterial {
  const W = 64;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  for (let y = 0; y < H; y++) {
    const t = y / H; // 0 = tip, 1 = base
    const hw = Math.sin(Math.pow(Math.max(0, t), 0.55) * Math.PI) * (W * 0.44);
    const bar = Math.floor(t * 18) % 2 === 0;
    if (t < 0.16) ctx.fillStyle = '#9e1c18'; // iconic crimson tip!
    else ctx.fillStyle = bar ? '#d9c293' : '#2a1d14'; // golden-cream & dark-umber barring
    ctx.fillRect(W * 0.5 - hw, y, hw * 2, 1.5);
  }
  // Central quill shaft
  ctx.fillStyle = '#3b2416';
  ctx.fillRect(W * 0.5 - 1.5, 4, 3, H - 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.25,
    side: THREE.DoubleSide,
    roughness: 0.65,
    metalness: 0.05,
  });
}

/** Sculpted Bronze Beast-Head Shoulder Guard (兽面吞头 — straight from Guan Yu / Lu Bu refs!) */
function buildBeastHeadOrnament(bronzeMat: THREE.Material, goldMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  // Cranium dome
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), bronzeMat);
  skull.scale.set(1.15, 0.72, 1.05);
  g.add(skull);
  // Broad flaring beast snout
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.044, 0.058), bronzeMat);
  snout.position.set(0.036, -0.012, 0);
  snout.rotation.z = -0.25;
  g.add(snout);
  // Swept brow horns / ears
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.062, 6), goldMat);
    horn.position.set(-0.018, 0.036, s * 0.044);
    horn.rotation.set(s * 0.48, 0, 0.65);
    g.add(horn);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 6, 6), goldMat);
    eye.position.set(0.042, 0.016, s * 0.028);
    g.add(eye);
    const fang = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.028, 5), goldMat);
    fang.position.set(0.066, -0.038, s * 0.026);
    fang.rotation.z = Math.PI - 0.18;
    g.add(fang);
  }
  return g;
}

/** 3-tier flaring lamellar shoulder pauldron (披膊 — curved arched shells, NEVER a sphere!) */
function buildLamellarPauldron(
  side: 1 | -1,
  armorMat: THREE.Material,
  bronzeMat: THREE.Material,
  goldMat: THREE.Material,
  withBeast = true
): THREE.Group {
  const g = new THREE.Group();
  const span = Math.PI * 0.78;
  // Center arc on outer side of shoulder: +X is PI*0.5, -X is PI*1.5 in CylinderGeometry!
  const thetaStart = side > 0 ? Math.PI * 0.5 - span * 0.5 : Math.PI * 1.5 - span * 0.5;
  for (let tier = 0; tier < 3; tier++) {
    const rTop = 0.088 + tier * 0.015;
    const rBot = 0.108 + tier * 0.019;
    const h = 0.068;
    const arc = new THREE.CylinderGeometry(rTop, rBot, h, 10, 1, true, thetaStart, span);
    const mat = armorMat;
    const plate = new THREE.Mesh(arc, mat);
    plate.material = (mat as THREE.MeshStandardMaterial).clone();
    (plate.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    plate.position.set(side * (0.014 + tier * 0.010), 0.036 - tier * 0.052, 0);
    plate.rotation.z = -side * (0.14 + tier * 0.05);
    plate.castShadow = true;
    g.add(plate);

    // Bronze trim rim matching exact outer arc
    const rim = new THREE.Mesh(new THREE.TorusGeometry(rBot, 0.0065, 6, 12, span), bronzeMat);
    rim.rotation.x = Math.PI * 0.5;
    rim.rotation.z = side > 0 ? -span * 0.5 : Math.PI - span * 0.5;
    rim.position.set(side * (0.016 + tier * 0.011), 0.006 - tier * 0.052, 0);
    g.add(rim);
  }
  if (withBeast) {
    const beast = buildBeastHeadOrnament(bronzeMat, goldMat);
    beast.position.set(side * 0.022, 0.072, 0);
    if (side < 0) beast.rotation.y = Math.PI;
    g.add(beast);
  }
  return g;
}

/** Shared piecewise-linear torso profile so cuirass, inner linen, quilted liner & lapels conform with ZERO clipping! */
const TORSO_PROFILE_PTS: Array<[number, number]> = [
  [0.165, -0.22], // lower waist flare
  [0.152, -0.14], // narrow athletic waist
  [0.172, -0.02], // lower ribcage
  [0.205, 0.12],  // broad chest pectorals
  [0.214, 0.21],  // heroic upper shoulders/lats
  [0.160, 0.27],  // trapezius slope
  [0.098, 0.295], // neck collar base
];

function evalTorsoRadius(y: number): number {
  const pts = TORSO_PROFILE_PTS;
  if (y <= pts[0][1]) return pts[0][0];
  for (let i = 0; i < pts.length - 1; i++) {
    const [r0, y0] = pts[i];
    const [r1, y1] = pts[i + 1];
    if (y <= y1) {
      const t = (y - y0) / Math.max(1e-5, y1 - y0);
      return r0 + (r1 - r0) * t;
    }
  }
  return pts[pts.length - 1][0];
}

function evalTorsoPoint(y: number, phi: number, scaleX: number, scaleZ: number, outOff = 0): [number, number, number] {
  const r = evalTorsoRadius(y);
  const rawX = r * Math.sin(phi);
  const rawZ = r * Math.cos(phi);
  let x = rawX * 1.06 * scaleX;
  let z = rawZ * 0.68 * scaleZ;
  if (rawZ > 0 && y > 0.02 && y < 0.23) {
    z += Math.sin(((y - 0.02) / 0.21) * Math.PI) * 0.026 * scaleZ * (1 - Math.abs(rawX) * 2.2);
  }
  if (outOff !== 0) {
    const len = Math.hypot(x, z) || 1;
    x += (x / len) * outOff;
    z += (z / len) * outOff;
  }
  return [x, y, z];
}

/** Builds a curved surface-conforming strip/ribbon along the exact anatomical torso shell (ZERO piercing/clipping!) */
function buildConformalTorsoRibbon(
  y0: number,
  y1: number,
  phiAtT: (t: number) => number,
  halfPhiWidth: number,
  scaleX: number,
  scaleZ: number,
  outOff: number,
  segY = 12,
  segW = 3
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let iy = 0; iy <= segY; iy++) {
    const ty = iy / segY;
    const y = THREE.MathUtils.lerp(y0, y1, ty);
    const phiC = phiAtT(ty);
    for (let iw = 0; iw <= segW; iw++) {
      const tw = iw / segW;
      const phi = phiC + (tw - 0.5) * 2 * halfPhiWidth;
      const [px, py, pz] = evalTorsoPoint(y, phi, scaleX, scaleZ, outOff);
      pos.push(px, py, pz);
      uv.push(tw, ty * 2.0);
    }
  }
  const stride = segW + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let iw = 0; iw < segW; iw++) {
      const a = iy * stride + iw;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a closed curved horizontal cloth/leather compression band wrapping cleanly around the torso shell */
function buildConformalTorsoBand(
  yCenter: number,
  halfH: number,
  scaleX: number,
  scaleZ: number,
  outOff: number,
  segs = 22
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const rows = 3;
  for (let ir = 0; ir <= rows; ir++) {
    const tr = ir / rows;
    const y = yCenter + (tr - 0.5) * 2 * halfH;
    const bulge = Math.sin(tr * Math.PI) * 0.0055;
    for (let is = 0; is <= segs; is++) {
      const ts = is / segs;
      const phi = ts * Math.PI * 2;
      const [px, py, pz] = evalTorsoPoint(y, phi, scaleX, scaleZ, outOff + bulge);
      pos.push(px, py, pz);
      uv.push(ts * 3.0, tr);
    }
  }
  const stride = segs + 1;
  for (let ir = 0; ir < rows; ir++) {
    for (let is = 0; is < segs; is++) {
      const a = ir * stride + is;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a curved tapered anatomical warrior chest cuirass (Lathe with elliptical cross-section) */
function buildSculptedCuirassGeo(): THREE.BufferGeometry {
  const pts = TORSO_PROFILE_PTS.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, 22);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i) * 0.68;
    // Slight proud pectoral projection in front (+Z)
    if (z > 0 && y > 0.02 && y < 0.23) {
      z += Math.sin(((y - 0.02) / 0.21) * Math.PI) * 0.026 * (1 - Math.abs(x) * 2.2);
    }
    pos.setXYZ(i, x * 1.06, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds an anatomical inner cloth tunic / quilted lamellar liner seated cleanly INSIDE cuirassMesh (ZERO rotation.y!) */
function buildInnerTorsoLayerGeo(
  scaleX: number,
  scaleZ: number,
  tornVest = false,
  splitSide: 1 | -1 = 1
): THREE.BufferGeometry {
  const pts = TORSO_PROFILE_PTS.map(([r, y]) => new THREE.Vector2(r, y));
  // Open asymmetric front-chest split cut directly in parametric phi BEFORE elliptical flattening -> ZERO clipping!
  const phiStart = tornVest ? (splitSide > 0 ? Math.PI * 0.26 : Math.PI * 0.14) : 0;
  const phiLen = tornVest ? Math.PI * 1.58 : Math.PI * 2;
  const geo = new THREE.LatheGeometry(pts, tornVest ? 20 : 22, phiStart, phiLen);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i) * 0.68 * scaleZ;
    if (z > 0 && y > 0.02 && y < 0.23) {
      z += Math.sin(((y - 0.02) / 0.21) * Math.PI) * 0.026 * scaleZ * (1 - Math.abs(x) * 2.2);
    }
    pos.setXYZ(i, x * 1.06 * scaleX, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Constructs a complete hero Three Kingdoms General with sculpted head, authentic
 * headgear, flowing beard/feathers, layered lamellar armor, asymmetric brocade robe,
 * real `swordsmith` / bespoke weapon, and destructible armor pieces!
 */
export function buildHeroGeneral(
  profile: HeroVisualProfile,
  mats: TKMaterialBank
): HeroCharacterRig {
  const root = new THREE.Group();
  root.name = `hero-${profile.id}`;

  const armorMat = mats.makeHeroArmor(profile.armorKind, profile.armorTint);
  const bronzeMat = mats.makeBronze(profile.bronzeTint).clone();
  const goldMat = mats.brightGold;
  // Clone per-hero cloth/armor materials so battle stains stay 100% unique to each individual general!
  const robeMat = mats.makeBrocade(profile.robeColor, profile.robeTrimColor, profile.id.charCodeAt(0) * 17).clone();
  const sashMat = mats.makeBrocade(profile.sashColor, profile.robeTrimColor, profile.id.charCodeAt(1) * 29).clone();
  const capeMat = mats.makeBrocade(profile.capeColor, profile.robeTrimColor, 901).clone();
  const hairMat = getHairMaterial();

  // Layered non-metallic under-armor lining materials (revealed when outer cuirass / pauldrons shatter!)
  const linenHex =
    profile.id === 'zhaoyun' || profile.id === 'machao' || profile.id === 'zhuge'
      ? '#cfc8bc' // unbleached pale Han hemp-silk tunic
      : profile.id === 'lubu' || profile.id === 'xuchu' || profile.id === 'huaxiong'
        ? '#48403a' // dark charcoal-umber woven hemp undertunic
        : profile.id === 'guanyu'
          ? '#3b4e42' // muted sage-pine inner robe
          : '#6a6156'; // weathered warm stone-linen tunic
  const linenSet = getWovenLinenTunicTextures(linenHex);
  const tunicMat = new THREE.MeshStandardMaterial({
    map: linenSet.map,
    normalMap: linenSet.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: linenSet.roughnessMap,
    roughness: 0.90,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const quiltedSet = getQuiltedLeatherLinerTextures();
  const leatherLinerTint =
    profile.id === 'zhaoyun' || profile.id === 'machao'
      ? '#6e5c4a'
      : profile.id === 'xuchu' || profile.id === 'lubu'
        ? '#4c382c'
        : '#5f4837';
  const paddedLeatherMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(leatherLinerTint),
    map: quiltedSet.map,
    normalMap: quiltedSet.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: quiltedSet.roughnessMap,
    roughness: 0.80,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const tornStrapMat = mats.darkLeather.clone();
  tornStrapMat.roughness = 0.84;
  tornStrapMat.metalness = 0.04;

  const faceTex = createHeroFaceTextures(profile);
  const faceNormScale = getFaceArchetype(profile.id) === 'handsome_sharp' ? 0.28 : 0.85;
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: faceTex.map,
    normalMap: faceTex.normalMap,
    normalScale: new THREE.Vector2(faceNormScale, faceNormScale),
    roughnessMap: faceTex.roughnessMap,
    roughness: getFaceArchetype(profile.id) === 'handsome_sharp' ? 0.56 : 0.62,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(
      profile.skinFlush[0] / 255,
      profile.skinFlush[1] / 255,
      profile.skinFlush[2] / 255
    ),
  });
  const plainSkinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(profile.skinBase[0] / 255, profile.skinBase[1] / 255, profile.skinBase[2] / 255),
    roughness: 0.66,
  });

  // Clone ALL per-bone material variants BEFORE attaching `damageCtrl` shader so NO material is ever double-wrapped!
  const tassetMat = armorMat.clone();
  tassetMat.side = THREE.DoubleSide;
  const rPaulArmorMat = armorMat.clone();
  const lPaulArmorMat = armorMat.clone();
  const rSleeveMat = robeMat.clone();
  const lSleeveMat = robeMat.clone();
  const rPadMat = paddedLeatherMat.clone();
  const lPadMat = paddedLeatherMat.clone();
  const rTunicMat = tunicMat.clone();
  const lTunicMat = tunicMat.clone();

  // Per-hero persistent battle stain controller (face + body materials, lazy-allocated, 0 extra DC!)
  const damageCtrl = new HeroDamageController(profile.id, skinMat, faceTex.map, faceTex.roughnessMap, {
    hasEyepatch: Boolean(profile.eyepatch),
    hasBeard: Boolean(profile.beardStyle && profile.beardStyle !== 'none'),
    hasLowDiadem: profile.headgear === 'lubu_crown',
  });
  damageCtrl.attachMaterial(armorMat, 'metal', [0, 0, 0]);
  damageCtrl.attachMaterial(tassetMat, 'metal', [0, -0.08, 0]);
  damageCtrl.attachMaterial(bronzeMat, 'metal', [0, 0, 0]);
  damageCtrl.attachMaterial(robeMat, 'cloth', [0, 0, 0]);
  damageCtrl.attachMaterial(sashMat, 'cloth', [0, -0.06, 0]);
  damageCtrl.attachMaterial(capeMat, 'cloth', [0, 0.44, -0.14]);
  damageCtrl.attachMaterial(tunicMat, 'cloth', [0, 0, 0]);
  damageCtrl.attachMaterial(paddedLeatherMat, 'leather', [0, 0, 0]);
  damageCtrl.attachMaterial(tornStrapMat, 'leather', [0, 0, 0]);
  damageCtrl.attachMaterial(rPaulArmorMat, 'metal', [-0.255, 0.44, 0]);
  damageCtrl.attachMaterial(lPaulArmorMat, 'metal', [0.255, 0.44, 0]);
  damageCtrl.attachMaterial(rSleeveMat, 'cloth', [-0.255, 0.44, 0]);
  damageCtrl.attachMaterial(lSleeveMat, 'cloth', [0.255, 0.44, 0]);
  damageCtrl.attachMaterial(rPadMat, 'leather', [-0.255, 0.44, 0]);
  damageCtrl.attachMaterial(lPadMat, 'leather', [0.255, 0.44, 0]);
  damageCtrl.attachMaterial(rTunicMat, 'cloth', [-0.255, 0.44, 0]);
  damageCtrl.attachMaterial(lTunicMat, 'cloth', [0.255, 0.44, 0]);

  const ownedMaterials: THREE.Material[] = [
    armorMat,
    tassetMat,
    bronzeMat,
    robeMat,
    sashMat,
    capeMat,
    tunicMat,
    paddedLeatherMat,
    tornStrapMat,
    rPaulArmorMat,
    lPaulArmorMat,
    rSleeveMat,
    lSleeveMat,
    rPadMat,
    lPadMat,
    rTunicMat,
    lTunicMat,
    skinMat,
    plainSkinMat,
  ];

  // Soft baked contact shadow under hero feet
  const shCanvas = document.createElement('canvas');
  shCanvas.width = shCanvas.height = 64;
  const sctx = shCanvas.getContext('2d')!;
  const sg = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  sg.addColorStop(0, 'rgba(0,0,0,0.52)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 64, 64);
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 1.45),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(shCanvas),
      transparent: true,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI * 0.5;
  shadowDisc.position.y = 0.03;
  root.add(shadowDisc);

  const bodyScale = new THREE.Group();
  bodyScale.scale.set(profile.heightScale * profile.broadness * 0.96, profile.heightScale, profile.heightScale);
  root.add(bodyScale);

  // Pelvis / waist base at y = 0.96m
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.96, 0);
  bodyScale.add(pelvis);

  const pelvisMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.195, 0.16, 14), robeMat);
  pelvisMesh.scale.set(1.08, 1, 0.72);
  pelvis.add(pelvisMesh);

  // Flowing pleated embroidered war skirt (战袍下摆 — open front/side vents)
  for (let i = 0; i < 4; i++) {
    const yaw = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const isFrontOrBack = i === 0 || i === 2;
    const panel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.30, 0.54, 8, 1, true, -0.58, 1.16),
      i % 2 === 0 ? robeMat : sashMat
    );
    panel.position.y = -0.26;
    panel.rotation.y = yaw;
    panel.scale.set(1.06, 1, isFrontOrBack ? 0.76 : 0.88);
    panel.castShadow = true;
    pelvis.add(panel);
  }

  // V10.0 Authentic Eastern Han multi-tier telescoping curved lamellar `垂缘` (skirt tassets)
  // Replaces flat BoxGeometry slabs with 6 curved overlapping cylindrical-arc laced tiers + bronze edging!
  const chuiyuanAngles = [0, 0.94, -0.94, 1.88, -1.88, Math.PI];
  chuiyuanAngles.forEach((ang, idx) => {
    const isCenter = idx === 0 || idx === 5;
    const span = isCenter ? 0.68 : 0.72;
    const radScaleZ = isCenter ? 0.78 : 0.88;
    const tassetGroup = new THREE.Group();
    tassetGroup.rotation.y = ang;
    // 3 telescoping horizontal lamellar lacing rows (upper inner -> lower flared outer!)
    for (let tier = 0; tier < 3; tier++) {
      const rTop = (isCenter ? 0.172 : 0.186) + tier * 0.018;
      const rBot = rTop + 0.022;
      const tierH = 0.128;
      const tierY = -0.072 - tier * 0.114;
      const tierGeo = new THREE.CylinderGeometry(rTop, rBot, tierH, 8, 1, true, -span * 0.5, span);
      const tierMesh = new THREE.Mesh(tierGeo, tassetMat);
      tierMesh.position.y = tierY;
      tierMesh.scale.set(1.06, 1, radScaleZ);
      tierMesh.castShadow = true;
      tierMesh.receiveShadow = true;
      tassetGroup.add(tierMesh);

      // Horizontal bronze/lacquer lacing cord bead at bottom of each telescoping tier
      const rimGeo = new THREE.CylinderGeometry(rBot + 0.002, rBot + 0.004, 0.014, 8, 1, true, -span * 0.51, span * 1.02);
      const rimMesh = new THREE.Mesh(rimGeo, tier === 2 ? bronzeMat : tier === 0 ? goldMat : mats.darkLeather);
      rimMesh.position.y = tierY - tierH * 0.46;
      rimMesh.scale.set(1.06, 1, radScaleZ);
      tassetGroup.add(rimMesh);
    }
    pelvis.add(tassetGroup);
  });

  // Braided crimson war sash (勒甲绦) + wide Han leather belt (蹀躞带) + riveted bronze plaques (带銙) + waist gear!
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.186, 0.095, 16), mats.darkLeather);
  belt.scale.set(1.08, 1, 0.75);
  belt.position.y = 0.05;
  pelvis.add(belt);

  // Riveted square bronze Han belt plaques (带銙) around waist belt
  for (let p = 0; p < 8; p++) {
    const ba = (p / 8) * Math.PI * 2 + Math.PI * 0.125;
    if (Math.abs(Math.sin(ba)) < 0.25 && Math.cos(ba) > 0) continue; // leave center buckle open
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.044, 0.014), bronzeMat);
    plaque.position.set(Math.sin(ba) * 0.194, 0.052, Math.cos(ba) * 0.138);
    plaque.rotation.y = ba;
    pelvis.add(plaque);
  }

  // Authentic Eastern Han sidearm scabbard: lacquered `剑璏` scabbard + ring-pommel `环首刀` hilt on left hip!
  if (profile.id !== 'zhuge') {
    const scabbardGrp = new THREE.Group();
    scabbardGrp.position.set(0.205, -0.02, -0.01);
    scabbardGrp.rotation.set(0.58, 0.14, 0.18);
    const scabbardBody = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.46, 0.042), mats.darkLeather);
    scabbardBody.position.y = -0.18;
    const chape = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.055, 0.046), bronzeMat); // 珌 (scabbard tip fitting)
    chape.position.y = -0.40;
    const throat = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.042, 0.048), bronzeMat); // 璏/口箍
    throat.position.y = 0.03;
    const slideZhi = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.068, 0.022), goldMat); // 汉代剑璏 (belt slide)
    slideZhi.position.set(-0.008, -0.05, 0.016);
    const sideHilt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.115, 7), sashMat);
    sideHilt.position.y = 0.105;
    const ringPommel = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.0055, 6, 12), goldMat); // 环首!
    ringPommel.position.y = 0.176;
    ringPommel.rotation.y = Math.PI * 0.5;
    scabbardGrp.add(scabbardBody, chape, throat, slideZhi, sideHilt, ringPommel);
    pelvis.add(scabbardGrp);
  }

  const sashTorus = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.032, 8, 20), sashMat);
  sashTorus.rotation.x = Math.PI * 0.5 + 0.09;
  sashTorus.scale.set(1.08, 0.78, 1);
  sashTorus.position.y = 0.07;
  pelvis.add(sashTorus);

  // Hanging embroidered sash tails in front
  for (const s of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.014), sashMat);
    tail.position.set(s * 0.06, -0.15, 0.155);
    tail.rotation.set(-0.08, 0, s * 0.18);
    pelvis.add(tail);
  }

  // Sculpted bronze beast belt buckle
  const buckle = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.032, 10), goldMat);
  buckle.rotation.x = Math.PI * 0.5;
  buckle.position.set(0, 0.065, 0.148);
  pelvis.add(buckle);

  // Weathered leather war pouch on left hip (just like Total War Guan Yu!)
  const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.068, 9, 7), mats.darkLeather);
  pouch.scale.set(0.75, 1.05, 0.95);
  pouch.position.set(-0.20, -0.05, 0.06);
  pelvis.add(pouch);

  // --- Torso Pivot ---
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.08, 0);
  pelvis.add(torsoPivot);

  // ═══ V9.1 Zero-Clipping Conformal Under-Armor Torso Structure (exposed ONLY when cuirass shatters!) ═══
  // Layer 1 (innermost): Anatomical woven Han linen cross-collar tunic (交领中衣) safely deep inside intact cuirass
  const innerTorso = new THREE.Mesh(buildInnerTorsoLayerGeo(0.85, 0.84, false), tunicMat);
  innerTorso.position.y = 0.23;
  innerTorso.castShadow = true;
  innerTorso.receiveShadow = true;
  torsoPivot.add(innerTorso);

  // Layers 2 & 3 (revealed ONLY once outer cuirass shatters — mathematically IMPOSSIBLE to clip intact armor!):
  const cuirassBreakReveal = new THREE.Group();
  cuirassBreakReveal.name = 'cuirass-under-reveal';
  cuirassBreakReveal.visible = false;
  torsoPivot.add(cuirassBreakReveal);

  // Layer 2: Asymmetric open-split diamond-quilted padded leather lamellar liner (绗缝战袄, ZERO rotation.y!)
  const splitSide: 1 | -1 = profile.id.charCodeAt(0) % 2 === 0 ? 1 : -1;
  const quiltedLiner = new THREE.Mesh(buildInnerTorsoLayerGeo(0.922, 0.914, true, splitSide), paddedLeatherMat);
  quiltedLiner.position.y = 0.23;
  quiltedLiner.castShadow = true;
  quiltedLiner.receiveShadow = true;
  cuirassBreakReveal.add(quiltedLiner);

  // Conformal curved Han right-over-left cloth V-lapels (交领右衽) hugging the exact curved chest shell!
  const leftLapelGeo = buildConformalTorsoRibbon(
    -0.08, 0.255, (t) => THREE.MathUtils.lerp(0.28, -0.44, t), 0.145, 0.85, 0.84, 0.0055
  );
  const leftLapel = new THREE.Mesh(leftLapelGeo, tunicMat);
  leftLapel.position.y = 0.23;
  const leftTrimGeo = buildConformalTorsoRibbon(
    -0.08, 0.255, (t) => THREE.MathUtils.lerp(0.16, -0.34, t), 0.042, 0.85, 0.84, 0.0075
  );
  const leftTrim = new THREE.Mesh(leftTrimGeo, sashMat);
  leftTrim.position.y = 0.23;
  const rightLapelGeo = buildConformalTorsoRibbon(
    -0.08, 0.255, (t) => THREE.MathUtils.lerp(-0.26, 0.44, t), 0.150, 0.85, 0.84, 0.0105
  );
  const rightLapel = new THREE.Mesh(rightLapelGeo, tunicMat);
  rightLapel.position.y = 0.23;
  const rightTrimGeo = buildConformalTorsoRibbon(
    -0.08, 0.255, (t) => THREE.MathUtils.lerp(-0.14, 0.34, t), 0.042, 0.85, 0.84, 0.0125
  );
  const rightTrim = new THREE.Mesh(rightTrimGeo, sashMat);
  rightTrim.position.y = 0.23;
  cuirassBreakReveal.add(leftLapel, leftTrim, rightLapel, rightTrim);

  // Conformal waist cloth compression wrap bands (裹腹布带) cleanly OUTSIDE quiltedLiner!
  for (let w = 0; w < 3; w++) {
    const bandGeo = buildConformalTorsoBand(
      -0.145 + w * 0.032, 0.014, 0.922, 0.914, 0.0075 + (w === 1 ? 0.003 : 0)
    );
    const band = new THREE.Mesh(bandGeo, w === 1 ? paddedLeatherMat : tunicMat);
    band.position.y = 0.23;
    cuirassBreakReveal.add(band);
  }

  // Conformal severed shoulder-to-chest leather armor tie straps hugging outside of the quilted liner
  for (const s of [-1, 1]) {
    const upperStrapGeo = buildConformalTorsoRibbon(
      0.11, 0.255, (t) => s * THREE.MathUtils.lerp(0.46, 0.62, t), 0.072, 0.922, 0.914, 0.0085, 7, 2
    );
    const upperStrap = new THREE.Mesh(upperStrapGeo, tornStrapMat);
    upperStrap.position.y = 0.23;
    cuirassBreakReveal.add(upperStrap);

    const lowerStrapGeo = buildConformalTorsoRibbon(
      -0.13, -0.02, (t) => s * THREE.MathUtils.lerp(0.52, 0.42, t), 0.064, 0.922, 0.914, 0.0125, 5, 2
    );
    const lowerStrap = new THREE.Mesh(lowerStrapGeo, tornStrapMat);
    lowerStrap.position.y = 0.23;
    cuirassBreakReveal.add(lowerStrap);

    const [rx, ry, rz] = evalTorsoPoint(0.24, s * 0.62, 0.922, 0.914, 0.014);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0038, 5, 10), bronzeMat);
    ring.position.set(rx, ry + 0.23, rz);
    ring.rotation.set(0.32, s * 0.48, 0.16);
    cuirassBreakReveal.add(ring);
  }
  // Subtle quilted rear neck-yoke soft pad revealed once rigid bronze 盆领 breaks off
  const softCollarPad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.108, 0.116, 0.052, 14, 1, true, Math.PI * 0.28, Math.PI * 1.44),
    paddedLeatherMat
  );
  softCollarPad.position.set(0, 0.488, -0.008);
  cuirassBreakReveal.add(softCollarPad);

  // Armor Zone: Cuirass (sculpted Han lamellar breastplate + embossed chest mirror + collar!)
  const cuirassZone = new THREE.Group();
  torsoPivot.add(cuirassZone);

  const cuirassMesh = new THREE.Mesh(buildSculptedCuirassGeo(), armorMat);
  cuirassMesh.position.y = 0.23;
  cuirassMesh.castShadow = true;
  cuirassMesh.receiveShadow = true;
  cuirassZone.add(cuirassMesh);

  // Raised Han armored collar guard (`盆领` — 27-plate standing fluted neck guard, like Ma Chao in 《魏略》!)
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.136, 0.120, 0.082, 16, 1, true, Math.PI * 0.20, Math.PI * 1.60),
    bronzeMat
  );
  (collar.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  collar.position.set(0, 0.502, -0.01);
  cuirassZone.add(collar);
  // Upper gilded rolled rim + individual vertical lamellar plate ribs around `盆领`
  const collarTopRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.134, 0.0085, 6, 18, Math.PI * 1.56),
    goldMat
  );
  collarTopRim.rotation.x = Math.PI * 0.5;
  collarTopRim.rotation.z = -Math.PI * 0.28;
  collarTopRim.position.set(0, 0.541, -0.01);
  cuirassZone.add(collarTopRim);

  // V10.0 Hero-specific historical Eastern Han / Three Kingdoms armor archetypes (all inside `cuirassZone` so zero break clipping!)
  const isLiangDangHero =
    profile.id === 'lubu' || profile.id === 'zhangliao' || profile.id === 'machao' || profile.id === 'ganning';
  const isTongXiuHero =
    profile.id === 'zhaoyun' || profile.id === 'zhangfei' || profile.id === 'taishici';

  if (isLiangDangHero) {
    // `两当铠` (Cao Zhi 《先帝赐臣铠表》): raised front/back cuirass rims + twin riveted shoulder bridge straps (`肩攀`) + iron clasps!
    for (const s of [-1, 1]) {
      const bridgeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.115, 0.43, 0.115),
        new THREE.Vector3(s * 0.135, 0.508, 0.012),
        new THREE.Vector3(s * 0.118, 0.43, -0.105),
      ]);
      const bridge = new THREE.Mesh(new THREE.TubeGeometry(bridgeCurve, 12, 0.018, 6, false), bronzeMat);
      bridge.scale.set(1.45, 0.55, 1.0);
      cuirassZone.add(bridge);
      // Front bronze clasp buckle (`铁钩扣`) fastening the `两当` shoulder strap to breastplate
      const clasp = new THREE.Mesh(new THREE.TorusGeometry(0.017, 0.0048, 6, 10), goldMat);
      clasp.position.set(s * 0.114, 0.412, 0.128);
      clasp.rotation.y = s * 0.22;
      cuirassZone.add(clasp);
      // Side waist leather tie-buckles joining front & back `两当` plates
      for (const yOff of [0.16, 0.25]) {
        const sideBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.048), bronzeMat);
        sideBuckle.position.set(s * 0.188, yOff, 0.0);
        cuirassZone.add(sideBuckle);
      }
    }
  } else if (profile.id !== 'zhuge') {
    // `盆领札甲 / 黑光细鳞甲` (Han Liu Sheng / excavated front-opening hook clasps + shoulder plate bridges)
    for (let k = 0; k < 3; k++) {
      const studY = 0.12 + k * 0.052;
      const hookBar = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.011, 0.014), goldMat);
      hookBar.position.set(0, studY, 0.156 + k * 0.003);
      cuirassZone.add(hookBar);
    }
    // Fluted rear/side standing lamellar plates along `盆领` for Guan Yu / Zhao Yun / Zhang Fei / heavy generals
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * 0.32 + (i / 6) * Math.PI * 1.36;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.078, 0.012), isTongXiuHero ? mats.forgedSteel : goldMat);
      rib.position.set(Math.sin(a) * 0.129, 0.504, Math.cos(a) * 0.129 - 0.01);
      rib.rotation.y = a;
      cuirassZone.add(rib);
    }
  }

  // Embossed circular chest protector mirror (护心镜 — bronze taotie medallion!)
  const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.094, 0.024, 16), bronzeMat);
  mirror.rotation.x = Math.PI * 0.5 - 0.12;
  mirror.position.set(0, 0.33, 0.155);
  cuirassZone.add(mirror);
  const mirrorRim = new THREE.Mesh(new THREE.TorusGeometry(0.090, 0.012, 8, 18), goldMat);
  mirrorRim.position.set(0, 0.33, 0.163);
  mirrorRim.rotation.x = -0.12;
  cuirassZone.add(mirrorRim);
  const mirrorBoss = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 1), goldMat);
  mirrorBoss.scale.set(1, 1, 0.45);
  mirrorBoss.position.set(0, 0.33, 0.172);
  cuirassZone.add(mirrorBoss);

  // Conformal curved leather chest harness straps hugging intact cuirassMesh (no sticking-out bars!)
  for (const s of [-1, 1]) {
    const strapGeo = buildConformalTorsoRibbon(
      -0.14, 0.255, (t) => s * THREE.MathUtils.lerp(0.32, 0.64, t), 0.082, 1.0, 1.0, 0.008, 10, 2
    );
    const strap = new THREE.Mesh(strapGeo, tornStrapMat);
    strap.position.y = 0.23;
    cuirassZone.add(strap);
  }

  // Guan Yu's signature asymmetric draped emerald silk robe tucked snugly under bronze chest mirror!
  if (profile.hasAsymRobe) {
    const drapeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.17, 0.05, 0.135),
      new THREE.Vector3(-0.04, 0.19, 0.152),
      new THREE.Vector3(0.11, 0.34, 0.145),
      new THREE.Vector3(0.19, 0.48, 0.075),
      new THREE.Vector3(0.16, 0.48, -0.10),
      new THREE.Vector3(-0.07, 0.22, -0.135),
      new THREE.Vector3(-0.17, 0.05, -0.11),
    ]);
    const drape = new THREE.Mesh(new THREE.TubeGeometry(drapeCurve, 26, 0.036, 8, false), robeMat);
    drape.scale.set(1.06, 1, 0.56); // flat tailored silk fold hugging cuirass, NOT a bulky round pipe!
    drape.castShadow = true;
    torsoPivot.add(drape);
    // Flattened pleated right-shoulder green silk mantle draping smoothly over arm
    const mantle = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      robeMat
    );
    mantle.scale.set(0.82, 0.72, 0.92);
    mantle.position.set(-0.21, 0.42, 0);
    mantle.rotation.z = 0.28;
    mantle.castShadow = true;
    torsoPivot.add(mantle);
    // Tailored green waist sash fold above bronze belt
    const hipRoll = new THREE.Mesh(new THREE.TorusGeometry(0.182, 0.024, 8, 20, Math.PI * 1.35), robeMat);
    hipRoll.rotation.x = Math.PI * 0.5;
    hipRoll.rotation.z = -0.35;
    hipRoll.scale.set(1.04, 0.80, 1.0);
    hipRoll.position.set(0.0, 0.03, 0.01);
    torsoPivot.add(hipRoll);
  }

  // Flowing back war cape
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 0.48, -0.12);
  torsoPivot.add(capePivot);
  const capeGeo = new THREE.PlaneGeometry(0.56, 1.08, 6, 8);
  capeGeo.translate(0, -0.54, 0);
  const cPos = capeGeo.attributes.position;
  for (let i = 0; i < cPos.count; i++) {
    const cx = cPos.getX(i);
    const cy = cPos.getY(i);
    const frac = -cy / 1.08;
    // Flare cape wider near ankles & add sculpted vertical pleat ripples!
    cPos.setX(i, cx * (0.72 + frac * 0.72));
    cPos.setZ(i, -frac * 0.18 + Math.sin(cx * 22) * 0.024 * frac);
  }
  capeGeo.computeVertexNormals();
  const capeMesh = new THREE.Mesh(capeGeo, capeMat);
  capeMesh.castShadow = true;
  capePivot.add(capeMesh);

  // --- Flaring Anatomical Neck + Baked Sub-Chin AO Shadow + Historical Collar Rim ---
  const faceArchetype = getFaceArchetype(profile.id);
  const neckMat = plainSkinMat.clone();
  neckMat.color.multiplyScalar(0.82);
  neckMat.vertexColors = true;
  neckMat.roughness = 0.78;
  const neck = new THREE.Mesh(getWarriorNeckGeo(), neckMat);
  // Place neck anatomically beneath rear jaw/occiput (z=-0.006 -> -0.020 in headPivot local coords, front throat meets taut horizontal chin floor cleanly at z=+24mm!)
  neck.position.set(0, 0.538, faceArchetype === 'handsome_sharp' ? -0.006 : -0.011);
  if (faceArchetype === 'broad_titan') neck.scale.set(1.14, 0.96, 1.10);
  else if (faceArchetype === 'fierce_hawk') neck.scale.set(1.02, 1.02, 1.00);
  else if (faceArchetype === 'handsome_sharp') neck.scale.set(0.92, 1.02, 0.96);
  torsoPivot.add(neck);

  // Subtle Han inner cross-collar (交领中衣) / coif neck wrap — eliminates floating cylinder seam!
  const isSilverCollar = profile.id === 'zhaoyun' || profile.id === 'machao' || profile.id === 'zhuge';
  const collarLinenTex = isSilverCollar ? getWovenLinenTunicTextures('#beb8ac') : null;
  const collarMat = isSilverCollar && collarLinenTex
    ? new THREE.MeshStandardMaterial({
        map: collarLinenTex.map,
        normalMap: collarLinenTex.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: collarLinenTex.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
      })
    : profile.id === 'lubu'
      ? mats.crimsonSilk.clone()
      : mats.darkLeather.clone();
  damageCtrl.attachMaterial(collarMat, isSilverCollar || profile.id === 'lubu' ? 'cloth' : 'leather', [0, 0, 0]);
  ownedMaterials.push(collarMat, neckMat);
  const innerCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.086, 0.112, 0.072, 16, 1, true),
    collarMat
  );
  innerCollar.position.set(0, 0.502, 0.004);
  innerCollar.scale.set(1.08, 1.0, 0.96);
  torsoPivot.add(innerCollar);
  // Crisp V-shaped Han silk cross-lapels at front throat
  for (const s of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.082, 0.012), collarMat);
    lapel.position.set(s * 0.032, 0.488, 0.082);
    lapel.rotation.set(-0.22, s * 0.34, s * 0.48);
    torsoPivot.add(lapel);
  }
  // High flared rear lamellar/leather neck-guard (顿项护领) like Total War: Three Kingdoms Xiahou Dun!
  const rearGuard = new THREE.Mesh(
    new THREE.CylinderGeometry(0.118, 0.104, 0.095, 14, 1, true, Math.PI * 0.58, Math.PI * 0.84),
    profile.id === 'zhaoyun' || profile.id === 'machao' ? mats.forgedSteel : mats.darkLeather
  );
  rearGuard.position.set(0, 0.528, -0.008);
  torsoPivot.add(rearGuard);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.654, 0.014);
  torsoPivot.add(headPivot);

  const skullMesh = new THREE.Mesh(getWarriorSkullGeo(faceArchetype), skinMat);
  skullMesh.castShadow = true;
  skullMesh.receiveShadow = true;
  headPivot.add(skullMesh);

  // Sculpted ears tucked naturally at temple sides (warm recessed shadow tone + inner concha hollow matching side-cheek!)
  const earMat = plainSkinMat.clone();
  earMat.color.multiplyScalar(0.56);
  earMat.roughness = 0.88;
  const earInnerMat = plainSkinMat.clone();
  earInnerMat.color.multiplyScalar(0.32);
  earInnerMat.roughness = 0.94;
  ownedMaterials.push(earMat, earInnerMat);
  const earX = faceArchetype === 'broad_titan' ? 0.090 : faceArchetype === 'handsome_sharp' ? 0.0715 : 0.082;
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), earMat);
    ear.scale.set(0.28, 1.12, 0.62);
    ear.position.set(s * earX, -0.004, -0.006);
    ear.rotation.y = s * -0.26;
    headPivot.add(ear);
    const concha = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), earInnerMat);
    concha.scale.set(0.22, 0.86, 0.52);
    concha.position.set(s * (earX + 0.0024), -0.004, -0.004);
    concha.rotation.y = s * -0.26;
    headPivot.add(concha);
  }

  // Sculpted Curved Organic Eyelids & Living Fierce East-Asian Gaze (NO flat BoxGeometry Lego strips!)
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xb7a79a, roughness: 0.34 });
  const irisMat = new THREE.MeshStandardMaterial({
    color: 0x1e1008,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.09,
    metalness: 0.14,
  });
  const pupilMat = new THREE.MeshBasicMaterial({ color: 0x060302 });
  const catchMat = new THREE.MeshBasicMaterial({ color: 0xfff0d0 });
  const lashMat = new THREE.MeshStandardMaterial({ color: 0x100b09, roughness: 0.88 });
  const eyeGlowMats: THREE.MeshStandardMaterial[] = [irisMat];

  const eyePosX = faceArchetype === 'broad_titan' ? 0.0315 : faceArchetype === 'handsome_sharp' ? 0.0282 : 0.0298;
  // Seat eyeballs RIGHT inside sculpted orbital socket rim (adjusted for fuller youthful handsome_sharp mid-face!)
  const eyePosZ =
    faceArchetype === 'handsome_sharp' ? 0.0846
    : faceArchetype === 'fierce_hawk' ? 0.0792
    : faceArchetype === 'broad_titan' ? 0.0802
    : 0.0798;
  const eyeTilt =
    profile.id === 'guanyu' ? 0.22
    : faceArchetype === 'fierce_hawk' ? 0.24
    : faceArchetype === 'handsome_sharp' ? 0.08
    : 0.12;
  // Calm resolute almond phoenix eyes on handsome_sharp (DW Origins Zhao Yun — NOT startled wide bug-eyes!)
  const lidOpen =
    faceArchetype === 'broad_titan' ? 0.0046
    : faceArchetype === 'handsome_sharp' ? 0.0027
    : 0.0038;

  for (const s of [-1, 1]) {
    if (profile.eyepatch && s === 1) {
      // Total War: Three Kingdoms Xiahou Dun — sculpted dark-slate leather eye-cup seated snugly over socket + sleek diagonal strap!
      const patchMat = new THREE.MeshStandardMaterial({ color: 0x1f2622, roughness: 0.78, metalness: 0.14 });
      const cup = new THREE.Mesh(new THREE.SphereGeometry(0.0205, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), patchMat);
      cup.scale.set(1.18, 0.86, 0.42);
      cup.rotation.set(Math.PI * 0.5, 0.22, -0.18);
      cup.position.set(eyePosX, 0.007, eyePosZ + 0.0075);
      headPivot.add(cup);
      // Stitched dark-leather upper/lower rim edge
      const cupRim = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0024, 6, 16), mats.darkLeather);
      cupRim.scale.set(1.14, 0.84, 0.6);
      cupRim.rotation.set(0.08, 0.22, -0.18);
      cupRim.position.set(eyePosX, 0.007, eyePosZ + 0.0085);
      headPivot.add(cupRim);
      // Clean thin diagonal forehead-to-temple leather strap (never drooping across cheek/nose!)
      const strap = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(-0.048, 0.048, 0.074),
            new THREE.Vector3(0.002, 0.026, 0.092),
            new THREE.Vector3(eyePosX + 0.006, 0.009, 0.088),
            new THREE.Vector3(0.076, -0.004, 0.044),
            new THREE.Vector3(0.082, -0.002, -0.028),
          ],
          0.0052,
          0.0048,
          0.32
        ),
        mats.darkLeather
      );
      headPivot.add(strap);
      continue;
    }

    const eye = new THREE.Group();
    eye.position.set(s * eyePosX, 0.0055, eyePosZ);
    eye.rotation.y = s * 0.14; // follows curved orbital plane!

    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0096, 12, 9), scleraMat);
    ball.scale.set(faceArchetype === 'handsome_sharp' ? 1.24 : 1.18, faceArchetype === 'handsome_sharp' ? 0.48 : 0.52, 0.72);
    eye.add(ball);

    // Rich dark-umber iris + deep obsidian pupil + crisp corneal catchlight (larger soulful almond iris on handsome_sharp!)
    const isSharpEye = faceArchetype === 'handsome_sharp';
    const iris = new THREE.Mesh(new THREE.SphereGeometry(isSharpEye ? 0.0076 : 0.0068, 10, 8), irisMat);
    iris.scale.set(isSharpEye ? 0.94 : 0.88, isSharpEye ? 0.70 : 0.62, 0.42);
    iris.position.set(0, -0.0002, 0.0056);
    eye.add(iris);
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(isSharpEye ? 0.0032 : 0.0026, 8), pupilMat);
    pupil.position.set(0, -0.0002, 0.0085);
    eye.add(pupil);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(isSharpEye ? 0.0014 : 0.00125, 6), catchMat);
    dot.position.set(-0.0017, 0.0011, 0.0088);
    eye.add(dot);

    // Curved tapered 3D upper eyelid fold (epicanthic Han martial fold shadowing upper iris!)
    const upLidCurve = [
      new THREE.Vector3(-s * 0.0145, 0.0005, 0.0052),
      new THREE.Vector3(-s * 0.003, lidOpen + 0.0028, 0.0084),
      new THREE.Vector3(s * 0.007, lidOpen + 0.0038 + eyeTilt * 0.006, 0.0074),
      new THREE.Vector3(s * 0.0155, 0.0022 + eyeTilt * 0.011, 0.0028),
    ];
    eye.add(new THREE.Mesh(buildBeardLock(upLidCurve, 0.0034, 0.0026, 0.68), plainSkinMat));

    // Curved crisp dark upper eyelash line
    const lashPts = [
      new THREE.Vector3(-s * 0.0135, -0.0004, 0.0068),
      new THREE.Vector3(-s * 0.002, lidOpen + 0.0004, 0.0094),
      new THREE.Vector3(s * 0.0075, lidOpen + 0.0014 + eyeTilt * 0.006, 0.0084),
      new THREE.Vector3(s * 0.0145, 0.0010 + eyeTilt * 0.011, 0.0038),
    ];
    eye.add(new THREE.Mesh(buildBeardLock(lashPts, 0.0014, 0.0010, 0.55), lashMat));

    // Curved subtle lower eyelid rim
    const loLidPts = [
      new THREE.Vector3(-s * 0.0125, -0.0026, 0.0056),
      new THREE.Vector3(0, -lidOpen - 0.0012, 0.0078),
      new THREE.Vector3(s * 0.013, -0.0014 + eyeTilt * 0.008, 0.0034),
    ];
    eye.add(new THREE.Mesh(buildBeardLock(loLidPts, 0.0022, 0.0016, 0.62), plainSkinMat));

    // Chiseled tapered 3D sword / silkworm eyebrows (sleek straight-poised young sword-brows on handsome_sharp, zero steep cartoon V!)
    const browThickness = faceArchetype === 'broad_titan' ? 0.0044 : faceArchetype === 'fierce_hawk' ? 0.0038 : faceArchetype === 'handsome_sharp' ? 0.0028 : 0.0033;
    const browPts = faceArchetype === 'handsome_sharp'
      ? [
          new THREE.Vector3(-s * 0.0150, 0.0086, 0.0108),
          new THREE.Vector3(-s * 0.0025, 0.0108, 0.0124),
          new THREE.Vector3(s * 0.0095, 0.0132, 0.0094),
          new THREE.Vector3(s * 0.0200, 0.0144, 0.0032),
        ]
      : [
          new THREE.Vector3(-s * 0.0155, 0.0098, 0.0112),
          new THREE.Vector3(-s * 0.003, 0.0132, 0.0128),
          new THREE.Vector3(s * 0.009, 0.0168 + eyeTilt * 0.010, 0.0095),
          new THREE.Vector3(s * 0.0195, 0.0198 + eyeTilt * 0.015, 0.0032),
        ];
    eye.add(new THREE.Mesh(buildBeardLock(browPts, browThickness, 0.0011, 0.46), lashMat));

    headPivot.add(eye);
  }

  // Sculpted multi-strand warrior beards!
  let beardPivot: THREE.Group | null = null;
  if (profile.beardStyle !== 'none') {
    beardPivot = new THREE.Group();
    beardPivot.position.set(0, -0.056, 0.068);
    headPivot.add(beardPivot);

    // Sweeping handlebar moustache framing mouth
    for (const s of [-1, 1]) {
      const stachePts = [
        new THREE.Vector3(0, 0.013, 0.018),
        new THREE.Vector3(s * 0.028, 0.006, 0.016),
        new THREE.Vector3(s * 0.044, -0.022, 0.002),
        new THREE.Vector3(s * 0.046, profile.beardStyle === 'guanyu_long' ? -0.105 : -0.055, -0.006),
      ];
      beardPivot.add(new THREE.Mesh(buildBeardLock(stachePts, 0.013, 0.003, 0.55), hairMat));
    }

    if (profile.beardStyle === 'guanyu_long') {
      // Iconic five-strand majestic cascading beard (美髯公 — 11 layered sculpted locks!)
      for (let i = -5; i <= 5; i++) {
        const frac = i / 5;
        const len = 0.34 - Math.abs(frac) * 0.11 + (i % 2 === 0 ? 0.03 : 0);
        const x0 = frac * 0.052;
        const z0 = 0.016 - Math.abs(frac) * 0.032;
        const pts = [
          new THREE.Vector3(x0, -0.012, z0),
          new THREE.Vector3(x0 * 1.15, -len * 0.34, z0 + 0.038), // drapes over proud chest mirror!
          new THREE.Vector3(x0 * 1.05, -len * 0.72, z0 + 0.056),
          new THREE.Vector3(x0 * 0.78, -len, z0 + 0.048),
        ];
        const lock = new THREE.Mesh(buildBeardLock(pts, 0.017, 0.0035, 0.52), hairMat);
        lock.castShadow = true;
        beardPivot.add(lock);
      }
      // Sideburn whiskers joining cap to beard
      for (const s of [-1, 1]) {
        const sb = [
          new THREE.Vector3(s * 0.074, 0.065, -0.048),
          new THREE.Vector3(s * 0.068, 0.005, -0.025),
          new THREE.Vector3(s * 0.052, -0.085, 0.005),
        ];
        beardPivot.add(new THREE.Mesh(buildBeardLock(sb, 0.012, 0.004, 0.45), hairMat));
      }
    } else if (profile.beardStyle === 'zhangfei_wild') {
      // Zhang Fei's bristling ferocious flared beard (燕颔虎须)
      for (let i = -6; i <= 6; i++) {
        const f = i / 6;
        const len = 0.15 + (1 - Math.abs(f)) * 0.06 + (Math.abs(i) % 2) * 0.03;
        const pts = [
          new THREE.Vector3(f * 0.068, -0.004, 0.012 - Math.abs(f) * 0.045),
          new THREE.Vector3(f * 0.115, -len * 0.5, 0.028 - Math.abs(f) * 0.03),
          new THREE.Vector3(f * 0.135, -len, 0.02 - Math.abs(f) * 0.03),
        ];
        beardPivot.add(new THREE.Mesh(buildBeardLock(pts, 0.021, 0.005, 0.65), hairMat));
      }
    } else if (profile.beardStyle === 'rugged') {
      for (let i = -4; i <= 4; i++) {
        const f = i / 4;
        const pts = [
          new THREE.Vector3(f * 0.056, -0.012, 0.012 - Math.abs(f) * 0.038),
          new THREE.Vector3(f * 0.062, -0.095 + Math.abs(f) * 0.03, 0.02 - Math.abs(f) * 0.025),
        ];
        beardPivot.add(new THREE.Mesh(buildBeardLock(pts, 0.018, 0.005, 0.55), hairMat));
      }
    } else {
      // Dignified scholar / Cao-Wei goatee
      for (let i = -1; i <= 1; i++) {
        const pts = [
          new THREE.Vector3(i * 0.014, -0.018, 0.016),
          new THREE.Vector3(i * 0.012, -0.088, 0.026),
          new THREE.Vector3(i * 0.006, -0.145, 0.022),
        ];
        beardPivot.add(new THREE.Mesh(buildBeardLock(pts, 0.012, 0.0025, 0.55), hairMat));
      }
    }
  }

  // Armor Zone: Authentic Han Headgear!
  const helmZone = new THREE.Group();
  headPivot.add(helmZone);
  const featherPivots: THREE.Group[] = [];

  if (profile.headgear === 'guanyu_cap') {
    // Guan Yu's iconic pleated emerald soft cloth headwrap (绿巾帻) — snug rounded dome, gold brow band, bronze clasp!
    const capWrap = new THREE.Mesh(
      new THREE.SphereGeometry(0.093, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      robeMat
    );
    capWrap.position.set(0, 0.042, -0.006);
    capWrap.scale.set(1.01, 0.88, 1.12);
    helmZone.add(capWrap);
    const capBase = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.088, 0.048, 16), robeMat);
    capBase.position.set(0, 0.095, -0.012);
    capBase.scale.set(0.98, 1, 1.08);
    helmZone.add(capBase);
    const topKnot = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.058, 0.042, 12), robeMat);
    topKnot.position.set(0, 0.132, -0.018);
    topKnot.rotation.x = -0.14;
    helmZone.add(topKnot);
    const goldBand = new THREE.Mesh(
      new THREE.TorusGeometry(0.088, 0.018, 8, 22),
      mats.makeBrocade('#d4ab58', '#8a6424', 52)
    );
    goldBand.rotation.x = Math.PI * 0.5 + 0.16;
    goldBand.scale.set(0.99, 1.09, 0.92);
    goldBand.position.set(0, 0.056, -0.002);
    helmZone.add(goldBand);
    const upperBand = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.008, 6, 16), goldMat);
    upperBand.rotation.x = Math.PI * 0.5 - 0.12;
    upperBand.position.set(0, 0.118, -0.016);
    helmZone.add(upperBand);
    // Embossed bronze frontal jade clasp (眉心金扣)
    const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.030, 0.018), goldMat);
    clasp.position.set(0, 0.066, 0.095);
    helmZone.add(clasp);
    // Trailing pleated emerald cloth ribbons draped over neck & shoulders
    for (const s of [-1, 1]) {
      const rp = new THREE.Group();
      rp.position.set(s * 0.044, 0.032, -0.086);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.29, 0.009), robeMat);
      rib.position.set(s * 0.022, -0.135, -0.014);
      rib.rotation.set(0.24, s * 0.15, s * 0.22);
      rp.add(rib);
      helmZone.add(rp);
      featherPivots.push(rp);
    }
  } else if (profile.headgear === 'lubu_crown') {
    // Lu Bu: swept warrior hair + layered temple locks + Wo Long inspired iron-gold demon-brow half-frame +
    // Triple-Fork Purple-Gold Crown (三叉束发紫金冠) & twin barred pheasant plumes! (Existing body armor untouched!)
    const hairBun = new THREE.Mesh(new THREE.SphereGeometry(0.094, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), hairMat);
    hairBun.scale.set(1.01, 0.94, 1.09);
    hairBun.position.set(0, 0.048, -0.008);
    headPivot.add(hairBun);
    // Layered wind-swept curved dark hair locks framing fierce cheekbones (stays intact when crown shatters!)
    for (const s of [-1, 1]) {
      const lockOuter = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(s * 0.070, 0.048, 0.036),
            new THREE.Vector3(s * 0.082, 0.004, 0.026),
            new THREE.Vector3(s * 0.076, -0.052, 0.012),
            new THREE.Vector3(s * 0.068, -0.096, -0.008),
          ],
          0.015,
          0.003,
          0.42
        ),
        hairMat
      );
      const lockWild = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(s * 0.054, 0.052, 0.062),
            new THREE.Vector3(s * 0.064, 0.015, 0.068),
            new THREE.Vector3(s * 0.058, -0.025, 0.062),
          ],
          0.009,
          0.0018,
          0.35
        ),
        hairMat
      );
      headPivot.add(lockOuter, lockWild);
    }
    const napeHair = new THREE.Mesh(
      new THREE.CylinderGeometry(0.084, 0.076, 0.135, 12, 1, false, Math.PI * 0.62, Math.PI * 0.76),
      hairMat
    );
    napeHair.position.set(0, -0.024, -0.022);
    headPivot.add(napeHair);
    // Subtle dark wolf-fur collar ruff framing neck transition (Wo Long close-up mood!)
    const furMat = new THREE.MeshStandardMaterial({ color: 0x2c2826, roughness: 0.96, metalness: 0.02 });
    const furRuff = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.024, 6, 16, Math.PI * 1.4), furMat);
    furRuff.rotation.set(Math.PI * 0.5 + 0.14, 0, Math.PI * 0.8);
    furRuff.position.set(0, 0.525, -0.012);
    torsoPivot.add(furRuff);
    const hband = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.013, 8, 22), mats.crimsonSilk);
    hband.rotation.x = Math.PI * 0.5 + 0.10;
    hband.scale.set(1.00, 1.09, 0.94);
    hband.position.set(0, 0.062, -0.004);
    helmZone.add(hband);
    // Sculpted bronze-gold war-brow eagle diadem curving ABOVE the eyes so glowing crimson eyes read clearly!
    const diademIron = new THREE.MeshStandardMaterial({ color: 0x2a2524, roughness: 0.34, metalness: 0.86 });
    for (const s of [-1, 1]) {
      const browWing = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(0, 0.044, 0.098),
            new THREE.Vector3(s * 0.026, 0.058, 0.092),
            new THREE.Vector3(s * 0.060, 0.060, 0.072),
            new THREE.Vector3(s * 0.084, 0.042, 0.032),
          ],
          0.010,
          0.0055,
          0.35
        ),
        diademIron
      );
      const goldTrim = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(0, 0.050, 0.101),
            new THREE.Vector3(s * 0.030, 0.064, 0.094),
            new THREE.Vector3(s * 0.066, 0.063, 0.070),
          ],
          0.0042,
          0.0020,
          0.4
        ),
        goldMat
      );
      helmZone.add(browWing, goldTrim);
    }
    const nasalBar = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.036, 4), goldMat);
    nasalBar.rotation.x = Math.PI;
    nasalBar.position.set(0, 0.046, 0.099);
    nasalBar.scale.set(0.95, 1.0, 0.42);
    helmZone.add(nasalBar);
    // Flowing red headband side-tails!
    for (const s of [-1, 1]) {
      const tp = new THREE.Group();
      tp.position.set(s * 0.03, 0.045, -0.095);
      const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.44), mats.crimsonSilk);
      tail.position.set(s * 0.06, -0.15, -0.14);
      tail.rotation.set(0.85, s * 0.35, 0);
      tp.add(tail);
      helmZone.add(tp);
      featherPivots.push(tp);
    }
    // Ornate triple-fork golden crown (三叉紫金冠) with side prongs
    const crownBase = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.088, 12), goldMat);
    crownBase.position.set(0, 0.145, -0.012);
    helmZone.add(crownBase);
    for (const ang of [-0.5, 0, 0.5]) {
      const prong = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.075, 5), goldMat);
      prong.position.set(Math.sin(ang) * 0.038, 0.195, -0.012 + Math.cos(ang) * 0.01);
      prong.rotation.z = -ang * 0.7;
      helmZone.add(prong);
    }
    // Red collar tuft around feather roots
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.085, 8), mats.crimsonSilk);
    tuft.rotation.x = Math.PI;
    tuft.position.set(0, 0.165, -0.012);
    helmZone.add(tuft);
    // Iconic twin gracefully sweeping barred pheasant tail feathers (~0.68m long!)
    const fMat = createPheasantFeatherMat();
    for (const s of [-1, 1]) {
      const fp = new THREE.Group();
      fp.position.set(s * 0.022, 0.185, -0.015);
      const fGeo = new THREE.PlaneGeometry(0.068, 0.68, 2, 12);
      fGeo.translate(0, 0.34, 0);
      const pa = fGeo.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        const y = pa.getY(i);
        const t = Math.max(0, Math.min(1, y / 0.68)); // clamp prevents Math.pow(-eps, 1.45) = NaN!
        // Graceful S-curve sweeping backward & outward!
        pa.setX(i, pa.getX(i) + s * Math.pow(t, 1.45) * 0.24);
        pa.setZ(i, -Math.pow(t, 1.8) * 0.36 + Math.sin(t * Math.PI) * 0.05);
      }
      fGeo.computeVertexNormals();
      const feather = new THREE.Mesh(fGeo, fMat);
      fp.add(feather);
      helmZone.add(fp);
      featherPivots.push(fp);
    }
  } else if (profile.headgear === 'silver_crest') {
    // Zhao Yun (DW Origins × Total War: Three Kingdoms): swept black hair dome, layered diagonal temple bangs &
    // sideburns framing sharp cheekbones, silver-embroidered Han headband (抹额), topknot crown & white plume!
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.090, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), hairMat);
    hairTop.scale.set(0.98, 0.94, 1.09);
    hairTop.position.set(0, 0.050, -0.006);
    headPivot.add(hairTop);

    // Sweeping back warrior hair curtain (stays on headPivot when silver crown/headband shatters!)
    const napeHair = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.068, 0.125, 12, 1, false, Math.PI * 0.62, Math.PI * 0.76),
      hairMat
    );
    napeHair.position.set(0, -0.024, -0.018);
    headPivot.add(napeHair);

    // Parted wind-swept diagonal bangs & razor sideburn strands framing cheekbones (kills bare Lego head!)
    for (const s of [-1, 1]) {
      // Inner cheek-framing bang strand sweeping down from headband temple
      const innerBang = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(s * 0.020, 0.072, 0.078),
            new THREE.Vector3(s * 0.056, 0.042, 0.078),
            new THREE.Vector3(s * 0.068, -0.008, 0.060),
            new THREE.Vector3(s * 0.062, -0.054, 0.042),
          ],
          0.013,
          0.0022,
          0.36
        ),
        hairMat
      );
      // Tapered outer temple sideburn lock hugging ear & sculpted rear jaw corner (zero clipping with refined jaw!)
      const sideLock = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(s * 0.064, 0.054, 0.036),
            new THREE.Vector3(s * 0.078, 0.002, 0.024),
            new THREE.Vector3(s * 0.073, -0.056, 0.012),
            new THREE.Vector3(s * 0.062, -0.088, 0.004),
          ],
          0.014,
          0.0025,
          0.38
        ),
        hairMat
      );
      // Fine wisp closer to brow corner for heroic motion
      const wisp = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(s * 0.012, 0.068, 0.084),
            new THREE.Vector3(s * 0.044, 0.028, 0.084),
            new THREE.Vector3(s * 0.052, -0.014, 0.074),
          ],
          0.0065,
          0.0014,
          0.32
        ),
        hairMat
      );
      headPivot.add(innerBang, sideLock, wisp);
    }

    // Crisp Han warrior headband (抹额 — deep slate-teal silk banded with forged silver V-emblem!)
    const headbandMat = new THREE.MeshStandardMaterial({ color: 0x22403a, roughness: 0.62, metalness: 0.16 });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.014, 8, 24), headbandMat);
    band.rotation.x = Math.PI * 0.5 + 0.14;
    band.scale.set(0.97, 1.09, 0.92);
    band.position.set(0, 0.054, -0.001);
    helmZone.add(band);
    // Silver upper/lower trim rails & crisp V-shaped dragon brow plate
    const bandTrim = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.0032, 5, 22), mats.forgedSteel);
    bandTrim.rotation.x = Math.PI * 0.5 + 0.14;
    bandTrim.scale.set(0.97, 1.09, 1.0);
    bandTrim.position.set(0, 0.044, 0.001);
    helmZone.add(bandTrim);
    const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.036, 4), mats.forgedSteel);
    chevron.rotation.x = Math.PI;
    chevron.scale.set(1.15, 1.0, 0.35);
    chevron.position.set(0, 0.050, 0.095);
    helmZone.add(chevron);
    // Flowing white silk headband tie ribbons trailing behind topknot!
    for (const s of [-1, 1]) {
      const rp = new THREE.Group();
      rp.position.set(s * 0.022, 0.042, -0.090);
      const rib = new THREE.Mesh(
        new THREE.PlaneGeometry(0.028, 0.32),
        new THREE.MeshStandardMaterial({ color: 0xdce1e6, roughness: 0.65, side: THREE.DoubleSide })
      );
      rib.position.set(s * 0.03, -0.13, -0.08);
      rib.rotation.set(0.55, s * 0.25, 0);
      rp.add(rib);
      helmZone.add(rp);
      featherPivots.push(rp);
    }

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.031, 0.072, 12), mats.forgedSteel);
    crown.position.set(0, 0.144, -0.012);
    helmZone.add(crown);
    const hairKnot = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), hairMat);
    hairKnot.position.set(0, 0.172, -0.014);
    helmZone.add(hairKnot);
    const plumePivot = new THREE.Group();
    plumePivot.position.set(0, 0.184, -0.016);
    const plume = new THREE.Mesh(
      buildBeardLock(
        [
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, 0.06, -0.09),
          new THREE.Vector3(0, -0.08, -0.24),
          new THREE.Vector3(0, -0.28, -0.29),
        ],
        0.028,
        0.006,
        0.8
      ),
      new THREE.MeshStandardMaterial({ color: 0xebe8de, roughness: 0.62 })
    );
    plumePivot.add(plume);
    helmZone.add(plumePivot);
    featherPivots.push(plumePivot);
  } else if (profile.headgear === 'winged_helm') {
    // Zhang Liao's iconic twin-winged Wei gilded iron war helm (双翼鎏金兜鍪)
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.098, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      armorMat
    );
    bowl.position.set(0, 0.038, -0.004);
    bowl.scale.set(0.99, 1.12, 1.10);
    bowl.castShadow = true;
    helmZone.add(bowl);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.032, 0.055), goldMat);
    brow.position.set(0, 0.056, 0.088);
    helmZone.add(brow);
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.22, 0.095), goldMat);
      wing.position.set(s * 0.115, 0.135, -0.02);
      wing.rotation.z = s * -0.46;
      wing.rotation.y = s * -0.25;
      helmZone.add(wing);
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.115, 0.072), armorMat);
      cheek.position.set(s * 0.094, -0.012, -0.004);
      cheek.rotation.z = s * -0.14;
      helmZone.add(cheek);
    }
    const plumePivot = new THREE.Group();
    plumePivot.position.set(0, 0.17, -0.02);
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.24, 8), new THREE.MeshStandardMaterial({ color: 0x3b86b8, roughness: 0.58 }));
    plume.position.set(0, 0.05, -0.09);
    plume.rotation.x = -1.05;
    plumePivot.add(plume);
    helmZone.add(plumePivot);
    featherPivots.push(plumePivot);
  } else if (profile.headgear === 'lion_helm') {
    // Ma Chao's legendary Xiliang Silver Lion-Crown Helmet (狮盔兽带 · 锦马超!)
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.102, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      armorMat
    );
    bowl.position.set(0, 0.036, -0.004);
    bowl.scale.set(1.02, 1.12, 1.12);
    bowl.castShadow = true;
    helmZone.add(bowl);
    const lionBrow = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), goldMat);
    lionBrow.position.set(0, 0.092, 0.088);
    lionBrow.scale.set(1.18, 0.78, 0.65);
    helmZone.add(lionBrow);
    const maneRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 6, 14), goldMat);
    maneRing.position.set(0, 0.055, -0.004);
    maneRing.rotation.x = Math.PI * 0.5;
    helmZone.add(maneRing);
    const plumePivot = new THREE.Group();
    plumePivot.position.set(0, 0.18, -0.01);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.08, 7), goldMat);
    plumePivot.add(spire);
    const whitePlume = new THREE.Mesh(
      new THREE.ConeGeometry(0.046, 0.34, 8),
      new THREE.MeshStandardMaterial({ color: 0xedeae0, roughness: 0.56 })
    );
    whitePlume.position.set(0, 0.07, -0.13);
    whitePlume.rotation.x = -1.12;
    plumePivot.add(whitePlume);
    helmZone.add(plumePivot);
    featherPivots.push(plumePivot);
  } else if (profile.headgear === 'tiger_band') {
    // Xu Chu's fierce braided hair knot, wild framing temple locks & gilded bronze tiger-head headband!
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.100, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.48),
      hairMat
    );
    hair.scale.set(1.06, 0.92, 1.06);
    hair.position.set(0, 0.050, -0.008);
    helmZone.add(hair);
    for (const s of [-1, 1]) {
      const wildLock = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(s * 0.078, 0.048, 0.028),
            new THREE.Vector3(s * 0.095, -0.004, 0.018),
            new THREE.Vector3(s * 0.090, -0.068, 0.002),
          ],
          0.020,
          0.004,
          0.48
        ),
        hairMat
      );
      helmZone.add(wildLock);
    }
    const topknot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.054, 0.095, 8),
      hairMat
    );
    topknot.position.set(0, 0.135, -0.025);
    helmZone.add(topknot);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.014, 8, 20), bronzeMat);
    band.position.set(0, 0.060, -0.004);
    band.rotation.x = Math.PI * 0.5 + 0.06;
    helmZone.add(band);
    // Embossed curved bronze tiger medallion (replaces blocky flat rectangle!)
    const tigerMedallion = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.030, 0.014, 8), goldMat);
    tigerMedallion.rotation.x = Math.PI * 0.5;
    tigerMedallion.scale.set(1.22, 1.0, 0.78);
    tigerMedallion.position.set(0, 0.062, 0.096);
    const tigerBoss = new THREE.Mesh(new THREE.OctahedronGeometry(0.015, 1), bronzeMat);
    tigerBoss.scale.set(1.15, 0.9, 0.55);
    tigerBoss.position.set(0, 0.062, 0.104);
    helmZone.add(tigerMedallion, tigerBoss);
  } else if (profile.headgear === 'scholar_cap') {
    // Zhuge Liang's tall pleated silk lun-jin (纶巾)
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.086, 0.155, 12), robeMat);
    cap.position.set(0, 0.11, -0.008);
    cap.scale.set(0.95, 1, 1.08);
    helmZone.add(cap);
    const frontCrest = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.092, 0.018), bronzeMat);
    frontCrest.position.set(0, 0.098, 0.082);
    helmZone.add(frontCrest);
  } else {
    // Authentic Han Iron Domed War Helmet (兜鍪) with riveted brim, cheek-guards & flared lamellar neck guard!
    const isWei = profile.headgear === 'wei_helm';
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.098, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      isWei ? bronzeMat : armorMat
    );
    bowl.position.set(0, 0.036, -0.004);
    bowl.scale.set(0.99, 1.08, 1.10);
    bowl.castShadow = true;
    helmZone.add(bowl);
    // Forehead riveted visor peak
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.022, 0.055), bronzeMat);
    visor.position.set(0, 0.052, 0.088);
    visor.rotation.x = 0.25;
    helmZone.add(visor);
    // V10.0 Curved 3-tier segmented lamellar cheek/ear guards (`护耳`) & flared `顿项` neck apron!
    for (const s of [-1, 1]) {
      for (let tier = 0; tier < 3; tier++) {
        const rC = 0.094 + tier * 0.008;
        const cheekArc = new THREE.CylinderGeometry(
          rC,
          rC + 0.007,
          0.044,
          7,
          1,
          true,
          s > 0 ? Math.PI * 0.30 : -Math.PI * 0.72,
          Math.PI * 0.42
        );
        const cheek = new THREE.Mesh(cheekArc, tier === 2 ? bronzeMat : tassetMat);
        cheek.position.set(0, 0.018 - tier * 0.039, -0.004);
        helmZone.add(cheek);
      }
    }
    for (let tier = 0; tier < 3; tier++) {
      const rA = 0.096 + tier * 0.012;
      const apron = new THREE.Mesh(
        new THREE.CylinderGeometry(rA, rA + 0.012, 0.046, 12, 1, true, Math.PI * 0.58, Math.PI * 0.84),
        tier === 2 ? bronzeMat : tassetMat
      );
      apron.position.set(0, 0.012 - tier * 0.040, -0.014);
      helmZone.add(apron);
    }
    // Finial spike + crimson plume
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.085, 8), goldMat);
    spire.position.set(0, 0.165, -0.004);
    helmZone.add(spire);
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.14, 8), mats.crimsonSilk);
    plume.position.set(0, 0.19, -0.065);
    plume.rotation.x = -1.1;
    helmZone.add(plume);
  }

  // V9.0 Under-helm battle-worn hair & padded cloth coif lining (revealed when helm shatters — never a bald egg!)
  const underHelmGroup = new THREE.Group();
  underHelmGroup.name = 'helm-under-reveal';
  underHelmGroup.visible = false;
  headPivot.add(underHelmGroup);
  const alreadyHasBaseHair = profile.headgear === 'silver_crest' || profile.headgear === 'lubu_crown';
  if (!alreadyHasBaseHair) {
    const baseHairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.091, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.50),
      hairMat
    );
    baseHairCap.scale.set(0.99, 0.95, 1.09);
    baseHairCap.position.set(0, 0.048, -0.006);
    underHelmGroup.add(baseHairCap);
    // Padded linen under-helmet sweat/coif wrap (头衬垫巾)
    const coifBand = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.011, 6, 18), tunicMat);
    coifBand.rotation.x = Math.PI * 0.5 + 0.15;
    coifBand.scale.set(0.97, 1.09, 0.85);
    coifBand.position.set(0, 0.050, -0.002);
    underHelmGroup.add(coifBand);
    // Disheveled warrior topknot & nape locks after helmet is cleaved off
    const looseBun = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), hairMat);
    looseBun.scale.set(0.96, 1.12, 1.08);
    looseBun.position.set(0, 0.125, -0.018);
    underHelmGroup.add(looseBun);
    const bunTie = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.005, 5, 10), tornStrapMat);
    bunTie.rotation.x = Math.PI * 0.5;
    bunTie.position.set(0, 0.112, -0.018);
    underHelmGroup.add(bunTie);
    for (const s of [-1, 1]) {
      const stray = new THREE.Mesh(
        buildBeardLock(
          [
            new THREE.Vector3(s * 0.058, 0.052, 0.048),
            new THREE.Vector3(s * 0.072, 0.008, 0.040),
            new THREE.Vector3(s * 0.068, -0.042, 0.026),
          ],
          0.010,
          0.002,
          0.36
        ),
        hairMat
      );
      underHelmGroup.add(stray);
    }
  } else {
    // Zhao Yun / Lu Bu keep their full hair; shattering crown leaves a loose disheveled topknot
    const messyKnot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), hairMat);
    messyKnot.scale.set(0.95, 1.15, 1.12);
    messyKnot.position.set(0, 0.122, -0.022);
    underHelmGroup.add(messyKnot);
    const looseBand = new THREE.Mesh(new THREE.TorusGeometry(0.084, 0.008, 6, 18), tunicMat);
    looseBand.rotation.x = Math.PI * 0.5 + 0.18;
    looseBand.rotation.z = 0.09;
    looseBand.scale.set(0.96, 1.08, 0.80);
    looseBand.position.set(0, 0.052, -0.002);
    underHelmGroup.add(looseBand);
  }

  // --- Articulated Arms + Sculpted Lamellar Pauldrons ---
  const rShoulder = new THREE.Group();
  rShoulder.position.set(-0.255, 0.44, 0); // character's right arm (facing +Z, right is -X)
  torsoPivot.add(rShoulder);

  const lShoulder = new THREE.Group();
  lShoulder.position.set(0.255, 0.44, 0); // character's left arm (+X)
  torsoPivot.add(lShoulder);

  // Guan Yu wears draped green silk over right shoulder & iconic bronze beast pauldron on left!
  const rPauldronZone = buildLamellarPauldron(-1, profile.hasAsymRobe ? rSleeveMat : rPaulArmorMat, bronzeMat, goldMat, !profile.hasAsymRobe);
  rShoulder.add(rPauldronZone);
  const lPauldronZone = buildLamellarPauldron(1, lPaulArmorMat, bronzeMat, goldMat, true);
  lShoulder.add(lPauldronZone);

  // V10.0 Authentic `筒袖铠` (Tubular lamellar upper-arm sleeves — 《南史》 "诸葛亮筒袖铠") for Zhao Yun, Zhang Fei & Taishi Ci!
  // Attached inside rPauldronZone/lPauldronZone so they shatter cleanly alongside shoulder armor (zero break clipping!).
  if (isTongXiuHero) {
    for (const [zone, pMat] of [
      [rPauldronZone, rPaulArmorMat],
      [lPauldronZone, lPaulArmorMat],
    ] as const) {
      pMat.side = THREE.DoubleSide;
      for (let tier = 0; tier < 3; tier++) {
        const rTop = 0.096 - tier * 0.004;
        const rBot = rTop + 0.008;
        const tube = new THREE.Mesh(
          new THREE.CylinderGeometry(rTop, rBot, 0.056, 12, 1, true),
          pMat
        );
        tube.position.set(0, -0.115 - tier * 0.050, 0);
        tube.castShadow = true;
        zone.add(tube);
        const cord = new THREE.Mesh(
          new THREE.TorusGeometry(rBot + 0.001, 0.0042, 5, 14),
          tier === 2 ? bronzeMat : goldMat
        );
        cord.rotation.x = Math.PI * 0.5;
        cord.position.set(0, -0.141 - tier * 0.050, 0);
        zone.add(cord);
      }
    }
  }

  const rPaulBreakReveal = new THREE.Group();
  rPaulBreakReveal.name = 'rPauldron-under-reveal';
  rPaulBreakReveal.visible = false;
  rShoulder.add(rPaulBreakReveal);

  const lPaulBreakReveal = new THREE.Group();
  lPaulBreakReveal.name = 'lPauldron-under-reveal';
  lPaulBreakReveal.visible = false;
  lShoulder.add(lPaulBreakReveal);

  const buildArm = (
    shoulder: THREE.Group,
    sideSign: number,
    sleeveMat: THREE.MeshStandardMaterial,
    armArmorMat: THREE.MeshStandardMaterial,
    padMat: THREE.MeshStandardMaterial,
    armTunicMat: THREE.MeshStandardMaterial,
    breakReveal: THREE.Group
  ): THREE.Group => {
    // Organic rounded deltoid / pleated linen tunic shoulder cap (cleanly visible if outer pauldron shatters!)
    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.090, 12, 10), armTunicMat);
    delt.scale.set(1.00, 0.94, 0.90);
    delt.position.set(-sideSign * 0.012, -0.02, 0);
    shoulder.add(delt);

    // Quilted leather shoulder liner & severed pauldron laces (revealed ONLY on pauldron break — zero clipping!)
    const padCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.101, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
      padMat
    );
    padCap.scale.set(1.03, 0.92, 0.95);
    padCap.position.set(-sideSign * 0.008, -0.004, 0);
    padCap.rotation.z = sideSign * -0.22;
    breakReveal.add(padCap);
    // Double circumferential leather lacing straps wrapping cleanly OUTSIDE the r=0.084 silk bicep sleeve!
    for (let k = 0; k < 2; k++) {
      const strapRad = k === 0 ? 0.089 : 0.091;
      const strapRing = new THREE.Mesh(new THREE.TorusGeometry(strapRad, 0.0065, 6, 16), tornStrapMat);
      strapRing.rotation.x = Math.PI * 0.5 + (k === 0 ? 0.06 : -0.04);
      strapRing.position.set(0, -0.088 - k * 0.048, 0);
      breakReveal.add(strapRing);
    }
    // Dangling severed tie strap + small bronze lacing buckle safely outside sleeve surface
    const looseTie = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.098, 0.008), tornStrapMat);
    looseTie.position.set(sideSign * 0.086, -0.098, 0.046);
    looseTie.rotation.set(0.14, sideSign * 0.48, sideSign * 0.22);
    breakReveal.add(looseTie);
    const buckleRing = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0035, 5, 10), bronzeMat);
    buckleRing.position.set(sideSign * 0.064, 0.022, 0.072);
    buckleRing.rotation.y = sideSign * 0.5;
    breakReveal.add(buckleRing);

    // Muscular draped silk upper sleeve (LatheGeometry with natural fullness near bicep & elbow crease)
    const sleevePts = [
      new THREE.Vector2(0.060, -0.29),
      new THREE.Vector2(0.078, -0.22),
      new THREE.Vector2(0.084, -0.13),
      new THREE.Vector2(0.076, -0.02),
    ];
    const upper = new THREE.Mesh(new THREE.LatheGeometry(sleevePts, 12), sleeveMat);
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.29, 0);
    shoulder.add(elbow);

    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), bronzeMat);
    elbowCap.scale.set(0.95, 0.88, 1.02);
    elbow.add(elbowCap);

    // Tapered lamellar iron-and-leather forearm bracer (护臂)
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.060, 0.045, 0.26, 12), armArmorMat);
    bracer.position.y = -0.135;
    bracer.castShadow = true;
    elbow.add(bracer);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.009, 6, 12), bronzeMat);
    cuff.rotation.x = Math.PI * 0.5;
    cuff.position.y = -0.255;
    elbow.add(cuff);

    // Sculpted weathered leather-and-bronze gauntleted clenched fist (NOT a flat beige box!)
    const fist = new THREE.Group();
    fist.position.set(0, -0.295, 0.008);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), mats.darkLeather);
    palm.scale.set(0.86, 1.02, 0.78);
    fist.add(palm);
    // Curled armored fingers wrapping around weapon grip
    for (let f = 0; f < 4; f++) {
      const fing = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.026, 4, 6), mats.darkLeather);
      fing.rotation.x = Math.PI * 0.45;
      fing.position.set((f - 1.5) * 0.0155, -0.026, 0.018);
      fist.add(fing);
    }
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.024, 4, 6), plainSkinMat);
    thumb.rotation.set(0.55, 0, sideSign * 0.65);
    thumb.position.set(sideSign * 0.032, -0.006, 0.026);
    fist.add(thumb);
    const knucklePlate = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6, 0, Math.PI, 0, Math.PI), bronzeMat);
    knucklePlate.scale.set(0.92, 0.84, 0.46);
    knucklePlate.position.set(0, -0.006, 0.018);
    fist.add(knucklePlate);
    elbow.add(fist);
    return elbow;
  };

  const rElbow = buildArm(rShoulder, -1, rSleeveMat, rPaulArmorMat, rPadMat, rTunicMat, rPaulBreakReveal);
  const lElbow = buildArm(lShoulder, 1, lSleeveMat, lPaulArmorMat, lPadMat, lTunicMat, lPaulBreakReveal);

  // Mount real swordsmith / bespoke Three Kingdoms weapon in right hand (lightweight persistent blood!)
  const weapon = createTKWeaponRig(profile.weapon, mats, {
    shieldColor: profile.robeColor,
    forHero: true,
    lightweightBlood: true,
    seedSalt: profile.id,
  });
  // ── 握持感：以前兵器是“插在手里”——杆心正好穿过拳头中心，像插在木桩上。
  // 现在把杆心压到掌心前方 1.6cm、抬到指根下方，再给一点内旋（roll），让虎口真正“咬”住杆身；
  // 长兵（枪/戟/偃月刀）比短兵再往前送一点，符合前手距重心更近的握法。
  const isPoleGrip = weapon.spec.category === 'polearm';
  weapon.root.position.set(0.004, isPoleGrip ? -0.352 : -0.318, isPoleGrip ? 0.040 : 0.030);
  weapon.root.rotation.set(Math.PI * 0.42, 0, isPoleGrip ? -0.10 : -0.06); // 杆身贴合虎口，略向内收
  rElbow.add(weapon.root);

  if (weapon.shieldGroup) {
    weapon.shieldGroup.position.set(0.07, -0.16, 0.04);
    weapon.shieldGroup.rotation.y = Math.PI * 0.45;
    lElbow.add(weapon.shieldGroup);
  }

  // Telegraph flash glint anchored near weapon head (white parryable / crimson unblockable cue!)
  const telegraphGlint = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.14, 0),
    new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  telegraphGlint.position.set(0, weapon.spec.bladeLength * 0.76, 0);
  weapon.root.add(telegraphGlint);

  // --- Articulated Legs + Lamellar Shin Greaves + Upturned Iron-Toed Han War Boots! ---
  const buildLeg = (sx: number): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.115, -0.06, 0);
    pelvis.add(hip);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.070, 0.44, 10), mats.darkLeather);
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    hip.add(knee);

    const kneeGuard = new THREE.Mesh(new THREE.SphereGeometry(0.066, 8, 6), bronzeMat);
    kneeGuard.scale.set(0.9, 1.0, 0.72);
    kneeGuard.position.z = 0.022;
    knee.add(kneeGuard);

    // Lamellar shin greave (护胫)
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.048, 0.40, 10), armorMat);
    shin.position.y = -0.20;
    shin.castShadow = true;
    knee.add(shin);
    // Red cord boot lacing bands
    const lace = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.008, 6, 10), mats.crimsonSilk);
    lace.rotation.x = Math.PI * 0.5;
    lace.position.y = -0.35;
    knee.add(lace);

    // Upturned iron-toed Han war boot (翘头战靴 — Total War Guan Yu detail!)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.068, 0.22), mats.darkLeather);
    foot.position.set(0, -0.41, 0.048);
    foot.castShadow = true;
    knee.add(foot);
    const toeCap = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.088, 6), mats.forgedSteel);
    toeCap.rotation.x = Math.PI * 0.5 - 0.38; // proud upward curl!
    toeCap.position.set(0, -0.405, 0.168);
    knee.add(toeCap);

    return { hip, knee };
  };

  const rLeg = buildLeg(-1);
  const lLeg = buildLeg(1);

  const armorZones: Record<ArmorZoneId, THREE.Group> = {
    helm: helmZone,
    cuirass: cuirassZone,
    rPauldron: rPauldronZone,
    lPauldron: lPauldronZone,
  };

  // Heroic idle martial stance pose
  rShoulder.rotation.set(-0.35, -0.15, -0.18);
  rElbow.rotation.set(-0.55, 0, 0);
  lShoulder.rotation.set(-0.22, 0.25, 0.22);
  lElbow.rotation.set(-0.62, 0, 0);

  // Lossless per-bone static mesh batching: cuts ~110 draw calls per hero down to ~18–26
  // while keeping EVERY articulated joint, armor-break zone, weapon, eye-glow, cape & plume 100% intact!
  const stopGroups = new Set<THREE.Object3D>([
    // bodyScale is the LOD switch: the far-field proxy replaces the whole body, so the batcher must
    // keep every body mesh *inside* it (a root-level merge would hoist them out and make
    // bodyScale.visible a no-op).
    bodyScale,
    torsoPivot,
    headPivot,
    rShoulder,
    rElbow,
    lShoulder,
    lElbow,
    rLeg.hip,
    rLeg.knee,
    lLeg.hip,
    lLeg.knee,
    capePivot,
    helmZone,
    cuirassZone,
    rPauldronZone,
    lPauldronZone,
    cuirassBreakReveal,
    rPaulBreakReveal,
    lPaulBreakReveal,
    underHelmGroup,
    weapon.root,
    ...featherPivots,
  ]);
  if (beardPivot) stopGroups.add(beardPivot);
  const skipMeshes = new Set<THREE.Object3D>([telegraphGlint, shadowDisc]);
  const skipMats = new Set<THREE.Material>(eyeGlowMats);
  const keepGeos = new Set<THREE.BufferGeometry>(cachedSkullGeos.values());
  if (cachedNeckGeo) keepGeos.add(cachedNeckGeo);
  // PERF (mobile): every hero was cloning bronze/cloth/gold materials, so each piece landed in its
  // own draw-call bucket. Collapse the byte-identical clones first, then merge — same pixels,
  // ~30% fewer draw calls per general.
  dedupeMaterials(root);
  mergeRigidPivotByMaterial(root, { stopGroups, skipMeshes, skipMats, keepGeos });

  // ── Far-field silhouette proxy ───────────────────────────────────────────────────────────
  // At 8–11 px tall a general is a smudge: all 21 articulated pivots and each of its ~8 live
  // materials still cost a draw call, ~80 in total. Baking that same rig state ONCE into a
  // plain mesh list collapsed per material gives the identical silhouette for ~8 calls. It is only
  // ever shown at tier 2 (below ~12 px of screen height), where limb motion displaces the outline by
  // less than a pixel; close and mid range keep rendering the real, fully animated rig.
  const proxyMeshes: THREE.Mesh[] = [];
  {
    root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    const parts: THREE.BufferGeometry[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.__proxyPart) return;
      if (skipMeshes?.has(m) || skipMats?.has(m.material as THREE.Material)) return;
      // Micro-pieces (plumes, beard, break liners, cape) are already dropped by tiers 1–3; keep the
      // proxy to the exact same silhouette instead of silently restoring them at distance.
      for (let anc: THREE.Object3D | null = m; anc; anc = anc.parent) {
        if (!anc.visible || anc.userData?.lodTier != null) return;
      }
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!mat || Array.isArray(mat) || (mat as unknown as THREE.ShaderMaterial).isShaderMaterial) return;
      if (!m.geometry?.attributes.position) return;
      rel.multiplyMatrices(invRoot, m.matrixWorld);
      const det = rel.determinant();
      if (Math.abs(det) <= 1e-10) return;
      const src = m.geometry;
      const geo = src.index ? src.toNonIndexed() : src.clone();
      geo.applyMatrix4(rel);
      if (det < 0) {
        // Left/right pairs are authored as mirrored copies. Baking a negative-determinant transform
        // inverts the winding, so the piece would be backface-culled; swap two vertices per tri.
        for (const name of Object.keys(geo.attributes)) {
          const attr = geo.attributes[name] as THREE.BufferAttribute;
          const size = attr.itemSize;
          const arr = attr.array as unknown as number[];
          const tmp = new Array<number>(size);
          for (let v = 0; v + 2 < attr.count; v += 3) {
            for (let c = 0; c < size; c++) tmp[c] = arr[(v + 1) * size + c];
            for (let c = 0; c < size; c++) arr[(v + 1) * size + c] = arr[(v + 2) * size + c];
            for (let c = 0; c < size; c++) arr[(v + 2) * size + c] = tmp[c];
          }
          attr.needsUpdate = true;
        }
      }
      for (const name of Object.keys(geo.attributes)) {
        if (name === 'position' || name === 'normal') continue;
        geo.deleteAttribute(name);
      }
      if (!geo.attributes.normal) geo.computeVertexNormals();
      // Bake the albedo into vertex colour: at tier 2 the general is <12 px tall, where the texture
      // detail is long gone but the colour blocking (armour vs robe vs skin) still reads.
      const c = (mat.color ?? new THREE.Color(0xffffff)).clone();
      const avg = averageMapColor(mat.map);
      if (avg) c.multiply(avg);
      // Albedo averages are biased bright: polished iron samples mostly its lit texels, while the
      // eye reads the shadowed mid-tone of a 10 px figure. Match the levels measured on the real rig.
      c.multiplyScalar(0.3);
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(geo);
    });
    if (parts.length) {
      const merged = mergeGeometries(parts, false);
      for (const g of parts) g.dispose();
      if (merged) {
        merged.computeBoundingSphere();
        const proxy = new THREE.Mesh(merged, PROXY_MATERIAL);
        proxy.userData.__proxyPart = true;
        proxy.userData.lodTier = 2;
        proxy.visible = false;
        proxy.castShadow = true;
        proxy.receiveShadow = false;
        proxyMeshes.push(proxy);
        root.add(proxy);
      }
    }
  }

  // ── Screen-space LOD layers ───────────────────────────────────────────────────────────────
  // A general is ~80 draw calls. When one is 150 m away it covers ~10 px on screen, yet the
  // renderer still draws every laced plate, plume strand and belt trinket inside it. These layers
  // let the runtime keep the *silhouette* (body, cuirass, helm, weapon, cape, plume) at full
  // fidelity up close and fall back to that same silhouette at distance — nothing on-screen
  // changes, because the dropped pieces are sub-pixel at those distances.
  const lod2Parts: THREE.Object3D[] = [...featherPivots];
  if (beardPivot) lod2Parts.push(beardPivot);
  const breakRevealMap0: Record<ArmorZoneId, THREE.Group> = {
    helm: underHelmGroup,
    cuirass: cuirassBreakReveal,
    rPauldron: rPaulBreakReveal,
    lPauldron: lPaulBreakReveal,
  };
  for (const g of Object.values(breakRevealMap0)) g.userData.lodTier = 2;
  for (const p of lod2Parts) p.userData.lodTier = 2;
  // Tier 3: flat secondary cloth that reads as a single silhouette shape even when tiny.
  capePivot.userData.lodTier = 3;

  const breakRevealMap: Record<ArmorZoneId, THREE.Group> = {
    helm: underHelmGroup,
    cuirass: cuirassBreakReveal,
    rPauldron: rPaulBreakReveal,
    lPauldron: lPaulBreakReveal,
  };

  return {
    root,
    profile,
    torsoPivot,
    headPivot,
    rShoulder,
    rElbow,
    lShoulder,
    lElbow,
    rHip: rLeg.hip,
    rKnee: rLeg.knee,
    lHip: lLeg.hip,
    lKnee: lLeg.knee,
    capePivot,
    beardPivot,
    featherPivots,
    weapon,
    armorZones,
    telegraphGlint,
    shadowDisc,
    animateSecondary(t: number, moveSpeed: number, swingVel: number) {
      // Dynamic billowing cape responding to speed + wind + swings
      const gust = Math.sin(t * 3.1 + root.position.x * 0.5) * 0.08 + Math.cos(t * 5.3) * 0.03;
      capePivot.rotation.x = 0.08 + Math.min(0.62, moveSpeed * 0.11 + swingVel * 0.04) + gust;
      capePivot.rotation.z = Math.sin(t * 2.4) * 0.06;

      // Flowing beard sway (Guan Yu!)
      if (beardPivot) {
        beardPivot.rotation.x = Math.sin(t * 2.2) * 0.04 - Math.min(0.18, moveSpeed * 0.025);
        beardPivot.rotation.z = Math.cos(t * 2.9) * 0.05 + THREE.MathUtils.clamp(swingVel * 0.02, -0.2, 0.2);
      }

      // Lu Bu's pheasant feathers / Guan Yu's cap ribbons / Zhao Yun's plume bounce!
      featherPivots.forEach((fp, i) => {
        fp.rotation.x = Math.sin(t * 4.2 + i) * 0.07 + Math.min(0.28, moveSpeed * 0.04);
        fp.rotation.z = Math.cos(t * 3.6 + i * 1.4) * 0.06;
      });
    },
    /** Screen-space LOD: 0 = full detail, 1 = dropped micro-pieces, 2 = silhouette only. */
    setLodTier(tier: number): void {
      if (root.userData.__lodTier === tier) return;
      root.userData.__lodTier = tier;
      // Tier 2 swaps the whole articulated body for the pre-baked silhouette proxy. Same outline,
      // ~8 draw calls instead of ~78.
      if (tier >= 2) {
        bodyScale.visible = false;
        for (const m of proxyMeshes) m.visible = true;
      } else {
        bodyScale.visible = true;
        for (const m of proxyMeshes) m.visible = false;
      }
      // Feathers/beard (2) and cape (3) are the only things we ever hide; everything at tier 0/1
      // stays exactly as authored, so close-range combat is bit-identical.
      if (tier >= 2) {
        // The proxy already contains the baked cloak, so the live cape pivot stays hidden too.
        for (const p of lod2Parts) p.visible = false;
      } else {
        for (const p of lod2Parts) p.visible = tier < 1;
        capePivot.visible = true;
      }
      shadowDisc.visible = tier < 2;
    },
    setEyeGlow(amount: number, colorHex = 0xff2b10): void {
      const a = THREE.MathUtils.clamp(amount, 0, 1);
      for (const m of eyeGlowMats) {
        m.emissive.setHex(a > 0.02 ? colorHex : 0x000000);
        m.emissiveIntensity = a * 2.4;
      }
    },
    breakArmorZone(zone: ArmorZoneId): THREE.Vector3 {
      const grp = armorZones[zone];
      const wp = new THREE.Vector3();
      grp.getWorldPosition(wp);
      grp.visible = false;
      const rev = breakRevealMap[zone];
      if (rev) rev.visible = true;
      damageCtrl.recordArmorBreak(zone);
      return wp;
    },
    applyDamageStain(opts) {
      damageCtrl.recordHit(opts);
    },
    getDamageStats() {
      return damageCtrl.getStats();
    },
    dispose() {
      weapon.dispose();
      damageCtrl.dispose();
      // Dispose all owned hero geometries (preserving shared cachedSkullGeos, cachedNeckGeo & face textures!)
      const keep = new Set<THREE.BufferGeometry>(cachedSkullGeos.values());
      if (cachedNeckGeo) keep.add(cachedNeckGeo);
      const disposedGeos = new Set<THREE.BufferGeometry>();
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const g = (obj as THREE.Mesh).geometry;
          if (g && !keep.has(g) && !disposedGeos.has(g)) {
            disposedGeos.add(g);
            g.dispose();
          }
        }
      });
      // Dispose all per-hero private material clones (keep cached shared textures alive!)
      const disposedMats = new Set<THREE.Material>();
      for (const m of [...ownedMaterials, ...eyeGlowMats]) {
        if (!disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose();
        }
      }
    },
  };
}

/**
 * First-person sculpted armored forearm & gauntlet attached below the weapon pivot
 * so the player sees weathered Han lamellar bracers instead of a floating sword!
 */
export function buildFirstPersonArmRig(
  mats: TKMaterialBank,
  sleeveHex: string,
  bronzeHex = '#b88f46'
): THREE.Group {
  const g = new THREE.Group();
  const sleeveMat = mats.makeBrocade(sleeveHex, '#c8a258', 606);
  const bronzeMat = mats.makeBronze(bronzeHex);

  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.105, 0.072), mats.darkLeather);
  hand.position.set(0, -0.02, -0.008);
  g.add(hand);

  const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.058, 0.022), bronzeMat);
  knuckle.position.set(0, -0.005, 0.030);
  g.add(knuckle);

  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 6, 12), bronzeMat);
  cuff.rotation.x = Math.PI * 0.5;
  cuff.position.set(0, -0.085, -0.01);
  g.add(cuff);

  const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.070, 0.30, 10), mats.darkBronzeLamellar);
  bracer.position.set(0, -0.23, -0.016);
  g.add(bracer);

  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.096, 0.24, 10), sleeveMat);
  sleeve.position.set(0, -0.46, -0.022);
  g.add(sleeve);

  return g;
}
