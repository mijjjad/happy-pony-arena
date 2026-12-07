/**
 * v9.8 · StandoffDuelDirector — 「孤刃一闪 · 对峙决斗」（测试版玩法）
 *
 * Inspired by *Ghost of Tsushima* standoffs & classic *Romance of the Three Kingdoms*
 * single combat (温酒斩华雄 / 三英战吕布 / 威震逍遥津):
 *   1. 2.39:1 wide cinema letterbox, live 3D battlefield skybox & fortress backdrop,
 *      low-angle Kurosawa side-profile two-shot with howling wind & pulsing heartbeat.
 *   2. Player HOLDS LMB / Space / screen to coil into drawn-blade stance (按刀蓄势).
 *   3. Rival executes authentic 3D body FEINTS (虚晃假动作) — no flare, no chime!
 *      Releasing early gets punished as 「抢刀失势」.
 *   4. True lethal opening erupts with a blazing 3D-projected golden cross-flare (十字刀芒),
 *      crystalline unsheathe bell chime (叮——!), and crimson calligraphy 「斩！」.
 *   5. Release inside the window to freeze time in GPU Selective-Crimson Kurosawa B&W,
 *      dash past the rival in a horizontal sumi-e ink cross-cut, and stamp exact reaction
 *      latency in milliseconds (ms) with persisted localStorage PB + downloadable 1200×675
 *      rice-paper souvenir PNG card for sharing on Bilibili comments!
 *
 * Fault-tolerant: ESC / exit button works from any phase, all temporary 3D rigs are
 * cleanly disposed (never touching shared TKMaterialBank materials), all logic is wrapped
 * so the main battlefield can never soft-lock.
 */

import * as THREE from 'three';
import {
  HERO_PROFILES,
  type BattleId,
  type HeroId,
  type HeroVisualProfile,
} from '../data/threeKingdoms.ts';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';
import { buildHeroGeneral, type HeroCharacterRig } from '../models/tkCharacters.ts';
import { createTKWeaponRig, type TKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';
import type { WeaponId } from '../weapons/specs.ts';

export type StandoffOutcome = 'perfect' | 'good' | 'early' | 'late' | 'cancelled';

export interface StandoffRoundResult {
  round: number;
  opponentId: HeroId;
  opponentNameZh: string;
  outcome: StandoffOutcome;
  reactionMs: number | null;
}

export interface StandoffGauntletStage {
  battleId: BattleId;
  stageNameZh: string;
  opponentId: HeroId;
  tauntZh: string;
  feints: number;
  perfectMs: number;
  windowMs: number;
}

export const STANDOFF_GAUNTLET: StandoffGauntletStage[] = [
  {
    battleId: 'hulao',
    stageNameZh: '第一阵 · 汜水关前',
    opponentId: 'huaxiong',
    tauntZh: '「关外诸侯，谁敢接我一斧？」',
    feints: 1,
    perfectMs: 210,
    windowMs: 500,
  },
  {
    battleId: 'xiaoyaojin',
    stageNameZh: '第二阵 · 逍遥津晨雾',
    opponentId: 'zhangliao',
    tauntZh: '「来者通名，刀锋之下不斩无名之辈！」',
    feints: 1,
    perfectMs: 195,
    windowMs: 445,
  },
  {
    battleId: 'changban',
    stageNameZh: '第三阵 · 长坂坡古道',
    opponentId: 'xiahoudun',
    tauntZh: '「既敢横枪拦路，便看你拔刀够不够快！」',
    feints: 2,
    perfectMs: 185,
    windowMs: 410,
  },
  {
    battleId: 'guandu',
    stageNameZh: '第四阵 · 乌巢火夜',
    opponentId: 'xuchu',
    tauntZh: '「哈哈哈！火光正好，一刀定生死！」',
    feints: 2,
    perfectMs: 175,
    windowMs: 380,
  },
  {
    battleId: 'hulao',
    stageNameZh: '终极阵 · 虎牢残阳',
    opponentId: 'lubu',
    tauntZh: '「天下英雄虽众，谁能接我方天一闪？」',
    feints: 2,
    perfectMs: 165,
    windowMs: 345,
  },
];

const PB_STORAGE_KEY = 'tk_standoff_best_ms_v1';
const STREAK_STORAGE_KEY = 'tk_standoff_best_clear_v1';

type Phase =
  | 'idle'
  | 'intro'
  | 'ready'
  | 'holding'
  | 'feint'
  | 'flash'
  | 'impact'
  | 'verdict'
  | 'summary';

interface WindPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vrot: number;
  alpha: number;
  color: string;
}

interface InkStreak {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  alpha: number;
}

export interface StandoffAudioCallbacks {
  onHeartbeat?: (intensity: number) => void;
  onFeint?: () => void;
  onFlash?: () => void;
  onCut?: (isPerfect: boolean) => void;
  onFail?: () => void;
  onVoiceTaunt?: (heroId: HeroId) => void;
  onVoiceKill?: (heroId: HeroId) => void;
}

