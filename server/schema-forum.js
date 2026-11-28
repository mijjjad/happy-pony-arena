/*
 * 论坛表结构（docs/ROADMAP.md 阶段 7）。
 *
 * 与 schema-tourney.js 同一套做法：进程启动时幂等执行，只加不改不删。
 * 论坛是第一个「玩家写内容」的子系统，所以这里的设计比别处更保守：
 *
 * 1. 软删除。作者删帖、管理员下架，都只是打时间戳。硬删会留下
 *    「回复的父帖不存在」这种半截数据，而且真要恢复时无从下手。
 * 2. 「作者删除」和「管理员下架」是两件事，字段分开（deleted_at / hidden_at）。
 *    合并成一个字段就说不清「是谁让它消失的」，用户会觉得被暗算。
 * 3. 回复数不存冗余列。用子查询现算，慢一点，但不可能和真实行数漂移。
 *    表很小，N+1 也不存在（一次 JOIN 拿完）。
 */

export const FORUM_CATEGORIES = [
  { key: 'general', name: 'Game talk', zh: '游戏讨论' },
  { key: 'weapons', name: 'Weapons', zh: '武器讨论' },
  { key: 'competitive', name: 'Competitive', zh: '竞技讨论' },
  { key: 'creative', name: 'Player work', zh: '玩家作品' },
  { key: 'fun', name: 'Fun stuff', zh: '趣味内容' },
  { key: 'announcements', name: 'HPA news', zh: 'HPA 公告' },
  { key: 'events', name: 'Events', zh: '赛事讨论' },
  { key: 'feedback', name: 'Feedback', zh: '建议反馈' }
];

export const FORUM_CATEGORY_KEYS = FORUM_CATEGORIES.map((c) => c.key);

/** 只有管理员能在这里开新帖：公告位被灌水就没人看了。 */
export const ADMIN_ONLY_CATEGORIES = ['announcements'];

/** 新账号（注册不满 1 天）只能在建议反馈开新帖。 */

export const FORUM_DDL = `
CREATE TABLE IF NOT EXISTS forum_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pinned INTEGER NOT NULL DEFAULT 0,
  locked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  edited_at TEXT,
  edited_by INTEGER REFERENCES users(id),
  deleted_at TEXT,
  hidden_at TEXT,
  hidden_by INTEGER REFERENCES users(id),
  hidden_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_forum_threads_feed ON forum_threads(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_forum_threads_author ON forum_threads(author_id, created_at DESC);

CREATE TABLE IF NOT EXISTS forum_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES forum_threads(id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  edited_at TEXT,
  deleted_at TEXT,
  hidden_at TEXT,
  hidden_by INTEGER REFERENCES users(id),
  hidden_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_forum_posts_thread ON forum_posts(thread_id, created_at);
CREATE INDEX IF NOT EXISTS idx_forum_posts_author ON forum_posts(author_id, created_at DESC);

-- 举报箱。同一个举报人对同一条内容只能举报一次（唯一索引），
-- 否则刷屏举报能把审核队列淹掉。
CREATE TABLE IF NOT EXISTS forum_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  action TEXT,
  created_at TEXT NOT NULL,
  handled_by INTEGER REFERENCES users(id),
  handled_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_forum_reports_once
  ON forum_reports(reporter_id, target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_forum_reports_queue ON forum_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_forum_reports_target ON forum_reports(target_type, target_id);

-- 自动过滤扣下的内容（server/moderation.js）。
-- 不进 forum_threads / forum_posts，所以作者本人和管理台之外谁都看不到；
-- 管理员点 Approve 时按原分类/楼层真的插入，等于「晚几分钟发布」。
-- reasons 是 JSON 数组，存的是命中的规则码和具体数字，方便回头看规则是不是太粗。
CREATE TABLE IF NOT EXISTS content_holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  category TEXT,
  thread_id INTEGER,
  title TEXT,
  body TEXT NOT NULL,
  reasons TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  handled_by INTEGER REFERENCES users(id),
  handled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_content_holds_queue ON content_holds(status, created_at);

-- 屏蔽是单向的、私人的：我屏蔽你，我看不到你，别人不受影响，你也不知道。
-- 不设「互斥对称」是因为那会让屏蔽变成一种社交武器。
CREATE TABLE IF NOT EXISTS forum_blocks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS idx_forum_blocks_blocked ON forum_blocks(blocked_id);
`;

/** Apply the forum schema. Idempotent. */
export function ensureForumSchema(db) {
  db.exec(FORUM_DDL);
}
