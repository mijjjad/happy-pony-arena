/**
 * Match archive contract test (docs/ROADMAP.md stage 3).
 *
 *   node scripts/test-matches.mjs
 *   TEST_BASE=... node scripts/test-matches.mjs
 *
 * The archive is public, so the two things worth guarding are:
 *   1. it never leaks a game account id
 *   2. it only lists rows that actually settled
 */
const BASE = process.env.TEST_BASE || 'http://127.0.0.1:27360';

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
  return { status: res.status, body: await res.json().catch(() => null) };
}

head('1. 列表');
const feed = await get('/api/tourney/matches?pageSize=10');
check('200', feed.status === 200, `得到 ${feed.status}`);
check('rows 是数组', Array.isArray(feed.body?.rows));
check('total 是数字', typeof feed.body?.total === 'number', String(feed.body?.total));

head('2. 隐私：绝不返回 game_uid');
const leakedFeed = (feed.body?.rows || []).filter((r) => 'gameUid' in r || 'game_uid' in r);
check('列表行里没有 gameUid 字段', leakedFeed.length === 0, `${leakedFeed.length} 行泄漏`);

const json = JSON.stringify(feed.body || {});
const uidPattern = /"(gameUid|game_uid)"\s*:\s*"[^"]+"/;
check('整个列表响应里没有非空的 gameUid', !uidPattern.test(json));

head('3. 只列已结算的行');
const methods = new Set(['mode-id', 'trophy-delta']);
const bad = (feed.body?.rows || []).filter((r) => r.detectMethod && !methods.has(r.detectMethod));
check('没有 pending / unattributed 行', bad.length === 0, `${bad.length} 行`);

head('4. 定级局 delta 是 null');
// Walking only the first page can silently skip every placement row, which is
// exactly what happened on the first run: 0 sampled, assertion vacuously true.
// Scan the whole archive, then assert that placements were actually seen.
const allRows = [];
const pageSize = 100;
for (let page = 1; page <= 20; page += 1) {
  const chunk = await get(`/api/tourney/matches?page=${page}&pageSize=${pageSize}`);
  const rows = chunk.body?.rows || [];
  allRows.push(...rows);
  if (rows.length < pageSize) break;
}
const placementRows = allRows.filter((r) => r.isPlacement);
check('全量扫描真的扫到了定级行', placementRows.length > 0, `${placementRows.length} 个`);
check(
  '定级行的 eloDelta 一律为 null',
  placementRows.every((r) => r.eloDelta === null),
  `${placementRows.length} 个定级行`
);
check('全量扫描条数 = total', allRows.length === feed.body?.total, `${allRows.length} vs ${feed.body?.total}`);

const leakedAll = allRows.filter((r) => 'gameUid' in r);
check('全量行里没有 gameUid 字段', leakedAll.length === 0, `${leakedAll.length} 行`);

head('5. 排序');
const ts = (feed.body?.rows || []).map((r) => new Date(r.playedAt).getTime());
const descending = ts.every((t, i) => i === 0 || ts[i - 1] >= t);
check('按时间倒序', descending);

head('6. 筛选');
const one = (feed.body?.rows || [])[0];
if (one) {
  const filtered = await get(`/api/tourney/matches?pageSize=50&username=${encodeURIComponent(one.username)}`);
  check('按用户名筛选后 200', filtered.status === 200);
  check(
    '筛选结果里只有这个人',
    (filtered.body?.rows || []).every((r) => r.username === one.username)
  );
  check('筛选后的 total 不超过总数', filtered.body?.total <= feed.body.total);
}

head('6b. 佩戴的装饰跟着行一起下发');

// 装饰要在比赛流上出现（DECORATION F4 的最后一块）。
// 没有装饰的玩家允许 title/glow 为 null，但字段必须存在 —— 前端据此判断，
// 缺字段会让 PlayerIdentity 拿到 undefined，虽然不崩，但类型契约就不成立了。
const rowKeys = (feed.body?.rows || []).map((r) => Object.keys(r));
check(
  '每行都有 title / glow 字段',
  rowKeys.length > 0 && rowKeys.every((k) => k.includes('title') && k.includes('glow')),
  `${rowKeys.length} 行`
);
const wornRows = (feed.body?.rows || []).filter((r) => r.title || r.glow);
check(
  '至少有一行带装饰（否则这条断言是空真）',
  wornRows.length > 0 || (feed.body?.rows || []).length === 0,
  `${wornRows.length} / ${(feed.body?.rows || []).length}`
);
check(
  '装饰形状是 {key,name,rarity}',
  wornRows.every((r) =>
    [r.title, r.glow].filter(Boolean).every((it) => 'key' in it && 'name' in it && 'rarity' in it)
  ),
  wornRows.slice(0, 2).map((r) => `${r.username}:${r.title?.name || '-'}/${r.glow?.name || '-'}`).join(' ')
);
// 同一个人出现在多行时，装饰必须一致（批量查询按 user_id 取，不该逐行漂移）
const byUser = new Map();
for (const r of feed.body?.rows || []) {
  const sig = `${r.title?.key || ''}|${r.glow?.key || ''}`;
  if (byUser.has(r.username) && byUser.get(r.username) !== sig) {
    check(`${r.username} 多行装饰一致`, false, `${byUser.get(r.username)} vs ${sig}`);
  }
  byUser.set(r.username, sig);
}
check('同一玩家多行装饰一致', true, `${byUser.size} 个不同玩家`);

head('7. 单场');
if (one) {
  const single = await get(`/api/tourney/matches/${one.id}`);
  check('200', single.status === 200);
  check('字段与列表一致（id/username/playedAt）',
    single.body?.match?.id === one.id &&
    single.body?.match?.username === one.username &&
    single.body?.match?.playedAt === one.playedAt);
  check('单场也不带 gameUid', single.body?.match && !Object.prototype.hasOwnProperty.call(single.body.match, 'gameUid') || single.body?.match?.gameUid === null);
}

head('8. 不存在的比赛');
const missing = await get('/api/tourney/matches/99999999');
check('返回 404', missing.status === 404, `得到 ${missing.status}`);

console.log(`\n──────── ${pass} passed, ${fail} failed ────────`);
process.exit(fail ? 1 : 0);
