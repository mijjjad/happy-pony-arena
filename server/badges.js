/**
 * 成就徽章 —— 定义、判定、发放。
 *
 * 为什么单独一个文件：
 *   旧 5v5 的 `verify.js::grantMilestones` 只从 `verifyMatch` 调用，读的是 `ratings` 表。
 *   1v1 锦标赛走 `tourney.js::settleOne`，那条路径从来没有发放过任何徽章 ——
 *   实测 demo 库 33 名已定级玩家的 achievements 是 0 行。
 *   所以「前端没渲染徽章」不是根因；根因是锦标赛路径根本不发。
 *
 * 契约：
 *   1. 只读 `tourney_ratings` / `tourney_matches`，不写，不改计分。
 *   2. 只在 `settleOne` 之后调用，不新增定时任务。
 *   3. 门槛全部是「玩家自己能被验证的事实」，不做需要交叉比对的判定
 *      （比如「击败过 X」——1v1 不记录对手，做不到就是不写）。
 *   4. 幂等：同一 (user_id, kind) 只发一次。重复调用无副作用。
 *
 * 关于 kind 的取值：沿用旧 5v5 已经用过的 `century` / `streak10` / `peak2050`，
 * 因为它们同样描述「一辈子累计」，语义不冲突，同一个人不应拿两枚同义徽章。
 */

import { db } from './db.js';
import { PLACEMENT_COUNT } from './scoring.js';

const nowIso = () => new Date().toISOString();

/**
 * 徽章清单。`test` 拿到的是「本场结算之后的」聚合值，
 * 由 `badgeStats()` 一次性取出，避免每枚徽章各查一次库。
 */
export const MILESTONES = [
  {
    kind: 'first-blood',
    label: 'First Blood',
    detail: 'Finished placement and got on the ladder.',
    zhLabel: '初登榜单',
    zhDetail: '完成定级，第一次出现在排行榜上。',
    tier: 'bronze',
    test: (s) => s.placementDone === 1
  },
  {
    kind: 'century',
    label: 'Century Club',
    detail: '100 settled Tournament wins.',
    zhLabel: '百胜俱乐部',
    zhDetail: '累计赢下 100 场锦标赛。',
    tier: 'gold',
    test: (s) => s.wins >= 100
  },
  {
    kind: 'streak10',
    label: 'Unbroken',
    detail: 'A 10-match win streak in official Tournaments.',
    zhLabel: '十连胜',
    zhDetail: '官方锦标赛连续赢下 10 场。',
    tier: 'violet',
    test: (s) => s.bestStreak >= 10
  },
  {
    kind: 'streak25',
    label: 'Untouchable',
    detail: 'A 25-match win streak. This one is not luck.',
    zhLabel: '不可触碰',
    zhDetail: '连续赢下 25 场。这一枚不是运气。',
    tier: 'violet',
    test: (s) => s.bestStreak >= 25
  },
  {
    kind: 'peak2050',
    label: 'Legend Territory',
    detail: 'Reached 2050 ELO.',
    zhLabel: '传奇领域',
    zhDetail: '打上 2050 分。',
    // 不要叫 crimson：那是全站"亏损"的语义色。这里用白金——记录色，不是情绪色。
    tier: 'platinum',
    test: (s) => s.peakElo >= 2050
  },
  {
    kind: 'iron-100',
    label: 'Iron Hundred',
    detail: '100 settled matches played. Showing up is a skill.',
    zhLabel: '百场铁人',
    zhDetail: '打满 100 场结算比赛。出席本身就是一种本事。',
    tier: 'steel',
    test: (s) => s.matches >= 100
  },
  {
    kind: 'kills-1000',
    label: 'Thousand Cuts',
    detail: '1000 eliminations across settled matches.',
    zhLabel: '千击',
    zhDetail: '累计击杀达到 1000。',
    tier: 'bronze',
    test: (s) => s.totalKills >= 1000
  }
];

export const MILESTONE_KINDS = MILESTONES.map((m) => m.kind);

/** 只取一次聚合值，供所有徽章共用。 */
export function badgeStats(userId) {
  const row = db.prepare('SELECT * FROM tourney_ratings WHERE user_id = ?').get(userId);
  if (!row) return null;
  return {
    placementDone: row.placement_done,
    placementCount: row.placement_count,
    matches: row.matches,
    wins: row.wins,
    peakElo: row.peak_elo,
    elo: row.elo,
    bestStreak: row.best_streak,
    totalKills: row.total_kills
  };
}

/**
 * 给一个人补发该得而没得的徽章。
 *
 * 返回**这次新发**的徽章（已发的不会再返回），调用方用它拼结算回执。
 * 幂等：内部先读已拥有的 kind。
 */
export function awardBadges(userId) {
  const stats = badgeStats(userId);
  if (!stats) return [];

  // 未定级的人不该拿「初登榜单」，但也不该因为他打过几场就发别的：
  // 徽章描述的是结算后的档案，未定级的档案还没建立。
  if (!stats.placementDone) return [];

  const owned = new Set(
    db.prepare('SELECT kind FROM achievements WHERE user_id = ?').all(userId).map((r) => r.kind)
  );

  const earned = MILESTONES.filter((m) => !owned.has(m.kind) && m.test(stats));
  if (!earned.length) return [];

  const insert = db.prepare(
    `INSERT INTO achievements (user_id, season_id, kind, label, detail, earned_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const now = nowIso();
  const tx = db.transaction(() => {
    for (const m of earned) {
      // 锦标赛层没有赛季概念（tourney_ratings 无 season_id），留 NULL。
      insert.run(userId, null, m.kind, m.label, m.detail, now);
    }
  });
  tx();

  return earned.map((m) => ({
    kind: m.kind,
    label: m.label,
    detail: m.detail,
    tier: m.tier,
    earnedAt: now
  }));
}

/** 给前端展示用的完整清单（含没拿到的），用于「还差什么」的引导。 */
export function badgeChecklist(userId) {
  const stats = badgeStats(userId);
  const owned = new Map(
    db
      .prepare('SELECT kind, earned_at FROM achievements WHERE user_id = ?')
      .all(userId)
      .map((r) => [r.kind, r.earned_at])
  );
  return MILESTONES.map((m) => ({
    kind: m.kind,
    label: m.label,
    detail: m.detail,
    tier: m.tier,
    earned: owned.has(m.kind),
    earnedAt: owned.get(m.kind) || null,
    // 进度分母，前端可以画「67 / 100」
    progress: progressFor(m.kind, stats),
    goal: goalFor(m.kind)
  }));
}

function goalFor(kind) {
  const goals = {
    'first-blood': PLACEMENT_COUNT,
    century: 100,
    streak10: 10,
    streak25: 25,
    peak2050: 2050,
    'iron-100': 100,
    'kills-1000': 1000
  };
  return goals[kind] ?? null;
}

function progressFor(kind, stats) {
  if (!stats) return 0;
  switch (kind) {
    case 'first-blood':
      return stats.placementDone ? PLACEMENT_COUNT : stats.placementCount;
    case 'century':
      return stats.wins;
    case 'streak10':
    case 'streak25':
      return stats.bestStreak;
    case 'peak2050':
      return stats.peakElo;
    case 'iron-100':
      return stats.matches;
    case 'kills-1000':
      return stats.totalKills;
    default:
      return 0;
  }
}
