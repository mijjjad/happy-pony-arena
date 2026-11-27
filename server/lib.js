import { db } from './db.js';
import { tierSummary } from './ranks.js';

export function getActiveSeason() {
  const active = db
    .prepare("SELECT * FROM seasons WHERE status = 'active' ORDER BY number DESC LIMIT 1")
    .get();
  if (active) return active;
  return db.prepare('SELECT * FROM seasons ORDER BY number DESC LIMIT 1').get() || null;
}

export function getSeasonById(id) {
  return db.prepare('SELECT * FROM seasons WHERE id = ?').get(Number(id)) || null;
}

export function seasonShape(row) {
  if (!row) return null;
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    status: row.status,
    startAt: row.start_at,
    endAt: row.end_at,
    description: row.description,
    ruleset: row.ruleset ?? 'team-strike-3v3',
    isPublic: row.is_public === undefined ? true : Boolean(row.is_public),
    championUserId: row.champion_user_id
  };
}

export function getRating(userId, seasonId) {
  if (!seasonId) return null;
  return db.prepare('SELECT * FROM ratings WHERE user_id = ? AND season_id = ?').get(userId, seasonId) || null;
}

export function rankOf(userId, seasonId) {
  const row = db
    .prepare('SELECT elo FROM ratings WHERE user_id = ? AND season_id = ?')
    .get(userId, seasonId);
  if (!row) return null;
  const better = db
    .prepare(
      `SELECT COUNT(*) AS n FROM ratings r JOIN users u ON u.id = r.user_id
       WHERE r.season_id = ? AND u.status = 'active' AND u.is_demo = 0 AND r.elo > ?`
    )
    .get(seasonId, row.elo);
  return better.n + 1;
}

export function playerSummary(user, seasonId, season) {
  const rating = getRating(user.id, seasonId);
  const elo = rating ? rating.elo : 1200;
  const wins = rating ? rating.wins : 0;
  const losses = rating ? rating.losses : 0;
  const played = wins + losses;
  return {
    id: user.id,
    username: user.username,
    country: user.country || null,
    elo,
    peakElo: rating ? rating.peak_elo : elo,
    wins,
    losses,
    matches: played,
    winRate: played ? Math.round((wins / played) * 1000) / 10 : 0,
    streak: rating ? rating.streak : 0,
    bestStreak: rating ? rating.best_streak : 0,
    placementsLeft: rating ? rating.placements_left : 10,
    tier: tierSummary(elo),
    rank: seasonId ? rankOf(user.id, seasonId) : null,
    seasonId,
    seasonName: season ? season.name : null
  };
}

export function sevenDayDelta(userId, seasonId) {
  const before = db
    .prepare(
      `SELECT elo, at FROM elo_history
       WHERE user_id = ? AND season_id = ? AND at <= ?
       ORDER BY at DESC LIMIT 1`
    )
    .get(userId, seasonId, new Date(Date.now() - 7 * 864e5).toISOString());
  const current = getRating(userId, seasonId);
  if (!before || !current) return 0;
  return current.elo - before.elo;
}

export function playerLine(row) {
  return {
    userId: row.user_id,
    username: row.username,
    kills: row.kills,
    deaths: row.deaths,
    assists: row.assists,
    score: row.score,
    mvp: Boolean(row.mvp),
    eloBefore: row.elo_before,
    eloAfter: row.elo_after,
    eloDelta: row.elo_delta
  };
}

export function matchShape(row, players) {
  const list = players || [];
  return {
    id: row.id,
    mode: row.mode,
    teamAName: row.team_a_name || 'Team A',
    teamBName: row.team_b_name || 'Team B',
    scoreA: row.team_a_score,
    scoreB: row.team_b_score,
    winner: row.winner,
    status: row.status,
    source: row.source,
    playedAt: row.played_at,
    createdAt: row.created_at,
    seasonId: row.season_id,
    seasonNumber: row.season_number ?? null,
    seasonName: row.season_name ?? null,
    submittedBy: row.submitted_by_name ?? null,
    reviewedBy: row.reviewed_by_name ?? null,
    reviewedAt: row.reviewed_at ?? null,
    notes: row.notes ?? null,
    proofUrl: row.proof_url ?? null,
    proofImageUrl: row.proof_path ?? null,
    confirmABy: row.confirm_a_by ?? null,
    confirmAAt: row.confirm_a_at ?? null,
    confirmBBy: row.confirm_b_by ?? null,
    confirmBAt: row.confirm_b_at ?? null,
    disputedAt: row.disputed_at ?? null,
    disputeReason: row.dispute_reason ?? null,
    autoVerified: Boolean(row.auto_verified),
    rejectReason: row.reject_reason ?? null,
    teamA: list.filter((p) => p.team === 'A').map(playerLine),
    teamB: list.filter((p) => p.team === 'B').map(playerLine),
    mvp: list.find((p) => p.mvp)?.username || null
  };
}

export function loadMatchRows(matchIds) {
  if (!matchIds.length) return new Map();
  const placeholders = matchIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT mp.*, u.username, u.country FROM match_players mp
       JOIN users u ON u.id = mp.user_id
       WHERE mp.match_id IN (${placeholders})`
    )
    .all(...matchIds);
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.match_id)) map.set(row.match_id, []);
    map.get(row.match_id).push(row);
  }
  return map;
}

export function audit(actorId, action, detail) {
  db.prepare('INSERT INTO audit_log (actor_id, action, detail, created_at) VALUES (?, ?, ?, ?)').run(
    actorId || null,
    action,
    detail || null,
    new Date().toISOString()
  );
}
