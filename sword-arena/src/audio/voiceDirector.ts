/**
 * Restrained, Priority-Queued Three Kingdoms Voice Director (v7.3)
 *
 * Plays individually segmented, loudness-normalized AI voiceover clips from
 * `public/voice/changban/*.mp3` with:
 *  - Single-voice channel (zero overlapping cacophony)
 *  - Multi-turn alternating back-and-forth officer dialogues (赵云 ↔ 夏侯惇, 赵云 ↔ 许褚)
 *  - Strict global + per-category cooldowns & probability gates (never spams on easy parries/chip hits)
 *  - Context filtering (no "全军听令" in Solo 1v1000; no "请夫人上马" without Lady Mi NPC)
 *  - Distance rolloff for enemy officers & subtle cinema subtitle callback
 */

import { NEW_HERO_PACKS, isNewVoicedHero } from './newHeroVoicePacks.ts';
import type { HeroPackBuckets, NewHeroClipEntry } from './newHeroVoicePacks.ts';

export type VoiceSpeaker = '赵云' | '关羽' | '夏侯惇' | '许褚' | '吕布' | '张飞' | '张辽' | '马超';
export type VoicedHeroId = 'zhaoyun' | 'guanyu' | 'xiahoudun' | 'xuchu' | 'lubu' | 'zhangfei' | 'zhangliao' | 'machao';
export type VoicePackFolder = 'changban' | 'guanyu' | 'lubu' | 'zhangfei' | 'zhangliao' | 'machao';

export const VOICED_HERO_IDS: ReadonlySet<string> = new Set<VoicedHeroId>([
  'zhaoyun',
  'guanyu',
  'xiahoudun',
  'xuchu',
  'lubu',
  'zhangfei',
  'zhangliao',
  'machao',
]);

/** Exact active curated MP3 clip count per voiced general (sum = 475). */
export const VOICED_HERO_CLIP_COUNTS: Readonly<Record<VoicedHeroId, number>> = {
  guanyu: 68,
  zhaoyun: 58,
  lubu: 79,
  zhangfei: 58,
  zhangliao: 79,
  xiahoudun: 47,
  xuchu: 36,
  machao: 50,
};

export interface VoiceClipDef {
  id: string;
  speaker: VoiceSpeaker;
  zh: string;
  dur: number; // approximate duration in seconds (fallback if audio blocked/headless)
  pack: VoicePackFolder;
}

export interface VoiceTurn {
  clip: VoiceClipDef;
  speakerHeroId?: VoicedHeroId;
  pauseAfter?: number; // seconds before next turn in dialogue sequence
  volumeMult?: number;
  hideSubtitle?: boolean; // keep pure 0.4s breath/kiai grunts audio-only without HUD flicker
}

export const VoicePriority = {
  NONE: 0,
  EFFORT: 1,
  REACTION: 2,
  MILESTONE: 3,
  DIALOGUE: 4,
  CRITICAL: 5,
} as const;
export type VoicePriority = (typeof VoicePriority)[keyof typeof VoicePriority];

export interface VoiceSubtitleEvent {
  speaker: VoiceSpeaker;
  speakerHeroId?: VoicedHeroId;
  zh: string;
  visible: boolean;
  distMeters?: number; // undefined or 0 when spoken by the player's own controlled hero
  isPlayer?: boolean;
  /** Stereo azimuth [-1 = left flank, 0 = front/center, +1 = right flank] for diegetic HUD indicator */
  pan?: number;
}

export interface VoiceContext {
  battleId: string;
  isSolo: boolean;
  allyAlive: number;
  /** The exact hero ID currently controlled by the player (e.g. 'guanyu', 'zhaoyun', 'lubu'). */
  playerHeroId: string;
  /** @deprecated Legacy alias preserved for external scripts — strictly equals playerHeroId === 'zhaoyun'. */
  isZhaoYunVoice?: boolean;
  /** Checks whether a hero (player, ally NPC, or foe NPC) is currently alive in the battle. */
  isHeroAlive: (heroId: string) => boolean;
  /**
   * Strict body-locked physical acoustic presence: returns true ONLY when the hero's 3D body is
   * alive, spawned (deployDelay <= 0), visible, and NOT sealed behind a closed fortress wall/gate!
   */
  isHeroAudible?: (heroId: string) => boolean;
  /** Exact 3D distance in meters between any two heroes' live 3D bodies (for NPC <-> NPC dialogue!). */
  getHeroPairDist?: (heroA: string, heroB: string) => number;
  /** Checks whether a hero exists in this battle roster (alive or spawned), for lore-accurate remarks. */
  hasHeroInBattle?: (heroId: string) => boolean;
  /** 3D distance in meters from the listener/player to the speaking hero (0 for player self). */
  getHeroDist: (heroId: string) => number;
  /** Stereo azimuth [-1 = hard left, 0 = center, +1 = hard right] relative to camera right vector. */
  getHeroPan?: (heroId: string) => number;
}

const C = (
  id: string,
  speaker: VoiceSpeaker,
  zh: string,
  dur: number,
  pack: VoicePackFolder = 'changban'
): VoiceClipDef => ({
  id,
  speaker,
  zh,
  dur,
  pack,
});

const CGY = (id: string, zh: string, dur: number): VoiceClipDef =>
  C(id, '关羽', zh, dur, 'guanyu');

/**
 * Curated Guan Yu (关云长) Voice Pack — 68 individual SenseVoiceSmall-verified,
 * highpass-cleaned, EBU R128 loudness-normalized clips under `public/voice/guanyu/*.mp3`.
 * Strictly bound to the Guan Yu character entity (whether played by the user or fighting as an NPC!).
 */
export const GY_CLIPS = {
  introGeneral: [
    CGY('gy_intro_01', '关云长，奉命迎敌！', 1.87),
    CGY('gy_intro_02', '吾乃河东关羽，谁敢与我一战！', 2.76),
    CGY('gy_intro_04', '既然到了阵前，便以武艺分个高下！', 3.27),
    CGY('gy_intro_05', '关某在此，阁下请赐教。', 2.05),
  ],
  introVsLubu: CGY('gy_intro_lubu_01', '吕布，久闻你勇武过人，今日一见！', 3.48),
  introWithBros: CGY('gy_intro_03', '休要伤我兄长与三弟！', 1.79),
  effort: [
    CGY('gy_atk_01', '喝！', 0.33),
    CGY('gy_atk_02', '接刀！', 0.51),
    CGY('gy_atk_03', '斩！', 0.42),
    CGY('gy_atk_04', '退下！', 0.52),
    CGY('gy_atk_05', '再来！', 0.47),
    CGY('gy_atk_06', '破！', 0.38),
    CGY('gy_atk_07', '看刀！', 0.59),
    CGY('gy_atk_08', '休得猖狂！', 1.09),
  ],
  skill: [
    CGY('gy_skill_01', '青龙出海！', 1.61),
    CGY('gy_skill_02', '青龙偃月！', 1.09),
    CGY('gy_skill_03', '一刀定胜负！', 1.37),
    CGY('gy_skill_04', '看我青龙偃月刀！', 1.79),
    CGY('gy_skill_05', '给我破阵！', 0.96),
    CGY('gy_skill_06', '此刀，不留余地！', 1.66),
    CGY('gy_skill_07', '青龙怒斩！', 1.27),
  ],
  parry: [
    CGY('gy_parry_01', '来得好！', 0.80),
    CGY('gy_parry_02', '不过如此！', 0.87),
    CGY('gy_parry_03', '好大的力道！', 1.05),
    CGY('gy_parry_04', '轮到关某了！', 1.01),
    CGY('gy_parry_05', '招式虽猛，破绽已露！', 2.00),
    CGY('gy_parry_06', '再快些！', 0.68),
    CGY('gy_parry_07', '继续！', 0.50),
  ],
  parryGrunt: CGY('gy_parry_grunt', '哼！', 0.39),
  hurtGrunt: [
    CGY('gy_hurt_01', '呃！', 0.52),
    CGY('gy_hurt_07', '呵！', 0.38),
  ],
  hurtHeavy: [
    CGY('gy_hurt_02', '好刀法！', 0.99),
    CGY('gy_hurt_03', '这一点伤，不足挂齿！', 1.92),
    CGY('gy_hurt_04', '竟有如此力道！', 1.27),
    CGY('gy_hurt_05', '无妨！', 0.47),
    CGY('gy_hurt_06', '休想得逞！', 1.09),
  ],
  hurtVsLubu: CGY('gy_hurt_lubu', '好个吕布！', 1.06),
  armyHold: [
    CGY('gy_army_01', '阵脚莫乱！', 0.82),
    CGY('gy_army_04', '诸位稳住阵脚，随我迎敌！', 2.27),
  ],
  armyCavWarn: CGY('gy_army_02', '小心敌军骑兵！', 1.33),
  armyCharge: CGY('gy_army_03', '随我冲阵！', 0.97),
  battleShout: [
    CGY('gy_battle_01', '挡我者让开！', 1.31),
    CGY('gy_battle_02', '今日便领教天下英雄！', 2.06),
    CGY('gy_battle_03', '关某还未尽兴！', 1.39),
  ],
  duelGeneral: [
    CGY('gy_lubu_01', '果然名不虚传！', 1.46),
    CGY('gy_lubu_03', '关某倒要看看，你能接我几刀！', 2.75),
    CGY('gy_lubu_05', '天下英雄，果然不可小觑！', 2.36),
    CGY('gy_lubu_06', '休要以为天下无人能敌！', 2.10),
    CGY('gy_lubu_07', '今日关某便与你战个痛快！', 2.21),
  ],
  duelVsLubu: [
    CGY('gy_lubu_02', '吕布，你的武艺确实不凡！', 2.40),
    CGY('gy_lubu_04', '好一柄方天画戟！', 1.66),
  ],
  hurtLow: [
    CGY('gy_low_01', '还不能倒下！', 1.18),
    CGY('gy_low_03', '再来！', 0.44),
    CGY('gy_low_04', '关某尚有一战之力！', 1.58),
    CGY('gy_low_05', '此战未分胜负，绝不退却！', 2.51),
  ],
  hurtLowBros: CGY('gy_low_02', '兄长与三弟还在等我！', 1.77),
  hurtLowVsLubu: CGY('gy_low_lubu', '吕布，莫要逼人太甚！', 1.92),
  winGeneral: [
    CGY('gy_win_01', '敌将已退，诸军整顿阵势！', 2.50),
    CGY('gy_win_02', '兄长，云长幸不辱命！', 2.10),
    CGY('gy_win_03', '此战尚未结束，诸位不可松懈。', 2.79),
  ],
  winHulao: CGY('gy_win_hulao', '虎牢关一战，暂且告一段落。', 2.53),
  winWithZhangFei: CGY('gy_win_zf', '三弟，方才你太过急躁。', 2.37),
  winVsLubu: CGY('gy_win_lubu', '吕布确是当世猛将。', 1.75),
  defeat: [
    CGY('gy_lose_01', '可恶……竟至于此……', 2.17),
    CGY('gy_lose_02', '兄长……云长失守了……', 2.05),
    CGY('gy_lose_03', '还未……分出胜负……', 1.96),
    CGY('gy_lose_05', '今日之败，关某记下了！', 2.46),
  ],
  defeatWithZhangFei: CGY('gy_lose_04', '三弟……小心……', 1.75),
};

// ═══════════════════════════════════════════════════════════════════════
// Curated Voice Pools (all spoken Markdown headers & triggers stripped!)
// ═══════════════════════════════════════════════════════════════════════
export const ZY_CLIPS = {
  introSolo: [
    C('zy_intro_01', '赵云', '常山赵子龙，前来迎战！', 2.1),
    C('zy_intro_02', '赵云', '来将通名，赵云枪下不杀无名之辈！', 3.4),
  ],
  introArmy: [
    C('zy_intro_army', '赵云', '全军听令，随我冲阵！', 2.0),
    C('zy_intro_03', '赵云', '敌军已至，列阵迎敌！', 2.0),
  ],
  effort: [
    C('zy_atk_01', '赵云', '喝！', 0.45),
    C('zy_atk_02', '赵云', '看枪！', 0.54),
    C('zy_atk_03', '赵云', '杀！', 0.58),
    C('zy_atk_04', '赵云', '接招！', 0.55),
    C('zy_atk_05', '赵云', '休走！', 0.64),
    C('zy_atk_06', '赵云', '破！', 0.49),
    C('zy_mount_06', '赵云', '再来！', 0.54),
  ],
  hurtGrunt: C('zy_hurt_01', '赵云', '呃！', 0.59),
  dodge: C('zy_dodge_01', '赵云', '好险！', 0.59),
  chargeShout: [
    C('zy_mount_01', '赵云', '驾！', 0.51),
    C('zy_mount_03', '赵云', '破阵！', 0.57),
    C('zy_mount_05', '赵云', '冲锋破阵！', 1.35),
    C('zy_atk_02', '赵云', '看枪！', 0.54),
    C('zy_atk_03', '赵云', '杀！', 0.58),
  ],
  musou: [
    C('zy_mount_03', '赵云', '破阵！', 0.57),
    C('zy_mount_05', '赵云', '冲锋破阵！', 1.35),
    C('zy_surr_03', '赵云', '今日便杀出一条血路！', 2.1),
    C('zy_kill_01', '赵云', '挡我者，休想生还！', 1.84),
  ],
  parry: [
    C('zy_parry_01', '赵云', '来得好！', 0.78),
    C('zy_parry_02', '赵云', '不过如此！', 0.98),
    C('zy_parry_03', '赵云', '你的破绽太明显了！', 1.77),
    C('zy_parry_04', '赵云', '太慢了！', 0.86),
    C('zy_parry_05', '赵云', '想伤我还不够！', 1.74),
  ],
  hurtHeavy: [
    C('zy_hurt_02', '赵云', '好强的力道！', 1.86),
    C('zy_hurt_03', '赵云', '这点伤，算不得什么！', 1.7),
  ],
  hurtLow: [
    C('zy_hurt_low_01', '赵云', '还不能倒下……', 1.18),
    C('zy_hurt_low_02', '赵云', '主公……云还不能败！', 2.03),
  ],
  killStreak: [
    C('zy_kill_01', '赵云', '挡我者，休想生还！', 1.84),
    C('zy_kill_05', '赵云', '战场之上，不容留情。', 1.96),
  ],
  exec: [
    C('zy_kill_03', '赵云', '此战，到此为止！', 1.69),
    C('zy_kill_04', '赵云', '受死！', 0.75),
  ],
  killOfficer: [
    C('zy_kill_02', '赵云', '承让了。', 0.77),
    C('zy_kill_boss', '赵云', '倒是个值得一战的对手。', 1.77),
  ],
  surrounded: [
    C('zy_surr_02', '赵云', '纵有千军万马，亦休想拦我！', 2.59),
    C('zy_surr_03', '赵云', '今日便杀出一条血路！', 2.1),
    C('zy_surr_01', '赵云', '来得正好，省得我逐一寻找！', 2.34),
  ],
  surroundedArmy: [C('zy_surr_army', '赵云', '休要慌乱，随我突围！', 1.92)],
  mount: [
    C('zy_mount_01', '赵云', '驾！', 0.51),
    C('zy_mount_03', '赵云', '破阵！', 0.57),
    C('zy_mount_05', '赵云', '冲锋破阵！', 1.35),
  ],
  mountArmy: C('zy_mount_02', '赵云', '随我冲锋！', 0.88),
  gateBreach: [C('zy_mount_04', '赵云', '冲过去了！', 0.81)],
  cbResolve: [
    C('zy_cb_05', '赵云', '公子莫怕，云在此！', 1.76),
    C('zy_cb_06', '赵云', '绝不让公子落入敌手！', 1.93),
  ],
  winChangban: C('zy_cb_07', '赵云', '幸不辱命，公子无恙！', 2.01),
  winSolo: [
    C('zy_win_03', '赵云', '总算……不负此行。', 1.76),
    C('zy_win_04', '赵云', '只要主公尚在，赵云绝不退却！', 3.03),
  ],
  winArmy: [
    C('zy_win_01', '赵云', '此战已毕，清点伤亡。', 1.98),
    C('zy_win_02', '赵云', '救治伤者，不可落下弟兄。', 2.11),
  ],
  defeat: [
    C('zy_lose_01', '赵云', '呃……有负主公所托……', 2.23),
    C('zy_lose_02', '赵云', '还差一点……', 1.1),
  ],
  defeatChangban: C('zy_lose_03', '赵云', '公子……一定要平安……', 2.06),
};

