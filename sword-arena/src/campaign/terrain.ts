import * as THREE from 'three';
import { heightToNormalTexture } from '../scene/humanMaterials.ts';

/**
 * Procedural campaign continent.
 *
 * Lesson carried over from the arena: a map made of flat coloured quads looks
 * like a prototype. This terrain carries real surface data — fBm heightfield,
 * slope-driven rock, forest noise, carved riverbeds under a real water plane,
 * baked roads, contour banding, a parchment grain map and a normal map — so it
 * reads as a painted war table rather than a wireframe.
 */

export interface SettlementSeed {
  id: string;
  nameZh: string;
  nameEn: string;
  x: number;
  z: number;
  kind: 'town' | 'castle' | 'village';
  faction: number;
}

export const MAP_HALF_X = 78;
export const MAP_HALF_Z = 58;

export const SETTLEMENTS: SettlementSeed[] = [
  { id: 'ashford', nameZh: '灰津渡', nameEn: 'Ashford', x: -48, z: 24, kind: 'town', faction: 0 },
  { id: 'thornkeep', nameZh: '荆堡', nameEn: 'Thornkeep', x: -20, z: 38, kind: 'castle', faction: 0 },
  { id: 'ironmoor', nameZh: '铁沼', nameEn: 'Ironmoor', x: 6, z: 40, kind: 'village', faction: 0 },
  { id: 'vowgate', nameZh: '誓门关', nameEn: 'Vowgate', x: 34, z: 26, kind: 'castle', faction: 1 },
  { id: 'saltmarch', nameZh: '盐沼镇', nameEn: 'Saltmarch', x: 52, z: 6, kind: 'town', faction: 1 },
  { id: 'kaldrun', nameZh: '卡尔德伦', nameEn: 'Kaldrun', x: -30, z: -12, kind: 'town', faction: 2 },
  { id: 'bonefield', nameZh: '骨野', nameEn: 'Bonefield', x: -2, z: -34, kind: 'village', faction: 2 },
  { id: 'highreach', nameZh: '高陲', nameEn: 'Highreach', x: 30, z: -40, kind: 'castle', faction: 1 },
];

export const ROADS: [string, string][] = [
  ['ashford', 'thornkeep'],
  ['thornkeep', 'ironmoor'],
  ['ironmoor', 'vowgate'],
  ['vowgate', 'saltmarch'],
  ['ashford', 'kaldrun'],
  ['thornkeep', 'kaldrun'],
  ['kaldrun', 'bonefield'],
  ['ironmoor', 'bonefield'],
  ['bonefield', 'highreach'],
  ['vowgate', 'highreach'],
];

/** Rivers carve the terrain below sea level so the water plane fills them. */
const RIVERS: { points: [number, number][] }[] = [
  {
    points: [
      [10, -46],
      [4, -26],
      [8, -10],
      [-4, 6],
      [-2, 26],
      [-14, 44],
    ],
  },
  {
    points: [
      [58, 40],
      [40, 30],
      [30, 12],
      [36, -4],
      [30, -22],
      [38, -40],
    ],
  },
];

// ---------------------------------------------------------------------------
// noise
// ---------------------------------------------------------------------------
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = smooth(xf);
  const v = smooth(yf);
  const a = hash2(xi, yi);
  const b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1);
  const d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x: number, y: number, octaves = 5, lacunarity = 2.05, gain = 0.5): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, y * freq) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

function ridged(x: number, y: number, octaves = 4): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.55;
    freq *= 2.1;
  }
  return sum / norm;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 1e-8 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return Math.hypot(px - cx, pz - cz);
}

function riverDistance(x: number, z: number): number {
  let best = 1e9;
  for (const river of RIVERS) {
    for (let i = 0; i < river.points.length - 1; i++) {
      const [ax, az] = river.points[i];
      const [bx, bz] = river.points[i + 1];
      const d = distToSegment(x, z, ax, az, bx, bz);
      if (d < best) best = d;
    }
  }
  return best;
}

function roadDistance(x: number, z: number): number {
  let best = 1e9;
  for (const [aId, bId] of ROADS) {
    const a = SETTLEMENTS.find((s) => s.id === aId);
    const b = SETTLEMENTS.find((s) => s.id === bId);
    if (!a || !b) continue;
    const d = distToSegment(x, z, a.x, a.z, b.x, b.z);
    if (d < best) best = d;
  }
  return best;
}

