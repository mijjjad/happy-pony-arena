/*
 * 论坛核心逻辑（docs/ROADMAP.md 阶段 7）。
 *
 * 路由层只做参数校验和 HTTP 状态码，规则都在这里，因为每一条规则都需要
 * 在多个入口保持同一套判断（列表要过滤、详情要过滤、回复要校验），写在路由里
 * 必然出现「列表挡住了但详情还能打开」这种口子。
 *
 * 六条不变量，改这个文件前先读一遍：
 *
 * 1. 可见性只有三个真值来源：作者自己删的、管理员下架的、被我屏蔽的。
 *    作者删除后只有管理员还能看到（方便处理举报时的取证）。
 * 2. 屏蔽只影响「谁看得见谁」，不影响数据完整性。被屏蔽的人的回复仍在原处，
 *    只是对我不可见 —— 如果直接改计数，别人的页面会跟着变，那就不是私人的了。
 * 3. 频率限制按「成功发帖」计数，不按尝试次数。被拒的请求不惩罚。
 * 4. 权限判断只有一个函数（canModerate），管理员身份不从请求体读。
 * 5. 每一个管理动作都写 audit_log，包括举报的处理结果。
 * 6. 不碰计分。论坛里的任何数字都不影响 ELO。
 */
import { isStaff } from './auth.js';
import { db } from './db.js';
import { audit } from './lib.js';
import { holdContent, screenContent } from './moderation.js';
import { wornForUsers, noCosmetics } from './worn.js';
import {
  ADMIN_ONLY_CATEGORIES,
  FORUM_CATEGORY_KEYS,
} from './schema-forum.js';

export const TITLE_MIN = 4;
export const TITLE_MAX = 100;
export const BODY_MIN = 4;
export const BODY_MAX = 4000;
export const NOTE_MAX = 500;

/** 频率限制：每 10 分钟 3 个新帖、30 条回复。回复限得宽，因为那是对话。 */
export const THREAD_WINDOW_MS = 10 * 60 * 1000;
export const THREAD_LIMIT = 3;
export const POST_WINDOW_MS = 10 * 60 * 1000;
export const POST_LIMIT = 30;

export const REPORT_REASONS = ['spam', 'harassment', 'off-topic', 'cheating', 'other'];

const now = () => new Date().toISOString();

export function isAdmin(user) {
  return Boolean(user && user.role === 'admin');
}

export function isDevAccount(user) {
  return Boolean(user && user.role === 'dev');
}

export function isCategory(key) {
  return FORUM_CATEGORY_KEYS.includes(String(key));
}

/**
 * 文本长度按「人眼看到的字符」算，不按 UTF-16 码元。
 * 一个中文标题在 JS 里 length 是字符数，一个 emoji 是 2 —— 用 [...text] 数，
 * 这样 100 字的限制对中英文是同一个意思。
 */
function charCount(text) {
  return [...text].length;
}

function clampText(value, max) {
  return [...String(value ?? '').trim()].slice(0, max).join('');
}

/**
 * 校验标题与正文。返回 { error } 或 { title, body }。
 * 不做关键词过滤：负责人的判断是「不需要把所有脏话或尖锐观点都当成违规内容」。
 * 这里只挡空内容、纯空白和超长。
 */
export function cleanThreadInput(input) {
  const title = clampText(input?.title, TITLE_MAX + 1);
  const body = clampText(input?.body, BODY_MAX + 1);
  if (charCount(title) < TITLE_MIN) return { error: `Title needs at least ${TITLE_MIN} characters.` };
  if (charCount(title) > TITLE_MAX) return { error: `Title is limited to ${TITLE_MAX} characters.` };
  if (charCount(body) < BODY_MIN) return { error: `Post needs at least ${BODY_MIN} characters.` };
  if (charCount(body) > BODY_MAX) return { error: `Post is limited to ${BODY_MAX} characters.` };
  return { title, body };
}

export function cleanReplyInput(input) {
  const body = clampText(input?.body, BODY_MAX + 1);
  if (charCount(body) < BODY_MIN) return { error: `Reply needs at least ${BODY_MIN} characters.` };
  if (charCount(body) > BODY_MAX) return { error: `Reply is limited to ${BODY_MAX} characters.` };
  return { body };
}

/**
 * 能治理论坛的人是「staff」，不只是 admin。
 * 开发者账号在管理台上看到的东西必须和管理员一致，否则测试出来的界面
 * 和负责人手上看到的不一样 —— 那是最没用的测试。
 */