export const XC_CLIPS = {
  intro: [
    C('xc_intro_01', '许褚', '虎痴许褚在此，来者通名！', 2.78),
    C('xc_intro_02', '许褚', '终于来了个能打的！', 2.48),
    C('xc_intro_03', '许褚', '奉丞相之命，拿你项上人头！', 2.49),
    C('xc_intro_04', '许褚', '小子，休想从这里过去！', 2.28),
  ],
  skill: [
    C('xc_skill_01', '许褚', '看我这一击！', 1.35),
    C('xc_skill_02', '许褚', '给我破！', 0.84),
    C('xc_skill_03', '许褚', '尝尝我的厉害！', 1.3),
    C('xc_skill_04', '许褚', '虎痴之威！', 1.18),
    C('xc_skill_05', '许褚', '挡我者死！', 1.22),
    C('xc_atk_01', '许褚', '吃我一刀！', 0.82),
  ],
  guard: [
    C('xc_guard_01', '许褚', '就这点本事？', 1.98),
    C('xc_guard_02', '许褚', '力气倒是不小！', 1.27),
    C('xc_guard_03', '许褚', '轮到我了！', 0.77),
    C('xc_guard_04', '许褚', '没完没了了是吧！', 1.99),
  ],
  hurt: [
    C('xc_hurt_01', '许褚', '好大的力气！', 1.92),
    C('xc_hurt_02', '许褚', '混账东西！', 1.11),
    C('xc_hurt_03', '许褚', '这点伤，算不得什么！', 1.67),
    C('xc_hurt_04', '许褚', '竟敢如此！', 1.1),
  ],
  phase2: [
    C('xc_phase_01', '许褚', '好小子，倒真有些本事！', 2.58),
    C('xc_phase_02', '许褚', '既然如此，便让你见识见识虎痴的厉害！', 3.07),
  ],
  phase3: C('xc_phase_03', '许褚', '可恶！我许褚还没输！', 2.81),
  taunt: [
    C('xc_taunt_01', '许褚', '有种正面来战！', 1.46),
    C('xc_taunt_02', '许褚', '再吃我一刀！', 1.5),
    C('xc_taunt_03', '许褚', '哈哈哈，再来！滑溜得像条泥鳅！', 3.05),
  ],
  defeat: [
    C('xc_defeat_01', '许褚', '好枪法……', 1.89),
    C('xc_defeat_02', '许褚', '没想到竟会败在你手里……', 2.55),
    C('xc_defeat_03', '许褚', '丞相……褚尽力了……', 2.76),
  ],
};

export const XHD_CLIPS = {
  intro: [
    C('xhd_intro_01', '夏侯惇', '曹军前锋夏侯惇在此！', 2.76),
    C('xhd_intro_02', '夏侯惇', '奉丞相之命，截住此人！', 2.37),
    C('xhd_intro_03', '夏侯惇', '一个人也敢闯吾军阵？', 2.04),
    C('xhd_intro_04', '夏侯惇', '赵云，今日休想活着离开！', 2.69),
  ],
  skill: [
    C('xhd_skill_01', '夏侯惇', '这一刀，你接得住吗！', 2.22),
    C('xhd_skill_02', '夏侯惇', '给我破！', 1.0),
    C('xhd_skill_03', '夏侯惇', '夏侯元让的刀，可不是摆设！', 2.73),
    C('xhd_skill_04', '夏侯惇', '挡吾者死！', 1.62),
    C('xhd_atk_01', '夏侯惇', '吃我一刀！', 0.9),
    C('xhd_atk_02', '夏侯惇', '给我倒下！', 1.12),
    C('xhd_phase_04', '夏侯惇', '赵云，拿命来！', 1.48),
  ],
  guard: [
    C('xhd_guard_01', '夏侯惇', '就凭这点本事？', 1.58),
    C('xhd_guard_02', '夏侯惇', '力道不小。', 1.07),
    C('xhd_guard_03', '夏侯惇', '轮到我了！', 1.06),
  ],
  parried: [
    C('xhd_parried_01', '夏侯惇', '什么？竟挡住了我的刀！', 2.42),
    C('xhd_parried_02', '夏侯惇', '好身手！', 1.34),
  ],
  hurt: [
    C('xhd_hurt_01', '夏侯惇', '好大的力气！', 1.31),
    C('xhd_hurt_02', '夏侯惇', '你倒是有几分本事！', 2.92),
    C('xhd_hurt_03', '夏侯惇', '这点伤还奈何不了我！', 2.39),
    C('xhd_low_01', '夏侯惇', '你确有些本事……', 2.53),
    C('xhd_low_03', '夏侯惇', '再来，我还没倒下！', 1.86),
  ],
  phase2: C('xhd_phase_01', '夏侯惇', '看来我小看你了……好，那便让你见识真正的本事！', 5.05),
  phase3: C('xhd_phase_03', '夏侯惇', '若是放走了他，我夏侯惇还有何面目见丞相！', 4.29),
  command: [
    C('xhd_intro_05', '夏侯惇', '列阵！莫让他冲过去！', 1.9),
    C('xhd_cmd_01', '夏侯惇', '弓弩手准备，封住他的去路！', 2.35),
    C('xhd_cmd_02', '夏侯惇', '步骑合围，不要给他喘息的机会！', 2.44),
    C('xhd_cmd_03', '夏侯惇', '援兵速至，堵住缺口！', 2.04),
    C('xhd_phase_02', '夏侯惇', '全军听令，给我死围住他！', 2.12),
    C('xhd_cmd_06', '夏侯惇', '不要乱，保持阵型！', 1.58),
  ],
  commandChangban: [
    C('xhd_cmd_04', '夏侯惇', '拦住他，他怀里还有人！', 1.88),
    C('xhd_cmd_05', '夏侯惇', '一群人竟拦不住一个赵云！', 2.35),
  ],
  lowHp: [
    C('xhd_low_02', '夏侯惇', '我夏侯惇岂会败在这里！', 2.58),
    C('xhd_low_04', '夏侯惇', '只要我还站着，你就别想过去！', 2.83),
  ],
  defeat: [
    C('xhd_defeat_02', '夏侯惇', '赵云……好一个常山赵子龙……', 3.31),
    C('xhd_defeat_03', '夏侯惇', '丞相……末将尽力了……', 2.45),
    C('xhd_defeat_01', '夏侯惇', '竟真让他闯过去了……', 2.78),
  ],
  defeatChangban: C('xhd_defeat_04', '夏侯惇', '带着那孩子……走吧……', 2.37),
};

// ═══════════════════════════════════════════════════════════════════════
// Spliced Multi-Turn Back-and-Forth Officer Dialogues (赵云 ↔ 夏侯惇 / 许褚)
// ═══════════════════════════════════════════════════════════════════════
export const DIALOGUE_ARCS: Record<string, VoiceTurn[]> = {
  // ── 赵云 vs 夏侯惇 ──
  xhd_intro: [
    { clip: C('dlg_xhd_1q', '夏侯惇', '来将可是常山赵云？', 2.23), speakerHeroId: 'xiahoudun', pauseAfter: 0.25 },
    { clip: C('dlg_zy_1a', '赵云', '赵云无意与你争斗，只求带幼主离开！', 3.41), speakerHeroId: 'zhaoyun', pauseAfter: 0.28 },
    { clip: C('dlg_xhd_1c', '夏侯惇', '战场之上，岂容你说来就来、说走就走！', 3.81), speakerHeroId: 'xiahoudun', pauseAfter: 0.2 },
  ],
  xhd_secret: [
    { clip: C('dlg_xhd_2a', '夏侯惇', '你怀里护着的……莫非是刘备之子？', 3.77), speakerHeroId: 'xiahoudun', pauseAfter: 0.28 },
    { clip: C('dlg_zy_2a', '赵云', '与你无关！只要赵云尚有一口气，便无人能伤他！', 4.34), speakerHeroId: 'zhaoyun', pauseAfter: 0.3 },
    { clip: C('dlg_xhd_2b', '夏侯惇', '原来如此，难怪你不顾性命也要杀出重围……那我倒要看看，你能护他到几时！', 8.7), speakerHeroId: 'xiahoudun', pauseAfter: 0.2 },
  ],
  xhd_parry_streak: [
    { clip: C('dlg_xhd_3a', '夏侯惇', '好俊的枪法，竟能连挡我两刀！', 2.76), speakerHeroId: 'xiahoudun', pauseAfter: 0.26 },
    { clip: C('dlg_zy_3a', '赵云', '将军刀法刚猛，只是出招稍显急躁。', 3.55), speakerHeroId: 'zhaoyun', pauseAfter: 0.26 },
    { clip: C('dlg_xhd_3b', '夏侯惇', '战场上可没轮到你来指点！', 3.29), speakerHeroId: 'xiahoudun', pauseAfter: 0.2 },
  ],
  xhd_heated: [
    { clip: C('dlg_xhd_4a', '夏侯惇', '哼，好久没有遇到如此难缠的对手！', 3.25), speakerHeroId: 'xiahoudun', pauseAfter: 0.28 },
    { clip: C('dlg_zy_4a', '赵云', '夏侯将军武艺不凡，赵云佩服。恕赵云不能奉陪太久，我还要护送幼主！', 6.91), speakerHeroId: 'zhaoyun', pauseAfter: 0.28 },
    { clip: C('dlg_xhd_4b', '夏侯惇', '少说废话，拿出你的真本事！那便各凭本事！', 5.08), speakerHeroId: 'xiahoudun', pauseAfter: 0.2 },
  ],
  xhd_low_hp: [
    { clip: C('dlg_xhd_5a', '夏侯惇', '纵然力竭，也休想让我在敌人面前低头！', 5.82), speakerHeroId: 'xiahoudun', pauseAfter: 0.3 },
    { clip: C('dlg_zy_5a', '赵云', '将军，赵云敬你是条好汉，此战到此为止吧！', 4.31), speakerHeroId: 'zhaoyun', pauseAfter: 0.26 },
    { clip: C('dlg_xhd_5r', '夏侯惇', '还没争个明白！', 1.89), speakerHeroId: 'xiahoudun', pauseAfter: 0.2 },
  ],
  xhd_defeat: [
    { clip: XHD_CLIPS.defeat[0], pauseAfter: 0.38 },
    { clip: C('dlg_zy_6a', '赵云', '承让了，夏侯将军。将军也请保重，告辞！', 4.75), pauseAfter: 0.32 },
    { clip: XHD_CLIPS.defeatChangban, pauseAfter: 0.2 },
  ],

  // ── 赵云 vs 许褚（隐藏彩蛋对话）──
  xc_intro: [
    { clip: C('hdlg_xc_1q', '许褚', '来将通名！', 1.48), speakerHeroId: 'xuchu', pauseAfter: 0.22 },
    { clip: C('hdlg_zy_1a', '赵云', '常山赵子龙！', 1.12), speakerHeroId: 'zhaoyun', pauseAfter: 0.24 },
    { clip: C('hdlg_xc_1r', '许褚', '原来是你！', 2.02), speakerHeroId: 'xuchu', pauseAfter: 0.16 },
    { clip: C('hdlg_xc_1b', '许褚', '听闻你枪法了得，许褚正好领教！', 3.04), speakerHeroId: 'xuchu', pauseAfter: 0.2 },
  ],
  xc_secret: [
    { clip: C('hdlg_xc_2q', '许褚', '你怀中护着什么？', 1.22), speakerHeroId: 'xuchu', pauseAfter: 0.24 },
    { clip: C('hdlg_zy_2a', '赵云', '与你无关，休想伤他分毫！', 2.18), speakerHeroId: 'zhaoyun', pauseAfter: 0.24 },
    { clip: C('hdlg_xc_2r', '许褚', '竟敢抱着东西与我交战，先胜过我手中大刀再说！', 4.85), speakerHeroId: 'xuchu', pauseAfter: 0.2 },
  ],
  xc_parry_streak: [
    { clip: C('hdlg_xc_3a', '许褚', '好枪法，竟能接住我的重刀！少说废话，再来！', 4.46), speakerHeroId: 'xuchu', pauseAfter: 0.26 },
    { clip: C('hdlg_zy_3a', '赵云', '你的刀势沉重，只是还不够快！', 2.44), speakerHeroId: 'zhaoyun', pauseAfter: 0.2 },
  ],
  xc_heated: [
    { clip: C('hdlg_xc_4a', '许褚', '痛快！许久没有遇到这样的对手了！', 3.78), speakerHeroId: 'xuchu', pauseAfter: 0.26 },
    { clip: C('hdlg_zy_4a', '赵云', '若非护送幼主，今日倒想与你好好较量一番！', 3.91), speakerHeroId: 'zhaoyun', pauseAfter: 0.26 },
    { clip: C('hdlg_xc_4b', '许褚', '待你活着离开这里，再与我大战三百回合！', 4.14), speakerHeroId: 'xuchu', pauseAfter: 0.2 },
  ],
  xc_defeat: [
    { clip: C('hdlg_xc_6a', '许褚', '算你厉害……倒是个有胆识的家伙！', 4.07), pauseAfter: 0.34 },
    { clip: C('hdlg_zy_5a', '赵云', '将军，得罪了！赵云只为救人，无意取你性命。', 4.17), pauseAfter: 0.2 },
  ],
};

