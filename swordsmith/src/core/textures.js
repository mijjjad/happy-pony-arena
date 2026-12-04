/* =============================================================================
 * textures.js — 程序化贴图（全部可平铺，浏览器里现场生成，不依赖任何图片文件）
 * -----------------------------------------------------------------------------
 * 一套贴图按“材质种类”缓存复用：钢、大马士革、锻铁、黄铜、木、皮革、织物、骨、
 * 黑曜石、金丝、玉。每套 = 颜色图 + ORM 图（G=粗糙度，B=金属度）。
 *
 * 尺寸 512，生成一次约 10-30ms，30 把武器共用同一批，显存友好。
 * ========================================================================== */
import * as THREE from 'three';

/* ------------------------------------------------------------ 噪声工具 */

function makeRng(seed) {
  let s = (seed * 16807 + 1) % 2147483647;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}
const hash2 = (x, y, seed) => {
  let h = x * 374761393 + y * 668265263 + seed * 1442695040888963407;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const sstep = (t) => t * t * (3 - 2 * t);
const fract = (x) => x - Math.floor(x);

/** 可平铺的值噪声：lattice 坐标按 period 取模保证四边无缝 */
function vnoise(x, y, period, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const wrap = (v) => ((v % period) + period) % period;
  const x0 = wrap(xi), x1 = wrap(xi + 1), y0 = wrap(yi), y1 = wrap(yi + 1);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  const u = sstep(xf), v = sstep(yf);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** 可平铺 fBm（x,y ∈ [0,1)） */
function fbm(u, v, basePeriod = 4, octaves = 5, seed = 1, gain = 0.5) {
  let sum = 0, amp = 1, norm = 0, p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += vnoise(u * p, v * p, p, seed + o * 17) * amp;
    norm += amp; amp *= gain; p *= 2;
  }
  return sum / norm;
}

/** 可平铺 worley（细胞），用于皮革/锤痕/裂纹 */
function worley(u, v, cells = 6, seed = 3) {
  const cx = u * cells, cy = v * cells;
  const xi = Math.floor(cx), yi = Math.floor(cy);
  let d1 = 1e9, d2 = 1e9, id = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const gx = xi + dx, gy = yi + dy;
      const wx = ((gx % cells) + cells) % cells, wy = ((gy % cells) + cells) % cells;
      const px = gx + hash2(wx, wy, seed), py = gy + hash2(wx, wy, seed + 99);
      const d = Math.hypot(cx - px, cy - py);
      if (d < d1) { d2 = d1; d1 = d; id = hash2(wx, wy, seed + 7); }
      else if (d < d2) d2 = d;
    }
  }
  return { d1: d1 / cells, d2: d2 / cells, edge: (d2 - d1) / cells, id };
}

/* ------------------------------------------------------------ 画布工具 */

function canvas(size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function toTexture(c, { srgb = false, repeat = 1 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const hex2rgb = (h) => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp255 = (v) => Math.max(0, Math.min(255, v | 0));

/**
 * 通用生成器：fn(u,v) → { r,g,b, rough, metal, height }
 * 一次循环写三张图（颜色 / ORM / 高度→法线）
 */
function bake(size, fn) {
  const cc = canvas(size), co = canvas(size), ch = canvas(size);
  const cctx = cc.getContext('2d'), octx = co.getContext('2d'), hctx = ch.getContext('2d');
  const ci = cctx.createImageData(size, size);
  const oi = octx.createImageData(size, size);
  const hi = hctx.createImageData(size, size);
  const hbuf = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const o = fn(u, v);
      const i = (y * size + x) * 4;
      ci.data[i] = clamp255(o.r); ci.data[i + 1] = clamp255(o.g); ci.data[i + 2] = clamp255(o.b); ci.data[i + 3] = 255;
      oi.data[i] = 255; oi.data[i + 1] = clamp255((o.rough ?? 0.5) * 255); oi.data[i + 2] = clamp255((o.metal ?? 1) * 255); oi.data[i + 3] = 255;
      const h = clamp255((o.height ?? 0.5) * 255);
      hi.data[i] = h; hi.data[i + 1] = h; hi.data[i + 2] = h; hi.data[i + 3] = 255;
      hbuf[y * size + x] = (o.height ?? 0.5);
    }
  }
  cctx.putImageData(ci, 0, 0);
  octx.putImageData(oi, 0, 0);
  hctx.putImageData(hi, 0, 0);
  // 高度 → 法线
  const nc = canvas(size);
  const nctx = nc.getContext('2d');
  const ni = nctx.createImageData(size, size);
  const strength = 2.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = hbuf[y * size + ((x - 1 + size) % size)], r = hbuf[y * size + ((x + 1) % size)];
      const u = hbuf[((y - 1 + size) % size) * size + x], d = hbuf[((y + 1) % size) * size + x];
      let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      ni.data[i] = clamp255((nx * 0.5 + 0.5) * 255);
      ni.data[i + 1] = clamp255((ny * 0.5 + 0.5) * 255);
      ni.data[i + 2] = clamp255((nz * 0.5 + 0.5) * 255);
      ni.data[i + 3] = 255;
    }
  }
  nctx.putImageData(ni, 0, 0);
  return { color: cc, orm: co, normal: nc };
}