export interface StartStandoffParams {
  mode: 'gauntlet' | 'battle_duel';
  camera: THREE.PerspectiveCamera;
  stageOrigin: THREE.Vector3;
  playerProfile: HeroVisualProfile;
  playerWeaponId: WeaponId;
  playerWeaponLabel: string;
  playerCustomSw?: string;
  opponentProfile?: HeroVisualProfile;
  stageLabelZh?: string;
  comfortMode: boolean;
  onRequestSwitchBattle?: (battleId: BattleId) => THREE.Vector3;
  onSetKurosawa?: (amount: number) => void;
  onUpdateSun?: (x: number, z: number, fx: number, fz: number) => void;
  onRestoreWorld?: () => void;
  onBattleResult?: (outcome: StandoffOutcome, reactionMs: number | null) => void;
  audio?: StandoffAudioCallbacks;
  glCanvas?: HTMLCanvasElement | null;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (t: number): number => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

function loadBestMs(): number | null {
  try {
    const v = parseInt(localStorage.getItem(PB_STORAGE_KEY) || '', 10);
    return Number.isFinite(v) && v >= 20 && v <= 2000 ? v : null;
  } catch {
    return null;
  }
}

function saveBestMs(ms: number): void {
  try {
    const prev = loadBestMs();
    if (prev === null || ms < prev) localStorage.setItem(PB_STORAGE_KEY, String(Math.round(ms)));
  } catch {
    /* ignore */
  }
}

function loadBestClear(): number {
  try {
    const v = parseInt(localStorage.getItem(STREAK_STORAGE_KEY) || '', 10);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

function saveBestClear(n: number): void {
  try {
    if (n > loadBestClear()) localStorage.setItem(STREAK_STORAGE_KEY, String(n));
  } catch {
    /* ignore */
  }
}

export class StandoffDuelDirector {
  public active = false;
  private scene: THREE.Scene;
  private mats: TKMaterialBank;
  private stageRoot = new THREE.Group();
  private playerRig: HeroCharacterRig | null = null;
  private foeRig: HeroCharacterRig | null = null;
  private flareWorldPos = new THREE.Vector3();
  private tmpProj = new THREE.Vector3();
  private tmpCam = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();

  private camera: THREE.PerspectiveCamera | null = null;
  private savedFov = 64;
  private params: StartStandoffParams | null = null;

  private phase: Phase = 'idle';
  private phaseT = 0;
  private clockT = 0;
  private roundIdx = 0;
  private results: StandoffRoundResult[] = [];
  private isHoldingInput = false;

  // Per-round randomized timing schedule
  private feintsTotal = 1;
  private feintsDone = 0;
  private nextEventDelay = 1.4;
  private perfectMs = 190;
  private windowMs = 460;
  private flashStartWallMs = 0;
  private lastOutcome: StandoffOutcome = 'good';
  private lastReactionMs: number | null = null;
  private heartbeatTimer = 0;
  private crossCutDone = false;
  private enemyCollapsed = false;
  private capturedShotDataUrl: string | null = null;

  // 2D atmospheric canvas layer (wind petals, golden cross-flare, sumi-e slash, vermilion spray)
  private rootEl: HTMLElement | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private petals: WindPetal[] = [];
  private inkStreaks: InkStreak[] = [];
  private slashAnim = 0;
  private slashIsPlayerWin = true;
  private flareScreenX = 0.58;
  private flareScreenY = 0.48;
  private flareIntensity = 0;

  // Cached DOM references
  private stageBadgeEl: HTMLElement | null = null;
  private matchupEl: HTMLElement | null = null;
  private tauntEl: HTMLElement | null = null;
  private promptEl: HTMLElement | null = null;
  private cueKanjiEl: HTMLElement | null = null;
  private verdictBoxEl: HTMLElement | null = null;
  private verdictSealEl: HTMLElement | null = null;
  private verdictTitleEl: HTMLElement | null = null;
  private verdictSubEl: HTMLElement | null = null;
  private verdictActionsEl: HTMLElement | null = null;
  private summaryBoxEl: HTMLElement | null = null;
  private cardPreviewEl: HTMLElement | null = null;
  private cardPreviewImg: HTMLImageElement | null = null;
  private pbBadgeEl: HTMLElement | null = null;
  private listenersBound = false;

  constructor(scene: THREE.Scene, mats: TKMaterialBank) {
    this.scene = scene;
    this.mats = mats;
    this.stageRoot.name = 'standoff-duel-stage';
    this.stageRoot.visible = false;
    this.scene.add(this.stageRoot);
    this.ensureDom();
  }

  private ensureDom(): void {
    if (typeof document === 'undefined' || this.rootEl) return;
    const root = document.createElement('div');
    root.id = 'standoff-overlay';
    root.className = 'so-overlay hidden';
    root.innerHTML = `
      <canvas class="so-fx-canvas"></canvas>
      <div class="so-bar so-bar-top">
        <div class="so-top-left">
          <button type="button" class="so-exit-btn" data-so-act="exit">← 退出对峙 [ESC]</button>
          <span class="so-beta-pill">BETA · 一闪试炼</span>
        </div>
        <div class="so-top-center">
          <span class="so-stage-badge">第一阵 · 虎牢关前</span>
        </div>
        <div class="so-top-right">
          <span class="so-pb-badge">最快一闪：-- ms</span>
        </div>
      </div>
      <div class="so-bar so-bar-bot">
        <div class="so-prompt hidden">
          <span class="so-hold-ring"><i></i></span>
          <span class="so-prompt-text">按住 <b>鼠标左键 / 空格 / 屏幕</b> 蓄势按刀 · 提防虚晃</span>
        </div>
      </div>
      <div class="so-intro-banner hidden">
        <div class="so-vs-tag">孤 刃 对 峙</div>
        <div class="so-matchup">关羽 <em>VS</em> 吕布</div>
        <div class="so-taunt">「谁敢接我一刀？」</div>
      </div>
      <div class="so-cue-kanji hidden">斩</div>
      <div class="so-verdict hidden">
        <div class="so-verdict-seal">极一闪</div>
        <div class="so-verdict-title">神速断魂 · 128 ms</div>
        <div class="so-verdict-sub">新纪录！敌将架势崩碎</div>
        <div class="so-verdict-actions"></div>
      </div>
      <div class="so-summary hidden"></div>
      <div class="so-card-preview hidden">
        <div class="so-cp-inner">
          <img class="so-cp-img" alt="一闪战报纪念卡" />
          <div class="so-cp-bar">
            <span>右键 / 长按图片即可保存分享至 B 站评论区</span>
            <button type="button" class="tk-btn ghost sm" data-so-act="close-preview">关闭</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);
    this.rootEl = root;
    this.canvasEl = root.querySelector('.so-fx-canvas');
    this.ctx = this.canvasEl?.getContext('2d') ?? null;
    this.stageBadgeEl = root.querySelector('.so-stage-badge');
    this.pbBadgeEl = root.querySelector('.so-pb-badge');
    this.matchupEl = root.querySelector('.so-matchup');
    this.tauntEl = root.querySelector('.so-taunt');
    this.promptEl = root.querySelector('.so-prompt');
    this.cueKanjiEl = root.querySelector('.so-cue-kanji');
    this.verdictBoxEl = root.querySelector('.so-verdict');
    this.verdictSealEl = root.querySelector('.so-verdict-seal');
    this.verdictTitleEl = root.querySelector('.so-verdict-title');
    this.verdictSubEl = root.querySelector('.so-verdict-sub');
    this.verdictActionsEl = root.querySelector('.so-verdict-actions');
    this.summaryBoxEl = root.querySelector('.so-summary');
    this.cardPreviewEl = root.querySelector('.so-card-preview');
    this.cardPreviewImg = root.querySelector('.so-cp-img');

    if (!this.listenersBound) {
      this.listenersBound = true;
      root.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-so-act]');
        if (!btn || !this.active) return;
        e.stopPropagation();
        const act = btn.dataset.soAct;
        if (act === 'exit') this.cancel();
        else if (act === 'next') this.advanceGauntlet();
        else if (act === 'retry-round') this.beginRound(this.roundIdx);
        else if (act === 'restart-gauntlet') {
          this.results = [];
          this.beginRound(0);
        } else if (act === 'finish-battle') this.finishBattleDuel();
        else if (act === 'export-card') this.exportSouvenirCard();
        else if (act === 'close-preview') this.cardPreviewEl?.classList.add('hidden');
      });

      root.addEventListener('pointerdown', (e) => {
        if (!this.active) return;
        if ((e.target as HTMLElement | null)?.closest('button, .so-summary, .so-card-preview')) return;
        if (e.button === 2) return;
        e.preventDefault();
        this.handleHoldStart();
      });

      window.addEventListener('pointerup', () => {
        if (!this.active || !this.isHoldingInput) return;
        this.handleHoldRelease();
      });

      window.addEventListener('pointercancel', () => {
        if (!this.active || !this.isHoldingInput) return;
        this.isHoldingInput = false;
      });

      window.addEventListener('keydown', (e) => {
        if (!this.active) return;
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.cancel();
          return;
        }
        if (e.code === 'Space' && !e.repeat) {
          e.preventDefault();
          e.stopPropagation();
          if (this.phase === 'verdict') {
            this.triggerPrimaryVerdictAction();
          } else {
            this.handleHoldStart();
          }
        }
      }, true);

      window.addEventListener('keyup', (e) => {
        if (!this.active) return;
        if (e.code === 'Space') {
          e.preventDefault();
          e.stopPropagation();
          if (this.isHoldingInput) this.handleHoldRelease();
        }
      }, true);
    }
  }

  private triggerPrimaryVerdictAction(): void {
    const primary = this.verdictActionsEl?.querySelector<HTMLButtonElement>('button[data-so-primary="1"]');
    primary?.click();
  }

  public start(params: StartStandoffParams): void {
    try {
      this.ensureDom();
      this.cleanupRigs();
      this.params = params;
      this.camera = params.camera;
      this.savedFov = params.camera.fov;
      this.active = true;
      this.clockT = 0;
      this.roundIdx = 0;
      this.results = [];
      this.isHoldingInput = false;
      this.capturedShotDataUrl = null;
      this.stageRoot.visible = true;
      this.rootEl?.classList.remove('hidden');
      this.summaryBoxEl?.classList.add('hidden');
      this.cardPreviewEl?.classList.add('hidden');
      this.resizeCanvas();
      this.refreshPbBadge();

      const hudEl = document.getElementById('screen-hud');
      if (hudEl) hudEl.style.opacity = '0';

      this.beginRound(0);
    } catch {
      this.cancel();
    }
  }

  private refreshPbBadge(): void {
    if (!this.pbBadgeEl) return;
    const pb = loadBestMs();
    this.pbBadgeEl.textContent = pb !== null ? `最快一闪：${pb} ms` : '最快一闪：-- ms';
  }

  private resizeCanvas(): void {
    if (!this.canvasEl) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(320, window.innerWidth || 1280);
    const h = Math.max(200, window.innerHeight || 720);
    if (this.canvasEl.width !== Math.round(w * dpr) || this.canvasEl.height !== Math.round(h * dpr)) {
      this.canvasEl.width = Math.round(w * dpr);
      this.canvasEl.height = Math.round(h * dpr);
    }
  }

  private seedWindPetals(battleId: BattleId): void {
    this.petals = [];
    const palette =
      battleId === 'guandu'
        ? ['#ff9c42', '#ff5a22', '#ffd480']
        : battleId === 'tongguan'
          ? ['#eef6ff', '#d4e8fa', '#ffffff']
          : battleId === 'changban'
            ? ['#f7d2d8', '#fff0e6', '#d8e8c8']
            : battleId === 'fancheng'
              ? ['#b6d2eb', '#90b4d4', '#dceafa']
              : ['#e8a44a', '#c95c2b', '#f2cf7e', '#8e381c'];
    const n = 34;
    for (let i = 0; i < n; i++) {
      this.petals.push({
        x: Math.random(),
        y: Math.random(),
        vx: 0.08 + Math.random() * 0.16,
        vy: battleId === 'guandu' ? -(0.03 + Math.random() * 0.06) : 0.02 + Math.random() * 0.05,
        size: battleId === 'fancheng' ? 1.8 : 2.8 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 3.8,
        alpha: 0.35 + Math.random() * 0.55,
        color: palette[i % palette.length],
      });
    }
  }

  private beginRound(idx: number): void {
    if (!this.params) return;
    this.cleanupRigs();
    this.params.onSetKurosawa?.(0);
    this.roundIdx = idx;
    this.isHoldingInput = false;
    this.inkStreaks = [];
    this.slashAnim = 0;
    this.flareIntensity = 0;
    this.crossCutDone = false;
    this.enemyCollapsed = false;
    this.heartbeatTimer = 0;

    const isGauntlet = this.params.mode === 'gauntlet';
    const stage = STANDOFF_GAUNTLET[Math.min(idx, STANDOFF_GAUNTLET.length - 1)];

    let origin = this.params.stageOrigin.clone();
    let battleId: BattleId = 'hulao';
    let foeProf: HeroVisualProfile;
    let stageLabel: string;
    let tauntText: string;

    if (isGauntlet) {
      battleId = stage.battleId;
      if (this.params.onRequestSwitchBattle) {
        origin = this.params.onRequestSwitchBattle(stage.battleId).clone();
      }
      foeProf = HERO_PROFILES[stage.opponentId] ?? HERO_PROFILES.lubu;
      // Avoid mirror opponent if player picked the exact same hero (swap to Lu Bu or Guan Yu!)
      if (foeProf.id === this.params.playerProfile.id) {
        foeProf = foeProf.id === 'lubu' ? HERO_PROFILES.guanyu : HERO_PROFILES.lubu;
      }
      stageLabel = `${stage.stageNameZh}（${idx + 1}/${STANDOFF_GAUNTLET.length}）`;
      tauntText = stage.tauntZh;
      this.feintsTotal = stage.feints;
      this.perfectMs = stage.perfectMs;
      this.windowMs = stage.windowMs;
    } else {
      foeProf = this.params.opponentProfile ?? HERO_PROFILES.huaxiong;
      stageLabel = this.params.stageLabelZh ?? '战阵邀战 · 一闪对峙';
      tauntText = `「${foeProf.titleZh ?? '敌将'}在此，拔刃吧！」`;
      this.feintsTotal = foeProf.id === 'lubu' ? 2 : 1;
      this.perfectMs = foeProf.id === 'lubu' ? 175 : 200;
      this.windowMs = foeProf.id === 'lubu' ? 390 : 465;
    }

    this.feintsDone = 0;
    this.stageRoot.position.copy(origin);
    this.stageRoot.rotation.set(0, 0, 0);
    this.seedWindPetals(battleId);

    // Build player warrior rig (facing +X toward rival on right!)
    const pRig = buildHeroGeneral(this.params.playerProfile, this.mats);
    const oldW = pRig.weapon;
    const wParent = oldW.root.parent;
    if (wParent) wParent.remove(oldW.root);
    oldW.dispose();
    const useWId: WeaponId =
      this.params.playerWeaponId === 'crossbow' && !this.params.playerCustomSw
        ? 'guandao'
        : this.params.playerWeaponId;
    const nextW: TKWeaponRig = createTKWeaponRig(useWId, this.mats, {
      swordsmithOverrideId: this.params.playerCustomSw,
      shieldColor: this.params.playerProfile.robeColor,
      forHero: true,
    });
    nextW.root.position.set(0, -0.31, 0.025);
    nextW.root.rotation.set(Math.PI * 0.42, 0, 0);
    if (wParent) wParent.add(nextW.root);
    (pRig as { weapon: TKWeaponRig }).weapon = nextW;
    if (nextW.shieldGroup) nextW.shieldGroup.visible = false;
    pRig.telegraphGlint.visible = false;
    pRig.root.position.set(-3.4, 0, 0);
    pRig.root.rotation.set(0, Math.PI * 0.5, 0);
    this.stageRoot.add(pRig.root);
    this.playerRig = pRig;

    // Build rival named general rig (facing -X toward player on left!)
    const fRig = buildHeroGeneral(foeProf, this.mats);
    if (fRig.weapon.shieldGroup) fRig.weapon.shieldGroup.visible = false;
    fRig.telegraphGlint.visible = false;
    fRig.root.position.set(3.4, 0, 0);
    fRig.root.rotation.set(0, -Math.PI * 0.5, 0);
    this.stageRoot.add(fRig.root);
    this.foeRig = fRig;

    // Populate cinematic HUD typography
    if (this.stageBadgeEl) this.stageBadgeEl.textContent = stageLabel;
    if (this.matchupEl) {
      this.matchupEl.innerHTML = `${this.params.playerProfile.nameZh} <em>VS</em> ${foeProf.nameZh}`;
    }
    if (this.tauntEl) this.tauntEl.textContent = tauntText;
    this.rootEl?.querySelector('.so-intro-banner')?.classList.remove('hidden');
    this.promptEl?.classList.add('hidden');
    this.cueKanjiEl?.classList.add('hidden');
    this.verdictBoxEl?.classList.add('hidden');
    this.summaryBoxEl?.classList.add('hidden');

    this.phase = 'intro';
    this.phaseT = 0;
    this.params.audio?.onVoiceTaunt?.(foeProf.id as HeroId);
    this.poseAndFrame(0);
  }

  private handleHoldStart(): void {
    if (this.phase === 'intro' && this.phaseT > 0.35) {
      // Allow eager players to immediately enter coiled stance!
      this.enterHoldingPhase();
      return;
    }
    if (this.phase === 'ready') {
      this.enterHoldingPhase();
      return;
    }
    if (this.phase === 'flash') {
      // Forgiving tap-fallback if player wasn't holding yet when flash hit!
      this.resolveFlashReaction();
    }
  }

  private enterHoldingPhase(): void {
    this.isHoldingInput = true;
    this.phase = 'holding';
    this.phaseT = 0;
    this.nextEventDelay = 1.05 + Math.random() * 1.15;
    this.rootEl?.querySelector('.so-intro-banner')?.classList.add('hidden');
    if (this.promptEl) {
      this.promptEl.classList.remove('hidden');
      this.promptEl.classList.add('holding');
      const txt = this.promptEl.querySelector('.so-prompt-text');
      if (txt) txt.innerHTML = '<b>按刀蓄势中…</b> 盯紧敌将刀尖金芒，见「斩」松手！';
    }
  }

  private handleHoldRelease(): void {
    this.isHoldingInput = false;
    if (this.phase === 'holding' || this.phase === 'feint') {
      // Baited early release! (Give tiny 0.14s grace right after starting hold so accidental micro-click re-prompts)
      if (this.phase === 'holding' && this.feintsDone === 0 && this.phaseT < 0.16) {
        this.phase = 'ready';
        this.phaseT = 0;
        this.showReadyPrompt();
        return;
      }
      this.enterImpact('early', null);
    } else if (this.phase === 'flash') {
      this.resolveFlashReaction();
    }
  }

  private resolveFlashReaction(): void {
    const ms = Math.max(45, Math.round(performance.now() - this.flashStartWallMs));
    if (ms <= this.perfectMs) {
      this.enterImpact('perfect', ms);
    } else if (ms <= this.windowMs) {
      this.enterImpact('good', ms);
    } else {
      this.enterImpact('late', ms);
    }
  }

  private showReadyPrompt(): void {
    if (!this.promptEl) return;
    this.promptEl.classList.remove('hidden', 'holding');
    const txt = this.promptEl.querySelector('.so-prompt-text');
    if (txt) txt.innerHTML = '按住 <b>鼠标左键 / 空格 / 屏幕</b> 蓄势按刀 · 切勿被虚晃欺骗';
  }

  private enterFlashPhase(): void {
    this.phase = 'flash';
    this.phaseT = 0;
    this.flashStartWallMs = performance.now();
    this.flareIntensity = 1.0;
    this.promptEl?.classList.add('hidden');
    if (this.cueKanjiEl) {
      this.cueKanjiEl.textContent = '斩';
      this.cueKanjiEl.classList.remove('hidden', 'is-feint');
      this.cueKanjiEl.classList.add('pop');
    }
    this.params?.audio?.onFlash?.();
  }

  private enterImpact(outcome: StandoffOutcome, reactionMs: number | null): void {
    this.phase = 'impact';
    this.phaseT = 0;
    this.lastOutcome = outcome;
    this.lastReactionMs = reactionMs;
    this.crossCutDone = false;
    this.enemyCollapsed = false;
    this.flareIntensity = 0;
    this.cueKanjiEl?.classList.add('hidden');
    this.promptEl?.classList.add('hidden');

    const won = outcome === 'perfect' || outcome === 'good';
    this.slashIsPlayerWin = won;
    this.slashAnim = 1.0;

    if (won) {
      if (reactionMs !== null) saveBestMs(reactionMs);
      this.refreshPbBadge();
      this.params?.onSetKurosawa?.(outcome === 'perfect' ? 1.0 : 0.78);
      this.params?.audio?.onCut?.(outcome === 'perfect');
      if (this.params) this.params.audio?.onVoiceKill?.(this.params.playerProfile.id as HeroId);
      // Spawn dramatic sumi-e black & crimson-vermilion ink spray across center band!
      for (let i = 0; i < 42; i++) {
        const ang = (Math.random() - 0.5) * 0.52 + (Math.random() < 0.5 ? 0 : Math.PI);
        const spd = 0.25 + Math.random() * 0.95;
        this.inkStreaks.push({
          x: 0.48 + (Math.random() - 0.5) * 0.14,
          y: 0.48 + (Math.random() - 0.5) * 0.08,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd * 0.65,
          r: 3 + Math.random() * 14,
          color: i % 3 === 0 ? '#c9121a' : i % 3 === 1 ? '#0e0b0a' : '#ff2e22',
          alpha: 0.88,
        });
      }
    } else {
      this.params?.onSetKurosawa?.(0.35);
      this.params?.audio?.onFail?.();
    }
  }

  private captureMomentFrame(): void {
    try {
      const gl = this.params?.glCanvas;
      if (!gl || !gl.width || !gl.height) return;
      const tmp = document.createElement('canvas');
      tmp.width = 640;
      tmp.height = 360;
      const tctx = tmp.getContext('2d');
      if (!tctx) return;
      tctx.drawImage(gl, 0, 0, 640, 360);
      this.capturedShotDataUrl = tmp.toDataURL('image/jpeg', 0.82);
    } catch {
      /* ignore cross-origin or WebGL buffer restrictions */
    }
  }

  private enterVerdict(): void {
    this.phase = 'verdict';
    this.phaseT = 0;
    this.slashAnim = 0;
    this.inkStreaks = [];
    this.params?.onSetKurosawa?.(this.lastOutcome === 'perfect' ? 0.35 : 0.0);

    const foeName = this.foeRig?.profile.nameZh ?? '敌将';
    const foeId = (this.foeRig?.profile.id ?? 'huaxiong') as HeroId;
    const isGauntlet = this.params?.mode === 'gauntlet';
    const won = this.lastOutcome === 'perfect' || this.lastOutcome === 'good';

    if (won && this.params?.glCanvas) {
      this.captureMomentFrame();
    }

    if (isGauntlet && won) {
      this.results.push({
        round: this.roundIdx + 1,
        opponentId: foeId,
        opponentNameZh: foeName,
        outcome: this.lastOutcome,
        reactionMs: this.lastReactionMs,
      });
      saveBestClear(this.results.length);
    }

    const pb = loadBestMs();
    const isNewPb = won && this.lastReactionMs !== null && pb === this.lastReactionMs;

    if (this.verdictSealEl) {
      this.verdictSealEl.textContent =
        this.lastOutcome === 'perfect'
          ? '极·一闪'
          : this.lastOutcome === 'good'
            ? '破敌斩'
            : this.lastOutcome === 'early'
              ? '抢刀失势'
              : '迟疑受创';
      this.verdictSealEl.className = `so-verdict-seal ${won ? 'win' : 'lose'} stamped`;
    }
    if (this.verdictTitleEl) {
      this.verdictTitleEl.textContent =
        this.lastOutcome === 'perfect'
          ? `神速断魂 · ${this.lastReactionMs} ms${isNewPb ? '（新纪录！）' : ''}`
          : this.lastOutcome === 'good'
            ? `一闪破阵 · ${this.lastReactionMs} ms`
            : this.lastOutcome === 'early'
              ? `中了${foeName}虚晃！`
              : `慢了一瞬 · ${this.lastReactionMs ?? `>${this.windowMs}`} ms`;
    }
    if (this.verdictSubEl) {
      this.verdictSubEl.textContent =
        this.lastOutcome === 'perfect'
          ? isGauntlet
            ? `刀光未落，${foeName}已轰然跪地！`
            : `${foeName}重创 -58% 气血、架势崩碎 · 斗气 +45 · 士气 +20`
          : this.lastOutcome === 'good'
            ? isGauntlet
              ? `干净利落斩破${foeName}杀招！`
              : `${foeName}受创 -38% 气血 · 斗气 +28 · 士气 +12`
            : this.lastOutcome === 'early'
              ? '敌将只是踏步虚晃，刀尖未亮金芒时切勿松手！'
              : '看到「斩」字金芒与剑鸣瞬间立即松手！';
    }

    if (this.verdictActionsEl) {
      if (isGauntlet) {
        if (won && this.roundIdx + 1 < STANDOFF_GAUNTLET.length) {
          const nextName = HERO_PROFILES[STANDOFF_GAUNTLET[this.roundIdx + 1].opponentId]?.nameZh ?? '下一将';
          this.verdictActionsEl.innerHTML = `
            <button type="button" class="tk-btn primary md" data-so-act="next" data-so-primary="1">迎战下一将：${nextName} [空格]</button>
            <button type="button" class="tk-btn ghost md" data-so-act="export-card">导出水墨战报卡</button>
          `;
        } else if (won) {
          this.verdictActionsEl.innerHTML = `
            <button type="button" class="tk-btn primary md" data-so-act="next" data-so-primary="1">查看五将全胜印章 [空格]</button>
          `;
        } else {
          this.verdictActionsEl.innerHTML = `
            <button type="button" class="tk-btn primary md" data-so-act="retry-round" data-so-primary="1">再战${foeName} [空格]</button>
            ${this.results.length > 0 ? '<button type="button" class="tk-btn ghost md" data-so-act="export-card">导出战报卡</button>' : ''}
            <button type="button" class="tk-btn ghost md" data-so-act="exit">返回封面</button>
          `;
        }
      } else {
        this.verdictActionsEl.innerHTML = `
          <button type="button" class="tk-btn primary md" data-so-act="finish-battle" data-so-primary="1">回到千军战场 [空格]</button>
          ${won ? '<button type="button" class="tk-btn ghost md" data-so-act="export-card">导出战报卡</button>' : ''}
        `;
      }
    }
    this.verdictBoxEl?.classList.remove('hidden');
  }

  private advanceGauntlet(): void {
    if (this.roundIdx + 1 < STANDOFF_GAUNTLET.length) {
      this.beginRound(this.roundIdx + 1);
    } else {
      this.showGauntletSummary();
    }
  }

  private computeRank(): { title: string; seal: string; avgMs: number; bestMs: number; perfects: number } {
    const times = this.results.map((r) => r.reactionMs).filter((x): x is number => x !== null);
    const avgMs = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;
    const bestMs = times.length ? Math.min(...times) : loadBestMs() ?? 0;
    const perfects = this.results.filter((r) => r.outcome === 'perfect').length;
    if (this.results.length >= 5 && perfects >= 4) return { title: '剑圣无双', seal: '神', avgMs, bestMs, perfects };
    if (this.results.length >= 5) return { title: '绝世飞将', seal: '绝', avgMs, bestMs, perfects };
    if (perfects >= 2 || (bestMs > 0 && bestMs <= 165)) return { title: '万人敌', seal: '烈', avgMs, bestMs, perfects };
    if (this.results.length >= 2) return { title: '虎威先锋', seal: '勇', avgMs, bestMs, perfects };
    return { title: '铁血校尉', seal: '誓', avgMs, bestMs, perfects };
  }

  private showGauntletSummary(): void {
    this.phase = 'summary';
    this.verdictBoxEl?.classList.add('hidden');
    if (!this.summaryBoxEl || !this.params) return;
    const rk = this.computeRank();
    const rows = this.results
      .map(
        (r) => `
        <div class="so-sum-row">
          <span>第${r.round}阵 · ${r.opponentNameZh}</span>
          <b class="${r.outcome === 'perfect' ? 'gold' : ''}">${r.outcome === 'perfect' ? '极·一闪' : '破敌斩'} · ${r.reactionMs ?? '--'} ms</b>
        </div>`
      )
      .join('');
    this.summaryBoxEl.innerHTML = `
      <div class="so-sum-head">
        <span class="so-sum-seal">${rk.seal}</span>
        <div>
          <div class="so-sum-kicker">五将连斩 · 试炼通关</div>
          <h3 class="so-sum-title">${rk.title}</h3>
          <div class="so-sum-hero">${this.params.playerProfile.nameZh} · ${this.params.playerWeaponLabel}</div>
        </div>
      </div>
      <div class="so-sum-kpis">
        <div><small>最快一闪</small><b>${rk.bestMs} ms</b></div>
        <div><small>平均反应</small><b>${rk.avgMs} ms</b></div>
        <div><small>极·一闪</small><b>${rk.perfects} / ${this.results.length}</b></div>
      </div>
      <div class="so-sum-list">${rows}</div>
      <div class="so-sum-btns">
        <button type="button" class="tk-btn primary md" data-so-act="export-card">导出水墨战报卡 PNG</button>
        <button type="button" class="tk-btn secondary md" data-so-act="restart-gauntlet">刷新更快纪录</button>
        <button type="button" class="tk-btn ghost md" data-so-act="exit">返回主界面</button>
      </div>
    `;
    this.summaryBoxEl.classList.remove('hidden');
  }

  /** Pure 2D Canvas 1200×675 antique rice-paper & vermilion-seal souvenir PNG generator (zero external assets!) */
  private exportSouvenirCard(): void {
    if (!this.params) return;
    try {
      const W = 1200;
      const H = 675;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const ctx = c.getContext('2d');
      if (!ctx) return;

      const drawBody = (bgImg: HTMLImageElement | null) => {
        // Warm antique lacquer & rice-paper backdrop
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, '#16110e');
        bgGrad.addColorStop(0.55, '#211812');
        bgGrad.addColorStop(1, '#100c0a');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // Optional blurred/dimmed live 3D duel capture behind the calligraphy!
        if (bgImg) {
          ctx.save();
          ctx.globalAlpha = 0.42;
          ctx.drawImage(bgImg, 0, 0, W, H);
          ctx.restore();
          const scrim = ctx.createLinearGradient(0, 0, W, 0);
          scrim.addColorStop(0, 'rgba(14,10,8,0.86)');
          scrim.addColorStop(0.55, 'rgba(14,10,8,0.52)');
          scrim.addColorStop(1, 'rgba(14,10,8,0.84)');
          ctx.fillStyle = scrim;
          ctx.fillRect(0, 0, W, H);
        }

        // Bold diagonal crimson-ink brush slash motif
        ctx.save();
        ctx.translate(W * 0.5, H * 0.56);
        ctx.rotate(-0.14);
        const sg = ctx.createLinearGradient(-560, 0, 560, 0);
        sg.addColorStop(0, 'rgba(180,22,22,0)');
        sg.addColorStop(0.3, 'rgba(180,22,22,0.72)');
        sg.addColorStop(0.65, 'rgba(235,58,38,0.85)');
        sg.addColorStop(1, 'rgba(180,22,22,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(-580, -3);
        ctx.quadraticCurveTo(0, -18, 580, 0);
        ctx.quadraticCurveTo(0, 14, -580, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Double Han bronze filigree border
        ctx.strokeStyle = 'rgba(218,176,102,0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(28, 28, W - 56, H - 56);
        ctx.strokeStyle = 'rgba(218,176,102,0.24)';
        ctx.lineWidth = 1;
        ctx.strokeRect(38, 38, W - 76, H - 76);

        // Header line
        ctx.fillStyle = '#e5be72';
        ctx.font = '700 22px "Noto Serif SC", serif';
        ctx.fillText('三国 · 铁血誓  ｜  孤刃一闪 · 战功录', 74, 96);
        ctx.fillStyle = 'rgba(240,226,196,0.58)';
        ctx.font = '400 17px "Noto Serif SC", serif';
        ctx.fillText('THREE KINGDOMS: IRON VOW  ·  STANDOFF RECORD', 74, 126);

        const rk = this.computeRank();
        const showBest =
          this.lastReactionMs !== null && this.results.length === 0
            ? this.lastReactionMs
            : rk.bestMs || this.lastReactionMs || 0;

        // Giant hero & weapon title
        ctx.fillStyle = '#fff3d6';
        ctx.font = '700 68px "Noto Serif SC", serif';
        ctx.fillText(this.params!.playerProfile.nameZh, 74, 244);
        ctx.fillStyle = '#e8c27a';
        ctx.font = '400 26px "Noto Serif SC", serif';
        ctx.fillText(`佩兵：${this.params!.playerWeaponLabel}`, 74, 290);

        // Reaction speed hero metric
        ctx.fillStyle = 'rgba(255,235,190,0.68)';
        ctx.font = '400 20px "Noto Serif SC", serif';
        ctx.fillText('最快拔刀一闪反应', 74, 412);
        ctx.fillStyle = '#ffd978';
        ctx.font = '700 84px "Noto Serif SC", serif';
        ctx.fillText(`${showBest > 0 ? showBest : '--'} ms`, 74, 496);

        ctx.fillStyle = 'rgba(245,232,204,0.82)';
        ctx.font = '400 22px "Noto Serif SC", serif';
        const subLine =
          this.results.length > 0
            ? `连斩 ${this.results.length} 员名将  ·  平均反应 ${rk.avgMs} ms  ·  极·一闪 ${rk.perfects} 次`
            : `一闪破敌：${this.foeRig?.profile.nameZh ?? '敌将'}  ·  ${this.lastOutcome === 'perfect' ? '极·一闪' : '破敌斩'}`;
        ctx.fillText(subLine, 74, 548);

        // Right-side vermilion wax seal stamp
        const sx = W - 242;
        const sy = 158;
        ctx.save();
        ctx.translate(sx + 76, sy + 76);
        ctx.rotate(0.06);
        ctx.fillStyle = '#a81816';
        ctx.fillRect(-76, -76, 152, 152);
        ctx.strokeStyle = '#f5d2c8';
        ctx.lineWidth = 4;
        ctx.strokeRect(-66, -66, 132, 132);
        ctx.fillStyle = '#fff1ea';
        ctx.font = '700 84px "Noto Serif SC", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(rk.seal, 0, 4);
        ctx.restore();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffe5ab';
        ctx.font = '700 36px "Noto Serif SC", serif';
        ctx.fillText(rk.title, sx + 76, sy + 206);
        ctx.fillStyle = 'rgba(240,220,185,0.62)';
        ctx.font = '400 18px "Noto Serif SC", serif';
        ctx.fillText('历史评定', sx + 76, sy + 238);
        ctx.textAlign = 'left';

        // Footer
        ctx.fillStyle = 'rgba(235,214,174,0.52)';
        ctx.font = '400 16px "Noto Serif SC", serif';
        ctx.fillText('240Hz 物理刀剑 × 千人沙盘  ·  纯网页免下载即点即玩', 74, H - 56);
        ctx.textAlign = 'right';
        ctx.fillText(new Date().toISOString().slice(0, 10), W - 74, H - 56);

        const pngUrl = c.toDataURL('image/png');
        if (this.cardPreviewImg && this.cardPreviewEl) {
          this.cardPreviewImg.src = pngUrl;
          this.cardPreviewEl.classList.remove('hidden');
        }
        try {
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `iron-vow-standoff-${showBest || 'card'}ms.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } catch {
          /* preview modal already visible as sandbox-safe fallback */
        }
      };

      if (this.capturedShotDataUrl) {
        const img = new Image();
        img.onload = () => drawBody(img);
        img.onerror = () => drawBody(null);
        img.src = this.capturedShotDataUrl;
      } else {
        drawBody(null);
      }
    } catch {
      /* never crash on export */
    }
  }

