/**
 * 赛季（阶段 9 · A 方案）。
 *
 * 一句话：**赛季不重算 ELO。**
 *
 * 锦标赛 laddder 是一条连续的线，`tourney_ratings` 里只有"现在"。
 * 赛季是一段被冻结下来的截面：结算时把当时的积分榜抄进 `season_standings`，
 * 从此不再变。所以：
 *
 *   - 玩家分数不会因为换季被重置或打折（那是 B 方案，会改变所有人的分数，没被批准）；
 *   - 历届冠军、历届前十是**当时真实的样子**，不会被后来的比赛篡改；
 *   - 进行中的赛季直接读 `tourney_ratings`（活的），结算后改读冻结表（死的）。
 *
 * 赛季窗口按 `seasons.start_at / end_at` 算，场次和净涨分用 `tourney_matches.played_at`
 * 落在窗口内来统计 —— 和官方 14 天一轮的节奏对齐，但**不假设**我们知道官方的赛季编号。
 */
import { db } from './db.js';
import { audit } from './lib.js';
import { tierSummary } from './ranks.js';

const SEASON_COLUMNS = 'id, number, name, status, start_at, end_at, description, is_public, champion_user_id, closed_at';

function seasonRow(id) {
  return db.prepare(`SELECT ${SEASON_COLUMNS} FROM seasons WHERE id = ?`).get(Number(id)) || null;
}

/** 窗口内每人一场统计：场次 / 胜场 / 净涨分。 */
function windowStats(startAt, endAt) {
  const rows = db
    .prepare(
      `SELECT user_id, COUNT(*) AS n, COALESCE(SUM(won), 0) AS w, COALESCE(SUM(elo_delta), 0) AS gain
       FROM tourney_matches
       WHERE played_at >= ? AND played_at <= ?
       GROUP BY user_id`
    )
    .all(startAt, endAt);
  return new Map(rows.map((row) => [row.user_id, row]));
}

/**
 * 一个赛季的榜。
 *
 * 已结算 → 读冻结表；进行中 → 读实时的 `tourney_ratings`（只算完成定级的人）。
 * 排序一律 ELO 降序；冻结表的 rank 是结算时写下的，不会再变。
 */
export function seasonBoard(season, limit = 50) {
  if (!season) return [];

  const frozen = db
    .prepare(
      `SELECT s.*, u.username, u.country
       FROM season_standings s JOIN users u ON u.id = s.user_id
       WHERE s.season_id = ? ORDER BY s.rank ASC LIMIT ?`
    )
    .all(season.id, limit);

  if (frozen.length) {
    return frozen.map((row) => ({
      rank: row.rank,
      userId: row.user_id,
      username: row.username,
      country: row.country,
      elo: row.elo,
      peakElo: row.peak_elo,
      seasonMatches: row.season_matches,
      seasonWins: row.season_wins,
      seasonGain: row.season_gain,
      tier: tierSummary(row.elo),
      frozen: true
    }));
  }

  const stats = windowStats(season.start_at, season.end_at);
  const rows = db
    .prepare(
      `SELECT r.user_id, r.elo, r.peak_elo, r.matches, r.wins, u.username, u.country
       FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE r.placement_done = 1 AND u.status = 'active' AND u.is_demo = 0
       ORDER BY r.elo DESC, r.matches DESC, r.wins DESC`
    )
    .all();

  // 只列**这个赛季窗口内真的打过比赛**的人。ELO 是连续的，但"本赛季榜"必须
  // 从零开始 —— 否则新赛季一开张就 inherited 上赛季的名次，等于没换季。
  return rows
    .filter((row) => stats.has(row.user_id))
    .map((row, index) => {
      const stat = stats.get(row.user_id);
      return {
        rank: index + 1,
        userId: row.user_id,
        username: row.username,
        country: row.country,
        elo: row.elo,
        peakElo: row.peak_elo,
        seasonMatches: stat.n,
        seasonWins: stat.w,
        seasonGain: stat.gain,
        tier: tierSummary(row.elo),
        frozen: false
      };
    });
}

function windowMatchCount(season) {
  return db
    .prepare('SELECT COUNT(*) AS n FROM tourney_matches WHERE played_at >= ? AND played_at <= ?')
    .get(season.start_at, season.end_at).n;
}

function shape(season, extra = {}) {
  return {
    id: season.id,
    number: season.number,
    name: season.name,
    status: season.status,
    startAt: season.start_at,
    endAt: season.end_at,
    description: season.description,
    settled: Boolean(season.closed_at),
    /** 窗口已经过了但还没结算：页面要能说出"在等结算"，而不是显示倒计时归零。 */
    overdue: season.status === 'active' && Date.now() > new Date(season.end_at).getTime(),
    championId: season.champion_user_id,
    ...extra
  };
}

/** 列表页用：进行中的赛季 + 历届归档。 */
export function listSeasons() {
  const seasons = db
    .prepare(`SELECT ${SEASON_COLUMNS} FROM seasons WHERE is_public = 1 ORDER BY number DESC`)
    .all();

  const rows = seasons.map((season) => {
    const board = seasonBoard(season, 10);
    // 冠军只有在结算之后才存在。进行中的赛季第一名叫"领先者"，
    // 不能提前给他一个还没赢下来的头衔。
    const leader = board[0]
      ? { userId: board[0].userId, username: board[0].username, elo: board[0].elo }
      : null;
    return shape(season, {
      players: board.length,
      matches: windowMatchCount(season),
      champion: season.closed_at ? leader : null,
      leader: season.closed_at ? null : leader,
      podium: board.slice(0, 3)
    });
  });

  const active = rows.find((row) => row.status === 'active') || null;
  return { active, seasons: rows };
}

