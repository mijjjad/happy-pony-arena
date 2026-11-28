#!/usr/bin/env node
/**
 * Capture a career snapshot for the current month.
 *
 *   node scripts/snapshot-career.mjs            # current UTC month
 *   node scripts/snapshot-career.mjs --dry-run  # print what would be written
 *
 * Meant to be run once a month (cron / Task Scheduler) so that a player who
 * stopped playing still gets a final row for the month they stopped in. The
 * server also refreshes the current month after every settled match, so the
 * cron job and the server are complementary: the cron closes the month out,
 * the server keeps it fresh while it is running.
 *
 * Deliberately refuses to backfill past months — see writeSnapshots() in
 * server/career.js for why a reconstructed number would be a lie.
 */
import { writeSnapshots, periodKey } from '../server/career.js';
import { db } from '../server/db.js';

const dryRun = process.argv.includes('--dry-run');
const period = periodKey();

if (dryRun) {
  const rows = db
    .prepare(
      `SELECT u.username, r.elo, r.matches, r.wins, r.peak_elo, r.placement_done
       FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE u.status = 'active' AND u.is_demo = 0
       ORDER BY r.elo DESC`
    )
    .all();
  console.log(`[dry-run] period ${period} — would write ${rows.length} row(s):`);
  for (const row of rows) {
    const placed = row.placement_done ? 'placed' : 'unplaced (skipped)';
    console.log(`  ${row.username.padEnd(20)} elo=${String(row.elo).padStart(5)}  matches=${row.matches}  ${placed}`);
  }
  process.exit(0);
}

try {
  const result = writeSnapshots(period);
  console.log(`career snapshot ${result.period}: wrote ${result.written}, skipped ${result.skipped} (unplaced)`);
} catch (error) {
  console.error(`career snapshot failed: ${error.message}`);
  process.exit(1);
}
