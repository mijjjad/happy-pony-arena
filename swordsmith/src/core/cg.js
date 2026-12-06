/* =============================================================================
 * cg.js — 几何装配层（Geometry Assembly Layer）
 * -----------------------------------------------------------------------------
 * 所有武器的“形”都由这里的小函数拼出来。设计原则：
 *
 *  1) 不做 CSG（布尔运算会破面）。有厚度的实体一律靠“闭合截面 + 拉伸/扫掠”
 *     拼，边缘是干净硬边，近看经得起看。
 *  2) 每个零件是 BufferGeometry，带 uv + 顶点属性 aShade。
 *     aShade 是烘进顶点的“表面起伏”：血槽、锤痕、浮雕、皮革颗粒都写在这里，
 *     由自定义 shader 叠到反照率上，低面数也有细节。
 *  3) 单位 = 米。+Y = 刃尖方向，+Z = 刃口朝向，X = 厚度方向。
 *     每把武器最后都装进 2m 的枪盒，原点在握把中段（见 weapons/index.js）。
 *
 * 依赖：three（只用纯数学 / BufferGeometry）
 * ========================================================================== */
import * as THREE from 'three';

/** 平滑阶跃：edge0→edge1 之间从 0 平滑过渡到 1（着色用的软阈值，避免硬边跳变） */
export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const rand = (seed) => {
  // 固定种子伪随机：同型号武器每次加载的锤痕/划痕位置完全一致
  let s = Math.floor(seed * 2654435761) % 2147483647 || 12345;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
};

/* ---------------------------------------------------- PartBuilder：零件累加器 */

/**
 * 一个 PartBuilder 对应一个材质槽。同槽内所有几何合并成 1 个 draw call。
 */
export class PartBuilder {
  constructor(name, matKey, opts = {}) {
    this.name = name;
    this.matKey = matKey;
    this.opts = opts;
    this.geos = [];
  }
  /** 加几何。容忍误传 PartBuilder（自动转几何），并拒绝空几何 —— 免得静默产出空网格 */
  add(geo) {
    if (!geo) return this;
    const g = typeof geo.build === 'function' ? geo.build() : geo;
    if (!g || !g.attributes || !g.attributes.position || !g.attributes.position.count) {
      console.warn('[PartBuilder] 收到空几何:', this.name);
      return this;
    }
    this.geos.push(g);
    return this;
  }
  build() { return mergeGeos(this.geos); }
}

/* ---------------------------------------------------------- 顶点色 aShade */

export function shadeGeo(geo, fn) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const count = p.count;
  let arr = geo.getAttribute('aShade');
  if (!arr || arr.count !== count) {
    arr = new THREE.BufferAttribute(new Float32Array(count), 1);
    geo.setAttribute('aShade', arr);
  }
  const v = new THREE.Vector3();
  const nv = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(p, i);
    if (n) nv.fromBufferAttribute(n, i); else nv.set(0, 1, 0);
    arr.setX(i, clamp(fn(v, nv, i), 0.02, 4));
  }
  arr.needsUpdate = true;
  return geo;
}

export function mulShade(geo, fn) {
  const arr = geo.getAttribute('aShade');
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const v = new THREE.Vector3();
  const nv = new THREE.Vector3();
  for (let i = 0; i < arr.count; i++) {
    v.fromBufferAttribute(p, i);
    if (n) nv.fromBufferAttribute(n, i); else nv.set(0, 1, 0);
    arr.setX(i, arr.getX(i) * fn(v, nv, i));
  }
  arr.needsUpdate = true;
  return geo;
}

/* ----------------------------------------------------------- 几何体合并 */

/** 给所有几何补 normal（缺 normal 的几何在光照里会整片变白，属于静默失败） */
export function ensureNormals(geo) {
  if (!geo) return geo;
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
    if (!geo.attributes.normal) console.warn('[cg] geometry has no normal after computeVertexNormals', geo.uuid);
  }
  return geo;
}

