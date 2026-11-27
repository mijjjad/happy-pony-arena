/**
 * 锦标赛 API 全链路冒烟测试（打真实 HTTP，不直接调函数）。
 *
 *   node scripts/test-tourney-api.mjs            # 默认 http://127.0.0.1:27312
 *
 * 前提：测试站已用测试库启动。绝不指向生产站。
 */
const BASE = process.env.TEST_BASE || 'http://127.0.0.1:27312';
if (BASE.includes('27311')) {
  console.error('拒绝执行：这是生产端口。');
  process.exit(1);
}

let pass = 0, fail = 0;
const check = (label, cond, detail = '') => {
  if (cond) { pass++; console.log(`  PASS  ${label}${detail ? '  — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`); }
};
const head = (t) => console.log(`\n=== ${t} ===`);

let cookie = '';
async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  for (const c of setCookie) {
    if (c.startsWith('hpa_token=')) cookie = c.split(';')[0];
  }
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const username = `apitesty${Date.now().toString().slice(-8)}`;
const UID = String(880000000 + Math.floor(Math.random() * 9999999));
let clock = 1795800000;
let po = 200;

// 实测形状：锦标赛 m=2 且 c>0；普通局 m=0 且 c=0。
const mk = (kills, score, won, modeId = 2, c = 20) => {
  clock += 300;
  return { ts: clock, modeId, c, result: won ? 1 : 2, rawP: 0, kills, score, team: 0, rows: 6, teams: [0, 1] };
};
const pl = (matches, trophies) => ({
  ok: true, reader: 1, capturedAt: clock + 30, uid: UID, playerName: 'ApiTestPony',
  gameVersion: '26.16.1', historyKey: 'slot_match_history_key_hTEST', matches,
  tournaments: [{ key: 'Leaderboard2023.GmhTournamentGlobalForGmhTournamentLocal', type: 'GmhTournamentGlobalForGmhTournamentLocal', season: 33, po: trophies, pt: clock }]
});

head('0. 服务健康');
const health = await call('GET', '/api/health');
check('健康检查 200', health.status === 200 && health.data.ok === true, health.data.service);

head('1. 注册与鉴权');
const reg = await call('POST', '/api/auth/register', { username, email: `${username}@test.local`, password: 'TestPass1234!' });
check('注册成功', reg.status === 200 || reg.status === 201, `status=${reg.status} ${reg.data.error || ''}`);
check('拿到会话 cookie', cookie.length > 0);

const anon = await fetch(BASE + '/api/tourney/me');
check('未登录访问 /me 返回 401', anon.status === 401);

head('2. 公开配置');
const cfg = await call('GET', '/api/tourney/config');
check('配置返回段位表', cfg.data.tiers?.length === 7, `${cfg.data.tiers?.length} 段`);
check('定级上限 1500', cfg.data.placementMax === 1500, `${cfg.data.placementMax}`);
check('判定方式为 modeId', cfg.data.detectMode === 'mode-id', cfg.data.detectMode);
check('配置含七套计分参数', Object.keys(cfg.data.scoring || {}).length === 7);

head('3. 首次同步建立基准');
const base = [mk(30, 1800, true)];
const r1 = await call('POST', '/api/tourney/ingest', pl(base, po));
check('首次同步 200', r1.status === 200, r1.data.error || '');
check('标记 firstSync', r1.data.firstSync === true);
check('未结算历史局', r1.data.settled?.length === 0);

head('4. 逐场结算 + 定级');
let matches = [...base];
let last = null;
for (const [k, s, w] of [[40, 2400, false], [38, 2300, true], [45, 2700, true], [36, 2100, false], [42, 2500, true]]) {
  matches = [...matches, mk(k, s, w)];
  po += 10;
  last = await call('POST', '/api/tourney/ingest', pl(matches, po));
}
check('五场后定级完成', last.data.rating?.placementDone === true);
check('定级分数在区间内', last.data.rating?.elo >= 850 && last.data.rating?.elo <= 1500, `${last.data.rating?.elo} ${last.data.rating?.tier?.name}`);
check('定级后拿到排名', last.data.rating?.rank !== null, `rank=${last.data.rating?.rank}`);
check('小马币已发放', last.data.rating?.coins > 0, `${last.data.rating?.coins} 币`);

