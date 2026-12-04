/* 导出 GLB：每把武器一份 swordsmith/glb/<id>.glb（只含模型，不含特效）
 * 输出目录刻意放在 glb/ 而不是 dist/：dist/ 在仓库 .gitignore 里，不会被提交。
 * 用法: node export.cjs [--ids id1,id2 | --all]
 */
const path = require('path');
const fs = require('fs');
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');
const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const root = path.resolve(__dirname, '..');
const outDir = path.resolve(root, process.env.GLB_DIR || 'glb');

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    defaultViewport: { width: 600, height: 800 },
    executablePath: '/tmp/chromium', headless: 'shell',
  });
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${process.env.PORT || 4173}/preview/index.html?shot=1`, { waitUntil: 'networkidle0' });
  await page.waitForFunction('window.__ready && window.__ready()', { timeout: 30000 });
  const ids = get('ids') ? get('ids').split(',') : await page.evaluate(() => window.__ids ? window.__ids() : []);
  const report = [];
  for (const id of ids) {
    try {
      // 一次评估里同时拿 GLB 和元信息：__export 内部会 show(id)，
      // 之后 current 就是这件武器，所以必须在同一次调用里取，不能分两次（会串到别的武器）
      const one = await page.evaluate(async (w) => {
        const bytes = await window.__export(w);
        const cur = window.__current();
        return {
          bytes: Array.from(bytes),
          meta: {
            mass: cur.mass, length: cur.length,
            grip: cur.grip, gripLen: cur.gripLen,
            name: cur.spec.name, nameEn: cur.spec.nameEn,
            tier: cur.spec.tier, tierName: cur.spec.tierName, type: cur.spec.type,
          },
        };
      }, id);
      const bytes = Uint8Array.from(one.bytes);
      const meta = one.meta;
      const file = path.join(outDir, id + '.glb');
      fs.writeFileSync(file, Buffer.from(bytes));
      report.push({ id, bytes: bytes.length, ok: true, ...meta });
    } catch (e) {
      report.push({ id, ok: false, err: e.message });
    }
  }
  // 报告同时给「数组」和「id→条目」两种形态，取用方便
  const byId = Object.fromEntries(report.filter((r) => r.ok).map((r) => [r.id, r]));
  fs.writeFileSync(path.resolve(root, 'glb-report.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), count: report.length, report, byId, errs }, null, 2));
  console.log(JSON.stringify({ count: report.length, failed: report.filter(r => !r.ok).length, bytes: report.reduce((a, r) => a + (r.bytes || 0), 0) }));
  await browser.close();
})().catch((e) => { console.error('EXPORT FAIL', e.message); process.exit(1); });
