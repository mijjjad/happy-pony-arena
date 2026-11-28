/**
 * 内容过滤（论坛第一道闸）。
 *
 * 论坛是这个项目里第一个「陌生人能往站点上写字」的地方，所以这里必须有人守着，
 * 而守门的不能只有我。这套规则在服务器上一直跑，不依赖任何人在线：
 *
 *   1. 一眼就是垃圾/广告/卖号代打的，**先不发布**，存进 content_holds 队列等人点一下；
 *   2. 账号太新又带链接的，同样先扣下；
 *   3. 其余照常发布。
 *
 * 刻意没有「自动封号」和「自动删除」：
 *   - 新玩家第一次发帖带个 Discord 链接来找人组队，是正常行为，不该被永久记账；
 *   - 扣下的内容一条都不会丢，管理员在管理台「内容审核」里点 Approve 就原地发布。
 *
 * 另一个刻意的选择：所有判断都基于**当前正文 + 最近 24 小时的自己**，
 * 不看用户的历史声誉。理由是声誉一旦参与过滤，老用户灌水就没人管了。
 */
import { db } from './db.js';

const NOW = () => new Date().toISOString();

/** 触发扣留的原因码。测试和日志都按这些码断言，改名字要一起改。 */
export const HOLD_CODES = [
  'link-from-new-account',
  'too-many-links',
  'link-only',
  'solicitation',
  'duplicate-body',
  'flood'
];

/** 卖号、代打、外挂、拉群——这几类没有「讨论」的解释空间。 */
const SOLICITATION = [
  '代打',
  '代练',
  '刷分',
  '卖号',
  '出售账号',
  '收号',
  '外挂',
  '开挂',
  '脚本辅助',
  '加微信',
  '微信联系',
  'qq群',
  '扣扣群',
  '私聊我买',
  'discord.gg/',
  't.me/',
  'whatsapp',
  'telegram',
  'sell account',
  'selling account',
  'boosting service',
  'elo boost',
  'carry service',
  'aimbot',
  'wallhack',
  'cheats for sale'
];

/** 认链接：显式协议，或者裸域名。够用就好，宁可漏一个也不要把正常句子当链接。 */
const URL_RE = /(https?:\/\/[^\s]+)|(\bwww\.[^\s]+)/gi;
const BARE_DOMAIN_RE =
  /\b[a-z0-9][a-z0-9-]{1,60}\.(com|net|org|io|gg|me|tv|xyz|top|shop|site|link|ru|cn|co|app|dev)(\/[^\s]*)?\b/gi;

function countLinks(text) {
  const matches = text.match(URL_RE) || [];
  const bare = text.match(BARE_DOMAIN_RE) || [];
  return matches.length + bare.length;
}

