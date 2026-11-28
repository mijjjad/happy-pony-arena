/**
 * 安全与复核 —— 数据层测试，不需要起服务。
 *
 *   node scripts/test-security.mjs
 *
 * 覆盖三件事：
 *   1. 限速器（登录 / 注册 / 上报用的那三个额度）
 *   2. 上报合理性闸门（哪些东西现在会被直接拒收）
 *   3. 初始管理员密码不再是 admin1234，以及复核队列能查出、能清掉
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dbPath = path.join(os.tmpdir(), `hpa-security-${process.pid}.db`);
for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });
process.env.DB_PATH = dbPath;

const { db } = await import('../server/db.js');
const { createLimiter } = await import('../server/ratelimit.js');
const { assertPlausible, REPORT_LIMITS } = await import('../server/tourney.js');
const { pendingReview, clearReview, reviewState } = await import('../server/review.js');
const seed = await import('../server/seed.js');

let pass = 0;
let fail = 0;
function check(label, cond, detail = '') {
  if (cond) {
    pass += 1;
    console.log(`  PASS  ${label}${detail ? '  — ' + detail : ''}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`);
  }
}
function head(t) {
  console.log(`\n=== ${t} ===`);
}

/* ------------------------------------------------------------------ */
head('限速器');

const limiter = createLimiter({ label: 'test', windowMs: 60_000, max: 3 });
const t0 = 1_000_000;
check('前 3 次放行', [0, 1, 2].every(() => limiter.attempt('a', t0).ok));
const over = limiter.attempt('a', t0);
check('第 4 次被挡', over.ok === false);
check('给出 retryAfter 秒数', over.ok === false && over.retryAfter > 0);
check('另一个 key 不受影响', limiter.attempt('b', t0).ok === true);
limiter.reset('a');
check('reset 之后重新放行', limiter.attempt('a', t0).ok === true);
limiter.clear();

const windowed = createLimiter({ label: 'window', windowMs: 1000, max: 1 });
check('窗口内第 2 次被挡', windowed.attempt('k', 0).ok && !windowed.attempt('k', 500).ok);
check('窗口过去之后放行', windowed.attempt('k', 1500).ok === true);

const blocking = createLimiter({ label: 'block', windowMs: 60_000, max: 1, blockMs: 60_000 });
blocking.attempt('k', 0);
blocking.attempt('k', 10);
const stillBlocked = blocking.attempt('k', 30_000);
check('封禁期内即使窗口刷新也挡着', stillBlocked.ok === false && stillBlocked.retryAfter > 0);
check('封禁到期后放行', blocking.attempt('k', 61_000).ok === true);

/* ------------------------------------------------------------------ */
head('上报合理性闸门');

const nowTs = Math.floor(Date.now() / 1000);
const base = (patch = {}) => ({
  uid: '1234567890',
  capturedAt: nowTs,
  matches: [{ ts: nowTs - 60, kills: 9, score: 300 }],
  tournaments: [],
  ...patch
});
const verdict = (payload) => {
  try {
    assertPlausible(payload);
    return 'ok';
  } catch (error) {
    return error.message;
  }
};

check('正常上报放行', verdict(base()) === 'ok');
check(
  '超过注册表容量的场次被拒',
  String(verdict(base({ matches: Array.from({ length: REPORT_LIMITS.matches + 1 }, () => ({ ts: nowTs, kills: 1, score: 1 })) }))).includes('only keeps')
);
check('离谱击杀被拒', String(verdict(base({ matches: [{ ts: nowTs, kills: REPORT_LIMITS.kills + 1, score: 1 }] }))).includes('kill count'));
check('离谱得分被拒', String(verdict(base({ matches: [{ ts: nowTs, kills: 1, score: REPORT_LIMITS.score + 1 }] }))).includes('impossible score'));
check('未来时间戳被拒', String(verdict(base({ capturedAt: nowTs + 9999 }))).includes('future'));
check(
  '单场时间在未来被拒',
  String(verdict(base({ matches: [{ ts: nowTs + REPORT_LIMITS.futureSkew + 60, kills: 1, score: 1 }] }))).includes('future')
);
check('刚好在容量上限内仍然放行', verdict(base({ matches: Array.from({ length: REPORT_LIMITS.matches }, () => ({ ts: nowTs - 30, kills: 1, score: 1 })) })) === 'ok');

