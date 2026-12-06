/* =============================================================================
 * kits.js — 冷兵器零件工具箱
 * -----------------------------------------------------------------------------
 * 真实冷兵器的骨架都是“分段”的：
 *   配重(pommel) → 柄(grip) → 护手(guard) → 刃身(blade)
 * 每把武器按这个骨架拼，所以近看结构说得通 —— 这是“像真家伙”的核心。
 *
 * 坐标系：+Y = 刃尖方向，+Z = 刃口方向，X = 厚度方向。
 * 约定：y=0 是柄的最下端（配重底），向上为正。
 * 所有函数返回 PartBuilder[]，由 buildWeapon 合并并挂材质。
 * ========================================================================== */
import * as THREE from 'three';
import {
  PartBuilder, lathe, box, tube, torus, ellipsoid, extrudeY, sweep, pathTube,
  shadeGeo, lerp, smooth, clamp, rand,
} from './cg.js';

const PI = Math.PI;
const TAU = Math.PI * 2;

/* 通用：把几何沿 y 平移并可选轻微弯曲 */
function bendAlongY(geo, amount, yRef) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setZ(i, p.getZ(i) + amount * Math.pow(y / yRef, 2));
  }
  geo.computeVertexNormals();
  return geo;
}

/* ================================================================ 握把 */

/** 欧式握把：椭圆截面（侧扁），中间略鼓，两端收。可选皮条斜缠。 */
export function europeanGrip({
  y0 = 0.03, y1 = 0.24, r = 0.016, flatten = 0.72,
  wrap = true, wrapTurns = 9, wrapMat = 'leather', coreMat = 'leather',
  ferruleMat = 'brass', ferrules = true, bend = 0,
} = {}) {
  const parts = [];
  const g = new PartBuilder('grip', coreMat);
  const prof = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = lerp(y0, y1, t);
    const bulge = 1 + 0.10 * Math.sin(t * PI);
    const taper = lerp(1.02, 0.94, t);
    prof.push([r * bulge * taper, y]);
  }
  const core = lathe(prof, { segments: 16, shade: (v) => 0.95 + 0.05 * Math.sin(v.y * 120) });
  core.scale(1, 1, flatten);
  if (bend) bendAlongY(core, bend, y1);
  g.add(core);
  parts.push(g);

  if (wrap && wrapTurns > 0) {
    // 缠绳：一条连续螺旋（皮条），比一圈圈圆环真实得多
    const w = new PartBuilder('grip-wrap', wrapMat);
    const turns = wrapTurns;
    const N = Math.max(40, turns * 10);
    const path = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = lerp(y0 + 0.008, y1 - 0.008, t);
      const a = t * turns * TAU;
      const rr = r * (1 + 0.10 * Math.sin(t * PI)) * lerp(1.02, 0.94, t) * 0.985;
      path.push({
        x: Math.cos(a) * rr,
        y,
        z: Math.sin(a) * rr * flatten + (bend ? bend * Math.pow(y / y1, 2) : 0),
      });
    }
    const strip = pathTube(path, 0.0021, { sides: 4 });
    w.add(strip);
    parts.push(w);
  }

  if (ferrules) {
    const f = new PartBuilder('ferrules', ferruleMat);
    for (const [yy, h] of [[y0 - 0.004, 0.012], [y1 - 0.010, 0.012]]) {
      const fr = lathe([[r * 1.00, 0], [r * 1.09, h * 0.3], [r * 1.09, h * 0.75], [r * 1.00, h]], {
        segments: 16, pos: [0, yy, 0],
      });
      fr.scale(1, 1, flatten);
      f.add(fr);
    }
    parts.push(f);
  }
  return parts;
}

