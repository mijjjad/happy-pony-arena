/* =============================================================================
 * heads.js — 非剑类刀头：斧、镰、矛、偃月刀、锤、狼牙棒、环刃
 * -----------------------------------------------------------------------------
 * 全部按真实器型建模：
 *   斧：对称挥砍斧 / 胡须斧（bearded）/ 丹麦长斧（Dane axe）
 *   镰：农夫镰 / 战镰（scythe）
 *   矛：叶形矛头 / 倒钩矛 / 三叉戟
 *   偃月刀：宽弧刃 + 背钩 + 血槽
 *   锤：战锤（war hammer）/ 晨星（morning star）
 * ========================================================================== */
import * as THREE from 'three';
import { PartBuilder, extrudeY, lathe, torus, ellipsoid, box, tube, pathTube, sweep, shadeGeo, lerp, clamp, smooth, mergeGeos } from './cg.js';

/* ---------------------------------------------------------- 表面浮雕件 */

/**
 * petalRelief —— 五瓣花（樱花）薄浮雕，贴在护手/柄首/刃面上。
 * 用 5 个小椭圆瓣 + 中心圆构成，厚度约 0.6mm，金属材质。
 * 返回一个 geometry（调用方用 PartBuilder 加进去）。
 */
export function petalRelief({ r = 0.008, thickness = 0.0008, petals = 5, cx = 0, cz = 0, rot = 0 } = {}) {
  const geos = [];
  for (let i = 0; i < petals; i++) {
    const a = rot + (i / petals) * Math.PI * 2;
    const px = cx + Math.cos(a) * r * 0.62;
    const pz = cz + Math.sin(a) * r * 0.62;
    const g = new THREE.SphereGeometry(1, 8, 6);
    g.scale(r * 0.42, thickness, r * 0.62);
    g.rotateY(-a);
    g.translate(px, 0, pz);
    geos.push(g);
  }
  const c = new THREE.SphereGeometry(1, 8, 4);
  c.scale(r * 0.18, thickness, r * 0.18);
  c.translate(cx, 0, cz);
  geos.push(c);
  return mergeGeos(geos);
}

/**
 * sakuraTsuga —— 樱花形镡（tsuba）：六瓣樱花的盘面 + 中心开孔 + 金线。
 * 返回 parts
 */
export function sakuraTsuba({ y = 0.30, R = 0.042, mat = 'iron', rimMat = 'gold', thickness = 0.0055 } = {}) {
  const parts = [];
  // 花瓣轮廓：5 深瓣
  const shape2d = [];
  const N = 60;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    // 每 72° 一个瓣，瓣尖稍微外凸
    const lobe = Math.cos(a * 5);
    const rr = R * (0.86 + 0.14 * Math.pow(0.5 + 0.5 * lobe, 0.8));
    shape2d.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const disc = extrudeY(shape2d, { y0: -thickness / 2, y1: thickness / 2 });
  disc.rotateX(-Math.PI / 2);
  disc.translate(0, y, 0);
  const g = new PartBuilder('tsuba', mat);
  g.add(disc);
  // 中央垫片
  g.add(lathe([[R * 0.24, 0], [R * 0.28, 0.0008], [R * 0.28, 0.0022], [R * 0.24, 0.003]], { segments: 14, pos: [0, y - thickness / 2 - 0.0022, 0] }));
  g.add(lathe([[R * 0.24, 0], [R * 0.28, 0.0008], [R * 0.28, 0.0022], [R * 0.24, 0.003]], { segments: 14, pos: [0, y + thickness / 2, 0] }));
  parts.push(g);
  if (rimMat) {
    const rim = new PartBuilder('tsuba-rim', rimMat);
    const ring = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const lobe = Math.cos(a * 5);
      const rr = R * (0.86 + 0.14 * Math.pow(0.5 + 0.5 * lobe, 0.8)) * 0.995;
      ring.push({ x: Math.cos(a) * rr, y: y + thickness * 0.1, z: Math.sin(a) * rr });
    }
    rim.add(pathTube(ring, 0.0013, { sides: 4 }));
    // 盘面上的 5 朵小樱花浮雕（金色）
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const px = Math.cos(a) * R * 0.62;
      const pz = Math.sin(a) * R * 0.62;
      const rg = petalRelief({ r: R * 0.16, thickness: 0.0006, cx: px, cz: pz, rot: a });
      rg.rotateX(-Math.PI / 2);
      rg.translate(0, y + thickness / 2 + 0.0007, 0);
      rim.add(rg);
    }
    parts.push(rim);
  }
  return parts;
}

