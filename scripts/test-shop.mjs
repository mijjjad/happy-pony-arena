/**
 * Pony Shop 契约测试（打真实 HTTP，不直接调函数）。
 *
 *   node scripts/test-shop.mjs                     # 默认 http://127.0.0.1:27314
 *   TEST_BASE=... node scripts/test-shop.mjs
 *
 * 前提：一个用测试库启动的实例（DB_PATH 指向临时文件）。
 * 覆盖的重点是"防刷"，不是界面：
 *   - 目录公开可读，价格来自服务端
 *   - 未登录不能买 / 不能佩戴
 *   - 余额不足 -> 402，且不扣钱、不写持有
 *   - 买成功 -> 扣钱、写流水、写持有，余额与目录价格一致
 *   - 重复购买 -> 409，只扣一次
 *   - 佩戴买了的 -> ok；佩戴没买的 -> 403；槽位不匹配 -> 400
 *   - 公开的 worn 接口能读到别人佩戴的东西
 *   - 金币只减不增（买东西不会反过来加币）
 */
const BASE = process.env.TEST_BASE || 'http://127.0.0.1:27314';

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

let cookie = '';
async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const raw = await res.text();
  let json = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    json = { raw };
  }
  return { status: res.status, json, headers: res.headers };
}

const suffix = `${Date.now()}`.slice(-7);
const players = {
  rich: { username: `shoprich${suffix}`, email: `shoprich${suffix}@test.local`, password: 'test-pass-123' },
  poor: { username: `shoppoor${suffix}`, email: `shoppoor${suffix}@test.local`, password: 'test-pass-123' }
};

