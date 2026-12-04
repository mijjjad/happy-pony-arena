/* 全库接触表：把 thumbs/*.png 拼成几张网格图，便于整体审查 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');

(async () => {
  const dir = path.join(__dirname, '..', 'thumbs');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  const PER = 12; // 每张 4x3
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
    executablePath: '/tmp/chromium', headless: 'shell',
  });
  const page = await browser.newPage();
  for (let pg = 0; pg * PER < files.length; pg++) {
    const chunk = files.slice(pg * PER, (pg + 1) * PER);
    const html = `<html><body style="margin:0;background:#08090d;display:grid;grid-template-columns:repeat(4,1fr);gap:4px">
      ${chunk.map((f) => `<div style="position:relative"><img src="file://${dir}/${f}" style="width:100%;display:block">
        <div style="position:absolute;left:6px;top:6px;color:#ffd15c;font:12px monospace;background:#000a">${f.replace('.png', '')}</div></div>`).join('')}
    </body></html>`;
    fs.writeFileSync(`/tmp/sheet-${pg}.html`, html);
    await page.setViewport({ width: 1400, height: 1100 });
    await page.goto(`file:///tmp/sheet-${pg}.html`, { waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, 300));
    await page.screenshot({ path: `/tmp/contact-${pg}.png`, fullPage: true });
    console.log('contact-' + pg, chunk.length);
  }
  await browser.close();
})();
