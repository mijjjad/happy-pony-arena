import { db } from './db.js';
import { BASE_ELO, computeTeamDeltas, nextStreak } from './elo.js';
import { audit } from './lib.js';

function ensureRating(userId, seasonId, nowIso) {
  let rating = db.prepare('SELECT * FROM ratings WHERE user_id = ? AND season_id = ?').get(userId, seasonId);
  if (!rating) {
    db.prepare(
      `INSERT INTO ratings (user_id, season_id, elo, peak_elo, wins, losses, streak, best_streak, placements_left, updated_at)
       VALUES (?, ?, ?, ?, 0, 0, 0, 0, 10, ?)`
    ).run(userId, seasonId, BASE_ELO, BASE_ELO, nowIso);
    rating = db.prepare('SELECT * FROM ratings WHERE user_id = ? AND season_id = ?').get(userId, seasonId);
  }
  return rating;
}

export function verifyMatch(matchId, actorId, options = {}) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) throw new Error('Match not found.');
  if (match.status !== 'pending') throw new Error('This match is not awaiting review.');

  const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(match.season_id);
  if (!season || season.status !== 'active') {
    throw new Error('Only matches in the active season can be rated.');
  }

  const rows = db
    .prepare(
      `SELECT mp.*, u.username, u.status AS user_status FROM match_players mp
       JOIN users u ON u.id = mp.user_id WHERE mp.match_id = ?`
    )
    .all(matchId);
  if (!rows.length) throw new Error('Match has no players.');
  const teamACount = rows.filter((row) => row.team === 'A').length;
  const teamBCount = rows.filter((row) => row.team === 'B').length;
  if (teamACount !== 3 || teamBCount !== 3) {
    throw new Error('Team Strike results must contain exactly three players per team.');
  }

  const now = new Date().toISOString();
  const teamA = [];
  const teamB = [];

  for (const row of rows) {
    if (row.user_status !== 'active') throw new Error(`${row.username} is suspended. Reject or replace the result.`);
    const rating = ensureRating(row.user_id, match.season_id, now);
    const entry = {
      userId: row.user_id,
      elo: rating.elo,
      matches: rating.wins + rating.losses,
      placementsLeft: rating.placements_left
    };
    (row.team === 'A' ? teamA : teamB).push(entry);
  }

  const deltas = computeTeamDeltas(teamA, teamB, match.winner, match.team_a_score, match.team_b_score);
  const deltaByUser = new Map(deltas.map((d) => [d.userId, d]));

  const mvpRow = rows
    .filter((row) => row.team === match.winner)
    .sort((a, b) => b.kills - a.kills)[0];
  const mvpUserId = mvpRow && mvpRow.kills > 0 ? mvpRow.user_id : null;

  const tx = db.transaction(() => {
    for (const row of rows) {
      const delta = deltaByUser.get(row.user_id);
      const rating = db
        .prepare('SELECT * FROM ratings WHERE user_id = ? AND season_id = ?')
        .get(row.user_id, match.season_id);
      const won = row.team === match.winner;
      const newElo = Math.max(100, rating.elo + delta.delta);
      const newStreak = nextStreak(rating.streak, won);

      db.prepare(
        `UPDATE ratings SET elo = ?, peak_elo = MAX(peak_elo, ?), wins = wins + ?,
          losses = losses + ?, streak = ?, best_streak = MAX(best_streak, ?),
          placements_left = MAX(0, placements_left - 1), updated_at = ?
         WHERE user_id = ? AND season_id = ?`
      ).run(
        newElo,
        newElo,
        won ? 1 : 0,
        won ? 0 : 1,
        newStreak,
        Math.abs(newStreak),
        now,
        row.user_id,
        match.season_id
      );

      db.prepare(
        'UPDATE match_players SET elo_before = ?, elo_after = ?, elo_delta = ?, mvp = ? WHERE match_id = ? AND user_id = ?'
      ).run(rating.elo, newElo, newElo - rating.elo, row.user_id === mvpUserId ? 1 : 0, matchId, row.user_id);

      db.prepare('INSERT INTO elo_history (user_id, season_id, match_id, elo, at) VALUES (?, ?, ?, ?, ?)').run(
        row.user_id,
        match.season_id,
        matchId,
        newElo,
        now
      );

      grantMilestones(row.user_id, match.season_id, now);
    }

    db.prepare(
      "UPDATE matches SET status = 'verified', reviewed_by = ?, reviewed_at = ?, auto_verified = ?, reject_reason = NULL WHERE id = ?"
    ).run(actorId || null, now, options.auto ? 1 : 0, matchId);
  });

  tx();
  audit(
    actorId,
    options.auto ? 'match.auto_verify' : 'match.verify',
    `Match #${matchId} ${options.auto ? 'auto-verified by both teams' : 'verified'} (${match.team_a_score}-${match.team_b_score}).`
  );
  return db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
}

export function rejectMatch(matchId, actorId, reason) {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) throw new Error('Match not found.');
  if (match.status !== 'pending') throw new Error('This match is not awaiting review.');
  db.prepare("UPDATE matches SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, reject_reason = ? WHERE id = ?").run(
    actorId || null,
    new Date().toISOString(),
    reason || 'Result could not be verified.',
    matchId
  );
  audit(actorId, 'match.reject', `Match #${matchId} rejected: ${reason || 'no reason given'}`);
  return db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
}

function grantMilestones(userId, seasonId, now) {
  const existing = db.prepare('SELECT kind FROM achievements WHERE user_id = ?').all(userId).map((row) => row.kind);
  const career = db
    .prepare(
      `SELECT COUNT(*) AS matches,
              SUM(CASE WHEN (mp.team = 'A' AND m.winner = 'A') OR (mp.team = 'B' AND m.winner = 'B') THEN 1 ELSE 0 END) AS wins
       FROM match_players mp JOIN matches m ON m.id = mp.match_id
       WHERE mp.user_id = ? AND m.status = 'verified'`
    )
    .get(userId);
  const rating = db.prepare('SELECT best_streak, peak_elo FROM ratings WHERE user_id = ? AND season_id = ?').get(userId, seasonId);
  const insert = db.prepare(
    'INSERT INTO achievements (user_id, season_id, kind, label, detail, earned_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  if (!existing.includes('century') && (career.wins || 0) >= 100) {
    insert.run(userId, seasonId, 'century', 'Century Club', '100 verified wins on the circuit.', now);
  }
  if (!existing.includes('streak10') && rating && rating.best_streak >= 10) {
    insert.run(userId, seasonId, 'streak10', 'Unbroken', 'A 10-match win streak.', now);
  }
  if (!existing.includes('peak2050') && rating && rating.peak_elo >= 2050) {
    insert.run(userId, seasonId, 'peak2050', 'Legend Territory', 'Reached 2050 ELO in a season.', now);
  }
}
