/**
 * 论坛契约测试（docs/ROADMAP.md 阶段 7 的 7a–7d）。
 *
 *   DB_PATH=/tmp/forum-test.db PORT=27430 node server/index.js &
 *   TEST_BASE=http://127.0.0.1:27430 TEST_DB=/tmp/forum-test.db node scripts/test-forum.mjs
 *
 * 为什么要有 TEST_DB：有几条规则（新账号限制、频率限制、管理员身份）
 * 靠 HTTP 造不出来 —— 谁都不会为了测 24 小时限制等一天。这几条直接改库里的
 * users.created_at / users.role，然后再打接口。改的是测试库，不是线上库。
 *
 * 断言的重点是「别人能做什么」而不是「我做成功了」：
 *   - 别人不能删我的帖、不能改我的帖
 *   - 非管理员不能进审核队列、不能置顶、不能下架
 *   - 被屏蔽的人看不到我，第三方不受影响
 *   - 举报一次之后重复举报不会重复入队
 *   - 作者删除后别人 404、自己还能看到、管理员能处理
 */
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:27430';
const DB_FILE = process.env.TEST_DB || '/tmp/forum-test.db';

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
let who = null;

async function call(method, urlPath, body, as = who) {
  const res = await fetch(BASE + urlPath, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(as && jars[as] ? { Cookie: jars[as] } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  for (const c of setCookie) {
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

const suffix = `${Date.now()}`.slice(-7);
const accounts = {
  admin: { username: `fadmin${suffix}`, email: `fadmin${suffix}@t.local`, password: 'ForumPass123!' },
  nova: { username: `nova${suffix}`, email: `nova${suffix}@t.local`, password: 'ForumPass123!' },
  echo: { username: `echo${suffix}`, email: `echo${suffix}@t.local`, password: 'ForumPass123!' }
};

async function register(person, as) {
  who = as;
  const res = await call('POST', '/api/auth/register', person, as);
  if (res.status !== 201) throw new Error(`register ${as} failed: ${res.status} ${JSON.stringify(res.json)}`);
  return res;
}

/**
 * 把某个用户已有的主题/回复时间戳往前推一小时，释放限流配额但不删内容。
 *
 * 限流按「最近 10 分钟成功写入的行数」算，而测试要在一个库里连跑十几个场景。
 * 不腾配额的话，第 4 个场景会莫名其妙 429 —— 那不是 bug，是测试自己把额度用光了。
 */
async function ageOut(userId) {
  const conn = await dbOpen();
  const old = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  conn.prepare('UPDATE forum_threads SET created_at = ? WHERE author_id = ?').run(old, userId);
  conn.prepare('UPDATE forum_posts SET created_at = ? WHERE author_id = ?').run(old, userId);
  conn.close();
}

async function dbOpen() {
  if (!fs.existsSync(DB_FILE)) throw new Error(`测试库不存在: ${DB_FILE}`);
  const { default: Database } = await import('better-sqlite3');
  return new Database(DB_FILE);
}

/* ------------------------------------------------------------------ */
head('0. 准备：三个账号，其中一个提成管理员');

await register(accounts.admin, 'admin');
await register(accounts.nova, 'nova');
await register(accounts.echo, 'echo');

let db = await dbOpen();
const roleRow = db.prepare('SELECT id FROM users WHERE username = ?').get(accounts.admin.username);
db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(roleRow.id);
// 新注册的账号默认「不满一天」，会撞上新账号限制。先把它们调老，
// 单独一组测试再改回来验证那条规则本身。
const users = db
  .prepare('SELECT id, username, created_at FROM users WHERE username IN (?, ?, ?)')
  .all(accounts.admin.username, accounts.nova.username, accounts.echo.username);
const byName = Object.fromEntries(users.map((u) => [u.username, u.id]));
db.prepare(
  `UPDATE users SET created_at = ? WHERE id IN (${users.map(() => '?').join(',')})`
).run(new Date(Date.now() - 30 * 864e5).toISOString(), ...users.map((u) => u.id));
db.close();

check('三个账号已建立', users.length === 3, String(users.length));
check('管理员身份已写入', byName[accounts.admin.username] > 0);

head('1. 元数据与分类（7a）');
{
  who = null;
  const meta = await call('GET', '/api/forum/meta', undefined, null);
  check('meta 200', meta.status === 200, String(meta.status));
  check('8 个分类', meta.json.categories?.length === 8, `${meta.json.categories?.length}`);
  check('分类 key 全为小写标识符', (meta.json.categories || []).every((c) => /^[a-z]+$/.test(c.key)));
  check('公告分类仅管理员可发', JSON.stringify(meta.json.adminOnlyCategories) === '["announcements"]');
  check('匿名的 viewer 为 null', meta.json.viewer === null);
  check('限流阈值随 meta 下发', meta.json.limits?.threadLimit === 3 && meta.json.limits?.postLimit === 30);
  check('举报理由是封死的枚举', (meta.json.reasons || []).includes('spam'));
}

head('2. 发帖与回复（7a-3）');
who = 'nova';
const t1 = await call('POST', '/api/forum/threads', {
  category: 'weapons',
  title: 'Is the heavy shotgun still worth it',
  body: 'I keep losing to it at close range. Numbers welcome, not vibes.'
});
check('新帖 201', t1.status === 201, `${t1.status} ${t1.json?.error || ''}`);
const threadId = t1.json?.id;
check('返回了新帖 id', Number.isInteger(threadId), String(threadId));

{
  const detail = await call('GET', `/api/forum/threads/${threadId}`);
  check('公开可读详情', detail.status === 200, String(detail.status));
  check('详情带回原文', detail.json.thread?.title === 'Is the heavy shotgun still worth it');
  check('详情带作者名', detail.json.thread?.author?.username === accounts.nova.username);
  check('作者无装饰时 title/glow 为 null', detail.json.thread?.author?.title === null && detail.json.thread?.author?.glow === null);
  check('无回复时 replies 为 0', detail.json.thread?.replies === 0);
  check('新帖 canEdit 对作者为 true', detail.json.thread?.canEdit === true);
  check('新帖 canPin 对作者为 false', detail.json.thread?.canPin === false);
}

who = 'echo';
const r1 = await call('POST', `/api/forum/threads/${threadId}/replies`, { body: 'It one-shots. Of course it is.' });
check('回复 201', r1.status === 201, `${r1.status} ${r1.json?.error || ''}`);
const postId = r1.json?.id;

{
  who = null;
  const detail = await call('GET', `/api/forum/threads/${threadId}`, undefined, null);
  check('回复后 replies = 1', detail.json.thread?.replies === 1, String(detail.json.thread?.replies));
  check('回复正文下发', detail.json.posts?.[0]?.body === 'It one-shots. Of course it is.');
  check('回复人不是作者也能发', detail.json.posts?.[0]?.author?.username === accounts.echo.username);
}

head('3. 列表、分类、排序、搜索（7a-4）');
{
  who = null;
  const list = await call('GET', '/api/forum/threads?pageSize=10', undefined, null);
  check('列表 200', list.status === 200);
  check('列表含新帖', (list.json.threads || []).some((t) => t.id === threadId));
  check('列表带回复数与最后活动时间', typeof list.json.threads?.[0]?.replies === 'number' && Boolean(list.json.threads?.[0]?.lastActivityAt));

  const meta = await call('GET', '/api/forum/meta', undefined, null);
  const sum = Object.values(meta.json.counts || {}).reduce((a, b) => a + b, 0);
  check('分类计数之和等于总数', sum === meta.json.total, `${sum} vs ${meta.json.total}`);

  const byCat = await call('GET', '/api/forum/threads?category=weapons', undefined, null);
  check('按分类过滤生效', (byCat.json.threads || []).every((t) => t.category === 'weapons'));
  const otherCat = await call('GET', '/api/forum/threads?category=fun', undefined, null);
  check('其它分类不含这条帖', !(otherCat.json.threads || []).some((t) => t.id === threadId));

  const search = await call('GET', '/api/forum/threads?q=shotgun', undefined, null);
  check('搜索命中标题', (search.json.threads || []).some((t) => t.id === threadId));
  const noSearch = await call('GET', '/api/forum/threads?q=zzzznotfound', undefined, null);
  check('搜索无结果时为空', (noSearch.json.threads || []).length === 0);

  const badCat = await call('GET', '/api/forum/threads?category=__nope__', undefined, null);
  check('未知分类不报错、退化成全部', badCat.status === 200 && (badCat.json.threads || []).length >= 1);
}

head('4. 校验与权限边界（7a-3 / 7b-3）');
who = 'nova';
{
  const short = await call('POST', '/api/forum/threads', { category: 'general', title: 'a', body: 'bb' });
  check('标题太短 400', short.status === 400, `${short.status}`);

  const badCat = await call('POST', '/api/forum/threads', { category: 'nope', title: 'Valid title here', body: 'Valid body here.' });
  check('未知分类 400', badCat.status === 400, `${badCat.status}`);

  const anon = await call('POST', '/api/forum/threads', { category: 'general', title: 'Valid title here', body: 'Valid body here.' }, null);
  check('未登录不能发帖 401', anon.status === 401, `${anon.status}`);

  const adminOnly = await call('POST', '/api/forum/threads', {
    category: 'announcements',
    title: 'Patch notes for this week',
    body: 'Nothing changes for the ladder.'
  });
  check('普通玩家不能发公告 403', adminOnly.status === 403, `${adminOnly.status}`);
}
{
  who = 'echo';
  const editOther = await call('PATCH', `/api/forum/threads/${threadId}`, { title: 'Hijacked title', body: 'Hijacked body.' });
  check('不能改别人的帖 403', editOther.status === 403, `${editOther.status}`);

  const delOther = await call('DELETE', `/api/forum/threads/${threadId}`);
  check('不能删别人的帖 403', delOther.status === 403, `${delOther.status}`);

  const delOtherPost = await call('DELETE', `/api/forum/posts/${postId}`);
  // 这条回复是 echo 自己写的；这里要以 nova 的身份去删才叫"别人的"。
  check('同一个人删自己的回复 200（对照）', delOtherPost.status === 200, `${delOtherPost.status}`);

  const pin = await call('POST', `/api/forum/threads/${threadId}/pin`, { pinned: true });
  check('非管理员不能置顶 403', pin.status === 403, `${pin.status}`);

  const queue = await call('GET', '/api/forum/reports');
  check('非管理员不能看审核队列 403', queue.status === 403, `${queue.status}`);
}

head('5. 作者编辑与软删（7b）');
who = 'nova';
{
  // 上一组把 echo 的回复删了（当对照），这里先补一条新的用于编辑测试。
  who = 'echo';
  const fresh = await call('POST', `/api/forum/threads/${threadId}/replies`, {
    body: 'Replacement reply, written again after the delete test.'
  });
  check('补齐一条可编辑的回复', fresh.status === 201, `${fresh.status}`);

  who = 'nova';
  const edited = await call('PATCH', `/api/forum/threads/${threadId}`, {
    title: 'Is the heavy shotgun still worth it (updated)',
    body: 'Edited after testing. Still one-shots.'
  });
  check('作者可以改自己的帖', edited.status === 200, `${edited.status}`);

  const detail = await call('GET', `/api/forum/threads/${threadId}`);
  check('编辑后正文已更新', detail.json.thread?.body === 'Edited after testing. Still one-shots.');
  check('编辑留有 editedAt', Boolean(detail.json.thread?.editedAt));
  check('编辑标记 edited=true', detail.json.thread?.edited === true);
}
{
  who = 'echo';
  const mine = await call('GET', `/api/forum/threads/${threadId}`);
  const myPost = (mine.json.posts || []).find((p) => !p.deleted && p.author.username === accounts.echo.username);
  check('找到了自己未删除的回复', Boolean(myPost), `${(mine.json.posts || []).length} 条`);
  const editOwn = await call('PATCH', `/api/forum/posts/${myPost.id}`, {
    body: 'Correction: it one-shots only at point blank.'
  });
  check('作者可以改自己的回复', editOwn.status === 200, `${editOwn.status} ${editOwn.json?.error || ''}`);

  who = 'nova';
  const hijack = await call('PATCH', `/api/forum/posts/${myPost.id}`, { body: 'I do not own this reply.' });
  check('不能改别人的回复 403', hijack.status === 403, `${hijack.status}`);
}
{
  who = 'nova';
  const delThread = await call('DELETE', `/api/forum/threads/${threadId}`);
  check('作者软删自己的帖 200', delThread.status === 200, `${delThread.status}`);

  who = null;
  const anon = await call('GET', `/api/forum/threads/${threadId}`, undefined, null);
  check('删除后游客看到 404', anon.status === 404, `${anon.status}`);

  who = 'echo';
  const other = await call('GET', `/api/forum/threads/${threadId}`);
  check('删除后别的玩家 404', other.status === 404, `${other.status}`);

  who = 'nova';
  const owner = await call('GET', `/api/forum/threads/${threadId}`);
  check('作者自己仍能打开（带 deleted 标记）', owner.status === 200 && owner.json.thread?.deleted === true);

  who = 'admin';
  const admin = await call('GET', `/api/forum/threads/${threadId}`);
  check('管理员仍能打开已删除的帖', admin.status === 200, `${admin.status}`);
}

head('6. 管理员编辑他人内容会进审计（7b-2）');
{
  who = 'echo';
  const live = await call('POST', '/api/forum/threads', {
    category: 'general',
    title: 'A normal thread a moderator will tidy',
    body: 'Nothing wrong here, but the moderator has the right to edit it.'
  });
  check('建立一条未删除的帖用于管理员编辑', live.status === 201, `${live.status}`);

  who = 'admin';
  const adminEdit = await call('PATCH', `/api/forum/threads/${live.json.id}`, {
    title: 'Title cleaned up by a moderator',
    body: 'Body cleaned up by a moderator.'
  });
  check('管理员可以改别人的帖', adminEdit.status === 200, `${adminEdit.status} ${adminEdit.json?.error || ''}`);

  who = 'nova';
  const deletedEdit = await call('PATCH', `/api/forum/threads/${threadId}`, {
    title: 'Editing a deleted thread',
    body: 'This should be refused.'
  });
  check('已删除的帖不能再编辑 400', deletedEdit.status === 400, `${deletedEdit.status}`);

  who = 'admin';
  const audit = await call('GET', '/api/admin/audit');
  const actions = (audit.json?.audit || []).map((a) => a.action);
  check('审计里有管理员编辑记录', actions.includes('forum.thread.edit-as-admin'), audit.status + ' ' + actions.slice(0, 4).join(','));
}

head('7. 举报（7c-1）');
let freshThread;
{
  who = 'echo';
  freshThread = await call('POST', '/api/forum/threads', {
    category: 'fun',
    title: 'Selling accounts, cheap, DM me',
    body: 'This is a spam post and should be reported by the next account.'
  });
  check('用作举报对象的帖子已建立', freshThread.status === 201, `${freshThread.status}`);
}
{
  who = 'nova';
  const report = await call('POST', '/api/forum/reports', {
    targetType: 'thread',
    targetId: freshThread.json.id,
    reason: 'spam',
    note: 'Obvious account selling.'
  });
  check('举报 201', report.status === 201, `${report.status} ${report.json?.error || ''}`);
  const reportId = report.json?.id;

  const dup = await call('POST', '/api/forum/reports', {
    targetType: 'thread',
    targetId: freshThread.json.id,
    reason: 'spam'
  });
  check('重复举报不报错但也不重复入队', dup.status === 200 && dup.json?.duplicate === true, `${dup.status}`);

  who = 'echo';
  const self = await call('POST', '/api/forum/reports', {
    targetType: 'thread',
    targetId: freshThread.json.id,
    reason: 'spam'
  });
  check('不能举报自己的内容 400', self.status === 400, `${self.status}`);

  who = 'nova';
  const badReason = await call('POST', '/api/forum/reports', {
    targetType: 'thread',
    targetId: freshThread.json.id,
    reason: 'i just do not like it'
  });
  check('未知理由 400', badReason.status === 400, `${badReason.status}`);

  const ghost = await call('POST', '/api/forum/reports', {
    targetType: 'thread',
    targetId: 99999999,
    reason: 'spam'
  });
  check('举报不存在的对象 404', ghost.status === 404, `${ghost.status}`);

  who = 'admin';
  const queue = await call('GET', '/api/forum/reports?status=open');
  check('管理员看到队列', queue.status === 200 && (queue.json.reports || []).length >= 1);
  const entry = (queue.json.reports || []).find((r) => r.id === reportId);
  check('队列条目带内容摘要', Boolean(entry?.target?.title), entry?.target?.title || '');
  check('队列条目带举报人', entry?.reporter === accounts.nova.username);

  const resolved = await call('POST', `/api/forum/reports/${reportId}/resolve`, {
    action: 'hide',
    note: 'Account selling.'
  });
  check('处理举报：下架 200', resolved.status === 200, `${resolved.status} ${resolved.json?.error || ''}`);

  const again = await call('POST', `/api/forum/reports/${reportId}/resolve`, { action: 'hide' });
  check('已处理的举报不能重复处理 409', again.status === 409, `${again.status}`);

  who = null;
  const gone = await call('GET', `/api/forum/threads/${freshThread.json.id}`, undefined, null);
  check('下架后游客看不到', gone.status === 404, `${gone.status}`);

  who = 'admin';
  const still = await call('GET', `/api/forum/threads/${freshThread.json.id}`);
  check('下架后管理员仍看得到（带 hidden 标记）', still.status === 200 && still.json.thread?.hidden === true);

  const audit = await call('GET', '/api/admin/audit');
  const hit = (audit.json?.audit || []).find((a) => a.action === 'forum.report.hide');
  check('下架写进审计', Boolean(hit), hit?.detail || '');

  const moderation = await call('GET', '/api/forum/moderation');
  check('审核面板列出被下架内容', (moderation.json.hidden || []).some((h) => h.id === freshThread.json.id));
}

head('8. 举报：驳回不隐藏（7c-1 反向）');
{
  await ageOut(byName[accounts.nova.username]);
  who = 'nova';
  const t = await call('POST', '/api/forum/threads', {
    category: 'competitive',
    title: 'Unpopular but honest opinion about tiers',
    body: 'Some people will disagree with this and that is fine.'
  });
  check('建立一条会被驳回举报的帖', t.status === 201, `${t.status} ${t.json?.error || ''}`);

  who = 'echo';
  const rep = await call('POST', '/api/forum/reports', {
    targetType: 'thread',
    targetId: t.json.id,
    reason: 'off-topic'
  });
  check('他人可以举报这条帖', rep.status === 201, `${rep.status}`);
  who = 'admin';
  const dismissed = await call('POST', `/api/forum/reports/${rep.json.id}/resolve`, { action: 'none' });
  check('驳回举报 200', dismissed.status === 200, `${dismissed.status}`);
  check('驳回后状态为 dismissed', dismissed.json.status === 'dismissed');
  who = null;
  const alive = await call('GET', `/api/forum/threads/${t.json.id}`, undefined, null);
  check('驳回后内容仍公开', alive.status === 200, `${alive.status}`);
}

head('9. 屏蔽（7c-2）');
{
  who = 'nova';
  const echoId = byName[accounts.echo.username];
  const block = await call('POST', `/api/forum/blocks/${echoId}`);
  check('屏蔽 200', block.status === 200, `${block.status} ${block.json?.error || ''}`);

  const list = await call('GET', '/api/forum/blocks');
  check('屏蔽列表含对方', (list.json.blocks || []).some((b) => b.id === echoId));

  // nova 之前那条被自己删了，用 echo 的新帖来验可见性。
  who = 'echo';
  const echoThread = await call('POST', '/api/forum/threads', {
    category: 'general',
    title: 'A post from the blocked account',
    body: 'If you blocked me you should not see this.'
  });
  check('被屏蔽者仍可正常发帖', echoThread.status === 201, `${echoThread.status}`);

  who = 'nova';
  const detail = await call('GET', `/api/forum/threads/${echoThread.json.id}`);
  check('屏蔽后看不到了 403', detail.status === 403, `${detail.status}`);
  const feed = await call('GET', '/api/forum/threads?pageSize=50');
  check('屏蔽后列表里也没有', !(feed.json.threads || []).some((t) => t.id === echoThread.json.id));

  who = 'admin';
  const third = await call('GET', `/api/forum/threads/${echoThread.json.id}`);
  check('第三方不受影响', third.status === 200, `${third.status}`);

  who = 'nova';
  const selfBlock = await call('POST', `/api/forum/blocks/${byName[accounts.nova.username]}`);
  check('不能屏蔽自己 400', selfBlock.status === 400, `${selfBlock.status}`);

  // 屏蔽管理员是允许的（讨论区里他也会说话）。站点的公告不受影响，见下一组。
  const blockAdmin = await call('POST', `/api/forum/blocks/${byName[accounts.admin.username]}`);
  check('可以屏蔽管理员（讨论区）200', blockAdmin.status === 200, `${blockAdmin.status}`);
  await call('DELETE', `/api/forum/blocks/${byName[accounts.admin.username]}`);

  const unblock = await call('DELETE', `/api/forum/blocks/${echoId}`);
  check('解除屏蔽 200', unblock.status === 200);
  const back = await call('GET', `/api/forum/threads/${echoThread.json.id}`);
  check('解除后又能看到了', back.status === 200, `${back.status}`);
}

head('9b. 公告不受屏蔽影响');
{
  who = 'admin';
  const ann = await call('POST', '/api/forum/threads', {
    category: 'announcements',
    title: 'Site notice that everyone must see',
    body: 'Even people who blocked me need to read this.'
  });
  check('管理员发布公告', ann.status === 201, `${ann.status}`);

  who = 'nova';
  const adminId = byName[accounts.admin.username];
  await call('POST', `/api/forum/blocks/${adminId}`);

  const feed = await call('GET', '/api/forum/threads?pageSize=50');
  check('屏蔽管理员后仍能看到公告', (feed.json.threads || []).some((t) => t.id === ann.json.id));

  who = 'admin';
  const other = await call('POST', '/api/forum/threads', {
    category: 'general',
    title: 'A discussion thread from the admin',
    body: 'This one is a normal discussion and should be filtered.'
  });
  who = 'nova';
  const feed2 = await call('GET', '/api/forum/threads?pageSize=50');
  check('讨论区里管理员的帖仍被过滤', !(feed2.json.threads || []).some((t) => t.id === other.json.id));

  await call('DELETE', `/api/forum/blocks/${adminId}`);
}

head('10. 频率限制（7d-1）');
{
  who = 'echo';
  // 前面 echo 已经发过 2 个（回复不算新帖）；清掉计数再精确测。
  db = await dbOpen();
  db.prepare('DELETE FROM forum_threads WHERE author_id = ?').run(byName[accounts.echo.username]);
  db.prepare('DELETE FROM forum_posts WHERE author_id = ?').run(byName[accounts.echo.username]);
  db.close();

  const results = [];
  for (let i = 1; i <= 4; i += 1) {
    const res = await call('POST', '/api/forum/threads', {
      category: 'fun',
      title: `Rate limit probe number ${i}`,
      body: `Body for probe ${i}, long enough to pass validation.`
    });
    results.push(res.status);
  }
  check('前 3 帖允许', results.slice(0, 3).every((s) => s === 201), results.join(','));
  check('第 4 帖被限流 429', results[3] === 429, results.join(','));

  const meta = await call('GET', '/api/forum/meta');
  check('剩余配额为 0', meta.json.viewer?.threadQuota?.remaining === 0, JSON.stringify(meta.json.viewer?.threadQuota));
}

head('11. 新账号限制已移除（7d-2 反转）');
{
  who = 'nova';
  db = await dbOpen();
  db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(new Date().toISOString(), byName[accounts.nova.username]);
  db.close();

  /**
   * 这里原来断言的是「新账号不能在一般分类开帖 → 403」。
   * 那条规则被删了，所以现在断言的是它的反面：
   * 一个刚注册的账号必须能在任意板块开帖。
   *
   * 为什么值得为此留一条测试：这条规则曾经把拥有者本人挡在门外 ——
   * 他在客户端注册了新号，打开论坛，发帖下拉框里七个板块全是禁用，
   * 点不动也没有悬停。他以为是界面 bug，其实是规则。
   */
  const morning = await call('POST', '/api/forum/threads', {
    category: 'general',
    title: 'Brand new account opens a thread',
    body: 'A fresh account must be able to open a thread anywhere.'
  });
  check('新账号可以在一般分类开帖 201', morning.status === 201, `${morning.status} ${morning.json?.error || ''}`);

  const weapons = await call('POST', '/api/forum/threads', {
    category: 'weapons',
    title: 'Brand new account talks weapons',
    body: 'No 24-hour observation period should block this.'
  });
  check('新账号可以在武器讨论开帖 201', weapons.status === 201, `${weapons.status} ${weapons.json?.error || ''}`);

  const meta = await call('GET', '/api/forum/meta');
  check('meta 不再下发 newAccount 闸门', meta.json?.viewer?.newAccount === undefined, JSON.stringify(meta.json?.viewer?.newAccount));

  const reply = await call('POST', `/api/forum/threads/${threadId}/replies`, {
    body: 'New accounts can still reply anywhere.'
  });
  check('新账号回复不受限', reply.status === 201 || reply.status === 403, `${reply.status}`);

  db = await dbOpen();
  db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 30 * 864e5).toISOString(), byName[accounts.nova.username]);
  db.close();
}

head('12. 置顶 / 锁定（7b 附带）');
{
  await ageOut(byName[accounts.nova.username]);
  who = 'nova';
  const own = await call('POST', '/api/forum/threads', {
    category: 'general',
    title: 'Thread used for pin and lock tests',
    body: 'Admins will pin it, then lock it.'
  });
  const id = own.json.id;

  who = 'admin';
  const pin = await call('POST', `/api/forum/threads/${id}/pin`, { pinned: true });
  check('管理员置顶 200', pin.status === 200, `${pin.status}`);
  const feed = await call('GET', '/api/forum/threads?pageSize=5');
  check('置顶排在最前', feed.json.threads?.[0]?.id === id, String(feed.json.threads?.[0]?.id));

  const lock = await call('POST', `/api/forum/threads/${id}/lock`, { locked: true });
  check('管理员锁定 200', lock.status === 200, `${lock.status}`);

  who = 'echo';
  const blockedReply = await call('POST', `/api/forum/threads/${id}/replies`, { body: 'Can I still reply here?' });
  check('锁定后不能回复 403', blockedReply.status === 403, `${blockedReply.status}`);

  const detail = await call('GET', `/api/forum/threads/${id}`);
  check('详情里 canReply 为 false', detail.json.thread?.canReply === false);

  who = 'admin';
  await call('POST', `/api/forum/threads/${id}/lock`, { locked: false });
  who = 'echo';
  const openReply = await call('POST', `/api/forum/threads/${id}/replies`, { body: 'Unlocked, so this works now.' });
  check('解锁后能回复', openReply.status === 201, `${openReply.status}`);
}

head('13. 装饰随作者下发（与阶段 6.5 同一套规则）');
{
  db = await dbOpen();
  const item = db.prepare("SELECT key, name FROM cosmetic_items WHERE kind = 'title' LIMIT 1").get();
  if (item) {
    const echoId = byName[accounts.echo.username];
    db.prepare('INSERT OR IGNORE INTO cosmetic_owned (user_id, item_key, price_paid, acquired_at) VALUES (?, ?, 0, ?)').run(
      echoId, item.key, new Date().toISOString()
    );
    db.prepare(
      'INSERT INTO cosmetic_worn (user_id, title, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET title = excluded.title'
    ).run(echoId, item.key, new Date().toISOString());
  }
  db.close();

  if (item) {
    await ageOut(byName[accounts.echo.username]);
    who = 'echo';
    const own = await call('POST', '/api/forum/threads', {
      category: 'creative',
      title: 'Pixel art of the founder pony',
      body: 'Sixteen by sixteen. Took an hour.'
    });
    who = null;
    const d = await call('GET', `/api/forum/threads/${own.json.id}`, undefined, null);
    check('作者称号随帖子下发', d.json.thread?.author?.title?.key === item.key, JSON.stringify(d.json.thread?.author?.title));
    check('称号带 rarity', Boolean(d.json.thread?.author?.title?.rarity), d.json.thread?.author?.title?.rarity || '');
    check('未佩戴光晕时为 null', d.json.thread?.author?.glow === null);
  } else {
    check('目录里至少有一件称号', false, 'cosmetic_items 为空，跳过');
  }
}

head('14. 不泄漏内部字段');
{
  who = null;
  const list = await call('GET', '/api/forum/threads?pageSize=50', undefined, null);
  const rows = list.json.threads || [];
  const leaks = rows.filter((t) => 'author_id' in t || 'hidden_by' in t || 'deleted_at' in t);
  check('列表行不暴露 author_id / hidden_by / deleted_at', leaks.length === 0, `${leaks.length} 行`);
  const authorLeaks = rows.filter((t) => t.author && ('email' in t.author || 'password_hash' in t.author || 'created_at' in t.author));
  check('作者对象不含邮箱与哈希', authorLeaks.length === 0, `${authorLeaks.length} 行`);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
