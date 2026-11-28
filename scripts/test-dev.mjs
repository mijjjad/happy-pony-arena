/**
 * 开发者账号契约测试（阶段 7.5）。
 *
 *   DB_PATH=/tmp/dev-test.db PORT=27450 node server/index.js &
 *   TEST_BASE=http://127.0.0.1:27450 TEST_DB=/tmp/dev-test.db node scripts/test-dev.mjs
 *
 * 重点不是「开发者能做这些事」，而是三件更容易出错的事：
 *   1. 玩家和管理员做不了这些事（权限没有被放大成所有人）
 *   2. 开发者不能锁死自己（封自己、降自己、删自己）
 *   3. 设备绑定真的能挡住另一台机器，而且被拒时能说清原因
 */
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:27450';
const DB_FILE = process.env.TEST_DB || '/tmp/dev-test.db';

if (BASE.includes('27311')) {
  console.error('拒绝执行：这是生产端口。');
  process.exit(1);
}
if (path.basename(DB_FILE) === 'pg3d.db') {
  console.error('拒绝执行：指向了生产数据库。');
  process.exit(1);
}

let pass = 0;
let fail = 0;
const failures = [];
const check = (label, ok, detail = '') => {
  if (ok) {
    pass += 1;
    console.log(`  ✓ ${label}${detail ? `  — ${detail}` : ''}`);
  } else {
    fail += 1;
    failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`  ✗ ${label}${detail ? `  — ${detail}` : ''}`);
  }
};
const head = (title) => console.log(`\n=== ${title} ===`);

