import type { WeaponId } from '../weapons/specs.ts';

export type Lang = 'zh' | 'en';
export type Side = 'ally' | 'foe';

export type BattleId = 'hulao' | 'changban' | 'guandu' | 'tongguan' | 'xiaoyaojin' | 'fancheng';
export type BattleMood = 'dusk_pass' | 'misty_dawn' | 'ember_camp' | 'snow_pass' | 'river_dawn' | 'storm_siege';
export type DifficultyId = 'musou' | 'iron' | 'shura';

export interface DifficultySpec {
  id: DifficultyId;
  labelZh: string;
  tagZh: string;
  descZh: string;
  /** Default state of close-range tactical slow-mo ([T] always toggles manually) */
  chronosDefault: boolean;
  /** Whether mouse-whip active blade parry can intercept unblockable red-glint attacks */
  allowUnblockableWhipParry: boolean;
  /** Require high tip speed (m/s) for off-quadrant active blade parry */
  activeParryTipSpeed: number;
  /** Tip speed threshold when blade guard quadrant matches incoming strike */
  activeParryMatchTipSpeed: number;
  /** Require quadrant match strictly (even for fast swings) */
  strictQuadrantParry: boolean;
  /** Cooldown between blade whip active parries (seconds) — > hitInvuln eliminates infinite wiggle! */
  clashCooldownSec: number;
  /** Invulnerability granted after an active blade parry */
  parryInvulnSec: number;
  /** Stamina & bravery regained on active blade parry */
  parryStamGain: number;
  parryBraveryGain: number;
  /** Hold [E] steady shield guard stamina cost (melee / arrow), chip damage %, & frontal arc check */
  guardStamMelee: number;
  guardStamArrow: number;
  guardBossChipRatio: number;
  guardFrontalOnly: boolean;
  /** Player hit invulnerability after normal hero hit / multi-hit rapid combo / soldier hit */
  heroHitInvulnSec: number;
  multiHitInvulnSec: number;
  soldierHitInvulnSec: number;
  /** Fraction of damage absorbed by player's warhorse (remainder hits rider); overflow passes through on unhorsing */
  horseAbsorbRatio: number;
  horseOverflowToRider: boolean;
  horseFleeCooldownSec: number;
  /** Max Last-Stand (名将不屈) death-saves per battle (0 = none, 1 = once, -1 = resets on heal >=55%) */
  lastStandMode: 'reset' | 'once' | 'none';
  /** Non-lethal [R] Ougi max-HP damage ratio, damage cap, mount dmg, and heals */
  ougiNonLethalRatio: number;
  ougiNonLethalCap: number;
  ougiMountDmg: number;
  ougiHealKill: number;
  ougiHealHeavy: number;
  /** Couched lance fortitude & mount poise damage vs enemy generals */
  couchedFortDmg: number;
  couchedMountDmg: number;
  /** When player initiates [V] Officer Duel, allied heroes disengage from duel target for pure 1v1 */
  honorDuel1v1: boolean;
  /** Enemy tuning multipliers */
  foeHeroHpMult: number;
  foeHeroDmgMult: number;
  foeSoldierDmgMult: number;
  foeWindupMult: number;
  foeSkillCdMult: number;
  foeFortRegenMult: number;
  foeParryBonus: number;
}

export const DIFFICULTY_SPECS: Record<DifficultyId, DifficultySpec> = {
  musou: {
    id: 'musou',
    labelZh: '无双 · 爽战',
    tagZh: '无双',
    descZh: '开启近身慢镜与宽松弹反、战马高减伤，适合轻松割草体验',
    chronosDefault: true,
    allowUnblockableWhipParry: true,
    activeParryTipSpeed: 3.8,
    activeParryMatchTipSpeed: 3.2,
    strictQuadrantParry: false,
    clashCooldownSec: 0.22,
    parryInvulnSec: 0.34,
    parryStamGain: 24,
    parryBraveryGain: 15,
    guardStamMelee: 10,
    guardStamArrow: 5,
    guardBossChipRatio: 0,
    guardFrontalOnly: false,
    heroHitInvulnSec: 0.36,
    multiHitInvulnSec: 0.28,
    soldierHitInvulnSec: 0.24,
    horseAbsorbRatio: 0.58,
    horseOverflowToRider: false,
    horseFleeCooldownSec: 10,
    lastStandMode: 'reset',
    ougiNonLethalRatio: 0.32,
    ougiNonLethalCap: 560,
    ougiMountDmg: 140,
    ougiHealKill: 45,
    ougiHealHeavy: 24,
    couchedFortDmg: 75,
    couchedMountDmg: 190,
    honorDuel1v1: false,
    foeHeroHpMult: 0.95,
    foeHeroDmgMult: 0.85,
    foeSoldierDmgMult: 0.85,
    foeWindupMult: 1.05,
    foeSkillCdMult: 1.15,
    foeFortRegenMult: 0.9,
    foeParryBonus: -0.06,
  },
  iron: {
    id: 'iron',
    labelZh: '铁血 · 推荐',
    tagZh: '铁血',
    descZh: '默认真实流速 · 红光禁甩鼠标白嫖 · 正面举盾 · 1v1真单挑 · 吕布极具压迫感',
    chronosDefault: false,
    allowUnblockableWhipParry: false,
    activeParryTipSpeed: 7.0,
    activeParryMatchTipSpeed: 4.6,
    strictQuadrantParry: false,
    clashCooldownSec: 0.44,
    parryInvulnSec: 0.24,
    parryStamGain: 16,
    parryBraveryGain: 11,
    guardStamMelee: 18,
    guardStamArrow: 8,
    guardBossChipRatio: 0.14,
    guardFrontalOnly: true,
    heroHitInvulnSec: 0.18,
    multiHitInvulnSec: 0.11,
    soldierHitInvulnSec: 0.16,
    horseAbsorbRatio: 0.36,
    horseOverflowToRider: true,
    horseFleeCooldownSec: 18,
    lastStandMode: 'once',
    ougiNonLethalRatio: 0.22,
    ougiNonLethalCap: 340,
    ougiMountDmg: 85,
    ougiHealKill: 26,
    ougiHealHeavy: 12,
    couchedFortDmg: 52,
    couchedMountDmg: 125,
    honorDuel1v1: true,
    foeHeroHpMult: 1.15,
    foeHeroDmgMult: 1.32,
    foeSoldierDmgMult: 1.24,
    foeWindupMult: 0.88,
    foeSkillCdMult: 0.80,
    foeFortRegenMult: 1.4,
    foeParryBonus: 0.08,
  },
  shura: {
    id: 'shura',
    labelZh: '修罗 · 鬼神',
    tagZh: '修罗',
    descZh: '无免死保底 · 严格对位弹反 · 极速Boss连斩与破防削血 · 硬核死斗',
    chronosDefault: false,
    allowUnblockableWhipParry: false,
    activeParryTipSpeed: 9.2,
    activeParryMatchTipSpeed: 5.8,
    strictQuadrantParry: true,
    clashCooldownSec: 0.56,
    parryInvulnSec: 0.18,
    parryStamGain: 11,
    parryBraveryGain: 8,
    guardStamMelee: 24,
    guardStamArrow: 11,
    guardBossChipRatio: 0.24,
    guardFrontalOnly: true,
    heroHitInvulnSec: 0.14,
    multiHitInvulnSec: 0.085,
    soldierHitInvulnSec: 0.13,
    horseAbsorbRatio: 0.24,
    horseOverflowToRider: true,
    horseFleeCooldownSec: 25,
    lastStandMode: 'none',
    ougiNonLethalRatio: 0.16,
    ougiNonLethalCap: 250,
    ougiMountDmg: 65,
    ougiHealKill: 16,
    ougiHealHeavy: 6,
    couchedFortDmg: 38,
    couchedMountDmg: 92,
    honorDuel1v1: true,
    foeHeroHpMult: 1.32,
    foeHeroDmgMult: 1.68,
    foeSoldierDmgMult: 1.52,
    foeWindupMult: 0.78,
    foeSkillCdMult: 0.66,
    foeFortRegenMult: 1.85,
    foeParryBonus: 0.16,
  },
};

export type RoleId = 'vanguard' | 'lancer' | 'sentinel' | 'strategist' | 'archer';
export type TroopType = 'shield' | 'spear' | 'archer' | 'vanguard';
export type FormationId = 'line' | 'shieldwall' | 'wedge' | 'crane' | 'loose';
export type OrderId = 'hold' | 'advance' | 'charge' | 'follow' | 'fallback';
export type StratagemId = 'war_roar' | 'breakthrough' | 'iron_wall' | 'fire_volley' | 'arrow_storm' | 'drum_rally';
export type HeroId =
  | 'guanyu'
  | 'lubu'
  | 'zhaoyun'
  | 'zhangfei'
  | 'huaxiong'
  | 'xiahoudun'
  | 'yanliang'
  | 'zhuge'
  | 'zhangliao'
  | 'machao'
  | 'wenchou'
  | 'xuchu'
  | 'taishici'
  | 'ganning';

export type ArmyScaleId = 'mobile' | 'smooth' | 'grand' | 'epic';

export interface ArmyScaleSpec {
  id: ArmyScaleId;
  labelZh: string;
  descZh: string;
  /** Multiplier applied to base squad soldier counts (~200 base total → 560 / 1000 / 1720 live real soldiers) */
  mult: number;
  /** Distant ridge/camp instanced horizon warriors for epic Three Kingdoms panorama */
  horizonCount: number;
  /** Historic off-field reserve reinforcements marching in per side */
  reservePerSide: number;
  /** Approx total displayed army scale */
  approxTotalZh: string;
}

