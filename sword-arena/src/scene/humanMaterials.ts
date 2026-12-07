import * as THREE from 'three';

/**
 * v0.4 · HUMAN MATERIALS
 * Fully procedural human skin: albedo mottling, pore/wrinkle derived normal maps,
 * roughness breakup, wet lips, stubble, hair, iris, sclera, bone, exposed muscle.
 *
 * Everything is generated at boot from canvas noise — zero external assets, so the
 * whole game still ships as ONE offline HTML file for itch.io / .exe packaging.
 */

export interface HumanMaterialLibrary {
  skins: THREE.MeshPhysicalMaterial[];
  skin: THREE.MeshPhysicalMaterial;
  lip: THREE.MeshPhysicalMaterial;
  eyeWhite: THREE.MeshStandardMaterial;
  irises: THREE.MeshStandardMaterial[];
  pupil: THREE.MeshStandardMaterial;
  hairDark: THREE.MeshStandardMaterial;
  hairGrey: THREE.MeshStandardMaterial;
  brow: THREE.MeshStandardMaterial;
  rawFlesh: THREE.MeshPhysicalMaterial;
  bone: THREE.MeshStandardMaterial;
  teeth: THREE.MeshStandardMaterial;
  tongue: THREE.MeshStandardMaterial;
  bloodWet: THREE.MeshStandardMaterial;
  scar: THREE.MeshStandardMaterial;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function rnd(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Sobel height-field -> tangent-space normal map (real pore/wrinkle relief). */
export function heightToNormalTexture(src: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const w = src.width;
  const h = src.height;
  const sctx = src.getContext('2d')!;
  const data = sctx.getImageData(0, 0, w, h).data;
  const [c, ctx] = makeCanvas(w, h);
  const out = ctx.createImageData(w, h);
  const od = out.data;
  const inv255 = 1 / 255;
  const str = strength * inv255;

  for (let y = 0; y < h; y++) {
    const ym = (y === 0 ? h - 1 : y - 1) * w;
    const yc = y * w;
    const yp = (y === h - 1 ? 0 : y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm = x === 0 ? w - 1 : x - 1;
      const xp = x === w - 1 ? 0 : x + 1;
      // Fast flat-indexed 3x3 Sobel (identical output, ~4x faster on 1024x1024 ground maps)
      const tl = data[(ym + xm) << 2];
      const t = data[(ym + x) << 2];
      const tr = data[(ym + xp) << 2];
      const l = data[(yc + xm) << 2];
      const r = data[(yc + xp) << 2];
      const bl = data[(yp + xm) << 2];
      const b = data[(yp + x) << 2];
      const br = data[(yp + xp) << 2];

      const nx0 = (tl + (l << 1) + bl - (tr + (r << 1) + br)) * str;
      const ny0 = (tl + (t << 1) + tr - (bl + (b << 1) + br)) * str;
      const invLen = 1 / Math.sqrt(nx0 * nx0 + ny0 * ny0 + 1);

      const i = (yc + x) << 2;
      od[i] = Math.round((nx0 * invLen * 0.5 + 0.5) * 255);
      od[i + 1] = Math.round((ny0 * invLen * 0.5 + 0.5) * 255);
      od[i + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      od[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

interface SkinDef {
  base: [number, number, number];
  flush: [number, number, number];
  beardAlpha: number;
  poreDensity: number;
  age: number; // 0 young .. 1 weathered
}

function buildSkinSet(def: SkinDef) {
  const S = 1024;
  const [alb, actx] = makeCanvas(S, S);
  const [hgt, hctx] = makeCanvas(S, S);
  const [rgh, rctx] = makeCanvas(S, S);

  const [br, bg, bb] = def.base;
  actx.fillStyle = `rgb(${br},${bg},${bb})`;
  actx.fillRect(0, 0, S, S);

  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);

  rctx.fillStyle = '#a8a8a8';
  rctx.fillRect(0, 0, S, S);

  // --- large-scale skin tone mottling (capillary flush, weathered patches) ---
  for (let i = 0; i < 420; i++) {
    const x = rnd(i * 3.11) * S;
    const y = rnd(i * 7.73 + 1) * S;
    const rad = 8 + rnd(i * 2.31 + 9) * 46;
    const warm = rnd(i * 5.19 + 4);
    const g = actx.createRadialGradient(x, y, 0, x, y, rad);
    const rr = Math.min(255, br + 14 * warm + 6);
    const gg = Math.max(0, bg - 10 * warm + 4);
    const bl = Math.max(0, bb - 12 * warm);
    g.addColorStop(0, `rgba(${rr},${gg},${bl},0.20)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    actx.fillStyle = g;
    actx.beginPath();
    actx.arc(x, y, rad, 0, Math.PI * 2);
    actx.fill();
  }

  // --- subsurface redness around nose / cheeks / ears ---
  for (let i = 0; i < 26; i++) {
    const x = rnd(i * 11.7 + 2) * S;
    const y = rnd(i * 3.9 + 6) * S;
    const rad = 18 + rnd(i * 4.4) * 40;
    const g = actx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${Math.min(255, def.flush[0])},${def.flush[1]},${def.flush[2]},0.10)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    actx.fillStyle = g;
    actx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // --- fine speckle grain (melanin + dirt) ---
  for (let i = 0; i < 96000; i++) {
    const x = rnd(i * 1.7) * S;
    const y = rnd(i * 2.9 + 3) * S;
    const a = 0.045 + rnd(i * 6.1) * 0.13;
    actx.fillStyle = rnd(i * 8.3) > 0.5 ? `rgba(120,70,52,${a})` : `rgba(255,214,190,${a * 0.8})`;
    actx.fillRect(x, y, 1.7, 1.7);
  }

  // --- age lines (forehead / crow's feet) on the albedo + height ---
  const wrinkleCount = Math.round(10 + def.age * 46);
  for (let i = 0; i < wrinkleCount; i++) {
    const y0 = 40 + rnd(i * 5.5) * (S - 80);
    const x0 = 30 + rnd(i * 9.1 + 2) * (S - 60);
    const len = 40 + rnd(i * 3.7) * 150;
    const curve = (rnd(i * 4.9) - 0.5) * 70;
    actx.strokeStyle = `rgba(90,52,40,${0.09 + def.age * 0.10})`;
    actx.lineWidth = 1.1;
    hctx.strokeStyle = `rgba(60,60,60,${0.55 + def.age * 0.3})`;
    hctx.lineWidth = 1.6;
    for (const ctx of [actx, hctx]) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(x0 + len * 0.5, y0 + curve, x0 + len, y0 + curve * 0.3);
      ctx.stroke();
    }
  }

  // --- pores: dimples in the height field, dark specks in albedo ---
  const pores = Math.round(S * S * 0.0034 * def.poreDensity);
  for (let i = 0; i < pores; i++) {
    const x = rnd(i * 1.31 + 7) * S;
    const y = rnd(i * 2.71 + 11) * S;
    const r = 1.1 + rnd(i * 3.3) * 2.2;
    hctx.fillStyle = `rgba(64,64,64,0.62)`;
    hctx.beginPath();
    hctx.arc(x, y, r, 0, Math.PI * 2);
    hctx.fill();
    actx.fillStyle = 'rgba(96,54,42,0.16)';
    actx.fillRect(x, y, 1.2, 1.2);
  }

  // --- five o'clock shadow / beard stubble ---
  if (def.beardAlpha > 0) {
    for (let i = 0; i < 34000; i++) {
      const x = rnd(i * 2.2 + 13) * S;
      const y = S * 0.52 + rnd(i * 4.1 + 5) * S * 0.46;
      actx.fillStyle = `rgba(38,26,22,${def.beardAlpha * (0.35 + rnd(i * 7.7) * 0.65)})`;
      actx.fillRect(x, y, 1.3, 2.3);
    }
  }

  // roughness breakup: oily T-zone shinier, cheeks drier
  for (let i = 0; i < 900; i++) {
    const x = rnd(i * 3.9 + 1) * S;
    const y = rnd(i * 6.3 + 2) * S;
    const rad = 10 + rnd(i * 5.1) * 50;
    const g = rctx.createRadialGradient(x, y, 0, x, y, rad);
    const v = 130 + Math.round(rnd(i * 8.8) * 90);
    g.addColorStop(0, `rgba(${v},${v},${v},0.35)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    rctx.fillStyle = g;
    rctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  const map = new THREE.CanvasTexture(alb);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(rgh);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(hgt, 3.4);

  return { map, normalMap, roughnessMap };
}

function createBloodWetMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x5f0409,
    roughness: 0.16,
    metalness: 0.06,
    envMapIntensity: 1.5,
  });
}

export function createHumanMaterials(): HumanMaterialLibrary {
  const young = buildSkinSet({
    base: [204, 154, 122],
    flush: [196, 92, 76],
    beardAlpha: 0.32,
    poreDensity: 1.0,
    age: 0.25,
  });
  const tan = buildSkinSet({
    base: [176, 127, 96],
    flush: [186, 88, 70],
    beardAlpha: 0.55,
    poreDensity: 1.15,
    age: 0.55,
  });
  const pale = buildSkinSet({
    base: [224, 186, 162],
    flush: [206, 106, 96],
    beardAlpha: 0.85,
    poreDensity: 0.85,
    age: 0.8,
  });

  const makeSkin = (set: ReturnType<typeof buildSkinSet>) =>
    new THREE.MeshPhysicalMaterial({
      map: set.map,
      normalMap: set.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: set.roughnessMap,
      roughness: 0.70,
      metalness: 0.0,
      // Cheap but convincing SSS stand-in: warm sheen + slight clear coat = waxy human glow.
      sheen: 0.45,
      sheenColor: new THREE.Color(0xff8f78),
      sheenRoughness: 0.85,
      clearcoat: 0.10,
      clearcoatRoughness: 0.72,
      envMapIntensity: 0.75,
    });

  const skins = [makeSkin(young), makeSkin(tan), makeSkin(pale)];

  const lip = new THREE.MeshPhysicalMaterial({
    color: 0x8c3f3c,
    roughness: 0.34,
    clearcoat: 0.7,
    clearcoatRoughness: 0.24,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xd4645e),
    envMapIntensity: 0.8,
  });

  const eyeWhite = new THREE.MeshStandardMaterial({
    color: 0xf2ece6,
    roughness: 0.12,
    metalness: 0.0,
    envMapIntensity: 1.1,
  });

  const makeIris = (hex: number) =>
    new THREE.MeshStandardMaterial({
      color: hex,
      roughness: 0.18,
      metalness: 0.1,
      emissive: new THREE.Color(hex).multiplyScalar(0.12),
      envMapIntensity: 1.2,
    });

  const irises = [makeIris(0x6b4a24), makeIris(0x3c5f74), makeIris(0x2f3a2c), makeIris(0x8a7f6a)];

  const hairDark = new THREE.MeshStandardMaterial({
    color: 0x241812,
    roughness: 0.72,
    metalness: 0.02,
  });
  const hairGrey = new THREE.MeshStandardMaterial({
    color: 0x6d6963,
    roughness: 0.78,
    metalness: 0.0,
  });

  return {
    skins,
    skin: skins[1],
    lip,
    eyeWhite,
    irises,
    pupil: new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.08 }),
    hairDark,
    hairGrey,
    brow: new THREE.MeshStandardMaterial({ color: 0x1b1310, roughness: 0.8 }),
    rawFlesh: new THREE.MeshPhysicalMaterial({
      color: 0x8e1220,
      roughness: 0.32,
      metalness: 0.0,
      clearcoat: 0.85,
      clearcoatRoughness: 0.18,
      sheen: 0.8,
      sheenColor: new THREE.Color(0xff4652),
      envMapIntensity: 1.05,
    }),
    bone: new THREE.MeshStandardMaterial({
      color: 0xe6ddc4,
      roughness: 0.44,
      metalness: 0.0,
      envMapIntensity: 0.9,
    }),
    teeth: new THREE.MeshStandardMaterial({
      color: 0xd9cfa6,
      roughness: 0.28,
      metalness: 0.0,
      envMapIntensity: 1.0,
    }),
    tongue: new THREE.MeshStandardMaterial({ color: 0x8f2e39, roughness: 0.36 }),
    bloodWet: createBloodWetMaterial(),
    scar: new THREE.MeshStandardMaterial({
      color: 0xbb7d72,
      roughness: 0.42,
      metalness: 0.0,
    }),
  };
}