/**
 * 某个人眼里的"当前赛季"：赛季本身 + 他在这个赛季的位置。
 * 没进榜（这季还没打）时 `you` 为 null —— 前端据此给不同的文案。
 */
export function currentSeasonFor(userId) {
  const season = db
    .prepare(`SELECT ${SEASON_COLUMNS} FROM seasons WHERE status = 'active' AND is_public = 1 ORDER BY number DESC LIMIT 1`)
    .get();
  if (!season) return null;

  const board = seasonBoard(season, 500);
  const index = board.findIndex((row) => row.userId === userId);
  return {
    season: shape(season, {
      players: board.length,
      matches: windowMatchCount(season),
      champion: null,
      leader: board[0]
        ? { userId: board[0].userId, username: board[0].username, elo: board[0].elo }
        : null,
      podium: board.slice(0, 3)
    }),
    you: index >= 0 ? board[index] : null
  };
}

/** 详情页用：完整榜 + 成就。 */
export function seasonDetail(id, limit = 50) {
  const season = seasonRow(id);
  if (!season || season.is_public === 0) return null;

  const board = seasonBoard(season, limit);
  const awards = db
    .prepare(
      `SELECT a.kind, a.label, a.detail, u.username, u.id AS user_id
       FROM achievements a JOIN users u ON u.id = a.user_id
       WHERE a.season_id = ? ORDER BY a.kind = 'champion' DESC, a.id ASC LIMIT 12`
    )
    .all(season.id);

  const leader = board[0]
    ? { userId: board[0].userId, username: board[0].username, elo: board[0].elo }
    : null;

  return {
    season: shape(season, {
      players: board.length,
      matches: windowMatchCount(season),
      champion: season.closed_at ? leader : null,
      leader: season.closed_at ? null : leader,
      podium: board.slice(0, 3)
    }),
    standings: board,
    awards: awards.map((row) => ({
      kind: row.kind,
      label: row.label,
      detail: row.detail,
      userId: row.user_id,
      username: row.username
    }))
  };
}

/**
 * 结算：把当前积分榜冻结成这个赛季的最终成绩。
 *
 * 幂等 —— 已经冻结过就直接返回，不会重复发成就、也不会用现在的数据覆盖历史。
 */
/** 某个人的历届赛季成绩（结算过的才有），给个人主页用。 */
export function playerSeasons(userId, limit = 12) {
  return db
    .prepare(
      `SELECT s.rank, s.elo, s.season_matches, s.season_wins, s.season_gain, s.frozen_at,
              se.id AS season_id, se.number, se.name, se.status
       FROM season_standings s JOIN seasons se ON se.id = s.season_id
       WHERE s.user_id = ? AND se.is_public = 1
       ORDER BY se.number DESC LIMIT ?`
    )
    .all(userId, limit)
    .map((row) => ({
      seasonId: row.season_id,
      number: row.number,
      name: row.name,
      status: row.status,
      rank: row.rank,
      elo: row.elo,
      matches: row.season_matches,
      wins: row.season_wins,
      gain: row.season_gain,
      frozenAt: row.frozen_at
    }));
}

export function settleSeason(id, actorId) {
  const season = seasonRow(id);
  if (!season) throw new Error('Season not found.');

  const already = db.prepare('SELECT COUNT(*) AS n FROM season_standings WHERE season_id = ?').get(season.id).n;
  if (already) return { season: seasonRow(season.id), settled: false, reason: 'already-settled' };

  const board = seasonBoard(season, 1000);
  const now = new Date().toISOString();

  const write = db.transaction(() => {
    const insert = db.prepare(
      `INSERT INTO season_standings
         (season_id, user_id, rank, elo, peak_elo, season_matches, season_wins, season_gain, frozen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of board) {
      insert.run(
        season.id,
        row.userId,
        row.rank,
        row.elo,
        row.peakElo,
        row.seasonMatches,
        row.seasonWins,
        row.seasonGain,
        now
      );
    }

    db.prepare("UPDATE seasons SET status = 'ended', champion_user_id = ?, closed_at = ? WHERE id = ?").run(
      board[0]?.userId ?? null,
      now,
      season.id
    );

    const award = db.prepare(
      'INSERT INTO achievements (user_id, season_id, kind, label, detail, earned_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    board.slice(0, 10).forEach((row) => {
      if (row.rank === 1) {
        award.run(
          row.userId,
          season.id,
          'champion',
          `${season.name} Champion`,
          `Finished #1 with ${row.elo} ELO.`,
          now
        );
      } else {
        award.run(row.userId, season.id, 'top10', `${season.name} Top 10`, `Finished #${row.rank} with ${row.elo} ELO.`, now);
      }
    });
  });

  write();
  audit(actorId, 'season.settle', `${season.name} settled with ${board.length} ranked player(s).`);
  return { season: seasonRow(season.id), settled: true, players: board.length };
}
