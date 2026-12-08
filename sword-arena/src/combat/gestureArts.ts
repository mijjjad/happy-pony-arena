/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  V10.0 · 划锋搓招 · 绝学轨迹系统 (Arcade 9-Dot Blade-Gesture Secret Arts)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *  Works identically on PC mouse (pointer-lock OR iframe hover) AND mobile touch!
 *  Virtual 3×3 directional constellation (like Android 9-dot pattern lock):
 *
 *      1 (左上)   2 (上)    3 (右上)
 *      4 (左)     5 (中)    6 (右)
 *      7 (左下)   8 (下)    9 (右下)
 *
 *  - Deliberate multi-axis stroke validation rejects mindless left-right mouse wiggle!
 *  - Every famous hero (all 7 voiced + 4 high-fame unvoiced = 11 iconic generals)
 *    gets 2 signature hidden martial arts (22 bespoke arts total):
 *      • Slot 0 (4-node, 28–32 斗气, `steer_weapon`): Player steers camera AND guides
 *        weapon aim while the blade auto-executes rapid multi-thrust / combo flurries!
 *      • Slot 1 (5-node arcade mastery, 52–58 斗气, `camera_only`): Vergil Judgement-Cut
 *        inspired dimensional rift arts! Manual blade input locks while player freely
 *        rotates camera; slashes freeze in mid-air slicing enemies, then shatter &
 *        detonate simultaneously in a hero-exclusive ink-element burst!
 */

import type { HeroId } from '../data/threeKingdoms.ts';

export type GestureControlMode = 'steer_weapon' | 'camera_only';
export type GestureArchetype = 'rapid_thrust' | 'flurry_cleave' | 'dimensional_rift';
export type RiftLayout =
  | 'vergil_sphere'
  | 'crescent_halo'
  | 'x_cataclysm'
  | 'thunder_cage'
  | 'frost_threads'
  | 'indigo_cleave'
  | 'magma_fault'
  | 'star_web'
  | 'bagua_octagram'
  | 'flame_lattice'
  | 'crimson_ring';

export interface GestureArtDef {
  id: string;
  heroId: HeroId;
  slot: 0 | 1;
  nameZh: string;
  subtitleZh: string;
  patternLabelZh: string;
  descZh: string;
  /** Ordered sequence of 9-dot nodes (`1..9`, row-major top-left to bottom-right). */
  nodes: readonly number[];
  /** Maximum stray intermediate nodes allowed between consecutive target waypoints. */
  maxSlack: number;
  /** Maximum total seconds to complete the pattern from first node to last node. */
  maxWindowSec: number;
  braveryCost: number;
  cooldownSec: number;
  colorHex: number;
  controlMode: GestureControlMode;
  archetype: GestureArchetype;
  riftLayout?: RiftLayout;
  /** Total execution duration (seconds). */
  durationSec: number;
  /** Number of rapid strike / rift-slash beats before finale. */
  beatCount: number;
  /** Hang hold time (seconds) between last suspended rift slash and simultaneous detonation. */
  detonateDelaySec: number;
  /** Damage per individual strike beat vs soldiers / enemy heroes. */
  beatSoldierDmg: number;
  beatHeroDmg: number;
  beatFortDmg: number;
  /** Simultaneous detonation / finisher damage burst. */
  finaleSoldierDmg: number;
  finaleHeroDmg: number;
  finaleFortDmg: number;
  reachM: number;
  radiusM: number;
  /** Blood spray multiplier (extra vivid splatter on rapid spear thrusts!). */
  bloodMult: number;
  /** Slight forward momentum surge per beat (m/s impulse). */
  lungeSpeed: number;
  /** Optional audio pitch scale for distinct hero feel. */
  pitchScale: number;
}

/** Node centers in normalized 2D martial plane (`x`: -1 left .. +1 right, `y`: +1 up .. -1 down). */
export const NODE_COORDS: Record<number, readonly [number, number]> = {
  1: [-0.68, 0.68],
  2: [0.0, 0.68],
  3: [0.68, 0.68],
  4: [-0.68, 0.0],
  5: [0.0, 0.0],
  6: [0.68, 0.0],
  7: [-0.68, -0.68],
  8: [0.0, -0.68],
  9: [0.68, -0.68],
};

