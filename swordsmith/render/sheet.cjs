/* 多角度接触表：同一把武器拍 3 个角度，拼成一张图，方便快速迭代 */
const path = require('path');
const fs = require('fs');
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');

const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

(async () => {
  const id = get('id') || '';
  const out = get('out') || '/tmp/sheet.png';
  const w = 520, h = 760;
  const port = get('port', process.env.PORT || 4173);
  const views = [
    { cz: 0.0, rx: '0.02', d: '' },
    { cz: 1.35, rx: '0.05', d: '' },
    { cz: 0.35, rx: '-0.25', d: '' },
  ];
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    defaultViewport: { width: w, height: h, deviceScaleFactor: 1 },
    executablePath: '/tmp/chromium', headless: 'shell',
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message));
  const shots = [];
  for (const v of views) {
    const q = new URLSearchParams({ shot: '1', id, cz: v.cz, rx: v.rx });
    if (v.d) q.set('d', v.d);
    await page.goto(`http://127.0.0.1:${port}/preview/index.html?${q}`, { waitUntil: 'networkidle0', timeout: 60000 });
    await page.waitForFunction('window.__ready && window.__ready()', { timeout: 30000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 700));
    const buf = await page.screenshot({ encoding: 'binary' });
    shots.push('data:image/png;base64,' + Buffer.from(buf).toString('base64'));
  }
  const info = await page.evaluate(() => (window.__shot ? window.__shot() : null)).catch(() => null);
  const html = `<html><body style="margin:0;background:#0a0c12;display:flex">
    ${shots.map((s) => `<img src="${s}" style="width:${w}px;height:${h}px">`).join('')}
  </body></html>`;
  const p2 = await browser.newPage();
  await p2.setViewport({ width: w * 3, height: h });
  await p2.setContent(html, { waitUntil: 'load' });
  await p2.screenshot({ path: path.resolve(out) });
  console.log(JSON.stringify({ info, errs }));
  await browser.close();
})().catch((e) => { console.error('SHEET FAIL', e.message); process.exit(1); });
