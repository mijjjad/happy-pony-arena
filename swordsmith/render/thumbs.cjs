/* 批量缩略图：给图鉴列表用（1 张/武器，320x420，透明背景更好看但这里用深底）
 * node thumbs.cjs [--ids a,b | --all]
 */
const path = require('path');
const fs = require('fs');
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');

const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const root = path.resolve(__dirname, '..');
const outDir = path.resolve(root, 'thumbs');

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    defaultViewport: { width: 320, height: 420, deviceScaleFactor: 2 },
    executablePath: '/tmp/chromium', headless: 'shell',
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const port = process.env.PORT || 4173;
  await page.goto(`http://127.0.0.1:${port}/preview/index.html?shot=1`, { waitUntil: 'networkidle0' });
  await page.waitForFunction('window.__ready && window.__ready()', { timeout: 30000 });
  const ids = get('ids') ? get('ids').split(',') : await page.evaluate(() => window.__ids());
  let n = 0;
  for (const id of ids) {
    await page.evaluate((i) => window.__show(i), id);
    await new Promise((r) => setTimeout(r, 260));
    const file = path.join(outDir, id + '.png');
    await page.screenshot({ path: file });
    n++;
  }
  console.log(JSON.stringify({ count: n, errs }));
  await browser.close();
})().catch((e) => { console.error('THUMBS FAIL', e.message); process.exit(1); });
