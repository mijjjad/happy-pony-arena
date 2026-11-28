import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.js';
import { BASE_ELO, PLACEMENT_MATCHES } from '../elo.js';
import { clearSession, currentUser, issueSession, publicUser } from '../auth.js';
import { audit, getActiveSeason, playerSummary } from '../lib.js';
import { clientIp, loginIpLimiter, loginLimiter, rateLimit, registerLimiter } from '../ratelimit.js';

const router = express.Router();

const USERNAME = /^[A-Za-z0-9_]{3,18}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * 设备指纹从登录/注册请求里取。前端每次登录都会带上一串本机特征哈希。
 * 没有它也能登录 —— 只有「已经绑定过的账号」才会因此被拒。
 */
function deviceOf(req) {
  const id = String(req.body?.deviceId || req.headers['x-hpa-device'] || '').trim();
  return id ? id.slice(0, 120) : null;
}

function mePayload(user) {
  const season = getActiveSeason();
  const summary = playerSummary(user, season?.id, season);
  return { user: publicUser(user), rating: summary, season: season ? { id: season.id, number: season.number, name: season.name, status: season.status, endAt: season.end_at } : null };
}

router.post(
  '/register',
  rateLimit(registerLimiter, (req) => clientIp(req), 'Too many accounts created from this connection. Try again later.'),
  (req, res) => {
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim();
    const password = String(req.body?.password || '');

    if (!USERNAME.test(username)) {
      return res.status(400).json({ error: 'Username must be 3-18 characters, letters, numbers or underscores.' });
    }
    if (!EMAIL.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

    const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
    if (existing) return res.status(409).json({ error: 'That username is already taken.' });
    const emailTaken = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
    if (emailTaken) return res.status(409).json({ error: 'That email is already registered.' });

    const now = new Date().toISOString();
    const hash = bcrypt.hashSync(password, 10);

    const create = db.transaction(() => {
      const result = db
        .prepare(
          `INSERT INTO users (username, email, password_hash, role, status, country, bio, created_at)
           VALUES (?, ?, ?, 'player', 'active', NULL, NULL, ?)`
        )
        .run(username, email, hash, now);
      const userId = result.lastInsertRowid;

      const season = getActiveSeason();
      if (season) {
        db.prepare(
          `INSERT INTO ratings (user_id, season_id, elo, peak_elo, wins, losses, streak, best_streak, placements_left, updated_at)
           VALUES (?, ?, ?, ?, 0, 0, 0, 0, ?, ?)`
        ).run(userId, season.id, BASE_ELO, BASE_ELO, PLACEMENT_MATCHES, now);
        db.prepare('INSERT INTO elo_history (user_id, season_id, match_id, elo, at) VALUES (?, ?, NULL, ?, ?)').run(
          userId,
          season.id,
          BASE_ELO,
          now
        );
      }
      // 新手福利：注册序号前 100 的账号，送 2 张双倍加分卡 + 创始者头像框。
      // 用 founder_grants 的主键保证只发一次；id 判断用 <= 100 是因为 SQLite 自增不回填。
      if (Number(userId) <= 100) {
        const granted = db
          .prepare(`INSERT OR IGNORE INTO founder_grants (user_id, kind, granted_at) VALUES (?, 'founder-launch', ?)`)
          .run(userId, now);
        if (granted.changes > 0) {
          db.prepare(
            `INSERT INTO user_consumables (user_id, item_key, quantity, updated_at)
             VALUES (?, 'card-double-score', 2, ?)
             ON CONFLICT(user_id, item_key) DO UPDATE SET quantity = quantity + 2, updated_at = excluded.updated_at`
          ).run(userId, now);
          db.prepare(
            `INSERT OR IGNORE INTO cosmetic_owned (user_id, item_key, price_paid, acquired_at)
             VALUES (?, 'frame-founder-pixel', 0, ?)`
          ).run(userId, now);
        }
      }

      return userId;
    });

    try {
      const userId = create();
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      issueSession(res, user, deviceOf(req));
      res.status(201).json(mePayload(user));
    } catch (error) {
      res.status(500).json({ error: 'Could not create the account.' });
    }
  }
);

/**
 * 登录：两层额度。
 *   - 同一个 IP + 同一个账号：10 分钟 8 次（防猜一个账号的密码）
 *   - 同一个 IP 总量：10 分钟 40 次（防换着用户名扫）
 * 成功登录只清掉账号那一层；IP 那一层不清，否则拿到一个已知账号就能重置额度。
 */
const loginKey = (req) =>
  `${clientIp(req)}:${String(req.body?.identifier || req.body?.username || '').trim().toLowerCase()}`;

router.post(
  '/login',
  rateLimit(loginLimiter, loginKey, 'Too many sign-in attempts for this account. Wait a few minutes and try again.'),
  rateLimit(loginIpLimiter, (req) => clientIp(req), 'Too many sign-in attempts from this connection. Wait a few minutes and try again.'),
  (req, res) => {
    const identifier = String(req.body?.identifier || req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!identifier || !password) return res.status(400).json({ error: 'Enter your username and password.' });

    const user = db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE')
      .get(identifier, identifier);

    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Wrong username or password.' });
    }
    if (user.is_demo && process.env.ALLOW_DEMO_LOGIN !== '1') {
      return res.status(403).json({ error: 'This archived demo account cannot sign in.' });
    }
    if (user.status !== 'active') return res.status(403).json({ error: 'This account is suspended.' });

    // 设备闸门。先说清原因，再拒绝 —— 用户看到「这个账号只能在另一台设备上登录」
    // 才知道该怎么办；只给一句「密码错误」会让他以为被盗号。
    const deviceId = deviceOf(req);
    if (user.device_id && (!deviceId || String(user.device_id) !== String(deviceId))) {
      return res.status(403).json({
        error: 'This account is bound to another device.',
        code: 'device-mismatch',
        hint: 'Sign in from the bound device to release it, or run scripts/claim-device.js on the server.'
      });
    }
    /**
     * 未绑定的开发者账号，在第一次带指纹登录时自动绑定。
     *
     * 语义要说清楚：**解绑 = 开放**。解绑之后，第一个用密码登录的设备就会占住它。
     * 这是有意的 —— 否则「解绑」只能靠服务器命令行收尾，用户换电脑就没法自助。
     * 代价是解绑那一刻密码必须只有自己知道。这一点写进 docs/DEVELOPER.md。
     *
     * 绑定动作本身写审计：账号是在什么时候、被哪台设备占住的，事后查得到。
     */
    let justBound = false;
    if (!user.device_id && deviceId && user.role === 'dev') {
      db.prepare('UPDATE users SET device_id = ? WHERE id = ?').run(deviceId, user.id);
      user.device_id = deviceId;
      audit(user.id, 'account.device.bind', `${user.username} bound on first sign-in`);
      justBound = true;
    }

    loginLimiter.reset(loginKey(req));
    issueSession(res, user, deviceId);
    const payload = mePayload(user);
    if (justBound) payload.deviceBound = true;
    res.json(payload);
  }
);