  public update(rawDt: number): void {
    if (!this.active) return;
    try {
      const dt = Math.max(0, Math.min(0.05, rawDt));
      this.clockT += dt;
      this.phaseT += dt;

      if (this.phase === 'intro') {
        if (this.phaseT >= 1.35) {
          this.phase = 'ready';
          this.phaseT = 0;
          this.showReadyPrompt();
        }
      } else if (this.phase === 'holding') {
        // Accelerating tense heartbeat drum!
        const tension = clamp01((this.feintsDone + this.phaseT / Math.max(0.8, this.nextEventDelay)) / (this.feintsTotal + 1));
        const beatInterval = lerp(0.86, 0.44, tension);
        this.heartbeatTimer -= dt;
        if (this.heartbeatTimer <= 0) {
          this.heartbeatTimer = beatInterval;
          this.params?.audio?.onHeartbeat?.(0.45 + tension * 0.55);
        }
        if (this.phaseT >= this.nextEventDelay) {
          if (this.feintsDone < this.feintsTotal) {
            this.feintsDone++;
            this.phase = 'feint';
            this.phaseT = 0;
            this.params?.audio?.onFeint?.();
          } else {
            this.enterFlashPhase();
          }
        }
      } else if (this.phase === 'feint') {
        if (this.phaseT >= 0.58) {
          this.phase = 'holding';
          this.phaseT = 0;
          this.nextEventDelay = 0.72 + Math.random() * 1.15;
        }
      } else if (this.phase === 'flash') {
        const elapsedMs = performance.now() - this.flashStartWallMs;
        if (elapsedMs > this.windowMs) {
          this.enterImpact('late', Math.round(elapsedMs));
        }
      } else if (this.phase === 'impact') {
        if (this.phaseT >= 1.35) {
          this.enterVerdict();
        }
      }

      this.poseAndFrame(dt);
      this.render2DFx(dt);
    } catch {
      this.cancel();
    }
  }

