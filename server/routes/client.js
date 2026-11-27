import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

/**
 * 桌面客户端下载的"单一事实来源"。
 *
 * 安装包不进仓库（.gitignore 里有 server/downloads/*.exe），而是由维护者在
 * Windows 上打包后放进 server/downloads/。为了让网站永远不出现"点了 404 的
 * 下载按钮"，这里读目录里真实的文件：
 *
 *   server/downloads/Happy-Pony-Arena-Setup-0.2.1.exe
 *     -> /api/client/release 返回 ready:true, url, sha256, size
 *   没有文件
 *     -> ready:false，前端显示"尚未发布"而不是坏链接
 *
 * 文件名约定：Happy-Pony-Arena-Setup-<semver>.exe。可以同时存在多个版本，
 * 取版本号最大的那个作为当前版本；历史版本通过 /downloads/ 静态路径仍然可下。
 * .sha256 若与安装包同名存在则直接采用，否则现算（带缓存）。
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const downloadsDir = path.resolve(here, '..', 'downloads');

const router = express.Router();
const FILE_PATTERN = /^Happy-Pony-Arena-Setup-(\d+)\.(\d+)\.(\d+)\.exe$/i;

const shaCache = new Map(); // filename -> { sha256, size, mtimeMs }

function sha256Of(filePath) {
  const stat = fs.statSync(filePath);

  // The sidecar always wins: it is what the packaging step wrote, and unlike the
  // computed value it cannot be confused with a different build of the same size.
  const sidecar = `${filePath}.sha256`;
  if (fs.existsSync(sidecar)) {
    const first = fs.readFileSync(sidecar, 'utf8').trim().split(/\s+/)[0];
    if (/^[a-f0-9]{64}$/i.test(first)) {
      const record = { sha256: first.toLowerCase(), size: stat.size, mtimeMs: stat.mtimeMs };
      shaCache.set(filePath, record);
      return record;
    }
  }

  const cached = shaCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached;

  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let read;
    while ((read = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }

  const record = { sha256: hash.digest('hex'), size: stat.size, mtimeMs: stat.mtimeMs };
  shaCache.set(filePath, record);
  return record;
}

/** 目录里所有符合命名约定的安装包，按版本从新到旧。 */
export function listReleases() {
  if (!fs.existsSync(downloadsDir)) return [];

  return fs
    .readdirSync(downloadsDir)
    .map((name) => {
      const match = FILE_PATTERN.exec(name);
      if (!match) return null;
      const [, major, minor, patch] = match;
      return { name, version: `${major}.${minor}.${patch}`, weight: [Number(major), Number(minor), Number(patch)] };
    })
    .filter(Boolean)
    .sort((a, b) => {
      for (let i = 0; i < 3; i += 1) {
        if (a.weight[i] !== b.weight[i]) return b.weight[i] - a.weight[i];
      }
      return 0;
    })
    .map(({ name, version }) => {
      const full = path.join(downloadsDir, name);
      const stat = fs.statSync(full);
      return {
        name,
        version,
        url: `/downloads/${encodeURIComponent(name)}`,
        bytes: stat.size,
        publishedAt: stat.mtime.toISOString()
      };
    });
}

/**
 * GET /api/client/release
 *
 * 永远返回 200 和完整结构，前端不用处理 404。
 * checksum 只在文件存在时计算；文件很大时也只做一次，之后按 mtime+size 命中缓存。
 */
router.get('/release', (req, res) => {
  const releases = listReleases();
  const latest = releases[0] || null;

  if (!latest) {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ready: false,
      version: null,
      url: null,
      sha256: null,
      bytes: null,
      publishedAt: null,
      older: [],
      checkedAt: new Date().toISOString()
    });
    return;
  }

  const full = path.join(downloadsDir, latest.name);
  const digest = sha256Of(full);

  // Never cached: a stale manifest is exactly how a download page ends up
  // pointing at a file that has already been replaced or pulled.
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ready: true,
    version: latest.version,
    fileName: latest.name,
    url: latest.url,
    sha256: digest.sha256,
    bytes: digest.size,
    publishedAt: latest.publishedAt,
    older: releases.slice(1).map(({ name, version, url, bytes, publishedAt }) => ({
      name,
      version,
      url,
      bytes,
      publishedAt
    })),
    checkedAt: new Date().toISOString()
  });
});

export default router;