export function canModerate(user) {
  return isStaff(user);
}

export function isAuthor(user, row) {
  return Boolean(user && row && Number(row.author_id) === Number(user.id));
}

/** 作者或管理员可以改/删。管理员改别人的内容会被 audit 记下来。 */
export function canEdit(user, row) {
  if (!user || !row) return false;
  return isAuthor(user, row) || canModerate(user);
}

export function canDelete(user, row) {
  return canEdit(user, row);
}

/** 被屏蔽的人集合。一次查询，列表渲染时用来过滤。 */
export function blockedIds(user) {
  if (!user) return new Set();
  const rows = db.prepare('SELECT blocked_id FROM forum_blocks WHERE user_id = ?').all(user.id);
  return new Set(rows.map((r) => r.blocked_id));
}

/**
 * 一页内容的通用取数：先查原始行，再统一过滤、贴作者信息。
 * 过滤发生在应用层而不是 SQL 里，因为「作者删除但管理员可见」和「被我屏蔽」
 * 都要看 viewer 身份，塞进 SQL 会让查询变成三层嵌套的 AND。
 * 列表页有 LIMIT 上限，这点行数可以接受。
 */
function attachAuthors(rows, viewer, blocked) {
  const ids = [...new Set(rows.map((r) => r.author_id))];
  if (!ids.length) return [];
  const users = new Map(
    db
      .prepare(
        `SELECT id, username, country, role, created_at FROM users
         WHERE id IN (${ids.map(() => '?').join(',')})`
      )
      .all(...ids)
      .map((u) => [u.id, u])
  );
  const worn = wornForUsers(ids);
  return rows.map((row) => {
    const author = users.get(row.author_id) || null;
    const cosmetics = worn.get(row.author_id) || noCosmetics();
    return { row, author, cosmetics, blocked: blocked.has(row.author_id) };
  });
}

function authorShape(author, cosmetics) {
  return {
    id: author?.id ?? null,
    username: author?.username ?? 'deleted account',
    country: author?.country ?? null,
    role: author?.role ?? 'player',
    isAdmin: author?.role === 'admin',
    isDev: author?.role === 'dev',
    title: cosmetics.title,
    glow: cosmetics.glow
  };
}

/**
 * 一条帖子/主题对当前 viewer 是否可见。
 *
 * hidden_at（管理员下架）对所有人不可见，只有管理员能看到并处理。
 * deleted_at（作者删除）对别人不可见，作者与管理员仍能看到原文并标注。
 */
function visibleTo(row, viewer, blocked) {
  if (!row) return false;
  if (blocked.has(row.author_id) && viewer?.id !== row.author_id) return 'blocked';
  if (row.hidden_at) return canModerate(viewer) ? true : false;
  if (row.deleted_at) {
    if (canModerate(viewer)) return true;
    if (viewer && Number(viewer.id) === Number(row.author_id)) return true;
    return false;
  }
  return true;
}

export function threadFlags(row, viewer) {
  return {
    edited: Boolean(row.edited_at),
    locked: Boolean(row.locked),
    pinned: Boolean(row.pinned),
    deleted: Boolean(row.deleted_at),
    hidden: Boolean(row.hidden_at),
    hiddenReason: row.hidden_reason || null,
    canEdit: canEdit(viewer, row),
    canDelete: canDelete(viewer, row) && !row.deleted_at,
    canPin: canModerate(viewer),
    canReply: !row.locked && !row.deleted_at && !row.hidden_at
  };
}

export function threadShape(row, viewer, author, cosmetics) {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    body: row.body,
    pinned: Boolean(row.pinned),
    locked: Boolean(row.locked),
    createdAt: row.created_at,
    editedAt: row.edited_at || null,
    replies: row.reply_count ?? 0,
    lastActivityAt: row.last_activity_at || row.created_at,
    author: authorShape(author, cosmetics)
  };
}

export function postShape(row, viewer, author, cosmetics) {
  return {
    id: row.id,
    threadId: row.thread_id,
    body: row.body,
    createdAt: row.created_at,
    editedAt: row.edited_at || null,
    deleted: Boolean(row.deleted_at),
    hidden: Boolean(row.hidden_at),
    hiddenReason: row.hidden_reason || null,
    author: authorShape(author, cosmetics),
    edited: Boolean(row.edited_at),
    // 回复没有「锁定」「置顶」这些概念。给它一堆恒为 false 的字段只会让
    // 前端写出 `post.canPin &&` 这种永远不成立的条件。
    canEdit: canEdit(viewer, row),
    canDelete: canDelete(viewer, row) && !row.deleted_at
  };
}

