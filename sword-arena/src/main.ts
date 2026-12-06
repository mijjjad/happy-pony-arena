import './style.css';
import * as THREE from 'three';

import {
  ARMY_SCALE_SPECS,
  BATTLE_DEFS,
  BATTLE_ORDER,
  DIFFICULTY_SPECS,
  FORMATION_DEFS,
  HERO_PROFILES,
  ORDER_DEFS,
  ROLE_DEFS,
  TACTIC_PRESETS,
} from './data/threeKingdoms.ts';
import type { ArmyScaleId, BattleId, DeployModeId, DifficultyId, OrderId, RoleId } from './data/threeKingdoms.ts';

import { WEAPON_SPECS } from './weapons/specs.ts';
import type { WeaponId } from './weapons/specs.ts';
import {
  buildShieldByStyle,
  createTKWeaponRig,
  getArmorySwordsmithCatalog,
} from './weapons/threeKingdomsWeapons.ts';
import type { ShieldStyleId, TKWeaponRig } from './weapons/threeKingdomsWeapons.ts';

import {
  DEFAULT_FEEL_PARAMS,
  applyBladeClashImpulse,
  applyBladeFleshBite,
  applyBladeImpalePin,
  applyBladeStopOnHit,
  closestSegmentPair3D,
  createBladeActuatorState,
  feedMouseSwingInput,
  stepBladeActuator,
} from './physics/bladeDynamics.ts';
import type { BladeActuatorState, FeelParams } from './physics/bladeDynamics.ts';

import { createTKMaterialBank, GRASS_INTERACT_UNIFORM } from './scene/tkMaterials.ts';
import type { TKMaterialBank } from './scene/tkMaterials.ts';
import {
  ExecutionCinematicDirector,
  OUGI_CATALOG,
  resolveOugiStyle,
} from './fx/executionCinematic.ts';
import type { OugiStyleId, OugiStylePref } from './fx/executionCinematic.ts';
import { buildFirstPersonWarhorse, WARHORSE_SPECS } from './models/tkWarhorse.ts';
import type { FirstPersonWarhorseRig, HorseId } from './models/tkWarhorse.ts';

const SAVE_STORAGE_KEY = 'tk_iron_vow_save_v5';
import { buildTKBattlefield } from './scene/tkBattlefield.ts';
import type { TKBattlefield } from './scene/tkBattlefield.ts';
import { buildFirstPersonArmRig, buildHeroGeneral } from './models/tkCharacters.ts';
import type { HeroCharacterRig } from './models/tkCharacters.ts';

import { ArmySystem } from './battle/armySystem.ts';
import { HeroController } from './combat/heroDuelAI.ts';
import type { HeroSkillEvent, HeroSkillId } from './combat/heroDuelAI.ts';
import { SiegePhysicsAndMusouFX } from './fx/destructionAndSkills.ts';
import { ForgeAudioEngine } from './audio/forgeAudio.ts';
import { VoiceDirector } from './audio/voiceDirector.ts';
import type { VoiceContext } from './audio/voiceDirector.ts';
import { PostFX } from './render/postfx.ts';
import { BladeRibbonTrail, CombatEffectsManager } from './fx/combatEffects.ts';
import { BloodSystem } from './fx/bloodSystem.ts';
import { STRAT_COST, ThreeKingdomsHUD } from './ui/hud.ts';
import type { ScreenMode } from './ui/hud.ts';

/**
 * 三国 · 铁血誓  (THREE KINGDOMS: IRON VOW)
 *
 * Pure-physics 240Hz sword-swinging melee combat seamlessly fused with
 * 3D sand-table army command, high-IQ enemy commander & named general AI,
 * selectable Three Kingdoms roles, 53-weapon procedural forge integration,
 * and weathered Han/Three Kingdoms PBR rendering.
 */

class ThreeKingdomsGame {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private postfx: PostFX;
  private audio = new ForgeAudioEngine();
  private voice = new VoiceDirector((ev) => {
    this.hud?.setVoiceSubtitle(ev.speaker, ev.zh, ev.visible);
  });
  private voiceNearTimer = 0;
  private cachedNearbyFoes = 0;
  private hud: ThreeKingdomsHUD;
  private mats: TKMaterialBank;

  private battlefield: TKBattlefield | null = null;
  private army: ArmySystem | null = null;
  private allyHeroes: HeroController[] = [];
  private foeHeroes: HeroController[] = [];
  private fx: CombatEffectsManager;
  private blood: BloodSystem;
  private bladeTrail: BladeRibbonTrail;
  private siegeFx: SiegePhysicsAndMusouFX | null = null;
  private musouCd = 0;
  private gateHitCooldown = 0;
  private gateBreachAnnounced = false;
  private bossReleased = false;

  private fpRoot = new THREE.Group();
  private fpPivot = new THREE.Group();
  private fpWeapon: TKWeaponRig | null = null;
  private fpArmRig: THREE.Group | null = null;
  private fpShield: THREE.Group | null = null;

  private mode: ScreenMode = 'title';
  private battleStarted = false;
  private battleId: BattleId = 'hulao';
  private roleId: RoleId = 'vanguard';
  private weaponId: WeaponId = 'guandao';
  private customSwordsmithId: string | undefined;
  private avatarHeroId = 'guanyu';
  private shieldStyle: ShieldStyleId = 'buckler';
  private thirdPerson = false;
  private playerAvatarRig: HeroCharacterRig | null = null;
  private playerAvatarShield: THREE.Group | null = null;
  private playerWalkPhase = 0;
  private showcaseGroup = new THREE.Group();
  private showcaseWeapon: TKWeaponRig | null = null;
  private showcaseLight: THREE.PointLight | null = null;
  private siegeAct: 1 | 2 | 3 | 4 = 1;
  private gateBreachedCheckpoint = false;
  private lastStandReady = true;
  private bossDaisDropped = false;
  private muted = false;

  private playerPos = new THREE.Vector3(0, 0, 22);
  private playerYaw = 0; // 0 looks toward -Z (the Pass / Enemy!)
  private playerPitch = -0.04;
  private playerVel = new THREE.Vector3();
  private hp = 145;
  private maxHp = 145;
  private stamina = 100;
  private bravery = 52;
  private stratCds: [number, number] = [0, 0];
  private dodgeTimer = 0;
  private dodgeCooldown = 0;
  private dodgeDir = new THREE.Vector3();
  private crossbowCd = 0;
  private blade!: BladeActuatorState;
  private feel: FeelParams = { ...DEFAULT_FEEL_PARAMS, chronosMinScale: 0.34 };
  private isLmbDown = false;
  private isRmbDown = false;
  private duelLockEnabled = true; // Restored IRON VOW default: when enemy hero is close/dueling, 100% mouse drives blade!
  private chronosEnabled = DIFFICULTY_SPECS.iron.chronosDefault; // v6.5: real-time 1.0x on 铁血/修罗 (still toggleable with [T]!)
  private currentTimeScale = 1.0;
  private slowMoTargetScale = 0.12;
  private mouseActivityAccum = 0;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private hasLastMouse = false;
  private lockGraceFrames = 0;

  private isCrouched = false;
  private playerEyeHeight = 1.66;
  private dashMomentumTimer = 0;
  private bucklerCooldown = 0;
  private bucklerParryWindow = 0;
  private bucklerAnim = 0;
  private riposteBonusTimer = 0;
  private parryStreakDecayTimer = 0;
  private playerHitInvuln = 0;
  private chiburiCd = 0;
  private heartbeatTimer = 0;
  private swingTracking = false;
  private swingPeakSpeed = 0;
  private swingDidHit = false;
  private playerCommitTimer = 0;
  private telegraphCueRatio = -1;

  private clashCooldown = 0;
  private isDueling = false;
  private duelTarget: HeroController | null = null;

  // ═══ v5.0: AAA 3D Time-Freeze Execution CG + 1P Warhorse Cavalry + Blade-Clash Struggle ═══
  private execDirector!: ExecutionCinematicDirector;
  private ougiStylePref: OugiStylePref = 'auto';
  private ougiCooldown = 0;
  private execPendingTarget: HeroController | null = null;
  private execPendingIsKill = false;
  private execIsPreview = false;
  private execPrevArmyVis = true;
  private execPrevDestructVis = true;

  private horseId: HorseId = 'chitu';
  private isMounted = false;
  private horseSpeed = 0;
  private horseHp = 118;
  private horseMaxHp = 118;
  private horseCooldown = 0;
  private horseRig: FirstPersonWarhorseRig | null = null;
  private horseYaw = 0;
  private horseTrampleCd = 0;
  private horseHeaveOffset = 0;
  private execPendingDamage = 0;

  private clashStruggleTimer = 0;
  private clashStrugglePower = 0.5;
  private clashStruggleHero: HeroController | null = null;
  private clashStruggleCd = 0;
  private qaFreezeRaf = false;

  private kills = 0;
  private parries = 0;
  private armorBreaks = 0;
  private parryStreak = 0;
  private battleElapsed = 0;
  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private shakeAmp = 0;
  private cameraRoll = 0;
  private swingCamRoll = 0;
  private fovPunch = 0;
  private cineDolly = 0;

  // Original IRON VOW 3D ground cut-line telegraph arc + dynamic clash spark flash light
  private telegraphArc: THREE.Mesh;
  private telegraphArcMat: THREE.MeshBasicMaterial;
  private clashFlashLight: THREE.PointLight;

  private planCamTarget = new THREE.Vector3(0, 0, -6);
  private planCamDist = 112;
  private armyScaleId: ArmyScaleId = 'grand';
  private deployMode: DeployModeId = 'normal';
  private rearGuardFellAnnounced = false;
  private difficultyId: DifficultyId = 'iron';
  private couchedHitCd = 0;
  private wallScrapeCd = 0;
  private cavalryBoomCd = 0;
  private pendingSpearYankPos: THREE.Vector3 | null = null;
  private dismemberCount = 0;
  private grassWake: Array<{ x: number; z: number; r: number; s: number }> = [
    { x: 9999, z: 9999, r: 1.8, s: 0 },
    { x: 9999, z: 9999, r: 1.8, s: 0 },
    { x: 9999, z: 9999, r: 1.8, s: 0 },
  ];
  private grassWakeIdx = 0;
  private grassWakeLastX = 9999;
  private grassWakeLastZ = 9999;
  private grassWakeTimer = 0;
  private planCamYaw = 0.0;
  private planCamPitch = 0.86;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private qaCamOverride: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;

