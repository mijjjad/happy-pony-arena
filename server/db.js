import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureTourneySchema } from './schema-tourney.js';
import { ensureForumSchema } from './schema-forum.js';
import { ensureAccountSchema } from './schema-account.js';
import { ensureShopSchema } from './schema-shop.js';
import { ensureConsumableColumns } from './consumables.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const databasePath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(dataDir, 'pg3d.db');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

export const db = new Database(databasePath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'player',
  status TEXT NOT NULL DEFAULT 'active',
  country TEXT,
  bio TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number INTEGER NOT NULL,
  name TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'upcoming',
  description TEXT,
  ruleset TEXT NOT NULL DEFAULT 'team-strike-3v3',
  is_public INTEGER NOT NULL DEFAULT 1,
  champion_user_id INTEGER REFERENCES users(id),
  closed_at TEXT
);

CREATE TABLE IF NOT EXISTS ratings (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  elo INTEGER NOT NULL,
  peak_elo INTEGER NOT NULL,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  placements_left INTEGER NOT NULL DEFAULT 10,
  updated_at TEXT,
  PRIMARY KEY (user_id, season_id)
);

CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'Team Strike · 3v3',
  team_a_name TEXT,
  team_b_name TEXT,
  team_a_score INTEGER NOT NULL,
  team_b_score INTEGER NOT NULL,
  winner TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  source TEXT NOT NULL DEFAULT 'manual',
  is_public INTEGER NOT NULL DEFAULT 1,
  played_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  submitted_by INTEGER REFERENCES users(id),
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  notes TEXT,
  proof_url TEXT,
  proof_path TEXT,
  confirm_a_by INTEGER REFERENCES users(id),
  confirm_a_at TEXT,
  confirm_b_by INTEGER REFERENCES users(id),
  confirm_b_at TEXT,
  disputed_at TEXT,
  dispute_reason TEXT,
  auto_verified INTEGER NOT NULL DEFAULT 0,
  reject_reason TEXT
);

CREATE TABLE IF NOT EXISTS match_players (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team TEXT NOT NULL,
  kills INTEGER NOT NULL DEFAULT 0,
  deaths INTEGER NOT NULL DEFAULT 0,
  assists INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  mvp INTEGER NOT NULL DEFAULT 0,
  elo_before INTEGER,
  elo_after INTEGER,
  elo_delta INTEGER,
  PRIMARY KEY (match_id, user_id)
);

CREATE TABLE IF NOT EXISTS achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id INTEGER REFERENCES seasons(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  detail TEXT,
  earned_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS elo_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  season_id INTEGER NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
  match_id INTEGER REFERENCES matches(id) ON DELETE SET NULL,
  elo INTEGER NOT NULL,
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ratings_season_elo ON ratings(season_id, elo DESC);
CREATE INDEX IF NOT EXISTS idx_matches_season ON matches(season_id, status);
CREATE INDEX IF NOT EXISTS idx_matches_status ON matches(status);
CREATE INDEX IF NOT EXISTS idx_match_players_user ON match_players(user_id);
CREATE INDEX IF NOT EXISTS idx_elo_history_user ON elo_history(user_id, season_id, at);
CREATE INDEX IF NOT EXISTS idx_achievements_user ON achievements(user_id);
`);

// The tournament layer used to be created only by scripts/migrate-to-tourney.js.
// A fresh deployment therefore booted with no tourney_* tables and every
// /api/tourney/* route answered 500 until someone ran the script by hand.
// Schema is owned by the process that uses it. Idempotent, additive only.
ensureTourneySchema(db);
ensureForumSchema(db);
ensureAccountSchema(db);
ensureShopSchema(db);
ensureConsumableColumns(db);
