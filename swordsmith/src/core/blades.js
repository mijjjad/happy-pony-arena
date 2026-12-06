/* =============================================================================
 * blades.js — 刃身生成器
 * -----------------------------------------------------------------------------
 * 冷兵器的灵魂在刃身截面。这里不画“一个扁片”，而是按真实截面放样：
 *
 *   shinogi  日本刀（镐造）：背厚，镐线（ridge）偏背侧，刃面平缓收向刃口
 *   diamond  双刃剑（骑士剑）：中脊，两面对称收锋
 *   fuller   带血槽的长剑：中脊 + 两侧凹槽
 *   saber    单刃弯刀：背厚刃薄，弧形刃线
 *   lenticular 透镜形（维京剑/弯刀）
 *   cleaver  宽背砍刀（kukri/砍刀）：背极厚，前重
 *
 * 生成方式：沿“脊线 spine”放样闭合截面环。脊线是 YZ 平面上的折线，
 * 支持直身、sori 弯、自定义弯（镰刀、弯刀）。
 * ========================================================================== */
import * as THREE from 'three';
import { smooth, lerp, clamp, shadeGeo, smoothstep } from './cg.js';

const TAU = Math.PI * 2;

/* ------------------------------------------------------------ 截面库 */

/** 单刃半截面：w 0=背 → 1=刃口；h 0..1 厚度比例 */
const HALF = {
  shinogi: [
    [0.000, 0.00],
    [0.006, 0.62],
    [0.020, 0.93],
    [0.060, 0.99],
    [0.300, 1.00],
    [0.520, 0.99],   // 镐线
    [0.580, 0.84],
    [0.740, 0.46],
    [0.900, 0.17],
    [1.000, 0.00],   // 刃口
  ],
  saber: [
    [0.000, 0.00],
    [0.010, 0.70],
    [0.030, 0.95],
    [0.100, 1.00],
    [0.420, 0.94],
    [0.620, 0.74],
    [0.800, 0.44],
    [0.930, 0.16],
    [1.000, 0.00],
  ],
  cleaver: [
    [0.000, 0.00],
    [0.008, 0.80],
    [0.030, 1.00],
    [0.120, 1.00],
    [0.500, 0.92],
    [0.760, 0.62],
    [0.900, 0.28],
    [1.000, 0.00],
  ],
  /** 双刃半截面：w 0.5=脊 → 1=刃口（0..0.5 由镜像补） */
  diamond: [
    [0.500, 1.00],
    [0.640, 0.86],
    [0.780, 0.62],
    [0.900, 0.32],
    [0.970, 0.12],
    [1.000, 0.00],
  ],
  fuller: [
    [0.500, 1.00],   // 剑脊
    [0.555, 0.94],
    [0.590, 0.70],   // 血槽下切
    [0.650, 0.62],   // 槽底
    [0.710, 0.64],
    [0.745, 0.74],   // 槽缘回升（双面血槽的真实剖面）
    [0.810, 0.56],
    [0.900, 0.28],
    [0.970, 0.09],
    [1.000, 0.00],   // 刃口
  ],
  lenticular: [
    [0.500, 1.00],
    [0.640, 0.90],
    [0.780, 0.66],
    [0.900, 0.36],
    [1.000, 0.00],
  ],
  broadFuller: [
    [0.500, 1.00],
    [0.560, 0.95],
    [0.590, 0.66],
    [0.700, 0.58],
    [0.780, 0.60],
    [0.820, 0.70],
    [0.890, 0.50],
    [0.960, 0.22],
    [1.000, 0.00],
  ],
};

/**
 * 构建闭合截面（顺时针从背中心绕过 +x 面到刃口，再沿 -x 面回到背中心）
 * 返回 [{w,h,nw,nh}]，nw/nh 为截面外法线。
 */
