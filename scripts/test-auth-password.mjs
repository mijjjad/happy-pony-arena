/**
 * Change-password end-to-end test.
 * Runs against the TEST server only (default http://127.0.0.1:27312). Refuses the production port.
 *   node scripts/test-auth-password.mjs
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:27312';

if (/:27311\b/.test(BASE)) {
  console.error('Refusing to run against production (27311). Use the test server.');
  process.exit(1);
}

let pass = 0;
let fail = 0;
function check(name, ok, extra = '') {
  if (ok) {
    pass += 1;
    console.log(`  PASS  ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL  ${name} ${extra}`);
  }
}

let cookie = '';
async function call(path, { method = 'GET', body, useCookie = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (useCookie && cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  for (const c of setCookie) {
    if (c.startsWith('hpa_token=')) cookie = c.split(';')[0];
  }
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

const suffix = String(Date.now()).slice(-8);
const username = `apitesty${suffix}`;
const email = `${username}@test.local`;
const original = 'StartPass123';
const updated = 'BrandNew456';

console.log(`\nChange-password test against ${BASE}\n`);

const reg = await call('/api/auth/register', {
  method: 'POST',
  useCookie: false,
  body: { username, email, password: original, country: 'US' }
});
check('注册测试账号', reg.status === 200 || reg.status === 201, `status=${reg.status} ${JSON.stringify(reg.json)}`);

const bad = await call('/api/auth/change-password', {
  method: 'POST',
  useCookie: false,
  body: { currentPassword: original, newPassword: updated }
});
check('未登录时拒绝改密码 (401)', bad.status === 401, `status=${bad.status}`);

const wrongCur = await call('/api/auth/change-password', {
  method: 'POST',
  body: { currentPassword: 'TotallyWrong999', newPassword: updated }
});
check('当前密码错误时拒绝 (403)', wrongCur.status === 403, `status=${wrongCur.status}`);

const tooShort = await call('/api/auth/change-password', {
  method: 'POST',
  body: { currentPassword: original, newPassword: 'short' }
});
check('新密码过短时拒绝 (400)', tooShort.status === 400, `status=${tooShort.status}`);

const same = await call('/api/auth/change-password', {
  method: 'POST',
  body: { currentPassword: original, newPassword: original }
});
check('新旧密码相同时拒绝 (400)', same.status === 400, `status=${same.status}`);

const missing = await call('/api/auth/change-password', {
  method: 'POST',
  body: { newPassword: updated }
});
check('缺当前密码时拒绝 (400)', missing.status === 400, `status=${missing.status}`);

const okChange = await call('/api/auth/change-password', {
  method: 'POST',
  body: { currentPassword: original, newPassword: updated }
});
check('正确改密码成功 (200)', okChange.status === 200, `status=${okChange.status} ${JSON.stringify(okChange.json)}`);

const stillSignedIn = await call('/api/auth/me');
check('改密码后仍保持登录', stillSignedIn.status === 200 && stillSignedIn.json?.user?.username === username);

cookie = '';
const oldLogin = await call('/api/auth/login', {
  method: 'POST',
  useCookie: false,
  body: { identifier: username, password: original }
});
check('旧密码已失效 (401)', oldLogin.status === 401, `status=${oldLogin.status}`);

cookie = '';
const newLogin = await call('/api/auth/login', {
  method: 'POST',
  useCookie: false,
  body: { identifier: username, password: updated }
});
check('新密码可登录 (200)', newLogin.status === 200, `status=${newLogin.status}`);

console.log(`\n──────── ${pass} passed, ${fail} failed ────────`);
console.log(`测试账号（需清理）: ${username}`);
process.exit(fail ? 1 : 0);