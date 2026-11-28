/**
 * 官方锦标赛竞技层 —— 判定与结算引擎。
 *
 * 产品契约（不要"简化"掉）：
 *   1. 只结算官方锦标赛。其他模式的对局一律不进积分。
 *   2. 匹配永远走官方。平台不建匹配池、不碰游戏底层、不改游戏文件。
 *   3. 官方奖杯与平台 ELO 是两条独立的回报线，互不换算。
 *   4. 平台只读客户端上报的【本人】战绩，绝不存其他玩家 UID / 昵称。
 *
 * 判定器为什么可插拔：
 *   模式 ID 的静态反查已证实走不通（catalog.json 里 7 个模式关键词命中全 0）。
 *   所以当前用「官方奖杯增量」当识别器 —— 奖杯是服务端算的，比客户端枚举硬。
 *   等实测拿到锦标赛局的真实 modeId，把 DETECT.modeAllowlist 填上，
 *   判定立刻收紧，且不需要重新发布客户端。
 */
import { tierSummary, tierForElo } from './ranks.js';
import { createHash } from 'node:crypto';
import { db } from './db.js';
import { matchDelta, placementRating, PLACEMENT_COUNT, MIN_RATING } from './scoring.js';
import { applyConsumables } from './consumables.js';
import { awardBadges } from './badges.js';
import { wornForUsers } from './worn.js';

export const DETECT = {
  /**
   * 实测确认：逐场历史里 m=2 且 c>0 的局是官方锦标赛。
   * 2026-11-27 实测样本：7 场普通局 m=0/c=0/无 x2；3 场锦标赛 m=2/c=20,20,10/x2=true。
   * 关键：锦标赛输局奖杯不变（16:55 那局 m=2 r=2 奖杯增量 0），
   * 所以奖杯增量路线抓不到输局，必须以 modeId 为准。
   */
  modeAllowlist: [2],
  /** 同模式下还要求本局有官方奖励计数（c>0），排除同模式的非计分场次。 */
  requireAward: true,
  /** 只有这些排行榜键算官方锦标赛，其他活动榜（ArmsRace / Brawls 等）不算。 */
  trophyKeyPattern: /^GmhTournament/i
};

export const COINS = {
  perMatch: 10,
  winBonus: 5,
  strongKills: { threshold: 40, amount: 5 },
  placementBonus: 50
};

/** 单场低输出只记信号，不直接处罚。累计到阈值才进人工复核队列。 */
export const BEHAVIOR = {
  lowOutputScore: 200,
  reviewThreshold: 10
};

const nowIso = () => new Date().toISOString();
const tsToIso = (ts) => new Date(Number(ts) * 1000).toISOString();

