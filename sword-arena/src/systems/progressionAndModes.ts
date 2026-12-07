/**
 * Roadmap C1 (Merit Progression & Weapon Tempering Forge) +
 * Roadmap D1 (Endless Survival & Free 1v1 Duel Arena) +
 * Roadmap D2 (War Chronicle & S/A/B/C Campaign Grading)
 *
 * All progression & records persist cleanly in `localStorage` under `tk_iron_vow_profile_v1`.
 */

import type { BattleId } from '../data/threeKingdoms.ts';

export type PlayMode = 'campaign' | 'endless' | 'duel_arena';
export type BattleGrade = 'S' | 'A' | 'B' | 'C';
export type BattleTraitId = 'breaker' | 'iron_parry' | 'blood_thirst' | 'tempest';

export interface RankDef {
  level: number;
  titleZh: string;
  minMerit: number;
  hpBonus: number;
  dmgMult: number;
  staminaBonus: number;
}

export const HAN_RANKS: RankDef[] = [
  { level: 1, titleZh: '白身义士', minMerit: 0, hpBonus: 0, dmgMult: 1.0, staminaBonus: 0 },
  { level: 2, titleZh: '什长', minMerit: 180, hpBonus: 8, dmgMult: 1.03, staminaBonus: 4 },
  { level: 3, titleZh: '屯长', minMerit: 480, hpBonus: 16, dmgMult: 1.06, staminaBonus: 8 },
  { level: 4, titleZh: '军司马', minMerit: 960, hpBonus: 26, dmgMult: 1.09, staminaBonus: 12 },
  { level: 5, titleZh: '偏将军', minMerit: 1700, hpBonus: 38, dmgMult: 1.13, staminaBonus: 16 },
  { level: 6, titleZh: '裨将军', minMerit: 2800, hpBonus: 52, dmgMult: 1.17, staminaBonus: 20 },
  { level: 7, titleZh: '破虏将军', minMerit: 4300, hpBonus: 68, dmgMult: 1.21, staminaBonus: 24 },
  { level: 8, titleZh: '征西将军', minMerit: 6400, hpBonus: 86, dmgMult: 1.25, staminaBonus: 28 },
  { level: 9, titleZh: '骠骑将军', minMerit: 9200, hpBonus: 108, dmgMult: 1.30, staminaBonus: 34 },
  { level: 10, titleZh: '大将军', minMerit: 13000, hpBonus: 135, dmgMult: 1.36, staminaBonus: 40 },
];

export interface BattleTraitDef {
  id: BattleTraitId;
  nameZh: string;
  tagZh: string;
  descZh: string;
  unlockCost: number;
}

export const BATTLE_TRAITS: BattleTraitDef[] = [
  {
    id: 'breaker',
    nameZh: '破军重势',
    tagZh: '重劈 / 破盾',
    descZh: '所有兵器顺劈伤害 +16%，架势削减 +28%，击退更有力',
    unlockCost: 0,
  },
  {
    id: 'iron_parry',
    nameZh: '铁壁反震',
    tagZh: '弹反 / 角力',
    descZh: '拼刀角力压制效率 +35%，弹反斗气回复 +40%，格挡减伤 +15%',
    unlockCost: 260,
  },
  {
    id: 'blood_thirst',
    nameZh: '饮血愈战',
    tagZh: '续航 / 处决',
    descZh: '击杀敌兵回复 3 点气血，破防处决/斩将回复 28 点气血',
    unlockCost: 340,
  },
  {
    id: 'tempest',
    nameZh: '疾风骤雨',
    tagZh: '体力 / 助推',
    descZh: '体力恢复速度 +35%，兵器战技 [X] 冷却缩减 22%',
    unlockCost: 420,
  },
];

export const MAX_TEMPER_LEVEL = 5;
export const TEMPER_COSTS = [120, 260, 480, 780, 1200];

export interface CampaignRecord {
  bestGrade: BattleGrade;
  bestScore: number;
  fastestSec: number;
  bestKills: number;
  clears: number;
}

export interface BattleRunStats {
  mode: PlayMode;
  battleId: BattleId;
  battleNameZh: string;
  heroNameZh: string;
  weaponNameZh: string;
  victory: boolean;
  durationSec: number;
  kills: number;
  heroKills: number;
  parries: number;
  clashesWon: number;
  executions: number;
  dismembers: number;
  propsDestroyed: number;
  maxCombo: number;
  damageDealt: number;
  waveReached: number;
  meritEarned: number;
  score: number;
  grade: BattleGrade;
  timestamp: number;
}