router.post('/logout', (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.json({ user: null, rating: null, season: null });
  res.json(mePayload(user));
});

router.patch('/me', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to continue.' });

  const country = req.body?.country === undefined ? user.country : String(req.body.country || '').trim().toUpperCase().slice(0, 2);
  const bio = req.body?.bio === undefined ? user.bio : String(req.body.bio || '').trim().slice(0, 160);

  db.prepare('UPDATE users SET country = ?, bio = ? WHERE id = ?').run(country || null, bio || null, user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  res.json(mePayload(fresh));
});

/**
 * Change password while signed in.
 * Requires the current password — a stolen cookie alone must not be enough to lock the owner out.
 * The session is re-issued so the caller stays signed in after the change.
 */
router.post('/change-password', (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to continue.' });

  const current = String(req.body?.currentPassword || '');
  const next = String(req.body?.newPassword || '');

  if (!current) return res.status(400).json({ error: 'Enter your current password.' });
  if (!bcrypt.compareSync(current, user.password_hash)) {
    return res.status(403).json({ error: 'That current password is incorrect.' });
  }
  if (next.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  if (next.length > 128) return res.status(400).json({ error: 'New password must be 128 characters or fewer.' });
  if (next === current) return res.status(400).json({ error: 'New password must be different from the current one.' });

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(next, 10), user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  issueSession(res, fresh, deviceOf(req));
  res.json({ ok: true, message: 'Password updated.' });
});

export default router;
