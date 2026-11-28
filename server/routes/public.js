import express from 'express';
import { db } from '../db.js';
import { currentUser } from '../auth.js';
import { TIERS } from '../ranks.js';
import { badgeChecklist } from '../badges.js';
import {
  getActiveSeason,
  getSeasonById,
  loadMatchRows,
  matchShape,
  playerSummary,
  rankOf,
  seasonShape,
  sevenDayDelta
} from '../lib.js';

const router = express.Router();

function currentSeasonFromQuery(value) {
  if (!value || value === 'current') {
    const active = getActiveSeason();
    return active && active.is_public !== 0 ? active : null;
  }
  const season = getSeasonById(value);
  return season && season.is_public !== 0 ? season : null;
}

function leaderboardRows(seasonId) {
  return db
    .prepare(
      `SELECT u.id, u.username, u.country, u.created_at, r.elo, r.peak_elo, r.wins, r.losses, r.streak,
              r.best_streak, r.placements_left, r.updated_at
       FROM ratings r JOIN users u ON u.id = r.user_id
       WHERE r.season_id = ? AND u.status = 'active' AND u.is_demo = 0
       ORDER BY r.elo DESC, r.wins DESC, r.losses ASC`
    )
    .all(seasonId);
}

function decorate(row, index, seasonId) {
  const played = row.wins + row.losses;
  return {
    rank: index + 1,
    id: row.id,
    username: row.username,
    country: row.country,
    elo: row.elo,
    peakElo: row.peak_elo,
    wins: row.wins,
    losses: row.losses,
    matches: played,
    winRate: played ? Math.round((row.wins / played) * 1000) / 10 : 0,
    streak: row.streak,
    bestStreak: row.best_streak,
    placementsLeft: row.placements_left,
    movement: sevenDayDelta(row.id, seasonId),
    tier: TIERS.find((t) => row.elo >= t.min && (t.max === null || row.elo <= t.max)) || TIERS[0]
  };
}

router.get('/overview', (req, res) => {
  const active = getActiveSeason();
  const season = active && active.is_public !== 0 ? active : null;
  const stats = {
    players: db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'active' AND is_demo = 0").get().n,
    verifiedMatches: db
      .prepare("SELECT COUNT(*) AS n FROM matches WHERE status = 'verified' AND is_public = 1")
      .get().n,
    pendingMatches: db
      .prepare("SELECT COUNT(*) AS n FROM matches WHERE status = 'pending' AND is_public = 1")
      .get().n,
    seasons: db.prepare("SELECT COUNT(*) AS n FROM seasons WHERE is_public = 1").get().n,
    matchesThisSeason: season
      ? db
          .prepare(
            "SELECT COUNT(*) AS n FROM matches WHERE season_id = ? AND status = 'verified' AND is_public = 1"
          )
          .get(season.id).n
      : 0
  };

  const top = season
    ? leaderboardRows(season.id)
        .slice(0, 3)
        .map((row, index) => decorate(row, index, season.id))
    : [];

  const feedRows = db
    .prepare(
      `SELECT m.id, m.mode, m.team_a_score, m.team_b_score, m.winner, m.played_at, m.status,
              m.team_a_name, m.team_b_name, s.number AS season_number, s.name AS season_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       WHERE m.status = 'verified' AND m.is_public = 1 AND s.is_public = 1
       ORDER BY m.played_at DESC LIMIT 6`
    )
    .all();
  const feedMap = loadMatchRows(feedRows.map((row) => row.id));
  const feed = feedRows.map((row) => matchShape(row, feedMap.get(row.id)));

  const seasons = db
    .prepare(
      `SELECT s.*, (SELECT COUNT(*) FROM matches m WHERE m.season_id = s.id AND m.status = 'verified' AND m.is_public = 1) AS match_count,
              (SELECT COUNT(*) FROM ratings r JOIN users u ON u.id = r.user_id WHERE r.season_id = s.id AND u.is_demo = 0) AS player_count
       FROM seasons s WHERE s.is_public = 1 ORDER BY s.number DESC`
    )
    .all()
    .map((row) => ({
      ...seasonShape(row),
      matches: row.match_count,
      players: row.player_count,
      champion: row.champion_user_id
        ? {
            username: db.prepare('SELECT username FROM users WHERE id = ?').get(row.champion_user_id)?.username || null,
            elo:
              db
                .prepare('SELECT elo FROM ratings WHERE user_id = ? AND season_id = ?')
                .get(row.champion_user_id, row.id)?.elo ?? null
          }
        : null
    }));

  res.json({ season: seasonShape(season), stats, top, feed, seasons, tiers: TIERS });
});