/* ------------------------------------------------------------------ */
/* 列表                                                                */
/* ------------------------------------------------------------------ */

/**
 * 主题列表。
 *
 * 排序：置顶优先，然后按最后活动时间。用最后活动时间而不是创建时间，
 * 是因为「有回复的帖子应该浮上来」——论坛的基本预期。
 * 最后活动时间 = max(创建时间, 最新一条可见回复)。子查询现算，不存冗余列。
 */
export function listThreads({ category, page = 1, pageSize = 20, viewer = null, sort = 'active', q = '' } = {}) {
  const size = Math.max(1, Math.min(50, Number(pageSize) || 20));
  const offset = (Math.max(1, Number(page) || 1) - 1) * size;
  const blocked = blockedIds(viewer);

  // 列表只收录「活着」的帖子。管理员看得到被下架的内容是详情页的事，
  // 在公开列表里也列出来只会让审核过的内容永远挂在台面上。
  const where = ['t.hidden_at IS NULL', 't.deleted_at IS NULL'];
  const args = [];
  if (category && isCategory(category)) {
    where.push('t.category = ?');
    args.push(category);
  }
  if (q) {
    where.push('(t.title LIKE ? OR t.body LIKE ?)');
    args.push(`%${q}%`, `%${q}%`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `SELECT t.*,
              u.username,
              (SELECT COUNT(*) FROM forum_posts p
                WHERE p.thread_id = t.id AND p.deleted_at IS NULL AND p.hidden_at IS NULL) AS reply_count,
              (SELECT COALESCE(MAX(p.created_at), t.created_at) FROM forum_posts p
                WHERE p.thread_id = t.id AND p.deleted_at IS NULL AND p.hidden_at IS NULL) AS last_activity_at
       FROM forum_threads t
       JOIN users u ON u.id = t.author_id
       ${clause}
       ORDER BY t.pinned DESC, last_activity_at DESC, t.id DESC`
    )
    .all(...args);

  // 过滤后再分页：否则一页里被你自己屏蔽的人占了位，页码就错乱了。
  // 公告例外：屏蔽不该把人藏起来的同时也把站点通知藏起来。
  const allowed = rows.filter(
    (row) => row.category === 'announcements' || visibleTo(row, viewer, blocked) === true
  );
  const slice = allowed.slice(offset, offset + size);
  const attached = attachAuthors(slice, viewer, blocked);

  return {
    threads: attached.map(({ row, author, cosmetics }) => ({
      ...threadShape(row, viewer, author, cosmetics),
      lastActivityAt: row.last_activity_at
    })),
    total: allowed.length,
    page: Math.max(1, Number(page) || 1),
    pageSize: size,
    sort
  };
}

/** 每个分类的主题数，给列表页做分类条。屏蔽不影响计数（那是私人的）。 */
export function categoryCounts(viewer = null) {
  const blocked = blockedIds(viewer);
  const rows = db
    .prepare(
      `SELECT category, COUNT(*) AS n FROM forum_threads t
       WHERE t.hidden_at IS NULL AND t.deleted_at IS NULL
       GROUP BY category`
    )
    .all();
  const counts = Object.fromEntries(FORUM_CATEGORY_KEYS.map((key) => [key, 0]));
  let total = 0;
  for (const row of rows) {
    counts[row.category] = row.n;
    total += row.n;
  }
  // 被自己屏蔽的人发的帖子不算进"还有多少可看"，否则点进去发现数量对不上。
  if (blocked.size) {
    for (const row of db
      .prepare(
        `SELECT category, COUNT(*) AS n FROM forum_threads
         WHERE hidden_at IS NULL AND deleted_at IS NULL
           AND author_id IN (${[...blocked].map(() => '?').join(',')})
         GROUP BY category`
      )
      .all(...blocked)) {
      counts[row.category] = Math.max(0, (counts[row.category] || 0) - row.n);
      total -= row.n;
    }
  }
  return { counts, total };
}

/* ------------------------------------------------------------------ */
/* 详情                                                                */
/* ------------------------------------------------------------------ */

export function getThread(id, viewer = null) {
  const row = db
    .prepare(
      `SELECT t.*,
              (SELECT COUNT(*) FROM forum_posts p
                WHERE p.thread_id = t.id AND p.deleted_at IS NULL AND p.hidden_at IS NULL) AS reply_count
       FROM forum_threads t WHERE t.id = ?`
    )
    .get(Number(id));
  if (!row) return { error: 'Thread not found.', status: 404 };

  const blocked = blockedIds(viewer);
  const state = visibleTo(row, viewer, blocked);
  if (state === false) return { error: 'Thread not found.', status: 404 };
  if (state === 'blocked') return { error: 'You blocked this author.', status: 403 };

  const postRows = db
    .prepare(
      `SELECT p.* FROM forum_posts p WHERE p.thread_id = ?
       ORDER BY p.created_at ASC, p.id ASC`
    )
    .all(row.id);

  let byBlock = 0;
  const shown = postRows.filter((p) => {
    const state = visibleTo(p, viewer, blocked);
    if (state === 'blocked') byBlock += 1;
    return state === true;
  });

  const attached = attachAuthors([row, ...shown], viewer, blocked);
  const [threadEntry, ...postEntries] = attached;

  const pinnedFlags = threadFlags(row, viewer);

  return {
    thread: {
      ...threadShape(threadEntry.row, viewer, threadEntry.author, threadEntry.cosmetics),
      ...pinnedFlags,
      deleted: Boolean(row.deleted_at),
      hidden: Boolean(row.hidden_at),
      hiddenReason: row.hidden_reason || null
    },
    posts: postEntries.map(({ row: p, author, cosmetics }) =>
      postShape(p, viewer, author, cosmetics)
    ),
    blockedCount: byBlock,
    categories: FORUM_CATEGORY_KEYS
  };
}

/* ------------------------------------------------------------------ */
/* 写入                                                                */
/* ------------------------------------------------------------------ */

/** 最近 window 毫秒内，这个用户成功发了几条。被拒的请求不进表，也就算不进来。 */
function recentCount(table, userId, windowMs) {
  const since = new Date(Date.now() - windowMs).toISOString();
  return db
    .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE author_id = ? AND created_at >= ?`)
    .get(userId, since).n;
}

export function threadQuota(user) {
  const used = recentCount('forum_threads', user.id, THREAD_WINDOW_MS);
  return { used, limit: THREAD_LIMIT, remaining: Math.max(0, THREAD_LIMIT - used) };
}

export function replyQuota(user) {
  const used = recentCount('forum_posts', user.id, POST_WINDOW_MS);
  return { used, limit: POST_LIMIT, remaining: Math.max(0, POST_LIMIT - used) };
}

/**
 * 新账号闸门 —— 已移除。这里是它曾经存在的地方，以及为什么删掉它。
 *
 * 原来的规则：注册不满 24 小时的账号，只能在「建议反馈」开新帖，
 * 其余七个板块在发帖下拉框里全部 disabled。
 *
 * 后果是拥有者实测时看到的现象：
 *   「那个只能进行反馈的论坛，没办法切换到其他板块」
 *   「点击没反应，或者压根就没有出现鼠标放在上面的那种感觉」
 * 后者是原生 <select> 的 disabled <option> 的真实表现 ——
 * 它不是 bug，它就是"点不动"。
 *
 * 这条规则解决的是一个这个平台还没有的问题（刷屏），
 * 却制造了一个它已经有问题（新玩家没地方说话）。
 * 反滥用留给 threadQuota：10 分钟 3 帖，拦的是行为，不是身份。
 * 一个十个人的论坛不需要新人观察期。
 */

export function createThread(user, input) {
  const category = String(input?.category || '');
  if (!isCategory(category)) return { error: 'Pick a category.', status: 400 };
  if (ADMIN_ONLY_CATEGORIES.includes(category) && !canModerate(user)) {
    return { error: 'Only admins can post in HPA news.', status: 403 };
  }



  const quota = threadQuota(user);
  if (quota.used >= quota.limit) {
    return {
      error: `That is ${quota.limit} new threads in 10 minutes. Give it a minute — you can still reply.`,
      status: 429
    };
  }

  const clean = cleanThreadInput(input);
  if (clean.error) return { error: clean.error, status: 400 };

  // 自动过滤（server/moderation.js）：命中的先扣下，不发布，等人点一下。
  // 新账号 + 链接、卖号代打、24 小时内同样的话又说一遍，都走这条路。
  const screen = screenContent({ user, kind: 'thread', category, title: clean.title, body: clean.body });
  if (screen.verdict === 'hold') {
    const holdId = holdContent({
      user,
      kind: 'thread',
      category,
      title: clean.title,
      body: clean.body,
      reasons: screen.reasons
    });
    audit(user.id, 'forum.thread.held', `hold=${holdId} ${screen.reasons.map((r) => r.code).join(',')}`);
    return {
      held: true,
      holdId,
      message: 'Held for review. An admin will look at it — nothing was thrown away.'
    };
  }

  const info = db
    .prepare(
      `INSERT INTO forum_threads (category, title, body, author_id, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(category, clean.title, clean.body, user.id, now());

  audit(user.id, 'forum.thread.create', `#${info.lastInsertRowid} ${clean.title.slice(0, 60)}`);
  return { id: Number(info.lastInsertRowid) };
}

export function createReply(user, threadId, input) {
  const thread = db.prepare('SELECT * FROM forum_threads WHERE id = ?').get(Number(threadId));
  if (!thread) return { error: 'Thread not found.', status: 404 };

  // 管理员可以回复被下架的帖子（用来留一句"已处理"），其他人不行。
  if (thread.hidden_at && !canModerate(user)) return { error: 'Thread not found.', status: 404 };
  if (thread.deleted_at && !canModerate(user) && Number(thread.author_id) !== Number(user.id)) {
    return { error: 'Thread not found.', status: 404 };
  }
  if (thread.locked) return { error: 'This thread is locked.', status: 403 };

  const quota = replyQuota(user);
  if (quota.used >= quota.limit) {
    return { error: `That is ${quota.limit} replies in 10 minutes. Take a breath.`, status: 429 };
  }

  const clean = cleanReplyInput(input);
  if (clean.error) return { error: clean.error, status: 400 };

  // 管理员参与讨论时不过滤：他们本来就有下架权限，扣下自己的话只会让处理变慢。
  if (!canModerate(user)) {
    const screen = screenContent({ user, kind: 'reply', threadId: thread.id, body: clean.body });
    if (screen.verdict === 'hold') {
      const holdId = holdContent({ user, kind: 'reply', threadId: thread.id, body: clean.body, reasons: screen.reasons });
      audit(user.id, 'forum.reply.held', `hold=${holdId} thread=${thread.id} ${screen.reasons.map((r) => r.code).join(',')}`);
      return {
        held: true,
        holdId,
        message: 'Held for review. An admin will look at it — nothing was thrown away.'
      };
    }
  }

  const info = db
    .prepare('INSERT INTO forum_posts (thread_id, author_id, body, created_at) VALUES (?, ?, ?, ?)')
    .run(thread.id, user.id, clean.body, now());

  return { id: Number(info.lastInsertRowid) };
}

export function editThread(user, threadId, input) {
  const row = db.prepare('SELECT * FROM forum_threads WHERE id = ?').get(Number(threadId));
  if (!row) return { error: 'Thread not found.', status: 404 };
  if (!canEdit(user, row)) return { error: 'You can only edit your own threads.', status: 403 };
  if (row.deleted_at) return { error: 'This thread is deleted.', status: 400 };

  const clean = cleanThreadInput({ title: input?.title ?? row.title, body: input?.body ?? row.body });
  if (clean.error) return { error: clean.error, status: 400 };

  db.prepare('UPDATE forum_threads SET title = ?, body = ?, edited_at = ?, edited_by = ? WHERE id = ?').run(
    clean.title,
    clean.body,
    now(),
    user.id,
    row.id
  );

  if (!isAuthor(user, row)) {
    audit(user.id, 'forum.thread.edit-as-admin', `#${row.id} author=${row.author_id}`);
  }
  return { ok: true };
}

export function editPost(user, postId, input) {
  const row = db.prepare('SELECT * FROM forum_posts WHERE id = ?').get(Number(postId));
  if (!row) return { error: 'Reply not found.', status: 404 };
  if (!canEdit(user, row)) return { error: 'You can only edit your own replies.', status: 403 };
  if (row.deleted_at) return { error: 'This reply is deleted.', status: 400 };

  const clean = cleanReplyInput({ body: input?.body ?? row.body });
  if (clean.error) return { error: clean.error, status: 400 };

  db.prepare('UPDATE forum_posts SET body = ?, edited_at = ? WHERE id = ?').run(clean.body, now(), row.id);
  if (!isAuthor(user, row)) audit(user.id, 'forum.post.edit-as-admin', `#${row.id} author=${row.author_id}`);
  return { ok: true };
}

/**
 * 删除是软删。作者删自己的：只打 deleted_at。
 * 管理员删别人的：同时写 audit，因为「我的帖子为什么不见了」必须有据可查。
 */
export function deleteThread(user, threadId) {
  const row = db.prepare('SELECT * FROM forum_threads WHERE id = ?').get(Number(threadId));
  if (!row) return { error: 'Thread not found.', status: 404 };
  if (!canDelete(user, row)) return { error: 'You can only delete your own threads.', status: 403 };
  if (row.deleted_at) return { ok: true };

  db.prepare('UPDATE forum_threads SET deleted_at = ? WHERE id = ?').run(now(), row.id);
  if (!isAuthor(user, row)) {
    audit(user.id, 'forum.thread.delete-as-admin', `#${row.id} "${row.title.slice(0, 60)}" author=${row.author_id}`);
  }
  return { ok: true };
}

export function deletePost(user, postId) {
  const row = db.prepare('SELECT * FROM forum_posts WHERE id = ?').get(Number(postId));
  if (!row) return { error: 'Reply not found.', status: 404 };
  if (!canDelete(user, row)) return { error: 'You can only delete your own replies.', status: 403 };
  if (row.deleted_at) return { ok: true };

  db.prepare('UPDATE forum_posts SET deleted_at = ? WHERE id = ?').run(now(), row.id);
  if (!isAuthor(user, row)) {
    audit(user.id, 'forum.post.delete-as-admin', `#${row.id} thread=${row.thread_id} author=${row.author_id}`);
  }
  return { ok: true };
}

export function pinThread(user, threadId, pinned) {
  if (!canModerate(user)) return { error: 'Admin access required.', status: 403 };
  const row = db.prepare('SELECT * FROM forum_threads WHERE id = ?').get(Number(threadId));
  if (!row) return { error: 'Thread not found.', status: 404 };
  db.prepare('UPDATE forum_threads SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, row.id);
  audit(user.id, pinned ? 'forum.thread.pin' : 'forum.thread.unpin', `#${row.id}`);
  return { ok: true };
}

export function lockThread(user, threadId, locked) {
  if (!canModerate(user)) return { error: 'Admin access required.', status: 403 };
  const row = db.prepare('SELECT * FROM forum_threads WHERE id = ?').get(Number(threadId));
  if (!row) return { error: 'Thread not found.', status: 404 };
  db.prepare('UPDATE forum_threads SET locked = ? WHERE id = ?').run(locked ? 1 : 0, row.id);
  audit(user.id, locked ? 'forum.thread.lock' : 'forum.thread.unlock', `#${row.id}`);
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* 举报                                                                */
/* ------------------------------------------------------------------ */

/**
 * 举报。target 必须是真实存在的主题或回复 —— 否则举报箱里会堆出一种
 * 「谁也点不开」的空条目，处理的人只能盲判。
 */
export function reportContent(user, input) {
  const targetType = String(input?.targetType || '');
  const targetId = Number(input?.targetId);
  if (!['thread', 'post'].includes(targetType)) return { error: 'Unknown target.', status: 400 };
  if (!Number.isInteger(targetId) || targetId <= 0) return { error: 'Unknown target.', status: 400 };

  const table = targetType === 'thread' ? 'forum_threads' : 'forum_posts';
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(targetId);
  if (!row) return { error: 'That content does not exist.', status: 404 };
  if (Number(row.author_id) === Number(user.id)) return { error: 'You cannot report your own post.', status: 400 };

  const reason = String(input?.reason || '');
  if (!REPORT_REASONS.includes(reason)) return { error: 'Pick a reason.', status: 400 };
  const note = clampText(input?.note, NOTE_MAX) || null;

  const existing = db
    .prepare('SELECT * FROM forum_reports WHERE reporter_id = ? AND target_type = ? AND target_id = ?')
    .get(user.id, targetType, targetId);
  if (existing) {
    // 重复举报不报错：用户点两次不该看到红色提示。但也不重复入队。
    return { ok: true, duplicate: true, id: existing.id };
  }

  const info = db
    .prepare(
      `INSERT INTO forum_reports (target_type, target_id, reporter_id, reason, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(targetType, targetId, user.id, reason, note, now());

  return { ok: true, id: Number(info.lastInsertRowid) };
}

/** 审核队列。带上被举报内容的摘要，处理的人不用再点进去猜。 */
export function listReports({ status = 'open', page = 1, pageSize = 30 } = {}) {
  const valid = ['open', 'resolved', 'dismissed', 'all'];
  const state = valid.includes(status) ? status : 'open';
  const size = Math.max(1, Math.min(100, Number(pageSize) || 30));
  const offset = (Math.max(1, Number(page) || 1) - 1) * size;
  const clause = state === 'all' ? '' : 'WHERE r.status = ?';
  const args = state === 'all' ? [] : [state];

  const total = db.prepare(`SELECT COUNT(*) n FROM forum_reports r ${clause}`).get(...args).n;
  const rows = db
    .prepare(
      `SELECT r.*, ru.username AS reporter_name,
              hu.username AS handler_name
       FROM forum_reports r
       LEFT JOIN users ru ON ru.id = r.reporter_id
       LEFT JOIN users hu ON hu.id = r.handled_by
       ${clause}
       ORDER BY r.created_at DESC LIMIT ? OFFSET ?`
    )
    .all(...args, size, offset);

  const reports = rows.map((row) => {
    let target = null;
    if (row.target_type === 'thread') {
      const t = db
        .prepare('SELECT id, title, body, author_id, deleted_at, hidden_at FROM forum_threads WHERE id = ?')
        .get(row.target_id);
      if (t) {
        const author = db.prepare('SELECT username FROM users WHERE id = ?').get(t.author_id);
        target = {
          kind: 'thread',
          id: t.id,
          title: t.title,
          excerpt: t.body.slice(0, 180),
          author: author?.username || 'deleted account',
          removed: Boolean(t.deleted_at || t.hidden_at)
        };
      }
    } else {
      const p = db
        .prepare('SELECT id, thread_id, body, author_id, deleted_at, hidden_at FROM forum_posts WHERE id = ?')
        .get(row.target_id);
      if (p) {
        const author = db.prepare('SELECT username FROM users WHERE id = ?').get(p.author_id);
        const thread = db.prepare('SELECT title FROM forum_threads WHERE id = ?').get(p.thread_id);
        target = {
          kind: 'post',
          id: p.id,
          threadId: p.thread_id,
          threadTitle: thread?.title || null,
          excerpt: p.body.slice(0, 180),
          author: author?.username || 'deleted account',
          removed: Boolean(p.deleted_at || p.hidden_at)
        };
      }
    }
    return {
      id: row.id,
      targetType: row.target_type,
      targetId: row.target_id,
      reason: row.reason,
      note: row.note,
      status: row.status,
      action: row.action,
      createdAt: row.created_at,
      reporter: row.reporter_name || 'deleted account',
      handledBy: row.handler_name || null,
      handledAt: row.handled_at,
      target
    };
  });

  return { reports, total, page: Math.max(1, Number(page) || 1), pageSize: size, status: state };
}

export function openReportCount() {
  return db.prepare("SELECT COUNT(*) n FROM forum_reports WHERE status = 'open'").get().n;
}

/**
 * 处理一条举报。
 *
 * action:
 *   none    —— 内容没问题，驳回举报
 *   hide    —— 下架被举报的内容
 *   delete  —— 软删被举报的内容（保留原作者可见）
 *
 * 「驳回」也要写 status，否则同一批内容会反复出现在队列里。
 * 同一目标上的其它未处理举报一起去重，不然一次下架后队列里还剩 5 条同一条内容的举报。
 */
export function resolveReport(user, reportId, input) {
  if (!canModerate(user)) return { error: 'Admin access required.', status: 403 };
  const action = String(input?.action || '');
  if (!['none', 'hide', 'delete'].includes(action)) return { error: 'Pick an action.', status: 400 };
  const note = clampText(input?.note, NOTE_MAX) || null;

  const report = db.prepare('SELECT * FROM forum_reports WHERE id = ?').get(Number(reportId));
  if (!report) return { error: 'Report not found.', status: 404 };
  if (report.status !== 'open') return { error: 'This report was already handled.', status: 409 };

  const table = report.target_type === 'thread' ? 'forum_threads' : 'forum_posts';
  const target = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(report.target_id);
  if (!target) return { error: 'The reported content no longer exists.', status: 404 };

  if (action !== 'none') {
    if (action === 'hide') {
      db.prepare(
        `UPDATE ${table} SET hidden_at = ?, hidden_by = ?, hidden_reason = ? WHERE id = ?`
      ).run(now(), user.id, note || report.reason, report.target_id);
    } else {
      db.prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`).run(now(), report.target_id);
    }
  }

  const status = action === 'none' ? 'dismissed' : 'resolved';
  db.prepare(
    'UPDATE forum_reports SET status = ?, action = ?, handled_by = ?, handled_at = ? WHERE id = ?'
  ).run(status, action, user.id, now(), report.id);

  // 同一目标上的其它未处理举报一起结案：内容已经处理过一次，不该再排一次队。
  db.prepare(
    `UPDATE forum_reports SET status = ?, action = ?, handled_by = ?, handled_at = ?
     WHERE target_type = ? AND target_id = ? AND status = 'open' AND id != ?`
  ).run(status, action, user.id, now(), report.target_type, report.target_id, report.id);

  audit(
    user.id,
    `forum.report.${action}`,
    `report #${report.id} ${report.target_type} #${report.target_id}${note ? ` — ${note}` : ''}`
  );
  return { ok: true, status, action };
}

/* ------------------------------------------------------------------ */
/* 屏蔽                                                                */
/* ------------------------------------------------------------------ */

/**
 * 关于「屏蔽管理员」的一条判断，值得写下来：
 *
 * 一开始这里是硬拒（400），理由是「屏蔽管理员会让用户看不到公告，然后以为站点坏了」。
 * 但它同时把「我不想看某个管理员在讨论区的发言」这条正当需求也堵死了 ——
 * 公告是公告，管理员也是人。现在的做法是分开处理：
 *   - 公告板块的内容所有人都看得到，屏蔽对它无效（见 listThreads 的 category 例外）
 *   - 讨论区里照常按屏蔽过滤
 * 这样用户有出口，站点的关键信息也不会被自己藏起来。
 */
export function blockUser(user, targetId) {
  const id = Number(targetId);
  if (!Number.isInteger(id) || id <= 0) return { error: 'Unknown player.', status: 400 };
  if (id === Number(user.id)) return { error: 'You cannot block yourself.', status: 400 };
  const target = db.prepare('SELECT id, username, role FROM users WHERE id = ?').get(id);
  if (!target) return { error: 'Unknown player.', status: 404 };
  db.prepare('INSERT OR IGNORE INTO forum_blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)').run(
    user.id,
    id,
    now()
  );
  return { ok: true };
}

export function unblockUser(user, targetId) {
  const id = Number(targetId);
  const info = db.prepare('DELETE FROM forum_blocks WHERE user_id = ? AND blocked_id = ?').run(user.id, id);
  return { ok: true, removed: info.changes };
}

export function listBlocks(user) {
  const rows = db
    .prepare(
      `SELECT b.blocked_id, b.created_at, u.username, u.country
       FROM forum_blocks b JOIN users u ON u.id = b.blocked_id
       WHERE b.user_id = ? ORDER BY b.created_at DESC`
    )
    .all(user.id);
  const worn = wornForUsers(rows.map((r) => r.blocked_id));
  return rows.map((row) => {
    const cosmetics = worn.get(row.blocked_id) || noCosmetics();
    return {
      id: row.blocked_id,
      username: row.username,
      country: row.country,
      blockedAt: row.created_at,
      title: cosmetics.title,
      glow: cosmetics.glow
    };
  });
}

/** 管理员看到的「谁被谁屏蔽了」汇总。不做「自动解除」，只看得到。 */
export function blockSummary() {
  return db
    .prepare(
      `SELECT b.blocked_id, u.username, COUNT(*) AS blocked_by
       FROM forum_blocks b JOIN users u ON u.id = b.blocked_id
       GROUP BY b.blocked_id ORDER BY blocked_by DESC LIMIT 20`
    )
    .all()
    .map((row) => ({ id: row.blocked_id, username: row.username, blockedBy: row.blocked_by }));
}

/* ------------------------------------------------------------------ */
/* 管理端删除的主题（审核台用）                                          */
/* ------------------------------------------------------------------ */

export function hiddenThreads(limit = 20) {
  return db
    .prepare(
      `SELECT t.id, t.title, t.category, t.hidden_reason, t.hidden_at, u.username AS author
       FROM forum_threads t JOIN users u ON u.id = t.author_id
       WHERE t.hidden_at IS NOT NULL ORDER BY t.hidden_at DESC LIMIT ?`
    )
    .all(Number(limit))
    .map((row) => ({
      id: row.id,
      title: row.title,
      category: row.category,
      reason: row.hidden_reason,
      hiddenAt: row.hidden_at,
      author: row.author
    }));
}
