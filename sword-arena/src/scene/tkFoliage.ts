import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TKMaterialBank } from './tkMaterials.ts';

/**
 * AAA-style procedural Three Kingdoms vegetation — ZERO cone pines, ZERO solid square grass!
 *
 * Uses three classic studio foliage techniques:
 *  1. Tapered, organic bark-noisy curved tubular trunks + flaring roots + asymmetric forked limbs.
 *  2. Multi-curved botanical alpha-cutout leaf/needle frond clusters (bent planes, never flat stickers).
 *  3. Outward spherical normal transfer across every canopy cloud so sunlight wraps softly across
 *     the crown instead of showing harsh dark X-card creases.
 */

function seeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Ensures geometry is non-indexed and has exact pos/normal/uv attributes for clean merging */
function normalizeGeo(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone();
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) {
    const n = out.attributes.position.count;
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  // Remove extraneous attributes
  for (const key of Object.keys(out.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      out.deleteAttribute(key);
    }
  }
  return out;
}

/** Builds a curved, tapering tubular branch along a 3D Catmull-Rom curve with bark bump distortion */
function buildTaperedBranch(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegs: number,
  radialSegs: number,
  noiseAmp = 0.08,
  seed = 1
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    const p = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    // Natural root flare near base
    const flare = i === 0 ? 1.24 : i === 1 ? 1.07 : 1.0;
    const r = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(Math.max(0, t), 0.82)) * flare;

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const twist = theta + t * 1.4;
      const bump =
        1.0 +
        Math.sin(twist * 3 + seed) * noiseAmp +
        Math.cos(t * 14 + theta * 2 - seed) * (noiseAmp * 0.45);
      const rr = Math.max(0.006, r * bump);
      const cs = Math.cos(theta);
      const sn = Math.sin(theta);

      positions.push(
        p.x + rr * (cs * N.x + sn * B.x),
        p.y + rr * (cs * N.y + sn * B.y),
        p.z + rr * (cs * N.z + sn * B.z)
      );
      uvs.push(u, t * (curve.getLength() / Math.max(0.25, rStart * 5.2)));
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return normalizeGeo(geo);
}

/**
 * Builds a domed, gently arched 3x2 foliage frond card (NOT a flat paper plane)
 * and appends a multi-card layered needle cloud with transferred outward spherical normals!
 */
function buildFoliageCloud(
  center: THREE.Vector3,
  radiusX: number,
  radiusY: number,
  cards: number,
  rnd: () => number
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const crownCenter = center.clone().add(new THREE.Vector3(0, -radiusY * 0.35, 0));

  for (let i = 0; i < cards; i++) {
    const w = radiusX * (0.95 + rnd() * 0.55);
    const h = radiusY * (1.05 + rnd() * 0.55);
    const card = new THREE.PlaneGeometry(w, h, 2, 2);
    const pos = card.attributes.position;
    // Slight organic dome curvature so fronds never read flat from edge-on
    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v);
      const vy = pos.getY(v);
      const droop = -((vx * vx) / (w * w + 0.01) + (vy * vy) / (h * h + 0.01)) * (w * 0.24);
      pos.setZ(v, droop);
    }

    const yaw = (i / cards) * Math.PI * 2 + (rnd() - 0.5) * 0.65;
    const pitch = -0.35 - rnd() * 0.65; // slightly umbrella-spread like authentic Chinese black pine!
    const roll = (rnd() - 0.5) * 0.5;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));

    const offR = radiusX * (0.12 + rnd() * 0.42);
    const offA = rnd() * Math.PI * 2;
    const off = new THREE.Vector3(
      center.x + Math.cos(offA) * offR,
      center.y + (rnd() - 0.35) * radiusY * 0.72,
      center.z + Math.sin(offA) * offR
    );

    const m = new THREE.Matrix4().compose(off, q, new THREE.Vector3(1, 1, 1));
    card.applyMatrix4(m);

    // Transfer vertex normals outward from crown center (smooth AAA canopy shading!)
    const nPos = card.attributes.position;
    const nArr = new Float32Array(nPos.count * 3);
    const tmp = new THREE.Vector3();
    for (let v = 0; v < nPos.count; v++) {
      tmp.set(nPos.getX(v), nPos.getY(v), nPos.getZ(v)).sub(crownCenter);
      tmp.y += radiusY * 0.55; // bias upward so sky hemisphere lights crown top softly
      if (tmp.lengthSq() < 1e-5) tmp.set(0, 1, 0);
      tmp.normalize();
      nArr[v * 3] = tmp.x;
      nArr[v * 3 + 1] = tmp.y;
      nArr[v * 3 + 2] = tmp.z;
    }
    card.setAttribute('normal', new THREE.BufferAttribute(nArr, 3));
    parts.push(normalizeGeo(card));
  }

  return mergeGeometries(parts, false)!;
}

