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

import {
  createTKMaterialBank,
  GRASS_INTERACT_UNIFORM,
  resetGrassTrail,
  stampGrassScorch,
  stampGrassSlashMow,
  stampGrassTrample,
  stepGrassTrailRecovery,
} from './scene/tkMaterials.ts';
import { BattlefieldPhysicsWorld } from './fx/destructibleProps.ts';
import type { PhysicsImpactEvent } from './fx/destructibleProps.ts';
import { createWeaponFlameMaterial, deriveElementRamp } from './fx/inkFlameVfx.ts';
import {
  BladeGestureRecognizer,
  HERO_GESTURE_ARTS,
  NODE_COORDS,
  buildGesturePatternSVG,
  computeRiftBeatTransform,
  getHeroGestureArts,
} from './combat/gestureArts.ts';
import type { GestureArtDef } from './combat/gestureArts.ts';
import type { GuardDir } from './combat/heroDuelAI.ts';
import { DynamicWeatherSystem } from './fx/dynamicWeather.ts';
import {
  BATTLE_TRAITS,
  MAX_TEMPER_LEVEL,
  TEMPER_COSTS,
  computeBattleScoreAndGrade,
  formatDurationZh,
  getNextRank,
  getRankForMerit,
  getTemperBonuses,
  getWeaponTemperLevel,
  loadPlayerProfile,
  recordCompletedRun,
  savePlayerProfile,
  trySelectOrUnlockTrait,
  tryTemperWeapon,
} from './systems/progressionAndModes.ts';
import type { BattleTraitId, PlayMode, PlayerProfile } from './systems/progressionAndModes.ts';
import type { HeroId } from './data/threeKingdoms.ts';
import type { TKMaterialBank } from './scene/tkMaterials.ts';
import {
  ExecutionCinematicDirector,
  OUGI_CATALOG,
  resolveOugiStyle,
} from './fx/executionCinematic.ts';
import type { OugiStyleId, OugiStylePref } from './fx/executionCinematic.ts';
import { BattleIntroDirector } from './fx/battleIntroDirector.ts';
import { StandoffDuelDirector } from './fx/standoffDirector.ts';
import { buildFirstPersonWarhorse, WARHORSE_SPECS } from './models/tkWarhorse.ts';
import type { FirstPersonWarhorseRig, HorseId } from './models/tkWarhorse.ts';

const SAVE_STORAGE_KEY = 'tk_iron_vow_save_v5';
import { buildTKBattlefield } from './scene/tkBattlefield.ts';
import type { TKBattlefield } from './scene/tkBattlefield.ts';
import { PROXY_MATERIAL, buildFirstPersonArmRig, buildHeroGeneral } from './models/tkCharacters.ts';
import type { HeroCharacterRig } from './models/tkCharacters.ts';

import { ArmySystem } from './battle/armySystem.ts';
import { HeroController } from './combat/heroDuelAI.ts';
import type { HeroSkillEvent, HeroSkillId } from './combat/heroDuelAI.ts';
import { SiegePhysicsAndMusouFX } from './fx/destructionAndSkills.ts';
import { ForgeAudioEngine } from './audio/forgeAudio.ts';
import { VoiceDirector } from './audio/voiceDirector.ts';
import type { VoiceContext } from './audio/voiceDirector.ts';
import { PostFX, type Quality } from './render/postfx.ts';
import { materialRenderKey, mergeRigidPivotByMaterial } from './render/staticBatch.ts';
import {
  GFX_PRESETS,
  brazierBudgetForTier,
  detectPresetMatch,
  loadGraphicsSettings,
  presetLabelZh,
  saveGraphicsSettings,
  skillLightBudgetForTier,
  type GfxPreset,
  type GraphicsSettings,
} from './render/graphicsSettings.ts';
import {
  buildDeviceProfile,
  loadComfortMode,
  loadInvertLookY,
  loadTouchSensitivity,
  saveComfortMode,
  saveControlMode,
  saveInvertLookY,
  type ControlMode,
  type DeviceProfile,
} from './render/deviceProfile.ts';
import { BladeRibbonTrail, CombatEffectsManager } from './fx/combatEffects.ts';
import { BloodSystem } from './fx/bloodSystem.ts';
import { STRAT_COST, ThreeKingdomsHUD } from './ui/hud.ts';
import type { ScreenMode } from './ui/hud.ts';
import { MobileTouchController } from './ui/mobileControls.ts';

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
    const isPlayer = ev.isPlayer ?? (ev.speakerHeroId === this.avatarHeroId);
    const isFoe =
      !isPlayer && ev.speakerHeroId
        ? this.foeHeroes.some((h) => h.profile.id === ev.speakerHeroId)
        : false;
    this.hud?.setVoiceSubtitle(ev.speaker, ev.zh, ev.visible, {
      distMeters: ev.distMeters,
      isFoe,
      isPlayer,
      speakerHeroId: ev.speakerHeroId,
      pan: ev.pan,
    });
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
  private physWorld: BattlefieldPhysicsWorld | null = null;
  private musouCd = 0;
  private sigArtCd = 0;
  private cmdWheelOpen = false;
  // A2: Blade-Lock Clash (锷迫拼刀角力) runtime state
  private clashActive = false;
  private clashTarget: HeroController | null = null;
  private clashProgress = 0.5;
  private clashTimer = 0;
  private bladeClashCd = 0;
  private horsePropRamCd = 0;
  private readonly tmpCamRight = new THREE.Vector3();
  private readonly tmpVoiceDelta = new THREE.Vector3();
  private gateHitCooldown = 0;
  private gateBreachAnnounced = false;
  private bossReleased = false;

  private fpRoot = new THREE.Group();
  private fpPivot = new THREE.Group();
  private fpWeapon: TKWeaponRig | null = null;
  private fpAuraMesh: THREE.Mesh | null = null;
  private fpAuraMat: THREE.ShaderMaterial | null = null;
  private fpAuraColorHex = 0x1eb8ff;
  private fpArmRig: THREE.Group | null = null;
  private fpShield: THREE.Group | null = null;

  // V10.0 Deep Combat Mastery & Footwork State
  private exhaustTimer = 0;
  private evadePunishTimer = 0;
  private wiggleHintCd = 0;
  /** TEMP diagnostics: melee landing telemetry (dev-only readings, no per-frame cost) */
  /** 连段 (hit chain): consecutive landing blows inside a short window raise damage & feed the HUD badge */
  private hitChain = 0;
  /**
   * 连招门槛 (V10.5): the old design required the player to trace a 9-dot glyph with the mouse to cast a 绝学.
   * In a real fight nobody can draw a sigil while five spearmen are stabbing at them, so the art almost never
   * came out. The player now earns it the standard musou way: land `GESTURE_COMBO_REQUIRED` consecutive hits
   * (any mix of grunts / officers / gate) and the 绝学 fires by itself.
   */
  private comboHitCount = 0;
  private comboHitTimer = 0;
  private hitChainTimer = 0;
  private hitChainBest = 0;
  private static readonly HIT_CHAIN_WINDOW = 1.45;
  /** 连招出绝学: consecutive landed hits needed to auto-fire the signature art. */
  private static readonly GESTURE_COMBO_REQUIRED = 6;
  private static readonly GESTURE_COMBO_WINDOW = 4.0;


  private meleeDbg = {
    swings: 0,
    soldierHits: 0,
    soldierKills: 0,
    heroAttempts: 0,
    heroHits: 0,
    heroParried: 0,
    lastTip: null as null | { x: number; y: number; z: number },
    lastBase: null as null | { x: number; y: number; z: number },
    lastGap: null as null | { soldier: number; hero: number },
  };

  private duelTechStats = {
    trueEdgeHits: 0,
    flatHits: 0,
    scrapeHits: 0,
    openGateHits: 0,
    sweetSpotHits: 0,
    evades: 0,
    gestureCasts: 0,
  };

  // V10.0 Arcade 9-Dot Blade-Gesture Secret Arts (`划锋搓招 · 绝学轨迹`)
  private gestureRec = new BladeGestureRecognizer();
  private gestureCodexOpen = false;
  private gesturePadVisible = true;
  private gesturePrimedArt: GestureArtDef | null = null;
  private gesturePrimedTimer = 0;
  private gestureCooldowns: [number, number] = [0, 0];
  private gestureLowBraveryHintCd = 0;
  private gesturePadCtx: CanvasRenderingContext2D | null = null;
  private gesturePadEl: HTMLElement | null = null;
  private gestureReleaseEl: HTMLElement | null = null;
  private gestureLastPaintKey = '';
  private gestureDirectDragging = false;
  private activeGesture: {
    art: GestureArtDef;
    elapsed: number;
    beatsFired: number;
    detonated: boolean;
    aimSteerX: number;
    aimSteerY: number;
    anchorPos: THREE.Vector3;
    anchorYaw: number;
    riftIds: number[];
    riftTickCd: number;
  } | null = null;
  private elLdGdHigh: HTMLElement | null = null;
  private elLdGdLow: HTMLElement | null = null;
  private elLdGdLeft: HTMLElement | null = null;
  private elLdGdRight: HTMLElement | null = null;
  private prevGuardDirKey = '';

  private mode: ScreenMode = 'title';
  private battleStarted = false;
  private battleId: BattleId = 'hulao';
  private roleId: RoleId = 'vanguard';
  private weaponId: WeaponId = 'guandao';
  private customSwordsmithId: string | undefined;
  private customWeaponOverride = false;
  private avatarHeroId = 'guanyu';
  /** QA-only kill switch for the distance LOD, so an A/B can be run on identical frames. */
  private heroLodDisabled = false;
  private shieldStyle: ShieldStyleId = 'buckler';
  private thirdPerson = false;
  private playerAvatarRig: HeroCharacterRig | null = null;
  private playerAvatarShield: THREE.Group | null = null;
  private playerWalkPhase = 0;
  private showcaseGroup = new THREE.Group();
  private showcaseWeapon: TKWeaponRig | null = null;
  private gfxSettings!: GraphicsSettings;
  private defaultGfxPreset: Exclude<GfxPreset, 'custom'> = 'medium';
  private deviceProfile!: DeviceProfile;
  private controlMode: ControlMode = 'desktop';
  private invertLookY = false;
  private comfortMode = false;
  private touchSensitivity = 1.0;
  private mobileControls!: MobileTouchController;
  private onboardPillTimer = 0;
  private onboardShownOnce = false;
  private pendingHeroRosterSync = false;
  private warmupEpoch = 0;
  private smoothedFps = 60;
  // V10.6 「连段中也要能瞄准」：玩家在放招期间主动转视角/推兵器后，短暂让目标锁定只做“轻辅助”，
  // 不再每帧把 yaw/pitch 硬拽回敌人身上（否则鼠标转了 30° 相机自己又转回去，等于锁死方向）。
  private playerAimHoldTimer = 0;
  private statsAccum = 0;
  private lastRenderCalls = 0;
  private tmpShowcasePos = new THREE.Vector3();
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
  private lockedHero: HeroController | null = null; // v9.0 Explicit locked enemy named officer (excludes small soldiers!)
  private lockManualHeld = false; // True when player explicitly pressed [F]/MMB/wheel to hold target up to 72m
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
  private execPrevPhysVis = true;

  // ═══ v9.8「惊鸿 · 破晓」: Opening Campaign Flyover + Ghost-of-Tsushima Standoff Duel (BETA) ═══
  private battleIntro!: BattleIntroDirector;
  private standoff!: StandoffDuelDirector;
  private standoffPrevArmyVis = true;
  private standoffPrevSiegeVis = true;
  private standoffPrevPhysVis = true;
  private standoffPrevMode: ScreenMode = 'title';
  private standoffDuelTarget: HeroController | null = null;
  private lastWeatherFlash = 0;
  private standoffSwitchingBattle = false;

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
  private horseGaitPhase = 0;
  private horseHeaveAmp = 0;
  private horseFovSmoothed = 0;
  private thirdPersonCamPos = new THREE.Vector3();
  private hasThirdPersonCam = false;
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
  private rapidKillStreak = 0;
  private rapidKillTimer = 0;
  private hitstopTimer = 0;
  private wasInHitstop = false;
  private voicePlayerOnly = false;
  private prevStopCatchY = 0;
  private haftThudCd = 0;
  private slowMoTimer = 0;
  private shakeAmp = 0;
  private shakePhase = 0;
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
  // v8.5 Heavy Weapon Feel + C1/C2/C3/D1/D2 State
  private swingSurgeSfxCd = 0;
  private weather: DynamicWeatherSystem | null = null;
  private metaProfile: PlayerProfile = loadPlayerProfile();
  private activeMetaTab: 'forge' | 'modes' | 'chronicle' = 'forge';
  private playMode: PlayMode = 'campaign';
  private duelOpponentId: HeroId = 'lubu';
  private endlessWave = 1;
  private endlessWaveTimer = 0;
  private runHeroKills = 0;
  private runClashesWon = 0;
  private runExecutions = 0;
  private runDamageDealt = 0;
  private runCombo = 0;
  private runMaxCombo = 0;
  private runComboTimer = 0;
  private runMeritEarned = 0;
  private planCamYaw = 0.0;
  private planCamPitch = 0.86;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  // Pre-allocated zero-GC scratch vectors for stepGameplay hot loop (prevents mobile JS GC jitter)
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpMove = new THREE.Vector3();
  private readonly tmpHorseFwd = new THREE.Vector3();
  private readonly tmpCamFwd = new THREE.Vector3();
  private lastViewportW = 0;
  private lastViewportH = 0;
  private lastViewportDpr = 0;
  private lockWorldValidThisFrame = false;
  private contextLost = false;
  private ctxLostEl: HTMLElement | null = null;
  // Cached lock-on HUD DOM refs + last written text/style strings (avoids per-frame DOM thrash)
  private lockHudDomReady = false;
  private elLockDiamond: HTMLElement | null = null;
  private elStratFBtn: HTMLElement | null = null;
  private elStratFName: HTMLElement | null = null;
  private elLdName: HTMLElement | null = null;
  private elLdDist: HTMLElement | null = null;
  private elLdHpFill: HTMLElement | null = null;
  private elLdPosFill: HTMLElement | null = null;
  private elLdSwitch: HTMLElement | null = null;
  private prevStratFText = '';
  private prevLdName = '';
  private prevLdDist = '';
  private prevLdHpW = '';
  private prevLdPosW = '';
  private prevLdSwitch = '';

  private qaCamOverride: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  /** Guards the one-time lossless prop merge so battle rebuilds redo it exactly once. */
  private siegeFxPropsBatched = false;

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
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private tmpLockWorld = new THREE.Vector3();
  private tmpThirdPersonLook = new THREE.Vector3();
  private hasThirdPersonLook = false;
  private lockTrackHero: HeroController | null = null;
  private lockTrackLockedIn = false;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    // MSAA is the single most expensive thing a mobile GPU can be asked to do at native resolution:
    // a 4× multisampled backbuffer costs ~4× the colour/depth bandwidth and the resolve pass on top.
    // On the phone profile we render without MSAA and lean on the adaptive-resolution floor instead;
    // desktop keeps it. Edge quality is preserved by keeping pixel ratio >= 1.25 (see deviceProfile).
    const mobileFormFactor = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !mobileFormFactor,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    // Cap DPR at 1.5 (cuts Retina/4K pixel count by ~44% with virtually zero visual sharpness loss!)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;

    // Graceful WebGL context-loss recovery (prevents silent black screen on mobile WebView backgrounding!)
    this.canvas.addEventListener(
      'webglcontextlost',
      (ev) => {
        ev.preventDefault();
        this.contextLost = true;
        if (!this.ctxLostEl) {
          const el = document.createElement('div');
          el.className = 'tk-ctx-lost-banner';
          el.innerHTML =
            '<div>图形渲染上下文已暂停（切后台或内存紧张）<br><small style="opacity:.78">正在尝试自动恢复画面…</small></div>' +
            '<button type="button">重新加载画面</button>';
          el.querySelector('button')?.addEventListener('click', () => window.location.reload());
          document.body.appendChild(el);
          this.ctxLostEl = el;
        }
        this.ctxLostEl.style.display = 'flex';
      },
      false
    );
    this.canvas.addEventListener(
      'webglcontextrestored',
      () => {
        this.contextLost = false;
        if (this.ctxLostEl) this.ctxLostEl.style.display = 'none';
        this.lastViewportW = 0;
        this.syncRendererDpr();
        this.warmUpBattleShaders();
      },
      false
    );

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.06, 860);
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
    // Apply the real per-GPU anisotropy ceiling once, after the bank exists: ask for as much as the
    // device actually supports (distant ground/wall sharpness at grazing angles is nearly free).
    this.mats.setMaxAnisotropy(Math.floor(this.renderer.capabilities.getMaxAnisotropy() || 1));

    this.fx = new CombatEffectsManager(this.scene);
    this.blood = new BloodSystem(this.scene, (x, z, sc) => this.battlefield?.addBloodSplat(x, z, sc));
    this.bladeTrail = new BladeRibbonTrail(this.scene, 14, 0xf2d394);

    this.hud = new ThreeKingdomsHUD({
      onSelectBattle: (id) => {
        if (this.battleId !== id) {
          this.battleId = id;
          this.rebuildBattle(id);
        }
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId, this.avatarHeroId);
        this.saveProfile();
      },
      onSelectRole: (id) => {
        this.applyRole(id, false);
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId, this.avatarHeroId);
        this.saveProfile();
      },
      onSelectWeapon: (id, customSw) => {
        this.weaponId = id;
        this.customSwordsmithId = customSw;
        this.customWeaponOverride = true;
        this.equipPlayerWeapon(id, customSw, true);
      this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId, this.avatarHeroId);
      this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, false, this.horseId, this.ougiStylePref);
      this.rebuildPlayerArmAndAvatar();
      this.saveProfile();
      },
      onSelectHeroVoice: (heroId) => {
        const hp = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[heroId];
        if (!hp) return;
        this.audio.unlock();
        this.voice.unlock();
        const prev = this.avatarHeroId;
        this.avatarHeroId = heroId;
        // v9.5 Auto-equip the selected hero's iconic signature weapon (e.g. 张飞 → 丈八蛇矛, 吕布 → 方天画戟,
        // 赵云 → 龙胆亮银枪, 关羽 → 青龙偃月刀) on BOTH Title & Council screens!
        // Players can still freely pick ANY weapon/role right afterward for unrestricted mix-and-match.
        if (hp.weapon in WEAPON_SPECS) {
          this.weaponId = hp.weapon;
          this.customSwordsmithId = undefined;
          this.customWeaponOverride = false;
          this.equipPlayerWeapon(this.weaponId, undefined, false);
        }
        this.rebuildPlayerArmAndAvatar();
        if (prev !== heroId && !this.battleStarted && this.battlefield) {
          // Defer full battlefield rebuild until battle launch so switching heroes on Title/Council is instant (~3ms)!
          this.pendingHeroRosterSync = true;
        }
        this.audio.playWarDrum(1, 0.22);
        this.hud.renderHeroVoiceSelectors(this.avatarHeroId);
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId, this.avatarHeroId);
        this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson, this.horseId, this.ougiStylePref);
        if (this.mode === 'council') {
          const sigWepName = WEAPON_SPECS[this.weaponId]?.nameZh ?? '';
          const noteEl = document.getElementById('council-voice-preview-line');
          if (noteEl && sigWepName) {
            noteEl.textContent = `${hp.nameZh} · 已配发专属兵器「${sigWepName}」（右侧仍可自由混搭任意兵器）`;
            noteEl.classList.remove('hidden');
          }
        }
        this.saveProfile();
      },
      onPreviewHeroVoice: (heroId) => {
        this.audio.unlock();
        this.voice.unlock();
        const res = this.voice.previewHeroVoice(heroId);
        return { ok: res.ok, speaker: res.speaker, zh: res.zh };
      },
      onSelectAvatar: (heroId) => {
        const hp = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[heroId];
        if (!hp) return;
        this.avatarHeroId = heroId;
        if (hp.weapon in WEAPON_SPECS) {
          this.weaponId = hp.weapon;
          this.customSwordsmithId = undefined;
          this.customWeaponOverride = false;
          this.equipPlayerWeapon(this.weaponId, undefined, false);
        }
        this.rebuildPlayerArmAndAvatar();
        this.audio.playWarDrum(1, 0.24);
        const sigWepName = WEAPON_SPECS[this.weaponId]?.nameZh ?? '';
        this.hud.pushCallout(
          `【换将】${hp.nameZh} · 已配发专属兵器「${sigWepName}」（可继续自由换兵）`,
          '#ffe59c',
          1.45
        );
        this.hud.renderHeroVoiceSelectors(this.avatarHeroId);
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId, this.avatarHeroId);
        this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson, this.horseId, this.ougiStylePref);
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
        this.voice.unlock();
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
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId, this.avatarHeroId);
      },
      onQuickBattle: () => {
        this.audio.unlock();
        this.voice.unlock();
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
        this.hud.renderHeroVoiceSelectors(this.avatarHeroId);
        this.hud.setScreen('title');
      },
      onStartPlanning: () => {
        this.audio.unlock();
        this.voice.unlock();
        this.audio.playRallyGong();
        this.enterPlanning(false);
      },
      onStartBattle: () => {
        this.audio.unlock();
        this.voice.unlock();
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
      onCycleQuality: () => {
        const order: Array<Exclude<GfxPreset, 'custom'>> = ['high', 'medium', 'low', 'mobile'];
        const cur = this.gfxSettings.preset === 'ultra' || this.gfxSettings.preset === 'custom' ? 'high' : this.gfxSettings.preset;
        const next = order[(order.indexOf(cur) + 1) % order.length];
        this.applyGraphicsSettings({ ...GFX_PRESETS[next], showPerf: this.gfxSettings.showPerf }, true);
        this.hud.pushCallout(`画质已切换：${presetLabelZh(next)}`, '#ffe296', 1.4);
      },
      onSelectGfxPreset: (preset) => {
        const next: GraphicsSettings = { ...GFX_PRESETS[preset], showPerf: this.gfxSettings.showPerf };
        this.applyGraphicsSettings(next, true);
        const tips: Record<Exclude<GfxPreset, 'custom'>, string> = {
          ultra: '极高画质（全动态2048阴影 + AO + 泛光 + 高细节LOD）',
          high: '高画质（RTX 4070/5070 推荐 · 2048阴影 + 半分辨率AO与泛光）',
          medium: '中画质推荐（RTX 2060/3060 稳帧 · 静态+主将阴影，关闭高耗AO）',
          low: '低画质极速（轻薄本/核显流畅 · 直出渲染通道）',
          mobile: '手机省电（关闭阴影与后处理 · 直出渲染 + 轻植被防发热）',
        };
        this.hud.pushCallout(`已应用：${tips[preset]}`, '#ffe296', 1.6);
      },
      onChangeGfxSetting: (patch) => {
        const merged: GraphicsSettings = { ...this.gfxSettings, ...patch };
        merged.preset = detectPresetMatch(merged);
        this.applyGraphicsSettings(merged, true);
      },
      onResetGfxSettings: () => {
        this.applyGraphicsSettings({ ...GFX_PRESETS[this.defaultGfxPreset] }, true);
        this.hud.pushCallout(`已恢复默认画质（${presetLabelZh(this.defaultGfxPreset)}）`, '#ffe296', 1.4);
      },
      onGfxModalToggled: (open) => {
        if (open) {
          this.exitPointerLock();
          this.hud.syncGraphicsSettings(this.gfxSettings);
          this.hud.setMuteLabel(this.muted);
          this.refreshGfxLiveStats();
        }
      },
      onToggleMute: () => {
        this.muted = !this.muted;
        this.audio.setMuted(this.muted);
        this.voice.setMuted(this.muted);
        this.hud.setMuteLabel(this.muted);
      },
      onToggleVoiceScope: () => {
        this.voicePlayerOnly = !this.voicePlayerOnly;
        this.voice.setPlayerOnlyMode(this.voicePlayerOnly);
        this.hud.setVoiceScopeLabel(this.voicePlayerOnly);
        this.hud.pushCallout(
          this.voicePlayerOnly
            ? '【语音】已切换为「仅播当前主将语音」'
            : '【语音】已切换为「全场名将 3D 空间语音」',
          '#ffe4a4',
          1.45
        );
        this.saveProfile();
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
        if (!open) {
          this.clashFlashLight.intensity = 0;
          this.clashFlashLight.color.setHex(0xffdd94);
        }
        this.showcaseGroup.visible = open;
      },
    });

    this.deviceProfile = buildDeviceProfile(this.renderer.getContext());
    this.controlMode = this.deviceProfile.controlMode;
    this.invertLookY = loadInvertLookY();
    this.comfortMode = loadComfortMode();
    this.postfx.setComfortMode(this.comfortMode);
    this.touchSensitivity = loadTouchSensitivity();
    this.defaultGfxPreset = this.deviceProfile.defaultGfxPreset;
    this.armyScaleId = this.deviceProfile.defaultArmyScale;
    this.camera.far = this.deviceProfile.cameraFar;
    this.camera.updateProjectionMatrix();
    this.voice.setMobileLazyMode(this.deviceProfile.lazyVoicePreload);
    // Sharpness fix: the cap is now derived from the ACTUAL panel (devicePixelRatio) + GPU tier
    // instead of a flat 1.0, so phones stop rendering at one ninth of their panel and stretching it.
    this.gfxSettings = loadGraphicsSettings(this.defaultGfxPreset, this.deviceProfile.recommendedDprCap);
    // If launched explicitly into mobile mode (phone or ?mobile=1), ensure mobile-safe budget on first entry
    if (this.controlMode === 'mobile' && (this.gfxSettings.preset === 'ultra' || this.gfxSettings.preset === 'high')) {
      this.gfxSettings = {
        ...GFX_PRESETS.mobile,
        dprCap: this.deviceProfile.recommendedDprCap,
        showPerf: this.gfxSettings.showPerf,
      };
    }
    this.initMetaHubUi();
    this.postfx.onQualityChange = (q: Quality) => {
      // Triggered when adaptive autoTune gently steps down AO/Bloom under sustained lag
      if (!this.gfxSettings.autoTune) return;
      const updated: GraphicsSettings = {
        ...this.gfxSettings,
        ao: q === 'high',
        bloom: q !== 'low',
        // Never silently strip ALL shadows off desktop GPUs during transient lag spikes!
        shadowMode:
          this.controlMode === 'mobile' && q === 'low'
            ? 'off'
            : q !== 'high' && this.gfxSettings.shadowMode === 'full'
              ? 'static_hero'
              : this.gfxSettings.shadowMode,
        dprCap: Math.min(this.gfxSettings.dprCap, q === 'high' ? 1.5 : q === 'medium' ? 1.25 : 1.0),
      };
      updated.preset = detectPresetMatch(updated);
      this.gfxSettings = updated;
      this.postfx.setDirectFastPath(updated.preset === 'mobile' || updated.preset === 'low' || (!updated.ao && !updated.bloom));
      this.syncRendererDpr();
      this.applySceneGraphicsSettings();
      this.hud.syncGraphicsSettings(this.gfxSettings);
    };
    this.postfx.setMobileTarget(this.controlMode === 'mobile');
    // ── Adaptive resolution (fill-rate bound frames) ──
    this.postfx.onRequestLowerDpr = () => {
      // Thermal / heavy-siege safety valve for phones, integrated GPUs & RTX 2060 under burst load
      if (!this.gfxSettings.autoTune) return;
      const floor = this.controlMode === 'mobile' ? 0.85 : 0.7;
      if (this.gfxSettings.dprCap <= floor + 0.001) return;
      const nextDpr = Math.max(floor, Math.round((this.gfxSettings.dprCap - 0.12) * 100) / 100);
      this.gfxSettings = { ...this.gfxSettings, dprCap: nextDpr };
      this.gfxSettings.preset = detectPresetMatch(this.gfxSettings);
      this.syncRendererDpr();
      this.hud.syncGraphicsSettings(this.gfxSettings);
    };
    this.postfx.onRequestRaiseDpr = () => {
      if (!this.gfxSettings.autoTune) return;
      const ceiling = this.controlMode === 'mobile'
        ? this.deviceProfile.recommendedDprCap
        : Math.min(window.devicePixelRatio || 1, 1.75);
      if (this.gfxSettings.dprCap >= ceiling - 0.001) return;
      const nextDpr = Math.min(ceiling, Math.round((this.gfxSettings.dprCap + 0.12) * 100) / 100);
      this.gfxSettings = { ...this.gfxSettings, dprCap: nextDpr };
      this.gfxSettings.preset = detectPresetMatch(this.gfxSettings);
      this.syncRendererDpr();
      this.hud.syncGraphicsSettings(this.gfxSettings);
    };
    // ── Adaptive DETAIL (draw-call bound frames: resolution would not have helped) ──
    this.postfx.onRequestLowerDetail = () => {
      if (!this.gfxSettings.autoTune) return;
      const s0 = this.gfxSettings;
      let next: GraphicsSettings | null = null;
      if (s0.vfxDensity === 'high') next = { ...s0, vfxDensity: 'medium' };
      else if (s0.foliageDensity > 0.7) next = { ...s0, foliageDensity: 0.7 };
      else if (s0.vfxDensity === 'medium') next = { ...s0, vfxDensity: 'low' };
      else if (s0.foliageDensity > 0.35) next = { ...s0, foliageDensity: 0.35 };
      else if (this.armyScaleId === 'grand') {
        this.armyScaleId = 'smooth';
        this.hud.renderArmyScaleChips(this.armyScaleId);
        this.pendingHeroRosterSync = true;
        this.hud.pushCallout('【自适应画质】同屏人数已微调以保住帧率', '#ffe49e', 1.3);
        return;
      }
      if (!next) return;
      this.gfxSettings = { ...next, preset: detectPresetMatch(next) };
      this.applySceneGraphicsSettings();
      this.hud.syncGraphicsSettings(this.gfxSettings);
    };
    this.postfx.onRequestRaiseDetail = () => {
      if (!this.gfxSettings.autoTune) return;
      const s0 = this.gfxSettings;
      const base = GFX_PRESETS[this.controlMode === 'mobile' ? 'mobile' : this.deviceProfile.gpuTier === 'low' ? 'low' : 'high'];
      let next: GraphicsSettings | null = null;
      if (s0.foliageDensity < base.foliageDensity - 0.01) {
        next = { ...s0, foliageDensity: Math.min(base.foliageDensity, s0.foliageDensity + 0.15) };
      } else if (s0.vfxDensity !== base.vfxDensity) {
        next = { ...s0, vfxDensity: base.vfxDensity };
      }
      if (!next) return;
      this.gfxSettings = { ...next, preset: detectPresetMatch(next) };
      this.applySceneGraphicsSettings();
      this.hud.syncGraphicsSettings(this.gfxSettings);
    };
    this.applyGraphicsSettings(this.gfxSettings, false);
    this.initMobileControls();

    this.execDirector = new ExecutionCinematicDirector(this.scene, this.mats, {
      onTimeStop: () => this.audio.playOugiTimeStop(),
      onWhoosh: () => this.audio.playCloseDodgeWhoosh(),
      onInkSlash: () => this.audio.playOugiInkSlash(),
      onSteelRing: (hz) => this.audio.playSteelClash(hz, 0.82, true, 0),
      onDrum: (hits, vol) => this.audio.playWarDrum(hits, vol),
      onSealStamp: () => this.audio.playOugiSealStamp(),
    });
    this.execDirector.onDriveLight = (slot, x, y, z, colorHex, intensity, distance) => {
      this.siegeFx?.inkFx.setBorrowedLight(slot, x, y, z, colorHex, intensity, distance);
    };
    this.execDirector.onSetKurosawa = (amount) => {
      this.postfx?.setKurosawa(amount);
    };

    // v9.8: Initialize Opening Campaign Crane Flyover & 「孤刃一闪」 Standoff Duel Director
    this.battleIntro = new BattleIntroDirector();
    this.standoff = new StandoffDuelDirector(this.scene, this.mats);
    document.getElementById('btn-standoff-title')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playWarDrum(1, 0.36);
      this.startStandoffMode('gauntlet');
    });
    document.getElementById('btn-standoff-council')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playWarDrum(1, 0.36);
      this.startStandoffMode('gauntlet');
    });
    document.getElementById('btn-hud-standoff')?.addEventListener('click', () => {
      this.audio.unlock();
      this.startStandoffMode('battle_duel');
    });
    this.initGestureArtsUI();

    this.applyRole('vanguard', true);
    this.loadSavedProfile();
    this.voice.setPlayerOnlyMode(this.voicePlayerOnly);
    this.hud.setVoiceScopeLabel(this.voicePlayerOnly);
    this.hud.renderHeroVoiceSelectors(this.avatarHeroId);
    this.rebuildBattle(this.battleId);
    this.rebuildHorseRig();
    this.bindInput();
    this.exposeQAHook();

    this.fpRoot.visible = false;
    this.hud.setScreen('title');
    this.loop();
  }

  private showOnboardPill(): void {
    const el = document.getElementById('hud-onboard-pill');
    if (!el) return;
    el.innerHTML =
      this.controlMode === 'mobile'
        ? '<b>左摇杆</b>移动 · <b>右屏滑动</b>转视角 · 点/划<b>「斩」</b>挥刃 · <b>锁将</b>瞄准敌将'
        : '<b>晃动鼠标</b>挥刃 · <b>WASD</b>走位 · <b>[E]</b>弹反 · <b>[F]</b>锁敌将 · <b>[R]</b>水墨处决';
    el.classList.remove('hidden');
    el.style.opacity = '1';
    this.onboardPillTimer = 5.0;
  }

  private dismissOnboardPill(): void {
    this.onboardPillTimer = 0;
    const el = document.getElementById('hud-onboard-pill');
    if (!el || el.classList.contains('hidden')) return;
    el.style.opacity = '0';
    window.setTimeout(() => {
      if (this.onboardPillTimer <= 0) el.classList.add('hidden');
    }, 360);
  }

  private initMobileControls(): void {
    this.mobileControls = new MobileTouchController({
      onFirstTouch: () => {
        this.audio.unlock();
        this.voice.unlock();
      },
      onLookDelta: (dx, dy) => {
        if (this.mode !== 'playing' || this.hud.armoryOpen || this.hud.gfxOpen || this.execDirector?.active) return;
        const lockTarget = this.getActiveLockTarget();
        if (lockTarget) {
          // v9.9 When target-locked on an enemy general: NEVER rotate camera yaw or pitch (stays locked until user unlocks!).
          // Instead, the entire right-hand drag zone acts as a pure, free-angle physical sword-duel pad just like PC!
          if (this.clashActive) {
            this.boostBladeLockClash(Math.min(0.14, Math.hypot(dx, dy) * 0.004));
            return;
          }
          if (this.clashStruggleTimer > 0) {
            const clashBoost = this.metaProfile.equippedTrait === 'iron_parry' ? 1.35 : 1.0;
            this.clashStrugglePower = Math.min(1, this.clashStrugglePower + Math.hypot(dx, dy) * 0.0024 * clashBoost);
          }
          if (this.activeGesture) {
            const gSens = 0.0040 * this.touchSensitivity * this.feel.mouseSensitivity;
            this.playerYaw -= dx * gSens;
            const ySign = this.invertLookY ? 1 : -1;
            this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + ySign * dy * gSens * 0.72, -0.52, 0.48);
            if (this.activeGesture.art.controlMode === 'steer_weapon') {
              this.activeGesture.aimSteerX = THREE.MathUtils.clamp(this.activeGesture.aimSteerX + dx * 0.0042, -0.65, 0.65);
              this.activeGesture.aimSteerY = THREE.MathUtils.clamp(this.activeGesture.aimSteerY - dy * 0.0036, -0.45, 0.45);
            }
            this.playerAimHoldTimer = 0.30;
            // V10.6 「连段里兵器也得听我的」: keep feeding the real first-person blade so the polearm keeps
            // tracking the mouse mid-combo instead of freezing into the choreographed pose. Aiming/read is the
            // whole point of a combo here, so the weapon never locks during an art.
            if (this.blade && !this.isHoldingCrossbow()) {
              feedMouseSwingInput(this.blade, dx * 1.55, dy * 1.55, this.feel, 1 / 60, this.fpWeapon?.spec?.massKg ?? 1.2);
            }
            return;
          }
          if (this.blade && !this.isHoldingCrossbow()) {
            feedMouseSwingInput(this.blade, dx * 1.85, dy * 1.85, this.feel, 1 / 60, this.fpWeapon?.spec?.massKg ?? 1.2);
            this.feedBladeGestureDelta(dx * 1.45, dy * 1.45, 1 / 60, this.touchSensitivity, true);
          }
          this.mouseActivityAccum = Math.min(1.5, this.mouseActivityAccum + Math.hypot(dx, dy) * 0.018);
          this.dismissOnboardPill();
          return;
        }
        // Unlocked free view: verified right-handed Three.js Y-up sign
        // Drag RIGHT (dx > 0) → yaw decreases → fwd=(-sin(yaw),0,-cos(yaw)) turns RIGHT (+X)!
        const sens = 0.0046 * this.touchSensitivity * this.feel.mouseSensitivity;
        this.playerYaw -= dx * sens;
        // Default non-inverted FPS pitch: drag UP (dy < 0) → pitch increases → nose tilts UP (+Y)!
        const ySign = this.invertLookY ? 1 : -1;
        this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + ySign * dy * sens * 0.72, -0.48, 0.44);
        // Mirror desktop hover mousemove: weapon naturally tracks & cleaves during unlocked sweeps!
        if (this.activeGesture) {
          if (this.activeGesture.art.controlMode === 'steer_weapon') {
            this.activeGesture.aimSteerX = THREE.MathUtils.clamp(this.activeGesture.aimSteerX + dx * 0.0036, -0.65, 0.65);
            this.activeGesture.aimSteerY = THREE.MathUtils.clamp(this.activeGesture.aimSteerY - dy * 0.0030, -0.45, 0.45);
          }
          this.playerAimHoldTimer = 0.30;
          // V10.6: the blade keeps answering the mouse while the art plays (same as pointer-lock path).
          if (this.blade && !this.isHoldingCrossbow()) {
            feedMouseSwingInput(this.blade, dx * 0.80, dy * 0.80, this.feel, 1 / 60, this.fpWeapon?.spec?.massKg ?? 1.2);
          }
        } else if (this.blade && !this.isHoldingCrossbow()) {
          feedMouseSwingInput(this.blade, dx * 0.92, dy * 0.92, this.feel, 1 / 60, this.fpWeapon?.spec?.massKg ?? 1.2);
          this.feedBladeGestureDelta(dx * 1.15, dy * 1.15, 1 / 60, this.touchSensitivity, true);
        }
        this.mouseActivityAccum = Math.min(1.5, this.mouseActivityAccum + Math.hypot(dx, dy) * 0.014);
        this.dismissOnboardPill();
      },
      onSlashImpulse: (dx, dy, powerGrip, rawDx, rawDy) => {
        if (this.mode !== 'playing' || !this.blade || this.hud.armoryOpen || this.hud.gfxOpen) return;
        const isManualSwipe = rawDx !== undefined;
        if (this.isHoldingCrossbow()) {
          if (isManualSwipe) {
            const aimSens = 0.0040 * this.touchSensitivity * this.feel.mouseSensitivity;
            const ySign = this.invertLookY ? 1 : -1;
            this.playerYaw -= (rawDx ?? 0) * aimSens;
            this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + ySign * (rawDy ?? 0) * aimSens * 0.65, -0.75, 0.65);
          }
          return;
        }
        if (this.clashActive) {
          this.boostBladeLockClash(0.14);
          return;
        }
        if (this.clashStruggleTimer > 0) {
          const clashBoost = this.metaProfile.equippedTrait === 'iron_parry' ? 1.35 : 1.0;
          this.clashStrugglePower = Math.min(1, this.clashStrugglePower + Math.hypot(dx, dy) * 0.0024 * clashBoost);
        }
        if (this.activeGesture) {
          if (isManualSwipe) {
            const lookSens = 0.0038 * this.touchSensitivity * this.feel.mouseSensitivity;
            const ySign = this.invertLookY ? 1 : -1;
            this.playerYaw -= (rawDx ?? 0) * lookSens;
            this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + ySign * (rawDy ?? 0) * lookSens * 0.55, -0.52, 0.48);
            if (this.activeGesture.art.controlMode === 'steer_weapon') {
              this.activeGesture.aimSteerX = THREE.MathUtils.clamp(this.activeGesture.aimSteerX + (rawDx ?? 0) * 0.0042, -0.65, 0.65);
              this.activeGesture.aimSteerY = THREE.MathUtils.clamp(this.activeGesture.aimSteerY - (rawDy ?? 0) * 0.0036, -0.45, 0.45);
            }
            this.playerAimHoldTimer = 0.30;
            // V10.6: phone/tablet swipes keep steering the steel too, not just the camera.
            if (this.blade && !this.isHoldingCrossbow()) {
              feedMouseSwingInput(this.blade, (rawDx ?? 0) * 0.85, (rawDy ?? 0) * 0.85, this.feel, 1 / 60, this.fpWeapon?.spec?.massKg ?? 1.2);
            }
          }
          return;
        }
        const mult = powerGrip ? 1.28 : 1.0;
        feedMouseSwingInput(this.blade, dx * mult, dy * mult, this.feel, 1 / 60, this.fpWeapon?.spec?.massKg ?? 1.2);
        if (isManualSwipe) {
          this.feedBladeGestureDelta((rawDx ?? dx) * 1.55, (rawDy ?? dy) * 1.55, 1 / 60, this.touchSensitivity, true);
        }
        // v9.9 Unlocked manual swipe on `斩` also turns the camera smoothly (matching desktop feel!).
        // Once target-locked (`lockTarget !== null`), swiping ONLY swings the blade until user unlocks!
        // Tap auto-combo (`rawDx === undefined`) never turns the camera so taps stay rock-steady.
        if (isManualSwipe && !this.getActiveLockTarget()) {
          const lookSens = 0.0038 * this.touchSensitivity * this.feel.mouseSensitivity;
          const ySign = this.invertLookY ? 1 : -1;
          this.playerYaw -= (rawDx ?? 0) * lookSens;
          this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + ySign * (rawDy ?? 0) * lookSens * 0.44, -0.48, 0.44);
        }
        this.mouseActivityAccum = Math.min(1.5, this.mouseActivityAccum + Math.hypot(dx, dy) * 0.018);
        this.dismissOnboardPill();
      },
      onSlashHoldChange: (held) => {
        this.isLmbDown = held;
        if (held && this.mode === 'playing' && !this.isHoldingCrossbow()) {
          this.voice.onPlayerAttackEffort(this.buildVoiceContext(), 'swing');
        }
      },
      onThrustHoldChange: (held) => {
        this.isRmbDown = held;
        if (held && this.mode === 'playing' && !this.isHoldingCrossbow()) {
          this.voice.onPlayerAttackEffort(this.buildVoiceContext(), 'thrust');
        }
      },
      onTryRangedFire: () => {
        if (this.mode === 'playing' && this.isHoldingCrossbow()) {
          this.tryFireCrossbow();
          return true;
        }
        return false;
      },
      onParry: () => {
        if (this.mode !== 'playing') return;
        if (this.clashActive) this.boostBladeLockClash(0.16);
        else this.triggerBucklerAction();
      },
      onDodge: () => {
        if (this.mode !== 'playing') return;
        if (this.dodgeCooldown <= 0 && this.stamina >= 16) this.triggerDodge();
      },
      onToggleLock: () => {
        if (this.mode === 'playing') this.toggleDuelLock();
      },
      onCycleLock: () => {
        if (this.mode === 'playing') this.cycleLockTarget(1);
      },
      onWeaponArt: () => {
        if (this.mode === 'playing') this.triggerWeaponSignatureArt();
      },
      onMusou: () => {
        if (this.mode === 'playing') this.castPlayerMusou();
      },
      onExecute: () => {
        if (this.mode === 'playing') this.triggerOugiExecution();
      },
      onStratagem: (slot) => {
        if (this.mode === 'playing') this.castStratagem(slot);
      },
      onHorse: () => {
        if (this.mode !== 'playing') return;
        const was = this.isMounted;
        this.toggleMountHorse();
        if (!was && this.isMounted) this.voice.onManualMount(this.buildVoiceContext());
      },
      onCommandWheel: () => {
        if (this.mode !== 'playing') return;
        this.cmdWheelOpen = !this.cmdWheelOpen;
        this.hud.setCommandWheelOpen(this.cmdWheelOpen);
      },
      onSandTable: () => {
        if (this.mode === 'playing') this.enterPlanning(true);
        else if (this.mode === 'planning') this.enterPlaying(!this.battleStarted);
      },
      onInteract: () => {
        if (this.mode === 'playing') this.triggerSceneInteract();
      },
      onChiburi: () => {
        if (this.mode !== 'playing') return;
        if (this.isMounted) {
          this.playerYaw = this.horseYaw;
          this.hud.pushCallout('【回正视角】已对齐马首方向', '#ffe49e', 0.85);
        } else {
          this.chiburiFlick();
        }
      },
      onArmory: () => {
        this.hud.setArmoryOpen(!this.hud.armoryOpen);
      },
      onGraphics: () => {
        this.hud.setGraphicsOpen(!this.hud.gfxOpen);
      },
      onMute: () => {
        this.muted = !this.muted;
        this.audio.setMuted(this.muted);
        this.voice.setMuted(this.muted);
        this.hud.setMuteLabel(this.muted);
      },
      onMenu: () => {
        this.exitPointerLock();
        this.mobileControls.resetAllInputs();
        this.mode = 'council';
        this.fpRoot.visible = false;
        this.hud.setScreen('council');
        this.hud.renderCouncil(this.battleId, this.roleId, this.weaponId, this.customSwordsmithId, this.avatarHeroId);
      },
      onSkipCinematic: () => {
        if (this.execDirector?.active) this.execDirector.skip();
      },
    });

    this.mobileControls.setEnabled(this.controlMode === 'mobile');

    // Wire Title / Council one-click PC ↔ Mobile switches & Settings controls
    const toggleMode = () => {
      const next: ControlMode = this.controlMode === 'mobile' ? 'desktop' : 'mobile';
      this.setControlMode(next, true, true);
    };
    document.getElementById('btn-mode-title')?.addEventListener('click', toggleMode);
    document.getElementById('btn-mode-council')?.addEventListener('click', toggleMode);

    document.querySelectorAll<HTMLButtonElement>('#gfx-mode-seg button[data-ctrl-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.ctrlMode as ControlMode;
        if (m === 'desktop' || m === 'mobile') this.setControlMode(m, true, true);
      });
    });

    const invChk = document.getElementById('gfx-chk-invert-y') as HTMLInputElement | null;
    if (invChk) {
      invChk.checked = this.invertLookY;
      invChk.addEventListener('change', () => {
        this.invertLookY = invChk.checked;
        saveInvertLookY(this.invertLookY);
      });
    }

    const comfortChk = document.getElementById('gfx-chk-comfort') as HTMLInputElement | null;
    if (comfortChk) {
      comfortChk.checked = this.comfortMode;
      comfortChk.addEventListener('change', () => {
        this.comfortMode = comfortChk.checked;
        saveComfortMode(this.comfortMode);
        this.postfx.setComfortMode(this.comfortMode);
        this.hud.pushCallout(
          this.comfortMode
            ? '【防眩晕舒适模式已开启】关闭步行晃动与色差，大幅柔化震屏与镜头缩放'
            : '【默认动感镜头已恢复】标准震屏、挥刃倾角与冲击缩放',
          '#ffe49e',
          1.6
        );
      });
    }

    const gpuBadge = document.getElementById('gfx-gpu-badge');
    if (gpuBadge) {
      gpuBadge.textContent = this.deviceProfile.summaryZh;
      gpuBadge.title = `识别显卡：${this.deviceProfile.gpuLabel} · 档位：${this.deviceProfile.gpuTier}`;
    }

    this.syncControlModeUi();
  }

  private syncControlModeUi(): void {
    const isMob = this.controlMode === 'mobile';
    const label = isMob ? '手机触屏版 ⇄' : '电脑键鼠版 ⇄';
    const b1 = document.getElementById('btn-mode-title');
    const b2 = document.getElementById('btn-mode-council');
    if (b1) b1.textContent = label;
    if (b2) b2.textContent = label;
    document.querySelectorAll<HTMLButtonElement>('#gfx-mode-seg button[data-ctrl-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.ctrlMode === this.controlMode);
    });
  }

  private setControlMode(mode: ControlMode, persist: boolean, announce = false): void {
    const changed = this.controlMode !== mode;
    this.controlMode = mode;
    if (persist) saveControlMode(mode);
    const isMob = mode === 'mobile';
    this.mobileControls?.setEnabled(isMob);
    this.voice.setMobileLazyMode(isMob);
    this.camera.far = isMob ? 520 : this.deviceProfile.gpuTier === 'low' ? 640 : 860;
    this.camera.updateProjectionMatrix();
    if (isMob) this.exitPointerLock();

    if (changed) {
      // Automatically pair mobile mode with lightweight rendering + 240-soldier scale (still customizable anytime!)
      const targetPreset: Exclude<GfxPreset, 'custom'> = isMob
        ? 'mobile'
        : this.deviceProfile.gpuTier === 'high' || this.deviceProfile.gpuTier === 'ultra'
          ? 'high'
          : this.deviceProfile.gpuTier === 'low'
            ? 'low'
            : 'medium';
      this.applyGraphicsSettings(
        {
          ...GFX_PRESETS[targetPreset],
          // Presets are hardware-agnostic; the resolution cap is not. Ask the panel, not the table.
          dprCap: isMob ? this.deviceProfile.recommendedDprCap : Math.min(window.devicePixelRatio || 1, GFX_PRESETS[targetPreset].dprCap),
          showPerf: this.gfxSettings.showPerf,
        },
        false
      );

      const targetScale: ArmyScaleId = isMob
        ? 'mobile'
        : this.deviceProfile.gpuTier === 'low'
          ? 'smooth'
          : 'grand';
      if (this.armyScaleId !== targetScale) {
        this.armyScaleId = targetScale;
        this.hud.renderArmyScaleChips(this.armyScaleId);
        if (!this.battleStarted && this.battlefield) {
          this.pendingHeroRosterSync = true;
        }
      }
      this.saveProfile();
    }

    this.syncControlModeUi();
    // Always keep onboarding pill text aligned with active PC <-> Mobile mode (even when hidden)
    const onboardEl = document.getElementById('hud-onboard-pill');
    if (onboardEl) {
      onboardEl.innerHTML = isMob
        ? '<b>左摇杆</b>移动 · <b>划「斩」/右屏</b>挥剑并转视角 · <b>锁将后</b>纯挥剑（点已锁解锁）'
        : '<b>晃动鼠标</b>挥刃 · <b>WASD</b>走位 · <b>[E]</b>弹反 · <b>[F]</b>锁敌将 · <b>[R]</b>水墨处决';
    }
    if (announce) {
      this.hud.pushCallout(
        isMob
          ? '已切换【手机触屏轻阵版】· 划屏挥剑可转视角 / 锁将后纯挥剑'
          : '已切换【电脑键鼠版】· 鼠标物理挥刃 / 全效光影',
        '#ffe49e',
        1.9
      );
    }
  }

  private syncMobileHud(): void {
    if (!this.mobileControls?.isEnabled()) return;
    const isCinematic = Boolean(this.execDirector?.active);
    const metaOpen = !document.getElementById('meta-hub-modal')?.classList.contains('hidden');
    const outcomeOpen = Boolean(document.getElementById('screen-outcome')?.classList.contains('active'));
    const isModalOpen = this.hud.armoryOpen || this.hud.gfxOpen || this.cmdWheelOpen || metaOpen || outcomeOpen;
    const isPlaying = this.mode === 'playing' && !outcomeOpen;
    if (!isPlaying && !isCinematic) {
      this.mobileControls.sync({
        isPlaying: false,
        isCinematic: false,
        isModalOpen: false,
        isMounted: false,
        isCrossbow: false,
        isLocked: false,
        lockedName: '',
        lockableCount: 0,
        bravery: 0,
        canExecute: false,
        canPostureBreak: false,
        clashActive: false,
        parryHint: false,
        sigArtCd: 0,
        sigArtName: '',
        strat0Cd: 0,
        strat0Name: '',
        strat1Cd: 0,
        strat1Name: '',
        interactLabel: null,
        muted: this.muted,
      });
      return;
    }

    const lockTarget = this.getActiveLockTarget();
    const lockable = this.getLockableEnemyHeroes(75);
    const ft = this.findExecutionTarget();
    const canExecute = Boolean(ft.hero && (ft.isFreeExecute || (this.bravery >= 85 && this.ougiCooldown <= 0)));
    const canPostureBreak = Boolean(
      this.foeHeroes.some(
        (h) =>
          h.alive &&
          h.daisHoldY === null &&
          (h.postureBrokenTimer > 0 || h.fortitude <= 0) &&
          h.pos.distanceTo(this.playerPos) <= 6.2
      )
    );
    const parryCueEl = document.getElementById('hud-parry-cue');
    const parryHint = parryCueEl ? parseFloat(parryCueEl.style.opacity || '0') > 0.2 : false;
    const curArt = this.getWeaponSignatureArt();
    const s0Name = document.getElementById('strat-q-name')?.textContent || '计策一';
    const s1Name = document.getElementById('strat-e-name')?.textContent || '计策二';
    const interEl = document.getElementById('hud-interact');
    const interactLabel =
      interEl && !interEl.classList.contains('hidden')
        ? (interEl.textContent || '交互').replace(/\s+/g, ' ').trim().slice(0, 14)
        : null;

    this.mobileControls.sync({
      isPlaying,
      isCinematic,
      isModalOpen,
      isMounted: this.isMounted,
      isCrossbow: this.isHoldingCrossbow(),
      isLocked: Boolean(lockTarget),
      lockedName: lockTarget?.profile.nameZh ?? '',
      lockableCount: lockable.length,
      bravery: this.bravery,
      canExecute,
      canPostureBreak,
      clashActive: this.clashActive,
      parryHint,
      sigArtCd: this.sigArtCd,
      sigArtName: curArt.nameZh,
      strat0Cd: this.stratCds[0],
      strat0Name: s0Name,
      strat1Cd: this.stratCds[1],
      strat1Name: s1Name,
      interactLabel,
      muted: this.muted,
    });
  }

  private saveProfile(): void {
    try {
      const payload = {
        battleId: this.battleId,
        roleId: this.roleId,
        weaponId: this.weaponId,
        customSwordsmithId: this.customSwordsmithId ?? null,
        customWeaponOverride: this.customWeaponOverride,
        avatarHeroId: this.avatarHeroId,
        shieldStyle: this.shieldStyle,
        horseId: this.horseId,
        ougiStylePref: this.ougiStylePref,
        armyScaleId: this.armyScaleId,
        deployMode: this.deployMode,
        difficultyId: this.difficultyId,
        voicePlayerOnly: this.voicePlayerOnly,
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
      if (typeof d.voicePlayerOnly === 'boolean') {
        this.voicePlayerOnly = d.voicePlayerOnly;
      }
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
        // On auto-detected/explicit mobile mode, avoid loading desktop 'epic'/'grand' scale unexpectedly
        const savedScale = d.armyScaleId as ArmyScaleId;
        this.armyScaleId =
          this.controlMode === 'mobile' && (savedScale === 'epic' || savedScale === 'grand')
            ? 'mobile'
            : savedScale;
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
        const explicitCustom = d.customWeaponOverride === true;
        const hp = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[this.avatarHeroId];
        // v9.5 Auto-migrate older saves where picking 张飞/吕布/赵云 in Council accidentally kept default 青龙偃月刀!
        const isStaleDefaultGuandao =
          !explicitCustom &&
          !sw &&
          d.weaponId === 'guandao' &&
          this.avatarHeroId !== 'guanyu' &&
          Boolean(hp && hp.weapon !== 'guandao' && hp.weapon in WEAPON_SPECS);
        this.weaponId = isStaleDefaultGuandao ? hp.weapon : (d.weaponId as WeaponId);
        this.customSwordsmithId = isStaleDefaultGuandao ? undefined : sw;
        this.customWeaponOverride = explicitCustom;
        this.equipPlayerWeapon(this.weaponId, this.customSwordsmithId, false);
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
      this.hud.pushCallout(
        this.controlMode === 'mobile'
          ? `【铁骑破阵】上马：${spec.nameZh}！（左摇杆控马 · 按住「刺」冲锋 · 右上「上马」下马）`
          : `【铁骑破阵】上马：${spec.nameZh}！（WASD 独立控马 · 锁定仅转视角 · SHIFT 冲锋）`,
        '#ffe599',
        1.6
      );
    } else {
      this.isMounted = false;
      this.horseSpeed = 0;
      this.horseHeaveOffset = 0;
      this.horseHeaveAmp = 0;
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
      // v9.5 Wire previously unreachable posture-break execution (`fortitude <= 0 || postureBrokenTimer > 0`)!
      if (this.tryPostureExecution()) return;
      this.hud.pushCallout(
        this.ougiCooldown > 0
          ? `${hero.profile.nameZh} 尚余 ${hpPct}% 气血 · 奥义冷却 ${Math.ceil(this.ougiCooldown)}s（削至 ≤${thrPct}% 或破防可斩！）`
          : `${hero.profile.nameZh} 尚余 ${hpPct}% 气血 — 削至 ≤${thrPct}% 免费必杀，破防可直接重斩，或满 85 斗气放奥义！`,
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
    this.runExecutions++;
    if (this.metaProfile.equippedTrait === 'blood_thirst') {
      this.hp = Math.min(this.maxHp, this.hp + 28);
    }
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
    if (this.physWorld) {
      this.execPrevPhysVis = this.physWorld.group.visible;
      this.physWorld.group.visible = false;
    }
    this.battlefield?.setCinematicClean(true);
    this.fpRoot.visible = false;
    if (this.fpShield) this.fpShield.visible = false;
    if (this.horseRig) this.horseRig.root.visible = false;
    if (this.playerAvatarRig) this.playerAvatarRig.root.visible = false;
    this.telegraphArc.visible = false;
    // Play character-bound spoken battle-cry on lethal/preview execution CG!
    const shoutId = isPreview
      ? style === 'dragon'
        ? 'guanyu'
        : style === 'spear'
          ? 'zhaoyun'
          : style === 'crimson'
            ? 'lubu'
            : this.avatarHeroId === 'zhangfei' || this.weaponId === 'serpent_spear'
              ? 'zhangfei'
              : this.avatarHeroId
      : this.avatarHeroId;
    this.voice.onExecutionShout(shoutId, this.buildVoiceContext());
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

    // Anchor on wide-open, completely unobstructed flat central imperial plain (far from fortress walls,
    // bridges, battering ram path, catapults, boulders, braziers, trees & camp tents — >22m clear 360° radius on all 6 maps!)
    const gx = 0;
    const gz = 14;
    const gy = this.battlefield ? this.battlefield.heightAt(gx, gz) : 0;
    this.battlefield?.updateSunTarget(gx, gz, 0, -1);

    this.execDirector.start(this.camera, {
      style,
      attackerHeroId: execHeroId,
      attackerWeaponId: execWeaponId,
      attackerCustomSw: execSw,
      victimProfile,
      stagePos: new THREE.Vector3(gx, gy, gz),
      stageYaw: 0,
      isKill,
      onComplete: () => this.finishExecutionCinematic(),
    });
    this.syncMobileHud();
    this.voice.onPlayerExecute(this.buildVoiceContext());
  }

  private finishExecutionCinematic(): void {
    // Restore world visibility cleanly — NEVER resurrect already-cleared dead hero models!
    if (this.army) this.army.group.visible = this.execPrevArmyVis;
    if (this.siegeFx) this.siegeFx.group.visible = this.execPrevDestructVis;
    if (this.physWorld) this.physWorld.group.visible = this.execPrevPhysVis;
    this.battlefield?.setCinematicClean(false);
    for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
      h.setWorldVisible(!h.corpseCleared);
    }
    const hudEl = document.getElementById('screen-hud');
    if (hudEl) hudEl.style.opacity = '1';
    this.syncMobileHud();

    this.postfx?.setKurosawa(0);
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
      this.fpWeapon?.registerBloodHit(0.92, { hitFrac: 0.72, isKill: res.killed });
      this.playerAvatarRig?.weapon.registerBloodHit(0.92, { hitFrac: 0.72, isKill: res.killed });
      if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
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
    // 汉制诸葛连弩已移除（材质与伤害不达标，后续需要再重做），保留调用点恒为 false。
    return false;
  }

  private applyRole(id: RoleId, syncAvatar = false): void {
    this.roleId = id;
    const role = ROLE_DEFS[id];
    this.maxHp = role.maxHp;
    this.hp = role.maxHp;
    if (syncAvatar) {
      this.weaponId = role.primaryWeapon;
      this.customSwordsmithId = undefined;
      this.avatarHeroId = role.avatarHero;
    }
    this.shieldStyle = role.id === 'sentinel' ? 'han_lacquer' : 'buckler';
    this.equipPlayerWeapon(this.weaponId, this.customSwordsmithId, false);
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
    const isPoleGrip = newW.spec.category === 'polearm';
    newW.root.position.set(0.004, isPoleGrip ? -0.352 : -0.318, isPoleGrip ? 0.040 : 0.030);
    newW.root.rotation.set(Math.PI * 0.42, 0, isPoleGrip ? -0.10 : -0.06);
    if (parent) parent.add(newW.root);
    (rig as { weapon: TKWeaponRig }).weapon = newW;
    rig.root.visible = this.mode === 'council' || (this.mode === 'playing' && this.thirdPerson);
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
      // Reuse global clashFlashLight during Armory inspection so opening Armory never alters NUM_POINT_LIGHTS!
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
      if (this.fpAuraMesh) {
        this.fpAuraMesh.parent?.remove(this.fpAuraMesh);
        this.fpAuraMesh.geometry.dispose();
        this.fpAuraMesh = null;
      }
      if (this.fpAuraMat) {
        this.fpAuraMat.dispose();
        this.fpAuraMat = null;
      }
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
    // V10.0 Lightweight elemental blade-infusion sheath (hidden when idle = 0 draw calls; ignites on gesture ready/cast!)
    const auraLen = Math.max(0.55, this.fpWeapon.spec.bladeLength * (isPole ? 0.56 : 0.88));
    const auraRad = isPole ? 0.055 : 0.044;
    const tipY = Math.max(0.75, this.fpWeapon.bladeTipMarker.position.y || this.fpWeapon.spec.bladeLength);
    const auraGeo = new THREE.CylinderGeometry(auraRad * 0.25, auraRad, auraLen, 8, 2, true);
    auraGeo.translate(0, -auraLen * 0.5, 0);
    const arts = getHeroGestureArts(this.avatarHeroId);
    this.fpAuraColorHex = arts ? arts[0].colorHex : 0x1eb8ff;
    this.fpAuraMat = createWeaponFlameMaterial(this.fpAuraColorHex);
    this.fpAuraMesh = new THREE.Mesh(auraGeo, this.fpAuraMat);
    this.fpAuraMesh.position.set(0, tipY + 0.04, 0);
    this.fpAuraMesh.visible = false;
    this.fpAuraMesh.userData.skipAO = true;
    this.fpAuraMesh.renderOrder = 6;
    this.fpWeapon.root.add(this.fpAuraMesh);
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
      if (this.mode === 'playing') {
        this.hud.pushCallout(`【换装】已装备：${this.getEquippedWeaponLabel()}`, '#ffe69c', 1.3);
      }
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
    this.battleIntro?.skip();
    if (!this.standoffSwitchingBattle && this.standoff?.active) {
      this.standoff.cancel();
    }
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
    this.fpWeapon?.resetBlood();
    this.playerAvatarRig?.weapon.resetBlood();
    if (this.blade) this.blade.bloodCoat = 0;
    this.horseHeaveOffset = 0;
    this.horseHeaveAmp = 0;
    this.horseGaitPhase = 0;
    this.horseFovSmoothed = 0;
    this.hasThirdPersonCam = false;

    const def = BATTLE_DEFS[id];
    this.mats.setMood(this.renderer, def.mood);
    this.scene.environment = this.mats.envMap;
    // Balanced IBL so forged blades & bronze lamellar gleam vividly while matte ground/walls hold DEEP ~2.8:1 shadows!
    const envIntByMood: Record<typeof def.mood, number> = {
      dusk_pass: 0.68,
      misty_dawn: 0.74,
      ember_camp: 0.54,
      snow_pass: 0.72,
      river_dawn: 0.70,
      storm_siege: 0.58,
    };
    const expByMood: Record<typeof def.mood, number> = {
      dusk_pass: 1.04,
      misty_dawn: 0.98,
      ember_camp: 1.04,
      snow_pass: 0.94,
      river_dawn: 1.00,
      storm_siege: 1.02,
    };
    this.scene.environmentIntensity = envIntByMood[def.mood];
    this.renderer.toneMappingExposure = expByMood[def.mood];

    const scaleSpec = ARMY_SCALE_SPECS[this.armyScaleId];
    const isSolo = this.deployMode === 'solo';
    this.rearGuardFellAnnounced = false;
    const voiceRoster: string[] = [
      this.avatarHeroId,
      def.allyHero,
      def.foeBoss,
      def.foeDeputy,
      ...(def.allyDeputy ? [def.allyDeputy] : []),
      ...(def.allyThird ? [def.allyThird] : []),
    ];
    this.voice.resetForBattle(id, voiceRoster);
    this.battlefield = buildTKBattlefield(this.scene, def, this.mats, scaleSpec.horizonCount, isSolo);

    // Apply campaign-specific Three Kingdoms filmic post-processing grade!
    if (def.mood === 'dusk_pass') {
      this.postfx.setMood({
        bloomStrength: 0.30,
        vignette: 0.27,
        grain: 0.015,
        contrast: 1.06,
        saturation: 1.06,
        shadowTint: 0xc0cce4,
        highlightTint: 0xffeacc,
      });
    } else if (def.mood === 'misty_dawn') {
      this.postfx.setMood({
        bloomStrength: 0.24,
        vignette: 0.24,
        grain: 0.014,
        contrast: 1.05,
        saturation: 0.98,
        shadowTint: 0xc6d8e4,
        highlightTint: 0xfff6e6,
      });
    } else if (def.mood === 'snow_pass') {
      this.postfx.setMood({
        bloomStrength: 0.16,
        vignette: 0.24,
        grain: 0.014,
        contrast: 1.06,
        saturation: 0.96,
        shadowTint: 0xb6cde8,
        highlightTint: 0xeef5fc,
      });
    } else if (def.mood === 'river_dawn') {
      this.postfx.setMood({
        bloomStrength: 0.20,
        vignette: 0.24,
        grain: 0.014,
        contrast: 1.06,
        saturation: 1.06,
        shadowTint: 0xbcd6d2,
        highlightTint: 0xf8ebd0,
      });
    } else if (def.mood === 'storm_siege') {
      this.postfx.setMood({
        bloomStrength: 0.22,
        vignette: 0.32,
        grain: 0.017,
        contrast: 1.08,
        saturation: 0.92,
        shadowTint: 0xa2bace,
        highlightTint: 0xcfe0ee,
      });
    } else {
      this.postfx.setMood({
        bloomStrength: 0.44,
        vignette: 0.35,
        grain: 0.018,
        contrast: 1.09,
        saturation: 1.07,
        shadowTint: 0xb4c2e0,
        highlightTint: 0xffdab0,
      });
    }

    const hAt = this.battlefield.heightAt;
    resetGrassTrail();
    this.clashActive = false;
    this.clashTarget = null;
    this.hud.setClashOverlay(false);
    this.cmdWheelOpen = false;
    this.hud.setCommandWheelOpen(false);
    this.hud.setInteractPrompt(null);
    if (this.physWorld) {
      this.scene.remove(this.physWorld.group);
      this.physWorld.dispose();
      this.physWorld = null;
    }
    this.rapidKillStreak = 0;
    this.rapidKillTimer = 0;
    document.getElementById('hud-kill-streak')?.classList.add('hidden');
    const hasFortWall = id === 'hulao' || id === 'tongguan' || id === 'fancheng' || id === 'guandu';
    this.physWorld = new BattlefieldPhysicsWorld(id, this.battlefield.gateZ, hAt, hasFortWall, this.mats);
    this.scene.add(this.physWorld.group);
    // C2: Dynamic per-map weather particle system (rain/snow/embers/mist petals, 1 draw call, 0 lights!)
    if (this.weather) {
      this.scene.remove(this.weather.group);
      this.weather.dispose();
      this.weather = null;
    }
    const wDensity = this.gfxSettings.preset === 'low' ? 0.35 : this.gfxSettings.preset === 'medium' ? 0.65 : this.gfxSettings.preset === 'ultra' ? 1.25 : 1.0;
    this.weather = new DynamicWeatherSystem(id, wDensity);
    this.scene.add(this.weather.group);
    if (this.siegeFx) {
      this.siegeFx.dispose();
      this.siegeFx = null;
    }
    this.siegeFxPropsBatched = false;
    this.siegeFx = new SiegePhysicsAndMusouFX(this.scene, this.mats, hAt);
    this.siegeFx.populateForBattle(id, this.battlefield.gateZ);
    // PERF (mobile): siege props are built from dozens of shared bronze/timber material clones.
    // Collapse identical instances + merge their meshes once, at build time, so ~250 static prop
    // pieces cost a fraction of the draw calls for the rest of the battle. Dynamic pools
    // (debris, craters, fire patches, telegraphs) are explicitly excluded — they animate.
    this.batchSiegeProps();
    this.siegeFx.onFirePatchTick = (fx, fz, radius, dtTick) => {
      stampGrassScorch(fx, fz, radius * 0.95, 0.85);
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
    this.lockedHero = null;
    this.lockManualHeld = false;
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
          this.army?.applyMoraleWave('foe', -0.45, p, 9);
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
    // Skip spawning any duplicate ally NPC that matches the player's chosen named hero!
    const allyLead =
      isSolo || def.omitAllyLeadNpc || def.allyHero === this.avatarHeroId
        ? null
        : new HeroController(this.scene, HERO_PROFILES[def.allyHero], 'ally', true, -6.5, 56, this.mats, hAt);
    const allyDep =
      isSolo || def.allyDeputy === this.avatarHeroId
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
      !isSolo && def.allyThird && def.allyThird !== this.avatarHeroId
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
        if (tg.overheadY !== undefined && tg.progress > 0.04) {
          this.siegeFx?.inkFx.showOverheadChargeRings(
            tg.key,
            tg.x,
            tg.overheadY,
            tg.z,
            tg.progress,
            tg.flashKind === 'gold' ? 0xffcc33 : tg.colorHex
          );
        }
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
        this.siegeFx?.inkFx.spawnParryStarburst(wp, 0xffd36a, 1.5);
        this.postfx.triggerImpactFlash(0xffd888, 0.34, 5.4);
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
          this.runHeroKills += 1;
          this.registerComboAndMerit(1, hero.isBoss ? 180 : 95);
          if (this.metaProfile.equippedTrait === 'blood_thirst') {
            this.hp = Math.min(this.maxHp, this.hp + 28);
          }
          this.bravery = Math.min(100, this.bravery + 35);
          this.army?.applyMoraleWave('foe', hero.isBoss ? -38 : -18);
          this.army?.applyMoraleWave('ally', hero.isBoss ? 22 : 10);
          this.hud.pushCallout(`斩将！${hero.profile.nameZh} 落马！`, '#ffe896', 2.2);
          this.voice.onHeroDefeated(hero.profile.id, this.buildVoiceContext());
          // A3: Linked twin-boss rage vengeance (河北双雄 颜良/文丑, 樊城 曹仁/庞德)!
          const hid = hero.profile.id;
          const twinPartnerId =
            hid === 'yanliang'
              ? 'wenchou'
              : hid === 'wenchou'
                ? 'yanliang'
                : hid === 'taishici'
                  ? 'ganning'
                  : hid === 'ganning'
                    ? 'taishici'
                    : hid === 'huaxiong'
                      ? 'lubu'
                      : null;
          if (twinPartnerId) {
            const partner = this.foeHeroes.find((x) => x.profile.id === twinPartnerId && x.alive);
            if (partner) {
              partner.triggerLinkedRage(hero.profile.nameZh);
              this.hud.pushAlert(
                `【双雄连环怒】${partner.profile.nameZh}因${hero.profile.nameZh}战死暴怒觉醒！`,
                `${partner.profile.nameEn} enters Linked Rage!`,
                'warn',
                3.6
              );
            }
          }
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
          this.voice.onHeroDefeated(hero.profile.id, this.buildVoiceContext(), true);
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
    const rankDef = getRankForMerit(this.metaProfile.totalMerit);
    this.maxHp = role.maxHp + rankDef.hpBonus;
    this.hp = this.maxHp;
    this.stamina = 100;
    this.bravery = 52;
    this.stratCds = [0, 0];
    this.kills = 0;
    this.parries = 0;
    this.armorBreaks = 0;
    this.parryStreak = 0;
    this.battleElapsed = 0;
    this.runHeroKills = 0;
    this.runClashesWon = 0;
    this.runExecutions = 0;
    this.runDamageDealt = 0;
    this.runCombo = 0;
    this.runMaxCombo = 0;
    this.runComboTimer = 0;
    this.runMeritEarned = 0;
    this.endlessWave = 1;
    this.endlessWaveTimer = 0;
    this.isDueling = false;
    this.duelTarget = null;
    this.playerPos.set(0, hAt(0, 62), 62);
    this.playerYaw = 0;
    this.playerPitch = -0.04;

    // D1: Apply Endless Blood-Battle Survival OR Free 1v1 Duel Arena setup cleanly!
    const modeBadge = document.getElementById('hud-mode-badge');
    if (this.playMode === 'duel_arena') {
      this.army?.clearAllForDuel();
      for (const ah of this.allyHeroes) {
        this.scene.remove(ah.rig.root);
        if (ah.mountRig) this.scene.remove(ah.mountRig.root);
        ah.dispose?.();
      }
      this.allyHeroes.length = 0;
      for (const fh of this.foeHeroes) {
        this.scene.remove(fh.rig.root);
        if (fh.mountRig) this.scene.remove(fh.mountRig.root);
        fh.dispose?.();
      }
      this.foeHeroes.length = 0;
      const oppProf = HERO_PROFILES[this.duelOpponentId] ?? HERO_PROFILES.lubu;
      const opp = new HeroController(this.scene, oppProf, 'foe', true, 0, 44, this.mats, hAt);
      opp.applyDifficulty(diffSpec);
      opp.deployDelay = 0.8;
      opp.holdAtPost = false;
      opp.daisHoldY = null;
      wireHero(opp);
      this.foeHeroes.push(opp);
      this.isDueling = true;
      this.duelTarget = opp;
      if (modeBadge) {
        modeBadge.textContent = `天下擂台 · 1v1 对决「${oppProf.nameZh}」`;
        modeBadge.classList.remove('hidden');
      }
    } else if (this.playMode === 'endless') {
      this.army?.clearAllForDuel();
      for (const ah of this.allyHeroes) {
        this.scene.remove(ah.rig.root);
        if (ah.mountRig) this.scene.remove(ah.mountRig.root);
        ah.dispose?.();
      }
      this.allyHeroes.length = 0;
      for (const fh of this.foeHeroes) {
        this.scene.remove(fh.rig.root);
        if (fh.mountRig) this.scene.remove(fh.mountRig.root);
        fh.dispose?.();
      }
      this.foeHeroes.length = 0;
      this.spawnEndlessWave(1, wireHero);
      if (modeBadge) {
        modeBadge.textContent = `无尽血战 · 第 1 波`;
        modeBadge.classList.remove('hidden');
      }
    } else if (modeBadge) {
      modeBadge.classList.add('hidden');
    }
    this.rebuildShieldMesh();
    this.hud.renderArmyScaleChips(this.armyScaleId);
    this.hud.renderDeployModeChips(this.deployMode, this.battleId);
    this.hud.renderDifficultyChips(this.difficultyId);

    this.positionShowcaseHeroes();
    this.applySceneGraphicsSettings();
    this.warmUpBattleShaders();
  }

  /**
   * Pre-compile every material & custom GLSL skill shader (including hidden keep-alive variants)
   * bound to the exact EffectComposer input RenderTarget so first frame & first skill cast don't stall.
   * Uses synchronous `renderer.compile()` instead of Three r170's `compileAsync()` to avoid r170's
   * known `program.isReady()` TypeError race when rapidly switching/disposing battle scenes mid-poll.
   */
  private warmUpBattleShaders(): void {
    const epoch = ++this.warmupEpoch;
    const prevTarget = this.renderer.getRenderTarget();
    const target = this.postfx.getInputTarget();
    try {
      this.renderer.setRenderTarget(target);
      this.renderer.compile(this.scene, this.camera);
    } catch {
      // Non-fatal: WebGL will lazily compile on first draw
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      if (epoch === this.warmupEpoch) this.hud.setWarmupToast(false);
    }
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
    this.battleIntro?.skip();
    if (this.standoff?.active) this.standoff.cancel();
    this.exitPointerLock();
    if (!this.battleStarted && this.pendingHeroRosterSync) {
      this.pendingHeroRosterSync = false;
      this.rebuildBattle(this.battleId);
    }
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
    if (freshStart && this.pendingHeroRosterSync) {
      this.pendingHeroRosterSync = false;
      this.rebuildBattle(this.battleId);
    }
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
      if (this.physWorld) this.physWorld.group.visible = true;
      this.battlefield?.setCinematicClean(false);
      const hudEl = document.getElementById('screen-hud');
      if (hudEl) hudEl.style.opacity = '1';
      if (this.playerAvatarRig) this.playerAvatarRig.root.visible = this.thirdPerson;
      this.playerYaw = 0;
      this.horseYaw = 0;
      this.playerPitch = -0.02;
      if (!this.onboardShownOnce) {
        this.onboardShownOnce = true;
        this.showOnboardPill();
      }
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
          this.controlMode === 'mobile'
            ? `${bDef.nameZh}打响！点右上「沙盘」3D调兵，点「锁将」瞄准敌将单挑！`
            : `${bDef.nameZh}打响！按 [TAB] 随时开启 3D 沙盘调兵，按 [V] 向敌将发起单挑！`,
          this.controlMode === 'mobile'
            ? `${bDef.nameEn} begins! Tap Map for 3D tactics, Lock to duel officers!`
            : `${bDef.nameEn} begins! Press [TAB] for 3D tactics, [V] to duel!`,
          'good',
          4.5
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
      // v9.8: Skippable 2.39:1 crane establishing shot (respects comfortMode; click / any key skips immediately)
      try {
        if (this.battlefield && !this.qaCamOverride && !this.standoff?.active) {
          const eyeH = this.isMounted ? 2.48 : 1.72;
          const endPos = new THREE.Vector3(
            this.playerPos.x,
            this.playerPos.y + eyeH,
            this.playerPos.z
          );
          const baseFov = this.camera.aspect < 0.85 ? 72 : 64;
          document.body.classList.add('tk-intro-active');
          this.fpRoot.visible = false;
          if (this.fpShield) this.fpShield.visible = false;
          this.playerHitInvuln = Math.max(this.playerHitInvuln, 1.8);
          this.battleIntro.start({
            battleId: this.battleId,
            camera: this.camera,
            endPos,
            endYaw: this.playerYaw,
            endPitch: this.playerPitch,
            endFov: baseFov,
            gateZ: this.battlefield.gateZ,
            comfortMode: this.comfortMode,
            onUpdateSun: (x, z, fx, fz) => this.battlefield?.updateSunTarget(x, z, fx, fz),
            onPlayHorn: () => this.audio.playBattleHorn(136, 1.6),
            onFinish: () => {
              document.body.classList.remove('tk-intro-active');
              if (this.mode === 'playing' && !this.standoff?.active && !this.execDirector?.active) {
                this.fpRoot.visible = !this.thirdPerson && !this.qaCamOverride;
                if (this.fpShield) {
                  this.fpShield.visible = !this.thirdPerson && !this.qaCamOverride && !this.isHoldingCrossbow();
                }
                const restoreFov = this.camera.aspect < 0.85 ? 72 : 64;
                this.camera.fov = restoreFov;
                this.camera.updateProjectionMatrix();
              }
              this.playerHitInvuln = Math.max(this.playerHitInvuln, 0.9);
            },
          });
        }
      } catch {
        document.body.classList.remove('tk-intro-active');
        this.fpRoot.visible = !this.thirdPerson && !this.qaCamOverride;
      }
    }
    this.hud.setPointerLockHint(!this.pointerLocked);
  }

  /**
   * v9.8「孤刃一闪 · Standoff Duel」(BETA):
   * Fault-tolerant launcher supporting both 5-stage escalating Gauntlet (Title/Council)
   * and mid-battle officer standoff ([J] key / HUD button).
   * Always restores world visibility, Kurosawa shader, camera FOV, and player safety on exit.
   */
  private startStandoffMode(mode: 'gauntlet' | 'battle_duel'): boolean {
    if (!this.standoff || !this.battlefield) return false;
    if (this.execDirector?.active) return false;
    try {
      this.battleIntro?.skip();
      if (this.standoff.active) this.standoff.cancel();
      this.exitPointerLock();

      let targetHero: HeroController | null = null;
      if (mode === 'battle_duel') {
        if (this.mode !== 'playing') return false;
        let bestDist = Infinity;
        for (const h of this.foeHeroes) {
          if (!h.alive || h.corpseCleared || h.deployDelay > 0 || this.isHeroAcrossClosedGate(h)) continue;
          const d = h.pos.distanceTo(this.playerPos);
          if (d < bestDist) {
            bestDist = d;
            targetHero = h;
          }
        }
        if (!targetHero || bestDist > 42) {
          this.hud.pushCallout(
            targetHero
              ? `【孤刃一闪】最近敌将 ${targetHero.profile.nameZh} 距离 ${Math.round(bestDist)}m（需进入 42m 内按 [J]）`
              : '【孤刃一闪】前方暂无可对峙敌将，可从主菜单体验「五将连斩试炼」',
            '#f2cf88',
            1.65
          );
          return false;
        }
      }

      this.standoffDuelTarget = targetHero;
      this.standoffPrevMode = this.mode;
      this.standoffPrevArmyVis = this.army ? this.army.group.visible : true;
      this.standoffPrevSiegeVis = this.siegeFx ? this.siegeFx.group.visible : true;
      this.standoffPrevPhysVis = this.physWorld ? this.physWorld.group.visible : true;
      this.playerHitInvuln = Math.max(this.playerHitInvuln, 15.0);

      // Cleanly isolate the live 3D battlefield (zero photobombing troops, siege engines, oil jars or racks!)
      this.hideWorldForStandoff();

      // Always stage on the wide-open flat panoramic imperial avenue (zero clipping with catapults, ram, bridges or walls!)
      const stageOrigin = this.computeStandoffStageOrigin(this.battleId);

      const playerProfile =
        (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[this.avatarHeroId] ?? HERO_PROFILES.guanyu;
      const wepLabel = WEAPON_SPECS[this.weaponId]?.nameZh ?? '青龙偃月刀';

      this.standoff.start({
        mode,
        camera: this.camera,
        stageOrigin,
        playerProfile,
        playerWeaponId: this.weaponId,
        playerWeaponLabel: wepLabel,
        playerCustomSw: this.customSwordsmithId ?? undefined,
        opponentProfile: targetHero?.profile,
        stageLabelZh:
          mode === 'battle_duel' && targetHero
            ? `${BATTLE_DEFS[this.battleId].nameZh} · 阵前一闪 (${targetHero.profile.nameZh})`
            : undefined,
        comfortMode: this.comfortMode,
        glCanvas: this.renderer.domElement,
        onRequestSwitchBattle: (nextBattleId) => {
          if (nextBattleId !== this.battleId) {
            this.standoffSwitchingBattle = true;
            try {
              this.battleId = nextBattleId;
              this.rebuildBattle(nextBattleId);
            } finally {
              this.standoffSwitchingBattle = false;
            }
          }
          this.hideWorldForStandoff();
          return this.computeStandoffStageOrigin(nextBattleId);
        },
        onSetKurosawa: (amount) => this.postfx?.setKurosawa(amount),
        onUpdateSun: (x, z, fx, fz) => this.battlefield?.updateSunTarget(x, z, fx, fz),
        onRestoreWorld: () => this.restoreWorldFromStandoff(),
        onBattleResult: (outcome, reactionMs) => {
          const foe = this.standoffDuelTarget;
          this.standoffDuelTarget = null;
          if (!foe || !foe.alive || this.mode !== 'playing') return;
          if (outcome === 'perfect' || outcome === 'good') {
            const ratio = outcome === 'perfect' ? 0.52 : 0.30;
            const dmg = Math.round(Math.max(160, foe.maxHp * ratio));
            const res = foe.executeFromOugi(dmg, false);
            this.fpWeapon?.registerBloodHit(outcome === 'perfect' ? 0.94 : 0.72, { hitFrac: 0.76, isKill: res.killed });
            this.playerAvatarRig?.weapon.registerBloodHit(outcome === 'perfect' ? 0.94 : 0.72, { hitFrac: 0.76, isKill: res.killed });
            if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
            if (foe.isMounted && outcome === 'perfect') foe.damageMount(140);
            this.musouCd = outcome === 'perfect' ? 0 : Math.max(0, this.musouCd - 8);
            this.stamina = Math.min(100, this.stamina + (outcome === 'perfect' ? 40 : 20));
            const msTxt = reactionMs !== null ? ` · ${Math.round(reactionMs)} ms` : '';
            this.hud.pushCallout(
              outcome === 'perfect'
                ? `【极一闪${msTxt}】${foe.profile.nameZh} 重创破势！（-${dmg} HP · 无双就绪）`
                : `【一闪命中${msTxt}】${foe.profile.nameZh} 受创退却！（-${dmg} HP）`,
              outcome === 'perfect' ? '#ffe08a' : '#f4cf88',
              2.6
            );
            if (res.killed) this.hud.flashHitmarker('kill');
          } else if (outcome === 'early' || outcome === 'late') {
            const chip = Math.round(Math.min(this.hp - 1, this.maxHp * 0.22));
            if (chip > 0) this.hp = Math.max(1, this.hp - chip);
            this.hud.pushCallout(
              outcome === 'early'
                ? `【破绽·中计早斩】被 ${foe.profile.nameZh} 虚晃所骗！（-${chip} HP）`
                : `【失机·慢人一线】硬吃 ${foe.profile.nameZh} 一击！（-${chip} HP）`,
              '#ff8b78',
              2.2
            );
          }
        },
        audio: {
          onHeartbeat: (i) => this.audio.playStandoffHeartbeat(i),
          onFeint: () => this.audio.playStandoffFeint(),
          onFlash: () => this.audio.playStandoffFlash(),
          onCut: (isPerf) => this.audio.playStandoffCut(isPerf),
          onFail: () => this.audio.playStandoffFail(),
          onVoiceTaunt: (hid) => {
            try { this.voice.onDuelStarted(hid, this.buildVoiceContext()); } catch { /* noop */ }
          },
          onVoiceKill: (hid) => {
            try { this.voice.onExecutionShout(hid, this.buildVoiceContext()); } catch { /* noop */ }
          },
        },
      });
      return true;
    } catch {
      this.restoreWorldFromStandoff();
      return false;
    }
  }

  private computeStandoffStageOrigin(battleId: BattleId): THREE.Vector3 {
    // Wide-open central valley clearings (>20m away from boulders, flagpoles, rout props, trees, bridges & walls)
    const zByBattle: Record<BattleId, number> = {
      hulao: 32,
      changban: 28,
      guandu: 26,
      tongguan: 28,
      xiaoyaojin: 26,
      fancheng: 28,
    };
    const z = zByBattle[battleId] ?? 28;
    const y = this.battlefield ? this.battlefield.heightAt(0, z) : 0;
    return new THREE.Vector3(0, y, z);
  }

  private hideWorldForStandoff(): void {
    document.body.classList.add('tk-standoff-active');
    if (this.army) {
      this.army.group.visible = false;
      this.army.sandTableGroup.visible = false;
    }
    if (this.siegeFx) {
      this.siegeFx.group.visible = false;
      this.siegeFx.hideAllTelegraphs();
    }
    if (this.physWorld) {
      this.physWorld.group.visible = false;
    }
    this.battlefield?.setCinematicClean(true);
    this.fpRoot.visible = false;
    if (this.fpShield) this.fpShield.visible = false;
    if (this.horseRig) this.horseRig.root.visible = false;
    if (this.playerAvatarRig) this.playerAvatarRig.root.visible = false;
    this.telegraphArc.visible = false;
    this.showcaseGroup.visible = false;
    for (const h of [...this.allyHeroes, ...this.foeHeroes]) h.setWorldVisible(false);
    document.querySelectorAll<HTMLElement>('.screen').forEach((s) => {
      s.style.visibility = 'hidden';
    });
  }

  private restoreWorldFromStandoff(): void {
    document.body.classList.remove('tk-standoff-active');
    this.postfx?.setKurosawa(0);
    if (this.army) this.army.group.visible = this.standoffPrevArmyVis;
    if (this.siegeFx) this.siegeFx.group.visible = this.standoffPrevSiegeVis;
    if (this.physWorld) this.physWorld.group.visible = this.standoffPrevPhysVis;
    this.battlefield?.setCinematicClean(false);
    for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
      h.setWorldVisible(!h.corpseCleared);
    }
    document.querySelectorAll<HTMLElement>('.screen').forEach((s) => {
      s.style.visibility = '';
    });
    const hudEl = document.getElementById('screen-hud');
    if (hudEl) hudEl.style.opacity = '1';
    this.mode = this.standoffPrevMode;
    this.hud.setScreen(this.mode === 'planning' ? 'planning' : this.mode);
    if (this.mode === 'playing') {
      this.fpRoot.visible = !this.thirdPerson && !this.qaCamOverride;
      if (this.fpShield) {
        this.fpShield.visible = !this.thirdPerson && !this.qaCamOverride && !this.isHoldingCrossbow();
      }
      if (this.horseRig) this.horseRig.root.visible = this.isMounted;
      if (this.playerAvatarRig) this.playerAvatarRig.root.visible = this.thirdPerson;
    } else {
      this.fpRoot.visible = false;
      if (this.fpShield) this.fpShield.visible = false;
    }
    const baseFov = this.camera.aspect < 0.85 ? 72 : 64;
    this.camera.fov = baseFov;
    this.camera.updateProjectionMatrix();
    this.playerHitInvuln = 1.4;
    this.syncMobileHud();
  }

  /** Compute 4-way screen-relative direction ('top'|'right'|'bottom'|'left') from attacker world position */
  private getRelativeThreatDir(fromPos: THREE.Vector3): 'top' | 'right' | 'bottom' | 'left' {
    const dx = fromPos.x - this.playerPos.x;
    const dz = fromPos.z - this.playerPos.z;
    // Camera forward in XZ when looking at yaw = this.playerYaw is (-sin(yaw), -cos(yaw))
    const fwdX = -Math.sin(this.playerYaw);
    const fwdZ = -Math.cos(this.playerYaw);
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);
    const f = dx * fwdX + dz * fwdZ;
    const r = dx * rightX + dz * rightZ;
    if (Math.abs(f) >= Math.abs(r)) return f >= 0 ? 'top' : 'bottom';
    return r >= 0 ? 'right' : 'left';
  }

  /** v9.0 True physical presence / acoustic occlusion test: heroes sealed behind a closed fortress gate or undeployed are SILENT & unlockable! */
  private isHeroAcrossClosedGate(h: HeroController): boolean {
    if (!this.battlefield || this.battlefield.gateOpen) return false;
    const gz = this.battlefield.gateZ;
    const playerOutside = this.playerPos.z >= gz - 0.5;
    const heroInside = h.pos.z < gz - 1.5;
    const playerInside = this.playerPos.z < gz - 1.5;
    const heroOutside = h.pos.z >= gz - 0.5;
    return (playerOutside && heroInside) || (playerInside && heroOutside);
  }

  private isHeroPhysicallyAudible(h: HeroController): boolean {
    if (!h.alive || h.corpseCleared) return false;
    if (h.deployDelay > 0.05) return false;
    if (!h.rig.root.visible) return false;
    if (this.isHeroAcrossClosedGate(h)) return false;
    return true;
  }

  private buildVoiceContext(): VoiceContext {
    const cnt = this.army?.getCounts();
    const findAliveHero = (hid: string): HeroController | undefined =>
      this.allyHeroes.find((h) => h.profile.id === hid && h.alive) ??
      this.foeHeroes.find((h) => h.profile.id === hid && h.alive);
    const hasHero = (hid: string): boolean =>
      hid === this.avatarHeroId ||
      this.allyHeroes.some((h) => h.profile.id === hid) ||
      this.foeHeroes.some((h) => h.profile.id === hid);
    const getPosFor = (hid: string): THREE.Vector3 | null => {
      if (hid === this.avatarHeroId) return this.hp > 0 ? this.playerPos : null;
      const found = findAliveHero(hid);
      return found && this.isHeroPhysicallyAudible(found) ? found.pos : null;
    };

    // Camera right vector for live 3D Web Audio stereo azimuth panning!
    this.tmpCamRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();

    return {
      battleId: this.battleId,
      isSolo: this.deployMode === 'solo',
      allyAlive: cnt ? cnt.allyAlive : 0,
      // STRICTLY character-bound voice identity — NEVER forced by map!
      playerHeroId: this.avatarHeroId,
      isZhaoYunVoice: this.avatarHeroId === 'zhaoyun',
      isHeroAlive: (hid) => (hid === this.avatarHeroId ? this.hp > 0 : Boolean(findAliveHero(hid))),
      hasHeroInBattle: hasHero,
      isHeroAudible: (hid) => {
        if (hid === this.avatarHeroId) return this.hp > 0;
        const found = findAliveHero(hid);
        return Boolean(found && this.isHeroPhysicallyAudible(found));
      },
      getHeroDist: (hid) => {
        if (hid === this.avatarHeroId) return 0;
        const found = findAliveHero(hid);
        if (!found || !this.isHeroPhysicallyAudible(found)) return Infinity;
        return found.pos.distanceTo(this.playerPos);
      },
      getHeroPairDist: (a, b) => {
        const pa = getPosFor(a);
        const pb = getPosFor(b);
        if (!pa || !pb) return Infinity;
        if (this.battlefield && !this.battlefield.gateOpen) {
          const gz = this.battlefield.gateZ;
          if ((pa.z >= gz - 0.5 && pb.z < gz - 1.5) || (pb.z >= gz - 0.5 && pa.z < gz - 1.5)) return Infinity;
        }
        return pa.distanceTo(pb);
      },
      getHeroPan: (hid) => {
        if (hid === this.avatarHeroId) return 0;
        const found = findAliveHero(hid);
        if (!found || !this.isHeroPhysicallyAudible(found)) return 0;
        this.tmpVoiceDelta.subVectors(found.pos, this.camera.position);
        const len = this.tmpVoiceDelta.length();
        if (len < 0.25) return 0;
        return THREE.MathUtils.clamp(this.tmpVoiceDelta.dot(this.tmpCamRight) / len, -0.88, 0.88);
      },
    };
  }

  /** Consumes impact events produced by BattlefieldPhysicsWorld (oil-jar chains, wine heal, crates, B1 stratagems, B3 siege shells!) */
  private consumePhysicsEvents(events: PhysicsImpactEvent[]): void {
    if (events.length === 0) return;
    for (const ev of events) {
      const origin = new THREE.Vector3(ev.x, ev.y, ev.z);
      if (ev.type === 'heal_wine') {
        this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.22));
        this.stamina = Math.min(100, this.stamina + 42);
        this.bravery = Math.min(100, this.bravery + 18);
        this.audio.playBattleHorn(162, 0.55);
        this.hud.pushCallout(ev.label ?? '饮得佳酿 · 回复气血体力！', '#7ef5c6', 1.5);
        continue;
      }
      if (ev.type === 'crate_loot') {
        this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.12));
        this.army?.applyMoraleWave('ally', ev.moraleDelta * 2);
        this.hud.pushCallout(ev.label ?? '劫获军粮补给！', '#ffe082', 1.25);
        continue;
      }
      if (ev.type === 'wood_break') {
        this.audio.playArmorShatter();
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.025);
        this.shakeAmp = Math.max(this.shakeAmp, 0.12);
        continue;
      }

      // Explosive / Flood / Ice / Siege impact!
      const isBig = ev.radius >= 11;
      this.audio.playWarDrum(isBig ? 3 : 2, isBig ? 0.72 : 0.48);
      this.audio.playArmorShatter();
      this.shakeAmp = Math.max(this.shakeAmp, isBig ? 0.56 : 0.34);
      this.hitstopTimer = Math.max(this.hitstopTimer, isBig ? 0.055 : 0.032);
      if (ev.type === 'explosion' || ev.type === 'siege_hit') {
        this.siegeFx?.spawnCrater(ev.x, ev.z, Math.min(5.2, ev.radius * 0.42), 0xff7b28);
      }
      if (ev.moraleDelta > 0) {
        this.army?.applyMoraleWave('ally', ev.moraleDelta);
        this.army?.applyMoraleWave('foe', -ev.moraleDelta * 0.45);
      }
      if (ev.damage > 0 && this.army) {
        const up = ev.type === 'flood_wave' ? 6.5 : isBig ? 12.2 : 9.4;
        const hz = ev.type === 'flood_wave' ? 18.0 : isBig ? 16.5 : 13.0;
        const hitN = this.army.launchSoldiersInRadius('ally', origin, ev.radius, ev.damage, hz, up, true);
        if (hitN > 0) this.bravery = Math.min(100, this.bravery + Math.min(28, hitN * 1.8));
        if (ev.slowSec) this.army.applyAreaSlow('foe', ev.x, ev.z, ev.radius, ev.slowSec * 0.55);
      }
      // Damage & Posture-break enemy generals in blast radius!
      for (const fh of this.foeHeroes) {
        if (!fh.alive || fh.daisHoldY !== null) continue;
        const d = Math.hypot(fh.pos.x - ev.x, fh.pos.z - ev.z);
        if (d <= ev.radius + 1.2) {
          const fall = Math.max(0.45, 1 - d / (ev.radius + 3));
          fh.hp = Math.max(1, fh.hp - Math.round(ev.damage * fall * 0.78));
          const broke = fh.applyPostureDamage(ev.postureDamage * fall, 3.4);
          if (ev.slowSec) fh.applySlow(ev.slowSec);
          if (broke) {
            this.hud.pushCallout(`【架势崩碎！】${fh.profile.nameZh}失衡跪地 · 按 [R] 处决！`, '#ffe87a', 2.0);
          }
        }
      }
      // Fortress gate damage (incl. rampart Gate Winch instant open!)
      if (ev.gateDamage > 0 && this.battlefield && !this.battlefield.gateOpen) {
        const nearGate = ev.type === 'gate_winch' || (Math.abs(ev.x) < 16 && Math.abs(ev.z - this.battlefield.gateZ) < 16);
        if (nearGate) {
          const gRes = this.battlefield.damageGate(ev.gateDamage);
          if (gRes.breached) {
            this.voice.onGateBreached(this.buildVoiceContext());
            this.hud.pushCallout(`【城门大破！】全军杀入${this.battlefield.gateNameZh}！`, '#ffe588', 2.6);
          }
        }
      }
      if (ev.type === 'flood_wave') {
        this.weather?.triggerLightningFlash(1.0);
      }
      if (ev.label) {
        this.hud.pushCallout(ev.label, ev.type === 'ice_collapse' ? '#9be8ff' : ev.type === 'flood_wave' ? '#7fdfff' : '#ffcf76', 1.85);
      }
    }
  }

  /** A1: Resolves the active weapon's archetype signature art metadata */
  private getWeaponSignatureArt(): {
    nameZh: string;
    radius: number;
    lunge: number;
    damage: number;
    posture: number;
    cd: number;
    colorHex: number;
    staminaCost: number;
  } {
    const wid = (this.customSwordsmithId || this.weaponId || '').toLowerCase();
    if (wid.includes('guandao') || wid.includes('crescent') || wid.includes('qinglong')) {
      return { nameZh: '青龙断岳', radius: 6.4, lunge: 4.5, damage: 118, posture: 52, cd: 6.5, colorHex: 0x3ef0a0, staminaCost: 22 };
    }
    if (wid.includes('halberd') || wid.includes('fangtian')) {
      return { nameZh: '画戟裂穹', radius: 6.8, lunge: 5.2, damage: 126, posture: 56, cd: 7.0, colorHex: 0xff4c24, staminaCost: 24 };
    }
    if (wid.includes('serpent') || wid.includes('shemao')) {
      return { nameZh: '蛇矛狂震', radius: 6.0, lunge: 4.8, damage: 112, posture: 58, cd: 6.2, colorHex: 0xffb236, staminaCost: 22 };
    }
    if (wid.includes('spear') || wid.includes('lance') || wid.includes('longdan') || wid.includes('pike')) {
      return { nameZh: this.isMounted ? '龙胆破阵冲' : '七进穿云', radius: 5.8, lunge: 6.8, damage: 108, posture: 48, cd: 5.5, colorHex: 0x86e0ff, staminaCost: 18 };
    }
    if (wid.includes('axe') || wid.includes('mace') || wid.includes('hammer') || wid.includes('club')) {
      return { nameZh: '开山碎甲', radius: 6.2, lunge: 3.4, damage: 132, posture: 72, cd: 7.2, colorHex: 0xff9a36, staminaCost: 26 };
    }
    if (wid.includes('jian') || wid.includes('sword') || wid.includes('katana') || wid.includes('yitian') || wid.includes('qinggang')) {
      return { nameZh: '居合瞬斩', radius: 5.2, lunge: 7.2, damage: 116, posture: 46, cd: 5.0, colorHex: 0xe6f4ff, staminaCost: 16 };
    }
    return { nameZh: '破阵旋斩', radius: 5.8, lunge: 4.6, damage: 110, posture: 50, cd: 5.8, colorHex: 0xffcf6a, staminaCost: 20 };
  }

  /** A1: Triggers Weapon Archetype Signature Guard-Break Art ([X])! */
  private triggerWeaponSignatureArt(): boolean {
    if (this.mode !== 'playing') return false;
    const art = this.getWeaponSignatureArt();
    if (this.sigArtCd > 0.05) {
      this.hud.pushCallout(`【${art.nameZh}】冷却中 (${this.sigArtCd.toFixed(1)}s)`, '#d8c49c', 0.8);
      return false;
    }
    if (this.stamina < art.staminaCost) {
      this.hud.pushCallout('体力不足，无法施展战技！', '#ff9882', 0.8);
      return false;
    }
    this.sigArtCd = art.cd;
    this.stamina = Math.max(0, this.stamina - art.staminaCost);

    const fx = -Math.sin(this.playerYaw);
    const fz = -Math.cos(this.playerYaw);
    // Crisp forward martial lunge!
    this.playerPos.x += fx * art.lunge * (this.isMounted ? 1.25 : 0.72);
    this.playerPos.z += fz * art.lunge * (this.isMounted ? 1.25 : 0.72);
    if (this.battlefield) {
      this.playerPos.y = Math.max(this.playerPos.y, this.battlefield.heightAt(this.playerPos.x, this.playerPos.z));
    }

    const hitCenter = new THREE.Vector3(this.playerPos.x + fx * 2.6, this.playerPos.y, this.playerPos.z + fz * 2.6);
    stampGrassSlashMow(hitCenter.x, hitCenter.z, art.radius * 0.9, 0.96, fx, fz);
    this.audio.playWarDrum(2, 0.56);
    this.audio.playCloseDodgeWhoosh();
    this.shakeAmp = Math.max(this.shakeAmp, 0.30);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);
    this.siegeFx?.spawnSlamRing(hitCenter, art.radius, art.colorHex);
    this.siegeFx?.spawnShockwaveArc({
      side: 'ally',
      sourceHeroId: this.avatarHeroId,
      origin: hitCenter,
      dirX: fx,
      dirZ: fz,
      colorHex: art.colorHex,
      speed: 24,
      range: art.radius * 1.9,
      width: art.radius * 0.85,
      damage: Math.round(art.damage * 0.55),
      fortDamage: Math.round(art.posture * 0.65),
    });
    this.fx.spawnSteelSparks(
      new THREE.Vector3(hitCenter.x, hitCenter.y + 1.25, hitCenter.z),
      new THREE.Vector3(fx, 0.6, fz),
      18,
      1.15
    );
    this.voice.onPlayerAttackEffort(this.buildVoiceContext(), 'art');
    this.hud.pushCallout(`【兵器战技 · ${art.nameZh}】破防斩击！`, `#${art.colorHex.toString(16).padStart(6, '0')}`, 1.35);

    // Tear through enemy soldiers, breakable props & fortress gate!
    const mountedBonus = this.isMounted ? 1.25 : 1.0;
    const hitSoldiers = this.army?.launchSoldiersInRadius('ally', hitCenter, art.radius, art.damage * mountedBonus, 13.5, 8.6, true) ?? 0;
    if (hitSoldiers > 0) {
      this.bravery = Math.min(100, this.bravery + Math.min(24, hitSoldiers * 2.2));
      const artBlood = Math.min(0.92, 0.36 + hitSoldiers * 0.14);
      this.fpWeapon?.registerBloodHit(artBlood, { hitFrac: 0.68, isKill: hitSoldiers >= 2 });
      this.playerAvatarRig?.weapon.registerBloodHit(artBlood, { hitFrac: 0.68, isKill: hitSoldiers >= 2 });
      if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
    }
    if (this.physWorld) {
      this.consumePhysicsEvents(this.physWorld.applyHit(hitCenter.x, hitCenter.z, art.radius, art.damage * 1.15, fx, fz, true));
    }
    this.siegeFx?.damagePropsInRadius(hitCenter.x, hitCenter.z, art.radius, art.damage, 10);

    // Massive Posture break vs enemy officers!
    for (const fh of this.foeHeroes) {
      if (!fh.alive || fh.daisHoldY !== null) continue;
      if (Math.hypot(fh.pos.x - hitCenter.x, fh.pos.z - hitCenter.z) <= art.radius + 1.4) {
        fh.hp = Math.max(1, fh.hp - Math.round(art.damage * mountedBonus * 0.92));
        fh.rig.applyDamageStain({
          zone: 'cuirass',
          hpRatioAfter: fh.hp / Math.max(1, fh.maxHp),
          severity: 0.76,
          localX: (Math.random() - 0.5) * 0.18,
          localY: 0.30,
          localZ: 0.138,
        });
        this.fpWeapon?.registerBloodHit(0.74, { hitFrac: 0.72 });
        this.playerAvatarRig?.weapon.registerBloodHit(0.74, { hitFrac: 0.72 });
        if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
        const broke = fh.applyPostureDamage(art.posture * mountedBonus, 3.5);
        this.voice.onBossHeavyHit(fh.profile.id, art.damage, fh.maxHp, this.buildVoiceContext());
        if (broke) {
          this.audio.playArmorShatter();
          this.hud.pushCallout(`【破防成功！】${fh.profile.nameZh}架势崩溃 · 速按 [R] 处决！`, '#ffe878', 2.2);
        }
      }
    }
    return true;
  }

  /** A2: Initiates a dramatic 1.85s Blade-Lock Clash (锷迫拼刀角力) with an enemy general! */
  private startBladeLockClash(target: HeroController): void {
    if (this.clashActive || this.bladeClashCd > 0 || !target.alive) return;
    this.clashActive = true;
    this.clashTarget = target;
    this.clashProgress = 0.48;
    this.clashTimer = 1.85;
    this.bladeClashCd = 14.0;
    target.state = 'staggered';
    target.stateTimer = 2.0;
    this.audio.playWarDrum(3, 0.6);
    this.shakeAmp = Math.max(this.shakeAmp, 0.25);
    this.hud.setClashOverlay(true, this.clashProgress, this.clashTimer);
  }

  /** A2: Player tap impulse during Blade-Lock Clash (LMB or [E]!) */
  private boostBladeLockClash(delta = 0.14): void {
    if (!this.clashActive || !this.clashTarget) return;
    this.clashProgress = Math.min(1.0, this.clashProgress + delta);
    this.shakeAmp = Math.max(this.shakeAmp, 0.14);
    const mid = this.playerPos.clone().lerp(this.clashTarget.pos, 0.5);
    mid.y += 1.35;
    this.fx.spawnSteelSparks(mid, new THREE.Vector3(0, 1, 0), 10, 0.95);
    this.hud.setClashOverlay(true, this.clashProgress, this.clashTimer);
    if (this.clashProgress >= 0.96) {
      this.resolveBladeLockClash(true);
    }
  }

  private resolveBladeLockClash(won: boolean): void {
    const target = this.clashTarget;
    this.clashActive = false;
    this.clashTarget = null;
    this.hud.setClashOverlay(false);
    if (!target || !target.alive) return;

    if (won) {
      this.runClashesWon += 1;
      this.grantMerit(65, true);
      this.audio.playArmorShatter();
      this.audio.playWarDrum(3, 0.72);
      this.hitstopTimer = 0.08;
      this.shakeAmp = 0.45;
      this.bravery = Math.min(100, this.bravery + 28);
      this.stamina = Math.min(100, this.stamina + 35);
      target.hp = Math.max(1, target.hp - Math.round(target.maxHp * 0.09 + 45));
      target.rig.applyDamageStain({
        zone: 'helm',
        hpRatioAfter: target.hp / Math.max(1, target.maxHp),
        severity: 0.78,
        localX: (Math.random() - 0.5) * 0.14,
        localY: 0.42,
        localZ: 0.135,
      });
      this.fpWeapon?.registerBloodHit(0.68, { hitFrac: 0.66 });
      this.playerAvatarRig?.weapon.registerBloodHit(0.68, { hitFrac: 0.66 });
      if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
      target.applyPostureDamage(target.maxFortitude + 99, 4.0);
      this.siegeFx?.spawnSlamRing(target.pos, 7.2, 0xffd562);
      this.hud.pushCallout(`【角力压制！】击碎${target.profile.nameZh}架势 · 速按 [R] 处决！`, '#ffe880', 2.4);
      this.voice.onPlayerClashWin(this.buildVoiceContext(), target.profile.id);
    } else {
      this.stamina = Math.max(0, this.stamina - 24);
      this.shakeAmp = 0.28;
      this.hud.pushCallout(`【角力失利】被${target.profile.nameZh}震退！`, '#ff8c72', 1.35);
    }
  }

  /** A2: Executes or ripostes a nearby posture-broken / low-HP enemy hero on [R]! */
  private tryPostureExecution(): boolean {
    if (this.mode !== 'playing') return false;
    const target = this.foeHeroes.find(
      (h) =>
        h.alive &&
        h.daisHoldY === null &&
        (h.postureBrokenTimer > 0 || h.fortitude <= 0 || h.hp <= h.maxHp * 0.20) &&
        h.pos.distanceTo(this.playerPos) <= 6.2
    );
    if (!target) return false;
    const riposteDmg = Math.round(Math.max(180, target.maxHp * 0.24));
    target.hp = Math.max(0, target.hp - riposteDmg);
    target.rig.applyDamageStain({
      zone: 'cuirass',
      hpRatioAfter: target.hp / Math.max(1, target.maxHp),
      severity: 0.95,
      localX: 0,
      localY: 0.32,
      localZ: 0.138,
      brokeZone: true,
    });
    this.fpWeapon?.registerBloodHit(0.95, { hitFrac: 0.78, isKill: target.hp <= 0 });
    this.playerAvatarRig?.weapon.registerBloodHit(0.95, { hitFrac: 0.78, isKill: target.hp <= 0 });
    if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
    const ripPos = target.pos.clone().add(new THREE.Vector3(0, 1.35, 0));
    this.blood.spawnSpray(ripPos, new THREE.Vector3(0, 0.45, 0), 34, 5.8);
    this.fx.spawnBloodSpray(ripPos, new THREE.Vector3(0, 0.5, 0), 20);
    target.postureBrokenTimer = 0;
    target.fortitude = Math.round(target.maxFortitude * 0.72);
    this.audio.playDismemberFinisher();
    this.hitstopTimer = 0.09;
    this.shakeAmp = 0.48;
    this.voice.onPlayerExecute(this.buildVoiceContext());
    this.siegeFx?.spawnSlamRing(target.pos, 8.2, 0xffe06e);
    this.fx.spawnSteelSparks(target.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), new THREE.Vector3(0, 1, 0), 26, 1.3);
    if (target.hp <= 0) {
      target.state = 'dead';
      target.onDefeated?.(target);
      this.hud.pushCallout(`【破防绝杀！】一击斩落 ${target.profile.nameZh}！`, '#ffe878', 2.4);
    } else {
      this.hud.pushCallout(`【破防处决！】重创 ${target.profile.nameZh} -${riposteDmg}！`, '#ffd96e', 1.9);
    }
    return true;
  }

  /** B2: Executes one of the 5 live quick-command radial wheel orders ([G] -> 1-5 / click!) */
  private issueQuickWheelOrder(order: 'follow' | 'charge' | 'shield' | 'volley' | 'focus_boss'): void {
    this.cmdWheelOpen = false;
    this.hud.setCommandWheelOpen(false);
    if (this.mode !== 'playing') return;
    const boss = this.getNearestEnemyHero();
    const n = this.army?.rallyBodyguardsNearPlayer(this.playerPos, order, boss?.pos ?? null) ?? 0;
    if (order === 'charge') this.quickOrder('charge');
    else if (order === 'shield') this.quickOrder('hold');
    else if (order === 'follow') this.quickOrder('follow');
    else if (order === 'volley') this.quickOrder('hold');
    else if (order === 'focus_boss') this.quickOrder('advance');
    this.audio.playBattleHorn(148, 0.78);
    this.voice.onPlayerQuickOrder(order, this.buildVoiceContext());
    const labels: Record<typeof order, string> = {
      charge: `【军令 · 全军冲锋】${n} 名亲卫随主将突阵！`,
      focus_boss: `【军令 · 集火敌将】${n} 名亲卫合围 ${boss?.profile.nameZh ?? '敌方主将'}！`,
      volley: `【军令 · 万箭齐发】弓弩营即刻齐射压制！`,
      shield: `【军令 · 铁壁盾阵】${n} 名亲卫结阵护主 (+14%士气生命)！`,
      follow: `【军令 · 随我护卫】${n} 名亲卫贴身拱卫左右！`,
    };
    this.hud.pushCallout(labels[order], '#ffe596', 1.65);
  }

  /** B1 / B3: Unified [T] scene interact (Catapult / Ballista / Assault Ladder / Gate Winch / Map Stratagem!) */
  private triggerSceneInteract(): boolean {
    if (this.mode !== 'playing' || !this.physWorld) return false;
    const fx = -Math.sin(this.playerYaw);
    const fz = -Math.cos(this.playerYaw);
    const res = this.physWorld.tryInteract(this.playerPos.x, this.playerPos.y, this.playerPos.z, fx, fz);
    if (res.toast) {
      this.hud.pushCallout(res.toast, res.triggered ? '#ffe48a' : '#d6c4a0', 1.8);
    }
    if (res.teleportTo) {
      if (this.isMounted) this.toggleMountHorse(false);
      this.playerPos.copy(res.teleportTo);
      this.audio.playCloseDodgeWhoosh();
      return true;
    }
    if (res.events.length > 0) {
      this.consumePhysicsEvents(res.events);
    }
    if (res.triggered) {
      this.audio.playWarDrum(2, 0.58);
      return true;
    }
    return false;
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
    this.voice.unlock();
    this.audio.playBattleHorn(162, 1.15);
    this.audio.playWarDrum(2, 0.45);
    this.voice.onDuelStarted(target.profile.id, this.buildVoiceContext());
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

    const pFwdX = -Math.sin(this.playerYaw);
    const pFwdZ = -Math.cos(this.playerYaw);
    if (sid === 'fire_volley' || sid === 'arrow_storm') {
      this.army.triggerStratagemVolley(tx, tz, sid === 'fire_volley', sid === 'fire_volley' ? 48 : 42);
      const col = sid === 'fire_volley' ? 0xff6a24 : 0xffd27a;
      this.siegeFx?.inkFx.spawnParryStarburst(
        this.playerPos.clone().add(new THREE.Vector3(pFwdX * 1.4, 2.3, pFwdZ * 1.4)),
        col,
        1.55,
        0.34
      );
      this.siegeFx?.inkFx.spawnSparkStreaks(
        this.playerPos.clone().add(new THREE.Vector3(pFwdX * 1.0, 1.8, pFwdZ * 1.0)),
        18, col, 14.0, 11.5, 0.6, pFwdX, pFwdZ, 0.45
      );
      this.postfx.triggerImpactFlash(col, 0.24, 5.2);
      this.fovPunch = Math.min(this.fovPunch, -2.4);
      this.shakeAmp = Math.max(this.shakeAmp, 0.16);
      this.audio.playBattleHorn(150, 0.9);
      this.hud.pushCallout(sid === 'fire_volley' ? '奇谋 · 火攻齐射！' : '奇谋 · 落日箭雨！', '#ff9b42', 1.5);
    } else if (sid === 'drum_rally') {
      this.army.applyMoraleWave('ally', 28);
      this.hp = Math.min(this.maxHp, this.hp + 24);
      this.siegeFx?.spawnSlamRing(this.playerPos, 6.2, 0x4ef0a2, 0.56);
      this.siegeFx?.inkFx.spawnSparkStreaks(this.playerPos, 24, 0x7effc0, 10.5, 10.2, 1.2);
      this.postfx.triggerImpactFlash(0x52f2a6, 0.26, 4.6);
      this.fovPunch = Math.min(this.fovPunch, -2.6);
      this.shakeAmp = Math.max(this.shakeAmp, 0.18);
      this.audio.playWarDrum(3, 0.55);
      this.hud.pushCallout('奇谋 · 鸣鼓振军！', '#6ef5b0', 1.4);
    } else if (sid === 'war_roar') {
      this.army.applyMoraleWave('foe', -24, this.playerPos, 22);
      this.audio.playWarDrum(2, 0.6);
      const voiced = this.voice.onPlayerMusou(this.buildVoiceContext());
      if (!voiced) this.audio.playGrunt('attack');
      this.siegeFx?.spawnSlamRing(this.playerPos, 8.2, 0xffcf54, 0.58);
      this.siegeFx?.inkFx.spawnRoarCone(this.playerPos, pFwdX, pFwdZ, 12.5, 0xffd86b);
      this.postfx.triggerImpactFlash(0xffe08a, 0.40, 3.8);
      this.fovPunch = -4.5;
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.042);
      this.shakeAmp = Math.max(this.shakeAmp, 0.36);
      for (const h of this.foeHeroes) {
        if (h.alive && h.pos.distanceTo(this.playerPos) < 12) {
          h.onParriedByPlayer(true, 12);
          this.siegeFx?.inkFx.spawnParryStarburst(h.pos.clone().add(new THREE.Vector3(0, 1.35, 0)), 0xffe07a, 1.35);
        }
      }
      this.hud.pushCallout('武艺 · 威震华夏！', '#ffe285', 1.5);
    } else if (sid === 'iron_wall') {
      this.army.ironWallBuffTimer = 10;
      this.siegeFx?.spawnSlamRing(this.playerPos, 6.4, 0x72c8ff, 0.54);
      this.siegeFx?.inkFx.spawnSparkStreaks(this.playerPos, 22, 0xa8e0ff, 9.2, 8.8, 1.4);
      this.postfx.triggerImpactFlash(0x7ccbff, 0.24, 4.8);
      this.fovPunch = Math.min(this.fovPunch, -2.2);
      this.shakeAmp = Math.max(this.shakeAmp, 0.18);
      this.audio.playRallyGong();
      this.hud.pushCallout('军阵 · 陷阵铁壁！', '#a5d8ff', 1.4);
    } else if (sid === 'breakthrough') {
      this.army.speedBuffTimer = 8.5;
      this.stamina = 100;
      this.siegeFx?.inkFx.spawnSpearStarburst(this.playerPos, pFwdX, pFwdZ, 0x7ce4ff, 7);
      this.siegeFx?.inkFx.spawnAfterimageGhost(this.playerPos, this.playerYaw, 0x62d6ff, 0.42);
      this.postfx.triggerImpactFlash(0x8ae8ff, 0.26, 5.0);
      this.fovPunch = 5.2; // exhilarating forward wind-rush kick!
      this.shakeAmp = Math.max(this.shakeAmp, 0.20);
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

  /** v9.0 Return ALL lockable enemy NAMED OFFICERS / BOSSES (strictly excludes small soldiers & sealed closed-gate bosses!). */
  private getLockableEnemyHeroes(maxRange = 75): HeroController[] {
    const out: HeroController[] = [];
    for (const h of this.foeHeroes) {
      if (!h.alive || h.corpseCleared) continue;
      if (!h.rig.root.visible) continue;
      if (this.isHeroAcrossClosedGate(h)) continue;
      const d = h.pos.distanceTo(this.playerPos);
      if (d <= maxRange) out.push(h);
    }
    // Sort stably by screen-center yaw alignment + proximity so cycling feels intuitive!
    const fwdX = -Math.sin(this.playerYaw);
    const fwdZ = -Math.cos(this.playerYaw);
    out.sort((a, b) => {
      const da = a.pos.distanceTo(this.playerPos);
      const db = b.pos.distanceTo(this.playerPos);
      const angA = da > 0.1 ? 1 - ((a.pos.x - this.playerPos.x) * fwdX + (a.pos.z - this.playerPos.z) * fwdZ) / da : 0;
      const angB = db > 0.1 ? 1 - ((b.pos.x - this.playerPos.x) * fwdX + (b.pos.z - this.playerPos.z) * fwdZ) / db : 0;
      return da + angA * 18 - (db + angB * 18);
    });
    return out;
  }

  private getActiveLockTarget(): HeroController | null {
    if (!this.duelLockEnabled || this.isHoldingCrossbow()) return null;
    if (this.isDueling && this.duelTarget && this.duelTarget.alive && !this.isHeroAcrossClosedGate(this.duelTarget)) {
      this.lockedHero = this.duelTarget;
      return this.duelTarget;
    }
    // Validate explicit locked enemy officer (up to 72m hold range!)
    if (this.lockedHero) {
      const ok =
        this.lockedHero.alive &&
        !this.lockedHero.corpseCleared &&
        this.lockedHero.rig.root.visible &&
        !this.isHeroAcrossClosedGate(this.lockedHero) &&
        this.lockedHero.pos.distanceTo(this.playerPos) <= (this.lockManualHeld ? 84 : 24);
      if (ok) return this.lockedHero;
      const wasManual = this.lockManualHeld;
      this.lockedHero = null;
      // Seamless auto-switch to next alive enemy officer if locked general just fell!
      if (wasManual) {
        const nextList = this.getLockableEnemyHeroes(75);
        if (nextList.length > 0) {
          this.lockedHero = nextList[0];
          this.hud.pushCallout(
            `【转锁】自动锁定下一员敌将：${this.lockedHero.profile.nameZh} (${Math.round(this.lockedHero.pos.distanceTo(this.playerPos))}m)`,
            '#ffe49e',
            1.1
          );
          return this.lockedHero;
        }
        this.lockManualHeld = false;
      }
    }
    // Near-gate anti-autolock suppression ONLY for passive proximity lock (manual [F] lock always respected!)
    const nearClosedGate =
      this.battlefield &&
      !this.battlefield.gateOpen &&
      Math.abs(this.playerPos.x) < 8.0 &&
      Math.abs(this.playerPos.z - this.battlefield.gateZ) < 8.0 &&
      !this.isDueling;
    const nearList = this.getLockableEnemyHeroes(nearClosedGate ? 8.5 : 18.0);
    if (nearList.length > 0) {
      this.lockedHero = nearList[0];
      return this.lockedHero;
    }
    return null;
  }

  private toggleDuelLock(): void {
    // If actively locked onto an officer, release lock cleanly
    if (this.duelLockEnabled && this.lockedHero && this.lockedHero.alive) {
      this.duelLockEnabled = false;
      this.lockedHero = null;
      this.lockManualHeld = false;
      this.hud.pushCallout(
        this.controlMode === 'mobile'
          ? '【自由视角】已解锁 · 划屏挥剑可转视角，点「锁将」重锁'
          : '【自由视角】已解除敌将锁定 · 再按 [F] / 中键锁定',
        '#a8c6e8',
        1.1
      );
      return;
    }
    // Otherwise actively search reachable enemy NAMED OFFICERS up to 75m!
    const list = this.getLockableEnemyHeroes(75);
    if (list.length === 0) {
      const farReachable = this.getLockableEnemyHeroes(400);
      const sealedAlive = this.foeHeroes.filter((h) => h.alive && !h.corpseCleared && this.isHeroAcrossClosedGate(h));
      this.duelLockEnabled = false;
      this.lockedHero = null;
      this.lockManualHeld = false;
      if (farReachable.length > 0) {
        const nearest = farReachable[0];
        const distM = Math.round(nearest.pos.distanceTo(this.playerPos));
        this.hud.pushCallout(
          `【锁定】前方敌将「${nearest.profile.nameZh}」距 ${distM}m · 靠近至 75m 内按 [F] 锁定`,
          '#e6cf98',
          1.35
        );
      } else if (sealedAlive.length > 0) {
        this.hud.pushCallout(
          `【锁定】城外敌将已肃清 · 破门后可锁定城内「${sealedAlive[0].profile.nameZh}」等 ${sealedAlive.length} 将`,
          '#d8c290',
          1.45
        );
      } else {
        this.hud.pushCallout('【锁定】附近暂无敌方武将（锁定仅针对武将，不含小兵）', '#b8c4d4', 1.25);
      }
      return;
    }
    this.duelLockEnabled = true;
    this.lockManualHeld = true;
    this.lockedHero = list[0];
    const dist = Math.round(this.lockedHero.pos.distanceTo(this.playerPos));
    const multi =
      list.length > 1
        ? this.controlMode === 'mobile'
          ? ` · 点「切」切将 (1/${list.length})`
          : ` · 滚轮/[N] 切将 (1/${list.length})`
        : '';
    const mobLockNote = this.controlMode === 'mobile' ? ' · 划屏纯挥剑' : '';
    this.hud.pushCallout(`【锁定敌将】${this.lockedHero.profile.nameZh} · ${dist}m${mobLockNote}${multi}`, '#ffe49e', 1.25);
  }

  /** v9.0 Cycle lock-on across all alive reachable enemy named officers (Wheel / [N] / [Shift+F])! */
  private cycleLockTarget(delta: 1 | -1): void {
    const list = this.getLockableEnemyHeroes(75);
    if (list.length === 0) {
      const sealedAlive = this.foeHeroes.some((h) => h.alive && !h.corpseCleared && this.isHeroAcrossClosedGate(h));
      if (this.duelLockEnabled || sealedAlive) {
        this.hud.pushCallout(
          sealedAlive ? '【切将】城外暂无其他敌将，破门后可锁定城内主将' : '【切将】附近暂无敌方武将可锁定',
          '#b8c4d4',
          1.0
        );
      }
      return;
    }
    // Stable radial azimuth order around player so scrolling wheel left/right sweeps predictably!
    const sorted = [...list].sort((a, b) => {
      const aa = Math.atan2(a.pos.x - this.playerPos.x, a.pos.z - this.playerPos.z);
      const ab = Math.atan2(b.pos.x - this.playerPos.x, b.pos.z - this.playerPos.z);
      return aa - ab;
    });
    const curIdx = this.lockedHero ? sorted.indexOf(this.lockedHero) : -1;
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + sorted.length) % sorted.length;
    this.lockedHero = sorted[nextIdx];
    this.duelLockEnabled = true;
    this.lockManualHeld = true;
    const dist = Math.round(this.lockedHero.pos.distanceTo(this.playerPos));
    this.hud.pushCallout(
      `【切换锁定】${this.lockedHero.profile.nameZh} · ${dist}m (${nextIdx + 1}/${sorted.length})`,
      '#ffe49e',
      1.05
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
    const prevCoat = this.blade.bloodCoat;
    this.fpWeapon?.flingBlood(0.78);
    this.playerAvatarRig?.weapon.flingBlood(0.78);
    this.blade.bloodCoat = this.fpWeapon ? this.fpWeapon.bloodCtrl.getCoatingLevel() : Math.max(0, prevCoat - 0.72);
    const cleaned = Math.max(0.08, prevCoat - this.blade.bloodCoat);
    // v9.0 Ki-Pulse / Ghost of Tsushima reward: wiping real blood off the blade restores Stamina & Bravery!
    const stamGain = Math.round(8 + cleaned * 14);
    const braveGain = Math.round(4 + cleaned * 8);
    this.stamina = Math.min(100, this.stamina + stamGain);
    this.bravery = Math.min(100, this.bravery + braveGain);
    this.hud.pushCallout(`【振血拭刃】体力 +${stamGain} · 斗气 +${braveGain}`, '#ffb49e', 1.0);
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
    const mobileParryGrace = this.controlMode === 'mobile' ? 0.055 : 0;
    this.bucklerParryWindow =
      (strictParry
        ? this.roleHasShield() ? 0.22 : 0.18
        : this.roleHasShield() ? 0.30 : 0.26) + mobileParryGrace;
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
    const ironParryMult = this.metaProfile.equippedTrait === 'iron_parry' ? 1.40 : 1.0;
    this.bravery = Math.min(100, this.bravery + Math.round(14 * ironParryMult));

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
    this.siegeFx?.inkFx.spawnParryStarburst(flashPos, 0xfff0b8, 1.35 + Math.min(0.6, this.parryStreak * 0.12));
    this.postfx.triggerImpactFlash(0xfff4d6, 0.32, 6.2);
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
    if (
      !this.clashActive &&
      this.bladeClashCd <= 0 &&
      attackerHero.alive &&
      this.parryStreak >= 2 &&
      attackerHero.pos.distanceTo(this.playerPos) <= 5.4 &&
      Math.random() < 0.65
    ) {
      this.startBladeLockClash(attackerHero);
    }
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
    if (this.mode !== 'playing' || this.execDirector?.active || this.standoff?.active || this.battleIntro?.active) return;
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
      this.voice.onPlayerDodge(this.buildVoiceContext());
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
      const ironParryMult = this.metaProfile.equippedTrait === 'iron_parry' ? 1.40 : 1.0;
      this.bravery = Math.min(100, this.bravery + Math.round(10 * ironParryMult));
      const cp = this.camera.position.clone().lerp(fromPos, 0.38);
      this.clashFlashLight.position.copy(cp);
      this.clashFlashLight.intensity = 30;
      this.fx.spawnSteelSparks(cp, new THREE.Vector3(0, 0.8, 0), 26, 1.15);
      this.fx.spawnClashRing(cp, true);
      this.siegeFx?.inkFx.spawnParryStarburst(cp, 0xffe8a8, 1.15);
      this.postfx.triggerImpactFlash(0xfff0cc, 0.24, 6.5);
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
    const guardCost = Math.round((isArrow ? diff.guardStamArrow : diff.guardStamMelee) * (this.metaProfile.equippedTrait === 'iron_parry' ? 0.85 : 1.0));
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
        const chipScale = this.metaProfile.equippedTrait === 'iron_parry' ? 0.85 : 1.0;
        const chip = Math.max(2, Math.round(rawDmg * diff.guardBossChipRatio * chipScale));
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
      const ironParryMult = this.metaProfile.equippedTrait === 'iron_parry' ? 1.40 : 1.0;
      this.bravery = Math.min(100, this.bravery + Math.round(diff.parryBraveryGain * ironParryMult));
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
    this.hud.flashThreatArc(this.getRelativeThreatDir(fromPos), unblockable ? 'danger' : 'hit');
    this.audio.triggerImpactDuck(0.16);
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
      const voiced = this.voice.onPlayerHurt(mitigated, this.hp, this.maxHp, this.buildVoiceContext(), attackerHero?.profile.id);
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
      hasCheckpoint: this.gateBreachedCheckpoint && this.playMode === 'campaign',
    });

    // D2: Compute S/A/B/C Campaign Grade, grant completion merit & persist to War Chronicle!
    const bonusMerit = victory ? (this.playMode === 'duel_arena' ? 140 : 220) : 45;
    this.grantMerit(bonusMerit, false);
    const propsBroken = this.physWorld?.destroyedCount ?? 0;
    const { score, grade } = computeBattleScoreAndGrade({
      mode: this.playMode,
      victory,
      durationSec: this.battleElapsed,
      kills: this.kills,
      heroKills: this.runHeroKills,
      parries: this.parries,
      clashesWon: this.runClashesWon,
      executions: this.runExecutions,
      propsDestroyed: propsBroken,
      maxCombo: this.runMaxCombo,
      waveReached: this.endlessWave,
      hpRatioEnd: Math.max(0, this.hp / Math.max(1, this.maxHp)),
    });
    const prof = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[this.avatarHeroId] ?? HERO_PROFILES.guanyu;
    recordCompletedRun(this.metaProfile, {
      mode: this.playMode,
      battleId: this.battleId,
      battleNameZh: BATTLE_DEFS[this.battleId].nameZh,
      heroNameZh: prof.nameZh,
      weaponNameZh: this.fpWeapon?.spec.nameZh ?? WEAPON_SPECS[this.weaponId].nameZh,
      victory,
      durationSec: this.battleElapsed,
      kills: this.kills,
      heroKills: this.runHeroKills,
      parries: this.parries,
      clashesWon: this.runClashesWon,
      executions: this.runExecutions,
      dismembers: this.dismemberCount,
      propsDestroyed: propsBroken,
      maxCombo: this.runMaxCombo,
      damageDealt: Math.round(this.runDamageDealt),
      waveReached: this.endlessWave,
      meritEarned: this.runMeritEarned,
      score,
      grade,
      timestamp: Date.now(),
    });
    const gBox = document.getElementById('outcome-grade-badge');
    const gLet = document.getElementById('outcome-grade-letter');
    const gMer = document.getElementById('outcome-merit-gain');
    if (gBox && gLet && gMer) {
      gBox.className = `outcome-grade grade-${grade}`;
      gLet.textContent = grade;
      gMer.textContent = `+${this.runMeritEarned} 功勋 · ${score}分`;
    }
    const statsEl = document.getElementById('outcome-stats');
    if (statsEl) {
      const extra = document.createElement('div');
      extra.className = 'ostat';
      extra.style.gridColumn = '1 / -1';
      extra.style.display = 'flex';
      extra.style.flexDirection = 'row';
      extra.style.alignItems = 'center';
      extra.style.justifyContent = 'center';
      extra.style.gap = '14px';
      extra.style.padding = '8px 14px';
      extra.innerHTML = `<span class="lbl">斩将 / 拼刀 / 破坏</span><b style="font-size:16px;letter-spacing:0.06em;color:#ffe6a3;">${this.runHeroKills} / ${this.runClashesWon} / ${propsBroken}</b>`;
      statsEl.appendChild(extra);
    }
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

  private syncRendererDpr(): void {
    const native = window.devicePixelRatio || 1;
    const cap = this.gfxSettings ? this.gfxSettings.dprCap : 1.5;
    // Values < 1.0 act as intentional sub-native resolution scaling even on 1x monitors!
    const dpr = cap < 1.0 ? cap : Math.min(native, cap);
    if (Math.abs(this.renderer.getPixelRatio() - dpr) > 0.001) {
      this.renderer.setPixelRatio(dpr);
    }
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.postfx.setSize(window.innerWidth, window.innerHeight);
  }

  /**
   * PERF (mobile/desktop): the destructible-prop rigs are 250+ tiny meshes that all share the same
   * hand-authored bronze/timber/ceramic materials. They only ever move as whole rigid groups, so
   * collapsing duplicate material instances and merging each group's static pieces is lossless —
   * same geometry, same materials, same pixels — and it removes a large slice of per-frame draw calls.
   * Anything that animates per-frame (shake/scale/opacity) is already its own parent Group, so the
   * merge pivots are preserved exactly.
   */
  private batchSiegeProps(): void {
    if (!this.siegeFx) return;
    if (this.siegeFxPropsBatched) return;
    this.siegeFxPropsBatched = true;
    for (const p of this.siegeFx.props) {
      if (!p.alive) continue;
      // Props are rigid: they only ever translate/rotate as a whole, plus a cosmetic shake on the
      // prop root itself. Merging inside the group keeps that intact.
      mergeRigidPivotByMaterial(p.mesh, { deep: true });
    }
  }

  /**
   * Screen-space LOD for generals.
   *
   * A general costs ~80 draw calls and ~25k triangles regardless of how much of the screen it
   * covers. In a wide battlefield the camera routinely has three enemy generals 140–200 m away —
   * roughly 8–11 px tall — which together burned 240 draw calls (a third of the whole frame) to
   * render sub-pixel armour studs. This switches them to a silhouette-only tier once they are
   * genuinely tiny, with hysteresis so nothing pops, and returns to full detail the moment they
   * matter (duel, lock-on target, cutscene, or simply close enough to read).
   */
  private updateHeroScreenLod(): void {
    if (this.mode !== 'playing') return;
    if (this.heroLodDisabled) return;
    const cam = this.camera;
    const halfFov = Math.tan((cam.fov * Math.PI) / 360);
    const pxPerMetreAt1m = this.canvas.height / (2 * halfFov);
    const focus = (h: HeroController): boolean =>
      this.isDueling &&
      (this.duelTarget === h || this.lockedHero === h || this.execDirector?.active === true);
    const step = (h: HeroController): void => {
      if (!h.alive && h.corpseCleared) return;
      // Never touch the general the camera is attached to (the player's own avatar): it is metres
      // from the lens, so any LOD at all would be visible.
      if (h.side === 'ally' && Math.abs(h.pos.x - this.playerPos.x) < 3 && Math.abs(h.pos.z - this.playerPos.z) < 3) {
        h.rig.setLodTier(0);
        if (h.mountRig) h.mountRig.setLodTier(0);
        return;
      }
      if (focus(h)) {
        h.rig.setLodTier(0);
        return;
      }
      const d = Math.max(0.6, h.pos.distanceTo(cam.position));
      const pxTall = (1.85 / d) * pxPerMetreAt1m;

      // The mount is a separate rig (its own ~32 draw calls). Same rule: full detail until the
      // horse is ~12 px tall, then the one-call silhouette.
      const mount = h.mountRig;
      if (mount && mount.root.visible) {
        const mCur = (mount.root.userData.__lodTier as number | undefined) ?? 0;
        const mNext = mCur === 0 ? (pxTall < 12 ? 1 : 0) : pxTall > 15 ? 0 : 1;
        if (mNext !== mCur) mount.setLodTier(mNext);
      }

      const cur = (h.rig.root.userData.__lodTier as number | undefined) ?? 0;
      // Thresholds are in *pixels of the whole figure*. Measured: at 26 px the plumes and beard are
      // still a legible 7 px silhouette element, so tier 1 only starts once a general is 13 px tall,
      // and the baked proxy only takes over below 10 px. Hysteresis keeps it from oscillating.
      let next = cur;
      if (cur === 0 && pxTall < 13) next = 1;
      else if (cur === 1 && pxTall > 16) next = 0;
      // The proxy is a static pose, so it only earns its keep once a general is a ~12 px smudge —
      // measured against the real rig at 138–197 m, where the two differ by a handful of pixels.
      if (cur === 1 && pxTall < 13) next = 2;
      else if (cur === 2 && pxTall > 16) next = 1;
      if (next !== cur) h.rig.setLodTier(next);
    };
    for (const h of this.allyHeroes) step(h);
    for (const h of this.foeHeroes) step(h);
  }

  private applySceneGraphicsSettings(): void {
    const s = this.gfxSettings;
    if (!s) return;
    if (this.weather) {
      const wd =
        s.preset === 'mobile'
          ? 0.22
          : s.preset === 'low'
            ? 0.35
            : s.preset === 'medium'
              ? 0.65
              : s.preset === 'ultra'
                ? 1.25
                : 1.0;
      this.weather.setDensityScale(wd);
    }
    if (this.battlefield) {
      this.battlefield.setShadowConfig(s.shadowMode !== 'off', s.shadowRes);
      this.battlefield.setFoliageDensity(s.foliageDensity);
      this.battlefield.setWeatherDensity(s.vfxDensity === 'high' ? 1.0 : s.vfxDensity === 'medium' ? 0.62 : 0.32);
      this.battlefield.setBrazierLightBudget(brazierBudgetForTier(s.dynamicLights));
    }
    if (this.army) {
      this.army.setDynamicShadows(s.shadowMode === 'full');
      this.army.setLodBias(s.lodBias);
    }
    if (this.siegeFx) {
      this.siegeFx.setVfxQuality(s.vfxDensity);
      this.siegeFx.setLightBudget(skillLightBudgetForTier(s.dynamicLights));
    }
  }

  private applyGraphicsSettings(next: GraphicsSettings, persist: boolean): void {
    const prevLights = this.gfxSettings?.dynamicLights;
    this.gfxSettings = { ...next, preset: detectPresetMatch(next) };
    this.syncRendererDpr();
    this.postfx.setAOEnabled(this.gfxSettings.ao);
    this.postfx.setBloomEnabled(this.gfxSettings.bloom, this.gfxSettings.preset === 'medium' ? 0.88 : 1.0);
    this.postfx.setDirectFastPath(
      this.gfxSettings.preset === 'mobile' ||
        this.gfxSettings.preset === 'low' ||
        (!this.gfxSettings.ao && !this.gfxSettings.bloom)
    );
    this.postfx.setAutoTuneEnabled(this.gfxSettings.autoTune);
    this.applySceneGraphicsSettings();
    this.hud.syncGraphicsSettings(this.gfxSettings);
    if (persist) {
      saveGraphicsSettings(this.gfxSettings);
    }
    // If the user explicitly changed dynamic PointLight count, pre-warm once while still in Settings
    if (persist && prevLights && prevLights !== this.gfxSettings.dynamicLights && this.battlefield) {
      this.warmUpBattleShaders();
    }
    this.refreshGfxLiveStats();
  }

  private refreshGfxLiveStats(): void {
    if (!this.hud.gfxOpen) return;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const calls = this.lastRenderCalls || this.renderer.info.render.calls;
    const progs = this.renderer.info.programs?.length ?? 0;
    const bLights = brazierBudgetForTier(this.gfxSettings.dynamicLights);
    const sLights = skillLightBudgetForTier(this.gfxSettings.dynamicLights);
    const fps = Math.max(1, Math.round(this.smoothedFps));
    this.hud.updateGraphicsStats(
      `${fps} FPS · 画布 ${cw}×${ch} · ${calls} Draw Calls · ${progs} 着色器 · ${bLights + sLights + 1} 光源`
    );
  }

  private bindInput(): void {
    // Guarantee both SFX & 3D spatial Voice AudioContexts unlock cleanly on first user gesture!
    const unlockAllAudio = () => {
      this.audio.unlock();
      this.voice.unlock();
    };
    window.addEventListener('pointerdown', unlockAllAudio, { passive: true });
    window.addEventListener('keydown', unlockAllAudio, { passive: true });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.syncRendererDpr();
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

      if (code === 'Escape') {
        const metaEl = document.getElementById('meta-hub-modal');
        if (metaEl && !metaEl.classList.contains('hidden')) {
          this.setMetaHubOpen(false);
          return;
        }
        if (this.hud.gfxOpen) {
          this.hud.setGraphicsOpen(false);
          return;
        }
      }

      if (code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const metaEl = document.getElementById('meta-hub-modal');
        this.setMetaHubOpen(Boolean(metaEl?.classList.contains('hidden')));
        return;
      }

      if (code === 'KeyO' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        this.hud.setGraphicsOpen(!this.hud.gfxOpen);
        return;
      }

      if (code === 'Escape' && this.hud.armoryOpen) {
        this.hud.setArmoryOpen(false);
        return;
      }

      if (this.standoff?.active) {
        return;
      }

      if (this.battleIntro?.active) {
        if (!e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          this.battleIntro.skip();
        }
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
        // B2: When [G] Quick Command Radial Wheel is open, 1-5 immediately executes bodyguard/army orders!
        if (this.cmdWheelOpen) {
          if (code === 'Digit1') { e.preventDefault(); this.issueQuickWheelOrder('charge'); return; }
          if (code === 'Digit2') { e.preventDefault(); this.issueQuickWheelOrder('focus_boss'); return; }
          if (code === 'Digit3') { e.preventDefault(); this.issueQuickWheelOrder('volley'); return; }
          if (code === 'Digit4') { e.preventDefault(); this.issueQuickWheelOrder('shield'); return; }
          if (code === 'Digit5') { e.preventDefault(); this.issueQuickWheelOrder('follow'); return; }
          if (code === 'Escape') { this.cmdWheelOpen = false; this.hud.setCommandWheelOpen(false); return; }
        }
        // Restored classic IRON VOW swordplay + v8.4 A1/A2/B1/B2/B3 keybinds!
        if (code === 'KeyE') {
          if (this.clashActive) { this.boostBladeLockClash(0.15); }
          else { this.triggerBucklerAction(); }               // [E] Flash Parry / Clash push!
        }
        if (code === 'KeyF') {
          if (e.shiftKey) this.cycleLockTarget(1);            // [Shift+F] Cycle next enemy officer
          else this.toggleDuelLock();                         // [F] Named-officer Target-Lock toggle
        }
        if (code === 'KeyN') this.cycleLockTarget(e.shiftKey ? -1 : 1); // [N] Cycle locked enemy officer
        if (code === 'KeyX') {
          if (e.shiftKey) this.toggleHalfSwording();          // [Shift+X] Half-Sword grip (+85% thrust AP)
          else this.triggerWeaponSignatureArt();              // [X] A1 Weapon Archetype Signature Art!
        }
        if (code === 'KeyG') {
          if (e.shiftKey) {
            if (this.isMounted) {
              this.playerYaw = this.horseYaw;
              this.hud.pushCallout('【回正视角】已对齐马首方向', '#ffe49e', 0.85);
            } else {
              this.chiburiFlick();
            }
          } else if (!e.repeat) {
            this.cmdWheelOpen = !this.cmdWheelOpen;
            this.hud.setCommandWheelOpen(this.cmdWheelOpen);
            if (this.cmdWheelOpen && this.pointerLocked) this.exitPointerLock();
          }
        }
        if (code === 'KeyK') {
          const shown = this.hud.toggleKeyLegend();
          this.hud.pushCallout(shown ? '【键位说明】已展开 [K]' : '【键位说明】已收起 [K]', '#e8d8b4', 0.85);
        }
        if (code === 'KeyU' || code === 'F9') {
          if (code === 'F9') e.preventDefault();
          const cinema = this.hud.toggleCinemaHud();
          this.hud.pushCallout(cinema ? '【映画净屏】再次按 [U] / [F9] 恢复界面' : '【界面恢复】', '#ffe49e', 1.1);
        }
        if (code === 'KeyJ') {
          this.audio.unlock();
          this.startStandoffMode('battle_duel');
        }
        if (code === 'KeyT') {
          if (e.altKey) {
            this.chronosEnabled = !this.chronosEnabled;
            this.hud.pushCallout(
              this.chronosEnabled ? '【慢镜】开启 CHRONOS 交锋战术慢镜' : '【真实流速】切换 REALTIME 1:1 真实流速',
              '#ffe49e',
              1.0
            );
          } else {
            const did = this.triggerSceneInteract();          // [T] B1/B3 Unified Siege / Ladder / Winch / Stratagem!
            if (!did) {
              this.hud.pushCallout('靠近发光圆环（投石车 / 床弩 / 云梯 / 地形计策）按 [T] 交互', '#d9c9a6', 1.25);
            }
          }
        }
        if (code === 'KeyI' && !e.repeat) {
          this.setGestureCodexOpen(!this.gestureCodexOpen);   // [I] V10.0 Blade-Gesture Secret Arts Codex (`绝学谱`)
        }
        if (code === 'KeyY' && !e.repeat) {
          this.tryReleasePrimedGestureArt();                  // [Y] V10.0 Release primed 9-dot gesture art!
        }
        if (code === 'KeyL') toggleFeelLab();                 // [L] Physical Feel Lab drawer
        if (code === 'Space' && this.dodgeCooldown <= 0 && this.stamina >= 16 && this.exhaustTimer <= 0) {
          e.preventDefault();
          this.triggerDodge();                                // [Space] Footwork dash + momentum boost!
        } else if (code === 'Space' && this.exhaustTimer > 0) {
          e.preventDefault();
          this.hud.pushCallout('【力竭喘息】体力恢复后方可垫步！', '#ff8e72', 0.65);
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

    // B2: Bind clickable radial command wheel buttons
    document.querySelectorAll<HTMLButtonElement>('#cmd-wheel .cw-btn').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const ord = btn.dataset.order as 'follow' | 'charge' | 'shield' | 'volley' | 'focus_boss' | undefined;
        if (ord) this.issueQuickWheelOrder(ord);
      });
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('mousedown', (e) => {
      this.audio.unlock();
      if (this.mode === 'playing' && this.clashActive && e.button === 0) {
        this.boostBladeLockClash(0.14);
        return;
      }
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
      if (this.mode === 'playing' && !this.hud.armoryOpen && !this.hud.gfxOpen) {
        if (this.controlMode === 'mobile') return; // Handled exclusively by multi-touch MobileTouchController
        if (!labOpen && !this.pointerLocked) {
          try {
            const p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
            p?.catch?.(() => {});
          } catch {
            // Works seamlessly even without pointer lock inside iframe previews!
          }
        }
        if (e.button === 1) {
          e.preventDefault();
          this.toggleDuelLock(); // Middle-Mouse click locks/unlocks enemy named officer!
          return;
        }
        if (e.button === 0) {
          this.isLmbDown = true; // Power grip (+42% torque, ×1.25 mouse whip!) — NOT thrust!
          this.gestureRec.beginStroke(false);
          // V10.4: a primed art only fires as a DELIBERATE double-tap — a normal click ALWAYS swings.
          if (this.isRmbDown && this.gesturePrimedArt) {
            this.tryReleasePrimedGestureArt();
          } else if (this.isHoldingCrossbow()) this.tryFireCrossbow();
          else this.voice.onPlayerAttackEffort(this.buildVoiceContext(), 'swing');
        } else if (e.button === 2) {
          this.isRmbDown = true; // Forward inertial thrust!
          if (this.isLmbDown && this.gesturePrimedArt) {
            this.tryReleasePrimedGestureArt();
          } else if (!this.isHoldingCrossbow()) {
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
      if (e.button === 0) {
        this.isLmbDown = false;
        this.gestureRec.endStroke();
      }
      if (e.button === 2) this.isRmbDown = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.mode !== 'playing' || !this.blade || this.hud.armoryOpen || this.hud.gfxOpen || this.gestureCodexOpen) return;
      if (this.gestureDirectDragging) return;
      if (this.controlMode === 'mobile') return; // Ignore synthesized/desktop hover moves in touch mode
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

      // V10.0 Gesture Art Execution Control Modes:
      //  • `camera_only` (e.g. Zhao Yun `龙渊断空 · 次元斩`): weapon is auto-choreographed & locked; player freely steers camera!
      //  • `steer_weapon` (e.g. Zhao Yun `七探盘蛇 · 疾刺`): weapon auto-strikes rapidly while player turns camera & nudges aim!
      if (this.activeGesture) {
        const gSens = 0.0024 * this.feel.mouseSensitivity;
        this.playerYaw -= dx * gSens;
        this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * gSens * 0.72, -0.58, 0.52);
        if (this.activeGesture.art.controlMode === 'steer_weapon') {
          this.activeGesture.aimSteerX = THREE.MathUtils.clamp(this.activeGesture.aimSteerX + dx * 0.0028, -0.65, 0.65);
          this.activeGesture.aimSteerY = THREE.MathUtils.clamp(this.activeGesture.aimSteerY - dy * 0.0024, -0.45, 0.45);
        }
        this.playerAimHoldTimer = 0.30;
        // V10.6: same rule everywhere — casting never takes the weapon out of your hands.
        if (this.blade && !this.isHoldingCrossbow()) {
          feedMouseSwingInput(this.blade, dx * 0.70, dy * 0.70, this.feel, 1 / 60, this.fpWeapon?.spec?.massKg ?? 1.2);
        }
        this.mouseActivityAccum = Math.min(1.5, this.mouseActivityAccum + Math.hypot(dx, dy) * 0.014);
        return;
      }

      // Direct physical blade feed — LMB power grip multiplies responsiveness ×1.25 just like original IRON VOW!
      if (this.clashStruggleTimer > 0) {
        const clashBoost = this.metaProfile.equippedTrait === 'iron_parry' ? 1.35 : 1.0;
        this.clashStrugglePower = Math.min(1, this.clashStrugglePower + Math.hypot(dx, dy) * 0.0022 * clashBoost);
      }
      const gripMult = this.isLmbDown ? 1.25 : 0.98;
      feedMouseSwingInput(this.blade, dx * gripMult, dy * gripMult, this.feel, 1 / 60, this.fpWeapon?.spec?.massKg ?? 1.2);
      // V10.4 A fast flick used to arrive AFTER the blade already finished its frame, so alternating rapid
      // mouse flicks produced "swings" that never accumulated momentum (no visible combo). Bank it too, so the
      // 240 Hz blade sub-step receives the impulse inside the same simulation tick.
      if (this.isLmbDown) this.gestureRec.bankSwing(dx, dy);
      // V10.0 Feed 9-dot virtual constellation recognizer (active while LMB held, or brisk deliberate hover strokes!)
      if (this.isLmbDown || Math.hypot(dx, dy) >= 3.2) {
        this.feedBladeGestureDelta(dx, dy, 1 / 60, this.feel.mouseSensitivity, this.isLmbDown);
      }
      if (this.onboardPillTimer > 0 && Math.hypot(dx, dy) > 22) this.dismissOnboardPill();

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
          e.preventDefault(); // Prevent outer Bilibili Toy page scroll during sand-table zoom
          this.planCamDist = THREE.MathUtils.clamp(this.planCamDist + e.deltaY * 0.08, 34, 195);
        } else if (this.mode === 'playing' && !this.hud.armoryOpen && !this.hud.gfxOpen && Math.abs(e.deltaY) >= 4) {
          e.preventDefault(); // Prevent outer Bilibili Toy page scroll when wheel-cycling locked officers!
          this.cycleLockTarget(e.deltaY > 0 ? 1 : -1);
        }
      },
      { passive: false }
    );
    document.getElementById('strat-f-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.mode !== 'playing') return;
      if ((e as MouseEvent).shiftKey) this.cycleLockTarget(1);
      else this.toggleDuelLock();
    });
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
    if (this.stamina <= 2) this.exhaustTimer = 1.15;
    this.dodgeTimer = 0.24;
    this.dodgeCooldown = this.roleId === 'lancer' ? 0.34 : 0.42;
    this.dashMomentumTimer = 0.62; // Restored IRON VOW dash momentum bonus (+24% melee dmg!)
    const fwd = new THREE.Vector3(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    const right = new THREE.Vector3(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));
    const dir = new THREE.Vector3();
    let latInput = 0;
    if (this.keys.has('KeyW')) dir.add(fwd);
    if (this.keys.has('KeyS')) dir.sub(fwd);
    if (this.keys.has('KeyD')) { dir.add(right); latInput += 1; }
    if (this.keys.has('KeyA')) { dir.sub(right); latInput -= 1; }
    if (this.mobileControls?.isEnabled()) {
      if (Math.abs(this.mobileControls.moveY) > 0.08) dir.addScaledVector(fwd, this.mobileControls.moveY);
      if (Math.abs(this.mobileControls.moveX) > 0.08) {
        dir.addScaledVector(right, this.mobileControls.moveX);
        latInput += this.mobileControls.moveX;
      }
    }
    const lockTgt = this.getActiveLockTarget();
    let isOrbitalStep = false;
    if (dir.lengthSq() < 0.01) {
      // Crouched or thrusting with no WASD -> lunge forward! Otherwise crisp backstep (`撤步诱空`)!
      dir.copy(fwd).multiplyScalar(this.isCrouched || this.isRmbDown ? 1 : -1);
    } else if (lockTgt && lockTgt.alive && Math.abs(latInput) > 0.25 && !this.keys.has('KeyS')) {
      // V10.0 Orbital Sidestep (`绕步抢侧`): arcs smoothly AROUND the locked officer's flank instead of drifting out of range!
      const toTgtX = lockTgt.pos.x - this.playerPos.x;
      const toTgtZ = lockTgt.pos.z - this.playerPos.z;
      const d = Math.hypot(toTgtX, toTgtZ);
      if (d > 1.8 && d < 7.2) {
        isOrbitalStep = true;
        const radX = toTgtX / d;
        const radZ = toTgtZ / d;
        const sign = latInput > 0 ? 1 : -1;
        // Pure tangent + slight inward tuck (`0.34`) so you slip onto the enemy's unguarded shoulder!
        dir.set(-radZ * sign + radX * 0.34, 0, radX * sign + radZ * 0.34);
      }
    }
    this.dodgeDir.copy(dir.normalize());
    const dashPower = isOrbitalStep ? 10.6 : this.isCrouched ? 9.8 : 9.2;
    this.playerVel.addScaledVector(this.dodgeDir, dashPower);
    this.audio.playCloseDodgeWhoosh();

    // V10.0 Whiff-Punish Evade (`身法险避 · 露门`): dodging during an enemy general's imminent strike!
    let evadedHero: HeroController | null = null;
    for (const fh of this.foeHeroes) {
      if (!fh.alive || fh.daisHoldY !== null) continue;
      const dist = fh.pos.distanceTo(this.playerPos);
      if (dist <= 5.2 && (fh.state === 'strike' || (fh.state === 'windup' && fh.stateTimer <= 0.34) || fh.state === 'skill_active')) {
        evadedHero = fh;
        break;
      }
    }
    if (evadedHero) {
      this.evadePunishTimer = 1.20;
      this.stamina = Math.min(100, this.stamina + 20);
      this.bravery = Math.min(100, this.bravery + 14);
      this.exhaustTimer = 0;
      this.duelTechStats.evades++;
      const heroArts = getHeroGestureArts(this.avatarHeroId);
      const ghostHex = heroArts ? heroArts[0].colorHex : 0x70dcff;
      this.siegeFx?.inkFx.spawnAfterimageGhost(this.playerPos, this.playerYaw, ghostHex, 0.36, 1.0);
      this.triggerImpactSlowMo(0.11, 0.42, 0.015);
      this.fovPunch = Math.max(this.fovPunch, 3.2);
      this.hud.pushCallout(
        isOrbitalStep ? '【绕步险避 · 露门！】+20体力 · 破守反斩(×1.36)！' : '【身法闪避 · 诱空！】+20体力 · 破守反斩(×1.36)！',
        '#7ef0ff',
        1.1
      );
    } else if (isOrbitalStep) {
      const heroArts = getHeroGestureArts(this.avatarHeroId);
      this.siegeFx?.inkFx.spawnAfterimageGhost(this.playerPos, this.playerYaw, heroArts ? heroArts[0].colorHex : 0xd0e4ff, 0.22, 0.96);
    }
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

  /** Live world-space lock-on anchor read directly from the enemy officer's animated `headPivot` bone,
   *  shifted 0.40 m downward (upper chest/sternum) so the camera frames head + torso + weapon cleanly
   *  instead of staring high into the sky, while following every crouch (`kneeBend`), broken kneel,
   *  forward lean, hit recoil/shudder, leap (`jumpY`), horse rear & gallop heave in real time. */
  private getHeroLockWorldPos(target: HeroController, out: THREE.Vector3): THREE.Vector3 {
    target.rig.root.updateMatrixWorld(true);
    target.rig.headPivot.getWorldPosition(out);
    out.y -= 0.40;
    return out;
  }

  /** Steer `playerYaw` & `playerPitch` onto the live `lockWorld` bone point: smooth rapid acquisition
   *  when first locking or cycling targets, then direct 1:1 frame-exact tracking (damped only in `comfortMode`)
   *  so every crouch, kneel, hit recoil/shake, leap & horse heave is followed with zero lag. */
  /**
   * 连段 (hit chain): one landing blow inside the window extends the chain, so a flowing
   * 2–3 swing sequence visibly pays off in both damage and feedback. Independent of kill streaks.
   */
  private registerHitChain(landed: number): void {
    // 连招计数 → 绝学充能 (see comboHitCount doc above)
    if (landed > 0) {
      this.comboHitCount += landed;
      this.comboHitTimer = ThreeKingdomsGame.GESTURE_COMBO_WINDOW;
      this.tryAutoCastComboArt();
    }
    if (landed <= 0) return;
    this.hitChain = this.hitChainTimer > 0 ? this.hitChain + landed : landed;
    this.hitChainTimer = ThreeKingdomsGame.HIT_CHAIN_WINDOW;
    if (this.hitChain > this.hitChainBest) this.hitChainBest = this.hitChain;
  }

  /** Damage multiplier earned by the live hit chain (caps at ×1.60). */
  private hitChainDamageMult(): number {
    if (this.hitChain < 2) return 1.0;
    return 1 + Math.min(0.6, (this.hitChain - 1) * 0.06);
  }
  /**
   * 连招出绝学: fires the hero's signature art the instant the combo meter fills, without any glyph drawing.
   * The glyph (`[I]` codex) stays available as an optional manual route, but combat no longer depends on it.
   */
  private tryAutoCastComboArt(): void {
    if (this.mode !== 'playing' || this.activeGesture) return;
    if (this.comboHitCount < ThreeKingdomsGame.GESTURE_COMBO_REQUIRED) return;
    const arts = getHeroGestureArts(this.avatarHeroId);
    if (!arts) return;
    for (const art of arts) {
      if (this.gestureCooldowns[art.slot] > 0) continue;
      if (this.bravery < art.braveryCost) continue;
      this.comboHitCount = 0;
      this.comboHitTimer = 0;
      this.hud.pushCallout(`【连招 ${ThreeKingdomsGame.GESTURE_COMBO_REQUIRED} 段】${art.nameZh} · 成招！`, '#ffd88a', 1.5);
      this.audio.playGestureReady(art.slot);
      this.beginGestureArt(art);
      return;
    }
  }


  /**
   * V10.4 「连段要有动作和幅度」: the auto-thrust art used to be pure forward motion plus a lance VFX.
   * Every beat now drives a real 3-stroke thrust cycle through the player's own 3D hero rig
   * (wind → pierce → withdraw) with a full-body lunge and a visible weapon shake, and the body corkscrews
   * 180° between beats so the sequence reads as an actual multi-angle thrust combo instead of a slide.
   */
  private animateGestureAvatar(g: NonNullable<ThreeKingdomsGame['activeGesture']>, beatIdx: number, frac: number): void {
    const rig = this.playerAvatarRig;
    if (!rig) return;
    const art = g.art;
    const beatFrac = (frac * art.beatCount) % 1;
    // wind (0–0.32) → pierce (0.32–0.62) → withdraw (0.62–1)
    const pierce = beatFrac < 0.32 ? beatFrac / 0.32 * 0.55 : beatFrac < 0.62 ? 1.0 : Math.max(0, 1 - (beatFrac - 0.62) / 0.38);
    const wind = beatFrac < 0.32 ? 1 - pierce / 0.55 : 0;
    const yawTwist = Math.sin(beatIdx * 1.9 + frac * 6.0) * 0.55;
    // V10.6 「连段中兵器也要能自己动、能瞄准」: the choreography is now a *layer* on top of the player's own
    // aim instead of replacing it. Body yaw follows the mouse every frame, the whole torso leans into the
    // player's pitch, and the thrusting arm keeps pointing where the reticle points.
    const aimX = g.aimSteerX;
    const aimY = g.aimSteerY;
    rig.root.rotation.y = this.playerYaw + Math.PI + yawTwist * 0.28 + aimX * 0.42;
    rig.torsoPivot.rotation.set(
      0.10 + pierce * 0.16 + this.playerPitch * 0.42,
      -yawTwist * 0.7 + aimX * 0.5,
      -wind * 0.18 - aimX * 0.12
    );
    // right arm: pull back on wind, drive fully forward on pierce
    rig.rShoulder.rotation.set(
      -0.72 - pierce * 1.22 + wind * 0.30 + aimY * 0.55,
      -0.62 + twistSign(yawTwist) * 0.16 + aimX * 0.38,
      -0.20 + pierce * 0.22 + aimX * 0.16
    );
    rig.rElbow.rotation.set(-1.10 + pierce * 1.05, 0, 0);
    rig.lShoulder.rotation.set(-0.55 - wind * 0.35, 0.42, 0.30);
    rig.lElbow.rotation.set(-0.85, 0, 0);
    rig.rHip.rotation.x = pierce * 0.34;
    rig.lHip.rotation.x = -pierce * 0.22;
    rig.rKnee.rotation.x = pierce * 0.28;
    rig.lKnee.rotation.x = pierce * 0.34;
    rig.weapon.update(this.simTime, 0.016, 12 + pierce * 16);
    rig.animateSecondary(this.simTime, 1.4, pierce * 9);
    function twistSign(v: number): number { return v >= 0 ? 1 : -1; }
  }

  private applyLiveTargetLock(
    target: HeroController,
    lockWorld: THREE.Vector3,
    eyeY: number,
    dollyOffset: number,
    rawDt: number
  ): void {
    if (target !== this.lockTrackHero) {
      this.lockTrackHero = target;
      this.lockTrackLockedIn = false;
    }
    const dxL = lockWorld.x - this.playerPos.x;
    const dzL = lockWorld.z - this.playerPos.z;
    const rawHorizDist = Math.hypot(dxL, dzL);
    const safeDist = Math.max(0.75, rawHorizDist - dollyOffset);
    const canSteerYaw = rawHorizDist > 0.25;
    const wantYaw = canSteerYaw ? Math.atan2(-dxL, -dzL) : this.playerYaw;
    // V10.1 `视角别再顶上天空`: keep a gentle downward bias on the fixated pitch and tighten the band, so an
    // officer who rears back, crouches or is hit no longer flings the camera up past their head into the sky.
    const rawWantPitch = Math.atan2(lockWorld.y - eyeY, safeDist);
    const wantPitch = THREE.MathUtils.clamp(rawWantPitch - 0.045, -0.96, 0.60);

    let yawDiff = wantYaw - this.playerYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const pitchDiff = wantPitch - this.playerPitch;

    if (!this.lockTrackLockedIn) {
      const acquireRate = this.comfortMode ? 14.0 : 24.0;
      const a = 1 - Math.exp(-acquireRate * rawDt);
      if (canSteerYaw) this.playerYaw += yawDiff * a;
      this.playerPitch += pitchDiff * a;
      if ((!canSteerYaw || Math.abs(yawDiff) * (1 - a) < 0.03) && Math.abs(pitchDiff) * (1 - a) < 0.03) {
        this.lockTrackLockedIn = true;
      }
      return;
    }

    // V10.6 「不然我怎么瞄准呢」: while a gesture art is playing and the player is actively steering,
    // the lock degrades to a gentle assist instead of snapping yaw/pitch back to the officer every frame.
    const playerAimingInArt = Boolean(this.activeGesture) && this.playerAimHoldTimer > 0;
    if (this.comfortMode || playerAimingInArt) {
      const rate = playerAimingInArt ? 2.2 : 18.0;
      const a = 1 - Math.exp(-rate * rawDt);
      if (canSteerYaw) this.playerYaw += yawDiff * a;
      this.playerPitch += pitchDiff * a;
    } else {
      if (canSteerYaw) this.playerYaw = wantYaw;
      this.playerPitch = wantPitch;
    }
  }

  private updateDuelTelegraphAndLock(rawDt: number, activeBoss: HeroController | null): void {
    const cue = document.getElementById('hud-parry-cue');
    const cueText = document.getElementById('hud-parry-cue-text');
    if (!this.lockHudDomReady) {
      this.lockHudDomReady = true;
      this.elLockDiamond = document.getElementById('hud-lock-diamond');
      this.elStratFBtn = document.getElementById('strat-f-btn');
      this.elStratFName = document.getElementById('strat-f-name');
      this.elLdName = document.getElementById('ld-name');
      this.elLdDist = document.getElementById('ld-dist');
      this.elLdHpFill = document.getElementById('ld-hp-fill');
      this.elLdPosFill = document.getElementById('ld-pos-fill');
      this.elLdSwitch = document.getElementById('ld-switch');
      this.elLdGdHigh = document.getElementById('ld-gd-high');
      this.elLdGdLow = document.getElementById('ld-gd-low');
      this.elLdGdLeft = document.getElementById('ld-gd-left');
      this.elLdGdRight = document.getElementById('ld-gd-right');
    }
    const lockEl = this.elLockDiamond;
    const lockTarget = this.getActiveLockTarget();

    // 1. Named-Officer Target-Lock Reticle + Mini Vitals + Multi-Officer Cycle Counter + HUD Slot Button
    const lockableList = this.getLockableEnemyHeroes(75);
    const lockBtn = this.elStratFBtn;
    const lockBtnName = this.elStratFName;
    if (lockBtn && lockBtnName) {
      const isLocked = Boolean(lockTarget && lockTarget.alive);
      lockBtn.classList.toggle('locked-active', isLocked);
      lockBtn.classList.toggle('has-targets', lockableList.length > 0);
      const nextFText = isLocked
        ? `${lockTarget!.profile.nameZh}`
        : lockableList.length > 0
          ? `锁定 (${lockableList.length}将)`
          : '无敌将';
      if (nextFText !== this.prevStratFText) {
        this.prevStratFText = nextFText;
        lockBtnName.textContent = nextFText;
      }
    }
    if (lockEl) {
      if (lockTarget && lockTarget.alive) {
        // Reuse exact live bone lock point (`head - 0.40 m`) computed right after `h.update()` this frame
        // so we skip a redundant 60-bone `updateMatrixWorld(true)` traversal every single frame!
        if (this.lockWorldValidThisFrame && this.lockTrackHero === lockTarget) {
          this.tmpLockProj.copy(this.tmpLockWorld).project(this.camera);
        } else {
          this.getHeroLockWorldPos(lockTarget, this.tmpLockProj).project(this.camera);
        }
        if (this.tmpLockProj.z <= 1) {
          const sx = THREE.MathUtils.clamp((this.tmpLockProj.x * 0.5 + 0.5) * window.innerWidth, 48, window.innerWidth - 48);
          const sy = THREE.MathUtils.clamp((-this.tmpLockProj.y * 0.5 + 0.5) * window.innerHeight, 68, window.innerHeight - 68);
          lockEl.style.left = `${sx.toFixed(1)}px`;
          lockEl.style.top = `${sy.toFixed(1)}px`;
          lockEl.classList.remove('hidden');
          const riposte = this.riposteBonusTimer > 0 || lockTarget.state === 'broken' || lockTarget.state === 'staggered';
          lockEl.classList.toggle('riposte-ready', riposte);
          lockEl.classList.toggle('attacking', lockTarget.state === 'strike' || lockTarget.state === 'windup');
          // V10.0 Visible hairline 4-direction guard pip (shows which side the officer is guarding -> attack the other 3!)
          const showGuard = lockTarget.state === 'guard_probe' || lockTarget.state === 'recover';
          const gKey = showGuard ? lockTarget.guardDir : 'none';
          if (gKey !== this.prevGuardDirKey) {
            this.prevGuardDirKey = gKey;
            this.elLdGdHigh?.classList.toggle('active', gKey === 'high');
            this.elLdGdLow?.classList.toggle('active', gKey === 'low');
            this.elLdGdLeft?.classList.toggle('active', gKey === 'left');
            this.elLdGdRight?.classList.toggle('active', gKey === 'right');
          }
          const distM = Math.round(lockTarget.pos.distanceTo(this.playerPos));
          if (this.elLdName && lockTarget.profile.nameZh !== this.prevLdName) {
            this.prevLdName = lockTarget.profile.nameZh;
            this.elLdName.textContent = this.prevLdName;
          }
          const distStr = `${distM}m`;
          if (this.elLdDist && distStr !== this.prevLdDist) {
            this.prevLdDist = distStr;
            this.elLdDist.textContent = distStr;
          }
          const hpW = `${Math.max(0, Math.min(100, (lockTarget.hp / Math.max(1, lockTarget.maxHp)) * 100)).toFixed(1)}%`;
          if (this.elLdHpFill && hpW !== this.prevLdHpW) {
            this.prevLdHpW = hpW;
            this.elLdHpFill.style.width = hpW;
          }
          const poW = `${Math.max(0, Math.min(100, (lockTarget.fortitude / Math.max(1, lockTarget.maxFortitude)) * 100)).toFixed(1)}%`;
          if (this.elLdPosFill && poW !== this.prevLdPosW) {
            this.prevLdPosW = poW;
            this.elLdPosFill.style.width = poW;
          }
          if (this.elLdSwitch) {
            if (lockableList.length > 1) {
              const sorted = [...lockableList].sort((a, b) =>
                Math.atan2(a.pos.x - this.playerPos.x, a.pos.z - this.playerPos.z) -
                Math.atan2(b.pos.x - this.playerPos.x, b.pos.z - this.playerPos.z)
              );
              const idx = Math.max(0, sorted.indexOf(lockTarget)) + 1;
              const swText =
                this.controlMode === 'mobile'
                  ? `点「切」 ${idx}/${sorted.length}`
                  : `滚轮/[N] ${idx}/${sorted.length}`;
              if (swText !== this.prevLdSwitch) {
                this.prevLdSwitch = swText;
                this.elLdSwitch.textContent = swText;
              }
              this.elLdSwitch.classList.remove('hidden');
            } else {
              this.elLdSwitch.classList.add('hidden');
            }
          }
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
    const activeBoss = this.duelTarget?.alive
      ? this.duelTarget
      : (this.duelLockEnabled && this.lockedHero?.alive && !this.lockedHero.corpseCleared
          ? this.lockedHero
          : this.getNearestEnemyHero());
    const inHeroDuelRange = Boolean(
      activeBoss && activeBoss.alive && (this.isDueling || activeBoss.pos.distanceTo(this.playerPos) < 6.8)
    );
    const mobMag = this.mobileControls?.isEnabled()
      ? Math.min(1, Math.hypot(this.mobileControls.moveX, this.mobileControls.moveY))
      : 0;
    const moveIntent =
      (this.keys.has('KeyW') ? 1 : 0) +
      (this.keys.has('KeyS') ? 1 : 0) +
      (this.keys.has('KeyA') ? 1 : 0) +
      (this.keys.has('KeyD') ? 1 : 0) +
      mobMag +
      (this.isCrouched ? 0.55 : 0) +
      (this.bucklerParryWindow > 0 ? 0.85 : 0);
    this.mouseActivityAccum = Math.max(0, this.mouseActivityAccum - rawDt * 3.4);

    let desiredScale = 1.0;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      // v8.6 TRUE INSTANT FRAME-1 CONTACT HITSTOP (ZERO sluggish lerp mush!)
      // Gives 青龙偃月刀 / 方天画戟 / 大斧 unmistakable Monster Hunter / God of War solid steel freeze!
      this.currentTimeScale = 0.012;
      this.wasInHitstop = true;
    } else {
      if (this.slowMoTimer > 0) {
        this.slowMoTimer -= rawDt;
        desiredScale = this.slowMoTargetScale;
      } else if (this.chronosEnabled && inHeroDuelRange && !this.isHoldingCrossbow()) {
        const actionDrive = Math.min(
          1,
          this.mouseActivityAccum * 0.92 + moveIntent * 0.85 + (this.isLmbDown || this.isRmbDown ? 0.72 : 0)
        );
        desiredScale = THREE.MathUtils.lerp(this.feel.chronosMinScale, 1.0, actionDrive);
      }
      if (this.wasInHitstop) {
        // Snap cleanly out of contact freeze right back into explosive follow-through momentum!
        this.currentTimeScale = desiredScale;
        this.wasInHitstop = false;
      } else {
        this.currentTimeScale = THREE.MathUtils.lerp(this.currentTimeScale, desiredScale, Math.min(1, rawDt * 18));
      }
    }

    const dt = Math.min(0.05, rawDt * this.currentTimeScale);
    this.battleElapsed += dt;
    this.bravery = Math.min(100, this.bravery + dt * 1.8);
    // V10.0 划锋搓招 runtime (gesture priming, cooldowns, corner pad, elemental aura, art execution)
    this.updateGestureRuntime(rawDt, dt);
    if (this.activeGesture && this.thirdPerson) {
      const gNow = this.activeGesture;
      const fracNow = THREE.MathUtils.clamp(
        gNow.elapsed / Math.max(0.3, gNow.art.archetype === 'dimensional_rift'
          ? gNow.art.durationSec - gNow.art.detonateDelaySec
          : gNow.art.durationSec),
        0,
        1
      );
      this.animateGestureAvatar(gNow, gNow.beatsFired, fracNow);
    }
    if (this.wiggleHintCd > 0) this.wiggleHintCd = Math.max(0, this.wiggleHintCd - rawDt);
    if (this.playerAimHoldTimer > 0) this.playerAimHoldTimer = Math.max(0, this.playerAimHoldTimer - rawDt);
    this.stratCds[0] = Math.max(0, this.stratCds[0] - dt);
    this.stratCds[1] = Math.max(0, this.stratCds[1] - dt);

    if (this.isLmbDown && this.isHoldingCrossbow()) {
      this.tryFireCrossbow();
    }

    // (Target-lock camera tracking runs RIGHT AFTER movement, hero collision separation & terrain height smoothing
    //  so it tracks the final resolved frame position with zero heave↔pitch feedback oscillation!)
    const lockTarget = this.getActiveLockTarget();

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
    const fwd = this.tmpFwd.set(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    const right = this.tmpRight.set(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));
    const move = this.tmpMove.set(0, 0, 0);
    let isMovingFootwork = false;
    if (this.dodgeTimer > 0) this.dodgeTimer -= rawDt;

    let mountSteer = 0;
    let mountCharging = false;
    let mountSpeedRatio = 0;

    if (this.isMounted) {
      // ═══ 100% DECOUPLED HORSE MOVEMENT (`horseYaw` independent of `playerYaw` & `[F]` target-lock!) ═══
      // Target-lock / mouse only turns your head & blade; WASD independently steers & rides Red Hare!
      const hSpec = WARHORSE_SPECS[this.horseId];
      const mobOn = this.mobileControls?.isEnabled();
      const mobX = mobOn ? this.mobileControls.moveX : 0;
      const mobY = mobOn ? this.mobileControls.moveY : 0;
      const charging =
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        (mobOn && this.mobileControls.sprinting && mobY > 0.55);
      mountCharging = charging;
      // KeyA / left-stick LEFT (-mobX > 0) turns horseYaw counter-clockwise (LEFT);
      // KeyD / left-stick RIGHT (-mobX < 0) turns horseYaw clockwise (RIGHT) — non-inverted!
      const steer = THREE.MathUtils.clamp(
        (this.keys.has('KeyA') ? 1 : 0) - (this.keys.has('KeyD') ? 1 : 0) - mobX,
        -1,
        1
      );
      mountSteer = steer;
      if (Math.abs(steer) > 0.04) {
        this.horseYaw += steer * hSpec.turnRate * (charging ? 0.78 : 1.05) * dt;
        while (this.horseYaw > Math.PI) this.horseYaw -= Math.PI * 2;
        while (this.horseYaw < -Math.PI) this.horseYaw += Math.PI * 2;
      }
      const horseFwd = this.tmpHorseFwd.set(-Math.sin(this.horseYaw), 0, -Math.cos(this.horseYaw));
      // Avoid auto-trotting straight into an enemy general we are already pressing against
      let blockedAheadByHero = false;
      for (const fh of this.foeHeroes) {
        if (!fh.alive) continue;
        const bx = fh.pos.x - this.playerPos.x;
        const bz = fh.pos.z - this.playerPos.z;
        const bd = Math.hypot(bx, bz);
        const touchD = fh.isMounted ? 2.75 : 2.38;
        if (bd < touchD && bd > 1e-4 && (bx * horseFwd.x + bz * horseFwd.z) / bd > 0.45) {
          blockedAheadByHero = true;
          break;
        }
      }
      const keyThrottle = this.keys.has('KeyW') ? 1 : this.keys.has('KeyS') ? -1 : 0;
      const throttle = Math.abs(keyThrottle) > 0 ? keyThrottle : mobY;
      const wantSpd =
        throttle > 0.08
          ? (charging ? hSpec.chargeSpeed : hSpec.maxSpeed * Math.max(0.45, throttle)) *
            (this.army.speedBuffTimer > 0 ? 1.18 : 1.0)
          : throttle < -0.15
            ? -3.8 * Math.min(1, Math.abs(throttle))
            : Math.abs(steer) > 0.12 && Math.abs(this.horseSpeed) < 3.6 && !blockedAheadByHero
              ? 3.2 // smooth gentle turning trot when steering from standstill (never rams straight into boss!)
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
          this.fpWeapon?.registerBloodHit(Math.min(0.88, 0.28 + swept * 0.18), { hitFrac: 0.86, isThrust: true, isKill: true });
          this.playerAvatarRig?.weapon.registerBloodHit(Math.min(0.88, 0.28 + swept * 0.18), { hitFrac: 0.86, isThrust: true, isKill: true });
          if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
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
              this.fpWeapon?.registerBloodHit(0.76, { hitFrac: 0.88, isThrust: true, isKill: res.killed });
              this.playerAvatarRig?.weapon.registerBloodHit(0.76, { hitFrac: 0.88, isThrust: true, isKill: res.killed });
              if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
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
      // V9.0 Phase-integrated gallop heave (NEVER `sin(simTime * variableFreq)` — that caused violent vertical
      // shudder on any speed change late in battle!). Smooth amplitude damper keeps trotting/galloping natural.
      mountSpeedRatio = Math.min(1, Math.abs(this.horseSpeed) / hSpec.chargeSpeed);
      const gaitFreq = Math.abs(this.horseSpeed) > 0.5 ? 4.8 + mountSpeedRatio * 7.0 : 1.7;
      this.horseGaitPhase = (this.horseGaitPhase + dt * gaitFreq) % (Math.PI * 200);
      const targetHeaveAmp = (this.comfortMode ? 0.35 : 1.0) * (Math.abs(this.horseSpeed) > 0.5 ? 0.012 + mountSpeedRatio * 0.048 : 0.0045);
      this.horseHeaveAmp = THREE.MathUtils.lerp(this.horseHeaveAmp, targetHeaveAmp, 1 - Math.exp(-8.5 * rawDt));
      this.horseHeaveOffset = Math.sin(this.horseGaitPhase) * this.horseHeaveAmp;
    } else {
      this.horseSpeed = 0;
      this.horseHeaveOffset = 0;
      this.horseHeaveAmp = 0;
      if (this.horseRig) this.horseRig.root.visible = false;
      if (this.keys.has('KeyW')) move.add(fwd);
      if (this.keys.has('KeyS')) move.sub(fwd);
      if (this.keys.has('KeyD')) move.add(right);
      if (this.keys.has('KeyA')) move.sub(right);
      let analogScale = 1.0;
      if (this.mobileControls?.isEnabled()) {
        const mx = this.mobileControls.moveX;
        const my = this.mobileControls.moveY;
        const mag = Math.hypot(mx, my);
        if (mag > 0.02 && move.lengthSq() < 0.001) {
          // +my = UP/FORWARD along `fwd`; +mx = RIGHT along `right` (verified non-inverted!)
          move.addScaledVector(fwd, my);
          move.addScaledVector(right, mx);
          analogScale = Math.min(1.0, mag);
          if (this.onboardPillTimer > 0 && mag > 0.35) this.dismissOnboardPill();
        }
      }
      isMovingFootwork = move.lengthSq() > 0.001;
      if (isMovingFootwork) {
        move.normalize();
        const mobSprintBoost =
          this.mobileControls?.isEnabled() && this.mobileControls.sprinting && !this.isCrouched ? 1.08 : 1.0;
        const spd =
          role.moveSpeed *
          analogScale *
          mobSprintBoost *
          (this.isCrouched ? 0.76 : 1.0) *
          (this.army.speedBuffTimer > 0 ? 1.28 : 1.0);
        this.playerPos.addScaledVector(move, spd * dt);
      }
    }
    this.playerPos.addScaledVector(this.playerVel, dt);
    this.playerVel.multiplyScalar(Math.exp(-8.8 * dt));

    // Keep clean fencing / cavalry personal space with living heroes — deflect inward velocity tangentially
    // so riding hard alongside or against Xu Chu glides smoothly instead of 60Hz collision ping-pong!
    for (const h of this.foeHeroes) {
      if (!h.alive || h.daisHoldY !== null) continue;
      const dx = this.playerPos.x - h.pos.x;
      const dz = this.playerPos.z - h.pos.z;
      const d = Math.hypot(dx, dz);
      const minD = this.isMounted
        ? (h.isMounted ? 2.48 : 2.12)
        : (h.isMounted ? 1.78 : 1.36);
      if (d < minD && d > 1e-4) {
        const nx = dx / d;
        const nz = dz / d;
        const overlap = minD - d;
        this.playerPos.x += nx * overlap;
        this.playerPos.z += nz * overlap;
        // Remove inward knockback velocity component along contact normal
        const vIn = this.playerVel.x * nx + this.playerVel.z * nz;
        if (vIn < 0) {
          this.playerVel.x -= nx * vIn;
          this.playerVel.z -= nz * vIn;
        }
        // When mounted and driving inward against a general, dampen/slide inward horseSpeed smoothly
        if (this.isMounted && Math.abs(this.horseSpeed) > 0.05) {
          const hfx = -Math.sin(this.horseYaw);
          const hfz = -Math.cos(this.horseYaw);
          const moveDirDotOut = (hfx * nx + hfz * nz) * Math.sign(this.horseSpeed);
          if (moveDirDotOut < -0.05) {
            const headOn = Math.min(1, -moveDirDotOut);
            // Glancing contact glides around the boss gently; direct head-on dampens inward speed cleanly
            const tangX = -nz;
            const tangZ = nx;
            const tangSign = hfx * tangX + hfz * tangZ >= 0 ? 1 : -1;
            const slideScale = (1 - headOn * 0.85) * 0.45;
            this.playerPos.x += tangX * tangSign * Math.abs(this.horseSpeed) * slideScale * dt;
            this.playerPos.z += tangZ * tangSign * Math.abs(this.horseSpeed) * slideScale * dt;
            this.horseSpeed *= Math.max(0, 1 - headOn * Math.min(0.88, dt * 18));
            if (headOn > 0.65 && Math.abs(this.horseSpeed) < 0.85) this.horseSpeed = 0;
          }
        }
      }
    }

    // Clamp player smoothly against fortress walls, closed gate doors, solid dais & 3 stone steps!
    this.battlefield.clampEntityPos(this.playerPos, this.isMounted ? 0.92 : 0.72);
    const groundTargetY = this.battlefield.heightAt(this.playerPos.x, this.playerPos.z);
    if (Math.abs(groundTargetY - this.playerPos.y) > 2.4) {
      this.playerPos.y = groundTargetY;
    } else {
      const yAlpha = 1 - Math.exp(-(this.isMounted ? 9.5 : 18.0) * rawDt);
      const rawStep = (groundTargetY - this.playerPos.y) * yAlpha;
      const maxYStep = (this.isMounted ? 2.2 : 4.8) * rawDt;
      this.playerPos.y += THREE.MathUtils.clamp(rawStep, -maxYStep, maxYStep);
    }

    // Sync 1st-person warhorse cockpit AFTER collision separation & terrain height smoothing (0-frame lag vs camera!)
    if (this.isMounted && this.horseRig) {
      this.horseRig.root.visible = !this.thirdPerson;
      this.horseRig.root.position.set(
        this.playerPos.x,
        this.playerPos.y + this.playerEyeHeight + 0.72 + this.horseHeaveOffset * 0.45,
        this.playerPos.z
      );
      this.horseRig.root.rotation.set(0, this.horseYaw, 0);
      const hRes = this.horseRig.update(this.simTime, dt, Math.abs(this.horseSpeed), mountSteer, mountCharging);
      if (hRes.hoofBeat && Math.abs(this.horseSpeed) > 1.8) {
        this.audio.playHoofBeat(mountSpeedRatio);
      }
    }

    // Target-lock camera angles are resolved right after hero animation `h.update()` below
    // so the view tracks the enemy's live `headPivot - 0.40 m` bone pose with zero 1-frame lag!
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
    // V10.4 spend any banked mouse flick inside this tick (see gestureRec.bankSwing at mousemove)
    {
      const banked = this.gestureRec.consumeBankedSwing();
      if (banked && !this.isHoldingCrossbow()) {
        feedMouseSwingInput(this.blade, banked.dx, banked.dy, this.feel, rawDt, spec.massKg);
        this.mouseActivityAccum = Math.min(1.5, this.mouseActivityAccum + Math.hypot(banked.dx, banked.dy) / 28);
      }
      this.gestureRec.tickBank(rawDt);
    }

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

    // 6. v8.6 Grounded rock-steady camera (eliminates dizzying heavy-weapon wobble on idle/small mouse sweeps!)
    const b = this.blade;
    this.haftThudCd = Math.max(0, this.haftThudCd - rawDt);
    // Audible wooden-haft & steel catch thud when a heavy swing firmly brakes to a halt in both hands!
    if (
      spec.massKg >= 2.2 &&
      b.stopCatchY < -0.012 &&
      this.prevStopCatchY >= -0.012 &&
      this.haftThudCd <= 0
    ) {
      const catchInt = THREE.MathUtils.clamp(Math.abs(b.stopCatchY) / 0.042, 0.25, 1.0);
      this.audio.playHaftStopThud(spec.massKg, catchInt);
      this.haftThudCd = 0.26;
    }
    this.prevStopCatchY = b.stopCatchY;

    const isHeavySteadied = spec.massKg >= 2.2 || spec.category === 'polearm';
    // Only apply subtle committed camera roll during true explosive swingSurge (>0.32), NEVER idle mouse tremor!
    const surgeGate = b.swingSurge > 0.32 ? (b.swingSurge - 0.32) / 0.68 : 0;
    const swingRollTarget = THREE.MathUtils.clamp(
      -b.vel.x * 0.0042 * surgeGate,
      -0.015,
      0.015
    );
    this.swingCamRoll = THREE.MathUtils.lerp(this.swingCamRoll, swingRollTarget, Math.min(1, rawDt * 12));
    // Subtle dynamic FOV surge during explosive heavy cleave whips (never fights negative impact FOV punch!)
    if (b.swingSurge > 0.52 && spec.massKg >= 2.0 && this.fovPunch >= -0.2) {
      this.fovPunch = THREE.MathUtils.lerp(this.fovPunch, b.swingSurge * Math.min(1.9, spec.massKg * 0.36), Math.min(1, rawDt * 9));
    }
    this.cameraRoll = THREE.MathUtils.lerp(this.cameraRoll, 0, Math.min(1, rawDt * 13));
    this.fovPunch =
      this.fovPunch > 0
        ? Math.max(0, this.fovPunch - rawDt * 28)
        : Math.min(0, this.fovPunch + rawDt * 16);
    this.cineDolly = Math.max(0, this.cineDolly - rawDt * 1.45);
    this.shakeAmp = Math.max(0, this.shakeAmp - rawDt * 3.1);
    if (this.clashFlashLight.intensity > 0.02) {
      this.clashFlashLight.intensity = Math.max(0, this.clashFlashLight.intensity - rawDt * 36);
    }

      // Keep tight forward-biased texel-snapped directional shadow frustum following the player & view!
      this.battlefield.updateSunTarget(
        this.playerPos.x,
        this.playerPos.z,
        -Math.sin(this.playerYaw),
        -Math.cos(this.playerYaw)
      );

      const comfort = this.comfortMode;
      const baseFov = this.camera.aspect < 0.85 ? 72 : 64;
      const wantHorseFov = this.isMounted
        ? Math.min(11.5, Math.max(0, this.horseSpeed) * 0.68) * (comfort ? 0.45 : 1.0)
        : 0;
      this.horseFovSmoothed = THREE.MathUtils.lerp(
        this.horseFovSmoothed,
        wantHorseFov,
        1 - Math.exp(-5.2 * rawDt)
      );
      const targetFov = baseFov + this.fovPunch * (comfort ? 0.25 : 1.0) + this.horseFovSmoothed;
    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      // Frame-rate independent FOV response: crisp zoom-in on real hits, smooth glide back out!
      const fovRate = this.fovPunch < -0.5 ? 26.0 : 9.5;
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-fovRate * rawDt));
      this.camera.updateProjectionMatrix();
    }

    const bob = comfort
      ? 0
      : isMovingFootwork
        ? Math.sin(this.simTime * 9.5) * (isHeavySteadied ? 0.015 : 0.024)
        : Math.sin(this.simTime * 1.8) * (isHeavySteadied ? 0.0025 : 0.005);
    const shakeGain = comfort ? 0.011 : 0.038;
    // Organic damped multi-frequency trauma shake (retains punchy short impacts without harsh white-noise jitter!)
    let sx = 0;
    let sy = 0;
    if (this.shakeAmp > 0.004) {
      this.shakePhase = (this.shakePhase + rawDt * 44.0) % (Math.PI * 200);
      const trauma = Math.pow(this.shakeAmp, 1.28) * shakeGain;
      sx = (Math.sin(this.shakePhase * 1.0) * 0.64 + Math.sin(this.shakePhase * 1.73 + 1.1) * 0.36) * trauma;
      sy = (Math.cos(this.shakePhase * 1.29 + 0.4) * 0.62 + Math.sin(this.shakePhase * 2.11 + 2.3) * 0.38) * trauma;
    }
    const horseEyeBonus = this.isMounted ? 0.88 + this.horseHeaveOffset : 0;
    const rollScale = comfort ? 0.22 : 1.0;
    const fpRoll = (this.cameraRoll + this.swingCamRoll) * rollScale;
    const fpCamY =
      this.playerPos.y + this.playerEyeHeight + horseEyeBonus + (this.isMounted ? 0 : bob) + this.cineDolly * 0.05;
    if (!this.qaCamOverride) {
      this.camera.position.set(
        this.playerPos.x - Math.sin(this.playerYaw) * this.cineDolly,
        fpCamY,
        this.playerPos.z - Math.cos(this.playerYaw) * this.cineDolly
      );
      const pitchFollowGain = isHeavySteadied ? 0.042 : 0.064;
      const isLockedNow = Boolean(lockTarget && lockTarget.alive);
      // Include `this.playerPitch` in melee mode so BOTH locked-on vertical boss tracking AND
      // mobile touch vertical look pitch the camera; gently recenter on desktop only when unlocked.
      if (this.controlMode === 'desktop' && !this.isHoldingCrossbow() && !isLockedNow) {
        this.playerPitch += (-0.02 - this.playerPitch) * Math.min(1, rawDt * 2.4);
      }
      const pitchAuto = this.isHoldingCrossbow()
        ? this.playerPitch
        : isLockedNow
          ? THREE.MathUtils.clamp(this.playerPitch + sy, -1.06, 1.06)
          : THREE.MathUtils.clamp(
              this.playerPitch + b.pos.y * pitchFollowGain - (1.66 - this.playerEyeHeight) * 0.06 + sy,
              -0.54,
              0.66
            );
      this.camera.rotation.set(pitchAuto, this.playerYaw + sx, fpRoll, 'YXZ');
    }

    // 7. v8.6 TRUE RAZOR-EDGE-FIRST GROUNDED ORTHONORMAL BLADE TRANSFORM (`local +Z = cutting edge`!)
    // Matches ALL 53 swordsmith weapons + 方天画戟 + 丈八蛇矛 + buildFirstPersonArmRig knuckles!
    if (this.isHoldingCrossbow()) {
      this.fpPivot.position.set(0.22, -0.22, -0.46 + (this.crossbowCd > 0.24 ? 0.05 : 0));
      this.fpPivot.rotation.set(-Math.PI * 0.46, 0.04, 0);
    } else {
      const half = b.halfSwording;
      const thrustReach = half ? 0.64 : 0.56;
      const isFangtian = spec.id === 'fangtian';
      const isHeavyPole = spec.category === 'polearm' || spec.massKg >= 2.6;
      const baseZ = isFangtian ? -0.44 : isHeavyPole ? -0.48 : -0.52;
      const lungeZ = b.swingSurge * (isHeavyPole ? 0.11 : 0.048);
      const thrustZ = baseZ - b.thrustPos * thrustReach - lungeZ;
      // High-frequency wrist/steel shock shudder strongest during instant Frame-1 hitstop freeze!
      const vib = b.handVibAmp * (this.hitstopTimer > 0 ? 0.032 : 0.013);
      const vibT = performance.now() * 0.001;
      const vibX = vib > 0.0005 ? Math.sin(vibT * 126) * vib : 0;
      const vibY = vib > 0.0005 ? Math.cos(vibT * 151) * vib * 0.85 : 0;
      const vibZ = vib > 0.0005 ? Math.sin(vibT * 103) * vib * 0.6 : 0;
      const handX = (half ? 0.08 : isFangtian ? 0.13 : 0.16) + b.pos.x * 0.30 + vibX;
      // Add grounded stopCatchY downward haft-settle when heavy polearm brakes solidly in both hands!
      const handY = (half ? -0.22 : isFangtian ? -0.24 : -0.27) + b.pos.y * 0.26 + b.stopCatchY + vibY;
      this.fpPivot.position.set(handX, handY, thrustZ + vibZ);

      const spanX = half ? 0.56 : isHeavyPole ? 0.88 : 0.78;
      const spanY = half ? 0.54 : isHeavyPole ? 0.84 : 0.76;
      // Concentric startup lever-arm lag + physical impactHold pin digging visibly into target on contact!
      this.tmpTipDir
        .set(
          b.pos.x * spanX + b.headLagX + b.impactHoldX - (half ? 0.08 : 0),
          0.17 + b.pos.y * spanY + b.headLagY + b.impactHoldY,
          -(1.02 + b.thrustPos * 1.25)
        )
        .normalize();

      this.tmpEdgeDir.set(Math.cos(b.edgeRoll), Math.sin(b.edgeRoll), 0);
      this.tmpEdgeDir.addScaledVector(this.tmpTipDir, -this.tmpEdgeDir.dot(this.tmpTipDir));
      if (this.tmpEdgeDir.lengthSq() < 1e-5) {
        this.tmpEdgeDir.set(1, 0, 0).addScaledVector(this.tmpTipDir, -this.tmpTipDir.x);
      }
      this.tmpEdgeDir.normalize();
      // Right-handed orthonormal basis (det = +1): X = flat normal, Y = tip dir, Z = cutting edge!
      this.tmpFlatDir.crossVectors(this.tmpTipDir, this.tmpEdgeDir).normalize();
      this.tmpSwordBasis.makeBasis(this.tmpFlatDir, this.tmpTipDir, this.tmpEdgeDir);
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

    const wAudioClass =
      spec.audioClass ??
      (spec.isRanged
        ? 'ranged'
        : spec.category === 'axe'
          ? 'heavy_axe'
          : spec.category === 'polearm'
            ? 'heavy_polearm'
            : spec.category === 'sword'
              ? 'straight_sword'
              : 'curved_blade');
    this.audio.updateSwingWhoosh(b.tipSpeed, spec.massKg, this.currentTimeScale, wAudioClass, b.swingSurge);
    if (this.swingSurgeSfxCd > 0) this.swingSurgeSfxCd -= rawDt;
    if (
      !this.isHoldingCrossbow() &&
      this.swingSurgeSfxCd <= 0 &&
      b.swingSurge > 0.56 &&
      b.tipSpeed > (spec.massKg >= 2.2 ? 5.6 : 7.4)
    ) {
      this.swingSurgeSfxCd = spec.massKg >= 2.2 ? 0.30 : 0.24;
      this.audio.playHeavySwingSurge(
        wAudioClass,
        spec.massKg,
        Math.min(1.35, 0.65 + (b.tipSpeed - 4.5) * 0.08 + (this.isLmbDown ? 0.25 : 0))
      );
    }

    // 8. World-space blade segment & luminous ribbon trail (fast-responding bold heavy cleave arc!)
    this.camera.updateMatrixWorld(true);
    // V9.0 Step physically-attached weapon blood AFTER camera/fpPivot world matrices are current!
    this.fpWeapon.update(this.simTime, dt, b.tipSpeed, (dropEv) => {
      const spd = Math.max(0.45, dropEv.velocity.length());
      const invSpd = 1 / spd;
      const dir = dropEv.velocity.multiplyScalar(invSpd);
      this.blood.spawnSpray(dropEv.position, dir, dropEv.isFling ? 4 : 2, spd);
      if (dropEv.splatGround) {
        const sx = dropEv.position.x + dir.x * (dropEv.isFling ? 0.55 : 0.08);
        const sz = dropEv.position.z + dir.z * (dropEv.isFling ? 0.55 : 0.08);
        this.battlefield?.addBloodSplat(sx, sz, dropEv.isFling ? 0.12 : 0.07);
      }
    });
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
    const trailThresh = spec.massKg >= 2.2 ? 1.85 : 2.3;
    const trailInt = Math.min(1.0, Math.max(0, (tipSpeed - trailThresh) * (spec.massKg >= 2.2 ? 0.20 : 0.16) + b.swingSurge * 0.18));
    const gestureTrailHex = this.activeGesture
      ? this.activeGesture.art.colorHex
      : this.gesturePrimedArt
        ? this.gesturePrimedArt.colorHex
        : 0;
    const trailHex =
      gestureTrailHex !== 0
        ? gestureTrailHex
        : this.riposteBonusTimer > 0
          ? 0xff4b3a
          : b.bloodCoat > 0.35
            ? 0xd01824
            : this.isLmbDown
              ? spec.powerTrailColor
              : spec.trailColor;
    this.bladeTrail.pushSample(
      this.tmpBase,
      this.tmpTip,
      this.activeGesture ? Math.max(trailInt, 0.62) : trailInt,
      trailHex
    );

    // Automatic high-speed whip blood-fling: ONLY on extreme whip-flicks when thickly coated in FRESH wet blood,
    // so normal combat swings NEVER prematurely strip the glossy crimson liquid off your blade! (Manual [Shift+G] always works!)
    const curWetAvg = this.fpWeapon.bloodCtrl.getWetAvg();
    if (curWetAvg > 0.14 && tipSpeed > 13.8 && this.clashCooldown <= 0 && this.chiburiCd <= 0) {
      this.chiburiCd = 2.4;
      this.blood.spawnSpray(this.tmpTip, swingDirW, 24, 5.8);
      this.fx.spawnBloodSpray(this.tmpTip, swingDirW, 14);
      this.battlefield.addBloodSplat(this.tmpTip.x + swingDirW.x * 0.65, this.tmpTip.z + swingDirW.z * 0.65, 0.42);
      const heavy = curWetAvg > 0.28;
      this.fpWeapon.flingBlood(0.30);
      this.playerAvatarRig?.weapon.flingBlood(0.30);
      b.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
      if (heavy) this.hud.pushCallout('【振血拭刃】 · 寒锋重现', '#ff9e9e', 0.8);
    }

    // Track whiff over-extension for authentic duel tension
    this.playerCommitTimer = Math.max(0, this.playerCommitTimer - dt);
    if (tipSpeed > 6.6) {
      if (!this.swingTracking) {
        this.swingTracking = true;
        this.meleeDbg.swings++;
        this.meleeDbg.lastTip = { x: +this.tmpTip.x.toFixed(2), y: +this.tmpTip.y.toFixed(2), z: +this.tmpTip.z.toFixed(2) };
        this.meleeDbg.lastBase = { x: +this.tmpBase.x.toFixed(2), y: +this.tmpBase.y.toFixed(2), z: +this.tmpBase.z.toFixed(2) };
        this.swingPeakSpeed = 0;
        this.swingDidHit = false;
        // Mouse-only committed swings also elicit crisp hero effort shouts!
        if (tipSpeed > 7.4 || this.isLmbDown) {
          this.voice.onPlayerAttackEffort(this.buildVoiceContext(), this.isLmbDown ? 'charge' : 'swing');
        }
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

    // V10.0 Physical 4-direction attack sector derived from the ACTUAL blade arc (feeds deterministic officer guard!)
    const attackDir: GuardDir =
      b.thrustPos > 0.32 ? 'high' : b.pos.y < -0.24 ? 'low' : b.vel.x > 0.34 ? 'right' : b.vel.x < -0.34 ? 'left' : 'high';
    const obs = {
      pos: this.playerPos,
      stanceX: b.pos.x,
      stanceY: b.pos.y,
      speed: tipSpeed,
      isThrusting: b.thrustPos > 0.32,
      isMounted: this.isMounted,
      isSwingingHorizontal: Math.abs(b.vel.x) > Math.abs(b.vel.y) * 1.4,
      attackDir,
      committedArc: b.committedArc,
      reversalHeat: b.reversalHeat,
      isFeintOrEvade: b.feintTimer > 0 || this.evadePunishTimer > 0,
    };

    const flankMult = this.roleId === 'lancer' ? 1.38 : 1.0;
    const dashMult = this.dashMomentumTimer > 0 ? 1.24 : 1.0;
    const riposteMult = this.riposteBonusTimer > 0 ? 1.48 : this.evadePunishTimer > 0 ? 1.36 : 1.0;
    const brokenMult = b.isBroken ? 0.45 : 1.0;
    const cavalryKineticMult = this.isMounted ? 1.0 + Math.min(1.12, Math.max(0, this.horseSpeed) / 15.5) : 1.0;
    // Compress raw kineticEnergy (0.5 * m * v^2 can spike >2000J on fast mouse flicks!)
    // Soldiers still get sliced dramatically; Hero duels stay tense, skill-based & multi-phase!
    const sqrtKe = Math.sqrt(Math.max(0, b.kineticEnergy));
    const activeWKey = this.customSwordsmithId ?? this.weaponId;
    const temper = getTemperBonuses(getWeaponTemperLevel(this.metaProfile, activeWKey));
    const rankMult = getRankForMerit(this.metaProfile.totalMerit).dmgMult;
    const traitBreaker = this.metaProfile.equippedTrait === 'breaker' ? 1.16 : 1.0;
    const surgeBonus = 1.0 + b.swingSurge * (spec.massKg >= 2.2 ? 0.28 : 0.14);
    const meleeDmg =
      (30 + Math.min(92, sqrtKe * 5.2) + (b.thrustPos > 0.34 ? 22 : 0)) *
      spec.cleaveMultiplier *
      role.damageMult *
      rankMult *
      temper.dmgMult *
      traitBreaker *
      surgeBonus *
      dashMult *
      riposteMult *
      cavalryKineticMult *
      brokenMult;
    const heroBaseDmg =
      Math.min(78, 17 + sqrtKe * 2.45 + (b.thrustPos > 0.34 ? 15 : 0)) *
      Math.min(1.26, spec.cleaveMultiplier * 0.92) *
      role.damageMult *
      rankMult *
      temper.dmgMult *
      traitBreaker *
      (1.0 + b.swingSurge * 0.14) *
      dashMult *
      riposteMult *
      Math.min(1.55, cavalryKineticMult) *
      brokenMult;
    const apTotal = Math.min(
      1,
      spec.armorPiercing +
        temper.apBonus +
        (this.roleId === 'vanguard' ? 0.16 : 0) +
        (b.halfSwording && b.thrustPos > 0.25 ? 0.42 : 0)
    );

    // 9A. Physical Mid-Air Arrow Slicing & Reflection (物理劈箭 / 高速弹箭反杀!)
    if (!this.isHoldingCrossbow() && (tipSpeed > 3.2 || this.keys.has('KeyE') || this.bucklerParryWindow > 0)) {
      const camFwd = this.tmpCamFwd.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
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

    // 9B. Physical 240Hz Blade vs. Destructible Props (crates, barricades, oil/wine jars, braziers, flagpoles, steles) & Closed Gate!
    if (this.gateHitCooldown > 0) this.gateHitCooldown = Math.max(0, this.gateHitCooldown - dt);
    if (this.musouCd > 0) this.musouCd = Math.max(0, this.musouCd - dt);
    if (this.sigArtCd > 0) this.sigArtCd = Math.max(0, this.sigArtCd - rawDt);
    if (this.bladeClashCd > 0) this.bladeClashCd = Math.max(0, this.bladeClashCd - rawDt);
    if (this.horsePropRamCd > 0) this.horsePropRamCd = Math.max(0, this.horsePropRamCd - rawDt);

    // A2: Step Blade-Lock Clash (锷迫拼刀角力) tug-of-war!
    if (this.clashActive) {
      this.clashTimer -= rawDt;
      const bossPush = (this.clashTarget?.bossPhase ?? 1) >= 3 ? 0.30 : 0.23;
      this.clashProgress = Math.max(0, this.clashProgress - bossPush * rawDt);
      this.hud.setClashOverlay(true, this.clashProgress, this.clashTimer);
      if (this.clashProgress <= 0.02 || !this.clashTarget?.alive) {
        this.resolveBladeLockClash(false);
      } else if (this.clashTimer <= 0) {
        this.resolveBladeLockClash(this.clashProgress >= 0.52);
      }
    }

    // Update A1 Weapon Signature Art HUD chip
    const curArt = this.getWeaponSignatureArt();
    this.hud.setSignatureArtStatus(curArt.nameZh, this.sigArtCd);

    // Warhorse charging physically smashes right through wooden barricades, crates, flagpoles & jars!
    if (this.isMounted && this.physWorld && this.horsePropRamCd <= 0 && Math.abs(this.horseSpeed) > 6.5) {
      this.horsePropRamCd = 0.14;
      const hfx = -Math.sin(this.horseYaw);
      const hfz = -Math.cos(this.horseYaw);
      const ramEvs = this.physWorld.applyHit(
        this.playerPos.x + hfx * 1.4,
        this.playerPos.z + hfz * 1.4,
        1.85,
        38,
        hfx,
        hfz,
        false
      );
      if (ramEvs.length > 0) this.consumePhysicsEvents(ramEvs);
    }

    if (!this.isHoldingCrossbow() && (tipSpeed > 2.4 || b.thrustPos > 0.22)) {
      if (this.physWorld) {
        const pwEvs = this.physWorld.applyHit(
          this.tmpTip.x,
          this.tmpTip.z,
          1.45,
          Math.max(24, meleeDmg * 0.85),
          swingDirW.x,
          swingDirW.z,
          tipSpeed > 5.0 && this.tmpTip.y - this.playerPos.y < 2.1
        );
        if (pwEvs.length > 0) {
          this.swingDidHit = true;
          this.consumePhysicsEvents(pwEvs);
        }
      }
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
      // V10.4 FIX: measure in the GATE's own lateral band (it is 8.8 m wide, and the blade sweeps ~2 m off-axis even
      // when you stand dead centre) instead of a narrow pelvis-anchored box, and let a committed fast swing count even
      // when the tip stops just short of the timber. Swings that never move (idle hover) still never chip the door.
      const gz = this.battlefield.gateZ;
      const gateReach = spec.category === 'polearm' ? 6.6 : b.thrustPos > 0.2 ? 6.2 : 5.0;
      const inGateBand = Math.abs(this.playerPos.x) < 6.4 || Math.abs(this.tmpTip.x) < 6.4;
      const inGateDepth = this.playerPos.z >= gz - 2.5 && this.playerPos.z <= gz + 16.5;
      const bladeNearDoor = Math.min(this.tmpTip.z, this.playerPos.z) <= gz + gateReach && this.tmpTip.z >= gz - 3.2;
      const committedSwing = tipSpeed > 6.2 || b.thrustPos > 0.34 || Math.abs(b.vel.y) > 4.0;
      // playerPos.y is ground-locked on the approach; the live blade tip is the real "is my steel on the timber" probe
      const tipOnDoor = this.tmpTip.z <= gz + 1.6 && this.tmpTip.z >= gz - 3.4 && Math.abs(this.tmpTip.x) < 6.0;
      const nearGateDoor = (inGateBand && inGateDepth && bladeNearDoor && committedSwing) || (tipOnDoor && committedSwing);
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
    // v8.5: Only true wild reverse/sideway slaps count as flat-slap (< 0.38) now that +Z edge aligns crisply!
    const isFlatSlap = !isThrustStrike && b.edgeAlignment < 0.38 && wCat !== 'spear' && wAudioClass !== 'heavy_blunt' && tipSpeed >= 3.2;
    // V10.0 Anti-wiggle `身法`, V10.4 retuned: the penalty is now reserved for *genuinely* micro strokes.
    // Real alternating left/right cleaves also reverse direction, and the old thresholds (0.28 arc / 0.85 heat)
    // classified those legitimate combos as "抖刀" — every hit landed for 0.28× and felt like no damage at all.
    const isMicroStroke = b.committedArc < 0.17;
    const isWiggleScrape =
      !isThrustStrike && !isFlatSlap && isMicroStroke && b.reversalHeat > 1.6 && tipSpeed >= 3.6;
    if (isWiggleScrape && this.wiggleHintCd <= 0) {
      this.wiggleHintCd = 2.6;
      this.hud.pushCallout('【乱挥无力】小幅度来回抖刀难破甲 —— 划出完整弧线！', '#ffb27a', 1.15);
    }
    // Punchy, explosive hitstop (visceral weight without sluggish freeze!)
    const massStopBase = THREE.MathUtils.clamp(0.022 + spec.massKg * 0.012, 0.024, 0.068);

    // Release queued spear bloody extraction yank spray once impale pin ends!
    if (prevImpale > 0 && b.impaleTimer <= 0 && this.pendingSpearYankPos) {
      const pullDir = this.playerPos.clone().sub(this.pendingSpearYankPos).normalize();
      this.blood.spawnSpray(this.pendingSpearYankPos, pullDir, 16, 4.6);
      this.fpWeapon?.registerBloodHit(0.44, { hitFrac: 0.68, isThrust: true });
      this.playerAvatarRig?.weapon.registerBloodHit(0.44, { hitFrac: 0.68, isThrust: true });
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
      const effMeleeDmg = isWiggleScrape ? meleeDmg * 0.28 : isFlatSlap ? meleeDmg * 0.65 : meleeDmg;
      const isHeavyWep = spec.massKg >= 2.2 || spec.category === 'polearm' || spec.category === 'axe';
      const kbBase = (spec.cleaveKnockback ?? (4.2 + spec.massKg * 1.45)) * (this.metaProfile.equippedTrait === 'breaker' ? 1.22 : 1.0) * (this.isLmbDown ? 1.18 : 1.0);
      const soldierHits = this.army.testPlayerBladeHit(
        this.tmpBase,
        this.tmpTip,
        Math.max(tipSpeed, b.thrustPos > 0.32 ? 4.8 : 0),
        effMeleeDmg * this.hitChainDamageMult(),
        isFlatSlap ? apTotal * 0.5 : apTotal,
        this.playerPos,
        swingDirW,
        flankMult,
        {
          knockback: kbBase,
          radiusBonus: isHeavyWep ? 0.24 : 0.08,
          shieldCrush: THREE.MathUtils.clamp((spec.breakPower - 1.0) * 0.42 + (this.isLmbDown ? 0.22 : 0), 0, 0.85),
          maxRange: spec.category === 'polearm' ? 5.6 : 4.8,
        }
      );
      if (soldierHits.length > 0) {
        this.swingDidHit = true;
        this.registerHitChain(soldierHits.length);
        this.meleeDbg.soldierHits += soldierHits.length;
        const firstPt = soldierHits[0].point;
        const killedHits = soldierHits.filter((h) => h.killed);
        this.meleeDbg.soldierKills += killedHits.length;
        const killedAny = killedHits.length > 0;
        const hitDmgSum = soldierHits.reduce((a, h) => a + h.damage, 0);
        this.runDamageDealt += hitDmgSum;
        if (killedHits.length > 0) {
          this.registerComboAndMerit(killedHits.length, killedHits.length * 12);
          if (this.metaProfile.equippedTrait === 'blood_thirst') {
            this.hp = Math.min(this.maxHp, this.hp + killedHits.length * 3);
          }
        }
        // Crisp shock-spark burst on heavy polearm/axe/blunt/greatsword impacts so hits NEVER feel airy!
        if (isHeavyWep) {
          this.fx.spawnSteelSparks(firstPt, swingDirW.clone().negate(), killedAny ? 16 : 9, killedAny ? 1.15 : 0.82);
        }
        const shielded = soldierHits.every((h) => h.blockedByShield);
        const heavyArmorDent = !killedAny && soldierHits.every((h) => h.isHeavyArmor) && tipSpeed < 8.2 && !this.isLmbDown;
        const cutRollSign = b.vel.x !== 0 ? Math.sign(b.vel.x) : 1;

        if (!isFlatSlap && !shielded) {
          const segVec = this.tmpTip.clone().sub(this.tmpBase);
          const segLenSq = Math.max(1e-4, segVec.lengthSq());
          const hitFrac = THREE.MathUtils.clamp(
            firstPt.clone().sub(this.tmpBase).dot(segVec) / segLenSq,
            0.18,
            0.96
          );
          const hitInt = THREE.MathUtils.clamp(
            0.26 + soldierHits.length * (killedAny ? 0.22 : 0.14) + Math.min(0.24, tipSpeed * 0.025),
            0.22,
            0.95
          );
          const hitOpts = {
            hitFrac,
            edgeSide: cutRollSign,
            isThrust: b.thrustPos > 0.30,
            isKill: killedAny,
          };
          this.fpWeapon.registerBloodHit(hitInt, hitOpts);
          this.playerAvatarRig?.weapon.registerBloodHit(hitInt, hitOpts);
          b.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
          if (killedAny || tipSpeed >= 6.8 || this.isLmbDown) {
            this.voice.onPlayerAttackEffort(this.buildVoiceContext(), 'hit');
          }
        }

        if (shielded) {
          // Solid shield arrest — stops dead, never clips through!
          this.audio.playBucklerParry();
          applyBladeStopOnHit(b, 3.0, 0.14, 0.72);
          this.hitstopTimer = Math.max(this.hitstopTimer, isHeavyWep ? 0.048 : 0.032);
          this.shakeAmp = Math.max(this.shakeAmp, isHeavyWep ? 0.28 : 0.20);
          this.fovPunch = Math.min(this.fovPunch, isHeavyWep ? -2.2 : -1.2);
          this.hud.flashHitmarker('armor');
          this.clashFlashLight.color.setHex(0xffd98a);
          this.clashFlashLight.position.copy(firstPt);
          this.clashFlashLight.intensity = 5.2;
        } else if (isFlatSlap) {
          // Inspiration #1: Flat-blade / blade-back heavy slap thwack!
          this.audio.playFlatBladeSlap(spec.massKg > 2.4);
          this.fx.spawnSteelSparks(firstPt, new THREE.Vector3(0, 0.5, 0), 7, 0.65);
          applyBladeStopOnHit(b, 2.2, 0.11, 0.58);
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.030);
          this.shakeAmp = Math.max(this.shakeAmp, 0.18);
          this.cameraRoll += cutRollSign * 0.014;
          this.hud.flashHitmarker('normal');
        } else if (killedAny) {
          // Lethal Flesh Bite & Release (instant Frame-1 freeze -> viscous bite -> burst through corpse!)
          const dragF = wCat === 'axe' || wCat === 'polearm' ? 0.36 : wCat === 'spear' ? 0.32 : 0.48;
          if (wCat === 'spear' && isThrustStrike) {
            applyBladeImpalePin(b, 0.062, 0.94);
            this.pendingSpearYankPos = firstPt.clone();
          } else {
            applyBladeFleshBite(b, dragF, 0.056 + spec.massKg * 0.010, 0.96);
          }
          const stopSec = Math.min(0.105, Math.max(isHeavyWep ? 0.068 : 0.042, massStopBase * (killedHits.length >= 2 ? 1.15 : 0.98)));
          this.hitstopTimer = Math.max(this.hitstopTimer, stopSec);
          this.triggerImpactSlowMo(0.055, 0.56, stopSec);
          this.shakeAmp = Math.max(this.shakeAmp, 0.30 + Math.min(0.22, spec.massKg * 0.055));
          this.fovPunch = Math.min(this.fovPunch, -(2.4 + spec.massKg * 0.72) * (this.comfortMode ? 0.45 : 1.0));
          this.cameraRoll += cutRollSign * (this.comfortMode ? 0.008 : 0.022);
          const isMultiCleave = killedHits.length >= 2;
          this.rapidKillStreak += killedHits.length;
          this.rapidKillTimer = 4.2;
          if (this.rapidKillStreak >= 2) {
            this.hud.pushKillStreak(this.rapidKillStreak, isMultiCleave);
          }
          // v9.9 「浴血回气」reward & fault tolerance: sweeping multi-cleaves refund stamina (+tiny HP on 3+ cleave)
          if (killedHits.length >= 3) {
            this.stamina = Math.min(100, this.stamina + 9);
            this.hp = Math.min(this.maxHp, this.hp + 3);
          } else if (isMultiCleave) {
            this.stamina = Math.min(100, this.stamina + 5);
          }
          this.hud.flashHitmarker(isMultiCleave ? 'crit' : 'kill');
          this.clashFlashLight.color.setHex(isMultiCleave ? 0xffe296 : 0xffc978);
          this.clashFlashLight.position.copy(firstPt);
          this.clashFlashLight.intensity = isMultiCleave ? 8.2 : isHeavyWep ? 6.8 : 4.2;
          if (isMultiCleave) {
            this.fx.spawnSteelSparks(firstPt, new THREE.Vector3(0, 0.7, 0), 16, 1.05);
          }
          if (isHeavyWep || isMultiCleave) {
            const flashScale = this.comfortMode ? 0.42 : 1.0;
            this.postfx.triggerImpactFlash(
              isMultiCleave ? 0x6e260c : 0x5c1a0a,
              (isMultiCleave ? 0.36 : 0.24) * flashScale,
              9.5
            );
          }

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
            if (isHeavyWep) this.audio.playBodyImpact(false, true, wCat, wAudioClass, spec.massKg);
          } else {
            this.audio.playBodyImpact(false, true, wCat, wAudioClass, spec.massKg);
          }
        } else if (heavyArmorDent) {
          // Non-lethal hit vs iron plate -> TRUE Stop-on-Hit (no phasing through armor!)
          this.audio.playBodyImpact(true, spec.massKg >= 2.2, wCat, wAudioClass, spec.massKg);
          this.fx.spawnSteelSparks(firstPt, new THREE.Vector3(0, 0.6, 0), isHeavyWep ? 20 : 12, isHeavyWep ? 1.15 : 0.85);
          applyBladeStopOnHit(b, 2.2 + spec.massKg * 0.28, 0.12, 0.88);
          this.hitstopTimer = Math.max(this.hitstopTimer, isHeavyWep ? 0.060 : massStopBase * 0.78);
          this.shakeAmp = Math.max(this.shakeAmp, isHeavyWep ? 0.32 : 0.20);
          this.fovPunch = Math.min(this.fovPunch, isHeavyWep ? -2.8 : -1.5);
          this.cameraRoll += cutRollSign * (isHeavyWep ? 0.022 : 0.015);
          this.hud.flashHitmarker('armor');
          this.clashFlashLight.color.setHex(0xffe098);
          this.clashFlashLight.position.copy(firstPt);
          this.clashFlashLight.intensity = isHeavyWep ? 6.0 : 3.8;
        } else {
          // Non-lethal flesh cut -> real viscous meat bite + crisp Frame-1 hitstop!
          if (wCat === 'spear' && isThrustStrike) {
            applyBladeImpalePin(b, 0.056, 0.82);
            this.pendingSpearYankPos = firstPt.clone();
          } else {
            applyBladeFleshBite(b, 0.28, 0.056, isHeavyWep ? 0.90 : 0.70);
          }
          this.audio.playBodyImpact(false, effMeleeDmg > 34 || isHeavyWep, wCat, wAudioClass, spec.massKg);
          this.hitstopTimer = Math.max(this.hitstopTimer, isHeavyWep ? 0.056 : massStopBase * 0.72);
          this.shakeAmp = Math.max(this.shakeAmp, isHeavyWep ? 0.28 : 0.18);
          this.fovPunch = Math.min(this.fovPunch, isHeavyWep ? -3.0 : -1.6);
          this.cameraRoll += cutRollSign * (isHeavyWep ? 0.022 : 0.016);
          this.hud.flashHitmarker('normal');
          if (isHeavyWep) {
            this.clashFlashLight.color.setHex(0xffd280);
            this.clashFlashLight.position.copy(firstPt);
            this.clashFlashLight.intensity = 4.6;
            this.postfx.triggerImpactFlash(0x4a1d0a, 0.16, 10.5);
          }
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
          const slapMult = isWiggleScrape ? 0.30 : isFlatSlap ? 0.62 : 1.0;
          const hitDmg = (isViperPierce ? heroBaseDmg * 1.32 : heroBaseDmg) * hgMult * slapMult * this.hitChainDamageMult();
          const hitAp = isViperPierce
            ? 0.96
            : isWiggleScrape
              ? apTotal * 0.18
              : isFlatSlap
                ? apTotal * 0.5
                : apTotal + (highGround ? 0.10 : 0);
          this.meleeDbg.heroAttempts++;
          const res = h.receiveHit(hitDmg, near, hitAp, obs, false, swingDirW);
          if (res.appliedDamage > 0) {
            this.meleeDbg.heroHits++;
            this.registerHitChain(1);
          }
          if (res.parriedByHero) {
            this.meleeDbg.heroParried++;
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
            // V10.0 Spamming into an officer's visible guard now costs real stamina (not AI fortitude!)
            this.stamina = Math.max(0, this.stamina - 18);
            if (this.stamina <= 2) this.exhaustTimer = 1.15;
            this.duelTechStats.scrapeHits++;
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

            if (isFlatSlap || isWiggleScrape) {
              this.audio.playFlatBladeSlap(spec.massKg > 2.2);
              if (isWiggleScrape) this.duelTechStats.scrapeHits++;
              this.fx.spawnSteelSparks(near, new THREE.Vector3(0, 0.7, 0), 10, 0.8);
              applyBladeStopOnHit(b, 2.8, 0.14, 0.78);
              this.hitstopTimer = Math.max(this.hitstopTimer, massStopBase * 0.88);
              this.hud.pushCallout(`【刀背拍击】-${Math.round(res.appliedDamage)}（顺势正刃伤害更高）`, '#e2d4b8', 0.75);
            } else {
              const segVecH = this.tmpTip.clone().sub(this.tmpBase);
              const segLenSqH = Math.max(1e-4, segVecH.lengthSq());
              const hitFracH = THREE.MathUtils.clamp(
                near.clone().sub(this.tmpBase).dot(segVecH) / segLenSqH,
                0.20,
                0.96
              );
              const hitIntH = isViperPierce ? 0.88 : wasRiposte ? 0.82 : heavyCut ? 0.64 : 0.42;
              this.duelTechStats.trueEdgeHits++;
              const hitOptsH = {
                hitFrac: hitFracH,
                edgeSide: b.vel.x !== 0 ? Math.sign(b.vel.x) : 1,
                isThrust: isThrustStrike || isViperPierce,
                isKill: res.killed,
              };
              this.fpWeapon.registerBloodHit(hitIntH, hitOptsH);
              this.playerAvatarRig?.weapon.registerBloodHit(hitIntH, hitOptsH);
              b.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
              this.blood.spawnSpray(near, swingDirW, isViperPierce || wasRiposte ? 30 : 18, 5.6);
              this.fx.spawnBloodSpray(near, swingDirW, isViperPierce || wasRiposte ? 20 : 12);
              this.battlefield.addBloodSplat(h.pos.x, h.pos.z, wasRiposte ? 1.05 : 0.72);
              this.bravery = Math.min(100, this.bravery + 10);

              // Physical Stop-on-Hit (armored non-lethal slash) vs Impale Pin (spear thrust) vs Deep Flesh Bite!
              this.runDamageDealt += res.appliedDamage;
              const plateStillOn = h.fortitude > h.maxFortitude * 0.35;
              if (wCat === 'spear' && isThrustStrike) {
                applyBladeImpalePin(b, 0.068, 0.95);
                this.pendingSpearYankPos = near.clone();
                this.audio.playBodyImpact(false, heavyCut, 'spear', wAudioClass, spec.massKg);
              } else if (!res.killed && !res.brokeFortitude && !wasRiposte && plateStillOn && !this.isLmbDown) {
                // Bite & arrest right against enemy general's Han lamellar armor (ZERO ghost pass-through!)
                applyBladeStopOnHit(b, 2.3 + Math.min(1.4, spec.massKg * 0.32), 0.13, 0.92);
                this.fx.spawnSteelSparks(near, swingDirW.clone().negate(), spec.massKg >= 2.2 ? 18 : 12, spec.massKg >= 2.2 ? 1.15 : 0.85);
                this.audio.playBodyImpact(true, heavyCut || spec.massKg >= 2.2, wCat, wAudioClass, spec.massKg);
              } else {
                // Heavy cleave / power grip / broken fortitude -> thick viscous meat bite & tear-through!
                applyBladeFleshBite(b, 0.24, 0.068 + spec.massKg * 0.009, 1.05);
                if (spec.massKg >= 2.2) {
                  this.fx.spawnSteelSparks(near, swingDirW.clone().negate(), 14, 1.05);
                }
                this.audio.playBodyImpact(false, heavyCut || spec.massKg >= 2.2, wCat, wAudioClass, spec.massKg);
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

            this.shakeAmp = Math.max(this.shakeAmp, wasRiposte ? 0.54 : heavyCut || spec.massKg >= 2.4 ? 0.38 : 0.26);
            this.fovPunch = Math.min(this.fovPunch, wasRiposte ? -5.8 : heavyCut || spec.massKg >= 2.4 ? -4.0 : -2.2);
            this.cameraRoll += cutRollSign * (heavyCut ? 0.028 : 0.018);
            this.hitstopTimer = Math.max(
              this.hitstopTimer,
              res.killed ? 0.105 : wasRiposte ? 0.095 : spec.massKg >= 2.4 ? 0.072 : 0.048
            );
            this.hud.flashHitmarker(res.killed ? 'kill' : (wasRiposte || res.brokeFortitude) ? 'crit' : 'normal');
            this.clashFlashLight.color.setHex(wasRiposte || res.brokeFortitude ? 0xffe49a : 0xffbe68);
            this.clashFlashLight.position.copy(near);
            this.clashFlashLight.intensity = res.killed ? 9.5 : wasRiposte || res.brokeFortitude ? 8.0 : 6.2;
            if (wasRiposte || res.brokeFortitude || res.killed) {
              this.siegeFx?.inkFx.spawnParryStarburst(near, res.killed ? 0xff7852 : 0xffe9a6, res.killed ? 1.45 : 1.12);
            }
            if (res.killed) {
              this.rapidKillStreak += 1;
              this.rapidKillTimer = 4.6;
              if (this.rapidKillStreak >= 2) this.hud.pushKillStreak(this.rapidKillStreak, false);
            }
            if (heavyCut || spec.massKg >= 2.4 || res.brokeFortitude || res.killed) {
              const fScale = this.comfortMode ? 0.45 : 1.0;
              this.postfx.triggerImpactFlash(res.killed ? 0x70140a : 0x562008, (res.killed ? 0.48 : 0.26) * fScale, 8.5);
            }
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
            } else if (res.openGate) {
              // V10.0 `破空门`: striking the officer's UNGUARDED quadrant with a truly committed arc
              this.duelTechStats.openGateHits++;
              this.stamina = Math.min(100, this.stamina + 8);
              this.bravery = Math.min(100, this.bravery + 12);
              this.exhaustTimer = 0;
              this.hud.pushCallout('【破空门】洞穿无守之隙！+8体力 · +12斗气(×1.22)', '#9bf3ff', 0.95);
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

      // Stamp persistent 128x128 GPU Grass Influence DataTexture (player, horses, heroes & sampled soldiers!)
      const pFwdX = -Math.sin(this.isMounted ? this.horseYaw : this.playerYaw);
      const pFwdZ = -Math.cos(this.isMounted ? this.horseYaw : this.playerYaw);
      stampGrassTrample(this.playerPos.x, this.playerPos.z, this.isMounted ? 3.2 : 1.9, this.isMounted ? 0.96 : 0.78, pFwdX, pFwdZ);
      for (const h of heroPool) {
        if (!h.alive) continue;
        stampGrassTrample(h.pos.x, h.pos.z, h.isMounted ? 2.9 : 1.7, h.isMounted ? 0.90 : 0.70, -Math.sin(h.facing), -Math.cos(h.facing));
      }
      this.army?.stampActiveGrassTrails(stampGrassTrample, 16);
      stepGrassTrailRecovery(rawDt);
    }

    // Decay the 连段 window (independent of the kill-count combo)
    if (this.hitChainTimer > 0) {
      this.hitChainTimer = Math.max(0, this.hitChainTimer - rawDt);
      if (this.hitChainTimer <= 0) this.hitChain = 0;
      // 连招窗口: if the player stops connecting, the meter bleeds off so it has to be re-earned.
      if (this.comboHitTimer > 0) {
        this.comboHitTimer -= dt;
        if (this.comboHitTimer <= 0) this.comboHitCount = 0;
      }
    }

    // Decay run combo timer & compute dynamic battle intensity for C2 Weather + C3 Multi-Track Music!
    if (this.runComboTimer > 0) {
      this.runComboTimer -= rawDt;
      if (this.runComboTimer <= 0) this.runCombo = 0;
    }
    const nearestHeroD = this.foeHeroes.reduce(
      (min, h) => (h.alive ? Math.min(min, h.pos.distanceTo(this.playerPos)) : min),
      99
    );
    const liveIntensity = THREE.MathUtils.clamp(
      (nearestHeroD < 18 ? 0.52 : nearestHeroD < 36 ? 0.28 : 0.12) +
        (this.isDueling || this.clashActive ? 0.42 : 0) +
        Math.min(0.28, this.runCombo * 0.04) +
        (this.gateBreachedCheckpoint ? 0.16 : 0),
      0.08,
      1.0
    );
    if (this.weather) {
      const flash = this.weather.update(
        rawDt,
        this.simTime,
        this.playerPos.x,
        this.playerPos.y,
        this.playerPos.z,
        liveIntensity,
        this.comfortMode
      );
      if (flash > 0.14 && this.lastWeatherFlash <= 0.14) {
        this.audio.playDistantThunder(this.comfortMode ? 0.42 : 0.88);
      }
      this.lastWeatherFlash = flash;
      if (this.rapidKillTimer > 0) {
        this.rapidKillTimer = Math.max(0, this.rapidKillTimer - rawDt);
        if (this.rapidKillTimer === 0) this.rapidKillStreak = 0;
      }
      if (flash > 0.01 && this.battlefield) {
        this.battlefield.setSkyFlash(flash * (this.comfortMode ? 0.45 : 1.0));
        this.clashFlashLight.color.setHex(0xcce6ff);
        this.clashFlashLight.position.set(this.playerPos.x, this.playerPos.y + 18, this.playerPos.z - 12);
        this.clashFlashLight.intensity = Math.max(this.clashFlashLight.intensity, flash * 4.5);
      }
    }
    // v9.8: Subtle crosshair sweet-spot reach & incoming windup threat arc feedback
    {
      const wepReach = Math.max(2.6, (WEAPON_SPECS[this.weaponId]?.bladeLength ?? 1.4) + 1.55 + (this.isMounted ? 1.05 : 0));
      const fwdX = -Math.sin(this.playerYaw);
      const fwdZ = -Math.cos(this.playerYaw);
      let rangeState: 'none' | 'range' | 'sweet' = 'none';
      for (const h of this.foeHeroes) {
        if (!h.alive || h.corpseCleared || h.deployDelay > 0 || this.isHeroAcrossClosedGate(h)) continue;
        const dx = h.pos.x - this.playerPos.x;
        const dz = h.pos.z - this.playerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.05 && dist <= wepReach + 1.4) {
          const dot = (dx * fwdX + dz * fwdZ) / dist;
          if (dot > 0.62) {
            rangeState = dist <= wepReach ? 'sweet' : rangeState === 'none' ? 'range' : rangeState;
          }
        }
        // Subtle directional warning arc during enemy officer windup within close melee reach
        if (dist <= 6.2 && h.state === 'windup' && Math.random() < rawDt * 4.5) {
          this.hud.flashThreatArc(this.getRelativeThreatDir(h.pos), h.unblockable ? 'danger' : 'parry');
        }
      }
      this.hud.setCrosshairRangeState(rangeState);
    }
    const allyMoraleRatio = THREE.MathUtils.clamp((this.army?.allyMorale ?? 80) / 100, 0, 1);
    this.audio.updateBattleMusic(rawDt, liveIntensity, allyMoraleRatio, this.isDueling || this.clashActive, this.currentTimeScale);
    if (this.metaProfile.equippedTrait === 'tempest') {
      this.stamina = Math.min(100, this.stamina + rawDt * 6.5);
    }

    // Step destructible props, instanced rigid-body debris pools, B1 stratagem surges & B3 siege shells!
    if (this.physWorld) {
      const pEvs = this.physWorld.update(dt);
      if (pEvs.length > 0) this.consumePhysicsEvents(pEvs);
      const nearestNode = this.physWorld.getNearestPrompt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      if (nearestNode) {
        const sub =
          nearestNode.cooldown > 0
            ? `装填冷却中：${nearestNode.cooldown.toFixed(1)}s`
            : nearestNode.subLabel;
        this.hud.setInteractPrompt(nearestNode.label, sub);
      } else {
        this.hud.setInteractPrompt(null);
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
    this.updateHeroScreenLod();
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
        },
        this.camera.position,
        (hr) => {
          // Lu Bu "灭世赤环" expanding molten ring check — dodge through with [Space] i-frames!
          if (hr.side !== 'foe' || hr.hitPlayer) return;
          const dp = Math.hypot(this.playerPos.x - hr.x, this.playerPos.z - hr.z);
          if (Math.abs(dp - hr.radius) <= 1.25) {
            hr.hitPlayer = true;
            this.damagePlayer(hr.damage, new THREE.Vector3(hr.x, this.playerPos.y, hr.z), false, true);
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

    // Act 1 -> Act 2: Deploy 3D Han Iron-Shod Siege Battering Ram (攻城冲车) — standard campaign only!
    if (
      this.playMode === 'campaign' &&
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

    // 0-frame-lag live bone target-lock resolution (runs AFTER all heroes finish `h.update()` so
    // `kneeBend` crouch, broken kneel, forward lean, `hitRecoil` shudder, `jumpY` leaps, horse rear & gallop bob
    // are tracked in exact lockstep on THIS rendered frame, 40 cm below `headPivot`).
    const liveLock = this.getActiveLockTarget();
    const hasLiveLock = Boolean(liveLock && liveLock.alive);
    this.lockWorldValidThisFrame = false;
    if (hasLiveLock) {
      this.getHeroLockWorldPos(liveLock!, this.tmpLockWorld);
      this.lockWorldValidThisFrame = true;
      const lockEyeY = this.thirdPerson
        ? this.playerPos.y + 1.98 + (this.isMounted ? 0.72 + this.horseHeaveOffset * 0.45 : 0)
        : fpCamY;
      this.applyLiveTargetLock(liveLock!, this.tmpLockWorld, lockEyeY, this.thirdPerson ? 0 : this.cineDolly, rawDt);
      if (!this.thirdPerson && !this.qaCamOverride) {
        if (this.cineDolly > 0.0005) {
          this.camera.position.set(
            this.playerPos.x - Math.sin(this.playerYaw) * this.cineDolly,
            fpCamY,
            this.playerPos.z - Math.cos(this.playerYaw) * this.cineDolly
          );
        }
        const pitchLocked = THREE.MathUtils.clamp(this.playerPitch + sy, -1.06, 1.06);
        this.camera.rotation.set(pitchLocked, this.playerYaw + sx, fpRoll, 'YXZ');
        this.camera.updateMatrixWorld(true);
      }
    } else {
      this.lockTrackHero = null;
      this.lockTrackLockedIn = false;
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

        // Place camera cinematically behind right shoulder (40 cm lower, wider right offset to clear avatar cape & tracking live enemy crouch/heave when locked!)
        const backDist = this.isMounted ? 4.45 : 3.85;
        const sideOffset = hasLiveLock ? (this.isMounted ? 1.18 : 1.05) : 0.56;
        const mountYBonus = this.isMounted ? 0.72 + this.horseHeaveOffset * 0.45 : 0;
        const camX = this.playerPos.x + Math.sin(this.playerYaw) * backDist + Math.cos(this.playerYaw) * sideOffset;
        const camZ = this.playerPos.z + Math.cos(this.playerYaw) * backDist - Math.sin(this.playerYaw) * sideOffset;
        const camPos = { x: camX, z: camZ };
        this.battlefield.clampEntityPos(camPos, 0.35);
        let foeDeltaY = 0;
        if (hasLiveLock) {
          const scL = liveLock!.profile.heightScale || 1.0;
          const mountedL = liveLock!.isMounted && liveLock!.daisHoldY === null;
          const standLockY = liveLock!.pos.y + (mountedL ? 0.94 : 0) + 1.694 * scL - 0.40;
          foeDeltaY = THREE.MathUtils.clamp(this.tmpLockWorld.y - standLockY, -0.65, 1.80);
        }
        const baseShoulderY = hasLiveLock ? 1.98 + foeDeltaY * 0.72 : 2.12;
        const camY = Math.max(
          this.playerPos.y + baseShoulderY + mountYBonus,
          this.battlefield.heightAt(camPos.x, camPos.z) + 1.05
        );
        if (!this.hasThirdPersonCam) {
          this.thirdPersonCamPos.set(camPos.x, camY, camPos.z);
          this.hasThirdPersonCam = true;
        } else {
          const cAlphaXZ = 1 - Math.exp(-14.0 * rawDt);
          const cAlphaY = hasLiveLock && this.lockTrackLockedIn && !comfort ? 1.0 : 1 - Math.exp(-18.0 * rawDt);
          this.thirdPersonCamPos.x = THREE.MathUtils.lerp(this.thirdPersonCamPos.x, camPos.x, cAlphaXZ);
          this.thirdPersonCamPos.y = THREE.MathUtils.lerp(this.thirdPersonCamPos.y, camY, cAlphaY);
          this.thirdPersonCamPos.z = THREE.MathUtils.lerp(this.thirdPersonCamPos.z, camPos.z, cAlphaXZ);
        }
        this.camera.position.copy(this.thirdPersonCamPos);
        if (hasLiveLock) {
          if (!this.hasThirdPersonLook || (this.lockTrackLockedIn && !comfort)) {
            this.tmpThirdPersonLook.copy(this.tmpLockWorld);
            this.hasThirdPersonLook = true;
          } else {
            const lAlpha = 1 - Math.exp(-(comfort ? 18.0 : 24.0) * rawDt);
            this.tmpThirdPersonLook.lerp(this.tmpLockWorld, lAlpha);
          }
          this.camera.lookAt(this.tmpThirdPersonLook);
        } else {
          this.hasThirdPersonLook = false;
          this.camera.lookAt(
            this.playerPos.x - Math.sin(this.playerYaw) * 6.5,
            this.playerPos.y + 1.36 + (this.isMounted ? 0.55 : 0),
            this.playerPos.z - Math.cos(this.playerYaw) * 6.5
          );
        }
        this.camera.updateMatrixWorld(true);
      } else {
        this.hasThirdPersonCam = false;
        this.hasThirdPersonLook = false;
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
    if (this.playMode === 'duel_arena') {
      if (!anyFoeHeroAlive) {
        this.finishBattle(true);
      }
    } else if (this.playMode === 'endless') {
      if (counts.foeAlive === 0 && !anyFoeHeroAlive) {
        this.endlessWaveTimer += rawDt;
        if (this.endlessWaveTimer >= 2.2) {
          this.endlessWaveTimer = 0;
          this.endlessWave += 1;
          this.grantMerit(80 + this.endlessWave * 25, true);
          this.hp = Math.min(this.maxHp, this.hp + Math.round(this.maxHp * 0.30));
          this.stamina = 100;
          this.spawnEndlessWave(this.endlessWave);
          const mb = document.getElementById('hud-mode-badge');
          if (mb) mb.textContent = `无尽血战 · 第 ${this.endlessWave} 波`;
          this.audio.playWarDrum(3, 0.72);
          this.hud.pushCallout(`【第 ${this.endlessWave} 波敌军杀到！】气血恢复 30% · 功勋奖赏`, '#ffe28a', 2.4);
        }
      } else {
        this.endlessWaveTimer = 0;
      }
    } else if (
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
      hitChain: this.hitChain,
      hitChainTimer: this.hitChainTimer,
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
      perfInfo: {
        fps: this.smoothedFps,
        calls: this.lastRenderCalls,
        show: this.gfxSettings.showPerf,
      },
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
      this.voice.onBossEntrance(dep.profile.id, this.buildVoiceContext(), false);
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
    this.voice.onBossEntrance(boss.profile.id, this.buildVoiceContext(), true);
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
    // Note: `cyclone` / `dome` call `spawnMusouDome` which already emits a unified shockwave + sonic ring + spark eruption!
    const fxOrigin = this.playerPos.clone().add(new THREE.Vector3(fx * 3.0, 0, fz * 3.0));
    this.postfx.triggerImpactFlash(info.colorHex, 0.44, 3.8);
    this.siegeFx.spawnDebrisBurst(fxOrigin.x, fxOrigin.y + 0.25, fxOrigin.z, fx, fz, 14, 'rock', 9.2);
    this.siegeFx.damagePropsInRadius(origin.x, origin.z, 7.8, 160, 12.5);
    if (this.physWorld) {
      this.consumePhysicsEvents(this.physWorld.applyHit(origin.x, origin.z, 8.4, 180, fx, fz, true));
    }

    if (info.style === 'wave') {
      this.siegeFx.spawnCrater(fxOrigin.x, fxOrigin.z, 3.6, info.colorHex);
      this.siegeFx.spawnSlamRing(fxOrigin, 7.6, info.colorHex, 0.56);
      // Offset below eye-line so enemy officer silhouette stays heroically readable inside the jade ink surge!
      const slashPos = this.playerPos.clone().add(new THREE.Vector3(fx * 2.8, 0.92, fz * 2.8));
      this.siegeFx.inkFx.spawnSlashBurst(slashPos, fx, fz, 4.3, info.colorHex, 0.16, 0.36);
      this.siegeFx.inkFx.spawnSlashBurst(slashPos, fx, fz, 3.6, info.colorHex, -0.26, 0.30);
      this.siegeFx.spawnShockwaveArc({
        side: 'ally', sourceHeroId: 'player', origin, dirX: fx, dirZ: fz,
        speed: 21, width: 4.4, range: 21, damage: 82, fortDamage: 48, colorHex: info.colorHex, unblockable: true,
      });
    } else if (info.style === 'cyclone') {
      this.siegeFx.spawnCycloneVFX(this.playerPos, 6.4, info.colorHex);
      this.siegeFx.spawnMusouDome(fxOrigin, 6.2, info.colorHex);
    } else if (info.style === 'dash') {
      this.siegeFx.spawnCrater(fxOrigin.x, fxOrigin.z, 3.2, info.colorHex);
      this.siegeFx.spawnSlamRing(fxOrigin, 6.8, info.colorHex, 0.50);
      this.siegeFx.inkFx.spawnSpearStarburst(origin, fx, fz, info.colorHex, 9);
      this.siegeFx.inkFx.spawnAfterimageGhost(this.playerPos, this.playerYaw, info.colorHex, 0.44);
      const a0 = Math.atan2(fx, fz);
      for (const off of [-0.22, 0, 0.22]) {
        this.siegeFx.spawnShockwaveArc({
          side: 'ally', sourceHeroId: 'player', origin, dirX: Math.sin(a0 + off), dirZ: Math.cos(a0 + off),
          speed: 24, width: 2.9, range: 22, damage: 68, fortDamage: 38, colorHex: info.colorHex, unblockable: true,
        });
      }
    } else {
      this.siegeFx.spawnMusouDome(fxOrigin, 7.0, info.colorHex);
      this.siegeFx.inkFx.spawnEarthSpikes(fxOrigin, 4.4, info.colorHex, 8, 'ring');
      this.siegeFx.spawnShockwaveArc({
        side: 'ally', sourceHeroId: 'player', origin, dirX: fx, dirZ: fz,
        speed: 20, width: 4.0, range: 20, damage: 74, fortDamage: 44, colorHex: info.colorHex, unblockable: true,
      });
    }

    const launched = this.army.launchSoldiersInRadius('ally', origin, 7.2, 92, 13.5, 8.8, true);
    if (launched > 0) {
      this.army.applyMoraleWave('foe', -Math.min(10, launched * 0.8), origin, 14);
      const mBlood = Math.min(0.88, 0.32 + launched * 0.12);
      this.fpWeapon?.registerBloodHit(mBlood, { hitFrac: 0.70, isKill: launched >= 2 });
      this.playerAvatarRig?.weapon.registerBloodHit(mBlood, { hitFrac: 0.70, isKill: launched >= 2 });
      if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
    }

    // "发劲破招" — Interrupt enemy generals & smash their Outer Fortitude!
    for (const h of this.foeHeroes) {
      if (!h.alive) continue;
      if (h.pos.distanceTo(origin) <= 6.8) {
        const broke = h.applyMusouInterrupt(88, 78);
        const ip = h.pos.clone().add(new THREE.Vector3(0, 1.3, 0));
        this.fx.spawnSteelSparks(ip, new THREE.Vector3(0, 1, 0), 30, 1.35);
        this.fx.spawnClashRing(ip, true);
        this.siegeFx?.inkFx.spawnParryStarburst(ip, 0xffd25a, 1.85);
        this.postfx.triggerImpactFlash(0xffe092, 0.42, 4.8);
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

    if (skillId === 'leap_slam' || skillId === 'lubu_dismount_meteor') {
      const isMeteor = skillId === 'lubu_dismount_meteor';
      this.siegeFx.spawnCrater(origin.x, origin.z, radius * (isMeteor ? 0.92 : 0.72), colorHex);
      this.siegeFx.spawnSlamRing(origin, radius * (isMeteor ? 1.35 : 1.18), colorHex);
      this.siegeFx.inkFx.spawnEarthSpikes(origin, radius * 0.62, colorHex, isMeteor ? 14 : 9, 'ring');
      if (isMeteor) {
        this.siegeFx.inkFx.spawnFlamePillar(origin, radius * 0.56, colorHex, 0.78);
        this.siegeFx.spawnFirePatch(origin.x, origin.z, 4.6, 8.5);
        this.postfx.triggerImpactFlash(0xff4c24, 0.52, 3.0);
        this.hud.pushCallout('【转阶 · 裂地落鞍】吕布弃马步战，战意暴涨！', '#ff8c66', 2.2);
      }
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.4, origin.z, 0, 0, isMeteor ? 34 : 26, 'rock', isMeteor ? 12.5 : 10.5);
      this.army.launchSoldiersInRadius(hero.side, origin, radius * 1.08, damage * 2.3, 14.2, 9.6, false);
      if (distP < 42) {
        this.audio.playWarDrum(isMeteor ? 3 : 2, 0.62);
        this.audio.playArmorShatter();
        this.shakeAmp = Math.max(this.shakeAmp, Math.max(0.16, (isMeteor ? 0.66 : 0.52) * (1 - distP / 42)));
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
    } else if (skillId === 'crescent_wave' || skillId === 'drag_slash' || skillId === 'dragon_dash' || skillId === 'lubu_gold_trifan') {
      const baseAng = Math.atan2(dirX, dirZ);
      const offsets =
        waveCount >= 5
          ? [-0.54, -0.27, 0, 0.27, 0.54]
          : waveCount >= 3
            ? [-0.36, 0, 0.36]
            : [0];
      if (skillId === 'drag_slash') {
        // Guan Yu iconic Jade-Ink vertical/diagonal drag-blade surge!
        this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, radius * 0.86, colorHex, 0.52, 0.36);
      } else if (skillId === 'lubu_gold_trifan') {
        this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 4.8, 0xff4218, 0.08, 0.38);
        this.postfx.triggerImpactFlash(0xff9a38, 0.38, 4.2);
      }
      for (const off of offsets) {
        this.siegeFx.spawnShockwaveArc({
          side: hero.side,
          sourceHeroId: hero.profile.id,
          origin,
          dirX: Math.sin(baseAng + off),
          dirZ: Math.cos(baseAng + off),
          speed: skillId === 'dragon_dash' ? 22 : skillId === 'lubu_gold_trifan' ? 20.5 : 17.5,
          width: hero.profile.id === 'lubu' ? 4.5 : 3.7,
          range: skillId === 'lubu_gold_trifan' ? 25 : 19,
          damage,
          colorHex,
          vertical: skillId === 'drag_slash',
          unblockable,
        });
      }
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.5, origin.z, dirX, dirZ, 12, 'rock', 6.8);
      this.army.launchSoldiersInRadius(hero.side, origin, radius * 0.88, damage * 1.5, 9.8, 5.6, false);
      if (distP < 36) {
        this.audio.playSteelClash(580, 1.0, true, 0);
        this.shakeAmp = Math.max(this.shakeAmp, skillId === 'lubu_gold_trifan' ? 0.36 : 0.24);
      }
    } else if (skillId === 'thunder_roar' || skillId === 'musou_awaken') {
      this.siegeFx.spawnMusouDome(origin, radius, colorHex);
      if (skillId === 'thunder_roar') {
        // Zhang Fei directional Changban Bridge sonic shockwave cone!
        this.siegeFx.inkFx.spawnRoarCone(origin, dirX, dirZ, radius * 1.15, colorHex);
      } else {
        this.siegeFx.inkFx.spawnEarthSpikes(origin, radius * 0.52, colorHex, 10, 'ring');
        this.postfx.triggerImpactFlash(colorHex, 0.54, 2.8);
      }
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.6, origin.z, 0, 0, 22, 'rock', 9.5);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.8, 14.5, 8.2, false);
      this.army.applyMoraleWave(hero.side === 'ally' ? 'foe' : 'ally', -8, origin, radius + 6);
      if (distP < 42) {
        this.audio.playWarDrum(3, 0.58);
        this.shakeAmp = Math.max(this.shakeAmp, 0.44);
      }
      if (hero.side === 'foe' && distP <= radius * 0.82) {
        const push = this.playerPos.clone().sub(origin).setY(0).normalize();
        this.playerVel.addScaledVector(push, 10.5);
        this.damagePlayer(damage, origin, false, true, hero);
      }
    } else if (skillId === 'cavalry_charge' || skillId === 'lubu_fire_stampede') {
      this.siegeFx.spawnSlamRing(origin, radius * 0.92, colorHex);
      if (ev.igniteTrail) {
        this.siegeFx.spawnFirePatch(origin.x, origin.z, 2.8, 6.2);
        this.siegeFx.inkFx.spawnEmbers(origin.clone().add(new THREE.Vector3(0, 0.5, 0)), 14, colorHex, 5.5);
      }
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.4, origin.z, dirX, dirZ, 12, 'rock', 9.5);
      this.army.launchSoldiersInRadius(hero.side, origin, radius * 1.08, damage * 2.1, 14.2, 6.8, false);
      if (distP < 36) {
        this.audio.playWarDrum(1, 0.44);
        this.audio.playSteelClash(480, 0.9, false, 0);
        this.shakeAmp = Math.max(this.shakeAmp, Math.max(0.12, 0.34 * (1 - distP / 36)));
      }
      if (hero.side === 'foe' && distP <= radius * 0.96) {
        this.damagePlayer(damage, origin, false, skillId === 'lubu_fire_stampede', hero, undefined, true);
      }
    } else if (skillId === 'horse_rear_slam' || skillId === 'earth_triple') {
      this.siegeFx.spawnCrater(origin.x, origin.z, radius * 0.68, colorHex);
      this.siegeFx.spawnSlamRing(origin, radius * 1.15, colorHex);
      if (skillId === 'earth_triple') {
        this.siegeFx.inkFx.spawnEarthSpikes(origin, radius * 0.62, colorHex, 8, 'line', dirX, dirZ);
      }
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
      this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 4.4, colorHex, 0.72, 0.34);
      this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 4.4, colorHex, -0.72, 0.34);
      this.siegeFx.spawnShockwaveArc({
        side: hero.side,
        sourceHeroId: hero.profile.id,
        origin,
        dirX,
        dirZ,
        speed: 23.0,
        width: hero.profile.id === 'lubu' ? 5.2 : 4.2,
        range: 25,
        damage,
        colorHex,
        crossWave: true,
        unblockable: true,
      });
      this.siegeFx.spawnSlamRing(origin, radius, colorHex);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.7, 11.5, 6.2, false);
      if (distP < 42) {
        this.audio.playSteelClash(640, 1.0, true, 0);
        this.audio.playWarDrum(2, 0.5);
        this.shakeAmp = Math.max(this.shakeAmp, 0.36);
      }
    } else if (skillId === 'flurry_thrust' || skillId === 'flash_blink') {
      const yaw = Math.atan2(dirX, dirZ);
      if (skillId === 'flash_blink' && ev.prevOrigin) {
        // Zhang Liao Xiaoyaojin crackling cyan-silver lightning chain + afterimage ghost!
        this.siegeFx.inkFx.spawnLightningChain(ev.prevOrigin, origin, colorHex, 0.30);
        this.siegeFx.inkFx.spawnAfterimageGhost(ev.prevOrigin.clone().setY(hero.pos.y), yaw, colorHex);
        this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 3.4, colorHex, (ev.stepIndex ?? 0) % 2 === 0 ? 0.35 : -0.35, 0.26);
      } else {
        // Zhao Yun / Ma Chao / Wen Chou piercing dragon spear starburst rays!
        this.siegeFx.inkFx.spawnSpearStarburst(origin, dirX, dirZ, colorHex, 7);
      }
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
    } else if (skillId === 'lubu_bow_volley') {
      // 辕门射戟: rapid 3-arrow fiery spread aimed with slight fan (parryable with [E]!)
      const baseAng = Math.atan2(dirX, dirZ);
      const fan = ((ev.stepIndex ?? 2) - 2) * 0.085;
      this.siegeFx.spawnFlamingArrow({
        side: hero.side,
        sourceHeroId: hero.profile.id,
        origin,
        dirX: Math.sin(baseAng + fan),
        dirZ: Math.cos(baseAng + fan),
        speed: 31,
        range: 38,
        damage,
        colorHex,
      });
      if (distP < 42) this.audio.playSteelClash(920, 0.55, false, 0);
    } else if (skillId === 'lubu_halberd_triad') {
      const step = ev.stepIndex ?? 0;
      const roll = step === 0 ? 0.18 : step === 1 ? -0.34 : 1.48;
      this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, step === 2 ? 4.8 : 3.9, colorHex, roll, step === 2 ? 0.36 : 0.26);
      if (step === 2) {
        this.siegeFx.spawnCrater(origin.x, origin.z, 2.8, colorHex);
        this.siegeFx.spawnSlamRing(origin, radius * 1.12, colorHex);
        this.siegeFx.inkFx.spawnEarthSpikes(origin, 2.6, colorHex, 6, 'line', dirX, dirZ);
      }
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.5, 10.5, 5.5, false);
      if (distP < 32) {
        this.audio.playSteelClash(step === 2 ? 460 : 620, 0.95, step === 2, 0);
        this.shakeAmp = Math.max(this.shakeAmp, step === 2 ? 0.34 : 0.18);
      }
      if (hero.side === 'foe' && distP <= radius * 0.92) {
        this.damagePlayer(damage, origin, false, false, hero);
      }
    } else if (skillId === 'lubu_flame_impale') {
      this.siegeFx.inkFx.spawnSpearStarburst(origin, dirX, dirZ, 0xff3610, 9);
      this.siegeFx.inkFx.spawnFlamePillar(origin, 2.6, 0xff2e10, 0.56);
      this.siegeFx.spawnFirePatch(origin.x, origin.z, 3.2, 7.5);
      this.postfx.triggerImpactFlash(0xff4018, 0.35, 4.5);
      this.hud.pushCallout('【魔神燃戟！】方天画戟烈焰附魔 18s（完美弹反 / [Z] 可熄灭！）', '#ff9058', 2.0);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 2.0, 13.5, 7.2, false);
      if (distP < 36) {
        this.audio.playWarDrum(2, 0.55);
        this.shakeAmp = Math.max(this.shakeAmp, 0.36);
      }
      if (hero.side === 'foe' && distP <= radius * 0.96) {
        this.damagePlayer(damage, origin, false, true, hero);
      }
    } else if (skillId === 'lubu_whistle_hare') {
      // Summon blazing spectral Red Hare down the battlefield corridor dropping live fire patches!
      this.siegeFx.inkFx.spawnPhantomRedHare({
        origin,
        dirX,
        dirZ,
        speed: 26,
        range: 36,
        onTrail: (tx, tz) => {
          this.siegeFx?.spawnFirePatch(tx, tz, 2.4, 6.2);
        },
        onTickHit: (hx, hz, dx, dz, hitAlready) => {
          this.army?.launchSoldiersInRadius(hero.side, new THREE.Vector3(hx, origin.y, hz), 3.6, damage * 1.6, 14.5, 7.8, false);
          if (!hitAlready && hero.side === 'foe' && Math.hypot(this.playerPos.x - hx, this.playerPos.z - hz) <= 3.1) {
            this.playerVel.x += dx * 10;
            this.playerVel.z += dz * 10;
            this.damagePlayer(damage, new THREE.Vector3(hx, origin.y, hz), false, true, hero);
            return true;
          }
          return hitAlready;
        },
      });
      if (distP < 48) {
        this.audio.playBattleHorn(145, 0.9);
        this.audio.playWarDrum(2, 0.52);
        this.shakeAmp = Math.max(this.shakeAmp, 0.32);
      }
    } else if (skillId === 'lubu_wushuang_flurry') {
      const yaw = Math.atan2(dirX, dirZ);
      const step = ev.stepIndex ?? 0;
      if (ev.prevOrigin) {
        this.siegeFx.inkFx.spawnLightningChain(ev.prevOrigin, origin, 0xff3418, 0.30);
        this.siegeFx.inkFx.spawnAfterimageGhost(ev.prevOrigin.clone().setY(hero.pos.y), yaw, 0xff2614);
      }
      if (ev.crossWave) {
        this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 5.4, 0xff2010, 0.72, 0.42);
        this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 5.4, 0xff2010, -0.72, 0.42);
        this.siegeFx.spawnShockwaveArc({
          side: hero.side,
          sourceHeroId: hero.profile.id,
          origin,
          dirX,
          dirZ,
          speed: 24,
          width: 5.8,
          range: 28,
          damage,
          colorHex: 0xff2010,
          crossWave: true,
          unblockable: true,
        });
        this.postfx.triggerImpactFlash(0xff2c14, 0.46, 3.8);
      } else {
        this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 3.9, 0xff2e14, step % 2 === 0 ? 0.62 : -0.62, 0.26);
        if (hero.side === 'foe' && distP <= radius * 0.9) {
          this.damagePlayer(damage, origin, false, false, hero);
        }
      }
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.6, 11.5, 6.2, false);
      if (distP < 36) {
        this.audio.playSteelClash(ev.crossWave ? 420 : 680, 0.95, !!ev.crossWave, 0);
        this.shakeAmp = Math.max(this.shakeAmp, ev.crossWave ? 0.42 : 0.16);
      }
    } else if (skillId === 'lubu_apocalypse_rings') {
      const idx = ev.stepIndex ?? 1;
      this.siegeFx.spawnExpandingHazardRing({
        side: hero.side,
        sourceHeroId: hero.profile.id,
        origin,
        maxRadius: 21.0,
        speed: 12.5 + idx * 1.5,
        damage,
        colorHex,
      });
      this.siegeFx.inkFx.spawnFlamePillar(origin, 2.8 + idx * 0.5, colorHex, 0.58);
      this.postfx.triggerImpactFlash(colorHex, 0.40, 3.5);
      this.army.launchSoldiersInRadius(hero.side, origin, 8.0 + idx * 2.5, damage * 1.6, 13.5, 7.2, false);
      if (distP < 48) {
        this.audio.playWarDrum(3, 0.6);
        this.shakeAmp = Math.max(this.shakeAmp, 0.44);
      }
    } else if (skillId === 'lubu_heaven_split') {
      // 力劈华山：一记自天而降的戟劈，地面留下裂痕 + 岩刺 + 尘土环
      this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 6.2, 0xff2a12, 0.06, 0.34);
      this.siegeFx.spawnCrater(origin.x, origin.z, 3.0, colorHex);
      this.siegeFx.inkFx.spawnEarthSpikes(origin, 3.4, colorHex, 8, 'line', dirX, dirZ);
      this.siegeFx.inkFx.spawnDustRing(origin, 5.4, 0xffb083, 6, true);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 2.0, 12.8, 7.0, false);
      if (distP < 40) {
        this.audio.playSteelClash(360, 1.0, true, 0);
        this.audio.playArmorShatter();
        this.shakeAmp = Math.max(this.shakeAmp, 0.4 * (1 - distP / 44));
      }
      if (hero.side === 'foe' && distP <= radius * 0.95) this.damagePlayer(damage, origin, false, false, hero);
    } else if (skillId === 'lubu_soul_rend') {
      // 鬼神裂魂：三道会拐弯追人的裂波，逐道加宽
      const step = ev.stepIndex ?? 0;
      this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 4.4 + step * 0.5, colorHex, step === 1 ? -0.5 : 0.5, 0.3);
      this.siegeFx.spawnShockwaveArc({
        side: hero.side,
        sourceHeroId: hero.profile.id,
        origin,
        dirX,
        dirZ,
        speed: 21 + step * 2.5,
        width: 4.2,
        range: 26,
        damage,
        colorHex,
        unblockable: step === 2,
      });
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.6, origin.z, dirX, dirZ, 12, 'rock', 8.4);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.4, 10.5, 6.0, false);
      if (distP < 34) {
        this.audio.playSteelClash(700 + step * 80, 0.9, false, 0);
        this.shakeAmp = Math.max(this.shakeAmp, 0.2);
      }
    } else if (skillId === 'lubu_crimson_eclipse') {
      // 赤日蚀天：依次向外炸开的五圈焚地，中心一柱黑红炎柱
      const step = ev.stepIndex ?? 0;
      this.siegeFx.spawnExpandingHazardRing({
        side: hero.side,
        sourceHeroId: hero.profile.id,
        origin,
        maxRadius: 6.0 + step * 1.2,
        speed: 13.5,
        damage,
        colorHex,
      });
      this.siegeFx.inkFx.spawnFlamePillar(origin, 2.2 + step * 0.35, colorHex, 0.44);
      this.siegeFx.spawnFirePatch(origin.x, origin.z, 2.8, 6.5);
      this.siegeFx.inkFx.spawnEmbers(origin, 16, 0xff5a1e, 5.4, 5.2, 1.4);
      if (step === 2) this.postfx.triggerImpactFlash(0xff3a10, 0.44, 3.2);
      this.army.launchSoldiersInRadius(hero.side, origin, 4.6 + step, damage * 1.3, 12.5, 6.6, false);
      if (distP < 44) {
        this.audio.playWarDrum(2, 0.55);
        this.shakeAmp = Math.max(this.shakeAmp, 0.3);
      }
    } else if (skillId === 'huaxiong_axe_wall') {
      // 西凉斧墙：三段越劈越宽的横斧，末段碎地
      const step = ev.stepIndex ?? 0;
      this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 3.6 + step * 0.9, colorHex, step % 2 === 0 ? -0.4 : 0.4, 0.28);
      if (step === 2) {
        this.siegeFx.spawnCrater(origin.x, origin.z, 2.4, colorHex);
        this.siegeFx.spawnSlamRing(origin, radius * 1.05, colorHex);
      }
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.8, origin.z, dirX, dirZ, 10, 'rock', 7.6);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.5, 10.0, 5.4, false);
      if (distP < 30) {
        this.audio.playSteelClash(step === 2 ? 420 : 560, 0.92, step === 2, 0);
        this.shakeAmp = Math.max(this.shakeAmp, step === 2 ? 0.3 : 0.16);
      }
      if (hero.side === 'foe' && distP <= radius * 0.92) this.damagePlayer(damage, origin, false, false, hero);
    } else if (skillId === 'huaxiong_ember_cleave') {
      // 烈焰横劈：扇形三道火浪铺出焦土
      const baseAng = Math.atan2(dirX, dirZ);
      for (const off of [-0.42, 0, 0.42]) {
        this.siegeFx.spawnShockwaveArc({
          side: hero.side,
          sourceHeroId: hero.profile.id,
          origin,
          dirX: Math.sin(baseAng + off),
          dirZ: Math.cos(baseAng + off),
          speed: 18,
          width: 3.6,
          range: 20,
          damage,
          colorHex,
          unblockable: true,
        });
      }
      this.siegeFx.spawnFirePatch(origin.x, origin.z, 3.4, 7.6);
      this.siegeFx.inkFx.spawnFlamePillar(origin, 2.4, colorHex, 0.5);
      this.postfx.triggerImpactFlash(0xff5a18, 0.3, 4.0);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 1.5, 11.0, 5.8, false);
      if (distP < 36) {
        this.audio.playSteelClash(520, 1.0, true, 0);
        this.shakeAmp = Math.max(this.shakeAmp, 0.28);
      }
      if (hero.side === 'foe' && distP <= radius * 0.94) this.damagePlayer(damage, origin, false, true, hero);
    } else if (skillId === 'huaxiong_tiger_slaughter') {
      // 熊虎屠阵：环身四刀，末式一记大横扫
      const step = ev.stepIndex ?? 0;
      const finisher = step >= 4;
      this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, finisher ? 5.6 : 3.9, colorHex, finisher ? 0.1 : step * 0.5, finisher ? 0.34 : 0.22);
      if (finisher) {
        this.siegeFx.spawnSlamRing(origin, radius * 1.15, colorHex);
        this.siegeFx.inkFx.spawnDustRing(origin, 5.0, 0xffb083, 5, true);
        this.postfx.triggerImpactFlash(0xff6a24, 0.26, 4.4);
      }
      this.army.launchSoldiersInRadius(hero.side, origin, finisher ? radius * 1.1 : 4.0, damage * 1.4, 11.0, 6.0, false);
      if (distP < 32) {
        this.audio.playSteelClash(finisher ? 430 : 660, 0.9, finisher, 0);
        this.shakeAmp = Math.max(this.shakeAmp, finisher ? 0.3 : 0.14);
      }
      if (hero.side === 'foe' && distP <= (finisher ? radius : 4.0) * 0.94) {
        if (!finisher && this.isCrouched) {
          this.bravery = Math.min(100, this.bravery + 6);
        } else {
          this.damagePlayer(damage, origin, false, finisher, hero);
        }
      }
    } else if (skillId === 'xuchu_shoulder_ram') {
      this.siegeFx.spawnSlamRing(origin, radius * 1.15, colorHex);
      this.siegeFx.inkFx.spawnEarthSpikes(origin, 2.8, colorHex, 7, 'line', dirX, dirZ);
      this.siegeFx.spawnDebrisBurst(origin.x, origin.y + 0.6, origin.z, dirX, dirZ, 22, 'rock', 11.5);
      this.army.launchSoldiersInRadius(hero.side, origin, radius * 1.1, damage * 2.2, 15.5, 8.8, false);
      if (distP < 36) {
        this.audio.playWarDrum(2, 0.6);
        this.audio.playArmorShatter();
        this.shakeAmp = Math.max(this.shakeAmp, 0.42);
      }
      if (hero.side === 'foe' && distP <= radius) {
        const push = this.playerPos.clone().sub(origin).setY(0).normalize();
        this.playerVel.addScaledVector(push, 12.5);
        this.damagePlayer(damage, origin, false, true, hero);
      }
    } else if (skillId === 'xiahoudun_vengeance') {
      this.siegeFx.inkFx.spawnSlashBurst(origin, dirX, dirZ, 5.0, 0x4ca2ff, 0.14, 0.42);
      this.siegeFx.spawnShockwaveArc({
        side: hero.side,
        sourceHeroId: hero.profile.id,
        origin,
        dirX,
        dirZ,
        speed: 22.0,
        width: 4.8,
        range: 20,
        damage,
        colorHex: 0x4ca2ff,
        unblockable: true,
      });
      this.siegeFx.spawnSlamRing(origin, radius * 1.08, 0x4ca2ff);
      this.postfx.triggerImpactFlash(0x58a8ff, 0.34, 4.5);
      this.army.launchSoldiersInRadius(hero.side, origin, radius, damage * 2.0, 12.5, 6.2, false);
      if (distP < 36) {
        this.audio.playSteelClash(510, 1.0, true, 0);
        this.shakeAmp = Math.max(this.shakeAmp, 0.38);
      }
      if (hero.side === 'foe' && distP <= radius * 0.96) {
        this.damagePlayer(damage, origin, false, true, hero);
      }
    }
  }

  private updateNonPlayCamera(dt: number): void {
    this.hideDuelOverlays();
    if (this.qaCamOverride) {
      this.camera.position.copy(this.qaCamOverride.pos);
      this.camera.lookAt(this.qaCamOverride.look);
    } else if (this.mode === 'title') {
      if (this.playerAvatarRig) this.playerAvatarRig.root.visible = false;
      // Sweeping heroic rule-of-thirds framing: left side holds crisp calligraphy, right-center frames Guan Yu & Lu Bu under towering Hulao Gate!
      const sway = Math.sin(this.simTime * 0.22) * 1.1;
      this.camera.position.set(-2.35 + sway, 2.28, -8.4);
      this.camera.lookAt(-1.45, 2.05, -24.0);
      this.battlefield?.updateSunTarget(-1.5, -36.0, 0, -1);
    } else if (this.mode === 'council') {
      // Live 3D showcase of the PLAYER'S OWN SELECTED HERO & EQUIPPED WEAPON (instant live-swap when picking
      // 张飞 / 吕布 / 赵云 / 关羽 or ANY of the 62 weapons — never stuck showing NPC Guan Yu!).
      const orbit = Math.sin(this.simTime * 0.35) * 0.28;
      const anchor = this.allyHeroes[0] ?? this.foeHeroes[0];
      const hx = 0;
      const hz = anchor ? anchor.pos.z + 4.8 : -11.5;
      const hy = this.battlefield ? this.battlefield.heightAt(hx, hz) : 0;
      if (this.playerAvatarRig) {
        const rig = this.playerAvatarRig;
        rig.root.visible = true;
        rig.root.position.set(hx, hy, hz);
        rig.root.rotation.set(0, 0.22 + Math.sin(this.simTime * 0.45) * 0.06, 0);
        // Relaxed heroic standing posture displaying the equipped weapon prominently across the torso/side!
        rig.torsoPivot.rotation.set(Math.sin(this.simTime * 1.4) * 0.015, -0.06, 0);
        rig.headPivot.rotation.set(-0.02, 0.08 + Math.sin(this.simTime * 0.7) * 0.04, 0);
        rig.rShoulder.rotation.set(-0.28, -0.06, -0.22);
        rig.rElbow.rotation.set(-0.62, 0.14, 0.08);
        rig.lShoulder.rotation.set(0.08, 0.04, 0.22);
        rig.lElbow.rotation.set(-0.28, 0, -0.10);
        rig.rHip.rotation.set(-0.04, -0.08, -0.04);
        rig.lHip.rotation.set(0.05, 0.08, 0.04);
        rig.rKnee.rotation.set(0.06, 0, 0);
        rig.lKnee.rotation.set(0.06, 0, 0);
        rig.animateSecondary(this.simTime, 0.35, 0);
      }
      this.camera.position.set(hx + Math.sin(orbit + 0.18) * 4.45, hy + 1.66, hz + Math.cos(orbit + 0.18) * 4.45);
      this.camera.lookAt(hx + 0.04, hy + 1.40, hz - 0.15);
      this.battlefield?.updateSunTarget(hx, hz - 12.0, 0, -1);
    } else if (this.mode === 'planning') {
      if (this.playerAvatarRig) this.playerAvatarRig.root.visible = false;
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
      this.battlefield?.updateSunTarget(this.planCamTarget.x, this.planCamTarget.z, 0, 0);
    }

    const dummyObs = { pos: this.playerPos, stanceX: 0, stanceY: 0, speed: 0, isThrusting: false, isSwingingHorizontal: false };
    for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
      h.update(this.simTime, dt, dummyObs, null, null, false, false);
    }
  }

  // V10.6 「卡死」防线: one thrown exception inside a frame used to abort the rest of that frame — including
  // the render — and because the offending state never changed, it threw again on the very next frame, forever.
  // The player saw a frozen picture plus an endless console flood. Now a frame error is contained: the loop
  // keeps running, the render still happens, and the fault is reported once per state instead of per frame.
  private frameFaultCount = 0;
  private frameFaultKey = '';
  private frameFaultAt = 0;

  private noteFrameFault(stage: string, err: unknown): void {
    this.frameFaultCount++;
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const key = `${stage}|${msg}`;
    const now = performance.now();
    if (key !== this.frameFaultKey || now - this.frameFaultAt > 4000) {
      this.frameFaultKey = key;
      this.frameFaultAt = now;
      // One readable report instead of thousands of identical stack traces.
      console.error(`[frame-fault] ${stage} #${this.frameFaultCount} ${msg}`);
      this.hud.pushCallout('【已拦截异常】游戏继续运行 · 按 F12 可看详情', '#ffb27a', 1.6);
    }
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    if (this.contextLost) return;
    try {
      this.stepFrame();
    } catch (err) {
      // Contain the fault, then still draw whatever state we have so the picture never hard-freezes.
      this.noteFrameFault('stepFrame', err);
      if (!this.qaFreezeRaf) {
        try { this.postfx.render(1 / 60); } catch { /* keep the loop alive no matter what */ }
      }
    }
  };

  private stepFrame(): void {
    if (this.contextLost) return;
    const now = performance.now();
    const rawDt = Math.min(0.05, (now - this.lastNow) / 1000);
    const unclampedDt = (now - this.lastNow) / 1000;
    this.lastNow = now;
    if (unclampedDt > 0.001 && unclampedDt < 1.5) {
      const instFps = Math.min(240, 1 / unclampedDt);
      this.smoothedFps = this.smoothedFps * 0.9 + instFps * 0.1;
    }
    // A long hitch during live combat is almost always a one-off shader program compile (the first time a
    // brand-new officer skill or armour-damage material is drawn). Say so instead of letting it read as a
    // freeze, and keep playing — the sim simply takes a catch-up step.
    if (unclampedDt > 0.85 && this.mode === 'playing' && !this.qaFreezeRaf) {
      this.hud.pushCallout('【着色器编译】新招式首次登场 · 一瞬间卡顿属正常，请继续！', '#ffcf8a', 2.2);
    }
    this.simTime += rawDt;

    const curMood = BATTLE_DEFS[this.battleId].mood;

    // ═══ v9.8 BETA: 2.39:1 KUROSAWA 「孤刃一闪 · Standoff Duel」 PATH ═══
    if (this.standoff?.active) {
      if (this.qaFreezeRaf) return;
      this.battlefield?.update(this.simTime, rawDt * 0.45, this.camera.position.x, this.camera.position.z);
      const soFlash = this.weather?.update(rawDt * 0.5, this.simTime, this.camera.position.x, this.camera.position.y, this.camera.position.z, 0.25, this.comfortMode) ?? 0;
      if (soFlash > 0.01) this.battlefield?.setSkyFlash(soFlash * (this.comfortMode ? 0.4 : 0.9));
      this.standoff.update(rawDt);
      this.audio.stepAmbientBed(rawDt, curMood, true, 0.22, true);
      this.audio.stepBattleMusic(rawDt, this.siegeAct, false, true);
      this.postfx.render(rawDt);
      return;
    }

    // ═══ AAA 100% TIME-FREEZE 3D EXECUTION CINEMATIC PATH ═══
    if (this.execDirector?.active) {
      if (this.qaFreezeRaf) return;
      this.execDirector.update(rawDt);
      this.syncMobileHud();
      this.audio.stepAmbientBed(rawDt, curMood, true, 0.15, true);
      this.audio.stepBattleMusic(rawDt, this.siegeAct, this.mode === 'playing', true);
      this.postfx.render(rawDt);
      return;
    }

    if (this.onboardPillTimer > 0 && this.mode === 'playing' && !this.battleIntro?.active) {
      this.onboardPillTimer -= rawDt;
      if (this.onboardPillTimer <= 0) this.dismissOnboardPill();
    }

    const focusX = this.mode === 'playing' ? this.playerPos.x : this.camera.position.x;
    const focusZ = this.mode === 'playing' ? this.playerPos.z : this.camera.position.z;
    this.battlefield?.update(this.simTime, rawDt, focusX, focusZ);
    this.fx.update(rawDt);
    this.blood.update(rawDt);
    this.postfx.setAutoTuneActive(this.mode === 'playing' && !this.battleIntro?.active);

    if (this.mode === 'playing' && this.battleIntro?.active) {
      if (!this.qaFreezeRaf) {
        this.battleIntro.update(rawDt);
        const biFlash = this.weather?.update(rawDt, this.simTime, this.camera.position.x, this.camera.position.y, this.camera.position.z, 0.35, this.comfortMode) ?? 0;
        if (biFlash > 0.01) this.battlefield?.setSkyFlash(biFlash * (this.comfortMode ? 0.4 : 0.95));
      }
      this.audio.stepAmbientBed(rawDt, curMood, true, 0.48, false);
      this.audio.stepBattleMusic(rawDt, this.siegeAct, true, true);
    } else if (this.mode === 'playing') {
      if (this.qaFreezeRaf) return;
      this.stepGameplay(rawDt);
      this.syncMobileHud();
      this.audio.stepAmbientBed(rawDt, curMood, true, this.isDueling ? 0.55 : 0.40, this.clashActive);
      this.audio.stepBattleMusic(rawDt, this.siegeAct, true, false);
      if (this.qaCamOverride) {
        this.camera.position.copy(this.qaCamOverride.pos);
        this.camera.lookAt(this.qaCamOverride.look);
      }
    } else {
      this.syncMobileHud();
      this.audio.stepAmbientBed(rawDt, curMood, true, 0.25, this.mode === 'outcome');
      if (this.mode === 'outcome') this.voice.tickPlayback(rawDt);
      this.updateNonPlayCamera(rawDt);
    }

    if (this.showcaseGroup.visible && this.showcaseWeapon) {
      this.showcaseWeapon.root.rotation.y += rawDt * 1.15;
      this.showcaseWeapon.update(this.simTime, rawDt, 4.0);
      // Reuse clashFlashLight to illuminate the Armory preview weapon without adding a PointLight
      this.camera.updateMatrixWorld(false);
      this.tmpShowcasePos.set(0.32, 0.85, -0.75).applyMatrix4(this.camera.matrixWorld);
      this.clashFlashLight.color.setHex(0xffe1a8);
      this.clashFlashLight.position.copy(this.tmpShowcasePos);
      this.clashFlashLight.intensity = 4.6;
    }

    // Always allow QA to pause idle RAF rendering during instant single-frame screenshot inspection
    if (this.qaFreezeRaf) return;
    // Tell the adaptive controller how much of the frame was spent building/submitting draw calls.
    // That split is what lets it decide between "trim pixels" and "trim draw calls".
    const submitT0 = performance.now();
    this.postfx.render(rawDt);
    this.postfx.reportSubmitTime(performance.now() - submitT0);
    this.hud.setWarmupToast(false);
    this.lastRenderCalls = this.renderer.info.render.calls;
    this.statsAccum += rawDt;
    if (this.statsAccum >= 0.35) {
      this.statsAccum = 0;
      if (this.hud.gfxOpen) this.refreshGfxLiveStats();
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // V10.0 · 划锋搓招 (Arcade 9-Dot Blade-Gesture Secret Arts) RUNTIME WIRING
  // ═══════════════════════════════════════════════════════════════════════
  // PC mouse (pointer-lock OR iframe hover) & mobile touch feed the SAME virtual
  // 3×3 constellation. Deliberate multi-axis strokes prime a hidden martial art;
  // `[Y]` / bottom-edge pill / LMB+RMB double tap releases it. Every VFX reuses the
  // pooled sumi-e ink-flame shader bank -> 0 runtime shader recompiles, 0 GC churn.

  private initGestureArtsUI(): void {
    this.gesturePadEl = document.getElementById('hud-gesture-pad');
    this.gestureReleaseEl = document.getElementById('hud-gesture-release');
    const cvs = document.getElementById('gesture-pad-canvas') as HTMLCanvasElement | null;
    this.gesturePadCtx = cvs ? cvs.getContext('2d') : null;

    document.getElementById('btn-hud-gesture')?.addEventListener('click', () => {
      this.audio.unlock();
      this.setGestureCodexOpen(!this.gestureCodexOpen);
    });
    document.getElementById('btn-gc-close')?.addEventListener('click', () => this.setGestureCodexOpen(false));
    document.getElementById('gesture-codex')?.addEventListener('pointerdown', (e) => {
      if (e.target === e.currentTarget) this.setGestureCodexOpen(false);
    });
    document.getElementById('btn-gc-mode')?.addEventListener('click', () => {
      this.gestureRec.autoCastOnMatch = !this.gestureRec.autoCastOnMatch;
      this.refreshGestureCodexControls();
      this.hud.pushCallout(
        this.gestureRec.autoCastOnMatch ? '【绝学】划成即放（轨迹一成势立刻出招）' : '【绝学】成势后 [Y] / 点按释放',
        '#9be8ff',
        1.0
      );
    });
    document.getElementById('btn-gc-pad')?.addEventListener('click', () => {
      this.gesturePadVisible = !this.gesturePadVisible;
      this.applyGesturePadVisibility();
      this.refreshGestureCodexControls();
    });
    this.gestureReleaseEl?.addEventListener('click', () => this.tryReleasePrimedGestureArt());

    // Direct physical dragging INSIDE the tiny corner pad (mobile-friendly alternative to sweeping the screen!)
    if (this.gesturePadEl) {
      const pad = this.gesturePadEl;
      const toNorm = (ev: PointerEvent): [number, number] => {
        const r = pad.getBoundingClientRect();
        const nx = ((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
        const ny = -(((ev.clientY - r.top) / Math.max(1, r.height)) * 2 - 1);
        return [THREE.MathUtils.clamp(nx, -1.02, 1.02), THREE.MathUtils.clamp(ny, -1.02, 1.02)];
      };
      pad.addEventListener('pointerdown', (ev) => {
        if (this.mode !== 'playing') return;
        ev.preventDefault();
        ev.stopPropagation();
        this.gestureDirectDragging = true;
        pad.setPointerCapture?.(ev.pointerId);
        this.gestureRec.clearTrail();
        this.gestureRec.beginStroke(false);
        const [nx, ny] = toNorm(ev);
        const m = this.gestureRec.feedAbsoluteNodePos(nx, ny, 1 / 60, this.avatarHeroId);
        if (m) this.primeGestureArt(m);
      });
      pad.addEventListener('pointermove', (ev) => {
        if (!this.gestureDirectDragging) return;
        ev.preventDefault();
        ev.stopPropagation();
        const [nx, ny] = toNorm(ev);
        const m = this.gestureRec.feedAbsoluteNodePos(nx, ny, 1 / 60, this.avatarHeroId);
        if (m) this.primeGestureArt(m);
      });
      const endDrag = (ev: PointerEvent) => {
        if (!this.gestureDirectDragging) return;
        this.gestureDirectDragging = false;
        pad.releasePointerCapture?.(ev.pointerId);
        this.gestureRec.endStroke();
      };
      pad.addEventListener('pointerup', endDrag);
      pad.addEventListener('pointercancel', endDrag);
      pad.addEventListener('pointerleave', endDrag);
    }

    this.refreshGestureHeroChips();
    this.refreshGestureCodexControls();
    this.applyGesturePadVisibility();
    this.accentGestureUiForHero();
  }

  /** Re-tint every gesture UI accent when the player switches generals. */
  private accentGestureUiForHero(): void {
    const arts = getHeroGestureArts(this.avatarHeroId);
    const hex = arts ? arts[0].colorHex : 0x1eb8ff;
    this.fpAuraColorHex = hex;
    const cssHex = `#${hex.toString(16).padStart(6, '0')}`;
    this.gesturePadEl?.style.setProperty('--gp-accent', cssHex);
    this.gestureReleaseEl?.style.setProperty('--gr-accent', cssHex);
    if (this.fpAuraMat) {
      const ramp = deriveElementRamp(hex);
      (this.fpAuraMat.uniforms.uMid.value as THREE.Color).copy(ramp.mid);
      (this.fpAuraMat.uniforms.uHot.value as THREE.Color).copy(ramp.hot);
      (this.fpAuraMat.uniforms.uCore.value as THREE.Color).copy(ramp.core);
    }
  }

  private applyGesturePadVisibility(): void {
    this.gesturePadEl?.classList.toggle('hidden', !this.gesturePadVisible);
  }

  private setGestureCodexOpen(open: boolean): void {
    if (this.gestureCodexOpen === open) return;
    this.gestureCodexOpen = open;
    document.getElementById('gesture-codex')?.classList.toggle('hidden', !open);
    if (open) {
      this.exitPointerLock();
      this.gestureRec.clearTrail();
      this.renderGestureCodex();
      this.audio.playGestureReady(0);
    }
  }

  private refreshGestureCodexControls(): void {
    const modeBtn = document.getElementById('btn-gc-mode');
    if (modeBtn) modeBtn.textContent = this.gestureRec.autoCastOnMatch ? '释放方式：划成即放' : '释放方式：成势后 [Y]/点按';
    const padBtn = document.getElementById('btn-gc-pad');
    if (padBtn) padBtn.textContent = `角落轨迹盘：${this.gesturePadVisible ? '开启' : '关闭'}`;
  }

  private refreshGestureHeroChips(): void {
    const wrap = document.getElementById('gc-hero-chips');
    if (!wrap) return;
    const html: string[] = [];
    for (const heroId of Object.keys(HERO_GESTURE_ARTS)) {
      const hp = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[heroId];
      if (!hp) continue;
      const on = heroId === this.avatarHeroId;
      html.push(
        `<button type="button" class="gc-chip${on ? ' active' : ''}" data-gc-hero="${heroId}"` +
          ` title="${hp.nameZh} · ${hp.titleZh}">${hp.nameZh}</button>`
      );
    }
    wrap.innerHTML = html.join('');
    wrap.querySelectorAll<HTMLButtonElement>('[data-gc-hero]').forEach((btn) => {
      btn.addEventListener('click', () => this.applyGestureHeroSwitch(btn.dataset.gcHero ?? ''));
    });
  }

  private renderGestureCodex(): void {
    const title = document.getElementById('gc-title');
    const cards = document.getElementById('gc-cards');
    if (!cards) return;
    const hp = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[this.avatarHeroId];
    if (title) title.textContent = `划锋绝学谱 · ${hp?.nameZh ?? this.avatarHeroId}`;
    const arts = getHeroGestureArts(this.avatarHeroId);
    this.refreshGestureHeroChips();
    this.refreshGestureCodexControls();
    if (!arts) {
      cards.innerHTML = '<div class="gc-empty">此武将暂无划锋绝学（仅全配音 7 将 + 高人气 4 将开放）</div>';
      return;
    }
    let html = '';
    for (const art of arts) {
      const cssHex = `#${art.colorHex.toString(16).padStart(6, '0')}`;
      const cd = this.gestureCooldowns[art.slot];
      const modeZh = art.controlMode === 'camera_only' ? '锁定兵器 · 自由转视角' : '自动连刺 · 可微调枪口';
      html += `<div class="gc-card">
        <div class="gc-svg-wrap">${buildGesturePatternSVG(art.nodes, art.colorHex, 68)}</div>
        <div class="gc-card-body">
          <div class="gc-card-title">${art.nameZh}<span style="color:${cssHex};font-size:11px;margin-left:6px">斗气 ${art.braveryCost}</span></div>
          <div class="gc-card-pattern" style="color:${cssHex}">${art.patternLabelZh}</div>
          <div class="gc-card-meta">${modeZh} · ${art.durationSec.toFixed(1)}s · 冷却 ${art.cooldownSec}s${cd > 0 ? ` · 剩余 ${cd.toFixed(1)}s` : ''}</div>
          <div class="gc-card-desc">${art.descZh}</div>
        </div>
      </div>`;
    }
    cards.innerHTML = html;
  }

  private applyGestureHeroSwitch(heroId: string): void {
    const hp = (HERO_PROFILES as Record<string, typeof HERO_PROFILES.guanyu>)[heroId];
    if (!hp || this.avatarHeroId === heroId) return;
    this.audio.unlock();
    this.voice.unlock();
    this.avatarHeroId = heroId;
    if (hp.weapon in WEAPON_SPECS) {
      this.weaponId = hp.weapon;
      this.customSwordsmithId = undefined;
      this.customWeaponOverride = false;
      this.equipPlayerWeapon(this.weaponId, undefined, false);
    }
    this.rebuildPlayerArmAndAvatar();
    this.accentGestureUiForHero();
    this.hud.renderHeroVoiceSelectors(this.avatarHeroId);
    this.hud.syncLoadoutState(this.weaponId, this.customSwordsmithId, this.avatarHeroId, this.shieldStyle, this.thirdPerson, this.horseId, this.ougiStylePref);
    this.clearPrimedGestureArt();
    this.gestureRec.clearTrail();
    // Fresh general, fresh 绝学: each hero's two arts come off cooldown immediately on switch
    this.gestureCooldowns[0] = 0;
    this.gestureCooldowns[1] = 0;
    this.renderGestureCodex();
    this.audio.playWarDrum(1, 0.22);
    this.hud.pushCallout(`【试招】已切换 ${hp.nameZh} · 划锋绝学就绪（[I] 看轨迹）`, '#9be8ff', 1.2);
  }

  /** Feeds relative pointer/touch deltas from EVERY input path into the recognizer. */
  private feedBladeGestureDelta(dx: number, dy: number, dt: number, sens: number, explicitActive: boolean): void {
    if (this.mode !== 'playing' || this.gestureCodexOpen || this.activeGesture) return;
    const matched = this.gestureRec.feedDelta(dx, dy, dt, this.avatarHeroId, sens, explicitActive);
    if (matched) this.primeGestureArt(matched);
  }

  private primeGestureArt(art: GestureArtDef): void {
    if (this.activeGesture) return;
    if (this.gestureCooldowns[art.slot] > 0) {
      if (this.gestureLowBraveryHintCd <= 0) {
        this.gestureLowBraveryHintCd = 1.1;
        this.hud.pushCallout(`【${art.nameZh}】尚在收势 (${this.gestureCooldowns[art.slot].toFixed(1)}s)`, '#c9b48a', 0.75);
      }
      return;
    }
    if (this.bravery < art.braveryCost) {
      if (this.gestureLowBraveryHintCd <= 0) {
        this.gestureLowBraveryHintCd = 1.4;
        this.hud.pushCallout(
          `【轨迹已成·斗气不足】${art.nameZh} 需 ${art.braveryCost} 斗气（当前 ${Math.floor(this.bravery)}）`,
          '#ffb072',
          1.15
        );
      }
      return;
    }
    if (this.gesturePrimedArt?.id === art.id) return;
    this.gesturePrimedArt = art;
    this.gesturePrimedTimer = 2.6;
    this.audio.playGestureReady(art.slot);
    this.gesturePadEl?.classList.add('primed');
    if (this.gestureRec.autoCastOnMatch) {
      this.tryReleasePrimedGestureArt();
      return;
    }
    this.hud.pushCallout(
      this.controlMode === 'mobile'
        ? `【绝学成势】${art.nameZh} · 松开手指即出招`
        : `【绝学成势】${art.nameZh} · 松开鼠标即出招`,
      `#${art.colorHex.toString(16).padStart(6, '0')}`,
      1.6
    );
  }

  private clearPrimedGestureArt(): void {
    this.gesturePrimedArt = null;
    this.gesturePrimedTimer = 0;
    this.gesturePadEl?.classList.remove('primed');
    this.gestureReleaseEl?.classList.add('hidden');
  }

  private tryReleasePrimedGestureArt(): void {
    if (this.mode !== 'playing') return;
    const art = this.gesturePrimedArt;
    if (!art) {
      if (this.activeGesture) return;
      const arts = getHeroGestureArts(this.avatarHeroId);
      if (arts) {
        this.hud.pushCallout('先在画面或右下轨迹盘挥出绝学轨迹（[I] 查看教程）', '#c9b48a', 0.95);
      }
      return;
    }
    if (this.activeGesture) return;
    if (this.gestureCooldowns[art.slot] > 0 || this.bravery < art.braveryCost) {
      this.hud.pushCallout('斗气不足或绝学未冷却完毕', '#ff9c82', 0.8);
      return;
    }
    this.beginGestureArt(art);
  }

  private beginGestureArt(art: GestureArtDef): void {
    this.clearPrimedGestureArt();
    this.gestureRec.clearTrail();
    this.gestureCooldowns[art.slot] = art.cooldownSec;
    this.bravery = Math.max(0, this.bravery - art.braveryCost);
    this.duelTechStats.gestureCasts++;
    // V10.6 「连段里我要能自己跑位瞄准」: the art used to stun-lock the player for its whole duration,
    // so you could not step to a target or reposition while it fired. Movement now stays live; only a
    // brief forward commitment keeps the swings reading as committed.
    this.playerCommitTimer = Math.min(this.playerCommitTimer, 0.12);
    // V10.6 「连段里我也要能自己转向瞄准」: the art used to snap the player's yaw/pitch onto its own
    // corridor and lock the camera until it finished. It now inherits the player's current aim, keeps
    // the mouse fully live (yaw/pitch + aim steer) for the whole wind-up, and closes along whatever
    // direction the player is pointing at the moment the damage lands.
    this.activeGesture = {
      art,
      elapsed: 0,
      beatsFired: 0,
      detonated: false,
      aimSteerX: 0,
      aimSteerY: 0,
      anchorPos: this.playerPos.clone(),
      anchorYaw: this.playerYaw,
      riftIds: [],
      riftTickCd: 0,
    };
    if (this.fpAuraMesh) {
      this.fpAuraMesh.visible = true;
      (this.fpAuraMesh.material as THREE.ShaderMaterial).uniforms.uIntensity.value = 1.55;
    }
    this.audio.playDimensionalRift(false, art.pitchScale);
    this.triggerImpactSlowMo(0.16, 0.24, 0.02);
    this.fovPunch = 5.0;
    this.shakeAmp = Math.max(this.shakeAmp, 0.22);
    this.siegeFx?.inkFx.spawnAfterimageGhost(this.playerPos, this.playerYaw, art.colorHex, 0.34, 1.1);
    this.siegeFx?.inkFx.spawnParryStarburst(
      this.tmpVecB.set(this.playerPos.x, this.playerPos.y + 1.25, this.playerPos.z),
      art.colorHex,
      1.15,
      0.26
    );
    this.gestureReleaseEl?.classList.remove('hidden');
    this.gestureReleaseEl?.classList.add('executing');
    this.hud.pushCallout(
      art.controlMode === 'camera_only'
        ? `【${art.nameZh}】兵器锁定 · 自由转视角！`
        : `【${art.nameZh}】自动连环突刺中 · 可转视角微调枪口`,
      `#${art.colorHex.toString(16).padStart(6, '0')}`,
      1.4
    );
  }

  private endGestureArt(): void {
    const g = this.activeGesture;
    this.activeGesture = null;
    if (g && g.art.archetype === 'dimensional_rift' && !g.detonated) {
      this.siegeFx?.inkFx.detonateAllSuspendedRifts(
        this.tmpVecB.set(this.playerPos.x, this.playerPos.y + 1.3, this.playerPos.z),
        g.art.colorHex
      );
    }
    if (this.fpAuraMesh) this.fpAuraMesh.visible = false;
    this.gestureReleaseEl?.classList.add('hidden');
    this.gestureReleaseEl?.classList.remove('executing');
    this.gestureReleaseEl?.style.removeProperty('--p');
  }

  /** Per-frame gesture state machine: cooldowns, priming window, chibi pad painting & art execution. */
  private updateGestureRuntime(rawDt: number, dt: number): void {
    this.gestureRec.tick(rawDt);
    if (this.gestureLowBraveryHintCd > 0) this.gestureLowBraveryHintCd = Math.max(0, this.gestureLowBraveryHintCd - rawDt);
    for (let i = 0; i < 2; i++) {
      if (this.gestureCooldowns[i] > 0) this.gestureCooldowns[i] = Math.max(0, this.gestureCooldowns[i] - rawDt);
    }
    if (this.gesturePrimedArt && !this.activeGesture) {
      this.gesturePrimedTimer -= rawDt;
      if (this.gesturePrimedTimer <= 0) {
        // V10.4 park instead of destroy: the stroke you drew is not wasted, and nothing feels swallowed
        this.gestureRec.parkPrimed();
        this.clearPrimedGestureArt();
      }
    }
    this.paintGesturePad();
    this.updateGestureReleasePill();
    this.updateGestureAura(rawDt);
    if (this.activeGesture) this.stepActiveGestureArt(rawDt, dt);

    // V10.0 Real stamina exhaustion recovery window (`力竭喘息`)
    if (this.exhaustTimer > 0) {
      this.exhaustTimer = Math.max(0, this.exhaustTimer - rawDt);
      if (this.exhaustTimer <= 0) this.hud.pushCallout('【气息已稳】体力恢复 · 可再垫步！', '#9be8ff', 0.8);
    }
    const stamFill = document.getElementById('stam-fill');
    if (stamFill) {
      const exhausted = this.exhaustTimer > 0 || this.stamina <= 2;
      if (stamFill.classList.contains('exhausted') !== exhausted) stamFill.classList.toggle('exhausted', exhausted);
    }
    if (this.evadePunishTimer > 0) this.evadePunishTimer = Math.max(0, this.evadePunishTimer - rawDt);
  }

  private paintGesturePad(): void {
    const c = this.gesturePadCtx;
    if (!c) return;
    const trail = this.gestureRec.getTrailNodes();
    const art = this.gesturePrimedArt ?? this.activeGesture?.art ?? null;
    const key = `${trail.join(',')}|${Math.round(this.gestureRec.cursorX * 24)}|${Math.round(this.gestureRec.cursorY * 24)}|${art?.id ?? ''}`;
    if (key === this.gestureLastPaintKey) return;
    this.gestureLastPaintKey = key;

    const S = 96;
    const cx = S * 0.5;
    const cy = S * 0.5;
    const R = S * 0.34;
    c.clearRect(0, 0, S, S);
    const px = (n: number): [number, number] => {
      const co = NODE_COORDS[n];
      return [cx + co[0] * R, cy - co[1] * R];
    };

    // Hairline 3×3 lattice
    c.strokeStyle = 'rgba(226, 226, 226, 0.14)';
    c.lineWidth = 1;
    for (let n = 1; n <= 9; n++) {
      const [x, y] = px(n);
      const blocked = this.gestureCooldowns[0] > 0 && this.gestureCooldowns[1] > 0;
      c.fillStyle = blocked ? 'rgba(255, 160, 120, 0.30)' : 'rgba(236, 236, 236, 0.34)';
      c.beginPath();
      c.arc(x, y, 2.1, 0, Math.PI * 2);
      c.fill();
    }

    const accent = art ? `#${art.colorHex.toString(16).padStart(6, '0')}` : '#7fdcff';

    // Ghost preview of the primed pattern (so the player sees what to sweep next!)
    if (art) {
      c.strokeStyle = accent;
      c.globalAlpha = 0.42;
      c.lineWidth = 1.4;
      c.setLineDash([3, 3]);
      c.beginPath();
      for (let i = 0; i < art.nodes.length; i++) {
        const [x, y] = px(art.nodes[i]);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 1;
    }

    // Live drawn trail
    if (trail.length > 0) {
      c.strokeStyle = accent;
      c.lineWidth = 2.6;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.beginPath();
      for (let i = 0; i < trail.length; i++) {
        const [x, y] = px(trail[i]);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
      for (const n of trail) {
        const [x, y] = px(n);
        c.fillStyle = accent;
        c.beginPath();
        c.arc(x, y, 2.8, 0, Math.PI * 2);
        c.fill();
      }
      // Cursor nib
      const curX = cx + this.gestureRec.cursorX * R;
      const curY = cy - this.gestureRec.cursorY * R;
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(curX, curY, 2.2, 0, Math.PI * 2);
      c.fill();
    }
  }

  private updateGestureReleasePill(): void {
    const el = this.gestureReleaseEl;
    if (!el) return;
    const nameEl = document.getElementById('gr-name');
    const hintEl = document.getElementById('gr-hint');
    const barEl = document.getElementById('gr-bar');
    const dotEl = document.getElementById('gr-dot');
    if (this.activeGesture) {
      const g = this.activeGesture;
      const p = THREE.MathUtils.clamp(g.elapsed / Math.max(0.2, g.art.durationSec), 0, 1);
      if (barEl) barEl.style.width = `${(100 - p * 100).toFixed(1)}%`;
      if (nameEl) nameEl.textContent = g.art.nameZh;
      if (hintEl) hintEl.textContent = g.art.controlMode === 'camera_only' ? '次元斩 · 仅可转视角' : '疾刺中 · 可微调枪口';
      if (dotEl) dotEl.style.background = `#${g.art.colorHex.toString(16).padStart(6, '0')}`;
      return;
    }
    const art = this.gesturePrimedArt;
    if (!art) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden', 'executing');
    const p = THREE.MathUtils.clamp(this.gesturePrimedTimer / 2.6, 0, 1);
    if (barEl) barEl.style.width = `${(p * 100).toFixed(1)}%`;
    if (nameEl) nameEl.textContent = art.nameZh;
    if (hintEl) hintEl.textContent = this.controlMode === 'mobile' ? '点按释放 · 斗气 ' + art.braveryCost : '[Y] 或点按释放 · 斗气 ' + art.braveryCost;
    if (dotEl) dotEl.style.background = `#${art.colorHex.toString(16).padStart(6, '0')}`;
  }

  private updateGestureAura(rawDt: number): void {
    const mesh = this.fpAuraMesh;
    const mat = this.fpAuraMat;
    if (!mesh || !mat) return;
    const active = Boolean(this.activeGesture);
    const primed = Boolean(this.gesturePrimedArt);
    const wantVisible = active || primed;
    if (mesh.visible !== wantVisible) mesh.visible = wantVisible;
    if (!wantVisible) return;
    const lean = this.gfxSettings.preset === 'mobile' || this.gfxSettings.preset === 'low';
    const target = (active ? 1.05 : 0.62) * (lean ? 0.6 : 1.0);
    const cur = mat.uniforms.uIntensity.value as number;
    mat.uniforms.uIntensity.value = THREE.MathUtils.lerp(cur, target, Math.min(1, rawDt * 9));
    mat.uniforms.uTime.value += rawDt * (active ? 2.4 : 1.1);
  }

  /** Deterministic damage application of a gesture art beat against named enemy officers. */
  private applyGestureHeroDamage(art: GestureArtDef, origin: THREE.Vector3, radius: number, scale: number, isThrust: boolean): number {
    let hitCount = 0;
    for (const h of this.foeHeroes) {
      if (!h.alive || h.daisHoldY !== null) continue;
      if (h.pos.distanceTo(origin) > radius + 1.7) continue;
      h.clearHitCooldown();
      const obs = {
        pos: this.playerPos,
        stanceX: 0,
        stanceY: 0,
        speed: 13.5,
        isThrusting: isThrust,
        isSwingingHorizontal: !isThrust,
        isMounted: this.isMounted,
        attackDir: this.pickOpenGuardDir(h),
        committedArc: 1.05,
        reversalHeat: 0,
        isFeintOrEvade: true,
      };
      const hitP = new THREE.Vector3(h.pos.x, h.pos.y + (isThrust ? 1.15 : 1.32), h.pos.z);
      const dirTo = hitP.clone().sub(origin).normalize();
      const res = h.receiveHit(
        art.beatHeroDmg * scale,
        hitP,
        0.92,
        obs,
        false,
        dirTo
      );
      if (res.appliedDamage > 0 || res.parriedByHero) {
        hitCount++;
        this.blood.spawnSpray(hitP, dirTo, 14, 4.6);
        this.siegeFx?.inkFx.spawnSlashBurst(hitP, dirTo.x, dirTo.z, 1.35, art.colorHex, 0.4, 0.26);
        if (res.brokeFortitude) {
          this.hud.pushCallout(`【绝学破防】${h.profile.nameZh} 外功崩碎 · 处决良机！`, '#6ef5b0', 1.2);
          this.riposteBonusTimer = Math.max(this.riposteBonusTimer, 1.3);
        }
        if (res.killed) {
          this.audio.playBoneCleave(true);
          this.siegeFx?.spawnDismemberBurst(hitP.x, hitP.y, hitP.z, dirTo.x, dirTo.z, 'decap');
          this.dismemberCount++;
          this.hud.pushCallout(`【绝学斩将】${h.profile.nameZh} 陨落！`, '#ffe48a', 2.2);
        }
        h.applyPostureDamage(art.beatFortDmg * scale * 0.55);
      }
    }
    return hitCount;
  }

  private pickOpenGuardDir(h: HeroController): GuardDir {
    const dirs: GuardDir[] = ['high', 'low', 'left', 'right'];
    const open = dirs.filter((d) => d !== h.guardDir);
    return open[Math.floor(Math.random() * open.length)] ?? 'high';
  }

  private gestureCorridorDir(): { fx: number; fz: number; fwd: THREE.Vector3 } {
    const g = this.activeGesture;
    const yaw = this.playerYaw + (g ? g.aimSteerX * 0.5 : 0);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    return { fx, fz, fwd: this.tmpFwd.set(fx, 0, fz) };
  }

  private stepActiveGestureArt(rawDt: number, _dt: number): void {
    const g = this.activeGesture;
    if (!g) return;
    const art = g.art;
    g.elapsed += rawDt;
    const dur = Math.max(0.3, art.durationSec);
    const detWindow = Math.max(0, dur - art.detonateDelaySec);
    const totalBeats = Math.max(1, art.beatCount);
    const frac = THREE.MathUtils.clamp(g.elapsed / (art.archetype === 'dimensional_rift' ? detWindow : dur), 0, 1);
    const wantBeats = Math.min(totalBeats, Math.floor(frac * totalBeats + 0.0001));
    let fired = 0;
    while (g.beatsFired < wantBeats && fired < 3) {
      this.fireGestureBeat(g, g.beatsFired);
      g.beatsFired++;
      fired++;
    }

    // Vergil-style suspended rift ticking damage while the slashes hang in mid-air
    if (art.archetype === 'dimensional_rift') {
      g.riftTickCd = Math.max(0, g.riftTickCd - rawDt);
      if (!g.detonated && g.riftTickCd <= 0 && g.riftIds.length > 0) {
        g.riftTickCd = 0.16;
        const center = this.tmpVecB.set(this.playerPos.x, this.playerPos.y + 1.1, this.playerPos.z);
        this.army?.applyHeroCleave('ally', center, art.radiusM + 1.2, art.beatSoldierDmg * 0.55);
        this.applyGestureHeroDamage(art, center, art.radiusM, 0.6, false);
        this.gestureCorridorDir();
        this.blood.spawnSpray(
          center,
          new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.55, (Math.random() - 0.5) * 0.7),
          6,
          4.2
        );
      }
      // Pre-detonation tension: kick the camera + audio, then shatter EVERY rift at once.
      if (!g.detonated && g.elapsed >= detWindow) {
        g.detonated = true;
        this.audio.playDimensionalRift(true, art.pitchScale);
        this.triggerImpactSlowMo(0.42, 0.075, 0.03);
        this.fovPunch = 8.5;
        this.shakeAmp = Math.max(this.shakeAmp, 0.62);
        const center = this.tmpVecB.set(this.playerPos.x, this.playerPos.y + 1.15, this.playerPos.z);
        const n = this.siegeFx?.inkFx.detonateAllSuspendedRifts(center, art.colorHex) ?? 0;
        this.army?.applyHeroCleave('ally', center, art.radiusM + 2.0, art.finaleSoldierDmg);
        this.army?.launchSoldiersInRadius('foe', center, art.radiusM + 2.4, art.finaleSoldierDmg * 0.5, 0, 9.5, true);
        this.applyGestureHeroDamage(art, center, art.radiusM + 1.4, 3.4, false);
        this.blood.spawnSpray(center, new THREE.Vector3(0, 0.8, 0), 42, 6.2);
        this.fx.spawnSteelSparks(center, new THREE.Vector3(0, 1, 0), 26, 1.3);
        // V10.1 readability: one clean ground wave + starburst instead of stacking a full slam per rift
        this.siegeFx?.inkFx.spawnSlamShockwave(center, Math.min(6.4, art.radiusM + 1.0), art.colorHex, 0.5);
        this.siegeFx?.inkFx.spawnParryStarburst(center, art.colorHex, 1.5, 0.3);
        this.hud.pushCallout(`【${art.nameZh}】${n} 道次元斩齐爆！`, `#${art.colorHex.toString(16).padStart(6, '0')}`, 1.8);
      }
    }

    if (g.elapsed >= dur) {
      // Finale for the auto-combo archetypes
      if (art.archetype !== 'dimensional_rift') {
        const { fx, fz } = this.gestureCorridorDir();
        const center = this.tmpVecB.set(this.playerPos.x + fx * 2.4, this.playerPos.y + 1.0, this.playerPos.z + fz * 2.4);
        this.audio.playDimensionalRift(true, art.pitchScale);
        this.triggerImpactSlowMo(0.3, 0.12, 0.028);
        this.fovPunch = 7.0;
        this.shakeAmp = Math.max(this.shakeAmp, 0.5);
        this.army?.applyHeroCleave('ally', center, art.radiusM + 1.5, art.finaleSoldierDmg);
        this.army?.launchSoldiersInRadius('foe', center, art.radiusM + 2.0, art.finaleSoldierDmg * 0.6, 0, 8.5, true);
        this.applyGestureHeroDamage(art, center, art.radiusM + 1.0, 3.0, art.archetype === 'rapid_thrust');
        this.siegeFx?.spawnSlamRing(center, art.radiusM + 1.2, art.colorHex);
        this.siegeFx?.inkFx.spawnSlashBurst(center, fx, fz, 3.2, art.colorHex, 0.6, 0.4);
        this.blood.spawnSpray(center, new THREE.Vector3(fx, 0.55, fz), 34, 5.8);
      }
      this.endGestureArt();
    }
  }

  private fireGestureBeat(g: NonNullable<ThreeKingdomsGame['activeGesture']>, beatIdx: number): void {
    const art = g.art;
    const { fx, fz } = this.gestureCorridorDir();
    const pitchLift = (this.playerPitch + g.aimSteerY) * 0.55;
    const eyeY = this.playerPos.y + 1.28;

    if (art.archetype === 'rapid_thrust') {
      const origin = this.tmpVecA.set(
        this.playerPos.x + fx * 0.55,
        eyeY + pitchLift * 0.35,
        this.playerPos.z + fz * 0.55
      );
      const withCollar = beatIdx % 5 === 1;
      // V10.1 Readability: additive cones stack additively, so 34 overlapping pulses blew the frame out to
      // pure white. Damage still lands on EVERY beat; the visible lance pulse fires on alternate beats.
      // V10.3 Readability: on phone the first-person lance pulse sat half a metre from the camera and, at
      // ~20 spawns per second, filled the whole frame with additive white. It now fires on every 3rd beat
      // at 55% reach there (damage still lands on EVERY beat), so the flurry reads as blue spear strikes
      // instead of a wall of glare.
      const leanFx = this.gfxSettings.preset === 'mobile' || this.gfxSettings.preset === 'low';
      if (leanFx ? beatIdx % 3 === 0 : beatIdx % 2 === 0) {
        this.siegeFx?.inkFx.spawnRapidThrustPulse(
          origin,
          fx,
          pitchLift * 0.45,
          fz,
          art.colorHex,
          art.reachM * (leanFx ? 0.55 : 0.72),
          withCollar
        );
      }
      const res = this.army?.strikeSoldiersInCorridor(
        origin,
        fx,
        fz,
        art.reachM,
        0.92,
        art.beatSoldierDmg,
        art.bloodMult,
        2.2,
        3
      );
      if (res && (res.hits > 0 || res.kills > 0)) {
        this.fpWeapon?.registerBloodHit(0.3, { hitFrac: 0.86, isThrust: true, isKill: res.kills > 0 });
        this.playerAvatarRig?.weapon.registerBloodHit(0.3, { hitFrac: 0.86, isThrust: true, isKill: res.kills > 0 });
        if (this.blade) this.blade.bloodCoat = this.fpWeapon?.bloodCtrl.getCoatingLevel() ?? 0.4;
        if (res.kills > 0) this.registerComboAndMerit(res.kills, res.kills * 9);
      }
      const gOrigin = this.tmpVecB.set(origin.x + fx * art.reachM * 0.65, origin.y, origin.z + fz * art.reachM * 0.65);
      this.applyGestureHeroDamage(art, gOrigin, 1.9, 1.0, true);
      this.audio.playRapidThrustTick(art.pitchScale, beatIdx);
      // V10.6: the beat no longer takes the weapon away from the mouse. It adds a *small* impulse on top of
      // whatever the player is already steering, so you can still swing the lance wherever you are aiming.
      if (!this.thirdPerson && this.blade) {
        const side = beatIdx % 2 === 0 ? 1 : -1;
        feedMouseSwingInput(this.blade, side * 7.5, this.playerPitch * 9, this.feel, 0.016, this.fpWeapon?.spec.massKg ?? 1.2);
      }
      // Slight forward lunge & camera micro-kick for machine-gun impact
      this.playerVel.addScaledVector(this.tmpFwd, art.lungeSpeed * 0.42);
      this.fovPunch = Math.max(this.fovPunch, 2.6);
      if (beatIdx % 7 === 0) {
        this.shakeAmp = Math.max(this.shakeAmp, 0.16);
        this.blood.spawnSpray(gOrigin, new THREE.Vector3(fx, 0.35, fz), 12, 5.4);
        this.fx.spawnSteelSparks(gOrigin, new THREE.Vector3(0, 0.6, 0), 6, 0.75);
      }
    } else {
      // `flurry_cleave` & `dimensional_rift` — sweeping arc choreography
      const spin = (beatIdx / Math.max(1, art.beatCount)) * Math.PI * 2 * (art.archetype === 'dimensional_rift' ? 1.0 : 1.25);
      const side = Math.cos(spin);
      const reach = art.reachM * (0.86 + Math.abs(side) * 0.2);
      const swingAng = this.playerYaw + Math.PI * 0.5 + Math.sin(spin) * 0.85;
      const sx = -Math.sin(swingAng);
      const sz = -Math.cos(swingAng);
      const center = this.tmpVecA.set(
        this.playerPos.x + sx * reach * 0.55,
        this.playerPos.y + 1.05 + Math.sin(spin * 1.7) * 0.34,
        this.playerPos.z + sz * reach * 0.55
      );

      if (art.archetype === 'dimensional_rift') {
        const layout = art.riftLayout ?? 'vergil_sphere';
        const tr = computeRiftBeatTransform(layout, beatIdx, art.beatCount, this.playerYaw, center.x, center.y, center.z);
        const id = this.siegeFx?.inkFx.spawnSuspendedRiftSlash(
          this.tmpVecB.set(tr.x, tr.y, tr.z),
          tr.yaw,
          tr.pitch,
          tr.roll,
          tr.radius,
          art.colorHex,
          Math.max(0.5, art.durationSec - g.elapsed + 0.15)
        );
        if (typeof id === 'number') g.riftIds.push(id);
        // Each stroke also cuts along the slash plane it just carved
        this.army?.strikeSoldiersInCorridor(center, sx, sz, reach, 1.35, art.beatSoldierDmg, art.bloodMult, 1.6, 2);
        this.applyGestureHeroDamage(art, center, reach * 0.85, 0.85, false);
        this.audio.playRapidThrustTick(art.pitchScale * 1.12, beatIdx);
        this.fovPunch = Math.max(this.fovPunch, 1.8);
      } else {
        this.siegeFx?.inkFx.spawnSlashBurst(center, sx, sz, 2.1, art.colorHex, side * 0.9, 0.3);
        this.army?.applyHeroCleave('ally', center, art.radiusM + 0.6, art.beatSoldierDmg);
        this.applyGestureHeroDamage(art, center, art.radiusM, 1.0, false);
        this.audio.playRapidThrustTick(art.pitchScale * 0.92, beatIdx);
        if (beatIdx % 2 === 0) {
          this.blood.spawnSpray(center, new THREE.Vector3(sx, 0.4, sz), 12, 4.8);
          this.shakeAmp = Math.max(this.shakeAmp, 0.14);
          this.fovPunch = Math.max(this.fovPunch, 2.2);
        }
      }
      stampGrassSlashMow(center.x, center.z, art.radiusM * 0.85, 0.8, sx, sz);
    }
  }

  /** Clean deterministic QA inspection hook (enabled only in dev builds or with explicit ?qa=1 URL flag) */
  private exposeQAHook(): void {
    const allowQa =
      import.meta.env.DEV ||
      (typeof window !== 'undefined' && /[?&]qa=1(?:&|$)/.test(window.location.search));
    if (!allowQa) return;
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
        this.battleIntro?.skip();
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
      equipWeapon: (wid: WeaponId, customSwordsmithId?: string) => {
        if (wid in WEAPON_SPECS) {
          this.weaponId = wid;
          this.customSwordsmithId = customSwordsmithId;
          this.equipPlayerWeapon(wid, customSwordsmithId);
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
      // QA: temporarily set one squad's volley timer so archers fire on the next tick (regression guard
      // for the V10.6 null-target freeze: enemy archers with no living squad target used to throw every frame)
      forceVolley: (side: 'ally' | 'foe' = 'foe') => {
        let n = 0;
        for (const sq of this.army?.squads ?? []) {
          if (sq.side === side && sq.aliveCount > 0) { sq.volleyTimer = -1; n++; }
        }
        return n;
      },
      getMeleeDebug: () => ({ ...this.meleeDbg }),
      getGateInfo: () => ({
        z: this.battlefield?.gateZ ?? 0,
        hp: Math.round(this.battlefield?.gateHp ?? -1),
        maxHp: Math.round((this.battlefield as unknown as { gateMaxHp?: number })?.gateMaxHp ?? -1),
        open: Boolean(this.battlefield?.gateOpen),
        playerZ: +this.playerPos.z.toFixed(2),
        playerX: +this.playerPos.x.toFixed(2),
        tipZ: +this.tmpTip.z.toFixed(2),
      }),
      resetMeleeDebug: () => {
        this.meleeDbg = { ...this.meleeDbg, swings: 0, soldierHits: 0, soldierKills: 0, heroAttempts: 0, heroHits: 0, heroParried: 0 };
      },
      getNearestFoeSoldier: () => {
        const near = this.army?.findNearestEnemy('ally', this.playerPos.x, this.playerPos.z, 90) ?? null;
        return near ? { x: +near.x.toFixed(2), y: +near.y.toFixed(2), z: +near.z.toFixed(2) } : null;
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
          if (this.standoff?.active) this.standoff.update(dt);
          else if (this.execDirector?.active) this.execDirector.update(dt);
          else if (this.battleIntro?.active) this.battleIntro.update(dt);
          else this.stepGameplay(dt);
        }
        this.syncMobileHud();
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
        if (this.mode === 'playing' && !this.execDirector.active && !this.standoff?.active && !this.battleIntro?.active) {
          this.stepGameplay(0.016);
        }
        this.postfx.render(0.016);
      },
      swingDemo: (dx: number, dy: number) => {
        if (this.blade) {
          feedMouseSwingInput(this.blade, dx, dy, this.feel, 0.016, this.fpWeapon?.spec?.massKg ?? 1.2);
          this.mouseActivityAccum = Math.min(1.5, this.mouseActivityAccum + Math.hypot(dx, dy) / 28);
        }
      },
      previewHeroVoice: (heroId: string) => this.voice.previewHeroVoice(heroId),
      setVoicePlayerOnly: (only: boolean) => {
        this.voicePlayerOnly = only;
        this.voice.setPlayerOnlyMode(only);
        this.hud.setVoiceScopeLabel(only);
      },
      triggerBossEntranceVoice: (heroId?: string) => {
        const targetId = heroId ?? this.foeHeroes[0]?.profile.id ?? 'lubu';
        this.voice.onBossEntrance(targetId, this.buildVoiceContext(), true);
        return this.voice.getDebugState();
      },
      /** v9.0 QA helpers: strict body-locked voice check, inter-hero dialogue, shuffle-bag, named-officer lock-on & CG scrubber */
      isHeroAudible: (heroId: string) => {
        const ctx = this.buildVoiceContext();
        return {
          audible: ctx.isHeroAudible ? ctx.isHeroAudible(heroId) : false,
          dist: ctx.getHeroDist(heroId),
          pan: ctx.getHeroPan ? ctx.getHeroPan(heroId) : 0,
          gateOpen: this.battlefield?.gateOpen ?? true,
          gateZ: this.battlefield?.gateZ ?? 0,
          playerZ: this.playerPos.z,
        };
      },
      triggerPairDialogue: (a: string, b: string, ignoreGate = false) => {
        const ok = this.voice.triggerPairDialogue(a as never, b as never, this.buildVoiceContext(), ignoreGate);
        return { ok, state: this.voice.getDebugState() };
      },
      testShuffleBag: (heroId: string, count = 12) => this.voice.testShuffleBagSample(heroId as never, count),
      /** V9.0 Persistent Battle Stains, Weapon Blood, Armor Lining, Zhao Yun Jaw & Mounted Jitter QA hooks */
      getV90State: () => ({
        mode: this.mode,
        playerHp: Math.round(this.hp),
        isMounted: this.isMounted,
        horseSpeed: this.horseSpeed,
        horseYaw: this.horseYaw,
        playerYaw: this.playerYaw,
        playerPitch: this.playerPitch,
        simTime: this.simTime,
        shakeAmp: this.shakeAmp,
        fov: this.camera.fov,
        camPos: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
        camRot: { x: this.camera.rotation.x, y: this.camera.rotation.y, z: this.camera.rotation.z },
        horsePos: this.horseRig ? { x: this.horseRig.root.position.x, y: this.horseRig.root.position.y, z: this.horseRig.root.position.z } : null,
        weaponId: this.weaponId,
        weaponBlood: this.fpWeapon?.getBloodStats() ?? null,
        hasLegacyBloodStrip: Boolean(this.fpWeapon?.root.children.some((c) => (c as THREE.Mesh).isMesh && ((c as THREE.Mesh).geometry as THREE.BoxGeometry)?.type === 'BoxGeometry')),
        soldierStains: this.army?.getStainStats() ?? null,
        heroes: [...this.allyHeroes, ...this.foeHeroes].map((h) => ({
          id: h.profile.id,
          side: h.side,
          hp: Math.round(h.hp),
          maxHp: Math.round(h.maxHp),
          pos: { x: h.pos.x, y: h.pos.y, z: h.pos.z },
          facing: h.facing,
          isMounted: h.isMounted,
          armorBroken: { ...h.armorBroken },
          damage: h.rig.getDamageStats(),
          weaponBlood: h.rig.weapon.getBloodStats(),
        })),
      }),
      setSimTime: (t: number) => {
        this.simTime = t;
      },
      setPlayerPose: (x: number, z: number, yaw: number, horseYaw?: number, horseSpeed?: number) => {
        this.playerPos.set(x, this.battlefield?.heightAt(x, z) ?? 0, z);
        this.playerYaw = yaw;
        if (horseYaw !== undefined) this.horseYaw = horseYaw;
        if (horseSpeed !== undefined) this.horseSpeed = horseSpeed;
        this.playerVel.set(0, 0, 0);
      },
      setKey: (code: string, down: boolean) => {
        if (down) this.keys.add(code);
        else this.keys.delete(code);
      },
      renderFrameOnly: () => {
        if (this.qaCamOverride) {
          this.camera.position.copy(this.qaCamOverride.pos);
          this.camera.lookAt(this.qaCamOverride.look);
        }
        this.camera.updateMatrixWorld(true);
        this.postfx.render(0.016);
      },
      addWeaponBloodHit: (
        intensity = 0.68,
        opts?: { hitFrac?: number; edgeSide?: number; isThrust?: boolean; isKill?: boolean }
      ) => {
        this.fpWeapon?.registerBloodHit(intensity, opts);
        this.playerAvatarRig?.weapon.registerBloodHit(intensity, opts);
        if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
        return this.fpWeapon?.getBloodStats() ?? null;
      },
      flingWeaponBlood: (strength = 0.72) => {
        this.fpWeapon?.flingBlood(strength);
        if (this.blade && this.fpWeapon) this.blade.bloodCoat = this.fpWeapon.bloodCtrl.getCoatingLevel();
        return this.fpWeapon?.getBloodStats() ?? null;
      },
      stepFrames: (count: number, dt = 1 / 60, doRender = true) => {
        for (let i = 0; i < count; i++) {
          this.simTime += dt;
          if (this.mode === 'playing') this.stepGameplay(dt);
        }
        if (doRender) this.postfx.render(dt);
      },
      strikeHero: (heroId: string, damage = 45, zone: 'helm' | 'cuirass' | 'rPauldron' | 'lPauldron' = 'cuirass') => {
        const h = [...this.foeHeroes, ...this.allyHeroes].find((x) => x.profile.id === heroId && x.alive);
        if (!h) return null;
        h.clearHitCooldown();
        const sc = h.profile.heightScale;
        const yOff = zone === 'helm' ? 1.62 * sc : zone === 'cuirass' ? 1.18 * sc : 1.34 * sc;
        const rOff = zone === 'rPauldron' ? -0.22 : zone === 'lPauldron' ? 0.22 : (Math.random() - 0.5) * 0.12;
        const hitPt = new THREE.Vector3(
          h.pos.x + Math.cos(h.facing) * rOff + Math.sin(h.facing) * 0.14,
          h.pos.y + yOff,
          h.pos.z - Math.sin(h.facing) * rOff + Math.cos(h.facing) * 0.14
        );
        const res = h.receiveHit(damage, hitPt, 0.85, null, false);
        return { res, hp: h.hp, maxHp: h.maxHp, armorBroken: { ...h.armorBroken }, damage: h.rig.getDamageStats() };
      },
      breakHeroArmor: (heroId: string, zone: 'helm' | 'cuirass' | 'rPauldron' | 'lPauldron') => {
        const h = [...this.foeHeroes, ...this.allyHeroes].find((x) => x.profile.id === heroId);
        if (!h) return false;
        h.armorBroken[zone] = true;
        h.armorHp[zone] = 0;
        h.rig.breakArmorZone(zone);
        return true;
      },
      poseHeroIdle: (heroId: string, x: number, z: number, facing = 0) => {
        const h = [...this.foeHeroes, ...this.allyHeroes].find((x) => x.profile.id === heroId);
        if (!h) return null;
        if (h.isMounted) h.forceDismount(false);
        h.pos.set(x, this.battlefield?.heightAt(x, z) ?? 0, z);
        h.facing = facing;
        h.rig.root.position.copy(h.pos);
        h.rig.root.rotation.set(0, facing, 0);
        h.rig.headPivot.rotation.set(0, 0, 0);
        h.rig.torsoPivot.rotation.set(0, 0, 0);
        h.rig.rShoulder.rotation.set(-0.18, -0.06, -0.34);
        h.rig.rElbow.rotation.set(-0.28, 0, 0);
        h.rig.lShoulder.rotation.set(-0.18, 0.06, 0.34);
        h.rig.lElbow.rotation.set(-0.28, 0, 0);
        h.rig.root.updateMatrixWorld(true);
        const headW = new THREE.Vector3();
        h.rig.headPivot.getWorldPosition(headW);
        return { pos: { x: h.pos.x, y: h.pos.y, z: h.pos.z }, headW: { x: headW.x, y: headW.y, z: headW.z } };
      },
      setPlayerHp: (hp: number) => {
        this.hp = Math.max(1, Math.min(this.maxHp, hp));
      },
      setFpWeaponInspect: (on: boolean, rx = 0.08, ry = 1.48, rz = -0.78, dist = 0.62, yOff = 0.0, xOff = 0.0, headFocusY?: number) => {
        if (!this.fpWeapon) return;
        this.fpRoot.visible = on;
        if (this.fpArmRig) this.fpArmRig.visible = !on;
        if (on) {
          this.fpPivot.rotation.set(rx, ry, rz);
          // Auto-center the weapon's exact measured blade/spearhead/axe-head right at (xOff, yOff, -dist) in camera space!
          const [yMin, yMax] = this.fpWeapon.bloodCtrl.getHeadBoundsY();
          const focusY = headFocusY ?? (yMin + yMax) * 0.5;
          const localPt = new THREE.Vector3(0, focusY, 0.01);
          localPt.applyEuler(this.fpPivot.rotation);
          this.fpPivot.position.set(xOff - localPt.x, yOff - localPt.y, -dist - localPt.z);
          // Account for fpWeapon.root local offset if any
          this.fpWeapon.root.position.set(0, 0, 0);
          this.fpWeapon.root.rotation.set(0, 0, 0);
          this.camera.updateMatrixWorld(true);
          this.fpPivot.updateMatrixWorld(true);
        }
      },
      getLockState: () => {
        const lock = this.getActiveLockTarget();
        const lockable = this.getLockableEnemyHeroes(64).map((h) => ({
          id: h.profile.id,
          name: h.profile.nameZh,
          dist: Math.round(h.pos.distanceTo(this.playerPos) * 10) / 10,
          hp: Math.round(h.hp),
          z: Math.round(h.pos.z * 10) / 10,
        }));
        return {
          enabled: this.duelLockEnabled,
          manualHeld: this.lockManualHeld,
          targetId: lock?.profile.id ?? null,
          targetName: lock?.profile.nameZh ?? null,
          lockable,
          gateOpen: this.battlefield?.gateOpen ?? true,
        };
      },
      cycleLockOfficer: (delta: 1 | -1 = 1) => {
        this.cycleLockTarget(delta);
        const lock = this.getActiveLockTarget();
        return { targetId: lock?.profile.id ?? null, targetName: lock?.profile.nameZh ?? null };
      },
      openGateForQA: () => {
        if (this.battlefield) {
          this.battlefield.gateOpen = true;
          this.battlefield.gateHp = 0;
        }
        if (this.army) this.army.gateOpen = true;
        for (const h of this.foeHeroes) h.deployDelay = 0;
      },
      setExecTime: (tSec: number) => {
        this.execDirector.scrubTo(tSec);
      },
      cancelExecution: () => {
        this.execDirector.forceCancel();
        if (this.army) this.army.group.visible = this.execPrevArmyVis;
        if (this.siegeFx) this.siegeFx.group.visible = this.execPrevDestructVis;
        if (this.physWorld) this.physWorld.group.visible = this.execPrevPhysVis;
        this.battlefield?.setCinematicClean(false);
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
        this.postfx?.setKurosawa(0);
        this.syncMobileHud();
      },
      setPlayerPosForQA: (x: number, z: number, invulnSec = 0) => {
        const y = this.battlefield ? this.battlefield.heightAt(x, z) : 0;
        this.playerPos.set(x, y, z);
        if (invulnSec > 0) {
          this.hp = this.maxHp;
          this.playerHitInvuln = Math.max(this.playerHitInvuln, invulnSec);
        }
      },
      getHeroPosForQA: (heroId: string) => {
        const h = this.foeHeroes.find((x) => x.profile.id === heroId) ?? this.allyHeroes.find((x) => x.profile.id === heroId);
        return h ? { id: h.profile.id, x: h.pos.x, z: h.pos.z, alive: h.alive, deployDelay: h.deployDelay } : null;
      },
      triggerDuelVoice: (heroId?: string) => {
        const targetId = heroId ?? this.foeHeroes[0]?.profile.id ?? 'lubu';
        this.voice.onDuelStarted(targetId, this.buildVoiceContext());
        return this.voice.getDebugState();
      },
      // v9.8 QA hooks: Battle Intro flyover + Standoff Duel + Tactical Reticle
      isIntroActive: () => Boolean(this.battleIntro?.active),
      skipIntro: () => this.battleIntro?.skip(),
      scrubIntro: (tSec: number) => {
        if (this.battleIntro?.active) {
          this.battleIntro.scrubTo(tSec);
          this.postfx.render(0.016);
        }
      },
      startStandoff: (mode: 'gauntlet' | 'battle_duel' = 'gauntlet') => this.startStandoffMode(mode),
      cancelStandoff: () => this.standoff?.cancel(),
      isStandoffActive: () => Boolean(this.standoff?.active),
      debugStandoffPhase: (phase: 'intro' | 'holding' | 'flash' | 'impact_perfect' | 'verdict_perfect') => {
        if (!this.standoff?.active) return false;
        this.standoff.debugSetPhase(phase);
        this.postfx.render(0.016);
        return true;
      },
      testReticleV98: (range: 'none' | 'range' | 'sweet', threatDir?: 'top' | 'right' | 'bottom' | 'left', riposte = false) => {
        this.hud.setCrosshairRangeState(range);
        if (threatDir) this.hud.flashThreatArc(threatDir, 'parry');
        if (riposte) this.hud.flashRiposte(1800);
      },
      getAllyHeroIds: () => this.allyHeroes.map((h) => h.profile.id),
      getFoeHeroIds: () => this.foeHeroes.map((h) => h.profile.id),
      triggerTestHitstop: (sec = 0.085) => {
        this.hitstopTimer = sec;
        this.hud.flashHitmarker('kill');
        this.fovPunch = -4.2;
      },
      getPhysicsSnapshot: () => ({
        currentTimeScale: this.currentTimeScale,
        hitstopTimer: this.hitstopTimer,
        swingCamRoll: this.swingCamRoll,
        fov: this.camera.fov,
        fovPunch: this.fovPunch,
        headLagX: this.blade.headLagX,
        headLagY: this.blade.headLagY,
        stopCatchY: this.blade.stopCatchY,
        impactHoldX: this.blade.impactHoldX,
        impactHoldY: this.blade.impactHoldY,
        velX: this.blade.vel.x,
        velY: this.blade.vel.y,
        edgeRoll: this.blade.edgeRoll,
        avatarHeroId: this.avatarHeroId,
        weaponId: this.weaponId,
        roleId: this.roleId,
        voicePlayerOnly: this.voicePlayerOnly,
      }),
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
        this.foeHeroes.map((h) => ({
          id: h.profile.id,
          name: h.profile.nameZh,
          hp: h.hp,
          maxHp: h.maxHp,
          fort: h.fortitude,
          phase: h.bossPhase,
          flameBuff: h.flameBuffTimer,
          mounted: h.isMounted,
          alive: h.alive,
        })),
      triggerBossSkill: (heroId: string, skillId: HeroSkillId) => {
        const h = [...this.foeHeroes, ...this.allyHeroes].find((x) => x.profile.id === heroId && x.alive);
        if (!h) return { ok: false, reason: 'not_found' };
        h.daisHoldY = null;
        h.holdAtPost = false;
        h.deployDelay = 0;
        h.startSignatureSkill(this.playerPos, skillId);
        return { ok: true, id: h.profile.id, skill: skillId, phase: h.bossPhase, pos: h.pos.toArray() };
      },
      focusHeroFace: (heroId: string, dist = 1.08, yawOff = 0.28, pitchY = 0.06) => {
        const h = [...this.foeHeroes, ...this.allyHeroes].find((x) => x.profile.id === heroId);
        if (!h) return { ok: false };
        const headW = new THREE.Vector3();
        h.rig.root.updateMatrixWorld(true);
        h.rig.headPivot.getWorldPosition(headW);
        headW.y += 0.14;
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(h.rig.root.getWorldQuaternion(new THREE.Quaternion()));
        const ang = Math.atan2(fwd.x, fwd.z) + yawOff;
        const camPos = new THREE.Vector3(headW.x + Math.sin(ang) * dist, headW.y + pitchY, headW.z + Math.cos(ang) * dist);
        this.qaCamOverride = { pos: camPos, look: headW };
        if (this.fpRoot) this.fpRoot.visible = false;
        if (this.fpShield) this.fpShield.visible = false;
        this.camera.position.copy(camPos);
        this.camera.lookAt(headW);
        return { ok: true, head: headW.toArray(), cam: camPos.toArray() };
      },
      focusWorld: (cx: number, cy: number, cz: number, lx: number, ly: number, lz: number) => {
        this.qaCamOverride = { pos: new THREE.Vector3(cx, cy, cz), look: new THREE.Vector3(lx, ly, lz) };
        this.camera.position.set(cx, cy, cz);
        this.camera.lookAt(lx, ly, lz);
        return { ok: true };
      },
      clearQaCam: () => {
        this.qaCamOverride = null;
      },
      setHeroFlameAndGlow: (heroId: string, flameSec = 18, phase: 1 | 2 | 3 = 3) => {
        const h = [...this.foeHeroes, ...this.allyHeroes].find((x) => x.profile.id === heroId);
        if (!h) return { ok: false };
        h.flameBuffTimer = flameSec;
        h.bossPhase = phase;
        h.rig.setEyeGlow(phase >= 3 ? 0.95 : 0.4, 0xff2b10);
        return { ok: true };
      },
      // QA: put the camera exactly where asked and render that frame immediately (no camera director in the way)
      renderAt: (px: number, py: number, pz: number, lx: number, ly: number, lz: number) => {
        this.qaCamOverride = null;
        this.camera.position.set(px, py, pz);
        this.camera.lookAt(lx, ly, lz);
        this.camera.updateMatrixWorld(true);
        this.fpRoot.visible = false;
        if (this.fpShield) this.fpShield.visible = false;
        this.postfx.render(0.016);
        this.lastRenderCalls = this.renderer.info.render.calls;
        return { calls: this.lastRenderCalls };
      },
      renderNow: () => {
        this.postfx.render(0.016);
        this.hud.setWarmupToast(false);
        this.lastRenderCalls = this.renderer.info.render.calls;
      },
      // QA: name-and-shame scene growth (which group keeps piling up un-rendered objects?)
      sceneDump: () => {
        const rows: Array<{ idx: number; path: string; meshes: number; geos: number }> = [];
        const walk = (obj: THREE.Object3D, path: string, depth: number): { m: number; g: number } => {
          let m = 0;
          let g = 0;
          const seen = new Set<string>();
          for (const c of obj.children) {
            const nm = `${c.type}${c.name ? ':' + c.name : ''}`;
            const cnt = (seen.has(nm) ? '' : '') + nm;
            seen.add(nm);
            const r = walk(c, depth < 3 ? `${path}/${cnt}` : `${path}/*`, depth + 1);
            m += r.m + (c instanceof THREE.Mesh || c instanceof THREE.Line || c instanceof THREE.Points ? 1 : 0);
            g += r.g;
            if (c instanceof THREE.Mesh) g += 1;
          }
          return { m, g };
        };
        this.scene.children.forEach((c, i) => {
          const r = walk(c, `${c.type}${c.name ? ':' + c.name : ''}`, 0);
          rows.push({ idx: i, path: `${c.type}${c.name ? ':' + c.name : ''}`, meshes: r.m, geos: r.g });
        });
        rows.sort((a, b) => b.meshes - a.meshes);
        return rows.slice(0, 14);
      },
      // QA: fire one parry spark burst at a world point (for FX screenshots)
      showParryFx: (x: number, y: number, z: number) => {
        const p = new THREE.Vector3(x, y, z);
        this.fx.spawnSteelSparks(p, new THREE.Vector3(0, 0.4, 1), 34, 1.4);
        this.fx.spawnClashRing(p, true);
        this.siegeFx?.inkFx.spawnParryStarburst(p, 0xffd25a, 1.6);
        this.postfx.triggerImpactFlash(0xffe092, 0.36, 3.2);
        return true;
      },
      stepFx: (dt: number, steps: number) => {
        for (let i = 0; i < steps; i++) {
          this.fx.update(dt);
          this.siegeFx?.update(dt, this.simTime + i * dt, this.playerPos, () => {}, () => {}, this.camera.position);
        }
        return true;
      },
      // QA: force the player avatar visible at a spot so a blade build can be photographed standalone
      showAvatar: (x: number, z: number, yaw = 0) => {
        const rig = this.playerAvatarRig;
        if (!rig) return null;
        const y = this.battlefield ? this.battlefield.heightAt(x, z) : 0;
        rig.root.visible = true;
        rig.root.position.set(x, y, z);
        rig.root.rotation.set(0, yaw, 0);
        rig.root.updateMatrixWorld(true);
        return { pos: [x, y, z] };
      },
      // QA: world-space pose of the player avatar's weapon (for close-up screenshots of a blade build)
      playerWeaponPose: () => {
        const rig = this.playerAvatarRig;
        if (!rig) return null;
        const root = rig.weapon.root;
        root.updateWorldMatrix(true, true);
        const wspec = rig.weapon.spec;
        const tip = root.localToWorld(new THREE.Vector3(0, wspec.bladeLength + wspec.gripLength, 0));
        const base = root.localToWorld(new THREE.Vector3(0, wspec.gripLength, 0));
        const quat = new THREE.Quaternion();
        root.getWorldQuaternion(quat);
        const box = new THREE.Box3().setFromObject(root);
        return {
          tip: tip.toArray(), base: base.toArray(),
          box: { min: box.min.toArray(), max: box.max.toArray() },
          yaw: rig.root.rotation.y,
          rootPos: rig.root.position.toArray(),
          heroPos: rig.root.position.toArray(),
        };
      },
      // QA: temporary instrumentation — patch Object3D.add and blame the heaviest caller stack
      hookAdds: (count: boolean) => {
        const proto = THREE.Object3D.prototype as unknown as { add: (...o: THREE.Object3D[]) => void };
        if ((proto as unknown as { __hooked?: boolean }).__hooked) {
          (proto as unknown as { __count?: boolean }).__count = count;
          return { already: true };
        }
        const orig = proto.add;
        const hits: Record<string, number> = {};
        (window as unknown as Record<string, unknown>).__addHits = hits;
        proto.add = function (this: THREE.Object3D, ...objs: THREE.Object3D[]) {
          if ((proto as unknown as { __count?: boolean }).__count) {
            for (const o of objs) {
              const key = `${o.type}|${new Error().stack?.split('\n').slice(2, 7).map((s) => s.trim().replace(/^at\s+/, '').split(' ')[0]).join('<')}`;
              hits[key] = (hits[key] ?? 0) + 1;
            }
          }
          return orig.apply(this, objs);
        };
        (proto as unknown as { __hooked?: boolean }).__hooked = true;
        (proto as unknown as { __count?: boolean }).__count = count;
        return { already: false };
      },
      addHits: () => (window as unknown as Record<string, unknown>).__addHits ?? {},
      // QA: histogram of everything under a top-level child, keyed by ctor+material+userData keys, with samples
      scanLeak: (idx: number, byUuidOnly = false) => {
        const root = this.scene.children[idx];
        if (!root) return null;
        const hist = new Map<string, { n: number; samples: string[] }>();
        root.traverse((o) => {
          const asMesh = o as THREE.Mesh;
          if (!(asMesh.material || asMesh.geometry)) return;
          const mat = asMesh.material as THREE.Material | THREE.Material[] | undefined;
          const matType = Array.isArray(mat) ? 'multi' : mat ? `${mat.type}#${mat.uuid.slice(0, 6)}` : 'none';
          const ud = o.userData && Object.keys(o.userData).length ? Object.keys(o.userData).join(',') : '';
          const key = byUuidOnly ? `${matType}|${(o as THREE.Mesh).geometry?.uuid?.slice(0, 6) ?? '-'}` : `${o.type}|${(o as THREE.Mesh).geometry?.type ?? '-'}|${matType}|${ud}`;
          const cur = hist.get(key) ?? { n: 0, samples: [] };
          cur.n++;
          if (cur.samples.length < 2) {
            const p = new THREE.Vector3();
            o.getWorldPosition(p);
            cur.samples.push(`${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}${o.visible ? '' : ' (hidden)'}`);
          }
          hist.set(key, cur);
        });
        return { idx, children: root.children.length, rows: [...hist.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8) };
      },
      // QA: for an un-named top-level group, list the leaf object names that keep growing
      groupLeaves: (idx: number) => {
        const root = this.scene.children[idx];
        if (!root) return [];
        const counts = new Map<string, number>();
        root.traverse((o) => {
          if (o === root) return;
          if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points) {
            const key = `${o.type}|${o.geometry?.type ?? '?'}|${o.material && (o.material as THREE.Material).type}`;
            counts.set(key, (counts.get(key) || 0) + 1);
          }
        });
        let maxDepth = 0;
        root.traverse((o) => { let d = 0; let c: THREE.Object3D | null = o; while (c && c !== root) { d++; c = c.parent; } if (d > maxDepth) maxDepth = d; });
        return { total: root.children.length, maxDepth, leaves: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10) };
      },
      dumpDeep: (idx: number) => {
        const root = this.scene.children[idx];
        if (!root) return [];
        const out: Array<{ path: string; n: number }> = [];
        const walk = (o: THREE.Object3D, path: string, depth: number) => {
          const counts = new Map<string, number>();
          for (const c of o.children) {
            const k = `${c.type}${c.name ? ':' + c.name : ''}${c.userData?.kind ? '[' + c.userData.kind + ']' : ''}`;
            counts.set(k, (counts.get(k) || 0) + 1);
          }
          if (o.children.length > 12 && depth < 4) {
            for (const [k, v] of [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) out.push({ path: path + '/' + k, n: v });
          }
          for (const c of o.children) if (c.children.length) walk(c, depth < 3 ? path + '/' + c.type : path + '/*', depth + 1);
        };
        walk(root, root.type, 0);
        return out.sort((a, b) => b.n - a.n).slice(0, 12);
      },
      // QA: depth meter — hide whole scene groups one by one to attribute GPU draw time
      benchVisibilityGroups: (frames = 20) => {
        const qa = this as unknown as {
          __benchOnce: () => number;
        };
        void qa;
        const render = (): number => {
          const a = performance.now();
          this.postfx.render(1 / 60);
          // force the GPU to flush so the timing covers real raster work, not just submission
          const gl = this.renderer.getContext();
          gl.finish();
          return performance.now() - a;
        };
        const med = (arr: number[]): number => {
          const s = arr.slice().sort((x, y) => x - y);
          return +(s[Math.floor(s.length / 2)] ?? 0).toFixed(2);
        };
        for (let w = 0; w < 4; w++) render();
        const base: number[] = [];
        for (let i = 0; i < frames; i++) base.push(render());
        const rows: Array<{ idx: number; name: string; ms: number; calls: number; deltaMs: number }> = [];
        for (let idx = 0; idx < this.scene.children.length; idx++) {
          const child = this.scene.children[idx];
          if (!child.visible) continue;
          if (child === this.camera) continue;
          child.visible = false;
          for (let w = 0; w < 2; w++) render();
          const t: number[] = [];
          for (let i = 0; i < frames; i++) t.push(render());
          const calls = this.renderer.info.render.calls;
          child.visible = true;
          rows.push({
            idx,
            name: `${child.type}${child.name ? ':' + child.name : ''}`,
            ms: med(t),
            calls,
            deltaMs: +(med(base) - med(t)).toFixed(2),
          });
        }
        rows.sort((a, b) => b.deltaMs - a.deltaMs);
        return { baseMs: med(base), baseCalls: this.lastRenderCalls || this.renderer.info.render.calls, rows };
      },
      // QA: re-run the lossless static batcher over every hero rig + battlefield right now (A/B perf probe)
      rebatchStatic: () => {
        let saved = 0;
        for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
          saved += mergeRigidPivotByMaterial(h.rig.root, { deep: true });
        }
        if (this.battlefield) saved += mergeRigidPivotByMaterial(this.battlefield.group, { deep: true });
        this.postfx.render(1 / 60);
        return { savedCalls: saved, calls: this.renderer.info.render.calls };
      },
      // QA: list direct children names of a scene root (identify mystery groups)
      rootKids: (idx: number) => {
        const root = this.scene.children[idx];
        if (!root) return null;
        return root.children.map((c) => {
          const mats: string[] = [];
          let meshes = 0;
          c.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            meshes++;
            if (mats.length < 3 && m.material) mats.push((m.material as THREE.Material).type + '#' + (m.material as THREE.Material).uuid.slice(0, 4));
          });
          const p = new THREE.Vector3();
          c.getWorldPosition(p);
          return `${c.type}${c.name ? ':' + c.name : ''}${c.visible ? '' : '(hid)'} k=${c.children.length} mesh=${meshes} @${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)} ${mats.join(',')}`;
        });
      },
      // QA: who is actually issuing draw calls right now? (visible meshes per root, with scale/opacity)
      // QA: census inside ONE scene root, grouped by material identity (find shared-material merge wins)
      censusRoot: (idx: number) => {
        const root = this.scene.children[idx];
        if (!root) return null;
        const byMat = new Map<string, { n: number; meshes: string[]; castShadow: boolean }>();
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.material) return;
          const mat = m.material as THREE.Material;
          const k = `${mat.type}#${mat.uuid.slice(0, 6)}`;
          const cd = byMat.get(k) ?? { n: 0, meshes: [], castShadow: !!m.castShadow };
          cd.n++;
          if (cd.meshes.length < 3) cd.meshes.push(`${o.name || o.type}(${m.geometry?.type ?? "?"})`);
          byMat.set(k, cd);
        });
        const arr = [...byMat.entries()].map(([k, v]) => ({ k, ...v })).sort((a, b) => b.n - a.n);
        return { unique: arr.length, totalMeshes: arr.reduce((s, r) => s + r.n, 0), rows: arr.slice(0, 12) };
      },
      // QA: what's the postfx path doing? (composer vs direct, and every pass state)
      postfxState: () => ({
        direct: (this.postfx as unknown as { directFastPath: boolean }).directFastPath,
        ao: this.postfx.aoEnabled,
        bloom: this.postfx.bloomEnabled,
        quality: this.postfx.currentQuality,
        passes: this.postfx.composer.passes.map((p) => `${p.constructor.name}${(p as { enabled?: boolean }).enabled === false ? '(off)' : ''}`),
        composerTargets: [this.postfx.composer.renderTarget1.width, this.postfx.composer.renderTarget1.height],
      }),
      drawCallOwners: () => {
        const rows: Array<{ root: string; visibleMeshes: number; visibleTris: number; samples: string[] }> = [];
        for (const root of this.scene.children) {
          let n = 0;
          let tris = 0;
          const samples: string[] = [];
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh && !(o as THREE.Points).isPoints && !(o as THREE.Line).isLine) return;
            let vis = true;
            let cur: THREE.Object3D | null = o;
            while (cur) { if (!cur.visible) { vis = false; break; } cur = cur.parent; }
            if (!vis) return;
            n++;
            const g = m.geometry as THREE.BufferGeometry | undefined;
            if (g?.index) tris += g.index.count / 3;
            else if (g?.attributes?.position) tris += g.attributes.position.count / 3;
            if (samples.length < 4) {
              const sc = o.scale;
              samples.push(`${o.name || o.type} s=${sc.x.toFixed(3)},${sc.y.toFixed(3)},${sc.z.toFixed(3)}`);
            }
          });
          if (n > 0) rows.push({ root: `#${this.scene.children.indexOf(root)} ${root.type}${root.name ? ':' + root.name : ''}`, visibleMeshes: n, visibleTris: Math.round(tris), samples });
        }
        rows.sort((a, b) => b.visibleMeshes - a.visibleMeshes);
        return rows.slice(0, 14);
      },
      // QA: cumulative visibility curve — hide scene roots one at a time (biggest first) and re-measure
      benchCumulative: (frames = 10) => {
        const render = (sync: boolean): number => {
          const a = performance.now();
          this.postfx.render(1 / 60);
          if (sync) this.renderer.getContext().finish();
          return performance.now() - a;
        };
        const med = (arr: number[]): number => {
          const s = arr.slice().sort((x, y) => x - y);
          return +(s[Math.floor(s.length / 2)] ?? 0).toFixed(2);
        };
        const measure = (): { js: number; gpu: number; calls: number } => {
          for (let w = 0; w < 2; w++) render(false);
          const js: number[] = [];
          for (let i = 0; i < frames; i++) js.push(render(false));
          for (let w = 0; w < 2; w++) render(true);
          const gpu: number[] = [];
          for (let i = 0; i < frames; i++) gpu.push(render(true));
          return { js: med(js), gpu: med(gpu), calls: this.renderer.info.render.calls };
        };
        const orig = this.scene.children.map((c) => c.visible);
        const order = this.scene.children
          .map((c, i) => ({ i, c }))
          .filter((x) => x.c !== this.camera)
          .sort((a, b) => b.c.children.length - a.c.children.length);
        const rows: Array<{ step: string; js: number; gpu: number; calls: number }> = [];
        const m0 = measure();
        rows.push({ step: 'baseline', ...m0 });
        for (const { i, c } of order) {
          if (c.children.length === 0) continue;
          c.visible = false;
          const m = measure();
          rows.push({ step: `hide ${c.type}${c.name ? ':' + c.name : ''}#${i}`, ...m });
        }
        this.scene.children.forEach((c, i) => { c.visible = orig[i]; });
        return rows;
      },
      // QA: material / draw-call census (are hero meshes sharing materials, or 1 material per part?)
      drawCensus: () => {
        const byMat = new Map<THREE.Material, number>();
        let meshes = 0;
        let instanced = 0;
        const perRoot: Array<{ name: string; meshes: number; mats: number; batched: number }> = [];
        this.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if ((m as THREE.InstancedMesh).isInstancedMesh) { instanced++; return; }
          if (!m.isMesh || !m.material) return;
          meshes++;
          const mat = m.material as THREE.Material;
          byMat.set(mat, (byMat.get(mat) ?? 0) + 1);
        });
        for (const root of this.scene.children) {
          let rm = 0;
          let rb = 0;
          const matSet = new Set<THREE.Material>();
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.material || (m as THREE.InstancedMesh).isInstancedMesh) return;
            rm++;
            if (m.name === 'batched_static') rb++;
            matSet.add(m.material as THREE.Material);
          });
          if (rm > 0) perRoot.push({ name: `${root.type}${root.name ? ':' + root.name : ''}`, meshes: rm, mats: matSet.size, batched: rb });
        }
        const multi = [...byMat.values()].filter((n) => n > 1).length;
        const singleton = [...byMat.values()].filter((n) => n === 1).length;
        perRoot.sort((a, b) => b.meshes - a.meshes);
        return { meshes, instanced, uniqueMats: byMat.size, matsUsedTwice: multi, matsUsedOnce: singleton, perRoot: perRoot.slice(0, 12) };
      },
      // QA: dedupe visually-identical materials across the whole scene, then re-batch everything.
      // This is the ceiling for "share one material instance" — if it's a big win, do it at build time.
      dedupeAndRebatch: () => {
        const keys = new Map<string, THREE.Material>();
        const matKey = (m: THREE.Material): string => {
          const any = m as unknown as Record<string, unknown>;
          const parts: string[] = [m.type, String(m.side), String(m.transparent), String(m.blending), String(m.alphaTest), String(m.depthWrite), String(m.depthTest), String(m.vertexColors), String(m.toneMapped)];
          if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const sm = m as THREE.MeshStandardMaterial;
            parts.push(String(sm.color?.getHex()), String(sm.roughness), String(sm.metalness), String(sm.emissive?.getHex()), String(sm.emissiveIntensity));
            parts.push(String(sm.map?.uuid), String(sm.normalMap?.uuid), String(sm.roughnessMap?.uuid), String(sm.metalnessMap?.uuid), String(sm.aoMap?.uuid), String(sm.emissiveMap?.uuid), String(sm.alphaMap?.uuid), String(sm.normalScale?.x), String(sm.normalScale?.y));
            parts.push(String(sm.envMapIntensity), String(sm.flatShading), String(sm.vertexColors));
            if (sm.emissive) parts.push(String((sm as unknown as Record<string, unknown>).emissive));
          }
          if (any.onBeforeCompile && !(m as THREE.ShaderMaterial).isShaderMaterial) parts.push('obc');
          return parts.join('|');
        };
        const remap = new Map<THREE.Material, THREE.Material>();
        let before = 0;
        let after = 0;
        const seen = new Set<THREE.Material>();
        this.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
          const mat = m.material as THREE.Material;
          if ((mat as THREE.ShaderMaterial).isShaderMaterial) return;
          if (mat.transparent) return; // keep transparency ordering untouched
          before++;
          const k = matKey(mat);
          const hit = keys.get(k);
          if (hit && hit !== mat) { remap.set(mat, hit); m.material = hit; }
          else { keys.set(k, mat); m.material = mat; }
          seen.add(m.material as THREE.Material);
        });
        const beforeMats = (() => {
          const set = new Set<string>();
          this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.material && !Array.isArray(m.material)) set.add((m.material as THREE.Material).uuid); });
          return set.size;
        })();
        after = seen.size;
        let saved = 0;
        for (const h of [...this.allyHeroes, ...this.foeHeroes]) saved += mergeRigidPivotByMaterial(h.rig.root, { deep: true });
        if (this.battlefield) saved += mergeRigidPivotByMaterial(this.battlefield.group, { deep: true });
        for (const c of this.scene.children) {
          if (c.name.startsWith('npc-warhorse-')) saved += mergeRigidPivotByMaterial(c, { deep: true });
        }
        this.postfx.render(1 / 60);
        return { remapped: remap.size, meshesTouched: before, beforeMats, afterMats: after, savedCalls: saved, calls: this.renderer.info.render.calls };
      },
      // QA: who owns the biggest duplicate-material group? (owner path + where created)
      dupOwners: () => {
        const byKey = new Map<string, THREE.Material[]>();
        const owner = new Map<THREE.Material, string[]>();
        const all = new Set<THREE.Material>();
        this.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
          const mat = m.material as THREE.Material;
          all.add(mat);
          let path = '';
          let c: THREE.Object3D | null = m;
          while (c) { path = `${c.name || c.type}/${path}`; c = c.parent; }
          const arr = owner.get(mat) ?? [];
          if (arr.length < 2) arr.push(path);
          owner.set(mat, arr);
        });
        for (const mat of all) {
          const k = materialRenderKey(mat);
          if (!k) continue;
          const a = byKey.get(k) ?? [];
          a.push(mat);
          byKey.set(k, a);
        }
        const groups = [...byKey.entries()].filter(([, v]) => v.length > 3).sort((a, b) => b[1].length - a[1].length).slice(0, 4);
        return groups.map(([, mats]) => ({
          n: mats.length,
          type: mats[0].type,
          color: (mats[0] as THREE.MeshBasicMaterial).color?.getHexString?.() ?? '-',
          keepUnique: Boolean(mats[0].userData?.keepUnique),
          obc: typeof (mats[0] as unknown as { onBeforeCompile?: () => void }).onBeforeCompile === 'function',
          owners: owner.get(mats[0]) ?? [],
        }));
      },
      // QA: why does dedupeMaterials() refuse to collapse these? show the divergent key segment
      dupWhy: () => {
        const byKey = new Map<string, THREE.Material[]>();
        const all = new Set<THREE.Material>();
        this.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
          all.add(m.material as THREE.Material);
        });
        for (const mat of all) {
          const k = materialRenderKey(mat);
          if (!k) continue;
          const a = byKey.get(k) ?? [];
          a.push(mat);
          byKey.set(k, a);
        }
        const out: string[] = [];
        for (const [, mats] of byKey) {
          if (mats.length < 2) continue;
          const segs = mats.map((m) => materialRenderKey(m)!.split('|'));
          const base = segs[0];
          const diffs: string[] = [];
          for (let i = 0; i < base.length; i++) {
            const vals = new Set(segs.map((s) => s[i]));
            if (vals.size > 1) diffs.push(`seg${i}=[${[...vals].join(',')}]`);
          }
          out.push(`${mats.length}x ${mats[0].type} ${diffs.join(' ') || 'NO-DIFF'}`);
        }
        return { groups: out.length, detail: out.slice(0, 10) };
      },
      // QA: how many material instances are actually duplicates, and why?
      dupAudit: () => {
        const byKey = new Map<string, { n: number; sample: string }>();
        const all = new Set<THREE.Material>();
        this.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
          const mat = m.material as THREE.Material;
          if ((mat as THREE.ShaderMaterial).isShaderMaterial) return;
          all.add(mat);
        });
        for (const mat of all) {
          const k = materialRenderKey(mat);
          if (k === null) { byKey.set('UNIQUE:' + mat.uuid.slice(0, 6) + ':' + mat.type, { n: 1, sample: 'nokey' }); continue; }
          const hit = byKey.get(k);
          if (hit) hit.n++;
          else byKey.set(k, { n: 1, sample: `${mat.type}#${mat.uuid.slice(0, 5)}` });
        }
        const dup = [...byKey.values()].filter((v) => v.n > 1);
        return {
          totalMats: all.size,
          distinctKeys: byKey.size,
          dupGroups: dup.length,
          dupMats: dup.reduce((s, v) => s + v.n, 0),
          top: dup.sort((a, b) => b.n - a.n).slice(0, 8).map((v) => `${v.n}x ${v.sample}`),
        };
      },
      // QA: does the hero rig contain mirrored sub-pivots? (that would explain unmerged buckets)
      heroMirrorAudit: (idx: number) => {
        const root = this.scene.children[idx];
        if (!root) return null;
        root.updateMatrixWorld(true);
        const res: Array<{ path: string; det: string; meshes: number }> = [];
        const walk = (o: THREE.Object3D, path: string) => {
          let n = 0;
          o.traverse((c) => { if ((c as THREE.Mesh).isMesh && !(c as THREE.InstancedMesh).isInstancedMesh) n++; });
          const d = o.matrixWorld.determinant();
          if (Math.abs(d) < 1e-6 || d < 0) res.push({ path, det: d.toFixed(4), meshes: n });
          for (const c of o.children) if (c.type === 'Group') walk(c, `${path}/${c.name || c.type}`);
        };
        walk(root, root.name || root.type);
        return res.slice(0, 20);
      },
      // QA: why don't these merge? dump the split keys for a root
      mergeWhy: (idx: number) => {
        const root = this.scene.children[idx];
        if (!root) return null;
        root.updateMatrixWorld(true);
        const map = new Map<string, number>();
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
          const mat = m.material as THREE.Material;
          if (mat.userData?.noBatch || (mat as THREE.ShaderMaterial).isShaderMaterial) return;
          if ((m as THREE.InstancedMesh).isInstancedMesh) return;
          const g = m.geometry;
          const key = `${mat.uuid.slice(0, 6)} ${mat.type} cs${m.castShadow ? 1 : 0} rs${m.receiveShadow ? 1 : 0} ro${m.renderOrder} fc${m.frustumCulled ? 1 : 0} uv${g.attributes.uv ? 1 : 0} col${g.attributes.color ? 1 : 0}${g.attributes.color && g.attributes.color.itemSize !== 3 ? '(c' + g.attributes.color.itemSize + ')' : ''}`;
          map.set(key, (map.get(key) ?? 0) + 1);
        });
        const rows = [...map.entries()].sort((a, b) => b[1] - a[1]);
        return rows.slice(0, 20).map(([k, n]) => `${String(n).padStart(3)} ${k}`);
      },
      // QA: figure out which geometry attribute sets block the lossless static batch
      rebatchDiag: () => {
        const diag: Array<{ n: number; mesh: number; mats: number; buckets: Record<string, number> }> = [];
        for (const root of this.scene.children) {
          let mesh = 0;
          let before = this.renderer.info.render.calls;
          void before;
          const mats = new Set<string>();
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.material || (m as THREE.InstancedMesh).isInstancedMesh) return;
            mesh++;
            mats.add((m.material as THREE.Material).uuid);
          });
          const buckets: Record<string, number> = {};
          for (const mat of mats) buckets[mat] = 0;
          diag.push({ n: root.children.length, mesh, mats: mats.size, buckets: {} });
        }
        return diag;
      },
      // QA: per-root recount of mergeable buckets BEFORE/after the lossless batcher
      mergeAudit: () => {
        const audit = (root: THREE.Object3D) => {
          root.updateMatrixWorld(true);
          const buckets = new Map<string, { n: number; reasons: Record<string, number> }>();
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.material || Array.isArray(m.material)) return;
            const mat = m.material as THREE.Material;
            if (mat.userData?.noBatch) return;
            if ((mat as THREE.ShaderMaterial).isShaderMaterial) return;
            if ((m as THREE.InstancedMesh).isInstancedMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return;
            const g = m.geometry;
            const key = `${mat.uuid}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}|${m.renderOrder}|${m.frustumCulled ? 1 : 0}|${g.attributes.uv ? 1 : 0}|${g.attributes.color ? 1 : 0}`;
            const b = buckets.get(key) ?? { n: 0, reasons: {} };
            b.n++;
            if (m.children.length > 0) b.reasons.hasChildren = (b.reasons.hasChildren ?? 0) + 1;
            if (g.morphAttributes?.position?.length) b.reasons.morph = (b.reasons.morph ?? 0) + 1;
            if (g.attributes.color && g.attributes.color.itemSize !== 3) b.reasons.colorItem = (b.reasons.colorItem ?? 0) + 1;
            buckets.set(key, b);
          });
          let singles = 0;
          let multi = 0;
          let multiMeshes = 0;
          for (const b of buckets.values()) {
            if (b.n >= 2) { multi++; multiMeshes += b.n; } else singles++;
          }
          return { uniqueBuckets: buckets.size, singletonBuckets: singles, mergeableBuckets: multi, mergeableMeshes: multiMeshes };
        };
        return this.scene.children.map((c, i) => ({
          i,
          name: `${c.type}${c.name ? ':' + c.name : ''}`,
          ...audit(c),
        })).filter((r) => r.uniqueBuckets > 0).sort((a, b) => b.mergeableMeshes - a.mergeableMeshes);
      },
      // QA: live DPR cap change without touching saved profile (A/B resolution cost)
      // QA: hero-screen-coverage — how many of the 6 generals are actually on screen and how big?
      // QA: freeze the LOD tier for every general so before/after frames can be diffed pixel-exactly.
      forceHeroLodTier: (tier: number | null) => {
        for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
          h.rig.root.userData.__lodLocked = tier;
          if (tier !== null) h.rig.setLodTier(tier);
        }
        return true;
      },
      // QA: screen-space box of a general + its mount, so LOD A/Bs can be scored on the pixels that
      // actually belong to the character instead of the whole frame.
      heroScreenBox: (id: string) => {
        const h = [...this.allyHeroes, ...this.foeHeroes].find((x) => x.profile.id === id);
        if (!h) return null;
        const box = new THREE.Box3();
        const push = (o: THREE.Object3D, includeProxy: boolean) => {
          o.traverse((c) => {
            const m = c as THREE.Mesh;
            if (!m.isMesh) return;
            if (Boolean(m.userData.__proxyPart) !== includeProxy) return;
            let vis = true;
            for (let cur: THREE.Object3D | null = c; cur; cur = cur.parent) if (!cur.visible) { vis = false; break; }
            if (!vis) return;
            const g = m.geometry as THREE.BufferGeometry;
            if (!g.boundingBox) g.computeBoundingBox();
            const b = g.boundingBox!.clone().applyMatrix4(m.matrixWorld);
            box.union(b);
          });
        };
        push(h.rig.root, false);
        if (h.mountRig) push(h.mountRig.root, false);
        if (box.isEmpty()) return null;
        const vp = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
        for (const sx of [box.min.x, box.max.x]) for (const sy of [box.min.y, box.max.y]) for (const sz of [box.min.z, box.max.z]) {
          const v = new THREE.Vector3(sx, sy, sz).applyMatrix4(vp);
          const px = (v.x * 0.5 + 0.5) * this.canvas.width;
          const py = (-v.y * 0.5 + 0.5) * this.canvas.height;
          x0 = Math.min(x0, px); x1 = Math.max(x1, px);
          y0 = Math.min(y0, py); y1 = Math.max(y1, py);
        }
        return { x0: Math.round(x0), x1: Math.round(x1), y0: Math.round(y0), y1: Math.round(y1) };
      },
      // QA: hide just the far-field proxies (the articulated rig keeps its last LOD state) so an A/B
      // can prove which pixels belong to the proxy.
      setHeroLodEnabled: (on: boolean) => {
        this.heroLodDisabled = !on;
        if (!on) {
          for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
            h.rig.setLodTier(0);
            h.mountRig?.setLodTier(0);
          }
        } else {
          this.updateHeroScreenLod();
        }
        return !this.heroLodDisabled;
      },
      setProxyVisible: (vis: boolean) => {
        let n = 0;
        for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
          h.rig.root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh && m.userData.__proxyPart) {
              m.visible = vis;
              n++;
            }
          });
        }
        return n;
      },
      // QA: force every proxy vertex colour to a solid value (proves whether the colour attribute is
      // actually reaching the shader).
      setProxyVertexColor: (r: number, g: number, b: number) => {
        let n = 0;
        for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
          h.rig.root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.userData.__proxyPart) return;
            const c = m.geometry.attributes.color as THREE.BufferAttribute | undefined;
            if (!c) return;
            for (let i = 0; i < c.count; i++) c.setXYZ(i, r, g, b);
            c.needsUpdate = true;
            n++;
          });
        }
        return n;
      },
      // QA: per-material colour that got baked into the hero proxy.
      proxyColorAudit: () => {
        const rows: Array<{ mat: string; color: string; map: string; avg: string; baked: string; verts: number }> = [];
        for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
          if (h.profile.id !== 'lubu') continue;
          const proxy = h.rig.root.children.find((c) => (c as THREE.Mesh).userData?.__proxyPart) as THREE.Mesh | undefined;
          if (!proxy) break;
          const c = proxy.geometry.attributes.color as THREE.BufferAttribute;
          rows.push({ mat: (proxy.material as THREE.Material).type, color: 'forced', map: '-', avg: '-', baked: `${c.getX(0).toFixed(3)},${c.getY(0).toFixed(3)},${c.getZ(0).toFixed(3)}`, verts: c.count });
        }
        return rows;
      },
      tuneProxyMat: (p: { metalness?: number; roughness?: number; envMapIntensity?: number; colorMul?: number }) => {
        if (p.metalness !== undefined) PROXY_MATERIAL.metalness = p.metalness;
        if (p.roughness !== undefined) PROXY_MATERIAL.roughness = p.roughness;
        if (p.envMapIntensity !== undefined) PROXY_MATERIAL.envMapIntensity = p.envMapIntensity;
        if (p.colorMul !== undefined) PROXY_MATERIAL.color.setScalar(p.colorMul);
        PROXY_MATERIAL.needsUpdate = true;
        return { metalness: PROXY_MATERIAL.metalness, roughness: PROXY_MATERIAL.roughness, envMapIntensity: PROXY_MATERIAL.envMapIntensity, color: PROXY_MATERIAL.color.getHexString() };
      },
      // QA: what does one general's draw-call budget actually look like while visible?
      // QA: what a scene-level group is made of (materials, triangle sizes, duplicate buckets).
      groupAudit: (index: number) => {
        const root = this.scene.children[index];
        if (!root) return null;
        const byMat = new Map<string, { n: number; tris: number; sample: string }>();
        let total = 0;
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          let vis = true;
          for (let cur: THREE.Object3D | null = o; cur; cur = cur.parent) if (!cur.visible) { vis = false; break; }
          if (!vis) return;
          total++;
          const mat = m.material as THREE.Material;
          const key = `${mat.type}#${mat.id}`;
          const tris = Math.round((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3);
          const e = byMat.get(key) ?? { n: 0, tris: 0, sample: m.name || o.parent?.name || '' };
          e.n++;
          e.tris += tris;
          byMat.set(key, e);
        });
        return {
          name: root.name || root.type,
          total,
          buckets: [...byMat.entries()].map(([k, v]) => ({ mat: k, ...v })).sort((a, b) => b.n - a.n).slice(0, 24),
        };
      },
      // QA: name + material + size of every visible mesh under a scene root.
      groupMeshes: (index: number) => {
        const root = this.scene.children[index];
        if (!root) return [];
        const rows: any[] = [];
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          let vis = true;
          for (let cur: THREE.Object3D | null = o; cur; cur = cur.parent) if (!cur.visible) { vis = false; break; }
          if (!vis) return;
          const mat = m.material as THREE.Material;
          const tris = Math.round((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3);
          let path = '';
          for (let cur: THREE.Object3D | null = m; cur && cur !== root; cur = cur.parent) path = (cur.name || cur.type) + (path ? '/' + path : '');
          rows.push({ path, mat: `${mat.type}#${mat.id}`, tris, prog: (mat as THREE.ShaderMaterial).isShaderMaterial ? 'shader' : '' });
        });
        return rows;
      },
      // QA: where does a frame go? js (CPU submit) vs full (CPU+GPU via readPixels sync), and how much
      // of the GPU side is the sky, the shadow cascades, or the scene itself.
      frameBudget: (frames = 8) => {
        const gl = this.renderer.getContext();
        const px = new Uint8Array(4);
        const time = (fn: () => void): number => {
          const a = performance.now();
          fn();
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          return performance.now() - a;
        };
        const pick = (arr: number[]): number => {
          const s = arr.slice().sort((x, y) => x - y);
          return +(s[Math.floor(s.length / 2)] ?? 0).toFixed(2);
        };
        for (let i = 0; i < 2; i++) this.postfx.render(1 / 60);
        const js: number[] = [];
        for (let i = 0; i < frames; i++) {
          const a = performance.now();
          this.postfx.render(1 / 60);
          js.push(performance.now() - a);
        }
        const full: number[] = [];
        for (let i = 0; i < frames; i++) full.push(time(() => this.postfx.render(1 / 60)));
        return {
          jsMed: pick(js),
          fullMed: pick(full),
          calls: this.renderer.info.render.calls,
          tris: this.renderer.info.render.triangles,
          dpr: this.renderer.getPixelRatio(),
          canvas: `${this.canvas.width}x${this.canvas.height}`,
          shadow: this.gfxSettings.shadowMode,
          shadowMapSize: this.renderer.shadowMap.enabled ? 2048 : 0,
        };
      },
      // QA: how much vertex work did the static geometry LOD remove, and does the silhouette hold?

      heroMeshAudit: (id: string) => {
        const h = [...this.allyHeroes, ...this.foeHeroes].find((x) => x.profile.id === id);
        if (!h) return null;
        const rows: any[] = [];
        h.rig.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          let vis = true;
          for (let cur: THREE.Object3D | null = o; cur; cur = cur.parent) if (!cur.visible) { vis = false; break; }
          // Name the nearest pivot AND the object that actually has >1 mesh (the batched bucket).
          let path = '';
          let depth = 0;
          for (let cur: THREE.Object3D | null = m.parent; cur && cur !== h.rig.root; cur = cur.parent, depth++) {
            const n = cur.children.filter((c) => (c as THREE.Mesh).isMesh).length;
            path = `${depth}:${n}${cur.name ? ':' + cur.name : ''}/` + path;
          }
          const mat = m.material as THREE.Material;
          rows.push({ vis, path, mat: mat.type + '#' + mat.id, tris: Math.round((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3), proxy: Boolean(m.userData.__proxyPart) });
        });
        return rows;
      },
      heroProxyAudit: () => {
        const out: any[] = [];
        for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
          const meshes: any[] = [];
          const colAttr = (() => {
            let n = 0, r = 0, g = 0, b = 0, has = false;
            h.rig.root.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh || !m.userData.__proxyPart) return;
              const c = m.geometry.attributes.color as THREE.BufferAttribute | undefined;
              if (c) { has = true; for (let i = 0; i < c.count; i++) { r += c.getX(i); g += c.getY(i); b += c.getZ(i); n++; } }
            });
            return { has, n, avg: n ? [+(r / n).toFixed(3), +(g / n).toFixed(3), +(b / n).toFixed(3)] : null };
          })();
          const proxyMat = (() => {
            let out: any = null;
            h.rig.root.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh || !m.userData.__proxyPart || out) return;
              const mat = m.material as THREE.MeshStandardMaterial;
              out = { vertexColors: mat.vertexColors, metalness: mat.metalness, roughness: mat.roughness, color: mat.color.getHexString(), hasMap: Boolean(mat.map) };
            });
            return out;
          })();
          out.push({ id: h.profile.id, colAttr, proxyMat });
          h.rig.root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.userData.__proxyPart) return;
            const mat = m.material as THREE.Material;
            meshes.push({ mat: mat.type + '#' + mat.id, v: Math.round((m.geometry.attributes.position?.count ?? 0) / 3) });
          });
          out.push({ id: h.profile.id, n: meshes.length, meshes });
        }
        return out;
      },
      heroCoverage: () => {
        const cam = this.camera;
        cam.updateMatrixWorld(true);
        const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
        const out: Array<{ id: string; side: string; onScreen: boolean; screenH: number; dist: number; dc: number; proxyN: number; bodyN: number; proxyTris: number; tier: number; sx: number; sy: number }> = [];
        for (const h of [...this.allyHeroes, ...this.foeHeroes]) {
          const d = h.pos.distanceTo(cam.position);
          let onScreen = false;
          let screenH = 0;
          let sx = -1;
          let sy = -1;
          for (const anchorY of [0.02, 1.7]) {
            const v = new THREE.Vector3(h.pos.x, h.pos.y + anchorY, h.pos.z).applyMatrix4(vp);
            if (v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1) {
              onScreen = true;
              sx = Math.round((v.x * 0.5 + 0.5) * this.canvas.width);
              sy = Math.round((-v.y * 0.5 + 0.5) * this.canvas.height);
            }
          }
          // height in pixels of a 1.8m figure
          const px = (1.8 / (2 * Math.tan((cam.fov * Math.PI) / 360) * Math.max(0.1, d))) * this.canvas.height;
          screenH = Math.round(px);
          let dc = 0;
          h.rig.root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            let vis = true;
            let cur: THREE.Object3D | null = o;
            while (cur) { if (!cur.visible) { vis = false; break; } cur = cur.parent; }
            if (vis) dc++;
          });
          // Breakdown at tier 2: how much of the visible mesh count is proxy vs leftover body.
          let proxyN = 0;
          let bodyN = 0;
          h.rig.root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            let vis = true;
            let cur: THREE.Object3D | null = o;
            while (cur) { if (!cur.visible) { vis = false; break; } cur = cur.parent; }
            if (!vis) return;
            if (m.userData.__proxyPart) proxyN++;
            else bodyN++;
          });
          let heroTris = 0;
          h.rig.root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const g = m.geometry;
            const idx = g.index ? g.index.count : (g.attributes.position?.count ?? 0);
            if (m.userData.__proxyPart) heroTris += idx / 3;
          });
          out.push({ id: h.profile.id, side: h.side, onScreen, screenH, dist: Math.round(d), dc, proxyN, bodyN, proxyTris: Math.round(heroTris), sx, sy,
            tier: (h.rig.root.userData.__lodTier ?? 0) as number });
        }
        return out.sort((a, b) => b.dc - a.dc);
      },
      // QA: is frustum culling actually removing off-screen geometry? (look at sky = floor for DC)
      benchFrustum: () => {
        const gl = this.renderer.getContext();
        const px = new Uint8Array(4);
        const run = (): number => {
          this.postfx.render(1 / 60);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          return this.renderer.info.render.calls;
        };
        run();
        const normal = run();
        const pos = this.camera.position.clone();
        const quat = this.camera.quaternion.clone();
        const fov = this.camera.fov;
        // point straight at the sky
        this.camera.rotation.set(-Math.PI / 2 + 0.05, 0, 0);
        this.camera.updateMatrixWorld(true);
        run();
        const sky = run();
        // look at the ground behind the start
        this.camera.rotation.set(Math.PI / 2 - 0.05, Math.PI, 0);
        this.camera.updateMatrixWorld(true);
        run();
        const behind = run();
        this.camera.position.copy(pos);
        this.camera.quaternion.copy(quat);
        this.camera.fov = fov;
        this.camera.updateMatrixWorld(true);
        let noCull = 0;
        this.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || m.frustumCulled) return;
          let vis = true;
          let cur: THREE.Object3D | null = o;
          while (cur) { if (!cur.visible) { vis = false; break; } cur = cur.parent; }
          if (vis) noCull++;
        });
        return { normal, sky, behind, meshesWithCullingDisabled: noCull };
      },
      // QA: how much does the shadow pass cost? (mobile preset ships without shadows; high/ultra have them)
      benchShadow: (on: boolean, res = 2048) => {
        const measure = (): { js: number; total: number; calls: number } => {
          const gl = this.renderer.getContext();
          const px = new Uint8Array(4);
          const run = (): number => {
            const a = performance.now();
            this.postfx.render(1 / 60);
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return performance.now() - a;
          };
          for (let i = 0; i < 2; i++) run();
          const t: number[] = [];
          for (let i = 0; i < 8; i++) t.push(run());
          t.sort((a, b) => a - b);
          return { js: 0, total: +t[4].toFixed(2), calls: this.renderer.info.render.calls };
        };
        const before = measure();
        if (this.battlefield) this.battlefield.setShadowConfig(on, res);
        this.renderer.shadowMap.enabled = on;
        const after = measure();
        return { before, after };
      },
      setDprCap: (cap: number) => {
        this.gfxSettings = { ...this.gfxSettings, dprCap: cap, preset: 'custom' };
        this.syncRendererDpr();
        this.postfx.render(1 / 60);
        return { dpr: this.renderer.getPixelRatio(), w: this.canvas.width, h: this.canvas.height };
      },
      // QA: median frame ms + draw calls, GPU-synced so the number is real raster work.
      // Also reports the JS (submit) vs total (GPU-drained) split, which is what actually
      // tells you whether a phone is CPU-submit-bound or fill-bound.
      benchRender: (frames = 20) => {
        const gl = this.renderer.getContext();
        const px = new Uint8Array(4);
        const fx = (): { js: number; total: number } => {
          const a = performance.now();
          this.postfx.render(1 / 60);
          const b = performance.now();
          // A 1-pixel readback after the frame is the only reliable full-pipeline sync in headless
          // GPU stacks (finish() alone can be a no-op there) — it forces raster + resolve to complete.
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          return { js: b - a, total: performance.now() - a };
        };
        for (let w = 0; w < 3; w++) fx();
        const js: number[] = [];
        const total: number[] = [];
        for (let i = 0; i < frames; i++) {
          const s = fx();
          js.push(s.js);
          total.push(s.total);
        }
        const med = (a: number[]): number => {
          const s = a.slice().sort((x, y) => x - y);
          return +(s[Math.floor(s.length / 2)] ?? 0).toFixed(2);
        };
        return {
          med: med(total),
          jsMed: med(js),
          p90Total: (() => {
            const s = total.slice().sort((a, b) => a - b);
            return +(s[Math.min(s.length - 1, Math.floor(s.length * 0.9))] ?? 0).toFixed(2);
          })(),
          calls: this.renderer.info.render.calls,
          tris: this.renderer.info.render.triangles,
          geo: this.renderer.info.memory.geometries,
          tex: this.renderer.info.memory.textures,
          dpr: this.renderer.getPixelRatio(),
          w: this.canvas.width,
          h: this.canvas.height,
        };
      },
      getPerfSnapshot: () => {
        let pointLights = 0;
        let visiblePointLights = 0;
        let spotLights = 0;
        this.scene.traverse((obj) => {
          if (obj instanceof THREE.PointLight) {
            pointLights++;
            let vis = true;
            let cur: THREE.Object3D | null = obj;
            while (cur) { if (!cur.visible) { vis = false; break; } cur = cur.parent; }
            if (vis) visiblePointLights++;
          } else if (obj instanceof THREE.SpotLight) {
            spotLights++;
          }
        });
        return {
          battleId: this.battleId,
          preset: this.gfxSettings.preset,
          settings: { ...this.gfxSettings },
          canvasW: this.canvas.width,
          canvasH: this.canvas.height,
          dpr: this.renderer.getPixelRatio(),
          calls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          geometries: this.renderer.info.memory.geometries,
          textures: this.renderer.info.memory.textures,
          programs: this.renderer.info.programs?.length ?? 0,
          pointLights,
          visiblePointLights,
          spotLights,
        };
      },
      setGfxOpen: (open: boolean) => this.hud.setGraphicsOpen(open),
      applyGfxPreset: (preset: Exclude<GfxPreset, 'custom'>) => {
        this.applyGraphicsSettings({ ...GFX_PRESETS[preset], showPerf: this.gfxSettings.showPerf }, true);
      },
      setControlMode: (mode: ControlMode) => {
        this.setControlMode(mode, false, false);
        return { controlMode: this.controlMode, preset: this.gfxSettings.preset, armyScaleId: this.armyScaleId };
      },
      getControlMode: () => ({
        controlMode: this.controlMode,
        preset: this.gfxSettings.preset,
        armyScaleId: this.armyScaleId,
        invertLookY: this.invertLookY,
      }),
      getDeviceProfile: () => ({ ...this.deviceProfile }),
      getHeroWeaponState: () => ({
        avatarHeroId: this.avatarHeroId,
        weaponId: this.weaponId,
        weaponNameZh: WEAPON_SPECS[this.weaponId]?.nameZh ?? '',
        customSwordsmithId: this.customSwordsmithId ?? null,
        customWeaponOverride: this.customWeaponOverride,
        roleId: this.roleId,
        battleId: this.battleId,
      }),
      // QA: put the camera exactly in front of a general at `dist` metres so LOD thresholds can be
      // inspected at their true on-screen size.
      faceHero: (id: string, dist: number) => {
        const h = [...this.allyHeroes, ...this.foeHeroes].find((x) => x.profile.id === id);
        if (!h) return null;
        const target = new THREE.Vector3(h.pos.x, h.pos.y + 1.0, h.pos.z);
        const dir = new THREE.Vector3(0, 0, 1);
        this.playerPos.set(target.x + dir.x * dist, 0, target.z + dir.z * dist);
        this.playerYaw = Math.atan2(-(target.x - this.playerPos.x), -(target.z - this.playerPos.z));
        this.playerPitch = 0;
        // Shoulder height, offset up/back so nothing occludes the silhouette we are judging.
        this.camera.position.set(target.x + dist * 0.20, target.y + 1.75 * dist * 0.30, target.z + dist * 0.92);
        this.camera.lookAt(target);
        this.camera.updateMatrixWorld(true);
        return { id, px: (1.8 / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * dist)) * this.canvas.height };
      },
      getCameraPose: () => ({
        yaw: this.playerYaw,
        pitch: this.playerPitch,
        horseYaw: this.horseYaw,
        fwdX: -Math.sin(this.playerYaw),
        fwdZ: -Math.cos(this.playerYaw),
        posX: this.playerPos.x,
        posY: this.playerPos.y,
        posZ: this.playerPos.z,
        camRotX: this.camera.rotation.x,
        camRotY: this.camera.rotation.y,
      }),
      mobileInjectLook: (dx: number, dy: number) => {
        this.mobileControls?.injectLookDrag(dx, dy);
      },
      mobileInjectSlashSwipe: (dx: number, dy: number) => {
        this.mobileControls?.injectSlashSwipe(dx, dy);
      },
      mobileInjectStick: (x: number, yForward: number) => {
        this.mobileControls?.injectJoystick(x, yForward);
      },
      mobileTapSlash: () => {
        this.mobileControls?.triggerTapSlash();
      },
      triggerSkyFlash: (amount = 0.9) => {
        this.battlefield?.setSkyFlash(amount);
      },
      previewOutcome: (victory = false) => {
        this.hud.showOutcome({
          victory,
          battleId: this.battleId,
          kills: Math.max(this.kills, 28),
          parries: Math.max(this.parries, 7),
          armorBreaks: Math.max(this.armorBreaks, 3),
          allySurvived: 142,
          foeDefeated: 216,
          elapsedSec: 194,
          hasCheckpoint: !victory,
        });
        this.syncMobileHud();
      },
      setAvatarHero: (heroId: string) => {
        this.avatarHeroId = heroId;
        this.rebuildBattle(this.battleId);
        return { avatarHeroId: this.avatarHeroId, battleId: this.battleId };
      },
      getSpatialVoiceState: () => {
        const ctx = this.buildVoiceContext();
        return {
          avatarHeroId: this.avatarHeroId,
          battleId: this.battleId,
          playerHeroId: ctx.playerHeroId,
          isZhaoYunVoice: ctx.isZhaoYunVoice,
          guanyuAlive: ctx.isHeroAlive('guanyu'),
          guanyuDist: ctx.getHeroDist('guanyu'),
          guanyuPan: ctx.getHeroPan?.('guanyu') ?? 0,
          zhaoyunAlive: ctx.isHeroAlive('zhaoyun'),
          zhaoyunDist: ctx.getHeroDist('zhaoyun'),
          debug: this.voice.getDebugState(),
        };
      },
      triggerVoiceMusou: () => this.voice.onPlayerMusou(this.buildVoiceContext()),
      triggerSignatureArt: () => {
        this.sigArtCd = 0;
        this.stamina = 100;
        return this.triggerWeaponSignatureArt();
      },
      setCommandWheel: (open: boolean) => {
        this.cmdWheelOpen = open;
        this.hud.setCommandWheelOpen(open);
      },
      issueQuickOrder: (order: 'follow' | 'charge' | 'shield' | 'volley' | 'focus_boss') => {
        this.issueQuickWheelOrder(order);
      },
      getPhysicsStats: () => ({
        propCount: this.physWorld?.props.length ?? 0,
        aliveProps: this.physWorld?.props.filter((p) => p.alive).length ?? 0,
        destroyedProps: this.physWorld?.destroyedCount ?? 0,
        nodes: this.physWorld?.nodes.map((n) => ({ id: n.id, kind: n.kind, label: n.label, x: n.x, y: n.y, z: n.z })) ?? [],
      }),
      detonateFirstOilJar: () => {
        if (!this.physWorld) return { ok: false };
        const jar = this.physWorld.props.find((p) => p.alive && p.kind === 'oil_jar');
        if (!jar) return { ok: false };
        const evs = this.physWorld.applyHit(jar.x, jar.z, 2.2, 99, 0, -1, true);
        this.consumePhysicsEvents(evs);
        return { ok: true, x: jar.x, y: jar.y, z: jar.z, events: evs.length, destroyed: this.physWorld.destroyedCount };
      },
      triggerNodeById: (nodeId: string) => {
        if (!this.physWorld) return { ok: false };
        const n = this.physWorld.nodes.find((x) => x.id === nodeId);
        if (!n) return { ok: false };
        this.playerPos.set(n.x, n.y, n.z + 1.2);
        const ok = this.triggerSceneInteract();
        return { ok, nodeId, label: n.label };
      },
      startTestClash: () => {
        const h = this.foeHeroes.find((x) => x.alive);
        if (!h) return { ok: false };
        this.bladeClashCd = 0;
        this.startBladeLockClash(h);
        return { ok: true, target: h.profile.id };
      },
      resolveTestClash: (won: boolean) => this.resolveBladeLockClash(won),
      openMetaHub: (open: boolean, tab?: 'forge' | 'modes' | 'chronicle') => {
        if (tab) this.activeMetaTab = tab;
        this.setMetaHubOpen(open);
        return { open, tab: this.activeMetaTab };
      },
      temperCurrentWeapon: () => {
        const key = this.customSwordsmithId ?? this.weaponId;
        const res = tryTemperWeapon(this.metaProfile, key);
        if (res.ok) this.renderMetaHubTab();
        return { key, ...res, spendable: this.metaProfile.spendableMerit };
      },
      startEndlessMode: (battleId?: BattleId) => {
        this.playMode = 'endless';
        if (battleId && BATTLE_DEFS[battleId]) this.battleId = battleId;
        this.rebuildBattle(this.battleId);
        this.enterPlaying(true);
        return { mode: this.playMode, battleId: this.battleId, wave: this.endlessWave, foeCount: this.army?.getCounts().foeAlive ?? 0, foes: this.foeHeroes.map((h) => h.profile.id) };
      },
      startDuelArena: (opponentId: HeroId, battleId?: BattleId) => {
        this.playMode = 'duel_arena';
        this.duelOpponentId = opponentId;
        if (battleId && BATTLE_DEFS[battleId]) this.battleId = battleId;
        this.rebuildBattle(this.battleId);
        this.enterPlaying(true);
        return { mode: this.playMode, battleId: this.battleId, opponent: opponentId, foeAlive: this.army?.getCounts().foeAlive ?? 0, heroes: this.foeHeroes.map((h) => h.profile.id) };
      },
      setCampaignMode: () => {
        this.playMode = 'campaign';
      },
      getWeaponEdgeBasis: () => {
        const spec = this.fpWeapon?.spec;
        return {
          id: spec?.id,
          nameZh: spec?.nameZh,
          massKg: spec?.massKg,
          audioClass: spec?.audioClass,
          swingBoost: spec?.swingBoost,
          cleaveKnockback: spec?.cleaveKnockback,
          // Column 2 (+Z) must align with tmpEdgeDir (true razor cutting edge)!
          basisDet: Number(this.tmpSwordBasis.determinant().toFixed(4)),
          colZDotEdge: Number(
            new THREE.Vector3().setFromMatrixColumn(this.tmpSwordBasis, 2).dot(this.tmpEdgeDir).toFixed(4)
          ),
          colYDotTip: Number(
            new THREE.Vector3().setFromMatrixColumn(this.tmpSwordBasis, 1).dot(this.tmpTipDir).toFixed(4)
          ),
          weatherStyle: this.weather?.getStyle() ?? null,
          musicEnabled: this.audio.isMusicEnabled(),
        };
      },
      // ═══ V10.0 划锋搓招 · 绝学轨迹 Quest-Assurance (QA) Hooks ═══
      getGestureInfo: () => {
        const arts = getHeroGestureArts(this.avatarHeroId);
        return {
          avatarHeroId: this.avatarHeroId,
          arts: arts
            ? arts.map((a) => ({
                id: a.id,
                slot: a.slot,
                nameZh: a.nameZh,
                nodes: [...a.nodes],
                patternLabelZh: a.patternLabelZh,
                controlMode: a.controlMode,
                archetype: a.archetype,
                braveryCost: a.braveryCost,
                cooldownSec: a.cooldownSec,
                colorHex: a.colorHex,
              }))
            : [],
          primed: this.gesturePrimedArt?.id ?? null,
          active: this.activeGesture?.art.id ?? null,
          cooldowns: [...this.gestureCooldowns],
          trail: this.gestureRec.getTrailNodes(),
          cursor: [Number(this.gestureRec.cursorX.toFixed(3)), Number(this.gestureRec.cursorY.toFixed(3))],
          padVisible: this.gesturePadVisible,
          codexOpen: this.gestureCodexOpen,
          autoCast: this.gestureRec.autoCastOnMatch,
          bravery: this.bravery,
          activatedRifts: this.activeGesture?.riftIds.length ?? 0,
        };
      },
      injectGestureNodes: (nodes: number[]) => {
        this.gestureRec.clearTrail();
        let matched: string | null = null;
        for (const n of nodes) {
          const m = this.gestureRec.injectNode(n, this.avatarHeroId);
          if (m) {
            matched = m.id;
            this.primeGestureArt(m);
          }
        }
        const art = this.gesturePrimedArt;
        return {
          ok: Boolean(matched),
          matched,
          primed: art?.id ?? null,
          primedName: art?.nameZh ?? null,
          needsRelease: Boolean(art) && !this.gestureRec.autoCastOnMatch,
          bravery: Math.round(this.bravery),
        };
      },
      injectGestureFeed: (dx: number, dy: number, steps = 6) => {
        this.gestureRec.clearTrail();
        let matched: string | null = null;
        for (let i = 0; i < steps; i++) {
          const m = this.gestureRec.feedDelta(dx, dy, 1 / 60, this.avatarHeroId, 1.0, true);
          if (m) {
            matched = m.id;
            this.primeGestureArt(m);
          }
        }
        return { ok: Boolean(matched), matched, primed: this.gesturePrimedArt?.id ?? null };
      },
      releaseGesture: () => {
        this.tryReleasePrimedGestureArt();
        return { active: this.activeGesture?.art.id ?? null, primed: this.gesturePrimedArt?.id ?? null };
      },
      castGestureDirect: (slot: 0 | 1) => {
        const arts = getHeroGestureArts(this.avatarHeroId);
        if (!arts) return { ok: false, reason: 'hero_has_no_arts' };
        this.bravery = Math.max(this.bravery, arts[slot].braveryCost);
        this.gestureCooldowns[slot] = 0;
        this.beginGestureArt(arts[slot]);
        return { ok: true, art: arts[slot].id, controlMode: arts[slot].controlMode };
      },
      stepGesture: (seconds: number, step = 1 / 60) => {
        const n = Math.max(1, Math.ceil(seconds / step));
        for (let i = 0; i < n; i++) {
          if (this.activeGesture) this.stepActiveGestureArt(step, step);
        }
        return {
          active: this.activeGesture?.art.id ?? null,
          elapsed: Number((this.activeGesture?.elapsed ?? 0).toFixed(2)),
          beats: this.activeGesture?.beatsFired ?? 0,
          rifts: this.activeGesture?.riftIds.length ?? 0,
          detonated: this.activeGesture?.detonated ?? null,
        };
      },
      setGestureCodex: (open: boolean) => {
        this.setGestureCodexOpen(open);
        return { open: this.gestureCodexOpen, cards: document.querySelectorAll('#gc-cards .gc-card').length };
      },
      switchGestureHero: (heroId: string) => {
        this.applyGestureHeroSwitch(heroId);
        return { avatarHeroId: this.avatarHeroId, arts: getHeroGestureArts(this.avatarHeroId)?.map((a) => a.id) ?? [] };
      },
      getDuelTechStats: () => ({
        ...this.duelTechStats,
        stamina: Math.round(this.stamina),
        exhaustTimer: Number(this.exhaustTimer.toFixed(2)),
        evadePunish: Number(this.evadePunishTimer.toFixed(2)),
        committedArc: Number((this.blade?.committedArc ?? 0).toFixed(3)),
        reversalHeat: Number((this.blade?.reversalHeat ?? 0).toFixed(3)),
        edgeAlignment: Number((this.blade?.edgeAlignment ?? 0).toFixed(3)),
        gestureCastsIncludingTest: this.duelTechStats.gestureCasts,
      }),
      getGuardState: () => {
        const t = this.getActiveLockTarget();
        return t
          ? { id: t.profile.id, state: t.state, guardDir: t.guardDir, fortitude: Math.round(t.fortitude), hp: Math.round(t.hp) }
          : null;
      },
      getArmyMorale: () => {
        const a = this.army;
        if (!a) return null;
        const list = a.getAllySquads();
        const c = a.getCounts();
        return {
          counts: c,
          squads: list.map((s) => ({ index: s.indexInSide, morale: Math.round(s.morale), order: s.order, formation: s.formation, type: s.type })),
          foeRatio: c.foeInit > 0 ? Number((c.foeAlive / c.foeInit).toFixed(3)) : 0,
        };
      },
      getMetaProfile: () => ({
        rank: getRankForMerit(this.metaProfile.totalMerit).titleZh,
        totalMerit: this.metaProfile.totalMerit,
        spendableMerit: this.metaProfile.spendableMerit,
        equippedTrait: this.metaProfile.equippedTrait,
        weaponTemper: { ...this.metaProfile.weaponTemper },
        endlessBestWave: this.metaProfile.endlessBestWave,
        duelWins: this.metaProfile.duelWins,
        runs: this.metaProfile.recentRuns.length,
      }),
    };
  }

  // ═══════════════════════════════════════════════════════════════════════
  // v8.5 C1 (Merit & Tempering) · D1 (Endless / Duel Arena) · D2 (Chronicle)
  // ═══════════════════════════════════════════════════════════════════════

  private grantMerit(amount: number, showPromotion: boolean): void {
    if (amount <= 0) return;
    const prevRank = getRankForMerit(this.metaProfile.totalMerit);
    this.metaProfile.totalMerit += amount;
    this.metaProfile.spendableMerit += amount;
    this.runMeritEarned += amount;
    savePlayerProfile(this.metaProfile);
    const nextRank = getRankForMerit(this.metaProfile.totalMerit);
    if (showPromotion && nextRank.level > prevRank.level) {
      const bonusHp = nextRank.hpBonus - prevRank.hpBonus;
      this.maxHp += bonusHp;
      this.hp = Math.min(this.maxHp, this.hp + bonusHp + 20);
      this.audio.playOugiSealStamp();
      this.hud.pushCallout(
        `【军功晋升！】${prevRank.titleZh} → ${nextRank.titleZh}（气血+${bonusHp} · 伤害×${nextRank.dmgMult.toFixed(2)}）`,
        '#ffe066',
        3.2
      );
    }
  }

  private registerComboAndMerit(killsDelta: number, meritDelta: number): void {
    this.runCombo += killsDelta;
    this.runComboTimer = 4.2;
    if (this.runCombo > this.runMaxCombo) this.runMaxCombo = this.runCombo;
    this.grantMerit(meritDelta, true);
  }

  private spawnEndlessWave(wave: number, customWire?: (h: HeroController) => void): void {
    if (!this.battlefield) return;
    const hAt = this.battlefield.heightAt;
    const diffSpec = DIFFICULTY_SPECS[this.difficultyId];
    const soldierCount = Math.min(90, 14 + wave * 8);
    const hpMult = 0.85 + (wave - 1) * 0.16;
    this.army?.spawnEndlessFoeWave(soldierCount, this.playerPos.x, this.playerPos.z, hpMult);

    const roster: HeroId[] = [
      'huaxiong',
      'yanliang',
      'wenchou',
      'xiahoudun',
      'xuchu',
      'taishici',
      'ganning',
      'zhangliao',
      'machao',
      'lubu',
    ];
    const bossId = roster[(wave - 1) % roster.length];
    const prof = HERO_PROFILES[bossId];
    const spawnZ = THREE.MathUtils.clamp(this.playerPos.z - 22, -48, 52);
    const boss = new HeroController(this.scene, prof, 'foe', true, 0, spawnZ, this.mats, hAt);
    boss.applyDifficulty(diffSpec);
    boss.maxHp = Math.round(boss.maxHp * (0.72 + wave * 0.15));
    boss.hp = boss.maxHp;
    boss.deployDelay = 1.2;
    boss.holdAtPost = false;
    boss.daisHoldY = null;
    if (customWire) {
      customWire(boss);
    } else {
      boss.clampPos = (p, m) => this.battlefield?.clampEntityPos(p, m);
      boss.onCleaveSoldiers = (side, pos, rad, dmg) => this.army?.applyHeroCleave(side, pos, rad, dmg) ?? 0;
      boss.onStrikePlayer = (ev) => {
        this.damagePlayer(ev.damage, ev.fromPos, false, ev.unblockable, ev.hero, ev.dir, false);
      };
      boss.onDefeated = (hero) => {
        this.kills += 5;
        this.runHeroKills += 1;
        this.registerComboAndMerit(1, 140 + wave * 25);
        this.audio.playDismemberFinisher();
        this.hud.pushCallout(`【第 ${wave} 波斩将】${hero.profile.nameZh} 落马！`, '#ffe896', 2.2);
        this.voice.onHeroDefeated(hero.profile.id, this.buildVoiceContext());
      };
    }
    this.foeHeroes.push(boss);
  }

  private initMetaHubUi(): void {
    const open = (tab: 'forge' | 'modes' | 'chronicle' = 'forge') => {
      this.activeMetaTab = tab;
      this.setMetaHubOpen(true);
    };
    document.getElementById('btn-open-meta-title')?.addEventListener('click', () => open('modes'));
    document.getElementById('btn-hud-meta')?.addEventListener('click', () => open('forge'));
    document.getElementById('btn-meta-close')?.addEventListener('click', () => this.setMetaHubOpen(false));
    document.getElementById('meta-hub-modal')?.addEventListener('click', (e) => {
      if ((e.target as HTMLElement)?.id === 'meta-hub-modal') this.setMetaHubOpen(false);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-meta-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.metaTab as 'forge' | 'modes' | 'chronicle';
        if (t) {
          this.activeMetaTab = t;
          this.renderMetaHubTab();
        }
      });
    });
    const musicBtn = document.getElementById('btn-hud-music');
    musicBtn?.addEventListener('click', () => {
      this.audio.unlock();
      const next = !this.audio.isMusicEnabled();
      this.audio.setMusicEnabled(next);
      musicBtn.textContent = next ? '战乐' : '静乐';
    });
  }

  private setMetaHubOpen(open: boolean): void {
    const modal = document.getElementById('meta-hub-modal');
    if (!modal) return;
    modal.classList.toggle('hidden', !open);
    if (open) {
      this.exitPointerLock();
      this.renderMetaHubTab();
    }
  }

  private renderMetaHubTab(): void {
    const p = this.metaProfile;
    const rank = getRankForMerit(p.totalMerit);
    const nextR = getNextRank(p.totalMerit);
    const line = document.getElementById('meta-rank-line');
    if (line) {
      line.textContent = `${rank.titleZh}（Lv.${rank.level}） · 累计功勋 ${p.totalMerit}${nextR ? ` / ${nextR.minMerit} → ${nextR.titleZh}` : '（已登极品）'} · 可用功勋 ${p.spendableMerit}`;
    }
    document.querySelectorAll<HTMLButtonElement>('[data-meta-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.metaTab === this.activeMetaTab);
    });
    const body = document.getElementById('meta-tab-body');
    if (!body) return;

    if (this.activeMetaTab === 'forge') {
      const wKey = this.customSwordsmithId ?? this.weaponId;
      const wSpec = this.fpWeapon?.spec ?? WEAPON_SPECS[this.weaponId];
      const lv = getWeaponTemperLevel(p, wKey);
      const tb = getTemperBonuses(lv);
      const cost = lv < MAX_TEMPER_LEVEL ? TEMPER_COSTS[lv] : 0;
      const pct = nextR
        ? Math.min(100, Math.round(((p.totalMerit - rank.minMerit) / Math.max(1, nextR.minMerit - rank.minMerit)) * 100))
        : 100;

      body.innerHTML = `
        <div class="meta-card">
          <h4><span><em class="meta-seal-tag">阶</em>官阶晋升 · ${rank.titleZh} (Lv.${rank.level})</span><span>气血 +${rank.hpBonus} · 全伤 ×${rank.dmgMult.toFixed(2)}</span></h4>
          <div class="meta-bar"><i style="width:${pct}%"></i></div>
          <p>杀敌 +12 · 斩将 +95~180 · 拼刀胜出 +65 · 凯旋 +220 功勋。当前可用功勋：<b>${p.spendableMerit}</b></p>
        </div>
        <div class="meta-card active">
          <h4><span><em class="meta-seal-tag">淬</em>当前兵刃淬炼 · ${wSpec.nameZh}</span><span>${tb.labelZh} (${lv}/${MAX_TEMPER_LEVEL})</span></h4>
          <p>质量 ${wSpec.massKg.toFixed(2)}kg · 顺势助推 ×${(wSpec.swingBoost ?? 1.4).toFixed(2)} · 击退 ${(wSpec.cleaveKnockback ?? 6).toFixed(1)} · 当前加成：伤害 ×${tb.dmgMult.toFixed(2)} / 破甲 +${Math.round(tb.apBonus * 100)}% / 破防 ×${tb.postureMult.toFixed(2)} / 耐久 ×${tb.durabilityMult.toFixed(2)}</p>
          <div class="meta-row">
            <button id="btn-do-temper" class="tk-btn primary sm" ${lv >= MAX_TEMPER_LEVEL || p.spendableMerit < cost ? 'disabled' : ''}>
              ${lv >= MAX_TEMPER_LEVEL ? '已满级淬炼' : `淬炼至 +${lv + 1}（消耗 ${cost} 功勋）`}
            </button>
            <span style="font-size:12px;color:#cbb894">支持 9 大主武器 + 全部 53 把神兵宝库兵器独立淬炼！</span>
          </div>
        </div>
        <div class="meta-card-grid">
          ${BATTLE_TRAITS.map((t) => {
            const owned = p.unlockedTraits.includes(t.id);
            const eq = p.equippedTrait === t.id;
            return `<div class="meta-card ${eq ? 'active' : ''}">
              <h4><span>${t.nameZh}</span><small style="color:#d8b878">${t.tagZh}</small></h4>
              <p>${t.descZh}</p>
              <button class="tk-btn ${eq ? 'secondary' : 'ghost'} xs" data-trait-id="${t.id}">
                ${eq ? '✓ 已装备战印' : owned ? '装备此战印' : `解锁并装备 (${t.unlockCost} 功勋)`}
              </button>
            </div>`;
          }).join('')}
        </div>
      `;
      document.getElementById('btn-do-temper')?.addEventListener('click', () => {
        const res = tryTemperWeapon(this.metaProfile, wKey);
        if (res.ok) {
          this.audio.unlock();
          this.audio.playSteelClash(wSpec.ringFreqHz, 1.15, true, res.newLevel);
          this.hud.pushCallout(`【兵刃淬炼成功】${wSpec.nameZh} → +${res.newLevel}！`, '#ffe072', 1.8);
          this.renderMetaHubTab();
        } else if (res.reason) {
          this.hud.pushCallout(res.reason, '#ff9c7a', 1.4);
        }
      });
      body.querySelectorAll<HTMLButtonElement>('[data-trait-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tid = btn.dataset.traitId as BattleTraitId;
          const r = trySelectOrUnlockTrait(this.metaProfile, tid);
          if (r.ok) {
            this.audio.unlock();
            this.audio.playWarDrum(1, 0.45);
            this.renderMetaHubTab();
          } else if (r.reason) {
            this.hud.pushCallout(r.reason, '#ff9c7a', 1.4);
          }
        });
      });
      return;
    }

    if (this.activeMetaTab === 'modes') {
      const battleOpts = BATTLE_ORDER.map(
        (id) => `<option value="${id}" ${id === this.battleId ? 'selected' : ''}>${BATTLE_DEFS[id].nameZh}</option>`
      ).join('');
      const heroIds = Object.keys(HERO_PROFILES) as HeroId[];
      const voicedTag = (id: string) =>
        ['zhaoyun', 'guanyu', 'xiahoudun', 'xuchu', 'lubu', 'zhangfei', 'zhangliao', 'machao'].includes(id) ? ' [有声]' : '';
      const heroOpts = heroIds
        .map(
          (id) =>
            `<option value="${id}" ${id === this.duelOpponentId ? 'selected' : ''}>${HERO_PROFILES[id].nameZh}${voicedTag(id)} · ${HERO_PROFILES[id].titleZh}</option>`
        )
        .join('');
      body.innerHTML = `
        <div class="meta-card-grid">
          <div class="meta-card">
            <h4><span><em class="meta-seal-tag">阵</em>无尽血战 · 群英演武</span><small style="color:#ffd87a">最高 ${p.endlessBestWave} 波</small></h4>
            <p>孤身迎战连绵不绝的精锐敌军波次，每波均有名将压阵，清波回复 30% 气血并赢取递增功勋！</p>
            <div class="meta-row">
              <select id="sel-endless-map" class="meta-select">${battleOpts}</select>
              <button id="btn-launch-endless" class="tk-btn primary sm">即刻开战</button>
            </div>
          </div>
          <div class="meta-card">
            <h4><span><em class="meta-seal-tag">武</em>天下擂台 · 自由单挑</span><small style="color:#ffd87a">${p.duelWins} 胜 ${p.duelLosses} 负</small></h4>
            <p>清场 1v1 宿命对决！任选 14 位三国名将与 6 大战场（标注 [有声] 为完整 3D 空间配音名将，支持宿敌互动台词）。</p>
            <div class="meta-row">
              <select id="sel-duel-hero" class="meta-select">${heroOpts}</select>
              <select id="sel-duel-map" class="meta-select">${battleOpts}</select>
              <button id="btn-launch-duel" class="tk-btn secondary sm">登台决胜</button>
            </div>
          </div>
          <div class="meta-card">
            <h4><span><em class="meta-seal-tag">战</em>标准历史战役</span><small style="color:#9adbb8">6 大古战场</small></h4>
            <p>回归完整军团攻防、沙盘调兵、攻城云梯、千斤绞盘与动态地形计策体验。</p>
            <div class="meta-row">
              <button id="btn-launch-campaign" class="tk-btn ghost sm">切回标准战役</button>
            </div>
          </div>
        </div>
      `;
      document.getElementById('btn-launch-endless')?.addEventListener('click', () => {
        const bid = (document.getElementById('sel-endless-map') as HTMLSelectElement)?.value as BattleId;
        this.playMode = 'endless';
        if (bid && BATTLE_DEFS[bid]) this.battleId = bid;
        this.setMetaHubOpen(false);
        this.rebuildBattle(this.battleId);
        this.enterPlaying(true);
      });
      document.getElementById('btn-launch-duel')?.addEventListener('click', () => {
        const hid = (document.getElementById('sel-duel-hero') as HTMLSelectElement)?.value as HeroId;
        const bid = (document.getElementById('sel-duel-map') as HTMLSelectElement)?.value as BattleId;
        this.playMode = 'duel_arena';
        if (hid && HERO_PROFILES[hid]) this.duelOpponentId = hid;
        if (bid && BATTLE_DEFS[bid]) this.battleId = bid;
        this.setMetaHubOpen(false);
        this.rebuildBattle(this.battleId);
        this.enterPlaying(true);
      });
      document.getElementById('btn-launch-campaign')?.addEventListener('click', () => {
        this.playMode = 'campaign';
        this.setMetaHubOpen(false);
        this.rebuildBattle(this.battleId);
        this.enterPlanning(false);
      });
      return;
    }

    // D2: War Chronicle
    const campRows = BATTLE_ORDER.map((id) => {
      const rec = p.campaigns[id];
      return `<div class="meta-card">
        <h4><span>${BATTLE_DEFS[id].nameZh}</span>${rec ? `<span class="meta-grade-pill g-${rec.bestGrade}">${rec.bestGrade} 级</span>` : `<small style="color:#8f8470">未破关</small>`}</h4>
        <p>${rec ? `通关 ${rec.clears} 次 · 最高 ${rec.bestScore} 分 · 最快 ${formatDurationZh(rec.fastestSec)} · 斩敌 ${rec.bestKills}` : '尚无凯旋纪录，待君建功立业。'}</p>
      </div>`;
    }).join('');
    const recentHtml = p.recentRuns.length
      ? p.recentRuns
          .slice(0, 6)
          .map(
            (r) =>
              `<div class="meta-row" style="justify-content:space-between;border-bottom:1px solid rgba(255,255,255,0.06);padding:4px 0;font-size:12px;color:#dfd2b8">
                <span><b class="meta-grade-pill g-${r.grade}">${r.grade}</b> ${r.victory ? '胜' : '败'} · ${r.battleNameZh}（${r.mode === 'endless' ? `无尽第${r.waveReached}波` : r.mode === 'duel_arena' ? '擂台' : '战役'}）· ${r.heroNameZh}/${r.weaponNameZh}</span>
                <span>斩${r.kills} · 将${r.heroKills} · 反${r.parries} · +${r.meritEarned}勋</span>
              </div>`
          )
          .join('')
      : '<p style="font-size:12px;color:#9d907a;margin:0">暂无战报，完成任意一场战役、无尽血战或擂台单挑后自动归档。</p>';

    body.innerHTML = `
      <div class="meta-card">
        <h4><span><em class="meta-seal-tag">录</em>生涯总战绩</span><span>${rank.titleZh} · 累计 ${p.totalMerit} 功勋</span></h4>
        <p>总斩敌 <b>${p.totalKills}</b> · 斩将 <b>${p.totalHeroKills}</b> · 完美弹反 <b>${p.totalParries}</b> · 拼刀胜出 <b>${p.totalClashesWon}</b> · 场景破坏 <b>${p.totalPropsDestroyed}</b> · 无尽最高 <b>${p.endlessBestWave}</b> 波 · 擂台 <b>${p.duelWins}胜${p.duelLosses}负</b></p>
      </div>
      <div class="meta-card-grid">${campRows}</div>
      <div class="meta-card">
        <h4><span><em class="meta-seal-tag">史</em>近期战报</span></h4>
        ${recentHtml}
      </div>
    `;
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
