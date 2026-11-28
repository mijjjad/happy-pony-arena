/**
 * 徽章回归：定义、发放、幂等、门槛、跨用户隔离、接口契约。
 *
 *   node scripts/test-badges.mjs
 *
 * 只在 server/data/test-3v3.db 上跑，测试用户用完即删。
 *
 * 为什么必须直接测后端而不是测页面：
 *   徽章曾经"接口返回了但库里 0 行"——因为锦标赛路径根本不发。
 *   只测接口会空真通过。所以这里走真实的 ingest → settleOne → awardBadges 链路。
 */

import path from 'node:path';
import fs from 'node:fs';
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
const B = await import('../server/badges.js');

let pass = 0;
let fail = 0;
const failures = [];
function check(label, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${label}${detail ? '  — ' + detail : ''}`);
  } else {
    fail++;
    failures.push(label);
    console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`);
  }
}
function head(t) {
  console.log(`\n=== ${t} ===`);
}

const stamp = Date.now();
const created = [];
function mkUser(tag) {
  const name = `__badge_${tag}_${stamp}`;
  const id = Number(
    db
      .prepare("INSERT INTO users (username, password_hash, role, status, is_demo, created_at) VALUES (?, 'x', 'player', 'active', 0, ?)")
      .run(name, new Date().toISOString()).lastInsertRowid
  );
  created.push(id);
  return { id, name };
}
function cleanup() {
  for (const id of created) db.prepare('DELETE FROM users WHERE id = ?').run(id);
}
process.on('exit', cleanup);

/* 用 mode-id 路线构造可结算的锦标赛上报 */
let clock = 1796500000;
function payload(uid, matches, po) {
  return {
    uid,
    playerName: 'BadgePony',
    capturedAt: clock + 60,
    historyKey: 'slot_match_history_key_hMODE',
    matches,
    tournaments: [
      { key: 'Leaderboard2023.GmhTournamentLocal', type: 'GmhTournamentLocal', season: 34, po, pt: clock }
    ]
  };
}
function mk({ won = true, kills = 20, score = 1200 } = {}) {
  clock += 300;
  return { ts: clock, modeId: 2, c: 20, result: won ? 1 : 2, rawP: 0, kills, score, team: 0, rows: 6 };
}

T.DETECT.modeAllowlist = [2];
T.DETECT.requireAward = true;

/* ================================================================= */
head('1. 清单与门槛定义是自洽的');

check('7 枚徽章', B.MILESTONES.length === 7, `${B.MILESTONES.length}`);
check(
  'kind 唯一',
  new Set(B.MILESTONE_KINDS).size === B.MILESTONE_KINDS.length,
  B.MILESTONE_KINDS.join(',')
);
check(
  '每枚都有 tier 与 test',
  B.MILESTONES.every((m) => typeof m.tier === 'string' && typeof m.test === 'function')
);
// crimson 是全站 --bad (#ff6478) 的语义色，任何成就都不该用它。
check(
  '没有用"亏损色"当成就色',
  !B.MILESTONES.some((m) => m.tier === 'crimson'),
  B.MILESTONES.map((m) => `${m.kind}:${m.tier}`).join(' ')
);
check(
  'tier 都在已定义的色板内',
  B.MILESTONES.every((m) => ['bronze', 'steel', 'gold', 'violet', 'platinum'].includes(m.tier)),
  [...new Set(B.MILESTONES.map((m) => m.tier))].join(',')
);

/* ================================================================= */
head('2. 未定级：一枚都不发');

const a = mkUser('rookie');
const uidA = '770100001';
clock = 1796500000;
T.ingest(a.id, payload(uidA, [], 0));

const pre = B.awardBadges(a.id);
check('未打过任何对局时无徽章', pre.length === 0, JSON.stringify(pre));

// 打 3 场，还没到定级门槛
const three = [mk(), mk(), mk()];
T.ingest(a.id, payload(uidA, three, 20));
const midStats = B.badgeStats(a.id);
check('定级尚未完成', midStats.placementDone === 0, `count=${midStats.placementCount}`);
const midBadges = B.awardBadges(a.id);
check('定级未完成不发徽章', midBadges.length === 0, JSON.stringify(midBadges.map((b) => b.kind)));

/* ================================================================= */
head('3. 定级完成那一刻发 first-blood');

const five = [...three, mk(), mk()];
const r5 = T.ingest(a.id, payload(uidA, five, 40));
check('定级完成', B.badgeStats(a.id).placementDone === 1);
const kinds = r5.badges.map((b) => b.kind);
check('结算回执里带新徽章', kinds.includes('first-blood'), JSON.stringify(kinds));
check('只发该发的那一枚', kinds.length === 1, JSON.stringify(kinds));

const awarded = db.prepare('SELECT kind, label, earned_at FROM achievements WHERE user_id = ?').all(a.id);
check('落库 1 行', awarded.length === 1, JSON.stringify(awarded.map((r) => r.kind)));
check('label 与定义一致', awarded[0]?.label === 'First Blood', awarded[0]?.label);
check('earned_at 是合法时间', !Number.isNaN(Date.parse(awarded[0]?.earned_at || '')), awarded[0]?.earned_at);
check('season_id 为 NULL（锦标赛层无赛季）', db.prepare('SELECT season_id FROM achievements WHERE user_id = ?').get(a.id).season_id === null);

/* ================================================================= */
head('4. 幂等：重复调用与重复上报都不再发');

