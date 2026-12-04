// Material registry: wraps procedural texture sets into Three materials with sane,
// deliberately *rough* PBR values. Nothing in this game is allowed to look like plastic.
import * as THREE from 'three';
import { getTextureSet, genSmoke, genGlow } from './textures.js';

const cache = new Map();

function cloneTex(t, repeat) {
  const c = t.clone();
  c.needsUpdate = true;
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(repeat, repeat);
  c.anisotropy = 8;
  return c;
}

export function surface(name, { repeat = 1, color = 0xffffff, roughness = 1, metalness = 0, normalScale = 1, roughnessIntensity = 1 } = {}) {
  const key = `${name}|${repeat}|${color}|${roughness}|${metalness}|${normalScale}|${roughnessIntensity}`;
  if (cache.has(key)) return cache.get(key);
  const set = getTextureSet(name);
  const m = new THREE.MeshStandardMaterial({
    map: set.map ? cloneTex(set.map, repeat) : null,
    normalMap: set.normalMap ? cloneTex(set.normalMap, repeat) : null,
    roughnessMap: set.roughnessMap ? cloneTex(set.roughnessMap, repeat) : null,
    color, roughness, metalness,
    dithering: true,
  });
  if (m.normalMap) m.normalScale.set(normalScale * roughnessIntensity, normalScale * roughnessIntensity);
  cache.set(key, m);
  return m;
}