/** 11 iconic Three Kingdoms heroes × 2 bespoke blade-gesture arts = 22 total arts. */
export const HERO_GESTURE_ARTS: Partial<Record<HeroId, readonly [GestureArtDef, GestureArtDef]>> = {
  // ═══ 1. 赵云 (VOICED) — User's flagship twin arts! ═══
  zhaoyun: [
    {
      id: 'zy_seven_serpent',
      heroId: 'zhaoyun',
      slot: 0,
      nameZh: '七探盘蛇 · 疾刺',
      subtitleZh: '枪绽寒蓝 · 疾风骤刺',
      patternLabelZh: '横折上挑（4→5→2→6）',
      descZh: '银枪骤泛湛蓝寒芒，自动向前极速连环突刺（36连戳），单刺轻捷、冲击暴烈、大飙血花！期间可转视角并微调枪口方向。',
      nodes: [4, 5, 2, 6],
      maxSlack: 2,
      maxWindowSec: 2.3,
      braveryCost: 28,
      cooldownSec: 9.5,
      colorHex: 0x1eb8ff,
      controlMode: 'steer_weapon',
      archetype: 'rapid_thrust',
      durationSec: 2.05,
      beatCount: 34,
      detonateDelaySec: 0.14,
      beatSoldierDmg: 15,
      beatHeroDmg: 4.8,
      beatFortDmg: 2.2,
      finaleSoldierDmg: 68,
      finaleHeroDmg: 30,
      finaleFortDmg: 26,
      reachM: 4.9,
      radiusM: 2.0,
      bloodMult: 2.25,
      lungeSpeed: 1.5,
      pitchScale: 1.18,
    },
    {
      id: 'zy_dragon_rift',
      heroId: 'zhaoyun',
      slot: 1,
      nameZh: '龙渊断空 · 次元斩',
      subtitleZh: '悬空蓝痕 · 瞬息齐爆',
      patternLabelZh: 'Z字破空（1→3→5→7→9）',
      descZh: '自动疾舞银枪在空中定格9道湛蓝水墨斩痕，每道滞空割裂伤敌；收枪瞬停后全部蓝色次元斩同时引爆！期间锁定兵器，可自由操控视角。',
      nodes: [1, 3, 5, 7, 9],
      maxSlack: 2,
      maxWindowSec: 2.9,
      braveryCost: 52,
      cooldownSec: 17.0,
      colorHex: 0x1aaeff,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'vergil_sphere',
      durationSec: 1.55,
      beatCount: 9,
      detonateDelaySec: 0.52,
      beatSoldierDmg: 24,
      beatHeroDmg: 11.5,
      beatFortDmg: 6.2,
      finaleSoldierDmg: 120,
      finaleHeroDmg: 58,
      finaleFortDmg: 54,
      reachM: 6.4,
      radiusM: 5.8,
      bloodMult: 1.7,
      lungeSpeed: 0.4,
      pitchScale: 1.24,
    },
  ],

  // ═══ 2. 关羽 (VOICED) ═══
  guanyu: [
    {
      id: 'gy_drag_blade',
      heroId: 'guanyu',
      slot: 0,
      nameZh: '青龙拖刀 · 偃月连斩',
      subtitleZh: '碧玉重弧 · 破甲四连',
      patternLabelZh: '右拖反撩（3→6→5→4）',
      descZh: '偃月刀蓄起翡翠龙芒，沉猛拖刀连续横斩与上撩破甲！期间可转视角引导刀锋扫向。',
      nodes: [3, 6, 5, 4],
      maxSlack: 2,
      maxWindowSec: 2.3,
      braveryCost: 30,
      cooldownSec: 10.5,
      colorHex: 0x1ed98c,
      controlMode: 'steer_weapon',
      archetype: 'flurry_cleave',
      durationSec: 1.75,
      beatCount: 8,
      detonateDelaySec: 0.18,
      beatSoldierDmg: 48,
      beatHeroDmg: 15.5,
      beatFortDmg: 9.0,
      finaleSoldierDmg: 96,
      finaleHeroDmg: 42,
      finaleFortDmg: 38,
      reachM: 5.2,
      radiusM: 3.6,
      bloodMult: 1.65,
      lungeSpeed: 2.1,
      pitchScale: 0.84,
    },
    {
      id: 'gy_spring_autumn',
      heroId: 'guanyu',
      slot: 1,
      nameZh: '武圣春秋 · 悬月千斩',
      subtitleZh: '青龙新月 · 断魂齐爆',
      patternLabelZh: '周天青龙环（2→4→8→6→2）',
      descZh: '凌空连劈7道硕大碧玉新月刀痕凝滞虚空，刀鸣龙吟刹那全数震碎齐爆！仅可转视角。',
      nodes: [2, 4, 8, 6, 2],
      maxSlack: 2,
      maxWindowSec: 3.0,
      braveryCost: 55,
      cooldownSec: 18.0,
      colorHex: 0x1ae088,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'crescent_halo',
      durationSec: 1.65,
      beatCount: 7,
      detonateDelaySec: 0.56,
      beatSoldierDmg: 32,
      beatHeroDmg: 15.0,
      beatFortDmg: 8.4,
      finaleSoldierDmg: 135,
      finaleHeroDmg: 64,
      finaleFortDmg: 60,
      reachM: 6.8,
      radiusM: 6.2,
      bloodMult: 1.85,
      lungeSpeed: 0.3,
      pitchScale: 0.82,
    },
  ],

  // ═══ 3. 吕布 (VOICED) ═══
  lubu: [
    {
      id: 'lb_demon_halberd',
      heroId: 'lubu',
      slot: 0,
      nameZh: '鬼神狂戟 · 血狱穿刺',
      subtitleZh: '绯焰乱舞 · 裂甲狂飙',
      patternLabelZh: '戟叉三绝（1→5→3→8）',
      descZh: '方天画戟燃起霸王绯焰，狂暴交叉戳刺与横扫20连击，溅血碎甲！可转视角微调戟向。',
      nodes: [1, 5, 3, 8],
      maxSlack: 2,
      maxWindowSec: 2.3,
      braveryCost: 32,
      cooldownSec: 10.5,
      colorHex: 0xff2b1e,
      controlMode: 'steer_weapon',
      archetype: 'rapid_thrust',
      durationSec: 1.95,
      beatCount: 22,
      detonateDelaySec: 0.16,
      beatSoldierDmg: 28,
      beatHeroDmg: 8.2,
      beatFortDmg: 4.4,
      finaleSoldierDmg: 108,
      finaleHeroDmg: 46,
      finaleFortDmg: 42,
      reachM: 5.5,
      radiusM: 2.9,
      bloodMult: 2.15,
      lungeSpeed: 2.2,
      pitchScale: 0.78,
    },
    {
      id: 'lb_sky_shatter',
      heroId: 'lubu',
      slot: 1,
      nameZh: '无双裂界 · 焚天血斩',
      subtitleZh: '十道赤裂 · 灭世齐爆',
      patternLabelZh: '十字灭世（1→9→5→3→7）',
      descZh: '画戟撕裂苍穹定格10道交错绯红空间裂痕，停顿一瞬震天齐爆焚毁八方！仅可转视角。',
      nodes: [1, 9, 5, 3, 7],
      maxSlack: 2,
      maxWindowSec: 3.0,
      braveryCost: 58,
      cooldownSec: 19.0,
      colorHex: 0xff2416,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'x_cataclysm',
      durationSec: 1.60,
      beatCount: 10,
      detonateDelaySec: 0.56,
      beatSoldierDmg: 29,
      beatHeroDmg: 13.0,
      beatFortDmg: 7.5,
      finaleSoldierDmg: 155,
      finaleHeroDmg: 70,
      finaleFortDmg: 68,
      reachM: 7.2,
      radiusM: 6.6,
      bloodMult: 2.1,
      lungeSpeed: 0.35,
      pitchScale: 0.74,
    },
  ],

  // ═══ 4. 张飞 (VOICED) ═══
  zhangfei: [
    {
      id: 'zf_viper_drill',
      heroId: 'zhangfei',
      slot: 0,
      nameZh: '丈八蛇吐 · 狂雷钻刺',
      subtitleZh: '金煞雷芒 · 暴烈连戳',
      patternLabelZh: '灵蛇昂首（7→5→2→9）',
      descZh: '丈八蛇矛裹挟雷墨金煞极速螺旋18连钻刺，大开大合震飞群卒！可转视角引导矛锋。',
      nodes: [7, 5, 2, 9],
      maxSlack: 2,
      maxWindowSec: 2.3,
      braveryCost: 30,
      cooldownSec: 10.0,
      colorHex: 0xffa620,
      controlMode: 'steer_weapon',
      archetype: 'rapid_thrust',
      durationSec: 1.85,
      beatCount: 20,
      detonateDelaySec: 0.16,
      beatSoldierDmg: 26,
      beatHeroDmg: 8.0,
      beatFortDmg: 4.5,
      finaleSoldierDmg: 98,
      finaleHeroDmg: 42,
      finaleFortDmg: 40,
      reachM: 5.1,
      radiusM: 2.6,
      bloodMult: 2.0,
      lungeSpeed: 1.8,
      pitchScale: 0.80,
    },
    {
      id: 'zf_changban_thunder',
      heroId: 'zhangfei',
      slot: 1,
      nameZh: '当阳断桥 · 雷狱裂空',
      subtitleZh: '八道金雷 · 怒喝震爆',
      patternLabelZh: '巨鼎撼地（1→4→8→6→3）',
      descZh: '蛇矛怒挥定格8道金黑狂雷裂痕笼罩敌阵，末段狮吼震碎齐爆！仅可转视角。',
      nodes: [1, 4, 8, 6, 3],
      maxSlack: 2,
      maxWindowSec: 2.9,
      braveryCost: 54,
      cooldownSec: 17.5,
      colorHex: 0xffb01c,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'thunder_cage',
      durationSec: 1.55,
      beatCount: 8,
      detonateDelaySec: 0.50,
      beatSoldierDmg: 28,
      beatHeroDmg: 13.5,
      beatFortDmg: 8.0,
      finaleSoldierDmg: 138,
      finaleHeroDmg: 62,
      finaleFortDmg: 62,
      reachM: 6.5,
      radiusM: 6.0,
      bloodMult: 1.8,
      lungeSpeed: 0.25,
      pitchScale: 0.76,
    },
  ],

  // ═══ 5. 张辽 (VOICED) ═══
  zhangliao: [
    {
      id: 'zl_xiaoyao_rush',
      heroId: 'zhangliao',
      slot: 0,
      nameZh: '逍遥突袭 · 疾风连刃',
      subtitleZh: '霜蓝残影 · 十二连斩',
      patternLabelZh: '疾影折冲（7→4→2→6）',
      descZh: '化出霜蓝残影踏步连砍12道疾风快弧，专破盾阵侧翼！期间可转视角微调方向。',
      nodes: [7, 4, 2, 6],
      maxSlack: 2,
      maxWindowSec: 2.2,
      braveryCost: 28,
      cooldownSec: 9.5,
      colorHex: 0x38d8ff,
      controlMode: 'steer_weapon',
      archetype: 'flurry_cleave',
      durationSec: 1.65,
      beatCount: 12,
      detonateDelaySec: 0.14,
      beatSoldierDmg: 34,
      beatHeroDmg: 11.2,
      beatFortDmg: 6.0,
      finaleSoldierDmg: 88,
      finaleHeroDmg: 36,
      finaleFortDmg: 32,
      reachM: 5.0,
      radiusM: 3.4,
      bloodMult: 1.75,
      lungeSpeed: 3.2,
      pitchScale: 1.12,
    },
    {
      id: 'zl_silent_chill',
      heroId: 'zhangliao',
      slot: 1,
      nameZh: '止啼瞬狱 · 霜影绝斩',
      subtitleZh: '寒刃凝丝 · 合刀齐碎',
      patternLabelZh: '反S瞬影（3→2→5→8→7）',
      descZh: '高速闪烁于虚空刻下8道极细霜蓝斩线，收刃一刹寒冰裂痕同步爆碎！仅可转视角。',
      nodes: [3, 2, 5, 8, 7],
      maxSlack: 2,
      maxWindowSec: 2.8,
      braveryCost: 52,
      cooldownSec: 16.5,
      colorHex: 0x42e0ff,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'frost_threads',
      durationSec: 1.45,
      beatCount: 8,
      detonateDelaySec: 0.48,
      beatSoldierDmg: 26,
      beatHeroDmg: 12.5,
      beatFortDmg: 6.8,
      finaleSoldierDmg: 126,
      finaleHeroDmg: 58,
      finaleFortDmg: 52,
      reachM: 6.6,
      radiusM: 5.8,
      bloodMult: 1.75,
      lungeSpeed: 0.6,
      pitchScale: 1.22,
    },
  ],

  // ═══ 6. 夏侯惇 (VOICED) ═══
  xiahoudun: [
    {
      id: 'xhd_fierce_rend',
      heroId: 'xiahoudun',
      slot: 0,
      nameZh: '刚烈血刃 · 煞刀狂削',
      subtitleZh: '沧溟玄靛 · 十连猛劈',
      patternLabelZh: '沉肩斜劈（1→4→5→9）',
      descZh: '佩刀燃起沧溟靛煞，以伤换命般狂劈10连重削，溅血破盾！可转视角引导刀势。',
      nodes: [1, 4, 5, 9],
      maxSlack: 2,
      maxWindowSec: 2.3,
      braveryCost: 28,
      cooldownSec: 10.0,
      colorHex: 0x6b88ff,
      controlMode: 'steer_weapon',
      archetype: 'flurry_cleave',
      durationSec: 1.75,
      beatCount: 10,
      detonateDelaySec: 0.16,
      beatSoldierDmg: 40,
      beatHeroDmg: 13.0,
      beatFortDmg: 7.6,
      finaleSoldierDmg: 92,
      finaleHeroDmg: 40,
      finaleFortDmg: 36,
      reachM: 4.8,
      radiusM: 3.3,
      bloodMult: 1.85,
      lungeSpeed: 2.0,
      pitchScale: 0.92,
    },
    {
      id: 'xhd_abyss_verdict',
      heroId: 'xiahoudun',
      slot: 1,
      nameZh: '独目修罗 · 玄冥断狱',
      subtitleZh: '靛紫刀罡 · 滞空绞爆',
      patternLabelZh: '玄钩重斩（2→1→5→9→8）',
      descZh: '斩出7道宽幅靛紫玄冥刀罡悬空绞杀，沉刀一震全部炸裂！仅可转视角。',
      nodes: [2, 1, 5, 9, 8],
      maxSlack: 2,
      maxWindowSec: 2.9,
      braveryCost: 54,
      cooldownSec: 17.5,
      colorHex: 0x647cff,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'indigo_cleave',
      durationSec: 1.60,
      beatCount: 7,
      detonateDelaySec: 0.52,
      beatSoldierDmg: 31,
      beatHeroDmg: 14.2,
      beatFortDmg: 8.2,
      finaleSoldierDmg: 132,
      finaleHeroDmg: 60,
      finaleFortDmg: 58,
      reachM: 6.4,
      radiusM: 5.8,
      bloodMult: 1.9,
      lungeSpeed: 0.3,
      pitchScale: 0.88,
    },
  ],

  // ═══ 7. 许褚 (VOICED) ═══
  xuchu: [
    {
      id: 'xc_bare_axe',
      heroId: 'xuchu',
      slot: 0,
      nameZh: '裸衣狂斧 · 崩山连捶',
      subtitleZh: '虎痴熔岩 · 碎骨八连',
      patternLabelZh: '竖劈横扫（2→5→8→6）',
      descZh: '巨斧迸射炽烈熔岩，沉重刚猛8连崩山劈砍，狂砸架势外功！可转视角引导砸向。',
      nodes: [2, 5, 8, 6],
      maxSlack: 2,
      maxWindowSec: 2.4,
      braveryCost: 30,
      cooldownSec: 10.5,
      colorHex: 0xff7618,
      controlMode: 'steer_weapon',
      archetype: 'flurry_cleave',
      durationSec: 1.85,
      beatCount: 8,
      detonateDelaySec: 0.20,
      beatSoldierDmg: 52,
      beatHeroDmg: 16.0,
      beatFortDmg: 11.2,
      finaleSoldierDmg: 112,
      finaleHeroDmg: 46,
      finaleFortDmg: 48,
      reachM: 4.9,
      radiusM: 3.8,
      bloodMult: 1.7,
      lungeSpeed: 1.6,
      pitchScale: 0.72,
    },
    {
      id: 'xc_volcanic_rift',
      heroId: 'xuchu',
      slot: 1,
      nameZh: '虎痴焚岳 · 熔岩裂阵',
      subtitleZh: '赤金炎裂 · 撼地齐爆',
      patternLabelZh: '断岳铁钩（1→2→5→8→9）',
      descZh: '斧势劈开7道赤金熔岩断层滞空灼烧，重踏撼地令全部炎裂炸开！仅可转视角。',
      nodes: [1, 2, 5, 8, 9],
      maxSlack: 2,
      maxWindowSec: 3.0,
      braveryCost: 56,
      cooldownSec: 18.5,
      colorHex: 0xff6814,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'magma_fault',
      durationSec: 1.65,
      beatCount: 7,
      detonateDelaySec: 0.56,
      beatSoldierDmg: 34,
      beatHeroDmg: 15.0,
      beatFortDmg: 9.8,
      finaleSoldierDmg: 146,
      finaleHeroDmg: 64,
      finaleFortDmg: 68,
      reachM: 6.4,
      radiusM: 6.3,
      bloodMult: 1.8,
      lungeSpeed: 0.25,
      pitchScale: 0.68,
    },
  ],

  // ═══ 8. 马超 (HIGH-FAME UNVOICED — 五虎上将) ═══
  machao: [
    {
      id: 'mc_west_gale',
      heroId: 'machao',
      slot: 0,
      nameZh: '西凉锦枪 · 追风连戳',
      subtitleZh: '银霜寒星 · 廿六疾刺',
      patternLabelZh: '拐马回枪（4→2→5→8）',
      descZh: '西凉长枪绽放冷冽银霜，高速突进26连追风戳刺，穿甲飙血！可转视角微调枪口。',
      nodes: [4, 2, 5, 8],
      maxSlack: 2,
      maxWindowSec: 2.3,
      braveryCost: 28,
      cooldownSec: 9.5,
      colorHex: 0x9ce2ff,
      controlMode: 'steer_weapon',
      archetype: 'rapid_thrust',
      durationSec: 1.95,
      beatCount: 26,
      detonateDelaySec: 0.14,
      beatSoldierDmg: 19,
      beatHeroDmg: 6.0,
      beatFortDmg: 2.8,
      finaleSoldierDmg: 80,
      finaleHeroDmg: 34,
      finaleFortDmg: 30,
      reachM: 5.1,
      radiusM: 2.2,
      bloodMult: 2.05,
      lungeSpeed: 2.4,
      pitchScale: 1.15,
    },
    {
      id: 'mc_heaven_star',
      heroId: 'machao',
      slot: 1,
      nameZh: '神威天降 · 寒星断界',
      subtitleZh: '九道星痕 · 霜爆破军',
      patternLabelZh: '天星交叉（7→3→5→1→9）',
      descZh: '锦枪凌空织出9道银白寒星裂隙悬空切割，收势瞬间寒芒齐爆！仅可转视角。',
      nodes: [7, 3, 5, 1, 9],
      maxSlack: 2,
      maxWindowSec: 2.9,
      braveryCost: 54,
      cooldownSec: 17.0,
      colorHex: 0xa8e8ff,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'star_web',
      durationSec: 1.55,
      beatCount: 9,
      detonateDelaySec: 0.50,
      beatSoldierDmg: 25,
      beatHeroDmg: 11.8,
      beatFortDmg: 6.6,
      finaleSoldierDmg: 128,
      finaleHeroDmg: 58,
      finaleFortDmg: 54,
      reachM: 6.6,
      radiusM: 6.0,
      bloodMult: 1.75,
      lungeSpeed: 0.45,
      pitchScale: 1.2,
    },
  ],

  // ═══ 9. 诸葛亮 (HIGH-FAME UNVOICED — 卧龙丞相) ═══
  zhuge: [
    {
      id: 'zg_seven_stars',
      heroId: 'zhuge',
      slot: 0,
      nameZh: '七星剑引 · 巽风连刺',
      subtitleZh: '青金剑气 · 疾风骤穿',
      patternLabelZh: '巽风斜引（2→6→5→7）',
      descZh: '汉剑引动青金巽风，远距疾射18道灵动剑气连刺破阵！可转视角引导剑锋。',
      nodes: [2, 6, 5, 7],
      maxSlack: 2,
      maxWindowSec: 2.3,
      braveryCost: 28,
      cooldownSec: 10.0,
      colorHex: 0x45f2d0,
      controlMode: 'steer_weapon',
      archetype: 'rapid_thrust',
      durationSec: 1.85,
      beatCount: 18,
      detonateDelaySec: 0.16,
      beatSoldierDmg: 24,
      beatHeroDmg: 7.4,
      beatFortDmg: 3.6,
      finaleSoldierDmg: 86,
      finaleHeroDmg: 38,
      finaleFortDmg: 34,
      reachM: 5.8,
      radiusM: 2.5,
      bloodMult: 1.35,
      lungeSpeed: 0.9,
      pitchScale: 1.32,
    },
    {
      id: 'zg_bagua_array',
      heroId: 'zhuge',
      slot: 1,
      nameZh: '八阵天雷 · 卦象诛空',
      subtitleZh: '八卦剑纹 · 雷霆齐震',
      patternLabelZh: '八卦旋阵（2→3→6→8→4）',
      descZh: '按八卦方位定格8道青金天罡剑纹锁敌割裂，一声雷鸣八门齐爆！仅可转视角。',
      nodes: [2, 3, 6, 8, 4],
      maxSlack: 2,
      maxWindowSec: 2.9,
      braveryCost: 54,
      cooldownSec: 17.5,
      colorHex: 0x3ef0d8,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'bagua_octagram',
      durationSec: 1.60,
      beatCount: 8,
      detonateDelaySec: 0.56,
      beatSoldierDmg: 28,
      beatHeroDmg: 13.0,
      beatFortDmg: 7.4,
      finaleSoldierDmg: 136,
      finaleHeroDmg: 60,
      finaleFortDmg: 58,
      reachM: 7.0,
      radiusM: 6.4,
      bloodMult: 1.4,
      lungeSpeed: 0.15,
      pitchScale: 1.35,
    },
  ],

  // ═══ 10. 太史慈 (HIGH-FAME UNVOICED — 东吴猛将) ═══
  taishici: [
    {
      id: 'tsc_flame_lance',
      heroId: 'taishici',
      slot: 0,
      nameZh: '笃烈连戟 · 烈火疾刺',
      subtitleZh: '赤橙炎锋 · 廿二疾戳',
      patternLabelZh: '回马穿云（6→5→2→4）',
      descZh: '长枪燃起北海烈焰，疾风骤雨22连刺穿甲溅血！可转视角微调枪口。',
      nodes: [6, 5, 2, 4],
      maxSlack: 2,
      maxWindowSec: 2.3,
      braveryCost: 28,
      cooldownSec: 9.8,
      colorHex: 0xff5a2e,
      controlMode: 'steer_weapon',
      archetype: 'rapid_thrust',
      durationSec: 1.85,
      beatCount: 22,
      detonateDelaySec: 0.14,
      beatSoldierDmg: 21,
      beatHeroDmg: 6.8,
      beatFortDmg: 3.3,
      finaleSoldierDmg: 84,
      finaleHeroDmg: 36,
      finaleFortDmg: 32,
      reachM: 5.0,
      radiusM: 2.3,
      bloodMult: 1.95,
      lungeSpeed: 2.0,
      pitchScale: 1.06,
    },
    {
      id: 'tsc_shenting_net',
      heroId: 'taishici',
      slot: 1,
      nameZh: '神亭决战 · 焚空戟网',
      subtitleZh: '赤炎枪网 · 烈焰齐爆',
      patternLabelZh: '反Z焚天（3→1→5→9→7）',
      descZh: '纵横交错悬空刻下8道烈焰枪痕，短暂蓄势后赤炎齐爆席卷全场！仅可转视角。',
      nodes: [3, 1, 5, 9, 7],
      maxSlack: 2,
      maxWindowSec: 2.9,
      braveryCost: 52,
      cooldownSec: 17.0,
      colorHex: 0xff4e22,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'flame_lattice',
      durationSec: 1.55,
      beatCount: 8,
      detonateDelaySec: 0.52,
      beatSoldierDmg: 27,
      beatHeroDmg: 12.8,
      beatFortDmg: 7.0,
      finaleSoldierDmg: 128,
      finaleHeroDmg: 58,
      finaleFortDmg: 54,
      reachM: 6.5,
      radiusM: 5.8,
      bloodMult: 1.8,
      lungeSpeed: 0.35,
      pitchScale: 1.04,
    },
  ],

  // ═══ 11. 甘宁 (HIGH-FAME UNVOICED — 锦帆游侠) ═══
  ganning: [
    {
      id: 'gn_night_raid',
      heroId: 'ganning',
      slot: 0,
      nameZh: '百骑劫营 · 浪涛狂斩',
      subtitleZh: '锦帆绯刃 · 十六快斩',
      patternLabelZh: '踏浪掠斩（7→5→6→3）',
      descZh: '雁翎快刀闪出绯红浪涛，贴身16连狂风骤斩、血浪翻涌！可转视角引导方向。',
      nodes: [7, 5, 6, 3],
      maxSlack: 2,
      maxWindowSec: 2.2,
      braveryCost: 28,
      cooldownSec: 9.2,
      colorHex: 0xff3b68,
      controlMode: 'steer_weapon',
      archetype: 'flurry_cleave',
      durationSec: 1.65,
      beatCount: 15,
      detonateDelaySec: 0.14,
      beatSoldierDmg: 27,
      beatHeroDmg: 9.2,
      beatFortDmg: 4.8,
      finaleSoldierDmg: 86,
      finaleHeroDmg: 36,
      finaleFortDmg: 32,
      reachM: 4.7,
      radiusM: 3.3,
      bloodMult: 2.1,
      lungeSpeed: 2.9,
      pitchScale: 1.18,
    },
    {
      id: 'gn_bell_dimension',
      heroId: 'ganning',
      slot: 1,
      nameZh: '锦帆断江 · 血铃次元',
      subtitleZh: '九道赤月 · 收刀齐爆',
      patternLabelZh: '江涛翻浪（4→1→5→9→6）',
      descZh: '疾影绕斩在空中凝结9道绯红月牙刀痕，锦铃微响一刹同时爆碎！仅可转视角。',
      nodes: [4, 1, 5, 9, 6],
      maxSlack: 2,
      maxWindowSec: 2.9,
      braveryCost: 52,
      cooldownSec: 16.5,
      colorHex: 0xff2e5e,
      controlMode: 'camera_only',
      archetype: 'dimensional_rift',
      riftLayout: 'crimson_ring',
      durationSec: 1.50,
      beatCount: 9,
      detonateDelaySec: 0.50,
      beatSoldierDmg: 24,
      beatHeroDmg: 11.8,
      beatFortDmg: 6.4,
      finaleSoldierDmg: 126,
      finaleHeroDmg: 58,
      finaleFortDmg: 52,
      reachM: 6.4,
      radiusM: 5.9,
      bloodMult: 2.0,
      lungeSpeed: 0.5,
      pitchScale: 1.2,
    },
  ],
};