router.get('/leaderboard', (req, res) => {
  const season = currentSeasonFromQuery(req.query.season);
  if (!season) return res.json({ season: null, rows: [], total: 0, page: 1, pageSize: 25 });
  const search = String(req.query.search || '').trim().toLowerCase();
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(req.query.pageSize) || 25));

  let rows = leaderboardRows(season.id).map((row, index) => decorate(row, index, season.id));
  if (search) rows = rows.filter((row) => row.username.toLowerCase().includes(search));
  const total = rows.length;
  const slice = rows.slice((page - 1) * pageSize, page * pageSize);

  res.json({ season: seasonShape(season), rows: slice, total, page, pageSize });
});

router.get('/players', (req, res) => {
  const active = getActiveSeason();
  const season = active && active.is_public !== 0 ? active : null;
  const search = String(req.query.search || '').trim();
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const rows = db
    .prepare(
      `SELECT u.id, u.username, u.country, r.elo, r.wins, r.losses
       FROM users u LEFT JOIN ratings r ON r.user_id = u.id AND r.season_id = ?
       WHERE u.status = 'active' AND u.is_demo = 0 AND u.username LIKE ?
       ORDER BY r.elo DESC LIMIT ?`
    )
    .all(season?.id ?? 0, `%${search}%`, limit);
  res.json({
    players: rows.map((row) => ({
      id: row.id,
      username: row.username,
      country: row.country,
      elo: row.elo ?? null,
      wins: row.wins ?? 0,
      losses: row.losses ?? 0,
      tier: row.elo
        ? TIERS.find((t) => row.elo >= t.min && (t.max === null || row.elo <= t.max)) || TIERS[0]
        : null
    }))
  });
});

