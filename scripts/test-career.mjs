/**
 * Career ledger contract test (docs/ROADMAP.md stage 2).
 *
 *   node scripts/test-career.mjs
 *   TEST_BASE=... node scripts/test-career.mjs
 *
 * Assumes a server already running against a throwaway DB.
 * Covers the parts that a screenshot cannot: that the ledger in the database
 * and the timeline the API returns agree, and that the derived deltas have the
 * right sign. A chart can look fine while the numbers under it are wrong.
 */
const BASE = process.env.TEST_BASE || 'http://127.0.0.1:27341';

let pass = 0;
let fail = 0;
const check = (label, ok, detail = '') => {
  if (ok) {
    pass += 1;
    console.log(`  PASS  ${label}${detail ? '  — ' + detail : ''}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`);
  }
};
const head = (title) => console.log(`\n=== ${title} ===`);

async function get(path) {
  const res = await fetch(BASE + path, { headers: { Accept: 'application/json' } });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

head('1. 接口形状');
const missing = await get('/api/tourney/career/__nobody__');
check('不存在的玩家返回 404', missing.status === 404, `得到 ${missing.status}`);

const me = await get('/api/tourney/leaderboard?pageSize=1');
check('排行榜可用（说明服务起来了）', me.status === 200, `得到 ${me.status}`);

// 找一个真实玩家
const list = await get('/api/tourney/leaderboard?pageSize=25');
const someone = list.body?.rows?.[0]?.username;

if (!someone) {
  head('2. 时间线');
  check('至少有一个已定级玩家', false, '库里没有已定级的人，后面的断言无法执行');
} else {
  head(`2. 时间线（${someone}）`);
  const career = await get(`/api/tourney/career/${encodeURIComponent(someone)}`);
  check('200', career.status === 200, `得到 ${career.status}`);
  const timeline = career.body?.timeline;
  check('timeline 是数组', Array.isArray(timeline), typeof timeline);
  check('period 字段存在且形如 YYYY-MM', /^\d{4}-\d{2}$/.test(String(career.body?.period ?? '')), String(career.body?.period));

  if (Array.isArray(timeline) && timeline.length) {
    head('3. 差值方向');
    check('第一条的 eloDelta 是 null（没有上个月可比）', timeline[0].eloDelta === null, String(timeline[0].eloDelta));

    const sorted = [...timeline].sort((a, b) => a.period.localeCompare(b.period));
    check('timeline 按 period 升序', JSON.stringify(sorted.map((x) => x.period)) === JSON.stringify(timeline.map((x) => x.period)));

    let deltaOk = true;
    let rankOk = true;
    for (let i = 1; i < timeline.length; i += 1) {
      const expected = timeline[i].elo - timeline[i - 1].elo;
      if (timeline[i].eloDelta !== expected) deltaOk = false;
      const prevRank = timeline[i - 1].rank;
      const rank = timeline[i].rank;
      if (prevRank && rank) {
        // 排名数字变小 = 名次上升 = 正数
        if (timeline[i].rankDelta !== prevRank - rank) rankOk = false;
      }
    }
    check('每个 eloDelta = 本月 elo - 上月 elo', deltaOk);
    check('rankDelta 符号正确（名次上升为正）', rankOk);

    head('4. 汇总');
    const totals = career.body?.totals;
    const elos = timeline.map((x) => x.elo);
    check('highestSnapshotElo = max(timeline.elo)', totals.highestSnapshotElo === Math.max(...elos), `${totals.highestSnapshotElo} vs ${Math.max(...elos)}`);
    check('lowestSnapshotElo = min(timeline.elo)', totals.lowestSnapshotElo === Math.min(...elos), `${totals.lowestSnapshotElo} vs ${Math.min(...elos)}`);
    check('monthsTracked = timeline.length', totals.monthsTracked === timeline.length, `${totals.monthsTracked} vs ${timeline.length}`);
  } else {
    head('3. 差值方向');
    console.log('  SKIP  该玩家还没有快照');
  }
}

head('5. 一致性：同一玩家两个接口给一样的生涯数据');
if (someone) {
  const viaPlayer = await get(`/api/tourney/player/${encodeURIComponent(someone)}`);
  const viaCareer = await get(`/api/tourney/career/${encodeURIComponent(someone)}`);
  check('player.career 与 career.timeline 相同',
    JSON.stringify(viaPlayer.body?.career) === JSON.stringify(viaCareer.body?.timeline));
  check('player.careerTotals 与 career.totals 相同',
    JSON.stringify(viaPlayer.body?.careerTotals) === JSON.stringify(viaCareer.body?.totals));
}

console.log(`\n──────── ${pass} passed, ${fail} failed ────────`);
process.exit(fail ? 1 : 0);