/* ------------------------------------------------------------ 材质配方 */

const STEEL = hex2rgb('#dfe4ea');
const STEEL_D = hex2rgb('#a8b0ba');
const IRON = hex2rgb('#8c9299');
const IRON_D = hex2rgb('#565b62');
const BRASS = hex2rgb('#d9ae5f');
const GOLD = hex2rgb('#f0c96a');

const LIB = {};

/* 贴图分辨率可以全局覆盖：导出 HQ GLB 时降到 256，
   像素数少 4 倍，体积大概砍到 1/4，而拉丝纹在这个尺度上仍然看得出来。 */
let TEX_SIZE = 512;
export function setTextureSize(n) {
  TEX_SIZE = n;
  LIB_RESET();
}
/** 当前生效的贴图尺寸（调试用） */
export function getTextureSize() { return TEX_SIZE; }
function LIB_RESET() { for (const k of Object.keys(LIB)) delete LIB[k]._t; }

function def(name, fn, size) {
  if (size === undefined) size = null;
  LIB[name] = () => { if (!LIB[name]._t) LIB[name]._t = bake(size ?? TEX_SIZE, fn); return LIB[name]._t; };
}

/* 拉丝钢：沿 v（刃身长度方向）的细密拉丝 */
def('steel', (u, v) => {
  const brush = (fbm(u * 40, v * 2.2, 8, 3, 11) - 0.5) * 0.34 + (hash2((u * 512) | 0, (v * 512) | 0, 3) - 0.5) * 0.10;
  const macro = (fbm(u * 3, v * 3, 4, 4, 21) - 0.5) * 0.30;
  const c = mix(STEEL_D, STEEL, 0.62 + brush + macro * 0.9);
  return { r: c[0], g: c[1], b: c[2], rough: 0.20 + brush * 0.45 + 0.05, metal: 1, height: 0.5 + brush * 0.4 };
});

/* 大马士革钢：多层折叠锻打的波浪纹 */
def('damascus', (u, v) => {
  const warp = (fbm(u * 3, v * 3, 4, 4, 31) - 0.5) * 0.9;
  const band = Math.sin((v * 22 + warp * 5 + Math.sin(u * 9 + v * 3) * 0.8) * Math.PI);
  const fine = (fbm(u * 60, v * 60, 16, 3, 41) - 0.5);
  const t = Math.pow(Math.abs(band) * 0.5 + 0.5, 2.4);
  const c = mix(hex2rgb('#2b2f36'), hex2rgb('#c6ccd4'), t * 0.85 + 0.15 + fine * 0.1);
  return { r: c[0], g: c[1], b: c[2], rough: 0.22 + (1 - t) * 0.12 + fine * 0.04, metal: 1, height: 0.5 + (t - 0.5) * 0.35 };
});

/* 锻铁：粗糙、坑洼、带锤痕 */
def('iron', (u, v) => {
  const w = worley(u, v, 9, 5);
  const n = fbm(u * 6, v * 6, 6, 5, 51);
  const hammer = w.edge < 0.12 ? -0.25 : Math.pow(1 - w.d1 * 2.2, 1.5) * 0.35;
  const c = mix(IRON_D, IRON, 0.45 + n * 0.6 + hammer * 0.5);
  const rust = Math.max(0, fbm(u * 4, v * 4, 4, 3, 77) - 0.62) * 2.4;
  const cr = mix(c, hex2rgb('#7a4a2a'), clamp01(rust) * 0.35);
  return { r: cr[0], g: cr[1], b: cr[2], rough: 0.62 + hammer * 0.3 + n * 0.1, metal: 0.92, height: 0.5 + hammer * 0.6 + n * 0.2 };
});

/* 黄铜：细砂面 + 氧化斑 */
def('brass', (u, v) => {
  const n = fbm(u * 12, v * 12, 8, 4, 61);
  const pat = Math.max(0, fbm(u * 3.5, v * 3.5, 4, 3, 67) - 0.55) * 1.8;
  const c = mix(mix(BRASS, hex2rgb('#6e5a2c'), pat * 0.5), GOLD, n * 0.3);
  return { r: c[0], g: c[1], b: c[2], rough: 0.24 + n * 0.18 + pat * 0.25, metal: 1, height: 0.5 + n * 0.15 };
});

