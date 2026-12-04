// Procedural model foundry: buildings with interiors, fixtures, humans, items, trees.
// All static geometry is emitted as {geo, matrix, matKey} parts so the streamer can
// merge them per-material per-cell — few draw calls, consistent texel density.
import * as THREE from 'three';
import { RNG, clamp, lerp, fbm2, smoothstep } from '../core/rng.js';
import { surface, foliageMaterial, grassMaterial, itemMaterial, chainlinkMaterial, glassMaterial } from '../render/materials.js';

// ---------------------------------------------------------------------------
// geometry helpers
// ---------------------------------------------------------------------------
// Physical texel density: one 512px tile covers this many metres. Walls want a
// generous footprint so a 40 m facade shows ~5 tiles, not 13 — that repetition
// is what makes procedural buildings read as wallpaper.
const TEX_SCALE = {
  plaster: 7.5, plasterBlue: 7.5, plasterRose: 7.5, brick: 6.4, wood: 4.2, woodDark: 4.2,
  concrete: 8.0, concreteRed: 8.0, corrugated: 4.6, tile: 4.4, asphalt: 13, dirt: 9, gravel: 6,
  bark: 2.2,
};

export function uvBox(w, h, d, key = 'concrete') {
  const g = new THREE.BoxGeometry(w, h, d);
  const scale = TEX_SCALE[key] || 3;
  const uv = g.attributes.uv;
  // BoxGeometry face order: +x,-x,+y,-y,+z,-z ; 4 verts each
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / scale, uv.getY(i) * dims[f][1] / scale);
    }
  }
  uv.needsUpdate = true;
  return g;
}

export function uvCylinder(rTop, rBottom, h, seg = 10, key = 'bark') {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, false);
  const scale = TEX_SCALE[key] || 3;
  const uv = g.attributes.uv;
  const circ = Math.PI * (rTop + rBottom);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circ / scale, uv.getY(i) * h / scale);
  return g;
}

export function makeMergeBucket() {
  return new Map(); // matKey -> [{geo, matrix}]
}

export function bucketAdd(bucket, key, geo, matrix) {
  let arr = bucket.get(key);
  if (!arr) { arr = []; bucket.set(key, arr); }
  arr.push({ geo, matrix });
}

// Large-scale grime field. Sampled in world space so it never tiles with the
// albedo: every wall gets soot at the base, rain wash under the eaves, and
// slow blotches that ignore the 7 m texture grid.
function grimeAt(x, y, z, seed) {
  // High frequency carries the detail; low frequency stays weak so it reads as
  // uneven weathering instead of camouflage paint.
  const fine = fbm2(x * 0.62 + seed, (z * 0.62) - y * 0.44, { octaves: 3, seed: seed + 3 });
  const mid = fbm2(x * 0.19 - seed * 0.7, z * 0.19 + y * 0.08, { octaves: 3, seed: seed + 11 });
  const streak = fbm2(y * 0.55 + seed, (x + z) * 0.07, { octaves: 2, seed: seed + 23 });
  let g = 1 - (fine * 0.085 + mid * 0.075 + streak * 0.05);
  // ground splash-back: the bottom 1.2 m is always filthy
  const foot = 1 - smoothstep(-0.15, 1.25, y);
  g *= 1 - foot * (0.28 + fine * 0.10);
  // dirt accumulates slightly where surfaces face down/under overhangs
  return clamp(g, 0.60, 1.03);
}

// merge geometries (position, normal, uv, index) into one BufferGeometry
export function mergeGeometries(items, { vertexGrime = false, seed = 0 } = {}) {
  let vCount = 0, iCount = 0;
  const hasUv = items.every(it => it.geo.attributes.uv);
  for (const it of items) {
    vCount += it.geo.attributes.position.count;
    iCount += it.geo.index ? it.geo.index.count : it.geo.attributes.position.count;
  }
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const uvs = hasUv ? new Float32Array(vCount * 2) : null;
  const col = vertexGrime ? new Float32Array(vCount * 3) : null;
  const idx = new Uint32Array(iCount);
  let vo = 0, io = 0;
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();
  for (const it of items) {
    const g = it.geo, m = it.matrix;
    nm.getNormalMatrix(m);
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m);
      pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
      if (col) {
        const gr = grimeAt(v.x, v.y, v.z, seed);
        // slight warm/cool drift so walls are never one flat grey
        const warm = n1tint(v.x, v.z, seed);
        col[(vo + i) * 3] = gr * (0.97 + warm * 0.06);
        col[(vo + i) * 3 + 1] = gr * (0.975 + warm * 0.015);
        col[(vo + i) * 3 + 2] = gr * (0.96 - warm * 0.05);
      }
      v.set(n.getX(i), n.getY(i), n.getZ(i)).applyMatrix3(nm).normalize();
      nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
      if (uvs) { uvs[(vo + i) * 2] = u.getX(i); uvs[(vo + i) * 2 + 1] = u.getY(i); }
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.getX(i) + vo;
      io += g.index.count;
    } else {
      for (let i = 0; i < p.count; i++) idx[io + i] = i + vo;
      io += p.count;
    }
    vo += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uvs) out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

function n1tint(x, z, seed) {
  return fbm2(x * 0.014 + seed * 2.1, z * 0.014 - 5.3, { octaves: 2, seed: seed + 5 });
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v3 = new THREE.Vector3();
const _s3 = new THREE.Vector3(1, 1, 1);

function M(x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _v3.set(x, y, z);
  _s3.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_v3, _q, _s3);
}

// local transform accumulation for building sub-parts
class Ctx {
  constructor(bucket, base, rot, rng = null) {
    this.bucket = bucket; this.base = base; this.rot = rot; this.rng = rng;
    this.colliders = []; // local-space {cx, cy, cz, hw, hh, hd, rot}
    this.anchors = [];   // local {x,y,z,kind,label}
  }
  world(lx, lz) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    return { x: this.base.x + lx * c + lz * s, z: this.base.z - lx * s + lz * c };
  }
  box(key, w, h, d, x, y, z, ry = 0, col = true, cy = null) {
    const g = uvBox(w, h, d, key);
    const mat = M(x, y, z, ry);
    bucketAdd(this.bucket, key, g, mat);
    if (col) this.colliders.push({ cx: x, cy: cy ?? y, cz: z, hw: w / 2, hh: h / 2, hd: d / 2, ry });
    return g;
  }
  decor(key, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) {
    const g = uvBox(w, h, d, key);
    bucketAdd(this.bucket, key, g, M(x, y, z, ry, rx, rz));
  }
  anchor(x, y, z, kind, label) { this.anchors.push({ x, y, z, kind, label }); }
}

