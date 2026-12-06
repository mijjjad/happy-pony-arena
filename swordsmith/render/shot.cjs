/* 截图工具：无头 Chromium（SwiftShader WebGL2）渲染预览页并保存 PNG。
 * 用法: node shot.cjs --id katana-sakura --out ../thumbs/katana-sakura.png [--w 720 --h 900]
 * 依赖: 需在 LD_LIBRARY_PATH 中提供 chromium 运行库（见 README）
 */
const path = require('path');
const fs = require('fs');
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');

const args = process.argv.slice(2);
const get = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : d;
};

(async () => {
  const id = get('id', '');
  const out = get('out', '');
  const w = Number(get('w', 720));
  const h = Number(get('h', 900));
  const d = get('d', '');
  const y = get('y', '');
  const rx = get('rx', '');
  const cz = get('cz', '');
  const nofx = get('nofx', '');
  const port = get('port', process.env.PORT || 4173);
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    defaultViewport: { width: w, height: h, deviceScaleFactor: 1 },
    executablePath: '/tmp/chromium',
    headless: 'shell',
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
  const q = new URLSearchParams({ shot: '1' });
  if (id) q.set('id', id);
  if (d) q.set('d', d);
  if (y) q.set('y', y);
  if (rx) q.set('rx', rx);
  if (cz) q.set('cz', cz);
  if (nofx) q.set('nofx', '1');
  const url = `http://127.0.0.1:${port}/preview/index.html?${q}`;
  await page.goto(url, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForFunction('window.__ready && window.__ready()', { timeout: 30000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, Number(get('wait', 900))));
  const info = await page.evaluate(() => (window.__shot ? window.__shot() : null)).catch(() => null);
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    await page.screenshot({ path: path.resolve(out) });
  }
  console.log(JSON.stringify({ info, errors }, null, 0));
  await browser.close();
})().catch((e) => { console.error('SHOT FAIL', e.message); process.exit(1); });
