/* 总览海报：53 件武器拼成一张大图，用于整体质量评估 / 对外展示。
 * 用法: node render/poster.cjs [--out poster.png] [--cols 7] [--w 340]
 *
 * 和 thumbs 的区别：thumbs 是单件资产；这张是用来「一眼看完全部」的，
 * 每格带编号、中文名、英文名、档位色标。
 */
const path = require('path');
const fs = require('fs');
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');

const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const root = path.resolve(__dirname, '..');
const out = get('out', path.join(root, 'poster.png'));
const cols = Number(get('cols', 7));
const W = Number(get('w', 330));
const H = Math.round(W * 1.22);

const TIER = {
  iron:       { label: '黑铁', color: '#9aa6b4' },
  forged:     { label: '名匠', color: '#7fc6a8' },
  arcane:     { label: '灵力', color: '#7fd0ff' },
  legend:     { label: '史诗', color: '#ffd76a' },
  chaos:      { label: '狂想', color: '#ff9fd0' },
  apocalypse: { label: '末日', color: '#ff8a7a' },
};
const ORDER = ['iron', 'forged', 'arcane', 'legend', 'chaos', 'apocalypse'];

const report = JSON.parse(fs.readFileSync(path.join(root, 'glb-report.json'), 'utf8'));
const items = ORDER.flatMap((t) =>
  report.report.filter((r) => r.ok && r.tier === t).sort((a, b) => a.id.localeCompare(b.id)));

const missing = items.filter((it) => !fs.existsSync(path.join(root, 'thumbs', it.id + '.png')));
if (missing.length) { console.error('缺缩略图:', missing.map((m) => m.id)); process.exit(1); }

const cell = (it, i) => {
  const t = TIER[it.tier] || { label: it.tier, color: '#888' };
  const b64 = fs.readFileSync(path.join(root, 'thumbs', it.id + '.png')).toString('base64');
  return `<figure>
    <div class="n">${String(i + 1).padStart(2, '0')}</div>
    <img src="data:image/png;base64,${b64}">
    <figcaption>
      <div class="cn">${it.name}</div>
      <div class="en">${it.nameEn || ''}</div>
      <div class="meta"><span class="tier" style="color:${t.color};border-color:${t.color}44">${t.label}</span><span>${it.type}</span><span>${it.mass} kg</span></div>
    </figcaption>
  </figure>`;
};

const counts = ORDER.map((t) => `${TIER[t].label} ${items.filter((i) => i.tier === t).length}`).join(' · ');

const html = `<!doctype html><meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  body { margin:0; background:#080b10; color:#e8eef8;
         font-family: -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif; }
  header { padding: 34px 36px 22px; display:flex; align-items:flex-end; gap:22px; flex-wrap:wrap; }
  h1 { margin:0; font-size:38px; letter-spacing:2px; font-weight:800; }
  h1 em { font-style:normal; color:#ffd76a; }
  .sub { color:#8494aa; font-size:15px; letter-spacing:1px; padding-bottom:6px; }
  .grid { display:grid; grid-template-columns: repeat(${cols}, ${W}px); gap:0; }
  figure { margin:0; position:relative; background:
      radial-gradient(ellipse at 50% 62%, #12171f 0%, #0a0e14 60%, #080b10 100%);
      border-right:1px solid #12161d; border-bottom:1px solid #12161d;
      display:flex; flex-direction:column; }
  figure img { width:100%; height:${H - 84}px; object-fit:contain; display:block; padding:2px 0; }
  .n { position:absolute; top:8px; left:10px; font:600 11px ui-monospace,monospace;
       color:#39424f; letter-spacing:1px; }
  figcaption { padding:0 10px 11px; }
  .cn { font-size:14px; font-weight:650; color:#e6ecf6; letter-spacing:.5px;
        white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .en { font-size:9.5px; color:#5a6675; letter-spacing:.3px; margin-top:1px;
        white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .meta { display:flex; gap:6px; align-items:center; margin-top:5px; font-size:9.5px; color:#7189a3; }
  .tier { border:1px solid; border-radius:3px; padding:0 4px; font-size:9px; letter-spacing:.5px; }
  footer { padding:20px 36px 60px; color:#3f4a5a; font-size:12px; letter-spacing:.5px; }
</style>
<header>
  <h1>SWORDSMITH <em>· 53</em></h1>
  <div class="sub">${counts}</div>
</header>
<div class="grid">
${items.map(cell).join('')}
</div>
<footer>glb/&lt;id&gt;.glb · 单位米 · +Y 为刀尖方向 · 只含网格与材质（特效是运行时图层）</footer>`;

(async () => {
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    executablePath: '/tmp/chromium', headless: 'shell',
  });
  const page = await browser.newPage();
  await page.setViewport({ width: cols * W, height: 1000, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 400));
  await page.screenshot({ path: out, fullPage: true });
  await browser.close();
  const kb = Math.round(fs.statSync(out).size / 1024);
  console.log(JSON.stringify({ out, items: items.length, cols, cell: `${W}x${H}`, kb }));
})().catch((e) => { console.error('POSTER FAIL', e.message); process.exit(1); });
