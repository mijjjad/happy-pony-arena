import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db.js';
import { BASE_ELO, PLACEMENT_MATCHES } from '../elo.js';
import { clearSession, currentUser, issueSession, publicUser } from '../auth.js';
import { getActiveSeason, playerSummary } from '../lib.js';

const router = express.Router();

const USERNAME = /^[A-Za-z0-9_]{3,18}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function mePayload(user) {
  const season = getActiveSeason();
  const summary = playerSummary(user, season?.id, season);
  return { user: publicUser(user), rating: summary, season: season ? { id: season.id, number: season.number, name: season.name, status: season.status, endAt: season.end_at } : null };
}

router.post('/register', (req, res) => {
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
    return userId;
  });

  try {
    const userId = create();
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    issueSession(res, user);
    res.status(201).json(mePayload(user));
  } catch (error) {
    res.status(500).json({ error: 'Could not create the account.' });
  }
});

router.post('/login', (req, res) => {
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

  issueSession(res, user);
  res.json(mePayload(user));
});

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
  issueSession(res, fresh);
  res.json({ ok: true, message: 'Password updated.' });
});

export default router;