export function mergeGeos(geos) {
  const list = geos.filter((g) => g && g.attributes && g.attributes.position).map(ensureNormals);
  if (!list.length) return new THREE.BufferGeometry();
  let total = 0;
  for (const g of list) total += g.index ? g.index.count : g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const uvl = new Float32Array(total * 2);
  const sh = new Float32Array(total).fill(1);
  let o = 0;
  for (const g of list) {
    if (!g.attributes || !g.attributes.position) continue;
    const gp = g.attributes.position;
    const gn = g.attributes.normal;
    const gu = g.attributes.uv;
    const gs = g.attributes.aShade;
    const idx = g.index;
    const count = idx ? idx.count : gp.count;
    for (let i = 0; i < count; i++) {
      const k = idx ? idx.getX(i) : i;
      pos[(o + i) * 3] = gp.getX(k);
      pos[(o + i) * 3 + 1] = gp.getY(k);
      pos[(o + i) * 3 + 2] = gp.getZ(k);
      if (gn) { nrm[(o + i) * 3] = gn.getX(k); nrm[(o + i) * 3 + 1] = gn.getY(k); nrm[(o + i) * 3 + 2] = gn.getZ(k); }
      if (gu) { uvl[(o + i) * 2] = gu.getX(k); uvl[(o + i) * 2 + 1] = gu.getY(k); }
      if (gs) sh[o + i] = gs.getX(k);
    }
    o += count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvl, 2));
  out.setAttribute('aShade', new THREE.BufferAttribute(sh, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/* --------------------------------------------------------------- UV */

/** 箱式投影 uv，1 unit = 1m，所有零件纹理密度一致 */
export function autoUV(geo) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nx = Math.abs(n ? n.getX(i) : 0), ny = Math.abs(n ? n.getY(i) : 1), nz = Math.abs(n ? n.getZ(i) : 0);
    let u, v;
    if (ny >= nx && ny >= nz) { u = x; v = z; }
    else if (nx >= nz) { u = z; v = y; }
    else { u = x; v = y; }
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

/* ------------------------------------------------------- 截面 → 棱柱 */

/**
 * extrudeY：XZ 平面闭合多边形沿 Y 拉伸，两端可缩放（锥度/尖）。
 * shape: [[x,z], ...]，看向 +Y 时逆时针。厚度在 X 轴。
 */
export function extrudeY(shape, opts = {}) {
  const { y0 = 0, y1 = 1, scaleTop = 1, scaleBottom = 1, caps = true, sideShade, capShade } = opts;
  const st = Array.isArray(scaleTop) ? scaleTop : [scaleTop, scaleTop];
  const sb = Array.isArray(scaleBottom) ? scaleBottom : [scaleBottom, scaleBottom];
  const nPts = shape.length;
  const verts = [], normals = [], uvs = [], sh = [], indices = [];
  const push = (x, y, z, nx, ny, nz, s) => { verts.push(x, y, z); normals.push(nx, ny, nz); uvs.push(0, 0); sh.push(s ?? 1); return verts.length / 3 - 1; };
  const vA = new THREE.Vector3(), vB = new THREE.Vector3();

  for (let i = 0; i < nPts; i++) {
    const a = shape[i], b = shape[(i + 1) % nPts];
    let nx = (b[1] - a[1]), nz = -(b[0] - a[0]);
    const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
    const a0 = [a[0] * sb[0], a[1] * sb[1]], b0 = [b[0] * sb[0], b[1] * sb[1]];
    const a1 = [a[0] * st[0], a[1] * st[1]], b1 = [b[0] * st[0], b[1] * st[1]];
    const s0 = sideShade ? sideShade(vA.set(a0[0], y0, a0[1]), vB.set(nx, 0, nz)) : 1;
    const s1 = sideShade ? sideShade(vA.set(b0[0], y0, b0[1]), vB.set(nx, 0, nz)) : 1;
    const s2 = sideShade ? sideShade(vA.set(b1[0], y1, b1[1]), vB.set(nx, 0, nz)) : 1;
    const s3 = sideShade ? sideShade(vA.set(a1[0], y1, a1[1]), vB.set(nx, 0, nz)) : 1;
    const i0 = push(a0[0], y0, a0[1], nx, 0, nz, s0);
    const i1 = push(b0[0], y0, b0[1], nx, 0, nz, s1);
    const i2 = push(b1[0], y1, b1[1], nx, 0, nz, s2);
    const i3 = push(a1[0], y1, a1[1], nx, 0, nz, s3);
    indices.push(i0, i1, i2, i0, i2, i3);
  }
  const cap = (y, sx, sz, flip) => {
    if (!caps) return;
    const base = verts.length / 3;
    for (let i = 0; i < nPts; i++) {
      const p = shape[i];
      const px = p[0] * sx, pz = p[1] * sz;
      push(px, y, pz, 0, flip, 0, capShade ? capShade(vA.set(px, y, pz), vB.set(0, flip, 0)) : 1);
    }
    let cx = 0, cz = 0;
    for (const p of shape) { cx += p[0] * sx; cz += p[1] * sz; }
    cx /= nPts; cz /= nPts;
    const c = push(cx, y, cz, 0, flip, 0, capShade ? capShade(vA.set(cx, y, cz), vB.set(0, flip, 0)) : 1);
    for (let i = 0; i < nPts; i++) {
      const j = (i + 1) % nPts;
      if (flip > 0) indices.push(c, base + i, base + j);
      else indices.push(c, base + j, base + i);
    }
  };
  cap(y0, sb[0], sb[1], -1);
  cap(y1, st[0], st[1], 1);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(sh, 1));
  g.setIndex(indices);
  autoUV(g);
  return g;
}

/* --------------------------------------------------------------- 图元 */

/** 旋转体（柄、铆钉、配重球）。profile = [[r, y], ...] 自下而上 */
export function lathe(profile, opts = {}) {
  const { segments = 16, pos, shade, phiStart = 0, phiLength = Math.PI * 2 } = opts;
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.00001), y));
  const g = new THREE.LatheGeometry(pts, segments, phiStart, phiLength);
  if (pos) g.translate(pos[0], pos[1], pos[2]);
  autoUV(g);
  shadeGeo(g, shade || (() => 1));
  return g;
}

