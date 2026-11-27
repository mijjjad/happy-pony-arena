import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';

function resetDatabase() {
  const tables = [
    'match_players',
    'elo_history',
    'achievements',
    'matches',
    'ratings',
    'audit_log',
    'seasons',
    'users'
  ];
  for (const table of tables) db.prepare(`DELETE FROM ${table}`).run();
  db.prepare(
    "DELETE FROM sqlite_sequence WHERE name IN ('users','seasons','matches','achievements','elo_history','audit_log')"
  ).run();
}

export function seedDatabase({ reset = false } = {}) {
  if (reset) resetDatabase();
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return false;

  const now = new Date().toISOString();
  const passwordHash = bcrypt.hashSync('admin1234', 10);
  const admin = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, role, status, country, bio, is_demo, created_at)
       VALUES ('Pony', 'pony@happyponyarena.com', ?, 'admin', 'active', 'CN',
         'Founder. Runs the herd and the review queue.', 0, ?)`
    )
    .run(passwordHash, now);

  const seasonStart = '2026-11-27T00:00:00.000Z';
  const seasonEnd = '2026-12-31T23:59:59.000Z';
  const season = db
    .prepare(
      `INSERT INTO seasons (number, name, start_at, end_at, status, description, ruleset, is_public)
       VALUES (1, 'Season 01', ?, ?, 'active',
         'The founding Team Strike 3v3 season. Screenshot proof, both teams confirm, one rating.',
         'team-strike-3v3', 1)`
    )
    .run(seasonStart, seasonEnd);

  db.prepare(
    `INSERT INTO ratings (user_id, season_id, elo, peak_elo, wins, losses, streak, best_streak, placements_left, updated_at)
     VALUES (?, ?, 1200, 1200, 0, 0, 0, 0, 10, ?)`
  ).run(admin.lastInsertRowid, season.lastInsertRowid, now);

  db.prepare(
    'INSERT INTO elo_history (user_id, season_id, match_id, elo, at) VALUES (?, ?, NULL, 1200, ?)'
  ).run(admin.lastInsertRowid, season.lastInsertRowid, now);

  db.prepare("INSERT INTO audit_log (actor_id, action, detail, created_at) VALUES (?, 'seed.founding', ?, ?)").run(
    admin.lastInsertRowid,
    'Clean founding season created: one admin, no demo players, no 5v5 data.',
    now
  );

  return true;
}

export function ensureSeeded() {
  return seedDatabase({ reset: false });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const reset = process.argv.includes('--reset');
  const created = seedDatabase({ reset });
  console.log(created ? 'Founding season seeded.' : 'Database already contains data. Use --reset to rebuild.');
}
