/**
 * 桌面客户端 —— 不需要 Electron、不需要 Windows 的那部分测试。
 *
 *   node scripts/test-client.mjs
 *
 * 测三样：
 *   1. 地址处理（用户在设置里会输入各种形状的东西）；
 *   2. 版本比较与「要不要提示更新」（0.4.10 > 0.4.9，字符串比较会相反）；
 *   3. 打包清单：main.cjs require 的本地文件必须真的打进安装包。
 *      这一条最值钱——lib/ 忘了写进 files 时，装出来的壳子一启动就崩，
 *      而开发模式一切正常。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const clientDir = path.join(root, 'desktop-client');
const require = createRequire(import.meta.url);
const { normalizeServerUrl, parseVersion, compareVersions, pickUpdate, absoluteUrl } =
  require(path.join(clientDir, 'lib', 'util.cjs'));

let pass = 0;
let fail = 0;
function check(label, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  PASS  ${label}${detail ? '  — ' + detail : ''}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`);
  }
}
function head(t) {
  console.log(`\n=== ${t} ===`);
}

/* ------------------------------------------------------------------ */
head('服务器地址');

check('裸域名默认走 https', normalizeServerUrl('hpa.example.com') === 'https://hpa.example.com');
check('保留端口', normalizeServerUrl('https://hpa.example.com:8443') === 'https://hpa.example.com:8443');
check('去掉结尾斜杠', normalizeServerUrl('https://hpa.example.com/') === 'https://hpa.example.com');
check('去掉 hash', normalizeServerUrl('https://hpa.example.com/#/ladder') === 'https://hpa.example.com');
check('localhost 默认走 http', normalizeServerUrl('127.0.0.1:27311') === 'http://127.0.0.1:27311');
check('localhost 带路径', normalizeServerUrl('localhost:27311') === 'http://localhost:27311');
check('http 原样保留', normalizeServerUrl('http://192.168.1.9:8080') === 'http://192.168.1.9:8080');
check('两侧空格不影响', normalizeServerUrl('   https://hpa.example.com   ') === 'https://hpa.example.com');

let threw = '';
try {
  normalizeServerUrl('ftp://example.com');
} catch (error) {
  threw = error.message;
}
check('拒绝非 http(s) 协议', threw.includes('http'), threw);

threw = '';
try {
  normalizeServerUrl('   ');
} catch (error) {
  threw = error.message;
}
check('空输入报错', Boolean(threw), threw);

/* ------------------------------------------------------------------ */
head('版本');

check('解析 0.5.0', JSON.stringify(parseVersion('0.5.0')) === '[0,5,0]');
check('解析 v 前缀', JSON.stringify(parseVersion('v0.5.0')) === '[0,5,0]');
check('解析预发布后缀', JSON.stringify(parseVersion('0.5.0-beta.1')) === '[0,5,0]');
check('看不懂返回 null', parseVersion('newest') === null);

check('0.4.10 比 0.4.9 新', compareVersions('0.4.10', '0.4.9') === 1);
check('0.5.0 比 0.4.1 新', compareVersions('0.5.0', '0.4.1') === 1);
check('相等返回 0', compareVersions('0.5.0', '0.5.0') === 0);
check('旧版本返回 -1', compareVersions('0.4.1', '0.5.0') === -1);
check('看不懂时当作相等', compareVersions('weird', '0.5.0') === 0);

/* ------------------------------------------------------------------ */
head('要不要提示更新');

const release = (patch = {}) => ({
  ready: true,
  version: '0.5.0',
  url: '/downloads/Happy-Pony-Arena-Setup-0.5.0.exe',
  sha256: 'abc',
  bytes: 125225408,
  ...patch
});

const update = pickUpdate(release(), '0.4.1');
check('有新版就返回一条', update?.version === '0.5.0');
check('带宽度的数字', update?.bytes === 125225408);
check('没有发布时不提示', pickUpdate(release({ ready: false }), '0.4.1') === null);
check('URL 缺失时不提示', pickUpdate(release({ url: null }), '0.4.1') === null);
check('已经是最新时不提示', pickUpdate(release(), '0.5.0') === null);
check('本地比线上还新时不提示', pickUpdate(release(), '0.6.0') === null);
check('跳过的就是这一版，不提示', pickUpdate(release(), '0.4.1', '0.5.0') === null);
check('跳过的是旧版，仍然提示', pickUpdate(release({ version: '0.6.0' }), '0.4.1', '0.5.0')?.version === '0.6.0');

check(
  '下载地址拼成绝对地址',
  absoluteUrl('https://hpa.example.com', '/downloads/x.exe') === 'https://hpa.example.com/downloads/x.exe'
);
check('绝对地址原样返回', absoluteUrl('https://hpa.example.com', 'https://cdn.example.com/x.exe') === 'https://cdn.example.com/x.exe');

/* ------------------------------------------------------------------ */
head('打包清单');

const pkg = JSON.parse(fs.readFileSync(path.join(clientDir, 'package.json'), 'utf8'));
const files = pkg.build?.files || [];
const covered = (relPath) =>
  files.some((pattern) => {
    if (pattern === relPath) return true;
    if (pattern.endsWith('/**/*')) return relPath.startsWith(`${pattern.slice(0, -5)}/`);
    return false;
  });

const mainSource = fs.readFileSync(path.join(clientDir, 'main.cjs'), 'utf8');
const localRequires = [...mainSource.matchAll(/require\((['"])(\.\/[^'"]+)\1\)/g)].map((m) => m[2]);

check('main.cjs 至少 require 了一个本地文件', localRequires.length > 0, localRequires.join(', '));
for (const rel of localRequires) {
  const diskPath = path.join(clientDir, rel);
  check(`  ${rel} 存在于磁盘`, fs.existsSync(diskPath));
  check(`  ${rel} 在 build.files 里`, covered(rel.slice(2)), files.join(' '));
}

check('read-registry.ps1 仍然解包到 asar 之外', (pkg.build?.asarUnpack || []).includes('**/*.ps1'));
check('安装包文件名带版本号', String(pkg.build?.win?.artifactName || '').includes('${version}'));

/* ------------------------------------------------------------------ */
console.log(`\n──────── ${pass} passed, ${fail} failed ────────\n`);
process.exit(fail ? 1 : 0);