export const ARMY_SCALE_SPECS: Record<ArmyScaleId, ArmyScaleSpec> = {
  mobile: {
    id: 'mobile',
    labelZh: '轻阵 · 240实兵',
    descZh: '240实时碰撞士兵 + 320远景大阵（手机/平板省电稳帧推荐）',
    mult: 0.92,
    horizonCount: 320,
    reservePerSide: 120,
    approxTotalZh: '560+',
  },
  smooth: {
    id: 'smooth',
    labelZh: '流畅 · 600实兵',
    descZh: '600实时碰撞士兵 + 900远景大阵（轻薄本/核显推荐）',
    mult: 2.3,
    horizonCount: 900,
    reservePerSide: 280,
    approxTotalZh: '1,500+',
  },
  grand: {
    id: 'grand',
    labelZh: '千军 · 1000实兵',
    descZh: '1000实时碰撞士兵 + 1600远景大阵 + 空间哈希LOD（默认推荐）',
    mult: 3.9,
    horizonCount: 1600,
    reservePerSide: 520,
    approxTotalZh: '2,600+',
  },
  epic: {
    id: 'epic',
    labelZh: '史诗 · 1800实兵',
    descZh: '1800实时碰撞士兵 + 2200远景大阵 · 漫山遍野四千军（独显推荐）',
    mult: 6.8,
    horizonCount: 2200,
    reservePerSide: 900,
    approxTotalZh: '4,000+',
  },
};

export interface RoleDef {
  id: RoleId;
  nameZh: string;
  nameEn: string;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  passiveZh: string;
  passiveEn: string;
  primaryWeapon: WeaponId;
  secondaryWeapon: WeaponId;
  avatarHero: HeroId;
  maxHp: number;
  maxStamina: number;
  moveSpeed: number;
  damageMult: number;
  armorReduction: number;
  stratagem: StratagemId;
  stratagemCooldown: number;
  secondaryStratagem: StratagemId;
  commandBonusRadius: number;
  accentHex: string;
}

export const ROLE_DEFS: Record<RoleId, RoleDef> = {
  vanguard: {
    id: 'vanguard',
    nameZh: '先锋猛将',
    nameEn: 'Vanguard General',
    titleZh: '武圣遗风 · 斩将破阵',
    titleEn: 'Breaker of Lines',
    descZh: '手持重型长柄刀戟，凭借物理惯性横扫千军，斩杀敌将可震慑整片战区士气。',
    descEn: 'Wields heavy crescent glaives & halberds. High momentum cleave and terror morale shock.',
    passiveZh: '威震华夏：挥砍破甲 +28%，每次斩敌震落周边敌军士气',
    passiveEn: 'War Dread: +28% cleave stagger; kills drain nearby enemy morale',
    primaryWeapon: 'guandao',
    secondaryWeapon: 'fangtian',
    avatarHero: 'guanyu',
    maxHp: 145,
    maxStamina: 115,
    moveSpeed: 5.5,
    damageMult: 1.24,
    armorReduction: 0.28,
    stratagem: 'war_roar',
    stratagemCooldown: 20,
    secondaryStratagem: 'drum_rally',
    commandBonusRadius: 20,
    accentHex: '#2f8562',
  },
  lancer: {
    id: 'lancer',
    nameZh: '游骑骁将',
    nameEn: 'Swift Lancer',
    titleZh: '常山龙胆 · 七进七出',
    titleEn: 'Dragon Piercer',
    descZh: '高机动长枪穿插，擅长侧翼突袭敌方弓弩阵与高速连刺挑破重甲缝隙。',
    descEn: 'Agile spear master built to flank archer lines and thread armor gaps at speed.',
    passiveZh: '孤胆穿阵：移速与闪步 +24%，侧背攻击伤害 +38%',
    passiveEn: 'Dragon Step: +24% speed/dash; +38% flanking strike damage',
    primaryWeapon: 'silver_spear',
    secondaryWeapon: 'yanling_dao',
    avatarHero: 'zhaoyun',
    maxHp: 125,
    maxStamina: 138,
    moveSpeed: 6.7,
    damageMult: 1.12,
    armorReduction: 0.20,
    stratagem: 'breakthrough',
    stratagemCooldown: 17,
    secondaryStratagem: 'drum_rally',
    commandBonusRadius: 18,
    accentHex: '#7fb3d5',
  },
  sentinel: {
    id: 'sentinel',
    nameZh: '陷阵都尉',
    nameEn: 'Shield Captain',
    titleZh: '陷阵之志 · 有死无生',
    titleEn: 'Iron Phalanx',
    descZh: '汉军环首刀配玄铁漆盾，正面格挡箭雨与重劈，死守隘口掩护两翼合围。',
    descEn: 'Han ring-pommel Dao with lacquered iron shield. Holds chokepoints against arrow storms.',
    passiveZh: '陷阵死士：正面减伤 +35%，周边结阵友军防御额外提升',
    passiveEn: 'Iron Vow: +35% frontal block & buffs nearby allied shieldwalls',
    primaryWeapon: 'huanshou_dao',
    secondaryWeapon: 'war_axe',
    avatarHero: 'zhangfei',
    maxHp: 175,
    maxStamina: 120,
    moveSpeed: 5.05,
    damageMult: 1.05,
    armorReduction: 0.42,
    stratagem: 'iron_wall',
    stratagemCooldown: 19,
    secondaryStratagem: 'war_roar',
    commandBonusRadius: 22,
    accentHex: '#c88b3a',
  },
  strategist: {
    id: 'strategist',
    nameZh: '军师谋士',
    nameEn: 'Grand Strategist',
    titleZh: '羽扇纶巾 · 决胜千里',
    titleEn: 'Master of Stratagems',
    descZh: '佩八面墨玉汉剑，沙盘可洞察敌军AI意图，高频释放火箭齐射与战鼓振军。',
    descEn: 'Agile Han Jian duelist with rapid-cooldown fire volleys, drum rallies & enemy AI sight.',
    passiveZh: '运筹帷幄：计略冷却 -40%，全军士气光环 x1.8，沙盘透视敌将意图',
    passiveEn: 'Foresight: -40% stratagem CD, x1.8 morale aura, reveals enemy AI plans',
    primaryWeapon: 'han_jian',
    secondaryWeapon: 'yanling_dao',
    avatarHero: 'zhuge',
    maxHp: 108,
    maxStamina: 125,
    moveSpeed: 5.85,
    damageMult: 1.02,
    armorReduction: 0.14,
    stratagem: 'fire_volley',
    stratagemCooldown: 13,
    secondaryStratagem: 'drum_rally',
    commandBonusRadius: 42,
    accentHex: '#46a094',
  },
  archer: {
    id: 'archer',
    nameZh: '神射校尉',
    nameEn: 'Crossbow Captain',
    titleZh: '百步穿杨 · 落日连弩',
    titleEn: 'Repeating Marksman',
    descZh: '持汉制诸葛连弩远程点杀敌军将校，命中可标记敌阵引导友军弓弩集火；近战切环首刀。',
    descEn: 'Fires arcing armor-piercing bolts that mark targets for allied focus fire; swaps to Dao.',
    passiveZh: '贯石追风：弩矢标记目标承受友军 +30% 集火伤害，高地射程与威力大增',
    passiveEn: 'Marked Prey: Hit foes take +30% allied volley damage; amplified on high ground',
    primaryWeapon: 'crossbow',
    secondaryWeapon: 'huanshou_dao',
    avatarHero: 'zhaoyun',
    maxHp: 112,
    maxStamina: 128,
    moveSpeed: 6.0,
    damageMult: 1.15,
    armorReduction: 0.16,
    stratagem: 'arrow_storm',
    stratagemCooldown: 16,
    secondaryStratagem: 'fire_volley',
    commandBonusRadius: 28,
    accentHex: '#d4a34f',
  },
};

export const ROLE_ORDER: RoleId[] = ['vanguard', 'lancer', 'sentinel', 'strategist', 'archer'];

export interface StratagemDef {
  id: StratagemId;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  hotkey: string;
  color: string;
}

