export type WeaponId =
  | 'guandao'
  | 'fangtian'
  | 'silver_spear'
  | 'serpent_spear'
  | 'huanshou_dao'
  | 'han_jian'
  | 'war_axe'
  | 'yanling_dao'
  | 'crossbow';

export interface WeaponSpec {
  id: WeaponId;
  /** Matching weapon id inside the 53-weapon swordsmith library, or null for bespoke Three Kingdoms forge */
  swordsmithId: string | null;
  /** If true, weapon is primarily a repeating crossbow with bolt firing (RMB/LMB) + melee bash */
  isRanged?: boolean;
  /** If true, pair with a left-hand Han lacquered war shield */
  withShield?: boolean;
  /** Category tag for UI & animation scaling */
  category: 'polearm' | 'blade' | 'sword' | 'axe' | 'ranged';
  nameZh: string;
  nameEn: string;
  subtitleZh: string;
  subtitleEn: string;
  /** Real historical mass in kg */
  massKg: number;
  /** Active blade / striking shaft length in meters (from grip pivot to tip) */
  bladeLength: number;
  /** Grip span below pivot in meters */
  gripLength: number;
  /** Rotational moment of inertia about wrist/shoulder pivot (kg * m^2) */
  inertia: number;
  /** Peak concentric muscle torque (N*m) */
  maxTorque: number;
  /** Eccentric braking torque multiplier (>1 guarantees crisp human muscle stop, 0 bounce) */
  brakeMultiplier: number;
  /** How much swing momentum naturally carries the follow-through rest stance */
  followThroughCarry: number;
  /** Max structural integrity before blade fractures / chips severely */
  maxDurability: number;
  /** Multiplier to enemy blade fracture & posture break stress when clashing */
  breakPower: number;
  /** Base kinetic damage multiplier */
  cleaveMultiplier: number;
  /** Armor penetration factor (0..1) */
  armorPiercing: number;
  /** Optimal strike fraction along blade [0..1] (Center of Percussion) */
  sweetSpot: number;
  /** Hitstop duration base in seconds on solid hit/parry */
  hitstopBase: number;
  /** Fundamental steel resonance frequency in Hz for procedural clash audio */
  ringFreqHz: number;
  /** Visual trail tint */
  trailColor: number;
  powerTrailColor: number;
  /** World-scale factor when mounting swordsmith model in first/third person */
  displayScale: number;
  /** Famous wielder reference */
  signatureHeroZh: string;
}

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  guandao: {
    id: 'guandao',
    swordsmithId: 'dragon-guandao',
    category: 'polearm',
    nameZh: '青龙偃月刀',
    nameEn: 'GREEN DRAGON GUANDAO',
    subtitleZh: '3.60 kg · 重惯性顺势横扫 · 破甲裂盾',
    subtitleEn: '3.60 kg · Heavy momentum cleave · Armor breaker',
    massKg: 3.6,
    bladeLength: 1.56,
    gripLength: 0.56,
    inertia: 1.18,
    maxTorque: 58,
    brakeMultiplier: 1.58,
    followThroughCarry: 0.27,
    maxDurability: 185,
    breakPower: 1.9,
    cleaveMultiplier: 1.62,
    armorPiercing: 0.68,
    sweetSpot: 0.84,
    hitstopBase: 0.095,
    ringFreqHz: 680,
    trailColor: 0x7fd8b4,
    powerTrailColor: 0xffb347,
    displayScale: 1.0,
    signatureHeroZh: '关羽',
  },
  fangtian: {
    id: 'fangtian',
    swordsmithId: null, // Bespoke double-crescent Sky Piercer halberd built with swordsmith PBR quality
    category: 'polearm',
    nameZh: '方天画戟',
    nameEn: 'SKY PIERCER HALBERD',
    subtitleZh: '3.85 kg · 双月戟刃 · 斩刺勾啄全能霸主',
    subtitleEn: '3.85 kg · Twin crescent halberd · Unmatched reach',
    massKg: 3.85,
    bladeLength: 1.72,
    gripLength: 0.60,
    inertia: 1.28,
    maxTorque: 62,
    brakeMultiplier: 1.55,
    followThroughCarry: 0.29,
    maxDurability: 205,
    breakPower: 2.15,
    cleaveMultiplier: 1.72,
    armorPiercing: 0.84,
    sweetSpot: 0.86,
    hitstopBase: 0.105,
    ringFreqHz: 610,
    trailColor: 0xff9a76,
    powerTrailColor: 0xff4c29,
    displayScale: 1.0,
    signatureHeroZh: '吕布',
  },
  silver_spear: {
    id: 'silver_spear',
    swordsmithId: 'yari',
    category: 'polearm',
    nameZh: '龙胆亮银枪',
    nameEn: 'DRAGON GALL SILVER SPEAR',
    subtitleZh: '2.35 kg · 疾电贯甲突刺 · 控距破骑',
    subtitleEn: '2.35 kg · Lightning piercing thrusts · Long reach',
    massKg: 2.35,
    bladeLength: 1.78,
    gripLength: 0.58,
    inertia: 0.72,
    maxTorque: 48,
    brakeMultiplier: 1.68,
    followThroughCarry: 0.16,
    maxDurability: 165,
    breakPower: 1.38,
    cleaveMultiplier: 1.24,
    armorPiercing: 0.88,
    sweetSpot: 0.92,
    hitstopBase: 0.075,
    ringFreqHz: 940,
    trailColor: 0xd8ecff,
    powerTrailColor: 0x9cd3ff,
    displayScale: 0.94,
    signatureHeroZh: '赵云',
  },
  serpent_spear: {
    id: 'serpent_spear',
    swordsmithId: null, // Bespoke undulating serpent-blade spear
    category: 'polearm',
    nameZh: '丈八蛇矛',
    nameEn: 'SERPENT SPEAR',
    subtitleZh: '3.10 kg · 曲刃撕甲 · 重刺震慑',
    subtitleEn: '3.10 kg · Undulating flame-blade spear · Vicious wounds',
    massKg: 3.1,
    bladeLength: 1.74,
    gripLength: 0.56,
    inertia: 0.98,
    maxTorque: 54,
    brakeMultiplier: 1.58,
    followThroughCarry: 0.22,
    maxDurability: 180,
    breakPower: 1.72,
    cleaveMultiplier: 1.48,
    armorPiercing: 0.82,
    sweetSpot: 0.88,
    hitstopBase: 0.088,
    ringFreqHz: 720,
    trailColor: 0xe6c8a8,
    powerTrailColor: 0xff7b29,
    displayScale: 1.0,
    signatureHeroZh: '张飞',
  },
  huanshou_dao: {
    id: 'huanshou_dao',
    swordsmithId: 'huan-shou-dao',
    withShield: true,
    category: 'blade',
    nameZh: '汉代环首刀 · 漆盾',
    nameEn: 'HAN RING-POMMEL DAO & SHIELD',
    subtitleZh: '1.12 kg · 汉军制式利刃配玄铁盾 · 稳守反杀',
    subtitleEn: '1.12 kg · Authentic Han steel blade + war shield',
    massKg: 1.12,
    bladeLength: 1.02,
    gripLength: 0.20,
    inertia: 0.34,
    maxTorque: 39,
    brakeMultiplier: 1.72,
    followThroughCarry: 0.10,
    maxDurability: 145,
    breakPower: 1.08,
    cleaveMultiplier: 1.18,
    armorPiercing: 0.48,
    sweetSpot: 0.72,
    hitstopBase: 0.068,
    ringFreqHz: 1290,
    trailColor: 0xdbe6f6,
    powerTrailColor: 0xffc164,
    displayScale: 1.04,
    signatureHeroZh: '高顺 / 汉军精锐',
  },
  han_jian: {
    id: 'han_jian',
    swordsmithId: 'jian-moyu',
    category: 'sword',
    nameZh: '墨玉八面汉剑',
    nameEn: 'INK-JADE HAN JIAN',
    subtitleZh: '0.98 kg · 极速变招弹反 · 军师佩剑',
    subtitleEn: '0.98 kg · Razor-fast double-edged Han sword',
    massKg: 0.98,
    bladeLength: 1.04,
    gripLength: 0.21,
    inertia: 0.28,
    maxTorque: 36,
    brakeMultiplier: 1.78,
    followThroughCarry: 0.08,
    maxDurability: 120,
    breakPower: 0.92,
    cleaveMultiplier: 1.14,
    armorPiercing: 0.58,
    sweetSpot: 0.74,
    hitstopBase: 0.060,
    ringFreqHz: 1520,
    trailColor: 0xaef2e0,
    powerTrailColor: 0xffe08a,
    displayScale: 1.0,
    signatureHeroZh: '诸葛亮 / 曹操',
  },
  war_axe: {
    id: 'war_axe',
    swordsmithId: 'viking-bearded-axe',
    category: 'axe',
    nameZh: '玄铁宣花大斧',
    nameEn: 'IRON GREAT AXE',
    subtitleZh: '2.95 kg · 斧刃钩盾砸甲 · 碎盾之王',
    subtitleEn: '2.95 kg · Shield-hooking armor-crushing battle axe',
    massKg: 2.95,
    bladeLength: 1.24,
    gripLength: 0.42,
    inertia: 1.06,
    maxTorque: 52,
    brakeMultiplier: 1.56,
    followThroughCarry: 0.26,
    maxDurability: 195,
    breakPower: 2.25,
    cleaveMultiplier: 1.58,
    armorPiercing: 0.86,
    sweetSpot: 0.86,
    hitstopBase: 0.098,
    ringFreqHz: 540,
    trailColor: 0xd0d6de,
    powerTrailColor: 0xff6e30,
    displayScale: 1.08,
    signatureHeroZh: '徐晃 / 华雄',
  },
  yanling_dao: {
    id: 'yanling_dao',
    swordsmithId: 'yanlingdao',
    category: 'blade',
    nameZh: '百炼雁翎刀',
    nameEn: 'GOOSE-FEATHER SABER',
    subtitleZh: '1.22 kg · 弧刃削铁 · 迅猛连斩',
    subtitleEn: '1.22 kg · Curved forged saber for flowing combos',
    massKg: 1.22,
    bladeLength: 1.06,
    gripLength: 0.20,
    inertia: 0.37,
    maxTorque: 40,
    brakeMultiplier: 1.68,
    followThroughCarry: 0.13,
    maxDurability: 132,
    breakPower: 1.15,
    cleaveMultiplier: 1.32,
    armorPiercing: 0.46,
    sweetSpot: 0.76,
    hitstopBase: 0.070,
    ringFreqHz: 1180,
    trailColor: 0xe6e8f2,
    powerTrailColor: 0xffae52,
    displayScale: 1.0,
    signatureHeroZh: '夏侯惇 / 甘宁',
  },
  crossbow: {
    id: 'crossbow',
    swordsmithId: null, // Bespoke bronze-trigger Han repeating crossbow
    isRanged: true,
    category: 'ranged',
    nameZh: '汉制诸葛连弩',
    nameEn: 'HAN REPEATING CROSSBOW',
    subtitleZh: '2.15 kg · 十矢连发破甲 · 按 [G] 切环首刀',
    subtitleEn: '2.15 kg · Magazine bolt launcher · [G] sidearm blade',
    massKg: 2.15,
    bladeLength: 0.76,
    gripLength: 0.22,
    inertia: 0.42,
    maxTorque: 38,
    brakeMultiplier: 1.72,
    followThroughCarry: 0.08,
    maxDurability: 150,
    breakPower: 0.85,
    cleaveMultiplier: 0.88,
    armorPiercing: 0.78,
    sweetSpot: 0.8,
    hitstopBase: 0.055,
    ringFreqHz: 820,
    trailColor: 0xf4dca0,
    powerTrailColor: 0xff8c3a,
    displayScale: 1.0,
    signatureHeroZh: '黄忠 / 太史慈',
  },
};

export const WEAPON_ORDER: WeaponId[] = [
  'guandao',
  'fangtian',
  'silver_spear',
  'serpent_spear',
  'huanshou_dao',
  'han_jian',
  'war_axe',
  'yanling_dao',
  'crossbow',
];
