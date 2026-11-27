import { TIERS, tierForElo } from './ranks.js';

/**
 * Performance-based individual scoring for official Tournament matches.
 *
 * Design contract (do not "simplify" this into a flat +/- ladder):
 *   1. Every tier has its OWN base points and its OWN performance curve.
 *   2. Kills and personal score move the result up or down; the win flag alone
 *      never decides the sign of the delta.
 *   3. A win with zero kills MUST lose points at high tiers.
 *   4. A loss with a strong frag count MUST lose noticeably less.
 *   5. Placement is judged on performance, not on win count. Going 0-5 with
 *      strong numbers still places you in a respectable band.
 *
 * Nothing here touches the database or the legacy team-ELO path in elo.js.
 * All tuning lives in SCORING below — change the table, not the formula.
 */

export const PLACEMENT_COUNT = 5;
export const MIN_RATING = 100;

/**
 * Reference baseline used only for placement (roughly mid-ladder output).
 *
 * Weights: style still leads, but the result is no longer a rounding error.
 * With 0.60/0.25/0.15 a 5-0 line and an 0-5 line with the same numbers were
 * 49 points apart (~15% of the whole placement span), and a 0-5 line could
 * place into Diamond. Placement is the first number a player sees, so it has
 * to pass the smell test: it must never claim someone won games they lost.
 *
 * 0.50/0.20/0.30 keeps "a hard-carry loss still places respectably" while
 * making the result worth about a third of the index. Everything else —
 * floor, span, cap — is untouched, so the 1500 ceiling still holds.
 * Placement is NOT the per-match ladder; that curve in SCORING is unchanged.
 */
export const PLACEMENT_REF = {
  kills: 30,
  score: 1800,
  weights: { kills: 0.5, score: 0.2, win: 0.3 },
  indexCap: 2,
  floor: 850,
  // Hard ceiling = floor + span * indexCap = 1500 (Diamond).
  // Placement must NEVER hand out Master/Legend: those bands have to be earned.
  span: 325
};

/**
 * Per-tier tuning table.
 *
 * winBase / loseBase : result anchor before performance is applied
 * killTarget         : expected frags at this tier (break-even sits below it)
 * killWeight         : points per frag above/below target
 * lossRelief         : multiplier on killWeight when losing (reward fighting hard)
 * scoreTarget        : expected personal score, secondary term
 * scoreWeight        : deliberately small — score correlates with kills
 * floor / ceil       : hard clamp on a single match delta
 */
export const SCORING = {
  bronze:   { winBase: 32, loseBase: -14, killTarget: 12, killWeight: 0.25, lossRelief: 1.5, scoreTarget: 720,  scoreWeight: 0.10, floor: -20, ceil: 45 },
  silver:   { winBase: 30, loseBase: -16, killTarget: 18, killWeight: 0.30, lossRelief: 1.5, scoreTarget: 1080, scoreWeight: 0.10, floor: -22, ceil: 42 },
  gold:     { winBase: 28, loseBase: -18, killTarget: 24, killWeight: 0.35, lossRelief: 1.5, scoreTarget: 1440, scoreWeight: 0.10, floor: -25, ceil: 40 },
  platinum: { winBase: 25, loseBase: -21, killTarget: 30, killWeight: 0.40, lossRelief: 1.5, scoreTarget: 1800, scoreWeight: 0.10, floor: -28, ceil: 38 },
  diamond:  { winBase: 22, loseBase: -24, killTarget: 36, killWeight: 0.45, lossRelief: 1.5, scoreTarget: 2160, scoreWeight: 0.10, floor: -30, ceil: 35 },
  master:   { winBase: 18, loseBase: -26, killTarget: 42, killWeight: 0.50, lossRelief: 1.5, scoreTarget: 2520, scoreWeight: 0.10, floor: -33, ceil: 32 },
  legend:   { winBase: 14, loseBase: -28, killTarget: 48, killWeight: 0.55, lossRelief: 1.5, scoreTarget: 2880, scoreWeight: 0.10, floor: -35, ceil: 30 }
};

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

export function scoringFor(rating) {
  const tier = tierForElo(rating);
  return { tier, cfg: SCORING[tier.key] || SCORING.bronze };
}

/**
 * Delta for one official tournament match.
 *
 * @param {object} input
 * @param {number} input.rating  current platform rating (NOT official trophies)
 * @param {boolean} input.won    match result, from registry field `r === 1`
 * @param {number} input.kills   own kills, from registry field `k`
 * @param {number} input.score   own personal score, from registry field `s`
 * @returns {{delta:number,before:number,after:number,tier:string,breakdown:object}}
 */
export function matchDelta({ rating, won, kills, score }) {
  const before = Math.max(MIN_RATING, Math.round(num(rating, 1200)));
  const { tier, cfg } = scoringFor(before);

  const k = Math.max(0, num(kills));
  const s = Math.max(0, num(score));
  const victory = Boolean(won);

  const base = victory ? cfg.winBase : cfg.loseBase;
  const weight = victory ? cfg.killWeight : cfg.killWeight * cfg.lossRelief;

  const killTerm = weight * (k - cfg.killTarget);
  const scoreTerm = cfg.scoreWeight * ((s - cfg.scoreTarget) / 100);

  const raw = base + killTerm + scoreTerm;
  const delta = Math.round(clamp(raw, cfg.floor, cfg.ceil));

  return {
    delta,
    before,
    after: Math.max(MIN_RATING, before + delta),
    tier: tier.key,
    breakdown: {
      base,
      killTerm: Number(killTerm.toFixed(2)),
      scoreTerm: Number(scoreTerm.toFixed(2)),
      raw: Number(raw.toFixed(2)),
      clamped: raw !== delta
    }
  };
}

/**
 * Performance index for a single placement match.
 * Wins carry only 15% of the weight — numbers carry the rest.
 */
export function placementIndex({ won, kills, score }) {
  const k = Math.max(0, num(kills));
  const s = Math.max(0, num(score));
  const w = PLACEMENT_REF.weights;
  const raw =
    w.kills * (k / PLACEMENT_REF.kills) +
    w.score * (s / PLACEMENT_REF.score) +
    w.win * (won ? 1 : 0);
  return clamp(raw, 0, PLACEMENT_REF.indexCap);
}

/**
 * Placement after PLACEMENT_COUNT matches.
 * Deliberately NOT a win-count ladder: 0-5 with strong numbers still places well.
 *
 * @param {Array<{won:boolean,kills:number,score:number}>} matches
 */
export function placementRating(matches) {
  const rows = (matches || []).slice(0, PLACEMENT_COUNT);
  if (rows.length === 0) {
    return { rating: PLACEMENT_REF.floor, tier: tierForElo(PLACEMENT_REF.floor).key, avgIndex: 0, perMatch: [], complete: false };
  }
  const perMatch = rows.map((m) => Number(placementIndex(m).toFixed(3)));
  const avgIndex = perMatch.reduce((a, b) => a + b, 0) / perMatch.length;
  const rating = Math.round(PLACEMENT_REF.floor + avgIndex * PLACEMENT_REF.span);
  return {
    rating,
    tier: tierForElo(rating).key,
    avgIndex: Number(avgIndex.toFixed(3)),
    perMatch,
    complete: rows.length >= PLACEMENT_COUNT
  };
}

export const TIER_KEYS = TIERS.map((t) => t.key);