/* ---------------------------------------------------------- 通用板件头部 */

/**
 * profileHead —— 任意“板件”类刀头（斧/矛/偃月刀/镰/戈/斩马刀）的通用实体构造。
 *
 * 概念：刀头 = 两条边界曲线之间的曲面片，加厚度。
 *   inner(t) → {y, z}   内侧边界（贴柄/脊线）
 *   outer(t) → {y, z}   外侧边界（刃口）
 *   t ∈ [0,1] 从根部到尖端（或从上到下）
 *   thick(t,u)          厚度函数（u: 0=inner,1=outer）
 *
 * 生成：前面(+X) + 背面(-X) + 四条边界上的“边框墙”，是完全闭合的实体，
 * 近看不会有透视漏洞。刃口处厚度收到 0.0012，形成磨出来的锋。
 *
 * 返回 { geo, edgeCurve }（edgeCurve 在模型坐标，刃口位置）
 */
export function profileHead({
  inner, outer, rows = 24, cols = 8,
  thick = 0.012, edgeThick = 0.0012, bulge = 0.35, shadeFn = null,
  samples = 48,
} = {}) {
  const nu = rows, nv = cols;
  const grid = [];   // grid[r][c] = {y,z,t,u}
  for (let r = 0; r <= nu; r++) {
    const t = r / nu;
    const a = inner(t), b = outer(t);
    const row = [];
    for (let c = 0; c <= nv; c++) {
      const u = c / nv;
      // 稍微弯曲：中间略鼓，沿 y 方向
      row.push({
        y: lerp(a.y, b.y, u),
        z: lerp(a.z, b.z, u),
        t, u,
      });
    }
    grid.push(row);
  }
  const halfT = (t, u) => {
    const k = Math.pow(1 - u, 1.0);       // 内侧厚、刃口薄
    const edge = edgeThick * 0.5;
    const center = thick * 0.5 * (0.55 + 0.45 * Math.pow(1 - Math.abs(u - 0.55) / 0.55, 2));
    return lerp(edge, center, k);
  };
  const verts = [], normals = [], uvs = [], sh = [], indices = [];
  const push = (x, y, z, nx, ny, nz, u, v, s) => {
    verts.push(x, y, z); normals.push(nx, ny, nz); uvs.push(u, v); sh.push(s ?? 1);
    return verts.length / 3 - 1;
  };
  // 两面
  const front = [], back = [];
  for (let r = 0; r <= nu; r++) {
    const fr = [], br = [];
    for (let c = 0; c <= nv; c++) {
      const g = grid[r][c];
      const ht = halfT(g.t, g.u);
      const s = shadeFn ? shadeFn(g.y, g.z, g.t, g.u) : (1 - 0.10 * (1 - g.u) + (g.u > 0.94 ? 0.14 : 0));
      // 法线留给 computeVertexNormals 计算：写死 ±X 会让斜置的斧刃面变成一块死白板
      fr.push(push(ht, g.y, g.z, 0, 0, 0, g.z * 3, g.y * 3, s));
      br.push(push(-ht, g.y, g.z, 0, 0, 0, g.z * 3, g.y * 3, s));
    }
    front.push(fr); back.push(br);
  }
  for (let r = 0; r < nu; r++) {
    for (let c = 0; c < nv; c++) {
      const a = front[r][c], b = front[r][c + 1], d = front[r + 1][c + 1], e = front[r + 1][c];
      indices.push(a, b, d, a, d, e);
      const a2 = back[r][c], b2 = back[r][c + 1], d2 = back[r + 1][c + 1], e2 = back[r + 1][c];
      indices.push(a2, d2, b2, a2, e2, d2);
    }
  }
  // 四条边界的“边框墙”：把前后两面连起来（闭合实体）
  const rim = (listA, listB, flip) => {
    for (let i = 0; i < listA.length - 1; i++) {
      const a = listA[i], b = listA[i + 1], c = listB[i + 1], d = listB[i];
      if (flip) indices.push(a, c, b, a, d, c);
      else indices.push(a, b, c, a, c, d);
    }
  };
  // 刃口（u=1 那条边）
  const edgeFront = grid.map((row, r) => front[r][nv]);
  const edgeBack = grid.map((row, r) => back[r][nv]);
  rim(edgeFront, edgeBack, false);
  // 内侧（u=0）
  const inFront = grid.map((row, r) => front[r][0]);
  const inBack = grid.map((row, r) => back[r][0]);
  rim(inFront, inBack, true);
  // 两个侧面（t=0 / t=1）
  rim(front[0], back[0], true);
  rim(front[nu], back[nu], false);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(sh, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  // 刃线
  const edgeCurve = [];
  for (let r = 0; r <= samples; r++) {
    const t = r / samples;
    const o = outer(t);
    edgeCurve.push(new THREE.Vector3(0, o.y, o.z));
  }
  return { geo: g, edgeCurve };
}

/* --------------------------------------------------------------- 斧 */

/**
 * 斧头：在 XY 平面画轮廓，沿 Z 方向挤出，再按“从刃口向内加厚”的方式
 * 做楔形截面（真实斧头：刃口极薄，靠近柄孔处最厚）。
 *
 * outline 用 (x, y) 描述，x = 沿刃方向（正 = 刃口），y = 上下。
 * 内部切两层截面：外缘（刃口，薄）+ 内缘（厚），做成“透镜楔”。
 */
function wedgeHead({ outlineThickness, yCenter = 0, xOffset = 0, segments = 10 }) {
  // outlineThickness: fn(u) → {x, y, halfThick}
  const rings = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    rings.push(outlineThickness(u));
  }
  return rings;
}

