/*
 * 开发者账号管理（docs/DEVELOPER.md）。
 *
 * 为什么单独一个模块，而不是塞进 routes/admin.js：
 * 这些操作比「审核一条比赛」重得多 —— 建号、改角色、封号、发币、换设备绑定。
 * 每一条都能把一个玩家变成管理员，或者把余额改掉。放在一个专门的、名字就叫
 * 「这是开发操作」的文件里，比混在审核逻辑中间更容易守住边界。
 *
 * 三条硬规则：
 *   1. 开发者不能封自己、不能降自己的级 —— 否则一次误点就再也进不来。
 *   2. 游客账号（is_demo）不可改角色，它们是归档数据。
 *   3. 每一个动作都写 audit_log，且写明操作者是谁。
 */
import bcrypt from 'bcryptjs';
import { db } from './db.js';
import { audit } from './lib.js';

const USERNAME = /^[A-Za-z0-9_]{3,18}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ROLES = ['player', 'admin', 'dev'];

export { ROLES };

function findUser(idOrName) {
  const key = String(idOrName ?? '');
  if (!key) return null;
  if (/^\d+$/.test(key)) return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(key)) || null;
  return db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(key) || null;
}

export function accountShape(row) {
  if (!row) return null;
  const rating = db.prepare('SELECT coins, elo, matches FROM tourney_ratings WHERE user_id = ?').get(row.id);
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    status: row.status,
    country: row.country,
    isDemo: Boolean(row.is_demo),
    deviceLocked: Boolean(row.device_id),
    deviceId: row.device_id ? `${String(row.device_id).slice(0, 8)}…` : null,
    coins: rating?.coins ?? 0,
    elo: rating?.elo ?? null,
    matches: rating?.matches ?? 0,
    createdAt: row.created_at
  };
}

export function listAccounts({ search = '', role = '', limit = 60 } = {}) {
  const where = [];
  const args = [];
  if (search) {
    where.push('(username LIKE ? OR email LIKE ?)');
    args.push(`%${search}%`, `%${search}%`);
  }
  if (role && ROLES.includes(role)) {
    where.push('role = ?');
    args.push(role);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT * FROM users ${clause}
       ORDER BY CASE role WHEN 'dev' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, id ASC
       LIMIT ?`
    )
    .all(...args, Math.max(1, Math.min(200, Number(limit) || 60)));
  return rows.map(accountShape);
}

/** 建号。默认建开发者；也可以建普通玩家给朋友测试。 */
export function createAccount(actingUser, input) {
  const username = String(input?.username || '').trim();
  const email = String(input?.email || '').trim();
  const password = String(input?.password || '');
  const role = String(input?.role || 'player');

  if (!USERNAME.test(username)) {
    return { error: 'Username must be 3-18 characters, letters, numbers or underscores.', status: 400 };
  }
  if (!EMAIL.test(email)) return { error: 'Enter a valid email address.', status: 400 };
  if (password.length < 8) return { error: 'Password must be at least 8 characters.', status: 400 };
  if (!ROLES.includes(role)) return { error: 'Unknown role.', status: 400 };

  if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) {
    return { error: 'That username is already taken.', status: 409 };
  }
  if (db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email)) {
    return { error: 'That email is already registered.', status: 409 };
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, role, status, country, bio, is_demo, created_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, 0, ?)`
    )
    .run(
      username,
      email,
      bcrypt.hashSync(password, 10),
      role,
      input?.country ? String(input.country).toUpperCase().slice(0, 2) : null,
      input?.bio ? String(input.bio).slice(0, 160) : null,
      now
    );

  // tourney_ratings 一行在第一次计分时才建；这里先建好，
  // 否则新号在商店页看到的是 0 币且"无此用户"的分支。
  db.prepare('INSERT OR IGNORE INTO tourney_ratings (user_id, updated_at) VALUES (?, ?)').run(
    info.lastInsertRowid,
    now
  );

  audit(actingUser.id, 'dev.account.create', `${username} role=${role} by ${actingUser.username}`);
  return { account: accountShape(findUser(info.lastInsertRowid)) };
}

export function setRole(actingUser, target, role) {
  const user = findUser(target);
  if (!user) return { error: 'Account not found.', status: 404 };
  if (!ROLES.includes(role)) return { error: 'Unknown role.', status: 400 };
  if (user.is_demo) return { error: 'Demo accounts are archived and cannot change role.', status: 400 };
  if (user.id === actingUser.id && role !== user.role) {
    return { error: 'You cannot change your own role.', status: 400 };
  }

  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, user.id);
  audit(actingUser.id, 'dev.account.role', `${user.username} -> ${role} by ${actingUser.username}`);
  return { account: accountShape(findUser(user.id)) };
}

