#!/usr/bin/env node
/**
 * 写 dist/build.json —— 前端构建的身份证。
 *
 * 为什么需要它：同时存在好几个部署（本机、云主机、隧道、别人打的包），
 * 「我看到的到底是不是最新那版」必须能在十秒内回答。
 * 页脚的构建戳要打开页面才看得到；这个文件让服务器自己能被问：
 *
 *   curl -s https://<host>/api/health | jq .client
 *   { "version": "0.1.0", "builtAt": "2026-11-28T06:58:12.004Z", "commit": "aa4d521..." }
 *
 * 由 `npm run build` 在 vite 之后执行。构建时间取的是**现在**，
 * 也就是打包完成的时间，不是提交时间。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(root, 'client', 'dist');

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('client/dist/index.html is missing — run vite build first.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const commit =
  process.env.RAILWAY_GIT_COMMIT_SHA ||
  process.env.GIT_COMMIT ||
  process.env.GITHUB_SHA ||
  process.env.VERCEL_GIT_COMMIT_SHA ||
  null;

const stamp = {
  version: pkg.version,
  builtAt: new Date().toISOString(),
  commit: commit ? String(commit).slice(0, 12) : null
};

fs.writeFileSync(path.join(dist, 'build.json'), JSON.stringify(stamp, null, 2) + '\n');
console.log(
  `build.json: v${stamp.version} built ${stamp.builtAt}${stamp.commit ? ` @ ${stamp.commit}` : ''}`
);