router.get('/players/:username', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(req.params.username);
  if (!user) return res.status(404).json({ error: 'Player not found.' });
  const viewer = currentUser(req);
  if (user.is_demo && viewer?.role !== 'admin') return res.status(404).json({ error: 'Player not found.' });

  const activeSeason = getActiveSeason();
  const season = activeSeason && activeSeason.is_public !== 0 ? activeSeason : null;
  const summary = playerSummary(user, season?.id, season);

  const career = db
    .prepare(
      `SELECT COUNT(*) AS matches,
              SUM(CASE WHEN (mp.team = 'A' AND m.winner = 'A') OR (mp.team = 'B' AND m.winner = 'B') THEN 1 ELSE 0 END) AS wins,
              SUM(mp.kills) AS kills, SUM(mp.deaths) AS deaths, SUM(mp.assists) AS assists, SUM(mp.mvp) AS mvps
       FROM match_players mp JOIN matches m ON m.id = mp.match_id
       WHERE mp.user_id = ? AND m.status = 'verified' AND m.is_public = 1`
    )
    .get(user.id);

  const careerWins = career.wins || 0;
  const careerMatches = career.matches || 0;
  const kills = career.kills || 0;
  const deaths = career.deaths || 0;

  const history = season
    ? db
        .prepare('SELECT at, elo FROM elo_history WHERE user_id = ? AND season_id = ? ORDER BY at ASC')
        .all(user.id, season.id)
    : [];

  const achievements = db
    .prepare(
      `SELECT a.*, s.number AS season_number FROM achievements a
       LEFT JOIN seasons s ON s.id = a.season_id
       WHERE a.user_id = ? AND (s.id IS NULL OR s.is_public = 1)
       ORDER BY a.earned_at DESC`
    )
    .all(user.id)
    .map((row) => ({
      id: row.id,
      kind: row.kind,
      label: row.label,
      detail: row.detail,
      seasonNumber: row.season_number,
      earnedAt: row.earned_at
    }));

  // 徽章墙要能展示「还差什么」，所以下发完整清单 + 进度，而不只是已获得的。
  // 这是只读计算，不写库；未定级的玩家 checklist 全为 earned:false，进度 0。
  const badges = badgeChecklist(user.id);

  const seasonRows = db
    .prepare(
      `SELECT r.*, s.number, s.name, s.status, s.start_at, s.end_at
       FROM ratings r JOIN seasons s ON s.id = r.season_id
       WHERE r.user_id = ? AND s.is_public = 1 ORDER BY s.number DESC`
    )
    .all(user.id)
    .map((row) => ({
      seasonId: row.season_id,
      number: row.number,
      name: row.name,
      status: row.status,
      startAt: row.start_at,
      endAt: row.end_at,
      elo: row.elo,
      peakElo: row.peak_elo,
      wins: row.wins,
      losses: row.losses,
      rank: rankOf(user.id, row.season_id),
      tier: TIERS.find((t) => row.elo >= t.min && (t.max === null || row.elo <= t.max)) || TIERS[0]
    }));

  const recentRows = db
    .prepare(
      `SELECT m.*, s.number AS season_number, s.name AS season_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       JOIN match_players mp ON mp.match_id = m.id AND mp.user_id = ?
       WHERE m.status = 'verified' AND m.is_public = 1 AND s.is_public = 1
       ORDER BY m.played_at DESC LIMIT 12`
    )
    .all(user.id);
  const recentMap = loadMatchRows(recentRows.map((row) => row.id));
  const matches = recentRows.map((row) => matchShape(row, recentMap.get(row.id)));

  res.json({
    player: {
      id: user.id,
      username: user.username,
      country: user.country,
      bio: user.bio,
      role: user.role,
      status: user.status,
      createdAt: user.created_at,
      isDemo: Boolean(user.is_demo)
    },
    season: seasonShape(season),
    summary,
    career: {
      matches: careerMatches,
      wins: careerWins,
      losses: Math.max(0, careerMatches - careerWins),
      winRate: careerMatches ? Math.round((careerWins / careerMatches) * 1000) / 10 : 0,
      kills,
      deaths,
      assists: career.assists || 0,
      kd: deaths ? Math.round((kills / deaths) * 100) / 100 : kills,
      avgKills: careerMatches ? Math.round((kills / careerMatches) * 10) / 10 : 0,
      mvps: career.mvps || 0
    },
    history,
    achievements,
    badges,
    seasons: seasonRows,
    matches
  });
});

router.get('/seasons', (req, res) => {
  const rows = db
    .prepare(
      `SELECT s.*,
        (SELECT COUNT(*) FROM matches m WHERE m.season_id = s.id AND m.status = 'verified' AND m.is_public = 1) AS match_count,
        (SELECT COUNT(*) FROM ratings r JOIN users u ON u.id = r.user_id WHERE r.season_id = s.id AND u.is_demo = 0) AS player_count
       FROM seasons s WHERE s.is_public = 1 ORDER BY s.number DESC`
    )
    .all();
  res.json({
    seasons: rows.map((row) => ({
      ...seasonShape(row),
      matches: row.match_count,
      players: row.player_count,
      champion: row.champion_user_id
        ? {
            username: db.prepare('SELECT username FROM users WHERE id = ?').get(row.champion_user_id)?.username,
            elo: db.prepare('SELECT elo FROM ratings WHERE user_id = ? AND season_id = ?').get(row.champion_user_id, row.id)?.elo
          }
        : null
    }))
  });
});