export function setStatus(actingUser, target, status) {
  const user = findUser(target);
  if (!user) return { error: 'Account not found.', status: 404 };
  if (!['active', 'banned'].includes(status)) return { error: 'Unknown status.', status: 400 };
  if (user.is_demo) return { error: 'Demo accounts are archived.', status: 400 };
  if (user.id === actingUser.id) return { error: 'You cannot suspend your own account.', status: 400 };

  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, user.id);
  audit(actingUser.id, 'dev.account.status', `${user.username} -> ${status} by ${actingUser.username}`);
  return { account: accountShape(findUser(user.id)) };
}

export function resetPassword(actingUser, target, password) {
  const user = findUser(target);
  if (!user) return { error: 'Account not found.', status: 404 };
  if (String(password || '').length < 8) return { error: 'Password must be at least 8 characters.', status: 400 };

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(password), 10), user.id);
  audit(actingUser.id, 'dev.account.password', `${user.username} by ${actingUser.username}`);
  // 不返回密码、不返回哈希 —— 调用方已经知道它传了什么。
  return { ok: true };
}

/** 小马币只能买装饰，所以发币不会影响竞技公平。发币本身仍然写审计。 */
export function grantCoins(actingUser, target, amount, reason = 'developer test grant') {
  const user = findUser(target);
  if (!user) return { error: 'Account not found.', status: 404 };
  const value = Math.trunc(Number(amount));
  if (!Number.isFinite(value) || value === 0) return { error: 'Amount must be a non-zero integer.', status: 400 };
  if (Math.abs(value) > 1_000_000) return { error: 'Single grant is capped at 1,000,000.', status: 400 };

  const now = new Date().toISOString();
  db.prepare('INSERT OR IGNORE INTO tourney_ratings (user_id, updated_at) VALUES (?, ?)').run(user.id, now);
  const balance = db.transaction(() => {
    db.prepare('UPDATE tourney_ratings SET coins = coins + ? WHERE user_id = ?').run(value, user.id);
    const after = db.prepare('SELECT coins FROM tourney_ratings WHERE user_id = ?').get(user.id).coins;
    // 负数余额没有意义；到 0 为止。
    if (after < 0) {
      db.prepare('UPDATE tourney_ratings SET coins = 0 WHERE user_id = ?').run(user.id);
      return 0;
    }
    db.prepare(
      `INSERT INTO coin_ledger (user_id, amount, balance_after, reason, ref_type, ref_id, created_at)
       VALUES (?, ?, ?, 'dev-grant', 'dev', ?, ?)`
    ).run(user.id, value, after, String(actingUser.id), now);
    return after;
  })();

  audit(actingUser.id, 'dev.coins.grant', `${value > 0 ? '+' : ''}${value} to ${user.username} (${reason})`);
  return { account: accountShape(findUser(user.id)), coins: balance };
}

/** 解绑设备。只有开发者能调，且必须写清是给谁解的。 */
export function clearDevice(actingUser, target) {
  const user = findUser(target);
  if (!user) return { error: 'Account not found.', status: 404 };
  db.prepare('UPDATE users SET device_id = NULL WHERE id = ?').run(user.id);
  audit(actingUser.id, 'dev.account.device-clear', `${user.username}`);
  return { account: accountShape(findUser(user.id)) };
}

/** 账号自身的数据概览，给开发者面板做「这个人的状态正常吗」。 */
export function accountOverview() {
  const byRole = db.prepare('SELECT role, COUNT(*) n FROM users GROUP BY role').all();
  const roles = Object.fromEntries(byRole.map((r) => [r.role, r.n]));
  return {
    accounts: db.prepare('SELECT COUNT(*) n FROM users').get().n,
    active: db.prepare("SELECT COUNT(*) n FROM users WHERE status = 'active'").get().n,
    banned: db.prepare("SELECT COUNT(*) n FROM users WHERE status = 'banned'").get().n,
    demo: db.prepare('SELECT COUNT(*) n FROM users WHERE is_demo = 1').get().n,
    devs: roles.dev || 0,
    admins: roles.admin || 0,
    players: roles.player || 0,
    coins: db.prepare('SELECT COALESCE(SUM(coins),0) n FROM tourney_ratings').get().n
  };
}