/** 日式柄（tsuka）：椭圆截面 + 菱格柄卷 + 缘金/柄头/目贯 */
export function katanaTsuka({
  y0 = 0.03, y1 = 0.29, r = 0.0155, flatten = 0.66, sori = 0,
  itoMat = 'fabric', woodMat = 'wood', metalMat = 'brass', wrapTurns = 12, itoColor = null,
} = {}) {
  const parts = [];
  const g = new PartBuilder('tsuka', woodMat);
  const prof = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = lerp(y0, y1, t);
    prof.push([r * (1 + 0.05 * Math.sin(t * PI)), y]);
  }
  const core = lathe(prof, { segments: 18 });
  core.scale(1, 1, flatten);
  bendAlongY(core, sori, y1);
  g.add(core);
  parts.push(g);

  // 柄卷：两条相反方向的连续螺旋带，交叉成菱形（tsuka-ito）
  const w = new PartBuilder('ito', itoMat);
  const spiral = (dir) => {
    const N = Math.max(60, wrapTurns * 12);
    const path = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = lerp(y0 + 0.012, y1 - 0.012, t);
      const a = dir * t * wrapTurns * Math.PI * 2 / 2;
      const rr = r * (1 + 0.05 * Math.sin(t * PI)) * 0.99;
      path.push({
        x: Math.cos(a) * rr,
        y,
        z: Math.sin(a) * rr * flatten + sori * Math.pow(y / y1, 2),
      });
    }
    return pathTube(path, r * 0.115, { sides: 4 });
  };
  w.add(spiral(1));
  w.add(spiral(-1));
  parts.push(w);

  // 缘金 / 柄头 / 目贯
  const m = new PartBuilder('koshirae-metal', metalMat);
  const fuchi = lathe([[r * 1.00, 0], [r * 1.09, 0.005], [r * 1.10, 0.019], [r * 1.01, 0.024]], {
    segments: 16, pos: [0, y0 - 0.002, 0],
  });
  fuchi.scale(1, 1, flatten);
  m.add(fuchi);
  const kashira = lathe([[r * 0.86, 0], [r * 1.07, 0.004], [r * 1.10, 0.012], [r * 0.99, 0.02], [0, 0.021]], {
    segments: 16, pos: [0, y1 - 0.014, sori],
  });
  kashira.scale(1, 1, flatten);
  m.add(kashira);
  const menuki = ellipsoid(r * 0.44, 0.018, r * 0.2, {
    pos: [r * 0.82, lerp(y0, y1, 0.52), sori * 0.25], w: 8, h: 6,
  });
  m.add(menuki);
  parts.push(m);

  // 柄系（sageo）：从柄头垂下的绳结
  const t = new PartBuilder('sageo', itoMat);
  t.add(pathTube([
    { x: 0, y: y1 - 0.02, z: sori },
    { x: 0.022, y: y1 - 0.05, z: sori + 0.008 },
    { x: 0.028, y: y1 - 0.1, z: sori + 0.002 },
    { x: 0.012, y: y1 - 0.15, z: sori - 0.004 },
  ], r * 0.16, { sides: 5 }));
  parts.push(t);
  return parts;
}

/** 长柄握把：细长，带缠绳段和金属箍 */
export function poleHaft({
  y0 = 0.04, y1 = 1.5, r = 0.013, mat = 'wood', wrapMat = 'leather',
  wraps = 5, ferruleMat = 'steelDark', butt = true, bend = 0,
} = {}) {
  const parts = [];
  const g = new PartBuilder('haft', mat);
  const prof = [];
  const n = 12;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = lerp(y0, y1, t);
    // 长杆：下端略细，中间直，上端稍收
    const rr = r * lerp(0.9, 1.0, Math.min(1, t * 3)) * lerp(1, 0.92, Math.max(0, t - 0.7) / 0.3);
    prof.push([rr, y]);
  }
  const core = lathe(prof, { segments: 12, shade: (v) => 0.94 + 0.06 * Math.sin(v.y * 40) });
  if (bend) bendAlongY(core, bend, y1);
  g.add(core);
  parts.push(g);

  // 缠绳：只在握持区（下半段）连续螺旋，上半段露出木纹
  if (wraps > 0) {
    const w = new PartBuilder('haft-wrap', wrapMat);
    const yStart = y0 + 0.10;
    const yEnd = Math.min(y1 - 0.1, y0 + 0.10 + Math.min(0.62, (y1 - y0) * 0.55));
    const N = 140;
    const path = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = lerp(yStart, yEnd, t);
      const a = t * 26 * TAU;
      const rr = r * 0.985;
      path.push({ x: Math.cos(a) * rr, y, z: Math.sin(a) * rr + (bend ? bend * Math.pow(y / y1, 2) : 0) });
    }
    w.add(pathTube(path, Math.max(0.0016, r * 0.13), { sides: 4 }));
    parts.push(w);
  }

  // 金属箍
  const f = new PartBuilder('haft-ferrules', ferruleMat);
  for (const yy of [y0 + 0.02, y1 - 0.24]) {
    f.add(lathe([[r * 1.02, 0], [r * 1.08, 0.006], [r * 1.08, 0.02], [r * 1.02, 0.026]], { segments: 12, pos: [0, yy, 0] }));
  }
  parts.push(f);

  // 尾锥（butt spike / 石突）
  if (butt) {
    const b = new PartBuilder('butt', ferruleMat);
    b.add(lathe([[r * 1.02, 0], [r * 1.06, 0.01], [r * 0.9, 0.02], [r * 0.0, 0.052]], { segments: 12, pos: [0, y0 - 0.052, 0] }));
    parts.push(b);
  }
  return parts;
}