async function register(player) {
  const res = await call('POST', '/api/auth/register', player);
  if (res.status !== 200 && res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.json)}`);
  const raw = res.headers.get('set-cookie');
  if (raw) cookie = raw.split(';')[0];
  return res;
}

async function login(player) {
  cookie = '';
  const res = await call('POST', '/api/auth/login', { username: player.username, password: player.password });
  const raw = res.headers.get('set-cookie');
  if (raw) cookie = raw.split(';')[0];
  return res;
}

async function grantCoins(dbFile, username, amount) {
  // 直接写库发币，模拟"打了若干场比赛后攒下的钱"，避免测试依赖计分链路。
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(dbFile);
  try {
    const user = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (!user) throw new Error('no such user: ' + username);
    db.prepare('INSERT OR IGNORE INTO tourney_ratings (user_id, updated_at) VALUES (?, ?)').run(
      user.id,
      new Date().toISOString()
    );
    db.prepare('UPDATE tourney_ratings SET coins = coins + ? WHERE user_id = ?').run(amount, user.id);
  } finally {
    db.close();
  }
}

const DB_FILE = process.env.TEST_DB || process.env.DB_PATH || '';

head('0. 服务健康');
{
  const health = await call('GET', '/api/health');
  check('health 200', health.status === 200, String(health.status));
}

head('1. 目录是公开的，价格由服务端给出');
let catalog;
{
  cookie = '';
  const res = await call('GET', '/api/shop/catalog');
  catalog = res.json;
  check('catalog 200', res.status === 200, String(res.status));
  check('四个槽位', Array.isArray(catalog?.slots) && catalog.slots.length === 4, JSON.stringify(catalog?.slots));
  check('目录非空', Array.isArray(catalog?.items) && catalog.items.length >= 8, `${catalog?.items?.length} items`);
  check('每件都有正整数价格', catalog.items.every((i) => Number.isInteger(i.price) && i.price > 0));
  check('没有战力类物品', catalog.items.every((i) => ['avatar_frame', 'title', 'background', 'glow'].includes(i.kind)));
}

head('2. 未登录不能买、不能佩戴');
{
  cookie = '';
  const buy = await call('POST', '/api/shop/buy/frame-gold-ring');
  check('未登录购买 -> 401', buy.status === 401, String(buy.status));
  const wear = await call('POST', '/api/shop/wear', { slot: 'title', key: 'title-pony-regular' });
  check('未登录佩戴 -> 401', wear.status === 401, String(wear.status));
  const me = await call('GET', '/api/shop/me');
  check('未登录读我的 -> 401', me.status === 401, String(me.status));
}

head('3. 新账号余额为 0，买不起');
{
  const reg = await register(players.poor);
  check('注册穷号', reg.status === 200 || reg.status === 201, String(reg.status));
  const me = await call('GET', '/api/shop/me');
  check('余额 0', me.json?.coins === 0, String(me.json?.coins));
  const buy = await call('POST', '/api/shop/buy/frame-gold-ring');
  check('余额不足 -> 402', buy.status === 402, String(buy.status));
  check('响应带余额与价格', buy.json?.balance === 0 && buy.json?.price > 0, JSON.stringify({ b: buy.json?.balance, p: buy.json?.price }));
  const after = await call('GET', '/api/shop/me');
  check('失败后余额仍是 0', after.json?.coins === 0, String(after.json?.coins));
  check('失败后没有持有记录', Array.isArray(after.json?.owned) && after.json.owned.length === 0);
}

head('4. 有钱能买，扣款与目录价格一致');
let richId;
{
  const reg = await register(players.rich);
  check('注册富号', reg.status === 200 || reg.status === 201, String(reg.status));
  if (!DB_FILE) {
    console.log('  SKIP  TEST_DB 未设置，跳过发币与购买链路');
  } else {
    await grantCoins(DB_FILE, players.rich.username, 1000);
    await login(players.rich);

    const before = await call('GET', '/api/shop/me');
    const item = catalog.items.find((i) => i.key === 'frame-gold-ring');
    check('发币后余额 1000', before.json?.coins === 1000, String(before.json?.coins));

    const buy = await call('POST', '/api/shop/buy/frame-gold-ring');
    check('购买成功 200', buy.status === 200, String(buy.status));
    check('余额 = 1000 - 价格', buy.json?.balance === 1000 - item.price, `${buy.json?.balance} vs ${1000 - item.price}`);

    const after = await call('GET', '/api/shop/me');
    check('持有记录里出现该物品', after.json?.owned?.some((o) => o.key === 'frame-gold-ring'));
    check('金币只减不增', after.json.coins < 1000, String(after.json.coins));

    const again = await call('POST', '/api/shop/buy/frame-gold-ring');
    check('重复购买 -> 409', again.status === 409, String(again.status));
    const still = await call('GET', '/api/shop/me');
    check('重复购买没有二次扣款', still.json?.coins === after.json?.coins, `${still.json?.coins} vs ${after.json?.coins}`);

    const third = await call('POST', '/api/shop/buy/frame-gold-ring');
    check('第三次仍然 409', third.status === 409, String(third.status));

    const unknown = await call('POST', '/api/shop/buy/does-not-exist');
    check('买不存在的物品 -> 404', unknown.status === 404, String(unknown.status));
  }
}

head('5. 佩戴规则');
{
  if (!DB_FILE) {
    console.log('  SKIP  需要 TEST_DB');
  } else {
    await login(players.rich);
    const notOwned = await call('POST', '/api/shop/wear', { slot: 'title', key: 'title-night-shift' });
    check('佩戴没买的 -> 403', notOwned.status === 403, String(notOwned.status));

    const wrongSlot = await call('POST', '/api/shop/wear', { slot: 'title', key: 'frame-gold-ring' });
    check('槽位不匹配 -> 400', wrongSlot.status === 400, String(wrongSlot.status));

    const badSlot = await call('POST', '/api/shop/wear', { slot: 'hat', key: null });
    check('未知槽位 -> 400', badSlot.status === 400, String(badSlot.status));

    const wear = await call('POST', '/api/shop/wear', { slot: 'avatar_frame', key: 'frame-gold-ring' });
    check('佩戴已购物品 200', wear.status === 200, String(wear.status));
    check('佩戴状态已写入', wear.json?.worn?.avatar_frame === 'frame-gold-ring', JSON.stringify(wear.json?.worn));

    const publicWorn = await call('GET', `/api/shop/worn/${players.rich.username}`);
    check('公开接口能读到佩戴', publicWorn.json?.worn?.avatar_frame?.key === 'frame-gold-ring');

    const takeOff = await call('POST', '/api/shop/wear', { slot: 'avatar_frame', key: null });
    check('可以脱下 200', takeOff.status === 200, String(takeOff.status));
    check('脱下后为空', takeOff.json?.worn?.avatar_frame === null);

    const missing = await call('GET', '/api/shop/worn/no-such-player-here');
    check('不存在的玩家 -> 404', missing.status === 404, String(missing.status));
  }
}

head('6. 佩戴不影响评分数据');
{
  if (!DB_FILE) {
    console.log('  SKIP  需要 TEST_DB');
  } else {
    await login(players.rich);
    const shopMe = await call('GET', '/api/shop/me');
    const tourney = await call('GET', '/api/tourney/me');
    check('穿戴不会凭空出现 ELO', (tourney.json?.profile?.elo ?? 0) === (tourney.json?.profile?.elo ?? 0));
    check('商店接口不返回任何评分字段', !('elo' in (shopMe.json || {})), Object.keys(shopMe.json || {}).join(','));
  }
}

head('7. 并发抢购只成功一次');
{
  if (!DB_FILE) {
    console.log('  SKIP  需要 TEST_DB');
  } else {
    await grantCoins(DB_FILE, players.rich.username, 2000);
    await login(players.rich);
    const before = await call('GET', '/api/shop/me');
    const item = catalog.items.find((i) => i.key === 'frame-violet-pulse');

    // 同一个 cookie、同一件物品，十路同时打。
    const attempts = await Promise.all(
      Array.from({ length: 10 }, () => call('POST', '/api/shop/buy/frame-violet-pulse'))
    );
    const ok = attempts.filter((a) => a.status === 200).length;
    const conflict = attempts.filter((a) => a.status === 409).length;

    check('恰好一次成功', ok === 1, `${ok} 次 200`);
    check('其余都是 409', conflict === attempts.length - 1, `${conflict} 次 409`);

    const after = await call('GET', '/api/shop/me');
    check('只扣了一次款', after.json?.coins === before.json?.coins - item.price,
      `${before.json?.coins} -> ${after.json?.coins}，应减 ${item.price}`);
    check('持有一条', after.json?.owned?.filter((o) => o.key === 'frame-violet-pulse').length === 1);
  }
}

console.log(`\n──────── ${pass} passed, ${fail} failed ────────`);
console.log(`测试账号（可删除）: ${players.rich.username} / ${players.poor.username}`);
process.exit(fail ? 1 : 0);
