#!/usr/bin/env node
/**
 * 审核摘要 —— 把「现在有什么需要人看一眼」压成一页。
 *
 *   node scripts/review-digest.js                 # 打到终端
 *   node scripts/review-digest.js --json          # 机器可读
 *   node scripts/review-digest.js --db /tmp/copy.db --days 7 --out digest.txt
 *
 * 为什么要有这个脚本：
 *   管理台只能在浏览器里看，而「今天有没有事」是每天都要回答的问题。
 *   服务器上没有浏览器、也不想为这个装一套监控时，cron 一天跑一次、
 *   把输出发到自己的邮箱或频道，就够用了。
 *
 * 只读。不会改任何数据，也不会因为跑了两遍而重复记什么。
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const has = (name) => args.includes(name);

const dbPath = flag('--db') || process.env.DB_PATH || 'server/data/pg3d.db';
if (!fs.existsSync(dbPath)) {
  console.error(`No database at ${dbPath}. Pass --db or set DB_PATH.`);
  process.exit(1);
}
// 必须在 import db 之前设好，模块在加载时就打开库了。
process.env.DB_PATH = path.resolve(dbPath);

const days = Math.max(1, Number(flag('--days', 30)) || 30);

const { db } = await import('../server/db.js');
const { listHolds } = await import('../server/moderation.js');
const { pendingReview } = await import('../server/review.js');
const { scanAnomalies, anomalySummary } = await import('../server/anomaly.js');

const openReports = db
  .prepare(
    `SELECT r.id, r.target_type, r.target_id, r.reason, r.note, r.created_at, u.username AS reporter
     FROM forum_reports r JOIN users u ON u.id = r.reporter_id
     WHERE r.status = 'open' ORDER BY r.created_at ASC LIMIT 50`
  )
  .all();

const holds = listHolds('open', 50);
const signals = pendingReview(50);
const anomalies = scanAnomalies(db, { days });
const summary = anomalySummary(anomalies);

const accountAgeDays = (iso) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 86400e3));

const report = {
  generatedAt: new Date().toISOString(),
  database: path.resolve(dbPath),
  windowDays: days,
  counts: {
    holds: holds.length,
    openReports: openReports.length,
    signalPlayers: signals.length,
    anomalyRows: summary.total,
    anomalyPlayers: summary.players
  },
  holds: holds.map((row) => ({
    id: row.id,
    kind: row.kind,
    author: row.username,
    accountAgeDays: accountAgeDays(row.authorCreated),
    title: row.title,
    body: row.body.slice(0, 400),
    reasons: row.reasons,
    createdAt: row.createdAt
  })),
  reports: openReports.map((row) => ({
    id: row.id,
    target: `${row.target_type} #${row.target_id}`,
    reason: row.reason,
    note: row.note,
    reporter: row.reporter,
    createdAt: row.created_at
  })),
  signals: signals.map((row) => ({
    username: row.username,
    kinds: row.kinds,
    flags: row.flags,
    matches: row.matches,
    since: row.since
  })),
  anomalies: anomalies.map((row) => ({
    username: row.username,
    kind: row.kind,
    detail: row.detail,
    when: row.when
  }))
};

if (has('--json')) {
  const text = JSON.stringify(report, null, 2);
  const out = flag('--out');
  if (out) fs.writeFileSync(out, text);
  else console.log(text);
  process.exit(0);
}

const lines = [];
lines.push(`HPA review digest — ${report.generatedAt}`);
lines.push(`database ${report.database}`);
lines.push(
  `holds ${report.counts.holds} · open reports ${report.counts.openReports} · ` +
    `signal players ${report.counts.signalPlayers} · anomaly rows ${report.counts.anomalyRows} ` +
    `(${days}d window, ${report.counts.anomalyPlayers} players)`
);

lines.push('');
lines.push('--- held by the filter (not published) ---');
if (!holds.length) lines.push('none');
for (const row of report.holds) {
  lines.push(
    `#${row.id} ${row.kind} by ${row.author} (account ${row.accountAgeDays}d old) ` +
      `[${row.reasons.map((r) => r.code).join(', ')}]`
  );
  if (row.title) lines.push(`  title: ${row.title}`);
  lines.push(`  ${row.body.replace(/\s+/g, ' ').slice(0, 240)}`);
}

lines.push('');
lines.push('--- open forum reports ---');
if (!report.reports.length) lines.push('none');
for (const row of report.reports) {
  lines.push(`#${row.id} ${row.target} as ${row.reason} by ${row.reporter}${row.note ? ` — “${row.note}”` : ''}`);
}

lines.push('');
lines.push('--- self-reported anomalies (behaviour flags) ---');
if (!report.signals.length) lines.push('none');
for (const row of report.signals) {
  lines.push(`${row.username}: ${row.kinds.join(', ')} · ${row.matches} matches · since ${row.since}`);
}

lines.push('');
lines.push('--- patterns in the numbers ---');
if (!report.anomalies.length) lines.push('none');
for (const row of report.anomalies) {
  lines.push(`${row.username}: ${row.kind} — ${row.detail} (${row.when})`);
}

lines.push('');
lines.push('Everything above is a lead, not a verdict. None of it changes a rating.');

const text = lines.join('\n');
const out = flag('--out');
if (out) {
  fs.writeFileSync(out, text);
  console.log(`Wrote ${out}`);
} else {
  console.log(text);
}
