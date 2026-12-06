/* 细节对照表：同一件武器拍若干「微距」特写，用来判断材质/几何细节够不够。
 * 用法: node render/detail.cjs --id katana-sakura [--out /tmp/detail.png] [--cols 3] [--nofx 1]
 *
 * 为什么需要它：整身缩略图只能看「形状对不对」，看不出锻打纹、血槽、缠绳、
 * 刃口研磨带这些真正决定质感的东西 —— 那些必须凑近看。
 */
const path = require('path');
const fs = require('fs');
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');

const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

const id = get('id', 'katana-sakura');
const out = get('out', `/tmp/detail-${id}.png`);
const cols = Number(get('cols', 3));
const nofx = get('nofx', '1');
const wait = Number(get('wait', 700));
const port = get('port', process.env.PORT || 4173);

/* 每个视角：{ 标签, 相机距离 d, 目标高度 y, 水平角 cz, 俯仰 rx }
   距离越近 = 越像微距。y 决定看哪里。 */
const VIEWS = [
  { label: '全身',      d: 2.6, y: 0.05, cz: 0.55, rx: 0.06 },
  { label: '刃根',      d: 0.45, y: 0.16, cz: 0.42, rx: 0.10 },
  { label: '刃中',      d: 0.40, y: 0.55, cz: 0.30, rx: 0.02 },
  { label: '护手',      d: 0.40, y: 0.05, cz: 0.60, rx: 0.14 },
  { label: '柄',        d: 0.42, y: -0.05, cz: 0.80, rx: 0.10 },
  { label: '刃背侧光',  d: 0.50, y: 0.45, cz: -1.05, rx: 0.04 },
];

const W = 640, H = 800;

(async () => {
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
    executablePath: '/tmp/chromium', headless: 'shell',
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)));

  const shots = [];
  for (const v of VIEWS) {
    const q = new URLSearchParams({
      shot: '1', id, d: String(v.d), y: String(v.y), cz: String(v.cz), rx: String(v.rx),
      nofx,
    });
    await page.goto(`http://127.0.0.1:${port}/preview/index.html?${q}`, { waitUntil: 'networkidle0', timeout: 60000 });
    await page.waitForFunction('window.__ready && window.__ready()', { timeout: 30000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, wait));
    const buf = await page.screenshot();
    const b64 = Buffer.from(buf).toString('base64');
    shots.push({ label: v.label, b64 });
    process.stdout.write('.');
  }
  console.log('');
  await browser.close();

  // 用一张 canvas 把 N 张拼起来（浏览器里做，省得引 sharp/jimp）
  const html = `<!doctype html><meta charset="utf-8">
<style>
  body { margin:0; background:#0a0d12; font-family: ui-monospace, monospace; }
  .grid { display:grid; grid-template-columns: repeat(${cols}, ${W}px); }
  figure { margin:0; position:relative; }
  figure img { display:block; width:${W}px; height:${H}px; }
  figcaption { position:absolute; left:14px; top:12px; color:#7fd0ff; font-size:20px;
    letter-spacing:2px; text-shadow:0 0 8px #000; }
  header { color:#e8eef8; font-size:22px; padding:18px 20px 14px; letter-spacing:1px; }
  header b { color:#ffd76a; }
</style>
<header>${id} · <b>细节对照</b> · 每格 = 一个相机位（距离 / 高度 / 方位角）</header>
<div class="grid">
${shots.map((s) => `<figure><img src="data:image/png;base64,${s.b64}"><figcaption>${s.label}</figcaption></figure>`).join('')}
</div>`;

  const b2 = await puppeteer.launch({
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: W * cols, height: H * Math.ceil(shots.length / cols) + 70, deviceScaleFactor: 1 },
    executablePath: '/tmp/chromium', headless: 'shell',
  });
  const p2 = await b2.newPage();
  await p2.setContent(html, { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 350));
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  await p2.screenshot({ path: path.resolve(out), fullPage: true });
  await b2.close();

  console.log(JSON.stringify({ id, out: path.resolve(out), tiles: shots.length, errors }));
})().catch((e) => { console.error('DETAIL FAIL', e.message); process.exit(1); });