// ---------------------------------------------------------------------------
// signs (canvas textures) — used for shop boards, billboards
// ---------------------------------------------------------------------------
const signCache = new Map();
export function makeSignTexture(text, { bg = '#2b2620', fg = '#d8cdb4', sub = '', w = 512, h = 128, rust = true } = {}) {
  const key = text + '|' + bg + fg + sub + w + h;
  if (signCache.has(key)) return signCache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  // grime
  const rng = new RNG(text.length * 977 + 3);
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(${rng.int(10, 40)},${rng.int(8, 30)},${rng.int(5, 20)},${rng.range(0.05, 0.3)})`;
    ctx.beginPath(); ctx.ellipse(rng.next() * w, rng.next() * h, rng.range(4, 40), rng.range(2, 14), rng.next() * 3, 0, 7); ctx.fill();
  }
  if (rust) {
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(${rng.int(90, 130)},${rng.int(45, 62)},20,${rng.range(0.08, 0.35)})`;
      ctx.beginPath(); ctx.ellipse(rng.next() * w, rng.next() * h, rng.range(2, 16), rng.range(1, 7), rng.next() * 3, 0, 7); ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const fs = Math.min(h * 0.5, w / Math.max(4, text.length) * 1.55);
  ctx.font = `700 ${fs}px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.fillText(text, w / 2, h * (sub ? 0.42 : 0.52));
  if (sub) {
    ctx.font = `400 ${fs * 0.42}px "Helvetica Neue", Arial, sans-serif`;
    ctx.fillStyle = 'rgba(216,205,180,0.65)';
    ctx.fillText(sub, w / 2, h * 0.78);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  signCache.set(key, t);
  return t;
}

function signPanel(ctx, text, w, h, x, y, z, ry, sub) {
  const tex = makeSignTexture(text, { sub, w: 512, h: 128 });
  const g = new THREE.PlaneGeometry(w, h);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, metalness: 0.15, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = ry;
  ctx.group.add(mesh);
}

// ---------------------------------------------------------------------------
// Building assembler
// ---------------------------------------------------------------------------
const WALL_T = 0.28;

function wallSegment(ctx, key, x0, x1, y0, y1, z, t = WALL_T) {
  const w = x1 - x0;
  if (w <= 0.01 || y1 - y0 <= 0.01) return;
  ctx.box(key, w, y1 - y0, t, (x0 + x1) / 2, (y0 + y1) / 2, z);
}

// Wall along local X at fixed z. openings: [{c,w,bottom,top}] door bottom=0
function wallX(ctx, key, x0, x1, z, h, openings = [], opts = {}) {
  const segs = [...openings].sort((a, b) => a.c - b.c);
  let cursor = x0;
  for (const o of segs) {
    const a = o.c - o.w / 2, b = o.c + o.w / 2;
    if (a > cursor) wallSegment(ctx, key, cursor, a, 0, h, z);
    const bottom = o.bottom ?? 0, top = o.top ?? 2.1;
    if (bottom > 0) wallSegment(ctx, key, a, b, 0, bottom, z);       // below sill
    if (top < h) wallSegment(ctx, key, a, b, top, h, z);             // header
    if (bottom > 0 && o.glass) addGlass(ctx, a, b, bottom, top, z, opts);
    cursor = b;
  }
  if (cursor < x1) wallSegment(ctx, key, cursor, x1, 0, h, z);
}

function wallZ(ctx, key, z0, z1, x, h, openings = [], opts = {}) {
  const segs = [...openings].sort((a, b) => a.c - b.c);
  let cursor = z0;
  for (const o of segs) {
    const a = o.c - o.w / 2, b = o.c + o.w / 2;
    if (a > cursor) ctx.box(key, WALL_T, h, a - cursor, x, h / 2, (cursor + a) / 2);
    const bottom = o.bottom ?? 0, top = o.top ?? 2.1;
    if (bottom > 0) ctx.box(key, WALL_T, bottom, b - a, x, bottom / 2, (a + b) / 2);
    if (top < h) ctx.box(key, WALL_T, h - top, b - a, x, (top + h) / 2, (a + b) / 2);
    if (bottom > 0 && o.glass) addGlassX(ctx, a, b, bottom, top, x);
    cursor = b;
  }
  if (cursor < z1) ctx.box(key, WALL_T, h, z1 - cursor, x, h / 2, (cursor + z1) / 2);
}

// Window dressing: sill, lintel, jambs, a sill-height weather hood and optional
// mullions. These are cheap boxes but they are what makes a facade read as
// built rather than extruded.
function windowTrim(ctx, key, a, b, y0, y1, z, opts = {}) {
  const w = b - a, h = y1 - y0;
  const trimKey = opts.trim || 'woodDark';
  // stone sill projecting out
  ctx.decor(trimKey, w + 0.34, 0.09, 0.30, (a + b) / 2, y0 - 0.045, z + 0.06);
  // lintel
  ctx.decor(trimKey, w + 0.30, 0.11, 0.24, (a + b) / 2, y1 + 0.055, z + 0.05);
  // jambs
  ctx.decor(trimKey, 0.10, h, 0.22, a - 0.05, (y0 + y1) / 2, z + 0.04);
  ctx.decor(trimKey, 0.10, h, 0.22, b + 0.05, (y0 + y1) / 2, z + 0.04);
  // mullion + transom
  if (w > 0.9) ctx.decor(trimKey, 0.055, h, 0.16, (a + b) / 2, (y0 + y1) / 2, z + 0.03);
  ctx.decor(trimKey, w, 0.055, 0.16, (a + b) / 2, y0 + h * 0.62, z + 0.03);
  // sill-height drip hood
  if (opts.hood) ctx.decor(trimKey, w + 0.44, 0.07, 0.22, (a + b) / 2, y1 + 0.19, z + 0.13);
}

function windowTrimZ(ctx, key, a, b, y0, y1, x, opts = {}) {
  const w = b - a, h = y1 - y0;
  const trimKey = opts.trim || 'woodDark';
  ctx.decor(trimKey, 0.30, 0.09, w + 0.34, x, y0 - 0.045, (a + b) / 2);
  ctx.decor(trimKey, 0.24, 0.11, w + 0.30, x, y1 + 0.055, (a + b) / 2);
  ctx.decor(trimKey, 0.22, h, 0.10, x, (y0 + y1) / 2, a - 0.05);
  ctx.decor(trimKey, 0.22, h, 0.10, x, (y0 + y1) / 2, b + 0.05);
  if (w > 0.9) ctx.decor(trimKey, 0.16, h, 0.055, x, (y0 + y1) / 2, (a + b) / 2);
  ctx.decor(trimKey, 0.16, 0.055, w, x, y0 + h * 0.62, (a + b) / 2);
}

// Most windows in a town left standing for months are gone. Mixing intact dirty
// panes with blown-out ones and a few jagged shard frames is what stops every
// facade having the same tidy rectangle of glass.
function addGlass(ctx, a, b, y0, y1, z) {
  const w = Math.max(0.1, b - a - 0.12), h = Math.max(0.1, y1 - y0 - 0.12);
  const cx = (a + b) / 2, cy = (y0 + y1) / 2;
  const roll = ctx.rng ? ctx.rng.next() : 0.5;
  if (roll < 0.34) {
    // blown out: dark interior recess plus a couple of sticking shards
    bucketAdd(ctx.bucket, 'glassBroken', new THREE.PlaneGeometry(w, h), M(cx, cy, z - 0.12, 0));
    for (let i = 0; i < 3; i++) {
      const sx = a + 0.12 + (ctx.rng ? ctx.rng.next() : 0.5) * (b - a - 0.24);
      const sy = (ctx.rng && ctx.rng.chance(0.5)) ? y1 - 0.16 : y0 + 0.16;
      bucketAdd(ctx.bucket, 'glass', new THREE.PlaneGeometry(0.16, 0.13),
        M(sx, sy, z - 0.10, 0, 0, ctx.rng ? ctx.rng.range(-0.6, 0.6) : 0));
    }
  } else if (roll < 0.72) {
    bucketAdd(ctx.bucket, 'glass', new THREE.PlaneGeometry(w, h), M(cx, cy, z, 0));
  } else {
    const n = Math.max(2, Math.round(h / 0.34));
    for (let i = 0; i < n; i++) {
      const by = y0 + 0.14 + i * (h - 0.2) / Math.max(1, n - 1);
      const bw = w * (0.82 + (ctx.rng ? ctx.rng.range(-0.12, 0.14) : 0));
      bucketAdd(ctx.bucket, 'woodDark', uvBox(bw, 0.15, 0.045, 'woodDark'),
        M(cx, by, z + 0.09, 0, 0, ctx.rng ? ctx.rng.range(-0.04, 0.04) : 0));
    }
  }
  ctx.colliders.push({ cx, cy, cz: z, hw: (b - a) / 2, hh: (y1 - y0) / 2, hd: 0.04, ry: 0, glass: true });
}
function addGlassX(ctx, a, b, y0, y1, x) {
  const w = Math.max(0.1, b - a - 0.12), h = Math.max(0.1, y1 - y0 - 0.12);
  const cz = (a + b) / 2, cy = (y0 + y1) / 2;
  const roll = ctx.rng ? ctx.rng.next() : 0.5;
  if (roll < 0.34) {
    bucketAdd(ctx.bucket, 'glassBroken', new THREE.PlaneGeometry(w, h), M(x, cy, cz, Math.PI / 2));
  } else if (roll < 0.75) {
    bucketAdd(ctx.bucket, 'glass', new THREE.PlaneGeometry(w, h), M(x, cy, cz, Math.PI / 2));
  } else {
    const n = Math.max(2, Math.round(h / 0.34));
    for (let i = 0; i < n; i++) {
      const by = y0 + 0.14 + i * (h - 0.2) / Math.max(1, n - 1);
      bucketAdd(ctx.bucket, 'woodDark', uvBox(0.045, 0.15, w * 0.9, 'woodDark'), M(x + 0.09, by, cz, 0));
    }
  }
  ctx.colliders.push({ cx: x, cy, cz, hw: 0.04, hh: (y1 - y0) / 2, hd: (b - a) / 2, ry: 0, glass: true });
}

// furniture
function propTable(ctx, x, z, w = 1.6, d = 0.9, h = 0.78, ry = 0) {
  ctx.box('wood', w, 0.07, d, x, h, z, ry, false);
  const legOff = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [sx, sz] of legOff) ctx.box('woodDark', 0.07, h - 0.04, 0.07, x + sx * (w / 2 - 0.08), (h - 0.04) / 2, z + sz * (d / 2 - 0.08), ry, false);
  ctx.colliders.push({ cx: x, cy: h / 2, cz: z, hw: w / 2, hh: h / 2, hd: d / 2, ry });
}
function propChair(ctx, x, z, ry = 0) {
  ctx.box('woodDark', 0.42, 0.05, 0.42, x, 0.45, z, ry, false);
  ctx.box('woodDark', 0.42, 0.5, 0.05, x, 0.72, z + 0.19, ry, false);
  const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  for (const [sx, sz] of legs) ctx.box('woodDark', 0.045, 0.44, 0.045, x + sx * 0.17, 0.22, z + sz * 0.17, ry, false);
  ctx.colliders.push({ cx: x, cy: 0.45, cz: z, hw: 0.24, hh: 0.45, hd: 0.24, ry });
}
function propShelf(ctx, x, z, w = 2.2, ry = 0, h = 2.0, key = 'woodDark') {
  ctx.box(key, w, 0.06, 0.42, x, h, z, ry, false);
  ctx.box(key, w, 0.06, 0.42, x, h * 0.65, z, ry, false);
  ctx.box(key, w, 0.06, 0.42, x, h * 0.3, z, ry, false);
  ctx.box(key, 0.07, h, 0.42, x - w / 2 + 0.04, h / 2, z, ry, false);
  ctx.box(key, 0.07, h, 0.42, x + w / 2 - 0.04, h / 2, z, ry, false);
  ctx.box(key, w, h, 0.05, x, h / 2, z - 0.2, ry, false);
  ctx.colliders.push({ cx: x, cy: h / 2, cz: z, hw: w / 2, hh: h / 2, hd: 0.24, ry });
}
function propBed(ctx, x, z, ry = 0) {
  ctx.box('woodDark', 2.0, 0.32, 1.0, x, 0.18, z, ry, false);
  ctx.box('cloth', 1.9, 0.16, 0.95, x, 0.42, z, ry, false, undefined);
  const mattressKey = 'cloth';
  bucketAdd(ctx.bucket, mattressKey, uvBox(1.9, 0.16, 0.95, 'dirt'), M(x, 0.42, z, ry));
  ctx.decor('cloth', 0.62, 0.1, 0.82, x + 0.6 * Math.cos(ry), 0.52, z - 0.6 * Math.sin(ry), ry, 0, 0.05);
  ctx.colliders.push({ cx: x, cy: 0.3, cz: z, hw: 1.0, hh: 0.3, hd: 0.5, ry });
  ctx.anchor(x, 0.55, z, 'bedside', '床');
}
function propSofa(ctx, x, z, ry = 0) {
  ctx.box('cloth', 2.1, 0.42, 0.9, x, 0.21, z, ry, false);
  ctx.box('cloth', 2.1, 0.55, 0.18, x, 0.62, z - 0.36, ry, false);
  ctx.box('cloth', 0.2, 0.5, 0.9, x - 0.95, 0.45, z, ry, false);
  ctx.box('cloth', 0.2, 0.5, 0.9, x + 0.95, 0.45, z, ry, false);
  ctx.colliders.push({ cx: x, cy: 0.4, cz: z, hw: 1.1, hh: 0.4, hd: 0.5, ry });
}
function propCounter(ctx, x, z, w = 3.0, d = 0.7, ry = 0) {
  ctx.box('woodDark', w, 1.0, d, x, 0.5, z, ry, false);
  ctx.decor('wood', w + 0.1, 0.06, d + 0.12, x, 1.03, z, ry);
  ctx.colliders.push({ cx: x, cy: 0.5, cz: z, hw: w / 2, hh: 0.5, hd: d / 2, ry });
}
function propFridge(ctx, x, z, ry = 0) {
  ctx.box('concrete', 0.85, 1.85, 0.75, x, 0.93, z, ry, false);
  ctx.colliders.push({ cx: x, cy: 0.9, cz: z, hw: 0.45, hh: 0.9, hd: 0.4, ry });
  ctx.anchor(x, 1.0, z, 'fridge', '冰箱');
}
function propTV(ctx, x, z, ry = 0) {
  ctx.box('woodDark', 1.6, 0.6, 0.5, x, 0.3, z, ry, false);
  ctx.box('concrete', 1.0, 0.62, 0.2, x, 0.9, z, ry, false);
  ctx.colliders.push({ cx: x, cy: 0.5, cz: z, hw: 0.8, hh: 0.5, hd: 0.3, ry });
}
function propCrate(ctx, x, y, z, s = 0.8, ry = 0) {
  ctx.box('wood', s, s, s, x, y + s / 2, z, ry, false);
  ctx.colliders.push({ cx: x, cy: y + s / 2, cz: z, hw: s / 2, hh: s / 2, hd: s / 2, ry });
  ctx.anchor(x, y + s, z, 'crate', '木箱');
}
function propBarrel(ctx, x, z, ry = 0) {
  const g = uvCylinder(0.34, 0.34, 1.0, 12, 'concrete');
  bucketAdd(ctx.bucket, 'rustMetal', g, M(x, 0.5, z, ry));
  ctx.colliders.push({ cx: x, cy: 0.5, cz: z, hw: 0.34, hh: 0.5, hd: 0.34, ry });
  ctx.anchor(x, 1.0, z, 'barrel', '油桶');
}
function propDebris(ctx, x, z, rng, n = 6) {
  for (let i = 0; i < n; i++) {
    const a = rng.next() * 6.28, r = rng.next() * 1.4;
    ctx.decor('woodDark', rng.range(0.2, 0.9), 0.08, rng.range(0.08, 0.22), x + Math.cos(a) * r, 0.05, z + Math.sin(a) * r, rng.next() * 3, rng.range(-0.1, 0.1), rng.range(-0.2, 0.2));
  }
}
function propRug(ctx, x, z, w = 2.4, d = 1.6, ry = 0) {
  const g = new THREE.PlaneGeometry(w, d);
  bucketAdd(ctx.bucket, 'rug', g, M(x, 0.02, z, ry, -Math.PI / 2));
}
function propStairs(ctx, x, z, ry, h = 3.0) {
  // simple stair block (non-functional steps, decorative + collider ramp illusion)
  for (let i = 0; i < 8; i++) {
    ctx.box('woodDark', 1.2, 0.18, 0.3, x, 0.09 + i * (h / 8), z + i * 0.3, ry, false);
  }
}
function propPew(ctx, x, z, ry = 0, w = 2.6) {
  ctx.box('woodDark', w, 0.06, 0.4, x, 0.48, z, ry, false);
  ctx.box('woodDark', w, 0.45, 0.06, x, 0.7, z - 0.18, ry, false);
  ctx.colliders.push({ cx: x, cy: 0.45, cz: z, hw: w / 2, hh: 0.45, hd: 0.24, ry });
}
function propDesk(ctx, x, z, ry = 0) {
  ctx.box('woodDark', 1.5, 0.75, 0.75, x, 0.37, z, ry, true);
  ctx.anchor(x, 0.75, z, 'desk', '办公桌');
}
function propGurney(ctx, x, z, ry = 0) {
  ctx.box('concrete', 0.8, 0.08, 1.9, x, 0.65, z, ry, false);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    ctx.decor('metalDark', 0.05, 0.62, 0.05, x + sx * 0.32, 0.31, z + sz * 0.85, ry);
  }
  ctx.colliders.push({ cx: x, cy: 0.33, cz: z, hw: 0.4, hh: 0.33, hd: 0.9, ry });
  ctx.anchor(x, 0.75, z, 'gurney', '担架');
}
function propLocker(ctx, x, z, ry = 0) {
  ctx.box('metalDark', 0.9, 1.9, 0.45, x, 0.95, z, ry, false);
  ctx.colliders.push({ cx: x, cy: 0.95, cz: z, hw: 0.45, hh: 0.95, hd: 0.25, ry });
  ctx.anchor(x, 1.0, z, 'locker', '铁柜');
}
function propSink(ctx, x, z, ry = 0) {
  ctx.box('concrete', 0.6, 0.85, 0.5, x, 0.42, z, ry, false);
  ctx.decor('metalDark', 0.55, 0.05, 0.4, x, 0.86, z, ry);
  ctx.colliders.push({ cx: x, cy: 0.43, cz: z, hw: 0.3, hh: 0.43, hd: 0.25, ry });
  ctx.anchor(x, 0.9, z, 'sink', '水槽');
}
function propToilet(ctx, x, z, ry = 0) {
  ctx.box('concrete', 0.4, 0.4, 0.62, x, 0.2, z, ry, false);
  ctx.box('concrete', 0.45, 0.5, 0.2, x, 0.65, z - 0.24, ry, false);
  ctx.colliders.push({ cx: x, cy: 0.3, cz: z, hw: 0.22, hh: 0.3, hd: 0.32, ry });
}

// one loot container anchor per building at least; type-based
function scatterLoot(ctx, kind, w, d, rng) {
  const inside = (fx, fz) => ({ x: clamp(fx, -w / 2 + 1, w / 2 - 1), z: clamp(fz, -d / 2 + 1, d / 2 - 1) });
  const tables = {
    house: [['desk', 0.8], ['fridge', 0.9], ['bedside', 0.7], ['crate', 0.4], ['shelf', 1.0]],
    duplex: [['desk', 0.8], ['fridge', 0.8], ['bedside', 0.6], ['shelf', 0.8]],
    apartment: [['desk', 0.8], ['shelf', 0.9], ['fridge', 0.8]],
    shop: [['shelf', 1.4], ['counter', 1.2], ['crate', 0.6]],
    warehouse: [['crate', 1.6], ['shelf', 1.0], ['barrel', 0.6]],
    garage: [['toolbox', 1.4], ['shelf', 0.8], ['barrel', 0.5]],
    diner: [['counter', 1.4], ['fridge', 0.8], ['crate', 0.4]],
    police: [['locker', 1.6], ['desk', 1.2], ['armory', 0.7]],
    gasstation: [['shelf', 1.4], ['counter', 1.0], ['fridge', 0.8]],
    farmhouse: [['fridge', 1.2], ['crate', 0.8], ['shelf', 0.8]],
    barn: [['crate', 1.6], ['barrel', 0.8]],
    hospital: [['gurney', 1.2], ['locker', 1.0], ['pharmacy', 0.8], ['desk', 0.8]],
    clinic: [['locker', 1.2], ['gurney', 0.9], ['pharmacy', 0.7]],
    church: [['crate', 0.8], ['shelf', 0.6]],
    motel: [['bedside', 1.0], ['fridge', 0.7], ['crate', 0.5]],
    school: [['desk', 1.2], ['shelf', 0.9], ['locker', 0.5]],
    guardpost: [['locker', 1.0], ['desk', 0.7], ['crate', 0.6]],
    shack: [['crate', 1.0], ['barrel', 0.6]],
    office: [['desk', 1.2], ['shelf', 0.8]],
    relaystation: [['desk', 1.0], ['crate', 0.6]],
    pumphouse: [['toolbox', 1.2], ['crate', 0.6]],
    ruin: [['crate', 1.2], ['shelf', 0.5], ['barrel', 0.4]],
    shed: [['crate', 1.0], ['toolbox', 0.8]],
  };
  const choices = tables[kind] || tables.house;
  const n = rng.int(2, 4);
  for (let i = 0; i < n; i++) {
    const entry = choices[Math.floor(rng.next() * choices.length)];
    const p = inside(rng.range(-w / 3, w / 3), rng.range(-d / 3, d / 3));
    ctx.anchor(p.x, 0.8, p.z, entry[0], null);
  }
}

export function buildBuilding(def, rng) {
  const bucket = makeMergeBucket();
  const ctx = new Ctx(bucket, def, def.rot, rng);
  ctx.group = null;
  const { w, d, h, kind, style } = def;
  const hw = w / 2, hd = d / 2;
  const wallH = h;
  const flat = new Map();
  const colliders = ctx.colliders;
  const anchors = ctx.anchors;

  // floor + roof
  const floorKey = ['garage', 'warehouse', 'police', 'guardpost', 'depot'].includes(kind) ? 'concrete' : (kind === 'hospital' ? 'tile' : 'woodDark');
  ctx.box(floorKey, w + 0.3, 0.16, d + 0.3, 0, 0.02, 0, 0, false, 0.02);
  const gable = ['house', 'duplex', 'farmhouse', 'barn', 'church', 'school', 'motel', 'diner', 'shop', 'ruin'].includes(kind);
  if (kind !== 'ruin') {
    if (gable) {
      // Proper gable: eaves overhang, a shingled ridge cap and stepped
      // courses down each slope so the roof has real silhouette instead of
      // reading as two floating skateboard decks.
      const rise = Math.min(2.6, h * 0.46);
      const overhang = 0.55;
      const run = hw + overhang;
      const slope = Math.atan2(rise, run);
      const slopeLen = Math.sqrt(run * run + rise * rise);
      const roofKey = ['church', 'school', 'motel', 'diner', 'shop', 'warehouse', 'barn', 'farmhouse'].includes(kind)
        ? 'corrugated' : 'woodDark';
      for (const sgn of [-1, 1]) {
        // main slope slab, thick enough to cast a shadow lip at the eave
        ctx.decor(roofKey, slopeLen, 0.34, d + overhang * 2, sgn * run / 2, h + rise / 2, 0, 0, 0, -sgn * slope);
        // fascia board at the eave
        ctx.decor('woodDark', 0.10, 0.30, d + overhang * 2, sgn * run, h - 0.06, 0, 0);
        // batten courses: breaks up the big flat plane with real geometry
        const courses = 5;
        for (let ci = 0; ci < courses; ci++) {
          const t = (ci + 0.5) / courses;
          const sx = sgn * (run * (1 - t));
          const sy = h + rise * t + 0.11;
          ctx.decor(roofKey, slopeLen / courses * 0.94, 0.055, d + overhang * 2 - 0.1, sx, sy, 0, 0, 0, -sgn * slope);
        }
      }
      // ridge cap
      ctx.decor('woodDark', 0.44, 0.20, d + overhang * 2 + 0.1, 0, h + rise + 0.06, 0, 0);
      // gable end walls climb to the ridge (two stepped blocks, not a floating slab)
      for (const sgn of [-1, 1]) {
        const zEnd = sgn * (hd - 0.16);
        ctx.decor(style, w, rise * 0.55, 0.22, 0, h + rise * 0.275, zEnd, 0, 0, 0);
        ctx.decor(style, w * 0.5, rise * 0.45, 0.22, 0, h + rise * 0.775, zEnd, 0, 0, 0);
        // barge board following the rake
        for (const sx of [-1, 1]) {
          ctx.decor('woodDark', slopeLen, 0.16, 0.10, sx * run / 2, h + rise / 2 + 0.10, sgn * (hd + overhang * 0.5), 0, 0, -sx * slope);
        }
      }
      // chimney
      if (rng.chance(0.55)) {
        const cxp = rng.range(-w * 0.28, w * 0.28);
        ctx.box('brick', 0.62, rise + 1.5, 0.62, cxp, h + rise * 0.5 + 0.4, rng.range(-hd * 0.4, hd * 0.4), 0);
      }
    } else {
      ctx.decor('concrete', w + 0.5, 0.22, d + 0.5, 0, h + 0.11, 0, 0);
    }
    // ceiling
    ctx.decor('woodDark', w - 0.3, 0.08, d - 0.3, 0, h - 0.1, 0, 0);
  }

  // door position front (+Z side)
  const doorW = kind === 'warehouse' || kind === 'garage' || kind === 'barn' ? 3.6 : 1.15;
  const doorC = 0;

  // windows: front 2, back 1, sides 1 each (skip for big open kinds)
  const isOpen = ['warehouse', 'garage', 'barn', 'ruin', 'guardpost', 'shack'].includes(kind);
  const winW = 1.15, sill = 0.95, top = 2.15;

  const frontOpen = [{ c: doorC, w: doorW, bottom: 0, top: Math.min(2.4, h - 0.2) }];
  const backOpen = [];
  const sideOpen = { l: [], r: [] };

  if (!isOpen) {
    if (w > 8) {
      frontOpen.push({ c: -w * 0.31, w: winW, bottom: sill, top, glass: true });
      frontOpen.push({ c: w * 0.31, w: winW, bottom: sill, top, glass: true });
      backOpen.push({ c: -d * 0.2, w: winW, bottom: sill, top, glass: true });
      backOpen.push({ c: d * 0.2, w: winW, bottom: sill, top, glass: true });
    } else {
      frontOpen.push({ c: -w * 0.28, w: winW * 0.9, bottom: sill, top, glass: true });
    }
    if (d > 10) {
      sideOpen.l.push({ c: 0, w: winW, bottom: sill, top, glass: true });
      sideOpen.r.push({ c: 0, w: winW, bottom: sill, top, glass: true });
    }
  } else {
    // big roll-up door + a walk door
    if (doorW > 2) {
      backOpen.push({ c: 0, w: 1.0, bottom: 0, top: 2.0 });
    }
  }

  // boarded windows for some styles (boarded = more loot/less light)
  const boarded = rng.chance(0.35) && !isOpen;
  if (boarded) {
    for (const list of [frontOpen, backOpen, sideOpen.l, sideOpen.r]) {
      for (const o of list) {
        if (o.bottom > 0) {
          const bx = o.c, by = (o.bottom + o.top) / 2;
          for (let i = 0; i < 3; i++) ctx.decor('woodDark', o.w + 0.2, 0.16, 0.05, bx, o.bottom + 0.3 + i * 0.42, o === frontOpen[1] || frontOpen.includes(o) ? hd - 0.1 : -hd + 0.1, 0, 0, rng.range(-0.06, 0.06));
        }
      }
    }
  }

  wallX(ctx, style, -hw, hw, hd, wallH, frontOpen);
  wallX(ctx, style, -hw, hw, -hd, wallH, backOpen);
  wallZ(ctx, style, -hd, hd, -hw, wallH, sideOpen.l);
  wallZ(ctx, style, -hd, hd, hw, wallH, sideOpen.r);

  // facade trim on every glazed opening
  const trimKey = kind === 'hospital' ? 'concrete' : 'woodDark';
  for (const o of frontOpen) if (o.bottom > 0) windowTrim(ctx, style, o.c - o.w / 2, o.c + o.w / 2, o.bottom, o.top, hd + 0.15, { trim: trimKey, hood: true });
  for (const o of backOpen) if (o.bottom > 0) windowTrim(ctx, style, o.c - o.w / 2, o.c + o.w / 2, o.bottom, o.top, -hd - 0.15, { trim: trimKey });
  for (const o of sideOpen.l) if (o.bottom > 0) windowTrimZ(ctx, style, o.c - o.w / 2, o.c + o.w / 2, o.bottom, o.top, -hw - 0.15, { trim: trimKey });
  for (const o of sideOpen.r) if (o.bottom > 0) windowTrimZ(ctx, style, o.c - o.w / 2, o.c + o.w / 2, o.bottom, o.top, hw + 0.15, { trim: trimKey });
  // door surround (front)
  ctx.decor(trimKey, doorW + 0.42, 0.14, 0.26, doorC, Math.min(2.4, h - 0.2) + 0.07, hd + 0.06);
  ctx.decor(trimKey, 0.13, Math.min(2.4, h - 0.2), 0.22, doorC - doorW / 2 - 0.09, Math.min(2.4, h - 0.2) / 2, hd + 0.05);
  ctx.decor(trimKey, 0.13, Math.min(2.4, h - 0.2), 0.22, doorC + doorW / 2 + 0.09, Math.min(2.4, h - 0.2) / 2, hd + 0.05);
  // doorstep
  ctx.box('concrete', doorW + 0.7, 0.16, 0.7, doorC, 0.08, hd + 0.35, 0, false);

  // ---------------------------------------------------------------------------
  // Street presence. A box with windows is a rendering; porches, awnings, signs
  // and steps are what make a player believe people lived here.
  // ---------------------------------------------------------------------------
  const porchRoll = rng.next();
  if (!isOpen && (kind === 'house' || kind === 'duplex' || kind === 'farmhouse' || kind === 'diner' || kind === 'shop' || kind === 'motel')) {
    if (porchRoll < 0.34) {
      // full covered porch across the front
      const pd = 2.15, py = 0.18;
      ctx.box('woodDark', w + 0.4, 0.14, pd, 0, py, hd + pd / 2, 0, false);
      for (const lx of [-hw + 0.55, -hw * 0.35, hw * 0.35, hw - 0.55]) {
        ctx.decor('wood', 0.13, 2.55, 0.13, lx, 1.36, hd + pd - 0.24, 0, 0, rng.range(-0.03, 0.03));
      }
      // porch roof
      ctx.decor('corrugated', w + 0.9, 0.12, pd + 0.4, 0, 2.72, hd + pd / 2, 0, 0.07, 0);
      // railing, partially collapsed
      ctx.decor('wood', w * 0.55, 0.08, 0.08, -hw * 0.25, 1.02, hd + pd - 0.24, 0, 0, rng.range(-0.05, 0));
      for (let i = 0; i < 6; i++) ctx.decor('wood', 0.07, 0.9, 0.07, -hw * 0.9 + i * 0.42, 0.55, hd + pd - 0.24, 0, 0, rng.range(-0.06, 0.06));
      // steps down
      ctx.box('woodDark', 1.5, 0.16, 0.42, doorC, 0.08, hd + pd + 0.2, 0, false);
      ctx.box('woodDark', 1.5, 0.16, 0.42, doorC, -0.06, hd + pd + 0.6, 0, false);
    } else if (porchRoll < 0.60) {
      // small window awning + a step or two
      const aw = Math.min(w * 0.6, 3.2);
      ctx.decor('corrugated', aw, 0.10, 1.15, 0, 2.62, hd + 0.5, 0, 0.18, 0);
      for (const sx of [-1, 1]) ctx.decor('metalDark', 0.07, 0.95, 0.07, sx * aw * 0.42, 2.15, hd + 0.92, 0, 0, sx * 0.22);
      ctx.box('concrete', doorW + 0.9, 0.18, 0.9, doorC, 0.09, hd + 0.45, 0, false);
      ctx.box('concrete', doorW + 0.6, 0.18, 0.5, doorC, 0.09, hd + 1.0, 0, false);
    } else if (porchRoll < 0.74) {
      // fire escape / stoop with railings
      const sy = 1.05;
      ctx.box('concrete', doorW + 1.5, 0.16, 1.3, 0, sy, hd + 0.65, 0, false);
      for (const sx of [-1, 1]) {
        ctx.decor('metalDark', 0.06, 0.95, 0.06, sx * (doorW / 2 + 0.6), sy + 0.55, hd + 1.2);
        ctx.decor('metalDark', doorW + 1.3, 0.06, 0.06, 0, sy + 1.0, hd + 1.2);
      }
      for (let i = 0; i < 4; i++) ctx.box('concrete', 0.6, 0.22, 0.42, -0.2, 0.11 + i * 0.22, hd + 1.35 + i * 0.4, 0, false);
    }
    // hanging shop sign / board over the door
    if ((kind === 'shop' || kind === 'diner' || kind === 'motel') && rng.chance(0.75)) {
      const sw = Math.min(w * 0.55, 4.2);
      ctx.decor('woodDark', sw, 0.62, 0.09, 0, Math.min(3.05, h - 0.55), hd + 0.72, 0);
      for (const sx of [-1, 1]) ctx.decor('metalDark', 0.045, 0.5, 0.045, sx * sw * 0.42, Math.min(3.05, h - 0.55) + 0.55, hd + 0.68);
    }
  }
  // height stepping: a plinth or terrace for taller buildings
  if (h > 6.5 && rng.chance(0.55)) {
    ctx.box('concrete', w + 0.5, 0.34, d + 0.5, 0, 0.17, 0, 0, false);
  }
  // exterior stairs to a side door on two-storey buildings
  if (h > 6.2 && rng.chance(0.3)) {
    const sgn = rng.chance(0.5) ? 1 : -1;
    const stY = 3.1;
    for (let i = 0; i < 11; i++) {
      ctx.box('concrete', 0.95, 0.2, 0.34, sgn * (hw + 0.5), 0.10 + i * 0.28, -hd * 0.5 + i * 0.36, 0, false);
    }
    ctx.box('concrete', 1.1, 0.14, 1.3, sgn * (hw + 0.5), stY, -hd * 0.5 + 3.6, 0, false);
    ctx.decor('metalDark', 0.05, 1.0, 4.0, sgn * (hw + 0.95), stY + 0.55, -hd * 0.5 + 2.0, 0, 0, sgn * 0.42);
  }
  // downpipe + gutter on one corner
  if (!isOpen && rng.chance(0.7)) {
    const px2 = (rng.chance(0.5) ? -1 : 1) * (hw - 0.18);
    const pz2 = (rng.chance(0.5) ? -1 : 1) * (hd - 0.18);
    const gh = h + (gable ? Math.min(2.6, h * 0.46) * 0.5 : 0.2);
    ctx.decor('metalDark', 0.11, gh, 0.11, px2, gh / 2, pz2 + 0.22);
    ctx.decor('metalDark', 0.11, gh, 0.11, px2 + 0.22, gh / 2, pz2);
    // gutter run along the eave
    ctx.decor('metalDark', w + 0.6, 0.10, 0.13, 0, h + 0.02, hd + 0.20);
  }

  // sign above the door for named buildings
  if (def.name) {
    const tex = makeSignTexture(def.name, { sub: '', w: 512, h: 110, bg: '#211c16' });
    const g = new THREE.PlaneGeometry(Math.min(w * 0.7, 7), 0.9);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.1 });
    bucketAdd(bucket, 'signPlane', g, M(0, Math.min(h - 0.5, 3.1), hd + 0.16, 0));
    // poor man's material switch below
    (ctx.signMeshes ||= []).push({ geo: g, mat, x: 0, y: Math.min(h - 0.5, 3.1), z: hd + 0.16 });
  }

  // ------------------ interiors by kind ------------------
  const furn = new RNG((def.x * 7919 + def.z * 104729) >>> 0);
  const ix = (fx) => { // keep inside walls
    return clamp(fx, -hw + 1.0, hw - 1.0);
  };
  const iz = (fz) => clamp(fz, -hd + 1.0, hd - 1.0);
  switch (kind) {
    case 'house':
    case 'duplex':
    case 'farmhouse':
    case 'motel': {
      // living room: sofa + tv + rug; kitchen table; bed
      propRug(ctx, ix(-hw * 0.35), iz(-hd * 0.1), 2.6, 1.8, 0);
      propSofa(ctx, ix(-hw * 0.35), iz(-hd * 0.2), 0);
      propTV(ctx, ix(-hw * 0.35), iz(hd * 0.55), Math.PI);
      propTable(ctx, ix(hw * 0.45), iz(hd * 0.4), 1.5, 0.9);
      propChair(ctx, ix(hw * 0.45 - 1.0), iz(hd * 0.4), Math.PI / 2);
      propChair(ctx, ix(hw * 0.45 + 1.0), iz(hd * 0.4), -Math.PI / 2);
      propCounter(ctx, ix(-hw * 0.62), iz(-hd * 0.75), 2.2, 0.65, 0);
      propSink(ctx, ix(-hw * 0.62 + 1.5), iz(-hd * 0.78), 0);
      propFridge(ctx, ix(-hw * 0.62 - 1.3), iz(-hd * 0.8), 0);
      propBed(ctx, ix(hw * 0.5), iz(-hd * 0.55), 0);
      propShelf(ctx, ix(0), iz(-hd + 0.5), 2.4, 0, 1.8);
      if (furn.chance(0.6)) propStairs(ctx, ix(hw - 0.9), iz(hd * 0.6), 0, h);
      if (furn.chance(0.5)) propChair(ctx, ix(-hw * 0.3), iz(hd * 0.1), furn.range(0, 3));
      break;
    }
    case 'apartment': {
      propBed(ctx, ix(-hw * 0.5), iz(-hd * 0.5), 0);
      propTable(ctx, ix(hw * 0.4), iz(hd * 0.2), 1.3, 0.8);
      propSofa(ctx, ix(0), iz(-hd * 0.7), 0);
      propTV(ctx, ix(0), iz(hd * 0.6), Math.PI);
      propFridge(ctx, ix(hw * 0.7), iz(-hd * 0.6), 0);
      propShelf(ctx, ix(-hw * 0.7), iz(-hd + 0.4), 1.6);
      propStairs(ctx, ix(hw - 1.0), iz(-hd * 0.1), 0, h);
      break;
    }
    case 'shop': {
      propCounter(ctx, ix(0), iz(-hd * 0.25), w * 0.6, 0.7, 0);
      propShelf(ctx, ix(-hw * 0.6), iz(-hd * 0.75), w * 0.5, 0, 1.8);
      propShelf(ctx, ix(hw * 0.55), iz(hd * 0.1), d * 0.5, Math.PI / 2, 1.8);
      propCrate(ctx, ix(-hw * 0.3), 0, iz(hd * 0.55), 0.9, 0.2);
      propCrate(ctx, ix(-hw * 0.3), 0.9, iz(hd * 0.55), 0.7, 0.5);
      break;
    }
    case 'warehouse': {
      for (let i = 0; i < 3; i++) propShelf(ctx, ix(-hw * 0.5 + i * 3.2), iz(0), 2.8, Math.PI / 2, 3.2, 'metalDark');
      propCrate(ctx, ix(hw * 0.5), 0, iz(-hd * 0.5), 1.0);
      propCrate(ctx, ix(hw * 0.45), 1.0, iz(-hd * 0.45), 0.8, 0.4);
      propCrate(ctx, ix(hw * 0.5), 0, iz(hd * 0.5), 1.1);
      propBarrel(ctx, ix(-hw * 0.7), iz(hd * 0.6));
      propBarrel(ctx, ix(-hw * 0.6), iz(hd * 0.7));
      break;
    }
    case 'garage': {
      propCounter(ctx, ix(hw * 0.6), iz(-hd * 0.6), 2.6, 0.8, Math.PI / 2);
      propBarrel(ctx, ix(-hw * 0.6), iz(-hd * 0.6));
      ctx.box('metalDark', 1.2, 0.9, 0.6, ix(-hw * 0.55), 0.45, iz(hd * 0.5), 0, true);
      ctx.anchor(ix(-hw * 0.55), 0.9, iz(hd * 0.5), 'toolbox', '工具箱');
      // car on lift
      ctx.decor('rustMetal', 2.0, 0.8, 4.0, ix(hw * 0.1), 0.5, iz(hd * 0.1), 0);
      ctx.box('metalDark', 2.2, 0.2, 4.2, ix(hw * 0.1), 0.12, iz(hd * 0.1), 0, true);
      break;
    }
    case 'diner': {
      propCounter(ctx, ix(0), iz(-hd * 0.3), w * 0.7, 0.8, 0);
      for (let i = 0; i < 3; i++) {
        propTable(ctx, ix(-hw * 0.55 + i * 1.8), iz(hd * 0.35), 0.9, 0.7, 0);
        propChair(ctx, ix(-hw * 0.55 + i * 1.8 - 0.55), iz(hd * 0.35), Math.PI / 2);
        propChair(ctx, ix(-hw * 0.55 + i * 1.8 + 0.55), iz(hd * 0.35), -Math.PI / 2);
      }
      propFridge(ctx, ix(hw * 0.6), iz(-hd * 0.7), 0);
      propShelf(ctx, ix(hw * 0.6), iz(-hd * 0.2), 1.6, Math.PI / 2);
      break;
    }
    case 'police': {
      propDesk(ctx, ix(-hw * 0.35), iz(hd * 0.45), 0);
      propChair(ctx, ix(-hw * 0.35), iz(hd * 0.2), Math.PI);
      propLocker(ctx, ix(hw * 0.7), iz(-hd * 0.2), Math.PI / 2);
      propLocker(ctx, ix(hw * 0.7), iz(-hd * 0.2 + 1.1), Math.PI / 2);
      ctx.box('metalDark', 1.6, 2.0, 0.7, ix(-hw * 0.7), 1.0, iz(-hd * 0.65), 0, true);
      ctx.anchor(ix(-hw * 0.7), 1.1, iz(-hd * 0.65), 'armory', '武器柜');
      // holding cell bars
      for (let i = 0; i < 7; i++) ctx.decor('rustMetal', 0.06, 2.4, 0.06, ix(hw * 0.15 + i * 0.32), 1.2, iz(hd * 0.75), 0, 0);
      ctx.box('rustMetal', 2.4, 0.12, 0.08, ix(hw * 0.15 + 0.96), 2.35, iz(hd * 0.75), 0, true);
      ctx.colliders.push({ cx: ix(hw * 0.15 + 0.96), cy: 1.2, cz: iz(hd * 0.75), hw: 1.2, hh: 1.2, hd: 0.06, ry: 0 });
      break;
    }
    case 'gasstation': {
      propShelf(ctx, ix(-hw * 0.5), iz(-hd * 0.3), w * 0.55, Math.PI / 2, 1.9);
      propFridge(ctx, ix(hw * 0.55), iz(-hd * 0.55), Math.PI / 2);
      propCounter(ctx, ix(0), iz(hd * 0.45), 2.6, 0.7, 0);
      propCrate(ctx, ix(-hw * 0.5), 0, iz(hd * 0.55), 0.8);
      break;
    }
    case 'barn': {
      ctx.decor('dirt', w - 0.5, 0.06, d - 0.5, 0, 0.1, 0, 0);
      for (let i = 0; i < 4; i++) {
        ctx.box('woodDark', 0.12, 1.4, 1.6, ix(-hw * 0.5 + i * 2.4), 0.7, iz(hd * 0.55), 0, true);
      }
      ctx.decor('dirt', 3.2, 1.6, 2.4, ix(hw * 0.5), 0.9, iz(-hd * 0.5), 0.2);
      propCrate(ctx, ix(-hw * 0.6), 0, iz(-hd * 0.4), 1.0);
      propCrate(ctx, ix(-hw * 0.5), 1.0, iz(-hd * 0.35), 0.8, 0.3);
      break;
    }
    case 'hospital': {
      // lobby + reception + corridor with rooms (simple open plan)
      propCounter(ctx, ix(-hw * 0.3), iz(hd * 0.55), 5.0, 0.9, 0);
      propGurney(ctx, ix(hw * 0.6), iz(hd * 0.3), Math.PI / 2);
      propGurney(ctx, ix(-hw * 0.65), iz(0), Math.PI / 2);
      for (let i = 0; i < 3; i++) {
        propBed(ctx, ix(-hw * 0.65), iz(-hd * 0.35 - i * 2.1), Math.PI / 2);
      }
      propLocker(ctx, ix(hw * 0.75), iz(-hd * 0.6), Math.PI / 2);
      ctx.box('concrete', 2.0, 2.2, 0.8, ix(hw * 0.55), 1.1, iz(-hd * 0.65), 0, true);
      ctx.anchor(ix(hw * 0.55), 1.2, iz(-hd * 0.65), 'pharmacy', '药柜');
      // blood trail
      ctx.anchor(ix(0), 0.05, iz(hd * 0.3), 'bloodtrail', null);
      break;
    }
    case 'clinic': {
      propGurney(ctx, ix(-hw * 0.3), iz(0), 0);
      propLocker(ctx, ix(hw * 0.7), iz(-hd * 0.4), Math.PI / 2);
      ctx.anchor(ix(hw * 0.3), 1.0, iz(-hd * 0.5), 'pharmacy', '药柜');
      propDesk(ctx, ix(-hw * 0.5), iz(hd * 0.4), 0);
      break;
    }
    case 'church': {
      for (let i = 0; i < 6; i++) propPew(ctx, ix(-hw * 0.35), iz(-hd * 0.5 + i * 2.1), 0, Math.min(w * 0.55, 3.4));
      for (let i = 0; i < 6; i++) propPew(ctx, ix(hw * 0.35), iz(-hd * 0.5 + i * 2.1), 0, Math.min(w * 0.55, 3.4));
      ctx.box('woodDark', 2.6, 1.0, 1.0, 0, 0.5, iz(-hd + 2.0), 0, true);
      // cross
      ctx.decor('woodDark', 0.16, 2.2, 0.1, 0, 2.4, iz(-hd + 0.4), 0);
      ctx.decor('woodDark', 1.0, 0.16, 0.1, 0, 2.9, iz(-hd + 0.4), 0);
      // candle glow anchor
      ctx.anchor(0, 1.1, iz(-hd + 2.0), 'candles', '祭坛');
      break;
    }
    case 'school': {
      for (let c = 0; c < 3; c++) {
        ctx.box('plaster', 0.15, h, d * 0.8, ix(-hw + 3 + c * (w - 6) / 2), h / 2, iz(-hd * 0.1), 0, true);
        for (let i = 0; i < 4; i++) {
          propDesk(ctx, ix(-hw + 1.5 + c * (w - 6) / 2 + (i % 2) * 1.3), iz(-hd * 0.25 + Math.floor(i / 2) * 1.4), furn.range(-0.1, 0.1));
        }
        // blackboard
        ctx.decor('woodDark', 0.08, 1.2, 2.6, ix(-hw + 3.2 + c * (w - 6) / 2), 1.8, iz(hd * 0.25), Math.PI / 2);
      }
      propLocker(ctx, ix(hw * 0.8), iz(hd * 0.6), Math.PI);
      break;
    }
    case 'guardpost': {
      propDesk(ctx, ix(-hw * 0.3), iz(0), 0);
      propBed(ctx, ix(hw * 0.55), iz(-hd * 0.55), Math.PI / 2);
      propLocker(ctx, ix(-hw * 0.7), iz(-hd * 0.6), 0);
      ctx.anchor(ix(0), 1.0, iz(-hd * 0.6), 'armory', '军械箱');
      break;
    }
    case 'shack':
    case 'shed': {
      propCrate(ctx, ix(-hw * 0.4), 0, iz(-hd * 0.3), 0.8);
      propShelf(ctx, ix(0), iz(-hd + 0.5), Math.min(w * 0.6, 2.4), 0, 1.6);
      if (furn.chance(0.5)) propBarrel(ctx, ix(hw * 0.5), iz(hd * 0.3));
      break;
    }
    case 'office': {
      propDesk(ctx, ix(-hw * 0.4), iz(hd * 0.4), 0);
      propDesk(ctx, ix(hw * 0.4), iz(hd * 0.4), 0);
      propShelf(ctx, ix(0), iz(-hd + 0.6), w * 0.7, 0, 1.8);
      propChair(ctx, ix(-hw * 0.4), iz(hd * 0.15), Math.PI);
      break;
    }
    case 'relaystation': {
      propDesk(ctx, ix(0), iz(0), 0);
      ctx.box('metalDark', 2.4, 1.6, 0.4, ix(0), 1.2, iz(-hd + 0.6), 0, true);
      ctx.anchor(ix(0), 1.2, iz(-hd + 0.6), 'radio', '无线电');
      break;
    }
    case 'pumphouse': {
      ctx.decor('metalDark', 1.4, 1.0, 1.4, ix(-hw * 0.3), 0.5, iz(0), 0);
      propBarrel(ctx, ix(hw * 0.5), iz(hd * 0.4));
      ctx.box('metalDark', 1.4, 1.1, 0.7, ix(hw * 0.4), 0.55, iz(-hd * 0.5), 0, true);
      ctx.anchor(ix(hw * 0.4), 1.0, iz(-hd * 0.5), 'toolbox', '工具箱');
      break;
    }
    case 'ruin': {
      propDebris(ctx, ix(0), iz(0), furn, 10);
      propCrate(ctx, ix(-hw * 0.3), 0, iz(-hd * 0.2), 0.8);
      propShelf(ctx, ix(hw * 0.4), iz(-hd + 0.6), Math.min(w * 0.6, 2.2), 0, 1.6);
      break;
    }
    default: {
      propTable(ctx, ix(0), iz(0), 1.4, 0.8);
      propChair(ctx, ix(-1), iz(0), Math.PI / 2);
      propShelf(ctx, ix(0), iz(-hd + 0.6), 2.0);
    }
  }

  scatterLoot(ctx, kind, w, d, furn);
  // furniture colliders are in local space; expose anchor world positions below

  if (ctx.signMeshes) ctx.signMeshes.length = 0; // handled by caller if needed
  return { bucket, colliders, anchors, def, ctx };
}

// convert a building's local anchor to world
export function anchorToWorld(def, a) {
  const c = Math.cos(def.rot), s = Math.sin(def.rot);
  return { x: def.x + a.x * c + a.z * s, y: a.y, z: def.z - a.x * s + a.z * c, kind: a.kind, label: a.label };
}

// ---------------------------------------------------------------------------
// Fixtures (standalone objects)
// ---------------------------------------------------------------------------
export function buildFixture(f, rng) {
  const bucket = makeMergeBucket();
  const colliders = [];
  const anchors = [];
  const extras = []; // {geo, material}
  const lights = [];
  const ctx = {
    ctxBase: f,
    box(key, w, h, d, x, y, z, ry = 0, col = true, _cy) {
      const g = uvBox(w, h, d, key);
      bucketAdd(bucket, key, g, M(x, y, z, ry));
      if (col) colliders.push({ cx: x, cy: y, cz: z, hw: w / 2, hh: h / 2, hd: d / 2, ry });
    },
    decor(key, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) {
      bucketAdd(bucket, key, uvBox(w, h, d, key) , M(x, y, z, ry, rx, rz));
    },
    cyl(key, rt, rb, h, x, y, z, seg = 10, ry = 0) {
      bucketAdd(bucket, key, uvCylinder(rt, rb, h, seg, key), M(x, y, z, ry));
    },
    light(color, intensity, dist, x, y, z) { lights.push({ color, intensity, dist, x, y, z }); },
    anchor(x, y, z, kind, label) { anchors.push({ x, y, z, kind, label }); },
  };
  const R = f.rot || 0;
  const cos = Math.cos(R), sin = Math.sin(R);
  const W = (lx, lz) => ({ x: f.x + lx * cos + lz * sin, z: f.z - lx * sin + lz * cos });

  switch (f.kind) {
    case 'basecamp': {
      // Palisade: logs packed shoulder to shoulder (0.23 m pitch, not 1 m) with
      // hand-cut points, two lashing rails and gate posts. Density is what
      // separates a survivor wall from a garden fence.
      const r = 26;
      const GATE = 0.135;                       // half-angle of the gate gap
      const circ = Math.PI * 2 * r;
      const pitch = 0.235;
      const nLogs = Math.round(circ / pitch);
      for (let i = 0; i < nLogs; i++) {
        const a = i / nLogs * Math.PI * 2;
        const wrapped = a > Math.PI ? a - Math.PI * 2 : a;
        if (Math.abs(wrapped) < GATE) continue;  // gate opening at +X
        const p = W(Math.cos(a) * r, Math.sin(a) * r);
        const rad = rng.range(0.105, 0.135);
        const h = rng.range(2.55, 3.45);
        const jitter = rng.range(-0.06, 0.06);
        const lean = rng.range(-0.035, 0.035);
        const wx = p.x + Math.cos(a) * jitter, wz = p.z + Math.sin(a) * jitter;
        // shaft
        bucketAdd(bucket, 'bark', uvCylinder(rad, rad * 1.12, h, 6, 'bark'),
          M(wx, h / 2 - 0.18, wz, a, lean, rng.range(-0.025, 0.025)));
        // hand-cut point
        bucketAdd(bucket, 'bark', uvCylinder(0.012, rad * 0.98, rad * 2.6, 6, 'bark'),
          M(wx + Math.sin(lean) * h * 0.5, h - 0.18 + rad * 1.25, wz, a, lean, 0));
        // occasional cross-brace stub lashed to the inside
        if (i % 11 === 0) {
          bucketAdd(bucket, 'woodDark', uvBox(0.13, 0.13, 1.5, 'woodDark'),
            M(wx - Math.cos(a) * 0.7, rng.range(1.1, 1.5), wz - Math.sin(a) * 0.7, a + Math.PI / 2, 0, rng.range(-0.1, 0.1)));
        }
      }
      // lashing rails: short chords hugging the outside of the stack
      const railSegs = 110;
      for (const [railY, railR, tw] of [[0.95, r + 0.15, 0.16], [2.15, r + 0.12, 0.14]]) {
        for (let i = 0; i < railSegs; i++) {
          const a1 = i / railSegs * Math.PI * 2, a2 = (i + 1) / railSegs * Math.PI * 2;
          const am = (a1 + a2) / 2;
          const wm = am > Math.PI ? am - Math.PI * 2 : am;
          if (Math.abs(wm) < GATE + 0.02) continue;
          const p1 = W(Math.cos(a1) * railR, Math.sin(a1) * railR);
          const p2 = W(Math.cos(a2) * railR, Math.sin(a2) * railR);
          const len = Math.hypot(p2.x - p1.x, p2.z - p1.z) + 0.05;
          const ang = Math.atan2(p2.x - p1.x, p2.z - p1.z);
          bucketAdd(bucket, 'wood', uvBox(tw, tw * 1.2, len, 'wood'),
            M((p1.x + p2.x) / 2, railY + rng.range(-0.06, 0.06), (p1.z + p2.z) / 2, ang, 0, rng.range(-0.02, 0.02)));
        }
      }
      // gate posts, crossbeam, and a hanging board
      for (const ga of [-GATE - 0.02, GATE + 0.02]) {
        const p = W(Math.cos(ga) * (r + 0.05), Math.sin(ga) * (r + 0.05));
        ctx.box('woodDark', 0.32, 3.85, 0.32, p.x, 1.8, p.z, -ga + Math.PI / 2);
      }
      const g1 = W(Math.cos(-GATE - 0.03) * (r + 0.1), Math.sin(-GATE - 0.03) * (r + 0.1));
      const g2 = W(Math.cos(GATE + 0.03) * (r + 0.1), Math.sin(GATE + 0.03) * (r + 0.1));
      const gateLen = Math.hypot(g2.x - g1.x, g2.z - g1.z);
      const gateAng = Math.atan2(g2.x - g1.x, g2.z - g1.z);
      bucketAdd(bucket, 'woodDark', uvBox(0.28, 0.40, gateLen + 0.7, 'woodDark'),
        M((g1.x + g2.x) / 2, 3.62, (g1.z + g2.z) / 2, gateAng));
      bucketAdd(bucket, 'wood', uvBox(1.15, 0.46, 0.08, 'wood'),
        M((g1.x + g2.x) / 2, 3.05, (g1.z + g2.z) / 2, gateAng, 0.05, 0));
      // central fire ring
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2;
        ctx.decor('concrete', 0.42, 0.26, 0.32, f.x + Math.cos(a) * 1.5, 0.13, f.z + Math.sin(a) * 1.5, a);
      }
      bucketAdd(bucket, 'charcoal', uvBox(1.0, 0.16, 1.0, 'asphalt'), M(f.x, 0.08, f.z, 0.4));
      for (let i = 0; i < 4; i++) {
        ctx.decor('bark', 0.1, 0.8, 0.1, f.x + rng.range(-0.6, 0.6), 0.5, f.z + rng.range(-0.6, 0.6), rng.next() * 3, -1.2, rng.range(-0.2, 0.2));
      }
      ctx.light(0xffa050, 2.2, 18, f.x, 1.6, f.z);
      anchors.push({ x: f.x, y: 0.3, z: f.z, kind: 'campfire', label: '营火' });
      // workbench
      const wp = W(-8, 6);
      ctx.box('woodDark', 2.6, 0.1, 1.0, wp.x, 0.95, wp.z, 0.2);
      for (const o of [[-1.1, -0.35], [1.1, -0.35], [-1.1, 0.35], [1.1, 0.35]]) ctx.box('woodDark', 0.1, 0.95, 0.1, wp.x + o[0], 0.48, wp.z + o[1], 0.2);
      anchors.push({ x: wp.x, y: 1.0, z: wp.z, kind: 'workbench', label: '工作台' });
      // bedroll + storage
      const bp = W(7, 7);
      ctx.decor('cloth', 2.0, 0.18, 1.0, bp.x, 0.1, bp.z, 0.3);
      anchors.push({ x: bp.x, y: 0.2, z: bp.z, kind: 'bedroll', label: '床铺' });
      const sp = W(4, -6);
      ctx.box('wood', 1.2, 1.0, 0.8, sp.x, 0.5, sp.z, -0.2);
      anchors.push({ x: sp.x, y: 1.0, z: sp.z, kind: 'storage', label: '储物箱' });
      // watch post: two uprights, a crossbeam, and a canvas shade that sits ON
      // the posts. (The canopy used to be placed at W(0,-20) while the posts
      // stood at W(0,-10) -- a sheet of cloth hanging in mid-air.)
      const tp = W(0, -10);
      for (const ox of [-1.5, 1.5]) {
        const p = W(ox, -10);
        ctx.box('woodDark', 0.28, 4.3, 0.28, p.x, 2.15, p.z);
        // angled leg braces back toward the ground
        bucketAdd(bucket, 'wood', uvBox(0.10, 0.10, 2.3, 'wood'), M(p.x + ox * 0.30, 1.1, p.z + 0.75, 0.25, 0.62, 0));
      }
      ctx.box('woodDark', 3.6, 0.22, 0.24, tp.x, 4.24, tp.z);
      // taught canvas roof, slightly pitched
      for (let i = 0; i < 5; i++) {
        const t = (i / 4 - 0.5);
        ctx.box('cloth', 4.2, 0.06, 0.62, tp.x, 4.42 + Math.cos(t * 2.2) * 0.10, tp.z + t * 2.8, 0.2);
      }
      // two tie-downs to the beams
      for (const ox of [-1.9, 1.9]) ctx.box('cloth', 0.05, 0.55, 0.05, tp.x + ox, 4.02, tp.z + 1.3, 0.2);
      break;
    }
    case 'barricade': {
      // Improvised checkpoint: a row of sandbags, two crossed timber chevaux
      // de frise, a coil of razor wire and a leaning warning board. (This was
      // a single solid 3.0 x 1.0 x 0.6 concrete slab, which read as a grey
      // monolith growing straight out of the dirt.)
      const nb = 9;
      for (let i = 0; i < nb; i++) {
        const t = (i / (nb - 1) - 0.5) * 2.9;
        const p = W(t, 0);
        const row = i % 2;
        ctx.decor('sandbag', 0.56, 0.26, 0.38, p.x, 0.14 + row * 0.24, p.z, R + rng.range(-0.1, 0.1));
      }
      // second course, inset
      for (let i = 0; i < nb - 1; i++) {
        const t = (i / (nb - 2) - 0.5) * 2.5;
        const p = W(t, 0.03);
        ctx.decor('sandbag', 0.54, 0.24, 0.36, p.x, 0.60, p.z, R + rng.range(-0.12, 0.12));
      }
      // crossed timber hurdles
      for (const off of [-0.95, 0.95]) {
        for (const sgn of [-1, 1]) {
          const p = W(off, 0.55);
          bucketAdd(bucket, 'wood', uvBox(0.09, 1.75, 0.09, 'wood'),
            M(p.x, 0.80, p.z, R + Math.PI / 4 * sgn + 0.35, 0.62 * sgn, 0));
        }
        const q = W(off, 0.55);
        bucketAdd(bucket, 'rustMetal', uvCylinder(0.03, 0.03, 1.6, 6, 'rustMetal'),
          M(q.x, 0.95, q.z, R + 1.2, Math.PI / 2, 0));
      }
      // razor wire coil lying along the base
      for (let i = 0; i < 5; i++) {
        const p = W(-1.1 + i * 0.55, -0.62);
        bucketAdd(bucket, 'rustMetal', new THREE.TorusGeometry(0.34, 0.018, 4, 9),
          M(p.x, 0.30, p.z, R + rng.range(-0.5, 0.5), Math.PI / 2, rng.range(-0.4, 0.4)));
      }
      // warning board on a stake
      {
        const p = W(1.45, 0.1);
        bucketAdd(bucket, 'woodDark', uvBox(0.07, 1.15, 0.07, 'woodDark'), M(p.x, 0.58, p.z, R));
        bucketAdd(bucket, 'wood', uvBox(0.62, 0.44, 0.05, 'wood'), M(p.x, 1.20, p.z, R + 0.18, 0, 0.07));
      }
      colliders.push({ cx: f.x, cy: 0.45, cz: f.z, hw: 1.55, hh: 0.45, hd: 0.5, ry: R });
      break;
    }
    case 'busstop': {
      ctx.box('metalDark', 2.6, 0.1, 1.2, f.x, 2.4, f.z, R);
      for (const o of [-1.1, 1.1]) ctx.box('metalDark', 0.08, 2.35, 0.08, f.x + o, 1.2, f.z + 0.5, R);
      ctx.box('woodDark', 2.4, 0.08, 0.4, f.x, 0.5, f.z - 0.4, R);
      break;
    }
    case 'waterpump': {
      ctx.cyl('rustMetal', 0.16, 0.2, 1.1, f.x, 0.55, f.z, 8);
      ctx.box('rustMetal', 0.5, 0.08, 0.08, f.x + 0.2, 0.9, f.z, R);
      ctx.decor('concrete', 0.6, 0.4, 0.6, f.x, 0.2, f.z, R);
      anchors.push({ x: f.x, y: 0.9, z: f.z, kind: 'waterpump', label: '水泵' });
      break;
    }
    case 'billboard': {
      const text = f.text || 'SEVEN HIGHWAY';
      const tex = makeSignTexture(text, { bg: '#26221b', fg: '#cfc3a4', w: 640, h: 256, sub: 'SEVEN HIGHWAY · 7' });
      const g = new THREE.PlaneGeometry(9, 3.6);
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, metalness: 0.05, side: THREE.DoubleSide });
      bucketAdd(bucket, 'signPlane', g, M(f.x, 5.6, f.z, R));
      ctx.box('metalDark', 0.24, 5.2, 0.24, f.x - 3.4, 2.6, f.z, R);
      ctx.box('metalDark', 0.24, 5.2, 0.24, f.x + 3.4, 2.6, f.z, R);
      break;
    }
    case 'ambulance': {
      ctx.box('metalDark', 2.2, 1.4, 4.6, f.x, 0.9, f.z, R);
      ctx.box('woodDark', 2.0, 1.0, 1.8, f.x, 1.6, f.z - 1.2, R);
      ctx.box('concrete', 2.0, 0.7, 1.6, f.x, 1.5, f.z + 1.1, R);
      ctx.decor('cloth', 1.6, 0.1, 3.0, f.x, 1.85, f.z + 0.4, R);
      anchorW(anchors, W, 0, 0, 'ambulance', '救护车');
      ctx.light(0x88a0ff, 0.35, 6, f.x, 2.0, f.z);
      break;
    }
    case 'tent': {
      const s = f.scale || 1;
      const tex = makeSignTexture('', { w: 4, h: 4, bg: '#4a4a3a', fg: '#4a4a3a' });
      const g = new THREE.ConeGeometry(1.8 * s, 1.9 * s, 4, 1, true);
      bucketAdd(bucket, 'tentCanvas', g, M(f.x, 0.95 * s, f.z, R + Math.PI / 4));
      ctx.decor('cloth', 1.6 * s, 0.1, 1.6 * s, f.x, 0.05, f.z, R);
      colliders.push({ cx: f.x, cy: 0.9, cz: f.z, hw: 1.4 * s, hh: 0.9, hd: 1.4 * s, ry: R });
      anchorW(anchors, W, 0, 0, 'tent', '帐篷');
      break;
    }
    case 'shackHut': {
      // Scrap shack: pallet walls, tarpaper roof, a real door and a stove pipe.
      // Every part is placed through W(), which rotates the local offset by R.
      // (The walls used to be placed at f.x +/- w in world space, so at any
      // non-zero rotation all four collapsed through the centre into one solid
      // grey block.)
      const w = f.w || 3.4, d = f.d || 2.9, h = f.h || 2.5;
      const at = W;
      // wall studs, so the walls read as planks rather than a single slab
      const studs = Math.max(4, Math.round(w / 0.62));
      for (const sz of [-1, 1]) {
        const n = Math.max(3, studs);
        for (let i = 0; i < n; i++) {
          const lx = -w / 2 + (i + 0.5) * w / n;
          const p = at(lx, sz * d / 2);
          const hh = h * rng.range(0.94, 1.03);
          bucketAdd(bucket, 'woodDark', uvBox(w / n * 0.94, hh, 0.075, 'woodDark'),
            M(p.x, hh / 2, p.z, R, rng.range(-0.012, 0.012), rng.range(-0.02, 0.02)));
        }
      }
      for (const sx of [-1, 1]) {
        const n = Math.max(3, Math.round(d / 0.62));
        for (let i = 0; i < n; i++) {
          const lz = -d / 2 + (i + 0.5) * d / n;
          const p = at(sx * w / 2, lz);
          const hh = h * rng.range(0.94, 1.03);
          bucketAdd(bucket, 'woodDark', uvBox(0.075, hh, d / n * 0.94, 'woodDark'),
            M(p.x, hh / 2, p.z, R, rng.range(-0.012, 0.012), rng.range(-0.02, 0.02)));
        }
      }
      // corner posts, a cut above the plank tops
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const p = at(sx * w / 2, sz * d / 2);
        ctx.box('woodDark', 0.16, h + 0.18, 0.16, p.x, (h + 0.18) / 2, p.z, R);
      }
      // tarpaper roof, slightly oversized, gently sagging, plus fascia boards
      bucketAdd(bucket, 'charcoal', uvBox(w + 0.8, 0.10, d + 0.8, 'asphalt'),
        M(f.x, h + 0.10, f.z, R, 0.045, rng.range(-0.03, 0.03)));
      for (const sz of [-1, 1]) {
        const p = at(0, sz * (d / 2 + 0.32));
        bucketAdd(bucket, 'wood', uvBox(w + 0.8, 0.16, 0.08, 'wood'), M(p.x, h + 0.02, p.z, R));
      }
      // door frame + door on the +z face
      {
        const p = at(0.55, d / 2 + 0.06);
        bucketAdd(bucket, 'wood', uvBox(1.02, 1.98, 0.07, 'wood'), M(p.x, 0.99, p.z, R));
        bucketAdd(bucket, 'woodDark', uvBox(0.86, 1.86, 0.05, 'woodDark'), M(p.x, 0.93, p.z + 0.02, R));
      }
      // corrugated patch and a broken window
      {
        const p1 = at(-w * 0.30, d / 2 + 0.03);
        bucketAdd(bucket, 'corrugated', uvBox(1.15, 1.0, 0.05, 'corrugated'), M(p1.x, 1.45, p1.z, R));
        const p2 = at(w * 0.28, d / 2 + 0.03);
        bucketAdd(bucket, 'glassBroken', uvBox(0.52, 0.5, 0.05, 'glassBroken'), M(p2.x, 1.42, p2.z, R));
      }
      // stove pipe through the roof
      {
        const p = at(w * 0.3, -d * 0.2);
        bucketAdd(bucket, 'metalDark', uvCylinder(0.07, 0.085, 1.35, 8, 'concrete'), M(p.x, h + 0.75, p.z, 0));
        bucketAdd(bucket, 'metalDark', uvCylinder(0.16, 0.10, 0.18, 8, 'concrete'), M(p.x, h + 1.40, p.z, 0));
      }
      colliders.push({ cx: f.x, cy: h / 2, cz: f.z, hw: w / 2, hh: h / 2, hd: d / 2, ry: R });
      anchors.push({ x: f.x, y: 1.0, z: f.z + d / 2, kind: 'shelter', label: '棚屋' });
      break;
    }
    case 'vegPatch': {
      // Turned soil with cabbage rows, a low fence and two water butts.
      const w = f.w || 5.5, d = f.d || 4.2;
      bucketAdd(bucket, 'dirt', uvBox(w, 0.16, d, 'dirt'), M(f.x, 0.03, f.z, R));
      const rows = Math.max(3, Math.round(d / 0.75));
      for (let r = 0; r < rows; r++) {
        const rz = -d / 2 + (r + 0.5) * d / rows;
        ctx.decor('dirt', w * 0.92, 0.10, 0.22, f.x, 0.11, f.z + rz, R);
        const n = Math.max(3, Math.round(w / 0.7));
        for (let i = 0; i < n; i++) {
          const rx = -w / 2 + (i + 0.5) * w / n;
          const px = f.x + rx * Math.cos(R) + rz * Math.sin(R);
          const pz = f.z - rx * Math.sin(R) + rz * Math.cos(R);
          // leafy head
          const lg = new THREE.SphereGeometry(rng.range(0.13, 0.20), 7, 5);
          bucketAdd(bucket, 'leaf1', lg, M(px, 0.18, pz, rng.next() * 6.28, 0, 0, 1, 0.7, 1));
        }
      }
      // low kerb fence on two sides
      for (const side of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const t = (i / 6 - 0.5);
          const fx = f.x + t * w * Math.cos(R) + side * (d / 2) * Math.sin(R);
          const fz = f.z - t * w * Math.sin(R) + side * (d / 2) * Math.cos(R);
          bucketAdd(bucket, 'woodDark', uvBox(0.06, 0.7, 0.06, 'wood'),
            M(fx, 0.33, fz, R, rng.range(-0.08, 0.08), rng.range(-0.08, 0.08)));
        }
      }
      // water butts
      for (const sx of [-1, 1]) {
        const bx = f.x + sx * (w / 2 + 0.8) * Math.cos(R);
        const bz = f.z - sx * (w / 2 + 0.8) * Math.sin(R);
        bucketAdd(bucket, 'rustMetal', uvCylinder(0.32, 0.34, 0.95, 10, 'concrete'), M(bx, 0.475, bz, 0));
      }
      anchors.push({ x: f.x, y: 0.2, z: f.z, kind: 'garden', label: '菜地' });
      break;
    }
    case 'animalPen': {
      // Chicken pen: wattle hurdles, a coop on legs, a feed trough.
      const w = f.w || 4.6, d = f.d || 3.4;
      // hurdle walls: woven withies
      const per = 2 * (w + d);
      const posts = Math.round(per / 0.55);
      for (let i = 0; i < posts; i++) {
        let t = i / posts * per;
        let lx, lz, ry;
        if (t < w) { lx = -w / 2 + t; lz = -d / 2; ry = 0; }
        else if (t < w + d) { lx = w / 2; lz = -d / 2 + (t - w); ry = Math.PI / 2; }
        else if (t < 2 * w + d) { lx = w / 2 - (t - w - d); lz = d / 2; ry = 0; }
        else { lx = -w / 2; lz = d / 2 - (t - 2 * w - d); ry = Math.PI / 2; }
        const px = f.x + lx * Math.cos(R) + lz * Math.sin(R);
        const pz = f.z - lx * Math.sin(R) + lz * Math.cos(R);
        const hh = rng.range(1.0, 1.25);
        bucketAdd(bucket, 'wood', uvBox(0.055, hh, 0.055, 'wood'), M(px, hh / 2, pz, R + ry, rng.range(-0.06, 0.06), rng.range(-0.06, 0.06)));
        // horizontal withies every 25 cm
        if (i % 2 === 0) {
          const seg = per / posts;
          for (let k = 1; k <= 3; k++) {
            bucketAdd(bucket, 'wood', uvBox(seg + 0.05, 0.03, 0.03, 'wood'),
              M(px, k * 0.28, pz, R + ry + Math.PI / 2, 0, rng.range(-0.04, 0.04)));
          }
        }
      }
      // coop on stilts
      const cxp = f.x + w * 0.22 * Math.cos(R), czp = f.z - w * 0.22 * Math.sin(R);
      for (const o of [[-0.7, -0.55], [0.7, -0.55], [-0.7, 0.55], [0.7, 0.55]]) {
        ctx.box('woodDark', 0.09, 0.85, 0.09, cxp + o[0], 0.42, czp + o[1], R);
      }
      ctx.box('wood', 1.7, 0.9, 1.3, cxp, 1.3, czp, R);
      bucketAdd(bucket, 'corrugated', uvBox(2.0, 0.1, 1.6, 'corrugated'), M(cxp, 1.78, czp, R, 0.06, 0));
      ctx.decor('woodDark', 0.5, 0.55, 0.06, cxp, 1.15, czp + 0.66 * Math.cos(R), R);
      // feed trough
      ctx.box('woodDark', 1.1, 0.22, 0.3, f.x - w * 0.25, 0.11, f.z + d * 0.3, R);
      colliders.push({ cx: cxp, cy: 1.3, cz: czp, hw: 0.9, hh: 0.5, hd: 0.7, ry: R });
      anchors.push({ x: f.x, y: 0.4, z: f.z, kind: 'pen', label: '鸡圈' });
      break;
    }
    case 'watchPlatform': {
      // Raised lookout: 4 posts, braced legs, plank deck, sandbag parapet.
      const h = f.h || 4.4, w = 2.6;
      for (const o of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const px = f.x + o[0] * w / 2 * Math.cos(R) + o[1] * w / 2 * Math.sin(R);
        const pz = f.z - o[0] * w / 2 * Math.sin(R) + o[1] * w / 2 * Math.cos(R);
        bucketAdd(bucket, 'bark', uvCylinder(0.10, 0.13, h + 0.6, 7, 'bark'), M(px, (h + 0.6) / 2, pz, 0, rng.range(-0.03, 0.03), rng.range(-0.03, 0.03)));
        // diagonal brace, pulled toward the tower centre (not toward the world
        // origin -- multiplying the absolute px/pz threw it metres away)
        const bx = f.x + (px - f.x) * 0.55, bz = f.z + (pz - f.z) * 0.55;
        bucketAdd(bucket, 'wood', uvBox(0.07, 0.07, h * 1.02, 'wood'),
          M(bx, h * 0.38, bz, R + Math.atan2(o[0], o[1]) + 0.6, 0.40, 0));
      }
      // deck
      ctx.box('wood', w + 0.8, 0.14, w + 0.8, f.x, h, f.z, R);
      // parapet of sandbags and planks
      for (const side of [0, 1, 2, 3]) {
        const a = R + side * Math.PI / 2;
        for (let i = 0; i < 5; i++) {
          const t = (i / 4 - 0.5) * (w + 0.5);
          const px = f.x + Math.cos(a) * (w / 2 + 0.3) + Math.sin(a) * t;
          const pz = f.z - Math.sin(a) * (w / 2 + 0.3) + Math.cos(a) * t;
          ctx.decor('sandbag', 0.55, 0.26, 0.38, px, h + 0.2, pz, a + rng.range(-0.12, 0.12));
          if (i % 2 === 0) ctx.decor('sandbag', 0.52, 0.24, 0.36, px, h + 0.45, pz, a + rng.range(-0.12, 0.12));
        }
      }
      // ladder on one face
      const lx = f.x + Math.cos(R) * (w / 2 + 0.55), lz = f.z - Math.sin(R) * (w / 2 + 0.55);
      for (const o of [-0.24, 0.24]) {
        bucketAdd(bucket, 'wood', uvBox(0.07, h + 0.9, 0.07, 'wood'),
          M(lx + Math.sin(R) * o, (h + 0.9) / 2, lz + Math.cos(R) * o, R));
      }
      for (let i = 1; i < 9; i++) {
        bucketAdd(bucket, 'wood', uvBox(0.07, 0.06, 0.5, 'wood'), M(lx, i * (h + 0.7) / 9, lz, R));
      }
      colliders.push({ cx: f.x, cy: h / 2, cz: f.z, hw: w / 2 + 0.2, hh: h / 2, hd: w / 2 + 0.2, ry: R });
      anchors.push({ x: f.x, y: h + 0.2, z: f.z, kind: 'lookout', label: '瞭望台' });
      break;
    }
    case 'policecar': {
      ctx.box('metalDark', 2.0, 0.8, 4.4, f.x, 0.8, f.z, R);
      ctx.box('concrete', 1.9, 0.6, 2.2, f.x, 1.5, f.z + 0.1, R);
      ctx.decor('cloth', 1.5, 0.05, 1.0, f.x, 1.78, f.z + 0.4, R);
      ctx.box('metalDark', 1.9, 0.3, 1.4, f.x, 1.25, f.z + 1.6, R);
      break;
    }
    case 'fuelpumps': {
      ctx.box('metalDark', 0.8, 0.5, 0.8, f.x - 6, 0.25, f.z - 2, R);
      ctx.box('metalDark', 0.8, 0.5, 0.8, f.x + 6, 0.25, f.z - 2, R);
      ctx.decor('concrete', 14, 0.24, 8, f.x, 4.2, f.z, R);
      for (const o of [-6.6, 6.6]) for (const oz of [-3.6, 3.6]) ctx.box('metalDark', 0.22, 4.2, 0.22, f.x + o, 2.1, f.z + oz, R);
      for (const o of [-2, 2]) {
        ctx.box('concrete', 0.7, 1.5, 0.5, f.x + o, 0.75, f.z + 1.5, R);
        ctx.box('metalDark', 0.5, 0.5, 0.3, f.x + o, 1.7, f.z + 1.5, R);
        anchorW(anchors, W, o, 1.5, 'fuelpump', '加油机');
      }
      break;
    }
    case 'streetlamp': {
      // Concrete utility pole with a sagging cobra-head arm. Bulb is dead —
      // the world lost power long ago — but the silhouette is what sells it.
      const lean = rng.range(-0.05, 0.05);
      ctx.cyl('concrete', 0.11, 0.16, 6.4, f.x, 3.2, f.z, 8, R);
      // arm sweeping out over the road
      const ax = f.x + Math.cos(R) * 1.15, az = f.z - Math.sin(R) * 1.15;
      bucketAdd(bucket, 'metalDark', uvBox(0.10, 0.10, 2.4, 'woodDark'),
        M(ax, 6.25, az, R + Math.PI / 2, 0, 0));
      bucketAdd(bucket, 'metalDark', uvBox(0.52, 0.22, 0.26, 'woodDark'),
        M(f.x + Math.cos(R) * 2.3, 6.16, f.z - Math.sin(R) * 2.3, R));
      // junction box + a few dangling cables
      ctx.decor('metalDark', 0.26, 0.5, 0.22, f.x + Math.cos(R) * 0.2, 4.2, f.z - Math.sin(R) * 0.2, R);
      for (let i = 0; i < 2; i++) {
        const cxp = f.x + Math.cos(R + 0.4 + i * 0.5) * 0.35;
        const czp = f.z - Math.sin(R + 0.4 + i * 0.5) * 0.35;
        bucketAdd(bucket, 'charcoal', uvBox(0.045, rng.range(0.7, 1.6), 0.045, 'woodDark'),
          M(cxp, 5.2 - i * 0.3, czp, R, 0.1 * (i ? 1 : -1), 0.06));
      }
      colliders.push({ cx: f.x, cy: 3.2, cz: f.z, hw: 0.18, hh: 3.2, hd: 0.18, ry: R });
      break;
    }
    case 'utilitypole': {
      // Wooden telegraph pole with crossarms and cut lines.
      const h = rng.range(7.6, 9.2);
      ctx.cyl('bark', 0.13, 0.19, h, f.x, h / 2, f.z, 7, R);
      for (const cy2 of [h - 0.55, h - 1.35]) {
        ctx.decor('woodDark', 1.9, 0.10, 0.10, f.x, cy2, f.z, R + Math.PI / 2);
        for (const o of [-0.75, 0, 0.75]) {
          ctx.decor('metalDark', 0.09, 0.22, 0.09, f.x + Math.cos(R + Math.PI / 2) * o, cy2 + 0.17, f.z - Math.sin(R + Math.PI / 2) * o, R);
        }
      }
      // a couple of wires hanging free / snapped
      for (let i = 0; i < 3; i++) {
        const a = R + Math.PI / 2 + rng.range(-0.5, 0.5);
        const len = rng.range(1.5, 4.5);
        bucketAdd(bucket, 'charcoal', uvBox(0.03, len, 0.03, 'woodDark'),
          M(f.x + Math.cos(a) * 0.6, h - 0.9 - len / 2, f.z - Math.sin(a) * 0.6, 0, rng.range(-0.25, 0.25), rng.range(-0.2, 0.2)));
      }
      colliders.push({ cx: f.x, cy: h / 2, cz: f.z, hw: 0.2, hh: h / 2, hd: 0.2, ry: R });
      break;
    }
    case 'debris': {
      // Odds and ends: splintered boards, bricks, a wheel rim, bottles.
      const n = rng.int(6, 14);
      for (let i = 0; i < n; i++) {
        const a = rng.next() * Math.PI * 2, rr = rng.range(0, 2.1);
        const bx = f.x + Math.cos(a) * rr, bz = f.z + Math.sin(a) * rr;
        const pickR = rng.next();
        if (pickR < 0.42) {
          ctx.decor('woodDark', rng.range(0.5, 1.7), rng.range(0.05, 0.12), rng.range(0.1, 0.24),
            bx, rng.range(0.03, 0.09), bz, rng.next() * 6.28, 0, rng.range(-0.12, 0.12));
        } else if (pickR < 0.75) {
          ctx.decor('brick', rng.range(0.18, 0.26), 0.075, 0.115, bx, 0.045, bz, rng.next() * 6.28, 0, rng.range(-0.2, 0.2));
        } else if (pickR < 0.88) {
          const g = new THREE.CylinderGeometry(0.30, 0.30, 0.16, 10);
          bucketAdd(bucket, 'rustMetal', g, M(bx, 0.09, bz, 0, Math.PI / 2, rng.next() * 3));
        } else {
          ctx.decor('glass', 0.07, 0.24, 0.07, bx, 0.11, bz, 0, 0, Math.PI / 2 + rng.range(-0.4, 0.4));
        }
      }
      break;
    }
    case 'trashpiles': {
      // Heaped rubbish: torn bags, cans, a mattress, planks.
      ctx.decor('cloth', rng.range(1.1, 1.9), 0.20, rng.range(1.0, 1.6), f.x, 0.12, f.z, R, 0, 0.04);
      ctx.decor('dirt', rng.range(1.4, 2.2), 0.14, rng.range(1.2, 1.8), f.x + rng.range(-0.5, 0.5), 0.06, f.z + rng.range(-0.5, 0.5), R + 0.4);
      for (let i = 0; i < 9; i++) {
        const a = rng.next() * Math.PI * 2, rr = rng.range(0.2, 1.5);
        const bx = f.x + Math.cos(a) * rr, bz = f.z + Math.sin(a) * rr;
        if (i % 3 === 0) {
          ctx.decor('cloth', rng.range(0.3, 0.6), rng.range(0.22, 0.4), rng.range(0.3, 0.55), bx, 0.15, bz, rng.next() * 6.28);
        } else if (i % 3 === 1) {
          ctx.decor('rustMetal', 0.22, 0.13, 0.22, bx, 0.07, bz, rng.next() * 6.28, 0, rng.range(-0.1, 0.1));
        } else {
          ctx.decor('woodDark', rng.range(0.6, 1.4), 0.07, 0.18, bx, 0.04, bz, rng.next() * 6.28, 0, rng.range(-0.15, 0.15));
        }
      }
      colliders.push({ cx: f.x, cy: 0.2, cz: f.z, hw: 1.0, hh: 0.2, hd: 1.0, ry: R });
      break;
    }
    case 'dumpster': {
      ctx.box('metalDark', 2.0, 1.15, 1.25, f.x, 0.6, f.z, R);
      // angled lid, half open
      ctx.decor('metalDark', 2.05, 0.09, 1.28, f.x, 1.26, f.z, R, 0, 0.16);
      // rust along the base and a missing corner
      ctx.decor('rustMetal', 2.02, 0.26, 0.06, f.x, 0.2, f.z + 0.64 * Math.cos(R), R);
      for (let i = 0; i < 3; i++) {
        ctx.decor('tire', 0.16, 0.16, 0.16, f.x - 0.9 + i * 0.6, 0.08, f.z - 0.7, R, 0, 0);
      }
      colliders.push({ cx: f.x, cy: 0.6, cz: f.z, hw: 1.0, hh: 0.6, hd: 0.65, ry: R });
      break;
    }
    case 'carwreck': {
      ctx.box('rustMetal', 1.9, 0.7, 4.2, f.x, 0.55, f.z, R);
      ctx.decor('woodDark', 1.6, 0.5, 2.0, f.x, 1.1, f.z - 0.2, R);
      ctx.decor('charcoal', 1.9, 0.16, 1.6, f.x, 1.0, f.z + 0.9, R);
      for (const o of [[-0.9, -1.5], [0.9, -1.5], [-0.9, 1.5], [0.9, 1.5]]) {
        const g = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12);
        bucketAdd(bucket, 'tire', g, M(f.x + o[0] * Math.cos(R) - o[1] * Math.sin(R) * 0, 0.32, f.z + o[1], R, 0, Math.PI / 2));
      }
      colliders.push({ cx: f.x, cy: 0.7, cz: f.z, hw: 1.1, hh: 0.7, hd: 2.2, ry: R });
      break;
    }
    case 'burntcar': {
      ctx.box('charcoal', 1.9, 0.6, 4.0, f.x, 0.5, f.z, R);
      ctx.decor('charcoal', 1.5, 0.4, 1.8, f.x, 0.95, f.z, R);
      colliders.push({ cx: f.x, cy: 0.6, cz: f.z, hw: 1.0, hh: 0.6, hd: 2.0, ry: R });
      break;
    }
    case 'tanktrap': {
      for (const a of [0, Math.PI / 3, -Math.PI / 3]) {
        ctx.box('rustMetal', 0.1, 2.2, 0.1, f.x, 0.9, f.z, R + a, false);
      }
      break;
    }
    case 'sandbags': {
      for (let i = 0; i < 6; i++) {
        const x = f.x + (i % 3 - 1) * 0.62, z = f.z + Math.floor(i / 3) * 0.5;
        ctx.decor('sandbag', 0.6, 0.32, 0.44, x, 0.16 + Math.floor(i / 3) * 0.02, z, R + rng.range(-0.1, 0.1));
      }
      for (let i = 0; i < 3; i++) ctx.decor('sandbag', 0.6, 0.3, 0.42, f.x + (i - 1) * 0.6, 0.47, f.z, R + rng.range(-0.1, 0.1));
      colliders.push({ cx: f.x, cy: 0.35, cz: f.z, hw: 1.0, hh: 0.35, hd: 0.4, ry: R });
      break;
    }
    case 'apc': {
      ctx.box('metalDark', 2.8, 1.6, 6.2, f.x, 1.1, f.z, R);
      ctx.box('metalDark', 2.0, 0.8, 2.4, f.x, 2.1, f.z - 0.4, R);
      ctx.box('metalDark', 0.3, 0.3, 2.6, f.x, 2.6, f.z - 0.4, R, false);
      for (const o of [[-1.3, -2.0], [1.3, -2.0], [-1.3, 2.0], [1.3, 2.0]]) {
        const g = new THREE.CylinderGeometry(0.55, 0.55, 0.4, 14);
        bucketAdd(bucket, 'tire', g, M(f.x + o[0], 0.55, f.z + o[1], R, 0, Math.PI / 2));
      }
      colliders.push({ cx: f.x, cy: 1.2, cz: f.z, hw: 1.5, hh: 1.2, hd: 3.1, ry: R });
      break;
    }
    case 'watchtower': {
      const w = 2.4;
      for (const o of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) ctx.box('wood', 0.22, 6.2, 0.22, f.x + o[0] * w / 2, 3.1, f.z + o[1] * w / 2, R);
      ctx.box('wood', 3.4, 0.2, 3.4, f.x, 4.4, f.z, R);
      ctx.box('wood', 3.0, 0.2, 3.0, f.x, 6.2, f.z, R);
      for (const o of [[0, -1.5], [0, 1.5], [-1.5, 0], [1.5, 0]]) ctx.decor('woodDark', o[0] ? 0.12 : 3.0, 0.7, o[1] ? 3.0 : 0.12, f.x + o[0], 4.8, f.z + o[1], R);
      colliders.push({ cx: f.x, cy: 2.5, cz: f.z, hw: 1.3, hh: 2.5, hd: 1.3, ry: R });
      break;
    }
    case 'container': {
      const tones = ['containerBlue', 'containerRed', 'containerGrey', 'containerGreen'];
      const key = tones[f.tone || 0];
      ctx.box(key, 2.5, 2.6, 6.0, f.x, 1.35, f.z, R);
      break;
    }
    case 'forklift': {
      ctx.box('metalDark', 1.2, 0.7, 2.4, f.x, 0.55, f.z, R);
      ctx.box('metalDark', 1.0, 1.1, 0.9, f.x, 1.4, f.z - 0.4, R);
      ctx.box('metalDark', 0.1, 2.2, 0.1, f.x - 0.8, 1.1, f.z + 1.3, R, false);
      ctx.box('metalDark', 0.1, 2.2, 0.1, f.x + 0.8, 1.1, f.z + 1.3, R, false);
      colliders.push({ cx: f.x, cy: 0.7, cz: f.z, hw: 0.8, hh: 0.7, hd: 1.4, ry: R });
      break;
    }
    case 'truck': {
      // Flatbed lorry, half stripped for parts. The old version was a single
      // 2.4 x 2.8 x 7.0 metalDark box -- an untextured grey slab parked in the
      // middle of the camp. Build it out of chassis, cab, bed and wheels.
      const w = 2.3, H = {
        chassisY: 0.86,
      };
      const at = W;
      // chassis rails
      for (const sx of [-0.72, 0.72]) {
        const p = at(sx, 0.1);
        ctx.box('rustMetal', 0.16, 0.26, 6.4, p.x, H.chassisY, p.z, R);
      }
      // flatbed deck + side stakes
      {
        const p = at(0, 1.35);
        ctx.box('wood', w + 0.3, 0.14, 4.4, p.x, 1.16, p.z, R);
        for (const sx of [-1, 1]) {
          for (let i = 0; i < 6; i++) {
            const q = at(sx * (w / 2 + 0.1), -0.7 + i * 0.75);
            ctx.box('woodDark', 0.10, 0.72, 0.10, q.x, 1.60, q.z, R);
          }
          const r2 = at(sx * (w / 2 + 0.1), 1.35);
          ctx.box('wood', 0.09, 0.14, 4.2, r2.x, 1.94, r2.z, R);
        }
      }
      // cab: cowl, roof, cracked glass, doors
      {
        const p = at(0, -1.85);
        ctx.box('metalDark', w, 0.95, 2.05, p.x, 1.30, p.z, R);      // lower body
        const r3 = at(0, -1.95);
        ctx.box('metalDark', w - 0.12, 0.72, 1.75, r3.x, 2.12, r3.z, R); // greenhouse
        const rf = at(0, -2.05);
        ctx.box('metalDark', w - 0.05, 0.12, 1.6, rf.x, 2.53, rf.z, R);  // roof
        for (const sx of [-1, 1]) {
          const g1 = at(sx * (w / 2 - 0.03), -1.95);
          bucketAdd(bucket, 'glassBroken', uvBox(0.04, 0.6, 1.5, 'glassBroken'), M(g1.x, 2.10, g1.z, R));
          const d1 = at(sx * (w / 2 + 0.01), -1.6);
          bucketAdd(bucket, 'rustMetal', uvBox(0.03, 0.8, 0.9, 'rustMetal'), M(d1.x, 1.32, d1.z, R));
        }
        // windscreen, mostly gone
        const ws = at(0, -2.92);
        bucketAdd(bucket, 'glassBroken', uvBox(w - 0.2, 0.62, 0.04, 'glassBroken'), M(ws.x, 2.10, ws.z, R));
        // grille + headlights
        const gr = at(0, -2.98);
        bucketAdd(bucket, 'rustMetal', uvBox(w - 0.15, 0.55, 0.10, 'rustMetal'), M(gr.x, 1.20, gr.z, R));
        for (const sx of [-0.76, 0.76]) {
          const hl = at(sx, -3.02);
          bucketAdd(bucket, 'glassBroken', uvCylinder(0.16, 0.16, 0.09, 10, 'glassBroken'), M(hl.x, 1.38, hl.z, 0, Math.PI / 2, 0));
        }
        // bonnet hinge propped open -- stripped engine underneath
        const bn = at(0, -2.5);
        bucketAdd(bucket, 'metalDark', uvBox(w - 0.1, 0.09, 1.15, 'metalDark'), M(bn.x, 1.95, bn.z, R, -1.02, 0));
      }
      // wheels: two axles, front one missing a rim
      for (const o of [[-1.16, -2.1], [1.16, -2.1], [-1.16, 1.55], [1.16, 1.55]]) {
        const p = at(o[0], o[1]);
        bucketAdd(bucket, 'tire', new THREE.CylinderGeometry(0.52, 0.52, 0.38, 14), M(p.x, 0.55, p.z, R, 0, Math.PI / 2));
        bucketAdd(bucket, 'rustMetal', new THREE.CylinderGeometry(0.28, 0.28, 0.40, 10), M(p.x, 0.55, p.z, R, 0, Math.PI / 2));
      }
      // a spare leaning on the bed
      {
        const p = at(-w / 2 - 0.6, 2.3);
        bucketAdd(bucket, 'tire', new THREE.CylinderGeometry(0.54, 0.54, 0.34, 14), M(p.x, 0.56, p.z, R + 0.3, 0, Math.PI / 2 - 0.22));
      }
      // jack stands under the raised front end
      for (const sx of [-0.7, 0.7]) {
        const p = at(sx, -2.1);
        ctx.box('rustMetal', 0.14, 0.72, 0.14, p.x, 0.36, p.z, R);
      }
      colliders.push({ cx: f.x, cy: 1.4, cz: f.z, hw: 1.3, hh: 1.4, hd: 3.4, ry: R });
      anchors.push({ x: f.x, y: 1.3, z: f.z + 1.4, kind: 'truck', label: '卡车' });
      break;
    }
    case 'silo': {
      bucketAdd(bucket, 'corrugated', new THREE.CylinderGeometry(3.2, 3.2, 12, 18, 1, true), M(f.x, 6, f.z, 0));
      bucketAdd(bucket, 'corrugated', new THREE.ConeGeometry(3.3, 2.4, 18, 1, true), M(f.x, 13.2, f.z, 0));
      // dome inside
      colliders.push({ cx: f.x, cy: 6, cz: f.z, hw: 3.2, hh: 6, hd: 3.2, ry: 0 });
      break;
    }
    case 'windmill': {
      const g = new THREE.Group();
      // lattice tower
      for (const o of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) ctx.box('rustMetal', 0.12, 11, 0.12, f.x + o[0], 5.5, f.z + o[1], R);
      ctx.cyl('rustMetal', 1.4, 1.4, 0.3, 0, 11, 0);
      // blades as planes (rotated)
      for (let i = 0; i < 12; i++) {
        const a = i / 12 * Math.PI * 2;
        bucketAdd(bucket, 'rustMetal', uvBox(0.5, 2.4, 0.06, 'corrugated'), M(f.x + 1.6, 11, f.z, 0, 0, a));
      }
      anchors.push({ x: f.x, y: 0, z: f.z, kind: 'windmill', label: '风车' });
      break;
    }
    case 'tractor': {
      ctx.box('metalDark', 1.1, 1.0, 2.6, f.x, 0.75, f.z, R);
      ctx.box('woodDark', 0.9, 0.9, 1.0, f.x, 1.6, f.z, R);
      const g1 = new THREE.CylinderGeometry(0.75, 0.75, 0.4, 14);
      bucketAdd(bucket, 'tire', g1, M(f.x - 0.9, 0.75, f.z + 0.6, R, 0, Math.PI / 2));
      bucketAdd(bucket, 'tire', g1, M(f.x + 0.9, 0.75, f.z + 0.6, R, 0, Math.PI / 2));
      const g2 = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12);
      bucketAdd(bucket, 'tire', g2, M(f.x - 0.7, 0.42, f.z - 0.9, R, 0, Math.PI / 2));
      bucketAdd(bucket, 'tire', g2, M(f.x + 0.7, 0.42, f.z - 0.9, R, 0, Math.PI / 2));
      colliders.push({ cx: f.x, cy: 0.9, cz: f.z, hw: 1.1, hh: 0.9, hd: 1.5, ry: R });
      break;
    }
    case 'haybales': {
      // Was placing bales at f.x + (i%3)*1.35 in WORLD space, so the stack
      // walked sideways relative to its own rotation at the first non-zero
      // rot. Local offsets through W() keep the stack together.
      for (let i = 0; i < 5; i++) {
        const col = i % 3, row = Math.floor(i / 3);
        const p = W((col - 0.6) * 1.32, row * 0.16);
        const y = 0.38 + row * 0.78;
        // barrel-shaped bale: a squashed cylinder reads better than a cube
        const g = new THREE.CylinderGeometry(0.62, 0.62, 1.16, 10);
        bucketAdd(bucket, 'hay', g,
          M(p.x, y, p.z, R + rng.range(-0.06, 0.06), 0, Math.PI / 2 + rng.range(-0.04, 0.04)));
        // binding twine
        for (const off of [-0.34, 0.34]) {
          const q = W((col - 0.6) * 1.32 + off * Math.cos(R), row * 0.16 - off * Math.sin(R));
          bucketAdd(bucket, 'woodDark', new THREE.TorusGeometry(0.625, 0.018, 4, 12),
            M(q.x, y, q.z, R, 0, Math.PI / 2));
        }
      }
      // loose straw scattered around the stack
      for (let i = 0; i < 7; i++) {
        const p = W(rng.range(-1.6, 1.6), rng.range(-1.2, 1.6));
        bucketAdd(bucket, 'hay', new THREE.BoxGeometry(rng.range(0.2, 0.5), 0.02, rng.range(0.02, 0.06)),
          M(p.x, 0.02, p.z, rng.next() * 6.28));
      }
      colliders.push({ cx: f.x, cy: 0.75, cz: f.z, hw: 2.0, hh: 0.75, hd: 1.1, ry: R });
      break;
    }
    case 'fenceLine': {
      const len = f.len || 100;
      const n = Math.floor(len / 3);
      for (let i = 0; i < n; i++) {
        const t = (i / n - 0.5) * len;
        const p = W(t, 0);
        ctx.box('wood', 0.12, 1.2, 0.12, p.x, 0.6, p.z, R, false);
      }
      ctx.decor('woodDark', len, 0.09, 0.07, f.x, 0.9, f.z, R);
      ctx.decor('woodDark', len, 0.09, 0.07, f.x, 0.5, f.z, R);
      break;
    }
    case 'graveyard': {
      for (let i = 0; i < 14; i++) {
        const x = f.x + (i % 7 - 3) * 2.2, z = f.z + Math.floor(i / 7) * 3.4;
        ctx.box('concrete', 0.7, 0.9, 0.16, x, 0.45, z, R + rng.range(-0.1, 0.1));
        ctx.decor('dirt', 1.2, 0.2, 2.0, x, 0.08, z + 0.6, R);
      }
      break;
    }
    case 'playset': {
      ctx.box('wood', 1.6, 0.1, 1.6, f.x, 1.5, f.z, R);
      for (const o of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) ctx.box('wood', 0.12, 1.5, 0.12, f.x + o[0], 0.75, f.z + o[1], R);
      ctx.decor('metalDark', 0.08, 1.4, 0.08, f.x - 1.4, 0.7, f.z, R);
      ctx.decor('metalDark', 0.08, 1.4, 0.08, f.x + 1.4, 0.7, f.z, R);
      ctx.decor('metalDark', 3.0, 0.08, 0.08, f.x, 1.4, f.z, R);
      break;
    }
    case 'schoolbus': {
      ctx.box('metalDark', 2.6, 2.2, 9.0, f.x, 1.5, f.z, R);
      for (const o of [[-1.3, -3.0], [1.3, -3.0], [-1.3, 3.0], [1.3, 3.0]]) {
        const g = new THREE.CylinderGeometry(0.55, 0.55, 0.35, 14);
        bucketAdd(bucket, 'tire', g, M(f.x + o[0], 0.55, f.z + o[1], R, 0, Math.PI / 2));
      }
      colliders.push({ cx: f.x, cy: 1.4, cz: f.z, hw: 1.4, hh: 1.4, hd: 4.5, ry: R });
      break;
    }
    case 'bonfire': {
      const s = f.scale || 1;
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        ctx.decor('concrete', 0.35, 0.22, 0.28, f.x + Math.cos(a) * 1.2 * s, 0.11, f.z + Math.sin(a) * 1.2 * s, a);
      }
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2 + 0.2;
        bucketAdd(bucket, 'bark', uvCylinder(0.07, 0.11, 1.0, 5, 'bark'), M(f.x + Math.cos(a) * 0.5 * s, 0.35 * s, f.z + Math.sin(a) * 0.5 * s, a, 0.5, 0));
      }
      ctx.light(0xff9140, 2.6 * s, 20 * s, f.x, 1.2 * s, f.z);
      anchors.push({ x: f.x, y: 0.3, z: f.z, kind: 'campfire', label: '营火' });
      break;
    }
    case 'spikes': {
      const len = f.len || 20;
      for (let i = 0; i < len / 1.2; i++) {
        const t = (i / (len / 1.2) - 0.5) * len;
        const p = W(t, 0);
        bucketAdd(bucket, 'bark', uvCylinder(0.06, 0.09, 2.4, 5, 'bark'), M(p.x, 1.0, p.z, rng.range(0, 3), rng.range(-0.3, 0.3), rng.range(-0.3, 0.3)));
      }
      break;
    }
    case 'cage': {
      for (const o of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) ctx.box('rustMetal', 0.08, 2.2, 0.08, f.x + o[0], 1.1, f.z + o[1], R);
      for (let i = 0; i < 8; i++) ctx.decor('rustMetal', 0.04, 2.2, 0.04, f.x - 1.2 + i * 0.34, 1.1, f.z + 1.2, R);
      ctx.decor('rustMetal', 2.5, 0.06, 2.5, f.x, 2.2, f.z, R);
      anchors.push({ x: f.x, y: 0.2, z: f.z, kind: 'cage', label: '铁笼' });
      break;
    }
    case 'skullpoles': {
      for (let i = 0; i < 3; i++) {
        ctx.box('bark', 0.12, 2.2, 0.12, f.x + (i - 1) * 2.0, 1.1, f.z, R);
        const g = new THREE.SphereGeometry(0.16, 8, 6);
        bucketAdd(bucket, 'bone', g, M(f.x + (i - 1) * 2.0, 2.2, f.z, 0));
      }
      break;
    }
    case 'radiomast': {
      const H = 42;
      for (const o of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
        bucketAdd(bucket, 'rustMetal', uvBox(0.14, H, 0.14, 'corrugated'), M(f.x + o[0], H / 2, f.z + o[1], 0, 0.02, 0.02));
      }
      for (let y = 3; y < H; y += 3) {
        bucketAdd(bucket, 'rustMetal', uvBox(2.4, 0.08, 0.08, 'corrugated'), M(f.x, y, f.z - 1.1, 0));
        bucketAdd(bucket, 'rustMetal', uvBox(2.4, 0.08, 0.08, 'corrugated'), M(f.x, y, f.z + 1.1, 0));
        bucketAdd(bucket, 'rustMetal', uvBox(0.08, 0.08, 2.4, 'corrugated'), M(f.x - 1.1, y, f.z, 0));
      }
      const dish = new THREE.CylinderGeometry(1.8, 0.2, 0.4, 16, 1, true);
      bucketAdd(bucket, 'rustMetal', dish, M(f.x + 2.5, 30, f.z, 0.4, 0.9, 0));
      ctx.light(0xff2a20, 0.8, 10, f.x, H, f.z);
      colliders.push({ cx: f.x, cy: 20, cz: f.z, hw: 1.4, hh: 20, hd: 1.4, ry: 0 });
      break;
    }
    case 'watertower': {
      const s = f.scale || 1;
      for (const o of [[-2.4, -2.4], [2.4, -2.4], [-2.4, 2.4], [2.4, 2.4]]) {
        bucketAdd(bucket, 'rustMetal', uvCylinder(0.22, 0.3, 16, 7, 'corrugated'), M(f.x + o[0] * s, 8, f.z + o[1] * s, 0));
      }
      bucketAdd(bucket, 'rustMetal', new THREE.CylinderGeometry(3.6 * s, 3.6 * s, 5.0, 18, 1, false), M(f.x, 18.5, f.z, 0));
      bucketAdd(bucket, 'rustMetal', new THREE.ConeGeometry(3.7 * s, 2.4, 18), M(f.x, 22.2, f.z, 0));
      for (let i = 0; i < 3; i++) {
        bucketAdd(bucket, 'rustMetal', uvBox(6.8, 0.1, 0.1, 'corrugated'), M(f.x, 7 + i * 4, f.z - 2.4 * s, 0));
      }
      colliders.push({ cx: f.x, cy: 10, cz: f.z, hw: 2.6, hh: 10, hd: 2.6, ry: 0 });
      break;
    }
    case 'damwall': {
      ctx.box('concrete', 170, 16, 10, f.x, 2, f.z, R);
      ctx.box('concrete', 40, 12, 12, f.x + 80, 0, f.z + 4, R + 0.2);
      // broken edge rubble
      for (let i = 0; i < 18; i++) {
        const p = W(rng.range(-70, 70), rng.range(-6, 6));
        ctx.decor('concrete', rng.range(1.5, 4), rng.range(1, 3), rng.range(1, 3), p.x, rng.range(-3, 1), p.z, rng.range(0, 3), 0, rng.range(0, 1));
      }
      anchors.push({ x: f.x - 40, y: 10, z: f.z, kind: 'damGate', label: '闸门' });
      break;
    }
    case 'turbine': {
      bucketAdd(bucket, 'rustMetal', new THREE.CylinderGeometry(2.6, 2.6, 3.2, 16, 1, true), M(f.x, 1.6, f.z, 0));
      ctx.box('concrete', 5.2, 0.6, 5.2, f.x, 0.1, f.z, R);
      for (let i = 0; i < 4; i++) {
        ctx.decor('metalDark', 0.5, 2.0, 0.5, f.x + Math.cos(i / 4 * 6.28) * 1.6, 1.0, f.z + Math.sin(i / 4 * 6.28) * 1.6, i, 0, 0.3);
      }
      anchors.push({ x: f.x, y: 0.6, z: f.z, kind: 'turbine', label: '发电机' });
      break;
    }
    case 'pool': {
      ctx.box('concrete', 12, 0.4, 7, f.x, 0.2, f.z, R, true);
      // water plane
      ctx.decor('water', 11, 0.05, 6, f.x, 0.3, f.z, R);
      for (const o of [[-5.5, -3.2], [5.5, -3.2], [-5.5, 3.2], [5.5, 3.2]]) ctx.box('concrete', 0.5, 0.7, 0.5, f.x + o[0], 0.35, f.z + o[1], R);
      break;
    }
    case 'vending': {
      ctx.box('metalDark', 1.1, 1.8, 0.8, f.x, 0.9, f.z, R);
      ctx.decor('glass', 0.9, 1.2, 0.06, f.x - Math.sin(R) * 0.42, 1.1, f.z - Math.cos(R) * 0.42, R);
      colliders.push({ cx: f.x, cy: 0.9, cz: f.z, hw: 0.55, hh: 0.9, hd: 0.4, ry: R });
      anchors.push({ x: f.x, y: 1.0, z: f.z, kind: 'vending', label: '贩卖机' });
      break;
    }
    case 'mailboxes': {
      for (let i = 0; i < 6; i++) {
        const p = W((i - 2.5) * 1.6, 0);
        ctx.box('rustMetal', 0.3, 0.9, 0.3, p.x, 0.45, p.z, R);
        ctx.box('metalDark', 0.45, 0.25, 0.3, p.x, 1.0, p.z, R);
      }
      break;
    }
    case 'checkpointGate': {
      for (const o of [-4.2, 4.2]) ctx.box('concrete', 1.0, 4.0, 1.0, f.x + o, 2, f.z, R);
      ctx.decor('metalDark', 8.0, 0.4, 0.4, f.x, 3.8, f.z, R);
      ctx.box('metalDark', 6.0, 0.14, 0.1, f.x, 1.2, f.z, R, true);
      for (let i = 0; i < 4; i++) ctx.decor('metalDark', 0.1, 1.0, 0.1, f.x - 3 + i * 2, 0.6, f.z, R);
      break;
    }
    case 'downedPole': {
      bucketAdd(bucket, 'bark', uvCylinder(0.14, 0.2, 11, 7, 'bark'), M(f.x, 0.4, f.z, R, 0, Math.PI / 2 - 0.12));
      bucketAdd(bucket, 'bark', uvCylinder(0.12, 0.12, 3, 6, 'bark'), M(f.x + 4, 4, f.z + 1, R, 0, Math.PI / 2.4));
      break;
    }
    case 'planeWreck': {
      ctx.box('metalDark', 32, 0.8, 3.2, f.x, 0.6, f.z, R);
      ctx.decor('woodDark', 4.2, 0.7, 3.0, f.x - 10, 1.4, f.z, R);
      for (let i = 0; i < 3; i++) ctx.decor('charcoal', 3.4, 1.2, 2.6, f.x - 12 + i * 3, 1.2, f.z + rng.range(-1, 1), R + rng.range(-0.4, 0.4));
      colliders.push({ cx: f.x, cy: 0.6, cz: f.z, hw: 16, hh: 0.6, hd: 1.6, ry: R });
      break;
    }
    case 'conveyor': {
      bucketAdd(bucket, 'rustMetal', uvBox(2.0, 0.3, 22, 'corrugated'), M(f.x, 3.6, f.z, R, 0.2, 0));
      for (let i = 0; i < 5; i++) {
        const t = (i / 4 - 0.5) * 20;
        const p = W(Math.cos(R) * 0 + Math.sin(R) * t, -Math.sin(R) * 0 + Math.cos(R) * t);
        ctx.box('rustMetal', 0.3, 3.4, 0.3, f.x + Math.sin(R) * t, 1.7, f.z + Math.cos(R) * t, R);
      }
      break;
    }
    case 'quarrycart': {
      ctx.box('rustMetal', 2.0, 1.2, 1.4, f.x, 0.8, f.z, R);
      for (const o of [[-0.8, -1.4], [0.8, -1.4], [-0.8, 1.4], [0.8, 1.4]]) ctx.box('metalDark', 0.1, 0.5, 0.1, f.x + o[0], 0.25, f.z + o[1], R);
      colliders.push({ cx: f.x, cy: 0.8, cz: f.z, hw: 1.1, hh: 0.8, hd: 1.0, ry: R });
      break;
    }
    case 'crosses': {
      for (let i = 0; i < 9; i++) {
        const p = W((i % 3 - 1) * 2.4, Math.floor(i / 3) * 3.0);
        const g1 = uvBox(0.12, 1.6, 0.12, 'woodDark');
        bucketAdd(bucket, 'woodDark', g1, M(p.x, 0.8, p.z, R));
        const g2 = uvBox(0.9, 0.12, 0.12, 'woodDark');
        bucketAdd(bucket, 'woodDark', g2, M(p.x, 1.15, p.z, R));
      }
      break;
    }
    case 'candles': {
      anchors.push({ x: f.x, y: 1.0, z: f.z, kind: 'candles', label: '蜡烛' });
      ctx.light(0xffb060, 0.9, 8, f.x, 1.3, f.z);
      break;
    }
    case 'scrap': {
      // A heap of salvaged sheet metal, pipe ends and a torn tyre -- what a
      // survivor drags back to camp and dumps by the gate. (There used to be no
      // case for this at all, so every unknown kind fell through to the
      // 1x1x1 concrete placeholder in `default` below and rendered as a pale
      // grey cube sitting in the middle of the camp.)
      // Keep the heap low and shaggy. Wide flat plates stacked on a slope read
      // as a single grey slab from any distance, which is worse than nothing.
      const n = 11;
      for (let i = 0; i < n; i++) {
        const a = rng.next() * 6.283;
        const rr = Math.sqrt(rng.next()) * 0.85;
        const p = W(Math.cos(a) * rr, Math.sin(a) * rr);
        const key = i % 3 === 0 ? 'rustMetal' : (i % 3 === 1 ? 'metalDark' : 'woodDark');
        // short, narrow offcuts rather than sheets
        const w = rng.range(0.22, 0.62), hh = rng.range(0.03, 0.06), dd = rng.range(0.16, 0.42);
        bucketAdd(bucket, key, uvBox(w, hh, dd, key),
          M(p.x, 0.04 + i * 0.022, p.z, rng.next() * 6.283,
            rng.range(-0.45, 0.45), rng.range(-0.4, 0.4)));
      }
      // dented cans and a twisted length of rebar poking out of the pile
      for (let i = 0; i < 5; i++) {
        const p = W(rng.range(-0.7, 0.7), rng.range(-0.7, 0.7));
        bucketAdd(bucket, 'rustMetal', uvCylinder(0.055, 0.06, rng.range(0.10, 0.16), 8, 'rustMetal'),
          M(p.x, rng.range(0.05, 0.20), p.z, rng.next() * 3, Math.PI / 2 - 0.3, 0));
      }
      for (let i = 0; i < 3; i++) {
        const p = W(rng.range(-0.5, 0.5), rng.range(-0.5, 0.5));
        bucketAdd(bucket, 'rustMetal', uvCylinder(0.016, 0.016, rng.range(0.9, 1.5), 5, 'rustMetal'),
          M(p.x, rng.range(0.18, 0.33), p.z, rng.next() * 6.3, Math.PI / 2 + rng.range(-0.35, 0.35), rng.range(-0.5, 0.5)));
      }
      // a torn tyre and a bent bicycle wheel leaning on the heap
      bucketAdd(bucket, 'tire', new THREE.CylinderGeometry(0.31, 0.31, 0.19, 12),
        M(f.x + 0.72, 0.10, f.z - 0.48, R + 0.4, Math.PI / 2 - 0.12, 0));
      {
        const p = W(-0.75, 0.35);
        bucketAdd(bucket, 'rustMetal', new THREE.TorusGeometry(0.31, 0.017, 4, 14),
          M(p.x, 0.32, p.z, R + 1.1, Math.PI / 2 - 0.22, 0.18));
      }
      colliders.push({ cx: f.x, cy: 0.22, cz: f.z, hw: 0.95, hh: 0.22, hd: 0.95, ry: R });
      break;
    }
    default: {
      // Unknown fixture kinds draw NOTHING. They used to fall back to a 1x1x1
      // concrete cube, which quietly littered the world with pale grey blocks
      // wherever a kind name was misspelled.
      break;
    }
  }

  // world-space transform of fixture content: subtract center so caller places at (f.x,f.z)
  return { bucket, colliders, anchors, def: f, lights, center: { x: f.x, z: f.z } };
}

function anchorW(anchors, W, lx, lz, kind, label) {
  const p = W(lx, lz);
  anchors.push({ x: p.x, y: 1.0, z: p.z, kind, label });
}

// ---------------------------------------------------------------------------
// Humans (players, survivors, zombies) — segmented bodies with joint pivots
// ---------------------------------------------------------------------------
export const SKIN_TONES = [0xc9a184, 0xb98b6a, 0x9c7052, 0x8a5f45, 0xd1b29a];
export const CLOTHES = [0x4a4a42, 0x5a4632, 0x3c4a52, 0x6b5a48, 0x46403a, 0x584a3a, 0x3e4436];

export function makeHumanoid(cfg = {}) {
  const rng = new RNG(cfg.seed || 7);
  const isZombie = !!cfg.zombie;
  const skin = isZombie ? rng.pick([0x7d8a6a, 0x8a937e, 0x6e7a5f, 0x8d8578, 0x76806a]) : rng.pick(SKIN_TONES);
  const shirt = cfg.shirt || rng.pick(CLOTHES);
  const pants = cfg.pants || rng.pick([0x2e2c28, 0x3a3228, 0x2b3138, 0x40372c]);
  const scale = cfg.scale || 1;
  const root = new THREE.Group();
  const inner = new THREE.Group(); // for hurt/death rotations
  root.add(inner);
  inner.scale.setScalar(scale);

  const matSkin = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.92, metalness: 0 });
  const matShirt = new THREE.MeshStandardMaterial({ color: shirt, roughness: 1, metalness: 0 });
  const matPants = new THREE.MeshStandardMaterial({ color: pants, roughness: 1, metalness: 0 });
  const matBoot = new THREE.MeshStandardMaterial({ color: 0x241f1a, roughness: 0.9, metalness: 0 });
  const matBlood = new THREE.MeshStandardMaterial({ color: 0x4a0c08, roughness: 0.55, metalness: 0 });
  const matHair = new THREE.MeshStandardMaterial({ color: cfg.hair ?? rng.pick([0x1d1712, 0x2d2118, 0x4a3520, 0x111111, 0x5c554c]), roughness: 0.95 });
  const matMetal = new THREE.MeshStandardMaterial({ color: 0x6b6b62, roughness: 0.6, metalness: 0.6 });

  // Rounded primitives. Boxes read as a stack of bricks at any distance, so the
  // body is built from capsules, cylinders and squashed spheres instead, and
  // boxes are kept only for boots, gear and wounds.
  const mkBox = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  const capsule = (r, len, mat, segs = 10) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 3, segs), mat);
  const cyl = (rt, rb, h, mat, segs = 10) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  const sphere = (r, mat, ws = 12, hs = 9) => new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), mat);
  const ellipsoid = (rx, ry, rz, mat) => { const m = sphere(1, mat); m.scale.set(rx, ry, rz); return m; };

  // hips pivot
  const hips = new THREE.Group();
  hips.position.y = 0.90;
  inner.add(hips);

  // Torso: a tapered barrel with a shoulder yoke rather than a slab.
  const torso = cyl(0.155, 0.135, 0.44, matShirt, 12);
  torso.position.y = 0.26;
  torso.scale.set(1.28, 1, 0.86);
  hips.add(torso);
  const belly = ellipsoid(0.185, 0.13, 0.115, matShirt);
  belly.position.y = 0.13;
  hips.add(belly);
  const chest = ellipsoid(0.215, 0.15, 0.125, matShirt);
  chest.position.y = 0.48;
  hips.add(chest);
  // shoulder caps give the silhouette a human line
  for (const sgn of [-1, 1]) {
    const cap = sphere(0.088, matShirt, 10, 8);
    cap.position.set(sgn * 0.203, 0.50, 0);
    cap.scale.set(1, 0.92, 0.95);
    hips.add(cap);
  }

  // neck + head
  const neck = cyl(0.052, 0.062, 0.10, matSkin, 10);
  neck.position.y = 0.605;
  hips.add(neck);
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.645;
  hips.add(headPivot);
  // Cranial mass: a slightly tall ellipsoid plus a jaw wedge, which is what
  // actually makes a head read as a head instead of a cube.
  const head = ellipsoid(0.118, 0.142, 0.129, matSkin);
  head.position.y = 0.132;
  headPivot.add(head);
  const jaw = ellipsoid(0.092, 0.072, 0.104, matSkin);
  jaw.position.set(0, 0.038, 0.024);
  headPivot.add(jaw);
  const nose = mkBox(0.032, 0.040, 0.034, matSkin);
  nose.position.set(0, 0.124, 0.124);
  headPivot.add(nose);
  // hair cap: shrunk dome that follows the skull
  const hair = sphere(0.123, matHair, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
  hair.position.y = 0.150;
  hair.scale.set(1.03, 0.94, 1.04);
  headPivot.add(hair);
  // Eyes: small dark sockets, sunken a little further on the dead.
  const eyeGeo = new THREE.SphereGeometry(isZombie ? 0.0165 : 0.0145, 8, 6);
  const eyeMat = new THREE.MeshStandardMaterial({ color: isZombie ? 0x0d0b09 : 0x171310, roughness: 0.32 });
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(sx * 0.046, 0.142, 0.112);
    eye.scale.set(1, 1, 0.55);
    headPivot.add(eye);
  }
  if (isZombie) {
    // slack jaw hanging open, with a dark throat cavity behind it
    const maw = ellipsoid(0.050, 0.038, 0.038, new THREE.MeshStandardMaterial({ color: 0x26120f, roughness: 0.9 }));
    maw.position.set(0, 0.048, 0.100);
    headPivot.add(maw);
    const jawBone = ellipsoid(0.076, 0.028, 0.070, matSkin);
    jawBone.position.set(0, 0.016, 0.089);
    jawBone.rotation.x = 0.42;
    headPivot.add(jawBone);
    if (rng.chance(0.65)) {
      const stain = ellipsoid(0.066, 0.048, 0.015, matBlood);
      stain.position.set(rng.range(-0.025, 0.025), 0.060, 0.112);
      headPivot.add(stain);
    }
  }

  // arms
  function arm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.215, 0.475, 0);
    hips.add(shoulder);
    const upper = capsule(0.052, 0.20, matShirt, 9);
    upper.position.y = -0.135;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.275;
    shoulder.add(elbow);
    const fore = capsule(0.045, 0.185, isZombie ? matSkin : matShirt, 9);
    fore.position.y = -0.125;
    elbow.add(fore);
    // hand: palm ellipsoid + a thumb nub, plus curled fingers for zombies
    const hand = new THREE.Group();
    hand.position.y = -0.255;
    elbow.add(hand);
    const palm = ellipsoid(0.042, 0.055, 0.032, matSkin);
    hand.add(palm);
    const thumb = capsule(0.014, 0.028, matSkin, 6);
    thumb.position.set(side * -0.032, 0.004, 0.016);
    thumb.rotation.z = side * 0.7;
    hand.add(thumb);
    if (isZombie) {
      for (let f = 0; f < 4; f++) {
        const finger = capsule(0.0105, 0.042, matSkin, 5);
        finger.position.set(side * (0.017 - f * 0.011), -0.052, 0.008 + Math.sin(f) * 0.004);
        finger.rotation.x = -0.55;
        hand.add(finger);
      }
    } else {
      for (let f = 0; f < 4; f++) {
        const finger = capsule(0.0095, 0.030, matSkin, 5);
        finger.position.set(side * (0.016 - f * 0.011), -0.046, 0.004);
        hand.add(finger);
      }
    }
    shoulder.rotation.z = side * 0.06;
    elbow.rotation.x = isZombie ? -0.35 : -0.14;
        return { shoulder, elbow, hand };
  }
  const armL = arm(-1), armR = arm(1);

  // legs
  function leg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.11, 0.02, 0);
    hips.add(hip);
    const thigh = capsule(0.072, 0.30, matPants, 9);
    thigh.position.y = -0.20;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.415;
    hip.add(knee);
    const shin = capsule(0.058, 0.33, matPants, 9);
    shin.position.y = -0.205;
    knee.add(shin);
    // calf swell reads as a leg from the side
    const calf = ellipsoid(0.061, 0.092, 0.055, matPants);
    calf.position.set(0, -0.135, -0.012);
    knee.add(calf);
    // boot: ankle + toe box
    const ankle = capsule(0.052, 0.06, matBoot, 8);
    ankle.position.set(0, -0.395, 0.004);
    knee.add(ankle);
    const boot = mkBox(0.100, 0.078, 0.222, matBoot);
    boot.position.set(0, -0.5505, 0.038);
    knee.add(boot);
    const toe = ellipsoid(0.050, 0.038, 0.060, matBoot);
    toe.position.set(0, -0.5505, 0.152);
    knee.add(toe);
        return { hip, knee };
  }
  const legL = leg(-1), legR = leg(1);

  // accessories
  let backpack = null;
  if (cfg.backpack !== false && !isZombie) {
    backpack = new THREE.Group();
    const pack = mkBox(0.34, 0.42, 0.18, new THREE.MeshStandardMaterial({ color: rng.pick([0x3c3a2c, 0x2e3a34, 0x463c30]), roughness: 1 }));
    pack.position.set(0, 0.28, -0.19);
    backpack.add(pack);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.36, 8), new THREE.MeshStandardMaterial({ color: 0x55503e, roughness: 1 }));
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0, 0.5, -0.21);
    backpack.add(roll);
    hips.add(backpack);
  }
  if (cfg.hat) {
    const hatMat = new THREE.MeshStandardMaterial({ color: cfg.hat, roughness: 1 });
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.132, 0.115, 14), hatMat);
    crown.position.y = 0.268;
    headPivot.add(crown);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.225, 0.232, 0.016, 16), hatMat);
    brim.position.y = 0.214;
    headPivot.add(brim);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.121, 0.121, 0.026, 14),
      new THREE.MeshStandardMaterial({ color: 0x2b2018, roughness: 0.85 }));
    band.position.y = 0.222;
    headPivot.add(band);
  }
  if (cfg.vest) {
    const vest = mkBox(0.46, 0.34, 0.28, new THREE.MeshStandardMaterial({ color: cfg.vest, roughness: 1 }));
    vest.position.y = 0.32;
    hips.add(vest);
  }
  if (cfg.gun) {
    const gun = new THREE.Group();
    const body = mkBox(0.06, 0.1, 0.5, matMetal);
    gun.add(body);
    const grip = mkBox(0.05, 0.14, 0.06, new THREE.MeshStandardMaterial({ color: 0x2a221a, roughness: 0.9 }));
    grip.position.set(0, -0.1, 0.1);
    gun.add(grip);
    gun.position.set(0.28, 0.5, 0.26);
    gun.rotation.y = -0.35;
    hips.add(gun);
  }
  if (isZombie) {
    // wounds
    for (let i = 0; i < rng.int(1, 3); i++) {
      const w = mkBox(rng.range(0.08, 0.18), rng.range(0.06, 0.16), 0.04, matBlood);
      w.position.set(rng.range(-0.16, 0.16), rng.range(0.1, 0.55), 0.13);
      hips.add(w);
    }
  }
  if (cfg.helmet) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.142, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x38452e, roughness: 0.8, metalness: 0.2 }));
    h.position.y = 0.196;
    h.scale.set(1, 1.06, 1);
    headPivot.add(h);
  }

  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return {
    root, inner, hips, headPivot, head, torso, chest,
    armL, armR, legL, legR, backpack, mats: { matSkin, matShirt, matPants },
    height: 1.75 * scale,
  };
}

// ---------------------------------------------------------------------------
// Loot item models
// ---------------------------------------------------------------------------
const itemGeoCache = new Map();
export function makeItemModel(id) {
  const g = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    g.add(m); return m;
  };
  const cyl = (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  switch (id) {
    case 'canned_food': add(cyl(0.045, 0.045, 0.11, 10), itemMaterial('metal'), 0, 0.055, 0); add(cyl(0.047, 0.047, 0.012, 10), itemMaterial('rustmetal'), 0, 0.115, 0); break;
    case 'beans': add(cyl(0.045, 0.045, 0.1, 10), itemMaterial('rustmetal'), 0, 0.05, 0); break;
    case 'water_bottle': add(cyl(0.035, 0.04, 0.2, 8), itemMaterial('glassbottle'), 0, 0.1, 0); add(cyl(0.02, 0.02, 0.04, 8), itemMaterial('plastic'), 0, 0.22, 0); break;
    case 'bandage': add(box(0.1, 0.06, 0.1), itemMaterial('cloth'), 0, 0.03, 0); add(box(0.04, 0.062, 0.04), itemMaterial('paper'), 0, 0.03, 0); break;
    case 'painkillers': add(box(0.08, 0.05, 0.05), itemMaterial('meds'), 0, 0.025, 0); add(box(0.082, 0.052, 0.02), new THREE.MeshStandardMaterial({ color: 0x9b2c22, roughness: 0.6 }), 0, 0.025, 0); break;
    case 'antibiotics': add(box(0.08, 0.05, 0.05), new THREE.MeshStandardMaterial({ color: 0xd8d2bd, roughness: 0.55 }), 0, 0.025, 0); break;
    case 'pistol_ammo': add(box(0.1, 0.04, 0.07), itemMaterial('brass'), 0, 0.02, 0); break;
    case 'rifle_ammo': add(box(0.14, 0.035, 0.08), itemMaterial('brass'), 0, 0.02, 0); break;
    case 'shotgun_shells': add(box(0.1, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: 0x8a2a1e, roughness: 0.6 }), 0, 0.03, 0); break;
    case 'scrap': add(box(0.16, 0.04, 0.1), itemMaterial('rustmetal'), 0, 0.02, 0.01, 0, 0.4, 0.1); add(box(0.06, 0.05, 0.06), itemMaterial('metal'), 0.04, 0.04, -0.02, 0.2, 0.4, 0); break;
    case 'cloth': add(box(0.16, 0.05, 0.12), itemMaterial('cloth'), 0, 0.025, 0); break;
    case 'wood': add(box(0.32, 0.05, 0.05), itemMaterial('cloth'), 0, 0.03, 0); break;
    case 'fuel': add(cyl(0.06, 0.06, 0.16, 8), itemMaterial('rustmetal'), 0, 0.08, 0); add(box(0.02, 0.04, 0.02), itemMaterial('plastic'), 0.03, 0.17, 0); break;
    case 'electronics': add(box(0.12, 0.05, 0.08), new THREE.MeshStandardMaterial({ color: 0x2f3b33, roughness: 0.6, metalness: 0.3 }), 0, 0.025, 0); break;
    case 'battery': add(cyl(0.03, 0.03, 0.1, 8), new THREE.MeshStandardMaterial({ color: 0x2c2f36, roughness: 0.5, metalness: 0.4 }), 0, 0.05, 0); break;
    case 'knife': add(box(0.02, 0.14, 0.03), itemMaterial('metal'), 0, 0.08, 0, 0, 0, 0.2); add(box(0.02, 0.1, 0.02), new THREE.MeshStandardMaterial({ color: 0x241c14, roughness: 0.9 }), 0.02, 0.0, 0, 0, 0, 0.2); break;
    case 'bat': add(cyl(0.02, 0.035, 0.6, 6), new THREE.MeshStandardMaterial({ color: 0x6a5238, roughness: 0.95 }), 0, 0.3, 0, 0, 0, 0.5); break;
    case 'crowbar': add(box(0.025, 0.5, 0.025), new THREE.MeshStandardMaterial({ color: 0x7a2a1e, roughness: 0.7, metalness: 0.4 }), 0, 0.25, 0, 0, 0, 0.4); break;
    case 'pipe': add(cyl(0.02, 0.02, 0.55, 6), itemMaterial('rustmetal'), 0, 0.28, 0, 0, 0, 0.6); break;
    case 'machete': add(box(0.03, 0.5, 0.08), itemMaterial('metal'), 0, 0.25, 0, 0, 0, 0.2); add(box(0.03, 0.12, 0.03), new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 1 }), 0, -0.05, 0, 0, 0, 0.2); break;
    case 'axe': add(cyl(0.018, 0.022, 0.7, 6), new THREE.MeshStandardMaterial({ color: 0x5a4630, roughness: 0.95 }), 0, 0.3, 0, 0, 0, 0.3); add(box(0.02, 0.12, 0.18), itemMaterial('metal'), -0.02, 0.62, 0, 0, 0, 0.3); break;
    case 'pistol': add(box(0.035, 0.09, 0.24), itemMaterial('metal'), 0, 0.08, 0.02); add(box(0.03, 0.1, 0.04), new THREE.MeshStandardMaterial({ color: 0x231c15, roughness: 0.9 }), 0, -0.01, -0.06, 0.2, 0, 0); break;
    case 'shotgun': add(box(0.035, 0.045, 0.62), itemMaterial('metal'), 0, 0.05, 0); add(box(0.04, 0.09, 0.3), new THREE.MeshStandardMaterial({ color: 0x5a4630, roughness: 0.95 }), 0, -0.03, -0.32); break;
    case 'rifle': add(box(0.03, 0.06, 0.78), itemMaterial('metal'), 0, 0.05, 0); add(box(0.035, 0.08, 0.28), new THREE.MeshStandardMaterial({ color: 0x5a4630, roughness: 0.95 }), 0, -0.02, -0.4); add(box(0.02, 0.08, 0.2), itemMaterial('metal'), 0, 0.1, 0.1); break;
    case 'smg': add(box(0.04, 0.08, 0.4), itemMaterial('metal'), 0, 0.05, 0); add(box(0.03, 0.16, 0.04), new THREE.MeshStandardMaterial({ color: 0x2a2a26, roughness: 0.7 }), 0, -0.08, 0.04); break;
    case 'medkit': add(box(0.2, 0.1, 0.14), new THREE.MeshStandardMaterial({ color: 0xb8b2a1, roughness: 0.7 }), 0, 0.05, 0); add(box(0.02, 0.08, 0.1), new THREE.MeshStandardMaterial({ color: 0x8a1f16, roughness: 0.6 }), 0, 0.11, 0); break;
    case 'cigarettes': add(box(0.07, 0.02, 0.09), itemMaterial('paper'), 0, 0.01, 0); break;
    case 'whiskey': add(cyl(0.035, 0.04, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0x5e3a18, roughness: 0.35, transparent: true, opacity: 0.9 }), 0, 0.08, 0); break;
    case 'letters': add(box(0.11, 0.02, 0.14), itemMaterial('paper'), 0, 0.01, 0, 0, 0.2, 0); break;
    case 'watch': add(cyl(0.025, 0.025, 0.01, 10), itemMaterial('metal'), 0, 0.01, 0); break;
    case 'key': add(box(0.02, 0.01, 0.06), itemMaterial('metal'), 0, 0.01, 0); break;
    case 'map': add(box(0.16, 0.01, 0.2), itemMaterial('paper'), 0, 0.01, 0); break;
    case 'radio_parts': add(box(0.1, 0.08, 0.06), itemMaterial('metal'), 0, 0.04, 0); break;
    default:
      add(box(0.1, 0.08, 0.1), itemMaterial('rustmetal'), 0, 0.04, 0);
  }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
  return g;
}

// ---------------------------------------------------------------------------
// Tree prototypes (instanced parts, three types)
// ---------------------------------------------------------------------------
export function treePartSpecs() {
  // each type: list of {matKey, geo, transformFn(rng, scale)}
  const cone = (r, h, seg) => new THREE.ConeGeometry(r, h, seg);
  const plane = (w, h) => new THREE.PlaneGeometry(w, h);
  return {
    pine: {
      parts: [
        { mat: 'bark', geo: uvCylinder(0.16, 0.26, 5.2, 7, 'bark'), t: (m, s) => { m.makeTranslation(0, 2.6 * s, 0); m.scale(_v3.set(s, s, s)); } },
        { mat: 'pine', geo: cone(1.9, 3.0, 8), t: (m, s, rng) => { m.compose(_v3.set(0, 4.2 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6, 0)), _s3.set(s, s, s)); } },
        { mat: 'pine', geo: cone(1.5, 2.6, 8), t: (m, s, rng) => { m.compose(_v3.set(0, 5.7 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6, 0)), _s3.set(s, s, s)); } },
        { mat: 'pine', geo: cone(1.1, 2.2, 7), t: (m, s, rng) => { m.compose(_v3.set(0, 7.0 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6, 0)), _s3.set(s, s, s)); } },
      ],
    },
    pineTall: {
      parts: [
        { mat: 'bark', geo: uvCylinder(0.14, 0.24, 7, 7, 'bark'), t: (m, s) => { m.makeTranslation(0, 3.5 * s, 0); m.scale(_v3.set(s, s, s)); } },
        { mat: 'pineDark', geo: cone(1.7, 3.4, 8), t: (m, s, rng) => { m.compose(_v3.set(0, 5.4 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6, 0)), _s3.set(s, s, s)); } },
        { mat: 'pineDark', geo: cone(1.3, 3.0, 8), t: (m, s, rng) => { m.compose(_v3.set(0, 7.3 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6, 0)), _s3.set(s, s, s)); } },
        { mat: 'pineDark', geo: cone(0.8, 2.6, 7), t: (m, s, rng) => { m.compose(_v3.set(0, 9.2 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6, 0)), _s3.set(s, s, s)); } },
      ],
    },
    dead: {
      parts: [
        { mat: 'barkDead', geo: uvCylinder(0.12, 0.3, 6, 6, 'bark'), t: (m, s, rng) => { m.compose(_v3.set(0, 3 * s, 0), _q.setFromEuler(_e.set(rng.range(-0.05, 0.05), 0, rng.range(-0.08, 0.08))), _s3.set(s, s, s)); } },
        { mat: 'barkDead', geo: uvCylinder(0.06, 0.12, 2.4, 5, 'bark'), t: (m, s, rng) => { m.compose(_v3.set(0.7 * s, 5.2 * s, 0), _q.setFromEuler(_e.set(0, 0, -0.8)), _s3.set(s, s, s)); } },
        { mat: 'barkDead', geo: uvCylinder(0.05, 0.1, 2.0, 5, 'bark'), t: (m, s, rng) => { m.compose(_v3.set(-0.5 * s, 4.6 * s, 0.3 * s), _q.setFromEuler(_e.set(0.3, 0, 0.7)), _s3.set(s, s, s)); } },
      ],
    },
    broadleaf: {
      parts: [
        { mat: 'bark', geo: uvCylinder(0.2, 0.32, 4.4, 7, 'bark'), t: (m, s) => { m.makeTranslation(0, 2.2 * s, 0); m.scale(_v3.set(s, s, s)); } },
        { mat: 'leaf0', geo: plane(4.6, 3.8), t: (m, s, rng) => { m.compose(_v3.set(0, 4.6 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6.28, 0)), _s3.set(s, s, s)); } },
        { mat: 'leaf0', geo: plane(3.6, 3.0), t: (m, s, rng) => { m.compose(_v3.set(rng.range(-0.8, 0.8) * s, 5.2 * s, rng.range(-0.8, 0.8) * s), _q.setFromEuler(_e.set(0, rng.next() * 6.28, rng.range(-0.15, 0.15))), _s3.set(s, s, s)); } },
        { mat: 'leaf1', geo: plane(3.2, 2.8), t: (m, s, rng) => { m.compose(_v3.set(rng.range(-1, 1) * s, 3.9 * s, rng.range(-1, 1) * s), _q.setFromEuler(_e.set(0, rng.next() * 6.28, 0)), _s3.set(s, s, s)); } },
      ],
    },
    birch: {
      parts: [
        { mat: 'barkBirch', geo: uvCylinder(0.11, 0.16, 5.4, 7, 'bark'), t: (m, s) => { m.makeTranslation(0, 2.7 * s, 0); m.scale(_v3.set(s, s, s)); } },
        { mat: 'leaf2', geo: plane(3.4, 3.0), t: (m, s, rng) => { m.compose(_v3.set(0, 5.6 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6.28, 0)), _s3.set(s, s, s)); } },
        { mat: 'leaf2', geo: plane(2.6, 2.4), t: (m, s, rng) => { m.compose(_v3.set(rng.range(-0.6, 0.6) * s, 4.6 * s, rng.range(-0.6, 0.6) * s), _q.setFromEuler(_e.set(0, rng.next() * 6.28, 0)), _s3.set(s, s, s)); } },
      ],
    },
    autumn: {
      parts: [
        { mat: 'bark', geo: uvCylinder(0.18, 0.3, 4.0, 7, 'bark'), t: (m, s) => { m.makeTranslation(0, 2.0 * s, 0); m.scale(_v3.set(s, s, s)); } },
        { mat: 'leaf3', geo: plane(4.2, 3.4), t: (m, s, rng) => { m.compose(_v3.set(0, 4.3 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6.28, 0)), _s3.set(s, s, s)); } },
        { mat: 'leaf3', geo: plane(3.0, 2.6), t: (m, s, rng) => { m.compose(_v3.set(rng.range(-0.9, 0.9) * s, 5.0 * s, rng.range(-0.9, 0.9) * s), _q.setFromEuler(_e.set(0, rng.next() * 6.28, rng.range(-0.2, 0.2))), _s3.set(s, s, s)); } },
      ],
    },
    bush: {
      parts: [
        { mat: 'leaf1', geo: plane(1.7, 1.4), t: (m, s, rng) => { m.compose(_v3.set(0, 0.6 * s, 0), _q.setFromEuler(_e.set(0, rng.next() * 6.28, 0)), _s3.set(s, s, s)); } },
        { mat: 'leaf2', geo: plane(1.4, 1.2), t: (m, s, rng) => { m.compose(_v3.set(rng.range(-0.3, 0.3), 0.75 * s, rng.range(-0.3, 0.3)), _q.setFromEuler(_e.set(0, rng.next() * 6.28, 0)), _s3.set(s, s, s)); } },
      ],
    },
  };
}

export function makeRockGeometry() {
  const g = new THREE.DodecahedronGeometry(1, 0);
  const pos = g.attributes.position;
  const rng = new RNG(777);
  for (let i = 0; i < pos.count; i++) {
    const s = 0.7 + rng.next() * 0.5;
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * s * 0.62, pos.getZ(i) * s);
  }
  g.computeVertexNormals();
  return g;
}