export interface PlayerProfile {
  totalMerit: number;
  spendableMerit: number;
  weaponTemper: Record<string, number>; // key = customSwordsmithId || weaponId -> 0..5
  unlockedTraits: BattleTraitId[];
  equippedTrait: BattleTraitId;
  campaigns: Partial<Record<BattleId, CampaignRecord>>;
  endlessBestWave: number;
  endlessBestKills: number;
  duelWins: number;
  duelLosses: number;
  totalKills: number;
  totalHeroKills: number;
  totalParries: number;
  totalClashesWon: number;
  totalPropsDestroyed: number;
  recentRuns: BattleRunStats[];
}

const STORAGE_KEY = 'tk_iron_vow_profile_v1';

const GRADE_ORDER: Record<BattleGrade, number> = { C: 1, B: 2, A: 3, S: 4 };

export function createDefaultProfile(): PlayerProfile {
  return {
    totalMerit: 0,
    spendableMerit: 200, // Starter forging stipend so players can immediately try Tempering!
    weaponTemper: {},
    unlockedTraits: ['breaker'],
    equippedTrait: 'breaker',
    campaigns: {},
    endlessBestWave: 0,
    endlessBestKills: 0,
    duelWins: 0,
    duelLosses: 0,
    totalKills: 0,
    totalHeroKills: 0,
    totalParries: 0,
    totalClashesWon: 0,
    totalPropsDestroyed: 0,
    recentRuns: [],
  };
}

export function loadPlayerProfile(): PlayerProfile {
  const def = createDefaultProfile();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    return {
      ...def,
      ...parsed,
      weaponTemper: { ...(parsed.weaponTemper ?? {}) },
      unlockedTraits: Array.isArray(parsed.unlockedTraits) && parsed.unlockedTraits.length
        ? parsed.unlockedTraits
        : ['breaker'],
      campaigns: { ...(parsed.campaigns ?? {}) },
      recentRuns: Array.isArray(parsed.recentRuns) ? parsed.recentRuns.slice(0, 12) : [],
    };
  } catch {
    return def;
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota / private mode
  }
}

export function getRankForMerit(totalMerit: number): RankDef {
  let cur = HAN_RANKS[0];
  for (const r of HAN_RANKS) {
    if (totalMerit >= r.minMerit) cur = r;
  }
  return cur;
}

export function getNextRank(totalMerit: number): RankDef | null {
  for (const r of HAN_RANKS) {
    if (totalMerit < r.minMerit) return r;
  }
  return null;
}

export function getWeaponTemperLevel(profile: PlayerProfile, weaponKey: string): number {
  return Math.max(0, Math.min(MAX_TEMPER_LEVEL, profile.weaponTemper[weaponKey] ?? 0));
}

export function getTemperBonuses(level: number): {
  dmgMult: number;
  apBonus: number;
  postureMult: number;
  durabilityMult: number;
  labelZh: string;
} {
  const lv = Math.max(0, Math.min(MAX_TEMPER_LEVEL, level));
  const titles = ['初铸', '精炼 +1', '百锻 +2', '寒霜 +3', '龙纹 +4', '绝世神兵 +5'];
  return {
    dmgMult: 1 + lv * 0.08,
    apBonus: lv * 0.04,
    postureMult: 1 + lv * 0.10,
    durabilityMult: 1 + lv * 0.20,
    labelZh: titles[lv],
  };
}

export function tryTemperWeapon(profile: PlayerProfile, weaponKey: string): { ok: boolean; newLevel: number; cost: number; reason?: string } {
  const cur = getWeaponTemperLevel(profile, weaponKey);
  if (cur >= MAX_TEMPER_LEVEL) {
    return { ok: false, newLevel: cur, cost: 0, reason: '已达最高淬炼等级 +5' };
  }
  const cost = TEMPER_COSTS[cur];
  if (profile.spendableMerit < cost) {
    return { ok: false, newLevel: cur, cost, reason: `功勋不足（需 ${cost}，当前 ${profile.spendableMerit}）` };
  }
  profile.spendableMerit -= cost;
  profile.weaponTemper[weaponKey] = cur + 1;
  savePlayerProfile(profile);
  return { ok: true, newLevel: cur + 1, cost };
}