function buildSection(kind, { doubleEdge = false, edgeSharp = 1, backSharp = 0 } = {}) {
  let pts = [];
  if (doubleEdge) {
    const half = HALF[kind] || HALF.diamond;
    // 右半（从脊到下刃口）
    pts = half.map(([w, h]) => ({ w, h }));
    // 左半镜像
    for (let i = half.length - 2; i >= 0; i--) {
      const [w, h] = half[i];
      pts.push({ w: 1 - w, h: -h });
    }
    // 上刃口的另一个端点
    pts.unshift({ w: 0.0, h: 0 });
    pts = pts.filter((p, i, a) => i === 0 || Math.hypot(p.w - a[i - 1].w, p.h - a[i - 1].h) > 1e-6);
    // 去除重复的刃口点
    const cleaned = [];
    for (const p of pts) {
      if (cleaned.length && Math.abs(p.w - cleaned[cleaned.length - 1].w) < 1e-6 && Math.abs(p.h - cleaned[cleaned.length - 1].h) < 1e-6) continue;
      cleaned.push(p);
    }
    pts = cleaned;
  } else {
    const half = HALF[kind] || HALF.shinogi;
    // +x 面：背 → 刃
    for (const [w, h] of half) pts.push({ w, h });
    // -x 面：刃 → 背（不含两端）
    for (let i = half.length - 2; i >= 1; i--) pts.push({ w: half[i][0], h: -half[i][1] });
  }
  // 计算法线（闭合多边形，w→z，h→x）
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    let nw = (b.h - a.h), nh = -(b.w - a.w);
    const l = Math.hypot(nw, nh) || 1;
    out.push({ ...a, nw: nw / l, nh: nh / l });
  }
  return out;
}

/* ------------------------------------------------------------ 脊线 */

function makeSpine({ len, sori = 0, curvePow = 1.7, custom = null, segments = 36 }) {
  const pts = [];
  if (custom) {
    // custom: [[t, z], ...] 可以是非线性弯曲
    const sample = (t) => {
      for (let i = 0; i < custom.length - 1; i++) {
        const [t0, z0] = custom[i], [t1, z1] = custom[i + 1];
        if (t <= t1) {
          const u = (t - t0) / ((t1 - t0) || 1);
          return lerp(z0, z1, smooth(u));
        }
      }
      return custom[custom.length - 1][1];
    };
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      pts.push({ t, y: len * t, z: sample(t) });
    }
  } else {
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      pts.push({ t, y: len * t, z: -sori * Math.pow(t, curvePow) });
    }
  }
  // 切线（YZ 平面），用中心差分
  for (let i = 0; i <= segments; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(segments, i + 1)];
    const dy = b.y - a.y, dz = b.z - a.z;
    const l = Math.hypot(dy, dz) || 1;
    // 宽度方向：垂直于切线，指向刃口侧（+z 方向）
    pts[i].wy = -dz / l;
    pts[i].wz = dy / l;
  }
  return pts;
}

/**
 * bladeGeometry —— 核心放样函数
 *
 * opts:
 *  len          长度（m）
 *  width        根部最大刃宽（背到刃口，m）
 *  thickness    最大厚度（m）
 *  section      截面类型（见 HALF / 'diamond' 等）
 *  doubleEdge   双刃
 *  sori         弯曲量（m，负值向 -Z 弯；军刀可正可负）
 *  curvePow     弯曲幂次
 *  widthProfile [[t,ratio],...]  宽度随位置变化
 *  thickProfile [[t,ratio],...]  厚度随位置变化
 *  tipStart     t 从多少开始收尖
 *  segments
 *  edgeBias     刃口相对脊线的偏移（刃口弧线）
 *  shadeFn      额外的顶点色
 */