export type TreeSpecies = 'chinese_pine' | 'autumn_pine' | 'bare_loess' | 'peach_blossom';

/**
 * Builds a single high-craft Three Kingdoms tree (`GROUP` of only 2 draw calls: trunk + canopy!).
 */
export function buildThreeKingdomsTree(
  species: TreeSpecies,
  mats: TKMaterialBank,
  seed: number,
  scale = 1.0
): THREE.Group {
  const rnd = seeded(seed);
  const group = new THREE.Group();
  const woodParts: THREE.BufferGeometry[] = [];
  const leafParts: THREE.BufferGeometry[] = [];

  const isBare = species === 'bare_loess';
  const isBlossom = species === 'peach_blossom';
  const height = (isBlossom ? 5.0 : isBare ? 6.4 : 7.8) * (0.86 + rnd() * 0.32) * scale;
  const baseR = (isBlossom ? 0.24 : isBare ? 0.34 : 0.38) * scale;

  // 1. Sinuous gnarled main trunk (Catmull-Rom curve — classic Chinese ink-painting sway!)
  const leanX = (rnd() - 0.5) * height * 0.28;
  const leanZ = (rnd() - 0.5) * height * 0.26;
  const trunkPts = [
    new THREE.Vector3(0, -0.25, 0),
    new THREE.Vector3(leanX * 0.22, height * 0.24, leanZ * 0.18),
    new THREE.Vector3(leanX * 0.72 + (rnd() - 0.5) * 0.65 * scale, height * 0.54, leanZ * 0.62),
    new THREE.Vector3(leanX * 0.88, height * 0.80, leanZ * 0.92),
    new THREE.Vector3(leanX * 1.05 + (rnd() - 0.5) * 0.5 * scale, height, leanZ * 1.02),
  ];
  woodParts.push(buildTaperedBranch(trunkPts, baseR, baseR * (isBare ? 0.14 : 0.22), 11, 8, 0.12, seed));

  // 2. Flaring exposed surface roots gripping the earth
  const rootCount = 4 + Math.floor(rnd() * 2);
  for (let r = 0; r < rootCount; r++) {
    const a = (r / rootCount) * Math.PI * 2 + (rnd() - 0.5) * 0.45;
    const rl = baseR * (2.6 + rnd() * 1.6);
    const rootPts = [
      new THREE.Vector3(Math.cos(a) * baseR * 0.35, baseR * 1.15, Math.sin(a) * baseR * 0.35),
      new THREE.Vector3(Math.cos(a) * rl * 0.55, baseR * 0.24, Math.sin(a) * rl * 0.55),
      new THREE.Vector3(Math.cos(a) * rl, -0.35, Math.sin(a) * rl),
    ];
    woodParts.push(buildTaperedBranch(rootPts, baseR * 0.44, baseR * 0.10, 5, 6, 0.1, seed + r * 7));
  }

  const trunkCurve = new THREE.CatmullRomCurve3(trunkPts);

  // 3. Asymmetric spreading primary boughs & forked secondary/tertiary limbs
  const boughCount = isBare ? 7 : isBlossom ? 6 : 7;
  for (let b = 0; b < boughCount; b++) {
    const t = (isBlossom ? 0.40 : 0.44) + (b / Math.max(1, boughCount - 1)) * 0.52;
    const origin = trunkCurve.getPointAt(Math.min(0.98, t));
    const yaw = b * 2.39996 + rnd() * 0.65; // golden angle spread around trunk!
    const spread = height * (0.50 - t * 0.22) * (0.85 + rnd() * 0.38);
    const lift = isBare
      ? height * (0.18 + rnd() * 0.20)
      : isBlossom
        ? height * (0.16 + rnd() * 0.18)
        : height * (0.04 + rnd() * 0.11); // Horizontal layered Chinese pine silhouette!

    const mid = origin
      .clone()
      .add(
        new THREE.Vector3(
          Math.cos(yaw) * spread * 0.52,
          lift * 0.32 - (isBare ? 0 : 0.18 * scale), // gentle weight dip before upturned tip
          Math.sin(yaw) * spread * 0.52
        )
      );
    const tip = origin
      .clone()
      .add(new THREE.Vector3(Math.cos(yaw) * spread, lift, Math.sin(yaw) * spread));
    const bR = baseR * (1 - t * 0.62) * 0.56;
    woodParts.push(buildTaperedBranch([origin, mid, tip], bR, bR * 0.20, 6, 6, 0.1, seed + b * 19));

    // Forked secondary limbs
    const subCount = isBare ? 3 : 2;
    for (let s = 0; s < subCount; s++) {
      const subOrigin = s === 0 ? mid.clone().lerp(tip, 0.25) : mid.clone().lerp(tip, 0.65);
      const syaw = yaw + (s % 2 === 0 ? 1 : -1) * (0.55 + rnd() * 0.45);
      const slen = spread * (0.42 + rnd() * 0.25);
      const stip = subOrigin
        .clone()
        .add(new THREE.Vector3(Math.cos(syaw) * slen, (0.28 + rnd() * 0.55) * scale, Math.sin(syaw) * slen));
      const smid = subOrigin.clone().lerp(stip, 0.5).add(new THREE.Vector3(0, (rnd() - 0.3) * 0.35 * scale, 0));
      woodParts.push(buildTaperedBranch([subOrigin, smid, stip], bR * 0.48, bR * 0.11, 4, 5, 0.08, seed + b * 31 + s));

      if (isBare) {
        // Fine jagged dead twigs reaching into the dusk sky!
        for (let tw = 0; tw < 2; tw++) {
          const tyaw = syaw + (tw === 0 ? 0.5 : -0.55);
          const tEnd = stip
            .clone()
            .add(new THREE.Vector3(Math.cos(tyaw) * slen * 0.48, (0.35 + rnd() * 0.45) * scale, Math.sin(tyaw) * slen * 0.48));
          woodParts.push(buildTaperedBranch([stip, tEnd], bR * 0.12, 0.014 * scale, 3, 4, 0.06, seed + tw));
        }
      } else {
        // Layered pad-like pine needle / blossom cluster at each fork!
        const cloudR = (isBlossom ? 1.15 : 1.52) * scale * (0.85 + rnd() * 0.35);
        const cloudH = (isBlossom ? 0.88 : 0.78) * scale;
        leafParts.push(buildFoliageCloud(stip.clone().add(new THREE.Vector3(0, 0.18 * scale, 0)), cloudR, cloudH, isBlossom ? 7 : 6, rnd));
      }
    }

    if (!isBare) {
      const tipR = (isBlossom ? 1.25 : 1.72) * scale * (0.88 + rnd() * 0.3);
      const tipH = (isBlossom ? 0.92 : 0.85) * scale;
      leafParts.push(buildFoliageCloud(tip.clone().add(new THREE.Vector3(0, 0.2 * scale, 0)), tipR, tipH, isBlossom ? 7 : 7, rnd));
    }
  }

  // Crown apex pad (gives iconic umbrella-pine top silhouette)
  if (!isBare) {
    const apex = trunkCurve.getPointAt(1.0);
    leafParts.push(
      buildFoliageCloud(
        apex.clone().add(new THREE.Vector3(0, 0.32 * scale, 0)),
        (isBlossom ? 1.55 : 2.15) * scale,
        (isBlossom ? 1.05 : 1.05) * scale,
        9,
        rnd
      )
    );
  }

  const mergedWood = mergeGeometries(woodParts, false);
  if (mergedWood) {
    const trunkMesh = new THREE.Mesh(mergedWood, isBare ? mats.paleBark : mats.pineBark);
    trunkMesh.castShadow = true;
    trunkMesh.receiveShadow = true;
    group.add(trunkMesh);
  }

  if (leafParts.length > 0) {
    const mergedLeaves = mergeGeometries(leafParts, false);
    if (mergedLeaves) {
      const mat =
        species === 'autumn_pine'
          ? mats.autumnPineCanopy
          : species === 'peach_blossom'
            ? mats.blossomCanopy
            : mats.pineCanopy;
      const canopyMesh = new THREE.Mesh(mergedLeaves, mat);
      canopyMesh.castShadow = true;
      canopyMesh.receiveShadow = true;
      group.add(canopyMesh);
    }
  }

  woodParts.forEach((g) => g.dispose());
  leafParts.forEach((g) => g.dispose());

  return group;
}

