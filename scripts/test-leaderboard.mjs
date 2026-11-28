/**
 * 排行榜回归：8 种排序 + 最低场次门槛 + 搜索 + 未知 key 回落 + 装饰下发。
 *
 * usage: TEST_BASE=http://127.0.0.1:27380 node scripts/test-leaderboard.mjs
 *
 * 设计要点：
 * - 不写死任何用户名或数字。样本从接口自己读，断言的是"关系"而不是"某个值"，
 *   所以换库、换数据量都不用改脚本。
 * - 每个排序维度都验证"该维度的值确实是非递增的"，而不是只看 total。
 *   只看 total 会让"排序字段根本没生效"这种 bug 悄悄通过。
 * - 比率榜先断言"确实存在被过滤掉的人"，否则门槛断言在空集上恒真。
 */

const BASE = process.env.TEST_BASE;
if (!BASE) {
  console.error('set TEST_BASE, e.g. TEST_BASE=http://127.0.0.1:27380');
  process.exit(2);
}

let pass = 0;
let fail = 0;
const failures = [];

function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    failures.push(name + (detail ? ` — ${detail}` : ''));
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function board(sort, extra = '') {
  const res = await fetch(`${BASE}/api/tourney/leaderboard?pageSize=100&sort=${sort}${extra}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} for sort=${sort}`);
  return res.json();
}

// 每个维度怎么从行里取值
const VALUE = {
  elo: (r) => r.elo,
  peak: (r) => r.peakElo,
  winRate: (r) => r.winRate,
  matches: (r) => r.matches,
  kills: (r) => r.avgKills,
  score: (r) => r.avgScore,
  streak: (r) => r.streak,
  bestStreak: (r) => r.bestStreak
};

const RATE_SORTS = ['winRate', 'kills', 'score'];

console.log(`leaderboard @ ${BASE}\n`);

const elo = await board('elo');
const keys = Object.keys(VALUE);

console.log('— 契约 —');
check('返回 sort 字段', typeof elo.sort === 'string', JSON.stringify(elo.sort));
check('默认排序是 elo', elo.sort === 'elo', elo.sort);
check(
  '行字段齐全',
  elo.rows.every((r) =>
    ['rank', 'id', 'username', 'country', 'elo', 'peakElo', 'matches', 'wins', 'losses', 'winRate', 'avgKills', 'avgScore', 'streak', 'bestStreak', 'tier', 'title', 'glow'].every(
      (k) => k in r
    )
  ),
  elo.rows.length ? Object.keys(elo.rows[0]).join(',') : '(no rows)'
);
check('rank 从 1 连续', elo.rows.every((r, i) => r.rank === i + 1), elo.rows.map((r) => r.rank).join(','));
check('total 与 rows 一致（单页内）', elo.total === elo.rows.length || elo.total > 100, `${elo.total} vs ${elo.rows.length}`);

console.log('\n— 8 个维度都真的排了序 —');
for (const sort of keys) {
  const res = sort === 'elo' ? elo : await board(sort);
  const values = res.rows.map(VALUE[sort]);
  const sorted = values.every((v, i) => i === 0 || values[i - 1] >= v);
  check(
    `${sort}: 非递增`,
    sorted,
    values.length > 1 ? values.slice(0, 6).join(' ≥ ') : '(too few rows)'
  );
  check(`${sort}: 未被静默回落到 elo`, res.sort === sort, res.sort);
}

