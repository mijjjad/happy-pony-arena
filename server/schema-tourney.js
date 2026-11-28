/*
 * Tournament-layer schema.
 *
 * The same DDL that scripts/migrate-to-tourney.js applies, but executed by the
 * server on every start. It is intentionally idempotent (IF NOT EXISTS) and
 * additive: it never alters or drops the legacy 3v3 tables.
 *
 * Why this lives here: a fresh deployment used to boot with only the legacy
 * schema, and every /api/tourney/* route answered 500 (no such table:
 * tourney_ratings) until someone remembered to run the migration script by
 * hand. The running server now owns its own schema.
 *
 * Keep this file and the DDL in scripts/migrate-to-tourney.js in sync. The
 * migration script is still the tool for an existing database that predates
 * a column, and it prints a diff of what it created.
 */

export const TOURNEY_DDL = `
CREATE TABLE IF NOT EXISTS user_game_accounts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_uid TEXT NOT NULL,
  player_name TEXT,
  linked_at TEXT NOT NULL,
  link_method TEXT NOT NULL DEFAULT 'local-agent',
  PRIMARY KEY (user_id, game_uid)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_game_uid_owner ON user_game_accounts(game_uid);

-- Reserved for client authentication. Currently unused.
CREATE TABLE IF NOT EXISTS client_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  label TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_client_tokens_user ON client_tokens(user_id, revoked_at);

-- Official Tournament per-match rows. Own rows only; never another player's UID or name.
CREATE TABLE IF NOT EXISTS tourney_matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_uid TEXT NOT NULL,
  played_ts INTEGER NOT NULL,
  played_at TEXT NOT NULL,
  won INTEGER NOT NULL,
  kills INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  mode_id INTEGER,
  raw_p INTEGER,
  rows_count INTEGER,
  detect_method TEXT NOT NULL,
  trophy_before INTEGER,
  trophy_after INTEGER,
  source_key TEXT,
  raw_hash TEXT,
  is_placement INTEGER NOT NULL DEFAULT 0,
  elo_before INTEGER,
  elo_after INTEGER,
  elo_delta INTEGER,
  coins_awarded INTEGER NOT NULL DEFAULT 0,
  flag TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, game_uid, played_ts)
);
CREATE INDEX IF NOT EXISTS idx_tourney_matches_user_time ON tourney_matches(user_id, played_ts DESC);
CREATE INDEX IF NOT EXISTS idx_tourney_matches_flag ON tourney_matches(flag);
-- 赛季窗口按 played_at 过滤，每一次赛季页/页头都要扫它。
CREATE INDEX IF NOT EXISTS idx_tourney_matches_played ON tourney_matches(played_at);

-- One rating row per player. Separate from the legacy team ratings table on purpose.
CREATE TABLE IF NOT EXISTS tourney_ratings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  elo INTEGER NOT NULL DEFAULT 0,
  peak_elo INTEGER NOT NULL DEFAULT 0,
  placement_done INTEGER NOT NULL DEFAULT 0,
  placement_count INTEGER NOT NULL DEFAULT 0,
  placement_json TEXT,
  matches INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  total_kills INTEGER NOT NULL DEFAULT 0,
  total_score INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  coins INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS tourney_elo_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id INTEGER REFERENCES tourney_matches(id) ON DELETE SET NULL,
  elo INTEGER NOT NULL,
  delta INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tourney_elo_user ON tourney_elo_history(user_id, at);

-- Pony coin ledger: participation currency, never converts to or from ELO.
CREATE TABLE IF NOT EXISTS coin_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_type TEXT,
  ref_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_coin_ledger_user ON coin_ledger(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_coin_ledger_dedupe ON coin_ledger(user_id, reason, ref_type, ref_id)
  WHERE ref_type IS NOT NULL AND ref_id IS NOT NULL;

-- Accumulated low-output signals. A single zero-kill row is a signal, not a verdict.
CREATE TABLE IF NOT EXISTS behavior_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id INTEGER REFERENCES tourney_matches(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 1,
  detail TEXT,
  reviewed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_behavior_flags_user ON behavior_flags(user_id, reviewed);

-- Pony Shop: cosmetic only. Nothing here may affect a rating, a match or a tier.
-- kind is the slot (avatar-frame / title / background / glow); key is the item.
-- (Never use backticks in this template literal: they would close it.)
CREATE TABLE IF NOT EXISTS cosmetic_items (
  key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  blurb TEXT,
  price INTEGER NOT NULL,
  rarity TEXT NOT NULL DEFAULT 'common',
  preview TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cosmetic_owned (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL REFERENCES cosmetic_items(key) ON DELETE CASCADE,
  price_paid INTEGER NOT NULL,
  acquired_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_key)
);

-- 一次库里每一笔商店消费只有一条流水。主键之外的这条唯一索引让"同一件物品
-- 扣两次"在数据库层就不可能发生，不依赖应用层先查后插的时间窗。
CREATE UNIQUE INDEX IF NOT EXISTS idx_coin_shop_once
  ON coin_ledger(user_id, ref_type, ref_id)
  WHERE reason = 'shop-purchase';

CREATE TABLE IF NOT EXISTS cosmetic_worn (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  avatar_frame TEXT,
  title TEXT,
  background TEXT,
  glow TEXT,
  updated_at TEXT NOT NULL
);

/*
 * Career snapshots: one row per player per period.
 *
 * WHY THIS EXISTS
 * tourney_ratings is one row per player with no season_id, so the live ELO is a
 * lifetime total and there is no way to answer "did I improve since last month".
 * Adding season_id would re-baseline every player's ELO (a scoring change the
 * owner has not approved). Instead we keep an append-only ledger of the rating
 * as it stood at the end of each period. Nothing here feeds back into scoring;
 * it is a read-only record. When a real season_id is added later, these rows are
 * the migration bridge.
 *
 * period is 'YYYY-MM' (UTC). The row is written when the player's rating changes
 * and again by scripts/snapshot-career.mjs so an inactive month is not lost.
 */
CREATE TABLE IF NOT EXISTS career_snapshots (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  elo INTEGER NOT NULL,
  peak_elo INTEGER NOT NULL,
  rank INTEGER,
  matches INTEGER NOT NULL DEFAULT 0,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  total_kills INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  placement_done INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, period)
);
CREATE INDEX IF NOT EXISTS idx_career_snapshots_period ON career_snapshots(period, elo DESC);

-- 赛季最终成绩：结算那一刻的截面，写一次，之后只读。
-- 为什么不给 tourney_ratings 加 season_id：那等于换季重置全服 ELO，是评分变更
-- （见 docs/ROADMAP.md 阶段 9 的 A/B）。这张表让赛季有历史，而分数保持连续。
CREATE TABLE IF NOT EXISTS season_standings (
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL,
  elo INTEGER NOT NULL,
  peak_elo INTEGER NOT NULL,
  season_matches INTEGER NOT NULL DEFAULT 0,
  season_wins INTEGER NOT NULL DEFAULT 0,
  season_gain INTEGER NOT NULL DEFAULT 0,
  frozen_at TEXT NOT NULL,
  PRIMARY KEY (season_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_season_standings_rank ON season_standings(season_id, rank);

-- Per-player watermark and last trophy snapshot, so history is never scored twice.
CREATE TABLE IF NOT EXISTS tourney_sync_state (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_uid TEXT NOT NULL,
  last_seen_ts INTEGER,
  trophy_json TEXT,
  last_capture_ts INTEGER,
  last_result TEXT,
  sync_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, game_uid)
);
`;

/** Apply the tournament schema. Idempotent. */
export function ensureTourneySchema(db) {
  db.exec(TOURNEY_DDL);
}
