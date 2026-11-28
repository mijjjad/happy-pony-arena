#!/usr/bin/env node
/**
 * 打 Windows 安装包，并把结果放上网。
 *
 *   node scripts/package-client.mjs --url https://hpa.example.com
 *   node scripts/package-client.mjs --url https://hpa.example.com --portable
 *   node scripts/package-client.mjs --url ... --no-copy      # 只打，不放进 server/downloads
 *
 * 做四件事，按顺序：
 *   1. 把服务器地址写进 desktop-client/default-server.txt（安装包默认打开的那个站）；
 *   2. 缺依赖就 npm ci（electron 和 electron-builder 都在 desktop-client 自己的 package.json 里）；
 *   3. 跑 electron-builder；
 *   4. 算 sha256、写 .sha256 旁注、复制到 server/downloads/，
 *      于是 /api/client/release 立刻返回 ready:true（它每次请求都扫目录，不用重启）。
 *
 * 需要 Windows 或装了 wine 的机器：NSIS 那一步 electron-builder 会自己报错，
 * 这里提前检测一下，把原因说清楚，免得对着 python 栈发呆。
 *
 * 没有 Windows 机器的话，用 .github/workflows/release-windows.yml：
 * GitHub 的 windows-latest runner 会把同样的东西打出来。
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const clientDir = path.join(root, 'desktop-client');
const releaseDir = path.join(clientDir, 'release');
const downloadsDir = path.join(root, 'server', 'downloads');

const args = process.argv.slice(2);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const has = (name) => args.includes(name);

function die(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

const rawUrl = value('--url');
if (!rawUrl) {
  die(
    'Missing --url.\n\n' +
      '  node scripts/package-client.mjs --url https://hpa.example.com\n\n' +
      'The address is baked into the installer, so it has to be a host that will still\n' +
      'exist next month. Quick Cloudflare tunnels (trycloudflare.com) die within hours.'
  );
}

const serverUrl = rawUrl.trim().replace(/\/+$/, '');
if (!/^https?:\/\//i.test(serverUrl)) die(`--url must start with http:// or https:// (got "${rawUrl}")`);

if (serverUrl.includes('trycloudflare.com') && !has('--allow-tunnel')) {
  die(
    `Refusing to bake ${serverUrl} into an installer.\n\n` +
      'trycloudflare.com addresses are temporary — the last two builds both shipped a dead\n' +
      'address and the app opened to a connection error. Get the real host (a Railway domain,\n' +
      'or your own), or pass --allow-tunnel if you really mean it for a throwaway test build.'
  );
}

if (process.platform !== 'win32' && !has('--force')) {
  console.warn(
    '\nNote: electron-builder needs Windows (or wine on Linux) for the NSIS step, and it\n' +
      'downloads Electron itself. If this machine cannot, use the GitHub workflow\n' +
      '(.github/workflows/release-windows.yml) — it builds on windows-latest.\n' +
      'Passing --force to try anyway.\n'
  );
}

/* ------------------------------------------------------------------ */
console.log(`1/4  default server → ${serverUrl}`);

const serverFile = path.join(clientDir, 'default-server.txt');
const previous = fs.existsSync(serverFile) ? fs.readFileSync(serverFile, 'utf8').trim() : null;
if (previous && previous !== serverUrl) {
  fs.writeFileSync(`${serverFile}.bak`, `${previous}\n`);
  console.log(`     (previous address saved to default-server.txt.bak: ${previous})`);
}
fs.writeFileSync(serverFile, serverUrl);

/* ------------------------------------------------------------------ */
const pkg = JSON.parse(fs.readFileSync(path.join(clientDir, 'package.json'), 'utf8'));

// Windows 上 npm / npx 是 .cmd 批处理，execFileSync 直接调 "npx" 会 ENOENT。
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';

if (!fs.existsSync(path.join(clientDir, 'node_modules', 'electron-builder'))) {
  console.log('2/4  installing desktop-client dependencies (first run, a few minutes)');
  execFileSync(NPM, ['ci'], { cwd: clientDir, stdio: 'inherit', shell: process.platform === 'win32' });
} else {
  console.log('2/4  dependencies present');
}

/* ------------------------------------------------------------------ */
const target = has('--portable') ? ['--win', 'portable'] : ['--win', 'nsis'];
console.log(`3/4  electron-builder ${target.join(' ')} (version ${pkg.version})`);
try {
  execFileSync(NPX, ['electron-builder', ...target, '--x64'], {
    cwd: clientDir,
    stdio: 'inherit',
    // .cmd 不是可执行文件，Windows 上必须交给 cmd.exe 解释，否则 EINVAL
    shell: process.platform === 'win32'
  });
} catch (error) {
  die(
    `electron-builder failed: ${error?.message ?? error}\n\n` +
      'On Linux this is usually the missing Windows toolchain —\n' +
      'build on Windows, or let the GitHub workflow do it.'
  );
}

/* ------------------------------------------------------------------ */
const artifacts = fs
  .readdirSync(releaseDir)
  .filter((name) => name.toLowerCase().endsWith('.exe'))
  .map((name) => ({ name, full: path.join(releaseDir, name), mtime: fs.statSync(path.join(releaseDir, name)).mtimeMs }))
  .sort((a, b) => b.mtime - a.mtime);

if (!artifacts.length) die(`No .exe in ${releaseDir}. electron-builder reported success, which it should not have.`);

const built = artifacts[0];
const bytes = fs.readFileSync(built.full);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
fs.writeFileSync(`${built.full}.sha256`, `${sha256}  ${built.name}\n`);

console.log(`4/4  ${built.name}`);
console.log(`     ${(bytes.length / 1048576).toFixed(1)} MB`);
console.log(`     sha256 ${sha256}`);

if (!has('--no-copy')) {
  fs.mkdirSync(downloadsDir, { recursive: true });
  fs.copyFileSync(built.full, path.join(downloadsDir, built.name));
  fs.writeFileSync(path.join(downloadsDir, `${built.name}.sha256`), `${sha256}  ${built.name}\n`);
  console.log(`     copied to server/downloads/${built.name}`);
  console.log('\n/api/client/release will now answer:');
  console.log(`  { "ready": true, "version": "${pkg.version}", "url": "/downloads/${encodeURIComponent(built.name)}", "sha256": "${sha256.slice(0, 12)}…" }`);
  console.log('No restart needed: the route scans the directory on every request.');
} else {
  console.log('     not copied (--no-copy)');
}