/* 纯金 / 金箔 */
def('gold', (u, v) => {
  const n = fbm(u * 20, v * 20, 8, 3, 71);
  const c = mix(hex2rgb('#d8a94e'), hex2rgb('#ffe9a3'), 0.35 + n * 0.4);
  return { r: c[0], g: c[1], b: c[2], rough: 0.16 + n * 0.1, metal: 1, height: 0.5 };
});

/* 木：沿长度(v)的直纹 + 细密导管孔 */
def('wood', (u, v) => {
  const warp = (fbm(u * 2, v * 5, 4, 4, 81) - 0.5) * 0.35;
  // 年轮：横向的细纹，沿 v 拉伸
  const rings = Math.sin((u * 26 + warp * 10) * Math.PI * 2) * 0.5 + 0.5;
  const grain = (fbm(u * 40, v * 2, 16, 3, 83) - 0.5) * 0.30;
  const pores = (fbm(u * 120, v * 10, 48, 2, 85) - 0.5) * 0.22;
  const dark = hex2rgb('#42291a'), light = hex2rgb('#8a5a34');
  const t = clamp01(0.30 + rings * 0.34 + grain + pores * 0.6);
  const c = mix(dark, light, t);
  return { r: c[0], g: c[1], b: c[2], rough: 0.52 + rings * 0.08 + pores * 0.1, metal: 0, height: 0.5 + rings * 0.18 + pores * 0.55 };
});

/* 皮革：颗粒 + 缝线级别的小起伏 */
def('leather', (u, v) => {
  const w = worley(u, v, 34, 9);
  const n = fbm(u * 22, v * 22, 12, 3, 91);
  const grain = (1 - w.edge * 6) * 0.14 + n * 0.20;
  const c = mix(hex2rgb('#1d1410'), hex2rgb('#4a3021'), 0.42 + grain);
  return { r: c[0], g: c[1], b: c[2], rough: 0.70 + grain * 0.22, metal: 0, height: 0.5 + grain * 0.6 };
});

/* 织物（柄卷/缠绳）：斜纹十字编织 */
def('fabric', (u, v) => {
  const a = Math.sin((u * 44 + v * 44) * Math.PI) * 0.5 + 0.5;
  const b = Math.sin((u * 44 - v * 44) * Math.PI) * 0.5 + 0.5;
  const twill = Math.max(a, b);
  const n = fbm(u * 24, v * 24, 12, 3, 101);
  const c = mix(hex2rgb('#c9c9cd'), hex2rgb('#f2f2f4'), 0.3 + twill * 0.45 + n * 0.15);
  return { r: c[0], g: c[1], b: c[2], rough: 0.78 + twill * 0.08, metal: 0, height: 0.4 + twill * 0.45 + n * 0.08 };
});

/* 骨/象牙：细腻的有机纹理 */
def('bone', (u, v) => {
  const n = fbm(u * 14, v * 5, 8, 4, 111);
  const lines = Math.abs(Math.sin((v * 9 + n * 2) * Math.PI)) * 0.4;
  const c = mix(hex2rgb('#a89470'), hex2rgb('#efe4cc'), 0.55 + n * 0.5 - lines * 0.2);
  return { r: c[0], g: c[1], b: c[2], rough: 0.35 + n * 0.12, metal: 0, height: 0.5 + n * 0.12 };
});

/* 黑曜石：黑玻璃质，带流纹 */
def('obsidian', (u, v) => {
  const flow = fbm(u * 5, v * 3, 4, 5, 121);
  const cracks = Math.max(0, 1 - Math.abs((fbm(u * 30, v * 30, 16, 3, 123) - 0.5)) * 8);
  const c = mix(hex2rgb('#0a0a10'), hex2rgb('#2a2233'), flow * 0.7 + cracks * 0.25);
  return { r: c[0], g: c[1], b: c[2], rough: 0.1 + flow * 0.12, metal: 0.55, height: 0.5 + flow * 0.2 };
});

/* 金丝/錾刻底：细密的旋涡线条（做护手装饰） */
def('filigree', (u, v) => {
  const swirl = Math.sin((Math.atan2(v - 0.5, u - 0.5) * 8) + Math.hypot(u - 0.5, v - 0.5) * 30) * 0.5 + 0.5;
  const band = Math.sin((u * 18 + Math.sin(v * 10) * 2) * Math.PI) * 0.5 + 0.5;
  const m = Math.pow(swirl * 0.6 + band * 0.4, 2.6);
  const c = mix(hex2rgb('#46392a'), hex2rgb('#d3b071'), m);
  return { r: c[0], g: c[1], b: c[2], rough: 0.3 + (1 - m) * 0.2, metal: 1, height: 0.35 + m * 0.55 };
});