/** 双手剑长柄：更长的握把，从头到尾都能握住 */
export function longGrip({ y0 = 0.05, y1 = 0.34, r = 0.0165, flatten = 0.72, mat = 'leather', wrapTurns = 15 } = {}) {
  return europeanGrip({ y0, y1, r, flatten, wrap: true, wrapTurns, coreMat: mat, wrapMat: mat, ferruleMat: 'steelDark' });
}

/* ================================================================ 配重 */

/** 剑首 pommel。kind: disc | wheel | scent | sphere | ring | skull | crescent | claw */
export function pommel(kind = 'disc', { y = 0.02, r = 0.026, mat = 'brass', flatten = 0.75 } = {}) {
  const p = new PartBuilder('pommel', mat);
  switch (kind) {
    case 'disc': {
      // 圆盘剑首（Oakeshott 型）：圆盘面朝 ±Z（从刃的正面看得见圆），厚度沿 Z
      const g = lathe([
        [0.0, 0.0], [r * 0.5, 0.002], [r * 0.9, 0.007], [r, 0.015],
        [r * 0.98, 0.026], [r * 0.8, 0.032], [r * 0.45, 0.035], [0, 0.036],
      ], { segments: 24 });
      // 车削轴 Y → 改成 Z 轴（旋转 90°），并把厚度压到 flatten
      g.rotateX(PI / 2);
      g.scale(1, 1, flatten);
      g.translate(0, y + r * 0.92, 0);
      p.add(g);
      p.add(lathe([[0, 0], [r * 0.20, 0.001], [r * 0.24, 0.007], [r * 0.10, 0.009]], { segments: 10, pos: [0, y + r * 0.92, r * 0.036 * flatten] }).rotateX(PI / 2));
      break;
    }
    case 'wheel': {
      // 轮形剑首（维京）：轮面朝 ±Z，辐条在 XY 平面内
      const cy = y + r * 0.95;
      p.add(torus(r * 0.88, r * 0.16, { radial: 6, tubular: 24, scale: [1, 1, flatten], pos: [0, cy, 0] }));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + PI / 4;
        p.add(tube([0, cy, 0], [Math.cos(a) * r * 0.74, cy + Math.sin(a) * r * 0.74, 0], r * 0.05, { segments: 4 }));
      }
      p.add(ellipsoid(r * 0.2, r * 0.2, r * 0.2 * flatten, { pos: [0, cy, 0], w: 10, h: 8 }));
      break;
    }
    case 'scent': {
      // 香水瓶形（16世纪长剑）
      p.add(lathe([[0, 0], [r * 0.92, 0.003], [r * 0.80, 0.016], [r * 0.52, 0.03], [r * 0.64, 0.04], [r * 0.44, 0.05], [r * 0.2, 0.056], [0, 0.057]], { segments: 20, pos: [0, y, 0] }));
      break;
    }
    case 'sphere': {
      p.add(ellipsoid(r, r * 1.02, r * flatten, { pos: [0, y + r, 0], w: 16, h: 12 }));
      p.add(lathe([[0, 0], [r * 0.25, 0.001], [r * 0.28, 0.006], [0, 0.008]], { segments: 8, pos: [0, y + r * 2, 0] }));
      break;
    }
    case 'ring': {
      // 环首（东方刀）：环面朝 ±Z
      p.add(torus(r * 0.70, r * 0.19, { radial: 6, tubular: 22, scale: [1, 1, flatten], pos: [0, y + r * 0.95, 0] }));
      break;
    }
    case 'skull': {
      const s = r;
      p.add(ellipsoid(s * 0.95, s * 0.88, s * 0.78, { pos: [0, y + s * 0.95, 0], w: 14, h: 12 }));
      p.add(ellipsoid(s * 0.26, s * 0.24, s * 0.2, { pos: [-s * 0.34, y + s * 1.0, s * 0.62], w: 8, h: 6, shade: () => 0.15 }));
      p.add(ellipsoid(s * 0.26, s * 0.24, s * 0.2, { pos: [s * 0.34, y + s * 1.0, s * 0.62], w: 8, h: 6, shade: () => 0.15 }));
      p.add(box(s * 0.72, s * 0.3, s * 0.5, { pos: [0, y + s * 0.22, s * 0.2], shade: () => 0.9 }));
      break;
    }
    case 'crescent': {
      const shape = [];
      const N = 16;
      for (let i = 0; i <= N; i++) {
        const a = lerp(-1.35, 1.35, i / N);
        shape.push([Math.sin(a) * r * 0.95, Math.cos(a) * r * 0.55 - r * 0.4]);
      }
      for (let i = N; i >= 0; i--) {
        const a = lerp(-1.2, 1.2, i / N);
        shape.push([Math.sin(a) * r * 0.62, Math.cos(a) * r * 0.32 - r * 0.22]);
      }
      const g = extrudeY(shape, { y0: -0.004, y1: 0.004 });
      g.rotateX(PI / 2);
      g.translate(0, y + 0.012, 0);
      p.add(g);
      break;
    }
    case 'claw': {
      // 兽爪形：三个弯钩
      for (let i = -1; i <= 1; i++) {
        const path = [];
        for (let k = 0; k <= 8; k++) {
          const t = k / 8;
          path.push({ x: i * r * 0.45 * (1 - t * 0.6), y: y + t * r * 1.5, z: Math.sin(t * PI) * r * 0.35 - t * t * r * 0.5 });
        }
        p.add(pathTube(path, r * 0.16, { sides: 5, sectionScale: (t) => [1 - t * 0.8, 1 - t * 0.8] }));
      }
      break;
    }
    default:
      p.add(lathe([[0, 0], [r, 0.003], [r * 0.9, 0.03], [0, 0.033]], { segments: 18, pos: [0, y, 0] }));
  }
  return p;
}