/**
 * beardedAxeHead —— 维京胡须斧
 * 刃口从顶部向前下弯，最下端的“胡须”垂到柄孔以下；
 * 底边向内凹出缺口（勾盾用），这是胡须斧的识别特征。
 */
export function beardedAxeHead({ y0 = 0.93, height = 0.30, reach = 0.145, thick = 0.046, eye = 0.0, topCut = 0.0 } = {}) {
  /* 真正的战斧是楔形：斧眼附近最厚，往刃口收薄，两面微微内凹。
     直接自己写网格，不经过 profileHead（那边的顶点分布是按 u 均匀铺的，
     再做厚度重分布会把面法线搞坏、整片变成死白板）。 */
  const yTop = y0 + height;
  const yBot = y0 - height * 0.18;
  const ROWS = 26, COLS = 12;
  const outer = (t) => {
    // topCut > 0 时，刃线从斧顶外沿起弧（真正的斧头刃口是卷到顶部拐角的），
    // 而不是从顶部内侧斜插下来 —— 否则顶上会留下一段平边，看着像铲子。
    const y = lerp(yTop, yBot, t) + topCut * Math.pow(1 - t, 2.2) * 0.55;
    const z = reach * (0.34 + 0.66 * Math.sin(Math.pow(t, 0.62) * Math.PI * 0.82) + 0.06 * (1 - t))
      + topCut * Math.pow(1 - t, 1.6);
    return { y, z };
  };
  const inner = (t) => {
    const y = lerp(yTop - 0.004, yBot + 0.095, t);
    return { y, z: -0.026 };
  };
  const verts = [], uvs = [], shs = [], idx = [];
  const push = (x, y, z, u, v, s) => {
    verts.push(x, y, z); uvs.push(u, v); shs.push(s);
    return verts.length / 3 - 1;
  };
  const gridF = [], gridB = [];
  for (let r = 0; r <= ROWS; r++) {
    const t = r / ROWS;
    const a = inner(t), b = outer(t);
    const rowF = [], rowB = [];
    for (let c = 0; c <= COLS; c++) {
      const u = c / COLS;
      const y = lerp(a.y, b.y, u);
      const z = lerp(a.z, b.z, u);
      // 厚度剖面：斧眼(u=0) 最厚 → 刃口(u=1) 极薄；中间略鼓（斧面外凸）
      const hump = Math.sin(Math.pow(u, 0.8) * Math.PI);
      const th = Math.max(0.0009, thick * 0.5 * Math.pow(1 - u, 1.5) * (0.45 + 0.55 * hump));
      const hammer = Math.sin(y * 210 + z * 130) * Math.sin(z * 190 - y * 90) * 0.05;
      const s = 0.72 - 0.20 * (1 - u) + hammer + (u > 0.90 ? 0.22 : 0);
      rowF.push(push(th, y, z, u, t, s));
      rowB.push(push(-th, y, z, u, t, s));
    }
    gridF.push(rowF); gridB.push(rowB);
  }
  const quad = (a1, b1, c1, d1) => idx.push(a1, b1, c1, a1, c1, d1);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      quad(gridF[r][c], gridF[r][c + 1], gridF[r + 1][c + 1], gridF[r + 1][c]);
      quad(gridB[r][c], gridB[r + 1][c], gridB[r + 1][c + 1], gridB[r][c + 1]);
    }
  }
  const wall = (A, B, flip) => {
    for (let i = 0; i < A.length - 1; i++) {
      if (flip) idx.push(A[i], B[i + 1], A[i + 1], A[i], B[i], B[i + 1]);
      else idx.push(A[i], A[i + 1], B[i + 1], A[i], B[i + 1], B[i]);
    }
  };
  wall(gridF.map((r) => r[COLS]), gridB.map((r) => r[COLS]), false);
  wall(gridF.map((r) => r[0]), gridB.map((r) => r[0]), true);
  wall(gridF[0], gridB[0], true);
  wall(gridF[ROWS], gridB[ROWS], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(verts.length), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(shs, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const edgeCurve = [];
  for (let r = 0; r <= ROWS; r++) {
    const t = r / ROWS;
    const b = outer(t);
    edgeCurve.push(new THREE.Vector3(0, b.y, b.z));
  }
  return { geo: g, edgeCurve };
}

/** 对称战斧（简单弧刃，双面） */
export function warAxeHead({ y0 = 0.92, height = 0.22, reach = 0.13, thick = 0.032 } = {}) {
  const verts = [], normals = [], uvs = [], sh = [], indices = [];
  const ROWS = 18, COLS = 9;
  const rings = [];
  for (let r = 0; r <= ROWS; r++) {
    const t = r / ROWS;
    const a = (t - 0.5) * 2; // -1..1
    const y = y0 + height * (0.5 + a * 0.5);
    const x = reach * Math.cos(a * Math.PI * 0.48);
    const row = [];
    for (let c = 0; c <= COLS; c++) {
      const u = c / COLS;
      row.push({ x: lerp(0.014, x, u), y, halfT: thick * 0.5 * (1 - Math.pow(u, 0.6)) + 0.0015, u, t });
    }
    rings.push(row);
  }
  const push = (p, sx) => {
    verts.push(p.x, p.y, sx * p.halfT);
    normals.push(0, 0, sx > 0 ? 1 : -1);
    uvs.push(p.x * 4, p.y * 4);
    sh.push(1 - 0.1 * (1 - p.u) + (p.u > 0.9 ? 0.12 : 0));
    return verts.length / 3 - 1;
  };
  const idx = [];
  for (let r = 0; r <= ROWS; r++) {
    const row = [];
    for (let c = 0; c <= COLS; c++) row.push(push(rings[r][c], 1));
    for (let c = COLS; c >= 0; c--) row.push(push(rings[r][c], -1));
    idx.push(row);
  }
  const nC = idx[0].length;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < nC; c++) {
      const c2 = (c + 1) % nC;
      indices.push(idx[r][c], idx[r][c2], idx[r + 1][c2], idx[r][c], idx[r + 1][c2], idx[r + 1][c]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(sh, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  const edge = [];
  for (let r = 0; r <= ROWS; r++) {
    const t = r / ROWS, a = (t - 0.5) * 2;
    edge.push(new THREE.Vector3(0, y0 + height * (0.5 + a * 0.5), reach * Math.cos(a * Math.PI * 0.48)));
  }
  return { geo: g, edgeCurve: edge };
}

/* --------------------------------------------------------------- 镰 */

/** 战镰：一条长长的弧形刃，接在长柄侧面 */

/**
 * ribbonBlade —— 平面内的弯刃（镰/钩/弯刀/khopesh/falx/骨镰/双头刃）
 * 中心线由 centerline(t) 给出（t:0→1，返回 {y,z}），刃沿这条线向两侧展开：
 *   - 负侧 = 刀背（wIn），正侧 = 刃口（wOut），宽度单位米
 *   - 宽度方向 = 中心线在 YZ 平面内的法向（自动计算，不会自交）
 * 返回 { geo, edgeCurve, curve }
 */
export function ribbonBlade({
  centerline,
  wIn = (t) => lerp(0.028, 0.004, t),
  wOut = (t) => lerp(0.075, 0.002, Math.pow(t, 0.8)),
  thick = 0.011, rows = 48, cols = 8, shadeFn = null, xOffset = 0,
} = {}) {
  if (!centerline) throw new Error('ribbonBlade: centerline required');
  const verts = [], norms = [], uvs = [], shs = [], idx = [];
  const push = (x, y, z, nx, s) => {
    verts.push(x, y, z); norms.push(nx, 0, 0); uvs.push(z * 3, y * 3); shs.push(s);
    return verts.length / 3 - 1;
  };
  // 采样中心线并计算法向
  const pts = [];
  for (let r = 0; r <= rows; r++) pts.push(centerline(r / rows));
  const nrm = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(rows, i + 1)];
    const ty = b.y - a.y, tz = b.z - a.z;
    const L = Math.hypot(ty, tz) || 1;
    // 法向 = 切向逆时针旋转 90°（保证指向 +Z 一侧 = 刃口侧）
    return { y: -tz / L, z: ty / L };
  });
  const gridF = [], gridB = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const p = pts[r], n = nrm[r];
    const wi = wIn(t), wo = wOut(t);
    const rowF = [], rowB = [];
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const off = lerp(-wi, wo, u);
      const yy = p.y + n.y * off;
      const zz = p.z + n.z * off;
      const th = (thick * (1 - Math.pow(u, 1.7) * 0.95) * (1 - 0.30 * t)) + 0.0009;
      const sh = shadeFn ? shadeFn(t, u) : (1 - 0.08 * (1 - u) + (u > 0.9 ? 0.16 : 0) + Math.sin(t * 30) * 0.03);
      rowF.push(push(xOffset + th * 0.5, yy, zz, 1, sh));
      rowB.push(push(xOffset - th * 0.5, yy, zz, -1, sh));
    }
    gridF.push(rowF); gridB.push(rowB);
  }
  const quad = (a, b, c2, d) => idx.push(a, b, c2, a, c2, d);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      quad(gridF[r][c], gridF[r][c + 1], gridF[r + 1][c + 1], gridF[r + 1][c]);
      quad(gridB[r][c], gridB[r + 1][c], gridB[r + 1][c + 1], gridB[r][c + 1]);
    }
  }
  const wall = (A, B, flip) => {
    for (let i = 0; i < A.length - 1; i++) {
      if (flip) idx.push(A[i], B[i + 1], A[i + 1], A[i], B[i], B[i + 1]);
      else idx.push(A[i], A[i + 1], B[i + 1], A[i], B[i + 1], B[i]);
    }
  };
  wall(gridF.map((r) => r[cols]), gridB.map((r) => r[cols]), false);
  wall(gridF.map((r) => r[0]), gridB.map((r) => r[0]), true);
  wall(gridF[0], gridB[0], true);
  wall(gridF[rows], gridB[rows], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(shs, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const edge = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const p = pts[r], n = nrm[r];
    const wo = wOut(t);
    edge.push(new THREE.Vector3(xOffset, p.y + n.y * wo, p.z + n.z * wo));
  }
  const curve = pts.map((p) => new THREE.Vector3(xOffset, p.y, p.z));
  return { geo: g, edgeCurve: edge, curve };
}