/* 鳞片（龙/蛇皮） */
def('scale', (u, v) => {
  const w = worley(u, v, 14, 131);
  const edge = Math.pow(w.edge * 6, 1.6);
  const c = mix(hex2rgb('#0d2a26'), hex2rgb('#2f7f6f'), clamp01(0.35 + edge * 0.6 + w.id * 0.25));
  return { r: c[0], g: c[1], b: c[2], rough: 0.25 + (1 - edge) * 0.25, metal: 0.5, height: 0.35 + edge * 0.5 };
});

/* 陨铁：暗银色 + 魏德曼花纹 */
def('meteor', (u, v) => {
  const w = fbm(u * 4, v * 4, 4, 5, 141);
  const lines = Math.abs(Math.sin((u * 7 + v * 5 + w * 8) * Math.PI));
  const t = Math.pow(1 - lines, 8);
  const c = mix(hex2rgb('#3a3d44'), hex2rgb('#9aa3ad'), t * 0.8 + w * 0.25);
  return { r: c[0], g: c[1], b: c[2], rough: 0.32 + w * 0.2, metal: 1, height: 0.5 + t * 0.1 };
});

/* 中性灰白版本（给“皮肤色”用，避免颜色被乘脏） */
def('fabric-neutral', (u, v) => {
  const a = Math.sin((u * 44 + v * 44) * Math.PI) * 0.5 + 0.5;
  const b = Math.sin((u * 44 - v * 44) * Math.PI) * 0.5 + 0.5;
  const twill = Math.max(a, b);
  const c = 235 - twill * 32;
  return { r: c, g: c, b: c, rough: 0.8 + twill * 0.08, metal: 0, height: 0.4 + twill * 0.45 };
});
def('wood-neutral', (u, v) => {
  const warp = (fbm(u * 2, v * 5, 4, 4, 81) - 0.5) * 0.35;
  const rings = Math.sin((u * 26 + warp * 10) * Math.PI * 2) * 0.5 + 0.5;
  const c = 215 - rings * 40;
  return { r: c * 1.02, g: c, b: c * 0.98, rough: 0.5 + rings * 0.1, metal: 0, height: 0.5 + rings * 0.2 };
});
def('leather-neutral', (u, v) => {
  const w = worley(u, v, 34, 9);
  const n = fbm(u * 22, v * 22, 12, 3, 91);
  const grain = (1 - w.edge * 6) * 0.14 + n * 0.20;
  const c = 210 + grain * 120;
  return { r: c, g: c * 0.98, b: c * 0.96, rough: 0.72 + grain * 0.2, metal: 0, height: 0.5 + grain * 0.6 };
});

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/* ------------------------------------------------------------ 对外接口 */

/** 获取某材质的贴图组（缓存） */
export function getSurface(kind) {
  const f = LIB[kind] || LIB.steel;
  const raw = f();
  if (!raw._tex) {
    raw._tex = {
      map: toTexture(raw.color, { srgb: true }),
      orm: toTexture(raw.orm),
      normal: toTexture(raw.normal),
    };
  }
  return raw._tex;
}

/** 释放（页面切换时用） */
export function disposeSurfaces() {
  for (const k of Object.keys(LIB)) {
    const t = LIB[k]._t;
    if (t && t._tex) { t._tex.map.dispose(); t._tex.orm.dispose(); t._tex.normal.dispose(); delete t._tex; }
  }
}

/** 花瓣/火花用的柔和光点贴图（非平铺） */
export function makeSprite(kind = 'soft') {
  const key = '__sprite_' + kind;
  if (LIB[key]) return LIB[key];
  const s = 128;
  const c = canvas(s);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  if (kind === 'soft') {
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
  } else if (kind === 'streak') {
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.2, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
  } else if (kind === 'petal') {
    ctx.clearRect(0, 0, s, s);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(s / 2, s * 0.08);
    ctx.bezierCurveTo(s * 0.95, s * 0.28, s * 0.9, s * 0.85, s / 2, s * 0.95);
    ctx.bezierCurveTo(s * 0.1, s * 0.85, s * 0.05, s * 0.28, s / 2, s * 0.08);
    ctx.fill();
  }
  ctx.fillStyle = g;
  if (kind !== 'petal') { ctx.fillRect(0, 0, s, s); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  LIB[key] = t;
  return t;
}
