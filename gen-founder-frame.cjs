/**
 * Founder Frame 头像框素材生成器（第二版）。
 *
 * 造型来自 AI 设计稿：方形像素环 + 内嵌金线 + 四角金色四角星。
 * 但 AI 稿有两个不能直接用的问题：
 *   1. 四角星顶到画布边缘，套在头像上会被裁掉；
 *   2. 边缘带抗锯齿，在 40–80px 的显示尺寸上会变成一圈灰边。
 *
 * 所以在 48×48 网格上重绘：保留造型，把星星收进画布，边缘全部硬切。
 * 输出 288×288 SVG（每格 6px）。
 */
const fs = require('node:fs');
const path = require('node:path');

const G = 48;
const PX = 6;
const CX = 23.5;
const CY = 23.5;

const HALF = 21;      // 外框半边长 -> 42 格
const RADIUS = 7;     // 圆角
const RING_IN = 8.2;  // 环内边界（相对外缘）

const DARK = '#2b1b3d';
const VIOLET = '#8f5cf0';
const VIOLET_DEEP = '#5f33b8';
const GOLD = '#f4c94d';
const GOLD_DEEP = '#c79a1e';

/** 到圆角矩形边界的带符号距离：外缘为 0，向内为负。 */
function ringDistance(x, y) {
  const qx = Math.abs(x - CX) - (HALF - RADIUS);
  const qy = Math.abs(y - CY) - (HALF - RADIUS);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  const outside = Math.sqrt(ax * ax + ay * ay);
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - RADIUS;
}

// 四角星收紧两格，确保不碰画布边缘
const starCenters = [
  [10, 10],
  [37, 10],
  [10, 37],
  [37, 37]
];

function isStarCell(x, y) {
  for (const [sx, sy] of starCenters) {
    const dx = Math.abs(x - sx);
    const dy = Math.abs(y - sy);
    if (dx === 0 && dy <= 4) return true;   // 竖臂
    if (dy === 0 && dx <= 4) return true;   // 横臂
  }
  return false;
}

const rects = [];
const push = (x, y, fill) =>
  rects.push(`<rect x="${x * PX}" y="${y * PX}" width="${PX}" height="${PX}" fill="${fill}"/>`);

for (let y = 0; y < G; y += 1) {
  for (let x = 0; x < G; x += 1) {
    const d = ringDistance(x, y);

    // 只画环带：d 在 [-RING_IN, 0] 之间
    if (d > 0.2 || d < -RING_IN) continue;

    if (isStarCell(x, y)) {
      push(x, y, GOLD);
      continue;
    }

    if (d > -1.2) {
      push(x, y, DARK);          // 外缘深描边
    } else if (d > -6.0) {
      push(x, y, VIOLET);        // 紫色主体（占大头）
    } else if (d > -6.9) {
      push(x, y, GOLD_DEEP);     // 内衬金线，贴着头像边缘
    } else if (d > -7.7) {
      push(x, y, VIOLET_DEEP);   // 内缘加深
    } else {
      push(x, y, DARK);          // 内侧细描边
    }
  }
}

// 星星内核压深一格，让它有中心而不是一块纯金
const cores = starCenters
  .map(([sx, sy]) => `<rect x="${sx * PX}" y="${sy * PX}" width="${PX}" height="${PX}" fill="${GOLD_DEEP}"/>`)
  .join('');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${G * PX}" height="${G * PX}" viewBox="0 0 ${G * PX} ${G * PX}" shape-rendering="crispEdges">
<g>${rects.join('')}${cores}</g>
</svg>
`;

const out = path.join('client', 'public', 'shop', 'frame-founder-pixel.svg');
fs.writeFileSync(out, svg, 'utf8');
console.log(`写入 ${out}，${rects.length} 块，${svg.length} 字节`);