/** 战镰刃（竖装到长柄顶端） */
export function scytheHead({ len = 0.95, y0 = 1.2, curve = 0.55, width = 0.055, thick = 0.007 } = {}) {
  const head = ribbonBlade({
    centerline: (t) => ({
      y: y0 + len * (0.72 * t + 0.06 * Math.cos(t * Math.PI)),
      z: 0.0 + len * curve * Math.pow(t, 2.4) * 0.85,
    }),
    wIn: (t) => lerp(width * 0.55, 0.004, Math.pow(t, 0.8)),
    wOut: (t) => lerp(width * 0.30, width * 1.10, Math.sin(Math.pow(t, 0.75) * Math.PI)) * (t > 0.93 ? (1 - t) / 0.07 : 1) + 0.002,
    thick: thick * 1.9, rows: 40, cols: 8,
    shadeFn: (t, u) => 1 - 0.10 * (1 - u) + (u > 0.88 ? 0.16 : 0),
  });
  return { geo: head.geo, edgeCurve: head.edgeCurve };
}

/** 短柄战镰（war sickle / kama） */
export function sickleHead({ y0 = 0.42, len = 0.30, hook = 0.16, width = 0.05, thick = 0.006 } = {}) {
  const head = ribbonBlade({
    y0: y0 + 0.01, z0: 0.0, R: len * 0.75, sweep: 1.55, concave: +1,
    wIn: (t) => lerp(width * 0.5, 0.003, Math.pow(t, 0.6)),
    wOut: (t) => lerp(width * 1.3, 0.002, Math.pow(t, 0.8)),
    thick: thick * 2.1, rows: 28, cols: 8,
    shadeFn: (t, u) => 1 - 0.08 * (1 - u) + (u > 0.88 ? 0.13 : 0),
  });
  return { geo: head.geo, edgeCurve: head.edgeCurve };
}