/** 椭球 */
export function ellipsoid(rx, ry, rz, opts = {}) {
  const { w = 14, h = 10, pos, rot, shade } = opts;
  const g = new THREE.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  if (rot) { const e = new THREE.Euler(rot[0], rot[1], rot[2]); g.applyQuaternion(new THREE.Quaternion().setFromEuler(e)); }
  if (pos) g.translate(pos[0], pos[1], pos[2]);
  autoUV(g);
  shadeGeo(g, shade || (() => 1));
  return g;
}

/** 盒 / 圆角盒 */
export function box(w, h, d, opts = {}) {
  const { segments = 1, bevel = 0, pos, rot, shade } = opts;
  const g = new THREE.BoxGeometry(w, h, d, segments, segments, segments);
  if (bevel > 0 && segments >= 2) {
    const p = g.attributes.position;
    const hw = w / 2 - bevel, hh = h / 2 - bevel, hd = d / 2 - bevel;
    for (let i = 0; i < p.count; i++) {
      p.setXYZ(i, clamp(p.getX(i), -hw, hw), clamp(p.getY(i), -hh, hh), clamp(p.getZ(i), -hd, hd));
    }
    g.computeVertexNormals();
  }
  if (rot) { const e = new THREE.Euler(rot[0], rot[1], rot[2]); g.applyQuaternion(new THREE.Quaternion().setFromEuler(e)); }
  if (pos) g.translate(pos[0], pos[1], pos[2]);
  autoUV(g);
  shadeGeo(g, shade || (() => 1));
  return g;
}

/** 两点之间的圆柱 / 圆台 */
export function tube(a, b, r, opts = {}) {
  const { r2 = r, segments = 10, shade } = opts;
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const dir = B.clone().sub(A);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r2, r, len, segments, 1);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  g.translate(A.x, A.y, A.z);
  autoUV(g);
  shadeGeo(g, shade || (() => 1));
  return g;
}

/** 圆环（护手环、指虎、配重） */
export function torus(R, r, opts = {}) {
  const { radial = 10, tubular = 20, pos, rot, scale, shade } = opts;
  const g = new THREE.TorusGeometry(R, r, radial, tubular);
  if (scale) g.scale(scale[0], scale[1], scale[2]);
  if (rot) { const e = new THREE.Euler(rot[0], rot[1], rot[2]); g.applyQuaternion(new THREE.Quaternion().setFromEuler(e)); }
  if (pos) g.translate(pos[0], pos[1], pos[2]);
  autoUV(g);
  shadeGeo(g, shade || (() => 1));
  return g;
}

/**
 * 扫掠：沿中心线 path 扫掠 2D 截面（弯刀、镰刀、弧护手）。
 * path: [{x,y,z}], section: [[u,v]]（u=侧向厚度轴, v=刃宽轴，局部坐标）
 */