/** Raw landform before roads/rivers are cut in. */
function baseHeight(x: number, z: number): number {
  const nx = (x / MAP_HALF_X) * 1.35;
  const nz = (z / MAP_HALF_Z) * 1.35;

  const continent = fbm(nx * 0.55 + 11.3, nz * 0.55 + 4.7, 4);
  let h = Math.pow(continent, 1.35) * 11.5;

  // mountain spine down the east, hills in the north-west
  const spine = ridged(nx * 1.05 + 3.1, nz * 0.75 - 2.4, 5);
  const spineMask = Math.max(0, fbm(nx * 0.42 - 6.2, nz * 0.42 + 9.1, 3) - 0.36) * 3.4;
  h += Math.pow(spine, 2.0) * 20 * Math.min(1, spineMask);

  // coastal falloff: the map is an island, so the sea surrounds it
  const edge = Math.max(Math.abs(x) / MAP_HALF_X, Math.abs(z) / MAP_HALF_Z);
  const coast = smooth(Math.min(1, Math.max(0, (edge - 0.78) / 0.22)));
  h = h * (1 - coast) - coast * 3.2;

  // river valleys
  const rd = riverDistance(x, z);
  if (rd < 6) {
    const carve = 1 - smooth(Math.min(1, rd / 6));
    h -= carve * 4.6;
  }

  // keep every settlement on a sane plateau
  for (const s of SETTLEMENTS) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d < 7) {
      const k = 1 - smooth(Math.min(1, d / 7));
      const target = s.kind === 'castle' ? 3.4 : 2.2;
      h = h * (1 - k * 0.75) + target * (k * 0.75);
    }
  }

  return h;
}

export interface WorldTerrain {
  group: THREE.Group;
  heightAt(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
  dispose(): void;
}

function makeParchmentGrain(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2e6cf';
  ctx.fillRect(0, 0, S, S);

  const h = document.createElement('canvas');
  h.width = S;
  h.height = S;
  const hctx = h.getContext('2d')!;
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);

  let seed = 9871;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // fibre grain
  for (let i = 0; i < 26000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const v = rand() > 0.5 ? 255 : 205;
    ctx.fillStyle = `rgba(${v},${v - 6},${v - 22},${0.05 + rand() * 0.10})`;
    ctx.fillRect(x, y, 1.6, 1.1);
    const hv = 100 + Math.floor(rand() * 60);
    hctx.fillStyle = `rgba(${hv},${hv},${hv},0.35)`;
    hctx.fillRect(x, y, 1.6, 1.1);
  }

