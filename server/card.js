/**
 * 分享卡 —— 服务端生成 SVG。
 *
 * 为什么不在这里出 PNG：
 *   Discord / 微信 / X 的链接预览图只吃位图，SVG 会被忽略。但这一层不该负责
 *   光栅化 —— 那需要字体引擎或 Chromium，一旦搬进生产就多了一个必须常驻的
 *   重依赖。所以：服务端出 SVG（零依赖、可缓存、能直接当 <img> 用），
 *   PNG 由浏览器在用户点「下载」时用 canvas 现画，质量最高且部署无额外成本。
 *
 * 字体：
 *   只嵌拉丁子集（baloo-2-latin / nunito-latin），因为品牌字体本来就只有拉丁。
 *   中文用户名会回退到系统字体 —— 这是已知限制，写在 ROADMAP 里，不假装支持。
 *
 * 头像：
 *   前端 VoxelAvatar 用 FNV-1a 哈希映射到 16 张内置图。这里必须用同一份算法，
 *   否则卡片和页面上的头像会不是同一只小马。所以下面的 hashString 与
 *   client/src/components/Voxel.tsx 的 AVATAR_COUNT / 哈希保持一致，
 *   并由 scripts/test-card.mjs 逐用户比对两边算出的文件名。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, '..', 'client', 'public');

export const AVATAR_COUNT = 16;

/** 与 client/src/components/Voxel.tsx 完全一致的 FNV-1a。 */
export function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function avatarFile(username) {
  const index = username.toLowerCase() === 'pony' ? 1 : (hashString(username) % AVATAR_COUNT) + 1;
  return `avatar-${String(index).padStart(2, '0')}.webp`;
}

/* ---------------------------------------------------------------- */
/* 小工具                                                            */
/* ---------------------------------------------------------------- */

const XML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

/** SVG 里的文本必须先转义 —— 用户名是用户输入，不能直接拼。 */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => XML[c]);
}

let fontCache = null;
function fonts() {
  if (fontCache) return fontCache;
  const read = (file) => {
    try {
      return fs.readFileSync(path.join(publicDir, 'fonts', file)).toString('base64');
    } catch {
      return null;
    }
  };
  fontCache = { display: read('baloo-2-latin.woff2'), body: read('nunito-latin.woff2') };
  return fontCache;
}

