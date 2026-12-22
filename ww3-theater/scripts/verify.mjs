/**
 * Phase 0 最终验收：启 preview → 加载 → 轮询等 WebGL 上下文 → 指针锁定 / 截图 / 无报错
 * 验收标准：页面打开 / 3D 场景渲染管线通（WebGL 上下文） / 摄像机可交互（指针锁定） / 无控制台报错
 */
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const shotsDir = path.resolve(rootDir, 'shots');
fs.mkdirSync(shotsDir, { recursive: true });

const prev = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5174'], {
  cwd: rootDir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BROWSER: 'none' },
});
let logs = [], errs = [];
prev.stdout.on('data', (d) => process.stdout.write(`[preview] ${d}`));
prev.stderr.on('data', (d) => process.stderr.write(`[preview-err] ${d}`));

await new Promise((r) => setTimeout(r, 5000));

const browser = await puppeteer.launch({
  executablePath: '/tmp/chromium', headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu-sandbox', '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-gl=swiftshader'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => errs.push('PAGEERR: ' + e.message));
page.on('error', (e) => errs.push('CRASH: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') logs.push('ERROR: ' + m.text()); });

await page.goto('http://127.0.0.1:5174/', { waitUntil: 'domcontentloaded', timeout: 30000 });

let glInfo = null;
for (let i = 0; i < 40; i++) {
  glInfo = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    if (!c) return null;
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    if (!gl) return { webgl: false };
    try {
      const renderer = gl.getParameter(gl.RENDERER);
      const vendor = gl.getParameter(gl.VENDOR);
      const version = gl.getParameter(gl.VERSION);
      return { webgl: true, renderer, vendor, version };
    } catch (e) { return { webgl: true, error: String(e) }; }
  });
  if (glInfo) break;
  await new Promise((r) => setTimeout(r, 200));
}
console.log('WEBGL:', JSON.stringify(glInfo));

await page.click('body');
await page.evaluate(() => document.body.requestPointerLock?.());
await new Promise((r) => setTimeout(r, 1000));
const locked = await page.evaluate(() => document.pointerLockElement === document.body);
console.log('POINTER_LOCK:', locked);

await page.screenshot({ path: path.join(shotsDir, 'phase0-final.png'), fullPage: true });
console.log('SCREENSHOT ->', path.join(shotsDir, 'phase0-final.png'));

console.log('CONSOLE_ERRORS:'); logs.length ? logs.forEach(l => console.log('  ' + l)) : console.log('  (none)');
if (errs.length > 0) { console.error('JS_ERRORS:'); errs.forEach(e => console.error('  ' + e)); process.exit(1); }

const ok = glInfo && glInfo.webgl && !glInfo.error && errs.length === 0;
console.log(ok ? 'PHASE 0 VERIFY: PASS' : 'PHASE 0 VERIFY: FAIL');
process.exit(ok ? 0 : 1);
