import express from 'express';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { db } from '../db.js';
import { requireAdmin } from '../auth.js';
import { audit, getActiveSeason, loadMatchRows, matchShape, seasonShape } from '../lib.js';
import { closeSeason, startNextSeason } from '../season.js';
import { settleSeason } from '../season-tourney.js';
import { clearReview, pendingReview } from '../review.js';
import { approveHold, discardHold, listHolds } from '../moderation.js';
import { anomalySummary, scanAnomalies } from '../anomaly.js';
import { rejectMatch, verifyMatch } from '../verify.js';

const router = express.Router();
router.use(requireAdmin);

router.get('/overview', (req, res) => {
  const season = getActiveSeason();
  const pending = db
    .prepare(
      `SELECT m.*, s.number AS season_number, s.name AS season_name, su.username AS submitted_by_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       LEFT JOIN users su ON su.id = m.submitted_by
       WHERE m.status = 'pending' AND m.is_public = 1 ORDER BY m.created_at ASC LIMIT 20`
    )
    .all();
  const pendingMap = loadMatchRows(pending.map((row) => row.id));

  const auditRows = db
    .prepare(
      `SELECT a.*, u.username AS actor_name FROM audit_log a
       LEFT JOIN users u ON u.id = a.actor_id
       ORDER BY a.created_at DESC LIMIT 14`
    )
    .all();

  res.json({
    season: seasonShape(season),
    counts: {
      users: db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'active' AND is_demo = 0").get().n,
      admins: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'").get().n,
      matches: db
        .prepare("SELECT COUNT(*) AS n FROM matches WHERE status = 'verified' AND is_public = 1")
        .get().n,
      pending: db
        .prepare("SELECT COUNT(*) AS n FROM matches WHERE status = 'pending' AND is_public = 1")
        .get().n,
      rejected: db
        .prepare("SELECT COUNT(*) AS n FROM matches WHERE status = 'rejected' AND is_public = 1")
        .get().n,
      seasons: db.prepare("SELECT COUNT(*) AS n FROM seasons WHERE is_public = 1").get().n
    },
    pending: pending.map((row) => matchShape(row, pendingMap.get(row.id))),
    audit: auditRows.map((row) => ({
      id: row.id,
      actor: row.actor_name || 'system',
      action: row.action,
      detail: row.detail,
      createdAt: row.created_at
    }))
  });
});

router.get('/users', (req, res) => {
  const search = String(req.query.search || '').trim();
  const season = getActiveSeason();
  const rows = db
    .prepare(
      `SELECT u.*, r.elo, r.wins, r.losses, r.placements_left
       FROM users u LEFT JOIN ratings r ON r.user_id = u.id AND r.season_id = ?
       WHERE u.username LIKE ? ORDER BY u.created_at DESC LIMIT 100`
    )
    .all(season?.id ?? 0, `%${search}%`);
  res.json({
    users: rows.map((row) => ({
      id: row.id,
      username: row.username,
      email: row.email,
      role: row.role,
      status: row.status,
      country: row.country,
      isDemo: Boolean(row.is_demo),
      createdAt: row.created_at,
      elo: row.elo ?? null,
      wins: row.wins ?? 0,
      losses: row.losses ?? 0,
      placementsLeft: row.placements_left ?? null
    }))
  });
});

router.patch('/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot change your own account.' });

  const role = req.body?.role;
  const status = req.body?.status;
  if (role && !['player', 'admin'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
  if (status && !['active', 'banned'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });

  db.prepare('UPDATE users SET role = ?, status = ? WHERE id = ?').run(
    role || target.role,
    status || target.status,
    id
  );
  audit(req.user.id, 'user.update', `${target.username}: role=${role || target.role}, status=${status || target.status}`);
  res.json({ ok: true });
});

/**
 * 重置某个人的密码。
 *
 * 没有邮件服务，所以"忘记密码"只能由管理员发一个临时密码，口头或私信交给本人，
 * 让他登录后自己改掉。密码只在这次响应里出现一次，库里只存 hash。
 */