export const STRATAGEM_DEFS: Record<StratagemId, StratagemDef> = {
  war_roar: {
    id: 'war_roar',
    nameZh: '威震华夏',
    nameEn: 'THUNDER ROAR',
    descZh: '震慑22m内敌军士气 -22 并使其硬直，我方近卫暴走',
    descEn: 'Drains -22 enemy morale within 22m, staggers foes, boosts nearby allies',
    hotkey: 'Q',
    color: '#d9483b',
  },
  breakthrough: {
    id: 'breakthrough',
    nameZh: '龙胆突阵',
    nameEn: 'DRAGON CHARGE',
    descZh: '瞬回体力，8秒内移速与冲锋伤害大幅提升，周边步骑加速',
    descEn: 'Restores stamina; +40% speed & charge shock for 8s',
    hotkey: 'Q',
    color: '#6ec4e8',
  },
  iron_wall: {
    id: 'iron_wall',
    nameZh: '陷阵铁壁',
    nameEn: 'IRON PHALANX',
    descZh: '10秒内全军抗箭/近战减伤 +40%，稳固士气不溃',
    descEn: '+40% damage reduction & unbreakable poise across nearby squads for 10s',
    hotkey: 'Q',
    color: '#d4a04a',
  },
  fire_volley: {
    id: 'fire_volley',
    nameZh: '火攻齐射',
    nameEn: 'FIRE BARRAGE',
    descZh: '呼唤火箭雨覆盖前方敌阵，灼烧杀伤并重创敌军士气',
    descEn: 'Calls a flaming arrow barrage that burns foes and panics formations',
    hotkey: 'Q',
    color: '#ff6e2c',
  },
  arrow_storm: {
    id: 'arrow_storm',
    nameZh: '落日箭雨',
    nameEn: 'ARROW STORM',
    descZh: '全体弩手即刻装填并朝目标区域倾泻双倍穿甲齐射',
    descEn: 'Instant double-density armor-piercing volley from all archer squads',
    hotkey: 'Q',
    color: '#f0c25c',
  },
  drum_rally: {
    id: 'drum_rally',
    nameZh: '鸣鼓振军',
    nameEn: 'WAR DRUM RALLY',
    descZh: '擂响中军战鼓，全军士气 +18，召回溃逃中的友军小队',
    descEn: 'Restores +18 morale army-wide and rallies routing allied squads',
    hotkey: 'R',
    color: '#4ab883',
  },
};

export interface FormationDef {
  id: FormationId;
  nameZh: string;
  nameEn: string;
  shortZh: string;
  descZh: string;
  meleeDefMult: number;
  arrowDefMult: number;
  chargeMult: number;
  moveMult: number;
  spacingX: number;
  spacingZ: number;
}

export const FORMATION_DEFS: Record<FormationId, FormationDef> = {
  line: {
    id: 'line',
    nameZh: '一字长蛇阵',
    nameEn: 'Battle Line',
    shortZh: '长蛇',
    descZh: '均衡横阵，正面接敌稳健',
    meleeDefMult: 1.0,
    arrowDefMult: 1.0,
    chargeMult: 1.0,
    moveMult: 1.0,
    spacingX: 1.45,
    spacingZ: 1.45,
  },
  shieldwall: {
    id: 'shieldwall',
    nameZh: '方圆铁壁阵',
    nameEn: 'Shieldwall',
    shortZh: '方圆',
    descZh: '密集交叠举盾，抗箭-55%、抗斩-35%，移速降',
    meleeDefMult: 1.38,
    arrowDefMult: 2.15,
    chargeMult: 0.72,
    moveMult: 0.64,
    spacingX: 1.02,
    spacingZ: 1.08,
  },
  wedge: {
    id: 'wedge',
    nameZh: '锋矢突击阵',
    nameEn: 'Wedge',
    shortZh: '锋矢',
    descZh: '锥形凿阵，冲锋杀伤与破士气 +45%',
    meleeDefMult: 0.90,
    arrowDefMult: 0.88,
    chargeMult: 1.48,
    moveMult: 1.15,
    spacingX: 1.25,
    spacingZ: 1.22,
  },
  crane: {
    id: 'crane',
    nameZh: '鹤翼包抄阵',
    nameEn: 'Crane Wing',
    shortZh: '鹤翼',
    descZh: '两翼前探合围，侧袭士气打击加倍',
    meleeDefMult: 0.96,
    arrowDefMult: 1.05,
    chargeMult: 1.18,
    moveMult: 1.02,
    spacingX: 1.55,
    spacingZ: 1.35,
  },
  loose: {
    id: 'loose',
    nameZh: '偃月散兵阵',
    nameEn: 'Loose Skirmish',
    shortZh: '散阵',
    descZh: '疏散站位，极大降低敌方箭雨命中率',
    meleeDefMult: 0.82,
    arrowDefMult: 1.85,
    chargeMult: 0.92,
    moveMult: 1.12,
    spacingX: 2.25,
    spacingZ: 2.0,
  },
};

export const FORMATION_ORDER: FormationId[] = ['line', 'shieldwall', 'wedge', 'crane', 'loose'];

export interface TroopDef {
  type: TroopType;
  nameZh: string;
  nameEn: string;
  glyph: string;
  maxHp: number;
  damage: number;
  armor: number;
  speed: number;
  reach: number;
  attackCd: number;
  hasShield: boolean;
  isRanged: boolean;
  rangeMax: number;
  counters: TroopType[];
}

export const TROOP_DEFS: Record<TroopType, TroopDef> = {
  shield: {
    type: 'shield',
    nameZh: '汉军刀盾营',
    nameEn: 'Shield Infantry',
    glyph: '盾',
    maxHp: 112,
    damage: 14,
    armor: 0.34,
    speed: 3.45,
    reach: 1.85,
    attackCd: 1.15,
    hasShield: true,
    isRanged: false,
    rangeMax: 0,
    counters: ['archer'],
  },
  spear: {
    type: 'spear',
    nameZh: '长戟枪阵营',
    nameEn: 'Halberd Pikemen',
    glyph: '戟',
    maxHp: 98,
    damage: 17,
    armor: 0.25,
    speed: 3.55,
    reach: 2.85,
    attackCd: 1.25,
    hasShield: false,
    isRanged: false,
    rangeMax: 0,
    counters: ['vanguard'],
  },
  archer: {
    type: 'archer',
    nameZh: '神臂强弩营',
    nameEn: 'Crossbowmen',
    glyph: '弩',
    maxHp: 68,
    damage: 13,
    armor: 0.12,
    speed: 3.65,
    reach: 1.55,
    attackCd: 2.85,
    hasShield: false,
    isRanged: true,
    rangeMax: 52,
    counters: ['spear'],
  },
  vanguard: {
    type: 'vanguard',
    nameZh: '重甲虎卫营',
    nameEn: 'Heavy Glaive Guard',
    glyph: '锐',
    maxHp: 138,
    damage: 24,
    armor: 0.42,
    speed: 3.95,
    reach: 2.45,
    attackCd: 1.32,
    hasShield: false,
    isRanged: false,
    rangeMax: 0,
    counters: ['shield', 'archer'],
  },
};

/** Rock-paper-scissors tactical damage bonus multiplier */
export function troopCounterMult(attacker: TroopType, defender: TroopType): number {
  if (attacker === 'vanguard' && defender === 'shield') return 1.38;
  if (attacker === 'spear' && defender === 'vanguard') return 1.42;
  if (attacker === 'archer' && defender === 'spear') return 1.28;
  if (attacker === 'archer' && defender === 'vanguard') return 1.16;
  if (attacker === 'archer' && defender === 'shield') return 0.46;
  if (attacker === 'shield' && defender === 'archer') return 1.45;
  return 1.0;
}

export interface OrderDef {
  id: OrderId;
  nameZh: string;
  nameEn: string;
  hotkey: string;
}

export const ORDER_DEFS: Record<OrderId, OrderDef> = {
  hold: { id: 'hold', nameZh: '死守阵地', nameEn: 'HOLD', hotkey: 'F1' },
  advance: { id: 'advance', nameZh: '稳步推进', nameEn: 'ADVANCE', hotkey: 'F2' },
  charge: { id: 'charge', nameZh: '全军突击', nameEn: 'CHARGE', hotkey: 'F3' },
  follow: { id: 'follow', nameZh: '随将护卫', nameEn: 'FOLLOW', hotkey: 'F4' },
  fallback: { id: 'fallback', nameZh: '鸣金后撤', nameEn: 'FALLBACK', hotkey: 'F5' },
};

export interface HeroVisualProfile {
  id: HeroId;
  nameZh: string;
  courtesyZh: string;
  nameEn: string;
  titleZh: string;
  titleEn: string;
  factionGlyph: string;
  weapon: WeaponId;
  heightScale: number;
  broadness: number;
  /** RGB 0..255 weathered face base color */
  skinBase: [number, number, number];
  /** RGB 0..255 cheek/nose/brow warmth */
  skinFlush: [number, number, number];
  robeColor: string;
  robeTrimColor: string;
  sashColor: string;
  armorKind: 'iron_lamellar' | 'silver_scale' | 'dark_bronze' | 'steel_mail';
  armorTint: string;
  bronzeTint: string;
  capeColor: string;
  hasAsymRobe?: boolean;
  headgear:
    | 'guanyu_cap'
    | 'lubu_crown'
    | 'silver_crest'
    | 'han_helm'
    | 'wei_helm'
    | 'scholar_cap'
    | 'winged_helm'
    | 'lion_helm'
    | 'tiger_band';
  beardStyle: 'guanyu_long' | 'zhangfei_wild' | 'goatee' | 'rugged' | 'none';
  eyepatch?: boolean;
  scar?: boolean;
  /** Default iconic warhorse mount when commanding on the battlefield (undefined = foot titan / strategist) */
  mountHorse?: 'chitu' | 'yushizi' | 'wuzhui' | 'jueying';
  /** Martial combat archetype shaping combo speed, stance & signature skills */
  combatStyle?: 'overlord' | 'blade_saint' | 'dragon_lancer' | 'flash_raider' | 'juggernaut' | 'strategist';
  /** Combat & AI stats */
  maxHp: number;
  fortitude: number;
  aggression: number;
  feintChance: number;
  parrySkill: number;
  battleCriesZh: string[];
}

