import {
  ARMY_SCALE_SPECS,
  BATTLE_DEFS,
  DIFFICULTY_SPECS,
  FORMATION_DEFS,
  HERO_PROFILES,
  ORDER_DEFS,
  ROLE_DEFS,
  STRATAGEM_DEFS,
  TACTIC_PRESETS,
  TROOP_DEFS,
} from '../data/threeKingdoms.ts';
import type {
  ArmyScaleId,
  BattleId,
  DeployModeId,
  DifficultyId,
  FormationId,
  OrderId,
  RoleId,
  StratagemId,
} from '../data/threeKingdoms.ts';
import { WEAPON_SPECS } from '../weapons/specs.ts';
import type { WeaponId } from '../weapons/specs.ts';
import type { GfxPreset, GraphicsSettings } from '../render/graphicsSettings.ts';
import { presetLabelZh } from '../render/graphicsSettings.ts';
import { VOICED_HERO_CLIP_COUNTS, VOICED_HERO_IDS } from '../audio/voiceDirector.ts';
import type { VoicedHeroId } from '../audio/voiceDirector.ts';
import {
  getArmorySwordsmithCatalog,
  getTierLabelZh,
  SHIELD_STYLES,
} from '../weapons/threeKingdomsWeapons.ts';
import type { ShieldStyleId } from '../weapons/threeKingdomsWeapons.ts';
import type { ArmySystem } from '../battle/armySystem.ts';
import type { HeroController } from '../combat/heroDuelAI.ts';
import type { StrongholdBase } from '../scene/tkBattlefield.ts';
import type { CommanderPlan } from '../battle/tacticalAI.ts';
import { WARHORSE_LIST, WARHORSE_SPECS } from '../models/tkWarhorse.ts';
import type { HorseId } from '../models/tkWarhorse.ts';
import { OUGI_CATALOG } from '../fx/executionCinematic.ts';
import type { OugiStyleId, OugiStylePref } from '../fx/executionCinematic.ts';

export type ScreenMode = 'title' | 'council' | 'planning' | 'playing' | 'outcome';
export type Lang = 'zh' | 'en';

export interface HudCallbacks {
  onSelectBattle: (id: BattleId) => void;
  onSelectRole: (id: RoleId) => void;
  onSelectWeapon: (id: WeaponId, customSwordsmithId?: string) => void;
  onSelectAvatar?: (heroId: string) => void;
  onSelectShield?: (style: ShieldStyleId) => void;
  onSelectHorse?: (horseId: HorseId) => void;
  onSelectArmyScale?: (scaleId: ArmyScaleId) => void;
  onSelectDeployMode?: (mode: DeployModeId) => void;
  onSelectDifficulty?: (diffId: DifficultyId) => void;
  onSelectOugiStyle?: (pref: OugiStylePref) => void;
  onPreviewOugi?: (style: OugiStyleId) => void;
  onToggleHorse?: () => void;
  onTriggerExecution?: () => void;
  onToggleCameraMode?: () => void;
  onRespawnCheckpoint?: () => void;
  onEnterCouncil: () => void;
  onQuickBattle: () => void;
  onBackToTitle: () => void;
  onStartPlanning: () => void;
  onStartBattle: () => void;
  onTogglePlanning: () => void;
  onSelectSquad: (idxOrAll: number | 'all') => void;
  onIssueOrder: (o: OrderId) => void;
  onIssueFormation: (f: FormationId) => void;
  onApplyPreset: (presetId: string) => void;
  onCastStratagem: (slot: 0 | 1) => void;
  onCastMusou?: () => void;
  onChallengeDuel: () => void;
  onCycleQuality?: () => void;
  onSelectGfxPreset?: (preset: Exclude<GfxPreset, 'custom'>) => void;
  onChangeGfxSetting?: (patch: Partial<GraphicsSettings>) => void;
  onResetGfxSettings?: () => void;
  onGfxModalToggled?: (open: boolean) => void;
  onToggleMute: () => void;
  onToggleVoiceScope?: () => void;
  onSelectHeroVoice?: (heroId: string) => void;
  onPreviewHeroVoice?: (heroId: string) => { ok: boolean; speaker: string; zh: string };
  onReplay: () => void;
  onNextBattle: () => void;
  onArmoryToggled: (open: boolean) => void;
}

const ROLE_BADGE: Record<RoleId, string> = {
  vanguard: '锋',
  lancer: '骑',
  sentinel: '盾',
  strategist: '谋',
  archer: '弩',
};

const STRAT_GLYPH: Record<StratagemId, string> = {
  war_roar: '啸',
  breakthrough: '突',
  iron_wall: '壁',
  fire_volley: '火',
  arrow_storm: '矢',
  drum_rally: '鼓',
};

export const STRAT_COST: Record<StratagemId, number> = {
  war_roar: 28,
  breakthrough: 25,
  iron_wall: 26,
  fire_volley: 32,
  arrow_storm: 30,
  drum_rally: 20,
};

const I18N: Record<Lang, Record<string, string>> = {
  zh: {
    eraTag: '东汉末年 · 物理刀剑 × 兵法沙盘',
    eyebrow: '建安铁誓 · THREE KINGDOMS: IRON VOW',
    gameTitle: '三国 · 铁血誓',
    titleLead: '240Hz 物理挥刃格挡 · 立体沙盘排兵布阵 · 高智商名将单挑与军团攻伐',
    enterCouncil: '点将布阵 · 出征',
    quickBattle: '虎牢关即刻开战',
    openArmory: '神兵宝库 (53)',
    pill1: '六大战役：虎牢关 · 长坂坡 · 官渡 · 潼关 · 樊城 · 逍遥津',
    pill2: '五大职业 · 六道兵法奇谋',
    pill3: '百人甲阵 · 破甲断刃',
    backTitle: '← 返回封面',
    councilTitle: '中军大帐 · 点将议兵',
    selectCampaign: '一 · 择选战役',
    selectRole: '三 · 战术职业（属性与奇谋，自由搭配）',
    roleDetail: '三 · 武将履历与兵械',
    selectWeapon: '佩兵择选',
    browseAll53: '浏览 53 柄锻造兵器 →',
    stratagemsLabel: '随身兵法奇谋 [Q / C]',
    goPlan: '进入 3D 沙盘布阵',
    goFight: '按默认阵型鸣鼓开战',
    orderTag: '军令',
    formTag: '阵型',
    soundDrums: '鸣鼓开战 [TAB]',
    resumeFight: '恢复激战 [TAB]',
  },
  en: {
    eraTag: 'LATE HAN DYNASTY · PHYSICS MELEE × TACTICAL SANDBOX',
    eyebrow: 'JIAN’AN OATH · 三国铁血誓',
    gameTitle: 'IRON VOW',
    titleLead: '240Hz Physical Blade Combat · 3D Sand-Table Tactics · High-IQ Officer Duels',
    enterCouncil: 'War Council',
    quickBattle: 'Quick Battle: Hulao',
    openArmory: 'Armory (53)',
    pill1: '3 Battles: Hulao / Changban / Guandu',
    pill2: '5 Classes · 6 Stratagems',
    pill3: '120-Soldier Armies · Armor Break',
    backTitle: '← Title',
    councilTitle: 'WAR COUNCIL · DEPLOYMENT',
    selectCampaign: 'I · SELECT BATTLE',
    selectRole: 'III · CLASS (STATS & STRATAGEMS)',
    roleDetail: 'III · OFFICER DOSSIER',
    selectWeapon: 'PRIMARY WEAPON',
    browseAll53: 'Browse all 53 forged arms →',
    stratagemsLabel: 'STRATAGEMS [Q / C]',
    goPlan: 'Enter 3D Sand-Table',
    goFight: 'Sound Drums — Charge!',
    orderTag: 'ORDER',
    formTag: 'FORM',
    soundDrums: 'BEGIN BATTLE [TAB]',
    resumeFight: 'RESUME [TAB]',
  },
};