  /** QA helper to jump straight to a specific visual phase for screenshot verification */
  public debugSetPhase(target: 'intro' | 'holding' | 'flash' | 'impact_perfect' | 'verdict_perfect'): void {
    if (!this.active) return;
    if (target === 'intro') {
      this.phase = 'intro';
      this.phaseT = 0.6;
      this.rootEl?.querySelector('.so-intro-banner')?.classList.remove('hidden');
      this.promptEl?.classList.add('hidden');
      this.cueKanjiEl?.classList.add('hidden');
      this.verdictBoxEl?.classList.add('hidden');
      this.params?.onSetKurosawa?.(0);
    } else if (target === 'holding') {
      this.enterHoldingPhase();
      this.phaseT = 0.65;
    } else if (target === 'flash') {
      this.enterFlashPhase();
      this.phaseT = 0.08;
    } else if (target === 'impact_perfect') {
      this.enterImpact('perfect', 118);
      this.phaseT = 0.22;
    } else if (target === 'verdict_perfect') {
      this.enterImpact('perfect', 118);
      this.phaseT = 1.35;
      this.poseAndFrame(0.016);
      this.enterVerdict();
    }
    this.poseAndFrame(0.016);
    this.render2DFx(0.016);
  }

  private poseAndFrame(dt: number): void {
    if (!this.camera || !this.playerRig || !this.foeRig) return;
    const p = this.playerRig;
    const f = this.foeRig;
    const t = this.clockT;
    const comfort = Boolean(this.params?.comfortMode);

    // Base heroic facing stance (-3.4 vs +3.4 along local X, live fortress behind -Z!)
    let px = -3.4;
    let fx = 3.4;
    let pCrouch = 0;
    let fLunge = 0;
    let fCollapse = 0;
    let pYaw = Math.PI * 0.5;
    let fYaw = -Math.PI * 0.5;

    if (this.phase === 'holding' || this.phase === 'feint') {
      pCrouch = 1;
    }
    if (this.phase === 'feint') {
      // Sharp believable half-step lunge + shoulder drop (NO flash!)
      const ft = this.phaseT / 0.58;
      const bump = Math.sin(clamp01(ft) * Math.PI);
      fx = 3.4 - bump * 0.92;
      fLunge = bump * 0.58;
    } else if (this.phase === 'flash') {
      const k = smooth(clamp01(this.phaseT / 0.28));
      pCrouch = 1;
      fx = lerp(3.4, 0.8, k);
      fLunge = 0.4 + k * 0.8;
    } else if (this.phase === 'impact' || this.phase === 'verdict' || this.phase === 'summary') {
      const won = this.lastOutcome === 'perfect' || this.lastOutcome === 'good';
      const it = this.phase === 'impact' ? this.phaseT : 1.5;
      if (won) {
        if (it < 0.26) {
          // Pure frozen clash peak!
          px = -0.7;
          fx = 0.7;
          pCrouch = 0.8;
        } else {
          // Explosive side-swapping cross-cut dash -> dramatic back-to-back stillness!
          const dash = smooth(clamp01((it - 0.26) / 0.16));
          px = lerp(-0.7, 3.15, dash);
          fx = lerp(0.7, -2.85, dash);
          this.crossCutDone = dash >= 0.99;
          if (it > 0.78) {
            fCollapse = smooth(clamp01((it - 0.78) / 0.36));
            this.enemyCollapsed = fCollapse > 0.5;
          }
        }
      } else {
        const recoil = smooth(clamp01(it / 0.32));
        px = lerp(-1.8, -4.3, recoil);
        fx = lerp(1.5, 0.2, recoil);
        pCrouch = -0.35 * recoil;
      }
    }

    // Apply player rig pose
    p.root.position.set(px, -Math.max(0, pCrouch) * 0.18, 0);
    p.root.rotation.set(0, pYaw, 0);
    const breath = Math.sin(t * (pCrouch > 0.5 ? 4.4 : 2.1)) * 0.025;
    if (this.crossCutDone && this.slashIsPlayerWin) {
      // Iconic back-to-back blade-extended post-cut stillness!
      p.torsoPivot.rotation.set(0.14, 0.45, -0.06);
      p.headPivot.rotation.set(-0.04, -0.38, 0);
      p.rShoulder.rotation.set(-0.22, 0.85, -1.18);
      p.rElbow.rotation.set(-0.18, 0.1, 0);
      p.lShoulder.rotation.set(0.32, -0.25, 0.55);
      p.lElbow.rotation.set(-0.6, 0, 0);
      p.rHip.rotation.set(-0.24, 0, -0.14);
      p.lHip.rotation.set(0.28, 0, 0.12);
      p.rKnee.rotation.set(0.32, 0, 0);
      p.lKnee.rotation.set(0.14, 0, 0);
    } else if (pCrouch > 0.5) {
      // Coiled 拖刀 / iaijutsu drawn crouch
      p.torsoPivot.rotation.set(0.28 + breath, -0.58, 0.06);
      p.headPivot.rotation.set(-0.18, 0.52, -0.04);
      p.rShoulder.rotation.set(0.52, -0.55, -0.62);
      p.rElbow.rotation.set(-0.98, 0.18, -0.15);
      p.lShoulder.rotation.set(-0.35, 0.45, 0.35);
      p.lElbow.rotation.set(-0.85, 0, 0);
      p.rHip.rotation.set(-0.38, 0, -0.18);
      p.lHip.rotation.set(0.26, 0, 0.18);
      p.rKnee.rotation.set(0.55, 0, 0);
      p.lKnee.rotation.set(0.42, 0, 0);
    } else {
      p.torsoPivot.rotation.set(breath, -0.22, 0);
      p.headPivot.rotation.set(0, 0.22, 0);
      p.rShoulder.rotation.set(-0.26, -0.1, -0.26);
      p.rElbow.rotation.set(-0.64, 0.14, 0.08);
      p.lShoulder.rotation.set(0.12, 0.08, 0.24);
      p.lElbow.rotation.set(-0.32, 0, 0);
      p.rHip.rotation.set(-0.08, 0, -0.08);
      p.lHip.rotation.set(0.08, 0, 0.08);
      p.rKnee.rotation.set(0.1, 0, 0);
      p.lKnee.rotation.set(0.1, 0, 0);
    }
    // Strong dramatic canyon wind fluttering cloaks & feathers!
    p.animateSecondary(t * 1.45, 3.8, this.phase === 'impact' ? 12 : 0);

    // Apply rival general pose
    f.root.position.set(fx, -fCollapse * 0.58, 0);
    f.root.rotation.set(fCollapse * 0.22, fYaw, fCollapse * 0.18);
    if (fCollapse > 0.02) {
      f.torsoPivot.rotation.set(0.25 + fCollapse * 0.72, 0.15, fCollapse * 0.24);
      f.headPivot.rotation.set(fCollapse * 0.45, 0, 0);
      f.rShoulder.rotation.set(0.35, 0.2, -0.85 * (1 - fCollapse * 0.5));
      f.rElbow.rotation.set(-0.25, 0, 0);
      f.rHip.rotation.set(-0.85 * fCollapse, 0, 0);
      f.lHip.rotation.set(-0.45 * fCollapse, 0, 0);
      f.rKnee.rotation.set(1.45 * fCollapse, 0, 0);
      f.lKnee.rotation.set(1.15 * fCollapse, 0, 0);
      f.setEyeGlow(0);
    } else {
      f.torsoPivot.rotation.set(0.12 + fLunge * 0.36 + breath, -0.32 + fLunge * 0.25, 0);
      f.headPivot.rotation.set(-0.08 - fLunge * 0.12, 0.30, 0);
      f.rShoulder.rotation.set(-0.38 - fLunge * 1.15, -0.25, -0.45 - fLunge * 0.35);
      f.rElbow.rotation.set(-0.55 + fLunge * 0.25, 0, 0);
      f.lShoulder.rotation.set(0.15 - fLunge * 0.4, 0.1, 0.32);
      f.lElbow.rotation.set(-0.45, 0, 0);
      f.rHip.rotation.set(-0.18 - fLunge * 0.34, 0, -0.12);
      f.lHip.rotation.set(0.18 + fLunge * 0.24, 0, 0.12);
      f.rKnee.rotation.set(0.22 + fLunge * 0.4, 0, 0);
      f.lKnee.rotation.set(0.16 + fLunge * 0.2, 0, 0);
      f.setEyeGlow(this.phase === 'flash' ? 1.0 : this.phase === 'feint' ? 0.32 : 0.12, 0xff4018);
    }
    f.animateSecondary(t * 1.55 + 1.2, 4.2 + fLunge * 6, fLunge * 8);

    // Classic Kurosawa low-angle side-profile camera framing live 3D fortress/sunset behind (-Z)!
    const orig = this.stageRoot.position;
    let camDist = 8.9;
    let camX = 0;
    let camY = 1.48;
    let lookX = 0;
    let lookY = 1.42;
    let fov = 44;

    if (this.phase === 'intro') {
      const k = smooth(clamp01(this.phaseT / 1.35));
      camDist = lerp(10.8, 8.9, k);
      camX = comfort ? 0 : lerp(-1.2, 0, k);
      camY = lerp(1.95, 1.45, k);
      fov = lerp(47, 43, k);
    } else if (this.phase === 'holding' || this.phase === 'feint') {
      const zoom = clamp01(this.phaseT * 0.22 + this.feintsDone * 0.18);
      camDist = lerp(8.7, comfort ? 7.9 : 7.0, zoom);
      camX = comfort ? 0 : Math.sin(t * 0.55) * 0.28 + (this.phase === 'feint' ? 0.35 : 0);
      camY = 1.34;
      lookX = this.phase === 'feint' ? 0.55 : 0.2;
      fov = lerp(42, comfort ? 40 : 35, zoom);
    } else if (this.phase === 'flash') {
      // Keep BOTH warriors crisply inside the 2.39:1 frame while biasing tension toward the rival's gleaming blade!
      camDist = 8.4;
      camX = 0.18;
      camY = 1.38;
      lookX = 0.22;
      fov = comfort ? 42 : 39;
    } else if (this.phase === 'impact' || this.phase === 'verdict' || this.phase === 'summary') {
      const won = this.lastOutcome === 'perfect' || this.lastOutcome === 'good';
      camDist = won ? 9.4 : 8.2;
      camY = won ? 1.42 : 1.5;
      fov = won ? 42 : 44;
      if (this.phase === 'impact' && this.phaseT < 0.34 && !comfort) {
        const shk = (1 - this.phaseT / 0.34) * 0.14;
        camX += (Math.random() - 0.5) * shk;
        camY += (Math.random() - 0.5) * shk;
      }
    }

    this.tmpCam.set(orig.x + camX, orig.y + camY, orig.z + camDist);
    this.tmpLook.set(orig.x + lookX, orig.y + lookY, orig.z);
    this.camera.position.copy(this.tmpCam);
    this.camera.lookAt(this.tmpLook);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.params?.onUpdateSun?.(orig.x, orig.z, 0, -1);

    // Project opponent's exact 3D weapon head into screen space for the golden cross-flare!
    f.root.updateMatrixWorld(true);
    f.weapon.bladeTipMarker.getWorldPosition(this.flareWorldPos);
    this.tmpProj.copy(this.flareWorldPos).project(this.camera);
    if (Number.isFinite(this.tmpProj.x) && Number.isFinite(this.tmpProj.y)) {
      this.flareScreenX = THREE.MathUtils.clamp(this.tmpProj.x * 0.5 + 0.5, 0.18, 0.85);
      this.flareScreenY = THREE.MathUtils.clamp(-this.tmpProj.y * 0.5 + 0.5, 0.18, 0.78);
    }
    void dt;
  }