export function sweep(path, section, opts = {}) {
  const { sectionScale, shade, capStart = true, capEnd = true, twist, sideNormals } = opts;
  const nP = path.length, nS = section.length;
  const P = path.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const T = [];
  for (let i = 0; i < nP; i++) {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(nP - 1, i + 1)];
    T.push(b.clone().sub(a).normalize());
  }
  let ref = new THREE.Vector3(0, 0, 1);
  if (Math.abs(T[0].dot(ref)) > 0.92) ref = new THREE.Vector3(1, 0, 0);
  const B = [], N = [];
  let prevB = null;
  for (let i = 0; i < nP; i++) {
    const t = T[i];
    let b = prevB ? prevB.clone().sub(t.clone().multiplyScalar(prevB.dot(t))).normalize() : new THREE.Vector3().crossVectors(t, ref).normalize();
    if (b.lengthSq() < 1e-7) b = new THREE.Vector3(1, 0, 0);
    B.push(b); N.push(new THREE.Vector3().crossVectors(b, t).normalize()); prevB = b;
  }
  const verts = [], normals = [], uvs = [], shArr = [], indices = [];
  const push = (x, y, z, nx, ny, nz, u, v, s) => { verts.push(x, y, z); normals.push(nx, ny, nz); uvs.push(u, v); shArr.push(s ?? 1); return verts.length / 3 - 1; };
  const rings = [];
  for (let i = 0; i < nP; i++) {
    const tt = nP === 1 ? 0 : i / (nP - 1);
    const sc = sectionScale ? sectionScale(tt) : [1, 1];
    const tw = twist ? twist(tt) : 0;
    const cs = Math.cos(tw), sn = Math.sin(tw);
    const ring = [];
    for (let j = 0; j < nS; j++) {
      const [u0, v0] = section[j];
      const u = u0 * sc[0], v = v0 * sc[1];
      const bx = u * cs - v * sn, by = u * sn + v * cs;
      const px = P[i].x + B[i].x * bx + N[i].x * by;
      const py = P[i].y + B[i].y * bx + N[i].y * by;
      const pz = P[i].z + B[i].z * bx + N[i].z * by;
      const nxt = section[(j + 1) % nS];
      let nu = (nxt[1] - v0), nv2 = -(nxt[0] - u0);
      const l = Math.hypot(nu, nv2) || 1; nu /= l; nv2 /= l;
      const nX = B[i].x * nu + N[i].x * nv2, nY = B[i].y * nu + N[i].y * nv2, nZ = B[i].z * nu + N[i].z * nv2;
      const s = shade ? shade(_v1.set(px, py, pz), _v2.set(nX, nY, nZ), tt, j) : 1;
      ring.push(push(px, py, pz, nX, nY, nZ, j / nS, tt, s));
    }
    rings.push(ring);
  }
  for (let i = 0; i < nP - 1; i++) {
    for (let j = 0; j < nS; j++) {
      const j2 = (j + 1) % nS;
      const a = rings[i][j], b = rings[i][j2], c = rings[i + 1][j2], d = rings[i + 1][j];
      indices.push(a, b, c, a, c, d);
    }
  }
  if (capStart) {
    const c0 = P[0];
    const ci = push(c0.x, c0.y, c0.z, -T[0].x, -T[0].y, -T[0].z, 0, 0, 1);
    for (let j = 0; j < nS; j++) indices.push(ci, rings[0][(j + 1) % nS], rings[0][j]);
  }
  if (capEnd) {
    const c1 = P[nP - 1];
    const ci = push(c1.x, c1.y, c1.z, T[nP - 1].x, T[nP - 1].y, T[nP - 1].z, 0, 0, 1);
    for (let j = 0; j < nS; j++) indices.push(ci, rings[nP - 1][j], rings[nP - 1][(j + 1) % nS]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(shArr, 1));
  g.setIndex(indices);
  return g;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

/** 沿路径的圆管（链子、流苏、藤蔓） */
export function pathTube(path, radius, opts = {}) {
  const seg = opts.sides || 7;
  const sec = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    sec.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  }
  return sweep(path, sec, { shade: opts.shade, sectionScale: opts.sectionScale });
}

/* ------------------------------------------------------- 刃身专用生成器 */

/**
 * 刃身截面：真实的“透镜形 + 血槽”。返回 [[x,z]...] 闭合多边形。
 * width 刃宽（z），thick 厚度（x），fuller 血槽深度 0~1。
 */