const again = B.awardBadges(a.id);
check('再调一次 awardBadges 返回空', again.length === 0, JSON.stringify(again.map((b) => b.kind)));
check('库里仍只有 1 行', db.prepare('SELECT COUNT(*) n FROM achievements WHERE user_id = ?').get(a.id).n === 1);

const replay = T.ingest(a.id, payload(uidA, five, 40));
check('重复上报不产生新徽章', replay.badges.length === 0, JSON.stringify(replay.badges.map((b) => b.kind)));
check('重复上报仍不重复落库', db.prepare('SELECT COUNT(*) n FROM achievements WHERE user_id = ?').get(a.id).n === 1);

/* ================================================================= */
head('5. 跨用户隔离：一个玩家的进度不影响另一个');

const b = mkUser('other');
const uidB = '770100002';
clock = 1796600000;
T.ingest(b.id, payload(uidB, [], 0));
check('新玩家初始无徽章', db.prepare('SELECT COUNT(*) n FROM achievements WHERE user_id = ?').get(b.id).n === 0);
const listB = B.badgeChecklist(b.id);
check('新玩家清单全为未获得', listB.every((x) => !x.earned));
check('A 的徽章没有串到 B', !listB.find((x) => x.kind === 'first-blood')?.earned);

/* ================================================================= */
head('6. checklist：进度与目标都是真实数值');

const cl = B.badgeChecklist(a.id);
const byKind = Object.fromEntries(cl.map((x) => [x.kind, x]));
check('清单覆盖全部 7 枚', cl.length === 7, `${cl.length}`);
check('first-blood 已获得', byKind['first-blood'].earned === true);
check('first-blood 进度打满', byKind['first-blood'].progress === byKind['first-blood'].goal, `${byKind['first-blood'].progress}/${byKind['first-blood'].goal}`);

const st = B.badgeStats(a.id);
check('century 进度 = 胜场数', byKind.century.progress === st.wins, `${byKind.century.progress} vs ${st.wins}`);
check('iron-100 进度 = 场次', byKind['iron-100'].progress === st.matches, `${byKind['iron-100'].progress} vs ${st.matches}`);
check('kills-1000 进度 = 总击杀', byKind['kills-1000'].progress === st.totalKills);
check('peak2050 进度 = 峰值 ELO', byKind.peak2050.progress === st.peakElo);
check('streak10 进度 = 最佳连胜', byKind.streak10.progress === st.bestStreak);
check('进度不超过目标', cl.every((x) => x.goal === null || x.progress <= x.goal || x.earned), JSON.stringify(cl.map((x) => `${x.kind}:${x.progress}/${x.goal}`)));
check(
  '未获得的 progress < goal',
  cl.filter((x) => !x.earned).every((x) => x.goal === null || x.progress < x.goal),
  JSON.stringify(cl.filter((x) => !x.earned).map((x) => `${x.kind}:${x.progress}/${x.goal}`))
);

/* ================================================================= */
head('7. 高门槛徽章：构造够条件的数据后能发');

// 直接改聚合值来验证判定，不伪造对局历史（那会污染结算逻辑的测试面）
db.prepare(
  `UPDATE tourney_ratings SET wins = 100, matches = 120, total_kills = 1000,
   peak_elo = 2050, best_streak = 25 WHERE user_id = ?`
).run(a.id);
const big = B.awardBadges(a.id);
const bigKinds = big.map((x) => x.kind).sort();
check('century 发放', bigKinds.includes('century'), JSON.stringify(bigKinds));
check('streak10 发放', bigKinds.includes('streak10'));
check('streak25 发放', bigKinds.includes('streak25'));
check('peak2050 发放', bigKinds.includes('peak2050'));
check('iron-100 发放', bigKinds.includes('iron-100'));
check('kills-1000 发放', bigKinds.includes('kills-1000'));
check('一次性补齐 6 枚', big.length === 6, `${big.length}`);
check('全部 7 枚到手', db.prepare('SELECT COUNT(*) n FROM achievements WHERE user_id = ?').get(a.id).n === 7);

const afterAll = B.badgeChecklist(a.id);
check('清单显示 7/7 已获得', afterAll.every((x) => x.earned));

/* ================================================================= */
head('8. 接口契约（不需要服务，直接调 checklist 的形状）');

const shape = afterAll[0];
check(
  '每项字段齐全',
  ['kind', 'label', 'detail', 'tier', 'earned', 'earnedAt', 'progress', 'goal'].every((k) => k in shape),
  Object.keys(shape).join(',')
);
check('不含游戏 UID 等隐私字段', !JSON.stringify(afterAll).toLowerCase().includes('game_uid'));
check('不含 uid 字段', !Object.keys(shape).some((k) => /uid/i.test(k)), Object.keys(shape).join(','));

/* ================================================================= */
head('9. 旧 5v5 路径未被破坏');

// grantMilestones 仍然存在的 kind 与新的不冲突
const legacyKinds = ['champion', 'top10', 'century', 'streak10', 'peak2050'];
const overlap = legacyKinds.filter((k) => B.MILESTONE_KINDS.includes(k));
check('与新徽章共用的 kind 只有语义相同的', overlap.every((k) => ['century', 'streak10', 'peak2050'].includes(k)), JSON.stringify(overlap));
check('champion / top10 未被打包进新清单', !B.MILESTONE_KINDS.includes('champion') && !B.MILESTONE_KINDS.includes('top10'));

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nfailures:');
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