export function trySelectOrUnlockTrait(profile: PlayerProfile, id: BattleTraitId): { ok: boolean; unlockedNow: boolean; reason?: string } {
  const def = BATTLE_TRAITS.find((t) => t.id === id);
  if (!def) return { ok: false, unlockedNow: false, reason: '未知战印' };
  if (profile.unlockedTraits.includes(id)) {
    profile.equippedTrait = id;
    savePlayerProfile(profile);
    return { ok: true, unlockedNow: false };
  }
  if (profile.spendableMerit < def.unlockCost) {
    return { ok: false, unlockedNow: false, reason: `功勋不足（需 ${def.unlockCost}）` };
  }
  profile.spendableMerit -= def.unlockCost;
  profile.unlockedTraits.push(id);
  profile.equippedTrait = id;
  savePlayerProfile(profile);
  return { ok: true, unlockedNow: true };
}

export function computeBattleScoreAndGrade(input: {
  mode: PlayMode;
  victory: boolean;
  durationSec: number;
  kills: number;
  heroKills: number;
  parries: number;
  clashesWon: number;
  executions: number;
  propsDestroyed: number;
  maxCombo: number;
  waveReached: number;
  hpRatioEnd: number;
}): { score: number; grade: BattleGrade } {
  let score =
    input.kills * 18 +
    input.heroKills * 260 +
    input.parries * 45 +
    input.clashesWon * 140 +
    input.executions * 120 +
    input.propsDestroyed * 16 +
    input.maxCombo * 22 +
    (input.mode === 'endless' ? input.waveReached * 280 : 0);

  if (input.victory) {
    score += 500 + Math.round(Math.max(0, 1 - input.durationSec / 420) * 350) + Math.round(input.hpRatioEnd * 220);
  }

  let grade: BattleGrade = 'C';
  if (input.mode === 'duel_arena') {
    if (input.victory && (score >= 1050 || input.hpRatioEnd >= 0.55)) grade = 'S';
    else if (input.victory && score >= 780) grade = 'A';
    else if (input.victory || score >= 420) grade = 'B';
  } else if (input.mode === 'endless') {
    if (input.waveReached >= 6 || score >= 3200) grade = 'S';
    else if (input.waveReached >= 4 || score >= 1900) grade = 'A';
    else if (input.waveReached >= 2 || score >= 950) grade = 'B';
  } else {
    if (input.victory && score >= 1850) grade = 'S';
    else if (input.victory && score >= 1200) grade = 'A';
    else if (input.victory || score >= 720) grade = 'B';
  }
  return { score, grade };
}

export function recordCompletedRun(profile: PlayerProfile, run: BattleRunStats): void {
  profile.totalKills += run.kills;
  profile.totalHeroKills += run.heroKills;
  profile.totalParries += run.parries;
  profile.totalClashesWon += run.clashesWon;
  profile.totalPropsDestroyed += run.propsDestroyed;

  if (run.mode === 'campaign' && run.victory) {
    const prev = profile.campaigns[run.battleId];
    if (!prev) {
      profile.campaigns[run.battleId] = {
        bestGrade: run.grade,
        bestScore: run.score,
        fastestSec: Math.round(run.durationSec),
        bestKills: run.kills,
        clears: 1,
      };
    } else {
      prev.clears += 1;
      if (GRADE_ORDER[run.grade] > GRADE_ORDER[prev.bestGrade]) prev.bestGrade = run.grade;
      if (run.score > prev.bestScore) prev.bestScore = run.score;
      if (run.durationSec < prev.fastestSec) prev.fastestSec = Math.round(run.durationSec);
      if (run.kills > prev.bestKills) prev.bestKills = run.kills;
    }
  } else if (run.mode === 'endless') {
    if (run.waveReached > profile.endlessBestWave) profile.endlessBestWave = run.waveReached;
    if (run.kills > profile.endlessBestKills) profile.endlessBestKills = run.kills;
  } else if (run.mode === 'duel_arena') {
    if (run.victory) profile.duelWins += 1;
    else profile.duelLosses += 1;
  }

  profile.recentRuns.unshift(run);
  if (profile.recentRuns.length > 12) profile.recentRuns.length = 12;
  savePlayerProfile(profile);
}

export function formatDurationZh(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}