router.get('/seasons/:id', (req, res) => {
  const season = getSeasonById(req.params.id);
  if (!season || season.is_public === 0) return res.status(404).json({ error: 'Season not found.' });

  const standings = leaderboardRows(season.id)
    .slice(0, 50)
    .map((row, index) => decorate(row, index, season.id));

  const awardRows = db
    .prepare(
      `SELECT a.kind, a.label, a.detail, u.username, u.id AS user_id
       FROM achievements a JOIN users u ON u.id = a.user_id
       WHERE a.season_id = ? ORDER BY a.kind = 'champion' DESC, a.id ASC LIMIT 12`
    )
    .all(season.id);

  const matchRows = db
    .prepare(
      `SELECT m.*, s.number AS season_number, s.name AS season_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       WHERE m.season_id = ? AND m.status = 'verified' AND m.is_public = 1
       ORDER BY m.played_at DESC LIMIT 12`
    )
    .all(season.id);
  const matchMap = loadMatchRows(matchRows.map((row) => row.id));

  res.json({
    season: seasonShape(season),
    champion: season.champion_user_id
      ? {
          username: db.prepare('SELECT username FROM users WHERE id = ?').get(season.champion_user_id)?.username,
          elo: db.prepare('SELECT elo FROM ratings WHERE user_id = ? AND season_id = ?').get(season.champion_user_id, season.id)?.elo
        }
      : null,
    standings,
    awards: awardRows,
    matches: matchRows.map((row) => matchShape(row, matchMap.get(row.id))),
    matchesTotal: db
      .prepare("SELECT COUNT(*) AS n FROM matches WHERE season_id = ? AND status = 'verified' AND is_public = 1")
      .get(season.id).n
  });
});

router.get('/matches', (req, res) => {
  const status = String(req.query.status || 'verified');
  const season = req.query.season ? currentSeasonFromQuery(req.query.season) : null;
  const player = String(req.query.player || '').trim();
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(50, Math.max(5, Number(req.query.pageSize) || 20));

  const clauses = ['m.is_public = 1', 's.is_public = 1'];
  const params = [];
  if (status !== 'all') {
    clauses.push('m.status = ?');
    params.push(status);
  }
  if (season) {
    clauses.push('m.season_id = ?');
    params.push(season.id);
  }
  if (player) {
    clauses.push('EXISTS (SELECT 1 FROM match_players mp2 JOIN users u2 ON u2.id = mp2.user_id WHERE mp2.match_id = m.id AND u2.username = ? COLLATE NOCASE)');
    params.push(player);
  }
  const where = `WHERE ${clauses.join(' AND ')}`;

  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM matches m JOIN seasons s ON s.id = m.season_id ${where}`)
    .get(...params).n;
  const rows = db
    .prepare(
      `SELECT m.*, s.number AS season_number, s.name AS season_name,
              su.username AS submitted_by_name, ru.username AS reviewed_by_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       LEFT JOIN users su ON su.id = m.submitted_by
       LEFT JOIN users ru ON ru.id = m.reviewed_by
       ${where} ORDER BY m.played_at DESC LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize);

  const map = loadMatchRows(rows.map((row) => row.id));
  res.json({
    matches: rows.map((row) => matchShape(row, map.get(row.id))),
    total,
    page,
    pageSize,
    season: seasonShape(season)
  });
});

router.get('/matches/:id', (req, res) => {
  const row = db
    .prepare(
      `SELECT m.*, s.number AS season_number, s.name AS season_name,
              su.username AS submitted_by_name, ru.username AS reviewed_by_name
       FROM matches m JOIN seasons s ON s.id = m.season_id
       LEFT JOIN users su ON su.id = m.submitted_by
       LEFT JOIN users ru ON ru.id = m.reviewed_by
       WHERE m.id = ? AND m.is_public = 1 AND s.is_public = 1`
    )
    .get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Match not found.' });
  const map = loadMatchRows([row.id]);
  res.json({ match: matchShape(row, map.get(row.id)) });
});

router.get('/tiers', (req, res) => {
  res.json({ tiers: TIERS });
});

export default router;