  // age stains
  for (let i = 0; i < 90; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 12 + rand() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(150,118,72,${0.05 + rand() * 0.07})`);
    g.addColorStop(1, 'rgba(150,118,72,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(9, 9);
  map.colorSpace = THREE.SRGBColorSpace;

  const normalMap = heightToNormalTexture(h, 0.9);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(9, 9);

  return { map, normalMap };
}

export function buildWorldTerrain(segX = 300, segZ = 230, withTextures = true): WorldTerrain {
  const group = new THREE.Group();
  const width = MAP_HALF_X * 2;
  const depth = MAP_HALF_Z * 2;

  // --- heightfield ---
  const heights = new Float32Array((segX + 1) * (segZ + 1));
  for (let i = 0; i <= segX; i++) {
    const x = -MAP_HALF_X + (i / segX) * width;
    for (let j = 0; j <= segZ; j++) {
      const z = -MAP_HALF_Z + (j / segZ) * depth;
      heights[i * (segZ + 1) + j] = baseHeight(x, z);
    }
  }

  const heightAt = (x: number, z: number): number => {
    const fx = ((x + MAP_HALF_X) / width) * segX;
    const fz = ((z + MAP_HALF_Z) / depth) * segZ;
    const i = Math.max(0, Math.min(segX - 1, Math.floor(fx)));
    const j = Math.max(0, Math.min(segZ - 1, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i));
    const tz = Math.max(0, Math.min(1, fz - j));
    const h00 = heights[i * (segZ + 1) + j];
    const h10 = heights[(i + 1) * (segZ + 1) + j];
    const h01 = heights[i * (segZ + 1) + j + 1];
    const h11 = heights[(i + 1) * (segZ + 1) + j + 1];
    return (
      h00 * (1 - tx) * (1 - tz) + h10 * tx * (1 - tz) + h01 * (1 - tx) * tz + h11 * tx * tz
    );
  };

  // --- geometry with baked biome + contour + road colours ---
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cPlains = new THREE.Color(0x4a6a34);
  const cDry = new THREE.Color(0x77703f);
  const cForest = new THREE.Color(0x33512a);
  const cRock = new THREE.Color(0x5c5750);
  const cSnow = new THREE.Color(0xd8dcdd);
  const cSand = new THREE.Color(0x9c8c63);
  const cRoad = new THREE.Color(0x8d774f);
  const tmp = new THREE.Color();

  for (let i = 0; i <= segX; i++) {
    const x = -MAP_HALF_X + (i / segX) * width;
    for (let j = 0; j <= segZ; j++) {
      const z = -MAP_HALF_Z + (j / segZ) * depth;
      const h = heights[i * (segZ + 1) + j];

      // slope from neighbours
      const hx = heightAt(Math.min(MAP_HALF_X, x + 1.1), z) - heightAt(Math.max(-MAP_HALF_X, x - 1.1), z);
      const hz = heightAt(x, Math.min(MAP_HALF_Z, z + 1.1)) - heightAt(x, Math.max(-MAP_HALF_Z, z - 1.1));
      const slope = Math.min(1, Math.hypot(hx, hz) / 2.6);

      // biome
      const forestNoise = fbm(x * 0.075 + 40, z * 0.075 - 12, 3);
      if (h < 0.35) {
        tmp.copy(cSand);
      } else if (h < 5.2) {
        tmp.copy(cPlains).lerp(cDry, THREE.MathUtils.smoothstep(h, 2.6, 5.2));
        if (forestNoise > 0.58) tmp.lerp(cForest, 0.55);
      } else if (h < 9.5) {
        tmp.copy(cDry).lerp(cRock, THREE.MathUtils.smoothstep(h, 5.2, 9.5));
      } else {
        tmp.copy(cRock).lerp(cSnow, THREE.MathUtils.smoothstep(h, 10.5, 13.2));
      }
      tmp.lerp(cRock, Math.max(0, slope - 0.42) * 1.5);

      // roads
      const rdd = roadDistance(x, z);
      if (rdd < 0.95) tmp.lerp(cRoad, (1 - smooth(rdd / 0.95)) * 0.72);

      // contour banding — the painted-map read
      const band = 0.5 + 0.5 * Math.cos(h * 2.35);
      const contour = Math.pow(band, 34) * 0.42;
      tmp.multiplyScalar(1 - contour);

      // baked hillshade (light from the north-west) — this is what makes a
      // heightfield read as a *drawn* map instead of a green blanket
      const sx2 = -hx / 2.4;
      const sz2 = -hz / 2.4;
      const nl = Math.sqrt(sx2 * sx2 + 1 + sz2 * sz2);
      const ndl = (sx2 * -0.52 + 0.66 + sz2 * -0.54) / nl;
      tmp.multiplyScalar(0.60 + 0.62 * Math.max(0, ndl));

      // subtle per-vertex mottling so large flats never look flat
      const mottle = 0.94 + fbm(x * 0.6, z * 0.6, 2) * 0.12;
      tmp.multiplyScalar(mottle);
      // valley shading: low ground reads darker, ridges catch the sun
      tmp.multiplyScalar(0.84 + Math.min(0.16, Math.max(0, h) * 0.016));

      positions.push(x, h, z);
      colors.push(tmp.r, tmp.g, tmp.b);
      uvs.push((x + MAP_HALF_X) / width, (z + MAP_HALF_Z) / depth);
    }
  }

  for (let i = 0; i < segX; i++) {
    for (let j = 0; j < segZ; j++) {
      const a = i * (segZ + 1) + j;
      const b = (i + 1) * (segZ + 1) + j;
      const c = a + 1;
      const d = b + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const grain = withTextures ? makeParchmentGrain() : null;
  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    ...(grain
      ? { map: grain.map, normalMap: grain.normalMap, normalScale: new THREE.Vector2(0.65, 0.65) }
      : {}),
    roughness: 0.94,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });

  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  group.add(terrain);

  // --- sea ---
  const seaGeo = new THREE.PlaneGeometry(width * 2.4, depth * 2.4, 1, 1);
  const seaMat = new THREE.MeshStandardMaterial({
    color: 0x1b3c4a,
    roughness: 0.12,
    metalness: 0.5,
    envMapIntensity: 1.4,
  });
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = 0.05;
  group.add(sea);

  // --- shoreline foam: a slightly larger, brighter ring just under the coast ---
  const foamMat = new THREE.MeshBasicMaterial({
    color: 0x6f8f92,
    transparent: true,
    opacity: 0.22,
  });
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(width * 2.4, depth * 2.4), foamMat);
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.06;
  group.add(foam);

  return {
    group,
    heightAt,
    isWater: (x, z) => heightAt(x, z) < 0.15,
    dispose() {
      geo.dispose();
      seaGeo.dispose();
      grain?.map.dispose();
      grain?.normalMap.dispose();
    },
  };
}

export function settlementById(id: string): SettlementSeed | undefined {
  return SETTLEMENTS.find((s) => s.id === id);
}
