import { db } from './db.js';
import { audit } from './lib.js';
import { BASE_ELO, softReset } from './elo.js';

export function closeSeason(seasonId, actorId) {
  const season = db.prepare('SELECT * FROM seasons WHERE id = ?').get(seasonId);
  if (!season) throw new Error('Season not found.');
  if (season.status === 'ended') return season;

  const standings = db
    .prepare(
      `SELECT r.user_id, r.elo, r.wins, r.losses, u.username
       FROM ratings r JOIN users u ON u.id = r.user_id
       WHERE r.season_id = ? AND u.status = 'active' AND u.is_demo = 0
       ORDER BY r.elo DESC, r.wins DESC, r.losses ASC`
    )
    .all(seasonId);

  const now = new Date().toISOString();
  const awards = db.prepare(
    'INSERT INTO achievements (user_id, season_id, kind, label, detail, earned_at) VALUES (?, ?, ?, ?, ?, ?)'
  );

  standings.slice(0, 10).forEach((row, index) => {
    const rank = index + 1;
    if (rank === 1) {
      awards.run(
        row.user_id,
        seasonId,
        'champion',
        `${season.name} Champion`,
        `Finished #1 with ${row.elo} ELO and a ${row.wins}-${row.losses} record.`,
        now
      );
    } else {
      awards.run(
        row.user_id,
        seasonId,
        'top10',
        `${season.name} Top 10`,
        `Finished #${rank} with ${row.elo} ELO.`,
        now
      );
    }
  });

  db.prepare("UPDATE seasons SET status = 'ended', champion_user_id = ?, closed_at = ? WHERE id = ?").run(
    standings[0]?.user_id ?? null,
    now,
    seasonId
  );

  audit(actorId, 'season.close', `${season.name} closed. Champion: ${standings[0]?.username || 'none'}`);
  return db.prepare('SELECT * FROM seasons WHERE id = ?').get(seasonId);
}

export function startNextSeason(actorId, startAt, endAt) {
  const last = db.prepare('SELECT * FROM seasons ORDER BY number DESC LIMIT 1').get();
  const active = db.prepare("SELECT * FROM seasons WHERE status = 'active'").get();
  if (active) throw new Error('Close the active season before starting a new one.');

  const number = (last?.number || 0) + 1;
  const name = `Season ${String(number).padStart(2, '0')}`;
  const start = startAt || (last ? addDays(last.end_at, 1) : new Date().toISOString());
  const end = endAt || addMonthsMinusDay(start);

  const previous = last
    ? db.prepare('SELECT user_id, elo FROM ratings WHERE season_id = ?').all(last.id)
    : [];

  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    const season = db
      .prepare(
        'INSERT INTO seasons (number, name, start_at, end_at, status, description, ruleset, is_public) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
      )
      .run(
        number,
        name,
        start,
        end,
        'active',
        'Monthly Team Strike 3v3 ladder. First to four rounds, one life per round.',
        'team-strike-3v3'
      );

    const insertRating = db.prepare(
      `INSERT INTO ratings (user_id, season_id, elo, peak_elo, wins, losses, streak, best_streak, placements_left, updated_at)
       VALUES (?, ?, ?, ?, 0, 0, 0, 0, ?, ?)`
    );

    if (previous.length) {
      for (const row of previous) {
        const elo = softReset(row.elo);
        insertRating.run(row.user_id, season.lastInsertRowid, elo, elo, 5, now);
        db.prepare(
          'INSERT INTO elo_history (user_id, season_id, match_id, elo, at) VALUES (?, ?, NULL, ?, ?)'
        ).run(row.user_id, season.lastInsertRowid, elo, start);
      }
    } else {
      const users = db.prepare("SELECT id FROM users WHERE status = 'active'").all();
      for (const user of users) {
        insertRating.run(user.id, season.lastInsertRowid, BASE_ELO, BASE_ELO, 10, now);
      }
    }

    return season.lastInsertRowid;
  });

  const seasonId = tx();
  audit(actorId, 'season.start', `${name} started (${start} → ${end}).`);
  return db.prepare('SELECT * FROM seasons WHERE id = ?').get(seasonId);
}

function addDays(iso, days) {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

function addMonthsMinusDay(iso) {
  const date = new Date(iso);
  date.setUTCMonth(date.getUTCMonth() + 1);
  date.setUTCDate(date.getUTCDate() - 1);
  date.setUTCHours(23, 59, 59, 0);
  return date.toISOString();
}