export function bladeSection({ width = 0.05, thick = 0.008, fuller = 0.6, edgeTaper = 1 } = {}) {
  const hw = width / 2, ht = thick / 2;
  const f = fuller * ht * 0.8;
  const zEdge = hw * edgeTaper;
  const pts = [];
  pts.push([0, -hw]);                       // 刃背中线
  pts.push([ht * 0.9, -hw + hw * 0.08]);
  pts.push([ht, -hw + hw * 0.2]);
  pts.push([ht - f, -hw + hw * 0.32]);      // 血槽左肩
  pts.push([ht - f, -hw + hw * 0.58]);      // 血槽右肩
  pts.push([ht * 0.86, hw * 0.72]);
  pts.push([ht * 0.3, zEdge]);              // 刃缘
  pts.push([-ht * 0.3, zEdge]);
  pts.push([-ht * 0.86, hw * 0.72]);
  pts.push([-(ht - f), -hw + hw * 0.58]);
  pts.push([-(ht - f), -hw + hw * 0.32]);
  pts.push([-ht, -hw + hw * 0.2]);
  pts.push([-ht * 0.9, -hw + hw * 0.08]);
  return pts;
}

/**
 * makeBlade —— 剑身。真实的宽度曲线 + 厚度收窄 + 血槽 + 研磨线。
 * 返回带 uv 的 BufferGeometry，尖端在 +Y。
 * opts:
 *   len/width/thick        尺寸
 *   profile                宽度随 t 的变化 [[t, ratio]...]
 *   fuller                 血槽深度（0 = 无）
 *   fullerStart/End        血槽起止 t（0~1）
 *   curve                  刃身整体弯曲（沿 +Z，军刀用）
 *   curveTip               尖端额外上翘（kilij 用）
 *   ridge                  剑脊（0=平，1=明显脊线）
 *   doubleEdge             双刃（截面收在两侧）
 */
