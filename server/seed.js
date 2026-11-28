import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';

/**
 * 初始管理员密码。
 *
 * 以前这里写死 'admin1234'，而全新部署会带着它上线 —— 等于把后台的门开着装好再交给别人。
 * 现在的规则：
 *   - 有 HPA_ADMIN_PASSWORD 就用它（便于自动化部署）；
 *   - 没有就生成一个随机密码，只在启动日志里打印一次。
 * 密码永远不进仓库，也永远不出现在前端。
 */
/** 最近一次建库时用的初始密码（只在本次进程里有值），供启动日志和 CLI 打印一次。 */
let lastSeed = null;

export function lastSeedInfo() {
  return lastSeed;
}

function initialAdminPassword() {
  const supplied = process.env.HPA_ADMIN_PASSWORD;
  if (supplied && supplied.length >= 12) return { password: supplied, generated: false };
  if (supplied) {
    console.warn('[seed] HPA_ADMIN_PASSWORD 少于 12 个字符，已忽略并改用随机密码。');
  }
  return { password: randomBytes(12).toString('base64url'), generated: true };
}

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
  const { password, generated } = initialAdminPassword();
  const passwordHash = bcrypt.hashSync(password, 10);
  lastSeed = { username: 'Pony', password, generated };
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
  if (!created) {
    console.log('Database already contains data. Use --reset to rebuild.');
    process.exit(0);
  }
  const info = lastSeedInfo();
  console.log('Founding season seeded. Admin account: ' + info.username);
  if (info.generated) {
    console.log('');
    console.log('  Generated admin password: ' + info.password);
    console.log('  It is shown once, never stored in the repo. Change it after the first sign-in.');
    console.log('');
  }
}
