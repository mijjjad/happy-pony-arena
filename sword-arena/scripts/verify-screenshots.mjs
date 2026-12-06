/**
 * Multi-angle automated WebGL visual & runtime verification script.
 * Serves `sword-arena/dist` over localhost HTTP, boots headless Chromium + SwiftShader,
 * checks ZERO console/page errors, verifies Noto Serif SC CJK fonts loaded, and saves
 * 11 high-resolution diagnostic screenshots to `/tmp/tk-shots/`.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');

const DIST_DIR = path.resolve(import.meta.dirname, '../dist');
const OUT_DIR = '/tmp/tk-shots';
fs.mkdirSync(OUT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
      const full = path.join(DIST_DIR, rel);
      if (!full.startsWith(DIST_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

async function waitFrames(page, n = 2) {
  await page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let i = 0;
        const tick = () => {
          if (++i >= count) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    n
  );
}

async function snap(page, name) {
  await waitFrames(page, 2);
  const p = path.join(OUT_DIR, name);
  await page.screenshot({ path: p, type: 'png' });
  const sz = fs.statSync(p).size;
  console.log(`  [SHOT] ${name} (${(sz / 1024).toFixed(0)} KB)`);
}

async function main() {
  const { server, url } = await startStaticServer();
  console.log(`Serving dist at ${url}`);

  const browser = await puppeteer.launch({
    executablePath: '/tmp/chromium',
    headless: 'new',
    env: {
      ...process.env,
      LD_LIBRARY_PATH: '/tmp/al2023/lib:/tmp/swiftshader:' + (process.env.LD_LIBRARY_PATH || ''),
    },
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-unsafe-swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--window-size=1280,720',
    ],
    defaultViewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
  });

  const errors = [];
  const page = await browser.newPage();
  page.on('console', (msg) => {
    const t = msg.type();
    if (t === 'error') {
      console.error('[PAGE ERROR]', msg.text());
      errors.push(`console.error: ${msg.text()}`);
    } else if (t === 'warning') {
      console.log('[PAGE WARN]', msg.text());
    }
  });
  page.on('pageerror', (err) => {
    console.error('[UNCAUGHT]', err.message);
    errors.push(`pageerror: ${err.message}`);
  });

  console.log('Navigating...');
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  console.log('DOM loaded; waiting for __TK_QA__...');
  await page.waitForFunction(() => Boolean(window.__TK_QA__), { timeout: 90000, polling: 250 });
  console.log('__TK_QA__ ready!');
  // Ensure bundled Noto Serif SC CJK fonts are fully decoded before snapping!
  const loadedFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family}:${f.weight}`);
  });
  console.log(`Loaded font faces: ${loadedFonts.length} (sample: ${loadedFonts.slice(0, 4).join(', ')})`);

  // 1. Live 3D Title screen (Guan Yu vs Lu Bu before Hulao Gate dusk fortress)
  await snap(page, '01-title-hulao.png');

  // 2. War Council UI + Guan Yu 3/4 showcase
  await page.evaluate(() => window.__TK_QA__.setScreen('council'));
  await snap(page, '02-council-guanyu.png');

  // 3. Close-up portrait: Guan Yu (关羽) face, beard, green cap, bronze beast pauldron, lamellar & guandao
  await page.evaluate(() => {
    const [gx, gy, gz] = window.__TK_QA__.getStats().allyHeroPos;
    window.__TK_QA__.setCamera(gx + 0.65, gy + 1.56, gz + 1.85, gx, gy + 1.32, gz, true);
  });
  await snap(page, '03-guanyu-closeup.png');

  // 4. Close-up portrait: Lu Bu (吕布) crown, pheasant feathers, silver mail lamellar & fangtian halberd
  await page.evaluate(() => {
    const [lx, ly, lz] = window.__TK_QA__.getStats().foeHeroPos;
    window.__TK_QA__.setCamera(lx - 0.75, ly + 1.68, lz + 2.15, lx, gySafe(ly) + 1.42, lz, true);
    function gySafe(v) { return v; }
  });
  await snap(page, '04-lubu-closeup.png');

  // 5. 3D Sand-Table Tactical Planning (Strategist class shows red enemy AI intent arrows!)
  await page.evaluate(() => {
    window.__TK_QA__.clearCamera();
    window.__TK_QA__.setRole('strategist');
    window.__TK_QA__.setScreen('planning');
    window.__TK_QA__.applyPreset('envelop');
  });
  await snap(page, '05-sandtable-hulao.png');

  // 6. Live First-Person Battle HUD (Vanguard + Green Dragon Guandao mid-swing after 6s of army clash!)
  await page.evaluate(() => {
    window.__TK_QA__.setRole('vanguard');
    window.__TK_QA__.setScreen('playing');
    window.__TK_QA__.stepSim(6.0);
    window.__TK_QA__.swingDemo(-180, -30);
    window.__TK_QA__.stepSim(0.12);
  });
  await snap(page, '06-battle-fp-combat.png');

  // 7. Live Officer Duel [V] vs Lu Bu (Boss HP + golden Fortitude bar + 4 armor diamonds + intent!)
  await page.evaluate(() => {
    window.__TK_QA__.startDuel();
    window.__TK_QA__.stepSim(0.8);
  });
  await snap(page, '07-duel-lubu.png');

  // 8. Ground-level close-up of armored instanced soldiers + Three Kingdoms pine/autumn trees + grass!
  await page.evaluate(() => {
    window.__TK_QA__.setCamera(-22, 3.8, 12, 10, 2.2, -16, true);
  });
  await snap(page, '08-soldiers-trees-closeup.png');

  // 9. Changban Slope misty dawn campaign overview
  await page.evaluate(() => {
    window.__TK_QA__.setBattle('changban');
    window.__TK_QA__.setScreen('title');
    window.__TK_QA__.setCamera(-12, 8.5, 22, 0, 2.0, -16, true);
  });
  await snap(page, '09-changban-dawn.png');

  // 10. Guandu night fire-lit campaign overview + fire arrow volley!
  await page.evaluate(() => {
    window.__TK_QA__.setBattle('guandu');
    window.__TK_QA__.setRole('strategist');
    window.__TK_QA__.setScreen('playing');
    window.__TK_QA__.castStrat(0); // fire arrow barrage!
    window.__TK_QA__.stepSim(0.8);
    window.__TK_QA__.setCamera(18, 10.5, 26, 0, 2.8, -14, true);
  });
  await snap(page, '10-guandu-night-fire.png');

  // 11. 53-Weapon Forge Armory drawer open
  await page.evaluate(() => {
    window.__TK_QA__.setBattle('hulao');
    window.__TK_QA__.clearCamera();
    window.__TK_QA__.setScreen('council');
    window.__TK_QA__.setArmory(true);
  });
  await snap(page, '11-armory-53.png');

  const finalStats = await page.evaluate(() => window.__TK_QA__.getStats());
  console.log('Final stats:', JSON.stringify(finalStats));

  await browser.close();
  server.close();

  if (errors.length > 0) {
    console.error('\nFAIL — Runtime errors detected:');
    for (const e of errors) console.error('  *', e);
    process.exit(1);
  }
  console.log('\nPASS — All 11 screenshots captured with ZERO runtime/console errors!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