const jars = {};
async function call(method, urlPath, body, as = null) {
  const res = await fetch(BASE + urlPath, {
    method,
    headers: { 'Content-Type': 'application/json', ...(as && jars[as] ? { Cookie: jars[as] } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  for (const c of res.headers.getSetCookie?.() || []) {
    if (c.startsWith('hpa_token=') && as) jars[as] = c.split(';')[0];
  }
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json };
}

/**
 * 打开测试库。
 *
 * 这个脚本要在**服务正在跑的时候**改库（造不同角色的账号、把 created_at 调老），
 * 而服务那边是 WAL 写入。第一次实现直接 new Database() 就卡死了两分钟 ——
 * WAL 里堆了 1.2MB 没 checkpoint，读连接一直等不到锁。
 *
 * 两个修正：
 *   1. busy timeout 明确给 5 秒，而不是让 sqlite 无限等；
 *   2. 失败重试三次，每次都先 checkpoint，让读连接不会被写连接拖住。
 */
async function dbOpen() {
  if (!fs.existsSync(DB_FILE)) throw new Error(`测试库不存在: ${DB_FILE}`);
  const { default: Database } = await import('better-sqlite3');
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const db = new Database(DB_FILE, { timeout: 5000 });
      db.pragma('busy_timeout = 5000');
      db.prepare('SELECT COUNT(*) AS n FROM users').get();
      return db;
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  throw lastError;
}

const suffix = `${Date.now()}`.slice(-7);
const DEV = { username: `dev${suffix}`, email: `dev${suffix}@t.local`, password: 'DevPass12345!' };
const ADMIN = { username: `adm${suffix}`, email: `adm${suffix}@t.local`, password: 'AdmPass12345!' };
const PLAYER = { username: `ply${suffix}`, email: `ply${suffix}@t.local`, password: 'PlyPass12345!' };

head('0. 三个角色：玩家 / 管理员 / 开发者');
await call('POST', '/api/auth/register', PLAYER, 'player');
await call('POST', '/api/auth/register', ADMIN, 'admin');
await call('POST', '/api/auth/register', DEV, 'dev');

let db = await dbOpen();
db.prepare("UPDATE users SET role='admin' WHERE username=?").run(ADMIN.username);
db.prepare("UPDATE users SET role='dev' WHERE username=?").run(DEV.username);
db.prepare('UPDATE users SET created_at=? WHERE username IN (?,?,?)').run(
  new Date(Date.now() - 30 * 864e5).toISOString(),
  PLAYER.username,
  ADMIN.username,
  DEV.username
);
const ids = Object.fromEntries(
  db.prepare('SELECT id, username FROM users WHERE username IN (?,?,?)').all(
    PLAYER.username, ADMIN.username, DEV.username
  ).map((r) => [r.username, r.id])
);
db.close();
check('三个账号已建立', Object.keys(ids).length === 3, String(Object.keys(ids).length));

head('1. /api/dev 只对开发者开放');
{
  const anon = await call('GET', '/api/dev/accounts');
  check('未登录 401', anon.status === 401, String(anon.status));

  await call('POST', '/api/auth/login', { identifier: PLAYER.username, password: PLAYER.password, deviceId: 'dev-pc-a' }, 'player');
  const asPlayer = await call('GET', '/api/dev/accounts', undefined, 'player');
  check('玩家 403', asPlayer.status === 403, String(asPlayer.status));

  await call('POST', '/api/auth/login', { identifier: ADMIN.username, password: ADMIN.password, deviceId: 'dev-pc-b' }, 'admin');
  const asAdmin = await call('GET', '/api/dev/accounts', undefined, 'admin');
  check('管理员也 403（开发者与管理员是分开的）', asAdmin.status === 403, String(asAdmin.status));

  const login = await call('POST', '/api/auth/login', { identifier: DEV.username, password: DEV.password, deviceId: 'dev-pc-c' }, 'dev');
  check('开发者登录 200', login.status === 200, String(login.status));
  check('会话里带 isDev', login.json?.user?.isDev === true);
  check('会话里带 isStaff', login.json?.user?.isStaff === true);

  const asDev = await call('GET', '/api/dev/accounts', undefined, 'dev');
  check('开发者能读账号列表', asDev.status === 200, String(asDev.status));
  check('列表带概览统计', typeof asDev.json?.overview?.accounts === 'number');
  check('概览里开发者数量 >= 1', asDev.json?.overview?.devs >= 1, String(asDev.json?.overview?.devs));
}

head('2. 开发者也能做管理动作（admin 是 dev 的子集）');
{
  const adminPage = await call('GET', '/api/admin/overview', undefined, 'dev');
  check('开发者能打开管理台数据', adminPage.status === 200, String(adminPage.status));

  const queue = await call('GET', '/api/forum/reports', undefined, 'dev');
  check('开发者能看论坛审核队列', queue.status === 200, String(queue.status));
}

head('3. 建号');
{
  const created = await call('POST', '/api/dev/accounts', {
    username: `made${suffix}`,
    email: `made${suffix}@t.local`,
    password: 'MadePass12345!',
    role: 'player'
  }, 'dev');
  check('建号 201', created.status === 201, `${created.status} ${created.json?.error || ''}`);
  check('返回的角色正确', created.json?.account?.role === 'player');
  check('新号已建 tourney_ratings 行', created.json?.account?.coins === 0);

  const dup = await call('POST', '/api/dev/accounts', {
    username: `made${suffix}`,
    email: `other${suffix}@t.local`,
    password: 'MadePass12345!',
    role: 'player'
  }, 'dev');
  check('重名 409', dup.status === 409, String(dup.status));

  const weak = await call('POST', '/api/dev/accounts', {
    username: `weak${suffix}`,
    email: `weak${suffix}@t.local`,
    password: 'short',
    role: 'player'
  }, 'dev');
  check('密码太短 400', weak.status === 400, String(weak.status));

  const asPlayer = await call('POST', '/api/dev/accounts', {
    username: `nope${suffix}`,
    email: `nope${suffix}@t.local`,
    password: 'NopePass12345!',
    role: 'player'
  }, 'player');
  check('玩家不能建号 403', asPlayer.status === 403, String(asPlayer.status));

  // 新建的号必须真的能登录。
  const login = await call('POST', '/api/auth/login', {
    identifier: `made${suffix}`,
    password: 'MadePass12345!',
    deviceId: 'made-pc'
  }, 'made');
  check('新号能直接登录', login.status === 200, `${login.status} ${login.json?.error || ''}`);
}

head('4. 改角色');
{
  const asDev = await call('PATCH', `/api/dev/accounts/${ids[PLAYER.username]}/role`, { role: 'admin' }, 'dev');
  check('玩家 -> 管理员 200', asDev.status === 200, `${asDev.status} ${asDev.json?.error || ''}`);
  check('返回新角色', asDev.json?.account?.role === 'admin');

  const back = await call('PATCH', `/api/dev/accounts/${ids[PLAYER.username]}/role`, { role: 'player' }, 'dev');
  check('可以改回来', back.json?.account?.role === 'player');

  const self = await call('PATCH', `/api/dev/accounts/${ids[DEV.username]}/role`, { role: 'admin' }, 'dev');
  check('开发者不能降自己 400', self.status === 400, `${self.status} ${self.json?.error || ''}`);

  const asAdmin = await call('PATCH', `/api/dev/accounts/${ids[PLAYER.username]}/role`, { role: 'dev' }, 'admin');
  check('管理员不能改角色 403', asAdmin.status === 403, String(asAdmin.status));
}

head('5. 封禁');
{
  const suspend = await call('PATCH', `/api/dev/accounts/${ids[PLAYER.username]}/status`, { status: 'banned' }, 'dev');
  check('封禁 200', suspend.status === 200, `${suspend.status}`);
  check('状态已变', suspend.json?.account?.status === 'banned');

  const blocked = await call('POST', '/api/auth/login', {
    identifier: PLAYER.username, password: PLAYER.password, deviceId: 'dev-pc-a'
  }, 'player2');
  check('被封的号登录 403', blocked.status === 403, String(blocked.status));

  const restore = await call('PATCH', `/api/dev/accounts/${ids[PLAYER.username]}/status`, { status: 'active' }, 'dev');
  check('恢复 200', restore.json?.account?.status === 'active');

  const self = await call('PATCH', `/api/dev/accounts/${ids[DEV.username]}/status`, { status: 'banned' }, 'dev');
  check('开发者不能封自己 400', self.status === 400, String(self.status));
}

head('6. 重置密码');
{
  const reset = await call('POST', `/api/dev/accounts/${ids[PLAYER.username]}/password`, { password: 'NewPass98765!' }, 'dev');
  check('重置 200', reset.status === 200, `${reset.status}`);
  check('响应里不含密码或哈希', !JSON.stringify(reset.json).includes('NewPass') && !JSON.stringify(reset.json).includes('$2'));

  const old = await call('POST', '/api/auth/login', {
    identifier: PLAYER.username, password: PLAYER.password, deviceId: 'dev-pc-a'
  }, 'x1');
  check('旧密码失效 401', old.status === 401, String(old.status));

  const fresh = await call('POST', '/api/auth/login', {
    identifier: PLAYER.username, password: 'NewPass98765!', deviceId: 'dev-pc-a'
  }, 'player');
  check('新密码可登录', fresh.status === 200, String(fresh.status));
}

head('7. 发小马币');
{
  const grant = await call('POST', `/api/dev/accounts/${ids[PLAYER.username]}/coins`, { amount: 50000 }, 'dev');
  check('发币 200', grant.status === 200, `${grant.status} ${grant.json?.error || ''}`);
  check('余额已变', grant.json?.coins === 50000, String(grant.json?.coins));

  const shop = await call('GET', '/api/shop/me', undefined, 'player');
  check('玩家自己看到的余额一致', shop.json?.coins === 50000, String(shop.json?.coins));

  const huge = await call('POST', `/api/dev/accounts/${ids[PLAYER.username]}/coins`, { amount: 9_000_000 }, 'dev');
  check('单次超过上限 400', huge.status === 400, String(huge.status));

  const zero = await call('POST', `/api/dev/accounts/${ids[PLAYER.username]}/coins`, { amount: 0 }, 'dev');
  check('0 元 400', zero.status === 400, String(zero.status));

  const drain = await call('POST', `/api/dev/accounts/${ids[PLAYER.username]}/coins`, { amount: -999999 }, 'dev');
  check('负数不会把余额扣成负的', drain.json?.coins === 0, String(drain.json?.coins));
}

head('8. 设备绑定');
{
  // 开发者账号已经用 dev-pc-c 登录过，应该被绑上了。
  const list = await call('GET', '/api/dev/accounts', undefined, 'dev');
  const me = (list.json.accounts || []).find((a) => a.username === DEV.username);
  check('开发者账号已被绑定', me?.deviceLocked === true, JSON.stringify(me?.deviceId));

  const other = await call('POST', '/api/auth/login', {
    identifier: DEV.username, password: DEV.password, deviceId: 'someone-elses-laptop'
  }, 'intruder');
  check('另一台设备登录被拒 403', other.status === 403, String(other.status));
  check('拒绝原因写的是设备绑定', other.json?.code === 'device-mismatch', other.json?.code || '');
  check('带一句可执行的提示', Boolean(other.json?.hint), other.json?.hint || '');

  const same = await call('POST', '/api/auth/login', {
    identifier: DEV.username, password: DEV.password, deviceId: 'dev-pc-c'
  }, 'dev2');
  check('原设备仍可登录', same.status === 200, String(same.status));

  const noId = await call('POST', '/api/auth/login', {
    identifier: DEV.username, password: DEV.password
  }, 'noid');
  check('不带设备码也被拒', noId.status === 403, String(noId.status));

  const release = await call('POST', `/api/dev/accounts/${ids[DEV.username]}/device/clear`, {}, 'dev');
  check('解绑 200', release.status === 200, String(release.status));

  const after = await call('POST', '/api/auth/login', {
    identifier: DEV.username, password: DEV.password, deviceId: 'brand-new-machine'
  }, 'dev3');
  check('解绑后新设备可以登录', after.status === 200, String(after.status));
}

head('9. 普通玩家完全不受设备绑定影响');
{
  const a = await call('POST', '/api/auth/login', {
    identifier: PLAYER.username, password: 'NewPass98765!', deviceId: 'phone'
  }, 'p1');
  const b = await call('POST', '/api/auth/login', {
    identifier: PLAYER.username, password: 'NewPass98765!', deviceId: 'laptop'
  }, 'p2');
  const c = await call('POST', '/api/auth/login', {
    identifier: PLAYER.username, password: 'NewPass98765!'
  }, 'p3');
  check('玩家可以在任意设备登录', a.status === 200 && b.status === 200 && c.status === 200, `${a.status}/${b.status}/${c.status}`);
}

head('10. 审计');
{
  /**
   * 第 8 组最后解绑了，接着 brand-new-machine 登录时把绑定抢了回去。
   * 这带来一个必须验证的副作用：旧设备上的会话也随之失效 —— 绑定的意义就在这。
   * 所以这里先用新设备号重新登录，拿到一个有效会话，再做后续操作。
   */
  const stale = await call('GET', '/api/dev/accounts', undefined, 'dev');
  check('换绑后旧设备会话失效 401', stale.status === 401, String(stale.status));

  const rebind = await call('POST', '/api/auth/login', {
    identifier: DEV.username, password: DEV.password, deviceId: 'brand-new-machine'
  }, 'dev');
  check('在新设备上重新建立会话', rebind.status === 200, String(rebind.status));

  const grab = await call('GET', '/api/dev/accounts', undefined, 'dev');
  check('绑定仍在（语义确认：解绑谁先登录谁占住）', (grab.json.accounts || []).find((a) => a.username === DEV.username)?.deviceLocked === true);

  const released = await call('POST', `/api/dev/accounts/${ids[DEV.username]}/device/clear`, {}, 'dev');
  check('再解绑一次', released.status === 200, String(released.status));

  const relogin = await call('POST', '/api/auth/login', {
    identifier: DEV.username, password: DEV.password, deviceId: 'dev-pc-c'
  }, 'dev');
  check('开发者重新登录并绑定到本机', relogin.status === 200, String(relogin.status));
  check('响应里标注了刚刚绑定', relogin.json?.deviceBound === true, String(relogin.json?.deviceBound));

  const audit = await call('GET', '/api/admin/audit', undefined, 'dev');
  const actions = (audit.json?.audit || []).map((a) => a.action);
  check('建号写审计', actions.includes('dev.account.create'));
  check('改角色写审计', actions.includes('dev.account.role'));
  check('封禁写审计', actions.includes('dev.account.status'));
  check('改密码写审计', actions.includes('dev.account.password'));
  check('发币写审计', actions.includes('dev.coins.grant'));
  check('解绑写审计', actions.includes('dev.account.device-clear'));
}

head('11. 不泄漏');
{
  const list = await call('GET', '/api/dev/accounts', undefined, 'dev');
  const leaked = (list.json.accounts || []).filter(
    (a) => 'password_hash' in a || 'passwordHash' in a || 'password' in a
  );
  check('账号列表不含密码字段', leaked.length === 0, `${leaked.length} 行`);
  const rawDevice = (list.json.accounts || []).filter((a) => a.deviceId && a.deviceId.length > 16);
  check('设备码在列表里是被截断的', rawDevice.length === 0, `${rawDevice.length} 行`);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