export const HERO_PROFILES: Record<HeroId, HeroVisualProfile> = {
  guanyu: {
    id: 'guanyu',
    nameZh: '关羽',
    courtesyZh: '云长',
    nameEn: 'GUAN YU',
    titleZh: '美髯公 · 汉寿亭侯',
    titleEn: 'Lord of the Magnificent Beard',
    factionGlyph: '关',
    weapon: 'guandao',
    heightScale: 1.14,
    broadness: 1.12,
    skinBase: [188, 126, 94], // Authentic warm sun-bronzed russet-jujube complexion (重枣面)
    skinFlush: [168, 82, 62],
    robeColor: '#2d7656', // Iconic Guan Yu pine-jade emerald silk (rich under ACES dusk lighting!)
    robeTrimColor: '#d8b464',
    sashColor: '#982a24',
    armorKind: 'dark_bronze',
    armorTint: '#68645d',
    bronzeTint: '#d0a252',
    capeColor: '#245d44',
    hasAsymRobe: true, // Draped jade robe on right shoulder, bronze beast pauldron on left!
    headgear: 'guanyu_cap',
    beardStyle: 'guanyu_long',
    mountHorse: 'chitu',
    combatStyle: 'blade_saint',
    maxHp: 1180,
    fortitude: 220,
    aggression: 0.84,
    feintChance: 0.36,
    parrySkill: 0.80,
    battleCriesZh: ['酒且斟下，某去便来！', '插标卖首之徒，看刀！', '青龙偃月，破阵斩将！'],
  },
  lubu: {
    id: 'lubu',
    nameZh: '吕布',
    courtesyZh: '奉先',
    nameEn: 'LU BU',
    titleZh: '飞将 · 人中吕布',
    titleEn: 'The Flying General',
    factionGlyph: '吕',
    weapon: 'fangtian',
    heightScale: 1.21,
    broadness: 1.18,
    skinBase: [198, 152, 122],
    skinFlush: [172, 108, 86],
    robeColor: '#8e2420', // Deep royal crimson damask
    robeTrimColor: '#e2bd6e',
    sashColor: '#3a1a18',
    armorKind: 'steel_mail',
    armorTint: '#bfc6ce', // Gleaming brushed silver-steel lamellar + chainmail (Lulu Zhang ref)
    bronzeTint: '#dcb868',
    capeColor: '#6f1916',
    headgear: 'lubu_crown',
    beardStyle: 'none',
    mountHorse: 'chitu',
    combatStyle: 'overlord',
    maxHp: 1920,
    fortitude: 320,
    aggression: 0.96,
    feintChance: 0.48,
    parrySkill: 0.88,
    battleCriesZh: ['谁敢与我吕奉先决一死战！', '关外鼠辈，皆为画戟下鬼！', '人中吕布，马中赤兔！', '天下无双，受死吧！'],
  },
  zhaoyun: {
    id: 'zhaoyun',
    nameZh: '赵云',
    courtesyZh: '子龙',
    nameEn: 'ZHAO YUN',
    titleZh: '常山虎威将军',
    titleEn: 'Dragon of Changshan',
    factionGlyph: '赵',
    weapon: 'silver_spear',
    heightScale: 1.08,
    broadness: 1.02,
    skinBase: [204, 162, 134],
    skinFlush: [176, 122, 100],
    robeColor: '#d2cdc0', // Weathered ivory-linen war robe (NOT blinding pure white!)
    robeTrimColor: '#3a6670',
    sashColor: '#28525c',
    armorKind: 'silver_scale',
    armorTint: '#b4bcc4',
    bronzeTint: '#9ea8b0',
    capeColor: '#c4bfb2',
    headgear: 'silver_crest',
    beardStyle: 'none',
    mountHorse: 'yushizi',
    combatStyle: 'dragon_lancer',
    maxHp: 1060,
    fortitude: 195,
    aggression: 0.86,
    feintChance: 0.44,
    parrySkill: 0.84,
    battleCriesZh: ['吾乃常山赵子龙也！', '龙胆枪出，七进七出！', '护我中军，随我杀透重围！'],
  },
  zhangfei: {
    id: 'zhangfei',
    nameZh: '张飞',
    courtesyZh: '翼德',
    nameEn: 'ZHANG FEI',
    titleZh: '万人敌 · 燕人张翼德',
    titleEn: 'Foe of Ten Thousand',
    factionGlyph: '张',
    weapon: 'serpent_spear',
    heightScale: 1.13,
    broadness: 1.24,
    skinBase: [152, 108, 82],
    skinFlush: [138, 76, 56],
    robeColor: '#2a3630',
    robeTrimColor: '#c29248',
    sashColor: '#8d241c',
    armorKind: 'iron_lamellar',
    armorTint: '#36383b',
    bronzeTint: '#b8843c',
    capeColor: '#5c1f1a',
    headgear: 'han_helm',
    beardStyle: 'zhangfei_wild',
    scar: true,
    mountHorse: 'wuzhui',
    combatStyle: 'juggernaut',
    maxHp: 1180,
    fortitude: 220,
    aggression: 0.92,
    feintChance: 0.24,
    parrySkill: 0.68,
    battleCriesZh: ['燕人张翼德在此，谁敢来决死战！', '三姓家奴休走，吃俺一矛！', '战又不战，退又不退！'],
  },
  huaxiong: {
    id: 'huaxiong',
    nameZh: '华雄',
    courtesyZh: '',
    nameEn: 'HUA XIONG',
    titleZh: '西凉都督 · 汜水骁将',
    titleEn: 'Xiliang Vanguard',
    factionGlyph: '董',
    weapon: 'war_axe',
    heightScale: 1.13,
    broadness: 1.20,
    skinBase: [168, 124, 96],
    skinFlush: [148, 88, 66],
    robeColor: '#3a221d',
    robeTrimColor: '#9c7840',
    sashColor: '#661a16',
    armorKind: 'iron_lamellar',
    armorTint: '#443f3c',
    bronzeTint: '#9c743a',
    capeColor: '#2c1916',
    headgear: 'han_helm',
    beardStyle: 'rugged',
    scar: true,
    mountHorse: 'wuzhui',
    combatStyle: 'juggernaut',
    maxHp: 940,
    fortitude: 185,
    aggression: 0.88,
    feintChance: 0.24,
    parrySkill: 0.66,
    battleCriesZh: ['西凉铁骑在此，谁敢出阵！', '关东诸侯，尽是酒囊饭袋！', '温酒斩我？先吃某家宣花大斧！'],
  },
  xiahoudun: {
    id: 'xiahoudun',
    nameZh: '夏侯惇',
    courtesyZh: '元让',
    nameEn: 'XIAHOU DUN',
    titleZh: '曹魏独眼大将',
    titleEn: 'One-Eyed General of Wei',
    factionGlyph: '曹',
    weapon: 'yanling_dao',
    heightScale: 1.11,
    broadness: 1.12,
    skinBase: [182, 138, 108],
    skinFlush: [154, 98, 76],
    robeColor: '#1f2c42', // Deep Wei midnight indigo
    robeTrimColor: '#b99658',
    sashColor: '#4c2620',
    armorKind: 'dark_bronze',
    armorTint: '#323c4e',
    bronzeTint: '#b48f4e',
    capeColor: '#182235',
    headgear: 'wei_helm',
    beardStyle: 'goatee',
    eyepatch: true,
    scar: true,
    mountHorse: 'jueying',
    combatStyle: 'blade_saint',
    maxHp: 1380,
    fortitude: 250,
    aggression: 0.90,
    feintChance: 0.42,
    parrySkill: 0.82,
    battleCriesZh: ['父精母血，不可弃也！', '曹公军令如山，全军合围！', '斩杀敌将，绝不退半步！'],
  },
  yanliang: {
    id: 'yanliang',
    nameZh: '颜良',
    courtesyZh: '',
    nameEn: 'YAN LIANG',
    titleZh: '河北上将 · 袁军先锋',
    titleEn: 'Champion of Hebei',
    factionGlyph: '袁',
    weapon: 'guandao',
    heightScale: 1.15,
    broadness: 1.16,
    skinBase: [178, 134, 104],
    skinFlush: [152, 92, 72],
    robeColor: '#4e3b1d', // Yuan Shao imperial ochre-bronze
    robeTrimColor: '#d0ad62',
    sashColor: '#6b1f1c',
    armorKind: 'dark_bronze',
    armorTint: '#484034',
    bronzeTint: '#caa456',
    capeColor: '#3d2c15',
    headgear: 'wei_helm',
    beardStyle: 'rugged',
    mountHorse: 'chitu',
    combatStyle: 'blade_saint',
    maxHp: 1360,
    fortitude: 245,
    aggression: 0.88,
    feintChance: 0.38,
    parrySkill: 0.78,
    battleCriesZh: ['河北名将颜良在此！', '列阵冲杀，踏平官渡大营！', '二十回合内取你首级！'],
  },
  zhuge: {
    id: 'zhuge',
    nameZh: '诸葛亮',
    courtesyZh: '孔明',
    nameEn: 'ZHUGE LIANG',
    titleZh: '卧龙军师 · 汉室丞相',
    titleEn: 'The Sleeping Dragon',
    factionGlyph: '汉',
    weapon: 'han_jian',
    heightScale: 1.07,
    broadness: 0.94,
    skinBase: [208, 168, 140],
    skinFlush: [182, 132, 110],
    robeColor: '#283d38',
    robeTrimColor: '#d4c398',
    sashColor: '#1e2c28',
    armorKind: 'dark_bronze',
    armorTint: '#424c48',
    bronzeTint: '#bda26a',
    capeColor: '#cfc6b0',
    headgear: 'scholar_cap',
    beardStyle: 'goatee',
    combatStyle: 'strategist',
    maxHp: 780,
    fortitude: 155,
    aggression: 0.58,
    feintChance: 0.50,
    parrySkill: 0.78,
    battleCriesZh: ['风起火炽，正是破敌良机！', '擂鼓变阵，鹤翼合围！'],
  },
  zhangliao: {
    id: 'zhangliao',
    nameZh: '张辽',
    courtesyZh: '文远',
    nameEn: 'ZHANG LIAO',
    titleZh: '威震逍遥津 · 疾影突骑',
    titleEn: 'Thunder of Hefei',
    factionGlyph: '辽',
    weapon: 'guandao',
    heightScale: 1.13,
    broadness: 1.08,
    skinBase: [192, 148, 118],
    skinFlush: [164, 108, 86],
    robeColor: '#19354d', // Crisp Wei cerulean-indigo storm silk
    robeTrimColor: '#dfb860',
    sashColor: '#296c96',
    armorKind: 'steel_mail',
    armorTint: '#364d64',
    bronzeTint: '#d6ae58',
    capeColor: '#122638',
    headgear: 'winged_helm',
    beardStyle: 'goatee',
    mountHorse: 'jueying',
    combatStyle: 'flash_raider',
    maxHp: 1160,
    fortitude: 215,
    aggression: 0.93,
    feintChance: 0.52,
    parrySkill: 0.84,
    battleCriesZh: ['雁门张文远在此，八百破十万！', '疾影突阵，斩断敌军帅旗！', '莫叫敌将喘息，连斩！'],
  },
  machao: {
    id: 'machao',
    nameZh: '马超',
    courtesyZh: '孟起',
    nameEn: 'MA CHAO',
    titleZh: '锦马超 · 神威天将军',
    titleEn: 'The Splendid Lancer',
    factionGlyph: '马',
    weapon: 'silver_spear',
    heightScale: 1.12,
    broadness: 1.06,
    skinBase: [204, 158, 128],
    skinFlush: [176, 118, 94],
    robeColor: '#dad4c4', // Splendid Xiliang ivory-gold brocade
    robeTrimColor: '#d8b454',
    sashColor: '#2d6858',
    armorKind: 'silver_scale',
    armorTint: '#cdd4dc',
    bronzeTint: '#e2be64',
    capeColor: '#235648',
    headgear: 'lion_helm',
    beardStyle: 'none',
    mountHorse: 'yushizi',
    combatStyle: 'dragon_lancer',
    maxHp: 1180,
    fortitude: 215,
    aggression: 0.92,
    feintChance: 0.44,
    parrySkill: 0.83,
    battleCriesZh: ['西凉锦马超在此，谁敢接我一枪！', '玉狮踏雪，银枪破万甲！', '杀得曹贼割须弃袍！'],
  },
  wenchou: {
    id: 'wenchou',
    nameZh: '文丑',
    courtesyZh: '',
    nameEn: 'WEN CHOU',
    titleZh: '河北双雄 · 袁军骁将',
    titleEn: 'Twin Pillar of Hebei',
    factionGlyph: '袁',
    weapon: 'serpent_spear',
    heightScale: 1.15,
    broadness: 1.17,
    skinBase: [172, 128, 98],
    skinFlush: [148, 86, 66],
    robeColor: '#4a2e1a',
    robeTrimColor: '#c9a252',
    sashColor: '#7a251c',
    armorKind: 'dark_bronze',
    armorTint: '#524634',
    bronzeTint: '#c89c46',
    capeColor: '#3a2212',
    headgear: 'han_helm',
    beardStyle: 'rugged',
    scar: true,
    mountHorse: 'wuzhui',
    combatStyle: 'dragon_lancer',
    maxHp: 1140,
    fortitude: 210,
    aggression: 0.89,
    feintChance: 0.34,
    parrySkill: 0.74,
    battleCriesZh: ['河北文丑在此，誓为颜良雪耻！', '蛇矛穿阵，莫留活口！', '纵马狂扫，踏碎汉营！'],
  },
  xuchu: {
    id: 'xuchu',
    nameZh: '许褚',
    courtesyZh: '仲康',
    nameEn: 'XU CHU',
    titleZh: '虎痴 · 曹魏虎卫大将',
    titleEn: 'The Tiger Fool',
    factionGlyph: '许',
    weapon: 'war_axe',
    heightScale: 1.22,
    broadness: 1.34,
    skinBase: [166, 122, 92],
    skinFlush: [154, 92, 68],
    robeColor: '#2a2a36',
    robeTrimColor: '#d4a24a',
    sashColor: '#8c3b1a',
    armorKind: 'iron_lamellar',
    armorTint: '#3b3c46',
    bronzeTint: '#d29e44',
    capeColor: '#5c3c1e', // Tawny tiger-pelt tone
    headgear: 'tiger_band',
    beardStyle: 'zhangfei_wild',
    scar: true,
    // Iconic barefoot/armored walking colossus (no horse — pure super-armor earth-shatter titan!)
    combatStyle: 'juggernaut',
    maxHp: 1320,
    fortitude: 280,
    aggression: 0.90,
    feintChance: 0.16,
    parrySkill: 0.62,
    battleCriesZh: ['俺乃虎痴许仲康，吃我三板大斧！', '哈哈哈哈！痛快！再来硬碰硬！', '谁敢伤曹公一根毫毛！'],
  },
  taishici: {
    id: 'taishici',
    nameZh: '太史慈',
    courtesyZh: '子义',
    nameEn: 'TAISHI CI',
    titleZh: '东吴笃烈 · 北海神射',
    titleEn: 'Valiant Champion of Wu',
    factionGlyph: '吴',
    weapon: 'silver_spear',
    heightScale: 1.14,
    broadness: 1.14,
    skinBase: [188, 145, 114],
    skinFlush: [158, 102, 78],
    robeColor: '#7a1f24', // Imperial Wu crimson-vermilion brocade
    robeTrimColor: '#e0b868',
    sashColor: '#1f4d4a',
    armorKind: 'silver_scale',
    armorTint: '#b4bcc6',
    bronzeTint: '#d8b058',
    capeColor: '#69191d',
    headgear: 'winged_helm',
    beardStyle: 'goatee',
    mountHorse: 'yushizi',
    combatStyle: 'dragon_lancer',
    maxHp: 1260,
    fortitude: 235,
    aggression: 0.91,
    feintChance: 0.42,
    parrySkill: 0.82,
    battleCriesZh: ['大丈夫生于乱世，当带三尺剑立不世之功！', '东莱太史子义在此，与君决一死战！', '江东铁阵，休想越雷池一步！'],
  },
  ganning: {
    id: 'ganning',
    nameZh: '甘宁',
    courtesyZh: '兴霸',
    nameEn: 'GAN NING',
    titleZh: '锦帆游侠 · 折冲将军',
    titleEn: 'Brocade-Sail Raider of Wu',
    factionGlyph: '甘',
    weapon: 'yanling_dao',
    heightScale: 1.12,
    broadness: 1.15,
    skinBase: [176, 130, 98],
    skinFlush: [156, 94, 70],
    robeColor: '#8e2228', // Vibrant silk pirate crimson & jade-gold
    robeTrimColor: '#f2ca68',
    sashColor: '#e6b84c',
    armorKind: 'dark_bronze',
    armorTint: '#362d28',
    bronzeTint: '#e2b652',
    capeColor: '#1b5a52',
    headgear: 'tiger_band',
    beardStyle: 'rugged',
    scar: true,
    mountHorse: 'wuzhui',
    combatStyle: 'flash_raider',
    maxHp: 1180,
    fortitude: 210,
    aggression: 0.96,
    feintChance: 0.48,
    parrySkill: 0.78,
    battleCriesZh: ['听见百鹅铃响了吗？锦帆甘兴霸来取你首级！', '百骑劫魏营尚且如入无人之境！', '痛快！江东儿郎随我杀穿渡口！'],
  },
};