/* ================================================================ 护手 */

/** 十字护手：真实结构 = 横梁（微翘）+ 中央加强块 */
export function crossguard({
  y = 0.25, width = 0.22, thick = 0.016, depth = 0.024, mat = 'steel',
  tipsUp = 0.012, tipsForward = 0, taper = 0.55, block = true, blockH = 0.028,
} = {}) {
  const parts = [];
  const g = new PartBuilder('guard', mat);
  const half = width / 2;
  const path = [];
  const N = 20;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const x = lerp(-half, half, t);
    const k = Math.abs(x) / half;
    path.push({ x, y: y + tipsUp * Math.pow(k, 2.6), z: tipsForward * Math.pow(k, 2) });
  }
  const sec = [];
  // 真实护手截面：高度方向（厚度）略扁、前后方向（深度）更深
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    sec.push([Math.cos(a) * thick / 2, Math.sin(a) * depth / 2]);
  }
  const beam = sweep(path, sec, {
    sectionScale: (t) => {
      const k = Math.abs(t * 2 - 1);
      const s = lerp(1, taper, Math.pow(k, 2.6));
      return [s, s];
    },
    shade: (v) => 1 + Math.max(0, 1 - Math.abs(v.x) / (half * 0.5)) * 0.04,
  });
  g.add(beam);
  // 端部球头
  for (const s of [-1, 1]) {
    g.add(ellipsoid(thick * 0.62, thick * 0.72, depth * 0.55, {
      pos: [s * (half - 0.002), y + tipsUp + 0.002, tipsForward], w: 8, h: 6,
    }));
  }
  // 中央护手块
  if (block) {
    const b = box(thick * 1.7, blockH, depth * 1.5, { segments: 2, bevel: 0.003, pos: [0, y - blockH * 0.1, 0] });
    g.add(b);
  }
  parts.push(g);
  return parts;
}

