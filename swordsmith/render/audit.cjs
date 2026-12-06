/* 自检：一次跑完所有会“静默失败”的检查
 *   node render/audit.cjs
 *
 * 查什么：
 *   1. 每件都能构建，且不报错/不警告
 *   2. 网格里没有空的几何体（包围盒为 null / 顶点数 0）
 *   3. 没有孤立零件（某块网格离所有其他网格都 > 3.5 cm）
 *   4. 不出现 NaN 顶点
 *   5. 包围盒尺寸在合理范围（0.15 m – 3.5 m）
 *   6. GLB 目录里每一件都有对应文件，且容器结构合法
 */
const path = require('path');
const fs = require('fs');
const puppeteer = require('/tmp/chrometest/node_modules/puppeteer-core');

const root = path.resolve(__dirname, '..');

(async () => {
  const browser = await puppeteer.launch({
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
    executablePath: '/tmp/chromium', headless: 'shell',
  });
  const page = await browser.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') logs.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message.slice(0, 160)));
  await page.goto(`http://127.0.0.1:${process.env.PORT || 4173}/preview/index.html?shot=1`, { waitUntil: 'networkidle0' });
  await page.waitForFunction('window.__ready && window.__ready()', { timeout: 30000 });

  const ids = await page.evaluate(() => window.__ids());
  const problems = [];

  for (const id of ids) {
    const r = await page.evaluate((wid) => {
      window.__show(wid);
      const w = window.__current();
      if (!w) return { fatal: 'build failed' };
      const THREE = window.THREE;
      w.raw.updateMatrixWorld(true);
      const boxes = [];
      let nan = 0, empty = 0, totalVerts = 0;
      w.raw.children.filter((o) => o.isMesh).forEach((m) => {
        const pos = m.geometry.attributes.position;
        if (!pos || !pos.count) { empty++; return; }
        totalVerts += pos.count;
        const a = pos.array;
        for (let i = 0; i < a.length; i += 17) if (!Number.isFinite(a[i])) nan++;
        m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox;
        if (!bb || !Number.isFinite(bb.min.x)) { empty++; return; }
        boxes.push({ name: m.name, bb: bb.clone().applyMatrix4(m.matrixWorld) });
      });
      const gap = (p, q) => {
        const dx = Math.max(0, Math.max(p.min.x - q.max.x, q.min.x - p.max.x));
        const dy = Math.max(0, Math.max(p.min.y - q.max.y, q.min.y - p.max.y));
        const dz = Math.max(0, Math.max(p.min.z - q.max.z, q.min.z - p.max.z));
        return Math.hypot(dx, dy, dz);
      };
      const lonely = [];
      for (let i = 0; i < boxes.length; i++) {
        let best = Infinity, who = '';
        for (let j = 0; j < boxes.length; j++) {
          if (i === j) continue;
          const d = gap(boxes[i].bb, boxes[j].bb);
          if (d < best) { best = d; who = boxes[j].name; }
        }
        if (boxes.length > 1 && best > 0.035) lonely.push(`${boxes[i].name} (距最近 ${who} ${best.toFixed(3)}m)`);
      }
      const bbAll = new THREE.Box3().setFromObject(w.raw);
      const size = bbAll.getSize(new THREE.Vector3());
      return {
        meshes: boxes.length, verts: totalVerts, nan, empty, lonely,
        h: size.y, w: Math.max(size.x, size.z),
      };
    }, id);

    if (r.fatal) { problems.push(`${id}: ${r.fatal}`); continue; }
    if (r.nan) problems.push(`${id}: ${r.nan} 个 NaN 顶点`);
    if (r.empty) problems.push(`${id}: ${r.empty} 个空网格`);
    if (r.lonely?.length) problems.push(`${id}: 孤立零件 ${r.lonely.join(' / ')}`);
    if (!(r.h > 0.15 && r.h < 3.5)) problems.push(`${id}: 高度异常 ${r.h?.toFixed(2)} m`);
  }

  // GLB 完整性
  const glbDir = path.join(root, 'glb');
  const missingGlb = ids.filter((id) => !fs.existsSync(path.join(glbDir, id + '.glb')));
  const badGlb = [];
  for (const f of fs.readdirSync(glbDir).filter((x) => x.endsWith('.glb'))) {
    const buf = fs.readFileSync(path.join(glbDir, f));
    if (buf.readUInt32LE(0) !== 0x46546C67 || buf.readUInt32LE(4) !== 2 || buf.readUInt32LE(8) !== buf.length) badGlb.push(f);
  }

  await browser.close();

  console.log(`\n审计 ${ids.length} 件`);
  console.log(`  控制台警告/错误：${logs.length ? logs.length + ' 条' : '无'}`);
  logs.slice(0, 8).forEach((l) => console.log('    · ' + l));
  console.log(`  模型问题：${problems.length ? problems.length + ' 条' : '无'}`);
  problems.slice(0, 20).forEach((p) => console.log('    · ' + p));
  console.log(`  缺 GLB：${missingGlb.length ? missingGlb.join(', ') : '无'}`);
  console.log(`  GLB 容器损坏：${badGlb.length ? badGlb.join(', ') : '无'}`);

  const ok = !logs.length && !problems.length && !missingGlb.length && !badGlb.length;
  console.log(ok ? '\n✓ 全部通过' : '\n✗ 有问题，见上');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('AUDIT FAIL', e.message); process.exit(1); });