/** 叶形矛头（带中脊） */
export function spearHead({ y0 = 1.5, len = 0.34, width = 0.055, thick = 0.014, socket = true } = {}) {
  const head = ribbonBlade({
    centerline: (t) => ({ y: y0 + len * t, z: 0 }),
    wIn: (t) => width * 0.5 * Math.sin(Math.pow(t, 0.7) * Math.PI) * (t > 0.93 ? (1 - t) / 0.07 : 1) + 0.0012,
    wOut: (t) => width * 0.5 * Math.sin(Math.pow(t, 0.7) * Math.PI) * (t > 0.93 ? (1 - t) / 0.07 : 1) + 0.0012,
    thick, rows: 26, cols: 8,
    shadeFn: (t, u) => 1 - 0.05 * (1 - u) + (u > 0.9 ? 0.08 : 0),
  });
  // 中脊（一条凸起的棱，让矛头在光下有筋）
  const ridge = new PartBuilder('ridge', 'blade');
  ridge.add(tube([0, y0 + len * 0.02, 0.0], [0, y0 + len * 0.88, 0], thick * 0.55, { r2: 0.0018, segments: 6 }));
  const geo = mergeGeos([head.geo, ridge.build()]);
  const parts = [];
  if (socket) {
    const sock = new PartBuilder('socket', 'brass');
    sock.add(lathe([[0.019, 0], [0.023, 0.01], [0.021, 0.055], [0.016, 0.075]], { segments: 12, pos: [0, y0 - 0.075, 0] }));
    parts.push(sock);
  }
  return { geo, parts, edgeCurve: head.edgeCurve };
}