export interface GrassFieldOptions {
  turfCount?: number;
  tallGrassCount?: number;
  flowerCount?: number;
  reedCount?: number;
  halfW?: number;
  minZ?: number;
  maxZ?: number;
  gateZ?: number;
  battleId?: string;
}

export interface GrassFieldBundle {
  group: THREE.Group;
  turfCount: number;
  tallGrassCount: number;
  flowerCount: number;
  reedCount: number;
  setDensity(ratio: number): void;
  dispose(): void;
}

/**
 * Builds a lush up-to-4-LAYER instanced 3D grassland (only 2–4 GPU draw calls!):
 *  1. Dense arched multi-blade turf carpet (Changban uses a jittered full-map grid so ZERO bare mud appears!).
 *  2. Tall feathery pampas / riverside reed plumes (芒草 · 芦苇) clustered along banks, ridges & flanks.
 *  3. (Changban) Waist-high billowing wild meadow grass waves.
 *  4. (Changban / Xiaoyaojin) Diverse botanical wildflower drifts (cosmos, buttercups, asters, bluebells, meadowsweet).
 * All layers share `GRASS_INTERACT_UNIFORM` (including the 128×128 persistent DataTexture for horse/soldier
 * trample lanes, blade-mow shearing, and fire scorch!).
 */
