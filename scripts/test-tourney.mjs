/**
 * 锦标赛竞技层 —— 端到端行为测试（只作用于测试库）。
 *
 *   node scripts/test-tourney.mjs           # 合成数据，确定性
 *   node scripts/test-tourney.mjs --live    # 额外读本机注册表真实 10 场做回放
 *
 * 安全：默认目标是测试库；显式拒绝生产库。测试用户用完即删。
 */
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const dbPath = path.join(root, 'server', 'data', 'test-3v3.db');

if (!fs.existsSync(dbPath)) {
  console.error('测试库不存在，先跑 node scripts/migrate-to-tourney.js');
  process.exit(1);
}
process.env.DB_PATH = dbPath;

const { db } = await import('../server/db.js');
const T = await import('../server/tourney.js');
const { PLACEMENT_COUNT } = await import('../server/scoring.js');

let pass = 0;
let fail = 0;
function check(label, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS  ${label}${detail ? '  — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`); }
}
function head(t) { console.log(`\n=== ${t} ===`); }

/* ---------- 测试用户 ---------- */
const username = `__tourney_test_${Date.now()}`;
const info = db
  .prepare("INSERT INTO users (username, password_hash, role, status, is_demo, created_at) VALUES (?, 'x', 'player', 'active', 0, ?)")
  .run(username, new Date().toISOString());
const userId = Number(info.lastInsertRowid);

function cleanup() {
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
}
process.on('exit', cleanup);

/* ---------- 构造上报 ---------- */
const UID = '999000111';
let clock = 1795700000;
let trophies = 40;

function match({ kills, score, won, modeId = 0, c = 0 }) {
  clock += 300;
  return { ts: clock, modeId, c, result: won ? 1 : 2, rawP: 0, kills, score, team: 0, rows: 6 };
}

function payload(matches, po = trophies) {
  return {
    uid: UID,
    playerName: 'TestPony',
    capturedAt: clock + 60,
    historyKey: 'slot_match_history_key_hTEST',
    matches,
    tournaments: [
      { key: 'Leaderboard2023.GmhTournamentGlobalForGmhTournamentLocal', type: 'GmhTournamentGlobalForGmhTournamentLocal', season: 33, po, pt: clock },
      { key: 'Leaderboard2023.ArmsRace', type: 'ArmsRace', season: null, po: -1, pt: 0 }
    ]
  };
}

/* ================================================================= */
head('1. 首次同步只建立基准，不结算历史局');
// 第 1–11 节验证奖杯增量路线（路线 B）。生产默认走 modeId 路线，第 13 节单独验证。
T.DETECT.modeAllowlist = null;
const seed = [match({ kills: 30, score: 1800, won: true }), match({ kills: 20, score: 1200, won: false })];
const r1 = T.ingest(userId, payload(seed));
check('首次同步标记 firstSync', r1.firstSync === true);
check('首次同步结算 0 场', r1.settled.length === 0, `settled=${r1.settled.length}`);
check('基准记录了已有场数', r1.baselineMatches === 2, `baseline=${r1.baselineMatches}`);

const r1b = T.ingest(userId, payload(seed));
check('重复上报同一批 → 无新对局', r1b.newMatches === 0 && r1b.settled.length === 0);

/* ================================================================= */
head('2. 奖杯增量识别：单场新对局 + 奖杯变化 → 结算');
const m1 = match({ kills: 42, score: 2600, won: true });
trophies += 12;
const r2 = T.ingest(userId, payload([...seed, m1]));
check('识别到 1 场新对局', r2.newMatches === 1, `new=${r2.newMatches}`);
check('结算 1 场', r2.settled.length === 1);
check('判定方式为奖杯增量', r2.settled[0] && r2.trophyDelta === 12, `delta=${r2.trophyDelta}`);
check('首场标记为定级局', r2.settled[0]?.isPlacement === true);
check('定级未完成时不给段位', r2.rating.placementDone === false && r2.rating.tier === null);
check('定级进度 1/5', r2.rating.placementCount === 1, `${r2.rating.placementCount}/${PLACEMENT_COUNT}`);

head('3. 去重：同一时间戳重复上报不重复结算');
const before3 = T.getTourneyProfile(userId);
const r3 = T.ingest(userId, payload([...seed, m1]));
check('重复上报结算 0 场', r3.settled.length === 0);
check('场数未增加', T.getTourneyProfile(userId).matches === before3.matches, `${before3.matches} → ${T.getTourneyProfile(userId).matches}`);
check('小马币未重复发放', T.getTourneyProfile(userId).coins === before3.coins, `${before3.coins} → ${T.getTourneyProfile(userId).coins}`);

/* ================================================================= */
head('4. 无奖杯变化的新对局 → 挂起留痕，不丢弃、不推水位线');
const mNon = match({ kills: 55, score: 3900, won: true });
const r4 = T.ingest(userId, payload([...seed, m1, mNon]));
check('识别到新对局但不结算', r4.newMatches === 1 && r4.settled.length === 0, `new=${r4.newMatches} settled=${r4.settled.length}`);
check('给出可读原因', r4.result === 'no-trophy-change', r4.result);
check('挂起留痕 1 条', r4.skipped.length === 1 && r4.skipped[0].flag === 'pending-trophy', JSON.stringify(r4.skipped));
const heldRow = db.prepare('SELECT * FROM tourney_matches WHERE user_id = ? AND played_ts = ?').get(userId, mNon.ts);
check('挂起行已入库', Boolean(heldRow) && heldRow.detect_method === 'pending-trophy', JSON.stringify(heldRow));
const st4 = db.prepare('SELECT last_seen_ts FROM tourney_sync_state WHERE user_id = ?').get(userId);
check('水位线未推过挂起对局', st4.last_seen_ts < mNon.ts, `${st4.last_seen_ts} vs ${mNon.ts}`);

head('4b. 奖杯随后刷新 → 挂起对局复议结算，不产生重复行');
trophies += 7;
const r4b = T.ingest(userId, payload([...seed, m1, mNon]));
check('挂起对局复议后结算 1 场', r4b.settled.length === 1, `settled=${r4b.settled.length}`);
const rows4 = db.prepare('SELECT * FROM tourney_matches WHERE user_id = ? AND played_ts = ?').all(userId, mNon.ts);
check('同一场只留一行', rows4.length === 1, `rows=${rows4.length}`);
check('该行已升级为已结算', rows4[0]?.detect_method === 'trophy-delta', rows4[0]?.detect_method);
const st4b = db.prepare('SELECT last_seen_ts FROM tourney_sync_state WHERE user_id = ?').get(userId);
check('结算后水位线推进到该场', st4b.last_seen_ts === mNon.ts, `${st4b.last_seen_ts} vs ${mNon.ts}`);

head('4c. 挂起超过 TTL → 认定非锦标赛，放行水位线');
const mOld = match({ kills: 12, score: 700, won: false });
const r4c1 = T.ingest(userId, payload([...seed, m1, mNon, mOld]));
check('新场先挂起', r4c1.skipped.length === 1 && r4c1.skipped[0].flag === 'pending-trophy');
const latePayload = payload([...seed, m1, mNon, mOld]);
latePayload.capturedAt = mOld.ts + T.PENDING_TTL_SECONDS + 60;
const r4c2 = T.ingest(userId, latePayload);
const st4c = db.prepare('SELECT last_seen_ts FROM tourney_sync_state WHERE user_id = ?').get(userId);
check('超时后水位线放行', st4c.last_seen_ts >= mOld.ts, `${st4c.last_seen_ts} vs ${mOld.ts}`);
check('超时场仍未计分', r4c2.settled.length === 0);

/* ================================================================= */
head('5. 一次多场 + 奖杯变化 → 归属不明，留痕但不计分');
const mA = match({ kills: 33, score: 2000, won: true });
const mB = match({ kills: 28, score: 1700, won: false });
trophies += 9;
const r5 = T.ingest(userId, payload([...seed, m1, mNon, mA, mB]));
check('两场都不结算', r5.settled.length === 0);
check('两场都留痕为 ambiguous', r5.skipped.length === 2, `skipped=${r5.skipped.length}`);
check('提示用户逐场上报', typeof r5.message === 'string' && r5.message.includes('after each match'), r5.message);

/* ================================================================= */
head('6. 定级赛：打满 5 场后按表现定段');
// 重置该测试账号的竞技数据，从头跑一遍完整定级（只动本测试用户）
db.prepare('DELETE FROM tourney_matches WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM tourney_elo_history WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM coin_ledger WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM behavior_flags WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM tourney_sync_state WHERE user_id = ?').run(userId);
db.prepare('DELETE FROM tourney_ratings WHERE user_id = ?').run(userId);

let base = [];
let po = 100;
T.ingest(userId, payload(base, po)); // 基准

const placementSet = [
  { kills: 40, score: 2400, won: false },
  { kills: 38, score: 2300, won: false },
  { kills: 45, score: 2700, won: true },
  { kills: 36, score: 2100, won: false },
  { kills: 42, score: 2500, won: true }
];
let last = null;
for (const spec of placementSet) {
  const m = match(spec);
  base = [...base, m];
  po += 8;
  last = T.ingest(userId, payload(base, po));
}
const placed = last.rating;
console.log(`  定级结果：${placed.elo} 分  段位=${placed.tier?.name}  2胜3负 场均40.2杀`);
check('打满 5 场后定级完成', placed.placementDone === true);
check('全输为主的强数据仍定到 Gold 以上', placed.elo >= 1150, `elo=${placed.elo}`);
check('定级不超过 1500 上限', placed.elo <= 1500, `elo=${placed.elo}`);
check('定级后给出段位', placed.tier !== null, placed.tier?.name);
check('定级后进入排行榜', placed.rank !== null, `rank=${placed.rank}`);

/* ================================================================= */
head('7. 定级后：动态加减分接入真实引擎');
const eloBefore = placed.elo;
const winStrong = match({ kills: 60, score: 3800, won: true });
base = [...base, winStrong]; po += 15;
const r7 = T.ingest(userId, payload(base, po));
const s7 = r7.settled[0];
console.log(`  强胜局：${s7.eloBefore} → ${s7.eloAfter} (${s7.eloDelta >= 0 ? '+' : ''}${s7.eloDelta})`);
check('强胜局加分', s7.eloDelta > 0, `delta=${s7.eloDelta}`);
check('非定级局', s7.isPlacement === false);
check('积分写入个人档案', r7.rating.elo === s7.eloAfter, `${r7.rating.elo}`);

const loseWeak = match({ kills: 3, score: 200, won: false });
base = [...base, loseWeak]; po -= 6;
const r8 = T.ingest(userId, payload(base, po));
const s8 = r8.settled[0];
console.log(`  弱负局：${s8.eloBefore} → ${s8.eloAfter} (${s8.eloDelta})`);
check('弱负局扣分', s8.eloDelta < 0, `delta=${s8.eloDelta}`);
check('奖杯下降也能识别（输局）', r8.trophyDelta === -6, `delta=${r8.trophyDelta}`);

/* ================================================================= */
head('8. 小马币：与 ELO 分离，参与即得');
const p8 = T.getTourneyProfile(userId);
const ledger = db.prepare('SELECT reason, SUM(amount) s, COUNT(*) n FROM coin_ledger WHERE user_id = ? GROUP BY reason').all(userId);
console.log('  账本：', ledger.map((l) => `${l.reason}×${l.n}=${l.s}`).join('  '));
check('余额与账本一致', ledger.reduce((a, b) => a + b.s, 0) === p8.coins, `${p8.coins}`);
check('定级完成有一次性奖励', ledger.some((l) => l.reason === 'placement-done' && l.n === 1));
check('币与积分是两套数字', p8.coins !== p8.elo, `coins=${p8.coins} elo=${p8.elo}`);

/* ================================================================= */
head('9. 异常信号：只记录，不自动处罚');
const zero = match({ kills: 0, score: 0, won: false });
base = [...base, zero]; po -= 8;
const r9 = T.ingest(userId, payload(base, po));
const beh = T.behaviorSummary(userId);
check('零输出局被记录为信号', beh.signals.some((s) => s.kind === 'low-output'), JSON.stringify(beh.signals));
check('单次信号不触发复核', beh.needsReview === false, `total=${beh.total}`);
check('账号未被自动封禁', db.prepare('SELECT status FROM users WHERE id = ?').get(userId).status === 'active');

/* ================================================================= */
head('10. 隐私：库里不得出现其他玩家身份');
const cols = db.prepare('PRAGMA table_info(tourney_matches)').all().map((c) => c.name);
check('战绩表无对手字段', !cols.some((c) => /opponent|enemy|rival/i.test(c)), cols.join(','));
const dirty = T.normalizePayload({
  uid: UID,
  matches: [{ ts: clock + 999, result: 1, kills: 5, score: 300, opponents: [{ i: '123', n: 'SomeoneElse' }] }],
  tournaments: []
});
check('上报夹带的他人字段被丢弃', JSON.stringify(dirty).includes('SomeoneElse') === false);

/* ================================================================= */
head('11. 一个游戏 UID 只能绑一个平台账号');
const other = db
  .prepare("INSERT INTO users (username, password_hash, role, status, is_demo, created_at) VALUES (?, 'x', 'player', 'active', 0, ?)")
  .run(`${username}_b`, new Date().toISOString());
const otherId = Number(other.lastInsertRowid);
let blocked = false;
try { T.linkAccount(otherId, UID, 'Imposter'); } catch (e) { blocked = e.code === 'UID_TAKEN'; }
check('重复绑定被拒绝', blocked);
db.prepare('DELETE FROM users WHERE id = ?').run(otherId);

/* ================================================================= */
if (process.argv.includes('--live')) {
  head('12. 本机注册表真实数据回放');
  const ps = path.join(root, 'desktop-client', 'read-registry.ps1');
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', ps], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const live = JSON.parse(out);
  check('读取器返回 ok', live.ok === true);
  check('识别到本人 UID', /^\d+$/.test(String(live.uid)), String(live.uid));
  check('读到逐场记录', Array.isArray(live.matches) && live.matches.length > 0, `${live.matches?.length} 场`);
  check('输出不含他人昵称', out.includes('"opponents"') === false);

  const norm = T.normalizePayload(live);
  check('真实数据通过清洗', norm.matches.length === live.matches.length, `${norm.matches.length}`);
  const avgK = norm.matches.reduce((a, b) => a + b.kills, 0) / norm.matches.length;
  const avgS = norm.matches.reduce((a, b) => a + b.score, 0) / norm.matches.length;
  const wins = norm.matches.filter((m) => m.won).length;
  console.log(`  真实 ${norm.matches.length} 场：${wins}胜 场均${avgK.toFixed(1)}杀 ${avgS.toFixed(0)}分`);
  const pr = (await import('../server/scoring.js')).placementRating(norm.matches.slice(0, PLACEMENT_COUNT));
  console.log(`  若这 5 场是锦标赛，定级将为 ${pr.rating} 分（${pr.tier}）`);
  check('真实数据定级在 850–1500 区间', pr.rating >= 850 && pr.rating <= 1500, `${pr.rating}`);
}

/* ================================================================= */
head('13. modeId 路线（生产默认）：输局也能识别，普通局排除');
T.DETECT.modeAllowlist = [2];
T.DETECT.requireAward = true;

const u13 = Number(
  db.prepare("INSERT INTO users (username, password_hash, role, status, is_demo, created_at) VALUES (?, 'x', 'player', 'active', 0, ?)")
    .run(`${username}_m`, new Date().toISOString()).lastInsertRowid
);
const UID13 = '999000222';
let clock13 = 1795800000;
const mk13 = ({ kills, score, won, modeId, c }) => {
  clock13 += 300;
  return { ts: clock13, modeId, c, result: won ? 1 : 2, rawP: 0, kills, score, team: 0, rows: 6 };
};
const pl13 = (ms) => ({
  uid: UID13, playerName: 'ModePony', capturedAt: clock13 + 60,
  historyKey: 'slot_match_history_key_hMODE', matches: ms,
  tournaments: [{ key: 'Leaderboard2023.GmhTournamentLocal', type: 'GmhTournamentLocal', season: 34, po: 20, pt: clock13 }]
});

// 真实观测形状：普通局 m=0/c=0；锦标赛 m=2/c>0
const reg = mk13({ kills: 52, score: 3460, won: true, modeId: 0, c: 0 });
const tw = mk13({ kills: 16, score: 910, won: true, modeId: 2, c: 20 });
T.ingest(u13, pl13([reg, tw]));

// 关键回归：锦标赛输局，奖杯完全不变
const tLoss = mk13({ kills: 23, score: 1305, won: false, modeId: 2, c: 10 });
const rLoss = T.ingest(u13, pl13([reg, tw, tLoss]));
check('奖杯零增量下仍识别锦标赛输局', rLoss.settled.length === 1, `settled=${rLoss.settled.length} delta=${rLoss.trophyDelta}`);
const lossRow = db.prepare('SELECT detect_method FROM tourney_matches WHERE user_id = ? AND played_ts = ?').get(u13, tLoss.ts);
check('判定方式落库为 mode-id', lossRow?.detect_method === 'mode-id', lossRow?.detect_method);
check('输局被记为负场', rLoss.settled[0]?.won === false);

// 普通局不得计分
const reg2 = mk13({ kills: 60, score: 4000, won: true, modeId: 0, c: 0 });
const rReg = T.ingest(u13, pl13([reg, tw, tLoss, reg2]));
check('普通模式高分局不计分', rReg.settled.length === 0, `settled=${rReg.settled.length}`);
check('普通局留痕为 not-tournament', rReg.skipped.some((s) => s.flag === 'not-tournament'), JSON.stringify(rReg.skipped));

// 同模式但无官方奖励计数 → 排除
const noAward = mk13({ kills: 30, score: 2000, won: true, modeId: 2, c: 0 });
const rNoAward = T.ingest(u13, pl13([reg, tw, tLoss, reg2, noAward]));
check('m=2 但 c=0 被排除', rNoAward.settled.length === 0, `settled=${rNoAward.settled.length}`);

// 一次多场锦标赛：modeId 路线不需要归属推断，应全部结算
const tA = mk13({ kills: 40, score: 2500, won: true, modeId: 2, c: 20 });
const tB = mk13({ kills: 35, score: 2100, won: true, modeId: 2, c: 20 });
const rMulti = T.ingest(u13, pl13([reg, tw, tLoss, reg2, noAward, tA, tB]));
check('一次多场锦标赛全部结算（不再受归属限制）', rMulti.settled.length === 2, `settled=${rMulti.settled.length}`);

db.prepare('DELETE FROM users WHERE id = ?').run(u13);

console.log(`\n──────── ${pass} passed, ${fail} failed ────────\n`);
process.exit(fail ? 1 : 0);