/** 圆盘/碗形护手（rapier、军刀、farming implement） */
export function dishGuard({
  y = 0.25, r = 0.05, mat = 'steel', kind = 'cup', rimMat = 'brass', thickness = 0.005, dome = 0.014,
} = {}) {
  const parts = [];
  const g = new PartBuilder('guard', mat);
  if (kind === 'cup') {
    // 碗：上下两层构成有厚度的壳
    const prof = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      prof.push([r * Math.sin(t * PI / 2), y + 0.012 - Math.cos(t * PI / 2) * dome]);
    }
    for (let i = 12; i >= 0; i--) {
      const t = i / 12;
      prof.push([r * 0.98 * Math.sin(t * PI / 2), y + 0.012 - Math.cos(t * PI / 2) * (dome - thickness)]);
    }
    g.add(lathe(prof, { segments: 26 }));
  } else if (kind === 'disc') {
    const prof = [];
    prof.push([0.004, y]);
    prof.push([r * 0.95, y]);
    prof.push([r, y + thickness * 0.4]);
    prof.push([r * 0.97, y + thickness]);
    prof.push([r * 0.35, y + thickness * 1.25]);
    prof.push([0.004, y + thickness * 1.4]);
    g.add(lathe(prof, { segments: 30 }));
  } else {
    // 碟形（buckler 风格）
    const prof = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      prof.push([r * t, y + dome * (1 - Math.pow(t, 2))]);
    }
    for (let i = 10; i >= 0; i--) {
      const t = i / 10;
      prof.push([r * t, y + (dome - thickness) * (1 - Math.pow(t, 2))]);
    }
    g.add(lathe(prof, { segments: 28 }));
  }
  parts.push(g);
  if (rimMat) {
    const b = new PartBuilder('guard-rim', rimMat);
    b.add(torus(r * 0.995, thickness * 0.85, { radial: 5, tubular: 34, pos: [0, y + (kind === 'cup' ? 0.012 : dome * 0.4), 0], rot: [PI / 2, 0, 0] }));
    parts.push(b);
  }
  return parts;
}

/** 军刀护手弓（knuckle bow）：从护手盘拉伸到柄头的弧形护指 */
export function knuckleBow({ y0 = 0.24, y1 = 0.05, r = 0.055, mat = 'brass', thick = 0.007, side = 0, bend = 0.02 }) {
  const g = new PartBuilder('knuckle-bow', mat);
  const path = [];
  const N = 16;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = lerp(PI * 0.08, PI * 0.95, t);
    path.push({
      x: 0,
      y: lerp(y1, y0, Math.sin(a * 0.98) * 0.5 + 0.5),
      z: Math.sin(a) * bend + r * 0.6,
    });
  }
  g.add(pathTube(path, thick * 0.5, { sides: 6 }));
  // 末端小圆盘
  g.add(ellipsoid(thick * 0.8, thick * 0.8, thick * 0.5, { pos: [0, y1 + 0.005, r * 0.6], w: 6, h: 5 }));
  return [g];
}

/** 日式镡（tsuba）：圆盘/木瓜形，带中央垫片与金线 */
export function tsuba({ y = 0.30, R = 0.04, mat = 'iron', shape = 'round', thickness = 0.0055, rimMat = 'gold', ink = 1 } = {}) {
  const parts = [];
  const g = new PartBuilder('tsuba', mat);
  let shape2d;
  if (shape === 'round') {
    shape2d = [];
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * TAU;
      shape2d.push([Math.cos(a) * R, Math.sin(a) * R]);
    }
  } else if (shape === 'mokko') {
    // 木瓜形：四瓣
    shape2d = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU;
      const rr = R * (0.93 + 0.09 * Math.cos(a * 4));
      shape2d.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
  } else if (shape === 'aori') {
    // 葵形（德川）：六瓣
    shape2d = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU;
      const rr = R * (0.94 + 0.07 * Math.cos(a * 6));
      shape2d.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
  } else {
    shape2d = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU;
      const rr = R * (1 - 0.35 * Math.pow(Math.abs(Math.sin(a)), 6));
      shape2d.push([Math.cos(a) * rr, Math.sin(a) * rr]);
    }
  }
  const disc = extrudeY(shape2d, { y0: -thickness / 2, y1: thickness / 2 });
  disc.rotateX(-PI / 2);
  disc.translate(0, y, 0);
  g.add(disc);
  // 中央垫片（seppa）
  g.add(lathe([[R * 0.26, 0], [R * 0.3, 0.0008], [R * 0.3, 0.0022], [R * 0.26, 0.003]], { segments: 16, pos: [0, y - thickness / 2 - 0.0022, 0] }));
  g.add(lathe([[R * 0.26, 0], [R * 0.3, 0.0008], [R * 0.3, 0.0022], [R * 0.26, 0.003]], { segments: 16, pos: [0, y + thickness / 2, 0] }));
  parts.push(g);
  if (rimMat) {
    const rim = new PartBuilder('tsuba-rim', rimMat);
    // 沿盘缘一圈金线
    const ring = [];
    const N = 48;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * TAU;
      const rr = R * (shape === 'round' ? 0.995 : shape === 'mokko' ? 0.995 * (0.93 + 0.09 * Math.cos(a * 4)) : 0.99);
      ring.push({ x: Math.cos(a) * rr, y: y, z: Math.sin(a) * rr });
    }
    rim.add(pathTube(ring, 0.0014, { sides: 4 }));
    parts.push(rim);
  }
  return parts;
}