export function makeBlade({
  len = 1.0,
  width = 0.055,
  thick = 0.008,
  profile = [[0, 1], [0.12, 0.985], [0.45, 0.9], [0.72, 0.78], [0.9, 0.56], [0.985, 0.3], [1, 0.02]],
  fuller = 0.55,
  fullerStart = 0.03,
  fullerEnd = 0.6,
  curve = 0,
  curveTip = 0,
  doubleEdge = false,
  segments = 30,
  widthSegs = 9,
  ridge = 0.3,
  shade,
  uvRepeat = [1, 3],
} = {}) {
  const nS = widthSegs * 2 + 4;
  const verts = [], normals = [], uvs = [], sh = [], indices = [];
  const v = new THREE.Vector3();

  const widthAt = (t) => {
    let i = 0;
    while (i < profile.length - 2 && t > profile[i + 1][0]) i++;
    const [t0, w0] = profile[i], [t1, w1] = profile[i + 1];
    const u = clamp((t - t0) / ((t1 - t0) || 1), 0, 1);
    return lerp(w0, w1, u * u * (3 - 2 * u));
  };
  const zOff = (t) => curve * len * Math.pow(t, 1.35) + curveTip * len * Math.pow(t, 7);

  // 截面参数（每圈）：
  // x = 厚度方向，z = 刃宽方向（+z 刃口，-z 刃背）
  const ringAt = (t) => {
    const w = width * widthAt(t) * 0.5;
    const th = thick * (1 - 0.6 * Math.pow(t, 1.8));
    const fk = (t > fullerStart && t < fullerEnd)
      ? fuller * smooth((t - fullerStart) / 0.08) * (1 - smooth((t - fullerEnd + 0.09) / 0.09))
      : 0;
    const f = th * 0.5 * 0.85 * fk;   // 血槽深度（从表面向内）
    const zc = zOff(t);
    const pts = [];
    const add = (x, z, nx, nz) => pts.push({ x, z: z + zc, nx, nz });
    // 从 -x 侧面下方绕到 +z 刃口再到 +x 侧面
    const edgeZ = w * (doubleEdge ? 1 : 1);
    // 刃背
    add(0, -w - w * 0.06, 0, -1);
    add(th * 0.9, -w - w * 0.02, 1, -0.2);
    add(th, -w + w * 0.14, 1, 0);
    // 血槽：向内凹
    add(th - f, -w + w * 0.30, 1, 0);
    add(th - f, w * (ridge > 0.5 ? 0.18 : 0.34), 1, 0);
    add(th - f * 0.55, w * 0.6, 1, 0.15);
    // 研磨面
    add(th * 0.8, w * 0.86, 1 - 0.35, 0.75);
    add(th * 0.22, edgeZ, 0.9, 0.45);
    add(-th * 0.22, edgeZ, -0.9, 0.45);
    add(-th * 0.8, w * 0.86, -(1 - 0.35), 0.75);
    add(-(th - f * 0.55), w * 0.6, -1, 0.15);
    add(-(th - f), w * (ridge > 0.5 ? 0.18 : 0.34), -1, 0);
    add(-(th - f), -w + w * 0.30, -1, 0);
    add(-th, -w + w * 0.14, -1, 0);
    add(-th * 0.9, -w - w * 0.02, -1, -0.2);
    return pts;
  };

  const rings = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const ring = ringAt(t);
    const pts = [];
    for (let j = 0; j < ring.length; j++) {
      const p = ring[j];
      // 尖端收平
      const tipK = t > 0.97 ? clamp(1 - (t - 0.97) / 0.03, 0, 1) : 1;
      const x = p.x * tipK;
      const z = (p.z - zOff(t)) * tipK + zOff(t);
      // 表面起伏
      let s = 1;
      const zRel = (p.z - zOff(t)) / Math.max(width * widthAt(t) * 0.5, 1e-6);
      // 血槽暗带
      if (Math.abs(zRel) < 0.62 && Math.abs(zRel) > 0.12) s *= 1 - 0.12 * fk;
      // 研磨线（刃口亮带）
      if (zRel > 0.8) s *= 1.16;
      // 根部加深（被护手/吞口压住的阴影）
      s *= 0.9 + 0.1 * smooth(t * 8);
      // 锤打纹理
      if (shade) s *= shade(v.set(x, len * t, z), _v2.set(p.nx, 0, p.nz), t);
      pts.push({ x, y: len * t, z, nx: p.nx, ny: 0, nz: p.nz, s });
    }
    rings.push(pts);
  }

  const pushV = (p, u, vv) => { verts.push(p.x, p.y, p.z); normals.push(p.nx, p.ny, p.nz); uvs.push(u, vv); sh.push(p.s); return verts.length / 3 - 1; };
  const idxRings = [];
  for (let i = 0; i <= segments; i++) {
    const row = [];
    const t = i / segments;
    for (let j = 0; j < rings[i].length; j++) {
      row.push(pushV(rings[i][j], j / rings[i].length * uvRepeat[0], t * uvRepeat[1]));
    }
    idxRings.push(row);
  }
  for (let i = 0; i < segments; i++) {
    const n = rings[i].length;
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      indices.push(idxRings[i][j], idxRings[i][j2], idxRings[i + 1][j2], idxRings[i][j], idxRings[i + 1][j2], idxRings[i + 1][j]);
    }
  }
  // 根部封口
  const baseC = verts.length / 3;
  verts.push(0, 0, zOff(0)); normals.push(0, -1, 0); uvs.push(0.5, 0); sh.push(0.7);
  for (let j = 0; j < rings[0].length; j++) indices.push(baseC, idxRings[0][(j + 1) % rings[0].length], idxRings[0][j]);
  // 尖端封口
  const tipC = verts.length / 3;
  verts.push(0, len, zOff(1)); normals.push(0, 1, 0); uvs.push(0.5, uvRepeat[1]); sh.push(1.05);
  for (let j = 0; j < rings[segments].length; j++) indices.push(tipC, idxRings[segments][j], idxRings[segments][(j + 1) % rings[segments].length]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(sh, 1));
  g.setIndex(indices);
  return g;
}

/* ------------------------------------------------------- 随机表面起伏工具 */

/** 划痕：沿长度方向的细密划痕（aShade 微调 + 轻微位移可选） */
export function scratches(seed, density = 1, strength = 0.06) {
  const rnd = rand(seed);
  const lines = [];
  const n = Math.floor(28 * density);
  for (let i = 0; i < n; i++) {
    lines.push({ u: rnd(), v: rnd(), len: 0.15 + rnd() * 0.6, off: (rnd() - 0.5) * 0.02, w: 0.004 + rnd() * 0.01 });
  }
  return (v) => {
    let s = 1;
    for (const l of lines) {
      const du = Math.abs(v.z - l.off) * 6;
      const dv = v.y - l.v;
      if (du < l.w && dv > 0 && dv < l.len) s *= 1 - strength;
    }
    return s;
  };
}