head('5. 重复上报不重复结算');
const before = last.data.rating;
const dup = await call('POST', '/api/tourney/ingest', pl(matches, po));
check('重复上报结算 0 场', dup.data.settled?.length === 0);
check('场数不变', dup.data.rating.matches === before.matches, `${before.matches} → ${dup.data.rating.matches}`);
check('币不变', dup.data.rating.coins === before.coins);

head('6. 普通模式局不计分（即使数据很高）');
const nonTourney = [...matches, mk(70, 5000, true, 0, 0)];
const r6 = await call('POST', '/api/tourney/ingest', pl(nonTourney, po));
check('普通模式 → 不计分', r6.data.settled?.length === 0 && r6.data.result === 'no-tournament-mode', r6.data.result);

head('6b. 锦标赛输局 + 奖杯零增量 → 仍须计分（真实回归）');
const lossMatch = mk(23, 1305, false, 2, 10);
const withLoss = [...nonTourney, lossMatch];
const r6b = await call('POST', '/api/tourney/ingest', pl(withLoss, po));
check('输局被结算', r6b.data.settled?.length === 1, `settled=${r6b.data.settled?.length}`);
check('奖杯增量确为 0', r6b.data.trophyDelta === 0, `${r6b.data.trophyDelta}`);
check('场数 +1', r6b.data.rating?.matches === 6, `${r6b.data.rating?.matches}`);
matches = withLoss;

head('7. 个人档案与历史');
const meRes = await call('GET', '/api/tourney/me');
check('/me 返回档案', meRes.data.profile?.matches === 6, `${meRes.data.profile?.matches} 场`);
check('/me 返回绑定账号', meRes.data.account?.gameUid === UID, meRes.data.account?.gameUid);
check('/me 战绩列表含已结算与普通局留痕', meRes.data.matches?.length === 7, `${meRes.data.matches?.length}`);
check(
  '其中 6 行 mode-id 已结算、1 行普通局未计分',
  meRes.data.matches?.filter((m) => m.flag === 'not-tournament').length === 1 &&
    meRes.data.matches?.filter((m) => m.detectMethod === 'mode-id').length === 6,
  JSON.stringify(meRes.data.matches?.map((m) => m.detectMethod))
);
check('普通局不计入档案场数', meRes.data.profile?.matches === 6, `${meRes.data.profile?.matches}`);
check('/me 返回积分曲线', meRes.data.history?.length >= 1, `${meRes.data.history?.length} 点`);

head('8. 排行榜与公开档案');
const lb = await call('GET', '/api/tourney/leaderboard');
check('排行榜含测试玩家', lb.data.rows?.some((r) => r.username === username), `total=${lb.data.total}`);
const pub = await call('GET', `/api/tourney/player/${username}`);
check('公开档案可读', pub.status === 200);
check('本人查看时可见自己的 UID', pub.data.profile?.gameUid === UID);
// 关键：匿名访客不能看到任何人的游戏 UID
const anonPub = await (await fetch(BASE + `/api/tourney/player/${username}`)).json();
check('匿名访客看不到游戏 UID', anonPub.profile?.gameUid === null, String(anonPub.profile?.gameUid));

head('9. 隐私：上报夹带他人身份被丢弃');
const dirty = pl([...matches], po);
dirty.matches[0].opponents = [{ i: '123456', n: 'SomeOtherPlayer' }];
await call('POST', '/api/tourney/ingest', dirty);
const after = await call('GET', '/api/tourney/me');
check('他人昵称未出现在任何返回里', JSON.stringify(after.data).includes('SomeOtherPlayer') === false);

head('10. 一个 UID 不能绑两个账号');
const other = `apitesty2${Date.now().toString().slice(-7)}`;
const savedCookie = cookie;
cookie = '';
await call('POST', '/api/auth/register', { username: other, email: `${other}@test.local`, password: 'TestPass1234!' });
const clash = await call('POST', '/api/tourney/ingest', pl([mk(10, 500, true)], 500));
check('重复绑定返回 409', clash.status === 409, `status=${clash.status} ${clash.data.error || ''}`);
cookie = savedCookie;

console.log(`\n──────── ${pass} passed, ${fail} failed ────────`);
console.log(`测试账号（需清理）: ${username} / ${other}  UID=${UID}\n`);
process.exit(fail ? 1 : 0);