export function bladeGeometry({
  len = 0.9,
  width = 0.05,
  thickness = 0.008,
  section = 'shinogi',
  doubleEdge = false,
  sori = 0,
  curvePow = 1.7,
  widthProfile = [[0, 1], [0.1, 1.0], [0.55, 0.95], [0.8, 0.86], [0.93, 0.62], [1, 0.0]],
  thickProfile = [[0, 1], [0.15, 0.98], [0.6, 0.82], [0.85, 0.6], [1, 0.25]],
  tipStart = 0.94,
  segments = 40,
  customSpine = null,
  sectionScaleRoot = 0.86,
  shadeFn = null,
  uvRepeat = [1, 4],
  spineOffsetY = 0,
  baseY = 0,     // 刃根向下延伸（插进护手）
} = {}) {
  const sec = buildSection(section, { doubleEdge });
  const spine = makeSpine({ len, sori, curvePow, custom: customSpine, segments });
  const nS = sec.length;

  const sampleProfile = (prof, t) => {
    for (let i = 0; i < prof.length - 1; i++) {
      const [t0, v0] = prof[i], [t1, v1] = prof[i + 1];
      if (t <= t1) {
        const u = clamp((t - t0) / ((t1 - t0) || 1), 0, 1);
        return lerp(v0, v1, smooth(u));
      }
    }
    return prof[prof.length - 1][1];
  };

  const verts = [], normals = [], uvs = [], sh = [], indices = [];
  const rings = [];
  const v3 = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const sp = spine[i];
    const wRatio = sampleProfile(widthProfile, t);
    const tRatio = sampleProfile(thickProfile, t);
    const w = width * wRatio;
    const th = thickness * tRatio * (sectionScaleRoot + (1 - sectionScaleRoot) * clamp(t * 6, 0, 1));
    // 尖端收平
    const tipK = t > tipStart ? clamp(1 - (t - tipStart) / (1 - tipStart), 0, 1) : 1;
    const ring = [];
    for (let j = 0; j < nS; j++) {
      const s = sec[j];
      // 单刃：w 0=背 1=刃；双刃：同样 0=刃A 1=刃B
      const ww = (s.w - (doubleEdge ? 0.5 : 0)) * w;
      const hh = s.h * th * 0.5;
      const x = hh;
      const wy = sp.wy, wz = sp.wz;
      const px = x;
      const py = sp.y + wy * ww * tipK;
      const pz = sp.z + wz * ww * tipK;
      // 法线：截面法线映射到世界（宽度方向 = (0,wy,wz)，厚度方向 = X）
      const nx = s.nw;
      const ny = s.nh * wy;
      const nz = s.nh * wz;
      // 表面起伏
      let shadeVal = 1;
      // 刃口亮线
      const wNorm = s.w;
      const isEdge = (!doubleEdge && wNorm > 0.88) || (doubleEdge && (wNorm > 0.88 || wNorm < 0.12));
      if (isEdge) shadeVal *= 1.14;
      /* 血槽 / 镐线的明暗带。
         别用硬阈值：环与环之间采样点不一定落在带内，会让相邻环的值跳变，
         近看就是刃身中间一道锯齿状脏痕。用 smoothstep 做软过渡。 */
      if (section === 'fuller' || section === 'broadFuller') {
        const band = smoothstep(0.55, 0.62, wNorm) * (1 - smoothstep(0.70, 0.77, wNorm));
        shadeVal *= 1 - 0.14 * band * smoothstep(0.45, 0.75, Math.abs(s.h));
      }
      if (section === 'shinogi') {
        const ridge = Math.exp(-Math.pow((wNorm - 0.53) / 0.055, 2));
        shadeVal *= 1 + 0.08 * ridge;
      }
      // 根部暗
      shadeVal *= 0.92 + 0.08 * clamp(t * 10, 0, 1) + 0.03 * (1 - t);
      if (shadeFn) shadeVal *= shadeFn(v3.set(px, py, pz), t, wNorm);
      ring.push({ x: px, y: py + spineOffsetY, z: pz, nx, ny, nz, shade: shadeVal, w: wNorm });
    }
    rings.push(ring);
  }

  const pushRing = (ring, t) => {
    const row = [];
    for (let j = 0; j < ring.length; j++) {
      const p = ring[j];
      verts.push(p.x, p.y, p.z);
      const nl = Math.hypot(p.nx, p.ny, p.nz) || 1;
      normals.push(p.nx / nl, p.ny / nl, p.nz / nl);
      uvs.push(j / ring.length * uvRepeat[0], t * uvRepeat[1]);
      sh.push(p.shade);
      row.push(verts.length / 3 - 1);
    }
    return row;
  };

  const idxRows = [];
  for (let i = 0; i <= segments; i++) {
    idxRows.push(pushRing(rings[i], i / segments));
  }
  for (let i = 0; i < segments; i++) {
    const n = rings[i].length;
    for (let j = 0; j < n; j++) {
      const j2 = (j + 1) % n;
      const a = idxRows[i][j], b = idxRows[i][j2], c = idxRows[i + 1][j2], d = idxRows[i + 1][j];
      indices.push(a, b, c, a, c, d);
    }
  }
  // 根部封口
  const baseC = verts.length / 3;
  verts.push(0, spineOffsetY, 0); normals.push(0, -1, 0); uvs.push(0.5, 0); sh.push(0.7);
  for (let j = 0; j < rings[0].length; j++) indices.push(baseC, idxRows[0][(j + 1) % rings[0].length], idxRows[0][j]);
  // 尖端封口
  const lastSp = spine[segments];
  const tipC = verts.length / 3;
  verts.push(0, lastSp.y + spineOffsetY, lastSp.z); normals.push(0, 1, 0); uvs.push(0.5, uvRepeat[1]); sh.push(1.06);
  for (let j = 0; j < rings[segments].length; j++) indices.push(tipC, idxRows[segments][j], idxRows[segments][(j + 1) % rings[segments].length]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aShade', new THREE.Float32BufferAttribute(sh, 1));
  g.setIndex(indices);
  if (baseY) g.translate(0, baseY, 0);
  g.userData.edgeCurve = extractEdge(rings, doubleEdge, lastSp);
  if (baseY) g.userData.edgeCurve.forEach((v) => { v.y += baseY; });
  return g;
}