/* ------------------------------------------------------------------ */
head('初始管理员密码');

const created = seed.seedDatabase();
const info = seed.lastSeedInfo();
check('建库成功', created === true);
check('生成了随机密码而不是 admin1234', info.generated === true && info.password !== 'admin1234');
check('随机密码足够长', info.password.length >= 16, `${info.password.length} chars`);

const bcrypt = (await import('bcryptjs')).default;
const admin = db.prepare("SELECT * FROM users WHERE username = 'Pony'").get();
check('旧默认密码不再能登录', bcrypt.compareSync('admin1234', admin.password_hash) === false);
check('日志里给出的密码能登录', bcrypt.compareSync(info.password, admin.password_hash) === true);

// 另一个进程：给定了 HPA_ADMIN_PASSWORD 就该用它
const envPath = path.join(os.tmpdir(), `hpa-security-env-${process.pid}.db`);
const output = execFileSync(
  process.execPath,
  [
    '-e',
    `process.env.DB_PATH=${JSON.stringify(envPath)};process.env.HPA_ADMIN_PASSWORD='a-much-longer-passphrase';` +
      `import('./server/seed.js').then(async (s) => { s.seedDatabase(); const { db } = await import('./server/db.js');` +
      ` const bcrypt = (await import('bcryptjs')).default; const u = db.prepare("SELECT password_hash h FROM users WHERE username='Pony'").get();` +
      ` console.log(bcrypt.compareSync('a-much-longer-passphrase', u.h) ? 'ENV-OK' : 'ENV-BAD'); })`
  ],
  { cwd: path.join(import.meta.dirname, '..'), encoding: 'utf8' }
);
check('HPA_ADMIN_PASSWORD 被采用', output.includes('ENV-OK'), output.trim().split('\n').pop());
for (const suffix of ['', '-wal', '-shm']) fs.rmSync(envPath + suffix, { force: true });

/* ------------------------------------------------------------------ */
head('复核队列');

function user(name) {
  return Number(
    db
      .prepare("INSERT INTO users (username, password_hash, role, status, created_at) VALUES (?, 'x', 'player', 'active', ?)")
      .run(name, new Date().toISOString()).lastInsertRowid
  );
}
function flag(userId, kind) {
  db.prepare('INSERT INTO behavior_flags (user_id, kind, weight, detail, created_at) VALUES (?, ?, 1, ?, ?)').run(
    userId,
    kind,
    'test',
    new Date().toISOString()
  );
}

const noisy = user('noisy');
const quiet = user('quiet');
flag(noisy, 'burst-ingest');
flag(noisy, 'low-output');
flag(quiet, 'unrelated-kind');

const queue = pendingReview();
check('队列里有被打标记的人', queue.some((row) => row.userId === noisy));
const row = queue.find((r) => r.userId === noisy);
check('统计了标记条数', row?.flags === 2, String(row?.flags));
check('列出标记种类', row?.kinds.includes('burst-ingest') && row?.kinds.includes('low-output'));
check('不在名单里的人不出现', queue.every((r) => r.userId !== quiet));
check('reviewState 能看到明细', reviewState(noisy).flagged === true && reviewState(noisy).kinds.length === 2);
check('没标记的人 reviewState 为假', reviewState(user('clean-one')).flagged === false);

const cleared = clearReview(noisy);
check('清掉两条', cleared === 2, String(cleared));
check('清完就不在队列里', pendingReview().every((r) => r.userId !== noisy));
check('reviewState 跟着变空', reviewState(noisy).flagged === false);

/* ------------------------------------------------------------------ */
db.close();
for (const suffix of ['', '-wal', '-shm']) fs.rmSync(dbPath + suffix, { force: true });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