export class VoiceDirector {
  private readonly voiceRootUrl: string;
  private muted = false;
  private masterVolume = 0.90;
  private audioEl: HTMLAudioElement | null = null;
  // Web Audio spatial chain (StereoPanner + distance lowpass + smooth GainNode)
  private spatialCtx: AudioContext | null = null;
  private spatialSource: MediaElementAudioSourceNode | null = null;
  private spatialFilter: BiquadFilterNode | null = null;
  private spatialPanner: StereoPannerNode | null = null;
  private spatialGain: GainNode | null = null;
  private queue: VoiceTurn[] = [];
  private activeTurn: VoiceTurn | null = null;
  private activePriority: VoicePriority = VoicePriority.NONE;
  private activeRemain = 0;
  private pauseRemain = 0;

  private simTime = 0;
  private lastVoiceEndTime = -999;
  private lastDialogueEndTime = -999;
  private catCooldownUntil = new Map<string, number>();
  private lastPickedId = new Map<string, string>();
  /** v9.0 Fisher-Yates per-pool Shuffle Bags — every clip plays once before ANY repeats! */
  private shuffleBags = new Map<string, string[]>();
  /** Persistent session play counts per clip so rare/unheard lines float to the front across battles! */
  private clipPlayCounts = new Map<string, number>();
  private lastPairDialogueAt = new Map<string, number>();
  private pairDialogueTimer = 6.2;
  private onceFired = new Set<string>();
  private preloaded = new Set<string>();

  // Combat arc trackers (reset per battle)
  private xhdEngageSec = 0;
  private xcEngageSec = 0;
  private lubuEngageSec = 0;
  private xhdParryHits = 0;
  private xcParryHits = 0;
  private introScheduled = false;
  private introTimer = 0;
  private npcAmbientTimer = 3.8;
  private lastAmbientAt = new Map<string, number>();
  private playerOnlyMode = false;
  private playedCount = 0;
  private lastPlayedIds: string[] = [];

  private ctxRef: VoiceContext | null = null;
  private onSubtitle?: (ev: VoiceSubtitleEvent) => void;

  /** Maximum realistic body-locked 3D audible world distance (meters) for NPC battlefield voices */
  static readonly MAX_NPC_AUDIBLE_DIST = 48;

  constructor(onSubtitle?: (ev: VoiceSubtitleEvent) => void) {
    const rawBase = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
    this.voiceRootUrl = `${rawBase.endsWith('/') ? rawBase : rawBase + '/'}voice/`;
    this.onSubtitle = onSubtitle;
  }

  /** Resolves player's voiced hero identity strictly from their selected character (NEVER from map!). */
  /** Filters curated Lu Bu / Zhang Fei / Zhang Liao / Ma Chao clip pools strictly by battle & hero presence! */
  private pickNewHeroClip(
    hid: 'lubu' | 'zhangfei' | 'zhangliao' | 'machao',
    bucket: keyof HeroPackBuckets,
    ctx: VoiceContext,
    focusHeroId?: string | null
  ): VoiceClipDef | null {
    const pack = NEW_HERO_PACKS[hid];
    const allow = (c: NewHeroClipEntry): boolean => {
      if (c.battleOnly && c.battleOnly !== ctx.battleId) return false;
      if (c.requiresHero && !this.hasHero(ctx, c.requiresHero)) return false;
      return true;
    };
    if (focusHeroId) {
      const targeted = pack.banter.filter((c) => c.requiresHero === focusHeroId && allow(c));
      if (targeted.length > 0 && Math.random() < 0.68) {
        return this.pickRandom(`nh_${hid}_vs_${focusHeroId}`, targeted);
      }
    }
    const base = pack[bucket].filter(allow);
    if (base.length > 0) return this.pickRandom(`nh_${hid}_${bucket}`, base);
    const fb = pack.skill.filter(allow);
    return fb.length > 0 ? this.pickRandom(`nh_${hid}_fb`, fb) : null;
  }

  private getPlayerVoiceId(ctx: VoiceContext): VoicedHeroId | null {
    const id = ctx.playerHeroId;
    if (VOICED_HERO_IDS.has(id)) return id as VoicedHeroId;
    return null;
  }

  /** True strictly when a hero's 3D body is alive, deployed, and NOT sealed behind a closed fortress wall! */
  private isAudible(ctx: VoiceContext, heroId: string): boolean {
    if (heroId === ctx.playerHeroId) return ctx.isHeroAlive(heroId);
    if (!ctx.isHeroAlive(heroId)) return false;
    if (ctx.isHeroAudible) return ctx.isHeroAudible(heroId);
    return Number.isFinite(ctx.getHeroDist(heroId));
  }

  private hasHero(ctx: VoiceContext, heroId: string): boolean {
    // Only treat a hero as available for lore-specific banter when physically audible on this side of the wall
    // (or when player asks about battle roster). Keeps Lu Bu / Zhang Liao from being referenced behind closed walls!
    if (ctx.isHeroAudible) return ctx.isHeroAudible(heroId);
    if (ctx.hasHeroInBattle) return ctx.hasHeroInBattle(heroId);
    return ctx.isHeroAlive(heroId);
  }

  private isTurnFromPlayer(turn: VoiceTurn): boolean {
    if (!turn.speakerHeroId || !this.ctxRef) return true;
    return turn.speakerHeroId === this.ctxRef.playerHeroId;
  }

