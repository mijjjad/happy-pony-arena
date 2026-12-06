import * as THREE from 'three';
import { heightToNormalTexture } from '../scene/humanMaterials.ts';
import type { HeroVisualProfile } from '../data/threeKingdoms.ts';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';
import { createTKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';
import type { TKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';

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
  /** Update cloth cape, beard, feathers, subtle breathing */
  animateSecondary(t: number, moveSpeed: number, swingVel: number): void;
  /** Visibly shatter an armor piece */
  breakArmorZone(zone: ArmorZoneId): THREE.Vector3;
  dispose(): void;
}

const gauss = (v: number, c: number, w: number): number =>
  Math.exp(-((v - c) * (v - c)) / (2 * w * w));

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

/** Paints a high-res 512x512 weathered East-Asian warrior face texture (albedo + pore/wrinkle normal) */
function createHeroFaceTextures(profile: HeroVisualProfile): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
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

  // Subtle organic skin mottling (breaks up plastic CG smoothness immediately!)
  for (let i = 0; i < 190; i++) {
    const x = rnd(i * 3.1 + 1) * W;
    const y = rnd(i * 4.7 + 2) * H;
    const rad = 10 + rnd(i * 2.3) * 42;
    const g = ax.createRadialGradient(x, y, 0, x, y, rad);
    const warm = rnd(i * 7.1) > 0.45;
    g.addColorStop(
      0,
      warm
        ? `rgba(${fr},${fg},${fb},0.13)`
        : `rgba(${Math.max(20, br - 42)},${Math.max(16, bg - 36)},${Math.max(12, bb - 30)},0.12)`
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

  paintBlush(0.41, 0.56, 0.08, 0.06, 0.42);
  paintBlush(0.59, 0.56, 0.08, 0.06, 0.42);
  paintBlush(0.50, 0.57, 0.055, 0.075, 0.34);
  paintBlush(0.50, 0.38, 0.14, 0.055, 0.18);

  // Deep dramatic orbital eye-socket occlusion shadow (gives fierce Total War presence!)
  paintBlush(0.435, 0.495, 0.055, 0.036, 0.48, [46, 28, 22]);
  paintBlush(0.565, 0.495, 0.055, 0.036, 0.48, [46, 28, 22]);

  // Under-cheekbone contour shading & temple shadow
  paintBlush(0.36, 0.65, 0.07, 0.08, 0.28, [56, 36, 26]);
  paintBlush(0.64, 0.65, 0.07, 0.08, 0.28, [56, 36, 26]);
  paintBlush(0.50, 0.88, 0.22, 0.09, 0.36, [44, 28, 20]); // under-chin shadow

  // Natural smooth charcoal hairline around upper skull & back of head (ZERO jagged staircase!)
  const hairGrad = ax.createLinearGradient(0, 0, 0, H * 0.36);
  hairGrad.addColorStop(0, 'rgb(24,21,20)');
  hairGrad.addColorStop(0.68, 'rgb(28,24,22)');
  hairGrad.addColorStop(0.86, 'rgba(32,26,24,0.85)');
  hairGrad.addColorStop(1, 'rgba(32,26,24,0)');
  ax.fillStyle = hairGrad;
  ax.fillRect(0, 0, W, H * 0.36);
  // Sides & back hair
  ax.fillStyle = 'rgb(24,21,20)';
  ax.fillRect(0, 0, W * 0.24, H * 0.80);
  ax.fillRect(W * 0.76, 0, W * 0.24, H * 0.80);
  // Soft sideburn blend
  for (const side of [-1, 1]) {
    const sx = (0.5 + side * 0.21) * W;
    const sg = ax.createLinearGradient(sx, 0, sx + side * W * 0.06, 0);
    sg.addColorStop(0, 'rgba(24,21,20,0)');
    sg.addColorStop(1, 'rgba(24,21,20,0.92)');
    ax.fillStyle = sg;
    ax.fillRect(Math.min(sx, sx + side * W * 0.06), H * 0.24, W * 0.06, H * 0.42);
  }

  // Fierce arched eyebrows (卧蚕眉 / 剑眉 — angled downward toward nose bridge, sweeping up!)
  for (const side of [-1, 1]) {
    ax.save();
    ax.strokeStyle = 'rgba(20,16,15,0.92)';
    ax.lineCap = 'round';
    for (let s = 0; s < 14; s++) {
      const t = s / 13;
      const x0 = (0.5 + side * (0.025 + t * 0.072)) * W;
      const y0 = (0.438 - Math.sin(t * Math.PI * 0.82) * 0.014 - t * 0.012) * H;
      ax.lineWidth = (1 - t * 0.55) * 4.5;
      ax.beginPath();
      ax.moveTo(x0, y0);
      ax.lineTo(x0 + side * 7, y0 - 4);
      ax.stroke();
    }
    ax.restore();
  }

  // Stern glabella furrow creases between brows + subtle forehead lines + nasolabial folds
  ax.strokeStyle = 'rgba(54,28,20,0.48)';
  hx.strokeStyle = 'rgba(42,42,42,0.72)';
  for (const off of [-0.012, 0.012]) {
    ax.lineWidth = 2.4;
    hx.lineWidth = 3.0;
    ax.beginPath();
    hx.beginPath();
    ax.moveTo((0.5 + off) * W, 0.40 * H);
    ax.lineTo((0.5 + off * 0.7) * W, 0.455 * H);
    hx.moveTo((0.5 + off) * W, 0.40 * H);
    hx.lineTo((0.5 + off * 0.7) * W, 0.455 * H);
    ax.stroke();
    hx.stroke();
  }
  // Nasolabial warrior laugh/grimace folds
  for (const side of [-1, 1]) {
    ax.strokeStyle = 'rgba(56,30,22,0.34)';
    ax.lineWidth = 2.5;
    ax.beginPath();
    ax.moveTo((0.5 + side * 0.036) * W, 0.61 * H);
    ax.quadraticCurveTo((0.5 + side * 0.062) * W, 0.68 * H, (0.5 + side * 0.058) * W, 0.76 * H);
    ax.stroke();
  }

  // Weathered male lips (muted warm terracotta — never lipstick pink!)
  paintBlush(0.5, 0.725, 0.048, 0.016, 0.52, [Math.max(40, fr - 22), Math.max(25, fg - 18), Math.max(20, fb - 15)]);
  ax.strokeStyle = 'rgba(38,16,14,0.72)';
  ax.lineWidth = 2.8;
  ax.beginPath();
  ax.moveTo(0.458 * W, 0.722 * H);
  ax.quadraticCurveTo(0.5 * W, 0.716 * H, 0.542 * W, 0.722 * H);
  ax.stroke();

  // Beard-root stubble shading for bearded heroes
  if (profile.beardStyle !== 'none') {
    paintBlush(0.5, 0.80, 0.14, 0.11, 0.55, [28, 22, 20]);
    paintBlush(0.5, 0.685, 0.065, 0.025, 0.46, [28, 22, 20]);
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

  // Micro skin pores & oily nose/forehead roughness variation
  for (let i = 0; i < 6000; i++) {
    const px = rnd(i * 1.7 + 9) * W;
    const py = (0.30 + rnd(i * 2.9 + 3) * 0.65) * H;
    hx.fillStyle = rnd(i * 5.3) > 0.5 ? 'rgba(96,96,96,0.35)' : 'rgba(155,155,155,0.28)';
    hx.fillRect(px, py, 1.5, 1.5);
    ax.fillStyle = 'rgba(30,18,12,0.06)';
    ax.fillRect(px, py, 1.4, 1.4);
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
  return { map, normalMap, roughnessMap };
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

/** Shared continuous anatomically sculpted East-Asian warrior skull geometry */
let cachedSkullGeo: THREE.BufferGeometry | null = null;
function getWarriorSkullGeo(): THREE.BufferGeometry {
  if (cachedSkullGeo) return cachedSkullGeo;
  const segU = 52;
  const segV = 44;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = crown top, 1 = chin bottom
    const phi = v * Math.PI;
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    // Base heroic skull height [-0.105, +0.116]
    const y = cosP * 0.112 + 0.005;
    // Slight squaring of jaw lower down (strong heroic Han warrior face, not an egg!)
    const jawFactor = THREE.MathUtils.smoothstep(v, 0.56, 0.86);
    const baseW = 0.082 * sinP * (1.0 - jawFactor * 0.14);
    const baseD = 0.095 * sinP * (1.0 - jawFactor * 0.08);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU; // 0.5 = dead center front (+Z)
      const theta = (u - 0.5) * Math.PI * 2;
      const sx = Math.sin(theta);
      const cz = Math.cos(theta);

      let x = sx * baseW;
      let z = cz * baseD;

      // Square-jaw masseter angle on lower sides
      if (v > 0.62 && v < 0.88 && cz > -0.25) {
        const j = gauss(v, 0.74, 0.085) * gauss(Math.abs(sx), 0.78, 0.25);
        x += Math.sign(x) * j * 0.011;
        z += j * 0.006;
      }

      // Flatten cranium back slightly, pull front facial plane subtly forward
      if (cz > 0) {
        const frontMask = Math.pow(cz, 0.65);
        const ax = Math.abs(x);

        // Heroic overhanging brow ridge (卧蚕眉)
        let d = 0.0095 * gauss(y, 0.025, 0.0095) * gauss(ax, 0.022, 0.032);
        // Deep orbital eye sockets
        d -= 0.0105 * (gauss(x, 0.030, 0.013) + gauss(x, -0.030, 0.013)) * gauss(y, 0.005, 0.011);
        // Nasal root dip
        d -= 0.0038 * gauss(y, 0.017, 0.007) * gauss(ax, 0, 0.011);
        // Sculpted straight/strong nasal bridge & tip
        const nw = 0.009 + 0.008 * THREE.MathUtils.smoothstep(-y, -0.006, 0.042);
        d += 0.0195 * gauss(ax, 0, nw) * gauss(y, -0.008, 0.026);
        d += 0.0145 * gauss(ax, 0, 0.011) * gauss(y, -0.026, 0.008);
        // Nostril wings
        d += 0.0068 * (gauss(x, 0.0145, 0.0055) + gauss(x, -0.0145, 0.0055)) * gauss(y, -0.029, 0.005);
        // High prominent East-Asian warrior cheekbones (颧骨)
        d += 0.0088 * (gauss(x, 0.044, 0.015) + gauss(x, -0.044, 0.015)) * gauss(y, -0.011, 0.013);
        // Subtle hollow under cheekbones
        d -= 0.0035 * (gauss(x, 0.048, 0.014) + gauss(x, -0.048, 0.014)) * gauss(y, -0.042, 0.014);
        // Philtrum & lips
        d -= 0.0018 * gauss(ax, 0, 0.004) * gauss(y, -0.040, 0.005);
        d += 0.0042 * gauss(y, -0.048, 0.0042) * gauss(ax, 0, 0.022);
        d += 0.0044 * gauss(y, -0.059, 0.0046) * gauss(ax, 0, 0.020);
        d -= 0.0036 * gauss(y, -0.0535, 0.0022) * gauss(ax, 0, 0.023);
        // Strong jutting warrior chin
        d += 0.0095 * gauss(y, -0.079, 0.0105) * gauss(ax, 0, 0.021);
        // Temple hollows
        d -= 0.0042 * gauss(ax, 0.068, 0.010) * gauss(y, 0.036, 0.016);

        z += d * frontMask;
      }

      positions.push(x, y, z);
      uvs.push(u, 1 - v); // flip V so canvas y=0 maps to top of crown!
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
  cachedSkullGeo = geo;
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

/** Builds a curved tapered anatomical warrior chest cuirass (Lathe with elliptical cross-section) */
function buildSculptedCuirassGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.165, -0.22), // lower waist flare
    new THREE.Vector2(0.152, -0.14), // narrow athletic waist
    new THREE.Vector2(0.172, -0.02), // lower ribcage
    new THREE.Vector2(0.205, 0.12),  // broad chest pectorals
    new THREE.Vector2(0.214, 0.21),  // heroic upper shoulders/lats
    new THREE.Vector2(0.160, 0.27),  // trapezius slope
    new THREE.Vector2(0.098, 0.295), // neck collar base
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  // Flatten Z slightly so chest is broad & natural (NOT a round barrel!)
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
  const bronzeMat = mats.makeBronze(profile.bronzeTint);
  const goldMat = mats.brightGold;
  const robeMat = mats.makeBrocade(profile.robeColor, profile.robeTrimColor, profile.id.charCodeAt(0) * 17);
  const sashMat = mats.makeBrocade(profile.sashColor, profile.robeTrimColor, profile.id.charCodeAt(1) * 29);
  const capeMat = mats.makeBrocade(profile.capeColor, profile.robeTrimColor, 901);
  const hairMat = getHairMaterial();

  const faceTex = createHeroFaceTextures(profile);
  const skinMat = new THREE.MeshPhysicalMaterial({
    map: faceTex.map,
    normalMap: faceTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: faceTex.roughnessMap,
    roughness: 0.62,
    metalness: 0.0,
    sheen: 0.25,
    sheenRoughness: 0.72,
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

  // 4-panel overlapping Han lamellar thigh tassets (腿裙)
  const tassetMat = armorMat.clone();
  tassetMat.side = THREE.DoubleSide;
  const tassetAngles = [0, Math.PI * 0.52, -Math.PI * 0.52, Math.PI];
  tassetAngles.forEach((ang, idx) => {
    const w = idx === 0 ? 0.19 : 0.21;
    const h = idx === 0 ? 0.38 : 0.36;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.022), tassetMat);
    const rad = idx === 0 || idx === 3 ? 0.145 : 0.195;
    plate.position.set(Math.sin(ang) * rad, -0.21, Math.cos(ang) * rad);
    plate.rotation.y = ang;
    plate.rotation.x = -0.14;
    plate.castShadow = true;
    pelvis.add(plate);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.016, 0.026, 0.028), bronzeMat);
    trim.position.set(0, -h * 0.48, 0);
    plate.add(trim);
  });

  // Braided crimson war sash (勒甲绦) + wide leather belt (蹀躞带) + bronze beast buckle + waist pouch!
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.186, 0.095, 16), mats.darkLeather);
  belt.scale.set(1.08, 1, 0.75);
  belt.position.y = 0.05;
  pelvis.add(belt);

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

  // Inner dark brocade tunic core
  const innerTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.44, 14), robeMat);
  innerTorso.scale.set(1.05, 1, 0.66);
  innerTorso.position.y = 0.22;
  torsoPivot.add(innerTorso);

  // Armor Zone: Cuirass (sculpted Han lamellar breastplate + embossed chest mirror + collar!)
  const cuirassZone = new THREE.Group();
  torsoPivot.add(cuirassZone);

  const cuirassMesh = new THREE.Mesh(buildSculptedCuirassGeo(), armorMat);
  cuirassMesh.position.y = 0.23;
  cuirassMesh.castShadow = true;
  cuirassMesh.receiveShadow = true;
  cuirassZone.add(cuirassMesh);

  // Raised Han armored collar guard (盆领)
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.132, 0.118, 0.075, 14, 1, true, Math.PI * 0.22, Math.PI * 1.56),
    bronzeMat
  );
  (collar.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  collar.position.set(0, 0.50, -0.01);
  cuirassZone.add(collar);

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

  // Bronze diagonal chest straps
  for (const s of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.42, 0.018), mats.darkLeather);
    strap.position.set(s * 0.095, 0.31, 0.138);
    strap.rotation.z = s * 0.22;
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

  // --- Neck & Sculpted East-Asian Head ---
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.11, 12), plainSkinMat);
  neck.position.set(0, 0.535, 0.005);
  torsoPivot.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.655, 0.014);
  torsoPivot.add(headPivot);

  const skullMesh = new THREE.Mesh(getWarriorSkullGeo(), skinMat);
  skullMesh.castShadow = true;
  skullMesh.receiveShadow = true;
  headPivot.add(skullMesh);

  // Sculpted ears
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), plainSkinMat);
    ear.scale.set(0.36, 1.12, 0.72);
    ear.position.set(s * 0.082, -0.004, -0.004);
    ear.rotation.y = s * -0.25;
    headPivot.add(ear);
  }

  // Fierce, solemn narrow almond / phoenix eyes (卧蚕眉 · 丹凤眼 — deep recessed sockets, dark obsidian gaze, sculpted angled brows!)
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0x9b8677, roughness: 0.42 });
  const irisMat = new THREE.MeshStandardMaterial({ color: 0x100804, roughness: 0.12, metalness: 0.08 });
  const catchMat = new THREE.MeshBasicMaterial({ color: 0xffd79e });
  const lashMat = new THREE.MeshStandardMaterial({ color: 0x0f0906, roughness: 0.92 });
  for (const s of [-1, 1]) {
    if (profile.eyepatch && s === 1) {
      // Xiahou Dun's authentic weathered leather eyepatch + diagonal strap!
      const patch = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.012, 10), mats.darkLeather);
      patch.rotation.x = Math.PI * 0.5;
      patch.position.set(0.030, 0.006, 0.088);
      headPivot.add(patch);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.007, 5, 20), mats.darkLeather);
      strap.rotation.set(Math.PI * 0.5 + 0.25, 0.2, 0);
      strap.position.set(0, 0.012, 0);
      headPivot.add(strap);
      continue;
    }
    const eye = new THREE.Group();
    eye.position.set(s * 0.0285, 0.005, 0.0725);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0098, 10, 8), scleraMat);
    ball.scale.set(1.18, 0.44, 0.72); // narrow dignified slit aperture — ZERO wide/surprised whites!
    eye.add(ball);
    // Dark curved iris filling majority of aperture
    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 10, 8), irisMat);
    iris.scale.set(0.92, 0.54, 0.42);
    iris.position.set(0, -0.0005, 0.0056);
    eye.add(iris);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0012, 6), catchMat);
    dot.position.set(-0.0016, 0.0009, 0.0087);
    eye.add(dot);

    // Sculpted upper eyelid hood covering top half of eye
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.0072, 0.015), plainSkinMat);
    hood.position.set(0, 0.0038, 0.0035);
    hood.rotation.set(0.14, 0, s * 0.18);
    eye.add(hood);
    // Crisp dark upper eyelash crease angled upward outward (丹凤眼!)
    const lash = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.0024, 0.008), lashMat);
    lash.position.set(0, 0.0014, 0.0074);
    lash.rotation.z = s * 0.20;
    eye.add(lash);
    // Subtle lower lid rim
    const loLid = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.0042, 0.011), plainSkinMat);
    loLid.position.set(0, -0.0042, 0.0030);
    loLid.rotation.z = s * 0.11;
    eye.add(loLid);

    // Heroic 3D sculpted silkworm / sword eyebrows (卧蚕眉 / 剑眉) knitting downward toward glabella!
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-s * 0.014, 0.011, 0.010),
      new THREE.Vector3(0, 0.015, 0.012),
      new THREE.Vector3(s * 0.016, 0.0195, 0.006),
    ]);
    const brow = new THREE.Mesh(new THREE.TubeGeometry(browCurve, 8, 0.0034, 5, false), lashMat);
    brow.scale.set(1, 0.85, 0.65);
    eye.add(brow);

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
    // Lu Bu's swept-back black warrior hair + framing temple sideburns + crimson silk headband + Triple-Fork Purple-Gold Crown (三叉束发紫金冠)!
    const hairBun = new THREE.Mesh(new THREE.SphereGeometry(0.094, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
    hairBun.scale.set(1.03, 0.96, 1.12);
    hairBun.position.set(0, 0.032, -0.008);
    helmZone.add(hairBun);
    // Framing jet-black temple sideburns & nape hair (authentic Han martial silhouette!)
    for (const s of [-1, 1]) {
      const sideburn = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.092, 0.038), hairMat);
      sideburn.position.set(s * 0.079, 0.002, 0.012);
      sideburn.rotation.z = s * 0.08;
      helmZone.add(sideburn);
    }
    const napeHair = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, 0.11, 12, 1, false, Math.PI * 0.65, Math.PI * 0.7), hairMat);
    napeHair.position.set(0, -0.018, -0.022);
    helmZone.add(napeHair);
    const hband = new THREE.Mesh(new THREE.TorusGeometry(0.090, 0.017, 8, 22), mats.crimsonSilk);
    hband.rotation.x = Math.PI * 0.5 + 0.14;
    hband.scale.set(1.01, 1.11, 0.95);
    hband.position.set(0, 0.050, -0.002);
    helmZone.add(hband);
    // Gilded forehead diadem emblem
    const frontCrest = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), goldMat);
    frontCrest.scale.set(1.15, 1.05, 0.42);
    frontCrest.position.set(0, 0.058, 0.096);
    helmZone.add(frontCrest);
    // Subtle dark goatee shadow for arrogant fierce warlord jawline
    const stache = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0032, 4, 8, Math.PI * 0.72), hairMat);
    stache.rotation.z = Math.PI * 0.14;
    stache.position.set(0, -0.044, 0.079);
    headPivot.add(stache);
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
    // Zhao Yun's silver topknot diadem & flowing white horsehair plume
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat);
    hairTop.position.set(0, 0.036, -0.005);
    helmZone.add(hairTop);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.012, 8, 18), mats.forgedSteel);
    band.rotation.x = Math.PI * 0.5 + 0.12;
    band.position.set(0, 0.058, -0.002);
    helmZone.add(band);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.032, 0.072, 10), mats.forgedSteel);
    crown.position.set(0, 0.145, -0.01);
    helmZone.add(crown);
    const plumePivot = new THREE.Group();
    plumePivot.position.set(0, 0.18, -0.015);
    const plume = new THREE.Mesh(
      buildBeardLock(
        [
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, 0.06, -0.09),
          new THREE.Vector3(0, -0.08, -0.22),
          new THREE.Vector3(0, -0.26, -0.26),
        ],
        0.028,
        0.006,
        0.8
      ),
      new THREE.MeshStandardMaterial({ color: 0xe6e2d6, roughness: 0.65 })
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
    // Xu Chu's fierce braided hair knot & gilded bronze tiger-head headband (虎痴铁额抹!)
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.098, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      new THREE.MeshStandardMaterial({ color: 0x1b1716, roughness: 0.88 })
    );
    hair.position.set(0, 0.032, -0.008);
    helmZone.add(hair);
    const topknot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.054, 0.095, 8),
      new THREE.MeshStandardMaterial({ color: 0x1b1716, roughness: 0.88 })
    );
    topknot.position.set(0, 0.135, -0.025);
    helmZone.add(topknot);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.018, 6, 16), bronzeMat);
    band.position.set(0, 0.048, -0.002);
    band.rotation.x = Math.PI * 0.5;
    helmZone.add(band);
    const tigerPlate = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.052, 0.028), goldMat);
    tigerPlate.position.set(0, 0.052, 0.094);
    helmZone.add(tigerPlate);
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
    // Segmented cheek/ear guards (护耳) & rear neck apron (顿项)
    for (const s of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.115, 0.072), armorMat);
      cheek.position.set(s * 0.092, -0.015, -0.004);
      cheek.rotation.z = s * -0.14;
      helmZone.add(cheek);
    }
    const apron = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.125, 0.12, 10, 1, true, Math.PI * 0.65, Math.PI * 0.7),
      tassetMat
    );
    apron.position.set(0, -0.022, -0.018);
    helmZone.add(apron);
    // Finial spike + crimson plume
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.085, 8), goldMat);
    spire.position.set(0, 0.165, -0.004);
    helmZone.add(spire);
    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.14, 8), mats.crimsonSilk);
    plume.position.set(0, 0.19, -0.065);
    plume.rotation.x = -1.1;
    helmZone.add(plume);
  }

  // --- Articulated Arms + Sculpted Lamellar Pauldrons ---
  const rShoulder = new THREE.Group();
  rShoulder.position.set(-0.255, 0.44, 0); // character's right arm (facing +Z, right is -X)
  torsoPivot.add(rShoulder);

  const lShoulder = new THREE.Group();
  lShoulder.position.set(0.255, 0.44, 0); // character's left arm (+X)
  torsoPivot.add(lShoulder);

  // Guan Yu wears draped green silk over right shoulder & iconic bronze beast pauldron on left!
  const rPauldronZone = buildLamellarPauldron(-1, profile.hasAsymRobe ? robeMat : armorMat, bronzeMat, goldMat, !profile.hasAsymRobe);
  rShoulder.add(rPauldronZone);
  const lPauldronZone = buildLamellarPauldron(1, armorMat, bronzeMat, goldMat, true);
  lShoulder.add(lPauldronZone);

  const buildArm = (shoulder: THREE.Group, sideSign: number): THREE.Group => {
    // Organic rounded deltoid / pleated silk sleeve shoulder cap (eliminates stiff tube-junction look!)
    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), robeMat);
    delt.scale.set(1.02, 0.96, 0.94);
    delt.position.set(-sideSign * 0.012, -0.02, 0);
    shoulder.add(delt);

    // Muscular draped silk upper sleeve (LatheGeometry with natural fullness near bicep & elbow crease)
    const sleevePts = [
      new THREE.Vector2(0.060, -0.29),
      new THREE.Vector2(0.078, -0.22),
      new THREE.Vector2(0.084, -0.13),
      new THREE.Vector2(0.076, -0.02),
    ];
    const upper = new THREE.Mesh(new THREE.LatheGeometry(sleevePts, 12), robeMat);
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.29, 0);
    shoulder.add(elbow);

    const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), bronzeMat);
    elbowCap.scale.set(0.95, 0.88, 1.02);
    elbow.add(elbowCap);

    // Tapered lamellar iron-and-leather forearm bracer (护臂)
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.060, 0.045, 0.26, 12), armorMat);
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

  const rElbow = buildArm(rShoulder, -1);
  const lElbow = buildArm(lShoulder, 1);

  // Mount real swordsmith / bespoke Three Kingdoms weapon in right hand!
  const weapon = createTKWeaponRig(profile.weapon, mats, { shieldColor: profile.robeColor, forHero: true });
  weapon.root.position.set(0, -0.31, 0.025);
  weapon.root.rotation.set(Math.PI * 0.42, 0, 0); // point blade forward-up naturally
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
    breakArmorZone(zone: ArmorZoneId): THREE.Vector3 {
      const grp = armorZones[zone];
      const wp = new THREE.Vector3();
      grp.getWorldPosition(wp);
      grp.visible = false;
      return wp;
    },
    dispose() {
      weapon.dispose();
      faceTex.map.dispose();
      faceTex.normalMap.dispose();
      faceTex.roughnessMap.dispose();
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
