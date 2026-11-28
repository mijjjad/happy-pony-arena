/*
 * 纯函数：客户端的地址处理与版本比较。
 *
 * 放在单独文件里，是因为它们最容易写错、也最值得测：
 *   - 地址：用户会输入 "hpa.example.com"、带尾斜杠、带 hash、带端口；
 *   - 版本：0.4.10 比 0.4.9 新，字符串比较会得出相反结论。
 *
 * 不 require electron，所以 node 里可以直接测（scripts/test-client.mjs）。
 */
'use strict';

const { URL } = require('node:url');

const FALLBACK_SERVER = 'http://127.0.0.1:27311';

/**
 * 把用户输入变成能直接 loadURL 的地址。
 * 没有协议的补 https://（本地回环补 http://），去掉尾斜杠和 hash：
 * 尾斜杠会让 origin 比较和路由这里前后不一致。
 */
function normalizeServerUrl(value) {
  const input = String(value || '').trim();
  if (!input) throw new Error('Enter a server address.');

  const looksLocal = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(input);
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input)
    ? input
    : `${looksLocal ? 'http' : 'https'}://${input}`;

  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// or https:// addresses are supported.');
  }
  parsed.hash = '';
  return parsed.toString().replace(/\/$/, '');
}

/** "0.5.0" / "v0.5.0" / "0.5.0-beta.1" → [0,5,0]；看不懂就 null。 */
function parseVersion(value) {
  const match = String(value || '')
    .trim()
    .replace(/^v/i, '')
    .match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * -1 / 0 / 1。
 * 任一边看不懂时返回 0（当作「一样」），因为拿不准的时候不应该提示更新。
 */
function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

/**
 * 根据 /api/client/release 的返回决定要不要提示更新。
 *
 * 返回 null 的四种情况：没发布、版本不比当前新、用户已经跳过这一版、数据不完整。
 * 返回 { version, url, sha256, bytes } 时 url 是绝对地址。
 */
function pickUpdate(release, currentVersion, dismissedVersion = null) {
  if (!release || release.ready !== true || !release.version || !release.url) return null;
  if (compareVersions(release.version, currentVersion) <= 0) return null;
  if (dismissedVersion && compareVersions(release.version, dismissedVersion) <= 0) return null;
  return {
    version: String(release.version),
    url: String(release.url),
    sha256: release.sha256 || null,
    bytes: Number(release.bytes) || null
  };
}

/** 相对路径 → 绝对地址；已经是绝对地址的原样返回。 */
function absoluteUrl(serverUrl, pathname) {
  try {
    return new URL(pathname, normalizeServerUrl(serverUrl)).toString();
  } catch {
    return String(pathname || '');
  }
}

module.exports = {
  FALLBACK_SERVER,
  normalizeServerUrl,
  parseVersion,
  compareVersions,
  pickUpdate,
  absoluteUrl
};