export function getHeroGestureArts(heroId: string): readonly [GestureArtDef, GestureArtDef] | null {
  return (HERO_GESTURE_ARTS as Record<string, readonly [GestureArtDef, GestureArtDef] | undefined>)[heroId] ?? null;
}

/** Generate clean inline SVG showing the 3×3 9-dot pattern stroke for `绝学谱` tutorial cards. */
export function buildGesturePatternSVG(
  nodes: readonly number[],
  colorHex: number,
  size = 64
): string {
  const hex = `#${colorHex.toString(16).padStart(6, '0')}`;
  const pad = 12;
  const span = size - pad * 2;
  const pt = (n: number): [number, number] => {
    const col = (n - 1) % 3;
    const row = Math.floor((n - 1) / 3);
    return [pad + (col / 2) * span, pad + (row / 2) * span];
  };

  let lines = '';
  for (let i = 0; i < nodes.length - 1; i++) {
    const [x1, y1] = pt(nodes[i]);
    const [x2, y2] = pt(nodes[i + 1]);
    const mx = x1 + (x2 - x1) * 0.58;
    const my = y1 + (y2 - y1) * 0.58;
    const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    lines += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${hex}" stroke-width="2.6" stroke-linecap="round" opacity="0.92"/>`;
    lines += `<polygon points="-3.2,-2.6 3.6,0 -3.2,2.6" fill="#ffffff" transform="translate(${mx.toFixed(1)},${my.toFixed(1)}) rotate(${ang.toFixed(1)})" opacity="0.9"/>`;
  }

  let dots = '';
  const startNode = nodes[0];
  const endNode = nodes[nodes.length - 1];
  const visited = new Set(nodes);
  for (let n = 1; n <= 9; n++) {
    const [cx, cy] = pt(n);
    const isStart = n === startNode;
    const isEnd = n === endNode;
    const active = visited.has(n);
    const r = isStart ? 4.8 : isEnd ? 4.4 : active ? 3.5 : 2.1;
    const fill = isStart ? '#ffffff' : isEnd ? hex : active ? hex : 'rgba(255,255,255,0.24)';
    const stroke = isStart ? hex : isEnd ? '#ffffff' : 'none';
    const sw = isStart || isEnd ? 1.8 : 0;
    dots += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
    if (isStart) {
      dots += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="7.2" fill="none" stroke="${hex}" stroke-width="1.1" opacity="0.65"/>`;
    }
  }

  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${lines}${dots}</svg>`;
}

interface NodeSample {
  node: number;
  time: number;
  x: number;
  y: number;
}

export interface GestureSnapshot {
  /** Normalized cursor coordinate inside virtual 3×3 pad (`[-1, 1]`). */
  cursorX: number;
  cursorY: number;
  /** Currently chained node indices (`1..9`), oldest → newest. */
  trailNodes: readonly number[];
  /** True while user is actively inputting a stroke (LMB held, gesture key held, or mobile swipe). */
  isDrawing: boolean;
  /** Currently primed (matched) gesture art awaiting player confirmation release (`[C]` / tap). */
  primedArt: GestureArtDef | null;
  primedRemainingSec: number;
  /** Currently executing auto-choreographed gesture art (or null). */
  activeArt: GestureArtDef | null;
  activeProgress: number;
  /** Per-slot remaining cooldown seconds `[slot0, slot1]`. */
  cooldowns: readonly [number, number];
}

/**
 * 3×3 Virtual Constellation Recognizer with anti-wiggle deliberate-stroke validation.
 * Works directly off raw mouse/touch `(dx, dy)` deltas — 0 DOM dependencies, 0 GC churn!
 */
export class BladeGestureRecognizer {
  public cursorX = 0;
  public cursorY = 0;
  public isDrawing = false;
  /**
   * V10.2: strokes now RELEASE THEMSELVES the instant the constellation completes — no extra key, no
   * extra tap. The old "prime then press [Y]" step read as unresponsive on phone and broke the arcade
   * feel (the incantation IS the input).
   */
  public autoCastOnMatch = true;

  private samples: NodeSample[] = [];
  /** V10.4 swing banking + parked primed art + stroke-miss hint (see bankSwing/parkPrimed). */
  private bankX = 0;
  private bankY = 0;
  private bankTimer = 0;
  private parked = false;
  private lastStrokeMissedArt = false;
  private now = 0;
  private idleSec = 0;
  private travelSinceLastNode = 0;
  private oscillationCount = 0;
  private lastStepDx = 0;
  private lastStepDy = 0;
  private candidateNode = 0;
  private candidateDwell = 0;

  private readonly maxIdleReset = 0.88;
  private readonly nodeSnapRadius = 0.44;
  private readonly minTravelBetweenNodes = 0.24;

  /** Clear live drawn trail (keeps primed/cooldown state owned by game). */
  clearTrail(): void {
    this.samples.length = 0;
    this.travelSinceLastNode = 0;
    this.oscillationCount = 0;
    this.candidateNode = 0;
    this.candidateDwell = 0;
    this.idleSec = 0;
  }

  /** Begin a fresh explicit stroke (optional soft re-center toward starting quadrant). */
  beginStroke(recenter = false): void {
    this.isDrawing = true;
    this.idleSec = 0;
    if (recenter) {
      this.cursorX *= 0.25;
      this.cursorY *= 0.25;
      this.clearTrail();
    }
  }

  endStroke(): void {
    this.isDrawing = false;
  }

  /** Step idle decay / recentering every frame (`rawDt` in seconds). */
  tick(rawDt: number): void {
    this.now += rawDt;
    this.idleSec += rawDt;
    if (!this.isDrawing && this.idleSec > 0.35) {
      const pull = Math.exp(-rawDt * 3.8);
      this.cursorX *= pull;
      this.cursorY *= pull;
    }
    if (this.samples.length > 0 && this.idleSec > this.maxIdleReset) {
      this.clearTrail();
    }
    // Prune nodes older than 3.2s
    while (this.samples.length > 0 && this.now - this.samples[0].time > 3.2) {
      this.samples.shift();
    }
  }

  /**
   * Feed relative pointer/touch motion `(dx, dy)` in screen pixels (`+dx` right, `+dy` down).
   * Optionally accepts absolute normalized coordinates (`normX, normY` in `[-1, 1]`, `+y` UP)
   * when drawing directly inside a touch pad.
   * Returns a newly matched `GestureArtDef` (higher-complexity Slot 1 checked first!) or `null`.
   */
  feedDelta(
    dx: number,
    dy: number,
    dt: number,
    heroId: string,
    sensitivity = 1.0,
    explicitActive = true
  ): GestureArtDef | null {
    const mag = Math.hypot(dx, dy);
    if (mag < 0.8) return null;

    this.isDrawing = explicitActive;
    this.idleSec = 0;

    // Scale screen pixels smoothly into [-1, 1] virtual 3×3 pad (about ~210px traverses full width!)
    const scale = 0.0086 * Math.max(0.55, Math.min(1.65, sensitivity));
    const sx = dx * scale;
    const sy = -dy * scale; // invert screen Y so UP is +Y

    // Anti-wiggle: detect rapid 180° horizontal/vertical back-and-forth micro-oscillation!
    const stepLen = Math.hypot(sx, sy);
    if (this.lastStepDx !== 0 || this.lastStepDy !== 0) {
      const prevLen = Math.hypot(this.lastStepDx, this.lastStepDy) || 1;
      const dot = (sx * this.lastStepDx + sy * this.lastStepDy) / (stepLen * prevLen);
      if (dot < -0.78 && stepLen < 0.24) {
        this.oscillationCount = Math.min(10, this.oscillationCount + 1);
      } else if (dot > 0.45 && stepLen > 0.05) {
        this.oscillationCount = Math.max(0, this.oscillationCount - 0.55);
      }
    }
    this.lastStepDx = sx;
    this.lastStepDy = sy;

    this.cursorX = Math.max(-1.02, Math.min(1.02, this.cursorX + sx));
    this.cursorY = Math.max(-1.02, Math.min(1.02, this.cursorY + sy));
    this.travelSinceLastNode += stepLen;

    // Reject erratic horizontal wiggle noise!
    if (this.oscillationCount >= 5) {
      return null;
    }

    return this.sampleNearestNode(dt, heroId);
  }

  /** Directly feed normalized absolute position (`x, y` in `[-1, 1]`, `+y` UP) — great for QA & direct pad drag! */
  feedAbsoluteNodePos(nx: number, ny: number, dt: number, heroId: string): GestureArtDef | null {
    const sx = nx - this.cursorX;
    const sy = ny - this.cursorY;
    this.isDrawing = true;
    this.idleSec = 0;
    this.travelSinceLastNode += Math.hypot(sx, sy);
    this.cursorX = Math.max(-1.02, Math.min(1.02, nx));
    this.cursorY = Math.max(-1.02, Math.min(1.02, ny));
    return this.sampleNearestNode(dt, heroId);
  }

  /** Directly push a node sequence for testing/verification or quick tutorial demo. */
  injectNode(node: number, heroId: string): GestureArtDef | null {
    const c = NODE_COORDS[node];
    if (!c) return null;
    this.cursorX = c[0];
    this.cursorY = c[1];
    this.idleSec = 0;
    this.now += 0.09;
    this.pushNode(node);
    return this.tryMatchHero(heroId);
  }

  /**
   * V10.4 PRIMED-ART RECOVERY: a primed art used to expire and vanish. It is now parked instead,
   * so a normal swing always happens and the parked art can still be released with [Y] / the pill.
   */
  parkPrimed(): void {
    this.parked = true;
  }

  hasParkedArt(): boolean {
    return this.parked;
  }

  clearParked(): void {
    this.parked = false;
  }

  /**
   * V10.4 SWING BANKING: mouse deltas arrive between simulation ticks. A hard flick is remembered for
   * 0.22 s and handed to the next blade sub-step, so fast alternating flicks chain into real cuts
   * instead of cancelling their own momentum against the blade damping.
   */
  bankSwing(dx: number, dy: number, threshold = 22): void {
    const mag = Math.hypot(dx, dy);
    if (mag < threshold) return;
    this.bankX = dx;
    this.bankY = dy;
    this.bankTimer = 0.22;
  }

  tickBank(dt: number): void {
    if (this.bankTimer > 0) this.bankTimer = Math.max(0, this.bankTimer - dt);
  }

  consumeBankedSwing(): { dx: number; dy: number } | null {
    if (this.bankTimer <= 0) return null;
    this.bankTimer = 0;
    return { dx: this.bankX, dy: this.bankY };
  }

  /** Set when a stroke ended without matching any art (drives the one-time tutorial hint). */
  markStrokeMiss(): void {
    this.lastStrokeMissedArt = true;
  }

  consumeStrokeMiss(): boolean {
    const m = this.lastStrokeMissedArt;
    this.lastStrokeMissedArt = false;
    return m;
  }

  getTrailNodes(): number[] {
    return this.samples.map((s) => s.node);
  }

  private sampleNearestNode(dt: number, heroId: string): GestureArtDef | null {
    let bestNode = 0;
    let bestDist = Infinity;
    for (let n = 1; n <= 9; n++) {
      const c = NODE_COORDS[n];
      const d = Math.hypot(this.cursorX - c[0], this.cursorY - c[1]);
      if (d < bestDist) {
        bestDist = d;
        bestNode = n;
      }
    }

    if (bestNode === 0 || bestDist > this.nodeSnapRadius) {
      this.candidateNode = 0;
      this.candidateDwell = 0;
      return null;
    }

    const prev = this.samples.length > 0 ? this.samples[this.samples.length - 1].node : 0;
    if (bestNode === prev) {
      return null;
    }

    // Require either crisp dwell or deliberate physical swipe travel (prevents corner skim false triggers)
    if (this.candidateNode === bestNode) {
      this.candidateDwell += Math.max(0.008, dt);
    } else {
      this.candidateNode = bestNode;
      this.candidateDwell = Math.max(0.008, dt);
    }

    const canCommit =
      prev === 0
        ? bestDist <= this.nodeSnapRadius * 0.92
        : this.travelSinceLastNode >= this.minTravelBetweenNodes ||
          (bestDist <= 0.27 && this.candidateDwell >= 0.012);

    if (!canCommit) return null;

    // Auto-bridge collinear midpoint like real Android pattern lock (e.g., 1→3 includes 2? No, keep optional via maxSlack!)
    this.pushNode(bestNode);
    this.travelSinceLastNode = 0;
    this.candidateNode = 0;
    this.candidateDwell = 0;

    return this.tryMatchHero(heroId);
  }

  private pushNode(node: number): void {
    const c = NODE_COORDS[node];
    // Prevent direct A-B-A-B mindless wiggle spam from bloating meaningful chain
    const len = this.samples.length;
    if (len >= 3) {
      const n1 = this.samples[len - 1].node;
      const n2 = this.samples[len - 2].node;
      const n3 = this.samples[len - 3].node;
      if (node === n2 && n1 === n3 && this.now - this.samples[len - 3].time < 0.62) {
        // Rapid 2-node wiggle oscillation — reset cleanly!
        this.samples.length = 0;
        this.oscillationCount = Math.min(8, this.oscillationCount + 2.5);
        return;
      }
    }
    // Guarantee a real per-node time step even when several pointer events arrive inside one frame
    // (direct 9-dot pad drags / ultra-fast sweeps) so the anti-instant window never eats a valid stroke.
    if (this.samples.length > 0) {
      const prevT = this.samples[this.samples.length - 1].time;
      if (this.now <= prevT) this.now = prevT + 0.014;
    }
    this.samples.push({ node, time: this.now, x: c[0], y: c[1] });
    if (this.samples.length > 12) {
      this.samples.shift();
    }
  }

  /** Match against current hero's two signature patterns (checks 5-node ultimate FIRST so it's never shadowed!). */
  private tryMatchHero(heroId: string): GestureArtDef | null {
    const arts = getHeroGestureArts(heroId);
    if (!arts || this.samples.length < 4) return null;
    // Prefer higher-tier Slot 1 first if both end on the exact same node
    const order = [arts[1], arts[0]];
    for (const art of order) {
      if (this.matchOrderedPattern(art.nodes, art.maxSlack, art.maxWindowSec)) {
        return art;
      }
    }
    return null;
  }

  /**
   * Backward suffix-anchored subsequence matcher:
   * - Final pattern node MUST equal the most recently touched node (instant tactile release!)
   * - Earlier pattern nodes appear strictly in order with at most `maxSlack` stray nodes between
   *   each consecutive pair (so passing gently near center `5` or top `2` when drawing `1→3` works smoothly!).
   * - Total elapsed time from first matched node to last <= `maxWindowSec`.
   * - Total distinct non-collinear bounding area rejects 1D straight-line wiggles!
   */
  private matchOrderedPattern(
    pattern: readonly number[],
    maxSlack: number,
    maxWindowSec: number
  ): boolean {
    const pLen = pattern.length;
    const sLen = this.samples.length;
    if (sLen < pLen) return false;
    if (this.samples[sLen - 1].node !== pattern[pLen - 1]) return false;

    let sIdx = sLen - 1;
    const matchedEndTime = this.samples[sIdx].time;
    let totalSlackUsed = 0;
    const maxTotalSlack = maxSlack + Math.floor(pLen * 0.5);

    for (let pIdx = pLen - 2; pIdx >= 0; pIdx--) {
      const want = pattern[pIdx];
      let found = -1;
      const minIdx = Math.max(pIdx, sIdx - 1 - maxSlack);
      for (let k = sIdx - 1; k >= minIdx; k--) {
        if (this.samples[k].node === want) {
          found = k;
          break;
        }
      }
      if (found < 0) return false;
      totalSlackUsed += sIdx - 1 - found;
      if (totalSlackUsed > maxTotalSlack) return false;
      sIdx = found;
    }

    const startTime = this.samples[sIdx].time;
    const elapsed = matchedEndTime - startTime;
    if (elapsed > maxWindowSec || elapsed < 0.032) return false;

    // Require genuine 2D spread (both X and Y range >= 0.45) so 1D horizontal/vertical shaking never matches
    let minX = 9;
    let maxX = -9;
    let minY = 9;
    let maxY = -9;
    for (let k = sIdx; k < sLen; k++) {
      const sm = this.samples[k];
      if (sm.x < minX) minX = sm.x;
      if (sm.x > maxX) maxX = sm.x;
      if (sm.y < minY) minY = sm.y;
      if (sm.y > maxY) maxY = sm.y;
    }
    if (maxX - minX < 0.45 || maxY - minY < 0.45) return false;

    return true;
  }
}

/** Deterministic artistic 3D slash plane choreography for each hero's dimensional rift layout! */
export function computeRiftBeatTransform(
  layout: RiftLayout,
  beatIndex: number,
  beatCount: number,
  baseYaw: number,
  centerX: number,
  centerY: number,
  centerZ: number
): { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; radius: number } {
  const frac = beatIndex / Math.max(1, beatCount);
  const angle = frac * Math.PI * 2;
  const fwdX = -Math.sin(baseYaw);
  const fwdZ = -Math.cos(baseYaw);
  const rightX = Math.cos(baseYaw);
  const rightZ = -Math.sin(baseYaw);

  switch (layout) {
    case 'vergil_sphere': {
      // Zhao Yun: razor crisscrossing spherical dome of sapphire rifts (classic Judgement Cut silhouette!)
      const golden = beatIndex * 2.39996;
      const r = 0.65 + (beatIndex % 3) * 0.62;
      const ox = Math.cos(golden) * r;
      const oz = Math.sin(golden) * r * 0.85;
      const oy = 0.78 + ((beatIndex * 0.37) % 1.0) * 1.95;
      return {
        x: centerX + ox,
        y: centerY + oy,
        z: centerZ + oz,
        yaw: baseYaw + golden * 0.9,
        pitch: (beatIndex % 2 === 0 ? 1 : -1) * (0.28 + (beatIndex % 4) * 0.21),
        roll: ((beatIndex * 1.17) % (Math.PI * 2)) - Math.PI,
        radius: 2.35 + (beatIndex % 3) * 0.42,
      };
    }
    case 'crescent_halo': {
      // Guan Yu: majestic wide sweeping jade emerald crescent halos framing the battlefield
      const spread = (frac - 0.5) * 3.8;
      return {
        x: centerX + rightX * spread * 0.65 + fwdX * Math.sin(angle) * 0.8,
        y: centerY + 1.05 + (beatIndex % 3) * 0.68,
        z: centerZ + rightZ * spread * 0.65 + fwdZ * Math.sin(angle) * 0.8,
        yaw: baseYaw + (beatIndex % 2 === 0 ? 0.32 : -0.32) + spread * 0.25,
        pitch: (beatIndex % 2 === 0 ? 0.18 : -0.22),
        roll: (beatIndex % 2 === 0 ? 0.26 : -0.34) + (beatIndex - 3) * 0.12,
        radius: 3.15 + (beatIndex % 2) * 0.55,
      };
    }
    case 'x_cataclysm': {
      // Lu Bu: colossal violent X-crossed crimson world-tears
      const pair = Math.floor(beatIndex / 2);
      const sign = beatIndex % 2 === 0 ? 1 : -1;
      const dist = (pair - 2) * 0.95;
      return {
        x: centerX + rightX * dist * 0.72 + fwdX * (pair % 2 === 0 ? 0.5 : -0.5),
        y: centerY + 1.35 + (pair % 3) * 0.55,
        z: centerZ + rightZ * dist * 0.72 + fwdZ * (pair % 2 === 0 ? 0.5 : -0.5),
        yaw: baseYaw + sign * 0.45 + pair * 0.35,
        pitch: sign * 0.58,
        roll: sign * 0.82,
        radius: 2.95 + (pair === 2 ? 0.75 : 0.2),
      };
    }
    case 'bagua_octagram': {
      // Zhuge Liang: symmetrical 8-trigram hovering teal sword-seal octagram ring!
      const rad = 2.65;
      return {
        x: centerX + Math.sin(angle) * rad,
        y: centerY + 1.52 + (beatIndex % 2) * 0.38,
        z: centerZ + Math.cos(angle) * rad,
        yaw: angle + Math.PI * 0.5,
        pitch: 0.35 * (beatIndex % 2 === 0 ? 1 : -1),
        roll: 0.52 * (beatIndex % 2 === 0 ? 1 : -1),
        radius: 2.35,
      };
    }
    case 'thunder_cage': {
      // Zhang Fei: steep vertical golden-black lightning prison bars
      const rad = 2.15;
      return {
        x: centerX + Math.sin(angle) * rad,
        y: centerY + 1.48,
        z: centerZ + Math.cos(angle) * rad,
        yaw: angle,
        pitch: 0.85,
        roll: (beatIndex % 2 === 0 ? 0.32 : -0.32),
        radius: 2.75,
      };
    }
    case 'frost_threads': {
      // Zhang Liao: razor-flat horizontal & diagonal speed-flash slices
      const y = centerY + 0.65 + frac * 2.25;
      return {
        x: centerX + (beatIndex % 2 === 0 ? 0.4 : -0.4) * rightX,
        y,
        z: centerZ + (beatIndex % 2 === 0 ? 0.4 : -0.4) * rightZ,
        yaw: baseYaw + angle * 0.65,
        pitch: (beatIndex % 2 === 0 ? 0.14 : -0.18),
        roll: (beatIndex % 2 === 0 ? 0.22 : -0.26),
        radius: 2.7 + (beatIndex % 2) * 0.4,
      };
    }
    case 'magma_fault': {
      // Xu Chu: heavy plunging volcanic fissure diagonals close to ground
      const offset = (frac - 0.5) * 4.2;
      return {
        x: centerX + rightX * offset * 0.68,
        y: centerY + 1.12 + (beatIndex % 2) * 0.6,
        z: centerZ + rightZ * offset * 0.68,
        yaw: baseYaw + offset * 0.22,
        pitch: 0.72,
        roll: (beatIndex % 2 === 0 ? 0.55 : -0.55),
        radius: 2.85,
      };
    }
    case 'star_web':
    case 'flame_lattice':
    case 'indigo_cleave':
    case 'crimson_ring':
    default: {
      const r = layout === 'crimson_ring' ? 2.25 : 1.15 + (beatIndex % 3) * 0.55;
      return {
        x: centerX + Math.cos(angle * 1.5) * r,
        y: centerY + 0.92 + ((beatIndex * 0.41) % 1.0) * 1.85,
        z: centerZ + Math.sin(angle * 1.5) * r,
        yaw: baseYaw + angle * 1.25,
        pitch: (beatIndex % 2 === 0 ? 0.46 : -0.42),
        roll: (beatIndex * 0.95) - Math.PI * 0.5,
        radius: layout === 'indigo_cleave' ? 2.95 : 2.55,
      };
    }
  }
}