/** 偃月刀（关刀）：宽弧刃 + 背钩 */
export function guandaoHead({ y0 = 1.55, len = 0.72, width = 0.115, thick = 0.010 } = {}) {
  const rows = 34, cols = 9;
  const verts = [], norms = [], uvs = [], sh = [], indices = [];
  const push = (x, y, z, s) => {
    verts.push(x, y, z); norms.push(0, 0, 0); uvs.push(z * 4, y * 4); sh.push(s);
    return verts.length / 3 - 1;
  };
  const yAt = (t) => y0 + t * len;
  // 刃宽（z 方向），中段最宽、尖端收尖
  const wAt = (t) => width * (0.16 + 1.0 * Math.sin(Math.pow(t, 0.5) * Math.PI * 0.98)) * (t > 0.94 ? (1 - t) / 0.06 : 1);
  const backAt = (t) => -width * (0.10 + 0.18 * Math.sin(t * Math.PI * 0.9));
  const gridF = [], gridB = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const w = wAt(t), b = backAt(t);
    const th = Math.max(0.0016, Math.min(thick, (w - b) * 0.34) * (0.85 - 0.5 * t));
    const rowF = [], rowB = [];
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const z = lerp(b, w, u);
      const tt = th * (1 - Math.pow(u, 3.2) * 0.95);
      const s = 1 - 0.10 * (1 - u) + (u > 0.88 ? 0.16 : 0) + Math.sin(t * 22) * 0.03;
      rowF.push(push(tt * 0.5, yAt(t), z, s));
      rowB.push(push(-tt * 0.5, yAt(t), z, s));
    }
    gridF.push(rowF); gridB.push(rowB);
  }
  const quad = (a, b, c2, d) => indices.push(a, b, c2, a, c2, d);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      quad(gridF[r][c], gridF[r][c + 1], gridF[r + 1][c + 1], gridF[r + 1][c]);
      quad(gridB[r][c], gridB[r + 1][c], gridB[r + 1][c + 1], gridB[r][c + 1]);
    }
  }
  const rim = (A, B, flip) => {
    for (let i = 0; i < A.length - 1; i++) {
      if (flip) indices.push(A[i], B[i + 1], A[i + 1], A[i], B[i], B[i + 1]);
      else indices.push(A[i], A[i + 1], B[i + 1], A[i], B[i + 1], B[i]);
    }
  };
  rim(gridF.map((r) => r[cols]), gridB.map((r) => r[cols]), false);
  rim(gridF.map((r) => r[0]), gridB.map((r) => r[0]), true);
  rim(gridF[0], gridB[0], true);
  rim(gridF[rows], gridB[rows], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(sh, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  const edgeCurve = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    edgeCurve.push(new THREE.Vector3(0, yAt(t), wAt(t)));
  }
  return { geo: g, edgeCurve };
}