export type DeployModeId = 'normal' | 'solo';

export interface SquadTemplate {
  nameZh: string;
  nameEn: string;
  type: TroopType;
  count: number;
  /** If true, spawn exact historical count without multiplying by ARMY_SCALE_SPECS.mult */
  fixedCount?: boolean;
  x: number;
  z: number;
  formation: FormationId;
  order: OrderId;
  glyph: string;
}

export interface BattleDef {
  id: BattleId;
  yearZh: string;
  nameZh: string;
  nameEn: string;
  subtitleZh: string;
  subtitleEn: string;
  briefZh: string;
  allyFactionZh: string;
  allyGlyph: string;
  allyColor: string;
  foeFactionZh: string;
  foeGlyph: string;
  foeColor: string;
  allyHero: HeroId;
  allyDeputy: HeroId;
  allyThird?: HeroId;
  foeBoss: HeroId;
  foeDeputy: HeroId;
  foeVanguard?: HeroId;
  mood: BattleMood;
  /** Marks flagship historical hardest gauntlet (e.g. Changban 208 AD) */
  historicalHardest?: boolean;
  /** Disables allied reinforcements & southern distant allied horizon army (all horizon blocks become enemy!) */
  noAllyReserves?: boolean;
  /** Omits spawning a duplicate NPC `allyHero` so the player alone leads the northern charge */
  omitAllyLeadNpc?: boolean;
  /** Automatically starts player mounted on their selected warhorse */
  autoMountStart?: boolean;
  allySquads: SquadTemplate[];
  foeSquads: SquadTemplate[];
}