function int(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function sha(input) {
  return createHash('sha256').update(String(input)).digest('hex').slice(0, 16);
}

/* ------------------------------------------------------------------ */
/* 上报数据的清洗与校验                                                 */
/* ------------------------------------------------------------------ */

/**
 * 只接受本人行。任何夹带他人身份的字段直接丢弃，不落库。
 */
export function normalizePayload(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Empty report payload.');
  const uid = String(raw.uid ?? '').trim();
  if (!/^\d{4,20}$/.test(uid)) throw new Error('Invalid game account ID.');

  const matches = Array.isArray(raw.matches) ? raw.matches : [];
  const rows = matches
    .map((m) => ({
      ts: int(m.ts),
      modeId: m.modeId === null || m.modeId === undefined ? null : int(m.modeId),
      c: m.c === null || m.c === undefined ? null : int(m.c),
      result: int(m.result),
      rawP: m.rawP === null || m.rawP === undefined ? null : int(m.rawP),
      kills: Math.max(0, int(m.kills)),
      score: Math.max(0, int(m.score)),
      team: m.team === null || m.team === undefined ? null : int(m.team),
      rowsCount: int(m.rows),
      won: int(m.result) === 1
    }))
    .filter((m) => m.ts > 1_500_000_000 && m.ts < 4_000_000_000)
    .sort((a, b) => a.ts - b.ts);

  const tournaments = (Array.isArray(raw.tournaments) ? raw.tournaments : [])
    .filter((t) => t && typeof t.key === 'string')
    .map((t) => ({
      key: t.key,
      type: t.type ?? null,
      season: t.season === null || t.season === undefined ? null : int(t.season),
      po: t.po === null || t.po === undefined ? null : int(t.po),
      pt: t.pt === null || t.pt === undefined ? null : int(t.pt)
    }));

  return {
    uid,
    playerName: raw.playerName ? String(raw.playerName).slice(0, 64) : null,
    gameVersion: raw.gameVersion ? String(raw.gameVersion).slice(0, 32) : null,
    capturedAt: int(raw.capturedAt, Math.floor(Date.now() / 1000)),
    historyKey: raw.historyKey ? String(raw.historyKey).slice(0, 128) : null,
    matches: rows,
    tournaments
  };
}

/** 只取锦标赛相关的奖杯快照。po = -1 表示未参与，原样保留。 */
export function trophySnapshot(tournaments) {
  const snap = {};
  for (const t of tournaments) {
    const short = t.key.replace(/^Leaderboard2023\./, '');
    if (!DETECT.trophyKeyPattern.test(short)) continue;
    snap[short] = t.po;
  }
  return snap;
}

/** 奖杯总增量。只统计两边都 >= 0 的键，避免"未参与(-1) → 参与"被当成刷分。 */
export function trophyDelta(before, after) {
  let delta = 0;
  const changed = [];
  for (const key of Object.keys(after || {})) {
    const a = after[key];
    const b = before ? before[key] : undefined;
    if (a === null || a === undefined) continue;
    if (b === null || b === undefined) continue;
    if (a < 0 || b < 0) continue;
    if (a !== b) {
      delta += a - b;
      changed.push({ key, before: b, after: a });
    }
  }
  return { delta, changed };
}

/* ------------------------------------------------------------------ */
/* 判定器                                                              */
/* ------------------------------------------------------------------ */

/**
 * 决定哪些新对局算官方锦标赛。
 *
 * 返回 { scored, skipped, note }：
 *   scored  —— 可以进积分的局
 *   skipped —— 识别到但归属不明，记录留痕但不结算
 */
export function classifyMatches(fresh, delta) {
  // 路线 A：已实测出 modeId，直接按模式判定，最硬。输局也能识别。
  if (Array.isArray(DETECT.modeAllowlist) && DETECT.modeAllowlist.length) {
    const allow = new Set(DETECT.modeAllowlist);
    const isTourney = (m) => allow.has(m.modeId) && (!DETECT.requireAward || int(m.c) > 0);
    const scored = fresh.filter(isTourney).map((m) => ({ ...m, method: 'mode-id', flag: null }));
    const rest = fresh
      .filter((m) => !isTourney(m))
      .map((m) => ({ ...m, method: 'not-tournament', flag: 'not-tournament' }));
    return {
      scored,
      skipped: rest,
      note: scored.length ? null : 'no-tournament-mode'
    };
  }

  // 路线 B：奖杯增量识别。奖杯是服务端结算的，客户端伪造不了。
  if (delta.delta !== 0) {
    if (fresh.length === 1) {
      return {
        scored: [{ ...fresh[0], method: 'trophy-delta', flag: null }],
        skipped: [],
        note: null
      };
    }
    if (fresh.length > 1) {
      // 一次上报里有多场新对局，无法确定奖杯是哪一场加的 —— 不猜，留痕待复核。
      return {
        scored: [],
        skipped: fresh.map((m) => ({ ...m, method: 'trophy-delta-multi', flag: 'ambiguous' })),
        note: 'ambiguous-batch'
      };
    }
    // 奖杯变了但没有新对局：锦标赛局可能不进逐场历史。这是需要实测确认的关键信号。
    return { scored: [], skipped: [], note: 'trophy-only' };
  }

  // 奖杯没变但确实有新对局。注册表里的奖杯缓存会滞后于逐场历史，
  // 所以这里不能判定"这不是锦标赛"就把对局丢掉 —— 挂起等下一次上报复议。
  if (fresh.length) {
    return {
      scored: [],
      skipped: fresh.map((m) => ({ ...m, method: 'pending-trophy', flag: 'pending-trophy' })),
      note: 'no-trophy-change'
    };
  }

  return { scored: [], skipped: [], note: 'no-new-match' };
}

/** 挂起对局的最长等待时间。超过就认定它不是锦标赛局，放行水位线，避免无限堆积。 */
export const PENDING_TTL_SECONDS = 6 * 60 * 60;

/** 已结算过的判定方式。挂起/归属不明的行不算已结算，允许后续复议升级。 */
const SETTLED_METHOD_LIST = ['mode-id', 'trophy-delta'];
const SETTLED_METHODS = new Set(SETTLED_METHOD_LIST);

/* ------------------------------------------------------------------ */
/* 账号绑定                                                            */
/* ------------------------------------------------------------------ */

export function linkAccount(userId, uid, playerName) {
  const owner = db.prepare('SELECT user_id FROM user_game_accounts WHERE game_uid = ?').get(uid);
  if (owner && owner.user_id !== userId) {
    const err = new Error('This game account is already linked to another arena profile.');
    err.code = 'UID_TAKEN';
    throw err;
  }
  db.prepare(
    `INSERT INTO user_game_accounts (user_id, game_uid, player_name, linked_at, link_method)
     VALUES (?, ?, ?, ?, 'local-reader')
     ON CONFLICT(user_id, game_uid) DO UPDATE SET player_name = excluded.player_name`
  ).run(userId, uid, playerName, nowIso());
}

export function getLinkedAccount(userId) {
  return db.prepare('SELECT * FROM user_game_accounts WHERE user_id = ? ORDER BY linked_at LIMIT 1').get(userId) || null;
}

/* ------------------------------------------------------------------ */
/* 积分行                                                              */
/* ------------------------------------------------------------------ */

export function ensureRating(userId) {
  db.prepare('INSERT OR IGNORE INTO tourney_ratings (user_id, updated_at) VALUES (?, ?)').run(userId, nowIso());
  return db.prepare('SELECT * FROM tourney_ratings WHERE user_id = ?').get(userId);
}

function addCoins(userId, amount, reason, refType, refId) {
  if (!amount) return 0;
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO coin_ledger (user_id, amount, balance_after, reason, ref_type, ref_id, created_at)
       VALUES (?, ?, 0, ?, ?, ?, ?)`
    )
    .run(userId, amount, reason, refType ?? null, refId ?? null, nowIso());
  if (!info.changes) return 0; // 去重命中，不重复发币
  db.prepare('UPDATE tourney_ratings SET coins = coins + ? WHERE user_id = ?').run(amount, userId);
  const bal = db.prepare('SELECT coins FROM tourney_ratings WHERE user_id = ?').get(userId).coins;
  db.prepare('UPDATE coin_ledger SET balance_after = ? WHERE id = ?').run(bal, info.lastInsertRowid);
  return amount;
}

function flagBehavior(userId, matchId, kind, weight, detail) {
  db.prepare(
    'INSERT INTO behavior_flags (user_id, match_id, kind, weight, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(userId, matchId, kind, weight, detail ?? null, nowIso());
}

function pushHistory(userId, matchId, elo, delta, reason) {
  db.prepare(
    'INSERT INTO tourney_elo_history (user_id, match_id, elo, delta, reason, at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(userId, matchId, elo, delta, reason, nowIso());
}

/* ------------------------------------------------------------------ */
/* 单场结算                                                            */
/* ------------------------------------------------------------------ */

function settleOne(userId, uid, match, trophyBefore, trophyAfter, sourceKey) {
  const playedAt = tsToIso(match.ts);
  const rawHash = sha(`${uid}|${match.ts}|${match.kills}|${match.score}|${match.result}`);

  // 去重：同一账号同一时间戳只结算一次。
  const exists = db
    .prepare('SELECT id, detect_method FROM tourney_matches WHERE user_id = ? AND game_uid = ? AND played_ts = ?')
    .get(userId, uid, match.ts);
  if (exists) {
    if (SETTLED_METHODS.has(exists.detect_method)) return { duplicate: true, id: exists.id };
    // 只是挂起/归属不明的留痕行，没写分也没发币 —— 删掉，让真正的结算行取代它。
    db.prepare('DELETE FROM tourney_matches WHERE id = ?').run(exists.id);
  }

  const rating = ensureRating(userId);
  const placementDone = Boolean(rating.placement_done);
  const placementList = rating.placement_json ? JSON.parse(rating.placement_json) : [];

  let eloBefore = null;
  let eloAfter = null;
  let eloDelta = 0;
  let isPlacement = 0;
  let breakdown = null;
  let placementResult = null;

  if (!placementDone) {
    isPlacement = 1;
    placementList.push({ ts: match.ts, won: match.won, kills: match.kills, score: match.score });
    const count = placementList.length;
    let newElo = rating.elo;
    let done = 0;

    if (count >= PLACEMENT_COUNT) {
      placementResult = placementRating(placementList);
      newElo = Math.max(MIN_RATING, placementResult.rating);
      done = 1;
    }

    db.prepare(
      `UPDATE tourney_ratings
       SET placement_json = ?, placement_count = ?, placement_done = ?,
           elo = ?, peak_elo = MAX(peak_elo, ?),
           matches = matches + 1, wins = wins + ?,
           total_kills = total_kills + ?, total_score = total_score + ?,
           updated_at = ?
       WHERE user_id = ?`
    ).run(
      JSON.stringify(placementList), count, done,
      newElo, newElo,
      match.won ? 1 : 0, match.kills, match.score,
      nowIso(), userId
    );

    if (done) {
      eloBefore = 0;
      eloAfter = newElo;
      eloDelta = newElo;
      pushHistory(userId, null, newElo, newElo, 'placement');
    }
  } else {
    const result = matchDelta({ rating: rating.elo, won: match.won, kills: match.kills, score: match.score });
    eloBefore = result.before;

    // 消耗品：排队的双倍卡把 delta ×2，保分卡兜住负分。
    // 这一调用会扣库存，跑在 settleOne 的事务里，结算失败会一起回滚。
    const applied = applyConsumables(db, userId, result.delta);
    eloDelta = applied.delta;
    eloAfter = Math.max(MIN_RATING, result.before + eloDelta);
    breakdown = {
      ...result.breakdown,
      rawDelta: result.delta,
      consumables: applied.used
    };

    const streak = match.won ? Math.max(0, rating.streak) + 1 : Math.min(0, rating.streak) - 1;
    const best = Math.max(rating.best_streak, streak);

    db.prepare(
      `UPDATE tourney_ratings
       SET elo = ?, peak_elo = MAX(peak_elo, ?),
           matches = matches + 1, wins = wins + ?,
           total_kills = total_kills + ?, total_score = total_score + ?,
           streak = ?, best_streak = ?, updated_at = ?
       WHERE user_id = ?`
    ).run(
      eloAfter, eloAfter,
      match.won ? 1 : 0, match.kills, match.score,
      streak, best, nowIso(), userId
    );
  }

  const info = db
    .prepare(
      `INSERT INTO tourney_matches
       (user_id, game_uid, played_ts, played_at, won, kills, score, mode_id, raw_p, rows_count,
        detect_method, trophy_before, trophy_after, source_key, raw_hash,
        is_placement, elo_before, elo_after, elo_delta, coins_awarded, flag, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
    .run(
      userId, uid, match.ts, playedAt, match.won ? 1 : 0, match.kills, match.score,
      match.modeId, match.rawP, match.rowsCount,
      match.method, trophyBefore, trophyAfter, sourceKey, rawHash,
      isPlacement, eloBefore, eloAfter, eloDelta, match.flag ?? null, nowIso()
    );
  const matchId = Number(info.lastInsertRowid);

  // 定级未完成时没有分数，不写历史；定级完成那一步已单独写过 'placement'。
  if (eloAfter !== null && !placementResult) {
    pushHistory(userId, matchId, eloAfter, eloDelta, 'match');
  }

  // 小马币：参与货币，与技能分完全分离。定级局同样给币。
  let coins = COINS.perMatch + (match.won ? COINS.winBonus : 0);
  if (match.kills >= COINS.strongKills.threshold) coins += COINS.strongKills.amount;
  const paid = addCoins(userId, coins, 'tourney-match', 'match', String(matchId));
  if (paid) db.prepare('UPDATE tourney_matches SET coins_awarded = ? WHERE id = ?').run(paid, matchId);

  if (placementResult) {
    const bonus = addCoins(userId, COINS.placementBonus, 'placement-done', 'user', String(userId));
    if (bonus) pushHistory(userId, matchId, placementResult.rating, 0, 'placement-bonus');
  }

  // 异常信号：只记录，不自动处罚。单场零杀不等于挂机。
  if (match.kills === 0 && match.score <= BEHAVIOR.lowOutputScore) {
    flagBehavior(userId, matchId, 'low-output', 1, `0 杀 / ${match.score} 分`);
    db.prepare('UPDATE tourney_matches SET flag = ? WHERE id = ?').run('low-output', matchId);
  }

  return {
    duplicate: false,
    id: matchId,
    playedAt,
    won: match.won,
    kills: match.kills,
    score: match.score,
    isPlacement: Boolean(isPlacement),
    eloBefore,
    eloAfter,
    eloDelta,
    coins: paid,
    breakdown,
    placement: placementResult
  };
}

/* ------------------------------------------------------------------ */
/* 上报数据的合理性闸门                                                 */
/* ------------------------------------------------------------------ */

/**
 * 这些上限不是"评分规则"，是**物理上限**：
 *   - 游戏注册表本身只保留最近 10 场，一次上报不可能多过这个量级；
 *   - 单场击杀、单场得分在真实对局里到不了四位数；
 *   - 时间戳不可能落在未来。
 * 超过任何一条，说明这份数据不是这台机器上的注册表读出来的，直接拒收。
 *
 * 注意边界：它能挡掉"拿 curl 手写的 JSON"，挡不掉"照着格式认真编一份"。
 * 后者只能靠人工复核 —— 见 server/review.js 里的说明。
 */
export const REPORT_LIMITS = {
  matches: 12,
  kills: 100,
  score: 50_000,
  /** 单场时间戳最多可以比"读取时刻"晚这么久（时钟漂移的余量）。 */
  futureSkew: 3600,
  /** 上报时刻本身最多可以比服务器时间晚这么久。 */
  captureSkew: 600
};

export function assertPlausible(payload) {
  const nowTs = Math.floor(Date.now() / 1000);

  if (payload.matches.length > REPORT_LIMITS.matches) {
    throw new Error(
      `This report contains ${payload.matches.length} matches. The game only keeps the most recent ${REPORT_LIMITS.matches}.`
    );
  }
  if (payload.capturedAt > nowTs + REPORT_LIMITS.captureSkew) {
    throw new Error('The report is timestamped in the future. Check this machine\'s clock and try again.');
  }

  for (const match of payload.matches) {
    if (match.kills > REPORT_LIMITS.kills) throw new Error('One of the matches has an impossible kill count.');
    if (match.score > REPORT_LIMITS.score) throw new Error('One of the matches has an impossible score.');
    if (match.ts > payload.capturedAt + REPORT_LIMITS.futureSkew) {
      throw new Error('One of the matches is dated in the future.');
    }
  }
}

/* ------------------------------------------------------------------ */
/* 主入口：一次「开始计算」                                              */
/* ------------------------------------------------------------------ */

export function ingest(userId, rawPayload) {
  const payload = normalizePayload(rawPayload);
  assertPlausible(payload);
  linkAccount(userId, payload.uid, payload.playerName);
  ensureRating(userId);

  const state = db
    .prepare('SELECT * FROM tourney_sync_state WHERE user_id = ? AND game_uid = ?')
    .get(userId, payload.uid);

  const snapshot = trophySnapshot(payload.tournaments);
  const latestTs = payload.matches.length ? payload.matches[payload.matches.length - 1].ts : null;

  const saveState = (result, advanceTs) => {
    db.prepare(
      `INSERT INTO tourney_sync_state
       (user_id, game_uid, last_seen_ts, trophy_json, last_capture_ts, last_result, sync_count, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)
       ON CONFLICT(user_id, game_uid) DO UPDATE SET
         last_seen_ts = MAX(COALESCE(last_seen_ts, 0), COALESCE(excluded.last_seen_ts, 0)),
         trophy_json = excluded.trophy_json,
         last_capture_ts = excluded.last_capture_ts,
         last_result = excluded.last_result,
         sync_count = sync_count + 1,
         updated_at = excluded.updated_at`
    ).run(
      userId, payload.uid, advanceTs, JSON.stringify(snapshot),
      payload.capturedAt, result, nowIso()
    );
  };

  // 首次同步只建立水位线，绝不把注册表里已有的历史 10 场当成新战绩结算。
  if (!state) {
    saveState('baseline', latestTs);
    return {
      ok: true,
      firstSync: true,
      result: 'baseline',
      message: 'Baseline set. Go play an official Tournament, then come back and press Start scoring.',
      baselineMatches: payload.matches.length,
      trophy: snapshot,
      settled: [],
      skipped: [],
      rating: getTourneyProfile(userId)
    };
  }

  const before = state.trophy_json ? JSON.parse(state.trophy_json) : {};
  const delta = trophyDelta(before, snapshot);
  const fresh = payload.matches.filter((m) => m.ts > (state.last_seen_ts || 0));
  const verdict = classifyMatches(fresh, delta);

  const settled = [];
  const skipped = [];

  const run = db.transaction(() => {
    for (const m of verdict.scored) {
      const r = settleOne(userId, payload.uid, m, delta.changed[0]?.before ?? null, delta.changed[0]?.after ?? null, payload.historyKey);
      if (!r.duplicate) settled.push(r);
    }
    for (const m of verdict.skipped) {
      const playedAt = tsToIso(m.ts);
      const info = db
        .prepare(
          `INSERT OR IGNORE INTO tourney_matches
           (user_id, game_uid, played_ts, played_at, won, kills, score, mode_id, raw_p, rows_count,
            detect_method, source_key, raw_hash, is_placement, coins_awarded, flag, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
        )
        .run(
          userId, payload.uid, m.ts, playedAt, m.won ? 1 : 0, m.kills, m.score,
          m.modeId, m.rawP, m.rowsCount, m.method, payload.historyKey,
          sha(`${payload.uid}|${m.ts}|amb`), m.flag, nowIso()
        );
      if (info.changes) skipped.push({ playedAt, kills: m.kills, score: m.score, flag: m.flag });
    }
    // 水位线只推过"已经有结论"的对局。挂起中的对局留在窗口里，下次上报还能复议；
    // 超过 PENDING_TTL_SECONDS 仍未等到奖杯变化的，认定为非锦标赛局，放行。
    const nowTs = payload.capturedAt || Math.floor(Date.now() / 1000);
    const held = new Set(
      verdict.skipped
        .filter((m) => m.flag === 'pending-trophy' && nowTs - m.ts < PENDING_TTL_SECONDS)
        .map((m) => m.ts)
    );
    let advanceTs = state.last_seen_ts || 0;
    for (const m of payload.matches) {
      if (m.ts <= advanceTs) continue;
      if (held.has(m.ts)) break;
      advanceTs = m.ts;
    }
    saveState(verdict.note || (settled.length ? 'settled' : 'idle'), advanceTs);
  });
  run();

  // 徽章在结算事务之外发放：它读的是结算后的聚合值，自己开事务。
  // 只有这一轮真的写进了新对局才需要检查，否则纯读一次库没有任何意义。
  const badges = settled.length ? awardBadges(userId) : [];

  // 留痕，不处罚。一次上报塞进五场以上、或者靠一次上报直接定级完，
  // 都可能只是"攒着一起同步"的正常行为；但也是伪造最省事的做法。
  // 所以进复核队列让人看一眼，而不是自动把谁从榜上摘掉。
  if (settled.length >= 5) {
    flagBehavior(userId, null, 'burst-ingest', 4, `${settled.length} matches settled in one report`);
  }
  if (settled.some((row) => row.placement) && settled.length >= PLACEMENT_COUNT) {
    flagBehavior(userId, null, 'fast-placement', 4, `placement finished inside a single report of ${settled.length}`);
  }

  const messages = {
    'ambiguous-batch': 'Several new matches arrived at once, so the trophy gain cannot be attributed to one of them. Press Start scoring after each match. These matches were logged but not scored.',
    'trophy-only': 'Your official trophy count changed, but no new match appeared in the local history. This signal was logged for review.',
    'no-trophy-change': 'New match found, but your official trophy count has not updated yet. The match is held, not discarded. Open the Tournament screen in game so the trophy count refreshes, then press Start scoring again.',
    'no-new-match': 'No new matches. Play a Tournament match, then press Start scoring again.',
    'no-tournament-mode': 'None of the new matches were played in Tournament mode.'
  };

  return {
    ok: true,
    firstSync: false,
    result: verdict.note || (settled.length ? 'settled' : 'idle'),
    message: settled.length ? null : messages[verdict.note] || null,
    newMatches: fresh.length,
    trophyDelta: delta.delta,
    trophyChanged: delta.changed,
    settled,
    skipped,
    badges,
    rating: getTourneyProfile(userId)
  };
}

/* ------------------------------------------------------------------ */
/* 读取                                                                */
/* ------------------------------------------------------------------ */

export function tourneyRankOf(userId) {
  const row = db.prepare('SELECT elo FROM tourney_ratings WHERE user_id = ?').get(userId);
  if (!row || !row.elo) return null;
  // 不上榜的账号（开发者展示号）不给自己算名次，否则个人页会顶着 #1，
  // 而榜单上翻遍找不到这个人。
  const hidden = db.prepare('SELECT ladder_hidden FROM users WHERE id = ?').get(userId);
  if (hidden?.ladder_hidden) return null;
  const better = db
    .prepare(
      `SELECT COUNT(*) n FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE u.status = 'active' AND u.is_demo = 0 AND u.ladder_hidden = 0
         AND r.placement_done = 1 AND r.elo > ?`
    )
    .get(row.elo);
  return better.n + 1;
}

export function getTourneyProfile(userId) {
  const r = db.prepare('SELECT * FROM tourney_ratings WHERE user_id = ?').get(userId);
  const account = getLinkedAccount(userId);
  if (!r) {
    return {
      linked: Boolean(account),
      gameUid: account?.game_uid ?? null,
      playerName: account?.player_name ?? null,
      placementDone: false,
      placementCount: 0,
      placementTotal: PLACEMENT_COUNT,
      elo: 0,
      peakElo: 0,
      matches: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      totalKills: 0,
      avgKills: 0,
      streak: 0,
      bestStreak: 0,
      coins: 0,
      tier: null,
      rank: null
    };
  }
  const played = r.matches || 0;
  const losses = played - r.wins;
  return {
    linked: Boolean(account),
    gameUid: account?.game_uid ?? null,
    playerName: account?.player_name ?? null,
    placementDone: Boolean(r.placement_done),
    placementCount: r.placement_count,
    placementTotal: PLACEMENT_COUNT,
    elo: r.elo,
    peakElo: r.peak_elo,
    matches: played,
    wins: r.wins,
    losses,
    winRate: played ? Math.round((r.wins / played) * 1000) / 10 : 0,
    totalKills: r.total_kills,
    totalScore: r.total_score,
    avgKills: played ? Math.round((r.total_kills / played) * 10) / 10 : 0,
    streak: r.streak,
    bestStreak: r.best_streak,
    coins: r.coins,
    tier: r.placement_done ? tierSummary(r.elo) : null,
    rank: r.placement_done ? tourneyRankOf(userId) : null
  };
}

export function getTourneyMatches(userId, limit = 20) {
  return db
    .prepare('SELECT * FROM tourney_matches WHERE user_id = ? ORDER BY played_ts DESC LIMIT ?')
    .all(userId, limit)
    .map((m) => ({
      id: m.id,
      playedAt: m.played_at,
      won: Boolean(m.won),
      kills: m.kills,
      score: m.score,
      modeId: m.mode_id,
      detectMethod: m.detect_method,
      isPlacement: Boolean(m.is_placement),
      eloBefore: m.elo_before,
      eloAfter: m.elo_after,
      eloDelta: m.elo_delta,
      coins: m.coins_awarded,
      flag: m.flag
  }));
}

/**
 * 最近 N 场的胜负序列，供分享卡画 W/L 方块。
 *
 * 只取已结算的行：未结算的（挂起、归属不明）没有分数，不该出现在"最近战绩"里。
 * 与 tourneyMatchFeed 共用 SETTLED_METHOD_LIST，避免两处定义漂移。
 */
export function tourneyRecentForm(userId, limit = 5) {
  return db
    .prepare(
      `SELECT won FROM tourney_matches
       WHERE user_id = ? AND detect_method IN (${SETTLED_METHOD_LIST.map((m) => `'${m}'`).join(', ')})
       ORDER BY played_ts DESC LIMIT ?`
    )
    .all(userId, Math.max(1, Math.min(20, Number(limit) || 5)))
    .map((row) => (row.won ? 'W' : 'L'));
}

/**
 * Public match feed. One row per settled tournament match, newest first.
 *
 * Deliberately does NOT expose game_uid: a public archive must never leak
 * another player's in-game account id, which is the same rule the rest of the
 * platform follows (see README "What this is not" and docs/TRAPS.md).
 *
 * Rows with no settled rating are excluded, because listing them in an archive
 * implies they counted. The allowlist matches SETTLED_METHODS, which is the same
 * definition settleOne() uses to decide a row already scored.
 */
export function tourneyMatchFeed({ page = 1, pageSize = 20, username = '' } = {}) {
  const size = Math.max(1, Math.min(100, Number(pageSize) || 20));
  const offset = (Math.max(1, Number(page) || 1) - 1) * size;
  const term = String(username || '').trim();
  const filter = term ? 'AND u.username LIKE ?' : '';
  const args = term ? [`%${term}%`] : [];

  const base = `FROM tourney_matches m JOIN users u ON u.id = m.user_id
    JOIN tourney_ratings r ON r.user_id = m.user_id
    WHERE u.status = 'active' AND u.is_demo = 0
      AND r.placement_done = 1
      AND m.detect_method IN (${SETTLED_METHOD_LIST.map((m) => `'${m}'`).join(', ')}) ${filter}`;

  const total = db.prepare(`SELECT COUNT(*) n ${base}`).get(...args).n;

  const raw = db
    .prepare(
      `SELECT m.id, m.user_id, m.played_at, m.played_ts, m.won, m.kills, m.score,
              m.is_placement, m.elo_delta, m.elo_after, m.coins_awarded, m.flag,
              u.username, u.country
       ${base}
       ORDER BY m.played_ts DESC, m.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...args, size, offset);

  // 一页最多 30 行，但可能只有十几个人：按 user_id 去重后一次查完，
  // 不是每行查一次。wornForUsers 就是为这个场景写的。
  const worn = wornForUsers([...new Set(raw.map((m) => m.user_id))]);

  const rows = raw.map((m) => ({
    id: m.id,
    username: m.username,
    userId: m.user_id,
    country: m.country,
    title: worn.get(m.user_id)?.title || null,
    glow: worn.get(m.user_id)?.glow || null,
    playedAt: m.played_at,
    won: Boolean(m.won),
    kills: m.kills,
    score: m.score,
    isPlacement: Boolean(m.is_placement),
    eloDelta: m.is_placement ? null : m.elo_delta,
    eloAfter: m.elo_after,
    coins: m.coins_awarded,
    flag: m.flag
  }));

  return { rows, total, page: Number(page) || 1, pageSize: size };
}

/**
 * A single match, by id, with the player it belongs to.
 * Same visibility rules as the feed.
 */
export function tourneyMatchById(id) {
  const m = db
    .prepare(
      `SELECT m.*, u.username, u.country, r.placement_done, r.peak_elo
       FROM tourney_matches m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN tourney_ratings r ON r.user_id = m.user_id
       WHERE m.id = ?`
    )
    .get(Number(id));
  if (!m) return null;
  return {
    id: m.id,
    username: m.username,
    userId: m.user_id,
    country: m.country,
    gameUid: null, // never exposed
    playedAt: m.played_at,
    won: Boolean(m.won),
    kills: m.kills,
    score: m.score,
    modeId: m.mode_id,
    detectMethod: m.detect_method,
    isPlacement: Boolean(m.is_placement),
    eloBefore: m.elo_before,
    eloAfter: m.elo_after,
    eloDelta: m.is_placement ? null : m.elo_delta,
    peakElo: m.peak_elo ?? null,
    coins: m.coins_awarded,
    flag: m.flag,
    placementDone: Boolean(m.placement_done)
  };
}

export function getTourneyHistory(userId, limit = 60) {
  return db
    .prepare('SELECT elo, delta, reason, at FROM tourney_elo_history WHERE user_id = ? ORDER BY at DESC LIMIT ?')
    .all(userId, limit)
    .reverse();
}

/**
 * Ladder query.
 *
 * Sorting lives here rather than in SQL string concatenation from the client:
 * every sort is a named key mapped to a fixed ORDER BY clause, so an unknown
 * key falls back to ELO instead of reaching the database.
 *
 * SORTS with `min: true` are rate statistics. A 1-0 player has a 100% win rate
 * and an infinite-looking average, so those boards require a minimum number of
 * settled matches before a player can appear at all. This mirrors the owner's
 * own rule for the weapon boards: "consider a minimum number of valid ratings".
 */
const LEADER_SORTS = {
  elo: { order: 'r.elo DESC, r.matches DESC, r.user_id ASC', min: false },
  peak: { order: 'r.peak_elo DESC, r.elo DESC, r.matches DESC', min: false },
  winRate: { order: 'CAST(r.wins AS REAL) / MAX(r.matches, 1) DESC, r.matches DESC, r.elo DESC', min: true },
  matches: { order: 'r.matches DESC, r.elo DESC', min: false },
  kills: { order: 'CAST(r.total_kills AS REAL) / MAX(r.matches, 1) DESC, r.total_kills DESC', min: true },
  score: { order: 'CAST(r.total_score AS REAL) / MAX(r.matches, 1) DESC, r.total_score DESC', min: true },
  streak: { order: 'r.streak DESC, r.elo DESC', min: false },
  bestStreak: { order: 'r.best_streak DESC, r.elo DESC', min: false }
};

/** Minimum settled matches before a rate board will list a player. */
export const LEADER_MIN_MATCHES = 10;

export const LEADER_SORT_KEYS = Object.keys(LEADER_SORTS);

export function tourneyLeaderboard(page = 1, pageSize = 50, search = '', sort = 'elo') {
  const key = LEADER_SORTS[sort] ? sort : 'elo';
  const spec = LEADER_SORTS[key];
  const size = Math.max(1, Math.min(100, Number(pageSize) || 50));
  const offset = (Math.max(1, Number(page) || 1) - 1) * size;
  const term = String(search || '').trim();
  const filter = term ? 'AND u.username LIKE ?' : '';
  const args = term ? [`%${term}%`] : [];

  const minClause = spec.min ? `AND r.matches >= ${LEADER_MIN_MATCHES}` : '';

  const total = db
    .prepare(
      `SELECT COUNT(*) n FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE u.status = 'active' AND u.is_demo = 0 AND u.ladder_hidden = 0
         AND r.placement_done = 1
       ${minClause} ${filter}`
    )
    .get(...args).n;

  const raw = db
    .prepare(
      `SELECT r.*, u.username, u.country FROM tourney_ratings r JOIN users u ON u.id = r.user_id
       WHERE u.status = 'active' AND u.is_demo = 0 AND u.ladder_hidden = 0
         AND r.placement_done = 1
       ${minClause} ${filter}
       ORDER BY ${spec.order} LIMIT ? OFFSET ?`
    )
    .all(...args, size, offset);

  const worn = wornForUsers(raw.map((r) => r.user_id));

  const rows = raw.map((r, i) => {
    const cosmetics = worn.get(r.user_id) || { title: null, glow: null };
    return {
      rank: offset + i + 1,
      id: r.user_id,
      username: r.username,
      country: r.country,
      elo: r.elo,
      peakElo: r.peak_elo,
      matches: r.matches,
      wins: r.wins,
      losses: r.matches - r.wins,
      winRate: r.matches ? Math.round((r.wins / r.matches) * 1000) / 10 : 0,
      avgKills: r.matches ? Math.round((r.total_kills / r.matches) * 10) / 10 : 0,
      avgScore: r.matches ? Math.round(r.total_score / r.matches) : 0,
      streak: r.streak,
      bestStreak: r.best_streak,
      tier: tierSummary(r.elo),
      title: cosmetics.title,
      glow: cosmetics.glow
    };
  });

  return { rows, total, page: Number(page) || 1, pageSize: size, sort: key };
}

export function behaviorSummary(userId) {
  const rows = db
    .prepare('SELECT kind, SUM(weight) w, COUNT(*) n FROM behavior_flags WHERE user_id = ? AND reviewed = 0 GROUP BY kind')
    .all(userId);
  const total = rows.reduce((a, b) => a + b.w, 0);
  return { signals: rows, total, needsReview: total >= BEHAVIOR.reviewThreshold };
}