/** 去空白、去标点、转小写：用来判断两段话是不是同一段。 */
export function normalizeBody(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[.,!?;:'"，。！？；：、~`^_=+*#@$%&()（）[\]{}<>|\\/-]+/g, '');
}

/**
 * 纯函数：只看文本和账号年龄。
 *
 * 单独拆出来是为了能不开库直接测——规则的边界值最容易写错，
 * 而边界值恰恰是唯一值得测的东西。
 */
export function inspectText({ title = '', body = '', accountAgeHours = Infinity }) {
  const text = `${title}\n${body}`;
  const reasons = [];
  const links = countLinks(text);
  const lower = text.toLowerCase();

  const hit = SOLICITATION.find((word) => lower.includes(word));
  if (hit) reasons.push({ code: 'solicitation', detail: `matched "${hit}"` });

  if (links > 0 && accountAgeHours < 48) {
    reasons.push({ code: 'link-from-new-account', detail: `${links} link(s), account ${Math.round(accountAgeHours)}h old` });
  }
  if (links >= 3) reasons.push({ code: 'too-many-links', detail: `${links} links` });
  if (links > 0 && normalizeBody(body).length < 20) {
    reasons.push({ code: 'link-only', detail: 'almost nothing but a link' });
  }

  return { verdict: reasons.length ? 'hold' : 'ok', reasons };
}

/**
 * 带库的检查：在纯函数之上加两条需要历史才能判断的规则。
 *
 *   duplicate-body —— 同一个人在 24 小时内发了两段一模一样的话（≥40 字才算，
 *                     否则「同意」「+1」这种短回复会互相误伤）
 *   flood          —— 10 分钟内发帖+回复合计超过 8 条（比配额宽松一档，
 *                     到这一步已经不是手速问题）
 */
export function screenContent({ user, kind, category, threadId, title = '', body = '' }) {
  const createdAt = user?.created_at || user?.createdAt;
  const ageHours = createdAt ? (Date.now() - Date.parse(createdAt)) / 36e5 : Infinity;
  const base = inspectText({ title, body, accountAgeHours: ageHours });
  const reasons = [...base.reasons];

  const normalized = normalizeBody(body);
  if (normalized.length >= 40) {
    const since = new Date(Date.now() - 24 * 36e5).toISOString();
    const recent = db
      .prepare(
        `SELECT body FROM forum_threads WHERE author_id = ? AND created_at >= ?
         UNION ALL
         SELECT body FROM forum_posts WHERE author_id = ? AND created_at >= ?`
      )
      .all(user.id, since, user.id, since);
    if (recent.some((row) => normalizeBody(row.body) === normalized)) {
      reasons.push({ code: 'duplicate-body', detail: 'same text posted in the last 24h' });
    }

    const held = db
      .prepare('SELECT body FROM content_holds WHERE user_id = ? AND status = ? AND created_at >= ?')
      .all(user.id, 'open', since);
    if (held.some((row) => normalizeBody(row.body) === normalized)) {
      reasons.push({ code: 'duplicate-body', detail: 'same text already waiting in the hold queue' });
    }
  }

  const tenMinAgo = new Date(Date.now() - 10 * 60e3).toISOString();
  const threads = db
    .prepare('SELECT COUNT(*) AS n FROM forum_threads WHERE author_id = ? AND created_at >= ?')
    .get(user.id, tenMinAgo).n;
  const replies = db
    .prepare('SELECT COUNT(*) AS n FROM forum_posts WHERE author_id = ? AND created_at >= ?')
    .get(user.id, tenMinAgo).n;
  if (threads + replies > 8) {
    reasons.push({ code: 'flood', detail: `${threads + replies} posts in 10 min` });
  }

  return { verdict: reasons.length ? 'hold' : 'ok', reasons, kind, category, threadId };
}

/** 扣下：内容进队列，作者看到「等人工看一眼」，管理员能看到原文。 */
export function holdContent({ user, kind, category = null, threadId = null, title = null, body, reasons }) {
  const info = db
    .prepare(
      `INSERT INTO content_holds (user_id, kind, category, thread_id, title, body, reasons, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`
    )
    .run(user.id, kind, category, threadId, title, body, JSON.stringify(reasons), NOW());
  return Number(info.lastInsertRowid);
}

export function listHolds(status = 'open', limit = 50) {
  const rows = db
    .prepare(
      `SELECT h.*, u.username, u.created_at AS author_created
       FROM content_holds h JOIN users u ON u.id = h.user_id
       WHERE h.status = ? ORDER BY h.created_at ASC LIMIT ?`
    )
    .all(status, limit);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    category: row.category,
    threadId: row.thread_id,
    title: row.title,
    body: row.body,
    reasons: JSON.parse(row.reasons || '[]'),
    status: row.status,
    createdAt: row.created_at,
    userId: row.user_id,
    username: row.username,
    authorCreated: row.author_created
  }));
}

function finish(holdId, staffId, status) {
  db.prepare('UPDATE content_holds SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?').run(
    status,
    staffId,
    NOW(),
    holdId
  );
}

/** 放行：按原来的分类/楼层真的把内容插进去，返回新 id。 */
export function approveHold(holdId, staffId) {
  const hold = db.prepare('SELECT * FROM content_holds WHERE id = ?').get(holdId);
  if (!hold) return { error: 'Hold not found.', status: 404 };
  if (hold.status !== 'open') return { error: 'This hold was already handled.', status: 409 };

  if (hold.kind === 'thread') {
    const info = db
      .prepare('INSERT INTO forum_threads (category, title, body, author_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(hold.category, hold.title, hold.body, hold.user_id, NOW());
    finish(hold.id, staffId, 'approved');
    return { id: Number(info.lastInsertRowid), kind: 'thread' };
  }

  const thread = db.prepare('SELECT id FROM forum_threads WHERE id = ?').get(hold.thread_id);
  if (!thread) {
    finish(hold.id, staffId, 'discarded');
    return { error: 'The thread this reply belonged to no longer exists.', status: 410 };
  }
  const info = db
    .prepare('INSERT INTO forum_posts (thread_id, author_id, body, created_at) VALUES (?, ?, ?, ?)')
    .run(hold.thread_id, hold.user_id, hold.body, NOW());
  finish(hold.id, staffId, 'approved');
  return { id: Number(info.lastInsertRowid), kind: 'reply' };
}

export function discardHold(holdId, staffId) {
  const hold = db.prepare('SELECT * FROM content_holds WHERE id = ?').get(holdId);
  if (!hold) return { error: 'Hold not found.', status: 404 };
  if (hold.status !== 'open') return { error: 'This hold was already handled.', status: 409 };
  finish(hold.id, staffId, 'discarded');
  return { ok: true };
}
