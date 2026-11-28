#!/usr/bin/env node
/**
 * 图片完整性检查。
 *
 * 为什么需要这个：站点现在有 30 多张自绘像素图，全部按路径字符串引用
 * （`/shop/frame-gold-ring.webp`、`` `/forum/cat-${cat.key}.webp` ``）。
 * 一旦有人改名、挪目录，或者打包时漏了 `client/public`，页面不会报错，
 * 只会安静地少一张图——而"安静地少一张图"正是最难被发现的 bug。
 *
 * 这个脚本做四件事：
 *   1. 扫描 client/src 里所有显式写死的图片路径，逐个确认文件存在；
 *   2. 扫描模板路径（`/forum/cat-${...}.webp`），确认目录里确有匹配的文件；
 *   3. 校验每个 webp/png 的文件头，拦住 0 字节和被截断的文件；
 *   4. 反向检查：public 里有图但没人引用时给出提示（不判失败）。
 *
 * 不联网、不依赖服务端，`node scripts/test-assets.mjs` 直接跑。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'client', 'src');
const PUBLIC = join(ROOT, 'client', 'public');

const IMAGE_EXT = /\.(webp|png|svg|jpe?g)$/i;
const SCAN_EXT = /\.(ts|tsx|css)$/;

let passed = 0;
let failed = 0;
const failures = [];
const notes = [];

function ok(label) {
  passed += 1;
  return label;
}

function fail(label, reason) {
  failed += 1;
  failures.push(`${label} — ${reason}`);
}

function walk(dir, filter) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, filter));
    else if (filter(entry.name)) out.push(full);
  }
  return out;
}

/** `/forum/cat-*.webp` → { dir: '/forum', prefix: 'cat', ext: '.webp' } */
function parsePattern(pattern) {
  const slash = pattern.lastIndexOf('/');
  const dir = pattern.slice(0, slash);
  const base = pattern.slice(slash + 1);
  if (base === '*') return { dir, prefix: '', ext: '' };
  const star = base.indexOf('-*');
  if (star === -1) return { dir, prefix: '', ext: base.slice(1) }; // dir/*.ext
  return { dir, prefix: base.slice(0, star), ext: base.slice(star + 2) };
}