/** 战锤头（方头 + 锤尖） */
export function warHammerHead({ y0 = 0.9, w = 0.09, h = 0.075, d = 0.075, spike = 0.09 } = {}) {
  const p = new PartBuilder('hammer', 'iron');
  p.add(box(w, h, d, { segments: 2, bevel: 0.007, pos: [0, y0, 0] }));
  p.add(box(w * 1.06, h * 1.06, 0.014, { pos: [0, y0, d / 2 + 0.005] }));
  p.add(box(w * 1.06, h * 1.06, 0.014, { pos: [0, y0, -d / 2 - 0.005] }));
  p.add(lathe([[0.024, 0], [0.018, 0.03], [0.010, 0.06], [0, spike]], { segments: 8, pos: [0, y0 + h * 0.5, 0] }));
  return { geo: p.build(), parts: [p] };
}

/** 晨星（morning star）：球形锤头 + 锥刺 */
export function morningStarHead({ y0 = 1.0, r = 0.055, spikes = 14, spikeLen = 0.05 } = {}) {
  const p = new PartBuilder('mace', 'iron');
  p.add(ellipsoid(r, r * 1.05, r, { pos: [0, y0, 0], w: 16, h: 12 }));
  for (let i = 0; i < spikes; i++) {
    const phi = Math.acos(1 - 2 * (i + 0.5) / spikes);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const dx = Math.sin(phi) * Math.cos(theta), dy = Math.cos(phi), dz = Math.sin(phi) * Math.sin(theta);
    const base = [dx * r, y0 + dy * r, dz * r];
    const tip = [dx * (r + spikeLen), y0 + dy * (r + spikeLen), dz * (r + spikeLen)];
    p.add(tube(base, tip, 0.010, { r2: 0.0015, segments: 5 }));
  }
  return { parts: [p], geo: p.build() };
}

/** 狼牙棒（kanabo）：长六棱木棒 + 铁钉 */
export function kanaboHead({ y0 = 0.9, y1 = 1.35, r = 0.035 } = {}) {
  const p = new PartBuilder('kanabo', 'iron');
  p.add(lathe([
    [r * 0.62, 0], [r * 0.86, 0.06], [r, (y1 - y0) * 0.35], [r * 1.08, (y1 - y0) * 0.75], [r * 0.92, y1 - y0],
  ], { segments: 6, pos: [0, y0, 0], flat: true }));
  // 螺旋分布的钉
  const N = 42;
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const yy = y0 + 0.05 + t * (y1 - y0 - 0.09);
    const a = t * Math.PI * 8.5;
    const rr = r * (0.92 + 0.16 * t);
    const base = [Math.cos(a) * rr, yy, Math.sin(a) * rr];
    const tip = [Math.cos(a) * (rr + 0.028), yy + 0.004, Math.sin(a) * (rr + 0.028)];
    p.add(tube(base, tip, 0.0085, { r2: 0.0012, segments: 4 }));
  }
  return { parts: [p], geo: p.build() };
}