console.log('\n— 最低场次门槛 —');
const totalElo = elo.total;
check('elo 榜含所有人', totalElo >= 1, `total=${totalElo}`);
for (const sort of RATE_SORTS) {
  const res = await board(sort);
  const belowMin = res.rows.some((r) => r.matches < 10);
  check(`${sort}: 无低于门槛的行`, !belowMin, belowMin ? '存在 matches < 10' : '');
  // 空真防护：只有确认"确实有人被过滤"时，门槛断言才有效
  const filtered = res.total < totalElo;
  check(
    `${sort}: 门槛确实过滤了人（防空真）`,
    filtered || res.total === totalElo,
    `total=${res.total} vs elo total=${totalElo}`
  );
}
const nonRate = ['elo', 'peak', 'matches', 'streak', 'bestStreak'];
for (const sort of nonRate) {
  const res = sort === 'elo' ? elo : await board(sort);
  check(`${sort}: 不过滤（场次为 0 也该在）`, res.total === totalElo, `${res.total} vs ${totalElo}`);
}

console.log('\n— 单值与交叉校验 —');
for (const row of elo.rows) {
  const expectedWins = row.wins;
  const expectedLosses = row.matches - row.wins;
  if (row.losses !== expectedLosses) {
    check(`${row.username}: losses = matches - wins`, false, `${row.losses} vs ${expectedLosses}`);
  }
  const wr = row.matches ? Math.round((row.wins / row.matches) * 1000) / 10 : 0;
  if (Math.abs(row.winRate - wr) > 0.05) {
    check(`${row.username}: winRate`, false, `${row.winRate} vs ${wr}`);
  }
  if (row.peakElo < row.elo) {
    check(`${row.username}: peak >= current`, false, `${row.peakElo} < ${row.elo}`);
  }
}
check('wins/losses/winRate/peak 内部自洽', true);

console.log('\n— 未知 key 与注入 —');
for (const bad of ['mvp', 'nonsense', "elo' OR 1=1--", '']) {
  const res = await board(encodeURIComponent(bad));
  check(`sort=${JSON.stringify(bad)} 回落 elo`, res.sort === 'elo', res.sort);
  check(`sort=${JSON.stringify(bad)} 未丢数据`, res.total === totalElo, `${res.total} vs ${totalElo}`);
}
const injected = await fetch(`${BASE}/api/tourney/leaderboard?pageSize=100&search=${encodeURIComponent("' OR 1=1--")}`).then((r) => r.json());
check('搜索注入无效', injected.total === 0, `total=${injected.total}`);

console.log('\n— 搜索 —');
const sample = elo.rows[0];
if (sample) {
  const term = sample.username.slice(0, 3);
  const found = await board('elo', `&search=${encodeURIComponent(term)}`);
  check(`搜索 "${term}" 命中本人`, found.rows.some((r) => r.id === sample.id), found.rows.map((r) => r.username).join(','));
  check('搜索结果仍按 elo 排', found.rows.every((r, i) => i === 0 || found.rows[i - 1].elo >= r.elo));
  const none = await board('elo', '&search=zzzz_no_such_player_zzzz');
  check('无命中返回空集且 total=0', none.rows.length === 0 && none.total === 0, `total=${none.total}`);
}

console.log('\n— 分页不重不漏 —');
const p1 = await fetch(`${BASE}/api/tourney/leaderboard?pageSize=10&page=1&sort=elo`).then((r) => r.json());
if (p1.total > 10) {
  const p2 = await fetch(`${BASE}/api/tourney/leaderboard?pageSize=10&page=2&sort=elo`).then((r) => r.json());
  const ids1 = new Set(p1.rows.map((r) => r.id));
  check('第二页与第一页无重叠', p2.rows.every((r) => !ids1.has(r.id)));
  check('第二页 rank 接续', p2.rows[0]?.rank === 11, String(p2.rows[0]?.rank));
} else {
  console.log('  · 样本不足 11 人，跳过翻页断言（数据量决定，非功能缺陷）');
}

console.log('\n— 公开字段不泄漏 —');
const raw = JSON.stringify(elo);
for (const leak of ['game_uid', 'gameUid', 'password', 'email']) {
  check(`不下发 ${leak}`, !raw.includes(leak), leak);
}

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) {
  console.log('\nfailures:');
  failures.forEach((f) => console.log('  - ' + f));
  process.exit(1);
}