  private ensureSpatialGraph(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.spatialCtx && this.spatialFilter && this.spatialPanner && this.spatialGain) {
      if (this.spatialCtx.state === 'suspended') {
        this.spatialCtx.resume().catch(() => {});
      }
      return true;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 18000;
      filter.Q.value = 0.55;
      const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      const gain = ctx.createGain();
      gain.gain.value = this.masterVolume;
      if (panner) {
        filter.connect(panner);
        panner.connect(gain);
      } else {
        filter.connect(gain);
      }
      gain.connect(ctx.destination);
      this.spatialCtx = ctx;
      this.spatialFilter = filter;
      this.spatialPanner = panner;
      this.spatialGain = gain;
      return true;
    } catch {
      return false;
    }
  }

  private applySpatialParams(turn: VoiceTurn): { gain: number; dist: number; isPlayer: boolean } {
    const isPlayer = this.isTurnFromPlayer(turn);
    let dist = 0;
    let pan = 0;
    let atten = 1.0;
    let cutoffHz = 18000;

    if (!isPlayer && turn.speakerHeroId && this.ctxRef) {
      dist = this.ctxRef.getHeroDist(turn.speakerHeroId);
      if (Number.isFinite(dist)) {
        // Realistic battlefield distance attenuation curve + subtle air-absorption lowpass!
        if (dist <= 7) {
          atten = 0.96;
          cutoffHz = 16500;
        } else if (dist <= 28) {
          const u = (dist - 7) / 21;
          atten = 0.96 - u * 0.48; // 0.96 -> 0.48
          cutoffHz = 16500 - u * 9300; // 16.5kHz -> 7.2kHz
        } else if (dist < VoiceDirector.MAX_NPC_AUDIBLE_DIST) {
          const u = (dist - 28) / (VoiceDirector.MAX_NPC_AUDIBLE_DIST - 28);
          atten = 0.56 - u * 0.24; // 0.56 -> 0.32 (clearly audible across courtyard!)
          cutoffHz = 8200 - u * 4000; // 8.2kHz -> 4.2kHz
        } else {
          atten = this.activePriority === VoicePriority.CRITICAL ? 0.68 : 0.28;
          cutoffHz = this.activePriority === VoicePriority.CRITICAL ? 9600 : 3800;
        }
      }
      if (this.ctxRef.getHeroPan) {
        pan = Math.max(-0.88, Math.min(0.88, this.ctxRef.getHeroPan(turn.speakerHeroId)));
      }
    }

    const vol = Math.max(0.04, Math.min(1.0, this.masterVolume * atten * (turn.volumeMult ?? 1.0)));
    if (this.spatialSource && this.spatialGain && this.spatialFilter && this.spatialCtx) {
      const now = this.spatialCtx.currentTime;
      this.spatialGain.gain.setTargetAtTime(vol, now, 0.03);
      this.spatialFilter.frequency.setTargetAtTime(cutoffHz, now, 0.04);
      if (this.spatialPanner) {
        this.spatialPanner.pan.setTargetAtTime(pan, now, 0.03);
      }
      if (this.audioEl) this.audioEl.volume = 1.0;
    } else if (this.audioEl) {
      this.audioEl.volume = vol;
    }
    return { gain: vol, dist, isPlayer };
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (m) this.stopAll();
  }

  isMuted(): boolean {
    return this.muted;
  }

  setVolume(v: number): void {
    this.masterVolume = Math.max(0, Math.min(1, v));
    if (this.activeTurn) {
      this.applySpatialParams(this.activeTurn);
    }
  }

  /** Toggle strictly player-only voiceover vs full multi-general 3D spatial battlefield voices. */
  setPlayerOnlyMode(only: boolean): void {
    this.playerOnlyMode = only;
    if (only && this.activeTurn && !this.isTurnFromPlayer(this.activeTurn)) {
      this.stopAll();
    }
  }

  isPlayerOnlyMode(): boolean {
    return this.playerOnlyMode;
  }

  /** Resume spatial AudioContext cleanly inside a user click/key gesture so MP3s are NEVER muted by autoplay policy. */
  unlock(): void {
    this.ensureSpatialGraph();
    if (this.spatialCtx && this.spatialCtx.state === 'suspended') {
      this.spatialCtx.resume().catch(() => {});
    }
  }

  /** One-click live voice audition for the pre-battle Hero & Voice Picker! */
  previewHeroVoice(heroId: string): { ok: boolean; clipId: string | null; speaker: string; zh: string } {
    if (!VOICED_HERO_IDS.has(heroId)) {
      return { ok: false, clipId: null, speaker: '', zh: '' };
    }
    this.unlock();
    const vid = heroId as VoicedHeroId;
    let clip: VoiceClipDef | null = null;
    if (vid === 'guanyu') {
      clip = this.pickRandom('prev_gy', [...GY_CLIPS.introGeneral, GY_CLIPS.introVsLubu, GY_CLIPS.skill[0]]);
    } else if (vid === 'zhaoyun') {
      clip = this.pickRandom('prev_zy', [...ZY_CLIPS.introSolo, ...ZY_CLIPS.introArmy, ZY_CLIPS.musou[0]]);
    } else if (vid === 'xiahoudun') {
      clip = this.pickRandom('prev_xhd', [...XHD_CLIPS.intro, XHD_CLIPS.phase2]);
    } else if (vid === 'xuchu') {
      clip = this.pickRandom('prev_xc', [...XC_CLIPS.intro, XC_CLIPS.phase3]);
    } else if (isNewVoicedHero(vid)) {
      const pack = NEW_HERO_PACKS[vid];
      const generic = [...pack.intro, ...pack.skill.slice(0, 4)].filter((c) => !c.requiresHero && !c.battleOnly);
      clip = this.pickRandom(`prev_${vid}`, generic.length > 0 ? generic : pack.intro);
    }
    if (!clip) return { ok: false, clipId: null, speaker: '', zh: '' };
    this.stopAll();
    this.ctxRef = null;
    this.activePriority = VoicePriority.CRITICAL;
    this.beginTurn({ clip, speakerHeroId: vid, volumeMult: 1.0 });
    return { ok: true, clipId: clip.id, speaker: clip.speaker, zh: clip.zh };
  }

  /** Reset all per-battle story/dialogue flags and stop active playback */
  resetForBattle(_battleId: string, activeHeroIds: string[] = []): void {
    this.stopAll();
    this.onceFired.clear();
    this.catCooldownUntil.clear();
    this.lastAmbientAt.clear();
    this.lastPairDialogueAt.clear();
    this.pairDialogueTimer = 6.2;
    this.simTime = 0;
    this.lastVoiceEndTime = -999;
    this.lastDialogueEndTime = -999;
    this.xhdEngageSec = 0;
    this.xcEngageSec = 0;
    this.lubuEngageSec = 0;
    this.xhdParryHits = 0;
    this.xcParryHits = 0;
    this.introScheduled = false;
    this.introTimer = 0;
    this.npcAmbientTimer = 3.8;

    // Warm browser cache strictly for whichever voiced characters are actually present in this battle!
    if (typeof window !== 'undefined') {
      const present = new Set(activeHeroIds);
      if (present.has('zhaoyun')) {
        for (const clip of [...ZY_CLIPS.introSolo, ...ZY_CLIPS.effort, ZY_CLIPS.hurtGrunt]) {
          this.preloadClip(clip, clip.dur < 0.7);
        }
      }
      if (present.has('guanyu')) {
        for (const clip of [...GY_CLIPS.introGeneral.slice(0, 2), ...GY_CLIPS.effort, ...GY_CLIPS.hurtGrunt]) {
          this.preloadClip(clip, clip.dur < 0.7);
        }
      }
      for (const hid of ['lubu', 'zhangfei', 'zhangliao', 'machao'] as const) {
        if (present.has(hid)) {
          for (const clip of NEW_HERO_PACKS[hid].intro.slice(0, 2)) {
            this.preloadClip(clip, false);
          }
        }
      }
    }
  }

  private preloadClip(clip: VoiceClipDef, full = false): void {
    // On mobile WebViews (iOS Safari / Bilibili Android App), skip eager bulk <audio> preload
    // to prevent exhausting limited hardware audio decoder slots & RAM; clips load on demand.
    if (this.mobileLazyMode) return;
    const key = `${clip.pack}/${clip.id}`;
    if (this.preloaded.has(key) || typeof Audio === 'undefined') return;
    this.preloaded.add(key);
    try {
      const a = new Audio();
      a.preload = full ? 'auto' : 'metadata';
      a.src = this.clipUrl(clip);
    } catch {
      /* ignore */
    }
  }

  private mobileLazyMode = false;

  /** Enable on-demand audio loading for mobile WebViews so memory stays lean. */
  public setMobileLazyMode(on: boolean): void {
    this.mobileLazyMode = on;
  }

  private clipUrl(clip: VoiceClipDef): string {
    return `${this.voiceRootUrl}${clip.pack}/${clip.id}.mp3`;
  }

  /** Schedule battle-start opening voiceover strictly for the player's own chosen character! */
  scheduleBattleStart(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid) return;
    this.introScheduled = true;
    this.introTimer = 1.25;
  }

  stopAll(): void {
    if (this.spatialSource) {
      try { this.spatialSource.disconnect(); } catch { /* ignore */ }
      this.spatialSource = null;
    }
    if (this.audioEl) {
      try {
        this.audioEl.onended = null;
        this.audioEl.onerror = null;
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {
        /* ignore */
      }
      this.audioEl = null;
    }
    this.queue.length = 0;
    this.activeTurn = null;
    this.activePriority = VoicePriority.NONE;
    this.activeRemain = 0;
    this.pauseRemain = 0;
    this.onSubtitle?.({ speaker: '赵云', zh: '', visible: false });
  }

  /**
   * v9.0 TRUE FISHER-YATES SHUFFLE-BAG (洗牌袋):
   * Deduplicates `list`, shuffles with priority to least-heard session clips, and deals every unique
   * voice line once before refilling — eliminating repetitive loops and surfacing ALL 425 curated clips!
   */
  private pickRandom(poolKey: string, list: VoiceClipDef[]): VoiceClipDef {
    if (list.length === 0) throw new Error(`Empty voice pool: ${poolKey}`);
    if (list.length === 1) {
      const only = list[0];
      this.clipPlayCounts.set(only.id, (this.clipPlayCounts.get(only.id) ?? 0) + 1);
      return only;
    }
    const byId = new Map<string, VoiceClipDef>();
    for (const c of list) byId.set(c.id, c);
    const unique = [...byId.values()];
    if (unique.length === 1) {
      const only = unique[0];
      this.clipPlayCounts.set(only.id, (this.clipPlayCounts.get(only.id) ?? 0) + 1);
      return only;
    }

    let bag = this.shuffleBags.get(poolKey);
    // Keep only ids valid for the current list
    if (bag) bag = bag.filter((id) => byId.has(id));
    if (!bag || bag.length === 0) {
      // Bucket by session play count, Fisher-Yates shuffle within each tier, rarest clips dealt FIRST!
      const prev = this.lastPickedId.get(poolKey);
      const tiers = new Map<number, string[]>();
      for (const c of unique) {
        const cnt = this.clipPlayCounts.get(c.id) ?? 0;
        let arr = tiers.get(cnt);
        if (!arr) { arr = []; tiers.set(cnt, arr); }
        arr.push(c.id);
      }
      const sortedCounts = [...tiers.keys()].sort((a, b) => a - b);
      const fresh: string[] = [];
      for (const cnt of sortedCounts) {
        const arr = tiers.get(cnt)!;
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
        }
        fresh.push(...arr);
      }
      // Never deal the exact same line back-to-back across bag refills
      if (fresh.length > 1 && fresh[0] === prev) {
        const swapIdx = 1 + Math.floor(Math.random() * (fresh.length - 1));
        const tmp = fresh[0]; fresh[0] = fresh[swapIdx]; fresh[swapIdx] = tmp;
      }
      bag = fresh;
    }
    const chosenId = bag.shift()!;
    this.shuffleBags.set(poolKey, bag);
    const chosen = byId.get(chosenId) ?? unique[0];
    this.lastPickedId.set(poolKey, chosen.id);
    this.clipPlayCounts.set(chosen.id, (this.clipPlayCounts.get(chosen.id) ?? 0) + 1);
    return chosen;
  }

  /** Pick a fitting dynamic dialogue opener or reply for ANY of the 7 voiced heroes! */
  private pickHeroDialogueLine(
    speaker: VoicedHeroId,
    partner: VoicedHeroId,
    ctx: VoiceContext,
    isReply: boolean
  ): VoiceClipDef | null {
    if (isNewVoicedHero(speaker)) {
      const pack = NEW_HERO_PACKS[speaker];
      const targeted = pack.banter.filter(
        (c) => c.requiresHero === partner && (!c.battleOnly || c.battleOnly === ctx.battleId)
      );
      if (targeted.length > 0) {
        return this.pickRandom(`dlg_${speaker}_to_${partner}`, targeted);
      }
      const generic = [...pack.banter, ...pack.army, ...(isReply ? pack.skill.slice(0, 6) : pack.intro)].filter(
        (c) => (!c.battleOnly || c.battleOnly === ctx.battleId) && (!c.requiresHero || this.isAudible(ctx, c.requiresHero))
      );
      return generic.length > 0 ? this.pickRandom(`dlg_${speaker}_gen`, generic) : null;
    }
    if (speaker === 'guanyu') {
      if (partner === 'lubu') {
        return this.pickRandom('dlg_gy_lubu', [GY_CLIPS.introVsLubu, ...GY_CLIPS.duelVsLubu]);
      }
      if (partner === 'zhangfei' || partner === 'zhaoyun') {
        return this.pickRandom(`dlg_gy_${partner}`, [GY_CLIPS.introWithBros, GY_CLIPS.armyCharge, ...GY_CLIPS.armyHold, ...GY_CLIPS.battleShout]);
      }
      return this.pickRandom('dlg_gy_gen', [...GY_CLIPS.duelGeneral, ...GY_CLIPS.battleShout, ...GY_CLIPS.introGeneral]);
    }
    if (speaker === 'zhaoyun') {
      if (partner === 'guanyu' || partner === 'zhangfei') {
        return this.pickRandom(`dlg_zy_${partner}`, [...ZY_CLIPS.introArmy, ...ZY_CLIPS.surroundedArmy, ...ZY_CLIPS.chargeShout]);
      }
      return this.pickRandom('dlg_zy_gen', [...ZY_CLIPS.introSolo, ...ZY_CLIPS.musou, ...ZY_CLIPS.surrounded]);
    }
    if (speaker === 'xiahoudun') {
      return this.pickRandom('dlg_xhd_gen', [...XHD_CLIPS.intro, ...XHD_CLIPS.command, XHD_CLIPS.phase2]);
    }
    if (speaker === 'xuchu') {
      return this.pickRandom('dlg_xc_gen', [...XC_CLIPS.intro, ...XC_CLIPS.skill, XC_CLIPS.phase3]);
    }
    return null;
  }

  private canFireCategory(cat: string, globalGapSec: number, priority: VoicePriority): boolean {
    if (this.muted) return false;
    if (this.activeTurn && priority <= this.activePriority) return false;
    if (priority < VoicePriority.DIALOGUE && this.simTime - this.lastVoiceEndTime < globalGapSec) return false;
    // Give 15s of breathing room between multi-turn dialogue arcs so battle kiai & parry/skill shouts shine!
    if (priority === VoicePriority.DIALOGUE && this.simTime - this.lastDialogueEndTime < 9.5) return false;
    const until = this.catCooldownUntil.get(cat) ?? -999;
    return this.simTime >= until;
  }

  private startSequence(
    turns: VoiceTurn[],
    priority: VoicePriority,
    cat?: string,
    catCooldownSec = 0,
    onceKey?: string
  ): boolean {
    if (this.muted || turns.length === 0) return false;
    if (onceKey && this.onceFired.has(onceKey)) return false;
    // In strictly player-only voice mode, suppress NPC-initiated speech cleanly
    const filtered = this.playerOnlyMode
      ? turns.filter((t) => this.isTurnFromPlayer(t))
      : turns;
    if (filtered.length === 0) return false;
    if (this.activeTurn && priority <= this.activePriority) {
      // Queue dramatic boss entrances / milestones seamlessly behind active line instead of dropping them!
      if (priority >= VoicePriority.MILESTONE && this.queue.length === 0) {
        if (onceKey) this.onceFired.add(onceKey);
        if (cat && catCooldownSec > 0) this.catCooldownUntil.set(cat, this.simTime + catCooldownSec);
        this.queue.push(...filtered.slice(0, 2));
        return true;
      }
      return false;
    }

    if (this.activeTurn && priority > this.activePriority) {
      // Interrupt lower-priority line cleanly
      this.stopAll();
    }
    if (onceKey) this.onceFired.add(onceKey);
    if (cat && catCooldownSec > 0) {
      this.catCooldownUntil.set(cat, this.simTime + catCooldownSec);
    }
    this.activePriority = priority;
    this.queue = filtered.slice(1);
    this.beginTurn(filtered[0]);
    return true;
  }

  private beginTurn(turn: VoiceTurn): void {
    const isPlayer = this.isTurnFromPlayer(turn);
    // Abort dead NPC mid-dialogue line
    if (
      this.activePriority === VoicePriority.DIALOGUE &&
      turn.speakerHeroId &&
      !isPlayer &&
      this.ctxRef &&
      !this.ctxRef.isHeroAlive(turn.speakerHeroId)
    ) {
      this.finishSequence();
      return;
    }
    // Distance gate: drop non-critical NPC voices beyond MAX_NPC_AUDIBLE_DIST so distant fights don't clutter HUD!
    if (
      !isPlayer &&
      turn.speakerHeroId &&
      this.ctxRef &&
      this.activePriority < VoicePriority.CRITICAL
    ) {
      const d = this.ctxRef.getHeroDist(turn.speakerHeroId);
      if (!Number.isFinite(d) || d > VoiceDirector.MAX_NPC_AUDIBLE_DIST) {
        this.finishSequence();
        return;
      }
    }

    this.activeTurn = turn;
    this.activeRemain = Math.max(0.42, turn.clip.dur + 0.16);
    this.pauseRemain = turn.pauseAfter ?? 0.25;
    this.playedCount++;
    this.lastPlayedIds.push(turn.clip.id);
    if (this.lastPlayedIds.length > 24) this.lastPlayedIds.shift();

    const distRaw = !isPlayer && turn.speakerHeroId && this.ctxRef ? this.ctxRef.getHeroDist(turn.speakerHeroId) : 0;
    const distMeters = !isPlayer && Number.isFinite(distRaw) ? Math.round(distRaw) : 0;

    if (turn.hideSubtitle) {
      this.onSubtitle?.({ speaker: turn.clip.speaker, speakerHeroId: turn.speakerHeroId, zh: '', visible: false });
    } else {
      const panVal = !isPlayer && turn.speakerHeroId && this.ctxRef?.getHeroPan
        ? this.ctxRef.getHeroPan(turn.speakerHeroId)
        : 0;
      this.onSubtitle?.({
        speaker: turn.clip.speaker,
        speakerHeroId: turn.speakerHeroId,
        zh: turn.clip.zh,
        visible: true,
        distMeters: !isPlayer && distMeters >= 1 ? distMeters : undefined,
        isPlayer,
        pan: panVal,
      });
    }

    if (typeof Audio === 'undefined') return;
    try {
      if (this.spatialSource) {
        try { this.spatialSource.disconnect(); } catch { /* ignore */ }
        this.spatialSource = null;
      }
      const a = new Audio(this.clipUrl(turn.clip));
      this.audioEl = a;
      // CRITICAL autoplay safeguard: ONLY route <audio> into Web Audio spatial graph when AudioContext
      // is actually 'running' — NEVER trap an audio clip inside a 'suspended' AudioContext (which silences it)!
      if (this.ensureSpatialGraph() && this.spatialCtx && this.spatialFilter && this.spatialCtx.state === 'running') {
        try {
          const src = this.spatialCtx.createMediaElementSource(a);
          src.connect(this.spatialFilter);
          this.spatialSource = src;
        } catch {
          this.spatialSource = null;
        }
      }
      this.applySpatialParams(turn);
      a.onended = () => {
        if (this.audioEl === a) {
          this.audioEl = null;
          if (this.spatialSource) {
            try { this.spatialSource.disconnect(); } catch { /* ignore */ }
            this.spatialSource = null;
          }
          this.activeRemain = 0;
        }
      };
      a.onerror = () => {
        if (this.audioEl === a) {
          this.audioEl = null;
          if (this.spatialSource) {
            try { this.spatialSource.disconnect(); } catch { /* ignore */ }
            this.spatialSource = null;
          }
        }
      };
      const p = a.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (this.audioEl === a) this.audioEl = null;
        });
      }
    } catch {
      /* ignore */
    }
  }

  private finishSequence(): void {
    const wasDialogue = this.activePriority === VoicePriority.DIALOGUE;
    this.activeTurn = null;
    this.activePriority = VoicePriority.NONE;
    this.activeRemain = 0;
    this.pauseRemain = 0;
    this.queue.length = 0;
    this.lastVoiceEndTime = this.simTime;
    if (wasDialogue) this.lastDialogueEndTime = this.simTime;
    this.onSubtitle?.({ speaker: '赵云', zh: '', visible: false });
  }

  /** Lightweight playback-only stepper (keeps closing defeat/victory dialogue advancing on outcome screen!) */
  tickPlayback(dt: number): void {
    this.simTime += dt;
    if (!this.activeTurn) return;
    if (this.activeRemain > 0) {
      this.activeRemain -= dt;
    } else if (this.queue.length > 0) {
      if (this.pauseRemain > 0) {
        this.pauseRemain -= dt;
      } else {
        this.beginTurn(this.queue.shift()!);
      }
    } else {
      this.finishSequence();
    }
  }

  /** Advance active playback timer, spatial 3D panning/attenuation, dialogue arcs & NPC battle shouts */
  update(
    dt: number,
    ctx: VoiceContext,
    nearbyFoeCount: number,
    xhdHpRatio: number | null,
    xcHpRatio: number | null
  ): void {
    this.ctxRef = ctx;
    this.simTime += dt;
    const pVid = this.getPlayerVoiceId(ctx);
    const hasLubu = this.hasHero(ctx, 'lubu');
    const hasZhangFei = this.hasHero(ctx, 'zhangfei');

    // 1. Opening intro line — strictly driven by player's selected character (or nearest voiced ally if player has no pack yet!)
    if (this.introScheduled) {
      this.introTimer -= dt;
      if (this.introTimer <= 0) {
        this.introScheduled = false;
        let introSpeaker: VoicedHeroId | null = pVid;
        if (!introSpeaker) {
          let bestD = 40;
          for (const hid of ['guanyu', 'zhaoyun', 'zhangfei', 'zhangliao', 'lubu', 'machao'] as VoicedHeroId[]) {
            if (!ctx.isHeroAlive(hid)) continue;
            const d = ctx.getHeroDist(hid);
            if (d < bestD) {
              bestD = d;
              introSpeaker = hid;
            }
          }
        }
        if (introSpeaker === 'zhaoyun') {
          const pool =
            ctx.isSolo || ctx.allyAlive <= 20
              ? ZY_CLIPS.introSolo
              : [...ZY_CLIPS.introSolo, ...ZY_CLIPS.introArmy];
          const clip = this.pickRandom('zy_intro', pool);
          this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_intro', 999, 'battle_intro');
        } else if (introSpeaker === 'guanyu') {
          const pool = [...GY_CLIPS.introGeneral];
          if (hasLubu) pool.push(GY_CLIPS.introVsLubu, GY_CLIPS.introVsLubu);
          if (hasZhangFei && !ctx.isSolo) pool.push(GY_CLIPS.introWithBros);
          const clip = this.pickRandom('gy_intro', pool);
          this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.MILESTONE, 'gy_intro', 999, 'battle_intro');
        } else if (introSpeaker === 'xiahoudun') {
          const clip = this.pickRandom('xhd_intro_p', XHD_CLIPS.intro);
          this.startSequence([{ clip, speakerHeroId: 'xiahoudun' }], VoicePriority.MILESTONE, 'xhd_intro_p', 999, 'battle_intro');
        } else if (introSpeaker === 'xuchu') {
          const clip = this.pickRandom('xc_intro_p', XC_CLIPS.intro);
          this.startSequence([{ clip, speakerHeroId: 'xuchu' }], VoicePriority.MILESTONE, 'xc_intro_p', 999, 'battle_intro');
        } else if (introSpeaker && isNewVoicedHero(introSpeaker)) {
          const clip = this.pickNewHeroClip(introSpeaker, 'intro', ctx);
          if (clip) {
            this.startSequence([{ clip, speakerHeroId: introSpeaker }], VoicePriority.MILESTONE, `${introSpeaker}_intro`, 999, 'battle_intro');
          }
        }
      }
    }

    // 2. Step active turn / queue + live 3D spatial stereo panning & distance rolloff!
    if (this.activeTurn) {
      this.applySpatialParams(this.activeTurn);
      if (this.activeRemain > 0) {
        this.activeRemain -= dt;
      } else if (this.queue.length > 0) {
        if (this.pauseRemain > 0) {
          this.pauseRemain -= dt;
        } else {
          const next = this.queue.shift()!;
          this.beginTurn(next);
        }
      } else {
        this.finishSequence();
      }
      return;
    }

    // 3. Scripted proximity / duration officer dialogue arcs (ONLY when Zhao Yun himself is fighting Xiahou Dun / Xu Chu!)
    const isChangban = ctx.battleId === 'changban';
    const isPlayerZhaoYun = pVid === 'zhaoyun';
    if (isPlayerZhaoYun && isChangban) {
      // ── 许褚 Hidden Duel Dialogue Arc (Acts 1–2 outer battlefield!) ──
      if (xcHpRatio !== null && ctx.isHeroAlive('xuchu')) {
        const dXc = ctx.getHeroDist('xuchu');
        if (dXc < 22) {
          this.xcEngageSec += dt;
          if (!this.onceFired.has('dlg_xc_intro') && dXc < 18 && this.simTime > 4.5) {
            if (this.canFireCategory('dlg_xc', 4, VoicePriority.DIALOGUE)) {
              this.startSequence(DIALOGUE_ARCS.xc_intro, VoicePriority.DIALOGUE, 'dlg_xc', 16, 'dlg_xc_intro');
              return;
            }
          } else if (
            this.onceFired.has('dlg_xc_intro') &&
            !this.onceFired.has('dlg_xc_secret') &&
            (xcHpRatio <= 0.78 || this.xcEngageSec >= 13)
          ) {
            if (this.canFireCategory('dlg_xc', 4, VoicePriority.DIALOGUE)) {
              this.startSequence(DIALOGUE_ARCS.xc_secret, VoicePriority.DIALOGUE, 'dlg_xc', 16, 'dlg_xc_secret');
              return;
            }
          } else if (
            this.onceFired.has('dlg_xc_secret') &&
            !this.onceFired.has('dlg_xc_heated') &&
            (xcHpRatio <= 0.48 || this.xcEngageSec >= 27)
          ) {
            if (this.canFireCategory('dlg_xc', 4, VoicePriority.DIALOGUE)) {
              this.startSequence(DIALOGUE_ARCS.xc_heated, VoicePriority.DIALOGUE, 'dlg_xc', 16, 'dlg_xc_heated');
              return;
            }
          }
        }
      }

      // ── 夏侯惇 Supreme Boss Dialogue Arc (Act 4 or close confrontation!) ──
      if (xhdHpRatio !== null && ctx.isHeroAlive('xiahoudun')) {
        const dXhd = ctx.getHeroDist('xiahoudun');
        if (dXhd < 24) {
          this.xhdEngageSec += dt;
          if (!this.onceFired.has('dlg_xhd_intro') && dXhd < 20) {
            if (this.canFireCategory('dlg_xhd', 4, VoicePriority.DIALOGUE)) {
              this.startSequence(DIALOGUE_ARCS.xhd_intro, VoicePriority.DIALOGUE, 'dlg_xhd', 16, 'dlg_xhd_intro');
              return;
            }
          } else if (
            this.onceFired.has('dlg_xhd_intro') &&
            !this.onceFired.has('dlg_xhd_secret') &&
            (xhdHpRatio <= 0.78 || this.xhdEngageSec >= 14)
          ) {
            if (this.canFireCategory('dlg_xhd', 4, VoicePriority.DIALOGUE)) {
              this.startSequence(DIALOGUE_ARCS.xhd_secret, VoicePriority.DIALOGUE, 'dlg_xhd', 16, 'dlg_xhd_secret');
              return;
            }
          } else if (
            this.onceFired.has('dlg_xhd_secret') &&
            !this.onceFired.has('dlg_xhd_heated') &&
            (xhdHpRatio <= 0.54 || this.xhdEngageSec >= 28)
          ) {
            if (this.canFireCategory('dlg_xhd', 4, VoicePriority.DIALOGUE)) {
              this.startSequence(DIALOGUE_ARCS.xhd_heated, VoicePriority.DIALOGUE, 'dlg_xhd', 16, 'dlg_xhd_heated');
              return;
            }
          } else if (
            this.onceFired.has('dlg_xhd_intro') &&
            !this.onceFired.has('dlg_xhd_low') &&
            xhdHpRatio <= 0.32
          ) {
            if (this.canFireCategory('dlg_xhd', 2, VoicePriority.DIALOGUE)) {
              this.startSequence(DIALOGUE_ARCS.xhd_low_hp, VoicePriority.DIALOGUE, 'dlg_xhd', 14, 'dlg_xhd_low');
              return;
            }
          }
        }
      }
    } else if (!isPlayerZhaoYun) {
      // Non-Zhao-Yun player encountering Xu Chu or Xiahou Dun -> those NPC bosses still greet with their own solo intro!
      if (xcHpRatio !== null && ctx.isHeroAlive('xuchu') && ctx.getHeroDist('xuchu') < 20 && !this.onceFired.has('xc_solo_intro') && this.simTime > 4) {
        if (this.canFireCategory('xc_solo', 4, VoicePriority.MILESTONE)) {
          const clip = this.pickRandom('xc_solo', XC_CLIPS.intro);
          this.startSequence([{ clip, speakerHeroId: 'xuchu' }], VoicePriority.MILESTONE, 'xc_solo', 24, 'xc_solo_intro');
          return;
        }
      }
      if (xhdHpRatio !== null && ctx.isHeroAlive('xiahoudun') && ctx.getHeroDist('xiahoudun') < 22 && !this.onceFired.has('xhd_solo_intro') && this.simTime > 4) {
        if (this.canFireCategory('xhd_solo', 4, VoicePriority.MILESTONE)) {
          const clip = this.pickRandom('xhd_solo', XHD_CLIPS.intro);
          this.startSequence([{ clip, speakerHeroId: 'xiahoudun' }], VoicePriority.MILESTONE, 'xhd_solo', 24, 'xhd_solo_intro');
          return;
        }
      }
    }

    // 3b. Remove artificial wall-piercing shouts! Strict body-locked Guan Yu <-> Lu Bu rivalry
    // ONLY fires when BOTH physical 3D bodies are deployed, unobstructed by closed gates, and close!
    if (this.isAudible(ctx, 'lubu') && this.isAudible(ctx, 'guanyu')) {
      const dLubu = ctx.getHeroDist('lubu');
      const dGy = ctx.getHeroDist('guanyu');
      const pairD = ctx.getHeroPairDist ? ctx.getHeroPairDist('lubu', 'guanyu') : Math.max(dLubu, dGy);
      if (dLubu < 34 && dGy < 38 && pairD < 28) {
        this.lubuEngageSec += dt;
        if (!this.onceFired.has('gy_vs_lubu_1') && this.simTime > 3.5) {
          if (this.canFireCategory('gy_lubu', 1.5, VoicePriority.DIALOGUE)) {
            const lbReply = this.pickHeroDialogueLine('lubu', 'guanyu', ctx, true);
            const gyFollow = this.pickRandom('gy_lubu_duel', GY_CLIPS.duelVsLubu);
            const seq: VoiceTurn[] = [{ clip: GY_CLIPS.introVsLubu, speakerHeroId: 'guanyu', pauseAfter: 0.26 }];
            if (lbReply) seq.push({ clip: lbReply, speakerHeroId: 'lubu', pauseAfter: 0.28, volumeMult: 0.98 });
            if (gyFollow && gyFollow.id !== GY_CLIPS.introVsLubu.id) {
              seq.push({ clip: gyFollow, speakerHeroId: 'guanyu', volumeMult: 0.96 });
            }
            this.lastPairDialogueAt.set('guanyu|lubu', this.simTime);
            this.startSequence(seq, VoicePriority.DIALOGUE, 'gy_lubu', 16, 'gy_vs_lubu_1');
            return;
          }
        } else if (this.onceFired.has('gy_vs_lubu_1') && !this.onceFired.has('gy_vs_lubu_2') && this.lubuEngageSec >= 11) {
          if (this.canFireCategory('gy_lubu', 1.8, VoicePriority.DIALOGUE)) {
            const lbLine = this.pickHeroDialogueLine('lubu', 'guanyu', ctx, false);
            const gyLine = this.pickHeroDialogueLine('guanyu', 'lubu', ctx, true);
            const seq: VoiceTurn[] = [];
            if (lbLine) seq.push({ clip: lbLine, speakerHeroId: 'lubu', pauseAfter: 0.26 });
            if (gyLine) seq.push({ clip: gyLine, speakerHeroId: 'guanyu' });
            if (seq.length > 0) {
              this.lastPairDialogueAt.set('guanyu|lubu', this.simTime);
              this.startSequence(seq, VoicePriority.DIALOGUE, 'gy_lubu', 16, 'gy_vs_lubu_2');
              return;
            }
          }
        }
      }
    }

    // 3c. Dynamic Multi-Turn Inter-Hero Dialogue Matrix (会互相真正对话!)
    // Triggers organic 2-turn exchanges between ANY pair of physically present, unobstructed voiced heroes
    // standing near each other (Player <-> Ally, Player <-> Foe, Ally <-> Ally, Ally <-> Foe)!
    this.pairDialogueTimer -= dt;
    if (!this.playerOnlyMode && this.pairDialogueTimer <= 0 && this.simTime > 5.5) {
      this.pairDialogueTimer = 7.5 + Math.random() * 4.5;
      const presentHeroes = (['guanyu', 'zhangfei', 'zhaoyun', 'lubu', 'zhangliao', 'xiahoudun', 'xuchu', 'machao'] as VoicedHeroId[]).filter(
        (hid) => this.isAudible(ctx, hid) && ctx.getHeroDist(hid) < 36
      );
      if (presentHeroes.length >= 2 && this.canFireCategory('pair_dialogue', 1.8, VoicePriority.DIALOGUE)) {
        const pairs: Array<{ a: VoicedHeroId; b: VoicedHeroId; key: string; lastAt: number; pairDist: number }> = [];
        for (let i = 0; i < presentHeroes.length; i++) {
          for (let j = i + 1; j < presentHeroes.length; j++) {
            const a = presentHeroes[i];
            const b = presentHeroes[j];
            const pd = ctx.getHeroPairDist
              ? ctx.getHeroPairDist(a, b)
              : Math.abs(ctx.getHeroDist(a) - ctx.getHeroDist(b)) + 4;
            if (pd > 28) continue;
            const key = a < b ? `${a}|${b}` : `${b}|${a}`;
            const lastAt = this.lastPairDialogueAt.get(key) ?? -999;
            if (this.simTime - lastAt < 22) continue;
            pairs.push({ a, b, key, lastAt, pairDist: pd });
          }
        }
        // Round-robin least-recently-spoken hero pair first so every duo chats!
        pairs.sort((x, y) => (x.lastAt - y.lastAt) || (x.pairDist - y.pairDist));
        const pick = pairs[0];
        if (pick) {
          // Flip initiator roughly half the time for natural variety
          const [first, second] = Math.random() < 0.5 ? [pick.a, pick.b] : [pick.b, pick.a];
          const c1 = this.pickHeroDialogueLine(first, second, ctx, false);
          const c2 = this.pickHeroDialogueLine(second, first, ctx, true);
          if (c1 && c2) {
            this.lastPairDialogueAt.set(pick.key, this.simTime);
            this.lastAmbientAt.set(first, this.simTime);
            this.lastAmbientAt.set(second, this.simTime);
            this.startSequence(
              [
                { clip: c1, speakerHeroId: first, pauseAfter: 0.28, volumeMult: 0.96 },
                { clip: c2, speakerHeroId: second, volumeMult: 0.96 },
              ],
              VoicePriority.DIALOGUE,
              'pair_dialogue',
              11.0
            );
            return;
          }
        }
      }
    }

    // 3d. Proximity first-encounter greeting — STRICTLY requires physical line/side-of-gate presence!
    if (!this.playerOnlyMode && this.simTime > 3.5) {
      for (const hid of ['lubu', 'zhangliao', 'zhangfei', 'machao'] as const) {
        if (hid === ctx.playerHeroId || !this.isAudible(ctx, hid)) continue;
        const onceKey = `enc_intro_${hid}`;
        if (this.onceFired.has(onceKey)) continue;
        const d = ctx.getHeroDist(hid);
        if (d < 28 && this.canFireCategory(`enc_${hid}`, 1.2, VoicePriority.MILESTONE)) {
          const clip = this.pickNewHeroClip(hid, 'intro', ctx, ctx.playerHeroId) ?? this.pickNewHeroClip(hid, 'banter', ctx, ctx.playerHeroId);
          if (clip) {
            this.lastAmbientAt.set(hid, this.simTime);
            this.startSequence([{ clip, speakerHeroId: hid, volumeMult: 0.96 }], VoicePriority.MILESTONE, `enc_${hid}`, 14, onceKey);
            return;
          }
        }
      }
    }

    // 4. "Surrounded by Horde" shout (strictly uses player's own hero voice — supports all 7 voiced heroes!)
    if (nearbyFoeCount >= 5 && this.simTime > 5.5) {
      if (pVid === 'zhaoyun' && this.canFireCategory('zy_surrounded', 2.0, VoicePriority.MILESTONE)) {
        const pool =
          !ctx.isSolo && ctx.allyAlive >= 40
            ? [...ZY_CLIPS.surrounded, ...ZY_CLIPS.surroundedArmy]
            : ZY_CLIPS.surrounded;
        const clip = this.pickRandom('zy_surr', pool);
        this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_surrounded', 18.0);
        return;
      }
      if (pVid === 'guanyu' && this.canFireCategory('gy_surrounded', 2.0, VoicePriority.MILESTONE)) {
        const pool =
          !ctx.isSolo && ctx.allyAlive >= 25
            ? [...GY_CLIPS.battleShout, ...GY_CLIPS.armyHold, GY_CLIPS.armyCavWarn]
            : GY_CLIPS.battleShout;
        const clip = this.pickRandom('gy_surr', pool);
        this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.MILESTONE, 'gy_surrounded', 18.0);
        return;
      }
      if (pVid && isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_surrounded`, 2.0, VoicePriority.MILESTONE)) {
        const clip = this.pickNewHeroClip(pVid, 'army', ctx) ?? this.pickNewHeroClip(pVid, 'skill', ctx);
        if (clip) {
          this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.MILESTONE, `${pVid}_surrounded`, 18.0);
          return;
        }
      }
    }

    // 5. Round-robin spatial ambient battlefield calls & inter-hero lore banter (zero nearest-NPC starvation!)
    this.npcAmbientTimer -= dt;
    if (!this.playerOnlyMode && this.npcAmbientTimer <= 0 && this.simTime > 4.2) {
      this.npcAmbientTimer = 4.0 + Math.random() * 2.8;
      const candidates: Array<{ id: VoicedHeroId; dist: number; lastAt: number }> = [];
      for (const hid of ['lubu', 'zhangliao', 'guanyu', 'zhaoyun', 'zhangfei', 'xiahoudun', 'xuchu', 'machao'] as VoicedHeroId[]) {
        if (hid === ctx.playerHeroId) continue;
        if (!this.isAudible(ctx, hid)) continue;
        const d = ctx.getHeroDist(hid);
        if (d < 44) {
          candidates.push({ id: hid, dist: d, lastAt: this.lastAmbientAt.get(hid) ?? -999 });
        }
      }
      // Prioritize whoever has spoken LEAST recently so Zhao Yun, Zhang Fei, Guan Yu, Zhang Liao & Lu Bu ALL take turns!
      candidates.sort((a, b) => (a.lastAt - b.lastAt) || (a.dist - b.dist));
      const chosen = candidates.find((c) => this.canFireCategory(`npc_amb_${c.id}`, 1.4, VoicePriority.REACTION));
      if (chosen) {
        this.lastAmbientAt.set(chosen.id, this.simTime);
        if (chosen.id === 'guanyu') {
          const pool = [
            ...GY_CLIPS.battleShout,
            GY_CLIPS.armyCharge,
            ...GY_CLIPS.armyHold,
            ...(hasLubu ? GY_CLIPS.duelVsLubu : []),
          ];
          const clip = this.pickRandom('npc_gy_amb', pool);
          this.startSequence([{ clip, speakerHeroId: 'guanyu', volumeMult: 0.94 }], VoicePriority.REACTION, 'npc_amb_guanyu', 10.5);
        } else if (chosen.id === 'zhaoyun') {
          const pool = [...ZY_CLIPS.introArmy, ...ZY_CLIPS.chargeShout, ...ZY_CLIPS.surrounded];
          const clip = this.pickRandom('npc_zy_amb', pool);
          this.startSequence([{ clip, speakerHeroId: 'zhaoyun', volumeMult: 0.94 }], VoicePriority.REACTION, 'npc_amb_zhaoyun', 10.5);
        } else if (chosen.id === 'xiahoudun') {
          const clip = this.pickRandom('npc_xhd_amb', XHD_CLIPS.command);
          this.startSequence([{ clip, speakerHeroId: 'xiahoudun', volumeMult: 0.94 }], VoicePriority.REACTION, 'npc_amb_xiahoudun', 11.5);
        } else if (chosen.id === 'xuchu') {
          const clip = this.pickRandom('npc_xc_amb', XC_CLIPS.skill);
          this.startSequence([{ clip, speakerHeroId: 'xuchu', volumeMult: 0.94 }], VoicePriority.REACTION, 'npc_amb_xuchu', 11.5);
        } else if (isNewVoicedHero(chosen.id)) {
          const focus = chosen.dist < 30 ? ctx.playerHeroId : null;
          const clip = this.pickNewHeroClip(chosen.id, Math.random() < 0.52 ? 'banter' : 'army', ctx, focus);
          if (clip) {
            this.startSequence([{ clip, speakerHeroId: chosen.id, volumeMult: 0.96 }], VoicePriority.REACTION, `npc_amb_${chosen.id}`, 10.5);
          }
        }
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // Gameplay Event Hooks (strictly character-bound + 3D spatialized!)
  // ═══════════════════════════════════════════════════════════════════════

  /** Called when player parries a strike (restrained: crisp spacing, never back-to-back spam) */
  onPlayerParry(attackerHeroId: string | null, parryStreak: number, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted) return;
    const pVid = this.getPlayerVoiceId(ctx);

    // Special 2-parry streak signature dialogues when Zhao Yun faces Xiahou Dun / Xu Chu at Changban (ONCE per battle!)
    if (pVid === 'zhaoyun' && ctx.battleId === 'changban') {
      if (attackerHeroId === 'xiahoudun') {
        this.xhdParryHits++;
        if (this.xhdParryHits >= 2 && !this.onceFired.has('dlg_xhd_parry')) {
          if (this.canFireCategory('dlg_xhd_parry_c', 2.0, VoicePriority.DIALOGUE)) {
            this.startSequence(DIALOGUE_ARCS.xhd_parry_streak, VoicePriority.DIALOGUE, 'dlg_xhd', 12, 'dlg_xhd_parry');
            return;
          }
        }
      } else if (attackerHeroId === 'xuchu') {
        this.xcParryHits++;
        if (this.xcParryHits >= 2 && !this.onceFired.has('dlg_xc_parry')) {
          if (this.canFireCategory('dlg_xc_parry_c', 2.0, VoicePriority.DIALOGUE)) {
            this.startSequence(DIALOGUE_ARCS.xc_parry_streak, VoicePriority.DIALOGUE, 'dlg_xc', 12, 'dlg_xc_parry');
            return;
          }
        }
      }
    }

    // Restrained boss reaction when parried by player
    if (attackerHeroId === 'xiahoudun' && Math.random() < 0.48) {
      if (this.canFireCategory('xhd_parried', 4.2, VoicePriority.REACTION)) {
        const clip = this.pickRandom('xhd_parried', XHD_CLIPS.parried);
        this.startSequence([{ clip, speakerHeroId: 'xiahoudun' }], VoicePriority.REACTION, 'xhd_parried', 13.0);
        return;
      }
    }

    // Player's own parry remark (strictly their selected character!)
    const chance = attackerHeroId ? (parryStreak >= 2 ? 0.56 : 0.36) : parryStreak >= 3 ? 0.40 : 0;
    if (chance <= 0 || Math.random() > chance) return;
    if (pVid === 'zhaoyun' && this.canFireCategory('zy_parry', 3.8, VoicePriority.REACTION)) {
      const clip = this.pickRandom('zy_parry', ZY_CLIPS.parry);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.REACTION, 'zy_parry', 9.5);
    } else if (pVid === 'guanyu' && this.canFireCategory('gy_parry', 3.6, VoicePriority.REACTION)) {
      const clip = Math.random() < 0.16 ? GY_CLIPS.parryGrunt : this.pickRandom('gy_parry', GY_CLIPS.parry);
      this.startSequence(
        [{ clip, speakerHeroId: 'guanyu', hideSubtitle: clip.id === 'gy_parry_grunt' }],
        VoicePriority.REACTION,
        'gy_parry',
        9.0
      );
    } else if (pVid && isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_parry`, 3.4, VoicePriority.REACTION)) {
      const clip = this.pickNewHeroClip(pVid, 'parry', ctx, attackerHeroId);
      if (clip) this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.REACTION, `${pVid}_parry`, 8.5);
    }
  }

  /** Called when player wins an A2 Blade-Lock Clash (拼刀角力压制胜出!) */
  onPlayerClashWin(ctx: VoiceContext, opponentHeroId?: string | null): void {
    this.ctxRef = ctx;
    if (this.muted) return;
    const pVid = this.getPlayerVoiceId(ctx);
    if (pVid === 'guanyu') {
      const pool = opponentHeroId === 'lubu' ? [...GY_CLIPS.duelVsLubu, GY_CLIPS.parry[4], GY_CLIPS.parry[3]] : [GY_CLIPS.parry[3], GY_CLIPS.parry[4], GY_CLIPS.skill[2]];
      const clip = this.pickRandom('gy_clash', pool);
      this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.MILESTONE, 'gy_clash', 6.0);
    } else if (pVid === 'zhaoyun') {
      const clip = this.pickRandom('zy_clash', [ZY_CLIPS.parry[2], ZY_CLIPS.exec[0], ZY_CLIPS.musou[1]]);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_clash', 6.0);
    } else if (pVid && isNewVoicedHero(pVid)) {
      const clip = this.pickNewHeroClip(pVid, 'parry', ctx, opponentHeroId) ?? this.pickNewHeroClip(pVid, 'skill', ctx);
      if (clip) this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.MILESTONE, `${pVid}_clash`, 5.5);
    }
  }

  /** Called when player ACTUALLY takes HP damage */
  onPlayerHurt(dmg: number, hpAfter: number, maxHp: number, ctx: VoiceContext, attackerHeroId?: string | null): boolean {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid || this.muted || hpAfter <= 0) return false;
    const ratio = hpAfter / Math.max(1, maxHp);

    if (pVid === 'zhaoyun') {
      if (ratio <= 0.40 && this.canFireCategory('zy_hurt_low', 4.0, VoicePriority.MILESTONE)) {
        const pool =
          ctx.battleId === 'changban' && !this.onceFired.has('zy_cb_low')
            ? [ZY_CLIPS.cbResolve[0], ...ZY_CLIPS.hurtLow]
            : ZY_CLIPS.hurtLow;
        const clip = this.pickRandom('zy_hurt_low', pool);
        if (clip.id === 'zy_cb_05') this.onceFired.add('zy_cb_low');
        return this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_hurt_low', 26.0);
      }
      if (dmg >= maxHp * 0.10 && Math.random() < 0.50 && this.canFireCategory('zy_hurt_heavy', 4.2, VoicePriority.REACTION)) {
        const clip = this.pickRandom('zy_hurt_heavy', ZY_CLIPS.hurtHeavy);
        return this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.REACTION, 'zy_hurt_heavy', 12.0);
      }
      if (dmg >= 6 && Math.random() < 0.36 && this.canFireCategory('zy_hurt_grunt', 1.2, VoicePriority.EFFORT)) {
        return this.startSequence(
          [{ clip: ZY_CLIPS.hurtGrunt, speakerHeroId: 'zhaoyun', volumeMult: 0.85, hideSubtitle: true }],
          VoicePriority.EFFORT,
          'zy_hurt_grunt',
          4.2
        );
      }
      return false;
    }

    if (pVid === 'guanyu') {
      if (ratio <= 0.40 && this.canFireCategory('gy_hurt_low', 4.0, VoicePriority.MILESTONE)) {
        const pool = [...GY_CLIPS.hurtLow];
        if (this.hasHero(ctx, 'zhangfei')) pool.push(GY_CLIPS.hurtLowBros);
        if (attackerHeroId === 'lubu' || this.hasHero(ctx, 'lubu')) pool.push(GY_CLIPS.hurtLowVsLubu);
        const clip = this.pickRandom('gy_hurt_low', pool);
        return this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.MILESTONE, 'gy_hurt_low', 24.0);
      }
      if (dmg >= maxHp * 0.10 && Math.random() < 0.52 && this.canFireCategory('gy_hurt_heavy', 4.0, VoicePriority.REACTION)) {
        const pool = attackerHeroId === 'lubu' ? [GY_CLIPS.hurtVsLubu, ...GY_CLIPS.hurtHeavy] : GY_CLIPS.hurtHeavy;
        const clip = this.pickRandom('gy_hurt_heavy', pool);
        return this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.REACTION, 'gy_hurt_heavy', 11.5);
      }
      if (dmg >= 6 && Math.random() < 0.38 && this.canFireCategory('gy_hurt_grunt', 1.2, VoicePriority.EFFORT)) {
        const clip = this.pickRandom('gy_hurt_grunt', GY_CLIPS.hurtGrunt);
        return this.startSequence(
          [{ clip, speakerHeroId: 'guanyu', volumeMult: 0.85, hideSubtitle: true }],
          VoicePriority.EFFORT,
          'gy_hurt_grunt',
          4.0
        );
      }
    }
    if (isNewVoicedHero(pVid)) {
      if (ratio <= 0.38 && this.canFireCategory(`${pVid}_hurt_low`, 4.0, VoicePriority.MILESTONE)) {
        const clip = this.pickNewHeroClip(pVid, 'lowhp', ctx, attackerHeroId);
        if (clip) return this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.MILESTONE, `${pVid}_hurt_low`, 22.0);
      }
      if (dmg >= maxHp * 0.09 && Math.random() < 0.50 && this.canFireCategory(`${pVid}_hurt`, 3.8, VoicePriority.REACTION)) {
        const clip = this.pickNewHeroClip(pVid, 'hurt', ctx, attackerHeroId);
        if (clip) return this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.REACTION, `${pVid}_hurt`, 11.0);
      }
    }
    return false;
  }

  /** Called when player kills increase */
  onPlayerKillMilestone(kills: number, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted) return;
    const pVid = this.getPlayerVoiceId(ctx);

    // Xiahou Dun distant battlefield pressure commands ONLY when Xiahou Dun is alive as an enemy!
    if (ctx.playerHeroId !== 'xiahoudun' && ctx.isHeroAlive('xiahoudun') && ctx.getHeroDist('xiahoudun') < VoiceDirector.MAX_NPC_AUDIBLE_DIST) {
      for (const m of [10, 26, 45, 70, 100]) {
        const key = `xhd_cmd_${m}`;
        if (kills >= m && !this.onceFired.has(key)) {
          if (this.canFireCategory('xhd_cmd', 3.5, VoicePriority.MILESTONE)) {
            let clip: VoiceClipDef;
            if (ctx.battleId === 'changban' && pVid === 'zhaoyun' && m === 26) {
              clip = XHD_CLIPS.commandChangban[0];
            } else if (ctx.battleId === 'changban' && pVid === 'zhaoyun' && m === 45) {
              clip = XHD_CLIPS.commandChangban[1];
            } else {
              clip = this.pickRandom('xhd_cmd', XHD_CLIPS.command);
            }
            this.startSequence(
              [{ clip, speakerHeroId: 'xiahoudun', volumeMult: 0.94 }],
              VoicePriority.MILESTONE,
              'xhd_cmd',
              16.0,
              key
            );
            return;
          }
          break;
        }
      }
    }

    for (const m of [6, 16, 30, 50, 80]) {
      const key = `p_kill_m_${m}`;
      if (kills >= m && !this.onceFired.has(key)) {
        if (pVid === 'zhaoyun' && this.canFireCategory('zy_kill', 4.0, VoicePriority.REACTION)) {
          const clip = this.pickRandom('zy_kill', ZY_CLIPS.killStreak);
          this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.REACTION, 'zy_kill', 13.0, key);
          return;
        }
        if (pVid === 'guanyu' && this.canFireCategory('gy_kill', 4.0, VoicePriority.REACTION)) {
          const clip = this.pickRandom('gy_kill', [...GY_CLIPS.battleShout, GY_CLIPS.skill[4]]);
          this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.REACTION, 'gy_kill', 13.0, key);
          return;
        }
        if (pVid && isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_kill`, 4.0, VoicePriority.REACTION)) {
          const clip = this.pickNewHeroClip(pVid, m >= 30 ? 'army' : 'skill', ctx) ?? this.pickNewHeroClip(pVid, 'skill', ctx);
          if (clip) {
            this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.REACTION, `${pVid}_kill`, 13.0, key);
            return;
          }
        }
        break;
      }
    }
  }

  /** Snappy martial attack kiai / effort shouts for the player's selected character! */
  onPlayerAttackEffort(ctx: VoiceContext, kind: 'swing' | 'thrust' | 'charge' | 'hit' | 'art' = 'swing'): boolean {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid || this.muted) return false;
    const prob = kind === 'art' ? 0.96 : kind === 'charge' ? 0.78 : kind === 'hit' ? 0.62 : kind === 'thrust' ? 0.52 : 0.44;
    if (Math.random() > prob) return false;
    const cd = kind === 'art' ? 2.0 : 2.6;

    if (pVid === 'zhaoyun' && this.canFireCategory('zy_effort', 0.85, VoicePriority.EFFORT)) {
      const pool = kind === 'charge' || kind === 'art' ? ZY_CLIPS.chargeShout : ZY_CLIPS.effort;
      const clip = this.pickRandom('zy_effort', pool);
      return this.startSequence(
        [{ clip, speakerHeroId: 'zhaoyun', volumeMult: 0.90, hideSubtitle: clip.id === 'zy_atk_01' }],
        VoicePriority.EFFORT,
        'zy_effort',
        cd
      );
    }
    if (pVid === 'guanyu' && this.canFireCategory('gy_effort', 0.85, kind === 'art' ? VoicePriority.REACTION : VoicePriority.EFFORT)) {
      const pool = kind === 'art' ? GY_CLIPS.skill : kind === 'charge' ? [GY_CLIPS.armyCharge, GY_CLIPS.skill[4], ...GY_CLIPS.effort] : GY_CLIPS.effort;
      const clip = this.pickRandom('gy_effort', pool);
      return this.startSequence(
        [{ clip, speakerHeroId: 'guanyu', volumeMult: 0.92, hideSubtitle: clip.id === 'gy_atk_01' }],
        kind === 'art' ? VoicePriority.REACTION : VoicePriority.EFFORT,
        'gy_effort',
        cd
      );
    }
    if (pVid === 'xiahoudun' && this.canFireCategory('xhd_effort', 0.85, VoicePriority.EFFORT)) {
      const clip = this.pickRandom('xhd_effort', kind === 'art' || kind === 'charge' ? XHD_CLIPS.skill : [...XHD_CLIPS.skill, ...XHD_CLIPS.command]);
      return this.startSequence([{ clip, speakerHeroId: 'xiahoudun', volumeMult: 0.92 }], VoicePriority.EFFORT, 'xhd_effort', cd);
    }
    if (pVid === 'xuchu' && this.canFireCategory('xc_effort', 0.85, VoicePriority.EFFORT)) {
      const clip = this.pickRandom('xc_effort', XC_CLIPS.skill);
      return this.startSequence([{ clip, speakerHeroId: 'xuchu', volumeMult: 0.92 }], VoicePriority.EFFORT, 'xc_effort', cd);
    }
    if (isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_effort`, 0.85, kind === 'art' ? VoicePriority.REACTION : VoicePriority.EFFORT)) {
      const bucket = kind === 'art' || kind === 'charge' ? 'skill' : 'attack';
      const clip = this.pickNewHeroClip(pVid, bucket, ctx);
      if (clip) {
        return this.startSequence(
          [{ clip, speakerHeroId: pVid, volumeMult: 0.90 }],
          kind === 'art' ? VoicePriority.REACTION : VoicePriority.EFFORT,
          `${pVid}_effort`,
          cd
        );
      }
    }
    return false;
  }

  /** Called when issuing a B2 live Quick Command order ([G] radial wheel) */
  onPlayerQuickOrder(order: 'follow' | 'charge' | 'shield' | 'volley' | 'focus_boss', ctx: VoiceContext): void {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid || this.muted) return;
    if (!this.canFireCategory('p_order', 1.4, VoicePriority.REACTION)) return;
    if (pVid === 'guanyu') {
      const clip =
        order === 'charge'
          ? GY_CLIPS.armyCharge
          : order === 'shield' || order === 'follow'
            ? this.pickRandom('gy_ord_h', GY_CLIPS.armyHold)
            : order === 'focus_boss'
              ? this.pickRandom('gy_ord_b', GY_CLIPS.duelGeneral)
              : GY_CLIPS.armyCavWarn;
      this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.REACTION, 'p_order', 5.0);
    } else if (pVid === 'zhaoyun') {
      const clip =
        order === 'charge'
          ? ZY_CLIPS.introArmy[0]
          : order === 'shield' || order === 'follow'
            ? ZY_CLIPS.introArmy[1]
            : ZY_CLIPS.mountArmy;
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.REACTION, 'p_order', 5.0);
    } else if (isNewVoicedHero(pVid)) {
      const bucket = order === 'focus_boss' ? 'banter' : 'army';
      const clip = this.pickNewHeroClip(pVid, bucket, ctx) ?? this.pickNewHeroClip(pVid, 'skill', ctx);
      if (clip) this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.REACTION, 'p_order', 4.8);
    }
  }

  /** Called on [Z] Musou art or War Roar stratagem */
  onPlayerMusou(ctx: VoiceContext): boolean {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid || this.muted) return false;
    if (pVid === 'zhaoyun' && this.canFireCategory('zy_musou', 1.4, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('zy_musou', ZY_CLIPS.musou);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_musou', 9.5);
      return true;
    }
    if (pVid === 'guanyu' && this.canFireCategory('gy_musou', 1.4, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('gy_musou', GY_CLIPS.skill);
      this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.MILESTONE, 'gy_musou', 8.5);
      return true;
    }
    if (pVid === 'xiahoudun' && this.canFireCategory('xhd_musou', 1.0, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('xhd_musou', [XHD_CLIPS.phase2, XHD_CLIPS.phase3, ...XHD_CLIPS.skill]);
      this.startSequence([{ clip, speakerHeroId: 'xiahoudun' }], VoicePriority.MILESTONE, 'xhd_musou', 7.5);
      return true;
    }
    if (pVid === 'xuchu' && this.canFireCategory('xc_musou', 1.0, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('xc_musou', [XC_CLIPS.phase3, ...XC_CLIPS.skill]);
      this.startSequence([{ clip, speakerHeroId: 'xuchu' }], VoicePriority.MILESTONE, 'xc_musou', 7.5);
      return true;
    }
    if (isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_musou`, 1.0, VoicePriority.MILESTONE)) {
      const clip = this.pickNewHeroClip(pVid, 'skill', ctx);
      if (clip) {
        this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.MILESTONE, `${pVid}_musou`, 8.0);
        return true;
      }
    }
    return false;
  }

  /** Called on narrow i-frame dodge / Iaido sidestep */
  onPlayerDodge(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid || this.muted || Math.random() > 0.42) return;
    if (pVid === 'zhaoyun' && this.canFireCategory('zy_dodge', 2.2, VoicePriority.REACTION)) {
      this.startSequence([{ clip: ZY_CLIPS.dodge, speakerHeroId: 'zhaoyun' }], VoicePriority.REACTION, 'zy_dodge', 14.0);
    } else if (pVid === 'guanyu' && this.canFireCategory('gy_dodge', 2.2, VoicePriority.REACTION)) {
      this.startSequence([{ clip: GY_CLIPS.parry[5], speakerHeroId: 'guanyu' }], VoicePriority.REACTION, 'gy_dodge', 14.0);
    } else if (isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_dodge`, 2.4, VoicePriority.REACTION)) {
      const clip = this.pickNewHeroClip(pVid, 'parry', ctx);
      if (clip) this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.REACTION, `${pVid}_dodge`, 14.0);
    }
  }

  /** Called on Ougi / low-HP execution start */
  onPlayerExecute(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid || this.muted) return;
    if (pVid === 'zhaoyun' && this.canFireCategory('zy_exec', 1.8, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('zy_exec', ZY_CLIPS.exec);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_exec', 10.0);
    } else if (pVid === 'guanyu' && this.canFireCategory('gy_exec', 1.8, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('gy_exec', [GY_CLIPS.skill[2], GY_CLIPS.skill[5], GY_CLIPS.skill[6]]);
      this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.MILESTONE, 'gy_exec', 10.0);
    } else if (isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_exec`, 1.8, VoicePriority.MILESTONE)) {
      const clip = this.pickNewHeroClip(pVid, 'skill', ctx);
      if (clip) this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.MILESTONE, `${pVid}_exec`, 9.5);
    }
  }

  /** Called when fortress gate is breached */
  onGateBreached(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid || this.muted) return;
    if (pVid === 'zhaoyun') {
      const clip =
        ctx.battleId === 'changban' && !this.onceFired.has('zy_cb_gate')
          ? ZY_CLIPS.cbResolve[1]
          : ZY_CLIPS.gateBreach[0];
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_gate', 16.0, 'zy_cb_gate');
    } else if (pVid === 'guanyu') {
      this.startSequence([{ clip: GY_CLIPS.skill[4], speakerHeroId: 'guanyu' }], VoicePriority.MILESTONE, 'gy_gate', 16.0, 'gy_gate_once');
    } else if (isNewVoicedHero(pVid)) {
      const clip = this.pickNewHeroClip(pVid, 'army', ctx) ?? this.pickNewHeroClip(pVid, 'skill', ctx);
      if (clip) this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.MILESTONE, `${pVid}_gate`, 16.0, `${pVid}_gate_once`);
    }
  }

  onManualMount(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid || this.muted || this.simTime < 2.2) return;
    if (pVid === 'zhaoyun' && this.canFireCategory('zy_mount', 2.0, VoicePriority.EFFORT)) {
      const pool = !ctx.isSolo && ctx.allyAlive > 0 ? [...ZY_CLIPS.mount, ZY_CLIPS.mountArmy] : ZY_CLIPS.mount;
      const clip = this.pickRandom('zy_mount', pool);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun', volumeMult: 0.88 }], VoicePriority.EFFORT, 'zy_mount', 10.0);
    } else if (pVid === 'guanyu' && this.canFireCategory('gy_mount', 2.0, VoicePriority.EFFORT)) {
      const clip = !ctx.isSolo && ctx.allyAlive > 0 ? GY_CLIPS.armyCharge : GY_CLIPS.battleShout[0];
      this.startSequence([{ clip, speakerHeroId: 'guanyu', volumeMult: 0.88 }], VoicePriority.EFFORT, 'gy_mount', 10.0);
    } else if (isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_mount`, 2.0, VoicePriority.EFFORT)) {
      const clip = this.pickNewHeroClip(pVid, !ctx.isSolo && ctx.allyAlive > 0 ? 'army' : 'intro', ctx);
      if (clip) this.startSequence([{ clip, speakerHeroId: pVid, volumeMult: 0.88 }], VoicePriority.EFFORT, `${pVid}_mount`, 10.0);
    }
  }

  /** Called when ANY voiced NPC hero (ally OR enemy: Guan Yu, Zhao Yun, Xiahou Dun, Xu Chu) uses a signature skill or awakens! */
  onBossSkill(heroId: string, isAwaken: boolean, hpRatio: number, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted || this.playerOnlyMode || heroId === ctx.playerHeroId) return;
    if (!VOICED_HERO_IDS.has(heroId)) return;
    if (!this.isAudible(ctx, heroId)) return;
    const vid = heroId as VoicedHeroId;
    const d = ctx.getHeroDist(vid);
    if (d > VoiceDirector.MAX_NPC_AUDIBLE_DIST && !isAwaken) return;
    if (d > 46 && !isAwaken) return;

    if (isAwaken) {
      const key = `${vid}_awaken_${hpRatio < 0.42 ? 3 : 2}`;
      const clip = isNewVoicedHero(vid)
        ? this.pickNewHeroClip(vid, hpRatio < 0.42 ? 'lowhp' : 'skill', ctx, ctx.playerHeroId)
        : vid === 'xiahoudun'
          ? hpRatio < 0.42 ? XHD_CLIPS.phase3 : XHD_CLIPS.phase2
          : vid === 'xuchu'
            ? hpRatio < 0.42 ? XC_CLIPS.phase3 : this.pickRandom('xc_p2', XC_CLIPS.phase2)
            : vid === 'guanyu'
              ? this.pickRandom('gy_npc_awk', GY_CLIPS.hurtLow)
              : this.pickRandom('zy_npc_awk', ZY_CLIPS.surrounded);
      if (clip) this.startSequence([{ clip, speakerHeroId: vid }], VoicePriority.MILESTONE, `${vid}_skill`, 11.0, key);
      return;
    }

    if (Math.random() > 0.88) return;
    if (this.canFireCategory(`${vid}_skill`, 1.3, VoicePriority.REACTION)) {
      const clip = isNewVoicedHero(vid)
        ? this.pickNewHeroClip(vid, 'skill', ctx, ctx.playerHeroId)
        : this.pickRandom(
            `${vid}_skill`,
            vid === 'xiahoudun'
              ? XHD_CLIPS.skill
              : vid === 'xuchu'
                ? XC_CLIPS.skill
                : vid === 'guanyu'
                  ? GY_CLIPS.skill
                  : ZY_CLIPS.musou
          );
      if (clip) this.startSequence([{ clip, speakerHeroId: vid }], VoicePriority.REACTION, `${vid}_skill`, 6.5);
    }
  }

  /** Dramatic entrance shout when a deputy bursts from a breached gate or Supreme Boss leaps off the dais! */
  onBossEntrance(heroId: string, ctx: VoiceContext, isSupremeBoss = false): void {
    this.ctxRef = ctx;
    if (this.muted || this.playerOnlyMode || heroId === ctx.playerHeroId || !VOICED_HERO_IDS.has(heroId)) return;
    // Strict body-locked presence: refuse to fire if hero is still sealed behind a closed gate!
    if (!this.isAudible(ctx, heroId)) return;
    const vid = heroId as VoicedHeroId;
    let clip: VoiceClipDef | null = null;
    if (isNewVoicedHero(vid)) {
      clip =
        this.pickNewHeroClip(vid, 'banter', ctx, ctx.playerHeroId) ??
        this.pickNewHeroClip(vid, 'intro', ctx, ctx.playerHeroId) ??
        this.pickNewHeroClip(vid, 'skill', ctx);
    } else if (vid === 'xiahoudun') {
      clip = this.pickRandom('xhd_ent', XHD_CLIPS.intro);
    } else if (vid === 'xuchu') {
      clip = this.pickRandom('xc_ent', XC_CLIPS.intro);
    } else if (vid === 'guanyu') {
      clip = this.pickRandom('gy_ent', GY_CLIPS.introGeneral);
    } else if (vid === 'zhaoyun') {
      clip = this.pickRandom('zy_ent', ZY_CLIPS.introSolo);
    }
    if (!clip) return;
    this.lastAmbientAt.set(vid, this.simTime);
    const prio = isSupremeBoss ? VoicePriority.CRITICAL : VoicePriority.MILESTONE;
    this.startSequence([{ clip, speakerHeroId: vid, volumeMult: 1.0 }], prio, `${vid}_ent`, 12.0, `boss_ent_${vid}`);
  }

  /** Two-turn challenge exchange when player presses [V] to initiate a 1v1 general duel! */
  onDuelStarted(opponentHeroId: string, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted) return;
    const pVid = this.getPlayerVoiceId(ctx);
    const oppVid = VOICED_HERO_IDS.has(opponentHeroId) && opponentHeroId !== ctx.playerHeroId ? (opponentHeroId as VoicedHeroId) : null;
    const turns: VoiceTurn[] = [];
    if (pVid) {
      let pClip: VoiceClipDef | null = null;
      if (pVid === 'guanyu') pClip = opponentHeroId === 'lubu' ? GY_CLIPS.introVsLubu : this.pickRandom('gy_duel_go', GY_CLIPS.duelGeneral);
      else if (pVid === 'zhaoyun') pClip = this.pickRandom('zy_duel_go', [...ZY_CLIPS.introSolo, ...ZY_CLIPS.musou]);
      else if (pVid === 'xiahoudun') pClip = this.pickRandom('xhd_duel_go', XHD_CLIPS.intro);
      else if (pVid === 'xuchu') pClip = this.pickRandom('xc_duel_go', XC_CLIPS.intro);
      else if (isNewVoicedHero(pVid)) pClip = this.pickNewHeroClip(pVid, 'banter', ctx, opponentHeroId) ?? this.pickNewHeroClip(pVid, 'intro', ctx);
      if (pClip) turns.push({ clip: pClip, speakerHeroId: pVid, pauseAfter: 0.25 });
    }
    if (oppVid && !this.playerOnlyMode) {
      let oClip: VoiceClipDef | null = null;
      if (isNewVoicedHero(oppVid)) oClip = this.pickNewHeroClip(oppVid, 'banter', ctx, ctx.playerHeroId) ?? this.pickNewHeroClip(oppVid, 'intro', ctx);
      else if (oppVid === 'guanyu') oClip = ctx.playerHeroId === 'lubu' ? GY_CLIPS.introVsLubu : this.pickRandom('gy_duel_r', GY_CLIPS.duelGeneral);
      else if (oppVid === 'zhaoyun') oClip = this.pickRandom('zy_duel_r', ZY_CLIPS.introSolo);
      else if (oppVid === 'xiahoudun') oClip = this.pickRandom('xhd_duel_r', XHD_CLIPS.intro);
      else if (oppVid === 'xuchu') oClip = this.pickRandom('xc_duel_r', XC_CLIPS.intro);
      if (oClip) turns.push({ clip: oClip, speakerHeroId: oppVid, volumeMult: 1.0 });
    }
    if (turns.length > 0 && this.canFireCategory('duel_start', 0.6, VoicePriority.DIALOGUE)) {
      this.startSequence(turns, VoicePriority.DIALOGUE, 'duel_start', 10.0);
    }
  }

  /** Called when ANY voiced NPC officer actively blocks/parries */
  onBossGuard(heroId: string, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted || this.playerOnlyMode || heroId === ctx.playerHeroId || !VOICED_HERO_IDS.has(heroId)) return;
    if (!this.isAudible(ctx, heroId)) return;
    const vid = heroId as VoicedHeroId;
    if (ctx.getHeroDist(vid) > 30 || Math.random() > 0.72) return;
    if (this.canFireCategory(`${vid}_guard`, 1.4, VoicePriority.REACTION)) {
      const clip = isNewVoicedHero(vid)
        ? this.pickNewHeroClip(vid, 'parry', ctx, ctx.playerHeroId)
        : this.pickRandom(
            `${vid}_guard`,
            vid === 'xiahoudun'
              ? XHD_CLIPS.guard
              : vid === 'xuchu'
                ? XC_CLIPS.guard
                : vid === 'guanyu'
                  ? GY_CLIPS.parry
                  : ZY_CLIPS.parry
          );
      if (clip) this.startSequence([{ clip, speakerHeroId: vid }], VoicePriority.REACTION, `${vid}_guard`, 7.0);
    }
  }

  /** Called when ANY voiced NPC officer takes a solid heavy blow */
  onBossHeavyHit(heroId: string, dmg: number, maxHp: number, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted || this.playerOnlyMode || heroId === ctx.playerHeroId || !VOICED_HERO_IDS.has(heroId)) return;
    if (!this.isAudible(ctx, heroId)) return;
    const vid = heroId as VoicedHeroId;
    if (ctx.getHeroDist(vid) > 38) return;
    if (dmg < Math.min(22, maxHp * 0.02) || Math.random() > 0.65) return;
    if (this.canFireCategory(`${vid}_hurt`, 1.4, VoicePriority.REACTION)) {
      const clip = isNewVoicedHero(vid)
        ? this.pickNewHeroClip(vid, 'hurt', ctx, ctx.playerHeroId)
        : this.pickRandom(
            `${vid}_hurt`,
            vid === 'xiahoudun'
              ? XHD_CLIPS.hurt
              : vid === 'xuchu'
                ? XC_CLIPS.hurt
                : vid === 'guanyu'
                  ? GY_CLIPS.hurtHeavy
                  : ZY_CLIPS.hurtHeavy
          );
      if (clip) this.startSequence([{ clip, speakerHeroId: vid }], VoicePriority.REACTION, `${vid}_hurt`, 7.5);
    }
  }

  /** Called when a named officer (ally OR enemy) is defeated! */
  onHeroDefeated(heroId: string, ctx: VoiceContext, isAllyFallen = false): void {
    this.ctxRef = ctx;
    if (this.muted) return;
    const pVid = this.getPlayerVoiceId(ctx);
    const isCbZy = ctx.battleId === 'changban' && pVid === 'zhaoyun';

    if (heroId === 'xiahoudun') {
      if (isCbZy) {
        this.startSequence(DIALOGUE_ARCS.xhd_defeat, VoicePriority.CRITICAL, 'xhd_defeat', 999, 'xhd_defeat');
      } else {
        const clip = this.pickRandom('xhd_def', XHD_CLIPS.defeat);
        this.startSequence([{ clip, speakerHeroId: 'xiahoudun' }], VoicePriority.CRITICAL, 'xhd_defeat', 999, 'xhd_defeat');
      }
      return;
    }

    if (heroId === 'xuchu') {
      if (isCbZy) {
        this.startSequence(DIALOGUE_ARCS.xc_defeat, VoicePriority.CRITICAL, 'xc_defeat', 999, 'xc_defeat');
      } else {
        const clip = this.pickRandom('xc_def', XC_CLIPS.defeat);
        this.startSequence([{ clip, speakerHeroId: 'xuchu' }], VoicePriority.CRITICAL, 'xc_defeat', 999, 'xc_defeat');
      }
      return;
    }

    if (heroId === 'guanyu' && heroId !== ctx.playerHeroId) {
      const pool = this.hasHero(ctx, 'zhangfei') ? [...GY_CLIPS.defeat, GY_CLIPS.defeatWithZhangFei] : GY_CLIPS.defeat;
      const clip = this.pickRandom('gy_npc_def', pool);
      this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.CRITICAL, 'gy_defeat', 999, 'gy_defeat');
      return;
    }

    if (heroId === 'zhaoyun' && heroId !== ctx.playerHeroId) {
      const clip = this.pickRandom('zy_npc_def', ZY_CLIPS.defeat);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.CRITICAL, 'zy_defeat', 999, 'zy_defeat');
      return;
    }

    if (isNewVoicedHero(heroId) && heroId !== ctx.playerHeroId) {
      const clip = this.pickNewHeroClip(heroId, 'defeat', ctx);
      if (clip) {
        this.startSequence([{ clip, speakerHeroId: heroId }], VoicePriority.CRITICAL, `${heroId}_defeat`, 999, `${heroId}_defeat`);
      }
      return;
    }

    if (isAllyFallen) return;

    // Player comment after felling an enemy general!
    if (pVid === 'zhaoyun' && this.canFireCategory('zy_kill_off', 3.5, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('zy_kill_off', ZY_CLIPS.killOfficer);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_kill_off', 14.0);
    } else if (pVid === 'guanyu' && this.canFireCategory('gy_kill_off', 3.5, VoicePriority.MILESTONE)) {
      const clip = heroId === 'lubu' ? GY_CLIPS.winVsLubu : this.pickRandom('gy_kill_off', [GY_CLIPS.winGeneral[0], GY_CLIPS.duelGeneral[0], GY_CLIPS.duelGeneral[2]]);
      this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.MILESTONE, 'gy_kill_off', 14.0);
    } else if (pVid && isNewVoicedHero(pVid) && this.canFireCategory(`${pVid}_kill_off`, 3.5, VoicePriority.MILESTONE)) {
      const clip = this.pickNewHeroClip(pVid, 'victory', ctx, heroId) ?? this.pickNewHeroClip(pVid, 'army', ctx);
      if (clip) this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.MILESTONE, `${pVid}_kill_off`, 12.0);
    }
  }

  /** Called on Victory or Defeat screen */
  onBattleFinished(victory: boolean, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted) return;
    const pVid = this.getPlayerVoiceId(ctx);
    if (!pVid) return;

    if (pVid === 'zhaoyun') {
      if (victory) {
        const clip =
          ctx.battleId === 'changban'
            ? ZY_CLIPS.winChangban
            : ctx.isSolo || ctx.allyAlive <= 0
              ? this.pickRandom('zy_win', ZY_CLIPS.winSolo)
              : this.pickRandom('zy_win', [...ZY_CLIPS.winSolo, ...ZY_CLIPS.winArmy]);
        if (this.activeTurn && this.activePriority === VoicePriority.CRITICAL) {
          this.queue.push({ clip, speakerHeroId: 'zhaoyun', pauseAfter: 0.4 });
        } else {
          this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.CRITICAL, 'battle_end', 999, 'battle_end');
        }
      } else {
        const clip = ctx.battleId === 'changban' ? ZY_CLIPS.defeatChangban : this.pickRandom('zy_lose', ZY_CLIPS.defeat);
        this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.CRITICAL, 'battle_end', 999, 'battle_end');
      }
      return;
    }

    if (pVid === 'guanyu') {
      if (victory) {
        const pool = [...GY_CLIPS.winGeneral];
        if (ctx.battleId === 'hulao') pool.push(GY_CLIPS.winHulao, GY_CLIPS.winVsLubu);
        if (this.hasHero(ctx, 'zhangfei') && !ctx.isSolo) pool.push(GY_CLIPS.winWithZhangFei);
        const clip = this.pickRandom('gy_win', pool);
        if (this.activeTurn && this.activePriority === VoicePriority.CRITICAL) {
          this.queue.push({ clip, speakerHeroId: 'guanyu', pauseAfter: 0.4 });
        } else {
          this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.CRITICAL, 'battle_end', 999, 'battle_end');
        }
      } else {
        const pool = this.hasHero(ctx, 'zhangfei') ? [...GY_CLIPS.defeat, GY_CLIPS.defeatWithZhangFei] : GY_CLIPS.defeat;
        const clip = this.pickRandom('gy_lose', pool);
        this.startSequence([{ clip, speakerHeroId: 'guanyu' }], VoicePriority.CRITICAL, 'battle_end', 999, 'battle_end');
      }
      return;
    }

    if (isNewVoicedHero(pVid)) {
      const clip = this.pickNewHeroClip(pVid, victory ? 'victory' : 'defeat', ctx);
      if (clip) {
        if (victory && this.activeTurn && this.activePriority === VoicePriority.CRITICAL) {
          this.queue.push({ clip, speakerHeroId: pVid, pauseAfter: 0.4 });
        } else {
          this.startSequence([{ clip, speakerHeroId: pVid }], VoicePriority.CRITICAL, 'battle_end', 999, 'battle_end');
        }
      }
    }
  }

  /** QA trigger helper to verify any clip or multi-turn dialogue deterministically */
  debugPlayDialogue(arcKey: string): boolean {
    const turns = DIALOGUE_ARCS[arcKey];
    if (!turns) return false;
    this.stopAll();
    return this.startSequence(turns, VoicePriority.DIALOGUE);
  }

  /** Dramatic spoken battle-cry when triggering an Execution CG (Ougi finisher)! */
  onExecutionShout(heroId: string, ctx: VoiceContext): boolean {
    this.ctxRef = ctx;
    if (this.muted || !VOICED_HERO_IDS.has(heroId)) return false;
    const vid = heroId as VoicedHeroId;
    let clip: VoiceClipDef | null = null;
    if (vid === 'guanyu') clip = this.pickRandom('exec_gy', [...GY_CLIPS.skill, ...GY_CLIPS.duelVsLubu]);
    else if (vid === 'zhaoyun') clip = this.pickRandom('exec_zy', [...ZY_CLIPS.musou, ...ZY_CLIPS.chargeShout]);
    else if (vid === 'xiahoudun') clip = this.pickRandom('exec_xhd', [XHD_CLIPS.phase3, XHD_CLIPS.phase2, ...XHD_CLIPS.skill]);
    else if (vid === 'xuchu') clip = this.pickRandom('exec_xc', [XC_CLIPS.phase3, ...XC_CLIPS.skill]);
    else if (isNewVoicedHero(vid)) clip = this.pickNewHeroClip(vid, 'skill', ctx) ?? this.pickNewHeroClip(vid, 'intro', ctx);
    if (!clip) return false;
    this.stopAll();
    return this.startSequence([{ clip, speakerHeroId: vid, volumeMult: 1.0 }], VoicePriority.CRITICAL);
  }

  /** QA helper: test a 2-turn inter-hero dialogue pair directly (respects strict acoustic presence unless forced). */
  triggerPairDialogue(a: VoicedHeroId, b: VoicedHeroId, ctx: VoiceContext, ignoreGate = false): boolean {
    this.ctxRef = ctx;
    if (!ignoreGate && (!this.isAudible(ctx, a) || !this.isAudible(ctx, b))) return false;
    const c1 = this.pickHeroDialogueLine(a, b, ctx, false);
    const c2 = this.pickHeroDialogueLine(b, a, ctx, true);
    if (!c1 || !c2) return false;
    this.stopAll();
    return this.startSequence(
      [
        { clip: c1, speakerHeroId: a, pauseAfter: 0.25 },
        { clip: c2, speakerHeroId: b },
      ],
      VoicePriority.DIALOGUE
    );
  }

  /** QA helper: verify shuffle-bag deals every unique clip before repeating. */
  testShuffleBagSample(heroId: VoicedHeroId, count: number): { drawn: string[]; unique: number; totalPool: number } {
    const pool =
      heroId === 'guanyu'
        ? [...GY_CLIPS.skill, ...GY_CLIPS.battleShout]
        : heroId === 'zhaoyun'
          ? [...ZY_CLIPS.effort, ...ZY_CLIPS.musou]
          : isNewVoicedHero(heroId)
            ? [...NEW_HERO_PACKS[heroId].skill]
            : [...XHD_CLIPS.skill];
    const drawn: string[] = [];
    for (let i = 0; i < count; i++) {
      drawn.push(this.pickRandom(`qa_bag_${heroId}`, pool).id);
    }
    return { drawn, unique: new Set(drawn).size, totalPool: new Set(pool.map((c) => c.id)).size };
  }

  getDebugState() {
    return {
      muted: this.muted,
      activeClipId: this.activeTurn?.clip.id ?? null,
      activeSpeaker: this.activeTurn?.clip.speaker ?? null,
      activeZh: this.activeTurn?.clip.zh ?? null,
      queueLen: this.queue.length,
      playedCount: this.playedCount,
      uniqueClipsPlayed: this.clipPlayCounts.size,
      shuffleBagCount: this.shuffleBags.size,
      lastPlayedIds: [...this.lastPlayedIds],
      onceFired: [...this.onceFired],
      xhdParryHits: this.xhdParryHits,
      xcParryHits: this.xcParryHits,
    };
  }
}
