import jwt from 'jsonwebtoken';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function loadSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const secretFile = path.join(here, 'data', '.jwt-secret');
  try {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    // First run: generate and persist below.
  }
  const generated = randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(secretFile), { recursive: true });
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

const SECRET = loadSecret();
const COOKIE = 'hpa_token';

/* ------------------------------------------------------------------ */
/* 设备绑定（docs/DEVELOPER.md）                                        */
/* ------------------------------------------------------------------ */

/**
 * 为什么不做成"只允许一个 IP"：
 * 移动网络、家里的宽带、咖啡馆的 Wi-Fi 都会换 IP，而同一台笔记本不会换设备。
 * 所以绑定的是一条**客户端自报的设备指纹**，在第一次登录时写死。
 *
 * 指纹的强度：客户端把一串硬件相关的特征（屏幕、时区、语言、UA、Canvas 噪声）
 * 哈希后放在登录请求里。它不是密码学意义上的强身份 —— 伪造得出来 —— 但配合
 * "绑定后不可自助更换"，足以挡住"我把账号密码发给朋友让他帮我看看"。
 *
 * 明确的边界：
 *   - 这是防误用，不是防攻击。真正想绕过的人能绕过。
 *   - 解绑只能由另一台已绑定的设备，或直接改库（server/scripts/claim-device.js）。
 *   - 没有绑定的账号完全不受影响。
 */
function deviceAllowed(user, deviceId) {
  if (!user.device_id) return true;
  if (!deviceId) return false;
  return String(user.device_id) === String(deviceId);
}

export function issueSession(res, user, deviceId) {
  const claims = { uid: user.id };
  if (deviceId) claims.did = String(deviceId).slice(0, 120);
  const token = jwt.sign(claims, SECRET, { expiresIn: '7d' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(res.req?.secure),
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/'
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/', secure: Boolean(res.req?.secure) });
}

export function currentUser(req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, SECRET);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.uid);
    if (!user || user.status !== 'active') return null;
    // 设备绑定：绑过的账号，换了设备就当作没有会话。
    // 返回 null 而不是抛错 —— 调用方（requireAuth）会给出正常 401，
    // 用户在界面上看到的是「请登录」，而不是一个看不懂的 403。
    if (!deviceAllowed(user, payload.did)) return null;
    return user;
  } catch {
    return null;
  }
}

export function requireAuth(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to continue.' });
  req.user = user;
  next();
}

/**
 * 角色阶梯（docs/DEVELOPER.md）：
 *
 *   player  —— 普通玩家
 *   dev     —— 开发者：管理员能做的一切，外加账号管理与测试用的小马币
 *   admin   —— 管理员：审核、赛季、封禁
 *
 * dev 是 admin 的超集，不是平行角色。这样「谁能做管理动作」只有一个判断点
 * （isStaff），不会出现「dev 打不开管理员能打开的页面」这种半吊子权限。
 */
export const STAFF_ROLES = ['admin', 'dev'];

export function isStaff(user) {
  return Boolean(user && STAFF_ROLES.includes(user.role));
}

export function isDev(user) {
  return Boolean(user && user.role === 'dev');
}

export function requireAdmin(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to continue.' });
  if (!isStaff(user)) return res.status(403).json({ error: 'Admin access required.' });
  req.user = user;
  next();
}

export function requireDev(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to continue.' });
  if (!isDev(user)) return res.status(403).json({ error: 'Developer access required.' });
  req.user = user;
  next();
}

export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    country: user.country,
    bio: user.bio,
    isDemo: Boolean(user.is_demo),
    isDev: isDev(user),
    isStaff: isStaff(user),
    deviceLocked: Boolean(user.device_id),
    createdAt: user.created_at
  };
}