/** 圆环刃（chakram）：扁平的“锋刃环” + 内圈辐条 */
export function chakramHead({ y0 = 0.25, R = 0.15, r = 0.02 } = {}) {
  const p = new PartBuilder('chakram', 'blade');
  // 主环：外缘极薄（刃），内缘厚（重量在环内侧）
  const N = 96;
  const verts = [], idx = [], uvs = [], shs = [];
  const push = (x, y, z, s) => { verts.push(x, y, z); uvs.push(z * 3, y * 3); shs.push(s); return verts.length / 3 - 1; };
  // 截面：内厚外薄的水滴形（沿半径方向），厚度沿 X
  const SECTION = [
    [-1.00, 0.10], [-0.72, 0.72], [-0.30, 1.00], [0.30, 0.82], [0.78, 0.34], [1.00, 0.02],
  ];
  const ringOut = R, ringIn = R * 0.80;
  const gridF = [], gridB = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const rowF = [], rowB = [];
    for (let c = 0; c < SECTION.length; c++) {
      const [u, hh] = SECTION[c];
      const rr = lerp(ringIn, ringOut, (u + 1) / 2);
      const th = hh * 0.009;
      const sh = 0.6 + 0.6 * hh;
      rowF.push(push(rr * Math.cos(a), y0 + rr * Math.sin(a), th * 0.5, sh));
      rowB.push(push(rr * Math.cos(a), y0 + rr * Math.sin(a), -th * 0.5, sh));
    }
    gridF.push(rowF); gridB.push(rowB);
  }
  const quad = (a, b, c2, d) => idx.push(a, b, c2, a, c2, d);
  for (let i = 0; i < N; i++) {
    for (let c = 0; c < SECTION.length - 1; c++) {
      quad(gridF[i][c], gridF[i][c + 1], gridF[i + 1][c + 1], gridF[i + 1][c]);
      quad(gridB[i][c], gridB[i + 1][c], gridB[i + 1][c + 1], gridB[i][c + 1]);
    }
  }
  const wall = (A, B, flip) => {
    for (let i = 0; i < A.length - 1; i++) {
      if (flip) idx.push(A[i], B[i + 1], A[i + 1], A[i], B[i], B[i + 1]);
      else idx.push(A[i], A[i + 1], B[i + 1], A[i], B[i + 1], B[i]);
    }
  };
  // 内缘 + 外缘各封一条带（环本身就是闭合的，不需要额外封口）
  wall(gridF.map((r2) => r2[0]), gridB.map((r2) => r2[0]), true);
  wall(gridF.map((r2) => r2[SECTION.length - 1]), gridB.map((r2) => r2[SECTION.length - 1]), false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(shs, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  p.add(g);
  return { geo: p.build(), parts: [p], edgeCurve: [] };
}

/** 钩镰枪（guandao 变种）：矛尖一侧加一个倒钩 */
export function hookedSpearHead({ y0 = 1.55, len = 0.34, width = 0.05, hook = 0.16 } = {}) {
  const spear = spearHead({ y0, len, width, thick: 0.014, socket: true });
  const h = ribbonBlade({
    centerline: (t) => ({
      y: y0 + len * 0.34 - hook * 0.55 * Math.pow(t, 1.8),
      z: 0.012 + hook * 0.75 * Math.pow(t, 0.85),
    }),
    wIn: (t) => lerp(0.012, 0.002, t),
    wOut: (t) => lerp(0.018, 0.002, Math.pow(t, 0.6)),
    thick: 0.012, rows: 22, cols: 6,
  });
  return { geo: mergeGeos([spear.geo, h.geo]), parts: spear.parts, edgeCurve: spear.edgeCurve };
}

/** 凤翅镏金镋：中央矛尖 + 两片凤翅横刃 */
export function phoenixForkHead({ y0 = 1.45, len = 0.4, wing = 0.22 } = {}) {
  const center = spearHead({ y0, len, width: 0.048, thick: 0.016, socket: true });
  const geos = [center.geo];
  for (const s of [-1, 1]) {
    const w = ribbonBlade({
      centerline: (t) => ({
        y: y0 + len * 0.42 + wing * 0.55 * Math.sin(Math.pow(t, 1.25) * Math.PI * 0.55) * s * s,
        z: 0.0,
        x: s * (0.02 + wing * t),
      }),
      wIn: (t) => lerp(0.014, 0.003, t),
      wOut: (t) => lerp(0.010, 0.002, t),
      thick: 0.010, rows: 20, cols: 6,
    });
    // 把 X 方向的横向展开补上（ribbonBlade 只在 YZ 平面）
    const gp = w.geo.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const yy = gp.getY(i);
      const t = clamp((yy - y0 - len * 0.42) / (wing * 0.55), -1, 1);
      gp.setX(i, s * (0.018 + wing * Math.abs(t) * 0.9));
    }
    w.geo.computeVertexNormals();
    geos.push(w.geo);
  }
  return { geo: mergeGeos(geos), parts: center.parts, edgeCurve: center.edgeCurve };
}