/** 吞口（habaki）：日本刀身根部的铜套 */
export function habaki({ y0 = 0.305, h = 0.032, w = 0.028, d = 0.010, mat = 'brass' } = {}) {
  const g = new PartBuilder('habaki', mat);
  const prof = [
    [w * 0.46, 0], [w * 0.52, 0.003], [w * 0.5, h * 0.6], [w * 0.42, h * 0.92], [w * 0.3, h],
  ];
  const hh = lathe(prof, { segments: 12, pos: [0, y0, 0] });
  hh.scale(1, 1, d / w);
  g.add(hh);
  return [g];
}

/* ================================================================ 装饰 */

/** 铆钉排 */
export function rivetLine(from, to, count, r, { mat = 'brass' } = {}) {
  const g = new PartBuilder('rivets', mat);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    g.add(ellipsoid(r, r, r * 0.65, {
      pos: [lerp(from[0], to[0], t), lerp(from[1], to[1], t), lerp(from[2], to[2], t)], w: 8, h: 6,
    }));
  }
  return g;
}

/** 流苏（挂在剑首） */
export function tassel({ x = 0, y = 0.015, z = 0, len = 0.1, r = 0.006, mat = 'fabric' } = {}) {
  const g = new PartBuilder('tassel', mat);
  g.add(pathTube([
    { x, y, z }, { x: x + 0.008, y: y - 0.012, z: z + 0.004 }, { x: x + 0.014, y: y - 0.024, z: z },
  ], r * 0.6, { sides: 5 }));
  const strands = 9;
  for (let i = 0; i < strands; i++) {
    const a = (i / strands) * TAU;
    const sx = Math.cos(a) * r * 1.7, sz = Math.sin(a) * r * 1.7;
    g.add(pathTube([
      { x: x + 0.014, y: y - 0.024, z },
      { x: x + 0.014 + sx * 0.55, y: y - 0.024 - len * 0.55, z: sz * 0.55 },
      { x: x + 0.014 + sx * 1.1, y: y - 0.024 - len, z: sz * 1.1 },
    ], r * 0.42, { sides: 4 }));
  }
  g.add(torus(r * 1.05, r * 0.4, { radial: 4, tubular: 10, pos: [x + 0.014, y - 0.03, z], rot: [PI / 2, 0, 0] }));
  return g;
}

/** 链条 */
export function chain(from, to, links = 8, { mat = 'steelDark', r = 0.006, sag = 0.02 } = {}) {
  const g = new PartBuilder('chain', mat);
  for (let i = 0; i < links; i++) {
    const t = (i + 0.5) / links;
    const p = [lerp(from[0], to[0], t), lerp(from[1], to[1], t) - Math.sin(t * PI) * sag, lerp(from[2], to[2], t)];
    const ring = torus(r * 0.85, r * 0.3, { radial: 4, tubular: 8 });
    ring.rotateY(i % 2 ? PI / 2 : 0);
    ring.translate(p[0], p[1], p[2]);
    g.add(ring);
  }
  return g;
}

/** 宝石（低面数多面体） */
export function gem(pos, r = 0.008, { mat = 'gem', sides = 6, ry = 0.9 } = {}) {
  const g = new PartBuilder('gem', mat);
  const body = new THREE.ConeGeometry(r, r * ry, sides);
  body.translate(pos[0], pos[1] + r * 0.35, pos[2]);
  g.add(body);
  const base = new THREE.CylinderGeometry(r, r * 0.7, r * 0.25, sides);
  base.translate(pos[0], pos[1] - r * 0.12, pos[2]);
  g.add(base);
  return g;
}

/** 金属包边条（沿刃身根部/护手边缘的装饰） */
export function trimBand({ y, r = 0.025, h = 0.008, mat = 'gold', flatten = 1, segments = 20 } = {}) {
  const g = new PartBuilder('trim', mat);
  g.add(lathe([[r * 0.96, 0], [r * 1.06, h * 0.25], [r * 1.06, h * 0.7], [r * 0.96, h]], { segments, pos: [0, y, 0] })
    .scale(1, 1, flatten));
  return g;
}

export { bendAlongY };