function listDir(dir) {
  try {
    return readdirSync(join(PUBLIC, dir.replace(/^\//, '')));
  } catch {
    return [];
  }
}

const sourceFiles = [...walk(SRC, (name) => SCAN_EXT.test(name)), join(ROOT, 'client', 'index.html')];
const publicFiles = walk(PUBLIC, (name) => IMAGE_EXT.test(name));

// 显式路径：只认以 / 开头、带图片扩展名的字符串字面量。
const EXPLICIT = /(?:^|[\s'"`(])(\/[A-Za-z0-9_\-./]+\.(?:webp|png|svg|jpe?g))/g;
// 模板路径：`/forum/cat-${...}.webp` —— 只能校验"目录里有这一类文件"。
const TEMPLATE = /`(\/[A-Za-z0-9_\-./]*?)([A-Za-z0-9_-]+)-\$\{[^}]*\}(\.(?:webp|png|svg|jpe?g))`/g;

const explicitRefs = new Map(); // path -> first file that referenced it
// 形如 `/avatars/${fileName}`：文件名整个是变量，只能校验"这个目录有这种图"。
const DIR_TEMPLATE = /`(\/[A-Za-z0-9_\-./]+\/)\$\{[^}]*\}(\.(?:webp|png|svg|jpe?g))`/g;
// 形如 `/avatars/${fileName}`：连扩展名都在变量里，只能确认目录有图。
const BARE_DIR_TEMPLATE = /`(\/[A-Za-z0-9_\-./]+\/)\$\{[^}]*\}`/g;

const templateRefs = new Map(); // dir+prefix+ext -> first file

for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  const where = relative(ROOT, file).split(sep).join('/');

  for (const match of text.matchAll(EXPLICIT)) {
    const assetPath = match[1];
    if (!explicitRefs.has(assetPath)) explicitRefs.set(assetPath, where);
  }

  for (const match of text.matchAll(BARE_DIR_TEMPLATE)) {
    const dir = match[1];
    // 只把"这个目录里真的有图"的模板当成资源引用，否则 /api/... 这种路由全会被误判。
    if (!listDir(dir).some((name) => IMAGE_EXT.test(name))) continue;
    const key = `${dir}*`;
    if (!templateRefs.has(key)) templateRefs.set(key, where);
  }

  for (const match of text.matchAll(DIR_TEMPLATE)) {
    const [, dir, ext] = match;
    const key = `${dir}*${ext}`;
    if (!templateRefs.has(key)) templateRefs.set(key, where);
  }

  for (const match of text.matchAll(TEMPLATE)) {
    const [, dir, prefix, ext] = match;
    const key = `${dir}${prefix}-*${ext}`;
    if (!templateRefs.has(key)) templateRefs.set(key, where);
  }
}

// 1) 显式引用必须存在
for (const [assetPath, where] of explicitRefs) {
  const onDisk = join(PUBLIC, assetPath.replace(/^\//, ''));
  try {
    const stat = statSync(onDisk);
    if (stat.size < 1024) fail(assetPath, `only ${stat.size} bytes, looks truncated (${where})`);
    else ok(assetPath);
  } catch {
    fail(assetPath, `missing from client/public (referenced by ${where})`);
  }
}

// 模板引用：目录里必须至少有一个匹配的文件
for (const [pattern, where] of templateRefs) {
  const parts = parsePattern(pattern);
  const matches = listDir(parts.dir).filter(
    (name) =>
      (parts.prefix ? name.startsWith(`${parts.prefix}-`) : true) &&
      (parts.ext ? name.endsWith(parts.ext) : IMAGE_EXT.test(name))
  );

  if (!matches.length) fail(pattern, `no file matches this template (used by ${where})`);
  else ok(`${pattern} (${matches.length} file${matches.length === 1 ? '' : 's'})`);
}

// 3) 文件头与体积（栅格图才查字节数，SVG 可以很小）
for (const file of publicFiles) {
  const name = relative(PUBLIC, file).split(sep).join('/');

  if (name.toLowerCase().endsWith('.svg')) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('<svg')) fail(name, 'not a real SVG');
    else ok(`header ${name}`);
    continue;
  }

  let buf;
  try {
    const stat = statSync(file);
    if (stat.size < 512) {
      fail(name, `only ${stat.size} bytes`);
      continue;
    }
    buf = readFileSync(file);
  } catch (error) {
    fail(name, `unreadable: ${error.message}`);
    continue;
  }

  if (name.toLowerCase().endsWith('.webp')) {
    const riff = buf.subarray(0, 4).toString('ascii');
    const webp = buf.subarray(8, 12).toString('ascii');
    if (riff !== 'RIFF' || webp !== 'WEBP') fail(name, 'not a real WebP (bad header)');
    else ok(`header ${name}`);
  } else if (name.toLowerCase().endsWith('.png')) {
    if (buf[0] !== 0x89 || buf.subarray(1, 4).toString('ascii') !== 'PNG') fail(name, 'not a real PNG (bad header)');
    else ok(`header ${name}`);
  }
}

// 4) 反向检查：public 里有图，但没有任何地方引用（提示，不判失败）
const referencedNames = new Set([...explicitRefs.keys()].map((p) => p.replace(/^\//, '')));
const templateParts = [...templateRefs.keys()].map(parsePattern);

/**
 * 不通过 URL 引用的文件：源文件母版（打包时由图标生成器取用）和 favicon 备选。
 * 这些不是"漏了引用"，是"本来就不由页面引用"，所以单独列出来，不污染提醒。
 */
const SOURCE_ONLY = new Set(['brand/pony-icon.png', 'brand/pony-icon-1024.png', 'favicon.svg']);

for (const file of publicFiles) {
  const name = relative(PUBLIC, file).split(sep).join('/');
  if (referencedNames.has(name) || SOURCE_ONLY.has(name)) continue;

  const covered = templateParts.some(
    (parts) =>
      name.startsWith(parts.dir.slice(1)) &&
      (parts.prefix ? name.slice(parts.dir.length).startsWith(`${parts.prefix}-`) : true) &&
      (parts.ext ? name.endsWith(parts.ext) : IMAGE_EXT.test(name))
  );
  if (!covered) notes.push(`unreferenced: ${name}`);
}

// 体积提示：桌面客户端是跨隧道加载的，静态资源越大首屏越慢
const totalBytes = publicFiles.reduce((sum, file) => sum + statSync(file).size, 0);
const totalMb = totalBytes / (1024 * 1024);

const line = '─'.repeat(8);
console.log(`${line} ${passed} passed, ${failed} failed ${line}`);
console.log(`static images: ${publicFiles.length} files, ${totalMb.toFixed(2)} MB`);

if (notes.length) {
  console.log('\nnotes (not failures):');
  for (const note of notes) console.log(`  · ${note}`);
}

if (failed) {
  console.log('\nfailures:');
  for (const item of failures) console.log(`  ✗ ${item}`);
  process.exitCode = 1;
}
