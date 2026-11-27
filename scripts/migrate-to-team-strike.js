import Database from 'better-sqlite3';
import path from 'node:path';

const source = path.resolve(process.argv[2] || 'server/data/pg3d.db');
const db = new Database(source);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function hasColumn(table, column) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some((row) => row.name === column);
}

function ensureColumn(table, column, definition) {
  if (!hasColumn(table, column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    console.log(`added ${table}.${column}`);
  }
}

ensureColumn('seasons', 'ruleset', "TEXT NOT NULL DEFAULT 'team-strike-3v3'");
ensureColumn('seasons', 'is_public', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('matches', 'is_public', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('matches', 'proof_path', 'TEXT');
ensureColumn('matches', 'confirm_a_by', 'INTEGER');
ensureColumn('matches', 'confirm_a_at', 'TEXT');
ensureColumn('matches', 'confirm_b_by', 'INTEGER');
ensureColumn('matches', 'confirm_b_at', 'TEXT');
ensureColumn('matches', 'disputed_at', 'TEXT');
ensureColumn('matches', 'dispute_reason', 'TEXT');
ensureColumn('matches', 'auto_verified', 'INTEGER NOT NULL DEFAULT 0');

db.exec(`
CREATE INDEX IF NOT EXISTS idx_matches_public_status ON matches(is_public, status, season_id);
CREATE INDEX IF NOT EXISTS idx_seasons_public ON seasons(is_public, status);
`);

const now = new Date().toISOString();
const start = '2026-11-27T00:00:00.000Z';
const end = '2026-12-31T23:59:59.000Z';

const migrate = db.transaction(() => {
  // Admins are real accounts, not demo fixtures.
  db.prepare("UPDATE users SET is_demo = 0 WHERE role = 'admin'").run();

  const visibleLegacyMatches = db
    .prepare("SELECT COUNT(*) AS n FROM matches WHERE mode LIKE '%5v5%' AND is_public = 1")
    .get().n;
  if (!visibleLegacyMatches) {
    const existing = db
      .prepare(
        "SELECT * FROM seasons WHERE ruleset = 'team-strike-3v3' AND is_public = 1 AND status = 'active' ORDER BY number DESC LIMIT 1"
      )
      .get();
    if (existing) {
      console.log(`active Team Strike season already exists: ${existing.name} (id ${existing.id})`);
      return existing;
    }
  }

  // On the first migration every season currently in the database is the old
  // 5v5 demo league. It stays as an internal archive, hidden from public APIs.
  db.prepare("UPDATE seasons SET is_public = 0, ruleset = 'legacy-5v5-demo', status = 'ended'").run();
  db.prepare('UPDATE matches SET is_public = 0').run();

  const last = db.prepare('SELECT * FROM seasons ORDER BY number DESC LIMIT 1').get();
  const number = (last?.number || 0) + 1;
  const name = `Season ${String(number).padStart(2, '0')}`;

  const season = db
    .prepare(
      `INSERT INTO seasons (number, name, start_at, end_at, status, description, ruleset, is_public)
       VALUES (?, ?, ?, ?, 'active', ?, 'team-strike-3v3', 1)`
    )
    .run(
      number,
      name,
      start,
      end,
      'First live Team Strike 3v3 ladder. First to four rounds, one life per round.'
    );

  const seasonId = season.lastInsertRowid;
  const users = db.prepare("SELECT id FROM users WHERE status = 'active'").all();
  const insertRating = db.prepare(
    `INSERT INTO ratings (user_id, season_id, elo, peak_elo, wins, losses, streak, best_streak, placements_left, updated_at)
     VALUES (?, ?, 1200, 1200, 0, 0, 0, 0, 10, ?)`
  );
  const insertHistory = db.prepare(
    'INSERT INTO elo_history (user_id, season_id, match_id, elo, at) VALUES (?, ?, NULL, ?, ?)'
  );
  for (const user of users) {
    insertRating.run(user.id, seasonId, now);
    insertHistory.run(user.id, seasonId, 1200, start);
  }

  console.log(`created ${name} (id ${seasonId}) with ${users.length} ratings`);
  return seasonId;
});

migrate();

const summary = {
  database: source,
  users: db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'active' AND is_demo = 0").get().n,
  demoUsers: db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'active' AND is_demo = 1").get().n,
  publicSeasons: db.prepare('SELECT COUNT(*) AS n FROM seasons WHERE is_public = 1').get().n,
  legacySeasons: db.prepare("SELECT COUNT(*) AS n FROM seasons WHERE ruleset = 'legacy-5v5-demo'").get().n,
  publicMatches: db.prepare('SELECT COUNT(*) AS n FROM matches WHERE is_public = 1').get().n,
  hiddenMatches: db.prepare('SELECT COUNT(*) AS n FROM matches WHERE is_public = 0').get().n,
  activeSeason: db.prepare("SELECT id, number, name, start_at, end_at FROM seasons WHERE status = 'active' ORDER BY number DESC LIMIT 1").get()
};
console.log(JSON.stringify(summary, null, 2));
db.close();
