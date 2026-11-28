/*
 * Career snapshots — the "second ruler" made readable over time.
 *
 * BACKGROUND
 * The live rating lives in tourney_ratings: one row per player, no season_id.
 * That means every number on the ladder is a lifetime total, and the question
 * "am I better than I was two months ago" has no answer anywhere in the schema.
 * The owner's whole positioning rests on being able to answer exactly that
 * question. See docs/VISION.md §10 and docs/ROADMAP.md item 1.
 *
 * WHAT THIS DOES
 * Writes one row per player per UTC calendar month into career_snapshots,
 * holding the rating exactly as it stood. It is a *read-only ledger*:
 *   - it never writes to tourney_ratings / tourney_matches / coin_ledger
 *   - it changes no scoring rule, no ELO baseline, no placement weight
 *   - re-running it for the same period overwrites that period's row, so an
 *     early snapshot taken on the 3rd is replaced by the final one on the 31st
 *
 * The upsert is deliberate rather than append: a month is only finished once,
 * and the last write wins. A row per (user, period) keeps the ledger small and
 * makes "compare month A to month B" a single indexed join.
 */

import { db } from './db.js';

const nowIso = () => new Date().toISOString();

/** UTC period key for a date: 'YYYY-MM'. */
export function periodKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/** First and last instant of a 'YYYY-MM' period, as ISO strings. */
export function periodRange(period) {
  const [y, m] = String(period).split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) throw new Error(`Bad period: ${period}`);
  const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
  return { start: start.toISOString(), end: end.toISOString() };
}

/**
 * Rank of every placed player, computed in one pass.
 * Mirrors tourneyRankOf() ordering (elo DESC) but avoids one query per player.
 */
function rankMap() {
  const rows = db
    .prepare(
      `SELECT r.user_id, r.elo
       FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE u.status = 'active' AND u.is_demo = 0 AND r.placement_done = 1
       ORDER BY r.elo DESC, r.matches DESC, r.user_id ASC`
    )
    .all();
  const map = new Map();
  rows.forEach((row, index) => map.set(row.user_id, index + 1));
  return map;
}

/**
 * Write (or refresh) snapshots for one period.
 *
 * @param {string} [period]  'YYYY-MM'; defaults to the current UTC month.
 * @param {object} [options]
 * @param {boolean} [options.onlyPlaced=true]  skip players who never finished placements
 * @returns {{period: string, written: number, skipped: number}}
 */
export function writeSnapshots(period = periodKey(), { onlyPlaced = true } = {}) {
  // Only the current period may be captured. A past month cannot be rebuilt
  // honestly: tourney_ratings holds one row per player with no history, and
  // tourney_elo_history only proves a rating *changed*, not what the monthly
  // ranking was. Rather than invent a number, this function refuses. If the
  // server was down for a whole month, that month simply stays empty and the
  // UI renders a gap — a visible gap is better than a fabricated line.
  if (period !== periodKey()) {
    throw new Error(
      `Only the current period (${periodKey()}) can be captured; ${period} would have to be invented.`
    );
  }

  const players = db
    .prepare(
      `SELECT r.* FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE u.status = 'active' AND u.is_demo = 0`
    )
    .all();

  const ranks = rankMap();
  const upsert = db.prepare(
    `INSERT INTO career_snapshots
       (user_id, period, captured_at, elo, peak_elo, rank, matches, wins, losses,
        total_kills, best_streak, placement_done)
     VALUES (@user_id, @period, @captured_at, @elo, @peak_elo, @rank, @matches, @wins,
             @losses, @total_kills, @best_streak, @placement_done)
     ON CONFLICT(user_id, period) DO UPDATE SET
       captured_at = excluded.captured_at,
       elo = excluded.elo,
       peak_elo = excluded.peak_elo,
       rank = excluded.rank,
       matches = excluded.matches,
       wins = excluded.wins,
       losses = excluded.losses,
       total_kills = excluded.total_kills,
       best_streak = excluded.best_streak,
       placement_done = excluded.placement_done`
  );

  let written = 0;
  let skipped = 0;
  const at = nowIso();

  const run = db.transaction(() => {
    for (const r of players) {
      if (onlyPlaced && !r.placement_done) {
        skipped += 1;
        continue;
      }
      upsert.run({
        user_id: r.user_id,
        period,
        captured_at: at,
        elo: r.elo,
        peak_elo: r.peak_elo,
        rank: ranks.get(r.user_id) ?? null,
        matches: r.matches,
        wins: r.wins,
        losses: Math.max(0, r.matches - r.wins),
        total_kills: r.total_kills,
        best_streak: r.best_streak,
        placement_done: r.placement_done
      });
      written += 1;
    }
  });
  run();

  return { period, written, skipped };
}

/**
 * A player's whole career, oldest period first, with month-over-month deltas.
 * This is what the profile page will render.
 */
export function careerTimeline(userId) {
  const rows = db
    .prepare('SELECT * FROM career_snapshots WHERE user_id = ? ORDER BY period ASC')
    .all(userId);

  let previous = null;
  return rows.map((row) => {
    const entry = {
      period: row.period,
      capturedAt: row.captured_at,
      elo: row.elo,
      peakElo: row.peak_elo,
      rank: row.rank,
      matches: row.matches,
      wins: row.wins,
      losses: row.losses,
      totalKills: row.total_kills,
      bestStreak: row.best_streak,
      placementDone: Boolean(row.placement_done),
      eloDelta: previous === null ? null : row.elo - previous.elo,
      rankDelta: previous?.rank && row.rank ? previous.rank - row.rank : null
    };
    previous = row;
    return entry;
  });
}

/** Aggregate career facts used by the profile header and the Hall of Fame. */
export function careerTotals(userId) {
  const r = db.prepare('SELECT * FROM tourney_ratings WHERE user_id = ?').get(userId);
  const snaps = db
    .prepare('SELECT MIN(elo) AS low, MAX(elo) AS high, COUNT(*) AS months FROM career_snapshots WHERE user_id = ?')
    .get(userId);
  return {
    peakElo: r?.peak_elo ?? 0,
    bestStreak: r?.best_streak ?? 0,
    lowestSnapshotElo: snaps?.low ?? null,
    highestSnapshotElo: snaps?.high ?? null,
    monthsTracked: snaps?.months ?? 0
  };
}