  private render2DFx(dt: number): void {
    if (!this.canvasEl || !this.ctx) return;
    this.resizeCanvas();
    const w = this.canvasEl.width;
    const h = this.canvasEl.height;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    const dpr = Math.min(2, window.devicePixelRatio || 1);

    // 1. Subtle tense edge vignette while holding breath
    if (this.phase === 'holding' || this.phase === 'feint') {
      const vg = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.22, w * 0.5, h * 0.5, w * 0.65);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, this.phase === 'feint' ? 'rgba(65,14,10,0.42)' : 'rgba(8,6,5,0.44)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Drifting wind petals / embers / snow across the cinema frame!
    for (const pt of this.petals) {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt + Math.sin(this.clockT * 2.2 + pt.rot) * 0.012 * dt;
      pt.rot += pt.vrot * dt;
      if (pt.x > 1.05) pt.x = -0.05;
      if (pt.y > 1.05) pt.y = -0.05;
      if (pt.y < -0.05) pt.y = 1.05;
      ctx.save();
      ctx.translate(pt.x * w, pt.y * h);
      ctx.rotate(pt.rot);
      ctx.globalAlpha = pt.alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, pt.size * dpr * 1.45, pt.size * dpr * 0.58, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Blazing 4-point golden-white cross-flare on rival's blade tip during FLASH window!
    if (this.phase === 'flash' && this.flareIntensity > 0.02) {
      const pulse = 0.85 + 0.28 * Math.sin(this.clockT * 52);
      const fx = this.flareScreenX * w;
      const fy = this.flareScreenY * h;
      const rCore = 150 * dpr * pulse;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(fx, fy, 2, fx, fy, rCore);
      glow.addColorStop(0, 'rgba(255,255,245,1.0)');
      glow.addColorStop(0.22, 'rgba(255,216,112,0.88)');
      glow.addColorStop(0.6, 'rgba(255,112,38,0.28)');
      glow.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(fx, fy, rCore, 0, Math.PI * 2);
      ctx.fill();

      // Razor anamorphic horizontal & vertical star rays
      ctx.fillStyle = 'rgba(255,250,224,0.96)';
      ctx.beginPath();
      ctx.ellipse(fx, fy, 310 * dpr * pulse, 5.5 * dpr, -0.04, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(fx, fy, 4.5 * dpr, 165 * dpr * pulse, -0.04, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Calligraphic sumi-e horizontal cross-cut slash + vermilion ink spray on IMPACT!
    if (this.slashAnim > 0.01) {
      this.slashAnim = Math.max(0, this.slashAnim - dt * 1.45);
      const a = smooth(this.slashAnim);
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(this.slashIsPlayerWin ? -0.08 : 0.14);
      // Outer crimson/black sumi-e sweep
      ctx.fillStyle = this.slashIsPlayerWin
        ? `rgba(210, 18, 24, ${(a * 0.92).toFixed(3)})`
        : `rgba(140, 18, 18, ${(a * 0.72).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(-w * 0.62, -2);
      ctx.quadraticCurveTo(0, -24 * dpr * a, w * 0.62, 0);
      ctx.quadraticCurveTo(0, 20 * dpr * a, -w * 0.62, 4);
      ctx.closePath();
      ctx.fill();
      // Blazing white-gold steel core line
      ctx.fillStyle = `rgba(255, 248, 224, ${(a * 0.98).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, w * 0.58, Math.max(1.5, 5.5 * dpr * a), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const s of this.inkStreaks) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.exp(-dt * 3.8);
      s.vy = s.vy * Math.exp(-dt * 3.4) + 0.12 * dt;
      s.alpha = Math.max(0, s.alpha - dt * 0.92);
      if (s.alpha <= 0.01) continue;
      ctx.save();
      ctx.globalAlpha = s.alpha * 0.9;
      ctx.fillStyle = s.color;
      // Razor-sharp sumi-e crimson needle droplets aligned to splatter velocity (no chunky circles!)
      const ang = Math.atan2(s.vy, s.vx);
      const len = Math.max(4, s.r * dpr * 1.45);
      const thick = Math.max(1.2, s.r * dpr * 0.22);
      ctx.translate(s.x * w, s.y * h);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(-len * 1.15, 0);
      ctx.quadraticCurveTo(0, -thick, len * 0.75, 0);
      ctx.quadraticCurveTo(0, thick, -len * 1.15, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private finishBattleDuel(): void {
    const out = this.lastOutcome;
    const ms = this.lastReactionMs;
    const cb = this.params?.onBattleResult;
    this.teardown();
    cb?.(out, ms);
  }

  public cancel(): void {
    if (!this.active) return;
    const isBattle = this.params?.mode === 'battle_duel';
    const cb = this.params?.onBattleResult;
    this.teardown();
    if (isBattle) cb?.('cancelled', null);
  }

  private teardown(): void {
    this.active = false;
    this.phase = 'idle';
    this.isHoldingInput = false;
    this.stageRoot.visible = false;
    this.params?.onSetKurosawa?.(0);
    if (this.camera) {
      this.camera.fov = this.savedFov;
      this.camera.updateProjectionMatrix();
    }
    this.cleanupRigs();
    this.rootEl?.classList.add('hidden');
    this.verdictBoxEl?.classList.add('hidden');
    this.summaryBoxEl?.classList.add('hidden');
    this.cardPreviewEl?.classList.add('hidden');
    this.cueKanjiEl?.classList.add('hidden');
    const restore = this.params?.onRestoreWorld;
    this.params = null;
    restore?.();
  }

  private cleanupRigs(): void {
    if (this.playerRig) {
      this.stageRoot.remove(this.playerRig.root);
      try {
        this.playerRig.weapon.dispose();
        this.playerRig.dispose();
      } catch {
        /* guard disposal */
      }
      this.playerRig = null;
    }
    if (this.foeRig) {
      this.stageRoot.remove(this.foeRig.root);
      try {
        this.foeRig.dispose();
      } catch {
        /* guard disposal */
      }
      this.foeRig = null;
    }
  }
}
