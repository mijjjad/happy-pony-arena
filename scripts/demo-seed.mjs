/**
 * Demo data for local UI work.
 *
 *   node scripts/demo-seed.mjs                 # writes server/data/demo.db
 *   node scripts/demo-seed.mjs --reset         # wipes it first
 *   DB_PATH=/tmp/x.db node scripts/demo-seed.mjs
 *
 * Then:  DB_PATH=<same file> PORT=27311 node server/index.js
 *
 * Why this exists: every UI change needs a board with shape on it — a top
 * player, a mid player, a struggling player, some history, some held rows.
 * Doing that by hand through curl is slow and gets the timeline wrong (the
 * first sync only sets a baseline, so it does not settle anything).
 *
 * This script talks to the real server modules, not to raw SQL, so it
 * exercises the same code path a real player does. It refuses to run
 * against the production database name.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

const args = process.argv.slice(2);
const flagValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const dbPath = path.resolve(
  process.env.DB_PATH || flagValue('--db', path.join(root, 'server', 'data', 'demo.db'))
);

if (path.basename(dbPath) === 'pg3d.db') {
  console.error('Refusing to seed the production database (pg3d.db). Point DB_PATH somewhere else.');
  process.exit(1);
}
if (args.includes('--reset')) {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(dbPath + suffix); } catch {}
  }
  console.log('removed', dbPath);
}

process.env.DB_PATH = dbPath;
const { db } = await import('../server/db.js');
const T = await import('../server/tourney.js');
const { PLACEMENT_COUNT } = await import('../server/scoring.js');

const nowSec = () => Math.floor(Date.now() / 1000);

function makeUser(name, extra = {}) {
  const exists = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(name);
  if (exists) return db.prepare('SELECT * FROM users WHERE id = ?').get(exists.id);
  const info = db
    .prepare(
      `INSERT INTO users (username, email, password_hash, role, status, country, bio, is_demo, created_at)
       VALUES (?, ?, ?, 'player', 'active', ?, ?, 0, ?)`
    )
    .run(name, `${name.toLowerCase()}@demo.local`, 'x', extra.country ?? null, extra.bio ?? null, new Date().toISOString());
  return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
}

/** One ingest call. Rows are generated relative to `baseTs` and sorted by ts. */
function report(user, uid, rows, { baseTs, po = 0 } = {}) {
  const matches = rows.map((r, i) => ({
    ts: baseTs + i * 600,
    modeId: r.modeId ?? (r.tournament === false ? 0 : 2),
    c: r.c ?? (r.tournament === false ? 0 : 20),
    result: r.won ? 1 : 2,
    rawP: 0,
    kills: r.kills,
    score: r.score,
    team: 0,
    rows: 6
  }));
  return T.ingest(user.id, {
    uid,
    playerName: user.username,
    capturedAt: baseTs + rows.length * 600 + 30,
    historyKey: `slot_match_history_key_hDEMO${uid}`,
    matches,
    tournaments: po
      ? [{ key: 'Leaderboard2023.GmhTournamentGlobalForGmhTournamentLocal', type: 'GmhTournamentGlobalForGmhTournamentLocal', season: 34, po, pt: baseTs }]
      : []
  });
}

const PLAYERS = [
  {
    name: 'PonyRider',
    uid: '91000011',
    country: 'CN',
    bio: 'Founder. Plays too many shotguns.',
    lines: [
      [52, 3300, true], [47, 2980, true], [61, 3900, true], [38, 2400, false], [55, 3500, true],
      [44, 2800, true], [58, 3700, true], [31, 1950, false], [49, 3100, true], [63, 4050, true],
      [27, 1700, false], [51, 3250, true]
    ]
  },
  {
    name: 'NightShift',
    uid: '92000011',
    country: 'JP',
    bio: 'Sniper only. Regrets nothing.',
    lines: [
      [30, 1800, true], [26, 1550, true], [22, 1320, false], [19, 1140, false], [28, 1680, true],
      [33, 2000, true], [24, 1450, true], [16, 950, false], [29, 1750, true], [21, 1250, false]
    ]
  },
  {
    name: 'VoxelUnit',
    uid: '93000011',
    country: 'BR',
    bio: 'Learning. Please be nice.',
    lines: [
      [14, 840, false], [9, 540, false], [6, 360, false], [12, 720, true], [8, 480, false],
      [11, 660, false], [17, 1020, true], [7, 420, false]
    ]
  }
];

let settledTotal = 0;
for (const p of PLAYERS) {
  const user = makeUser(p.name, { country: p.country, bio: p.bio });
  const baseTs = nowSec() - 90000;

  // 1) Baseline with an empty history. This is what a real first run does.
  report(user, p.uid, [], { baseTs: baseTs - 1 });

  // 2) Now the player "plays" the matches. Each one is a fresh sync.
  p.lines.forEach(([kills, score, won], i) => {
    const r = report(user, p.uid, [{ kills, score, won }], { baseTs: baseTs + i * 3600 });
    settledTotal += r.settled.length;
  });

  // 3) One ordinary (non-Tournament) match, to prove it is filed but not scored.
  report(user, p.uid, [{ kills: 40, score: 2600, won: true, tournament: false }], {
    baseTs: baseTs + p.lines.length * 3600
  });

  const profile = T.getTourneyProfile(user.id);
  console.log(
    `  ${p.name.padEnd(11)} ${String(profile.elo).padStart(4)} ${String(profile.tier?.name ?? '-').padEnd(9)} ` +
      `${profile.wins}W/${profile.losses}L  ${profile.coins} coins  placement=${profile.placementDone}`
  );
}

// One player stuck mid-placement, so the "in placement" UI has a subject.
const rookie = makeUser('HalfWay', { country: 'US', bio: 'Three games in.' });
let rookieClock = nowSec() - 4000;
report(rookie, '94000011', [], { baseTs: rookieClock });
for (const [kills, score, won] of [[25, 1500, true], [18, 1100, false], [31, 1860, true]]) {
  rookieClock += 900;
  report(rookie, '94000011', [{ kills, score, won }], { baseTs: rookieClock });
}
console.log(`  HalfWay     placement ${T.getTourneyProfile(rookie.id).placementCount}/${PLACEMENT_COUNT}`);

// A held row, so the "I did not count your match" path is visible too.
const held = makeUser('Ghosted', { country: 'DE' });
report(held, '95000011', [], { baseTs: nowSec() - 2000 });
db.prepare('UPDATE tourney_sync_state SET last_seen_ts = ? WHERE game_uid = ?').run(nowSec() - 2000, '95000011');
T.DETECT.modeAllowlist = [];
report(held, '95000011', [{ kills: 12, score: 700, won: false, modeId: 1, c: 0 }], { baseTs: nowSec() - 1000 });
T.DETECT.modeAllowlist = [2];
console.log('  Ghosted     one row held as pending-trophy');

console.log(`\nseeded ${dbPath}`);
console.log(`settled ${settledTotal} tournament matches`);
console.log('demo accounts have an unusable password hash, so they cannot sign in');