router.post('/users/:id/reset-password', (req, res) => {
  const user = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(Number(req.params.id));
  if (!user) return res.status(404).json({ error: 'Player not found.' });
  if (user.role === 'dev' && req.user.role !== 'dev') {
    return res.status(403).json({ error: 'Only a developer can reset a developer account.' });
  }

  const password = randomBytes(9).toString('base64url'); // 12 位，够一次登录用
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), user.id);
  audit(req.user.id, 'user.password.reset', `password reset for ${user.username}`);
  res.json({ ok: true, username: user.username, password });
});

router.get('/matches', (req, res) => {
  const status = String(req.query.status || 'pending');
  const rows = db
    .prepare(
      `SELECT m.*, s.number AS season_number, s.name AS season_name,
              su.username AS submitted_by_name, ru.username AS reviewed_by_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       LEFT JOIN users su ON su.id = m.submitted_by
       LEFT JOIN users ru ON ru.id = m.reviewed_by
       WHERE m.status = ? AND m.is_public = 1 ORDER BY m.created_at DESC LIMIT 60`
    )
    .all(status);
  const map = loadMatchRows(rows.map((row) => row.id));
  res.json({ matches: rows.map((row) => matchShape(row, map.get(row.id))) });
});

router.post('/matches/:id/review', (req, res) => {
  const id = Number(req.params.id);
  const action = String(req.body?.action || '');
  try {
    if (action === 'verify') {
      const match = verifyMatch(id, req.user.id);
      return res.json({ ok: true, status: match.status });
    }
    if (action === 'reject') {
      const match = rejectMatch(id, req.user.id, String(req.body?.reason || '').slice(0, 200));
      return res.json({ ok: true, status: match.status });
    }
    return res.status(400).json({ error: 'Action must be verify or reject.' });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

/**
 * 复核队列：谁的行为标记在等着人看。
 *
 * 这是"信任"唯一能落地的地方 —— 自动处罚会先打死自己人（0 杀打辅助也算标记），
 * 所以这里只列证据，摘人这一步由人按。
 */
router.get('/review', (req, res) => {
  res.json({ rows: pendingReview(100) });
});

/** 复核通过：清掉这个人的待复核标记。不改分数、不发通知。 */
router.post('/review/:userId/clear', (req, res) => {
  const userId = Number(req.params.userId);
  const user = db.prepare('SELECT id, username FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ error: 'Player not found.' });
  const cleared = clearReview(userId);
  audit(req.user.id, 'review.clear', `${cleared} signal(s) cleared for ${user.username}`);
  res.json({ ok: true, cleared });
});

/* ------------------------------------------------------------------ */
/* 自动审核：扣下的内容 + 统计异常                                     */
/* ------------------------------------------------------------------ */

/**
 * 被内容过滤扣下的帖子。
 *
 * 队列里的东西**没有发布**，所以作者和读者都看不到；Approve 才真的插进去。
 * 这也是为什么这里需要「原文」：不给人看原文，就没法判断该不该发。
 */
router.get('/holds', (req, res) => {
  const status = String(req.query.status || 'open');
  res.json({ rows: listHolds(status, 100) });
});

router.post('/holds/:id/approve', (req, res) => {
  const result = approveHold(Number(req.params.id), req.user.id);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  audit(req.user.id, 'hold.approve', `#${req.params.id} -> ${result.kind} ${result.id}`);
  res.json(result);
});

router.post('/holds/:id/discard', (req, res) => {
  const result = discardHold(Number(req.params.id), req.user.id);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  audit(req.user.id, 'hold.discard', `#${req.params.id}`);
  res.json(result);
});

/**
 * 统计异常扫描。只读：每次打开都按当前规则重算，不写库。
 * 传 ?days=90 可以放宽到三个月。
 */
router.get('/anomalies', (req, res) => {
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  const rows = scanAnomalies(db, { days });
  res.json({ days, rows, summary: anomalySummary(rows) });
});

router.post('/seasons/:id/close', (req, res) => {
  try {
    // 先走旧的 5v5 收尾（幂等、没有数据时什么都不做），再把锦标赛积分榜冻结。
    // 关季 = 冻结那一刻的成绩，不是把所有人的分数清零。
    const season = closeSeason(Number(req.params.id), req.user.id);
    const settled = settleSeason(Number(req.params.id), req.user.id);
    res.json({ ok: true, season: seasonShape(settled.season), players: settled.players ?? 0 });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

/**
 * 结算锦标赛赛季：冻结积分榜、写冠军 / 前十成就、把赛季标成 ended。
 * 幂等，重复点不会覆盖历史。旧 5v5 的 /seasons/:id/close 保留不动。
 */
router.post('/seasons/:id/settle', (req, res) => {
  try {
    const result = settleSeason(Number(req.params.id), req.user.id);
    res.json({ ok: true, settled: result.settled, players: result.players ?? 0, season: seasonShape(result.season) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/seasons/start', (req, res) => {
  try {
    const season = startNextSeason(req.user.id, req.body?.startAt, req.body?.endAt);
    res.json({ ok: true, season: seasonShape(season) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post('/simulate', (req, res) => {
  const season = getActiveSeason();
  if (!season || season.status !== 'active') return res.status(400).json({ error: 'No active season.' });
  const count = Math.min(10, Math.max(1, Number(req.body?.count) || 1));
  const pool = db.prepare("SELECT id, username FROM users WHERE status = 'active'").all();
  if (pool.length < 6) return res.status(400).json({ error: 'At least 6 active players are required.' });

  const created = [];
  const now = new Date().toISOString();

  for (let index = 0; index < count; index += 1) {
    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 6);
    const teamA = shuffled.slice(0, 3);
    const teamB = shuffled.slice(3);
    const scoreA = 4;
    const scoreB = Math.floor(Math.random() * 4);
    const winner = 'A';
    const matchId = db.transaction(() => {
      const result = db
        .prepare(
          `INSERT INTO matches (season_id, mode, team_a_name, team_b_name, team_a_score, team_b_score, winner,
            status, source, is_public, played_at, created_at, submitted_by, notes, proof_url)
           VALUES (?, 'Team Strike · 3v3', 'Alpha', 'Bravo', ?, ?, ?, 'pending', 'simulation', 0, ?, ?, ?, 'Admin test match', NULL)`
        )
        .run(season.id, scoreA, scoreB, winner, now, now, req.user.id);
      const insert = db.prepare(
        `INSERT INTO match_players (match_id, user_id, team, kills, deaths, assists, score, mvp)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
      );
      for (const player of teamA) {
        const kills = 5 + Math.floor(Math.random() * 9);
        insert.run(result.lastInsertRowid, player.id, 'A', kills, Math.floor(Math.random() * 8), Math.floor(Math.random() * 5), kills * 100);
      }
      for (const player of teamB) {
        const kills = 3 + Math.floor(Math.random() * 7);
        insert.run(result.lastInsertRowid, player.id, 'B', kills, Math.floor(Math.random() * 8), Math.floor(Math.random() * 5), kills * 100);
      }
      return result.lastInsertRowid;
    })();
    verifyMatch(matchId, req.user.id);
    created.push(matchId);
  }

  audit(req.user.id, 'admin.simulate', `${count} test match(es) simulated.`);
  res.json({ ok: true, created });
});

router.get('/audit', (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*, u.username AS actor_name FROM audit_log a
       LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.created_at DESC LIMIT 80`
    )
    .all();
  res.json({
    audit: rows.map((row) => ({
      id: row.id,
      actor: row.actor_name || 'system',
      action: row.action,
      detail: row.detail,
      createdAt: row.created_at
    }))
  });
});

export default router;