/**
 * Grand 460m × 460m Three Kingdoms Battlefields (gateZ = -98 / -94, player spawns z = +58).
 * Base squad counts (~260 total across 15 squads) scale dynamically via `ARMY_SCALE_SPECS`
 * to deliver ~600 / ~1,000 / ~1,800 LIVE simulated 3D soldiers + 900–2,200 distant ridge warriors!
 */
export const BATTLE_DEFS: Record<BattleId, BattleDef> = {
  hulao: {
    id: 'hulao',
    yearZh: '初平元年 · 公元190年',
    nameZh: '虎牢关血战',
    nameEn: 'BATTLE OF HULAO PASS',
    subtitleZh: '十八路诸侯联军 vs 董卓西凉铁军 · 千军破关',
    subtitleEn: 'Grand Coalition vs. Dong Zhuo & Lu Bu',
    briefZh: '百丈雄关锁洛阳，万里黄沙卷残阳。华雄、张辽策马镇守关前，吕布骑赤兔高踞瓮城帅台。驾驭战马驰骋宽阔古战场，两翼包抄破千军，斩将夺关！',
    allyFactionZh: '汉室联军',
    allyGlyph: '汉',
    allyColor: '#24664a',
    foeFactionZh: '董卓西凉军',
    foeGlyph: '董',
    foeColor: '#7e1e1b',
    allyHero: 'guanyu',
    allyDeputy: 'zhangfei',
    allyThird: 'zhaoyun',
    foeBoss: 'lubu',
    foeDeputy: 'zhangliao',
    foeVanguard: 'huaxiong',
    mood: 'dusk_pass',
    allySquads: [
      { nameZh: '中军铁盾营', nameEn: 'Center Shields', type: 'shield', count: 24, x: 0, z: 36, formation: 'shieldwall', order: 'advance', glyph: '汉' },
      { nameZh: '左翼长戟营', nameEn: 'West Halberds', type: 'spear', count: 20, x: -28, z: 40, formation: 'line', order: 'advance', glyph: '刘' },
      { nameZh: '右翼长戟营', nameEn: 'East Halberds', type: 'spear', count: 20, x: 28, z: 40, formation: 'line', order: 'advance', glyph: '张' },
      { nameZh: '远西奇兵锐士', nameEn: 'Far West Flank', type: 'vanguard', count: 16, x: -56, z: 44, formation: 'wedge', order: 'advance', glyph: '赵' },
      { nameZh: '关羽青龙锐士', nameEn: 'Azure Glaives', type: 'vanguard', count: 18, x: 54, z: 42, formation: 'wedge', order: 'advance', glyph: '关' },
      { nameZh: '神臂强弩左营', nameEn: 'West Crossbows', type: 'archer', count: 14, x: -18, z: 66, formation: 'loose', order: 'advance', glyph: '汉' },
      { nameZh: '神臂强弩右营', nameEn: 'East Crossbows', type: 'archer', count: 14, x: 18, z: 66, formation: 'loose', order: 'advance', glyph: '袁' },
    ],
    foeSquads: [
      { nameZh: '西凉铁盾前军', nameEn: 'Xiliang Shields', type: 'shield', count: 24, x: 0, z: -22, formation: 'shieldwall', order: 'advance', glyph: '董' },
      { nameZh: '汜水长戟左卫', nameEn: 'West Halberds', type: 'spear', count: 20, x: -30, z: -26, formation: 'line', order: 'advance', glyph: '董' },
      { nameZh: '汜水长戟右卫', nameEn: 'East Halberds', type: 'spear', count: 20, x: 30, z: -26, formation: 'line', order: 'advance', glyph: '董' },
      { nameZh: '并州陷阵左锋', nameEn: 'Bingzhou Left', type: 'vanguard', count: 16, x: -58, z: -38, formation: 'wedge', order: 'advance', glyph: '辽' },
      { nameZh: '并州陷阵右锋', nameEn: 'Bingzhou Right', type: 'vanguard', count: 16, x: 58, z: -38, formation: 'wedge', order: 'advance', glyph: '吕' },
      { nameZh: '关前重盾中军', nameEn: 'Gate Heavy Wall', type: 'shield', count: 16, x: 0, z: -64, formation: 'shieldwall', order: 'hold', glyph: '董' },
      { nameZh: '城下连弩营', nameEn: 'Pass Crossbows', type: 'archer', count: 14, x: -20, z: -76, formation: 'loose', order: 'hold', glyph: '董' },
      { nameZh: '瓮城飞将亲卫', nameEn: 'Citadel Garrison', type: 'shield', count: 18, x: 0, z: -120, formation: 'shieldwall', order: 'hold', glyph: '吕' },
    ],
  },
  changban: {
    id: 'changban',
    yearZh: '建安十三年 · 公元208年',
    nameZh: '长坂坡突围',
    nameEn: 'DEFENSE OF CHANGBAN',
    subtitleZh: '【极难·史实绝境】孤骑逆行 + 张飞二十骑断后 vs 曹纯虎豹精骑',
    subtitleEn: 'EXTREME · Lone Rider & 20 Rearguard vs. Cao Cao Tiger-Leopard Cavalry',
    briefZh: '【全游最难 · 史实残阵】建安十三年九月，曹纯率五千虎豹精骑一日一夜急袭当阳。刘备弃辎重南走，唯你策马逆行北返！身后仅余张飞率二十骑据水断后，无任何援军（切「单骑」则彻底 1 vs 千军）。务必以骑战穿插破围，切忌陷入枪林死战！',
    allyFactionZh: '断后残骑',
    allyGlyph: '刘',
    allyColor: '#256b4e',
    foeFactionZh: '曹魏虎豹精骑',
    foeGlyph: '曹',
    foeColor: '#21375a',
    allyHero: 'zhaoyun',
    allyDeputy: 'zhangfei',
    foeBoss: 'xiahoudun',
    foeDeputy: 'zhangliao',
    foeVanguard: 'xuchu',
    mood: 'misty_dawn',
    historicalHardest: true,
    noAllyReserves: true,
    omitAllyLeadNpc: true,
    autoMountStart: true,
    allySquads: [
      {
        nameZh: '张飞断后二十骑',
        nameEn: "Zhang Fei's 20 Riders",
        type: 'vanguard',
        count: 20,
        fixedCount: true,
        x: 0,
        z: 80,
        formation: 'shieldwall',
        order: 'hold',
        glyph: '张',
      },
    ],
    foeSquads: [
      { nameZh: '曹纯虎豹前锋', nameEn: 'Cao Chun Vanguard', type: 'vanguard', count: 24, x: 0, z: -32, formation: 'wedge', order: 'advance', glyph: '曹' },
      { nameZh: '虎豹重戟左翼', nameEn: 'Tiger-Leopard L', type: 'spear', count: 22, x: -28, z: -34, formation: 'line', order: 'advance', glyph: '许' },
      { nameZh: '虎豹重戟右翼', nameEn: 'Tiger-Leopard R', type: 'spear', count: 22, x: 28, z: -34, formation: 'line', order: 'advance', glyph: '曹' },
      { nameZh: '青州突骑西翼', nameEn: 'West Raiders', type: 'vanguard', count: 20, x: -56, z: -34, formation: 'wedge', order: 'advance', glyph: '辽' },
      { nameZh: '青州突骑东翼', nameEn: 'East Raiders', type: 'vanguard', count: 20, x: 56, z: -34, formation: 'wedge', order: 'advance', glyph: '曹' },
      { nameZh: '北桥铁盾中军', nameEn: 'Bridge Guard', type: 'shield', count: 16, x: 0, z: -64, formation: 'shieldwall', order: 'hold', glyph: '曹' },
      { nameZh: '曹营强弩阵', nameEn: 'Wei Crossbows', type: 'archer', count: 16, x: 18, z: -76, formation: 'loose', order: 'hold', glyph: '曹' },
      { nameZh: '北岸虎豹亲卫', nameEn: 'North Camp Guard', type: 'shield', count: 18, x: 0, z: -120, formation: 'shieldwall', order: 'hold', glyph: '曹' },
    ],
  },
  guandu: {
    id: 'guandu',
    yearZh: '建安五年 · 公元200年',
    nameZh: '官渡火夜决战',
    nameEn: 'NIGHT OF GUANDU',
    subtitleZh: '奇袭精锐军 vs 袁绍河北大军 · 颜良文丑双雄',
    subtitleEn: 'Night Raid vs. Yuan Shao Grand Army',
    briefZh: '乌巢火光映彻中原夜空！河北双雄文丑、颜良亲统先登死士与大戟士反扑。纵马穿火海、连斩双雄，焚毁粮仓即可令河北大军全线崩溃！',
    allyFactionZh: '奇袭精兵',
    allyGlyph: '关',
    allyColor: '#2a5f58',
    foeFactionZh: '河北袁军',
    foeGlyph: '袁',
    foeColor: '#7a5a1e',
    allyHero: 'guanyu',
    allyDeputy: 'zhangliao',
    allyThird: 'xuchu',
    foeBoss: 'yanliang',
    foeDeputy: 'wenchou',
    foeVanguard: 'huaxiong',
    mood: 'ember_camp',
    allySquads: [
      { nameZh: '寨前重盾营', nameEn: 'Gate Shields', type: 'shield', count: 22, x: 0, z: 34, formation: 'shieldwall', order: 'advance', glyph: '汉' },
      { nameZh: '左哨长枪营', nameEn: 'Left Spears', type: 'spear', count: 20, x: -28, z: 38, formation: 'line', order: 'advance', glyph: '汉' },
      { nameZh: '右哨长枪营', nameEn: 'Right Spears', type: 'spear', count: 20, x: 28, z: 38, formation: 'line', order: 'advance', glyph: '辽' },
      { nameZh: '斩将重刃左营', nameEn: 'Shock Glaives L', type: 'vanguard', count: 18, x: -54, z: 42, formation: 'wedge', order: 'advance', glyph: '关' },
      { nameZh: '虎卫突袭右营', nameEn: 'Tiger Guard R', type: 'vanguard', count: 16, x: 54, z: 42, formation: 'wedge', order: 'advance', glyph: '许' },
      { nameZh: '火箭神弩左营', nameEn: 'Fire Crossbows L', type: 'archer', count: 14, x: -18, z: 64, formation: 'loose', order: 'advance', glyph: '汉' },
      { nameZh: '火箭神弩右营', nameEn: 'Fire Crossbows R', type: 'archer', count: 14, x: 18, z: 64, formation: 'loose', order: 'advance', glyph: '汉' },
    ],
    foeSquads: [
      { nameZh: '先登死士盾营', nameEn: 'Xiandeng Shields', type: 'shield', count: 24, x: 0, z: -20, formation: 'shieldwall', order: 'advance', glyph: '袁' },
      { nameZh: '大戟士左阵', nameEn: 'Grand Halberds L', type: 'spear', count: 20, x: -30, z: -26, formation: 'line', order: 'advance', glyph: '袁' },
      { nameZh: '大戟士右阵', nameEn: 'Grand Halberds R', type: 'spear', count: 20, x: 30, z: -26, formation: 'line', order: 'advance', glyph: '袁' },
      { nameZh: '文丑铁骑锐锋', nameEn: "Wen Chou's Guard", type: 'vanguard', count: 16, x: -56, z: -36, formation: 'wedge', order: 'advance', glyph: '袁' },
      { nameZh: '颜良亲兵重卫', nameEn: "Yan Liang's Guard", type: 'vanguard', count: 16, x: 56, z: -36, formation: 'wedge', order: 'advance', glyph: '袁' },
      { nameZh: '粮道铁盾营', nameEn: 'Road Shields', type: 'shield', count: 14, x: 0, z: -60, formation: 'shieldwall', order: 'hold', glyph: '袁' },
      { nameZh: '河北强弓营', nameEn: 'Hebei Archers', type: 'archer', count: 16, x: 0, z: -72, formation: 'loose', order: 'hold', glyph: '袁' },
      { nameZh: '乌巢粮仓亲卫', nameEn: 'Granary Garrison', type: 'shield', count: 18, x: 0, z: -116, formation: 'shieldwall', order: 'hold', glyph: '袁' },
    ],
  },
  tongguan: {
    id: 'tongguan',
    yearZh: '建安十六年 · 公元211年',
    nameZh: '潼关雪原马战',
    nameEn: 'BATTLE OF TONGGUAN',
    subtitleZh: '西凉铁骑 vs 曹魏泼水冰城 · 许褚裸衣战马超',
    subtitleEn: 'Xiliang Cavalry vs Cao Cao’s Frozen Ramparts',
    briefZh: '寒冬朔风凛冽，曹操一夜泼水成冰筑起沙城。锦马超率西凉铁骑踏雪疾驰，正面硬撼虎痴许褚与曹魏精锐！',
    allyFactionZh: '西凉联军',
    allyGlyph: '马',
    allyColor: '#3a6c8c',
    foeFactionZh: '曹魏冰城军',
    foeGlyph: '曹',
    foeColor: '#253c66',
    allyHero: 'machao',
    allyDeputy: 'zhaoyun',
    allyThird: 'zhangfei',
    foeBoss: 'xuchu',
    foeDeputy: 'xiahoudun',
    foeVanguard: 'zhangliao',
    mood: 'snow_pass',
    allySquads: [
      { nameZh: '凉州铁盾中营', nameEn: 'Liangzhou Shields', type: 'shield', count: 20, x: 0, z: 36, formation: 'shieldwall', order: 'advance', glyph: '马' },
      { nameZh: '西凉长枪左营', nameEn: 'Xiliang Spears L', type: 'spear', count: 20, x: -30, z: 34, formation: 'line', order: 'advance', glyph: '马' },
      { nameZh: '西凉长枪右营', nameEn: 'Xiliang Spears R', type: 'spear', count: 20, x: 30, z: 34, formation: 'line', order: 'advance', glyph: '马' },
      { nameZh: '锦狮突骑左翼', nameEn: 'Silver Lion Cav L', type: 'vanguard', count: 22, x: -62, z: 26, formation: 'wedge', order: 'advance', glyph: '马' },
      { nameZh: '雪原轻骑右翼', nameEn: 'Snow Raiders R', type: 'vanguard', count: 22, x: 62, z: 26, formation: 'wedge', order: 'advance', glyph: '赵' },
      { nameZh: '羌胡强弓左营', nameEn: 'Qiang Archers L', type: 'archer', count: 14, x: -20, z: 62, formation: 'loose', order: 'advance', glyph: '马' },
      { nameZh: '羌胡强弓右营', nameEn: 'Qiang Archers R', type: 'archer', count: 14, x: 20, z: 62, formation: 'loose', order: 'advance', glyph: '马' },
    ],
    foeSquads: [
      { nameZh: '冰城重盾前阵', nameEn: 'Frost Wall Shields', type: 'shield', count: 24, x: 0, z: -20, formation: 'shieldwall', order: 'advance', glyph: '曹' },
      { nameZh: '虎卫长戟左阵', nameEn: 'Wei Halberds L', type: 'spear', count: 20, x: -32, z: -26, formation: 'line', order: 'advance', glyph: '曹' },
      { nameZh: '虎卫长戟右阵', nameEn: 'Wei Halberds R', type: 'spear', count: 20, x: 32, z: -26, formation: 'line', order: 'advance', glyph: '曹' },
      { nameZh: '虎豹铁骑西翼', nameEn: 'Tiger-Leopard W', type: 'vanguard', count: 18, x: -60, z: -32, formation: 'wedge', order: 'advance', glyph: '辽' },
      { nameZh: '虎豹铁骑东翼', nameEn: 'Tiger-Leopard E', type: 'vanguard', count: 18, x: 60, z: -32, formation: 'wedge', order: 'advance', glyph: '曹' },
      { nameZh: '冰门拒马营', nameEn: 'Gate Garrison', type: 'shield', count: 14, x: 0, z: -64, formation: 'shieldwall', order: 'hold', glyph: '曹' },
      { nameZh: '冰城连弩营', nameEn: 'Rampart Crossbows', type: 'archer', count: 16, x: 0, z: -76, formation: 'loose', order: 'hold', glyph: '曹' },
      { nameZh: '虎痴亲卫重营', nameEn: "Xu Chu's Tiger Guard", type: 'vanguard', count: 18, x: 0, z: -120, formation: 'shieldwall', order: 'hold', glyph: '许' },
    ],
  },
  xiaoyaojin: {
    id: 'xiaoyaojin',
    yearZh: '建安二十年 · 公元215年',
    nameZh: '逍遥津奇袭',
    nameEn: 'RAID OF XIAOYAOJIN',
    subtitleZh: '曹魏死士 vs 东吴十万水师 · 张辽威震江东',
    subtitleEn: 'Zhang Liao’s Dawn Raid vs Eastern Wu',
    briefZh: '淝水晨雾未散，张辽率八百死士踏破小师桥直冲东吴北岸水寨！破开江坞木栅，迎战锦帆甘宁与北海太史慈！',
    allyFactionZh: '合肥魏军',
    allyGlyph: '辽',
    allyColor: '#254872',
    foeFactionZh: '东吴江东军',
    foeGlyph: '吴',
    foeColor: '#8d2429',
    allyHero: 'zhangliao',
    allyDeputy: 'xuchu',
    allyThird: 'xiahoudun',
    foeBoss: 'taishici',
    foeDeputy: 'ganning',
    foeVanguard: 'wenchou',
    mood: 'river_dawn',
    allySquads: [
      { nameZh: '合肥铁盾前锋', nameEn: 'Hefei Shields', type: 'shield', count: 22, x: 0, z: 34, formation: 'shieldwall', order: 'advance', glyph: '曹' },
      { nameZh: '八百死士左戟', nameEn: 'Daredevils L', type: 'spear', count: 18, x: -26, z: 36, formation: 'line', order: 'advance', glyph: '辽' },
      { nameZh: '八百死士右戟', nameEn: 'Daredevils R', type: 'spear', count: 18, x: 26, z: 36, formation: 'line', order: 'advance', glyph: '辽' },
      { nameZh: '逍遥突骑左营', nameEn: 'Storm Raiders L', type: 'vanguard', count: 22, x: -50, z: 28, formation: 'wedge', order: 'charge', glyph: '辽' },
      { nameZh: '虎痴破阵右营', nameEn: 'Tiger Breakers R', type: 'vanguard', count: 20, x: 50, z: 28, formation: 'wedge', order: 'advance', glyph: '许' },
      { nameZh: '青州劲弩左营', nameEn: 'Qingzhou Bolts L', type: 'archer', count: 14, x: -18, z: 62, formation: 'loose', order: 'advance', glyph: '曹' },
      { nameZh: '青州劲弩右营', nameEn: 'Qingzhou Bolts R', type: 'archer', count: 14, x: 18, z: 62, formation: 'loose', order: 'advance', glyph: '曹' },
    ],
    foeSquads: [
      { nameZh: '江东解烦盾营', nameEn: 'Wu Heavy Shields', type: 'shield', count: 26, x: 0, z: -18, formation: 'shieldwall', order: 'advance', glyph: '吴' },
      { nameZh: '丹阳长枪左营', nameEn: 'Danyang Spears L', type: 'spear', count: 22, x: -30, z: -26, formation: 'line', order: 'advance', glyph: '吴' },
      { nameZh: '丹阳长枪右营', nameEn: 'Danyang Spears R', type: 'spear', count: 22, x: 30, z: -26, formation: 'line', order: 'advance', glyph: '吴' },
      { nameZh: '锦帆锐士西翼', nameEn: 'Brocade Raiders W', type: 'vanguard', count: 18, x: -56, z: -34, formation: 'wedge', order: 'advance', glyph: '甘' },
      { nameZh: '车下虎士东翼', nameEn: 'Wu Tiger Guard E', type: 'vanguard', count: 18, x: 56, z: -34, formation: 'wedge', order: 'advance', glyph: '吴' },
      { nameZh: '小师桥守备营', nameEn: 'Ford Defenders', type: 'shield', count: 16, x: 0, z: -64, formation: 'shieldwall', order: 'hold', glyph: '吴' },
      { nameZh: '江东神射营', nameEn: 'Wu Bowmen', type: 'archer', count: 18, x: 0, z: -76, formation: 'loose', order: 'hold', glyph: '吴' },
      { nameZh: '水师中军亲卫', nameEn: 'Admiral Guard', type: 'shield', count: 18, x: 0, z: -118, formation: 'shieldwall', order: 'hold', glyph: '吴' },
    ],
  },
  fancheng: {
    id: 'fancheng',
    yearZh: '建安二十四年 · 公元219年',
    nameZh: '樊城暴雨围城',
    nameEn: 'SIEGE OF FANCHENG',
    subtitleZh: '蜀汉荆州军 vs 曹魏巨城援军 · 威震华夏',
    subtitleEn: 'Guan Yu’s Monsoon Flood Siege vs Wei Relief Army',
    briefZh: '汉水暴涨、骤雨倾盆！关羽水淹七军之后直逼樊城水门，曹魏名将顶雨死守重石瓮城，血战泥泞洪原！',
    allyFactionZh: '蜀汉荆州军',
    allyGlyph: '关',
    allyColor: '#1f5e47',
    foeFactionZh: '曹魏樊城守军',
    foeGlyph: '曹',
    foeColor: '#24344d',
    allyHero: 'guanyu',
    allyDeputy: 'zhangfei',
    allyThird: 'zhaoyun',
    foeBoss: 'xiahoudun',
    foeDeputy: 'zhangliao',
    foeVanguard: 'xuchu',
    mood: 'storm_siege',
    allySquads: [
      { nameZh: '荆州重盾先锋', nameEn: 'Jingzhou Shields', type: 'shield', count: 24, x: 0, z: 36, formation: 'shieldwall', order: 'advance', glyph: '汉' },
      { nameZh: '汉水长戟左营', nameEn: 'Han River Halberds L', type: 'spear', count: 20, x: -30, z: 38, formation: 'line', order: 'advance', glyph: '关' },
      { nameZh: '汉水长戟右营', nameEn: 'Han River Halberds R', type: 'spear', count: 20, x: 30, z: 38, formation: 'line', order: 'advance', glyph: '关' },
      { nameZh: '青龙校刀左营', nameEn: 'Azure Glaives L', type: 'vanguard', count: 18, x: -56, z: 34, formation: 'wedge', order: 'advance', glyph: '关' },
      { nameZh: '白毦亲卫右营', nameEn: 'White Feather Guard', type: 'vanguard', count: 18, x: 56, z: 34, formation: 'wedge', order: 'advance', glyph: '赵' },
      { nameZh: '暴雨连弩左营', nameEn: 'Storm Crossbows L', type: 'archer', count: 14, x: -20, z: 64, formation: 'loose', order: 'advance', glyph: '汉' },
      { nameZh: '暴雨连弩右营', nameEn: 'Storm Crossbows R', type: 'archer', count: 14, x: 20, z: 64, formation: 'loose', order: 'advance', glyph: '汉' },
    ],
    foeSquads: [
      { nameZh: '樊城铁壁盾营', nameEn: 'Fancheng Iron Shields', type: 'shield', count: 26, x: 0, z: -18, formation: 'shieldwall', order: 'advance', glyph: '曹' },
      { nameZh: '七军重戟左营', nameEn: 'Relief Halberds L', type: 'spear', count: 22, x: -32, z: -26, formation: 'line', order: 'advance', glyph: '曹' },
      { nameZh: '七军重戟右营', nameEn: 'Relief Halberds R', type: 'spear', count: 22, x: 32, z: -26, formation: 'line', order: 'advance', glyph: '曹' },
      { nameZh: '虎痴重斧左翼', nameEn: 'Axe Breakers W', type: 'vanguard', count: 16, x: -58, z: -34, formation: 'wedge', order: 'advance', glyph: '许' },
      { nameZh: '徐晃精骑右翼', nameEn: 'Wei Relief Cav E', type: 'vanguard', count: 18, x: 58, z: -34, formation: 'wedge', order: 'advance', glyph: '辽' },
      { nameZh: '水门死守营', nameEn: 'Sluice Gate Guard', type: 'shield', count: 16, x: 0, z: -64, formation: 'shieldwall', order: 'hold', glyph: '曹' },
      { nameZh: '城垛强弩营', nameEn: 'Parapet Arbalests', type: 'archer', count: 16, x: 0, z: -78, formation: 'loose', order: 'hold', glyph: '曹' },
      { nameZh: '内城重甲亲卫', nameEn: 'Citadel Garrison', type: 'shield', count: 20, x: 0, z: -120, formation: 'shieldwall', order: 'hold', glyph: '曹' },
    ],
  },
};