/** 从放样环里抽刃线（给特效用）：每个环取“刃口”方向点 */
function extractEdge(rings, doubleEdge, lastSp) {
  const curve = [];
  for (const ring of rings) {
    // 找最靠 +宽度方向 的点（单刃：w 最大的点；双刃也只取一侧）
    let best = null;
    for (const p of ring) {
      if (!best || p.w > best.w) best = p;
    }
    if (best) curve.push(new THREE.Vector3(best.x * 0.6, best.y, best.z));
  }
  // 确保单调
  for (let i = 1; i < curve.length; i++) if (curve[i].y < curve[i - 1].y) curve[i].y = curve[i - 1].y + 0.0005;
  return curve;
}

/* ------------------------------------------------------- 专用刃型捷径 */

export const blades = {
  /** 日本刀（镐造，sori 弯） */
  katana: (p = {}) => bladeGeometry({
    len: 0.70, width: 0.038, thickness: 0.0092, section: 'shinogi',
    sori: 0.018, curvePow: 1.6, segments: 46,
    widthProfile: [[0, 0.97], [0.12, 1.0], [0.55, 0.985], [0.78, 0.94], [0.9, 0.8], [0.965, 0.5], [1, 0.0]],
    thickProfile: [[0, 1], [0.2, 0.97], [0.7, 0.86], [0.9, 0.62], [1, 0.3]],
    tipStart: 0.955, ...p,
  }),
  /** 打刀/太刀（更长，sori 更大） */
  tachi: (p = {}) => bladeGeometry({
    len: 0.72, width: 0.030, thickness: 0.0072, section: 'shinogi',
    sori: 0.032, curvePow: 1.5, segments: 48,
    speedProfile: null,
    widthProfile: [[0, 0.95], [0.15, 1.0], [0.6, 0.97], [0.82, 0.9], [0.93, 0.7], [0.97, 0.4], [1, 0.0]],
    thickProfile: [[0, 1], [0.2, 0.96], [0.7, 0.85], [0.9, 0.6], [1, 0.3]],
    tipStart: 0.95, ...p,
  }),
  /** 胁差（短刀） */
  wakizashi: (p = {}) => bladeGeometry({
    len: 0.48, width: 0.029, thickness: 0.007, section: 'shinogi',
    sori: 0.012, curvePow: 1.6, segments: 36,
    widthProfile: [[0, 0.97], [0.15, 1.0], [0.6, 0.98], [0.84, 0.9], [0.94, 0.62], [1, 0.0]],
    thickProfile: [[0, 1], [0.2, 0.96], [0.7, 0.84], [1, 0.3]],
    tipStart: 0.94, ...p,
  }),
  /** 骑士长剑（双刃、中脊 + 血槽） */
  longsword: (p = {}) => bladeGeometry({
    len: 0.95, width: 0.050, thickness: 0.009, section: 'fuller', doubleEdge: true,
    segments: 42,
    widthProfile: [[0, 0.94], [0.06, 1.0], [0.35, 0.96], [0.62, 0.86], [0.82, 0.68], [0.94, 0.4], [1, 0.0]],
    thickProfile: [[0, 1], [0.1, 1], [0.55, 0.86], [0.82, 0.64], [1, 0.22]],
    tipStart: 0.93, ...p,
  }),
  /** 双手大剑（长、宽、刀身带长血槽） */
  zweihander: (p = {}) => bladeGeometry({
    len: 1.28, width: 0.062, thickness: 0.010, section: 'broadFuller', doubleEdge: true,
    segments: 48,
    widthProfile: [[0, 0.92], [0.04, 1.0], [0.3, 0.97], [0.6, 0.86], [0.85, 0.62], [0.95, 0.34], [1, 0.0]],
    thickProfile: [[0, 1], [0.1, 1], [0.6, 0.84], [0.85, 0.58], [1, 0.2]],
    tipStart: 0.94, ...p,
  }),
  /** 弯刀/舍施尔（单刃深弯） */
  scimitar: (p = {}) => bladeGeometry({
    len: 0.82, width: 0.040, thickness: 0.0075, section: 'saber',
    sori: 0.10, curvePow: 1.35, segments: 46,
    widthProfile: [[0, 0.85], [0.08, 1.0], [0.45, 0.98], [0.7, 0.9], [0.88, 0.72], [0.96, 0.42], [1, 0.0]],
    thickProfile: [[0, 1], [0.2, 0.96], [0.7, 0.8], [1, 0.25]],
    tipStart: 0.95, ...p,
  }),
  /** 塔瓦/印度弯刀（宽刃浅弧） */
  talwar: (p = {}) => bladeGeometry({
    len: 0.78, width: 0.043, thickness: 0.007, section: 'saber',
    sori: 0.07, curvePow: 1.4, segments: 44,
    widthProfile: [[0, 0.82], [0.1, 1.0], [0.5, 0.96], [0.75, 0.86], [0.9, 0.62], [1, 0.0]],
    thickProfile: [[0, 1], [0.2, 0.95], [0.7, 0.8], [1, 0.22]],
    tipStart: 0.94, ...p,
  }),
  /** 猎刀/Kukri（宽背、前重） */
  kukri: (p = {}) => bladeGeometry({
    len: 0.34, width: 0.052, thickness: 0.0085, section: 'cleaver',
    customSpine: [[0, 0], [0.35, -0.005], [0.6, -0.022], [0.8, -0.030], [1, -0.018]],
    segments: 34,
    widthProfile: [[0, 0.55], [0.16, 1.0], [0.55, 0.98], [0.8, 0.8], [0.93, 0.5], [1, 0.0]],
    thickProfile: [[0, 1], [0.3, 0.98], [0.7, 0.86], [1, 0.3]],
    tipStart: 0.9, ...p,
  }),
  /** 阔剑/维京剑（宽刃、透镜截面） */
  viking: (p = {}) => bladeGeometry({
    len: 0.76, width: 0.058, thickness: 0.0085, section: 'lenticular', doubleEdge: true,
    segments: 38,
    widthProfile: [[0, 0.85], [0.05, 1.0], [0.3, 0.97], [0.6, 0.9], [0.82, 0.74], [0.94, 0.44], [1, 0.0]],
    thickProfile: [[0, 1], [0.15, 0.98], [0.6, 0.8], [0.9, 0.5], [1, 0.2]],
    tipStart: 0.92, ...p,
  }),
  /** 短剑/匕首（双刃） */
  dagger: (p = {}) => bladeGeometry({
    len: 0.24, width: 0.032, thickness: 0.006, section: 'diamond', doubleEdge: true,
    segments: 28,
    widthProfile: [[0, 0.72], [0.1, 1.0], [0.45, 0.95], [0.75, 0.72], [0.92, 0.4], [1, 0.0]],
    thickProfile: [[0, 1], [0.3, 0.95], [0.7, 0.8], [1, 0.25]],
    tipStart: 0.88, ...p,
  }),
  /** 砍刀/大砍刀（单刃、宽、直背） */
  machete: (p = {}) => bladeGeometry({
    len: 0.46, width: 0.055, thickness: 0.0065, section: 'saber',
    segments: 30,
    widthProfile: [[0, 0.85], [0.08, 1.0], [0.55, 0.97], [0.82, 0.85], [0.95, 0.45], [1, 0.0]],
    thickProfile: [[0, 1], [0.3, 0.94], [0.75, 0.8], [1, 0.25]],
    tipStart: 0.94, ...p,
  }),
  /** 长剑/直剑（单刃，无血槽，军官马刀） */
  saber: (p = {}) => bladeGeometry({
    len: 0.86, width: 0.036, thickness: 0.0105, section: 'saber',
    sori: 0.045, curvePow: 1.5, segments: 42,
    widthProfile: [[0, 0.9], [0.1, 1.0], [0.6, 0.95], [0.82, 0.82], [0.95, 0.45], [1, 0.0]],
    thickProfile: [[0, 1], [0.3, 0.95], [0.75, 0.78], [1, 0.2]],
    tipStart: 0.95, ...p,
  }),
  /** 斩马刀/长刀（超长单刃） */
  nodachi: (p = {}) => bladeGeometry({
    len: 1.55, width: 0.042, thickness: 0.009, section: 'shinogi',
    sori: 0.05, curvePow: 1.5, segments: 56,
    widthProfile: [[0, 0.9], [0.1, 1.0], [0.5, 0.96], [0.78, 0.88], [0.9, 0.7], [0.96, 0.42], [1, 0.0]],
    thickProfile: [[0, 1], [0.2, 0.96], [0.7, 0.82], [1, 0.25]],
    tipStart: 0.96, ...p,
  }),
  /** 唐刀/横刀（直身、直背单刃） */
  dao: (p = {}) => bladeGeometry({
    len: 0.82, width: 0.033, thickness: 0.007, section: 'shinogi',
    sori: 0.008, curvePow: 1.8, segments: 40,
    widthProfile: [[0, 0.92], [0.1, 1.0], [0.55, 0.96], [0.8, 0.86], [0.92, 0.6], [1, 0.0]],
    thickProfile: [[0, 1], [0.2, 0.96], [0.7, 0.84], [1, 0.3]],
    tipStart: 0.92, ...p,
  }),
};

export { buildSection, makeSpine };
