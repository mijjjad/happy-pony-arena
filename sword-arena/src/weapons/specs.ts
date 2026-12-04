export type WeaponId =
  | 'longsword'
  | 'zweihander'
  | 'uchigatana'
  | 'pollaxe'
  | 'falchion'
  | 'spear';

export interface WeaponSpec {
  id: WeaponId;
  nameZh: string;
  nameEn: string;
  subtitle: string;
  /** Real historical mass in kg */
  massKg: number;
  /** Blade / active striking shaft length in meters (from crossguard/hand anchor to tip) */
  bladeLength: number;
  /** Grip length below crossguard in meters */
  gripLength: number;
  /** Rotational moment of inertia about wrist/shoulder pivot (kg * m^2) */
  inertia: number;
  /** Peak concentric muscle torque (N*m) */
  maxTorque: number;
  /** Eccentric braking torque multiplier (>1 guarantees crisp human muscle stop, 0 bounce) */
  brakeMultiplier: number;
  /** How much swing momentum naturally carries the follow-through rest stance */
  followThroughCarry: number;
  /** Max structural integrity before blade fractures in half */
  maxDurability: number;
  /** Multiplier to enemy blade fracture stress when clashing */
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
}

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  longsword: {
    id: 'longsword',
    nameZh: '骑士手半长剑',
    nameEn: 'OAKESHOTT XVIIIa LONGSWORD',
    subtitle: '1.35 kg · 攻守均衡 · 标准剑根弹反王',
    massKg: 1.35,
    bladeLength: 0.96,
    gripLength: 0.25,
    inertia: 0.44,
    maxTorque: 38,
    brakeMultiplier: 1.62,
    followThroughCarry: 0.14,
    maxDurability: 115,
    breakPower: 1.05,
    cleaveMultiplier: 1.05,
    armorPiercing: 0.42,
    sweetSpot: 0.68,
    hitstopBase: 0.072,
    ringFreqHz: 1180,
    trailColor: 0xc8dcff,
    powerTrailColor: 0xffb86c,
  },
  zweihander: {
    id: 'zweihander',
    nameZh: '帝国双手巨剑',
    nameEn: 'IMPERIAL ZWEIHÄNDER',
    subtitle: '3.15 kg · 沉肩重惯性 · 两刀砸断敌剑',
    massKg: 3.15,
    bladeLength: 1.30,
    gripLength: 0.36,
    inertia: 1.32,
    maxTorque: 58,
    brakeMultiplier: 1.55,
    followThroughCarry: 0.28,
    maxDurability: 175,
    breakPower: 1.85,
    cleaveMultiplier: 1.55,
    armorPiercing: 0.62,
    sweetSpot: 0.72,
    hitstopBase: 0.105,
    ringFreqHz: 740,
    trailColor: 0xdbe6ff,
    powerTrailColor: 0xff8c38,
  },
  uchigatana: {
    id: 'uchigatana',
    nameZh: '玉钢大太刀',
    nameEn: 'TAMAHAGANE ODACHI',
    subtitle: '1.12 kg · 极速刃口顺势斩 · 考验精准卸力弹反',
    massKg: 1.12,
    bladeLength: 0.92,
    gripLength: 0.27,
    inertia: 0.28,
    maxTorque: 34,
    brakeMultiplier: 1.72,
    followThroughCarry: 0.08,
    maxDurability: 82,
    breakPower: 0.85,
    cleaveMultiplier: 1.28,
    armorPiercing: 0.35,
    sweetSpot: 0.74,
    hitstopBase: 0.062,
    ringFreqHz: 1490,
    trailColor: 0xe2f1ff,
    powerTrailColor: 0xffd17a,
  },
  pollaxe: {
    id: 'pollaxe',
    nameZh: '哥特破甲长柄战锤',
    nameEn: 'BEC DE CORBIN POLLAXE',
    subtitle: '2.55 kg · 锤头重心靠前 · 碎剑破甲重钝器',
    massKg: 2.55,
    bladeLength: 1.12,
    gripLength: 0.34,
    inertia: 1.04,
    maxTorque: 50,
    brakeMultiplier: 1.58,
    followThroughCarry: 0.24,
    maxDurability: 160,
    breakPower: 2.10,
    cleaveMultiplier: 1.42,
    armorPiercing: 0.88,
    sweetSpot: 0.86,
    hitstopBase: 0.098,
    ringFreqHz: 610,
    trailColor: 0xc2cbd8,
    powerTrailColor: 0xff6b2b,
  },
  falchion: {
    id: 'falchion',
    nameZh: '意式弯刃斩剑',
    nameEn: 'ITALIAN FALCHIONE',
    subtitle: '1.19 kg · 宽刃劈骨 · 断肢裂甲率极高',
    massKg: 1.19,
    bladeLength: 0.88,
    gripLength: 0.22,
    inertia: 0.36,
    maxTorque: 37,
    brakeMultiplier: 1.6,
    followThroughCarry: 0.2,
    maxDurability: 104,
    breakPower: 1.25,
    cleaveMultiplier: 1.42,
    armorPiercing: 0.4,
    sweetSpot: 0.78,
    hitstopBase: 0.08,
    ringFreqHz: 980,
    trailColor: 0xd8e4ff,
    powerTrailColor: 0xffa257,
  },
  spear: {
    id: 'spear',
    nameZh: '瑞士破甲战戟',
    nameEn: 'SWISS HALBERD',
    subtitle: '2.10 kg · 超长距离压制 · 距离感即生死',
    massKg: 2.1,
    bladeLength: 1.62,
    gripLength: 0.3,
    inertia: 0.92,
    maxTorque: 46,
    brakeMultiplier: 1.56,
    followThroughCarry: 0.26,
    maxDurability: 190,
    breakPower: 1.55,
    cleaveMultiplier: 1.18,
    armorPiercing: 0.82,
    sweetSpot: 0.9,
    hitstopBase: 0.09,
    ringFreqHz: 520,
    trailColor: 0xc6d0dc,
    powerTrailColor: 0xff6f2f,
  },
};

export const WEAPON_ORDER: WeaponId[] = [
  'longsword',
  'zweihander',
  'uchigatana',
  'pollaxe',
  'falchion',
  'spear',
];
