/**
 * Hall of Fame（阶段 11）。
 *
 * 只读，只读**已经发生过的**东西：
 *   - 历届冠军：来自 `season_standings` 的第 1 名（结算时冻结的，不会改）
 *   - 历史纪录：峰值 ELO / 最长连胜 / 最多场次 / 最多击杀
 *   - 历史顶尖：把"当前峰值"和"历届赛季峰值"放在一起取最高
 *
 * 这里刻意不做的事：不发奖、不算分、不改变任何人的状态。
 * 它是荣誉墙，不是评分系统的一部分。
 */
import { db } from './db.js';
import { tierSummary } from './ranks.js';

const RECENT_DAYS = 60;

function daysSince(iso) {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return null;
  return Math.floor((Date.now() - then) / 864e5);
}

/** 历届冠军，最新在前。 */
export function champions(limit = 12) {
  return db
    .prepare(
      `SELECT se.id AS season_id, se.number, se.name, se.closed_at,
              s.user_id, s.rank, s.elo, s.season_matches, s.season_wins, u.username, u.country
       FROM season_standings s
       JOIN seasons se ON se.id = s.season_id
       JOIN users u ON u.id = s.user_id
       WHERE s.rank = 1 AND se.closed_at IS NOT NULL AND se.is_public = 1 AND u.status = 'active'
       ORDER BY se.number DESC LIMIT ?`
    )
    .all(limit)
    .map((row) => ({
      seasonId: row.season_id,
      number: row.number,
      seasonName: row.name,
      closedAt: row.closed_at,
      userId: row.user_id,
      username: row.username,
      country: row.country,
      elo: row.elo,
      matches: row.season_matches,
      wins: row.season_wins,
      tier: tierSummary(row.elo)
    }));
}

function best(rows, key) {
  return rows.reduce((top, row) => (top === null || row[key] > top[key] ? row : top), null);
}

/**
 * 四项历史纪录。每项都带"这个数字是怎么来的"，因为孤零零的数字没有说服力。
 * 只用仍在 active 的账号，避免已删除/演示账号挂在墙上。
 */
export function records() {
  const rows = db
    .prepare(
      `SELECT r.user_id, u.username, r.peak_elo, r.best_streak, r.matches, r.total_kills,
              (SELECT MAX(s.peak_elo) FROM season_standings s WHERE s.user_id = r.user_id) AS frozen_peak
       FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE u.status = 'active' AND u.is_demo = 0 AND r.placement_done = 1`
    )
    .all();

  const peak = best(rows, 'peak_elo');
  const streak = best(rows, 'best_streak');
  const played = best(rows, 'matches');
  const kills = best(rows, 'total_kills');

  return [
    peak && peak.peak_elo > 0
      ? { key: 'peak', value: peak.peak_elo, userId: peak.user_id, username: peak.username, unit: 'ELO' }
      : null,
    streak && streak.best_streak > 0
      ? { key: 'streak', value: streak.best_streak, userId: streak.user_id, username: streak.username, unit: 'wins in a row' }
      : null,
    played && played.matches > 0
      ? { key: 'matches', value: played.matches, userId: played.user_id, username: played.username, unit: 'recorded matches' }
      : null,
    kills && kills.total_kills > 0
      ? { key: 'kills', value: kills.total_kills, userId: kills.user_id, username: kills.username, unit: 'kills' }
      : null
  ].filter(Boolean);
}

/** 历史顶尖：按"生涯峰值"排，当前 ELO 一并给出。 */
export function legends(limit = 10) {
  const rows = db
    .prepare(
      `SELECT r.user_id, u.username, u.country, r.elo, MAX(r.peak_elo,
                COALESCE((SELECT MAX(s.peak_elo) FROM season_standings s WHERE s.user_id = r.user_id), 0)) AS career_peak,
              r.matches, r.wins, r.best_streak, r.updated_at
       FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE u.status = 'active' AND u.is_demo = 0 AND r.placement_done = 1
       ORDER BY career_peak DESC, r.matches DESC LIMIT ?`
    )
    .all(limit);

  return rows.map((row) => {
    const idleDays = daysSince(row.updated_at);
    return {
      userId: row.user_id,
      username: row.username,
      country: row.country,
      elo: row.elo,
      careerPeak: row.career_peak,
      matches: row.matches,
      wins: row.wins,
      bestStreak: row.best_streak,
      tier: tierSummary(row.career_peak),
      idleDays,
      /** 两个月没动过 = 标成 retired，但不从墙上撤下来。 */
      retired: idleDays !== null && idleDays > RECENT_DAYS
    };
  });
}

export function hallOfFame() {
  const champs = champions();
  const recs = records();
  const board = legends();
  return {
    champions: champs,
    records: recs,
    legends: board,
    counts: {
      seasons: champs.length,
      legends: board.length
    },
    /** 一面空墙也要说得清楚：为什么现在是空的。 */
    seeded: champs.length > 0 || recs.length > 0
  };
}
