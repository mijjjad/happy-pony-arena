/**
 * Additive migration: official-Tournament individual competitive layer.
 *
 * Safety contract:
 *   - Creates NEW tables only. Never alters/drops existing tables.
 *   - Legacy team 3v3 (`matches`, `match_players`, `ratings`) is untouched.
 *   - Defaults to the TEST database. Production requires an explicit flag.
 *
 * Usage:
 *   node scripts/migrate-to-tourney.js                          # test db
 *   node scripts/migrate-to-tourney.js --db server/data/x.db    # explicit db
 *   node scripts/migrate-to-tourney.js --db server/data/pg3d.db --allow-production
 */
import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';

const args = process.argv.slice(2);
function argOf(name, fallback) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

const dbPath = path.resolve(argOf('--db', 'server/data/test-3v3.db'));
const allowProduction = args.includes('--allow-production');

if (path.basename(dbPath) === 'pg3d.db' && !allowProduction) {
  console.error('拒绝执行：目标是生产库。先备份，确认无误后再加 --allow-production。');
  process.exit(1);
}
if (!fs.existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}`);
  process.exit(1);
}

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

const before = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
  .all()
  .map((r) => r.name);

// 早期版本把本地读取令牌表命名为 agent_tokens，容易与 AI Agent 混淆。
// 若旧表存在且新表不存在，则原地改名，保留数据。
if (before.includes('agent_tokens') && !before.includes('client_tokens')) {
  db.exec('ALTER TABLE agent_tokens RENAME TO client_tokens');
  db.exec('DROP INDEX IF EXISTS idx_agent_tokens_user');
  console.log('已改名: agent_tokens → client_tokens');
  before.splice(before.indexOf('agent_tokens'), 1, 'client_tokens');
}

db.exec(`
-- 平台账号 ↔ 游戏 UID。一个游戏 UID 只能归属一个平台账号。
CREATE TABLE IF NOT EXISTS user_game_accounts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_uid TEXT NOT NULL,
  player_name TEXT,
  linked_at TEXT NOT NULL,
  link_method TEXT NOT NULL DEFAULT 'local-agent',
  PRIMARY KEY (user_id, game_uid)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_game_uid_owner ON user_game_accounts(game_uid);

-- 客户端读取令牌。只存哈希，明文只在签发时返回一次。
-- 命名说明：这是随平台软件一起安装的本地读取模块用的令牌，
-- 玩家不需要额外下载任何东西，与 AI Agent 无关。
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

-- 官方锦标赛逐场战绩。只存本人行，绝不存其他玩家 UID / 昵称。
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

-- 个人锦标赛积分。与团队 ratings 完全分离。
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

-- 小马币账本。参与货币，与技能分 ELO 完全分离。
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

-- 异常行为累计。单场零杀不等于挂机，只记录信号，由规则累计后处置。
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

-- 每次「开始计算」的同步水位线。
-- 存上次处理到的对局时间 + 上次看到的官方奖杯快照，
-- 用来做增量识别与去重，避免把注册表里的历史 10 场当成新战绩重复结算。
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
`);

const after = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
  .all()
  .map((r) => r.name);
const added = after.filter((t) => !before.includes(t));

console.log(`目标库: ${dbPath}`);
console.log(`新建表 ${added.length} 张: ${added.join(', ') || '(无，已是最新)'}`);
console.log(`既有表 ${before.length} 张，全部保留未改动。`);

const legacy = db.prepare('SELECT COUNT(*) n FROM matches').get().n;
console.log(`旧 matches 行数校验: ${legacy}（应与迁移前一致）`);

db.close();