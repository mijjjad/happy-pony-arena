/* 生成 catalog/index.html —— 武器图鉴（离线可看，双击就能开）
 * node render/catalog.cjs
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const thumbs = path.join(root, 'thumbs');
const glbDir = path.join(root, 'glb');
const srcDir = path.join(root, 'src', 'weapons');
const outFile = path.join(root, 'catalog', 'index.html');

const FILES = ['legacy', 'crafted', 'arcane', 'legend', 'chaos', 'apocalypse'];
const TIER_ORDER = ['iron', 'forged', 'arcane', 'legend', 'chaos', 'apocalypse'];
const TIER_LABEL = {
  iron: '黑铁', forged: '名匠', arcane: '灵力',
  legend: '史诗', chaos: '狂想', apocalypse: '末日',
};

function field(block, key) {
  const m = block.match(new RegExp(key + "\\s*:\\s*'([^']*)'"));
  return m ? m[1] : '';
}

/* glb-report.json 里有每件的质量/长度/握长（由 export.cjs 从运行时抓的），
   清单文档要用它；没有报告就退化成只显示 id。 */
const reportPath = path.join(root, 'glb-report.json');
const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : { byId: {} };
const R = report.byId || {};

const items = [];
for (const name of FILES) {
  const code = fs.readFileSync(path.join(srcDir, name + '.js'), 'utf8');
  const blocks = code.split('defineWeapon({').slice(1);
  for (const seg of blocks) {
    const block = seg.split('\n});')[0];
    const id = field(block, 'id');
    if (!id) continue;
    items.push({
      id,
      name: field(block, 'name'),
      en: field(block, 'nameEn'),
      tier: field(block, 'tier'),
      tierName: field(block, 'tierName'),
      type: field(block, 'type'),
      origin: field(block, 'origin'),
      mass: R[id]?.mass ?? null,
      length: R[id]?.length ?? null,
      gripLen: R[id]?.grip?.length ?? null,
      nameEn: R[id]?.nameEn || field(block, 'nameEn'),
      hasThumb: fs.existsSync(path.join(thumbs, id + '.png')),
      sizeKb: fs.existsSync(path.join(glbDir, id + '.glb'))
        ? Math.round(fs.statSync(path.join(glbDir, id + '.glb')).size / 1024)
        : 0,
    });
  }
}

items.sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) || a.id.localeCompare(b.id));

const card = (it) => `
  <a class="card" href="../preview/index.html?id=${it.id}" target="_blank" rel="noopener">
    <div class="thumb">${it.hasThumb
      ? `<img src="../thumbs/${it.id}.png" alt="${it.name}" loading="lazy">`
      : '<div class="missing">无预览</div>'}</div>
    <div class="meta">
      <div class="name">${it.name}</div>
      <div class="en">${it.en}</div>
      <div class="tags"><span class="tier ${it.tier}">${it.tierName}</span><span>${it.type}</span></div>
      <div class="files">${it.sizeKb ? `glb/${it.id}.glb · ${it.sizeKb} KB` : '<span class="warn">缺 GLB</span>'}</div>
    </div>
  </a>`;

const section = (tier) => {
  const list = items.filter((i) => i.tier === tier);
  if (!list.length) return '';
  return `
<h2 id="${tier}">${TIER_LABEL[tier]}<span class="count">${list.length}</span></h2>
<div class="grid">${list.map(card).join('')}</div>`;
};