export function windSway(material, strength = 0.06, speed = 1.2) {
  const m = material;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWind = { value: strength };
    shader.uniforms.uWindSpeed = { value: speed };
    shader.vertexShader = 'uniform float uTime;\nuniform float uWind;\nuniform float uWindSpeed;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      {
        vec3 wpos = vec3(0.0);
        #ifdef USE_INSTANCING
          wpos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float ph = uTime * uWindSpeed + wpos.x * 0.35 + wpos.z * 0.45;
        float amp = uWind * clamp(position.y * 0.5 + 0.5, 0.0, 1.0);
        transformed.x += sin(ph) * amp + sin(ph * 2.7) * amp * 0.35;
        transformed.z += cos(ph * 1.3) * amp * 0.6;
      }`
    );
    m.userData.shader = shader;
  };
  m.customProgramCacheKey = () => 'windsway' + strength + speed;
  return m;
}

export function tickWind(materials, time) {
  for (const m of materials) {
    if (m.userData.shader) m.userData.shader.uniforms.uTime.value = time;
  }
}

// Leaf cluster alpha sheets — 4 variants so foliage never looks repetitive.
export function makeLeafTexture(variant = 0) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);
  let seed = 900 + variant * 37;
  const rnd = () => { seed = (seed * 16807 + 91) % 2147483647; return seed / 2147483647; };
  const shades = [
    ['#3f4a26', '#52602f', '#2f3a1c', '#6a7638'],
    ['#4a4a24', '#5e5a2c', '#38401e', '#787030'],
    ['#33401f', '#465426', '#263018', '#5c6a30'],
    ['#4e3f2a', '#5e4c30', '#3a2e1e', '#6e5a38'],
  ][variant % 4];
  // draw twig
  ctx.strokeStyle = '#3a3023';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(128, 256); ctx.lineTo(128 + (rnd() - 0.5) * 20, 150); ctx.stroke();
  for (let i = 0; i < 110; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * rnd() * 110;
    const x = 128 + Math.cos(a) * d;
    const y = 124 + Math.sin(a) * d * 0.9;
    const s = 4 + rnd() * 11;
    ctx.fillStyle = shades[Math.floor(rnd() * shades.length)];
    ctx.globalAlpha = 0.75 + rnd() * 0.25;
    ctx.beginPath();
    ctx.ellipse(x, y, s, s * (0.35 + rnd() * 0.3), rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    // leaf vein darker edge
    ctx.strokeStyle = 'rgba(20,24,10,0.25)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function foliageMaterial(variant = 0, tint = 0xffffff) {
  const key = 'foliage' + variant + tint;
  if (cache.has(key)) return cache.get(key);
  const map = makeLeafTexture(variant);
  const m = new THREE.MeshStandardMaterial({
    map,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    color: tint,
    roughness: 0.95,
    metalness: 0,
    transparent: false,
  });
  windSway(m, 0.09, 1.05);
  cache.set(key, m);
  return m;
}

export function grassMaterial() {
  if (cache.has('grass')) return cache.get('grass');
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 128);
  const rng = (() => { let s = 1234; return () => { s = (s * 16807 + 7) % 2147483647; return s / 2147483647; }; })();
  for (let b = 0; b < 9; b++) {
    const x0 = 8 + rng() * 48;
    const h = 60 + rng() * 62;
    const bend = (rng() - 0.5) * 26;
    const g = ctx.createLinearGradient(x0, 128, x0 + bend, 128 - h);
    g.addColorStop(0, '#2e2b16');
    g.addColorStop(0.4, '#5a5326');
    g.addColorStop(1, '#8c8140');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.5 + rng() * 2;
    ctx.beginPath(); ctx.moveTo(x0, 128);
    ctx.quadraticCurveTo(x0 + bend * 0.4, 128 - h * 0.55, x0 + bend, 128 - h);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({
    map: t, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 1, metalness: 0,
  });
  windSway(m, 0.12, 1.4);
  cache.set('grass', m);
  return m;
}

export function bloodMaterial() {
  if (cache.has('blood')) return cache.get('blood');
  const set = getTextureSet('blood');
  const m = new THREE.MeshStandardMaterial({
    map: set.map, transparent: true, depthWrite: false,
    roughness: 0.55, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    color: 0xa8a8a8,
  });
  cache.set('blood', m);
  return m;
}

export function chainlinkMaterial() {
  if (cache.has('chainlink')) return cache.get('chainlink');
  const set = getTextureSet('chainlink');
  set.map.repeat.set(3, 3);
  const m = new THREE.MeshStandardMaterial({
    map: cloneTex(set.map, 3), transparent: true, alphaTest: 0.25, side: THREE.DoubleSide,
    roughness: 0.75, metalness: 0.55, color: 0x9a9a90,
  });
  cache.set('chainlink', m);
  return m;
}

export function glassMaterial() {
  const key = 'glass';
  if (cache.has(key)) return cache.get(key);
  const set = getTextureSet('glass');
  // Opaque grubby panes. Transparent glass over an unlit interior just renders
  // pure black, which reads as a hole punched in the wall. A dim dusty pane
  // that catches the sky is both more believable and far cheaper.
  const m = new THREE.MeshStandardMaterial({
    map: set.map,
    roughness: 0.28,
    metalness: 0.35,
    side: THREE.DoubleSide,
    color: 0x6e7d84,
    envMapIntensity: 1.35,
  });
  cache.set(key, m);
  return m;
}

// Boarded / shattered window: dark interior felt behind broken glass shards.
export function brokenGlassMaterial() {
  const key = 'glass-broken';
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: 0x14181a, roughness: 0.62, metalness: 0.2,
    side: THREE.DoubleSide, envMapIntensity: 0.55,
  });
  cache.set(key, m);
  return m;
}

export function waterMaterial() {
  if (cache.has('water')) return cache.get('water');
  const m = new THREE.MeshStandardMaterial({
    color: 0x2a342e, roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.88,
  });
  m.userData.isWater = true;
  windSway(m, 0.02, 0.4);
  cache.set('water', m);
  return m;
}

export function itemMaterial(kind) {
  // kinds: can (metal), plastic, glassbottle, cloth, paper, ammo(brass)
  const key = 'item-' + kind;
  if (cache.has(key)) return cache.get(key);
  let m;
  switch (kind) {
    case 'metal': m = new THREE.MeshStandardMaterial({ color: 0x7d827f, roughness: 0.55, metalness: 0.7 }); break;
    case 'rustmetal': m = new THREE.MeshStandardMaterial({ color: 0x6e4a32, roughness: 0.85, metalness: 0.35 }); break;
    case 'plastic': m = new THREE.MeshStandardMaterial({ color: 0x9aa4a0, roughness: 0.65, metalness: 0.05 }); break;
    case 'glassbottle': m = new THREE.MeshStandardMaterial({ color: 0x53695a, roughness: 0.2, metalness: 0.05, transparent: true, opacity: 0.75 }); break;
    case 'cloth': m = new THREE.MeshStandardMaterial({ color: 0x6d6254, roughness: 1, metalness: 0 }); break;
    case 'paper': m = new THREE.MeshStandardMaterial({ color: 0xb9ac92, roughness: 1, metalness: 0 }); break;
    case 'brass': m = new THREE.MeshStandardMaterial({ color: 0x8f6f3a, roughness: 0.4, metalness: 0.8 }); break;
    case 'meds': m = new THREE.MeshStandardMaterial({ color: 0xc4c9c2, roughness: 0.5, metalness: 0.05 }); break;
    default: m = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.8 });
  }
  cache.set(key, m);
  return m;
}

export function glowSpriteMaterial() {
  if (cache.has('glowsprite')) return cache.get('glowsprite');
  const t = new THREE.CanvasTexture(genGlow(128));
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: t, color: 0xffe3b0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  cache.set('glowsprite', m);
  return m;
}

export function smokeSpriteMaterial() {
  if (cache.has('smoke')) return cache.get('smoke');
  const t = new THREE.CanvasTexture(genSmoke(131));
  const m = new THREE.SpriteMaterial({ map: t, color: 0x55554f, transparent: true, opacity: 0.5, depthWrite: false });
  cache.set('smoke', m);
  return m;
}

export function muzzleFlashMaterial() {
  if (cache.has('muzzle')) return cache.get('muzzle');
  const m = new THREE.SpriteMaterial({
    color: 0xffd9a0, map: new THREE.CanvasTexture(genGlow(64)),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  cache.set('muzzle', m);
  return m;
}

// Foliage/grass material list for wind ticking
export function allWindMaterials() {
  const out = [];
  for (const [k, m] of cache) {
    if (k.startsWith('foliage') || k === 'grass' || k === 'water') out.push(m);
  }
  return out;
}

export function warmAll() {
  // Touch all base textures once so the first frame does not stutter.
  for (const n of ['asphalt', 'concrete', 'concreteRed', 'dirt', 'gravel', 'plaster', 'plasterBlue', 'plasterRose', 'brick', 'wood', 'woodDark', 'corrugated', 'bark', 'tile', 'glass', 'chainlink']) {
    getTextureSet(n);
  }
}

// ---------------------------------------------------------------------------
// Plain rough color materials (no texture) for props — always matte
// ---------------------------------------------------------------------------
const COLOR_MATS = {
  metalDark: { color: 0x4b4d4a, roughness: 0.72, metalness: 0.45 },
  rustMetal: { color: 0x584434, roughness: 0.93, metalness: 0.18 },
  charcoal: { color: 0x1c1a17, roughness: 0.98, metalness: 0.05 },
  tire: { color: 0x181715, roughness: 0.95, metalness: 0 },
  tentCanvas: { color: 0x5a5a46, roughness: 1, metalness: 0, side: THREE.DoubleSide },
  sandbag: { color: 0x453c2c, roughness: 1, metalness: 0 },
  hay: { color: 0x5d5230, roughness: 1, metalness: 0 },
  bone: { color: 0xb9b2a0, roughness: 0.9, metalness: 0 },
  pine: { color: 0x2a3d26, roughness: 0.95, metalness: 0 },
  pineDark: { color: 0x22331e, roughness: 0.95, metalness: 0 },
  barkDead: { color: 0x5a5145, roughness: 1, metalness: 0 },
  containerBlue: { color: 0x3a4a52, roughness: 0.85, metalness: 0.4 },
  containerRed: { color: 0x5c3228, roughness: 0.9, metalness: 0.3 },
  containerGrey: { color: 0x55554f, roughness: 0.85, metalness: 0.35 },
  containerGreen: { color: 0x3e4a38, roughness: 0.9, metalness: 0.3 },
  tent: { color: 0x5a5a46, roughness: 1 },
  rug: { color: 0x4b3a2e, roughness: 1 },
  signPlane: { color: 0xffffff, roughness: 0.85, metalness: 0.1 },
  glass: { color: 0x9fb3b8, roughness: 0.22, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false },
  water: { color: 0x33413a, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.9 },
  leaf0: { foliage: 0 },
  leaf1: { foliage: 1 },
  leaf2: { foliage: 2, tint: 0xc8d4b0 },
  leaf3: { foliage: 3, tint: 0xc09a5e },
  barkBirch: { color: 0x9c9585, roughness: 1, metalness: 0 },
};
export function plainMaterial(key) {
  const cacheKey = 'plain-' + key;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const c = COLOR_MATS[key];
  if (!c) return surface('concrete');
  let m;
  if (c.foliage !== undefined) {
    m = foliageMaterial(c.foliage, c.tint || 0xffffff);
  } else {
    m = new THREE.MeshStandardMaterial({
      color: c.color, roughness: c.roughness, metalness: c.metalness ?? 0,
      side: c.side || THREE.FrontSide, transparent: !!c.transparent, opacity: c.opacity ?? 1,
      depthWrite: c.depthWrite !== false,
    });
  }
  cache.set(cacheKey, m);
  return m;
}
const TEXTURE_KEYS = new Set(['asphalt','concrete','concreteRed','dirt','gravel','plaster','plasterBlue','plasterRose','brick','wood','woodDark','corrugated','bark','tile']);
const SPECIAL_MATS = { glass: () => glassMaterial(), glassBroken: () => brokenGlassMaterial() };
export function materialFor(keyb) {
  if (SPECIAL_MATS[keyb]) return SPECIAL_MATS[keyb]();
  if (keyb in COLOR_MATS) return plainMaterial(keyb);
  if (TEXTURE_KEYS.has(keyb)) return surface(keyb);
  return plainMaterial(keyb === 'metalDark' ? 'metalDark' : 'rustMetal');
}

// Static world geometry carries baked vertex grime (soot, splash-back, damp
// blotches). These variants switch the albedo multiply on; geometry pools are
// separate so the plain versions stay valid for props, trees and items.
export function grimeMaterialFor(keyb) {
  const cacheKey = 'grime-' + keyb;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const base = materialFor(keyb);
  let m;
  if (base.isMeshStandardMaterial) {
    m = base.clone();
    m.vertexColors = true;
    m.needsUpdate = true;
  } else {
    m = base;
  }
  cache.set(cacheKey, m);
  return m;
}
