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

export type VoiceSpeaker = '赵云' | '夏侯惇' | '许褚';

export interface VoiceClipDef {
  id: string;
  speaker: VoiceSpeaker;
  zh: string;
  dur: number; // approximate duration in seconds (fallback if audio blocked/headless)
}

export interface VoiceTurn {
  clip: VoiceClipDef;
  speakerHeroId?: 'zhaoyun' | 'xiahoudun' | 'xuchu';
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
  zh: string;
  visible: boolean;
}

export interface VoiceContext {
  battleId: string;
  isSolo: boolean;
  allyAlive: number;
  isZhaoYunVoice: boolean; // true on Changban or when player avatar is Zhao Yun
  isHeroAlive: (heroId: string) => boolean;
  getHeroDist: (heroId: string) => number;
}

const C = (id: string, speaker: VoiceSpeaker, zh: string, dur: number): VoiceClipDef => ({
  id,
  speaker,
  zh,
  dur,
});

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
  chargeShout: [
    C('zy_mount_01', '赵云', '驾！', 0.51),
    C('zy_mount_03', '赵云', '破阵！', 0.57),
    C('zy_atk_02', '赵云', '看枪！', 0.54),
    C('zy_atk_03', '赵云', '杀！', 0.58),
  ],
  musou: [
    C('zy_mount_03', '赵云', '破阵！', 0.57),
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
  ],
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
    C('xc_intro_04', '许褚', '小子，休想从这里过去！', 2.28),
  ],
  skill: [
    C('xc_skill_01', '许褚', '看我这一击！', 1.35),
    C('xc_skill_02', '许褚', '给我破！', 0.84),
    C('xc_skill_03', '许褚', '尝尝我的厉害！', 1.3),
    C('xc_skill_04', '许褚', '虎痴之威！', 1.18),
    C('xc_skill_05', '许褚', '挡我者死！', 1.22),
  ],
  guard: [
    C('xc_guard_01', '许褚', '就这点本事？', 1.98),
    C('xc_guard_02', '许褚', '力气倒是不小！', 1.27),
    C('xc_guard_03', '许褚', '轮到我了！', 0.77),
  ],
  hurt: [
    C('xc_hurt_01', '许褚', '好大的力气！', 1.92),
    C('xc_hurt_02', '许褚', '混账东西！', 1.11),
    C('xc_hurt_03', '许褚', '这点伤，算不得什么！', 1.67),
  ],
  phase2: [
    C('xc_phase_01', '许褚', '好小子，倒真有些本事！', 2.58),
    C('xc_phase_02', '许褚', '既然如此，便让你见识见识虎痴的厉害！', 3.07),
  ],
  phase3: C('xc_phase_03', '许褚', '可恶！我许褚还没输！', 2.81),
  taunt: [
    C('xc_taunt_01', '许褚', '有种正面来战！', 1.46),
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
    C('xhd_intro_03', '夏侯惇', '一个人也敢闯吾军阵？', 2.04),
    C('xhd_intro_04', '夏侯惇', '赵云，今日休想活着离开！', 2.69),
  ],
  skill: [
    C('xhd_skill_01', '夏侯惇', '这一刀，你接得住吗！', 2.22),
    C('xhd_skill_02', '夏侯惇', '给我破！', 1.0),
    C('xhd_skill_03', '夏侯惇', '夏侯元让的刀，可不是摆设！', 2.73),
    C('xhd_skill_04', '夏侯惇', '挡吾者死！', 1.62),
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
  private readonly baseUrl: string;
  private muted = false;
  private masterVolume = 0.88;
  private audioEl: HTMLAudioElement | null = null;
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
  private onceFired = new Set<string>();
  private preloaded = new Set<string>();

  // Combat arc trackers (reset per battle)
  private xhdEngageSec = 0;
  private xcEngageSec = 0;
  private xhdParryHits = 0;
  private xcParryHits = 0;
  private introScheduled = false;
  private introTimer = 0;
  private playedCount = 0;
  private lastPlayedIds: string[] = [];

  private ctxRef: VoiceContext | null = null;
  private onSubtitle?: (ev: VoiceSubtitleEvent) => void;

  constructor(onSubtitle?: (ev: VoiceSubtitleEvent) => void) {
    const rawBase = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
    this.baseUrl = `${rawBase.endsWith('/') ? rawBase : rawBase + '/'}voice/changban/`;
    this.onSubtitle = onSubtitle;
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
    if (this.audioEl && this.activeTurn) {
      this.audioEl.volume = this.computeTurnVolume(this.activeTurn);
    }
  }

  /** Reset all per-battle story/dialogue flags and stop active playback */
  resetForBattle(battleId: string): void {
    this.stopAll();
    this.onceFired.clear();
    this.catCooldownUntil.clear();
    this.simTime = 0;
    this.lastVoiceEndTime = -999;
    this.lastDialogueEndTime = -999;
    this.xhdEngageSec = 0;
    this.xcEngageSec = 0;
    this.xhdParryHits = 0;
    this.xcParryHits = 0;
    this.introScheduled = false;
    this.introTimer = 0;

    // Warm browser cache for Changban's intro & tiny (~4KB) short attack kiai clips for 0ms swing response!
    if (battleId === 'changban' && typeof window !== 'undefined') {
      for (const id of [
        'zy_intro_01', 'zy_intro_02',
        'zy_atk_01', 'zy_atk_02', 'zy_atk_03', 'zy_atk_04', 'zy_atk_05', 'zy_atk_06',
        'zy_hurt_01', 'zy_mount_01', 'zy_mount_03', 'zy_mount_06',
        'hdlg_xc_1q', 'dlg_xhd_1q',
      ]) {
        this.preloadClip(id, id.startsWith('zy_atk_') || id === 'zy_hurt_01' || id.startsWith('zy_mount_'));
      }
    }
  }

  private preloadClip(id: string, full = false): void {
    if (this.preloaded.has(id) || typeof Audio === 'undefined') return;
    this.preloaded.add(id);
    try {
      const a = new Audio();
      a.preload = full ? 'auto' : 'metadata';
      a.src = this.clipUrl(id);
    } catch {
      /* ignore */
    }
  }

  private clipUrl(id: string): string {
    return `${this.baseUrl}${id}.mp3`;
  }

  /** Schedule battle-start opening voiceover (plays ~1.8s after spawn so horn/mount lands first) */
  scheduleBattleStart(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (!ctx.isZhaoYunVoice) return;
    this.introScheduled = true;
    this.introTimer = 1.85;
  }

  stopAll(): void {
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

  private computeTurnVolume(turn: VoiceTurn): number {
    let atten = 1.0;
    if (turn.speakerHeroId && turn.speakerHeroId !== 'zhaoyun' && this.ctxRef) {
      const d = this.ctxRef.getHeroDist(turn.speakerHeroId);
      if (Number.isFinite(d)) {
        if (d <= 14) atten = 1.0;
        else if (d >= 52) atten = 0.42;
        else atten = 1.0 - ((d - 14) / 38) * 0.58;
      }
    }
    return Math.max(0.05, Math.min(1.0, this.masterVolume * atten * (turn.volumeMult ?? 1.0)));
  }

  private pickRandom(poolKey: string, list: VoiceClipDef[]): VoiceClipDef {
    if (list.length <= 1) return list[0];
    const prev = this.lastPickedId.get(poolKey);
    const candidates = list.filter((c) => c.id !== prev);
    const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? list[0];
    this.lastPickedId.set(poolKey, chosen.id);
    return chosen;
  }

  private canFireCategory(cat: string, globalGapSec: number, priority: VoicePriority): boolean {
    if (this.muted) return false;
    if (this.activeTurn && priority <= this.activePriority) return false;
    if (priority < VoicePriority.DIALOGUE && this.simTime - this.lastVoiceEndTime < globalGapSec) return false;
    // Give 15s of breathing room between multi-turn dialogue arcs so battle kiai & parry/skill shouts shine!
    if (priority === VoicePriority.DIALOGUE && this.simTime - this.lastDialogueEndTime < 15.0) return false;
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
    if (this.activeTurn && priority <= this.activePriority) return false;

    if (this.activeTurn && priority > this.activePriority) {
      // Interrupt lower-priority line cleanly
      this.stopAll();
    }
    if (onceKey) this.onceFired.add(onceKey);
    if (cat && catCooldownSec > 0) {
      this.catCooldownUntil.set(cat, this.simTime + catCooldownSec);
    }
    this.activePriority = priority;
    this.queue = turns.slice(1);
    this.beginTurn(turns[0]);
    return true;
  }

  private beginTurn(turn: VoiceTurn): void {
    // Abort enemy mid-dialogue line if that enemy general just died!
    if (
      this.activePriority === VoicePriority.DIALOGUE &&
      turn.speakerHeroId &&
      turn.speakerHeroId !== 'zhaoyun' &&
      this.ctxRef &&
      !this.ctxRef.isHeroAlive(turn.speakerHeroId)
    ) {
      this.finishSequence();
      return;
    }
    this.activeTurn = turn;
    this.activeRemain = Math.max(0.45, turn.clip.dur + 0.18);
    this.pauseRemain = turn.pauseAfter ?? 0.25;
    this.playedCount++;
    this.lastPlayedIds.push(turn.clip.id);
    if (this.lastPlayedIds.length > 24) this.lastPlayedIds.shift();

    if (turn.hideSubtitle) {
      this.onSubtitle?.({ speaker: turn.clip.speaker, zh: '', visible: false });
    } else {
      this.onSubtitle?.({ speaker: turn.clip.speaker, zh: turn.clip.zh, visible: true });
    }

    if (typeof Audio === 'undefined') return;
    try {
      const a = new Audio(this.clipUrl(turn.clip.id));
      a.volume = this.computeTurnVolume(turn);
      a.onended = () => {
        if (this.audioEl === a) {
          this.audioEl = null;
          this.activeRemain = 0;
        }
      };
      a.onerror = () => {
        if (this.audioEl === a) {
          this.audioEl = null;
          // Let subtitle timer complete naturally without noisy console error
        }
      };
      this.audioEl = a;
      const p = a.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // Autoplay blocked before first user gesture or headless environment — fail silently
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

  /** Advance active playback timer, dialogue sequencing & engagement arcs (call each playing frame) */
  update(
    dt: number,
    ctx: VoiceContext,
    nearbyFoeCount: number,
    xhdHpRatio: number | null,
    xcHpRatio: number | null
  ): void {
    this.ctxRef = ctx;
    this.simTime += dt;

    // 1. Opening intro line
    if (this.introScheduled) {
      this.introTimer -= dt;
      if (this.introTimer <= 0) {
        this.introScheduled = false;
        const pool =
          ctx.isSolo || ctx.allyAlive <= 20
            ? ZY_CLIPS.introSolo
            : [...ZY_CLIPS.introSolo, ...ZY_CLIPS.introArmy];
        const clip = this.pickRandom('zy_intro', pool);
        this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_intro', 999, 'battle_intro');
      }
    }

    // 2. Step active turn / queue
    if (this.activeTurn) {
      if (this.audioEl) {
        this.audioEl.volume = this.computeTurnVolume(this.activeTurn);
      }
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

    // 3. Scripted proximity / duration officer dialogue arcs (Changban flagship storytelling!)
    const isChangban = ctx.battleId === 'changban';
    if (ctx.isZhaoYunVoice && isChangban) {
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
    }

    // 4. Restrained "Surrounded by Horde" shout (triggers when >= 6 foes surround within 11m!)
    if (ctx.isZhaoYunVoice && nearbyFoeCount >= 6 && this.simTime > 6.5) {
      if (this.canFireCategory('zy_surrounded', 4.5, VoicePriority.MILESTONE)) {
        const pool =
          !ctx.isSolo && ctx.allyAlive >= 40
            ? [...ZY_CLIPS.surrounded, ...ZY_CLIPS.surroundedArmy]
            : ZY_CLIPS.surrounded;
        const clip = this.pickRandom('zy_surr', pool);
        this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_surrounded', 22.0);
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // Gameplay Event Hooks (balanced: lively battle kiai + restrained full lines!)
  // ═══════════════════════════════════════════════════════════════════════

  /** Called when player parries a strike (restrained: crisp spacing, never back-to-back spam) */
  onPlayerParry(attackerHeroId: string | null, parryStreak: number, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted) return;

    // Special 2-parry streak signature dialogues against Xiahou Dun / Xu Chu (ONCE per battle!)
    if (ctx.isZhaoYunVoice && ctx.battleId === 'changban') {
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

    // Restrained boss reaction when parried by player (48% chance, 13s cooldown)
    if (attackerHeroId === 'xiahoudun' && Math.random() < 0.48) {
      if (this.canFireCategory('xhd_parried', 4.2, VoicePriority.REACTION)) {
        const clip = this.pickRandom('xhd_parried', XHD_CLIPS.parried);
        this.startSequence([{ clip, speakerHeroId: 'xiahoudun' }], VoicePriority.REACTION, 'xhd_parried', 13.0);
        return;
      }
    }

    // Restrained Zhao Yun parry remark: 32% on 1st boss parry / 52% on boss streak>=2; soldier needs streak>=3
    if (!ctx.isZhaoYunVoice) return;
    const chance = attackerHeroId ? (parryStreak >= 2 ? 0.52 : 0.32) : parryStreak >= 3 ? 0.38 : 0;
    if (chance <= 0 || Math.random() > chance) return;
    if (this.canFireCategory('zy_parry', 4.2, VoicePriority.REACTION)) {
      const clip = this.pickRandom('zy_parry', ZY_CLIPS.parry);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.REACTION, 'zy_parry', 10.5);
    }
  }

  /** Called when player ACTUALLY takes HP damage (short grunt on hits; full line only on heavy blows / low HP!) */
  onPlayerHurt(dmg: number, hpAfter: number, maxHp: number, ctx: VoiceContext): boolean {
    this.ctxRef = ctx;
    if (!ctx.isZhaoYunVoice || this.muted || hpAfter <= 0) return false;

    const ratio = hpAfter / Math.max(1, maxHp);
    // Low-HP desperate resolve (below 40% HP, 26s cooldown)
    if (ratio <= 0.40 && this.canFireCategory('zy_hurt_low', 4.0, VoicePriority.MILESTONE)) {
      const pool =
        ctx.battleId === 'changban' && !this.onceFired.has('zy_cb_low')
          ? [ZY_CLIPS.cbResolve[0], ...ZY_CLIPS.hurtLow]
          : ZY_CLIPS.hurtLow;
      const clip = this.pickRandom('zy_hurt_low', pool);
      if (clip.id === 'zy_cb_05') this.onceFired.add('zy_cb_low');
      return this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_hurt_low', 26.0);
    }

    // Heavy blow (>= 10% max HP, 50% chance, 12s cooldown)
    if (dmg >= maxHp * 0.10 && Math.random() < 0.50) {
      if (this.canFireCategory('zy_hurt_heavy', 4.2, VoicePriority.REACTION)) {
        const clip = this.pickRandom('zy_hurt_heavy', ZY_CLIPS.hurtHeavy);
        return this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.REACTION, 'zy_hurt_heavy', 12.0);
      }
    }

    // Short physical impact grunt ("呃！", no subtitle flicker, 36% chance, 4.2s cd)
    if (dmg >= 6 && Math.random() < 0.36) {
      if (this.canFireCategory('zy_hurt_grunt', 1.2, VoicePriority.EFFORT)) {
        return this.startSequence(
          [{ clip: ZY_CLIPS.hurtGrunt, speakerHeroId: 'zhaoyun', volumeMult: 0.85, hideSubtitle: true }],
          VoicePriority.EFFORT,
          'zy_hurt_grunt',
          4.2
        );
      }
    }
    return false;
  }

  /** Called when player kills increase — uses >= thresholds so multi-kill couched lances NEVER skip milestones! */
  onPlayerKillMilestone(kills: number, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted) return;

    // Xiahou Dun distant battlefield pressure commands at Changban kill milestones!
    if (ctx.isHeroAlive('xiahoudun')) {
      for (const m of [10, 26, 45, 70, 100]) {
        const key = `xhd_cmd_${m}`;
        if (kills >= m && !this.onceFired.has(key)) {
          if (this.canFireCategory('xhd_cmd', 3.5, VoicePriority.MILESTONE)) {
            let clip: VoiceClipDef;
            if (ctx.battleId === 'changban' && m === 26) {
              clip = XHD_CLIPS.commandChangban[0]; // 拦住他，他怀里还有人！
            } else if (ctx.battleId === 'changban' && m === 45) {
              clip = XHD_CLIPS.commandChangban[1]; // 一群人竟拦不住一个赵云！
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

    if (!ctx.isZhaoYunVoice) return;
    for (const m of [6, 16, 30, 50, 80]) {
      const key = `zy_kill_m_${m}`;
      if (kills >= m && !this.onceFired.has(key)) {
        if (this.canFireCategory('zy_kill', 4.0, VoicePriority.REACTION)) {
          const clip = this.pickRandom('zy_kill', ZY_CLIPS.killStreak);
          this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.REACTION, 'zy_kill', 13.0, key);
          return;
        }
        break;
      }
    }
  }

  /** Snappy martial attack kiai / effort shouts (喝！看枪！杀！接招！休走！破！) — lively feel, never interrupts dialogue! */
  onPlayerAttackEffort(ctx: VoiceContext, kind: 'swing' | 'thrust' | 'charge' | 'hit' = 'swing'): boolean {
    this.ctxRef = ctx;
    if (!ctx.isZhaoYunVoice || this.muted) return false;
    const prob = kind === 'charge' ? 0.62 : kind === 'hit' ? 0.48 : kind === 'thrust' ? 0.44 : 0.36;
    if (Math.random() > prob) return false;
    const cd = kind === 'charge' ? 3.4 : 3.2;
    if (this.canFireCategory('zy_effort', 1.15, VoicePriority.EFFORT)) {
      const pool = kind === 'charge' ? ZY_CLIPS.chargeShout : ZY_CLIPS.effort;
      const clip = this.pickRandom('zy_effort', pool);
      // Only hide subtitle on pure 1-char breath "喝！"; show crisp words like "看枪！"/"杀！"/"破阵！"
      const quietSub = clip.id === 'zy_atk_01';
      return this.startSequence(
        [{ clip, speakerHeroId: 'zhaoyun', volumeMult: 0.86, hideSubtitle: quietSub }],
        VoicePriority.EFFORT,
        'zy_effort',
        cd
      );
    }
    return false;
  }

  /** Called on [Z] Musou art or War Roar stratagem */
  onPlayerMusou(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (!ctx.isZhaoYunVoice || this.muted) return;
    if (this.canFireCategory('zy_musou', 1.5, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('zy_musou', ZY_CLIPS.musou);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_musou', 11.0);
    }
  }

  /** Called on Ougi / low-HP execution start */
  onPlayerExecute(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (!ctx.isZhaoYunVoice || this.muted) return;
    if (this.canFireCategory('zy_exec', 2.0, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('zy_exec', ZY_CLIPS.exec);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_exec', 12.0);
    }
  }

  /** Called when player mounts horse manually or breaches fortress gate */
  onGateBreached(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (!ctx.isZhaoYunVoice || this.muted) return;
    const clip =
      ctx.battleId === 'changban' && !this.onceFired.has('zy_cb_gate')
        ? ZY_CLIPS.cbResolve[1]
        : ZY_CLIPS.gateBreach[0];
    this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_gate', 16.0, 'zy_cb_gate');
  }

  onManualMount(ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (!ctx.isZhaoYunVoice || this.muted || this.simTime < 2.2) return;
    if (this.canFireCategory('zy_mount', 2.0, VoicePriority.EFFORT)) {
      const clip = this.pickRandom('zy_mount', ZY_CLIPS.mount);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun', volumeMult: 0.88 }], VoicePriority.EFFORT, 'zy_mount', 10.0);
    }
  }

  /** Called when Xiahou Dun / Xu Chu triggers a telegraphed signature skill or Awakening phase */
  onBossSkill(heroId: string, isAwaken: boolean, hpRatio: number, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted) return;
    if (heroId !== 'xiahoudun' && heroId !== 'xuchu') return;
    const d = ctx.getHeroDist(heroId);
    if (d > 46 && !isAwaken) return;

    if (isAwaken) {
      const key = `${heroId}_awaken_${hpRatio < 0.42 ? 3 : 2}`;
      const clip =
        heroId === 'xiahoudun'
          ? hpRatio < 0.42
            ? XHD_CLIPS.phase3
            : XHD_CLIPS.phase2
          : hpRatio < 0.42
            ? XC_CLIPS.phase3
            : this.pickRandom('xc_p2', XC_CLIPS.phase2);
      this.startSequence(
        [{ clip, speakerHeroId: heroId }],
        VoicePriority.MILESTONE,
        `${heroId}_skill`,
        11.0,
        key
      );
      return;
    }

    // Regular signature skill: 62% chance, 11s cooldown per boss
    if (Math.random() > 0.62) return;
    if (this.canFireCategory(`${heroId}_skill`, 3.8, VoicePriority.REACTION)) {
      const pool = heroId === 'xiahoudun' ? XHD_CLIPS.skill : XC_CLIPS.skill;
      const clip = this.pickRandom(`${heroId}_skill`, pool);
      this.startSequence([{ clip, speakerHeroId: heroId }], VoicePriority.REACTION, `${heroId}_skill`, 11.0);
    }
  }

  /** Called when an enemy officer actively blocks/parries player spam */
  onBossGuard(heroId: string, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted || (heroId !== 'xiahoudun' && heroId !== 'xuchu')) return;
    if (ctx.getHeroDist(heroId) > 20 || Math.random() > 0.46) return;
    if (this.canFireCategory(`${heroId}_guard`, 4.0, VoicePriority.REACTION)) {
      const pool = heroId === 'xiahoudun' ? XHD_CLIPS.guard : XC_CLIPS.guard;
      const clip = this.pickRandom(`${heroId}_guard`, pool);
      this.startSequence([{ clip, speakerHeroId: heroId }], VoicePriority.REACTION, `${heroId}_guard`, 12.0);
    }
  }

  /** Called when Xiahou Dun / Xu Chu takes a solid heavy blow (>= 40 dmg or >= 3.5% max HP) */
  onBossHeavyHit(heroId: string, dmg: number, maxHp: number, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted || (heroId !== 'xiahoudun' && heroId !== 'xuchu')) return;
    if (dmg < Math.min(40, maxHp * 0.035) || Math.random() > 0.38) return;
    if (this.canFireCategory(`${heroId}_hurt`, 4.5, VoicePriority.REACTION)) {
      const pool = heroId === 'xiahoudun' ? XHD_CLIPS.hurt : XC_CLIPS.hurt;
      const clip = this.pickRandom(`${heroId}_hurt`, pool);
      this.startSequence([{ clip, speakerHeroId: heroId }], VoicePriority.REACTION, `${heroId}_hurt`, 13.0);
    }
  }

  /** Called when an enemy named officer is defeated! */
  onHeroDefeated(heroId: string, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (this.muted) return;
    const isCb = ctx.battleId === 'changban' && ctx.isZhaoYunVoice;

    if (heroId === 'xiahoudun') {
      if (isCb) {
        this.startSequence(DIALOGUE_ARCS.xhd_defeat, VoicePriority.CRITICAL, 'xhd_defeat', 999, 'xhd_defeat');
      } else {
        const clip = this.pickRandom('xhd_def', XHD_CLIPS.defeat);
        this.startSequence([{ clip }], VoicePriority.CRITICAL, 'xhd_defeat', 999, 'xhd_defeat');
      }
      return;
    }

    if (heroId === 'xuchu') {
      if (isCb) {
        this.startSequence(DIALOGUE_ARCS.xc_defeat, VoicePriority.CRITICAL, 'xc_defeat', 999, 'xc_defeat');
      } else {
        const clip = this.pickRandom('xc_def', XC_CLIPS.defeat);
        this.startSequence([{ clip }], VoicePriority.CRITICAL, 'xc_defeat', 999, 'xc_defeat');
      }
      return;
    }

    if (ctx.isZhaoYunVoice && this.canFireCategory('zy_kill_off', 4.0, VoicePriority.MILESTONE)) {
      const clip = this.pickRandom('zy_kill_off', ZY_CLIPS.killOfficer);
      this.startSequence([{ clip, speakerHeroId: 'zhaoyun' }], VoicePriority.MILESTONE, 'zy_kill_off', 14.0);
    }
  }

  /** Called on Victory or Defeat screen */
  onBattleFinished(victory: boolean, ctx: VoiceContext): void {
    this.ctxRef = ctx;
    if (!ctx.isZhaoYunVoice || this.muted) return;
    if (victory) {
      // If Xiahou Dun's defeat dialogue just started, let it play cleanly and append victory clip!
      const clip =
        ctx.battleId === 'changban'
          ? ZY_CLIPS.winChangban
          : ctx.isSolo || ctx.allyAlive <= 0
            ? this.pickRandom('zy_win', ZY_CLIPS.winSolo)
            : this.pickRandom('zy_win', [...ZY_CLIPS.winSolo, ...ZY_CLIPS.winArmy]);
      if (this.activeTurn && this.activePriority === VoicePriority.CRITICAL) {
        this.queue.push({ clip, pauseAfter: 0.4 });
      } else {
        this.startSequence([{ clip }], VoicePriority.CRITICAL, 'battle_end', 999, 'battle_end');
      }
    } else {
      const clip =
        ctx.battleId === 'changban'
          ? ZY_CLIPS.defeatChangban
          : this.pickRandom('zy_lose', ZY_CLIPS.defeat);
      this.startSequence([{ clip }], VoicePriority.CRITICAL, 'battle_end', 999, 'battle_end');
    }
  }

  /** QA trigger helper to verify any clip or multi-turn dialogue deterministically */
  debugPlayDialogue(arcKey: string): boolean {
    const turns = DIALOGUE_ARCS[arcKey];
    if (!turns) return false;
    this.stopAll();
    return this.startSequence(turns, VoicePriority.DIALOGUE);
  }

  getDebugState() {
    return {
      muted: this.muted,
      activeClipId: this.activeTurn?.clip.id ?? null,
      activeSpeaker: this.activeTurn?.clip.speaker ?? null,
      activeZh: this.activeTurn?.clip.zh ?? null,
      queueLen: this.queue.length,
      playedCount: this.playedCount,
      lastPlayedIds: [...this.lastPlayedIds],
      onceFired: [...this.onceFired],
      xhdParryHits: this.xhdParryHits,
      xcParryHits: this.xcParryHits,
    };
  }
}
