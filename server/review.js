/**
 * 复核队列（review queue）。
 *
 * 先说清楚这个项目挡不住什么：战绩是从玩家自己机器上的注册表读出来、由客户端
 * 上报的，服务端没有第二份真相可以比对。所以"绝对伪造不了"是不成立的承诺，
 * 谁这么说谁在骗自己。
 *
 * 能做的是三件事，这里负责第三件：
 *   1. 上报格式上**不可能的**东西直接拒绝（见 tourney.js 的 assertPlausible）；
 *   2. 可能但不寻常的东西**留痕**（behavior_flags）；
 *   3. 把痕迹变成**一个人看得懂的队列**，让负责人可以一眼看完再决定。
 *
 * 刻意不做自动封禁，也不做"有标记就不上榜"：像 low-output（0 杀、低分）
 * 是打辅助的人，不是作弊；自动处罚会先打死自己人。真正要摘人的时候，
 * 用现成的账号状态（suspended）——那一步必须由人按下。
 */
import { db } from './db.js';

/** 进队列的标记种类。看清了再加，别把"打法难看"当成"数据可疑"。 */
export const REVIEW_KINDS = ['burst-ingest', 'fast-placement', 'low-output'];

const placeholders = REVIEW_KINDS.map(() => '?').join(', ');

/** 一个人未复核的标记明细。 */
export function reviewState(userId) {
  const rows = db
    .prepare(
      `SELECT kind, COUNT(*) AS n, MIN(created_at) AS since
       FROM behavior_flags WHERE user_id = ? AND reviewed = 0 AND kind IN (${placeholders})
       GROUP BY kind`
    )
    .all(userId, ...REVIEW_KINDS);
  return {
    flagged: rows.length > 0,
    kinds: rows.map((row) => ({ kind: row.kind, count: row.n, since: row.since }))
  };
}

/**
 * 管理台队列：按人聚合，最旧的在前面。
 *
 * 额外给两个判断用的数字（不参与任何自动决策）：
 *   - `since`：最早一条标记的时间，队列按它排，先来后到；
 *   - `lastResult`：最近一次上报的结论，方便一眼看出是"一直在打"还是"报了一次就停"。
 */
export function pendingReview(limit = 50) {
  const rows = db
    .prepare(
      `SELECT f.user_id, u.username, u.status, COUNT(*) AS flags, MIN(f.created_at) AS since,
              GROUP_CONCAT(DISTINCT f.kind) AS kinds,
              (SELECT MAX(created_at) FROM behavior_flags b WHERE b.user_id = f.user_id) AS latest
       FROM behavior_flags f JOIN users u ON u.id = f.user_id
       WHERE f.reviewed = 0 AND f.kind IN (${placeholders})
       GROUP BY f.user_id
       ORDER BY since ASC LIMIT ?`
    )
    .all(...REVIEW_KINDS, limit);

  const matches = db.prepare(
    `SELECT COUNT(*) AS n FROM tourney_matches WHERE user_id = ?`
  );

  return rows.map((row) => ({
    userId: row.user_id,
    username: row.username,
    status: row.status,
    flags: row.flags,
    since: row.since,
    latest: row.latest,
    kinds: String(row.kinds || '').split(',').filter(Boolean),
    matches: matches.get(row.user_id).n
  }));
}

/** 复核通过：把这个人的待复核标记全部标成已看。返回清掉了几条。 */
export function clearReview(userId) {
  return db
    .prepare('UPDATE behavior_flags SET reviewed = 1 WHERE user_id = ? AND reviewed = 0')
    .run(userId).changes;
}