  private keys = new Set<string>();
  private pointerLocked = false;
  private simTime = 0;
  private lastNow = performance.now();
  private tmpBase = new THREE.Vector3();
  private tmpTip = new THREE.Vector3();
  private prevPlayerBase = new THREE.Vector3();
  private prevPlayerTip = new THREE.Vector3();
  private hasPrevPlayerSeg = false;
  private tmpTipDir = new THREE.Vector3();
  private tmpEdgeDir = new THREE.Vector3();
  private tmpFlatDir = new THREE.Vector3();
  private tmpSwordBasis = new THREE.Matrix4();
  private tmpLockProj = new THREE.Vector3();

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.28;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.06, 760);
    this.scene.add(this.camera);

    // fpRoot mirrors camera in camera-space (child of camera at origin) so fpPivot positions directly in IRON VOW basis!
    this.fpRoot.position.set(0, 0, 0);
    this.fpRoot.add(this.fpPivot);
    this.camera.add(this.fpRoot);

    // 3D Cut-Line Telegraph Forecast Arc (shows incoming enemy general swing reach & timing on the ground!)
    this.telegraphArcMat = new THREE.MeshBasicMaterial({
      color: 0xffb058,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.telegraphArc = new THREE.Mesh(
      new THREE.RingGeometry(0.65, 2.05, 48, 1, -0.68, 1.36),
      this.telegraphArcMat
    );
    this.telegraphArc.renderOrder = 5;
    this.telegraphArc.visible = false;
    this.scene.add(this.telegraphArc);

    // Intense transient spark flash light right at blade clash point!
    this.clashFlashLight = new THREE.PointLight(0xffdd94, 0, 14, 1.8);
    this.scene.add(this.clashFlashLight);

    this.postfx = new PostFX(this.renderer, this.scene, this.camera);
    this.mats = createTKMaterialBank(this.renderer, 'dusk_pass');

    this.fx = new CombatEffectsManager(this.scene);
    this.blood = new BloodSystem(this.scene, (x, z, sc) => this.battlefield?.addBloodSplat(x, z, sc));
    this.bladeTrail = new BladeRibbonTrail(this.scene, 14, 0xf2d394);

    this.hud = new ThreeKingdomsHUD({
      onSelectBattle: (id) => {
        if (this.battleId !== id) {
          this.battleId = id;
          this.rebuildBattle(id);
        }
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId);
        this.saveProfile();
      },
      onSelectRole: (id) => {
        this.applyRole(id);
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId);
        this.saveProfile();
      },
      onSelectWeapon: (id, customSw) => {
        this.weaponId = id;
        this.customSwordsmithId = customSw;
        this.equipPlayerWeapon(id, customSw, true);
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId);
        this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, false, this.horseId, this.ougiStylePref);
        this.saveProfile();
      },
      onSelectAvatar: (heroId) => {
        const hp = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[heroId];
        if (!hp) return;
        this.avatarHeroId = heroId;
        this.rebuildPlayerArmAndAvatar();
        this.audio.playWarDrum(1, 0.24);
        this.hud.pushCallout(`【换装】已穿戴：${hp.nameZh} 战甲`, '#ffe59c', 1.25);
        this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, false, this.horseId, this.ougiStylePref);
        this.saveProfile();
      },
      onSelectShield: (style) => {
        this.shieldStyle = style;
        this.rebuildShieldMesh();
        this.rebuildPlayerAvatarShield();
        this.audio.playSteelClash(520, 0.55, false, 0);
        const label = style === 'none' ? '双手无盾' : style === 'han_lacquer' ? '汉军彩漆盾' : style === 'bronze_tower' ? '鎏金青铜大盾' : '玄铁腕盾';
        this.hud.pushCallout(`【换装】副手已切换：${label}`, '#ffe59c', 1.2);
        this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, false, this.horseId, this.ougiStylePref);
        this.saveProfile();
      },
      onSelectHorse: (horseId) => {
        this.horseId = horseId;
        const spec = WARHORSE_SPECS[horseId];
        this.horseMaxHp = spec.maxHp;
        this.horseHp = spec.maxHp;
        this.rebuildHorseRig();
        this.audio.playHorseWhistleAndNeigh();
        this.hud.pushCallout(`【名驹】已更换坐骑：${spec.nameZh}（战中按 [H] 唤马）`, '#ffe59c', 1.35);
        this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, false, this.horseId, this.ougiStylePref);
        this.saveProfile();
      },
      onSelectArmyScale: (scaleId) => {
        if (!(scaleId in ARMY_SCALE_SPECS) || scaleId === this.armyScaleId) return;
        this.armyScaleId = scaleId;
        this.saveProfile();
        this.rebuildBattle(this.battleId);
        const sp = ARMY_SCALE_SPECS[scaleId];
        this.audio.playWarDrum(2, 0.4);
        this.hud.pushCallout(`【兵力规模】已切换：${sp.labelZh}（总阵势 ${sp.approxTotalZh}）`, '#ffe59c', 1.6);
      },
      onSelectDeployMode: (mode) => {
        this.setDeployMode(mode, true);
      },
      onSelectDifficulty: (diffId) => {
        this.setDifficulty(diffId, true);
      },
      onSelectOugiStyle: (pref) => {
        this.ougiStylePref = pref;
        const label = pref === 'auto' ? '自动匹配专属奥义' : OUGI_CATALOG[pref].titleZh;
        this.audio.playWarDrum(1, 0.25);
        this.hud.pushCallout(`【奥义】已设定水墨终结演出：${label}`, '#ffd57e', 1.25);
        this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, false, this.horseId, this.ougiStylePref);
        this.saveProfile();
      },
      onPreviewOugi: (style) => {
        this.audio.unlock();
        this.startExecutionCinematic(style, null, true, true);
      },
      onToggleHorse: () => {
        const was = this.isMounted;
        this.toggleMountHorse();
        if (!was && this.isMounted) this.voice.onManualMount(this.buildVoiceContext());
      },
      onTriggerExecution: () => this.triggerOugiExecution(),
      onRespawnCheckpoint: () => this.respawnAtGateCheckpoint(),
      onEnterCouncil: () => {
        this.audio.unlock();
        this.exitPointerLock();
        this.execDirector.forceCancel();
        this.battleStarted = false;
        this.rebuildBattle(this.battleId);
        this.mode = 'council';
        if (this.army) this.army.sandTableGroup.visible = false;
        this.fpRoot.visible = false;
        if (this.fpShield) this.fpShield.visible = false;
        if (this.horseRig) this.horseRig.root.visible = false;
        if (this.playerAvatarRig) this.playerAvatarRig.root.visible = false;
        this.voice.stopAll();
        this.hud.setScreen('council');
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId);
      },
      onQuickBattle: () => {
        this.audio.unlock();
        this.audio.playWarDrum(2, 0.45);
        this.audio.playBattleHorn(136, 1.3);
        this.battleStarted = false;
        this.rebuildBattle(this.battleId);
        this.enterPlaying(true);
      },
      onBackToTitle: () => {
        this.mode = 'title';
        this.fpRoot.visible = false;
        if (this.fpShield) this.fpShield.visible = false;
        if (this.playerAvatarRig) this.playerAvatarRig.root.visible = false;
        if (this.army) this.army.sandTableGroup.visible = false;
        this.voice.stopAll();
        this.hud.setScreen('title');
      },
      onStartPlanning: () => {
        this.audio.unlock();
        this.audio.playRallyGong();
        this.enterPlanning(false);
      },
      onStartBattle: () => {
        this.audio.unlock();
        if (!this.battleStarted) {
          this.audio.playWarDrum(3, 0.48);
          this.audio.playBattleHorn(132, 1.45);
        } else {
          this.audio.playWarDrum(1, 0.32);
        }
        this.enterPlaying(!this.battleStarted);
      },
      onTogglePlanning: () => {
        if (this.mode === 'playing') this.enterPlanning(true);
        else if (this.mode === 'planning') this.enterPlaying(false);
      },
      onSelectSquad: (idxOrAll) => {
        if (!this.army) return;
        this.army.selectSquad(idxOrAll);
        if (this.mode === 'planning') {
          this.army.refreshSandTableOverlay(this.hasForesight());
          this.hud.renderPlanningControls(this.army, this.hasForesight());
        }
      },
      onIssueOrder: (o) => {
        if (!this.army) return;
        this.army.issueOrderToSelected(o);
        this.audio.playWarDrum(1, 0.28);
        if (this.mode === 'planning') {
          this.army.refreshSandTableOverlay(this.hasForesight());
          this.hud.renderPlanningControls(this.army, this.hasForesight());
        } else {
          this.hud.pushAlert(`传令全阵：${ORDER_DEFS[o].nameZh}！`, `ORDER: ${ORDER_DEFS[o].nameEn}!`, 'info', 2.2);
        }
      },
      onIssueFormation: (f) => {
        if (!this.army) return;
        this.army.issueFormationToSelected(f);
        this.audio.playRallyGong();
        if (this.mode === 'planning') {
          this.army.refreshSandTableOverlay(this.hasForesight());
          this.hud.renderPlanningControls(this.army, this.hasForesight());
        } else {
          this.hud.pushAlert(`变阵：${FORMATION_DEFS[f].nameZh}！`, `FORMATION: ${FORMATION_DEFS[f].nameEn}!`, 'info', 2.2);
        }
      },
      onApplyPreset: (presetId) => {
        if (!this.army) return;
        const pr = TACTIC_PRESETS.find((x) => x.id === presetId);
        if (!pr) return;
        this.army.applyPreset(pr.apply(this.army.getAllySquads().length), !this.battleStarted);
        this.audio.playRallyGong();
        this.army.refreshSandTableOverlay(this.hasForesight());
        this.hud.renderPlanningControls(this.army, this.hasForesight());
      },
      onCastStratagem: (slot) => this.castStratagem(slot),
      onCastMusou: () => this.castPlayerMusou(),
      onChallengeDuel: () => this.toggleOfficerDuel(),
      onToggleMute: () => {
        this.muted = !this.muted;
        this.audio.setMuted(this.muted);
        this.voice.setMuted(this.muted);
        this.hud.setMuteLabel(this.muted);
      },
      onReplay: () => {
        this.battleStarted = false;
        this.rebuildBattle(this.battleId);
        this.enterPlanning(false);
      },
      onNextBattle: () => {
        const order: BattleId[] = BATTLE_ORDER;
        const next = order[(order.indexOf(this.battleId) + 1) % order.length];
        this.battleId = next;
        this.battleStarted = false;
        this.rebuildBattle(next);
        this.enterPlanning(false);
      },
      onArmoryToggled: (open) => {
        if (open) {
          this.exitPointerLock();
          this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson);
          this.refreshArmoryShowcase();
        }
        this.showcaseGroup.visible = open;
      },
    });

    this.execDirector = new ExecutionCinematicDirector(this.scene, this.mats, {
      onTimeStop: () => this.audio.playOugiTimeStop(),
      onWhoosh: () => this.audio.playCloseDodgeWhoosh(),
      onInkSlash: () => this.audio.playOugiInkSlash(),
      onSteelRing: (hz) => this.audio.playSteelClash(hz, 0.82, true, 0),
      onDrum: (hits, vol) => this.audio.playWarDrum(hits, vol),
      onSealStamp: () => this.audio.playOugiSealStamp(),
    });

    this.applyRole('vanguard');
    this.loadSavedProfile();
    this.rebuildBattle(this.battleId);
    this.rebuildHorseRig();
    this.bindInput();
    this.exposeQAHook();

    this.fpRoot.visible = false;
    this.hud.setScreen('title');
    this.loop();
  }

  private saveProfile(): void {
    try {
      const payload = {
        battleId: this.battleId,
        roleId: this.roleId,
        weaponId: this.weaponId,
        customSwordsmithId: this.customSwordsmithId ?? null,
        avatarHeroId: this.avatarHeroId,
        shieldStyle: this.shieldStyle,
        horseId: this.horseId,
        ougiStylePref: this.ougiStylePref,
        armyScaleId: this.armyScaleId,
        deployMode: this.deployMode,
        difficultyId: this.difficultyId,
      };
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* ignore private-mode quota errors */
    }
  }

  private loadSavedProfile(): void {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Record<string, unknown>;
      if (typeof d.battleId === 'string' && d.battleId in BATTLE_DEFS) {
        this.battleId = d.battleId as BattleId;
      }
      if (typeof d.roleId === 'string' && d.roleId in ROLE_DEFS) {
        this.roleId = d.roleId as RoleId;
        const r = ROLE_DEFS[this.roleId];
        this.maxHp = r.maxHp;
        this.hp = r.maxHp;
      }
      if (typeof d.avatarHeroId === 'string' && d.avatarHeroId in HERO_PROFILES) {
        this.avatarHeroId = d.avatarHeroId;
      }
      if (typeof d.shieldStyle === 'string') {
        this.shieldStyle = d.shieldStyle as ShieldStyleId;
      }
      if (typeof d.horseId === 'string' && d.horseId in WARHORSE_SPECS) {
        this.horseId = d.horseId as HorseId;
        this.horseMaxHp = WARHORSE_SPECS[this.horseId].maxHp;
        this.horseHp = this.horseMaxHp;
      }
      if (typeof d.ougiStylePref === 'string') {
        this.ougiStylePref = d.ougiStylePref as OugiStylePref;
      }
      if (typeof d.armyScaleId === 'string' && d.armyScaleId in ARMY_SCALE_SPECS) {
        this.armyScaleId = d.armyScaleId as ArmyScaleId;
      }
      if (d.deployMode === 'normal' || d.deployMode === 'solo') {
        this.deployMode = d.deployMode;
      }
      if (typeof d.difficultyId === 'string' && d.difficultyId in DIFFICULTY_SPECS) {
        this.difficultyId = d.difficultyId as DifficultyId;
        this.chronosEnabled = DIFFICULTY_SPECS[this.difficultyId].chronosDefault;
      }
      if (typeof d.weaponId === 'string' && d.weaponId in WEAPON_SPECS) {
        const sw = typeof d.customSwordsmithId === 'string' ? d.customSwordsmithId : undefined;
        this.weaponId = d.weaponId as WeaponId;
        this.customSwordsmithId = sw;
        this.equipPlayerWeapon(this.weaponId, sw, false);
      }
      this.rebuildPlayerArmAndAvatar();
      this.hud.syncLoadoutState(
        this.weaponId,
        this.customSwordsmithId,
        this.avatarHeroId,
        this.shieldStyle,
        false,
        this.horseId,
        this.ougiStylePref
      );
    } catch {
      /* ignore malformed storage */
    }
  }

  private rebuildHorseRig(): void {
    if (this.horseRig) {
      this.scene.remove(this.horseRig.root);
      this.horseRig = null;
    }
    this.horseRig = buildFirstPersonWarhorse(this.horseId, this.mats);
    this.horseRig.root.visible = this.isMounted && this.mode === 'playing' && !this.execDirector?.active;
    this.scene.add(this.horseRig.root);
  }

  private toggleMountHorse(force?: boolean): void {
    if (this.mode !== 'playing' || this.execDirector?.active) return;
    const wantMount = force !== undefined ? force : !this.isMounted;
    if (wantMount === this.isMounted) return;
    if (wantMount) {
      if (this.horseCooldown > 0) {
        this.hud.pushCallout(`战马整备中 (${Math.ceil(this.horseCooldown)}s)`, '#ffbe82', 0.9);
        return;
      }
      const spec = WARHORSE_SPECS[this.horseId];
      this.horseMaxHp = spec.maxHp;
      if (this.horseHp < spec.maxHp * 0.35) this.horseHp = spec.maxHp;
      this.isMounted = true;
      this.isCrouched = false;
      this.horseYaw = this.playerYaw;
      this.horseSpeed = Math.max(this.horseSpeed, 4.5);
      if (!this.horseRig) this.rebuildHorseRig();
      if (this.horseRig) this.horseRig.root.visible = true;
      this.audio.playHorseWhistleAndNeigh();
      this.siegeFx?.spawnSlamRing(new THREE.Vector3(this.playerPos.x, this.playerPos.y + 0.14, this.playerPos.z), 3.1, 0xe2c288, 0.42);
      this.fovPunch = Math.max(this.fovPunch, 6);
      this.hud.pushCallout(`【铁骑破阵】上马：${spec.nameZh}！（WASD 独立控马 · 锁定仅转视角 · SHIFT 冲锋）`, '#ffe599', 1.6);
    } else {
      this.isMounted = false;
      this.horseSpeed = 0;
      this.horseHeaveOffset = 0;
      if (this.horseRig) this.horseRig.root.visible = false;
      this.audio.playHoofBeat(0.5);
      this.hud.pushCallout('【翻身下马】步战迎敌！', '#d8e8ff', 0.95);
    }
  }

  /** Strict low-HP execution threshold: only genuine 残血 qualifies for free instant-kill execution! */
  private getExecuteThreshold(h: HeroController): number {
    return h.isBoss ? 0.28 : 0.32;
  }

  private findExecutionTarget(): { hero: HeroController | null; isFreeExecute: boolean } {
    let bestExec: HeroController | null = null;
    let bestExecD = 9.5;
    let bestAny: HeroController | null = null;
    let bestAnyD = 18.5;
    for (const h of this.foeHeroes) {
      if (!h.alive || h.daisHoldY !== null) continue;
      if (this.battlefield && !this.battlefield.gateOpen && h.pos.z < this.battlefield.gateZ - 1.0 && this.playerPos.z > this.battlefield.gateZ) {
        continue;
      }
      const d = h.pos.distanceTo(this.playerPos);
      // STRICT 残血 check — ordinary light hits/staggers at high HP NEVER unlock free execution!
      const isTrueLowHp = h.hp / Math.max(1, h.maxHp) <= this.getExecuteThreshold(h);
      if (isTrueLowHp && d < bestExecD) {
        bestExecD = d;
        bestExec = h;
      }
      if (d < bestAnyD) {
        bestAnyD = d;
        bestAny = h;
      }
    }
    if (bestExec) return { hero: bestExec, isFreeExecute: true };
    return { hero: bestAny, isFreeExecute: false };
  }

  private triggerOugiExecution(): void {
    if (this.mode !== 'playing' || this.execDirector.active) return;
    const { hero, isFreeExecute } = this.findExecutionTarget();
    if (!hero) {
      this.hud.pushCallout('附近无可处决敌将（靠近敌将再按 [R]）', '#ffcf94', 1.0);
      return;
    }
    const hpPct = Math.ceil((hero.hp / Math.max(1, hero.maxHp)) * 100);
    const thrPct = Math.round(this.getExecuteThreshold(hero) * 100);
    if (!isFreeExecute && (this.bravery < 85 || this.ougiCooldown > 0)) {
      this.hud.pushCallout(
        this.ougiCooldown > 0
          ? `${hero.profile.nameZh} 尚余 ${hpPct}% 气血 · 奥义冷却 ${Math.ceil(this.ougiCooldown)}s（削至 ≤${thrPct}% 可免费必杀！）`
          : `${hero.profile.nameZh} 尚余 ${hpPct}% 气血 — 削至 ≤${thrPct}% 免费必杀，或满 85 斗气重创！`,
        '#ffca80',
        1.5
      );
      return;
    }

    // Heavy non-lethal Ougi scales with difficulty; true low-HP execute is ALWAYS guaranteed lethal!
    const diff = DIFFICULTY_SPECS[this.difficultyId];
    const heavyDmg = Math.min(
      diff.ougiNonLethalCap,
      Math.round(Math.max(150, hero.maxHp * diff.ougiNonLethalRatio))
    );
    const willKill = isFreeExecute || hero.hp <= heavyDmg;
    this.execPendingDamage = willKill ? Math.ceil(hero.hp) + 999 : heavyDmg;

    if (!isFreeExecute) {
      this.bravery = Math.max(0, this.bravery - 85);
      this.ougiCooldown = 16.0;
    } else {
      this.ougiCooldown = 0;
    }
    const style = resolveOugiStyle(this.ougiStylePref, this.weaponId, this.avatarHeroId, this.customSwordsmithId);
    this.startExecutionCinematic(style, hero, willKill, false);
  }

  private startExecutionCinematic(
    style: OugiStyleId,
    targetHero: HeroController | null,
    isKill: boolean,
    isPreview: boolean
  ): void {
    this.exitPointerLock();
    this.execPendingTarget = targetHero;
    this.execPendingIsKill = isKill;
    this.execIsPreview = isPreview;
    this.clashStruggleTimer = 0;
    this.clashStruggleHero = null;
    this.playerHitInvuln = 12.0;

    // 100% TIME-FREEZE ISOLATION: hide all real troops/props/FP arms so ZERO soldiers can photobomb or clip!
    if (this.army) {
      this.execPrevArmyVis = this.army.group.visible;
      this.army.group.visible = false;
    }
    if (this.siegeFx) {
      this.execPrevDestructVis = this.siegeFx.group.visible;
      this.siegeFx.group.visible = false;
      this.siegeFx.hideAllTelegraphs();
    }
    this.fpRoot.visible = false;
    if (this.fpShield) this.fpShield.visible = false;
    if (this.horseRig) this.horseRig.root.visible = false;
    if (this.playerAvatarRig) this.playerAvatarRig.root.visible = false;
    this.telegraphArc.visible = false;
    for (const h of [...this.allyHeroes, ...this.foeHeroes]) h.setWorldVisible(false);

    const hudEl = document.getElementById('screen-hud');
    if (hudEl) hudEl.style.opacity = '0';

    // Select dramatic hero profile matching the Ougi storyboard so Guan Yu always has his iconic red iron face & long beard!
    const execHeroId =
      style === 'dragon'
        ? 'guanyu'
        : style === 'spear'
          ? 'zhaoyun'
          : style === 'crimson'
            ? 'lubu'
            : this.avatarHeroId;
    const execWeaponId: WeaponId =
      style === 'dragon'
        ? 'guandao'
        : style === 'spear'
          ? 'silver_spear'
          : style === 'crimson'
            ? 'fangtian'
            : this.weaponId;
    const execSw = style === 'overlord' ? this.customSwordsmithId : undefined;
    const victimProfile =
      targetHero && !(isPreview && targetHero.profile.id === execHeroId)
        ? targetHero.profile
        : execHeroId === 'lubu'
          ? HERO_PROFILES.xiahoudun
          : HERO_PROFILES.huaxiong;

    // Anchor on wide-open flat stone avenue in front of the fortress (away from walls & camp tents — CoD / Doom paired anti-clipping rule!)
    const gx = 0;
    const gz = this.battlefield ? this.battlefield.gateZ + 22 : -18;
    const gy = this.battlefield ? this.battlefield.heightAt(gx, gz) : 0;

    this.execDirector.start(this.camera, {
      style,
      attackerHeroId: execHeroId,
      attackerWeaponId: execWeaponId,
      attackerCustomSw: execSw,
      victimProfile,
      stagePos: new THREE.Vector3(gx, gy, gz),
      stageYaw: this.playerYaw,
      isKill,
      onComplete: () => this.finishExecutionCinematic(),
    });
    this.voice.onPlayerExecute(this.buildVoiceContext());
  }

  private finishExecutionCinematic(): void {
    // Restore world visibility cleanly — NEVER resurrect already-cleared dead hero models!
    if (this.army) this.army.group.visible = this.execPrevArmyVis;
    if (this.siegeFx) this.siegeFx.group.visible = this.execPrevDestructVis;
    for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
      h.setWorldVisible(!h.corpseCleared);
    }
    const hudEl = document.getElementById('screen-hud');
    if (hudEl) hudEl.style.opacity = '1';

    if (this.mode === 'playing') {
      this.fpRoot.visible = true;
      if (this.fpShield) this.fpShield.visible = this.shieldStyle !== 'none';
      if (this.horseRig) this.horseRig.root.visible = this.isMounted;
    }
    this.camera.fov = 64;
    this.camera.updateProjectionMatrix();
    this.playerHitInvuln = 1.25;

    if (!this.execIsPreview && this.execPendingTarget && this.execPendingTarget.alive) {
      const target = this.execPendingTarget;
      const diff = DIFFICULTY_SPECS[this.difficultyId];
      const dmg = this.execPendingDamage > 0
        ? this.execPendingDamage
        : this.execPendingIsKill
          ? Math.ceil(target.hp) + 999
          : Math.min(diff.ougiNonLethalCap, Math.round(Math.max(150, target.maxHp * diff.ougiNonLethalRatio)));
      const res = target.executeFromOugi(dmg, this.execPendingIsKill);
      if (!res.killed && target.isMounted) target.damageMount(diff.ougiMountDmg);
      const burstOrigin = target.pos.clone().add(new THREE.Vector3(0, 1.0, 0));
      this.siegeFx?.spawnMusouDome(burstOrigin, res.killed ? 9.5 : 7.8, res.killed ? 0xd91822 : 0xff6b2a);
      this.siegeFx?.spawnSlamRing(target.pos.clone().add(new THREE.Vector3(0, 0.25, 0)), 11.5, 0xffd26a, 0.72);
      if (res.killed) {
        // Dramatic dark-ink & cinder burst where the executed general vanishes (zero lingering headless body!)
        this.siegeFx?.spawnCrater(target.pos.x, target.pos.z, 3.2, 0xb80e18);
        this.siegeFx?.spawnDebrisBurst(target.pos.x, target.pos.y + 0.9, target.pos.z, 0, 0, 14, 'brazier', 7.8);
      }
      this.army?.launchSoldiersInRadius('ally', target.pos, 9.0, 110, 14.0, 8.5, true);
      const healAmt = res.killed ? diff.ougiHealKill : diff.ougiHealHeavy;
      this.hp = Math.min(this.maxHp, this.hp + healAmt);
      this.stamina = 100;
      if (res.killed) {
        this.bravery = Math.min(100, this.bravery + 20);
      }
      this.shakeAmp = 0.48;
      this.hud.pushCallout(
        res.killed
          ? `【水墨绝杀】${target.profile.nameZh} 伏诛！(+${healAmt}气血 · 敌军士气大崩！)`
          : `【奥义重创】${target.profile.nameZh} -${res.appliedDamage} 气血！(剩余 ${Math.ceil(target.hp)})`,
        res.killed ? '#ffe69a' : '#ffcf88',
        2.3
      );
      if (this.army && !res.killed) {
        this.army.foeMorale = Math.max(0, this.army.foeMorale - 8);
      }
    }
    this.execPendingTarget = null;
    this.execPendingDamage = 0;
    this.execPendingIsKill = false;
    this.execIsPreview = false;
  }

  private hasForesight(): boolean {
    return this.roleId === 'strategist';
  }

  private roleHasShield(): boolean {
    return this.roleId === 'sentinel' || Boolean(WEAPON_SPECS[this.weaponId].withShield);
  }

  private isHoldingCrossbow(): boolean {
    return this.weaponId === 'crossbow' && !this.customSwordsmithId;
  }

  private applyRole(id: RoleId): void {
    this.roleId = id;
    const role = ROLE_DEFS[id];
    this.maxHp = role.maxHp;
    this.hp = role.maxHp;
    this.weaponId = role.primaryWeapon;
    this.customSwordsmithId = undefined;
    this.avatarHeroId = role.avatarHero;
    this.shieldStyle = role.id === 'sentinel' ? 'han_lacquer' : 'buckler';
    this.equipPlayerWeapon(this.weaponId, undefined, false);
    this.rebuildPlayerArmAndAvatar();
    this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson);
  }

  private rebuildPlayerArmAndAvatar(): void {
    const profile = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[this.avatarHeroId] ?? HERO_PROFILES.guanyu;
    if (this.fpArmRig) {
      this.fpArmRig.parent?.remove(this.fpArmRig);
    }
    this.fpArmRig = buildFirstPersonArmRig(this.mats, profile.robeColor);
    this.fpPivot.add(this.fpArmRig);

    if (this.playerAvatarRig) {
      this.scene.remove(this.playerAvatarRig.root);
      this.playerAvatarRig.weapon.dispose();
      this.playerAvatarRig = null;
      this.playerAvatarShield = null;
    }
    const rig = buildHeroGeneral(profile, this.mats);
    // Swap player's 3rd-person rig weapon to match the currently equipped 62-weapon model!
    const oldW = rig.weapon;
    const parent = oldW.root.parent;
    if (parent) parent.remove(oldW.root);
    oldW.dispose();
    const newW = createTKWeaponRig(this.weaponId, this.mats, {
      swordsmithOverrideId: this.customSwordsmithId,
      shieldColor: profile.robeColor,
      forHero: true,
    });
    newW.root.position.set(0, -0.31, 0.025);
    newW.root.rotation.set(Math.PI * 0.42, 0, 0);
    if (parent) parent.add(newW.root);
    (rig as { weapon: TKWeaponRig }).weapon = newW;
    rig.root.visible = this.mode === 'playing' && this.thirdPerson;
    this.scene.add(rig.root);
    this.playerAvatarRig = rig;
    this.rebuildPlayerAvatarShield();
  }

  private rebuildPlayerAvatarShield(): void {
    if (!this.playerAvatarRig) return;
    if (this.playerAvatarShield) {
      this.playerAvatarShield.parent?.remove(this.playerAvatarShield);
      this.playerAvatarShield = null;
    }
    if (this.isHoldingCrossbow()) return;
    const sh = buildShieldByStyle(this.shieldStyle, this.mats, BATTLE_DEFS[this.battleId].allyColor);
    if (sh) {
      sh.position.set(0.08, -0.18, 0.05);
      sh.rotation.set(0.1, Math.PI * 0.45, 0);
      this.playerAvatarRig.lElbow.add(sh);
      this.playerAvatarShield = sh;
    }
  }

  private rebuildShieldMesh(): void {
    if (this.fpShield) {
      this.fpShield.parent?.remove(this.fpShield);
      this.fpShield = null;
    }
    if (this.isHoldingCrossbow()) return;
    const sh = buildShieldByStyle(this.shieldStyle, this.mats, BATTLE_DEFS[this.battleId].allyColor);
    if (!sh) return;
    this.fpShield = sh;
    this.fpShield.position.set(-0.42, -0.34, -0.42);
    this.fpShield.rotation.set(0.28, 0.56, 0.05);
    this.fpShield.visible = this.mode === 'playing' && !this.thirdPerson && !this.qaCamOverride && !this.isHoldingCrossbow();
    this.camera.add(this.fpShield);
  }

  private refreshArmoryShowcase(): void {
    if (!this.showcaseGroup.parent) {
      this.showcaseGroup.position.set(-0.58, -0.02, -1.65);
      this.showcaseLight = new THREE.PointLight(0xffe1a8, 4.2, 6.0, 1.4);
      this.showcaseLight.position.set(0.6, 0.9, 1.2);
      this.showcaseGroup.add(this.showcaseLight);
      this.showcaseGroup.visible = false;
      this.camera.add(this.showcaseGroup);
    }
    if (this.showcaseWeapon) {
      this.showcaseGroup.remove(this.showcaseWeapon.root);
      this.showcaseWeapon.dispose();
      this.showcaseWeapon = null;
    }
    const swRig = createTKWeaponRig(this.weaponId, this.mats, {
      swordsmithOverrideId: this.customSwordsmithId,
      shieldColor: BATTLE_DEFS[this.battleId].allyColor,
      forHero: true,
    });
    swRig.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(swRig.root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(0.55, size.x, size.y, size.z);
    const fitScale = THREE.MathUtils.clamp(0.88 / maxDim, 0.24, 0.92);
    const holder = new THREE.Group();
    swRig.root.position.set(-center.x, -center.y, -center.z);
    holder.scale.setScalar(fitScale);
    holder.rotation.set(0.14, 0, -0.44);
    holder.add(swRig.root);
    this.showcaseGroup.position.set(-0.32, -0.02, -1.92);
    this.showcaseGroup.add(holder);
    this.showcaseWeapon = {
      ...swRig,
      root: holder,
      dispose: () => swRig.dispose(),
    };
  }

  private toggleThirdPerson(): void {
    this.thirdPerson = !this.thirdPerson;
    if (this.playerAvatarRig) {
      this.playerAvatarRig.root.visible = this.mode === 'playing' && this.thirdPerson;
    }
    if (this.mode === 'playing') {
      this.fpRoot.visible = !this.thirdPerson && !this.qaCamOverride;
      if (this.fpShield) this.fpShield.visible = !this.thirdPerson && !this.qaCamOverride && !this.isHoldingCrossbow();
    }
    this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson);
    this.hud.pushCallout(
      this.thirdPerson ? '【视角】已切换 · 过肩第三人称无双视角 [P]' : '【视角】已切换 · 第一人称沉浸剑斗 [P]',
      '#ffe59c',
      1.2
    );
  }

  private cycleWeapon(step: 1 | -1): void {
    const tkIds = Object.keys(WEAPON_SPECS) as WeaponId[];
    const swList = getArmorySwordsmithCatalog();
    const total = tkIds.length + swList.length;
    let idx = this.customSwordsmithId
      ? tkIds.length + Math.max(0, swList.findIndex((x) => x.id === this.customSwordsmithId))
      : Math.max(0, tkIds.indexOf(this.weaponId));
    idx = (idx + step + total) % total;
    if (idx < tkIds.length) {
      this.weaponId = tkIds[idx];
      this.customSwordsmithId = undefined;
    } else {
      this.customSwordsmithId = swList[idx - tkIds.length].id;
    }
    this.equipPlayerWeapon(this.weaponId, this.customSwordsmithId, true);
    this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson);
  }

  private equipPlayerWeapon(id: WeaponId, customSwordsmithId?: string, announce = false): void {
    if (this.fpWeapon) {
      this.fpWeapon.root.parent?.remove(this.fpWeapon.root);
      this.fpWeapon.dispose();
    }
    this.fpWeapon = createTKWeaponRig(id, this.mats, {
      swordsmithOverrideId: customSwordsmithId,
      shieldColor: BATTLE_DEFS[this.battleId].allyColor,
      forHero: true,
    });
    const isPole = this.fpWeapon.spec.category === 'polearm';
    // Only pull polearms slightly back — short swords, katanas, daggers & axes stay clearly centered in frame!
    this.fpWeapon.root.scale.setScalar(isPole ? 0.90 : 1.04);
    this.fpWeapon.root.position.set(0, isPole ? -0.30 : 0.04, 0);
    this.fpPivot.add(this.fpWeapon.root);
    const keepHalf = this.blade?.halfSwording ?? false;
    this.blade = createBladeActuatorState(this.fpWeapon.spec);
    this.blade.halfSwording = keepHalf;
    this.hasPrevPlayerSeg = false;
    this.bladeTrail.clear();
    this.rebuildShieldMesh();

    // Update live 3rd-person player avatar held weapon!
    if (this.playerAvatarRig) {
      const oldW = this.playerAvatarRig.weapon;
      const parent = oldW.root.parent;
      if (parent) parent.remove(oldW.root);
      oldW.dispose();
      const nextW = createTKWeaponRig(id, this.mats, {
        swordsmithOverrideId: customSwordsmithId,
        shieldColor: ((HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[this.avatarHeroId] ?? HERO_PROFILES.guanyu).robeColor,
        forHero: true,
      });
      nextW.root.position.set(0, -0.31, 0.025);
      nextW.root.rotation.set(Math.PI * 0.42, 0, 0);
      if (parent) parent.add(nextW.root);
      (this.playerAvatarRig as { weapon: TKWeaponRig }).weapon = nextW;
      this.rebuildPlayerAvatarShield();
    }

    // In War Council or Title screen, swap the 3D showcased hero's held weapon immediately!
    if (this.mode !== 'playing' && this.allyHeroes[0]) {
      this.allyHeroes[0].swapHeldWeapon(id, customSwordsmithId, this.mats);
    }
    if (this.hud.armoryOpen) {
      this.refreshArmoryShowcase();
    }
    if (announce) {
      this.audio.playSteelClash(this.fpWeapon.spec.ringFreqHz || 660, 0.55, false, 0);
      this.hud.pushCallout(`【换装】已装备：${this.getEquippedWeaponLabel()}`, '#ffe69c', 1.3);
    }
  }

  private getEquippedWeaponLabel(): string {
    if (this.customSwordsmithId) {
      const f = getArmorySwordsmithCatalog().find((x) => x.id === this.customSwordsmithId);
      return f ? (this.hud.lang === 'zh' ? f.name : f.nameEn || f.name) : this.customSwordsmithId;
    }
    const spec = WEAPON_SPECS[this.weaponId];
    return this.hud.lang === 'zh' ? spec.nameZh : spec.nameEn;
  }

  private rebuildBattle(id: BattleId): void {
    if (this.battlefield) {
      this.scene.remove(this.battlefield.group);
      this.battlefield.dispose();
    }
    if (this.army) this.army.dispose();
    this.allyHeroes.forEach((h) => h.dispose());
    this.foeHeroes.forEach((h) => h.dispose());
    this.allyHeroes = [];
    this.foeHeroes = [];
    this.blood.clearFloor();
    this.bladeTrail.clear();
    this.fx.clearSeveredShards();

    const def = BATTLE_DEFS[id];
    this.mats.setMood(this.renderer, def.mood);
    this.scene.environment = this.mats.envMap;
    this.scene.environmentIntensity = 1.28;

    const scaleSpec = ARMY_SCALE_SPECS[this.armyScaleId];
    const isSolo = this.deployMode === 'solo';
    this.rearGuardFellAnnounced = false;
    this.voice.resetForBattle(id);
    this.battlefield = buildTKBattlefield(this.scene, def, this.mats, scaleSpec.horizonCount, isSolo);

    // Apply campaign-specific Three Kingdoms filmic post-processing grade!
    if (def.mood === 'dusk_pass') {
      this.postfx.setMood({
        bloomStrength: 0.42,
        vignette: 0.30,
        grain: 0.016,
        contrast: 1.07,
        saturation: 1.06,
        shadowTint: 0xc8d2ea,
        highlightTint: 0xffefd2,
      });
    } else if (def.mood === 'misty_dawn') {
      this.postfx.setMood({
        bloomStrength: 0.32,
        vignette: 0.26,
        grain: 0.014,
        contrast: 1.04,
        saturation: 0.96,
        shadowTint: 0xcadceb,
        highlightTint: 0xfff8ec,
      });
    } else if (def.mood === 'snow_pass') {
      this.postfx.setMood({
        bloomStrength: 0.18,
        vignette: 0.26,
        grain: 0.014,
        contrast: 1.07,
        saturation: 0.96,
        shadowTint: 0xb6cee8,
        highlightTint: 0xeef5fc,
      });
    } else if (def.mood === 'river_dawn') {
      this.postfx.setMood({
        bloomStrength: 0.22,
        vignette: 0.26,
        grain: 0.014,
        contrast: 1.06,
        saturation: 1.06,
        shadowTint: 0xbcd8d2,
        highlightTint: 0xf8ebd0,
      });
    } else if (def.mood === 'storm_siege') {
      this.postfx.setMood({
        bloomStrength: 0.24,
        vignette: 0.34,
        grain: 0.018,
        contrast: 1.08,
        saturation: 0.92,
        shadowTint: 0x9fb8cc,
        highlightTint: 0xcfe0ee,
      });
    } else {
      this.postfx.setMood({
        bloomStrength: 0.56,
        vignette: 0.38,
        grain: 0.020,
        contrast: 1.11,
        saturation: 1.06,
        shadowTint: 0xbac6e4,
        highlightTint: 0xffdeb4,
      });
    }

    const hAt = this.battlefield.heightAt;
    if (this.siegeFx) {
      this.siegeFx.dispose();
      this.siegeFx = null;
    }
    this.siegeFx = new SiegePhysicsAndMusouFX(this.scene, this.mats, hAt);
    this.siegeFx.populateForBattle(id, this.battlefield.gateZ);
    this.siegeFx.onFirePatchTick = (fx, fz, radius, dtTick) => {
      const burned = this.army?.burnSoldiersInRadius(fx, fz, radius, 26, dtTick) ?? 0;
      if (burned > 0) {
        this.kills += burned;
        this.bravery = Math.min(100, this.bravery + burned * 2.5);
      }
      for (const fh of this.foeHeroes) {
        if (!fh.alive || fh.daisHoldY !== null) continue;
        if (Math.hypot(fh.pos.x - fx, fh.pos.z - fz) <= radius) {
          fh.hp = Math.max(1, fh.hp - 14 * dtTick);
        }
      }
    };
    this.siegeFx.onOilJarExplode = (pos) => {
      this.audio.playWarDrum(3, 0.62);
      this.audio.playArmorShatter();
      this.shakeAmp = Math.max(this.shakeAmp, 0.44);
      this.army?.launchSoldiersInRadius('ally', pos, 6.8, 125, 14.5, 9.5, true);
      for (const fh of this.foeHeroes) {
        if (!fh.alive || fh.daisHoldY !== null) continue;
        if (fh.pos.distanceTo(pos) <= 6.2) {
          fh.applyMusouInterrupt(62, 74);
        }
      }
      if (this.battlefield && !this.battlefield.gateOpen && Math.abs(pos.x) < 7.5 && Math.abs(pos.z - this.battlefield.gateZ) < 8.0) {
        const jarGateDmg = this.army?.outnumberedMode ? 325 : 155;
        const gRes = this.battlefield.damageGate(jarGateDmg);
        this.siegeFx?.spawnDebrisBurst(0, 2.0, this.battlefield.gateZ + 0.3, 0, -1, 16, 'gate', 9.8);
        if (gRes.breached) {
          this.onFortressGateBreached();
        } else {
          const pct = Math.max(1, Math.round((this.battlefield.gateHp / this.battlefield.gateMaxHp) * 100));
          this.hud.pushCallout(`【火油轰爆！】城门重创 · 剩余耐久 ${pct}%`, '#ff9b42', 1.6);
        }
      } else {
        this.hud.pushCallout('【火油爆燃！】烈焰震飞敌阵！', '#ff9b42', 1.25);
      }
    };
    this.gateBreachAnnounced = false;
    this.bossReleased = false;
    this.bossDaisDropped = false;
    this.siegeAct = 1;
    this.gateBreachedCheckpoint = false;
    this.lastStandReady = true;
    this.musouCd = 0;
    this.gateHitCooldown = 0;

    this.army = new ArmySystem(this.scene, def, this.mats, hAt, this.armyScaleId, isSolo);
    this.army.gateZ = this.battlefield.gateZ;
    this.army.gateOpen = this.battlefield.gateOpen;
    this.army.clampPos = (p, m) => this.battlefield?.clampEntityPos(p, m);
    this.army.onGateSiegeHit = (dmg, pos) => {
      if (!this.battlefield || this.battlefield.gateOpen) return;
      const res = this.battlefield.damageGate(dmg);
      if (Math.random() < 0.35) {
        this.siegeFx?.spawnDebrisBurst(pos.x, pos.y, pos.z, 0, 1, 3, 'gate', 4.8);
        this.fx.spawnSteelSparks(pos, new THREE.Vector3(0, 0.5, 1), 4, 0.65);
      }
      if (res.breached) this.onFortressGateBreached();
    };
    this.army.onBlood = (p, d, pow) => {
      this.blood.spawnSpray(p, d, Math.round(10 * pow), 4.4);
      this.fx.spawnBloodSpray(p, d, Math.round(8 * pow));
    };
    this.army.onSpark = (p, cnt) => {
      this.fx.spawnSteelSparks(p, new THREE.Vector3(0, 1, 0), cnt, 0.85);
    };
    this.army.onSoldierKilled = (side, byPlayer, p) => {
      this.battlefield?.addBloodSplat(p.x, p.z, 0.65 + Math.random() * 0.45);
      if (byPlayer && side === 'foe') {
        this.kills++;
        this.bravery = Math.min(100, this.bravery + 5);
        this.audio.playBodyImpact(false, true);
        if (this.roleId === 'vanguard') {
          this.army?.applyMoraleWave('foe', -1.8, p, 10);
        }
        // Grounded adrenaline micro-sustain when drastically outnumbered (no glowing magic — pure battle momentum)
        if (this.army?.outnumberedMode) {
          const isShura = this.difficultyId === 'shura';
          this.stamina = Math.min(100, this.stamina + 6);
          this.hp = Math.min(this.maxHp, this.hp + (isShura ? 0.8 : 1.4));
          if (this.isMounted && this.horseHp > 0) {
            this.horseHp = Math.min(this.horseMaxHp, this.horseHp + 2.2);
          }
        }
        this.voice.onPlayerKillMilestone(this.kills, this.buildVoiceContext());
      }
    };
    this.army.onPlayerStruck = (dmg, from, isArrow) => {
      // Realistic horseback dispersion: weaving at full gallop throws off enemy crossbow volleys
      if (isArrow && this.army?.outnumberedMode && this.isMounted && Math.abs(this.horseSpeed) > 7.5 && Math.random() < 0.36) {
        return;
      }
      this.damagePlayer(dmg, from, isArrow, false);
    };
    this.army.onAlert = (zh, en, tone) => this.hud.pushAlert(zh, en, tone ?? 'info');
    this.army.onVolleySound = () => this.audio.playCrossbowShot(true);
    // Also allow player crossbow bolts to detonate red Fire-Oil Jars right in front of the gate!
    this.army.onHeroArrowHit = (arrowSide, pos, dmg, isPlayerBolt) => {
      if (isPlayerBolt && this.siegeFx) {
        const hitProp = this.siegeFx.damagePropsInRadius(pos.x, pos.z, 0.95, 36, 7.5);
        if (hitProp.brokenCount > 0) return true;
      }
      const targets = arrowSide === 'ally' ? this.foeHeroes : this.allyHeroes;
      for (const h of targets) {
        if (!h.alive) continue;
        if (Math.hypot(h.pos.x - pos.x, h.pos.z - pos.z) < 0.72 && pos.y > h.pos.y + 0.1 && pos.y < h.pos.y + 2.08) {
          const res = h.receiveHit(dmg * (isPlayerBolt ? 1.15 : 0.42), pos, 0.48, null, true);
          if (res.appliedDamage > 0) {
            this.blood.spawnSpray(pos, new THREE.Vector3(0, 0.4, 0), 8, 3.6);
            if (isPlayerBolt) {
              this.bravery = Math.min(100, this.bravery + 4);
              this.audio.playBodyImpact(true, false);
            }
          }
          return true;
        }
      }
      return false;
    };

    // ═══ 4-Act Progressive Grand Siege Staging (supports Solo 1v1000 & Historical Rear-Guard!) ═══
    const gZ = this.battlefield.gateZ;
    const dais = this.battlefield.daisPos;
    const allyLead =
      isSolo || def.omitAllyLeadNpc
        ? null
        : new HeroController(this.scene, HERO_PROFILES[def.allyHero], 'ally', true, -6.5, 56, this.mats, hAt);
    const allyDep = isSolo
      ? null
      : new HeroController(
          this.scene,
          HERO_PROFILES[def.allyDeputy],
          'ally',
          false,
          def.omitAllyLeadNpc ? 0.0 : 7.5,
          def.omitAllyLeadNpc ? 78 : 56,
          this.mats,
          hAt
        );
    const allyThird =
      !isSolo && def.allyThird
        ? new HeroController(this.scene, HERO_PROFILES[def.allyThird], 'ally', false, -18.5, 58, this.mats, hAt)
        : null;
    // True Supreme Boss perched majestically atop the elevated stone Command Dais (mounts warhorse upon Act 4 descent!)
    const foeBoss = new HeroController(this.scene, HERO_PROFILES[def.foeBoss], 'foe', true, dais.x, dais.z, this.mats, hAt);
    // Deputy General mounted inside the breached fortress gate (emerges in Act 3!)
    const foeDep = new HeroController(this.scene, HERO_PROFILES[def.foeDeputy], 'foe', false, 0.0, gZ - 12.0, this.mats, hAt);
    // Outer Gate Vanguard Named General (e.g., 华雄 / 许褚) leading outer battle in Acts 1–2!
    const vanProfile = def.foeVanguard ? HERO_PROFILES[def.foeVanguard] : HERO_PROFILES[def.foeDeputy];
    const foeCaptain = new HeroController(this.scene, vanProfile, 'foe', false, 0.0, gZ + 22.0, this.mats, hAt);

    // Equip sculpted 3D Han-barded warhorses onto cavalry generals!
    if (allyLead?.profile.mountHorse) allyLead.setMounted(allyLead.profile.mountHorse);
    if (allyDep?.profile.mountHorse) allyDep.setMounted(allyDep.profile.mountHorse);
    if (allyThird?.profile.mountHorse) allyThird.setMounted(allyThird.profile.mountHorse);
    if (foeBoss.profile.mountHorse) foeBoss.setMounted(foeBoss.profile.mountHorse);
    if (foeDep.profile.mountHorse) foeDep.setMounted(foeDep.profile.mountHorse);
    if (foeCaptain.profile.mountHorse) foeCaptain.setMounted(foeCaptain.profile.mountHorse);

    if (allyLead) allyLead.deployDelay = 2.6;
    if (allyDep) {
      allyDep.deployDelay = def.omitAllyLeadNpc ? 0.5 : 2.0;
      if (def.omitAllyLeadNpc) allyDep.holdAtPost = true; // 张飞据水断桥：守在南岸断后，绝不抢前线人头！
    }
    if (allyThird) allyThird.deployDelay = 2.4;
    foeCaptain.deployDelay = 3.2;
    foeDep.holdAtPost = true;
    foeBoss.holdAtPost = true;
    foeBoss.daisHoldY = dais.y;
    foeBoss.pos.set(dais.x, dais.y, dais.z);
    foeBoss.rig.root.position.copy(foeBoss.pos);
    if (foeBoss.mountRig) foeBoss.mountRig.root.visible = false;

    const wireHero = (h: HeroController) => {
      h.clampPos = (p, m) => this.battlefield?.clampEntityPos(p, m);
      h.onCleaveSoldiers = (side, pos, rad, dmg) => this.army?.applyHeroCleave(side, pos, rad, dmg) ?? 0;
      h.onSkillTelegraph = (tg) => {
        this.siegeFx?.showTelegraphCircle(tg.key, tg.x, tg.z, tg.radius, tg.progress, tg.colorHex);
      };
      h.onSkillAnnounce = (hero, skillZh, colorHex, isAwaken) => {
        if (this.mode !== 'playing') return;
        const d = hero.pos.distanceTo(this.playerPos);
        if (d < 46 || isAwaken || this.isDueling) {
          this.hud.showSkillBanner(hero.profile.nameZh, skillZh, colorHex, isAwaken);
          if (hero.side === 'foe') {
            this.voice.onBossSkill(hero.profile.id, isAwaken, hero.hp / Math.max(1, hero.maxHp), this.buildVoiceContext());
          }
          if (isAwaken) {
            this.audio.playWarDrum(3, 0.55);
            this.audio.playBattleHorn(118, 1.3);
            this.shakeAmp = Math.max(this.shakeAmp, 0.35);
          }
        }
      };
      h.onSkillEffect = (ev) => this.handleHeroSkillEffect(ev);
      h.onDismounted = (hero, horseNameZh) => {
        if (this.mode !== 'playing') return;
        const wp = hero.pos.clone().add(new THREE.Vector3(0, 1.3, 0));
        this.fx.spawnSteelSparks(wp, new THREE.Vector3(0, 1, 0), 34, 1.35);
        this.siegeFx?.spawnSlamRing(hero.pos, 5.4, 0xffaa44);
        this.audio.playArmorShatter();
        this.audio.playWarDrum(2, 0.55);
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.075);
        this.shakeAmp = Math.max(this.shakeAmp, 0.38);
        this.hud.pushCallout(`【斩马落鞍！】${hero.profile.nameZh} 跌落${horseNameZh}，步战狂怒！`, '#ffcf6a', 2.2);
      };
      h.onBattleCry = (hero, line) => {
        if (this.mode === 'playing') this.hud.pushCry(hero.profile.nameZh, line);
      };
      h.onArmorBreak = (hero, zone, wp) => {
        this.armorBreaks++;
        const awayX = wp.x - this.playerPos.x;
        const awayZ = wp.z - this.playerPos.z;
        this.siegeFx?.spawnFlyingArmorPiece(wp.x, wp.y + 0.15, wp.z, awayX, awayZ, zone);
        this.fx.spawnSteelSparks(wp, new THREE.Vector3(0, 1, 0), 32, 1.35);
        this.fx.spawnClashRing(wp, true);
        this.audio.playArmorShatter();
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.072);
        this.shakeAmp = Math.max(this.shakeAmp, 0.34);
        const zName: Record<string, string> = { helm: '头盔', cuirass: '胸甲', rPauldron: '右肩兽吞', lPauldron: '左肩兽吞' };
        this.hud.pushCallout(`【飞甲碎盔】击飞${hero.profile.nameZh}${zName[zone]}！`, '#ffd36a', 1.45);
      };
      h.onStrikePlayer = (ev) => {
        this.damagePlayer(ev.damage, ev.fromPos, false, ev.unblockable, ev.hero, ev.dir, false);
      };
      h.onDefeated = (hero) => {
        this.audio.playDismemberFinisher();
        this.audio.playWarDrum(3, 0.5);
        this.slowMoTimer = 0.85;
        this.shakeAmp = 0.42;
        if (hero.side === 'foe') {
          this.kills += 5;
          this.bravery = Math.min(100, this.bravery + 35);
          this.army?.applyMoraleWave('foe', hero.isBoss ? -38 : -18);
          this.army?.applyMoraleWave('ally', hero.isBoss ? 22 : 10);
          this.hud.pushCallout(`斩将！${hero.profile.nameZh} 落马！`, '#ffe896', 2.2);
          this.voice.onHeroDefeated(hero.profile.id, this.buildVoiceContext());
          if (this.army?.outnumberedMode) {
            const isShura = this.difficultyId === 'shura';
            this.hp = Math.min(this.maxHp, this.hp + (isShura ? 16 : 26));
            this.stamina = Math.min(100, this.stamina + 40);
            if (this.isMounted && this.horseHp > 0) {
              this.horseHp = Math.min(this.horseMaxHp, this.horseHp + 32);
            }
          }
          if (this.duelTarget === hero) {
            this.isDueling = false;
            this.duelTarget = null;
          }
        } else {
          this.army?.applyMoraleWave('ally', -16);
          this.hud.pushAlert(`友军大将 ${hero.profile.nameZh} 重伤退阵！`, `Allied hero ${hero.profile.nameEn} fell back wounded!`, 'warn');
        }
      };
    };

    const spawnedAllies = [allyLead, allyDep, allyThird].filter((x): x is HeroController => x !== null);
    const allSpawned = [...spawnedAllies, foeBoss, foeDep, foeCaptain];
    const diffSpec = DIFFICULTY_SPECS[this.difficultyId];
    this.lastStandReady = diffSpec.lastStandMode !== 'none';
    this.playerHitInvuln = 0;
    this.clashCooldown = 0;
    this.wallScrapeCd = 0;
    this.cavalryBoomCd = 0;
    this.pendingSpearYankPos = null;
    this.dismemberCount = 0;
    for (let i = 0; i < this.grassWake.length; i++) {
      this.grassWake[i].x = 9999;
      this.grassWake[i].z = 9999;
      this.grassWake[i].s = 0;
    }
    this.grassWakeLastX = 9999;
    this.grassWakeLastZ = 9999;
    this.grassWakeTimer = 0;
    for (const v of GRASS_INTERACT_UNIFORM.uTramplers.value) v.set(9999, 9999, 1.8, 0);
    GRASS_INTERACT_UNIFORM.uBladeGust.value.set(9999, 9999, 0, 0);
    for (const h of allSpawned) {
      if (h.side === 'foe') h.applyDifficulty(diffSpec);
      wireHero(h);
    }
    this.allyHeroes.push(...spawnedAllies);
    this.foeHeroes.push(foeBoss, foeDep, foeCaptain);
    // Reflect player's custom chosen weapon on the War Council showcase hero immediately!
    if (this.mode !== 'playing' && allyLead) {
      allyLead.swapHeldWeapon(this.weaponId, this.customSwordsmithId, this.mats);
    }

    const role = ROLE_DEFS[this.roleId];
    this.maxHp = role.maxHp;
    this.hp = role.maxHp;
    this.stamina = 100;
    this.bravery = 52;
    this.stratCds = [0, 0];
    this.kills = 0;
    this.parries = 0;
    this.armorBreaks = 0;
    this.parryStreak = 0;
    this.battleElapsed = 0;
    this.isDueling = false;
    this.duelTarget = null;
    this.playerPos.set(0, hAt(0, 62), 62);
    this.playerYaw = 0;
    this.playerPitch = -0.04;
    this.rebuildShieldMesh();
    this.hud.renderArmyScaleChips(this.armyScaleId);
    this.hud.renderDeployModeChips(this.deployMode, this.battleId);
    this.hud.renderDifficultyChips(this.difficultyId);

    this.positionShowcaseHeroes();
  }

  private positionShowcaseHeroes(): void {
    if (!this.battlefield) return;
    const hAt = this.battlefield.heightAt;
    const ally = this.allyHeroes[0];
    const boss = this.foeHeroes[0];
    if (boss && !this.battleStarted) {
      if (ally) {
        // Dramatic foreground hero duo right in front of Hulao Gate / Changban Bridge / Guandu Palisade!
        ally.pos.set(-1.55, hAt(-1.55, -14.5), -14.5);
        ally.facing = 0.42;
        ally.rig.root.position.copy(ally.pos);
        ally.rig.root.rotation.y = ally.facing;
        if (ally.mountRig) ally.mountRig.root.visible = false;

        boss.pos.set(1.75, hAt(1.75, -16.2), -16.2);
        boss.facing = -0.46;
      } else {
        // Solo 1v1000 mode: looming enemy supreme commander stands directly ahead!
        boss.pos.set(-0.2, hAt(-0.2, -15.5), -15.5);
        boss.facing = 0.08;
      }
      boss.rig.root.position.copy(boss.pos);
      boss.rig.root.rotation.y = boss.facing;
      if (boss.mountRig) boss.mountRig.root.visible = false;
    }
  }

  private placeHeroesForBattle(): void {
    if (!this.battlefield) return;
    const hAt = this.battlefield.heightAt;
    const gZ = this.battlefield.gateZ;
    const dais = this.battlefield.daisPos;
    const def = BATTLE_DEFS[this.battleId];
    if (def.omitAllyLeadNpc && this.deployMode === 'normal') {
      // Historical Changban: ONLY Zhang Fei holds the southern rear bridgehead with his 20 riders!
      if (this.allyHeroes[0]) {
        this.allyHeroes[0].swapHeldWeapon(this.allyHeroes[0].profile.weapon, undefined, this.mats);
        this.allyHeroes[0].pos.set(0, hAt(0, 78), 78);
        this.allyHeroes[0].facing = Math.PI;
        this.allyHeroes[0].deployDelay = 0.5;
        this.allyHeroes[0].holdAtPost = true;
      }
    } else {
      if (this.allyHeroes[0]) {
        // Restore Guan Yu / lead ally's iconic signature weapon when live battle starts
        this.allyHeroes[0].swapHeldWeapon(this.allyHeroes[0].profile.weapon, undefined, this.mats);
        this.allyHeroes[0].pos.set(-6.5, hAt(-6.5, 56), 56);
        this.allyHeroes[0].facing = Math.PI;
        this.allyHeroes[0].deployDelay = 2.6;
      }
      if (this.allyHeroes[1]) {
        this.allyHeroes[1].pos.set(7.5, hAt(7.5, 56), 56);
        this.allyHeroes[1].facing = Math.PI;
        this.allyHeroes[1].deployDelay = 2.0;
      }
      if (this.allyHeroes[2]) {
        this.allyHeroes[2].pos.set(-18.5, hAt(-18.5, 58), 58);
        this.allyHeroes[2].facing = Math.PI;
        this.allyHeroes[2].deployDelay = 2.4;
      }
    }
    // Act 4 Supreme Boss perched atop the elevated Inner Courtyard Command Dais!
    if (this.foeHeroes[0]) {
      this.foeHeroes[0].holdAtPost = true;
      this.foeHeroes[0].daisHoldY = dais.y;
      this.foeHeroes[0].pos.set(dais.x, dais.y, dais.z);
      this.foeHeroes[0].facing = 0;
      this.foeHeroes[0].rig.root.position.copy(this.foeHeroes[0].pos);
      this.foeHeroes[0].rig.root.rotation.y = 0;
      if (this.foeHeroes[0].mountRig) this.foeHeroes[0].mountRig.root.visible = false;
    }
    // Act 3 Deputy General mounted INSIDE the gate waiting for breach!
    if (this.foeHeroes[1]) {
      this.foeHeroes[1].holdAtPost = true;
      this.foeHeroes[1].daisHoldY = null;
      this.foeHeroes[1].pos.set(0, hAt(0, gZ - 12.0), gZ - 12.0);
      this.foeHeroes[1].facing = 0;
      this.foeHeroes[1].rig.root.position.copy(this.foeHeroes[1].pos);
    }
    // Act 1/2 Outer Gate Named Vanguard General (华雄 / 许褚)!
    if (this.foeHeroes[2]) {
      this.foeHeroes[2].holdAtPost = false;
      this.foeHeroes[2].daisHoldY = null;
      this.foeHeroes[2].deployDelay = 3.2;
      this.foeHeroes[2].pos.set(0, hAt(0, gZ + 22.0), gZ + 22.0);
      this.foeHeroes[2].facing = 0;
      this.foeHeroes[2].rig.root.position.copy(this.foeHeroes[2].pos);
    }
  }

  private enterPlanning(isMidBattle: boolean): void {
    this.exitPointerLock();
    if (!this.battleStarted) this.placeHeroesForBattle();
    this.mode = 'planning';
    this.fpRoot.visible = false;
    if (this.fpShield) this.fpShield.visible = false;
    this.bladeTrail.clear();
    if (this.army) {
      this.army.sandTableGroup.visible = true;
      this.army.refreshSandTableOverlay(this.hasForesight());
      this.hud.renderPlanningControls(this.army, this.hasForesight());
    }
    this.hud.setScreen('planning', isMidBattle);
  }

  private enterPlaying(freshStart: boolean): void {
    const bDef = BATTLE_DEFS[this.battleId];
    const isSolo = this.deployMode === 'solo';
    const wantAutoMount = freshStart && (isSolo || Boolean(bDef.autoMountStart));
    if (freshStart) {
      this.placeHeroesForBattle();
      this.battleStarted = true;
      const startZ = isSolo || bDef.autoMountStart ? 50 : 62;
      if (this.battlefield) {
        this.playerPos.set(0, this.battlefield.heightAt(0, startZ), startZ);
      }
      if (this.isMounted) {
        this.isMounted = false;
        this.horseSpeed = 0;
        if (this.horseRig) this.horseRig.root.visible = false;
      }
      this.execDirector?.forceCancel();
      const hudEl = document.getElementById('screen-hud');
      if (hudEl) hudEl.style.opacity = '1';
      this.playerYaw = 0;
      this.horseYaw = 0;
      this.playerPitch = -0.02;
      if (isSolo) {
        this.hud.pushAlert(
          `${bDef.nameZh} ·【单骑独闯】已开战！零友军孤胆破千军，右键长枪平端冲阵！`,
          `${bDef.nameEn} · SOLO 1v1000! Hold RMB to couch your lance and break the line!`,
          'warn',
          5.5
        );
      } else if (bDef.historicalHardest) {
        this.hud.pushAlert(
          `${bDef.nameZh}（史实极难）· 你孤骑北冲，张飞率二十骑据桥断后！`,
          `${bDef.nameEn} (Historical Extreme) — Ride north alone; Zhang Fei & 20 riders hold the rear!`,
          'warn',
          5.5
        );
      } else {
        this.hud.pushAlert(
          `${bDef.nameZh}打响！按 [TAB] 随时开启 3D 沙盘调兵，按 [V] 向敌将发起单挑！`,
          `${bDef.nameEn} begins! Press [TAB] for 3D tactics, [V] to duel!`,
          'good',
          5.5
        );
      }
    }
    this.mode = 'playing';
    this.qaCamOverride = null;
    this.fpRoot.visible = !this.thirdPerson;
    if (this.fpShield) this.fpShield.visible = !this.thirdPerson && !this.isHoldingCrossbow();
    if (this.playerAvatarRig) this.playerAvatarRig.root.visible = this.thirdPerson;
    if (this.army) this.army.sandTableGroup.visible = false;
    this.hud.setScreen('playing');
    this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson);
    if (wantAutoMount && !this.isMounted) {
      this.toggleMountHorse(true);
    }
    if (freshStart) {
      this.voice.scheduleBattleStart(this.buildVoiceContext());
    }
    this.hud.setPointerLockHint(!this.pointerLocked);
  }

  private buildVoiceContext(): VoiceContext {
    const cnt = this.army?.getCounts();
    return {
      battleId: this.battleId,
      isSolo: this.deployMode === 'solo',
      allyAlive: cnt ? cnt.allyAlive : 0,
      isZhaoYunVoice: this.battleId === 'changban' || this.avatarHeroId === 'zhaoyun',
      isHeroAlive: (hid) => this.foeHeroes.some((h) => h.profile.id === hid && h.alive),
      getHeroDist: (hid) => {
        const found = this.foeHeroes.find((h) => h.profile.id === hid && h.alive);
        return found ? found.pos.distanceTo(this.playerPos) : Infinity;
      },
    };
  }

  private toggleOfficerDuel(): void {
    if (this.mode !== 'playing') return;
    if (this.isDueling) {
      this.isDueling = false;
      this.duelTarget = null;
      this.hud.pushAlert('解除单挑结界，恢复全军混战！', 'Duel ring disengaged!', 'info', 2.4);
      return;
    }
    const target = this.getNearestEnemyHero();
    if (!target) {
      if (this.battlefield && !this.battlefield.gateOpen) {
        this.hud.pushAlert(
          `关外敌将已肃清！请先破开${this.battlefield.gateNameZh}（冲车/火油坛/挥刃），再向城内主将单挑！`,
          `Outer captain defeated! Breach ${this.battlefield.gateNameEn} first to challenge the generals inside!`,
          'info',
          3.2
        );
      } else {
        this.hud.pushAlert('敌军主将皆已伏诛！', 'All enemy officers defeated!', 'good', 2.4);
      }
      return;
    }
    this.isDueling = true;
    this.duelTarget = target;
    this.audio.playBattleHorn(162, 1.15);
    this.audio.playWarDrum(2, 0.45);
    const dist = Math.hypot(target.pos.x - this.playerPos.x, target.pos.z - this.playerPos.z);
    if (dist > 6.5 && this.battlefield) {
      target.holdAtPost = false;
      target.daisHoldY = null;
      target.deployDelay = 0;
      if (target === this.foeHeroes[0]) {
        this.bossDaisDropped = true;
        this.bossReleased = true;
        this.siegeAct = 4;
      }
      const fx = -Math.sin(this.playerYaw);
      const fz = -Math.cos(this.playerYaw);
      const tmp = { x: this.playerPos.x + fx * 4.4, z: this.playerPos.z + fz * 4.4 };
      this.battlefield.clampEntityPos(tmp, 0.85);
      target.pos.set(tmp.x, this.battlefield.heightAt(tmp.x, tmp.z), tmp.z);
      target.facing = Math.atan2(this.playerPos.x - tmp.x, this.playerPos.z - tmp.z);
      target.rig.root.position.copy(target.pos);
      target.rig.root.rotation.y = target.facing;
    }
    this.hud.pushCallout(`单挑！战 ${target.profile.nameZh}！`, '#ffdf86', 1.8);
    this.hud.pushCry(target.profile.nameZh, target.profile.battleCriesZh[0] ?? '报上名来！', 3.5);
  }

  private castStratagem(slot: 0 | 1): void {
    if (this.mode !== 'playing' || !this.army) return;
    const role = ROLE_DEFS[this.roleId];
    const sid = slot === 0 ? role.stratagem : role.secondaryStratagem;
    const cost = STRAT_COST[sid];
    const cd = slot === 0 ? role.stratagemCooldown : Math.round(role.stratagemCooldown * 1.15);
    if (this.stratCds[slot] > 0) return;
    if (this.bravery < cost) {
      this.hud.pushAlert(`斗气不足（需 ${cost} 点）！斩敌或弹反可积攒斗气。`, `Need ${cost} Bravery!`, 'warn', 2.0);
      return;
    }
    this.bravery -= cost;
    this.stratCds[slot] = cd;

    const maxW = (this.battlefield?.mapHalfW ?? 86) - 8;
    const minZ = (this.battlefield?.gateZ ?? -98) + 4;
    const maxZ = (this.battlefield?.southLimit ?? 104) - 8;
    const aimX = THREE.MathUtils.clamp(this.playerPos.x - Math.sin(this.playerYaw) * 24, -maxW, maxW);
    const aimZ = THREE.MathUtils.clamp(this.playerPos.z - Math.cos(this.playerYaw) * 24, minZ, maxZ);
    const nearestFoeSq = this.army.squads.find((s) => s.side === 'foe' && s.aliveCount > 0);
    const tx = nearestFoeSq ? nearestFoeSq.cx : aimX;
    const tz = nearestFoeSq ? nearestFoeSq.cz : aimZ;

    if (sid === 'fire_volley' || sid === 'arrow_storm') {
      this.army.triggerStratagemVolley(tx, tz, sid === 'fire_volley', sid === 'fire_volley' ? 48 : 42);
      this.audio.playBattleHorn(150, 0.9);
      this.hud.pushCallout(sid === 'fire_volley' ? '奇谋 · 火攻齐射！' : '奇谋 · 落日箭雨！', '#ff9b42', 1.5);
    } else if (sid === 'drum_rally') {
      this.army.applyMoraleWave('ally', 28);
      this.hp = Math.min(this.maxHp, this.hp + 24);
      this.audio.playWarDrum(3, 0.55);
      this.hud.pushCallout('奇谋 · 鸣鼓振军！', '#6ef5b0', 1.4);
    } else if (sid === 'war_roar') {
      this.army.applyMoraleWave('foe', -24, this.playerPos, 22);
      this.audio.playWarDrum(2, 0.6);
      this.voice.onPlayerMusou(this.buildVoiceContext());
      this.audio.playGrunt('attack');
      this.shakeAmp = 0.28;
      for (const h of this.foeHeroes) {
        if (h.alive && h.pos.distanceTo(this.playerPos) < 12) {
          h.onParriedByPlayer(true, 12);
        }
      }
      this.hud.pushCallout('武艺 · 威震华夏！', '#ffe285', 1.5);
    } else if (sid === 'iron_wall') {
      this.army.ironWallBuffTimer = 10;
      this.audio.playRallyGong();
      this.hud.pushCallout('军阵 · 陷阵铁壁！', '#a5d8ff', 1.4);
    } else if (sid === 'breakthrough') {
      this.army.speedBuffTimer = 8.5;
      this.stamina = 100;
      this.audio.playBattleHorn(178, 1.1);
      this.hud.pushCallout('奇谋 · 龙胆突阵！', '#9ee6ff', 1.4);
    }
  }

  private triggerImpactSlowMo(durationRealSec: number, scale: number, hitstopSec = 0.036): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, hitstopSec);
    this.slowMoTimer = Math.max(this.slowMoTimer, durationRealSec);
    this.slowMoTargetScale = Math.min(this.slowMoTargetScale > 0 ? this.slowMoTargetScale : scale, scale);
    if (this.slowMoTimer <= durationRealSec) this.slowMoTargetScale = scale;
  }

  private getActiveLockTarget(): HeroController | null {
    if (!this.duelLockEnabled || this.isHoldingCrossbow()) return null;
    // Near-gate anti-autolock suppression: let player freely chop closed gate & oil jars without camera snapping sideways!
    if (
      this.battlefield &&
      !this.battlefield.gateOpen &&
      Math.abs(this.playerPos.x) < 8.5 &&
      Math.abs(this.playerPos.z - this.battlefield.gateZ) < 8.5 &&
      !this.isDueling
    ) {
      return null;
    }
    if (this.isDueling && this.duelTarget && this.duelTarget.alive) return this.duelTarget;
    const near = this.getNearestEnemyHero();
    // Auto-lock onto nearby enemy general within 11.5m so mouse 100% focuses on sword arcs!
    if (near && near.alive && near.pos.distanceTo(this.playerPos) < 11.5) return near;
    return null;
  }

  private toggleDuelLock(): void {
    this.duelLockEnabled = !this.duelLockEnabled;
    this.hud.pushCallout(
      this.duelLockEnabled
        ? '【锁定】已锁定敌将 · 鼠标 100% 专注控刃挥砍！'
        : '【自由】自由环顾视角 · 再按 [F] 锁定敌将',
      this.duelLockEnabled ? '#ffe49e' : '#a8c6e8',
      1.15
    );
  }

  private toggleHalfSwording(): void {
    if (!this.blade) return;
    this.blade.halfSwording = !this.blade.halfSwording;
    this.audio.unlock();
    this.audio.playPommelBash();
    this.hud.pushCallout(
      this.blade.halfSwording
        ? '【半剑】短握 [Halbschwert] · 突刺破甲 +85% · 操控更紧凑'
        : '【标准握持】大开大合全距挥斩',
      '#ffe1a8',
      1.1
    );
  }

  private chiburiFlick(): void {
    if (!this.blade || this.chiburiCd > 0 || this.blade.bloodCoat < 0.06) return;
    this.chiburiCd = 0.55;
    const dir = new THREE.Vector3(this.blade.vel.x, 0.28, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.playerYaw).normalize();
    const origin = this.tmpBase.clone().lerp(this.tmpTip, 0.72);
    this.blood.spawnSpray(origin, dir, Math.round(28 + this.blade.bloodCoat * 58), 5.6);
    this.fx.spawnBloodSpray(origin, dir, 14);
    for (let i = 0; i < 3; i++) {
      const at = this.tmpBase.clone().lerp(this.tmpTip, 0.4 + i * 0.22).addScaledVector(dir, 0.5 + i * 0.35);
      this.battlefield?.addBloodSplat(at.x, at.z, 0.45 + i * 0.2);
    }
    this.audio.playCloseDodgeWhoosh();
    this.blade.bloodCoat = Math.max(0, this.blade.bloodCoat - 0.72);
    this.fpWeapon?.setBloodLevel(this.blade.bloodCoat);
    this.hud.pushCallout('【振血拭刃】刀身血污甩落', '#ff9e9e', 0.9);
  }

  private reforgeBlade(): void {
    if (!this.blade || !this.fpWeapon || !this.blade.isBroken) return;
    this.blade.isBroken = false;
    this.blade.durability = this.fpWeapon.spec.maxDurability;
    this.audio.playSteelClash(this.fpWeapon.spec.ringFreqHz * 1.2, 0.9, true, 1);
    this.hud.pushCallout('【重铸】兵刃重铸完毕！寒锋再起！', '#ffe699', 1.15);
  }

  /**
   * Restored iconic [E] Off-Hand Forged Iron Buckler / Han War Shield Flash Parry & Rim Bash!
   */
  private triggerBucklerAction(): void {
    if (this.isHoldingCrossbow()) return;
    if (this.bucklerCooldown > 0) return;
    if (this.stamina < 12) {
      this.hud.pushCallout('【警示】体力不足，无法祭出铁盾弹反！', '#ff8e7a', 0.8);
      return;
    }

    const strictParry = this.difficultyId !== 'musou';
    // v7.3: Tighter, skill-rewarding [E] flash parry (no blind 1-second 360° spam on 铁血/修罗!)
    this.bucklerCooldown = strictParry
      ? this.roleHasShield() ? 0.88 : 1.02
      : this.roleHasShield() ? 0.62 : 0.76;
    this.bucklerAnim = 1.0;
    this.bucklerParryWindow = strictParry
      ? this.roleHasShield() ? 0.22 : 0.18
      : this.roleHasShield() ? 0.30 : 0.26;
    this.stamina = Math.max(0, this.stamina - 15);
    this.audio.unlock();

    // Check enemy general within close frontal parry/bash reach first
    const near = this.getNearestEnemyHero();
    if (near && near.alive) {
      const toEnemy = new THREE.Vector3().subVectors(near.pos, this.playerPos);
      toEnemy.y = 0;
      const dist = toEnemy.length();
      const fwdDot = dist > 0.01
        ? (-Math.sin(this.playerYaw) * toEnemy.x - Math.cos(this.playerYaw) * toEnemy.z) / dist
        : 1;
      const facingEnemy = !strictParry || fwdDot >= 0.30;

      // Immediate Flash Parry if facing enemy general during late parryable windup or active strike!
      if (facingEnemy && near.isParryableTelegraph(strictParry) && dist < 3.25) {
        this.executeBucklerFlashParry(near);
        return;
      }

      // Shield Rim Bash only breaks neutral/recovery guard — never interrupts active boss swings/skills!
      if (facingEnemy && dist < 2.45 && (near.state === 'guard_probe' || near.state === 'recover')) {
        const pushDir = dist > 0.01 ? toEnemy.normalize() : new THREE.Vector3(0, 0, -1);
        const broke = near.applyShieldBashStagger(pushDir, this.roleHasShield() ? 18 : 14);
        this.audio.playPommelBash();
        const hitPt = near.pos.clone().add(new THREE.Vector3(0, 1.38, 0));
        this.fx.spawnSteelSparks(hitPt, pushDir.clone().negate(), 22, 1.0);
        this.fx.spawnClashRing(hitPt, broke);
        this.clashFlashLight.position.copy(hitPt);
        this.clashFlashLight.intensity = 28;
        this.shakeAmp = Math.max(this.shakeAmp, 0.36);
        this.fovPunch = 2.8;
        if (broke) {
          this.riposteBonusTimer = 1.45;
          this.audio.playArmorShatter();
          this.triggerImpactSlowMo(0.30, this.feel.clashSlowMoScale, 0.045);
          this.hud.pushCallout(`【破防】盾缘重撞震碎${near.profile.nameZh}外功！`, '#ffd27d', 1.35);
        } else {
          this.hud.pushCallout('【盾撞】压迫敌将架势！', '#ffe1a8', 0.85);
        }
        return;
      }
    }

    // Shield bash nearby enemy soldiers on open battlefield!
    const pushed = this.army?.staggerNearbyFoes(this.playerPos, 2.75, 1.15) ?? 0;
    if (pushed > 0) {
      this.audio.playPommelBash();
      const sp = this.camera.position.clone().add(new THREE.Vector3(0, -0.2, -1.2).applyQuaternion(this.camera.quaternion));
      this.fx.spawnSteelSparks(sp, new THREE.Vector3(0, 0.6, 0), 14, 0.85);
      this.shakeAmp = Math.max(this.shakeAmp, 0.22);
      this.hud.pushCallout(`【盾反】盾击震退 ${pushed} 名敌卒！`, '#ffe1a8', 0.85);
      return;
    }

    this.audio.playCloseDodgeWhoosh();
  }

  private executeBucklerFlashParry(attackerHero: HeroController): void {
    this.bucklerParryWindow = 0;
    this.clashCooldown = 0.24;
    this.playerHitInvuln = 0.48;
    this.parries++;
    this.parryStreak++;
    this.parryStreakDecayTimer = 7.0;
    this.riposteBonusTimer = 1.25;
    this.stamina = Math.min(100, this.stamina + 22);
    this.bravery = Math.min(100, this.bravery + 14);

    if (this.blade && this.fpWeapon && !this.blade.isBroken) {
      this.blade.durability = Math.min(
        this.fpWeapon.spec.maxDurability,
        this.blade.durability + this.fpWeapon.spec.maxDurability * 0.20
      );
    }

    const fullyBroken = attackerHero.onParriedByPlayer(true, 28);
    const flashPos = attackerHero.pos.clone().add(new THREE.Vector3(0, 1.35, 0)).lerp(this.camera.position, 0.22);
    this.clashFlashLight.position.copy(flashPos);
    this.clashFlashLight.intensity = 16;

    this.fx.spawnSteelSparks(flashPos, new THREE.Vector3(0, 0.8, 0), 42 + this.parryStreak * 4, 1.3);
    this.fx.spawnClashRing(flashPos, true);
    this.audio.playBucklerParry();
    this.hud.flashParry();
    this.triggerImpactSlowMo(0.36, this.feel.clashSlowMoScale * 0.85, 0.052);
    this.shakeAmp = 0.56;
    this.fovPunch = 4.8;
    this.cameraRoll = 0.038;

    this.hud.pushCallout(
      attackerHero.state === 'broken'
        ? `【盾反破防】${attackerHero.profile.nameZh}跪地 · 重斩良机！`
        : fullyBroken
          ? `【金钟弹反 ×${this.parryStreak}】震退敌将 · 趁隙反击！`
          : `【金钟弹反】+22体力 · +14斗气`,
      '#ffd978',
      1.25
    );
    this.voice.onPlayerParry(attackerHero.profile.id, this.parryStreak, this.buildVoiceContext());
  }

  private setDifficulty(diffId: DifficultyId, announce = false): void {
    if (!(diffId in DIFFICULTY_SPECS)) return;
    this.difficultyId = diffId;
    const spec = DIFFICULTY_SPECS[diffId];
    this.chronosEnabled = spec.chronosDefault;
    this.lastStandReady = spec.lastStandMode !== 'none';
    this.saveProfile();
    this.rebuildBattle(this.battleId);
    if (announce) {
      this.audio.playWarDrum(diffId === 'shura' ? 3 : 2, 0.45);
      this.hud.pushCallout(`【难度切换】${spec.labelZh} — ${spec.descZh}`, diffId === 'shura' ? '#ff8e72' : '#ffe59c', 2.0);
    }
  }

  private damagePlayer(
    rawDmg: number,
    fromPos: THREE.Vector3,
    isArrow: boolean,
    unblockable: boolean,
    attackerHero?: HeroController,
    strikeDir?: string,
    isMultiHit = false
  ): void {
    if (this.mode !== 'playing' || this.execDirector?.active) return;
    if (this.playerHitInvuln > 0) return;

    const diff = DIFFICULTY_SPECS[this.difficultyId];
    rawDmg *= attackerHero ? diff.foeHeroDmgMult : diff.foeSoldierDmgMult;

    // 0. Mounted Warhorse Armor Buffer: scaled by difficulty + overflow damage on unhorsing!
    if (this.isMounted && rawDmg > 0) {
      const horseDmg = rawDmg * diff.horseAbsorbRatio;
      const overflow = Math.max(0, horseDmg - this.horseHp);
      this.horseHp = Math.max(0, this.horseHp - horseDmg);
      rawDmg *= 1 - diff.horseAbsorbRatio;
      if (this.horseHp <= 0) {
        this.isMounted = false;
        this.horseSpeed = 0;
        this.horseHeaveOffset = 0;
        this.horseCooldown = diff.horseFleeCooldownSec;
        if (this.horseRig) this.horseRig.root.visible = false;
        this.shakeAmp = Math.max(this.shakeAmp, 0.42);
        this.audio.playHorseWhistleAndNeigh();
        if (diff.horseOverflowToRider && overflow + rawDmg > 2) {
          const spill = Math.min(this.maxHp * 0.28, (overflow + rawDmg) * 0.72);
          this.hp = Math.max(1, this.hp - spill);
          this.playerHitInvuln = 0.42;
          this.hud.flashDamage();
          this.hud.pushCallout(
            `【坐骑溃逃！】坠马负伤 -${Math.round(spill)}（${diff.horseFleeCooldownSec}s 后可再唤马）`,
            '#ff8b66',
            1.7
          );
        } else {
          this.playerHitInvuln = 0.85;
          this.hud.pushCallout(`【坐骑受惊】翻身落地！(0.8s 无敌 · ${diff.horseFleeCooldownSec}s 后可再唤马)`, '#ffaa72', 1.5);
        }
        return;
      }
    }

    // 1. Footwork Dash i-frames ([Space])
    if (this.dodgeTimer > 0.02) {
      this.audio.playCloseDodgeWhoosh();
      this.bravery = Math.min(100, this.bravery + 10);
      this.stamina = Math.min(100, this.stamina + 14);
      this.hud.pushCallout('【疾步闪避】(+14体力)', '#9de8ff', 0.75);
      return;
    }

    // 2. Restored IRON VOW Crouch-Duck under High Sweeps ([Shift] / [Ctrl])!
    if (
      this.isCrouched &&
      attackerHero &&
      !isArrow &&
      (attackerHero.strikeDir === 'high_right' || attackerHero.strikeDir === 'high_left')
    ) {
      this.playerHitInvuln = 0.35;
      this.stamina = Math.min(100, this.stamina + 22);
      this.bravery = Math.min(100, this.bravery + 12);
      this.audio.playCloseDodgeWhoosh();
      this.triggerImpactSlowMo(0.20, 0.24, 0.012);
      this.hud.pushCallout('【潜身闪避】避过高位横扫！(+22体力 · 右键反刺下盘！)', '#9ef0ff', 1.15);
      return;
    }

    const role = ROLE_DEFS[this.roleId];
    const ringHz = this.fpWeapon?.spec.ringFreqHz ?? 680;
    const tipSpd = this.blade?.tipSpeed ?? 0;

    // 3. Active [E] Buckler / War Shield Flash Parry — frontal cone & cannot auto-parry crimson unblockables on 铁血/修罗!
    const preToX = fromPos.x - this.playerPos.x;
    const preToZ = fromPos.z - this.playerPos.z;
    const preLen = Math.hypot(preToX, preToZ) || 1;
    const preFwdDot = (-Math.sin(this.playerYaw) * preToX - Math.cos(this.playerYaw) * preToZ) / preLen;
    const strictFlash = this.difficultyId !== 'musou';
    const flashFacing = !strictFlash || preFwdDot >= 0.25;
    if (this.bucklerParryWindow > 0 && flashFacing && (!unblockable || !strictFlash)) {
      if (attackerHero) {
        this.executeBucklerFlashParry(attackerHero);
        return;
      }
      // Soldier melee or arrow deflected by [E] shield!
      this.parries++;
      this.parryStreak++;
      this.parryStreakDecayTimer = 6.5;
      this.voice.onPlayerParry(null, this.parryStreak, this.buildVoiceContext());
      this.stamina = Math.min(100, this.stamina + 20);
      this.bravery = Math.min(100, this.bravery + 10);
      const cp = this.camera.position.clone().lerp(fromPos, 0.38);
      this.clashFlashLight.position.copy(cp);
      this.clashFlashLight.intensity = 30;
      this.fx.spawnSteelSparks(cp, new THREE.Vector3(0, 0.8, 0), 26, 1.15);
      this.fx.spawnClashRing(cp, true);
      this.audio.playBucklerParry();
      this.hud.flashParry();
      if (!isArrow) {
        this.army?.staggerNearbyFoes(this.playerPos, 2.8, 1.1);
        this.triggerImpactSlowMo(0.16, 0.26, 0.032);
      }
      this.shakeAmp = 0.28;
      this.hud.pushCallout(isArrow ? '【盾反】举盾拨矢！' : `【盾反】铁盾弹开敌卒 ×${this.parryStreak}！`, '#ffe896', 0.85);
      return;
    }

    // 3B. HOLD [E] Steady Shield Guard (v6.5: frontal cone check, real stamina cost & boss chip on 铁血/修罗!)
    const guardCost = isArrow ? diff.guardStamArrow : diff.guardStamMelee;
    const toAtkX = fromPos.x - this.playerPos.x;
    const toAtkZ = fromPos.z - this.playerPos.z;
    const toAtkLen = Math.hypot(toAtkX, toAtkZ) || 1;
    const fwdDot = (-Math.sin(this.playerYaw) * toAtkX - Math.cos(this.playerYaw) * toAtkZ) / toAtkLen;
    const inFrontArc = !diff.guardFrontalOnly || fwdDot >= 0.22;
    if (this.keys.has('KeyE') && !unblockable && !this.isHoldingCrossbow() && inFrontArc && this.stamina >= guardCost) {
      this.playerHitInvuln = isMultiHit ? diff.multiHitInvulnSec : 0.20;
      this.stamina = Math.max(0, this.stamina - guardCost);
      let chipNote = '';
      if (attackerHero && diff.guardBossChipRatio > 0) {
        const chip = Math.max(2, Math.round(rawDmg * diff.guardBossChipRatio));
        this.hp = Math.max(1, this.hp - chip);
        chipNote = ` · 震伤-${chip}`;
      }
      const cp = this.camera.position.clone().lerp(fromPos, 0.36);
      this.fx.spawnSteelSparks(cp, new THREE.Vector3(0, 0.6, 0), isArrow ? 8 : 14, 0.78);
      this.audio.playSteelClash(ringHz * 0.82, 0.65, false, 0);
      this.shakeAmp = Math.max(this.shakeAmp, 0.16);
      this.hud.pushCallout(
        isArrow ? `【举盾挡矢】(-${guardCost}体力)` : `【稳健格挡】(-${guardCost}体力${chipNote} · 瞬按[E]真盾反)`,
        '#d9ebff',
        0.65
      );
      return;
    }

    // 4. Active physical blade swing intercept (v6.5: respects red-glint unblockable + quadrant match + real cooldown!)
    const canWhipThis = !unblockable || diff.allowUnblockableWhipParry;
    const dirStr = strikeDir ?? attackerHero?.strikeDir ?? '';
    const bx = this.blade.pos.x;
    const by = this.blade.pos.y;
    const quadrantMatches =
      !dirStr ||
      (dirStr.includes('left') && bx <= 0.14) ||
      (dirStr.includes('right') && bx >= -0.14) ||
      (dirStr.includes('overhead') && by >= 0.0) ||
      (dirStr.includes('thrust') && Math.abs(bx) <= 0.28) ||
      (dirStr.includes('low') && by <= 0.12);
    const neededTipSpd = quadrantMatches ? diff.activeParryMatchTipSpeed : diff.activeParryTipSpeed;
    const quadrantAllowed = !diff.strictQuadrantParry || quadrantMatches;
    if (!isArrow && !this.isHoldingCrossbow() && canWhipThis && quadrantAllowed && tipSpd >= neededTipSpd && this.clashCooldown <= 0) {
      this.clashCooldown = diff.clashCooldownSec;
      this.playerHitInvuln = diff.parryInvulnSec;
      this.parries++;
      this.parryStreak++;
      this.parryStreakDecayTimer = 6.5;
      this.riposteBonusTimer = Math.max(this.riposteBonusTimer, 1.15);
      this.stamina = Math.min(100, this.stamina + diff.parryStamGain);
      this.bravery = Math.min(100, this.bravery + diff.parryBraveryGain);
      const cp = this.camera.position.clone().lerp(fromPos, 0.42);
      this.clashFlashLight.position.copy(cp);
      this.clashFlashLight.intensity = 38;
      const sx = this.blade.vel.x !== 0 ? -Math.sign(this.blade.vel.x) : 1;
      applyBladeClashImpulse(this.blade, sx, 0.45, 3.8, 0.14);
      this.fx.spawnSteelSparks(cp, new THREE.Vector3(0, 0.8, 0), 36 + this.parryStreak * 4, 1.25);
      this.fx.spawnClashRing(cp, true);
      // FIXED argument order: playSteelClash(ringBaseHz, intensity, isActiveParry, parryStreak)!
      this.audio.playSteelClash(ringHz, 1.25, true, this.parryStreak);
      this.hud.flashParry();
      this.shakeAmp = 0.44;
      this.fovPunch = 4.2;
      this.cameraRoll = sx * 0.034;
      if (attackerHero) {
        attackerHero.onParriedByPlayer(true, 22);
        this.voice.onPlayerParry(attackerHero.profile.id, this.parryStreak, this.buildVoiceContext());
        // Trigger thrilling Blade-Clash Slow-Mo Struggle (锷迫り合い) on clean heavy parries!
        if (this.clashStruggleCd <= 0 && !this.isMounted && attackerHero.hp > attackerHero.maxHp * 0.25 && Math.random() < 0.38) {
          this.clashStruggleTimer = 1.15;
          this.clashStrugglePower = 0.46;
          this.clashStruggleHero = attackerHero;
          this.clashStruggleCd = 9.0;
          this.triggerImpactSlowMo(1.15, 0.22, 0.04);
          this.hud.pushCallout('【拼刀角力】狂甩鼠标压崩敌将！', '#ffea9c', 1.15);
        } else {
          this.triggerImpactSlowMo(0.28, this.feel.clashSlowMoScale, 0.044);
          this.hud.pushCallout(
            this.parryStreak >= 2
              ? `【真弹反】连环迎刃 ×${this.parryStreak}！(+26体力 · 红光处决！)`
              : '【迎刃真弹反】(+26体力 · 1.1s 处决暴击窗！)',
            '#ffe699',
            1.15
          );
        }
      } else {
        this.army?.staggerNearbyFoes(this.playerPos, 2.5, 0.95);
        this.triggerImpactSlowMo(0.12, 0.34, 0.025);
        this.hud.pushCallout('【真弹反】挥刃格开敌卒！(+26体力)', '#ffe699', 0.7);
      }
      return;
    }

    // 5. Passive guard check if hero attacks into stationary weapon matching quadrant (non-crushing only)
    if (
      !isArrow &&
      !unblockable &&
      !this.isHoldingCrossbow() &&
      this.blade &&
      this.stamina >= 14 &&
      attackerHero &&
      this.matchesGuardQuadrant(attackerHero.strikeDir)
    ) {
      this.playerHitInvuln = 0.28;
      this.stamina = Math.max(0, this.stamina - 14);
      const cp = this.camera.position.clone().lerp(fromPos, 0.44);
      this.fx.spawnSteelSparks(cp, new THREE.Vector3(0, 0.6, 0), 20, 0.95);
      this.fx.spawnClashRing(cp, false);
      this.audio.playSteelClash(ringHz, 0.85, false, 0);
      applyBladeClashImpulse(this.blade, this.blade.pos.x >= 0 ? -1 : 1, -0.5, 5.2, 0.24);
      attackerHero.onParriedByPlayer(false, 8);
      this.shakeAmp = 0.28;
      if (!this.blade.isBroken) {
        this.blade.durability = Math.max(0, this.blade.durability - 11 * this.feel.swordBreakRate);
        if (this.blade.durability <= 0) this.breakPlayerBlade();
      }
      this.hud.pushCallout('【剑身架挡】 (-14体力 · 迎刃挥砍或按 [E] 触发真弹反！)', '#e8d8b0', 0.95);
      return;
    }

    // 6. Clean hit landed on player (v6.5: distinct rapid multi-hit invuln so whirlwind/flurry combos truly punish!)
    this.playerHitInvuln = isMultiHit
      ? diff.multiHitInvulnSec
      : attackerHero
        ? diff.heroHitInvulnSec
        : diff.soldierHitInvulnSec;
    const mitigated = rawDmg * (1 - role.armorReduction * (unblockable ? 0.35 : 0.78));
    this.hp = Math.max(0, this.hp - mitigated);
    // Last-Stand Indomitable Slow-Mo (无双=回血重置 / 铁血=每场仅1次 / 修罗=无保底!)
    if (this.hp > 0 && this.hp <= this.maxHp * 0.18 && this.lastStandReady && diff.lastStandMode !== 'none') {
      this.lastStandReady = false;
      this.playerHitInvuln = diff.lastStandMode === 'reset' ? 0.85 : 0.55;
      this.triggerImpactSlowMo(diff.lastStandMode === 'reset' ? 1.25 : 0.85, 0.30, 0.03);
      this.hud.pushCallout(
        diff.lastStandMode === 'once'
          ? '【绝境不屈·末次】本战仅此一次 · 速闪避或吃【肉包】！'
          : '【绝境不屈】慢镜触发 · 速闪避或砸罐吃【肉包】！',
        '#ff8e72',
        2.0
      );
    }
    this.parryStreak = 0;
    this.hud.flashDamage();
    this.shakeAmp = Math.min(0.68, 0.24 + mitigated * 0.012);
    this.audio.playBodyImpact(!isArrow, mitigated > 18);
    if (attackerHero && unblockable) {
      const tip = diff.allowUnblockableWhipParry ? '主动迎刃或闪避 [Space]！' : '红光不可格挡 · 速按 [Space] 闪避！';
      this.hud.pushCallout(`【破防重创】-${Math.round(mitigated)}！${tip}`, '#ff7c66', 1.25);
    }

    if (this.hp <= 0) {
      this.audio.playGrunt('hurt');
      this.finishBattle(false);
    } else {
      const voiced = this.voice.onPlayerHurt(mitigated, this.hp, this.maxHp, this.buildVoiceContext());
      if (!voiced) this.audio.playGrunt('hurt');
    }
  }

  private matchesGuardQuadrant(dir: string): boolean {
    if (!this.blade) return false;
    const bx = this.blade.pos.x;
    const by = this.blade.pos.y;
    if (dir === 'overhead') return by > 0.12;
    if (dir === 'high_right') return bx < 0.25 && by > -0.2;
    if (dir === 'high_left') return bx > -0.25 && by > -0.2;
    if (dir === 'low_right') return bx < 0.25 && by < 0.28;
    if (dir === 'low_left') return bx > -0.25 && by < 0.28;
    return Math.abs(bx) < 0.45 && Math.abs(by) < 0.45; // thrust center
  }

  private breakPlayerBlade(): void {
    if (!this.blade || !this.fpWeapon || this.blade.isBroken) return;
    this.blade.isBroken = true;
    this.blade.durability = 0;
    this.audio.playSwordBreak(this.fpWeapon.spec.ringFreqHz);
    this.triggerImpactSlowMo(0.42, this.feel.clashSlowMoScale, 0.05);
    this.shakeAmp = 0.65;
    this.hud.pushCallout('【断刃】我方兵刃崩断！按 [R] 立即重铸！', '#ff8c6e', 2.2);
  }

  private finishBattle(victory: boolean): void {
    if (this.mode === 'outcome') return;
    this.exitPointerLock();
    this.mode = 'outcome';
    this.fpRoot.visible = false;
    if (this.fpShield) this.fpShield.visible = false;
    if (this.playerAvatarRig) this.playerAvatarRig.root.visible = false;
    const cnt = this.army?.getCounts() ?? { allyAlive: 0, allyInit: 0, foeAlive: 0, foeInit: 0 };
    this.hud.showOutcome({
      victory,
      battleId: this.battleId,
      kills: this.kills,
      parries: this.parries,
      armorBreaks: this.armorBreaks,
      allySurvived: cnt.allyAlive,
      foeDefeated: cnt.foeInit - cnt.foeAlive,
      elapsedSec: this.battleElapsed,
      hasCheckpoint: this.gateBreachedCheckpoint,
    });
    this.voice.onBattleFinished(victory, this.buildVoiceContext());
  }

  private setDeployMode(mode: DeployModeId, announce: boolean): void {
    if ((mode !== 'normal' && mode !== 'solo') || mode === this.deployMode) return;
    this.deployMode = mode;
    this.saveProfile();
    this.rebuildBattle(this.battleId);
    if (announce) {
      this.audio.playWarDrum(mode === 'solo' ? 3 : 2, 0.45);
      const isHist = Boolean(BATTLE_DEFS[this.battleId].historicalHardest);
      const msg =
        mode === 'solo'
          ? '【单骑独闯】零友军 · 1 vs 千军（开局骑马）'
          : isHist
            ? '【史实残阵】孤骑北冲 · 张飞率二十骑断后'
            : '【全军合战】标准军团阵型';
      this.hud.pushCallout(msg, mode === 'solo' ? '#ff9c7a' : '#ffe59c', 1.65);
    }
  }

  private respawnAtGateCheckpoint(): void {
    if (!this.battlefield || !this.gateBreachedCheckpoint) {
      this.rebuildBattle(this.battleId);
      this.enterPlaying(true);
      return;
    }
    this.hp = this.maxHp;
    this.stamina = 100;
    this.bravery = Math.max(this.bravery, 65);
    this.lastStandReady = DIFFICULTY_SPECS[this.difficultyId].lastStandMode !== 'none';
    this.playerHitInvuln = 1.6;
    const spawnZ = this.battlefield.gateZ + 2.5;
    this.playerPos.set(0, this.battlefield.heightAt(0, spawnZ), spawnZ);
    this.playerYaw = 0;
    this.mode = 'playing';
    this.hud.setScreen('playing');
    this.fpRoot.visible = !this.thirdPerson;
    if (this.fpShield) this.fpShield.visible = !this.thirdPerson && !this.isHoldingCrossbow();
    if (this.playerAvatarRig) this.playerAvatarRig.root.visible = this.thirdPerson;
    this.audio.playWarDrum(2, 0.5);
    this.hud.pushCallout('【重整再战】已于破开的关门据点复起！', '#70f5b5', 2.0);
  }

  private getNearestEnemyHero(): HeroController | null {
    const gateClosed = Boolean(this.battlefield && !this.battlefield.gateOpen);
    const gateZ = this.battlefield?.gateZ ?? -45;
    const playerOutside = this.playerPos.z >= gateZ;
    let best: HeroController | null = null;
    let bd = Infinity;
    for (const h of this.foeHeroes) {
      if (!h.alive) continue;
      // Don't lock onto or pull inner-courtyard bosses through a closed fortress gate!
      if (gateClosed && playerOutside && h.pos.z < gateZ - 1.5) continue;
      const d = h.pos.distanceTo(this.playerPos);
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  }

  private exitPointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  private bindInput(): void {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.postfx.setSize(window.innerWidth, window.innerHeight);
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.pointerLocked) this.lockGraceFrames = 2;
      this.hasLastMouse = false;
      if (this.mode === 'playing') {
        this.hud.setPointerLockHint(!this.pointerLocked);
      }
    });

    // Optional Feel Tuning Lab bindings [L]
    const toggleFeelLab = (force?: boolean) => {
      const lab = document.getElementById('feel-lab');
      if (!lab) return;
      const show = force !== undefined ? force : lab.classList.contains('hidden');
      lab.classList.toggle('hidden', !show);
      if (show) this.exitPointerLock();
    };
    document.getElementById('btn-hud-feel')?.addEventListener('click', () => toggleFeelLab());
    document.getElementById('btn-close-feel')?.addEventListener('click', () => toggleFeelLab(false));
    const bindSl = (id: string, vid: string, fmt: (v: number) => string, set: (v: number) => void) => {
      const inp = document.getElementById(id) as HTMLInputElement | null;
      const lbl = document.getElementById(vid);
      if (!inp || !lbl) return;
      inp.addEventListener('input', () => {
        const v = parseFloat(inp.value);
        lbl.textContent = fmt(v);
        set(v);
      });
    };
    bindSl('sl-torque', 'val-torque', (v) => v.toFixed(2), (v) => (this.feel.muscleTorqueScale = v));
    bindSl('sl-inertia', 'val-inertia', (v) => v.toFixed(2), (v) => (this.feel.inertiaWeightScale = v));
    bindSl('sl-brake', 'val-brake', (v) => v.toFixed(2), (v) => (this.feel.brakeEnvelopeSafety = v));
    bindSl('sl-carry', 'val-carry', (v) => v.toFixed(2), (v) => (this.feel.followThroughScale = v));
    bindSl('sl-sens', 'val-sens', (v) => v.toFixed(2), (v) => (this.feel.mouseSensitivity = v));
    bindSl('sl-chronos', 'val-chronos', (v) => `${v.toFixed(2)}x`, (v) => (this.feel.chronosMinScale = v));
    bindSl('sl-slowmo', 'val-slowmo', (v) => `${v.toFixed(2)}x`, (v) => (this.feel.clashSlowMoScale = v));
    document.getElementById('btn-reset-feel')?.addEventListener('click', () => {
      this.feel = { ...DEFAULT_FEEL_PARAMS, chronosMinScale: 0.34 };
      const resetPairs: Array<[string, string, string, string]> = [
        ['sl-torque', 'val-torque', '1.0', '1.00'],
        ['sl-inertia', 'val-inertia', '1.0', '1.00'],
        ['sl-brake', 'val-brake', '0.80', '0.80'],
        ['sl-carry', 'val-carry', '1.0', '1.00'],
        ['sl-sens', 'val-sens', '1.0', '1.00'],
        ['sl-chronos', 'val-chronos', '0.34', '0.34x'],
        ['sl-slowmo', 'val-slowmo', '0.10', '0.10x'],
      ];
      for (const [sid, vid, val, txt] of resetPairs) {
        const inp = document.getElementById(sid) as HTMLInputElement | null;
        const lbl = document.getElementById(vid);
        if (inp) inp.value = val;
        if (lbl) lbl.textContent = txt;
      }
      this.hud.pushCallout('↺ 已恢复原版默认出厂手感', '#ffe6a3', 0.9);
    });

    window.addEventListener('keydown', (e) => {
      const code = e.code;
      this.keys.add(code);

      if (code === 'Tab' && (this.mode === 'playing' || this.mode === 'planning')) {
        e.preventDefault();
        toggleFeelLab(false);
        if (this.mode === 'playing') this.enterPlanning(true);
        else this.enterPlaying(!this.battleStarted);
        return;
      }

      if (code === 'Escape' && this.hud.armoryOpen) {
        this.hud.setArmoryOpen(false);
        return;
      }

      if (this.execDirector?.active) {
        if (code === 'Space' || code === 'Escape') {
          e.preventDefault();
          this.execDirector.skip();
        }
        return;
      }

      if (code === 'KeyB' && (this.mode === 'playing' || this.mode === 'council' || this.mode === 'title')) {
        this.hud.setArmoryOpen(!this.hud.armoryOpen);
        return;
      }

      if (code === 'KeyH' && this.mode === 'playing') {
        const was = this.isMounted;
        this.toggleMountHorse();
        if (!was && this.isMounted) this.voice.onManualMount(this.buildVoiceContext());
        return;
      }

      if (code === 'KeyR' && this.mode === 'playing') {
        this.triggerOugiExecution();
        return;
      }

      if ((code === 'BracketLeft' || code === 'BracketRight') && (this.mode === 'playing' || this.mode === 'council')) {
        this.cycleWeapon(code === 'BracketRight' ? 1 : -1);
        return;
      }

      if (this.mode === 'playing' || this.mode === 'planning') {
        if (code === 'Digit0') this.selectSquadKey('all');
        if (code === 'Digit1') this.selectSquadKey(0);
        if (code === 'Digit2') this.selectSquadKey(1);
        if (code === 'Digit3') this.selectSquadKey(2);
        if (code === 'Digit4') this.selectSquadKey(3);
        if (code === 'Digit5') this.selectSquadKey(4);
        if (code === 'Digit6') this.selectSquadKey(5);
        if (code === 'Digit7') this.selectSquadKey(6);
        if (code === 'F1') { e.preventDefault(); this.quickOrder('hold'); }
        if (code === 'F2') { e.preventDefault(); this.quickOrder('advance'); }
        if (code === 'F3') { e.preventDefault(); this.quickOrder('charge'); }
        if (code === 'F4') { e.preventDefault(); this.quickOrder('follow'); }
        if (code === 'F5') { e.preventDefault(); this.quickOrder('fallback'); }
      }

      if (this.mode === 'playing') {
        // Restored classic IRON VOW swordplay keybinds!
        if (code === 'KeyE') this.triggerBucklerAction();     // [E] Iron Buckler / Shield Flash Parry & Rim Bash!
        if (code === 'KeyF') this.toggleDuelLock();           // [F] Target-Lock toggle (100% mouse blade control!)
        if (code === 'KeyX') this.toggleHalfSwording();       // [X] Half-Sword grip (+85% thrust AP)
        if (code === 'KeyG') {
          if (this.isMounted) {
            this.playerYaw = this.horseYaw;
            this.hud.pushCallout('【回正视角】已对齐马首方向', '#ffe49e', 0.85);
          } else {
            this.chiburiFlick();                              // [G] Chiburi blood-fling on foot
          }
        }
        if (code === 'KeyK') {
          const shown = this.hud.toggleKeyLegend();
          this.hud.pushCallout(shown ? '【键位说明】已展开 [K]' : '【键位说明】已收起 [K]', '#e8d8b4', 0.85);
        }
        if (code === 'KeyU') {
          const cinema = this.hud.toggleCinemaHud();
          this.hud.pushCallout(cinema ? '【映画净屏】再次按 [U] 恢复界面' : '【界面恢复】', '#ffe49e', 1.1);
        }
        if (code === 'KeyR') this.reforgeBlade();             // [R] Reforge broken blade
        if (code === 'KeyT') {
          this.chronosEnabled = !this.chronosEnabled;
          this.hud.pushCallout(
            this.chronosEnabled ? '【慢镜】开启 CHRONOS 交锋战术慢镜' : '【真实流速】切换 REALTIME 1:1 真实流速',
            '#ffe49e',
            1.0
          );
        }
        if (code === 'KeyL') toggleFeelLab();                 // [L] Physical Feel Lab drawer
        if (code === 'Space' && this.dodgeCooldown <= 0 && this.stamina >= 16) {
          e.preventDefault();
          this.triggerDodge();                                // [Space] Footwork dash + momentum boost!
        }

        // Three Kingdoms Stratagems, Player [Z] Musou Art & Officer Duel
        if (code === 'KeyQ') this.castStratagem(0);           // [Q] Stratagem 1
        if (code === 'KeyC') this.castStratagem(1);           // [C] Stratagem 2 (frees [E] for Buckler Parry!)
        if (code === 'KeyZ') this.castPlayerMusou();          // [Z] Weapon-Specific Destructive Musou Art!
        if (code === 'KeyV') {
          this.toggleOfficerDuel();
          if (this.isDueling) this.duelLockEnabled = true;
        }
        if (code === 'KeyM') {
          this.muted = !this.muted;
          this.audio.setMuted(this.muted);
          this.voice.setMuted(this.muted);
          this.hud.setMuteLabel(this.muted);
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      this.audio.unlock();
      if (this.mode === 'planning' && this.battlefield && this.army) {
        const rect = this.canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        this.raycaster.setFromCamera(ndc, this.camera);
        const hitPt = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.groundPlane, hitPt)) {
          this.army.moveSelectedTo(hitPt.x, hitPt.z, !this.battleStarted);
          this.army.refreshSandTableOverlay(this.hasForesight());
          this.audio.playWarDrum(1, 0.26);
        }
        return;
      }

      const labOpen = !document.getElementById('feel-lab')?.classList.contains('hidden');
      if (this.mode === 'playing' && !this.hud.armoryOpen) {
        if (!labOpen && !this.pointerLocked) {
          try {
            const p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
            p?.catch?.(() => {});
          } catch {
            // Works seamlessly even without pointer lock inside iframe previews!
          }
        }
        if (e.button === 0) {
          this.isLmbDown = true; // Power grip (+42% torque, ×1.25 mouse whip!) — NOT thrust!
          if (this.isHoldingCrossbow()) this.tryFireCrossbow();
          else this.voice.onPlayerAttackEffort(this.buildVoiceContext(), 'swing');
        } else if (e.button === 2) {
          this.isRmbDown = true; // Forward inertial thrust!
          if (!this.isHoldingCrossbow()) {
            this.voice.onPlayerAttackEffort(
              this.buildVoiceContext(),
              this.isMounted && this.horseSpeed >= 8.5 ? 'charge' : 'thrust'
            );
          }
        }
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.hasLastMouse = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.isLmbDown = false;
      if (e.button === 2) this.isRmbDown = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.mode !== 'playing' || !this.blade || this.hud.armoryOpen) return;
      const labOpen = !document.getElementById('feel-lab')?.classList.contains('hidden');
      if (labOpen && !this.pointerLocked) return;

      // Restored original mouse delta handler: works BOTH with Pointer Lock AND raw hover inside iframes!
      let dx = 0;
      let dy = 0;
      if (this.pointerLocked) {
        if (this.lockGraceFrames > 0) {
          this.lockGraceFrames--;
          return;
        }
        dx = e.movementX || 0;
        dy = e.movementY || 0;
        if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
      } else {
        if (!this.hasLastMouse) {
          this.lastMouseX = e.clientX;
          this.lastMouseY = e.clientY;
          this.hasLastMouse = true;
          return;
        }
        dx = e.clientX - this.lastMouseX;
        dy = e.clientY - this.lastMouseY;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        if (Math.abs(dx) > 220 || Math.abs(dy) > 220) return;
      }

      if (this.isHoldingCrossbow()) {
        this.playerYaw -= dx * 0.0028 * this.feel.mouseSensitivity;
        this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * 0.0022 * this.feel.mouseSensitivity, -0.75, 0.65);
        return;
      }

      // Direct physical blade feed — LMB power grip multiplies responsiveness ×1.25 just like original IRON VOW!
      if (this.clashStruggleTimer > 0) {
        this.clashStrugglePower = Math.min(1, this.clashStrugglePower + Math.hypot(dx, dy) * 0.0022);
      }
      const gripMult = this.isLmbDown ? 1.25 : 0.98;
      feedMouseSwingInput(this.blade, dx * gripMult, dy * gripMult, this.feel, 1 / 60);

      // Only turn camera manually when NOT target-locked onto an enemy general!
      const lockTarget = this.getActiveLockTarget();
      if (!lockTarget) {
        if (Math.abs(this.blade.target.x) > 0.62 || !this.isLmbDown) {
          this.playerYaw -= dx * 0.00115 * this.feel.mouseSensitivity;
        }
      }

      this.mouseActivityAccum = Math.min(1.5, this.mouseActivityAccum + Math.hypot(dx, dy) * 0.018);
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.mode === 'planning') {
          this.planCamDist = THREE.MathUtils.clamp(this.planCamDist + e.deltaY * 0.08, 34, 195);
        }
      },
      { passive: true }
    );
  }

  private selectSquadKey(idxOrAll: number | 'all'): void {
    if (!this.army) return;
    this.army.selectSquad(idxOrAll);
    if (this.mode === 'planning') {
      this.army.refreshSandTableOverlay(this.hasForesight());
      this.hud.renderPlanningControls(this.army, this.hasForesight());
    }
  }

  private quickOrder(o: OrderId): void {
    if (!this.army) return;
    this.army.issueOrderToSelected(o);
    this.audio.playWarDrum(1, 0.26);
    if (this.mode === 'planning') {
      this.army.refreshSandTableOverlay(this.hasForesight());
      this.hud.renderPlanningControls(this.army, this.hasForesight());
    } else {
      this.hud.pushAlert(`传令：${ORDER_DEFS[o].nameZh}！`, `ORDER: ${ORDER_DEFS[o].nameEn}!`, 'info', 2.0);
    }
  }

  private triggerDodge(): void {
    this.stamina = Math.max(0, this.stamina - 16);
    this.dodgeTimer = 0.22;
    this.dodgeCooldown = this.roleId === 'lancer' ? 0.34 : 0.42;
    this.dashMomentumTimer = 0.58; // Restored IRON VOW dash momentum bonus (+26% melee dmg!)
    const fwd = new THREE.Vector3(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    const right = new THREE.Vector3(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));
    const dir = new THREE.Vector3();
    if (this.keys.has('KeyW')) dir.add(fwd);
    if (this.keys.has('KeyS')) dir.sub(fwd);
    if (this.keys.has('KeyD')) dir.add(right);
    if (this.keys.has('KeyA')) dir.sub(right);
    if (dir.lengthSq() < 0.01) {
      // Crouched or thrusting with no WASD -> lunge forward! Otherwise crisp backstep!
      dir.copy(fwd).multiplyScalar(this.isCrouched || this.isRmbDown ? 1 : -1);
    }
    this.dodgeDir.copy(dir.normalize());
    const dashPower = this.isCrouched ? 9.8 : 9.0;
    this.playerVel.addScaledVector(this.dodgeDir, dashPower);
    this.audio.playCloseDodgeWhoosh();
  }

  private tryFireCrossbow(): void {
    if (!this.army || this.crossbowCd > 0) return;
    this.crossbowCd = 0.34;
    const origin = this.camera.position.clone().add(new THREE.Vector3(0, -0.08, 0));
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.army.firePlayerBolt(origin, dir, 48 * ROLE_DEFS[this.roleId].damageMult, this.bravery > 70);
    this.audio.playCrossbowShot(false);
    this.shakeAmp = 0.04;
  }

  private hideDuelOverlays(): void {
    this.telegraphArc.visible = false;
    const cue = document.getElementById('hud-parry-cue');
    if (cue) cue.style.opacity = '0';
    document.getElementById('hud-lock-diamond')?.classList.add('hidden');
  }

  private updateDuelTelegraphAndLock(rawDt: number, activeBoss: HeroController | null): void {
    const cue = document.getElementById('hud-parry-cue');
    const cueText = document.getElementById('hud-parry-cue-text');
    const lockEl = document.getElementById('hud-lock-diamond');
    const lockTarget = this.getActiveLockTarget();

    // 1. Target-Lock Diamond Projection
    if (lockEl) {
      if (lockTarget && lockTarget.alive) {
        this.tmpLockProj.set(lockTarget.pos.x, lockTarget.pos.y + 1.32, lockTarget.pos.z).project(this.camera);
        if (this.tmpLockProj.z <= 1) {
          lockEl.style.left = `${((this.tmpLockProj.x * 0.5 + 0.5) * window.innerWidth).toFixed(1)}px`;
          lockEl.style.top = `${((-this.tmpLockProj.y * 0.5 + 0.5) * window.innerHeight).toFixed(1)}px`;
          lockEl.classList.remove('hidden');
          lockEl.classList.toggle(
            'riposte-ready',
            this.riposteBonusTimer > 0 || lockTarget.state === 'broken' || lockTarget.state === 'staggered'
          );
        } else {
          lockEl.classList.add('hidden');
        }
      } else {
        lockEl.classList.add('hidden');
      }
    }

    // 2. 3D Cut-Line Telegraph Arc + Collapsing Center Parry Timing Ring!
    if (!activeBoss || !activeBoss.alive || activeBoss.pos.distanceTo(this.playerPos) > 9.5) {
      this.telegraphArc.visible = false;
      if (cue) cue.style.opacity = '0';
      this.telegraphCueRatio = -1;
      return;
    }

    const tg = activeBoss.getTelegraph();
    const zh = this.hud.lang === 'zh';

    if (activeBoss.state === 'strike') {
      this.telegraphArcMat.opacity = Math.max(0, this.telegraphArcMat.opacity - rawDt * 4.5);
      if (this.telegraphArcMat.opacity <= 0.01) this.telegraphArc.visible = false;
      if (cue && cueText) {
        if (!activeBoss.hasStruckThisSwing) {
          cue.style.opacity = '1';
          cue.style.transform = 'translate(-50%,-50%) scale(0.76)';
          cue.classList.add('perfect');
          cue.classList.toggle('crushing', tg.crushing);
          cueText.textContent = zh ? '现在弹反 · 挥刃 / [E]' : 'PARRY NOW! SWING / [E]';
        } else {
          cue.style.opacity = '0';
        }
      }
    } else if (tg.active) {
      const r = tg.ratio;
      const dx = this.playerPos.x - activeBoss.pos.x;
      const dz = this.playerPos.z - activeBoss.pos.z;
      const yaw = Math.atan2(dx, dz) + Math.PI;
      const reach = Math.min(2.85, activeBoss.rig.weapon.spec.bladeLength * 0.92 + 1.05);
      const s = reach / 2.05;

      this.telegraphArc.visible = true;
      this.telegraphArc.position.set(activeBoss.pos.x, activeBoss.pos.y + 0.35, activeBoss.pos.z);
      this.telegraphArc.scale.set(s, s, s);
      this.telegraphArc.rotation.set(-Math.PI / 2, 0, yaw, 'YXZ');
      this.telegraphArcMat.color.setHex(tg.crushing ? 0xff2a1c : r > 0.72 ? 0xff702c : 0xffbe62);
      this.telegraphArcMat.opacity = 0.12 + r * r * 0.46;

      if (cue && cueText) {
        const showCue = r > 0.18 && activeBoss.pos.distanceTo(this.playerPos) < 6.0;
        cue.style.opacity = showCue ? String(0.38 + r * 0.62) : '0';
        const scale = 1.72 - r * 0.92;
        cue.style.transform = `translate(-50%,-50%) scale(${scale.toFixed(3)})`;
        const perfect = r > 0.72;
        cue.classList.toggle('perfect', perfect);
        cue.classList.toggle('crushing', tg.crushing);
        cueText.textContent = perfect
          ? (zh ? '现在弹反 · 挥刃 / [E]' : 'PARRY NOW!')
          : tg.crushing
            ? (zh ? '重劈 · 迎刃或 [E] 盾反' : 'CRUSH · [E] BUCKLER')
            : (zh ? '迎刃弹反' : 'PARRY');
      }

      if (this.telegraphCueRatio < 0.68 && r >= 0.68) {
        this.telegraphCueRatio = r;
        this.audio.playTelegraphCue(tg.crushing);
      }
    } else {
      this.telegraphArc.visible = false;
      if (cue) cue.style.opacity = '0';
      this.telegraphCueRatio = -1;
    }
  }

  private stepGameplay(rawDt: number): void {
    if (!this.battlefield || !this.army || !this.fpWeapon) return;

    // 1. Crouch / Low Duck state ([Shift] or [Ctrl]) — original IRON VOW feel!
    this.isCrouched =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.keys.has('ControlLeft') ||
      this.keys.has('ControlRight');
    const targetEye = this.isCrouched ? 1.08 : 1.66;
    this.playerEyeHeight = THREE.MathUtils.lerp(this.playerEyeHeight, targetEye, Math.min(1, rawDt * 13));

    // Real-time cooldowns & decay
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - rawDt);
    this.dashMomentumTimer = Math.max(0, this.dashMomentumTimer - rawDt);
    this.bucklerCooldown = Math.max(0, this.bucklerCooldown - rawDt);
    this.bucklerParryWindow = Math.max(0, this.bucklerParryWindow - rawDt);
    this.bucklerAnim = Math.max(0, this.bucklerAnim - rawDt * 3.6);
    this.riposteBonusTimer = Math.max(0, this.riposteBonusTimer - rawDt);
    this.playerHitInvuln = Math.max(0, this.playerHitInvuln - rawDt);
    this.clashCooldown = Math.max(0, this.clashCooldown - rawDt);
    this.crossbowCd = Math.max(0, this.crossbowCd - rawDt);
    this.chiburiCd = Math.max(0, this.chiburiCd - rawDt);
    this.clashFlashLight.intensity = Math.max(0, this.clashFlashLight.intensity - rawDt * 165);

    if (this.parryStreak > 0) {
      this.parryStreakDecayTimer -= rawDt;
      if (this.parryStreakDecayTimer <= 0) this.parryStreak = 0;
    }

    // 2. Hitstop + Clash Slow-Mo + Context-Aware CHRONOS (SUPERHOT slow-mo within close hero duel zone!)
    const activeBoss = this.duelTarget?.alive ? this.duelTarget : this.getNearestEnemyHero();
    const inHeroDuelRange = Boolean(
      activeBoss && activeBoss.alive && (this.isDueling || activeBoss.pos.distanceTo(this.playerPos) < 6.8)
    );
    const moveIntent =
      (this.keys.has('KeyW') ? 1 : 0) +
      (this.keys.has('KeyS') ? 1 : 0) +
      (this.keys.has('KeyA') ? 1 : 0) +
      (this.keys.has('KeyD') ? 1 : 0) +
      (this.isCrouched ? 0.55 : 0) +
      (this.bucklerParryWindow > 0 ? 0.85 : 0);
    this.mouseActivityAccum = Math.max(0, this.mouseActivityAccum - rawDt * 3.4);

    let desiredScale = 1.0;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      desiredScale = 0.025;
    } else if (this.slowMoTimer > 0) {
      this.slowMoTimer -= rawDt;
      desiredScale = this.slowMoTargetScale;
    } else if (this.chronosEnabled && inHeroDuelRange && !this.isHoldingCrossbow()) {
      const actionDrive = Math.min(
        1,
        this.mouseActivityAccum * 0.92 + moveIntent * 0.85 + (this.isLmbDown || this.isRmbDown ? 0.72 : 0)
      );
      desiredScale = THREE.MathUtils.lerp(this.feel.chronosMinScale, 1.0, actionDrive);
    }
    this.currentTimeScale = THREE.MathUtils.lerp(this.currentTimeScale, desiredScale, Math.min(1, rawDt * 18));

    const dt = Math.min(0.05, rawDt * this.currentTimeScale);
    this.battleElapsed += dt;
    this.bravery = Math.min(100, this.bravery + dt * 1.8);
    this.stratCds[0] = Math.max(0, this.stratCds[0] - dt);
    this.stratCds[1] = Math.max(0, this.stratCds[1] - dt);

    if (this.isLmbDown && this.isHoldingCrossbow()) {
      this.tryFireCrossbow();
    }

    // 3. Target-Lock smooth camera tracking ([F] Default ON near enemy general / during duel!)
    const lockTarget = this.getActiveLockTarget();
    if (lockTarget && lockTarget.alive) {
      const wantYaw = Math.atan2(-(lockTarget.pos.x - this.playerPos.x), -(lockTarget.pos.z - this.playerPos.z));
      let yawDiff = wantYaw - this.playerYaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      this.playerYaw += yawDiff * Math.min(1, rawDt * 12.5);
    }

    // 4. Crisp Footwork OR 1st-Person Mounted Warhorse Cavalry Momentum ([H])!
    if (this.horseCooldown > 0) this.horseCooldown = Math.max(0, this.horseCooldown - rawDt);
    if (this.ougiCooldown > 0) this.ougiCooldown = Math.max(0, this.ougiCooldown - rawDt);
    if (this.horseTrampleCd > 0) this.horseTrampleCd = Math.max(0, this.horseTrampleCd - rawDt);
    if (this.clashStruggleCd > 0) this.clashStruggleCd = Math.max(0, this.clashStruggleCd - rawDt);

    // Step Blade-Clash Slow-Mo Struggle (锷迫り合い)
    if (this.clashStruggleTimer > 0) {
      this.clashStruggleTimer -= rawDt;
      this.clashStrugglePower = Math.max(0, this.clashStrugglePower - rawDt * 0.44);
      if (this.clashStrugglePower >= 0.88 || this.clashStruggleTimer <= 0) {
        const won = this.clashStrugglePower >= 0.52;
        const ch = this.clashStruggleHero;
        this.clashStruggleTimer = 0;
        this.clashStruggleHero = null;
        if (won && ch && ch.alive) {
          ch.applyMusouInterrupt(48, 88);
          this.riposteBonusTimer = 1.65;
          this.bravery = Math.min(100, this.bravery + 22);
          this.audio.playSteelClash(960, 1.0, true, 0);
          this.shakeAmp = 0.28;
          this.hud.pushCallout('【角力大胜】压崩敌将架势！按 [R] 水墨斩杀！', '#ffe694', 1.45);
        } else {
          this.stamina = Math.max(0, this.stamina - 18);
          this.audio.playSteelClash(480, 0.7, false, 0);
          this.hud.pushCallout('【角力退步】各退半步重整架势！', '#ffb894', 1.0);
        }
      }
    }

    const role = ROLE_DEFS[this.roleId];
    const fwd = new THREE.Vector3(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    const right = new THREE.Vector3(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));
    const move = new THREE.Vector3();
    let isMovingFootwork = false;
    if (this.dodgeTimer > 0) this.dodgeTimer -= rawDt;

    if (this.isMounted) {
      // ═══ 100% DECOUPLED HORSE MOVEMENT (`horseYaw` independent of `playerYaw` & `[F]` target-lock!) ═══
      // Target-lock / mouse only turns your head & blade; WASD independently steers & rides Red Hare!
      const hSpec = WARHORSE_SPECS[this.horseId];
      const charging = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      const steer = (this.keys.has('KeyA') ? 1 : 0) - (this.keys.has('KeyD') ? 1 : 0);
      if (steer !== 0) {
        this.horseYaw += steer * hSpec.turnRate * (charging ? 0.78 : 1.05) * dt;
        while (this.horseYaw > Math.PI) this.horseYaw -= Math.PI * 2;
        while (this.horseYaw < -Math.PI) this.horseYaw += Math.PI * 2;
      }
      const horseFwd = new THREE.Vector3(-Math.sin(this.horseYaw), 0, -Math.cos(this.horseYaw));
      const wantSpd = this.keys.has('KeyW')
        ? (charging ? hSpec.chargeSpeed : hSpec.maxSpeed) * (this.army.speedBuffTimer > 0 ? 1.18 : 1.0)
        : this.keys.has('KeyS')
          ? -3.8
          : steer !== 0 && Math.abs(this.horseSpeed) < 3.6
            ? 3.6 // smooth gentle turning trot when tapping A/D from standstill
            : 0;
      const accel = wantSpd > this.horseSpeed ? hSpec.accel : hSpec.accel * 1.45;
      this.horseSpeed += THREE.MathUtils.clamp(wantSpd - this.horseSpeed, -accel * dt, accel * dt);
      this.playerPos.addScaledVector(horseFwd, this.horseSpeed * dt);
      isMovingFootwork = Math.abs(this.horseSpeed) > 0.6;

      // High-speed cavalry trample + Couched Lance / Drag-Blade jousting (`RMB` held at speed ≥ 9.8 m/s!)
      if (this.couchedHitCd > 0) this.couchedHitCd = Math.max(0, this.couchedHitCd - dt);
      const isCouchedNow = this.isRmbDown && this.horseSpeed >= 9.8 && !this.isHoldingCrossbow();
      if (isCouchedNow && this.couchedHitCd <= 0) {
        const lancePt = this.playerPos.clone().addScaledVector(horseFwd, 2.45);
        const swept = this.army.launchSoldiersInRadius('ally', lancePt, 2.35, 78 + this.horseSpeed * 4.5, 13.5, 6.2, false);
        if (swept > 0) {
          this.couchedHitCd = 0.16;
          this.kills += swept;
          this.bravery = Math.min(100, this.bravery + swept * 3.0);
          this.shakeAmp = Math.max(this.shakeAmp, 0.22);
          this.audio.playBodyImpact(true, true);
          this.fx.spawnSteelSparks(lancePt.clone().add(new THREE.Vector3(0, 1.2, 0)), horseFwd, 12, 1.0);
          const vCtx = this.buildVoiceContext();
          this.voice.onPlayerKillMilestone(this.kills, vCtx);
          this.voice.onPlayerAttackEffort(vCtx, 'charge');
        }
        // Check high-speed joust clash against enemy generals — +115% poise & massive mount damage (can UNHORSE bosses!)
        for (const fh of this.foeHeroes) {
          if (!fh.alive || fh.daisHoldY !== null) continue;
          const fd = Math.hypot(fh.pos.x - lancePt.x, fh.pos.z - lancePt.z);
          if (fd < (fh.isMounted ? 3.2 : 2.55)) {
            this.couchedHitCd = 0.72;
            const joustDmg = Math.round((56 + this.horseSpeed * 3.4) * (ROLE_DEFS[this.roleId].damageMult));
            const res = fh.receiveHit(joustDmg, fh.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 0.85, null, false);
            if (res.appliedDamage > 0) {
              const vCtx = this.buildVoiceContext();
              this.voice.onBossHeavyHit(fh.profile.id, res.appliedDamage, fh.maxHp, vCtx);
              this.voice.onPlayerAttackEffort(vCtx, 'charge');
            }
            const diffC = DIFFICULTY_SPECS[this.difficultyId];
            fh.fortitude = Math.max(0, fh.fortitude - diffC.couchedFortDmg);
            if (fh.isMounted) {
              fh.damageMount(diffC.couchedMountDmg + 35);
              // Inspiration #2: Cross-Stirrup Cavalry Clash Sonic Boom (双骑错镫)!
              if (this.cavalryBoomCd <= 0) {
                this.cavalryBoomCd = 2.4;
                this.audio.playCavalryClashBoom();
                this.audio.playHorseWhistleAndNeigh();
                this.triggerImpactSlowMo(0.18, 0.24, 0.088);
                this.fovPunch = -6.2;
                this.fx.spawnSteelSparks(fh.pos.clone().add(new THREE.Vector3(0, 1.6, 0)), horseFwd, 52, 1.75);
                this.hud.pushCallout(
                  `【双骑错镫！】雷霆交锋重创 ${fh.profile.nameZh} -${res.appliedDamage || joustDmg}！`,
                  '#ffeb96',
                  1.55
                );
              }
            }
            this.fx.spawnSteelSparks(fh.pos.clone().add(new THREE.Vector3(0, 1.45, 0)), horseFwd, 30, 1.35);
            this.fx.spawnClashRing(fh.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), true);
            this.audio.playArmorShatter();
            this.audio.playWarDrum(2, 0.55);
            this.hitstopTimer = Math.max(this.hitstopTimer, 0.065);
            this.shakeAmp = Math.max(this.shakeAmp, 0.40);
            this.hud.pushCallout(
              `【骑枪冲锋！】重创 ${fh.profile.nameZh} -${res.appliedDamage || joustDmg}（破防 +115%）`,
              '#ffe07a',
              1.6
            );
            break;
          }
        }
      }
      if (this.horseSpeed >= 8.2 && this.horseTrampleCd <= 0) {
        const hitPt = this.playerPos.clone().addScaledVector(horseFwd, 1.35);
        const trampled = this.army.launchSoldiersInRadius('ally', hitPt, 1.85, 22 + this.horseSpeed * 2.1, 8.5, 4.2, false);
        if (trampled > 0) {
          this.horseTrampleCd = 0.22;
          this.shakeAmp = Math.max(this.shakeAmp, 0.14);
          this.bravery = Math.min(100, this.bravery + trampled * 2.5);
          this.audio.playWarDrum(1, 0.28);
        }
      }
      // Subtle gentle gallop heave + sculpted 3D horse cockpit rotated to independent `horseYaw`!
      const speedRatio = Math.min(1, Math.abs(this.horseSpeed) / hSpec.chargeSpeed);
      this.horseHeaveOffset = Math.sin(this.simTime * (6.2 + speedRatio * 7.8)) * (0.015 + speedRatio * 0.068);
      if (this.horseRig) {
        this.horseRig.root.visible = true;
        // Eye-relative 1P cockpit rig perched cleanly below center crosshair, rotated to independent `horseYaw`!
        this.horseRig.root.position.set(
          this.playerPos.x,
          this.playerPos.y + this.playerEyeHeight + 0.72 + this.horseHeaveOffset * 0.45,
          this.playerPos.z
        );
        this.horseRig.root.rotation.set(0, this.horseYaw, 0);
        const hRes = this.horseRig.update(this.simTime, dt, Math.abs(this.horseSpeed), steer, charging);
        if (hRes.hoofBeat && Math.abs(this.horseSpeed) > 1.8) {
          this.audio.playHoofBeat(speedRatio);
        }
      }
    } else {
      this.horseSpeed = 0;
      this.horseHeaveOffset = 0;
      if (this.horseRig) this.horseRig.root.visible = false;
      if (this.keys.has('KeyW')) move.add(fwd);
      if (this.keys.has('KeyS')) move.sub(fwd);
      if (this.keys.has('KeyD')) move.add(right);
      if (this.keys.has('KeyA')) move.sub(right);
      isMovingFootwork = move.lengthSq() > 0.001;
      if (isMovingFootwork) {
        move.normalize();
        const spd =
          role.moveSpeed *
          (this.isCrouched ? 0.76 : 1.0) *
          (this.army.speedBuffTimer > 0 ? 1.28 : 1.0);
        this.playerPos.addScaledVector(move, spd * dt);
      }
    }
    this.playerPos.addScaledVector(this.playerVel, dt);
    this.playerVel.multiplyScalar(Math.exp(-8.8 * dt));

    // Keep clean fencing personal space with living heroes so models don't clip through your face
    for (const h of this.foeHeroes) {
      if (!h.alive) continue;
      const dx = this.playerPos.x - h.pos.x;
      const dz = this.playerPos.z - h.pos.z;
      const d = Math.hypot(dx, dz);
      const minD = h.isMounted ? 1.78 : 1.36;
      if (d < minD && d > 1e-4) {
        const push = (minD - d) * 0.88;
        this.playerPos.x += (dx / d) * push;
        this.playerPos.z += (dz / d) * push;
      }
    }

    // Clamp player smoothly against fortress walls, closed gate doors, solid dais & 3 stone steps!
    this.battlefield.clampEntityPos(this.playerPos, 0.72);
    const groundTargetY = this.battlefield.heightAt(this.playerPos.x, this.playerPos.z);
    if (Math.abs(groundTargetY - this.playerPos.y) > 2.2) {
      this.playerPos.y = groundTargetY;
    } else {
      this.playerPos.y = THREE.MathUtils.lerp(this.playerPos.y, groundTargetY, Math.min(1, rawDt * 20));
    }

    if (this.wallScrapeCd > 0) this.wallScrapeCd = Math.max(0, this.wallScrapeCd - rawDt);
    if (this.cavalryBoomCd > 0) this.cavalryBoomCd = Math.max(0, this.cavalryBoomCd - rawDt);

    // 5. High-Frequency 240Hz Sub-Stepped Zero-Spring Biomechanical Blade Physics!
    const spec = this.fpWeapon.spec;
    const isExhausted = this.stamina < 18;
    const fatigueMult = isExhausted ? 0.54 : 1.0;
    const overextend = this.playerCommitTimer > 0 ? 0.80 : 1.0;
    const effFeel: FeelParams = {
      ...this.feel,
      muscleTorqueScale: this.feel.muscleTorqueScale * overextend,
    };
    // v7.0 TRUE hitstop bite freeze (0.015x during hitstop so blade visibly locks inside meat/armor!)
    const prevImpale = this.blade.impaleTimer;
    const bladeDt =
      this.hitstopTimer > 0 ? rawDt * 0.015 : rawDt * Math.max(0.38, this.currentTimeScale);
    const subSteps = Math.max(1, Math.ceil(bladeDt / (1 / 240)));
    const subDt = bladeDt / subSteps;
    let totalWorkImpulse = 0;
    for (let i = 0; i < subSteps; i++) {
      totalWorkImpulse += stepBladeActuator(
        this.blade,
        spec,
        effFeel,
        this.isLmbDown && !this.isHoldingCrossbow(),
        this.isRmbDown && !this.isHoldingCrossbow(),
        subDt,
        fatigueMult
      );
    }

    const swingStamCost = totalWorkImpulse * 1.18;
    if (swingStamCost > 0.04) {
      this.stamina = Math.max(0, this.stamina - swingStamCost);
    } else {
      const regen = isMovingFootwork ? 18.0 : 26.0;
      this.stamina = Math.min(100, this.stamina + regen * rawDt);
    }

    // 6. Camera body-weight roll, shake, FOV impact punch & cinematic pitch follow!
    const b = this.blade;
    const swingRollTarget = THREE.MathUtils.clamp(-b.vel.x * 0.011, -0.038, 0.038);
    this.swingCamRoll = THREE.MathUtils.lerp(this.swingCamRoll, swingRollTarget, Math.min(1, rawDt * 14));
    this.cameraRoll = THREE.MathUtils.lerp(this.cameraRoll, 0, Math.min(1, rawDt * 10));
    this.fovPunch =
      this.fovPunch > 0
        ? Math.max(0, this.fovPunch - rawDt * 26)
        : Math.min(0, this.fovPunch + rawDt * 9);
    this.cineDolly = Math.max(0, this.cineDolly - rawDt * 1.35);
    this.shakeAmp = Math.max(0, this.shakeAmp - rawDt * 2.6);

      // Keep tight texel-snapped directional shadow frustum following the player across the 460m battlefield!
      this.battlefield.updateSunTarget(this.playerPos.x, this.playerPos.z);

      const horseFovAdd = this.isMounted ? Math.min(12.5, Math.max(0, this.horseSpeed) * 0.72) : 0;
    const targetFov = 64 + this.fovPunch + horseFovAdd;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 0.24);
      this.camera.updateProjectionMatrix();
    }

    const bob = isMovingFootwork
      ? Math.sin(this.simTime * 9.5) * 0.026
      : Math.sin(this.simTime * 1.8) * 0.006;
    const sx = (Math.random() - 0.5) * this.shakeAmp * 0.048;
    const sy = (Math.random() - 0.5) * this.shakeAmp * 0.048;
    const horseEyeBonus = this.isMounted ? 0.88 + this.horseHeaveOffset : 0;
    if (!this.qaCamOverride) {
      this.camera.position.set(
        this.playerPos.x - Math.sin(this.playerYaw) * this.cineDolly,
        this.playerPos.y + this.playerEyeHeight + horseEyeBonus + (this.isMounted ? 0 : bob) + this.cineDolly * 0.05,
        this.playerPos.z - Math.cos(this.playerYaw) * this.cineDolly
      );
      const pitchAuto = this.isHoldingCrossbow()
        ? this.playerPitch
        : THREE.MathUtils.clamp(
            b.pos.y * 0.072 - (1.66 - this.playerEyeHeight) * 0.06 + sy,
            -0.38,
            0.38
          );
      this.camera.rotation.set(pitchAuto, this.playerYaw + sx, this.cameraRoll + this.swingCamRoll, 'YXZ');
    }

    // 7. RESTORED ORTHONORMAL FORWARD-STRIKING EDGE-ALIGNED BLADE TRANSFORM (`makeBasis`)!
    // Your sword/guandao/halberd sweeps dynamically right across your vision with real edgeRoll twist!
    if (this.isHoldingCrossbow()) {
      this.fpPivot.position.set(0.22, -0.22, -0.46 + (this.crossbowCd > 0.24 ? 0.05 : 0));
      this.fpPivot.rotation.set(-Math.PI * 0.46, 0.04, 0);
    } else {
      const half = b.halfSwording;
      const thrustReach = half ? 0.62 : 0.54;
      const isFangtian = spec.id === 'fangtian';
      const baseZ = isFangtian ? -0.44 : -0.52;
      const thrustZ = baseZ - b.thrustPos * thrustReach;
      // High-frequency wrist/steel shock vibration on flesh bite, armor stop, & bone cleave!
      const vib = b.handVibAmp * (this.hitstopTimer > 0 ? 0.022 : 0.013);
      const vibT = performance.now() * 0.001;
      const vibX = vib > 0.0005 ? Math.sin(vibT * 118) * vib : 0;
      const vibY = vib > 0.0005 ? Math.cos(vibT * 143) * vib * 0.85 : 0;
      const vibZ = vib > 0.0005 ? Math.sin(vibT * 97) * vib * 0.6 : 0;
      const handX = (half ? 0.08 : isFangtian ? 0.13 : 0.16) + b.pos.x * 0.28 + vibX;
      const handY = (half ? -0.22 : isFangtian ? -0.24 : -0.27) + b.pos.y * 0.24 + vibY;
      this.fpPivot.position.set(handX, handY, thrustZ + vibZ);

      const spanX = half ? 0.56 : 0.76;
      const spanY = half ? 0.54 : 0.74;
      this.tmpTipDir
        .set(
          b.pos.x * spanX - (half ? 0.08 : 0),
          0.18 + b.pos.y * spanY,
          -(1.02 + b.thrustPos * 1.25)
        )
        .normalize();

      this.tmpEdgeDir.set(Math.cos(b.edgeRoll), Math.sin(b.edgeRoll), 0);
      this.tmpEdgeDir.addScaledVector(this.tmpTipDir, -this.tmpEdgeDir.dot(this.tmpTipDir));
      if (this.tmpEdgeDir.lengthSq() < 1e-5) {
        this.tmpEdgeDir.set(1, 0, 0).addScaledVector(this.tmpTipDir, -this.tmpTipDir.x);
      }
      this.tmpEdgeDir.normalize();
      this.tmpFlatDir.crossVectors(this.tmpEdgeDir, this.tmpTipDir).normalize();
      this.tmpSwordBasis.makeBasis(this.tmpEdgeDir, this.tmpTipDir, this.tmpFlatDir);
      this.fpPivot.quaternion.setFromRotationMatrix(this.tmpSwordBasis);
    }

    // Animate Off-Hand Iron Buckler / Han War Shield [E] punching forward into center guard!
    if (this.fpShield) {
      const bArc = Math.sin(this.bucklerAnim * Math.PI);
      this.fpShield.visible = !this.isHoldingCrossbow() && (!b.halfSwording || this.bucklerAnim > 0.02);
      this.fpShield.position.set(
        THREE.MathUtils.lerp(-0.42, -0.05, bArc),
        THREE.MathUtils.lerp(-0.34, -0.08, bArc),
        THREE.MathUtils.lerp(-0.42, -0.78, bArc)
      );
      this.fpShield.rotation.set(
        THREE.MathUtils.lerp(0.28, 0.02, bArc),
        THREE.MathUtils.lerp(0.56, 0.06, bArc),
        0
      );
    }

    this.fpWeapon.update(this.simTime, dt, b.tipSpeed);
    this.audio.updateSwingWhoosh(b.tipSpeed, spec.massKg, this.currentTimeScale);

    // 8. World-space blade segment & luminous ribbon trail (exact original threshold 2.4 m/s!)
    this.camera.updateMatrixWorld(true);
    this.fpWeapon.root.getWorldPosition(this.tmpBase);
    this.fpWeapon.bladeTipMarker.getWorldPosition(this.tmpTip);
    const activeBase = this.tmpBase.clone().lerp(this.tmpTip, spec.category === 'polearm' ? 0.14 : 0.04);
    this.tmpBase.copy(activeBase);
    if (b.isBroken) {
      this.tmpTip.lerpVectors(this.tmpBase, this.tmpTip, 0.42);
    }

    const swingDirW = this.hasPrevPlayerSeg
      ? this.tmpTip.clone().sub(this.prevPlayerTip)
      : new THREE.Vector3(0, 1, 0);
    if (swingDirW.lengthSq() > 1e-6) swingDirW.normalize();
    else swingDirW.set(0, 1, 0);

    const tipSpeed = b.tipSpeed;
    const trailInt = Math.min(0.95, Math.max(0, (tipSpeed - 2.4) * 0.16));
    const trailHex =
      this.riposteBonusTimer > 0
        ? 0xff4b3a
        : b.bloodCoat > 0.35
          ? 0xd01824
          : this.isLmbDown
            ? spec.powerTrailColor
            : spec.trailColor;
    this.bladeTrail.pushSample(this.tmpBase, this.tmpTip, trailInt, trailHex);

    // Automatic high-speed Chiburi blood-fling!
    if (b.bloodCoat > 0.28 && tipSpeed > 9.4 && this.clashCooldown <= 0 && this.chiburiCd <= 0) {
      this.chiburiCd = 0.32;
      this.fx.spawnBloodSpray(this.tmpTip, swingDirW, 14);
      this.battlefield.addBloodSplat(this.tmpTip.x + swingDirW.x * 0.65, this.tmpTip.z + swingDirW.z * 0.65, 0.6);
      const heavy = b.bloodCoat > 0.65;
      b.bloodCoat = Math.max(0, b.bloodCoat - 0.52);
      this.fpWeapon.setBloodLevel(b.bloodCoat);
      if (heavy) this.hud.pushCallout('【振血拭刃】 · 寒锋重现', '#ff9e9e', 0.8);
    }

    // Track whiff over-extension for authentic duel tension
    this.playerCommitTimer = Math.max(0, this.playerCommitTimer - dt);
    if (tipSpeed > 6.6) {
      if (!this.swingTracking) {
        this.swingTracking = true;
        this.swingPeakSpeed = 0;
        this.swingDidHit = false;
      }
      this.swingPeakSpeed = Math.max(this.swingPeakSpeed, tipSpeed);
    } else if (this.swingTracking && tipSpeed < 2.4) {
      this.swingTracking = false;
      if (!this.swingDidHit && this.swingPeakSpeed > 8.2 && inHeroDuelRange && activeBoss) {
        this.playerCommitTimer = 0.38;
        activeBoss.notifyPlayerWhiff();
      }
    }

    // Heartbeat below 34% HP
    if (this.hp > 0 && this.hp < this.maxHp * 0.34) {
      this.heartbeatTimer -= rawDt;
      if (this.heartbeatTimer <= 0) {
        this.heartbeatTimer = this.hp < this.maxHp * 0.18 ? 0.72 : 1.05;
        this.audio.playHeartbeat();
      }
    }

    const obs = {
      pos: this.playerPos,
      stanceX: b.pos.x,
      stanceY: b.pos.y,
      speed: tipSpeed,
      isThrusting: b.thrustPos > 0.32,
      isSwingingHorizontal: Math.abs(b.vel.x) > Math.abs(b.vel.y) * 1.4,
    };

    const flankMult = this.roleId === 'lancer' ? 1.38 : 1.0;
    const dashMult = this.dashMomentumTimer > 0 ? 1.24 : 1.0;
    const riposteMult = this.riposteBonusTimer > 0 ? 1.48 : 1.0;
    const brokenMult = b.isBroken ? 0.45 : 1.0;
    const cavalryKineticMult = this.isMounted ? 1.0 + Math.min(1.12, Math.max(0, this.horseSpeed) / 15.5) : 1.0;
    // Compress raw kineticEnergy (0.5 * m * v^2 can spike >2000J on fast mouse flicks!)
    // Soldiers still get sliced dramatically; Hero duels stay tense, skill-based & multi-phase!
    const sqrtKe = Math.sqrt(Math.max(0, b.kineticEnergy));
    const meleeDmg =
      (28 + Math.min(82, sqrtKe * 5.0) + (b.thrustPos > 0.34 ? 20 : 0)) *
      spec.cleaveMultiplier *
      role.damageMult *
      dashMult *
      riposteMult *
      cavalryKineticMult *
      brokenMult;
    const heroBaseDmg =
      Math.min(72, 16 + sqrtKe * 2.35 + (b.thrustPos > 0.34 ? 14 : 0)) *
      Math.min(1.22, spec.cleaveMultiplier * 0.92) *
      role.damageMult *
      dashMult *
      riposteMult *
      Math.min(1.55, cavalryKineticMult) *
      brokenMult;
    const apTotal = Math.min(
      1,
      spec.armorPiercing +
        (this.roleId === 'vanguard' ? 0.16 : 0) +
        (b.halfSwording && b.thrustPos > 0.25 ? 0.42 : 0)
    );

    // 9A. Physical Mid-Air Arrow Slicing & Reflection (物理劈箭 / 高速弹箭反杀!)
    if (!this.isHoldingCrossbow() && (tipSpeed > 3.2 || this.keys.has('KeyE') || this.bucklerParryWindow > 0)) {
      const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      const ar = this.army.sliceArrowsWithBlade(this.tmpBase, this.tmpTip, tipSpeed, camFwd);
      if (ar.sliced > 0 || ar.reflected > 0) {
        if (ar.hitPoint) {
          this.fx.spawnSteelSparks(ar.hitPoint, camFwd, ar.reflected > 0 ? 22 : 12, ar.reflected > 0 ? 1.2 : 0.85);
          this.fx.spawnClashRing(ar.hitPoint, ar.reflected > 0);
        }
        this.audio.playArrowDeflect(ar.reflected > 0);
        this.bravery = Math.min(100, this.bravery + ar.sliced * 6 + ar.reflected * 12);
        this.hud.pushCallout(
          ar.reflected > 0 ? '【弹箭反杀】火矢倒飞贯敌！(+12斗气)' : '【剑斩流矢】凌空劈箭！(+6斗气)',
          ar.reflected > 0 ? '#ffd86b' : '#b8eeff',
          0.95
        );
      }
    }

    // 9B. Physical 240Hz Blade vs. Destructible Props (crates, barricades, meat-bun jars, braziers, pillars) & Closed Gate!
    if (this.gateHitCooldown > 0) this.gateHitCooldown = Math.max(0, this.gateHitCooldown - dt);
    if (this.musouCd > 0) this.musouCd = Math.max(0, this.musouCd - dt);
    if (!this.isHoldingCrossbow() && (tipSpeed > 2.4 || b.thrustPos > 0.22)) {
      if (this.siegeFx) {
        const pRes = this.siegeFx.testBladeHitProps(this.tmpBase, this.tmpTip, Math.max(tipSpeed, 4.5), Math.max(24, meleeDmg * 0.72));
        if (pRes.brokenCount > 0 || pRes.hitPos) {
          this.swingDidHit = true;
          this.audio.playArmorShatter();
          this.shakeAmp = Math.max(this.shakeAmp, pRes.brokenCount > 0 ? 0.16 : 0.08);
          this.fx.spawnSteelSparks(pRes.hitPos ?? this.tmpTip, new THREE.Vector3(0, 1, 0), 9, 0.78);
          if (pRes.brokeJar) {
            this.hud.pushCallout('击碎陶罐！掉落热腾腾的【肉包】！', '#ffd88a', 1.15);
          }
        }
      }
      // Generous, ZERO-MISS blade-vs-closed-gate check so EVERY weapon (from short dagger to Guandao!) shatters the doors!
      const nearGateDoor =
        Math.abs(this.playerPos.x) < 5.0 &&
        (this.tmpTip.z <= this.battlefield.gateZ + 3.4 || this.playerPos.z <= this.battlefield.gateZ + 2.8) &&
        this.playerPos.z >= this.battlefield.gateZ - 2.0;
      if (!this.battlefield.gateOpen && this.gateHitCooldown <= 0 && nearGateDoor) {
        this.gateHitCooldown = 0.22;
        this.swingDidHit = true;
        const baseGateDmg = Math.max(32, Math.min(92, meleeDmg * 0.88));
        const gateDmg = this.army?.outnumberedMode ? baseGateDmg * 2.1 : baseGateDmg;
        const res = this.battlefield.damageGate(gateDmg);
        const hitPt = new THREE.Vector3(
          THREE.MathUtils.clamp(this.playerPos.x, -3.6, 3.6),
          Math.max(1.4, this.tmpTip.y),
          this.battlefield.gateZ + 0.1
        );
        this.fx.spawnSteelSparks(hitPt, new THREE.Vector3(0, 0.6, 1), 18, 1.15);
        this.siegeFx?.spawnDebrisBurst(hitPt.x, hitPt.y, hitPt.z, 0, 1, 9, 'gate', 7.2);
        this.audio.playArmorShatter();
        this.shakeAmp = Math.max(this.shakeAmp, 0.24);
        this.bravery = Math.min(100, this.bravery + 6);
        applyBladeClashImpulse(b, -Math.sign(b.vel.x || 1), 0.3, 2.2, 0.16);
        if (res.breached) {
          this.onFortressGateBreached();
        } else {
          const pct = Math.max(1, Math.round((this.battlefield.gateHp / this.battlefield.gateMaxHp) * 100));
          this.hud.pushCallout(`重劈城门！耐久剩余 ${pct}%`, '#ffd27a', 0.85);
        }
      }
    }

    // 9. v7.0 Visceral Ancient-Warfare Melee Impact (Stop-on-Hit / Flesh Bite & Release / Spear Impale / Dismemberment / Wall Scrape!)
    const wCat: 'spear' | 'axe' | 'polearm' | 'sword' =
      spec.id === 'silver_spear' || spec.id === 'serpent_spear'
        ? 'spear'
        : spec.id === 'war_axe'
          ? 'axe'
          : spec.category === 'polearm'
            ? 'polearm'
            : 'sword';
    const isThrustStrike = b.thrustPos > 0.34 || b.thrustVel > 1.8;
    const isFlatSlap = !isThrustStrike && b.edgeAlignment < 0.54 && wCat !== 'spear' && tipSpeed >= 3.2;
    const massStopBase = THREE.MathUtils.clamp(0.018 + spec.massKg * 0.011, 0.022, 0.062);

    // Release queued spear bloody extraction yank spray once impale pin ends!
    if (prevImpale > 0 && b.impaleTimer <= 0 && this.pendingSpearYankPos) {
      const pullDir = this.playerPos.clone().sub(this.pendingSpearYankPos).normalize();
      this.blood.spawnSpray(this.pendingSpearYankPos, pullDir, 16, 4.6);
      this.audio.playSpearYank();
      this.pendingSpearYankPos = null;
    }

    // Inspiration #3A: Long-weapon brick wall scrape sparks (makes [X] Half-Swording & short blades matter in archways!)
    if (!this.isHoldingCrossbow() && this.wallScrapeCd <= 0 && tipSpeed >= 5.0 && this.battlefield.testBladeWallHit(this.tmpTip)) {
      this.wallScrapeCd = 0.34;
      this.fx.spawnSteelSparks(this.tmpTip, new THREE.Vector3(0, 0.6, 0), 18, 0.95);
      this.audio.playWallScrape(Math.min(1.2, tipSpeed / 9.0));
      applyBladeStopOnHit(b, Math.min(3.4, 1.6 + tipSpeed * 0.14), 0.14, 0.78);
      this.shakeAmp = Math.max(this.shakeAmp, 0.16);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.024);
      if (spec.category === 'polearm' && !b.halfSwording) {
        this.hud.pushCallout('【擦墙磕刃】狭窄门洞可按 [X] 短握半剑！', '#e6cf9c', 0.95);
      }
    }

    if (!this.isHoldingCrossbow()) {
      const effMeleeDmg = isFlatSlap ? meleeDmg * 0.58 : meleeDmg;
      const soldierHits = this.army.testPlayerBladeHit(
        this.tmpBase,
        this.tmpTip,
        Math.max(tipSpeed, b.thrustPos > 0.32 ? 4.8 : 0),
        effMeleeDmg,
        isFlatSlap ? apTotal * 0.45 : apTotal,
        this.playerPos,
        swingDirW,
        flankMult
      );
      if (soldierHits.length > 0) {
        this.swingDidHit = true;
        const firstPt = soldierHits[0].point;
        const killedHits = soldierHits.filter((h) => h.killed);
        const killedAny = killedHits.length > 0;
        const shielded = soldierHits.every((h) => h.blockedByShield);
        const heavyArmorDent = !killedAny && soldierHits.every((h) => h.isHeavyArmor) && tipSpeed < 8.2 && !this.isLmbDown;
        const cutRollSign = b.vel.x !== 0 ? Math.sign(b.vel.x) : 1;

        if (!isFlatSlap && !shielded) {
          b.bloodCoat = Math.min(1, b.bloodCoat + soldierHits.length * (killedAny ? 0.24 : 0.14));
          this.fpWeapon.setBloodLevel(b.bloodCoat);
          if (killedAny || tipSpeed >= 6.8 || this.isLmbDown) {
            this.voice.onPlayerAttackEffort(this.buildVoiceContext(), 'hit');
          }
        }

        if (shielded) {
          // Solid shield arrest — stops dead, never clips through!
          this.audio.playBucklerParry();
          applyBladeStopOnHit(b, 3.0, 0.14, 0.72);
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.028);
          this.shakeAmp = Math.max(this.shakeAmp, 0.20);
        } else if (isFlatSlap) {
          // Inspiration #1: Flat-blade / blade-back heavy slap thwack!
          this.audio.playFlatBladeSlap(spec.massKg > 2.4);
          this.fx.spawnSteelSparks(firstPt, new THREE.Vector3(0, 0.5, 0), 7, 0.65);
          applyBladeStopOnHit(b, 2.2, 0.11, 0.58);
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.022);
          this.shakeAmp = Math.max(this.shakeAmp, 0.15);
          this.cameraRoll += cutRollSign * 0.014;
        } else if (killedAny) {
          // Lethal Flesh Bite & Release (viscous bite -> burst cleanly through the corpse!)
          const dragF = wCat === 'axe' || wCat === 'polearm' ? 0.42 : wCat === 'spear' ? 0.34 : 0.52;
          if (wCat === 'spear' && isThrustStrike) {
            applyBladeImpalePin(b, 0.056, 0.88);
            this.pendingSpearYankPos = firstPt.clone();
          } else {
            applyBladeFleshBite(b, dragF, 0.048 + spec.massKg * 0.008, 0.85);
          }
          this.hitstopTimer = Math.max(this.hitstopTimer, massStopBase * (killedHits.length >= 2 ? 1.28 : 1.12));
          this.triggerImpactSlowMo(0.065, 0.54, massStopBase * 0.95);
          this.shakeAmp = Math.max(this.shakeAmp, 0.26 + Math.min(0.18, spec.massKg * 0.04));
          this.fovPunch = Math.min(this.fovPunch, -(1.8 + spec.massKg * 0.55));
          this.cameraRoll += cutRollSign * 0.024;

          // Gritty ancient-warfare ballistic dismemberment on strong true-edge lethal cuts!
          const canSever =
            wCat !== 'spear' &&
            (tipSpeed >= 6.4 || this.isLmbDown || spec.massKg >= 2.8 || killedHits.length >= 2);
          let severed = false;
          for (let ki = 0; ki < killedHits.length && ki < 2; ki++) {
            const kh = killedHits[ki];
            this.blood.spawnSpray(kh.point, swingDirW, 18, 5.4);
            this.battlefield.addBloodSplat(kh.point.x, kh.point.z, 0.78);
            if (canSever && Math.random() < (spec.massKg >= 2.8 || this.isLmbDown ? 0.68 : 0.44)) {
              const mode: 'decap' | 'limb' | 'cleave' =
                Math.abs(b.swingDir.y) < 0.42 && kh.point.y - this.playerPos.y > 1.05
                  ? 'decap'
                  : spec.massKg >= 2.8 && Math.random() < 0.45
                    ? 'cleave'
                    : 'limb';
              this.siegeFx?.spawnDismemberBurst(kh.point.x, kh.point.y, kh.point.z, swingDirW.x, swingDirW.z, mode);
              this.dismemberCount++;
              severed = true;
            }
          }
          if (severed) {
            this.audio.playBoneCleave(Math.abs(b.swingDir.y) < 0.42);
          } else {
            this.audio.playBodyImpact(false, true, wCat);
          }
        } else if (heavyArmorDent) {
          // Non-lethal hit vs iron plate -> TRUE Stop-on-Hit (no phasing through armor!)
          this.audio.playBodyImpact(true, spec.massKg >= 2.4, wCat);
          this.fx.spawnSteelSparks(firstPt, new THREE.Vector3(0, 0.6, 0), 10, 0.78);
          applyBladeStopOnHit(b, 2.0 + spec.massKg * 0.25, 0.11, 0.68);
          this.hitstopTimer = Math.max(this.hitstopTimer, massStopBase * 0.78);
          this.shakeAmp = Math.max(this.shakeAmp, 0.18);
          this.cameraRoll += cutRollSign * 0.016;
        } else {
          // Non-lethal flesh cut -> real viscous meat bite + weight hitstop!
          if (wCat === 'spear' && isThrustStrike) {
            applyBladeImpalePin(b, 0.052, 0.76);
            this.pendingSpearYankPos = firstPt.clone();
          } else {
            applyBladeFleshBite(b, 0.30, 0.052, 0.66);
          }
          this.audio.playBodyImpact(false, effMeleeDmg > 38, wCat);
          this.hitstopTimer = Math.max(this.hitstopTimer, massStopBase * 0.72);
          this.shakeAmp = Math.max(this.shakeAmp, 0.17);
          this.fovPunch = -1.4;
          this.cameraRoll += cutRollSign * 0.018;
        }
      }
    }

    // 10. Swept Blade-vs-Blade Active Parry & Hero Combat Interactions!
    for (const h of this.foeHeroes) {
      if (!h.alive) continue;
      const distToHero = h.pos.distanceTo(this.playerPos);
      if (distToHero > 4.8) {
        h.recordPrevWeaponSegment();
        continue;
      }
      if (this.isHoldingCrossbow()) {
        h.recordPrevWeaponSegment();
        continue;
      }

      // 10A. Active [E] Buckler Flash Parry Window (strict frontal cone + respects unblockables on 铁血/修罗!)
      const strictP = this.difficultyId !== 'musou';
      const toHx = h.pos.x - this.playerPos.x;
      const toHz = h.pos.z - this.playerPos.z;
      const hLen = Math.hypot(toHx, toHz) || 1;
      const hDot = (-Math.sin(this.playerYaw) * toHx - Math.cos(this.playerYaw) * toHz) / hLen;
      if (this.bucklerParryWindow > 0 && (!strictP || hDot >= 0.30) && h.isParryableTelegraph(strictP) && distToHero < 3.25) {
        this.executeBucklerFlashParry(h);
        h.recordPrevWeaponSegment();
        continue;
      }

      // 10B. Tunneling-free Swept Blade-vs-Blade Segment Intersection (`now` + `mid-frame swept`)!
      const foeSeg = h.getWeaponSegment();
      const nowHit = closestSegmentPair3D(this.tmpBase, this.tmpTip, foeSeg.base, foeSeg.tip);
      const midPB = this.hasPrevPlayerSeg ? this.prevPlayerBase.clone().lerp(this.tmpBase, 0.5) : this.tmpBase;
      const midPT = this.hasPrevPlayerSeg ? this.prevPlayerTip.clone().lerp(this.tmpTip, 0.5) : this.tmpTip;
      const midEB = h.hasPrevSeg ? h.prevBaseWorld.clone().lerp(foeSeg.base, 0.5) : foeSeg.base;
      const midET = h.hasPrevSeg ? h.prevTipWorld.clone().lerp(foeSeg.tip, 0.5) : foeSeg.tip;
      const sweptHit = closestSegmentPair3D(midPB, midPT, midEB, midET);
      const bestHit = sweptHit.distance < nowHit.distance ? sweptHit : nowHit;

      const enemySwinging = h.isParryableTelegraph(strictP);
      const clashRad = (b.halfSwording ? 0.28 : 0.24) + (enemySwinging ? 0.14 : 0);

      if (bestHit.distance < clashRad && this.clashCooldown <= 0 && (enemySwinging || tipSpeed > 3.2)) {
        this.clashCooldown = 0.20;
        this.swingDidHit = true;
        const cp = new THREE.Vector3(bestHit.midpoint.x, bestHit.midpoint.y, bestHit.midpoint.z);
        const forteAdv = bestHit.sA < (b.halfSwording ? 0.68 : 0.54) ? 1.28 : 0.88;
        const activeParry = tipSpeed > 3.2 && enemySwinging;
        const relSpd = tipSpeed + (h.state === 'strike' ? 11.5 : 5.0);
        const clashIntensity = THREE.MathUtils.clamp(relSpd / 14.0, 0.45, 1.5);
        const reboundX = b.vel.x !== 0 ? -Math.sign(b.vel.x) : 1;
        const reboundY = b.vel.y !== 0 ? -Math.sign(b.vel.y) : 0.45;

        this.clashFlashLight.position.copy(cp);
        this.clashFlashLight.intensity = activeParry ? 18 : 10;
        this.fx.spawnSteelSparks(cp, new THREE.Vector3(0, 0.8, 0), activeParry ? 38 + this.parryStreak * 5 : 22, activeParry ? 1.28 : 0.95);
        this.fx.spawnClashRing(cp, activeParry);
        // FIXED: playSteelClash(ringBaseHz, intensity, isActiveParry, parryStreak)!
        this.audio.playSteelClash(spec.ringFreqHz, clashIntensity, activeParry, this.parryStreak);
        applyBladeClashImpulse(b, reboundX, reboundY, activeParry ? 3.8 : 5.4, activeParry ? 0.14 : 0.25);

        // Durability exchange (forte advantage reduces wear!)
        if (!b.isBroken) {
          const myWear = (activeParry ? 3.2 : 11.0) * (bestHit.sA > 0.7 ? 1.35 : 0.72) * this.feel.swordBreakRate;
          b.durability = Math.max(0, b.durability - myWear);
          if (b.durability <= 0) this.breakPlayerBlade();
        }

        if (activeParry) {
          this.playerHitInvuln = 0.36;
          this.parries++;
          this.parryStreak++;
          this.parryStreakDecayTimer = 6.8;
          this.riposteBonusTimer = Math.max(this.riposteBonusTimer, 1.15);
          this.stamina = Math.min(100, this.stamina + 28);
          this.bravery = Math.min(100, this.bravery + 18);
          const staggered = h.onParriedByPlayer(true, Math.round(22 * spec.breakPower * forteAdv));
          this.voice.onPlayerParry(h.profile.id, this.parryStreak, this.buildVoiceContext());
          this.hud.flashParry();
          this.triggerImpactSlowMo(0.28, this.feel.clashSlowMoScale, spec.hitstopBase * 0.65);
          this.shakeAmp = 0.48;
          this.fovPunch = 4.4;
          this.cameraRoll = reboundX * 0.036;
          this.hud.pushCallout(
            h.state === 'broken'
              ? `【破防】迎刃弹反击碎外功！${h.profile.nameZh}破防 · 处决！`
              : staggered
                ? this.parryStreak >= 2
                  ? `【连环真弹反】 ×${this.parryStreak} · 破势硬直！(+28体力)`
                  : '【迎刃真弹反】(+28体力 · 红光处决暴击窗！)'
                : '【弹开来刃】乘势连环弹反！',
            '#ffe699',
            1.15
          );
        } else if (enemySwinging) {
          this.playerHitInvuln = 0.25;
          h.onParriedByPlayer(false, 9);
          this.stamina = Math.max(0, this.stamina - 14);
          this.shakeAmp = 0.28;
          this.triggerImpactSlowMo(0.10, 0.45, 0.024);
          this.hud.pushCallout('【剑身格挡】 (-14体力 · 迎刃挥砍或按 [E] 盾反破势！)', '#e8d8b0', 0.9);
        } else {
          // Neutral steel bind spark!
          this.shakeAmp = 0.16;
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.02);
        }
        h.recordPrevWeaponSegment();
        continue;
      }

      // 10C. Player Blade Hitting Hero Body — Tunneling-free Swept Segment-vs-Capsule + Crouch Viper Pierce!
      if (tipSpeed > 2.8 || b.thrustPos > 0.26) {
        // Emergent technique: Crouch-Lunge Low Viper Pierce bypasses heavy lamellar!
        const groinPt = new THREE.Vector3(h.pos.x, h.pos.y + 0.88, h.pos.z);
        const isViperPierce =
          (this.isCrouched || this.tmpTip.y < h.pos.y + 1.02) &&
          (b.thrustPos > 0.24 || this.isRmbDown || tipSpeed > 4.6) &&
          this.tmpTip.distanceTo(groinPt) < 0.86;

        const heroBot = new THREE.Vector3(h.pos.x, h.pos.y + 0.42, h.pos.z);
        const heroTop = new THREE.Vector3(h.pos.x, h.pos.y + 1.86, h.pos.z);
        const bodyNow = closestSegmentPair3D(this.tmpBase, this.tmpTip, heroBot, heroTop);
        const bodyMid = closestSegmentPair3D(midPB, midPT, heroBot, heroTop);
        const bestBody = bodyMid.distance < bodyNow.distance ? bodyMid : bodyNow;
        const near = isViperPierce
          ? groinPt
          : new THREE.Vector3(bestBody.midpoint.x, bestBody.midpoint.y, bestBody.midpoint.z);

        if (isViperPierce || bestBody.distance < 0.72) {
          // Inspiration #3B: High-ground potential energy bonus when cutting down from solid dais / slope!
          const highGround = this.playerPos.y > h.pos.y + 0.42;
          const hgMult = highGround ? 1.18 : 1.0;
          const slapMult = isFlatSlap ? 0.62 : 1.0;
          const hitDmg = (isViperPierce ? heroBaseDmg * 1.32 : heroBaseDmg) * hgMult * slapMult;
          const hitAp = isViperPierce ? 0.96 : isFlatSlap ? apTotal * 0.5 : apTotal + (highGround ? 0.10 : 0);
          const res = h.receiveHit(hitDmg, near, hitAp, obs, false, swingDirW);
          if (res.parriedByHero) {
            this.swingDidHit = true;
            this.clashFlashLight.position.copy(near);
            this.clashFlashLight.intensity = 12;
            this.fx.spawnSteelSparks(near, new THREE.Vector3(0, 0.8, 0), 26, 1.12);
            this.fx.spawnClashRing(near, false);
            this.audio.playSteelClash(spec.ringFreqHz * 0.92, 1.08, false, 0);
            applyBladeClashImpulse(b, -Math.sign(b.vel.x || 1), 0.5, 4.8, 0.24);
            this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);
            this.shakeAmp = 0.36;
            this.hud.pushCallout(`【识破】${h.profile.nameZh} 识破架开 · 准备反刺！`, '#ff9c6e', 0.95);
            this.voice.onBossGuard(h.profile.id, this.buildVoiceContext());
          } else if (res.appliedDamage > 0) {
            this.swingDidHit = true;
            const vCtx = this.buildVoiceContext();
            this.voice.onBossHeavyHit(h.profile.id, res.appliedDamage, h.maxHp, vCtx);
            if (res.appliedDamage >= 26 || this.isLmbDown) {
              this.voice.onPlayerAttackEffort(vCtx, 'hit');
            }
            const wasRiposte = this.riposteBonusTimer > 0;
            this.riposteBonusTimer = 0;
            const cutRollSign = b.vel.x !== 0 ? Math.sign(b.vel.x) : 1;
            const heavyCut = res.appliedDamage > 34 || wasRiposte || this.isLmbDown || isViperPierce;

            if (isFlatSlap) {
              this.audio.playFlatBladeSlap(spec.massKg > 2.2);
              this.fx.spawnSteelSparks(near, new THREE.Vector3(0, 0.7, 0), 10, 0.8);
              applyBladeStopOnHit(b, 2.8, 0.14, 0.78);
              this.hitstopTimer = Math.max(this.hitstopTimer, massStopBase * 0.88);
              this.hud.pushCallout(`【刀背拍击】-${Math.round(res.appliedDamage)}（顺势正刃伤害更高）`, '#e2d4b8', 0.75);
            } else {
              b.bloodCoat = Math.min(1, b.bloodCoat + (isViperPierce ? 0.42 : 0.24));
              this.fpWeapon.setBloodLevel(b.bloodCoat);
              this.blood.spawnSpray(near, swingDirW, isViperPierce || wasRiposte ? 30 : 18, 5.6);
              this.fx.spawnBloodSpray(near, swingDirW, isViperPierce || wasRiposte ? 20 : 12);
              this.battlefield.addBloodSplat(h.pos.x, h.pos.z, wasRiposte ? 1.05 : 0.72);
              this.bravery = Math.min(100, this.bravery + 10);

              // Physical Stop-on-Hit (armored non-lethal slash) vs Impale Pin (spear thrust) vs Deep Flesh Bite!
              const plateStillOn = h.fortitude > h.maxFortitude * 0.35;
              if (wCat === 'spear' && isThrustStrike) {
                applyBladeImpalePin(b, 0.068, 0.95);
                this.pendingSpearYankPos = near.clone();
                this.audio.playBodyImpact(false, heavyCut, 'spear');
              } else if (!res.killed && !res.brokeFortitude && !wasRiposte && plateStillOn && !this.isLmbDown) {
                // Bite & arrest right against enemy general's Han lamellar armor (ZERO ghost pass-through!)
                applyBladeStopOnHit(b, 2.3 + Math.min(1.4, spec.massKg * 0.32), 0.13, 0.88);
                this.fx.spawnSteelSparks(near, swingDirW.clone().negate(), 12, 0.85);
                this.audio.playBodyImpact(true, heavyCut, wCat);
              } else {
                // Heavy cleave / power grip / broken fortitude -> thick viscous meat bite & tear-through!
                applyBladeFleshBite(b, 0.24, 0.068 + spec.massKg * 0.009, 1.0);
                this.audio.playBodyImpact(false, heavyCut, wCat);
              }
            }

            // Mounted-vs-Mounted Cross-Stirrup Clash Sonic Boom on fast slashing pass!
            if (this.isMounted && this.horseSpeed >= 9.0 && h.isMounted && this.cavalryBoomCd <= 0) {
              this.cavalryBoomCd = 2.6;
              this.audio.playCavalryClashBoom();
              this.fx.spawnSteelSparks(near, new THREE.Vector3(0, 1, 0), 46, 1.65);
              h.damageMount(68);
              this.triggerImpactSlowMo(0.16, 0.26, 0.082);
              this.hud.pushCallout(`【双骑错镫】高速交锋震伤 ${h.profile.nameZh} 坐骑！`, '#ffe896', 1.35);
            }

            this.shakeAmp = Math.max(this.shakeAmp, wasRiposte ? 0.50 : heavyCut ? 0.34 : 0.24);
            this.fovPunch = wasRiposte ? -5.5 : heavyCut ? -3.2 : -1.8;
            this.cameraRoll += cutRollSign * (heavyCut ? 0.032 : 0.020);
            if (wasRiposte) this.cineDolly = 0.28;
            if (highGround && !res.killed && !wasRiposte) {
              h.fortitude = Math.max(0, h.fortitude - 10);
              this.hud.pushCallout(`【居高临下】重压斩 -${Math.round(res.appliedDamage)}！`, '#ffe29c', 0.85);
            }

            if (res.killed) {
              this.audio.playBoneCleave(true);
              this.siegeFx?.spawnDismemberBurst(near.x, near.y, near.z, swingDirW.x, swingDirW.z, 'decap');
              this.dismemberCount++;
              this.triggerImpactSlowMo(0.55, 0.10, 0.078);
              this.cineDolly = 0.48;
              this.fovPunch = -7.0;
              this.hud.pushCallout(`【斩将断首】击破敌将 ${h.profile.nameZh}！三军震骇！`, '#ffe48a', 2.4);
            } else if (res.brokeFortitude) {
              this.riposteBonusTimer = 1.75;
              this.triggerImpactSlowMo(0.32, this.feel.clashSlowMoScale, 0.072);
              this.hud.pushCallout('【破防】外功崩碎 · 红光处决良机！', '#6ef5b0', 1.45);
            } else if (isViperPierce) {
              this.triggerImpactSlowMo(0.22, 0.16, 0.046);
              this.hud.pushCallout(`【潜身破隙刺】绕甲重创 -${Math.round(res.appliedDamage)}`, '#ff9980', 1.15);
            } else if (wasRiposte) {
              this.triggerImpactSlowMo(0.24, 0.14, 0.056);
              this.hud.pushCallout(`【红光处决】-${Math.round(res.appliedDamage)}`, '#ff7a62', 1.1);
            } else {
              this.hitstopTimer = Math.max(this.hitstopTimer, massStopBase * (heavyCut ? 1.15 : 0.92));
            }
          }
        }
      }

      h.recordPrevWeaponSegment();
    }

    this.prevPlayerBase.copy(this.tmpBase);
    this.prevPlayerTip.copy(this.tmpTip);
    this.hasPrevPlayerSeg = true;

    // 10B. Real-time GPU grass bend/trample physics (player horse + decaying elastic hoof wake + 4 nearest generals + blade air ripple!)
    {
      const tr = GRASS_INTERACT_UNIFORM.uTramplers.value;
      const pRad = this.isMounted ? 2.95 : 1.65;
      const pStr = this.isMounted ? 1.25 : 0.96;
      tr[0].set(this.playerPos.x, this.playerPos.z, pRad, pStr);

      // Decay elastic wake footprints behind player / galloping warhorse so flattened grass springs back naturally!
      const wakeDecay = Math.exp(-rawDt * 0.68);
      for (let i = 0; i < 3; i++) {
        this.grassWake[i].s *= wakeDecay;
        if (this.grassWake[i].s < 0.02) this.grassWake[i].s = 0;
      }
      this.grassWakeTimer += rawDt;
      const movedSq =
        (this.playerPos.x - this.grassWakeLastX) ** 2 +
        (this.playerPos.z - this.grassWakeLastZ) ** 2;
      if (this.grassWakeTimer >= (this.isMounted ? 0.18 : 0.30) && movedSq > (this.isMounted ? 3.2 : 1.4)) {
        const w = this.grassWake[this.grassWakeIdx];
        w.x = this.grassWakeLastX > 5000 ? this.playerPos.x : this.grassWakeLastX;
        w.z = this.grassWakeLastZ > 5000 ? this.playerPos.z : this.grassWakeLastZ;
        w.r = this.isMounted ? 2.65 : 1.45;
        w.s = this.isMounted ? 1.05 : 0.78;
        this.grassWakeIdx = (this.grassWakeIdx + 1) % 3;
        this.grassWakeLastX = this.playerPos.x;
        this.grassWakeLastZ = this.playerPos.z;
        this.grassWakeTimer = 0;
      } else if (this.grassWakeLastX > 5000) {
        this.grassWakeLastX = this.playerPos.x;
        this.grassWakeLastZ = this.playerPos.z;
      }
      for (let i = 0; i < 3; i++) {
        const w = this.grassWake[i];
        tr[1 + i].set(w.x, w.z, w.r, w.s);
      }

      // 4 nearest live generals (enemy & ally) + their warhorses crush grass as they charge!
      let slot = 4;
      const px = this.playerPos.x;
      const pz = this.playerPos.z;
      const heroPool = [...this.foeHeroes, ...this.allyHeroes];
      heroPool.sort((a, b) => {
        const da = (a.pos.x - px) ** 2 + (a.pos.z - pz) ** 2;
        const db = (b.pos.x - px) ** 2 + (b.pos.z - pz) ** 2;
        return da - db;
      });
      for (const h of heroPool) {
        if (slot >= 8) break;
        if (!h.alive) continue;
        tr[slot++].set(h.pos.x, h.pos.z, h.isMounted ? 2.75 : 1.55, h.isMounted ? 1.15 : 0.88);
      }
      while (slot < 8) tr[slot++].set(9999, 9999, 1.5, 0);

      // Weapon swing air-pressure gust ripples nearby grass along blade motion!
      const bg = GRASS_INTERACT_UNIFORM.uBladeGust.value;
      if (!this.isHoldingCrossbow() && tipSpeed > 4.8 && this.tmpTip.y - this.playerPos.y < 2.2) {
        const gAmp = Math.min(1.35, (tipSpeed - 4.2) * 0.16);
        bg.set(this.tmpTip.x, this.tmpTip.z, swingDirW.x * gAmp, swingDirW.z * gAmp);
      } else {
        const gDecay = Math.exp(-rawDt * 8.5);
        bg.z *= gDecay;
        bg.w *= gDecay;
      }
    }

    const mainBoss = this.foeHeroes.find((h) => h.alive) ?? this.foeHeroes[0];
    const mainAlly = this.allyHeroes.find((h) => h.alive) ?? null;
    this.army.update(
      dt,
      this.playerPos,
      role.commandBonusRadius,
      mainBoss ? mainBoss.pos : new THREE.Vector3(0, 0, -20),
      mainAlly ? mainAlly.pos : null,
      this.isDueling
    );

    const histRearGuard = Boolean(BATTLE_DEFS[this.battleId].omitAllyLeadNpc) && this.deployMode === 'normal';
    for (const h of this.allyHeroes) {
      if (histRearGuard) {
        // Zhang Fei holds the southern bridgehead at z=78 — fights only enemies breaching within 28m!
        const nearThreat = this.army.findNearestEnemy('ally', 0, 78, 28);
        const nearFoeHero =
          this.foeHeroes.find((f) => f.alive && f !== this.duelTarget && Math.hypot(f.pos.x, f.pos.z - 78) < 28) ?? null;
        h.holdAtPost = !nearThreat && !nearFoeHero;
        h.update(this.simTime, dt, obs, nearThreat, nearFoeHero, false, true);
      } else {
        const targetSoldier = this.army.findNearestEnemy('ally', h.pos.x, h.pos.z, 55);
        const targetHero = this.foeHeroes.find((f) => f.alive && f !== this.duelTarget) ?? null;
        h.update(this.simTime, dt, obs, targetSoldier, targetHero, false, true);
      }
    }
    this.siegeFx?.hideAllTelegraphs();
    for (const h of this.foeHeroes) {
      const targetSoldier = this.army.findNearestEnemy('foe', h.pos.x, h.pos.z, 55);
      const targetHero = this.allyHeroes.find((a) => a.alive) ?? null;
      h.update(this.simTime, dt, obs, targetSoldier, targetHero, this.isDueling && this.duelTarget === h, true);
    }

    // Restrained, priority-queued battle voiceover director (refreshes nearby-foe count at ~2.2 Hz)
    this.voiceNearTimer -= rawDt;
    if (this.voiceNearTimer <= 0) {
      this.voiceNearTimer = 0.45;
      this.cachedNearbyFoes = this.army.countFoesNear(this.playerPos.x, this.playerPos.z, 11.0);
    }
    const xhdHero = this.foeHeroes.find((f) => f.profile.id === 'xiahoudun' && f.alive);
    const xcHero = this.foeHeroes.find((f) => f.profile.id === 'xuchu' && f.alive);
    this.voice.update(
      rawDt,
      this.buildVoiceContext(),
      this.cachedNearbyFoes,
      xhdHero ? xhdHero.hp / Math.max(1, xhdHero.maxHp) : null,
      xcHero ? xcHero.hp / Math.max(1, xcHero.maxHp) : null
    );

    // Step ballistic destruction debris, healing meat buns (肉包), cracked craters & travelling 3D crescent waves!
    if (this.siegeFx) {
      this.siegeFx.update(
        dt,
        this.simTime,
        this.playerPos,
        () => {
          const healAmt = 36;
          this.hp = Math.min(this.maxHp, this.hp + healAmt);
          this.stamina = Math.min(100, this.stamina + 28);
          this.hud.pushCallout(`拾取肉包！气血 +${healAmt}`, '#70f5b5', 1.25);
          this.audio.playWarDrum(1, 0.2);
        },
        (w) => {
          const wPos = new THREE.Vector3(w.x, w.y, w.z);
          const wRad = w.width * 0.72;
          const byPlayer = w.sourceHeroId === 'player';
          // Travelling crescent wave shatters props, batters closed city gate, launches soldiers & cleaves heroes!
          this.siegeFx?.damagePropsInRadius(w.x, w.z, wRad, 68, 10.5);
          if (
            w.side === 'ally' &&
            this.battlefield &&
            !this.battlefield.gateOpen &&
            Math.abs(w.x) < 5.4 &&
            Math.abs(w.z - this.battlefield.gateZ) < 2.2
          ) {
            const gRes = this.battlefield.damageGate(w.damage * 0.78);
            this.siegeFx?.spawnDebrisBurst(w.x, 1.8, this.battlefield.gateZ + 0.4, 0, 1, 10, 'gate', 7.8);
            w.alive = false;
            if (gRes.breached) this.onFortressGateBreached();
            return;
          }
          if (this.army) {
            this.army.launchSoldiersInRadius(w.side, wPos, wRad, w.damage * 1.15, 11.5, 6.8, byPlayer);
          }
          if (w.side === 'foe') {
            if (!w.hitPlayer && Math.hypot(this.playerPos.x - w.x, this.playerPos.z - w.z) < wRad * 0.85) {
              w.hitPlayer = true;
              this.damagePlayer(w.damage * 0.82, wPos, false, w.unblockable);
            }
          } else {
            for (const fh of this.foeHeroes) {
              if (!fh.alive || w.hitHeroIds.has(fh.profile.id)) continue;
              if (Math.hypot(fh.pos.x - w.x, fh.pos.z - w.z) < wRad * 0.92) {
                w.hitHeroIds.add(fh.profile.id);
                fh.receiveHit(w.damage * 0.95, new THREE.Vector3(fh.pos.x, fh.pos.y + 1.2, fh.pos.z), 0.75, obs, false);
                this.fx.spawnSteelSparks(fh.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), new THREE.Vector3(0, 1, 0), 16, 1.1);
              }
            }
          }
        }
      );
    }

    // Step 3 Stronghold Base Capture Rings (外 / 门 / 城) & 4-Act Progressive Siege Flow!
    const citadelCaptured = this.stepStrongholdBases(dt);
    if (DIFFICULTY_SPECS[this.difficultyId].lastStandMode === 'reset' && this.hp >= this.maxHp * 0.55) {
      this.lastStandReady = true;
    }

    const outerBaseNow = this.battlefield.bases.find((x) => x.id === 'outer');
    const outerFoesLeft = this.army.getOuterFoeCount();
    const leadBoss = this.foeHeroes[0];
    const depGeneral = this.foeHeroes[1];
    const outerCap = this.foeHeroes[2];

    // Act 1 -> Act 2: Deploy 3D Han Iron-Shod Siege Battering Ram (攻城冲车)!
    if (
      this.siegeAct === 1 &&
      !this.battlefield.gateOpen &&
      (outerBaseNow?.owner === 'ally' ||
        outerFoesLeft <= 38 ||
        (outerCap && !outerCap.alive) ||
        this.playerPos.z < this.battlefield.gateZ + 20)
    ) {
      this.siegeAct = 2;
      this.battlefield.activateRam();
      this.audio.playBattleHorn(142, 1.35);
      this.audio.playWarDrum(2, 0.45);
      this.hud.pushCallout('【二幕 · 立体破门】攻城冲车已出阵！亦可斩爆红坛火油或直劈城门！', '#ffdf8c', 2.8);
      this.hud.pushAlert('护送冲车撞门，或引爆关前红色【火油坛】加速破城！', 'Escort the siege ram or detonate red oil jars!', 'good', 4.6);
    }

    // Step 3D Battering Ram rolling & thundering against the closed gate doors!
    if (this.battlefield.ramActive && !this.battlefield.gateOpen) {
      const playerEscorting = Math.hypot(this.playerPos.x, this.playerPos.z - (this.battlefield.gateZ + 12)) < 14 ? 1 : 0;
      const ramRes = this.battlefield.stepRam(dt, playerEscorting);
      if (ramRes.struck) {
        const gRes = this.battlefield.damageGate(92);
        this.siegeFx?.spawnDebrisBurst(0, 1.9, this.battlefield.gateZ + 0.2, 0, -1, 14, 'gate', 9.2);
        this.fx.spawnSteelSparks(new THREE.Vector3(0, 1.9, this.battlefield.gateZ + 0.2), new THREE.Vector3(0, 0.7, 1), 16, 1.15);
        this.audio.playWarDrum(2, 0.62);
        this.audio.playArmorShatter();
        this.shakeAmp = Math.max(this.shakeAmp, 0.28);
        if (gRes.breached) {
          this.onFortressGateBreached();
        } else {
          const pct = Math.max(1, Math.round((this.battlefield.gateHp / this.battlefield.gateMaxHp) * 100));
          this.hud.pushCallout(`【冲车撞门！】${this.battlefield.gateNameZh}耐久 ${pct}%`, '#ffd68a', 1.1);
        }
      }
    }

    // Act 3 -> Act 4: Once Deputy falls OR player pushes deep into the inner courtyard,
    // TRUE SUPREME BOSS leaps straight down off the elevated Command Dais with 《裂地天坠》!!
    if (
      this.battlefield.gateOpen &&
      !this.bossDaisDropped &&
      leadBoss &&
      leadBoss.alive &&
      ((depGeneral && !depGeneral.alive) || this.playerPos.z < this.battlefield.gateZ - 16.5)
    ) {
      this.triggerAct4BossEntrance();
    }

    // Over-the-Shoulder 3rd-Person Player Avatar Sync (drives full 3D Hero Rig holding ANY of the 62 weapons!)
    if (this.playerAvatarRig) {
      const show3p = this.thirdPerson && !this.qaCamOverride;
      this.playerAvatarRig.root.visible = show3p;
      this.fpRoot.visible = !this.thirdPerson && !this.qaCamOverride;
      if (this.fpShield) {
        this.fpShield.visible = !this.thirdPerson && !this.qaCamOverride && !this.isHoldingCrossbow();
      }
      if (show3p) {
        const moveSpd = Math.hypot(this.playerVel.x, this.playerVel.z);
        this.playerWalkPhase += moveSpd * dt * 2.4;
        const rig = this.playerAvatarRig;
        rig.root.position.set(this.playerPos.x, this.playerPos.y - (this.isCrouched ? 0.26 : 0), this.playerPos.z);
        rig.root.rotation.y = this.playerYaw + Math.PI; // HeroRig faces local +Z; player yaw=0 looks toward -Z!
        rig.torsoPivot.rotation.set(this.isCrouched ? 0.34 : 0.06, -b.pos.x * 0.42, 0);
        rig.rShoulder.rotation.set(-0.85 - b.pos.y * 0.72 - b.thrustPos * 0.65, -b.pos.x * 0.78, -0.25 + b.pos.x * 0.55);
        rig.rElbow.rotation.set(-0.48 + b.thrustPos * 0.42, 0, 0);
        const guarding = this.keys.has('KeyE') || this.bucklerParryWindow > 0;
        rig.lShoulder.rotation.set(guarding ? -1.15 : -0.32, guarding ? -0.55 : 0.28, guarding ? -0.15 : 0.32);
        rig.lElbow.rotation.set(guarding ? -1.15 : -0.65, 0, 0);
        const st = moveSpd > 0.35 ? Math.sin(this.playerWalkPhase) * 0.46 : 0;
        rig.rHip.rotation.x = this.isCrouched ? -0.45 : st;
        rig.lHip.rotation.x = this.isCrouched ? -0.45 : -st;
        rig.rKnee.rotation.x = this.isCrouched ? 0.85 : Math.max(0, -st * 0.8);
        rig.lKnee.rotation.x = this.isCrouched ? 0.85 : Math.max(0, st * 0.8);
        rig.animateSecondary(this.simTime, moveSpd, tipSpeed);
        rig.weapon.update(this.simTime, dt, tipSpeed);

        // Place camera cinematically behind right shoulder (keeping all sword hitboxes computed from real playerPos!)
        const backDist = 3.85;
        const camX = this.playerPos.x + Math.sin(this.playerYaw) * backDist + Math.cos(this.playerYaw) * 0.48;
        const camZ = this.playerPos.z + Math.cos(this.playerYaw) * backDist - Math.sin(this.playerYaw) * 0.48;
        const camPos = { x: camX, z: camZ };
        this.battlefield.clampEntityPos(camPos, 0.35);
        const camY = Math.max(this.playerPos.y + 2.38, this.battlefield.heightAt(camPos.x, camPos.z) + 1.55);
        this.camera.position.set(camPos.x, camY, camPos.z);
        this.camera.lookAt(
          this.playerPos.x - Math.sin(this.playerYaw) * 6.5,
          this.playerPos.y + 1.48,
          this.playerPos.z - Math.cos(this.playerYaw) * 6.5
        );
      }
    }

    this.updateDuelTelegraphAndLock(rawDt, activeBoss);

    // Mensur (fencing distance) readout!
    const zh = this.hud.lang === 'zh';
    let measureLabel = '—';
    let measureColor = '#9ec8ef';
    if (activeBoss && activeBoss.alive) {
      const d = activeBoss.pos.distanceTo(this.playerPos);
      const myReach = spec.bladeLength + 0.52;
      const foeReach = Math.min(2.85, activeBoss.rig.weapon.spec.bladeLength * 0.92 + 0.95);
      if (d > myReach + 1.0) {
        measureLabel = zh ? '远距' : 'WIDE';
      } else if (d > myReach - 0.15) {
        measureLabel = zh ? '中距·可斩' : 'MEASURE';
        measureColor = '#ffe1a8';
      } else if (d < foeReach) {
        measureLabel = zh ? '贴身·防反' : 'CLOSE';
        measureColor = '#ff9482';
      } else {
        measureLabel = zh ? '内线' : 'INSIDE';
        measureColor = '#a8e6c8';
      }
    }

    const counts = this.army.getCounts();
    const anyFoeHeroAlive = this.foeHeroes.some((h) => h.alive);
    const bossDead = !this.foeHeroes[0] || !this.foeHeroes[0].alive;
    if (
      (citadelCaptured && bossDead) ||
      (counts.foeAlive === 0 && !anyFoeHeroAlive) ||
      (this.army.foeMorale < 6 && !anyFoeHeroAlive)
    ) {
      this.finishBattle(true);
    } else if (!this.army.outnumberedMode && counts.allyAlive === 0 && this.army.allyMorale < 8) {
      this.finishBattle(false);
    } else if (this.army.outnumberedMode && !this.army.soloMode && counts.allyAlive === 0 && !this.rearGuardFellAnnounced) {
      this.rearGuardFellAnnounced = true;
      this.hud.pushCallout('【断后二十骑皆殁！】唯余孤骑北冲，杀破曹阵方得生机！', '#ff8e72', 2.8);
    }

    // Active 4-Act Dynasty Warriors: Origins campaign objective line + Han direction compass!
    const outerBase = this.battlefield.bases.find((x) => x.id === 'outer');
    const citBase = this.battlefield.bases.find((x) => x.id === 'citadel');
    const actLabels: Record<1 | 2 | 3 | 4, string> = {
      1: '一幕·关前',
      2: '二幕·破门',
      3: '三幕·瓮城',
      4: '终幕·决战',
    };
    const depAlive = this.foeHeroes[1]?.alive;
    const capAlive = this.foeHeroes[2]?.alive;
    const siegeObjZh = this.isDueling && this.duelTarget
      ? `【武将单挑】击败 ${this.duelTarget.profile.nameZh}！`
      : this.siegeAct === 1
        ? outerBase?.owner !== 'ally'
          ? '先清城外敌兵 · 夺取前锋据点'
          : `击破阵前步将 ${capAlive ? this.foeHeroes[2].profile.nameZh : '守军'}`
        : !this.battlefield.gateOpen
          ? `冲车/爆火油/挥刃破${this.battlefield.gateNameZh}`
          : this.siegeAct === 3 && depAlive
            ? `已进城！击破副将 ${this.foeHeroes[1].profile.nameZh}`
            : !bossDead
              ? `终极死斗！迎战 ${this.foeHeroes[0].profile.nameZh}！`
              : '肃清残敌 · 占领内城帅旗！';

    // Compute subtle objective direction arrow angle relative to player camera yaw
    let objX = 0, objZ = this.battlefield.gateZ, objLabel = this.battlefield.gateNameZh;
    if (this.siegeAct === 1 && outerBase && outerBase.owner !== 'ally') {
      objX = outerBase.x; objZ = outerBase.z; objLabel = outerBase.nameZh;
    } else if (!this.battlefield.gateOpen) {
      objX = 0; objZ = this.battlefield.gateZ + 0.8; objLabel = `${this.battlefield.gateNameZh}(可劈/爆坛)`;
    } else if (this.siegeAct === 3 && depAlive && this.foeHeroes[1]) {
      objX = this.foeHeroes[1].pos.x; objZ = this.foeHeroes[1].pos.z; objLabel = `步将 ${this.foeHeroes[1].profile.nameZh}`;
    } else if (!bossDead && this.foeHeroes[0]) {
      objX = this.foeHeroes[0].pos.x; objZ = this.foeHeroes[0].pos.z; objLabel = `大将 ${this.foeHeroes[0].profile.nameZh}`;
    } else if (citBase) {
      objX = citBase.x; objZ = citBase.z; objLabel = citBase.nameZh;
    }
    const odx = objX - this.playerPos.x;
    const odz = objZ - this.playerPos.z;
    const objDistM = Math.hypot(odx, odz);
    const worldAngle = Math.atan2(odx, -odz); // 0 = -Z (north)
    const relAngle = worldAngle + this.playerYaw;
    const showGatePrompt =
      !this.battlefield.gateOpen &&
      Math.abs(this.playerPos.x) < 7.5 &&
      Math.abs(this.playerPos.z - this.battlefield.gateZ) < 10.5;

    const musouInfo = this.getPlayerMusouInfo();

    this.hud.updateHUD(rawDt, {
      battleId: this.battleId,
      roleId: this.roleId,
      weaponLabel: this.getEquippedWeaponLabel(),
      army: this.army,
      playerPos: this.playerPos,
      playerYaw: this.playerYaw,
      hp: this.hp,
      maxHp: this.maxHp,
      stamina: this.stamina,
      bravery: this.bravery,
      stratCds: this.stratCds,
      kills: this.kills,
      parries: this.parries,
      stanceX: b.pos.x,
      stanceY: b.pos.y,
      targetX: b.target.x,
      targetY: b.target.y,
      tipSpeed,
      kineticEnergy: b.kineticEnergy,
      bladeDurRatio: b.durability / Math.max(1, spec.maxDurability),
      bladeBroken: b.isBroken,
      timeScale: this.currentTimeScale,
      measureLabel,
      measureColor,
      parryStreak: this.parryStreak,
      riposteActive: this.riposteBonusTimer > 0,
      bucklerActive: this.bucklerParryWindow > 0,
      powerGrip: this.isLmbDown && !this.isHoldingCrossbow(),
      thrusting: this.isRmbDown && !this.isHoldingCrossbow(),
      halfSwording: b.halfSwording,
      duelLocked: Boolean(lockTarget),
      chronosOn: this.chronosEnabled,
      crouched: this.isCrouched,
      isDueling: this.isDueling,
      activeBoss,
      allyHeroes: this.allyHeroes,
      foeHeroes: this.foeHeroes,
      bases: this.battlefield.bases,
      gateZ: this.battlefield.gateZ,
      gateHpPct: this.battlefield.gateHp / Math.max(1, this.battlefield.gateMaxHp),
      gateOpen: this.battlefield.gateOpen,
      gateNameZh: this.battlefield.gateNameZh,
      showGatePrompt,
      siegeActLabelZh: actLabels[this.siegeAct],
      ougiReady: (() => {
        const ft = this.findExecutionTarget();
        return Boolean(ft.hero && (ft.isFreeExecute || (this.bravery >= 85 && this.ougiCooldown <= 0)));
      })(),
      ougiIsExecute: this.findExecutionTarget().isFreeExecute,
      ougiTargetName: this.findExecutionTarget().hero?.profile.nameZh,
      ougiNameZh: OUGI_CATALOG[resolveOugiStyle(this.ougiStylePref, this.weaponId, this.avatarHeroId, this.customSwordsmithId)].titleZh,
      ougiCd: this.ougiCooldown,
      horseState: {
        mounted: this.isMounted,
        nameZh: WARHORSE_SPECS[this.horseId].nameZh,
        speed: Math.abs(this.horseSpeed),
        chargeMult: this.isMounted
          ? (this.isRmbDown && this.horseSpeed >= 9.8 ? 2.15 : 1.0 + Math.min(1.12, Math.max(0, this.horseSpeed) / 15.5))
          : 1.0,
        hpPct: this.horseHp / Math.max(1, this.horseMaxHp),
        cdSec: this.horseCooldown,
        charging: this.isMounted && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && this.horseSpeed > 9.5,
        couched: this.isMounted && this.isRmbDown && this.horseSpeed >= 9.8 && !this.isHoldingCrossbow(),
        relYaw: (() => {
          let d = this.horseYaw - this.playerYaw;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          return d;
        })(),
      },
      mapHalfW: this.battlefield?.mapHalfW ?? 86,
      southLimit: this.battlefield?.southLimit ?? 104,
      clashPct: this.clashStruggleTimer > 0 ? this.clashStrugglePower : null,
      siegeObjectiveZh: siegeObjZh,
      objCompass: { labelZh: objLabel, distM: objDistM, angleRad: relAngle },
      musouNameZh: musouInfo.nameZh,
      musouCd: this.musouCd,
      camLabel: this.thirdPerson
        ? (zh ? '第三人称无双视角 [P]' : '3RD PERSON [P]')
        : lockTarget
          ? (zh ? '锁定 · 100% 鼠标挥刃' : 'LOCKED · PURE BLADE')
          : (zh ? '自由 · 第一人称物理刃' : 'FREE · 1ST PERSON'),
    });
  }

  private onFortressGateBreached(): void {
    if (this.gateBreachAnnounced || !this.battlefield) return;
    this.gateBreachAnnounced = true;
    this.gateBreachedCheckpoint = true;
    this.siegeAct = 3;
    if (this.army) {
      this.army.gateOpen = true;
      this.army.applyMoraleWave('ally', 18);
      this.army.applyMoraleWave('foe', -14);
    }
    const gY = this.battlefield.heightAt(0, this.battlefield.gateZ) + 1.8;
    this.siegeFx?.spawnDebrisBurst(0, gY, this.battlefield.gateZ, 0, -1, 28, 'gate', 11.2);
    this.siegeFx?.spawnDebrisBurst(0, gY, this.battlefield.gateZ, 0, 1, 14, 'rock', 9.0);
    this.siegeFx?.spawnSlamRing(new THREE.Vector3(0, 0, this.battlefield.gateZ), 9.2, 0xffaa44);
    this.siegeFx?.spawnCrater(0, this.battlefield.gateZ + 0.5, 4.2, 0xff7722);
    this.voice.onGateBreached(this.buildVoiceContext());
    this.audio.playWarDrum(4, 0.65);
    this.audio.playBattleHorn(148, 1.5);
    this.audio.playArmorShatter();
    this.shakeAmp = 0.55;
    this.triggerImpactSlowMo(0.45, 0.25, 0.08);
    this.hud.pushCallout(`【三幕 · 破城入瓮！】${this.battlefield.gateNameZh}已轰开 · 已保存复活检查点！`, '#ffe48a', 2.8);
    // Act 3: Deputy General surges forward inside the courtyard; Supreme Boss watches coldly from atop the Command Dais!
    const dep = this.foeHeroes[1];
    if (dep && dep.alive) {
      dep.holdAtPost = false;
      this.hud.pushAlert(
        `守城副将 ${dep.profile.nameZh} 率瓮城亲兵杀出！主将 ${this.foeHeroes[0]?.profile.nameZh ?? ''} 正坐镇高台观战！`,
        `${dep.profile.nameEn} intercepts inside the courtyard!`,
        'warn',
        5.0
      );
      this.hud.pushCry(dep.profile.nameZh, dep.profile.battleCriesZh[0] ?? '敢闯内城？先过我这一关！', 4.2);
    } else {
      this.triggerAct4BossEntrance();
    }
  }

  /** Act 4 Grand Finale: Supreme Boss leaps straight off the elevated stone Command Dais with 《裂地天坠》! */
  private triggerAct4BossEntrance(): void {
    if (this.bossDaisDropped || !this.battlefield) return;
    this.bossDaisDropped = true;
    this.bossReleased = true;
    this.siegeAct = 4;
    const boss = this.foeHeroes[0];
    if (!boss || !boss.alive) return;
    boss.holdAtPost = false;
    boss.daisHoldY = null;
    const landZ = this.battlefield.gateZ - 15.5;
    const landPt = new THREE.Vector3(0, this.battlefield.heightAt(0, landZ), landZ);
    this.audio.playWarDrum(4, 0.7);
    this.audio.playBattleHorn(112, 1.65);
    this.shakeAmp = Math.max(this.shakeAmp, 0.42);
    this.hud.pushCallout(`【终幕 · 真将降临！】${boss.profile.nameZh} 自帅台凌空跃下！`, '#ff8052', 2.8);
    this.hud.pushCry(boss.profile.nameZh, boss.profile.battleCriesZh[0] ?? '废物们退下！让本侯亲手结果你！', 4.8);
    boss.startSignatureSkill(landPt, 'leap_slam');
  }

  private stepStrongholdBases(dt: number): boolean {
    if (!this.battlefield || !this.army) return false;
    let citadelAlly = false;
    for (const base of this.battlefield.bases) {
      const aSol = this.army.countSideInRadius('ally', base.x, base.z, base.radius);
      const fSol = this.army.countSideInRadius('foe', base.x, base.z, base.radius);
      const pIn = Math.hypot(this.playerPos.x - base.x, this.playerPos.z - base.z) <= base.radius ? 5 : 0;
      const aHero = this.allyHeroes.filter((h) => h.alive && Math.hypot(h.pos.x - base.x, h.pos.z - base.z) <= base.radius).length * 4;
      const fHero = this.foeHeroes.filter((h) => h.alive && Math.hypot(h.pos.x - base.x, h.pos.z - base.z) <= base.radius).length * 4;
      const delta = (aSol + pIn + aHero) - (fSol + fHero);
      if (delta !== 0) {
        const prevOwner = base.owner;
        base.control = THREE.MathUtils.clamp(base.control + THREE.MathUtils.clamp(delta, -10, 10) * 3.8 * dt, -100, 100);
        if (base.control >= 60) base.owner = 'ally';
        else if (base.control <= -60) base.owner = 'foe';
        else base.owner = 'neutral';

        if (prevOwner !== 'ally' && base.owner === 'ally') {
          this.army.applyMoraleWave('ally', 14);
          this.army.applyMoraleWave('foe', -10);
          this.hp = Math.min(this.maxHp, this.hp + 25);
          this.bravery = Math.min(100, this.bravery + 22);
          this.audio.playWarDrum(2, 0.45);
          this.hud.pushCallout(`【攻占据点】${base.nameZh} 归汉！全军士气大振！`, '#6ef5b2', 2.1);
          this.siegeFx?.spawnSlamRing(new THREE.Vector3(base.x, 0, base.z), base.radius * 0.9, 0x45e89a);
        } else if (prevOwner !== 'foe' && base.owner === 'foe') {
          this.hud.pushAlert(`${base.nameZh} 被敌军夺回！`, `${base.nameEn} lost!`, 'warn', 3.0);
        }
      }
      this.battlefield.updateBaseVisuals(base);
      if (base.id === 'citadel' && base.owner === 'ally') citadelAlly = true;
    }
    return citadelAlly;
  }

  private getPlayerMusouInfo(): { nameZh: string; colorHex: number; style: 'wave' | 'cyclone' | 'dash' | 'dome' } {
    if (this.weaponId === 'guandao' || this.weaponId === 'yanling_dao') {
      return { nameZh: '青龙破阵', colorHex: 0x38e89a, style: 'wave' };
    }
    if (this.weaponId === 'fangtian' || this.weaponId === 'war_axe') {
      return { nameZh: '赤焰旋斩', colorHex: 0xff4222, style: 'cyclone' };
    }
    if (this.weaponId === 'serpent_spear' || this.weaponId === 'silver_spear') {
      return { nameZh: '游龙贯阵', colorHex: 0x7fd8ff, style: 'dash' };
    }
    return { nameZh: '霸王裂空', colorHex: 0xffc94d, style: 'dome' };
  }

  /** Player [Z] Weapon-Specific Destructive Musou Art — shatters props, blasts troops airborne, breaks boss red skills & batters gates! */
  private castPlayerMusou(): void {
    if (this.mode !== 'playing' || !this.battlefield || !this.army || !this.siegeFx) return;
    if (this.musouCd > 0) {
      this.hud.pushCallout(`无双冷却中（${Math.ceil(this.musouCd)}s）`, '#ffd09c', 0.8);
      return;
    }
    if (this.bravery < 60) {
      this.hud.pushCallout('斗气不足 60 · 斩敌或弹反积攒斗气！', '#ffaa88', 1.0);
      return;
    }
    this.bravery = Math.max(0, this.bravery - 60);
    this.musouCd = 8.5;

    const info = this.getPlayerMusouInfo();
    const fx = -Math.sin(this.playerYaw);
    const fz = -Math.cos(this.playerYaw);
    const origin = this.playerPos.clone().add(new THREE.Vector3(fx * 1.4, 0, fz * 1.4));

    this.hud.showSkillBanner('无双奥义', info.nameZh, info.colorHex, true);
    this.audio.playWarDrum(3, 0.6);
    this.audio.playArmorShatter();
    this.audio.playSteelClash(520, 1.35, true, 2);
    this.voice.onPlayerMusou(this.buildVoiceContext());
    this.shakeAmp = 0.52;
    this.fovPunch = -6.5;
    this.triggerImpactSlowMo(0.32, 0.22, 0.065);
    this.blade.vel.x += 18;

    // Massive physical ground crater + shockwaves + debris (offset 3.0m ahead so 1st-person lens stays crystal clear!)
    const fxOrigin = this.playerPos.clone().add(new THREE.Vector3(fx * 3.0, 0, fz * 3.0));
    this.siegeFx.spawnCrater(fxOrigin.x, fxOrigin.z, 3.8, info.colorHex);
    this.siegeFx.spawnSlamRing(fxOrigin, 7.6, info.colorHex);
    this.siegeFx.spawnDebrisBurst(fxOrigin.x, fxOrigin.y + 0.25, fxOrigin.z, fx, fz, 18, 'rock', 8.5);
    this.siegeFx.damagePropsInRadius(origin.x, origin.z, 7.8, 160, 12.5);

    if (info.style === 'wave') {
      this.siegeFx.spawnShockwaveArc({
        side: 'ally', sourceHeroId: 'player', origin, dirX: fx, dirZ: fz,
        speed: 20, width: 4.4, range: 20, damage: 82, fortDamage: 48, colorHex: info.colorHex, unblockable: true,
      });
    } else if (info.style === 'cyclone') {
      this.siegeFx.spawnCycloneVFX(this.playerPos, 6.2, info.colorHex);
      this.siegeFx.spawnMusouDome(this.playerPos, 6.6, info.colorHex);
    } else if (info.style === 'dash') {
      const a0 = Math.atan2(fx, fz);
      for (const off of [-0.22, 0, 0.22]) {
        this.siegeFx.spawnShockwaveArc({
          side: 'ally', sourceHeroId: 'player', origin, dirX: Math.sin(a0 + off), dirZ: Math.cos(a0 + off),
          speed: 23, width: 2.8, range: 22, damage: 68, fortDamage: 38, colorHex: info.colorHex, unblockable: true,
        });
      }
    } else {
      this.siegeFx.spawnMusouDome(origin, 7.4, info.colorHex);
      this.siegeFx.spawnShockwaveArc({
        side: 'ally', sourceHeroId: 'player', origin, dirX: fx, dirZ: fz,
        speed: 19, width: 3.8, range: 19, damage: 74, fortDamage: 44, colorHex: info.colorHex, unblockable: true,
      });
    }

    const launched = this.army.launchSoldiersInRadius('ally', origin, 7.2, 92, 13.5, 8.8, true);
    if (launched > 0) this.army.applyMoraleWave('foe', -Math.min(10, launched * 0.8), origin, 14);

    // "发劲破招" — Interrupt enemy generals & smash their Outer Fortitude!
    for (const h of this.foeHeroes) {
      if (!h.alive) continue;
      if (h.pos.distanceTo(origin) <= 6.8) {
        const broke = h.applyMusouInterrupt(88, 78);
        this.fx.spawnSteelSparks(h.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), new THREE.Vector3(0, 1, 0), 30, 1.35);
        this.fx.spawnClashRing(h.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), true);
        if (broke) {
          this.riposteBonusTimer = 2.0;
          this.hud.pushCallout(`【无双破招】${h.profile.nameZh} 外功尽碎 · 速斩处决！`, '#6ef5b2', 1.6);
        }
      }
    }

    // Heavy siege blow if unleashed right at the closed city gate!
    if (
      !this.battlefield.gateOpen &&
      Math.abs(this.playerPos.x) < 6.5 &&
      Math.abs(this.playerPos.z - this.battlefield.gateZ) < 6.8
    ) {
      const gRes = this.battlefield.damageGate(150);
      this.siegeFx.spawnDebrisBurst(0, 2.0, this.battlefield.gateZ + 0.5, 0, -1, 18, 'gate', 9.5);
      if (gRes.breached) this.onFortressGateBreached();
    }
  }

  /** Execute legendary general signature skill physical destruction, craters, shockwaves & soldier launches! */
  private handleHeroSkillEffect(ev: HeroSkillEvent): void {
    if (!this.siegeFx || !this.army) return;
    const { hero, skillId, origin, dirX, dirZ, radius, damage, colorHex, waveCount = 1, unblockable = true, isHigh = false } = ev;
    const distP = origin.distanceTo(this.playerPos);

    // Physical destruction of crates, wooden barricades, meat-bun jars, weapon racks, braziers & stone pillars!
    this.siegeFx.damagePropsInRadius(origin.x, origin.z, radius, 135, 11.5);

    if (skillId === 'leap_slam') {
      this.siegeFx.spawnCrater(origin.x, origin.z, radius * 0.72, colorHex);
      this.siegeFx.spawnSlamRing(origin, radius * 1.18, colorHex);
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.4, origin.z, 0, 0, 26, 'rock', 10.5);
      this.army.launchSoldiersInRadius(hero.side, origin, radius * 1.05, damage * 2.2, 13.5, 9.2, false);
      if (distP < 34) {
        this.audio.playWarDrum(2, 0.55);
        this.audio.playArmorShatter();
        this.shakeAmp = Math.max(this.shakeAmp, Math.max(0.14, 0.52 * (1 - distP / 34)));
      }
      if (hero.side === 'foe' && distP <= radius) {
        this.damagePlayer(damage, origin, false, unblockable, hero);
      }
    } else if (skillId === 'cyclone') {
      this.siegeFx.spawnCycloneVFX(origin, radius, colorHex);
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.9, origin.z, dirX, dirZ, 10, 'brazier', 7.2);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.5, 11.0, 5.5, false);
      if (distP < 24) {
        this.audio.playSteelClash(420, 0.85, false, 0);
        this.shakeAmp = Math.max(this.shakeAmp, 0.22);
      }
      // Player can CROUCH-DUCK ([Shift]) underneath horizontal whirlwind arcs!
      if (hero.side === 'foe' && distP <= radius * 0.92) {
        if (isHigh && this.isCrouched) {
          this.hud.pushCallout('【绝妙潜身】避开旋斩！', '#7efcd0', 0.9);
          this.bravery = Math.min(100, this.bravery + 10);
        } else {
          this.damagePlayer(damage, origin, false, false, hero, undefined, true);
        }
      }
    } else if (skillId === 'crescent_wave' || skillId === 'drag_slash' || skillId === 'dragon_dash') {
      const baseAng = Math.atan2(dirX, dirZ);
      const offsets = waveCount >= 3 ? [-0.34, 0, 0.34] : [0];
      for (const off of offsets) {
        this.siegeFx.spawnShockwaveArc({
          side: hero.side,
          sourceHeroId: hero.profile.id,
          origin,
          dirX: Math.sin(baseAng + off),
          dirZ: Math.cos(baseAng + off),
          speed: skillId === 'dragon_dash' ? 22 : 17.5,
          width: hero.profile.id === 'lubu' ? 4.2 : 3.5,
          range: 18,
          damage,
          colorHex,
          vertical: skillId === 'drag_slash',
          unblockable,
        });
      }
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.5, origin.z, dirX, dirZ, 10, 'rock', 6.4);
      this.army.launchSoldiersInRadius(hero.side, origin, radius * 0.85, damage * 1.4, 9.5, 5.5, false);
      if (distP < 32) {
        this.audio.playSteelClash(580, 1.0, true, 0);
        this.shakeAmp = Math.max(this.shakeAmp, 0.24);
      }
    } else if (skillId === 'thunder_roar' || skillId === 'musou_awaken') {
      this.siegeFx.spawnMusouDome(origin, radius, colorHex);
      this.siegeFx.spawnSlamRing(origin, radius * 1.15, colorHex);
      if (skillId === 'musou_awaken') {
        this.siegeFx.spawnCrater(origin.x, origin.z, 4.4, colorHex);
      }
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.6, origin.z, 0, 0, 22, 'rock', 9.5);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.8, 14.5, 8.2, false);
      this.army.applyMoraleWave(hero.side === 'ally' ? 'foe' : 'ally', -8, origin, radius + 6);
      if (distP < 42) {
        this.audio.playWarDrum(3, 0.58);
        this.shakeAmp = Math.max(this.shakeAmp, 0.42);
      }
      if (hero.side === 'foe' && distP <= radius * 0.82) {
        const push = this.playerPos.clone().sub(origin).setY(0).normalize();
        this.playerVel.addScaledVector(push, 10.5);
        this.damagePlayer(damage, origin, false, true, hero);
      }
    } else if (skillId === 'cavalry_charge') {
      this.siegeFx.spawnSlamRing(origin, radius * 0.92, colorHex);
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.4, origin.z, dirX, dirZ, 12, 'rock', 9.5);
      this.army.launchSoldiersInRadius(hero.side, origin, radius * 1.08, damage * 2.1, 14.2, 6.8, false);
      if (distP < 34) {
        this.audio.playWarDrum(1, 0.42);
        this.audio.playSteelClash(480, 0.9, false, 0);
        this.shakeAmp = Math.max(this.shakeAmp, Math.max(0.12, 0.34 * (1 - distP / 34)));
      }
      if (hero.side === 'foe' && distP <= radius * 0.96) {
        this.damagePlayer(damage, origin, false, false, hero, undefined, true);
      }
    } else if (skillId === 'horse_rear_slam' || skillId === 'earth_triple') {
      this.siegeFx.spawnCrater(origin.x, origin.z, radius * 0.68, colorHex);
      this.siegeFx.spawnSlamRing(origin, radius * 1.15, colorHex);
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.35, origin.z, 0, 0, 22, 'rock', 10.2);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 2.0, 12.8, 8.4, false);
      if (distP < 36) {
        this.audio.playWarDrum(2, 0.58);
        this.audio.playArmorShatter();
        this.shakeAmp = Math.max(this.shakeAmp, Math.max(0.14, 0.44 * (1 - distP / 36)));
      }
      if (hero.side === 'foe' && distP <= radius) {
        this.damagePlayer(damage, origin, false, unblockable, hero);
      }
    } else if (skillId === 'sky_breaker') {
      const baseAng = Math.atan2(dirX, dirZ);
      const offs = waveCount >= 3 ? [-0.36, 0, 0.36] : [-0.20, 0.20];
      offs.forEach((off, idx) => {
        this.siegeFx?.spawnShockwaveArc({
          side: hero.side,
          sourceHeroId: hero.profile.id,
          origin,
          dirX: Math.sin(baseAng + off),
          dirZ: Math.cos(baseAng + off),
          speed: 22.5,
          width: hero.profile.id === 'lubu' ? 4.8 : 4.0,
          range: 24,
          damage,
          colorHex,
          vertical: idx % 2 === 1,
          unblockable: true,
        });
      });
      this.siegeFx.spawnSlamRing(origin, radius, colorHex);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.7, 11.5, 6.2, false);
      if (distP < 42) {
        this.audio.playSteelClash(640, 1.0, true, 0);
        this.audio.playWarDrum(2, 0.5);
        this.shakeAmp = Math.max(this.shakeAmp, 0.36);
      }
    } else if (skillId === 'flurry_thrust' || skillId === 'flash_blink') {
      this.fx.spawnSteelSparks(origin.clone().add(new THREE.Vector3(0, 0.4, 0)), new THREE.Vector3(dirX, 0.2, dirZ), 16, 1.15);
      this.siegeFx.spawnSlamRing(origin, radius * 0.72, colorHex);
      if (waveCount >= 1) {
        this.siegeFx.spawnShockwaveArc({
          side: hero.side,
          sourceHeroId: hero.profile.id,
          origin,
          dirX,
          dirZ,
          speed: 24,
          width: 3.1,
          range: 16,
          damage: Math.round(damage * 1.15),
          colorHex,
          vertical: false,
          unblockable: false,
        });
      }
      this.army.launchSoldiersInRadius(hero.side, origin, radius * 0.9, damage * 1.5, 8.8, 4.0, false);
      if (distP < 26) {
        this.audio.playSteelClash(720, 0.72, false, 0);
        this.shakeAmp = Math.max(this.shakeAmp, 0.14);
      }
      if (hero.side === 'foe' && distP <= radius * 0.95) {
        this.damagePlayer(damage, origin, false, false, hero);
      }
    }
  }

  private updateNonPlayCamera(dt: number): void {
    this.hideDuelOverlays();
    if (this.qaCamOverride) {
      this.camera.position.copy(this.qaCamOverride.pos);
      this.camera.lookAt(this.qaCamOverride.look);
    } else if (this.mode === 'title') {
      // Sweeping heroic rule-of-thirds framing: left side holds crisp calligraphy, right-center frames Guan Yu & Lu Bu under towering Hulao Gate!
      const sway = Math.sin(this.simTime * 0.22) * 1.1;
      this.camera.position.set(-2.35 + sway, 2.28, -8.4);
      this.camera.lookAt(-1.45, 2.05, -24.0);
    } else if (this.mode === 'council') {
      // Sculptural 3/4 portrait of lead allied general (Guan Yu / Zhao Yun / etc.) with fortress backdrop!
      const orbit = Math.sin(this.simTime * 0.35) * 0.32;
      const hero = this.allyHeroes[0] ?? this.foeHeroes[0];
      const hx = hero ? hero.pos.x : -1.55;
      const hz = hero ? hero.pos.z : -14.5;
      const hy = hero ? hero.pos.y : 0;
      this.camera.position.set(hx + Math.sin(orbit + 0.35) * 3.85, hy + 1.62, hz + Math.cos(orbit + 0.35) * 3.85);
      this.camera.lookAt(hx + 0.05, hy + 1.25, hz - 0.3);
    } else if (this.mode === 'planning') {
      const panSpd = 28 * dt;
      if (this.keys.has('KeyQ')) this.planCamYaw -= 1.2 * dt;
      if (this.keys.has('KeyE')) this.planCamYaw += 1.2 * dt;
      const fwd = new THREE.Vector3(-Math.sin(this.planCamYaw), 0, -Math.cos(this.planCamYaw));
      const right = new THREE.Vector3(Math.cos(this.planCamYaw), 0, -Math.sin(this.planCamYaw));
      if (this.keys.has('KeyW')) this.planCamTarget.addScaledVector(fwd, panSpd);
      if (this.keys.has('KeyS')) this.planCamTarget.addScaledVector(fwd, -panSpd);
      if (this.keys.has('KeyD')) this.planCamTarget.addScaledVector(right, panSpd);
      if (this.keys.has('KeyA')) this.planCamTarget.addScaledVector(right, -panSpd);
      const pW = (this.battlefield?.mapHalfW ?? 86) - 6;
      const pMinZ = (this.battlefield?.gateZ ?? -98) - 24;
      const pMaxZ = (this.battlefield?.southLimit ?? 104) - 8;
      this.planCamTarget.x = THREE.MathUtils.clamp(this.planCamTarget.x, -pW, pW);
      this.planCamTarget.z = THREE.MathUtils.clamp(this.planCamTarget.z, pMinZ, pMaxZ);

      const cx = this.planCamTarget.x + Math.sin(this.planCamYaw) * Math.cos(this.planCamPitch) * this.planCamDist;
      const cy = Math.sin(this.planCamPitch) * this.planCamDist;
      const cz = this.planCamTarget.z + Math.cos(this.planCamYaw) * Math.cos(this.planCamPitch) * this.planCamDist;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(this.planCamTarget);
    }

    const dummyObs = { pos: this.playerPos, stanceX: 0, stanceY: 0, speed: 0, isThrusting: false, isSwingingHorizontal: false };
    for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
      h.update(this.simTime, dt, dummyObs, null, null, false, false);
    }
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const now = performance.now();
    const rawDt = Math.min(0.05, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.simTime += rawDt;

    // ═══ AAA 100% TIME-FREEZE 3D EXECUTION CINEMATIC PATH ═══
    if (this.execDirector?.active) {
      if (this.qaFreezeRaf) return;
      this.execDirector.update(rawDt);
      this.audio.stepBattleMusic(rawDt, this.siegeAct, this.mode === 'playing', true);
      this.postfx.render(rawDt);
      return;
    }

    this.battlefield?.update(this.simTime, rawDt);
    this.fx.update(rawDt);
    this.blood.update(rawDt);

    if (this.mode === 'playing') {
      this.stepGameplay(rawDt);
      this.audio.stepBattleMusic(rawDt, this.siegeAct, true, false);
      if (this.qaCamOverride) {
        this.camera.position.copy(this.qaCamOverride.pos);
        this.camera.lookAt(this.qaCamOverride.look);
      }
    } else {
      if (this.mode === 'outcome') this.voice.tickPlayback(rawDt);
      this.updateNonPlayCamera(rawDt);
    }

    if (this.showcaseGroup.visible && this.showcaseWeapon) {
      this.showcaseWeapon.root.rotation.y += rawDt * 1.15;
      this.showcaseWeapon.update(this.simTime, rawDt, 4.0);
    }

    // Always allow QA to pause idle RAF rendering during instant single-frame screenshot inspection
    if (this.qaFreezeRaf) return;
    this.postfx.render(rawDt);
  };

  /** Clean deterministic QA inspection hook for automated multi-angle screenshot verification */
  private exposeQAHook(): void {
    (window as unknown as Record<string, unknown>).__TK_QA__ = {
      setBattle: (id: BattleId) => {
        this.battleId = id;
        this.battleStarted = false;
        this.rebuildBattle(id);
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId);
      },
      setRole: (id: RoleId) => {
        this.applyRole(id);
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId);
      },
      setWeapon: (id: WeaponId, customSw?: string) => {
        this.weaponId = id;
        this.customSwordsmithId = customSw;
        this.equipPlayerWeapon(id, customSw);
      },
      setScreen: (m: ScreenMode) => {
        this.qaCamOverride = null;
        document.querySelectorAll<HTMLElement>('.screen').forEach((s) => { s.style.visibility = ''; });
        if (m === 'title') {
          this.mode = 'title';
          this.fpRoot.visible = false;
          if (this.fpShield) this.fpShield.visible = false;
          if (this.army) this.army.sandTableGroup.visible = false;
          this.hud.setScreen('title');
        } else if (m === 'council') {
          this.mode = 'council';
          this.fpRoot.visible = false;
          if (this.fpShield) this.fpShield.visible = false;
          if (this.army) this.army.sandTableGroup.visible = false;
          this.hud.setScreen('council');
          this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId);
        } else if (m === 'planning') {
          this.enterPlanning(this.battleStarted);
        } else if (m === 'playing') {
          this.enterPlaying(!this.battleStarted);
        }
      },
      setArmory: (open: boolean) => this.hud.setArmoryOpen(open),
      setCamera: (px: number, py: number, pz: number, lx: number, ly: number, lz: number, hideUI = false) => {
        this.qaCamOverride = { pos: new THREE.Vector3(px, py, pz), look: new THREE.Vector3(lx, ly, lz) };
        this.fpRoot.visible = false;
        if (this.fpShield) this.fpShield.visible = false;
        document.querySelectorAll<HTMLElement>('.screen').forEach((s) => {
          s.style.visibility = hideUI ? 'hidden' : '';
        });
      },
      clearCamera: () => {
        this.qaCamOverride = null;
        document.querySelectorAll<HTMLElement>('.screen').forEach((s) => { s.style.visibility = ''; });
      },
      stepSim: (seconds: number) => {
        const steps = Math.max(1, Math.round(seconds / 0.033));
        for (let i = 0; i < steps; i++) {
          this.simTime += 0.033;
          this.battlefield?.update(this.simTime, 0.033);
          this.stepGameplay(0.033);
        }
      },
      startDuel: () => this.toggleOfficerDuel(),
      breachGate: () => {
        if (this.battlefield && !this.battlefield.gateOpen) {
          this.battlefield.openGateNow();
          this.onFortressGateBreached();
        }
      },
      teleportTo: (x: number, z: number, yaw = 0) => {
        this.playerPos.set(x, this.battlefield?.heightAt(x, z) ?? 0, z);
        this.playerYaw = yaw;
      },
      triggerHeroSkill: (side: 'ally' | 'foe', idx: number, skillId: HeroSkillId) => {
        const arr = side === 'ally' ? this.allyHeroes : this.foeHeroes;
        const h = arr[idx];
        if (!h || !h.alive) return;
        h.holdAtPost = false;
        h.deployDelay = 0;
        const tgt = side === 'foe'
          ? this.playerPos.clone()
          : new THREE.Vector3(h.pos.x, h.pos.y, h.pos.z - 5);
        h.startSignatureSkill(tgt, skillId);
      },
      castMusou: () => {
        this.bravery = 100;
        this.musouCd = 0;
        this.castPlayerMusou();
      },
      duelBoss: () => {
        const b = this.foeHeroes[0];
        if (!b || !b.alive || !this.battlefield) return;
        b.holdAtPost = false;
        b.daisHoldY = null;
        b.deployDelay = 0;
        this.bossDaisDropped = true;
        this.bossReleased = true;
        this.siegeAct = 4;
        this.isDueling = true;
        this.duelTarget = b;
        this.duelLockEnabled = true;
        const fx = -Math.sin(this.playerYaw);
        const fz = -Math.cos(this.playerYaw);
        const duelDist = b.isMounted ? 6.2 : 3.8;
        const tmp = { x: this.playerPos.x + fx * duelDist, z: this.playerPos.z + fz * duelDist };
        this.battlefield.clampEntityPos(tmp, 0.85);
        b.pos.set(tmp.x, this.battlefield.heightAt(tmp.x, tmp.z), tmp.z);
        b.facing = Math.atan2(this.playerPos.x - tmp.x, this.playerPos.z - tmp.z);
        b.rig.root.position.copy(b.pos);
        b.rig.root.rotation.y = b.facing;
      },
      setArmyScale: (scaleId: ArmyScaleId) => {
        if (scaleId in ARMY_SCALE_SPECS) {
          this.armyScaleId = scaleId;
          this.rebuildBattle(this.battleId);
        }
      },
      setDifficulty: (diffId: DifficultyId) => {
        this.setDifficulty(diffId, false);
      },
      getDifficulty: () => ({
        difficultyId: this.difficultyId,
        spec: DIFFICULTY_SPECS[this.difficultyId],
        chronosEnabled: this.chronosEnabled,
        lastStandReady: this.lastStandReady,
      }),
      getPlayerVitals: () => ({
        hp: this.hp,
        maxHp: this.maxHp,
        stamina: this.stamina,
        horseHp: this.horseHp,
        isMounted: this.isMounted,
        clashCooldown: this.clashCooldown,
        playerHitInvuln: this.playerHitInvuln,
        lastStandReady: this.lastStandReady,
      }),
      testDamagePlayer: (dmg: number, unblockable = false, fromBoss = true, isMultiHit = false) => {
        const b = this.foeHeroes[0];
        const fp = this.playerPos.clone().add(new THREE.Vector3(0, 0, -2.5));
        this.damagePlayer(dmg, fp, false, unblockable, fromBoss ? b : undefined, 'high_right', isMultiHit);
      },
      getHeightAt: (x: number, z: number) => this.battlefield?.heightAt(x, z) ?? 0,
      getDaisInfo: () => ({
        gateZ: this.battlefield?.gateZ ?? 0,
        daisPos: this.battlefield?.daisPos ?? null,
        playerPos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
      }),
      getBladeFeel: () => ({
        weaponId: this.weaponId,
        edgeRoll: this.blade.edgeRoll,
        settledRoll: this.blade.settledRoll,
        edgeAlignment: this.blade.edgeAlignment,
        hitDragTimer: this.blade.hitDragTimer,
        impaleTimer: this.blade.impaleTimer,
        handVibAmp: this.blade.handVibAmp,
        hitstopTimer: this.hitstopTimer,
        dismemberCount: this.dismemberCount,
        tipSpeed: this.blade.tipSpeed,
      }),
      testWallHit: (x: number, y: number, z: number) => this.battlefield?.testBladeWallHit({ x, y, z }) ?? false,
      openGate: () => this.battlefield?.openGateNow(),
      equipWeapon: (wid: WeaponId) => {
        if (wid in WEAPON_SPECS) {
          this.weaponId = wid;
          this.equipPlayerWeapon(wid, undefined);
        }
      },
      spawnTestDismember: (mode: 'decap' | 'limb' | 'cleave' = 'decap') => {
        const p = this.playerPos.clone().add(new THREE.Vector3(0, 1.25, -2.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.playerYaw));
        this.siegeFx?.spawnDismemberBurst(p.x, p.y, p.z, 1, -0.3, mode);
        this.siegeFx?.spawnFlyingArmorPiece(p.x - 0.4, p.y + 0.4, p.z, -0.8, -0.5, 'helm');
        this.blood.spawnSpray(p, new THREE.Vector3(1, 0.35, -0.2), 28, 5.2);
      },
      getGrassInfo: () => {
        const g = this.battlefield?.group.getObjectByName('layered-interactive-grass');
        const counts = g
          ? g.children.map((ch) => (ch as THREE.InstancedMesh).count ?? 0)
          : [];
        const tr = GRASS_INTERACT_UNIFORM.uTramplers.value;
        return {
          turfCount: counts[0] ?? 0,
          reedCount: counts[1] ?? 0,
          activeTramplers: tr.filter((v) => v.w > 0.01).length,
          playerTrampler: { x: Number(tr[0].x.toFixed(2)), z: Number(tr[0].y.toFixed(2)), r: tr[0].z, s: tr[0].w },
          wakeStrengths: [1, 2, 3].map((i) => Number(tr[i].w.toFixed(3))),
        };
      },
      getBattleStats: () => {
        const c = this.army?.getCounts() ?? { allyAlive: 0, foeAlive: 0, allyInit: 0, foeInit: 0 };
        const sp = ARMY_SCALE_SPECS[this.armyScaleId];
        return {
          scaleId: this.armyScaleId,
          scaleName: sp.labelZh,
          allyAlive: c.allyAlive,
          foeAlive: c.foeAlive,
          totalActive: c.allyAlive + c.foeAlive,
          totalInit: c.allyInit + c.foeInit,
          allyReserves: this.army?.allyReserves ?? 0,
          foeReserves: this.army?.foeReserves ?? 0,
          horizonCount: sp.horizonCount,
          grandTotalVisual: c.allyAlive + c.foeAlive + sp.horizonCount,
          lastSimMs: this.army?.lastSimMs ?? 0,
          mapHalfW: this.battlefield?.mapHalfW ?? 0,
          gateZ: this.battlefield?.gateZ ?? 0,
          southLimit: this.battlefield?.southLimit ?? 0,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          allyHeroes: this.allyHeroes.map((h) => ({ id: h.profile.id, name: h.profile.nameZh, hp: Math.round(h.hp), mounted: h.isMounted, horse: h.mountRig?.nameZh ?? null })),
          foeHeroes: this.foeHeroes.map((h) => ({ id: h.profile.id, name: h.profile.nameZh, hp: Math.round(h.hp), mounted: h.isMounted, horse: h.mountRig?.nameZh ?? null, dais: h.daisHoldY !== null })),
        };
      },
      toggleCinemaHud: () => this.hud.toggleCinemaHud(),
      toggleKeyLegend: () => this.hud.toggleKeyLegend(),
      setThirdPerson: (on: boolean) => {
        if (this.thirdPerson !== on) this.toggleThirdPerson();
      },
      setAvatar: (heroId: string) => {
        if ((HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[heroId]) {
          this.avatarHeroId = heroId;
          this.rebuildPlayerArmAndAvatar();
          this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson);
        }
      },
      setShield: (style: ShieldStyleId) => {
        this.shieldStyle = style;
        this.rebuildShieldMesh();
        this.rebuildPlayerAvatarShield();
      },
      spawnRam: () => {
        this.siegeAct = 2;
        this.battlefield?.activateRam();
      },
      triggerAct4: () => this.triggerAct4BossEntrance(),
      getAllSwordsmithIds: () => getArmorySwordsmithCatalog().map((x) => x.id),
      getLoadout: () => ({
        weaponId: this.weaponId,
        customSwordsmithId: this.customSwordsmithId,
        label: this.getEquippedWeaponLabel(),
        category: this.fpWeapon?.spec.category,
        avatarHeroId: this.avatarHeroId,
        shieldStyle: this.shieldStyle,
        thirdPerson: this.thirdPerson,
        siegeAct: this.siegeAct,
        ramActive: this.battlefield?.ramActive ?? false,
        checkpoint: this.gateBreachedCheckpoint,
        horseId: this.horseId,
        isMounted: this.isMounted,
        horseSpeed: this.horseSpeed,
        ougiStylePref: this.ougiStylePref,
      }),
      playExecution: (style: OugiStyleId = 'dragon', jumpToSec?: number) => {
        this.startExecutionCinematic(style, this.foeHeroes[0] ?? null, true, true);
        if (typeof jumpToSec === 'number') {
          this.execDirector.scrubTo(jumpToSec);
          this.postfx.render(0.016);
        }
      },
      scrubExecution: (tSec: number) => {
        if (this.execDirector.active) {
          this.execDirector.scrubTo(tSec);
          this.postfx.render(0.016);
        }
      },
      stopExecution: () => {
        if (this.execDirector.active) this.execDirector.skip();
      },
      setMounted: (mounted: boolean, horseId?: HorseId, speed = 0) => {
        if (horseId && horseId in WARHORSE_SPECS) {
          this.horseId = horseId;
          this.rebuildHorseRig();
        }
        this.horseCooldown = 0;
        this.toggleMountHorse(mounted);
        if (mounted) {
          this.horseYaw = this.playerYaw;
          this.horseSpeed = speed;
          if (this.horseRig) {
            this.horseRig.root.position.set(
              this.playerPos.x,
              this.playerPos.y + this.playerEyeHeight + 0.72,
              this.playerPos.z
            );
            this.horseRig.root.rotation.set(0, this.horseYaw, 0);
            this.horseRig.update(this.simTime, 0.016, speed, 0, speed > 10);
          }
        }
      },
      getMountAndExecState: () => {
        const res = this.findExecutionTarget();
        return {
          isMounted: this.isMounted,
          playerYaw: this.playerYaw,
          horseYaw: this.horseYaw,
          horseSpeed: this.horseSpeed,
          playerPos: { x: this.playerPos.x, z: this.playerPos.z },
          lockTarget: this.getActiveLockTarget()?.profile.nameZh ?? null,
          bravery: this.bravery,
          kills: this.kills,
          ougiActive: this.execDirector.active,
          ougiCooldown: this.ougiCooldown,
          execTarget: res.hero?.profile.nameZh ?? null,
          isFreeExecute: res.isFreeExecute,
          foes: this.foeHeroes.map((h) => ({
            id: h.profile.id,
            name: h.profile.nameZh,
            alive: h.alive,
            state: h.state,
            hp: Math.round(h.hp),
            maxHp: h.maxHp,
            isBoss: h.isBoss,
            visible: h.rig.root.visible,
            corpseCleared: h.corpseCleared,
            pos: { x: h.pos.x, z: h.pos.z },
          })),
        };
      },
      qaTestPrepFoe: (idx: number, hpRatio: number, state?: 'staggered' | 'broken') => {
        const h = this.foeHeroes[idx];
        if (!h) return null;
        h.hp = Math.max(1, Math.round(h.maxHp * hpRatio));
        if (state) {
          h.state = state;
          h.stateTimer = 4.0;
          if (state === 'broken') h.fortitude = 0;
        }
        return { name: h.profile.nameZh, hp: h.hp, maxHp: h.maxHp, state: h.state };
      },
      setBravery: (v: number) => {
        this.bravery = v;
        this.ougiCooldown = 0;
      },
      triggerOugi: () => this.triggerOugiExecution(),
      toggleLock: () => {
        this.toggleDuelLock();
      },
      stepUpdate: (dt: number, steps = 1, keys?: string[]) => {
        if (keys) {
          this.keys.clear();
          for (const k of keys) this.keys.add(k);
        }
        for (let i = 0; i < steps; i++) {
          this.stepGameplay(dt);
        }
        if (keys) this.keys.clear();
      },
      spawnTestFireSea: () => {
        if (this.siegeFx) {
          this.siegeFx.spawnFirePatch(this.playerPos.x - 3.6, this.playerPos.z - 12.0, 4.8, 12.0);
          this.siegeFx.spawnFirePatch(this.playerPos.x + 3.8, this.playerPos.z - 13.5, 4.4, 12.0);
        }
      },
      setFreezeRaf: (v: boolean) => {
        this.qaFreezeRaf = v;
      },
      renderOnce: () => {
        if (this.mode === 'playing' && !this.execDirector.active) {
          this.stepGameplay(0.016);
        }
        this.postfx.render(0.016);
      },
      swingDemo: (dx: number, dy: number) => {
        if (this.blade) {
          feedMouseSwingInput(this.blade, dx, dy, this.feel, 0.016);
          this.mouseActivityAccum = Math.min(1.5, this.mouseActivityAccum + Math.hypot(dx, dy) / 28);
        }
      },
      triggerBuckler: () => this.triggerBucklerAction(),
      toggleFeelLab: () => document.getElementById('feel-lab')?.classList.toggle('hidden'),
      getCombatState: () => ({
        tipSpeed: this.blade?.tipSpeed ?? 0,
        ke: this.blade?.kineticEnergy ?? 0,
        posX: this.blade?.pos.x ?? 0,
        posY: this.blade?.pos.y ?? 0,
        targetX: this.blade?.target.x ?? 0,
        targetY: this.blade?.target.y ?? 0,
        timeScale: this.currentTimeScale,
        duelLocked: Boolean(this.getActiveLockTarget()),
        parries: this.parries,
        parryStreak: this.parryStreak,
        riposteBonusTimer: this.riposteBonusTimer,
        hp: this.hp,
        stamina: this.stamina,
        bossState: (this.duelTarget ?? this.foeHeroes[0])?.state,
        bossHp: (this.duelTarget ?? this.foeHeroes[0])?.hp,
        bossMaxHp: (this.duelTarget ?? this.foeHeroes[0])?.maxHp,
        bossPhase: (this.duelTarget ?? this.foeHeroes[0])?.bossPhase,
        bossFortitude: (this.duelTarget ?? this.foeHeroes[0])?.fortitude,
        bossSkill: (this.duelTarget ?? this.foeHeroes[0])?.activeSkill,
        bossTelegraph: (this.duelTarget ?? this.foeHeroes[0])?.getTelegraph(),
        bossDist: (this.duelTarget ?? this.foeHeroes[0])?.pos.distanceTo(this.playerPos) ?? -1,
        gateOpen: this.battlefield?.gateOpen ?? false,
        gateHp: this.battlefield?.gateHp ?? 0,
        playerZ: this.playerPos.z,
        bases: this.battlefield?.bases.map((x) => ({ id: x.id, owner: x.owner, control: Math.round(x.control) })) ?? [],
        allyOrders: this.army?.getAllySquads().map((s) => ({ name: s.nameZh, order: s.order, cz: Math.round(s.cz * 10) / 10 })) ?? [],
      }),
      castStrat: (slot: 0 | 1) => this.castStratagem(slot),
      applyPreset: (id: string) => {
        const pr = TACTIC_PRESETS.find((x) => x.id === id);
        if (pr && this.army) {
          this.army.applyPreset(pr.apply(this.army.getAllySquads().length), !this.battleStarted);
          this.army.refreshSandTableOverlay(this.hasForesight());
        }
      },
      getStats: () => ({
        mode: this.mode,
        battleId: this.battleId,
        roleId: this.roleId,
        weapon: this.getEquippedWeaponLabel(),
        counts: this.army?.getCounts(),
        allyMorale: this.army?.allyMorale,
        foeMorale: this.army?.foeMorale,
        aiPosture: this.army?.aiPosture,
        kills: this.kills,
        parries: this.parries,
        allyHeroPos: this.allyHeroes[0]?.pos.toArray() ?? null,
        allyHeroIds: this.allyHeroes.map((h) => h.profile.id),
        foeHeroPos: this.foeHeroes[0]?.pos.toArray() ?? null,
        deployMode: this.deployMode,
        isMounted: this.isMounted,
        outnumberedMode: Boolean(this.army?.outnumberedMode),
      }),
      setDeployMode: (mode: DeployModeId) => {
        this.setDeployMode(mode, false);
        this.hud.renderDeployModeChips(this.deployMode, this.battleId);
        return {
          deployMode: this.deployMode,
          counts: this.army?.getCounts(),
          allyHeroIds: this.allyHeroes.map((h) => h.profile.id),
          allySquadCount: this.army?.getAllySquads().length ?? 0,
        };
      },
      getDeployMode: () => this.deployMode,
      getVoiceState: () => this.voice.getDebugState(),
      triggerVoiceDialogue: (arcKey: string) => this.voice.debugPlayDialogue(arcKey),
      testBossParryVoice: (heroId: string, streak = 2) => {
        this.voice.onPlayerParry(heroId, streak, this.buildVoiceContext());
        return this.voice.getDebugState();
      },
      getFoeHeroStats: () =>
        this.foeHeroes.map((h) => ({ id: h.profile.id, name: h.profile.nameZh, hp: h.hp, maxHp: h.maxHp, fort: h.fortitude, alive: h.alive })),
      renderNow: () => {
        this.postfx.render(0.016);
      },
    };
  }
}

async function boot(): Promise<void> {
  // Preload bundled Noto Serif SC 900-weight glyphs used on 3D fluttering banners & gate plaques
  // so <canvas> textures paint crisp Chinese calligraphy instead of fallback tofu boxes!
  try {
    const bannerChars = '汉刘关张赵曹董吕袁孙马魏蜀吴华夏侯颜良诸葛虎牢关长坂坡官渡乌巢盾戟弩锐铁血誓';
    await Promise.race([
      Promise.all([
        document.fonts.load('900 120px "Noto Serif SC"', bannerChars),
        document.fonts.load('700 48px "Noto Serif SC"', bannerChars),
        document.fonts.ready,
      ]),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  } catch {
    // Proceed even if font API is restricted
  }
  new ThreeKingdomsGame();
}

void boot();