const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>武器图鉴 · ${items.length} 件</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin:0; background:#07080c; color:#dfe4ee;
         font:14px/1.55 -apple-system,"PingFang SC","Microsoft YaHei",system-ui,sans-serif; }
  header { padding:30px 32px 10px; }
  h1 { margin:0 0 6px; font-size:25px; letter-spacing:.06em; font-weight:600; }
  .sub { color:#7d8798; font-size:13px; }
  .sub code { color:#c8a35a; }
  .tabs { display:flex; gap:8px; padding:16px 32px 6px; flex-wrap:wrap; }
  .tabs a { color:#a8b2c2; text-decoration:none; padding:5px 13px;
            border:1px solid #232a36; border-radius:99px; font-size:13px; }
  .tabs a:hover { border-color:#c8a35a; color:#ffd98a; }
  h2 { margin:26px 32px 0; font-size:15px; font-weight:500; color:#9aa5b5; letter-spacing:.1em; }
  h2 .count { margin-left:8px; color:#5f6a7a; font-size:12px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(198px,1fr));
          gap:14px; padding:14px 32px 8px; }
  .card { display:block; text-decoration:none; color:inherit; background:#0c0f16;
          border:1px solid #1a212c; border-radius:10px; overflow:hidden; transition:.16s; }
  .card:hover { border-color:#c8a35a; transform:translateY(-2px); box-shadow:0 10px 26px #0009; }
  .thumb { aspect-ratio:3/4; background:radial-gradient(circle at 50% 38%,#141a24 0%,#080a0e 70%);
           display:flex; align-items:center; justify-content:center; }
  .thumb img { width:100%; height:100%; object-fit:contain; }
  .missing { color:#4a5464; font-size:12px; }
  .meta { padding:10px 12px 12px; }
  .name { font-weight:600; font-size:14px; }
  .en { color:#6b7686; font-size:11px; margin-top:1px; }
  .tags { display:flex; flex-wrap:wrap; gap:5px; margin-top:7px; font-size:11px; color:#8b96a6; }
  .tags span { background:#11161f; border:1px solid #1d2532; padding:1px 6px; border-radius:4px; }
  .tags .tier.iron { color:#b8c0cc; border-color:#333c48; }
  .tags .tier.forged { color:#8fd0b0; border-color:#245040; }
  .tags .tier.arcane { color:#8fbcff; border-color:#25406a; }
  .tags .tier.legend { color:#ffd98a; border-color:#5a4520; }
  .tags .tier.chaos { color:#ff9fd0; border-color:#5a2444; }
  .tags .tier.apocalypse { color:#ff8a7a; border-color:#5a2620; }
  .files { margin-top:7px; font-size:11px; color:#5f6a7a; font-family:ui-monospace,monospace; }
  .warn { color:#c86a5a; }
  footer { padding:24px 32px 70px; color:#4a5464; font-size:12px; }
</style></head>
<body>
<header>
  <h1>武器图鉴</h1>
  <div class="sub">
    ${items.length} 件 · 六档递进 · 点任意一件进 3D 预览
    （拖动旋转 / 滚轮缩放 / <code>←</code> <code>→</code> 切换 / <code>空格</code> 自动旋转）
  </div>
</header>
<nav class="tabs">
  ${TIER_ORDER.map((t) =>
    `<a href="#${t}">${TIER_LABEL[t]} ${items.filter((i) => i.tier === t).length}</a>`).join('')}
</nav>
${TIER_ORDER.map(section).join('')}
<footer>
  模型：<code>glb/&lt;id&gt;.glb</code> · 只含网格与材质，不含特效（特效是运行时的独立图层）· 单位：米，+Y 为刀尖方向
</footer>
</body></html>`;

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);

/* ---- 同时生成 WEAPONS.md（清单），保证文档和图鉴永远同源 ---- */
{
  const TIERS = [
    ['iron', '黑铁', '无（纯材质）'],
    ['forged', '名匠', '无（花纹与做工）'],
    ['arcane', '灵力', '光晕 / 粒子 / 拖尾'],
    ['legend', '史诗', '完整特效 + 独有奇观'],
    ['chaos', '狂想', '动态机关 / 反常识结构'],
    ['apocalypse', '末日', '极端材质与发光'],
  ];
  const rows = items.filter((i) => i.sizeKb);
  const byTier = (t) => rows.filter((i) => i.tier === t).sort((a, b) => a.id.localeCompare(b.id));
  let md = `# 武器清单\n\n共 **${rows.length}** 件，六个档位递进。每件都给：中文名 / 英文名 / 形制 / 质量 / 全长 / 握长 / GLB 文件。\n\n`;
  md += '## 总览\n\n| 档位 | 数量 | 总重 | 平均长 | 特效语言 |\n|---|---|---|---|---|\n';
  for (const [t, label, fx] of TIERS) {
    const list = byTier(t);
    if (!list.length) continue;
    const mass = list.reduce((a, w) => a + (w.mass || 0), 0).toFixed(1);
    const avgLen = (list.reduce((a, w) => a + (w.length || 0), 0) / list.length * 100).toFixed(0);
    md += `| ${label} \`${t}\` | ${list.length} | ${mass} kg | ${avgLen} cm | ${fx} |\n`;
  }
  md += '\n';
  for (const [t, label] of TIERS) {
    const list = byTier(t);
    if (!list.length) continue;
    md += `## ${label} \`${t}\`（${list.length} 件）\n\n`;
    md += '| 中文名 | English | 形制 | 质量 | 全长 | 握长 | GLB |\n|---|---|---|---|---|---|---|\n';
    for (const w of list) {
      md += `| ${w.name} | ${w.nameEn} | ${w.type} | ${w.mass} kg | ${Math.round((w.length || 0) * 100)} cm | ${Math.round((w.gripLen || 0) * 100)} cm | [${w.id}.glb](../glb/${w.id}.glb) · ${w.sizeKb} KB |\n`;
    }
    md += '\n';
  }
  md += '---\n\n*由 `node render/catalog.cjs` 生成，数据来自 `glb-report.json`（`node render/export.cjs` 产出）。握长 ≥ 30 cm 的一般是双手武器。*\n';
  fs.writeFileSync(path.join(root, 'WEAPONS.md'), md);
}

const missThumb = items.filter((i) => !i.hasThumb).map((i) => i.id);
const missGlb = items.filter((i) => !i.sizeKb).map((i) => i.id);
console.log(JSON.stringify({ items: items.length, missingThumb: missThumb, missingGlb: missGlb }));