export function buildInstancedGrassField(
  mats: TKMaterialBank,
  heightAt: (x: number, z: number) => number,
  opts: GrassFieldOptions = {}
): GrassFieldBundle {
  const battleId = opts.battleId ?? 'hulao';
  const isChangban = battleId === 'changban';
  const turfMax = opts.turfCount ?? (isChangban ? 18500 : 7200);
  const tallMax = opts.tallGrassCount ?? (isChangban ? 9200 : 0);
  const flowerMax = opts.flowerCount ?? (isChangban ? 4600 : battleId === 'xiaoyaojin' ? 1100 : 0);
  const reedMax = opts.reedCount ?? (isChangban ? 1900 : 1150);
  const halfW = opts.halfW ?? 92;
  const gateZ = opts.gateZ ?? -98;
  const minZ = opts.minZ ?? gateZ + 4;
  const maxZ = opts.maxZ ?? 104;

  // Helper: exclude rivers, frozen moat, paved gate approach, war drum platform, and fortress wall band
  const inRiverZone = (x: number, z: number): boolean => {
    if (battleId === 'changban' && Math.abs(z - (gateZ + 9)) < 9.2) return true;
    if (battleId === 'xiaoyaojin' && Math.abs(z - (gateZ + 12)) < 12.6) return true;
    if (battleId === 'tongguan' && Math.abs(z - (gateZ + 10)) < 10.2) return true;
    if (battleId === 'fancheng' && Math.abs(x) > 54) return true;
    return false;
  };
  const nearRiverBank = (z: number): boolean => {
    if (battleId === 'changban') {
      const d = Math.abs(z - (gateZ + 9));
      return d >= 9.2 && d <= 19.5;
    }
    if (battleId === 'xiaoyaojin') {
      const d = Math.abs(z - (gateZ + 12));
      return d >= 12.6 && d <= 24.5;
    }
    if (battleId === 'tongguan') {
      const d = Math.abs(z - (gateZ + 10));
      return d >= 10.2 && d <= 18.0;
    }
    return false;
  };
  const onPavedRoadOrDeck = (x: number, z: number): boolean => {
    // Imperial flagstone road leading straight into gate
    if (Math.abs(x) < 7.6 && z < gateZ + 43.5 && z > gateZ - 2) return true;
    // Allied outer war drum timber platform (-22, 88)
    if (Math.abs(x + 22) < 4.5 && Math.abs(z - 88) < 4.5) return true;
    // Gate masonry footprint
    if (Math.abs(z - gateZ) < 6.0) return true;
    return false;
  };

  // ── Layer 1 Geometry: 3 arched star-crossed planes (wide 1.32m × 0.70m organic clump, 2 height segs for smooth bend!) ──
  const turfPlanes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(1.32, 0.70, 1, 2);
    p.translate(0, 0.35, 0);
    const pa = p.attributes.position;
    for (let v = 0; v < pa.count; v++) {
      const y = pa.getY(v);
      const t = y / 0.70;
      pa.setZ(v, t * t * 0.21);
    }
    p.rotateY((i / 3) * Math.PI + 0.26);
    const na = p.attributes.normal;
    for (let v = 0; v < na.count; v++) {
      na.setXYZ(v, 0, 1, 0);
    }
    turfPlanes.push(normalizeGeo(p));
  }
  const tuftGeo = mergeGeometries(turfPlanes, false)!;
  turfPlanes.forEach((p) => p.dispose());

  // ── Layer 2 Geometry: 2 crossed tall arching pampas / reed plume planes (1.05m × 1.48m) ──
  const reedPlanes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 2; i++) {
    const p = new THREE.PlaneGeometry(1.05, 1.48, 1, 3);
    p.translate(0, 0.74, 0);
    const pa = p.attributes.position;
    for (let v = 0; v < pa.count; v++) {
      const y = pa.getY(v);
      const t = y / 1.48;
      pa.setZ(v, t * t * 0.34);
    }
    p.rotateY(i * (Math.PI * 0.5) + 0.38);
    const na = p.attributes.normal;
    for (let v = 0; v < na.count; v++) {
      na.setXYZ(v, 0, 1, 0);
    }
    reedPlanes.push(normalizeGeo(p));
  }
  const reedGeo = mergeGeometries(reedPlanes, false)!;
  reedPlanes.forEach((p) => p.dispose());

  const turfInst = new THREE.InstancedMesh(tuftGeo, mats.grassMat, turfMax);
  turfInst.receiveShadow = true;
  turfInst.castShadow = false;
  turfInst.frustumCulled = false;
  turfInst.userData.skipAO = true; // Ghost of Tsushima root AO is baked in shader — skip heavy GTAO normal pass!

  const reedInst = new THREE.InstancedMesh(reedGeo, mats.reedMat, reedMax);
  reedInst.receiveShadow = true;
  reedInst.castShadow = false;
  reedInst.frustumCulled = false;
  reedInst.userData.skipAO = true;

  const rnd = seeded(20261205);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Populate dense Layer 1 wild turf across the ENTIRE battle valley (including foreground spawn & northern gate approach!)
  let turfPlaced = 0;
  let attempts = 0;
  const zSpan = maxZ - minZ;

  while (turfPlaced < turfMax && attempts < turfMax * (isChangban ? 6 : 5)) {
    attempts++;
    let x: number;
    let z: number;
    if (isChangban && turfPlaced < Math.floor(turfMax * 0.82)) {
      // Pseudo-randomly permuted jittered grid (Knuth/coprime stride) so EVERY graphics preset density
      // (low/medium/high/ultra) thins uniformly across the whole map instead of slicing off rows!
      const gridTotal = Math.floor(turfMax * 0.82);
      const cols = Math.ceil(Math.sqrt(gridTotal * ((halfW * 2) / Math.max(1, zSpan))));
      const rows = Math.ceil(gridTotal / cols);
      const totalCells = cols * rows;
      // Golden-ratio Weyl sequence mod totalCells visits every cell in well-dispersed order!
      const permCell = Math.floor(((attempts * 0.6180339887498949) % 1) * totalCells);
      const gx = permCell % cols;
      const gz = Math.floor(permCell / cols);
      x = -halfW + ((gx + rnd()) / cols) * (halfW * 2);
      z = minZ + ((gz + rnd()) / rows) * zSpan;
    } else {
      const focusShot = rnd() < (isChangban ? 0.36 : 0.36);
      x = focusShot ? (rnd() - 0.5) * 124 : (rnd() - 0.5) * halfW * 2;
      z = focusShot ? -86 + rnd() * 162 : minZ + rnd() * zSpan;
    }

    if (z < minZ || z > maxZ) continue;
    if (inRiverZone(x, z)) continue;
    if (onPavedRoadOrDeck(x, z)) continue;

    // Winding central avenue: Changban blends lush soft clover right over the country trail (only slightly shorter!)
    const roadCenter = Math.sin(z * 0.026) * 7.5;
    const roadDist = Math.abs(x - roadCenter);
    if (!isChangban) {
      if (roadDist < 4.4 && rnd() < 0.88) continue;
      if (roadDist < 7.8 && rnd() < 0.52) continue;
    } else {
      // Only thin tiny wheel ruts slightly while keeping continuous lush low meadow underfoot!
      if (roadDist < 2.2 && rnd() < 0.18) continue;
    }

    const h = heightAt(x, z);
    if (h < (isChangban ? -0.04 : 0.05) || h > (isChangban ? 14.5 : 6.8)) continue;

    const hdx = Math.abs(heightAt(x + 1.4, z) - h);
    const hdz = Math.abs(heightAt(x, z + 1.4) - h);
    if (hdx > (isChangban ? 1.55 : 0.72) || hdz > (isChangban ? 1.55 : 0.72)) continue;

    const clump =
      Math.sin(x * 0.095 + Math.cos(z * 0.08) * 1.2) * Math.cos(z * 0.092) +
      Math.sin((x - z) * 0.17) * 0.45;
    if (!isChangban && roadDist > 10 && clump < -0.58 && rnd() < 0.68) continue;

    const onShoulder = roadDist < (isChangban ? 4.8 : 11.5);
    const lushPatch = clump > 0.25 || nearRiverBank(z);
    const scXZ = isChangban
      ? (onShoulder ? 1.25 : lushPatch ? 1.65 : 1.44) + rnd() * 0.85
      : (onShoulder ? 0.62 : lushPatch ? 0.92 : 0.74) + rnd() * 0.82;
    const scY = isChangban
      ? (onShoulder ? 0.48 : lushPatch ? 0.92 : 0.68) + rnd() * (onShoulder ? 0.36 : 0.66)
      : (onShoulder ? 0.42 : lushPatch ? 0.88 : 0.62) + rnd() * (lushPatch ? 0.86 : 0.68);

    dummy.position.set(x, h - 0.06, z);
    dummy.rotation.set((rnd() - 0.5) * 0.14, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.14);
    dummy.scale.set(scXZ, scY, scXZ);
    dummy.updateMatrix();
    turfInst.setMatrixAt(turfPlaced, dummy.matrix);

    if (isChangban) {
      // Rich misty-dawn Changban emerald/spring-clover/warm-dew tint variation
      const sunBand = Math.sin(x * 0.055 + z * 0.048) * 0.5 + 0.5;
      const shade = 0.72 + rnd() * 0.42;
      color.setRGB(
        shade * (0.82 + sunBand * 0.20),
        shade * (1.02 + (1 - sunBand) * 0.10 + rnd() * 0.08),
        shade * (0.72 + sunBand * 0.08)
      );
    } else {
      const warmDry = Math.sin(x * 0.07 + z * 0.06) * 0.5 + 0.5;
      const shade = 0.68 + rnd() * 0.46;
      const rTint = shade * (0.94 + warmDry * 0.18);
      const gTint = shade * (0.93 + (1 - warmDry) * 0.14 + rnd() * 0.06);
      const bTint = shade * (0.80 + rnd() * 0.10);
      color.setRGB(rTint, gTint, bTint);
    }
    turfInst.setColorAt(turfPlaced, color);
    turfPlaced++;
  }

  // Also sprinkle authentic grass pockets along the inner citadel courtyard outer edges (x in ±[17..40])
  const innerBonus = Math.min(280, turfMax - turfPlaced);
  for (let i = 0; i < innerBonus && turfPlaced < turfMax; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * (17 + rnd() * 23);
    const z = gateZ - 7 - rnd() * 38;
    const h = heightAt(x, z);
    if (h < 0.05 || h > 2.0) continue;
    const scXZ = 0.65 + rnd() * 0.72;
    const scY = 0.48 + rnd() * 0.65;
    dummy.position.set(x, h - 0.05, z);
    dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
    dummy.scale.set(scXZ, scY, scXZ);
    dummy.updateMatrix();
    turfInst.setMatrixAt(turfPlaced, dummy.matrix);
    const sh = 0.66 + rnd() * 0.36;
    color.setRGB(sh * 0.98, sh * 0.96, sh * 0.84);
    turfInst.setColorAt(turfPlaced, color);
    turfPlaced++;
  }

  turfInst.count = turfPlaced;
  turfInst.instanceMatrix.needsUpdate = true;
  if (turfInst.instanceColor) turfInst.instanceColor.needsUpdate = true;

  // Populate Layer 2 Hero Tall Pampas / Riverside Reed Plumes (芒草 · 芦苇)
  let reedPlaced = 0;
  let rAttempts = 0;
  while (reedPlaced < reedMax && rAttempts < reedMax * 8) {
    rAttempts++;
    const x = (rnd() - 0.5) * halfW * 1.92;
    let z = minZ + rnd() * zSpan;
    // Cluster 26% organically along Changban / Xiaoyaojin / Tongguan riverbanks (wavy natural clumps, never a straight hedge!)
    if ((battleId === 'changban' || battleId === 'xiaoyaojin' || battleId === 'tongguan') && rnd() < 0.26) {
      const riverZ = battleId === 'xiaoyaojin' ? gateZ + 12 : battleId === 'tongguan' ? gateZ + 10 : gateZ + 9;
      const wave = Math.sin(x * 0.16) * 4.5 + Math.cos(x * 0.07) * 3.0;
      const bankOff = (battleId === 'xiaoyaojin' ? 13.0 : 10.2) + Math.pow(rnd(), 1.35) * 22.0 + Math.max(0, wave);
      z = riverZ + (rnd() < 0.78 ? bankOff : -bankOff);
      if (Math.sin(x * 0.22 + 0.8) < -0.25 && rnd() < 0.72) continue; // open gaps for river sightlines!
    }
    if (z < minZ || z > maxZ) continue;
    if (inRiverZone(x, z) || onPavedRoadOrDeck(x, z)) continue;

    const roadCenter = Math.sin(z * 0.026) * 7.5;
    const roadDist = Math.abs(x - roadCenter);
    // Keep tall plumes off the immediate road track so duels & visibility stay crisp, framing both shoulders dramatically!
    if (roadDist < 8.8) continue;

    const h = heightAt(x, z);
    if (h < 0.05 || h > 5.8) continue;

    const reedPatch = Math.sin(x * 0.12 - z * 0.085) * Math.cos(z * 0.11 + x * 0.06);
    const isBank = nearRiverBank(z);
    if (!isBank && reedPatch < 0.12 && rnd() < 0.78) continue;

    const scXZ = 0.76 + rnd() * 0.72;
    const scY = (isBank ? 0.92 : 0.74) + rnd() * 0.62;
    dummy.position.set(x, h - 0.08, z);
    dummy.rotation.set((rnd() - 0.5) * 0.10, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.10);
    dummy.scale.set(scXZ, scY, scXZ);
    dummy.updateMatrix();
    reedInst.setMatrixAt(reedPlaced, dummy.matrix);

    const sh = 0.66 + rnd() * 0.32;
    color.setRGB(sh * 0.98, sh * 0.95, sh * 0.86);
    reedInst.setColorAt(reedPlaced, color);
    reedPlaced++;
  }

  reedInst.count = reedPlaced;
  reedInst.instanceMatrix.needsUpdate = true;
  if (reedInst.instanceColor) reedInst.instanceColor.needsUpdate = true;

  const group = new THREE.Group();
  group.name = 'layered-interactive-grass';
  group.add(turfInst);
  group.add(reedInst);

  // ── Layer 3 (Changban): Waist-high billowing wild meadow grass (Ghost of Tsushima waves!) ──
  let tallGrassInst: THREE.InstancedMesh | null = null;
  let tallPlaced = 0;
  if (tallMax > 0) {
    tallGrassInst = new THREE.InstancedMesh(reedGeo, mats.grassMat, tallMax);
    tallGrassInst.receiveShadow = true;
    tallGrassInst.castShadow = false;
    tallGrassInst.frustumCulled = false;
    tallGrassInst.userData.skipAO = true;
    let tAtt = 0;
    while (tallPlaced < tallMax && tAtt < tallMax * 5) {
      tAtt++;
      const focus = rnd() < 0.48;
      const x = focus ? (rnd() - 0.5) * 102 : (rnd() - 0.5) * halfW * 2;
      const z = focus ? -76 + rnd() * 148 : minZ + rnd() * zSpan;
      if (z < minZ || z > maxZ) continue;
      if (inRiverZone(x, z) || onPavedRoadOrDeck(x, z)) continue;
      // Keep the narrow center lane sightline waist-low so duels read super cleanly while meadows tower on both sides & hills!
      const roadCenter = Math.sin(z * 0.026) * 7.5;
      const roadDist = Math.abs(x - roadCenter);
      if (roadDist < 4.2 && rnd() < 0.85) continue;
      const h = heightAt(x, z);
      if (h < -0.02 || h > 8.6) continue;
      const wave = Math.sin(x * 0.08 + Math.cos(z * 0.07) * 1.3) * Math.cos(z * 0.075);
      if (wave < -0.45 && rnd() < 0.55) continue;

      const edgeT = THREE.MathUtils.clamp((roadDist - 3.5) / 8.0, 0.35, 1.0);
      const scXZ = (0.95 + rnd() * 0.90) * (0.78 + edgeT * 0.32);
      const scY = (0.58 + rnd() * 0.62) * (0.62 + edgeT * 0.48); // ~0.85m..1.58m tall swaying sea!
      dummy.position.set(x, h - 0.08, z);
      dummy.rotation.set((rnd() - 0.5) * 0.11, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.11);
      dummy.scale.set(scXZ, scY, scXZ);
      dummy.updateMatrix();
      tallGrassInst.setMatrixAt(tallPlaced, dummy.matrix);

      const silverTip = Math.sin(x * 0.06 - z * 0.05) * 0.5 + 0.5;
      const sh = 0.74 + rnd() * 0.38;
      color.setRGB(
        sh * (0.86 + silverTip * 0.22),
        sh * (1.04 + (1 - silverTip) * 0.08),
        sh * (0.76 + silverTip * 0.14)
      );
      tallGrassInst.setColorAt(tallPlaced, color);
      tallPlaced++;
    }
    tallGrassInst.count = tallPlaced;
    tallGrassInst.instanceMatrix.needsUpdate = true;
    if (tallGrassInst.instanceColor) tallGrassInst.instanceColor.needsUpdate = true;
    group.add(tallGrassInst);
  }

  // ── Layer 4: Multi-color botanical wildflower clusters (cosmos, buttercups, asters, bluebells, meadowsweet!) ──
  let flowerInst: THREE.InstancedMesh | null = null;
  let flowerGeo: THREE.BufferGeometry | null = null;
  let flowerPlaced = 0;
  if (flowerMax > 0) {
    const fPlanes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 2; i++) {
      const p = new THREE.PlaneGeometry(0.96, 0.78, 1, 2);
      p.translate(0, 0.39, 0);
      const pa = p.attributes.position;
      for (let v = 0; v < pa.count; v++) {
        const t = pa.getY(v) / 0.78;
        pa.setZ(v, t * t * 0.18);
      }
      p.rotateY(i * Math.PI * 0.5 + 0.22);
      const na = p.attributes.normal;
      for (let v = 0; v < na.count; v++) na.setXYZ(v, 0, 1, 0);
      fPlanes.push(normalizeGeo(p));
    }
    flowerGeo = mergeGeometries(fPlanes, false)!;
    fPlanes.forEach((p) => p.dispose());

    flowerInst = new THREE.InstancedMesh(flowerGeo, mats.flowerMat, flowerMax);
    flowerInst.receiveShadow = true;
    flowerInst.castShadow = false;
    flowerInst.frustumCulled = false;
    flowerInst.userData.skipAO = true;

    const palettes = [
      new THREE.Color('#fff9eb'), // snowy ivory cosmos
      new THREE.Color('#ffd036'), // rich sunlit golden buttercup
      new THREE.Color('#b894ff'), // vivid lavender wild aster
      new THREE.Color('#ff92b4'), // warm rose-pink meadowsweet
      new THREE.Color('#78c4ff'), // clear sky flax bluebell
      new THREE.Color('#ffbe5c'), // autumn marigold accent
    ];
    let fAtt = 0;
    while (flowerPlaced < flowerMax && fAtt < flowerMax * 6) {
      fAtt++;
      const focus = rnd() < 0.56;
      const x = focus ? (rnd() - 0.5) * 98 : (rnd() - 0.5) * halfW * 1.92;
      const z = focus ? -70 + rnd() * 145 : minZ + rnd() * zSpan;
      if (z < minZ || z > maxZ) continue;
      if (inRiverZone(x, z) || onPavedRoadOrDeck(x, z)) continue;
      const h = heightAt(x, z);
      if (h < 0.02 || h > 8.2) continue;

      // Natural botanical drifts so each patch favors 1–2 harmonized flower species!
      const drift = Math.sin(x * 0.11 + z * 0.09) + Math.cos(x * 0.07 - z * 0.12) * 0.7;
      if (drift < -0.55 && rnd() < 0.72) continue;

      const scXZ = 0.78 + rnd() * 0.88;
      const scY = 0.74 + rnd() * 0.92;
      dummy.position.set(x, h - 0.04, z);
      dummy.rotation.set((rnd() - 0.5) * 0.16, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.16);
      dummy.scale.set(scXZ, scY, scXZ);
      dummy.updateMatrix();
      flowerInst.setMatrixAt(flowerPlaced, dummy.matrix);

      const zoneIdx = Math.abs(Math.floor((Math.sin(x * 0.045) + Math.cos(z * 0.042) + 2.2) * 2.1 + (rnd() < 0.30 ? rnd() * 6 : 0))) % palettes.length;
      const base = palettes[zoneIdx];
      const br = 0.80 + rnd() * 0.28;
      color.setRGB(base.r * br, base.g * br, base.b * br);
      flowerInst.setColorAt(flowerPlaced, color);
      flowerPlaced++;
    }
    flowerInst.count = flowerPlaced;
    flowerInst.instanceMatrix.needsUpdate = true;
    if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
    group.add(flowerInst);
  }

  return {
    group,
    turfCount: turfPlaced,
    tallGrassCount: tallPlaced,
    flowerCount: flowerPlaced,
    reedCount: reedPlaced,
    setDensity(ratio: number) {
      const r = THREE.MathUtils.clamp(ratio, 0, 1);
      group.visible = r > 0.01;
      turfInst.count = Math.round(turfPlaced * r);
      reedInst.count = Math.round(reedPlaced * r);
      if (tallGrassInst) tallGrassInst.count = Math.round(tallPlaced * r);
      if (flowerInst) flowerInst.count = Math.round(flowerPlaced * r);
    },
    dispose() {
      tuftGeo.dispose();
      reedGeo.dispose();
      flowerGeo?.dispose();
    },
  };
}

/** Builds a craggy noise-displaced stratified boulder (never a smooth sphere!) */
export function buildCraggyRock(
  radius: number,
  mat: THREE.Material,
  seed: number,
  flattenY = 0.68
): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n1 = Math.sin(v.x * 2.1 + seed) * Math.cos(v.z * 1.9 - seed * 0.7);
    const n2 = Math.sin(v.y * 5.2 + seed * 1.3) * 0.14; // sedimentary ledge step
    const d = 1.0 + n1 * 0.24 + n2;
    v.x *= d;
    v.z *= d;
    v.y *= d * flattenY;
    if (v.y < -radius * flattenY * 0.4) v.y = -radius * flattenY * 0.4;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