function avatarDataUri(username) {
  try {
    const file = path.join(publicDir, 'avatars', avatarFile(username));
    return `data:image/webp;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}

/**
 * 数值兜底。
 * 卡片是对外接口，不能假设上游一定给到完美的数字 —— null / undefined / NaN
 * 直接进模板会变成 "NaN%" 或者干脆抛错（`null.toFixed()`）。
 */
function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function pctText(value, digits = 1) {
  return `${num(value).toFixed(digits)}%`;
}

function initials(name) {
  return name.slice(0, 1).toUpperCase();
}

/* ---------------------------------------------------------------- */
/* 卡片本体                                                          */
/* ---------------------------------------------------------------- */

/**
 * @param {object} p
 * @param {'wide'|'square'} p.shape  wide = 1200×630（链接预览 / OG），square = 1080×1080（Discord 发图）
 */
export function buildCard(player, profile, opts = {}) {
  const shape = opts.shape === 'square' ? 'square' : 'wide';
  const W = shape === 'wide' ? 1200 : 1080;
  const H = shape === 'wide' ? 630 : 1080;

  const tier = profile.tier || { name: 'Unranked', color: '#7c8497' };
  const ranked = Boolean(profile.placementDone);
  const winRate = pctText(profile.winRate);
  const matches = num(profile.matches);
  const peakElo = num(profile.peakElo);
  const bestStreak = num(profile.bestStreak);
  const rankNo = num(profile.rank);
  const name = player.username;
  const avatar = avatarDataUri(name);
  const f = fonts();

  // 版式：两种形状共用同一套视觉语言，只是行间距不同。
  const S = shape === 'wide' ? 1 : 1.22; // 方形版整体放大约 22%
  const pad = 72 * S;
  const eloSize = shape === 'wide' ? 132 : 150;
  const nameSize = 62 * S;

  const recent = (Array.isArray(profile.recentForm) ? profile.recentForm : []).slice(0, 5);

  // 页脚贴底。宽版只留 58（线 + 一行业务文案），因为 630 高寸土寸金，
  // 而「最近 5 场」方块必须落在页脚线之上 —— 第一版两者叠在一起了。
  const footerLineY = H - (shape === 'wide' ? 58 : 96);

  const bg = `
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0.35" y2="1">
        <stop offset="0" stop-color="#1a1f2e"/>
        <stop offset="0.55" stop-color="#111420"/>
        <stop offset="1" stop-color="#0a0c13"/>
      </linearGradient>
      <radialGradient id="glow" cx="0.78" cy="0.18" r="0.62">
        <stop offset="0" stop-color="${esc(tier.color)}" stop-opacity="0.20"/>
        <stop offset="1" stop-color="${esc(tier.color)}" stop-opacity="0"/>
      </radialGradient>
      <pattern id="grid" width="48" height="48" patternUnits="userSpaceOnUse">
        <path d="M48 0H0V48" fill="none" stroke="#f5f2ea" stroke-opacity="0.028" stroke-width="1"/>
      </pattern>
      ${f.display ? `<style>@font-face{font-family:'Baloo2';src:url(data:font/woff2;base64,${f.display}) format('woff2');font-weight:400 800;font-display:block;}
        @font-face{font-family:'NunitoX';src:url(data:font/woff2;base64,${f.body}) format('woff2');font-weight:400 800;font-display:block;}</style>` : ''}
    </defs>`;

  // 这两个变量是**表现属性的值**，不是 CSS 声明，所以不能带结尾分号。
  // SVG 里 font-family="a,b" 是属性；font-family:a,b; 是样式表里的写法。
  // 混用的后果：分号会把值截断，属性里残留半个引号，整份文档变成非法 XML，
  // 浏览器直接拒绝把它当图片加载（PNG 导出失败的根因就是这个）。
  const display = `font-family="'Baloo2','Baloo 2',system-ui,sans-serif"`;
  const body = `font-family="'NunitoX','Nunito',system-ui,sans-serif"`;

  /* 头像块 */
  const avatarSize = shape === 'wide' ? 132 : 220;
  const avatarY = pad;
  const avatarBlock = avatar
    ? `<image href="${avatar}" x="${pad}" y="${avatarY}" width="${avatarSize}" height="${avatarSize}"
         preserveAspectRatio="xMidYMid slice" clip-path="url(#avatarClip)"/>`
    : `<rect x="${pad}" y="${avatarY}" width="${avatarSize}" height="${avatarSize}" fill="#1f2434"/>
       <text x="${pad + avatarSize / 2}" y="${avatarY + avatarSize * 0.68}" text-anchor="middle"
         fill="#f5f2ea" font-size="${avatarSize * 0.5}" ${display} font-weight="800">${esc(initials(name))}</text>`;

  /* 文案行 */
  const nameY = avatarY + avatarSize * 0.52;
  const nameX = pad + avatarSize + 28;
  const subY = nameY + 40 * S;

  /* ELO 大数字。
     基线要下移足够多：132px 的字号，cap-height 约 0.7em，标签若只让出 34px
     就会被数字压住（第一版截图里 "CURRENT ELO" 和 "1452" 叠在一起）。 */
  const eloText = ranked ? String(num(profile.elo)) : '';
  // 未定级时不要在 132px 的位置上画一个破折号 —— 它会渲染成一根粗白条，
  // 看着像图片坏了（第一版截图就是这样）。改成把剩余场次放大，直接给信息。
  const placementLeft = Math.max(0, num(profile.placementTotal, 5) - num(profile.placementCount));
  const eloLabelY = shape === 'wide' ? 404 : 742;
  const eloBaselineY = eloLabelY + eloSize * 0.86;

  /* 最近 5 场：宽版横排、方版在下方 */
  const dot = shape === 'wide' ? 40 : 48;
  // 宽版把方块放到右侧数据列下方 —— 左侧被 132px 的 ELO 占满，硬塞会顶穿页脚。
  const formY = shape === 'wide' ? 470 : 902;
  const formX = shape === 'wide' ? W - pad - (dot + 8) * recent.length + 8 : pad;

  const formMarkup = recent
    .map((m, i) => {
      const x = formX + i * (dot + 8);
      const win = m === 'W';
      return `<g>
        <rect x="${x}" y="${formY}" width="${dot}" height="${dot}" rx="3"
          fill="${win ? '#5fd68c' : '#ff6478'}" fill-opacity="0.14"
          stroke="${win ? '#5fd68c' : '#ff6478'}" stroke-opacity="0.45"/>
        <text x="${x + dot / 2}" y="${formY + dot * 0.7}" text-anchor="middle"
          fill="${win ? '#5fd68c' : '#ff6478'}" font-size="${dot * 0.5}" ${body} font-weight="800">${win ? 'W' : 'L'}</text>
      </g>`;
    })
    .join('');

  /* 右侧数据列 */
  const statsX = shape === 'wide' ? W - pad : pad;
  const statsAnchor = shape === 'wide' ? 'end' : 'start';
  const statsY = shape === 'wide' ? pad + 34 : 470;
  const statLine = (label, value, y, color = '#f5f2ea') => `
    <text x="${statsX}" y="${y}" text-anchor="${statsAnchor}" fill="#f5f2ea" fill-opacity="0.42"
      font-size="14" ${body} letter-spacing="2.4">${esc(label)}</text>
    <text x="${statsX}" y="${y + 30}" text-anchor="${statsAnchor}" fill="${color}"
      font-size="30" ${display} font-weight="800">${esc(value)}</text>`;

  // 方版中段不能留白：1200×630 的横版式拉成 1080×1080 后，中间会出现
  // 一整片空场（第一版截图里 y=380~900 什么都没有）。所以方版把四项统计
  // 排成两列塞进中段。
  const squareStat = (label, value, x, y, anchor = 'start') => `
    <text x="${x}" y="${y}" text-anchor="${anchor}" fill="#f5f2ea" fill-opacity="0.42"
      font-size="15" ${body} letter-spacing="2.4">${esc(label)}</text>
    <text x="${x}" y="${y + 42}" text-anchor="${anchor}" fill="#f5f2ea"
      font-size="44" ${display} font-weight="800">${esc(value)}</text>`;

  const rightStats =
    shape === 'wide'
      ? [
          statLine('WIN RATE', ranked ? winRate : '—', statsY),
          statLine('MATCHES', String(matches), statsY + 92),
          statLine('PEAK ELO', ranked ? String(peakElo) : '—', statsY + 184)
        ].join('')
      : [
          squareStat('WIN RATE', ranked ? winRate : '—', pad, 470),
          squareStat('MATCHES', String(matches), W / 2 + 20, 470),
          squareStat('PEAK ELO', ranked ? String(peakElo) : '—', pad, 600),
          squareStat('BEST STREAK', String(bestStreak), W / 2 + 20, 600)
        ].join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name)} — ${esc(tier.name)} ${esc(eloText)} ELO">
  ${bg}
  <clipPath id="avatarClip"><rect x="${pad}" y="${avatarY}" width="${avatarSize}" height="${avatarSize}" rx="4"/></clipPath>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#grid)"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  <rect x="0" y="0" width="${W}" height="3" fill="${esc(tier.color)}" fill-opacity="0.7"/>

  <text x="${pad}" y="${pad - 18}" fill="#f4c94d" font-size="15" ${body} font-weight="800" letter-spacing="5">HAPPY PONY ARENA</text>
  <text x="${W - pad}" y="${pad - 18}" text-anchor="end" fill="#f5f2ea" fill-opacity="0.3" font-size="13" ${body} letter-spacing="2.6">OFFICIAL TOURNAMENTS</text>

  ${avatarBlock}

  <text x="${nameX}" y="${nameY}" fill="#f5f2ea" font-size="${nameSize}" ${display} font-weight="800" letter-spacing="0.5">${esc(name)}</text>
  <text x="${nameX}" y="${subY}" fill="${esc(tier.color)}" font-size="${24 * S}" ${body} font-weight="800" letter-spacing="3">${esc(tier.name.toUpperCase())}</text>
  <text x="${nameX}" y="${subY + 30 * S}" fill="#f5f2ea" fill-opacity="0.38" font-size="${14 * S}" ${body} letter-spacing="2.2">${esc(player.country || 'GLOBAL')}${rankNo ? ` · RANK #${rankNo}` : ''}</text>

  <text x="${pad}" y="${eloLabelY}" fill="#f5f2ea" fill-opacity="0.32" font-size="14" ${body} letter-spacing="2.8">${ranked ? 'CURRENT ELO' : 'PLACEMENT LEFT'}</text>
  ${ranked
    ? `<text x="${pad}" y="${eloBaselineY}" fill="#f5f2ea" font-size="${eloSize}" ${display} font-weight="800">${esc(eloText)}</text>`
    : `<text x="${pad}" y="${eloBaselineY}" fill="#f5f2ea" font-size="${eloSize * 0.8}" ${display} font-weight="800">${placementLeft} ${placementLeft === 1 ? 'match' : 'matches'}</text>
       <text x="${pad}" y="${eloBaselineY + 30}" fill="#f5f2ea" fill-opacity="0.3" font-size="14" ${body} letter-spacing="2">THEN THE LADDER OPENS</text>`}

  ${rightStats}

  ${recent.length ? `<text x="${formX}" y="${formY - 14}" text-anchor="start" fill="#f5f2ea" fill-opacity="0.3" font-size="12" ${body} letter-spacing="2.4">LAST ${recent.length}</text>${formMarkup}` : ''}

  <line x1="${pad}" y1="${footerLineY}" x2="${W - pad}" y2="${footerLineY}" stroke="#f5f2ea" stroke-opacity="0.09"/>
  <text x="${pad}" y="${footerLineY + 30}" fill="#f5f2ea" fill-opacity="0.26" font-size="13" ${body} letter-spacing="2">happyponyarena.gg</text>
  <text x="${W - pad}" y="${footerLineY + 30}" text-anchor="end" fill="#f5f2ea" fill-opacity="0.26" font-size="13" ${body} letter-spacing="1.6">THE HERD IS OPEN</text>
</svg>`;
}