export const BATTLE_ORDER: BattleId[] = ['hulao', 'changban', 'guandu', 'tongguan', 'xiaoyaojin', 'fancheng'];

export interface TacticPreset {
  id: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  apply: (squadCount: number) => Array<{ x: number; z: number; formation: FormationId; order: OrderId }>;
}

export const TACTIC_PRESETS: TacticPreset[] = [
  {
    id: 'iron_center',
    nameZh: '中军铁壁',
    nameEn: 'Iron Center',
    descZh: '盾墙居前，长戟护翼，双弩营后方齐射',
    apply: () => [
      { x: 0, z: 32, formation: 'shieldwall', order: 'hold' },
      { x: -28, z: 36, formation: 'line', order: 'hold' },
      { x: 28, z: 36, formation: 'line', order: 'hold' },
      { x: -52, z: 42, formation: 'wedge', order: 'hold' },
      { x: 52, z: 42, formation: 'wedge', order: 'follow' },
      { x: -18, z: 66, formation: 'loose', order: 'hold' },
      { x: 18, z: 66, formation: 'loose', order: 'hold' },
    ],
  },
  {
    id: 'envelop',
    nameZh: '两翼包抄',
    nameEn: 'Double Envelopment',
    descZh: '中军吸敌，双翼长戟与锐士阔野大迂回合围',
    apply: () => [
      { x: 0, z: 36, formation: 'shieldwall', order: 'hold' },
      { x: -46, z: 14, formation: 'crane', order: 'advance' },
      { x: 46, z: 14, formation: 'crane', order: 'advance' },
      { x: -72, z: 6, formation: 'wedge', order: 'charge' },
      { x: 72, z: 6, formation: 'wedge', order: 'charge' },
      { x: -18, z: 66, formation: 'loose', order: 'hold' },
      { x: 18, z: 66, formation: 'loose', order: 'hold' },
    ],
  },
  {
    id: 'wedge_thrust',
    nameZh: '锋矢凿穿',
    nameEn: 'Wedge Spearhead',
    descZh: '千军结锥形阵全线猛攻中路，直捣雄关',
    apply: () => [
      { x: 0, z: 16, formation: 'wedge', order: 'charge' },
      { x: -22, z: 26, formation: 'wedge', order: 'charge' },
      { x: 22, z: 26, formation: 'wedge', order: 'charge' },
      { x: -40, z: 36, formation: 'wedge', order: 'charge' },
      { x: 40, z: 36, formation: 'wedge', order: 'charge' },
      { x: -16, z: 54, formation: 'line', order: 'advance' },
      { x: 16, z: 54, formation: 'line', order: 'advance' },
    ],
  },
  {
    id: 'ridge_ambush',
    nameZh: '高地伏射',
    nameEn: 'Highland Ambush',
    descZh: '退守南坡高地诱敌仰攻，万箭居高齐发',
    apply: () => [
      { x: 0, z: 54, formation: 'shieldwall', order: 'hold' },
      { x: -34, z: 52, formation: 'shieldwall', order: 'hold' },
      { x: 34, z: 52, formation: 'crane', order: 'hold' },
      { x: -62, z: 46, formation: 'wedge', order: 'hold' },
      { x: 62, z: 46, formation: 'wedge', order: 'hold' },
      { x: -20, z: 78, formation: 'loose', order: 'hold' },
      { x: 20, z: 78, formation: 'loose', order: 'hold' },
    ],
  },
];