const POSTURE_LABEL: Record<CommanderPlan['posture'], { zh: string; en: string }> = {
  hold_pass: { zh: '敌帅阵势：据关固守', en: 'AI: HOLDING PASS' },
  advance_line: { zh: '敌帅阵势：推进试探', en: 'AI: ADVANCING LINE' },
  double_envelop: { zh: '敌帅阵势：两翼包抄', en: 'AI: DOUBLE ENVELOP' },
  all_out_charge: { zh: '敌帅阵势：全军猛攻', en: 'AI: ALL-OUT CHARGE' },
  rally_defense: { zh: '敌帅阵势：收缩重整', en: 'AI: RALLYING CENTER' },
};

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export class ThreeKingdomsHUD {
  lang: Lang = 'zh';
  mode: ScreenMode = 'title';
  armoryOpen = false;
  private armoryTab = 'tk';
  private currentAvatarHero = 'guanyu';
  private currentShieldStyle: ShieldStyleId = 'buckler';
  private currentHorseId: HorseId = 'chitu';
  private currentOugiPref: OugiStylePref = 'auto';
  private cb: HudCallbacks;

  private alertTimer = 0;
  private calloutTimer = 0;
  private skillBannerTimer = 0;
  private cryTimer = 0;
  private dmgFlashTimer = 0;
  private parryFlashTimer = 0;

  private mmCanvas = el<HTMLCanvasElement>('minimap-canvas');
  private mmCtx = this.mmCanvas.getContext('2d')!;
  private stCanvas = el<HTMLCanvasElement>('stance-canvas');
  private stCtx = this.stCanvas.getContext('2d')!;

  private currentBattle: BattleId = 'hulao';
  private currentRole: RoleId = 'vanguard';
  private currentWeapon: WeaponId = 'guandao';
  private currentCustomSw: string | undefined;
  private hitmarkerTimeout: number | null = null;

  constructor(cb: HudCallbacks) {
    this.cb = cb;
    this.bindStaticButtons();
    this.applyI18n();
  }

  private bindStaticButtons(): void {
    el('btn-lang-title').addEventListener('click', () => this.toggleLang());
    el('btn-lang-council').addEventListener('click', () => this.toggleLang());

    el('btn-enter-council').addEventListener('click', () => this.cb.onEnterCouncil());
    el('btn-quick-battle').addEventListener('click', () => this.cb.onQuickBattle());
    el('btn-open-armory-title').addEventListener('click', () => this.setArmoryOpen(true));

    el('btn-council-back').addEventListener('click', () => this.cb.onBackToTitle());
    el('btn-council-armory').addEventListener('click', () => this.setArmoryOpen(true));
    el('btn-go-plan').addEventListener('click', () => this.cb.onStartPlanning());
    el('btn-go-fight').addEventListener('click', () => this.cb.onStartBattle());

    el('btn-plan-start').addEventListener('click', () => this.cb.onStartBattle());

    el('btn-hud-plan').addEventListener('click', () => this.cb.onTogglePlanning());
    el('btn-hud-horse')?.addEventListener('click', () => this.cb.onToggleHorse?.());
    el('btn-hud-duel').addEventListener('click', () => this.cb.onChallengeDuel());
    el('btn-hud-armory').addEventListener('click', () => this.setArmoryOpen(!this.armoryOpen));
    document.getElementById('btn-hud-keys')?.addEventListener('click', () => this.toggleKeyLegend());
    document.getElementById('btn-hud-gfx')?.addEventListener('click', () => this.setGraphicsOpen(!this.gfxOpen));
    document.getElementById('btn-gfx-title')?.addEventListener('click', () => this.setGraphicsOpen(true));
    document.getElementById('btn-gfx-council')?.addEventListener('click', () => this.setGraphicsOpen(true));
    document.getElementById('btn-close-gfx')?.addEventListener('click', () => this.setGraphicsOpen(false));
    document.getElementById('btn-gfx-done')?.addEventListener('click', () => this.setGraphicsOpen(false));
    document.getElementById('btn-gfx-reset')?.addEventListener('click', () => this.cb.onResetGfxSettings?.());
    document.getElementById('btn-gfx-mute')?.addEventListener('click', () => this.cb.onToggleMute());
    const gfxModal = document.getElementById('gfx-settings-modal');
    gfxModal?.addEventListener('click', (ev) => {
      if (ev.target === gfxModal) this.setGraphicsOpen(false);
    });
    gfxModal?.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.preset as Exclude<GfxPreset, 'custom'> | undefined;
        if (p) this.cb.onSelectGfxPreset?.(p);
      });
    });
    gfxModal?.querySelectorAll<HTMLElement>('[data-gfx-key]').forEach((group) => {
      const key = group.dataset.gfxKey as keyof GraphicsSettings | undefined;
      if (!key) return;
      group.querySelectorAll<HTMLButtonElement>('[data-val]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const raw = btn.dataset.val ?? '';
          if (key === 'ao' || key === 'bloom') {
            this.cb.onChangeGfxSetting?.({ [key]: raw === 'true' } as Partial<GraphicsSettings>);
          } else if (key === 'dprCap' || key === 'foliageDensity' || key === 'shadowRes') {
            this.cb.onChangeGfxSetting?.({ [key]: Number(raw) } as Partial<GraphicsSettings>);
          } else {
            this.cb.onChangeGfxSetting?.({ [key]: raw } as Partial<GraphicsSettings>);
          }
        });
      });
    });
    document.getElementById('gfx-chk-autotune')?.addEventListener('change', (ev) => {
      this.cb.onChangeGfxSetting?.({ autoTune: (ev.target as HTMLInputElement).checked });
    });
    document.getElementById('gfx-chk-perf')?.addEventListener('change', (ev) => {
      this.cb.onChangeGfxSetting?.({ showPerf: (ev.target as HTMLInputElement).checked });
    });
    el('btn-hud-mute').addEventListener('click', () => this.cb.onToggleMute());
    document.getElementById('btn-hud-voice-scope')?.addEventListener('click', () => this.cb.onToggleVoiceScope?.());
    document.getElementById('btn-council-voice-scope')?.addEventListener('click', () => this.cb.onToggleVoiceScope?.());
    document.getElementById('btn-title-voice-preview')?.addEventListener('click', () => {
      const res = this.cb.onPreviewHeroVoice?.(this.currentAvatarHero);
      const cap = document.getElementById('title-voice-caption');
      if (res?.ok && cap) {
        cap.textContent = `${res.speaker}：「${res.zh}」`;
      }
    });
    el('btn-hud-menu').addEventListener('click', () => this.cb.onEnterCouncil());

    el('strat-q-btn').addEventListener('click', () => this.cb.onCastStratagem(0));
    el('strat-e-btn').addEventListener('click', () => this.cb.onCastStratagem(1));
    el('strat-z-btn')?.addEventListener('click', () => this.cb.onCastMusou?.());
    el('strat-r-btn')?.addEventListener('click', () => this.cb.onTriggerExecution?.());

    el('btn-armory-close').addEventListener('click', () => this.setArmoryOpen(false));
    el('armory-drawer').addEventListener('mousedown', (e) => e.stopPropagation());
    el('armory-drawer').addEventListener('click', (e) => e.stopPropagation());

    el('btn-out-checkpoint')?.addEventListener('click', () => this.cb.onRespawnCheckpoint?.());
    el('btn-out-replay').addEventListener('click', () => this.cb.onReplay());
    el('btn-out-next').addEventListener('click', () => this.cb.onNextBattle());
    el('btn-out-council').addEventListener('click', () => this.cb.onEnterCouncil());
  }

  toggleKeyLegend(): boolean {
    const pill = document.getElementById('hud-key-pill');
    if (!pill) return false;
    const nowHidden = pill.classList.toggle('hidden');
    return !nowHidden;
  }

  toggleCinemaHud(): boolean {
    const scr = document.getElementById('screen-hud');
    if (!scr) return false;
    return scr.classList.toggle('cinema-hud');
  }

  renderDeployModeChips(activeMode: DeployModeId, battleId: BattleId = this.currentBattle): void {
    const wrap = document.getElementById('deploy-mode-chips');
    if (!wrap) return;
    wrap.innerHTML = '';
    const isHist = Boolean(BATTLE_DEFS[battleId]?.historicalHardest);
    const opts: Array<{ id: DeployModeId; label: string; tip: string; cls: string }> = [
      {
        id: 'normal',
        label: isHist ? '史实·20骑' : '全军合战',
        tip: isHist
          ? '史实残阵：你孤身北冲，身后仅留张飞与二十骑断后，无后备援军'
          : '标准军团合战：率领友军诸营与敌军正面交锋',
        cls: 'normal',
      },
      {
        id: 'solo',
        label: '单骑 1v千',
        tip: '纯孤胆模式：0 友军、0 友将、开局骑马，1 人独闯千军万马！',
        cls: 'solo',
      },
    ];
    for (const o of opts) {
      const b = document.createElement('button');
      b.className = `deploy-pill ${o.cls}${o.id === activeMode ? ' active' : ''}`;
      b.dataset.deploy = o.id;
      b.textContent = o.label;
      b.title = o.tip;
      b.addEventListener('click', () => {
        this.renderDeployModeChips(o.id, this.currentBattle);
        this.cb.onSelectDeployMode?.(o.id);
      });
      wrap.appendChild(b);
    }
  }

  renderArmyScaleChips(activeScale: ArmyScaleId): void {
    const wrap = document.getElementById('army-scale-chips');
    if (!wrap) return;
    wrap.innerHTML = '';
    const order: ArmyScaleId[] = ['mobile', 'smooth', 'grand', 'epic'];
    for (const id of order) {
      const sp = ARMY_SCALE_SPECS[id];
      const b = document.createElement('button');
      b.className = `scale-chip ${id === activeScale ? 'active' : ''}`;
      b.dataset.scale = id;
      const shortMap: Record<ArmyScaleId, string> = {
        mobile: '轻阵 · 240',
        smooth: '流畅 · 600',
        grand: '千军 · 1000',
        epic: '史诗 · 1800',
      };
      b.innerHTML = `<strong>${shortMap[id] ?? sp.labelZh}</strong><span>总阵 ${sp.approxTotalZh}</span>`;
      b.title = sp.descZh;
      b.addEventListener('click', () => {
        this.renderArmyScaleChips(id);
        this.cb.onSelectArmyScale?.(id);
      });
      wrap.appendChild(b);
    }
  }

  renderDifficultyChips(activeDiff: DifficultyId): void {
    const wrap = document.getElementById('difficulty-chips');
    if (wrap) {
      wrap.innerHTML = '';
      const order: DifficultyId[] = ['musou', 'iron', 'shura'];
      const subMap: Record<DifficultyId, string> = {
        musou: '慢镜·宽松',
        iron: '真流速·推荐',
        shura: '无保底·死斗',
      };
      for (const id of order) {
        const sp = DIFFICULTY_SPECS[id];
        const b = document.createElement('button');
        b.className = `scale-chip diff-chip diff-${id} ${id === activeDiff ? 'active' : ''}`;
        b.dataset.diff = id;
        b.innerHTML = `<strong>${sp.tagZh}</strong><span>${subMap[id]}</span>`;
        b.title = sp.descZh;
        b.addEventListener('click', () => {
          this.renderDifficultyChips(id);
          this.cb.onSelectDifficulty?.(id);
        });
        wrap.appendChild(b);
      }
    }
    const badge = document.getElementById('hud-diff-badge');
    if (badge) {
      badge.textContent = DIFFICULTY_SPECS[activeDiff].tagZh;
      badge.className = `diff-badge ${activeDiff}`;
    }
  }

  toggleLang(): void {
    this.lang = this.lang === 'zh' ? 'en' : 'zh';
    this.applyI18n();
    this.renderCouncil(this.currentBattle, this.currentRole, this.currentWeapon, this.currentCustomSw);
    if (this.armoryOpen) this.renderArmory();
  }

  private applyI18n(): void {
    const dict = I18N[this.lang];
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((node) => {
      const k = node.dataset.i18n!;
      if (dict[k]) node.textContent = dict[k];
    });
  }

  setScreen(mode: ScreenMode, isMidBattlePause = false): void {
    this.mode = mode;
    (['title', 'council', 'planning', 'hud', 'outcome'] as const).forEach((s) => {
      const id = s === 'hud' ? 'screen-hud' : `screen-${s}`;
      el(id).classList.toggle('active', (s === 'hud' && mode === 'playing') || s === mode);
    });
    if (mode === 'planning') {
      el('plan-heading').textContent = isMidBattlePause
        ? this.lang === 'zh'
          ? '战术暂停 · 临阵调兵'
          : 'TACTICAL PAUSE · RE-DEPLOY'
        : this.lang === 'zh'
          ? '战前沙盘布阵'
          : 'PRE-BATTLE 3D SAND-TABLE';
      el('btn-plan-start').textContent = isMidBattlePause
        ? I18N[this.lang].resumeFight
        : I18N[this.lang].soundDrums;
    }
  }

  setArmoryOpen(open: boolean): void {
    this.armoryOpen = open;
    el('armory-drawer').classList.toggle('hidden', !open);
    if (open) this.renderArmory();
    this.cb.onArmoryToggled(open);
  }

  public gfxOpen = false;

  setGraphicsOpen(open: boolean): void {
    this.gfxOpen = open;
    const modal = document.getElementById('gfx-settings-modal');
    if (modal) modal.classList.toggle('hidden', !open);
    this.cb.onGfxModalToggled?.(open);
  }

  syncGraphicsSettings(s: GraphicsSettings): void {
    this.setQualityLabel(s.preset);
    const modal = document.getElementById('gfx-settings-modal');
    if (!modal) return;
    modal.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === s.preset);
    });
    const customBadge = document.getElementById('gfx-custom-badge');
    if (customBadge) customBadge.classList.toggle('hidden', s.preset !== 'custom');

    const matchKey = (key: string, val: string) => {
      const grp = modal.querySelector(`[data-gfx-key="${key}"]`);
      grp?.querySelectorAll<HTMLButtonElement>('[data-val]').forEach((b) => {
        const bVal = b.dataset.val ?? '';
        const numMatch = !Number.isNaN(Number(bVal)) && !Number.isNaN(Number(val)) && Math.abs(Number(bVal) - Number(val)) < 0.015;
        b.classList.toggle('active', bVal === val || numMatch);
      });
    };
    matchKey('shadowMode', s.shadowMode);
    matchKey('shadowRes', String(s.shadowRes));
    matchKey('dynamicLights', s.dynamicLights);
    matchKey('ao', String(s.ao));
    matchKey('bloom', String(s.bloom));
    matchKey('dprCap', String(s.dprCap));
    matchKey('foliageDensity', String(s.foliageDensity));
    matchKey('vfxDensity', s.vfxDensity);
    matchKey('lodBias', s.lodBias);

    const autoChk = document.getElementById('gfx-chk-autotune') as HTMLInputElement | null;
    if (autoChk) autoChk.checked = s.autoTune;
    const perfChk = document.getElementById('gfx-chk-perf') as HTMLInputElement | null;
    if (perfChk) perfChk.checked = s.showPerf;
    const perfEl = document.getElementById('hud-perf-tag');
    if (perfEl) perfEl.classList.toggle('hidden', !s.showPerf);
  }

  updateGraphicsStats(text: string): void {
    const elStats = document.getElementById('gfx-live-stats');
    if (elStats) elStats.textContent = text;
  }

  setWarmupToast(show: boolean, text?: string): void {
    const toast = document.getElementById('gfx-warmup-toast');
    if (!toast) return;
    if (text) toast.textContent = text;
    toast.classList.toggle('hidden', !show);
  }

  setQualityLabel(q: GfxPreset): void {
    const b = document.getElementById('btn-hud-gfx');
    if (!b) return;
    if (this.lang === 'zh') {
      b.textContent = `设置·${presetLabelZh(q)}`;
    } else {
      const map: Record<GfxPreset, string> = { ultra: 'ULTRA', high: 'HI', medium: 'MD', low: 'LO', mobile: 'MOB', custom: 'CUST' };
      b.textContent = `GFX: ${map[q]}`;
    }
  }

  setMuteLabel(muted: boolean): void {
    el('btn-hud-mute').textContent = muted
      ? this.lang === 'zh' ? '静音' : 'MUTED'
      : this.lang === 'zh' ? '音效' : 'SFX';
    const gm = document.getElementById('btn-gfx-mute');
    if (gm) gm.textContent = muted ? '音效：已静音' : '音效：开启';
  }

  setVoiceScopeLabel(playerOnly: boolean): void {
    const hudBtn = document.getElementById('btn-hud-voice-scope');
    if (hudBtn) {
      hudBtn.textContent = playerOnly
        ? this.lang === 'zh' ? '仅己声' : 'SELF VO'
        : this.lang === 'zh' ? '全军声' : 'ALL VO';
    }
    const cBtn = document.getElementById('btn-council-voice-scope');
    if (cBtn) {
      cBtn.textContent = playerOnly
        ? this.lang === 'zh' ? '仅己方语音' : 'SELF ONLY'
        : this.lang === 'zh' ? '全场语音' : 'ALL VOICES';
    }
  }

  /** v8.6 Render named Hero & exclusive 1-to-1 Voice Picker on Title + Council screens */
  renderHeroVoiceSelectors(selectedHeroId: string): void {
    this.currentAvatarHero = selectedHeroId;
    const zh = this.lang === 'zh';
    const voicedOrder: VoicedHeroId[] = [
      'guanyu',
      'zhaoyun',
      'lubu',
      'zhangfei',
      'zhangliao',
      'machao',
      'xiahoudun',
      'xuchu',
    ];
    const heroMap = HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>;
    const unvoicedOrder = Object.keys(heroMap).filter((id) => !VOICED_HERO_IDS.has(id));
    const selProfile = heroMap[selectedHeroId] ?? HERO_PROFILES.guanyu;
    const selCount = VOICED_HERO_IDS.has(selectedHeroId)
      ? VOICED_HERO_CLIP_COUNTS[selectedHeroId as VoicedHeroId]
      : 0;
    const selWep = WEAPON_SPECS[selProfile.weapon]?.nameZh ?? '';

    const cap = document.getElementById('title-voice-caption');
    if (cap) {
      cap.textContent = selCount > 0
        ? `当前：${selProfile.nameZh}（推荐 ${selWep} · ${selCount} 句专属配音）`
        : `当前：${selProfile.nameZh}（${selWep}）`;
    }
    const prevBtn = document.getElementById('btn-title-voice-preview') as HTMLButtonElement | null;
    if (prevBtn) prevBtn.disabled = selCount === 0;

    // 1) Title quick strip (7 voiced heroes)
    const strip = document.getElementById('title-hero-strip');
    if (strip) {
      strip.innerHTML = '';
      for (const hid of voicedOrder) {
        const hp = heroMap[hid];
        if (!hp) continue;
        const cnt = VOICED_HERO_CLIP_COUNTS[hid];
        const wepName = WEAPON_SPECS[hp.weapon]?.nameZh ?? '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `thp-card${hid === selectedHeroId ? ' selected' : ''}`;
        btn.dataset.hero = hid;
        btn.innerHTML = `
          <span class="thp-name">${zh ? hp.nameZh : hp.nameEn}</span>
          <span class="thp-wep">${wepName}</span>
          <span class="thp-cnt">${cnt}句</span>
        `;
        btn.title = `${hp.nameZh} · ${hp.titleZh}（${cnt}句独立配音 · 点击选中并试听）`;
        btn.addEventListener('click', () => {
          this.cb.onSelectHeroVoice?.(hid);
          const res = this.cb.onPreviewHeroVoice?.(hid);
          const c = document.getElementById('title-voice-caption');
          if (res?.ok && c) c.textContent = `${res.speaker}：「${res.zh}」`;
        });
        strip.appendChild(btn);
      }
    }

    // 2) Council full 14-hero selector (7 voiced with inline 试听 + 7 unvoiced clearly tagged)
    const grid = document.getElementById('council-hero-list');
    if (grid) {
      grid.innerHTML = '';
      for (const hid of [...voicedOrder, ...unvoicedOrder]) {
        const hp = heroMap[hid];
        if (!hp) continue;
        const isVoiced = VOICED_HERO_IDS.has(hid);
        const cnt = isVoiced ? VOICED_HERO_CLIP_COUNTS[hid as VoicedHeroId] : 0;
        const wepName = WEAPON_SPECS[hp.weapon]?.nameZh ?? '';
        const row = document.createElement('div');
        row.className = `hv-card${hid === selectedHeroId ? ' selected' : ''}${isVoiced ? '' : ' unvoiced'}`;
        row.dataset.hero = hid;
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        row.innerHTML = `
          <div class="hv-meta">
            <span class="hv-name">${zh ? hp.nameZh : hp.nameEn}${isVoiced ? `<em class="hv-badge">${cnt}句</em>` : ''}</span>
            <span class="hv-sub">${hp.titleZh} · ${wepName}</span>
          </div>
          ${isVoiced ? '<button type="button" class="hv-play">试听</button>' : ''}
        `;
        row.addEventListener('click', (ev) => {
          if ((ev.target as HTMLElement)?.closest('.hv-play')) return;
          this.cb.onSelectHeroVoice?.(hid);
        });
        row.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            this.cb.onSelectHeroVoice?.(hid);
          }
        });
        row.querySelector('.hv-play')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.cb.onSelectHeroVoice?.(hid);
          const res = this.cb.onPreviewHeroVoice?.(hid);
          const line = document.getElementById('council-voice-preview-line');
          if (res?.ok && line) {
            line.textContent = `${res.speaker}：「${res.zh}」`;
            line.classList.remove('hidden');
          }
        });
        grid.appendChild(row);
      }
    }
  }

  setPointerLockHint(show: boolean): void {
    el('hud-lock-hint').classList.toggle('hidden', !show);
  }

  renderCouncil(
    battleId: BattleId,
    roleId: RoleId,
    weaponId: WeaponId,
    customSwordsmithId?: string,
    avatarHeroId?: string
  ): void {
    this.currentBattle = battleId;
    this.currentRole = roleId;
    this.currentWeapon = weaponId;
    this.currentCustomSw = customSwordsmithId;
    if (avatarHeroId) this.currentAvatarHero = avatarHeroId;
    const zh = this.lang === 'zh';

    // 1. Campaigns
    const cList = el('campaign-list');
    cList.innerHTML = '';
    for (const b of Object.values(BATTLE_DEFS)) {
      const btn = document.createElement('button');
      btn.className = `camp-card${b.id === battleId ? ' selected' : ''}`;
      btn.dataset.battle = b.id;
      const shortYear = b.yearZh.replace(/^.*公元/, '').replace(/年$/, '');
      const hardTag = b.historicalHardest
        ? `<span class="camp-hard-tag">${zh ? '极难' : 'HARD'}</span>`
        : '';
      btn.innerHTML = `
        <div class="camp-top">
          <span>${zh ? b.nameZh : b.nameEn}${hardTag}</span>
          <span class="camp-year">${shortYear}</span>
        </div>
        <div class="camp-desc">${zh ? (b.historicalHardest ? '孤骑+20骑 vs 虎豹骑' : b.allyFactionZh + ' vs ' + b.foeFactionZh) : b.subtitleEn}</div>
      `;
      btn.title = `${b.nameZh} (${b.yearZh}) — ${b.subtitleZh}`;
      btn.addEventListener('click', () => this.cb.onSelectBattle(b.id));
      cList.appendChild(btn);
    }

    // 2. Roles
    const rList = el('role-list');
    rList.innerHTML = '';
    for (const r of Object.values(ROLE_DEFS)) {
      const btn = document.createElement('button');
      btn.className = `role-card${r.id === roleId ? ' selected' : ''}`;
      btn.innerHTML = `
        <span class="role-badge" style="border-color:${r.accentHex}">${ROLE_BADGE[r.id]}</span>
        <div>
          <div class="role-name">${zh ? r.nameZh : r.nameEn}</div>
          <div class="role-sub">${zh ? r.titleZh : r.titleEn} · HP ${r.maxHp}</div>
        </div>
      `;
      btn.addEventListener('click', () => this.cb.onSelectRole(r.id));
      rList.appendChild(btn);
    }

    // 2. Named Hero & Exclusive Voice Selector (1-to-1 voice pack binding)
    this.renderHeroVoiceSelectors(this.currentAvatarHero);

    // 3. Stage captions
    const bDef = BATTLE_DEFS[battleId];
    const pHero = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[this.currentAvatarHero] ?? HERO_PROFILES.guanyu;
    const pVoCnt = VOICED_HERO_IDS.has(this.currentAvatarHero)
      ? VOICED_HERO_CLIP_COUNTS[this.currentAvatarHero as VoicedHeroId]
      : 0;
    const foeBoss = HERO_PROFILES[bDef.foeBoss];
    el('stage-battle-badge').textContent = zh
      ? `${bDef.nameZh} · ${bDef.yearZh}`
      : `${bDef.nameEn} · ${bDef.yearZh}`;
    el('stage-hero-caption').textContent = zh
      ? `我方出战：${pHero.nameZh}  VS  敌军主帅：${foeBoss.nameZh}（${foeBoss.titleZh}）`
      : `Player: ${pHero.nameEn}  VS  Enemy: ${foeBoss.nameEn}`;

    // 4. Role dossier
    const role = ROLE_DEFS[roleId];
    el('role-detail-box').innerHTML = `
      <div class="rd-head">
        <span class="rd-title">${zh ? role.nameZh : role.nameEn}</span>
        <span style="color:var(--bronze);font-size:11px">${zh ? role.titleZh : role.titleEn}</span>
      </div>
      <div style="color:var(--ink-muted);font-size:11px">${zh ? role.descZh : role.descEn}</div>
      <div class="rd-passive">${zh ? role.passiveZh : role.passiveEn}</div>
      <div class="stat-mini-grid">
        <div class="sm-item">${zh ? '气血' : 'HP'} ${role.maxHp}<div class="sm-bar"><div class="sm-fill" style="width:${(role.maxHp / 185) * 100}%"></div></div></div>
        <div class="sm-item">${zh ? '护甲' : 'ARMOR'} ${Math.round(role.armorReduction * 100)}%<div class="sm-bar"><div class="sm-fill" style="width:${(role.armorReduction / 0.5) * 100}%"></div></div></div>
        <div class="sm-item">${zh ? '武勇' : 'MIGHT'} ${Math.round(role.damageMult * 100)}%<div class="sm-bar"><div class="sm-fill" style="width:${(role.damageMult / 1.35) * 100}%"></div></div></div>
        <div class="sm-item">${zh ? '统御' : 'CMD'} ${role.commandBonusRadius}m<div class="sm-bar"><div class="sm-fill" style="width:${(role.commandBonusRadius / 44) * 100}%"></div></div></div>
      </div>
    `;

    // 5. Quick weapons (+ show equipped custom swordsmith weapon badge if active!)
    const wBox = el('weapon-quick-list');
    wBox.innerHTML = '';
    if (customSwordsmithId) {
      const sw = getArmorySwordsmithCatalog().find((x) => x.id === customSwordsmithId);
      const badge = document.createElement('button');
      badge.className = 'w-chip selected custom-sw';
      badge.textContent = `【神兵】${sw ? sw.name : customSwordsmithId}`;
      badge.addEventListener('click', () => this.setArmoryOpen(true));
      wBox.appendChild(badge);
    }
    for (const w of Object.values(WEAPON_SPECS)) {
      const chip = document.createElement('button');
      const sel = !customSwordsmithId && w.id === weaponId;
      chip.className = `w-chip${sel ? ' selected' : ''}`;
      chip.textContent = zh ? w.nameZh : w.nameEn;
      chip.addEventListener('click', () => this.cb.onSelectWeapon(w.id));
      wBox.appendChild(chip);
    }

    // 6. Stratagems preview
    const sBox = el('role-stratagems');
    sBox.innerHTML = '';
    const pair: [StratagemId, StratagemId] = [role.stratagem, role.secondaryStratagem];
    pair.forEach((sid, idx) => {
      const st = STRATAGEM_DEFS[sid];
      const cd = idx === 0 ? role.stratagemCooldown : Math.round(role.stratagemCooldown * 1.15);
      const div = document.createElement('div');
      div.className = 'sp-card';
      div.innerHTML = `
        <span class="sp-glyph">${STRAT_GLYPH[sid]}</span>
        <div>
          <div style="font-weight:700">[${idx === 0 ? 'Q' : 'C'}] ${zh ? st.nameZh : st.nameEn} · <span style="color:var(--bronze)">${STRAT_COST[sid]}${zh ? '斗气' : 'BRV'} / ${cd}s</span></div>
          <div class="sp-desc">${zh ? st.descZh : st.descEn}</div>
        </div>
      `;
      sBox.appendChild(div);
    });
  }

  renderPlanningControls(army: ArmySystem, hasForesight: boolean): void {
    const zh = this.lang === 'zh';
    el('plan-foresight-pill').classList.toggle('hidden', !hasForesight);

    // Presets
    const pRow = el('plan-preset-btns');
    pRow.innerHTML = '';
    for (const pr of TACTIC_PRESETS) {
      const b = document.createElement('button');
      b.className = 'tk-btn ghost xs';
      b.textContent = zh ? pr.nameZh : pr.nameEn;
      b.title = pr.descZh;
      b.addEventListener('click', () => this.cb.onApplyPreset(pr.id));
      pRow.appendChild(b);
    }

    // Squad buttons
    const sRow = el('plan-squad-strip');
    sRow.innerHTML = '';
    const allies = army.getAllySquads();
    const allSel = allies.length > 0 && allies.every((s) => army.selectedSquadIds.has(s.id));
    const allBtn = document.createElement('button');
    allBtn.className = `sq-btn${allSel ? ' selected' : ''}`;
    allBtn.innerHTML = `<div class="sq-t"><span>[0] ${zh ? '全军' : 'ALL'}</span><span>${allies.reduce((a, s) => a + s.aliveCount, 0)}</span></div><div class="sq-m">${zh ? '统一调度' : 'Select All'}</div>`;
    allBtn.addEventListener('click', () => this.cb.onSelectSquad('all'));
    sRow.appendChild(allBtn);

    allies.forEach((sq, idx) => {
      const sel = army.selectedSquadIds.has(sq.id) && !allSel;
      const b = document.createElement('button');
      b.className = `sq-btn${sel ? ' selected' : ''}`;
      b.innerHTML = `
        <div class="sq-t"><span>[${idx + 1}] ${zh ? sq.nameZh : sq.nameEn}</span><span>${sq.aliveCount}/${sq.initialCount}</span></div>
        <div class="sq-m">${zh ? FORMATION_DEFS[sq.formation].shortZh : FORMATION_DEFS[sq.formation].nameEn} · ${zh ? ORDER_DEFS[sq.order].nameZh : ORDER_DEFS[sq.order].nameEn}</div>
      `;
      b.addEventListener('click', () => this.cb.onSelectSquad(idx));
      sRow.appendChild(b);
    });

    const firstSel = allies.find((s) => army.selectedSquadIds.has(s.id));

    const oRow = el('plan-order-btns');
    oRow.innerHTML = '';
    for (const o of Object.values(ORDER_DEFS)) {
      const b = document.createElement('button');
      b.className = `tk-btn ghost xs${firstSel?.order === o.id ? ' active' : ''}`;
      b.textContent = `${o.hotkey} ${zh ? o.nameZh : o.nameEn}`;
      b.addEventListener('click', () => this.cb.onIssueOrder(o.id));
      oRow.appendChild(b);
    }

    const fRow = el('plan-form-btns');
    fRow.innerHTML = '';
    for (const f of Object.values(FORMATION_DEFS)) {
      const b = document.createElement('button');
      b.className = `tk-btn ghost xs${firstSel?.formation === f.id ? ' active' : ''}`;
      b.textContent = zh ? f.shortZh : f.nameEn;
      b.title = f.descZh;
      b.addEventListener('click', () => this.cb.onIssueFormation(f.id));
      fRow.appendChild(b);
    }
  }

  syncLoadoutState(
    weaponId: WeaponId,
    customSw: string | undefined,
    avatarHero: string,
    shield: ShieldStyleId,
    _thirdPerson = false,
    horseId: HorseId = this.currentHorseId,
    ougiPref: OugiStylePref = this.currentOugiPref
  ): void {
    this.currentWeapon = weaponId;
    this.currentCustomSw = customSw;
    this.currentAvatarHero = avatarHero;
    this.currentShieldStyle = shield;
    this.currentHorseId = horseId;
    this.currentOugiPref = ougiPref;
    if (this.armoryOpen) this.renderArmory();
  }

  renderArmory(): void {
    const zh = this.lang === 'zh';
    const allSw = getArmorySwordsmithCatalog();
    const rawTiers = Array.from(new Set(allSw.map((x) => x.tier || 'legacy')));
    const types = ['tk', 'all', 'armor', 'shield', 'horse', 'ougi', ...rawTiers];

    const curBar = document.getElementById('armory-current-bar');
    if (curBar) {
      const swObj = this.currentCustomSw ? allSw.find((x) => x.id === this.currentCustomSw) : null;
      const wLabel = swObj ? swObj.name : WEAPON_SPECS[this.currentWeapon].nameZh;
      const hObj = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[this.currentAvatarHero];
      const shObj = SHIELD_STYLES.find((s) => s.id === this.currentShieldStyle) ?? SHIELD_STYLES[0];
      const hrObj = WARHORSE_SPECS[this.currentHorseId] ?? WARHORSE_SPECS.chitu;
      curBar.innerHTML = `
        <span>兵器：<b>${wLabel}</b></span>
        <span>甲胄：<b>${hObj ? hObj.nameZh : this.currentAvatarHero}</b></span>
        <span>盾牌：<b>${shObj.nameZh}</b></span>
        <span>名驹：<b>${hrObj.nameZh}</b></span>
      `;
    }

    const tBox = el('armory-tabs');
    tBox.innerHTML = '';
    for (const c of types) {
      const b = document.createElement('button');
      b.className = `tk-btn ghost xs${this.armoryTab === c ? ' active' : ''}`;
      b.textContent =
        c === 'tk'
          ? zh ? '三国名兵 (9)' : '3K Signature (9)'
          : c === 'all'
            ? zh ? `全部神兵 (${allSw.length})` : `All Forged (${allSw.length})`
            : c === 'armor'
              ? zh ? `武将甲胄 (${Object.keys(HERO_PROFILES).length})` : `Armor (${Object.keys(HERO_PROFILES).length})`
              : c === 'shield'
                ? zh ? '副手盾牌 (4)' : 'Shields (4)'
                : c === 'horse'
                  ? zh ? '名驹坐骑 (4)' : 'Warhorses (4)'
                  : c === 'ougi'
                    ? zh ? '水墨奥义 (4)' : 'Ougi CG (4)'
                    : zh ? getTierLabelZh(c) : c;
      b.addEventListener('click', () => {
        this.armoryTab = c;
        this.renderArmory();
      });
      tBox.appendChild(b);
    }

    const grid = el('armory-grid');
    grid.innerHTML = '';
    if (this.armoryTab === 'tk') {
      for (const w of Object.values(WEAPON_SPECS)) {
        const eq = !this.currentCustomSw && this.currentWeapon === w.id;
        const item = document.createElement('button');
        item.className = `arm-item${eq ? ' equipped' : ''}`;
        item.innerHTML = `
          <div class="arm-name"><span>${eq ? '【已装】' : ''}${zh ? w.nameZh : w.nameEn}</span><span class="arm-cat">${w.massKg}kg</span></div>
          <div class="arm-meta">${w.signatureHeroZh} · 刃长 ${w.bladeLength}m · 破甲 ${Math.round(w.armorPiercing * 100)}%</div>
        `;
        item.addEventListener('click', () => {
          this.currentWeapon = w.id;
          this.currentCustomSw = undefined;
          this.cb.onSelectWeapon(w.id);
          this.renderArmory();
        });
        grid.appendChild(item);
      }
    } else if (this.armoryTab === 'armor') {
      for (const h of Object.values(HERO_PROFILES)) {
        const eq = this.currentAvatarHero === h.id;
        const item = document.createElement('button');
        item.className = `arm-item${eq ? ' equipped' : ''}`;
        item.innerHTML = `
          <div class="arm-name"><span>${eq ? '【已装】' : ''}${h.nameZh} · 战甲</span><span class="arm-cat">${h.titleZh}</span></div>
          <div class="arm-meta">第一人称战袍袖甲 + [P] 第三人称完整名将 3D 模型</div>
        `;
        item.addEventListener('click', () => {
          this.currentAvatarHero = h.id;
          this.cb.onSelectAvatar?.(h.id);
          this.renderArmory();
        });
        grid.appendChild(item);
      }
    } else if (this.armoryTab === 'shield') {
      for (const sh of SHIELD_STYLES) {
        const eq = this.currentShieldStyle === sh.id;
        const item = document.createElement('button');
        item.className = `arm-item${eq ? ' equipped' : ''}`;
        item.innerHTML = `
          <div class="arm-name"><span>${eq ? '【已装】' : ''}${zh ? sh.nameZh : sh.nameEn}</span><span class="arm-cat">${sh.id === 'none' ? '双手' : '副手'}</span></div>
          <div class="arm-meta">${sh.descZh}</div>
        `;
        item.addEventListener('click', () => {
          this.currentShieldStyle = sh.id;
          this.cb.onSelectShield?.(sh.id);
          this.renderArmory();
        });
        grid.appendChild(item);
      }
    } else if (this.armoryTab === 'horse') {
      for (const hr of WARHORSE_LIST) {
        const eq = this.currentHorseId === hr.id;
        const item = document.createElement('button');
        item.className = `arm-item${eq ? ' equipped' : ''}`;
        item.innerHTML = `
          <div class="arm-name"><span>${eq ? '【已装】' : ''}${hr.nameZh}</span><span class="arm-cat">${hr.chargeSpeed.toFixed(1)} m/s</span></div>
          <div class="arm-meta">${hr.titleZh} · 马力 ${hr.maxHp} · ${hr.descZh}（战中按 [H] 唤马）</div>
        `;
        item.addEventListener('click', () => {
          this.currentHorseId = hr.id;
          this.cb.onSelectHorse?.(hr.id);
          this.renderArmory();
        });
        grid.appendChild(item);
      }
    } else if (this.armoryTab === 'ougi') {
      const autoEq = this.currentOugiPref === 'auto';
      const autoBtn = document.createElement('button');
      autoBtn.className = `arm-item${autoEq ? ' equipped' : ''}`;
      autoBtn.innerHTML = `
        <div class="arm-name"><span>${autoEq ? '【已装】' : ''}自动匹配专属奥义</span><span class="arm-cat">推荐</span></div>
        <div class="arm-meta">随当前兵器/甲胄自动演出：偃月刀→青龙破阵 · 亮银枪→游龙贯阵 · 画戟→赤焰旋斩 · 神兵→霸王裂空</div>
      `;
      autoBtn.addEventListener('click', () => {
        this.currentOugiPref = 'auto';
        this.cb.onSelectOugiStyle?.('auto');
        this.renderArmory();
      });
      grid.appendChild(autoBtn);

      const styleIds: OugiStyleId[] = ['dragon', 'spear', 'crimson', 'overlord'];
      const descMap: Record<OugiStyleId, string> = {
        dragon: '铁面抚须 → 拖刀蓄势 → 一刀绝斩 → 黑白血渍断首定格 → 踏步再抚须 → 水墨奥义图',
        spear: '敌背过肩止步 → 龙胆枪尖特写 → 疾电贯胸 → 血墨定格 → 穿身振枪甩血 → 水墨奥义图',
        crimson: '魔神俯瞰 → 腾空旋戟 → 裂地天诛 → 黑红雷墨断魂 → 戟指苍穹 → 水墨奥义图',
        overlord: '执刃对峙 → 剑脊映眸 → 居合裂空（展示当前自选神兵！） → 血墨定格 → 振刃归势',
      };
      for (const sid of styleIds) {
        const m = OUGI_CATALOG[sid];
        const eq = this.currentOugiPref === sid;
        const item = document.createElement('div');
        item.className = `arm-item${eq ? ' equipped' : ''}`;
        item.style.cursor = 'pointer';
        item.innerHTML = `
          <div class="arm-name">
            <span>${eq ? '【已装】' : ''}${m.titleZh} · ${m.speakerZh}</span>
            <button class="tk-btn ghost xs ougi-prev-btn" style="padding:1px 8px;font-size:10px;border-color:${m.accentHex};color:${m.accentHex}">试看 CG</button>
          </div>
          <div class="arm-meta">${descMap[sid]}</div>
        `;
        item.addEventListener('click', (ev) => {
          if ((ev.target as HTMLElement)?.closest('.ougi-prev-btn')) {
            ev.stopPropagation();
            this.setArmoryOpen(false);
            this.cb.onPreviewOugi?.(sid);
            return;
          }
          this.currentOugiPref = sid;
          this.cb.onSelectOugiStyle?.(sid);
          this.renderArmory();
        });
        grid.appendChild(item);
      }
    } else {
      const list =
        this.armoryTab === 'all'
          ? allSw
          : allSw.filter((x) => (x.tier || 'legacy') === this.armoryTab);
      for (const sw of list) {
        const eq = this.currentCustomSw === sw.id;
        const item = document.createElement('button');
        const fancy = ['arcane', 'legend', 'chaos', 'apocalypse'].includes(sw.tier || '');
        item.className = `arm-item${eq ? ' equipped' : ''}${fancy ? ' fancy-tier' : ''}`;
        item.innerHTML = `
          <div class="arm-name"><span>${eq ? '【已装】' : ''}${zh ? sw.name : sw.nameEn || sw.name}</span><span class="arm-cat">${getTierLabelZh(sw.tier || 'legacy')}</span></div>
          <div class="arm-meta">${sw.type} · ${(sw.mass || 1.4).toFixed(1)}kg${fancy ? ' · 含流光特效' : ''}</div>
        `;
        item.addEventListener('click', () => {
          this.currentCustomSw = sw.id;
          this.cb.onSelectWeapon(this.currentWeapon, sw.id);
          this.renderArmory();
        });
        grid.appendChild(item);
      }
    }
  }

  pushAlert(zhText: string, enText: string, tone: 'info' | 'warn' | 'good' = 'info', duration = 3.8): void {
    // Anti-stacking HUD rule: don't pile low-priority alert banners directly underneath an active climax callout!
    if (this.calloutTimer > 0.8 && tone === 'info') return;
    const box = el('hud-alert');
    box.textContent = this.lang === 'zh' ? zhText : enText;
    box.className = `hud-alert ${tone}`;
    this.alertTimer = Math.min(duration, 3.8);
  }

  pushCallout(text: string, color = '#ffe8a8', duration = 1.25): void {
    // Clear overlapping stale alert / skill banner so enemy faces stay 100% readable!
    if (this.alertTimer > 0) {
      this.alertTimer = 0;
      el('hud-alert').classList.add('hidden');
    }
    const box = el('hud-callout');
    box.textContent = text;
    box.style.color = color;
    box.classList.remove('hidden');
    this.calloutTimer = Math.min(duration, 2.2);
  }

  pushCry(speaker: string, line: string, duration = 3.2): void {
    const box = el('hud-cry');
    box.textContent = `${speaker}：「${line}」`;
    box.classList.remove('hidden');
    this.cryTimer = duration;
  }

  flashDamage(): void {
    this.dmgFlashTimer = 0.34;
    el('damage-flash').style.opacity = '1';
  }

  flashParry(): void {
    this.parryFlashTimer = 0.24;
    el('parry-flash').style.opacity = '1';
    this.flashRiposte(620);
  }

  /** v8.6 / v9.9 Crisp steel-contact crosshair X-flash (independent of slow-mo/hitstop) */
  private killStreakTimeout: number | null = null;
  flashHitmarker(kind: 'normal' | 'armor' | 'kill' | 'crit' = 'normal'): void {
    const hm = document.getElementById('hud-hitmarker');
    if (!hm) return;
    hm.classList.remove('hit-show', 'hit-kill', 'hit-armor', 'hit-crit');
    void hm.offsetWidth;
    if (kind === 'kill') hm.classList.add('hit-kill');
    else if (kind === 'armor') hm.classList.add('hit-armor');
    else if (kind === 'crit') hm.classList.add('hit-crit');
    hm.classList.add('hit-show');
    if (this.hitmarkerTimeout !== null) window.clearTimeout(this.hitmarkerTimeout);
    this.hitmarkerTimeout = window.setTimeout(() => {
      hm.classList.remove('hit-show', 'hit-kill', 'hit-armor', 'hit-crit');
      this.hitmarkerTimeout = null;
    }, kind === 'kill' || kind === 'crit' ? 230 : 120);
  }

  /** v9.9 Snappy Han ink-seal rapid kill-streak stamp (off-center, auto-fades, zero center obstruction). */
  pushKillStreak(count: number, multiCleave = false): void {
    const box = document.getElementById('hud-kill-streak');
    const numEl = document.getElementById('hks-num');
    const titleEl = document.getElementById('hks-title');
    if (!box || !numEl || !titleEl || count < 2) return;
    const zh = this.lang === 'zh';
    numEl.textContent = `×${count}`;
    let rank = zh ? (multiCleave ? '一斩双落' : '连斩') : 'STREAK';
    let tier: 'base' | 'hot' | 'legend' = 'base';
    if (count >= 20) {
      rank = zh ? '鬼神无双' : 'GOD OF WAR';
      tier = 'legend';
    } else if (count >= 10) {
      rank = zh ? '一骑当千' : 'UNSTOPPABLE';
      tier = 'legend';
    } else if (count >= 5) {
      rank = zh ? '势如破竹' : 'RAMPAGE';
      tier = 'hot';
    } else if (count >= 3) {
      rank = zh ? (multiCleave ? '横扫千军' : '连斩破阵') : 'CLEAVE';
      tier = 'hot';
    }
    titleEl.textContent = rank;
    box.classList.remove('hidden', 'pop', 'tier-hot', 'tier-legend');
    if (tier === 'hot') box.classList.add('tier-hot');
    else if (tier === 'legend') box.classList.add('tier-legend');
    void box.offsetWidth;
    box.classList.add('pop');
    if (this.killStreakTimeout !== null) window.clearTimeout(this.killStreakTimeout);
    this.killStreakTimeout = window.setTimeout(() => {
      box.classList.add('hidden');
      box.classList.remove('pop');
      this.killStreakTimeout = null;
    }, 3000);
  }

  /** v9.8: Soft golden reticle feedback when target enters weapon cutting/sweet-spot reach */
  private lastRangeState: 'none' | 'range' | 'sweet' = 'none';
  setCrosshairRangeState(state: 'none' | 'range' | 'sweet'): void {
    if (state === this.lastRangeState) return;
    this.lastRangeState = state;
    const ch = document.getElementById('hud-crosshair');
    if (!ch) return;
    ch.classList.toggle('ch-in-range', state === 'range' || state === 'sweet');
    ch.classList.toggle('ch-sweet', state === 'sweet');
  }

  /** v9.8: 4-way low-saturation directional threat arc (gold=parryable, red=heavy/hit, white=flank) */
  flashThreatArc(dir: 'top' | 'right' | 'bottom' | 'left', kind: 'parry' | 'danger' | 'hit' = 'hit'): void {
    const arc = document.querySelector<HTMLElement>(`#hud-threat-arcs i[data-dir="${dir}"]`);
    if (!arc) return;
    arc.classList.remove('show', 'parry', 'danger', 'hit');
    void arc.offsetWidth;
    arc.classList.add('show', kind);
  }

  /** v9.8: Crisp golden 「反」 Riposte window badge right next to reticle after perfect parry */
  private riposteTimeout: number | null = null;
  flashRiposte(durationMs = 580): void {
    const tag = document.getElementById('hud-riposte-tag');
    if (!tag) return;
    tag.classList.remove('show');
    void tag.offsetWidth;
    tag.classList.add('show');
    if (this.riposteTimeout !== null) window.clearTimeout(this.riposteTimeout);
    this.riposteTimeout = window.setTimeout(() => {
      tag.classList.remove('show');
      this.riposteTimeout = null;
    }, durationMs);
  }

  showOutcome(opts: {
    victory: boolean;
    battleId: BattleId;
    kills: number;
    parries: number;
    armorBreaks: number;
    allySurvived: number;
    foeDefeated: number;
    elapsedSec: number;
    hasCheckpoint?: boolean;
  }): void {
    const zh = this.lang === 'zh';
    const cpBtn = document.getElementById('btn-out-checkpoint');
    if (cpBtn) cpBtn.classList.toggle('hidden', opts.victory || !opts.hasCheckpoint);
    const b = BATTLE_DEFS[opts.battleId];
    el('outcome-seal').textContent = opts.victory ? '胜' : '败';
    el('outcome-seal').style.background = opts.victory ? '#9e261c' : '#3a342e';
    el('outcome-title').textContent = opts.victory
      ? zh ? '大获全胜 · 威震华夏' : 'GLORIOUS VICTORY'
      : zh ? '重伤退守 · 来日再战' : 'DEFEATED — REGROUP';
    el('outcome-sub').textContent = opts.victory
      ? zh ? `${b.nameZh}大捷！敌军主将伏诛，余部溃逃。` : `${b.nameEn} won! Enemy forces routed.`
      : zh ? `${b.nameZh}失利，调整阵型与兵法奇谋再战。` : `${b.nameEn} lost. Adjust tactics and try again.`;
    const mins = Math.floor(opts.elapsedSec / 60);
    const secs = Math.floor(opts.elapsedSec % 60);
    el('outcome-stats').innerHTML = `
      <div class="os-box"><div class="os-val">${opts.kills}</div><div class="os-lbl">${zh ? '亲手斩敌' : 'Kills'}</div></div>
      <div class="os-box"><div class="os-val">${opts.parries}</div><div class="os-lbl">${zh ? '完美弹反' : 'Parries'}</div></div>
      <div class="os-box"><div class="os-val">${opts.armorBreaks}</div><div class="os-lbl">${zh ? '破甲次数' : 'Armor Breaks'}</div></div>
      <div class="os-box"><div class="os-val">${opts.allySurvived}</div><div class="os-lbl">${zh ? '友军存兵' : 'Allies Alive'}</div></div>
      <div class="os-box"><div class="os-val">${opts.foeDefeated}</div><div class="os-lbl">${zh ? '歼灭敌军' : 'Foes Down'}</div></div>
      <div class="os-box"><div class="os-val">${mins}:${secs.toString().padStart(2, '0')}</div><div class="os-lbl">${zh ? '耗时' : 'Duration'}</div></div>
    `;
    this.setScreen('outcome');
  }

  setVoiceSubtitle(
    speaker: string,
    zh: string,
    visible: boolean,
    opts?: { distMeters?: number; isFoe?: boolean; isPlayer?: boolean; speakerHeroId?: string; pan?: number }
  ): void {
    const box = document.getElementById('voice-subtitle');
    if (!box) return;
    if (!visible || !zh) {
      box.classList.remove('show');
      box.textContent = '';
      return;
    }
    // Suppress overlapping silent war-cry toast while real voiced subtitle is on screen!
    document.getElementById('hud-cry')?.classList.add('hidden');
    const isPlayer = !!opts?.isPlayer;
    const isFoe = !isPlayer && (opts?.isFoe ?? false);
    box.classList.toggle('spk-foe', isFoe);
    box.classList.toggle('spk-guanyu', !isFoe && (speaker === '关羽' || opts?.speakerHeroId === 'guanyu'));
    box.classList.toggle('spk-lubu', speaker === '吕布' || opts?.speakerHeroId === 'lubu');
    box.classList.toggle('spk-zhangfei', speaker === '张飞' || opts?.speakerHeroId === 'zhangfei');
    box.classList.toggle('spk-zhangliao', speaker === '张辽' || opts?.speakerHeroId === 'zhangliao');
    box.classList.toggle('spk-machao', speaker === '马超' || opts?.speakerHeroId === 'machao');
    box.textContent = '';
    const roleTag = document.createElement('span');
    roleTag.className = `vs-role ${isPlayer ? 'role-self' : isFoe ? 'role-foe' : 'role-ally'}`;
    roleTag.textContent = isPlayer ? '主将' : isFoe ? '敌将' : '友将';
    box.appendChild(roleTag);
    const sp = document.createElement('span');
    sp.className = 'vs-spk';
    sp.textContent = `${speaker}：`;
    box.appendChild(sp);
    box.appendChild(document.createTextNode(zh));
    if (!isPlayer && opts?.distMeters !== undefined && opts.distMeters >= 1) {
      const tag = document.createElement('span');
      tag.className = 'vs-dist';
      const p = opts.pan ?? 0;
      const dir = p < -0.28 ? '◀ ' : p > 0.28 ? ' ▶' : '';
      tag.textContent = p < -0.28 ? `${dir}${Math.round(opts.distMeters)}m` : `${Math.round(opts.distMeters)}m${dir}`;
      box.appendChild(tag);
    }
    box.classList.add('show');
  }

  /** A2: Blade-Lock Clash (锷迫拼刀角力) tug-of-war HUD bar */
  setClashOverlay(active: boolean, progress01 = 0.5, remainSec = 0): void {
    const box = document.getElementById('hud-clash');
    if (!box) return;
    box.classList.toggle('hidden', !active);
    if (!active) return;
    const pct = Math.max(2, Math.min(98, progress01 * 100));
    const fill = document.getElementById('clash-fill');
    const spark = document.getElementById('clash-spark');
    const timer = document.getElementById('clash-timer');
    if (fill) fill.style.width = `${pct.toFixed(1)}%`;
    if (spark) spark.style.left = `${pct.toFixed(1)}%`;
    if (timer) timer.textContent = `${Math.max(0, remainSec).toFixed(1)}s`;
  }

  /** B1 / B3: Unified [T] interactive battlefield prompt */
  setInteractPrompt(title: string | null, sub = ''): void {
    const box = document.getElementById('hud-interact');
    if (!box) return;
    if (!title) {
      box.classList.add('hidden');
      return;
    }
    const tEl = document.getElementById('int-title');
    const sEl = document.getElementById('int-sub');
    if (tEl) tEl.textContent = title;
    if (sEl) sEl.textContent = sub;
    box.classList.remove('hidden');
  }

  /** A1: Weapon Archetype Signature Art [X] indicator */
  setSignatureArtStatus(nameZh: string, cdSec: number): void {
    const box = document.getElementById('hud-sig-art');
    if (!box) return;
    const nEl = document.getElementById('sa-name');
    const cEl = document.getElementById('sa-cd');
    if (nEl) nEl.textContent = nameZh;
    const ready = cdSec <= 0.05;
    box.classList.toggle('ready', ready);
    box.classList.toggle('cooling', !ready);
    if (cEl) cEl.textContent = ready ? '就绪' : `${cdSec.toFixed(1)}s`;
  }

  /** B2: Show/hide 5-way Quick Command Radial Wheel ([G]) */
  setCommandWheelOpen(open: boolean): void {
    document.getElementById('cmd-wheel')?.classList.toggle('hidden', !open);
  }

  showSkillBanner(actorZh: string, skillZh: string, colorHex: number, isAwaken = false): void {
    const b = el('hud-skill-banner');
    const hexStr = `#${colorHex.toString(16).padStart(6, '0')}`;
    b.style.setProperty('--skill-accent', hexStr);
    b.innerHTML = `<span class="skb-actor">${actorZh}</span><span class="skb-sep">·</span><span class="skb-name">${skillZh}</span>`;
    b.classList.toggle('awaken', isAwaken);
    b.classList.remove('hidden');
    this.skillBannerTimer = isAwaken ? 2.6 : 1.75;
  }

  updateHUD(
    dt: number,
    data: {
      battleId: BattleId;
      roleId: RoleId;
      weaponLabel: string;
      army: ArmySystem;
      playerPos: { x: number; z: number };
      playerYaw: number;
      hp: number;
      maxHp: number;
      stamina: number;
      bravery: number;
      stratCds: [number, number];
      kills: number;
      parries: number;
      stanceX: number;
      stanceY: number;
      targetX: number;
      targetY: number;
      tipSpeed: number;
      kineticEnergy: number;
      bladeDurRatio: number;
      bladeBroken: boolean;
      timeScale: number;
      measureLabel: string;
      measureColor: string;
      parryStreak: number;
      hitChain: number;
      hitChainTimer: number;
      riposteActive: boolean;
      bucklerActive: boolean;
      powerGrip: boolean;
      thrusting: boolean;
      halfSwording: boolean;
      duelLocked: boolean;
      chronosOn: boolean;
      crouched: boolean;
      isDueling: boolean;
      activeBoss: HeroController | null;
      allyHeroes: HeroController[];
      foeHeroes: HeroController[];
      camLabel: string;
      bases?: StrongholdBase[];
      gateZ?: number;
      perfInfo?: { fps: number; calls: number; show: boolean };
      gateHpPct?: number;
      gateOpen?: boolean;
      gateNameZh?: string;
      showGatePrompt?: boolean;
      siegeActLabelZh?: string;
      siegeObjectiveZh?: string;
      objCompass?: { labelZh: string; distM: number; angleRad: number } | null;
      musouNameZh?: string;
      musouCd?: number;
      ougiReady?: boolean;
      ougiIsExecute?: boolean;
      ougiTargetName?: string;
      ougiNameZh?: string;
      ougiCd?: number;
      horseState?: {
        mounted: boolean;
        nameZh: string;
        speed: number;
        chargeMult: number;
        hpPct: number;
        cdSec: number;
        charging: boolean;
        couched?: boolean;
        relYaw?: number;
      };
      mapHalfW?: number;
      southLimit?: number;
      clashPct?: number | null;
    }
  ): void {
    if (this.alertTimer > 0) {
      this.alertTimer -= dt;
      if (this.alertTimer <= 0) el('hud-alert').classList.add('hidden');
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) el('hud-callout').classList.add('hidden');
    }
    if (this.skillBannerTimer > 0) {
      this.skillBannerTimer -= dt;
      if (this.skillBannerTimer <= 0) el('hud-skill-banner').classList.add('hidden');
    }
    if (this.cryTimer > 0) {
      this.cryTimer -= dt;
      if (this.cryTimer <= 0) el('hud-cry').classList.add('hidden');
    }
    if (this.dmgFlashTimer > 0) {
      this.dmgFlashTimer -= dt;
      el('damage-flash').style.opacity = String(Math.max(0, this.dmgFlashTimer / 0.34));
    }
    if (this.parryFlashTimer > 0) {
      this.parryFlashTimer -= dt;
      el('parry-flash').style.opacity = String(Math.max(0, this.parryFlashTimer / 0.24));
    }

    const zh = this.lang === 'zh';
    const b = BATTLE_DEFS[data.battleId];
    const cnt = data.army.getCounts();
    const isSolo = data.army.soloMode;
    el('hud-ally-name').textContent = isSolo
      ? zh ? '单骑孤胆' : 'LONE RIDER'
      : zh ? b.allyFactionZh : 'ALLIES';
    el('hud-foe-name').textContent = zh ? b.foeFactionZh : 'ENEMY';
    el('hud-ally-count').textContent = isSolo
      ? '1'
      : b.noAllyReserves
        ? (cnt.allyAlive > 0 ? `1+${cnt.allyAlive}` : '1')
        : String(cnt.allyAlive);
    el('hud-foe-count').textContent = String(cnt.foeAlive);
    el('hud-ally-morale-fill').style.width = `${Math.round(data.army.allyMorale)}%`;
    el('hud-foe-morale-fill').style.width = `${Math.round(data.army.foeMorale)}%`;
    el('hud-ally-morale-txt').textContent = isSolo ? '孤胆' : String(Math.round(data.army.allyMorale));
    el('hud-foe-morale-txt').textContent = String(Math.round(data.army.foeMorale));
    el('hud-battle-label').textContent = data.isDueling
      ? zh ? '【武将单挑中】' : 'OFFICER DUEL'
      : isSolo
        ? zh ? `${b.nameZh} · 单骑` : `${b.nameEn} · SOLO`
        : zh ? b.nameZh : b.nameEn;

    const effAlly = isSolo ? 1 : b.noAllyReserves ? cnt.allyAlive + 1 : cnt.allyAlive;
    const total = Math.max(1, effAlly + cnt.foeAlive);
    const allyPct = isSolo ? Math.max(2.2, (effAlly / total) * 100) : (effAlly / total) * 100;
    el('hud-tug-ally').style.width = `${allyPct.toFixed(1)}%`;
    el('hud-tug-foe').style.width = `${(100 - allyPct).toFixed(1)}%`;
    el('hud-ai-posture').textContent = zh
      ? POSTURE_LABEL[data.army.aiPosture].zh
      : POSTURE_LABEL[data.army.aiPosture].en;

    // Siege Stronghold Bases & Gate Status Strip
    if (data.bases) {
      for (const base of data.bases) {
        const dot = document.getElementById(`base-dot-${base.id}`);
        if (!dot) continue;
        dot.classList.toggle('ally', base.owner === 'ally');
        dot.classList.toggle('foe', base.owner === 'foe');
        dot.classList.toggle('neutral', base.owner === 'neutral');
      }
    }
    if (data.siegeActLabelZh) {
      el('siege-act-badge').textContent = data.siegeActLabelZh;
    }
    if (data.siegeObjectiveZh) {
      el('siege-obj-text').textContent = data.siegeObjectiveZh;
    }
    const gPrompt = document.getElementById('hud-gate-prompt');
    if (gPrompt) {
      if (data.showGatePrompt && !data.gateOpen) {
        const pct = Math.max(0, Math.round((data.gateHpPct ?? 1) * 100));
        el('gp-title').textContent = data.gateNameZh || '城门';
        el('gp-pct').textContent = `${pct}%`;
        el('gp-fill').style.width = `${pct}%`;
        gPrompt.classList.remove('hidden');
      } else {
        gPrompt.classList.add('hidden');
      }
    }
    const comp = document.getElementById('hud-obj-compass');
    if (comp) {
      if (data.objCompass && data.objCompass.distM > 5) {
        comp.classList.remove('hidden');
        el('obj-compass-arrow').style.transform = `rotate(${(data.objCompass.angleRad * 180 / Math.PI).toFixed(1)}deg)`;
        el('obj-compass-txt').textContent = `${data.objCompass.labelZh} · ${Math.round(data.objCompass.distM)}m`;
      } else {
        comp.classList.add('hidden');
      }
    }
    const gateBadge = el('siege-gate-badge');
    if (data.gateOpen) {
      gateBadge.textContent = '城门已破';
      gateBadge.classList.add('breached');
    } else {
      const pct = Math.max(0, Math.round((data.gateHpPct ?? 1) * 100));
      gateBadge.textContent = `城门 ${pct}%`;
      gateBadge.classList.remove('breached');
    }

    // Boss duel strip
    const bossCard = el('hud-boss-card');
    if (data.activeBoss && data.activeBoss.alive) {
      const dist = Math.hypot(data.activeBoss.pos.x - data.playerPos.x, data.activeBoss.pos.z - data.playerPos.z);
      if (dist < 38 || data.isDueling) {
        bossCard.classList.remove('hidden');
        document.body.classList.add('has-boss-bar');
        el('boss-name').textContent = zh ? data.activeBoss.profile.nameZh : data.activeBoss.profile.nameEn;
        el('boss-epithet').textContent = zh ? data.activeBoss.profile.titleZh : data.activeBoss.profile.titleEn;
        const pTag = el('boss-phase-tag');
        pTag.textContent =
          data.activeBoss.bossPhase === 3
            ? '鬼神'
            : data.activeBoss.bossPhase === 2
              ? '觉醒'
              : '';
        pTag.className = `boss-phase-tag p${data.activeBoss.bossPhase}${data.activeBoss.bossPhase <= 1 ? ' hidden' : ''}`;
        const mTag = document.getElementById('boss-mount-tag');
        const mTrack = document.getElementById('boss-horse-track');
        const mFill = document.getElementById('boss-horse-fill');
        const bossMounted = data.activeBoss.isMounted && data.activeBoss.daisHoldY === null;
        if (mTag) {
          mTag.classList.toggle('hidden', !bossMounted);
          if (bossMounted) mTag.textContent = data.activeBoss.mountRig?.nameZh ?? '骑乘';
        }
        if (mTrack && mFill) {
          mTrack.classList.toggle('hidden', !bossMounted);
          if (bossMounted && data.activeBoss.horseMaxHp > 0) {
            mFill.style.width = `${Math.round((data.activeBoss.horseHp / data.activeBoss.horseMaxHp) * 100)}%`;
          }
        }
        el('boss-dist').textContent = `${Math.round(dist)}m`;
        el('boss-hp-fill').style.width = `${(data.activeBoss.hp / data.activeBoss.maxHp) * 100}%`;
        el('boss-fort-fill').style.width = `${(data.activeBoss.fortitude / data.activeBoss.maxFortitude) * 100}%`;
        const intentEl = el('boss-intent');
        const urgentIntent = data.activeBoss.unblockable || data.activeBoss.state === 'broken' || data.activeBoss.state === 'staggered';
        intentEl.textContent = urgentIntent ? (zh ? data.activeBoss.intentZh : data.activeBoss.intentEn) : '';
        intentEl.classList.toggle('active', urgentIntent);
        intentEl.style.color = data.activeBoss.unblockable ? '#ff694e' : '#6ef2b2';
        (['helm', 'cuirass', 'lPauldron', 'rPauldron'] as const).forEach((z) => {
          el(`az-${z}`).classList.toggle('broken', data.activeBoss!.armorBroken[z]);
        });
      } else {
        bossCard.classList.add('hidden');
        document.body.classList.remove('has-boss-bar');
      }
    } else {
      bossCard.classList.add('hidden');
      document.body.classList.remove('has-boss-bar');
    }

    // Player vitals
    el('hp-fill').style.width = `${(data.hp / data.maxHp) * 100}%`;
    el('hp-val').textContent = String(Math.ceil(data.hp));
    el('stam-fill').style.width = `${data.stamina}%`;
    el('stam-val').textContent = String(Math.round(data.stamina));
    el('brave-fill').style.width = `${data.bravery}%`;
    el('brave-val').textContent = String(Math.round(data.bravery));

    // Stratagem slots
    const role = ROLE_DEFS[data.roleId];
    const pair: [StratagemId, StratagemId] = [role.stratagem, role.secondaryStratagem];
    ([0, 1] as const).forEach((i) => {
      const k = i === 0 ? 'q' : 'e';
      const sid = pair[i];
      const st = STRATAGEM_DEFS[sid];
      const cd = data.stratCds[i];
      const slot = el(`strat-${k}-btn`);
      el(`strat-${k}-glyph`).textContent = STRAT_GLYPH[sid];
      el(`strat-${k}-name`).textContent = zh ? st.nameZh : st.nameEn;
      slot.classList.toggle('cooling', cd > 0);
      slot.classList.toggle('ready', cd <= 0 && data.bravery >= STRAT_COST[sid]);
      el(`strat-${k}-cd`).textContent = cd > 0 ? `${Math.ceil(cd)}s` : '';
    });

    // Player [Z] Weapon-Specific Musou Art slot!
    const zSlot = el('strat-z-btn');
    const mCd = data.musouCd ?? 0;
    if (data.musouNameZh) el('strat-z-name').textContent = data.musouNameZh;
    zSlot.classList.toggle('cooling', mCd > 0);
    zSlot.classList.toggle('ready', mCd <= 0 && data.bravery >= 60);
    el('strat-z-cd').textContent = mCd > 0 ? `${Math.ceil(mCd)}s` : '';

    // Player [R] 3D Ink-Wash Ougi Execution slot + pulsing Deathblow Prompt!
    const rSlot = document.getElementById('strat-r-btn');
    if (rSlot) {
      const rCd = data.ougiCd ?? 0;
      const rName = document.getElementById('strat-r-name');
      if (rName) rName.textContent = data.ougiIsExecute ? '残血必杀!' : (data.ougiNameZh ?? '奥义重创');
      rSlot.classList.toggle('cooling', rCd > 0 && !data.ougiIsExecute);
      rSlot.classList.toggle('ready', Boolean(data.ougiReady));
      const rCdEl = document.getElementById('strat-r-cd');
      if (rCdEl) rCdEl.textContent = rCd > 0 && !data.ougiIsExecute ? `${Math.ceil(rCd)}s` : '';
    }
    const execEl = document.getElementById('hud-exec-prompt');
    if (execEl) {
      const showPrompt = Boolean(data.ougiIsExecute && data.ougiTargetName);
      execEl.classList.toggle('hidden', !showPrompt);
      if (showPrompt) {
        const et = document.getElementById('ep-title');
        if (et) et.textContent = `水墨奥义 · 残血必杀 ${data.ougiTargetName}！`;
      }
    }

    // Mounted Warhorse Pill + Cavalry Charge Radial Wind Speed Lines!
    const hs = data.horseState;
    const hBtn = document.getElementById('btn-hud-horse');
    const hPill = document.getElementById('hud-horse-pill');
    const sLines = document.getElementById('hud-speed-lines');
    if (hs) {
      if (hBtn) {
        hBtn.textContent = hs.mounted
          ? `下马 [H]`
          : hs.cdSec > 0
            ? `马匹 ${Math.ceil(hs.cdSec)}s`
            : `唤马 [H]`;
      }
      if (hPill) {
        hPill.classList.toggle('hidden', !hs.mounted);
        if (hs.mounted) {
          const hn = document.getElementById('horse-name-zh');
          const hv = document.getElementById('horse-speed-val');
          const hf = document.getElementById('horse-hp-fill');
          const ry = hs.relYaw ?? 0;
          const dirTag =
            Math.abs(ry) < 0.42
              ? '↑顺向'
              : Math.abs(ry) > 2.62
                ? '↓回望'
                : ry > 0
                  ? '←马左'
                  : '→马右';
          if (hn) {
            hn.textContent = hs.couched
              ? `${hs.nameZh} · 骑枪架势 ${dirTag}`
              : `${hs.nameZh}${hs.charging ? ' · 疾驰' : ''} ${dirTag}`;
          }
          if (hv) hv.textContent = `${hs.speed.toFixed(1)} m/s · ${hs.chargeMult.toFixed(2)}x`;
          if (hf) hf.style.width = `${Math.round(hs.hpPct * 100)}%`;
          hPill.classList.toggle('couched', Boolean(hs.couched));
          const hSub = document.getElementById('horse-sub-txt');
          if (hSub) {
            const isMob = document.body.classList.contains('mobile-mode');
            hSub.textContent = hs.couched
              ? '【冲锋骑枪/拖刀】+115%破防 · 撞击敌将可斩马落鞍！'
              : isMob
                ? '左摇杆控马 · 按住「刺」骑枪冲锋 · 点击「上马」下马'
                : 'WASD 控马 · 按住 RMB 骑枪冲锋 · [G] 回正 · [H] 下马';
          }
        }
      }
      if (sLines) {
        const lineOp = hs.mounted && hs.speed > 9.5 ? Math.min(0.85, (hs.speed - 9.5) / 7.5) : 0;
        sLines.style.opacity = String(lineOp);
      }
    }

    const perfEl = document.getElementById('hud-perf-tag');
    if (perfEl) {
      const show = data.perfInfo ? data.perfInfo.show : true;
      perfEl.classList.toggle('hidden', !show);
      if (show) {
        const fpsPart = data.perfInfo && data.perfInfo.fps > 0 ? `${Math.round(data.perfInfo.fps)} FPS · ${data.perfInfo.calls} DC · ` : '';
        perfEl.textContent = `${fpsPart}千军 ${data.army.lastSimMs.toFixed(1)}ms · 备军 ${data.army.allyReserves}/${data.army.foeReserves}`;
      }
    }

    // Blade Clash (锷迫り合い) Slow-Mo Struggle Meter!
    const clashEl = document.getElementById('hud-clash-meter');
    if (clashEl) {
      const active = data.clashPct !== null && data.clashPct !== undefined;
      clashEl.classList.toggle('hidden', !active);
      if (active) {
        const cf = document.getElementById('cm-fill');
        if (cf) cf.style.width = `${Math.round(Math.max(0, Math.min(100, data.clashPct! * 100)))}%`;
      }
    }

    // Squad quick-strip (hidden cleanly in pure solo 1v1000 mode!)
    const strip = el('hud-squad-strip');
    const allies = data.army.getAllySquads();
    strip.style.display = allies.length === 0 ? 'none' : '';
    if (strip.childElementCount !== allies.length) {
      strip.innerHTML = '';
      allies.forEach((_sq, idx) => {
        const bEl = document.createElement('button');
        bEl.className = 'hs-chip';
        bEl.addEventListener('click', () => this.cb.onSelectSquad(idx));
        strip.appendChild(bEl);
      });
    }
    allies.forEach((sq, idx) => {
      const chip = strip.children[idx] as HTMLElement;
      chip.className = `hs-chip${data.army.selectedSquadIds.has(sq.id) ? ' selected' : ''}${sq.routing ? ' routing' : ''}`;
      const pct = (sq.aliveCount / Math.max(1, sq.initialCount)) * 100;
      chip.innerHTML = `
        <div style="display:flex;justify-content:space-between"><span>${idx + 1}.${TROOP_DEFS[sq.type].glyph}</span><span>${sq.aliveCount}</span></div>
        <div class="hs-bar"><div class="hs-fill" style="width:${pct}%"></div></div>
      `;
    });

    // Blade meta + original IRON VOW physical telemetry
    el('hud-weapon-name').textContent = data.weaponLabel;
    el('hud-kills').textContent = String(data.kills);
    el('hud-parries').textContent = String(data.parries);
    const mEl = el('hud-measure');
    mEl.textContent = data.measureLabel;
    mEl.style.color = data.measureColor;
    el('hud-tip-spd').textContent = data.tipSpeed.toFixed(1);
    el('hud-ke').textContent = String(Math.round(data.kineticEnergy));
    el('hud-timescale').textContent = `${data.timeScale.toFixed(2)}x`;
    const durFill = el('hud-blade-dur-fill');
    const durPct = data.bladeBroken ? 0 : Math.max(0, Math.min(100, data.bladeDurRatio * 100));
    durFill.style.width = `${durPct.toFixed(0)}%`;
    durFill.style.background = data.bladeBroken
      ? '#e04838'
      : durPct < 30
        ? 'linear-gradient(90deg,#d94c30,#f09848)'
        : 'linear-gradient(90deg,#c59b52,#f3d999)';

    const psEl = el('hud-parry-state');
    if (data.bladeBroken) {
      psEl.textContent = zh ? '【断刃】按 [R] 重铸' : 'BROKEN! [R] REFORGE';
      psEl.style.color = '#ff725e';
    } else if (data.riposteActive) {
      psEl.textContent = zh ? '【处决】红光暴击 x1.52' : 'RIPOSTE x1.52';
      psEl.style.color = '#ff6b52';
    } else if (data.bucklerActive) {
      psEl.textContent = zh ? '【盾反】判定中' : 'FLASH PARRY';
      psEl.style.color = '#ffe88a';
    } else if (data.thrusting) {
      psEl.textContent = data.crouched
        ? (zh ? '【破隙】潜身低刺' : 'LOW PIERCE')
        : (zh ? '前伸突刺' : 'THRUSTING');
      psEl.style.color = '#9ef0ff';
    } else if (data.powerGrip) {
      psEl.textContent = zh ? '全力重挥 +42%扭矩' : 'POWER GRIP';
      psEl.style.color = '#ffd573';
    } else if (data.tipSpeed > 7.5) {
      psEl.textContent = zh ? `疾斩 ${data.tipSpeed.toFixed(0)}m/s` : `SLASH ${data.tipSpeed.toFixed(0)}m/s`;
      psEl.style.color = '#ff9868';
    } else {
      psEl.textContent = zh ? '迎刃自由挥砍' : 'FREE BLADE';
      psEl.style.color = '#58c996';
    }

    const tags: string[] = [];
    tags.push(data.duelLocked ? (zh ? '锁定[F]' : 'LOCK') : (zh ? '自由[F]' : 'FREE'));
    if (data.chronosOn) tags.push(zh ? '慢镜[T]' : 'CHRONOS');
    if (data.halfSwording) tags.push(zh ? '半剑[X]' : 'HALF');
    if (data.crouched) tags.push(zh ? '潜身' : 'DUCK');
    el('hud-mode-tags').textContent = tags.join(' · ');

    // 连段 (hit chain) takes the badge while it is live; a perfect-parry streak outranks it.
    const streakEl = el('hud-streak-badge');
    if (data.parryStreak >= 2) {
      streakEl.textContent = zh ? `【连环真弹反 ×${data.parryStreak}】` : `PARRY STREAK ×${data.parryStreak}`;
      streakEl.classList.remove('hidden');
      streakEl.classList.toggle('chain', false);
    } else if (data.hitChain >= 2 && data.hitChainTimer > 0) {
      const mult = 1 + Math.min(0.6, (data.hitChain - 1) * 0.06);
      streakEl.textContent = zh
        ? `【连段 ×${data.hitChain}】伤害 ×${mult.toFixed(2)}`
        : `CHAIN ×${data.hitChain} · DMG ×${mult.toFixed(2)}`;
      streakEl.classList.remove('hidden');
      streakEl.classList.add('chain');
    } else {
      streakEl.classList.add('hidden');
      streakEl.classList.remove('chain');
    }

    el('mm-cam-label').textContent = data.camLabel;

    this.drawMinimap(
      data.army,
      data.playerPos,
      data.playerYaw,
      data.allyHeroes,
      data.foeHeroes,
      data.battleId,
      data.bases,
      data.gateZ ?? -98,
      data.gateOpen ?? false,
      data.mapHalfW ?? 86,
      data.southLimit ?? 104
    );
    this.drawStanceCompass(
      data.stanceX,
      data.stanceY,
      data.targetX,
      data.targetY,
      data.tipSpeed,
      data.bucklerActive,
      data.riposteActive,
      data.powerGrip
    );
  }

  private drawMinimap(
    army: ArmySystem,
    playerPos: { x: number; z: number },
    playerYaw: number,
    allyHeroes: HeroController[],
    foeHeroes: HeroController[],
    battleId: BattleId,
    bases?: StrongholdBase[],
    gateZ = -98,
    gateOpen = false,
    mapHalfW = 86,
    southLimit = 104
  ): void {
    const ctx = this.mmCtx;
    const W = this.mmCanvas.width;
    const H = this.mmCanvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#15120e';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(120, 96, 62, 0.16)';
    ctx.fillRect(0, 0, 16, H);
    ctx.fillRect(W - 16, 0, 16, H);

    // Dynamic grand-valley projection matching 460m×460m battlefield + inner castle courtyard!
    const xSpan = (mapHalfW + 8) * 2;
    const minZ = gateZ - 46;
    const maxZ = southLimit + 10;
    const toX = (wx: number) => ((wx + mapHalfW + 8) / xSpan) * W;
    const toY = (wz: number) => ((wz - minZ) / (maxZ - minZ)) * H;

    // Draw Inner Castle Courtyard walled enclosure!
    const yardLeft = toX(-40);
    const yardRight = toX(40);
    const yardTop = toY(gateZ - 42);
    const wallY = toY(gateZ);
    ctx.fillStyle = 'rgba(130, 112, 86, 0.22)';
    ctx.fillRect(yardLeft, yardTop, yardRight - yardLeft, wallY - yardTop);
    ctx.strokeStyle = 'rgba(198, 170, 122, 0.58)';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(yardLeft, yardTop, yardRight - yardLeft, wallY - yardTop);

    // Fortress front wall + Gate breach gap!
    ctx.fillStyle = 'rgba(165, 140, 102, 0.65)';
    ctx.fillRect(0, wallY - 2.5, toX(-6.0), 5);
    ctx.fillRect(toX(6.0), wallY - 2.5, W - toX(6.0), 5);
    if (!gateOpen) {
      ctx.fillStyle = '#d95436';
      ctx.fillRect(toX(-6.0), wallY - 2.5, toX(6.0) - toX(-6.0), 5);
    } else {
      ctx.fillStyle = '#4ad991';
      ctx.fillRect(toX(-5.5), wallY - 1.5, toX(5.5) - toX(-5.5), 3);
    }

    if (battleId === 'changban') {
      const rivY = toY(gateZ + 9);
      ctx.fillStyle = 'rgba(42, 92, 118, 0.52)';
      ctx.fillRect(0, rivY - 4, W, 8);
      ctx.fillStyle = '#8b6844';
      ctx.fillRect(toX(-7.5), rivY - 6, toX(7.5) - toX(-7.5), 12);
    } else if (battleId === 'tongguan') {
      // Frozen river moat across ice fortress front
      const moatY = toY(gateZ + 11);
      ctx.fillStyle = 'rgba(168, 212, 240, 0.45)';
      ctx.fillRect(0, moatY - 4.5, W, 9);
      ctx.fillStyle = '#8b7454';
      ctx.fillRect(toX(-7), moatY - 5, toX(7) - toX(-7), 10);
    } else if (battleId === 'xiaoyaojin') {
      // Feishui river + Xiaoshi center bridge & 2 flank pontoons + 2 moored war-junks
      const rivY = toY(gateZ + 11);
      ctx.fillStyle = 'rgba(34, 110, 122, 0.62)';
      ctx.fillRect(0, rivY - 5.5, W, 11);
      ctx.fillStyle = '#a47546';
      for (const bx of [0, -34, 34]) {
        const bw = bx === 0 ? 7.2 : 4.8;
        ctx.fillRect(toX(bx - bw), rivY - 6.5, toX(bx + bw) - toX(bx - bw), 13);
      }
      ctx.fillStyle = '#c94348';
      ctx.fillRect(toX(-68), rivY - 3, 10, 6);
      ctx.fillRect(toX(58), rivY - 3, 10, 6);
    } else if (battleId === 'fancheng') {
      // Han River sunken floodplains flanking central raised siege causeway
      ctx.fillStyle = 'rgba(44, 78, 98, 0.34)';
      ctx.fillRect(0, wallY + 4, toX(-22), H - wallY - 8);
      ctx.fillRect(toX(22), wallY + 4, W - toX(22), H - wallY - 8);
    }

    // Draw 3 Stronghold Base Capture Rings!
    if (bases) {
      for (const b of bases) {
        const bx = toX(b.x);
        const by = toY(b.z);
        const col = b.owner === 'ally' ? '#42e092' : b.owner === 'foe' ? '#e64d3d' : '#f2ca68';
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(bx, by, 7.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = b.owner === 'ally' ? 'rgba(66,224,146,0.22)' : b.owner === 'foe' ? 'rgba(230,77,61,0.22)' : 'rgba(242,202,104,0.22)';
        ctx.fill();
      }
    }

    ctx.strokeStyle = 'rgba(197, 155, 82, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(W * 0.5, 0); ctx.lineTo(W * 0.5, H);
    ctx.moveTo(0, H * 0.5); ctx.lineTo(W, H * 0.5);
    ctx.stroke();

    for (const sq of army.squads) {
      if (sq.aliveCount <= 0) continue;
      const sx = toX(sq.cx);
      const sy = toY(sq.cz);
      if (sq.side === 'ally') {
        ctx.strokeStyle = army.selectedSquadIds.has(sq.id) ? 'rgba(244,207,118,0.55)' : 'rgba(66,184,131,0.32)';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(toX(sq.targetX), toY(sq.targetZ));
        ctx.stroke();
      }
      ctx.fillStyle = sq.side === 'ally' ? (sq.routing ? '#7ca892' : '#42b883') : (sq.routing ? '#a16760' : '#df4b3e');
      ctx.beginPath();
      ctx.arc(sx, sy, 4.5 + (sq.aliveCount / 16) * 2.5, 0, Math.PI * 2);
      ctx.fill();
      if (sq.side === 'ally' && army.selectedSquadIds.has(sq.id)) {
        ctx.strokeStyle = '#f6d680';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    for (const h of [...allyHeroes, ...foeHeroes]) {
      if (!h.alive) continue;
      const hx = toX(h.pos.x);
      const hy = toY(h.pos.z);
      ctx.fillStyle = h.side === 'ally' ? '#7efcd0' : '#ff9852';
      ctx.beginPath();
      ctx.moveTo(hx, hy - 5);
      ctx.lineTo(hx + 5, hy);
      ctx.lineTo(hx, hy + 5);
      ctx.lineTo(hx - 5, hy);
      ctx.closePath();
      ctx.fill();
    }

    const px = toX(playerPos.x);
    const py = toY(playerPos.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = 'rgba(246, 214, 128, 0.22)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 18, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe594';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 4);
    ctx.lineTo(-4.5, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawStanceCompass(
    sx: number,
    sy: number,
    tx: number,
    ty: number,
    speed: number,
    buckler: boolean,
    riposte: boolean,
    power: boolean
  ): void {
    const ctx = this.stCtx;
    const W = this.stCanvas.width;
    const H = this.stCanvas.height;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const r = W * 0.42;
    ctx.clearRect(0, 0, W, H);

    ctx.strokeStyle = riposte
      ? '#ff5a44'
      : buckler
        ? '#ffe88a'
        : power
          ? '#e8be66'
          : 'rgba(197, 155, 82, 0.45)';
    ctx.lineWidth = buckler || riposte ? 2.6 : 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(197, 155, 82, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy);
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r);
    ctx.stroke();

    // Mouse desired target ghost ring (shows real physical inertia lag!)
    const gx = cx + Math.max(-1, Math.min(1, tx)) * (r - 6);
    const gy = cy - Math.max(-1, Math.min(1, ty)) * (r - 6);
    ctx.strokeStyle = 'rgba(255, 232, 168, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(gx, gy, 5.2, 0, Math.PI * 2);
    ctx.stroke();

    const bx = cx + Math.max(-1, Math.min(1, sx)) * (r - 6);
    const by = cy - Math.max(-1, Math.min(1, sy)) * (r - 6);
    ctx.strokeStyle = 'rgba(255,232,168,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(gx, gy);
    ctx.stroke();

    ctx.strokeStyle = riposte ? '#ff5840' : speed > 7.5 ? '#ff8b5a' : '#f2d388';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(bx, by);
    ctx.stroke();

    ctx.fillStyle = buckler ? '#ffffff' : riposte ? '#ff5238' : speed > 7.5 ? '#ff6842' : '#ffe6a3';
    ctx.beginPath();
    ctx.arc(bx, by, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}
