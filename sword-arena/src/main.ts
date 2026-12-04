import './style.css';
import './style-v4.css';
import * as THREE from 'three';
import { WEAPON_SPECS } from './weapons/specs.ts';
import type { WeaponId, WeaponSpec } from './weapons/specs.ts';
import {
  createBladeActuatorState,
  DEFAULT_FEEL_PARAMS,
  feedMouseSwingInput,
  stepBladeActuator,
  applyBladeClashImpulse,
  closestSegmentPair3D,
} from './physics/bladeDynamics.ts';
import type { BladeActuatorState, FeelParams } from './physics/bladeDynamics.ts';
import { createArenaMaterials } from './scene/materials.ts';
import { buildCathedralArena } from './scene/cathedralArena.ts';
import { buildHistoricalWeapon } from './weapons/weaponMeshes.ts';
import type { BuiltWeaponRig } from './weapons/weaponMeshes.ts';
import { ForgeAudioEngine } from './audio/forgeAudio.ts';
import { BladeRibbonTrail, CombatEffectsManager } from './fx/combatEffects.ts';
import { BloodSystem, BladeBloodCoat } from './fx/bloodSystem.ts';
import { EnemyDuelist, DUELIST_ROSTER, buildWaveArchetype } from './combat/enemyDuelist.ts';
import { SoldierCrowd, ORDER_INFO } from './battle/soldierCrowd.ts';
import { WorldMap } from './campaign/worldMap.ts';
import { CampaignUI } from './campaign/campaignUI.ts';
import { buildCourtyard, addCloseUpLights } from './story/courtyard.ts';
import { buildChapterScene, type ChapterScene } from './story/chapters/scenes.ts';
import { Cinematic } from './story/cinematic.ts';
import { StoryOverlay } from './story/storyOverlay.ts';
import { PROLOGUE_SHOTS, PROLOGUE_CUES, PROLOGUE_VOICE_SECONDS, closeUpShot } from './story/prologue.ts';
import { FacePerformance } from './story/performance.ts';
import { StoryVoice } from './story/voice.ts';
import narrator1 from './assets/voice/narrator-1.mp3?inline';
import narrator2 from './assets/voice/narrator-2.mp3?inline';
import narrator3 from './assets/voice/narrator-3.mp3?inline';
import brother1 from './assets/voice/brother-1.mp3?inline';
import brother2 from './assets/voice/brother-2.mp3?inline';
import brother3 from './assets/voice/brother-3.mp3?inline';
import brother4 from './assets/voice/brother-4.mp3?inline';
import pavingImage from './assets/textures/paving.jpg?inline';
import plasterImage from './assets/textures/plaster.jpg?inline';
import woodImage from './assets/textures/wood.jpg?inline';
import roofImage from './assets/textures/roof.jpg?inline';
import pavingNormal from './assets/textures/paving-normal.jpg?inline';
import plasterNormal from './assets/textures/plaster-normal.jpg?inline';
import woodNormal from './assets/textures/wood-normal.jpg?inline';
import roofNormal from './assets/textures/roof-normal.jpg?inline';
import pavingRoughness from './assets/textures/paving-roughness.jpg?inline';
import plasterRoughness from './assets/textures/plaster-roughness.jpg?inline';
import woodRoughness from './assets/textures/wood-roughness.jpg?inline';
import roofRoughness from './assets/textures/roof-roughness.jpg?inline';
import { PostFX } from './render/postfx.ts';
import { buildGrassField } from './battlefield/grassField.ts';
import type { ArmorZoneId, DuelContext } from './combat/enemyDuelist.ts';
import type { Lang } from './i18n.ts';

// --- DOM Elements ---
const canvas = document.getElementById('duel-canvas') as HTMLCanvasElement;
const lockDiamond = document.getElementById('lock-diamond') as HTMLDivElement;
const screenFx = document.getElementById('screen-fx') as HTMLDivElement;
const clashBanner = document.getElementById('clash-banner') as HTMLDivElement;
const streakBadge = document.getElementById('streak-badge') as HTMLDivElement;
const titleOverlay = document.getElementById('title-overlay') as HTMLDivElement;
const vowModal = document.getElementById('vow-modal') as HTMLDivElement;
const vowChoicesEl = document.getElementById('vow-choices') as HTMLDivElement;
const activeVowsBar = document.getElementById('active-vows-bar') as HTMLDivElement;
const summaryModal = document.getElementById('summary-modal') as HTMLDivElement;

const enemyTierTag = document.getElementById('enemy-tier-tag') as HTMLSpanElement;
const enemyNameEl = document.getElementById('enemy-name') as HTMLSpanElement;
const enemySwordStatusEl = document.getElementById('enemy-sword-status') as HTMLSpanElement;
const enemyIntentEl = document.getElementById('enemy-intent') as HTMLSpanElement;
const enemyHpFill = document.getElementById('enemy-hp-fill') as HTMLDivElement;
const enemyArmorFill = document.getElementById('enemy-armor-fill') as HTMLDivElement;
const enemyBladeFill = document.getElementById('enemy-blade-fill') as HTMLDivElement;

const azHelmEl = document.getElementById('az-helm') as HTMLSpanElement;
const azCuirassEl = document.getElementById('az-cuirass') as HTMLSpanElement;
const azRPaulEl = document.getElementById('az-rpaul') as HTMLSpanElement;
const azLPaulEl = document.getElementById('az-lpaul') as HTMLSpanElement;

const playerHpNum = document.getElementById('player-hp-num') as HTMLSpanElement;
const playerHpFill = document.getElementById('player-hp-fill') as HTMLDivElement;
const staminaStateTag = document.getElementById('stamina-state-tag') as HTMLSpanElement;
const playerStaminaFill = document.getElementById('player-stamina-fill') as HTMLDivElement;
const playerBladeFill = document.getElementById('player-blade-fill') as HTMLDivElement;
const playerBladePct = document.getElementById('player-blade-pct') as HTMLSpanElement;
const doc_recklessness_fill = document.getElementById('recklessness-fill') as HTMLDivElement;
const doc_recklessness_tag = document.getElementById('recklessness-tag') as HTMLSpanElement;
const doc_parryCue = document.getElementById('parry-cue') as HTMLDivElement;
const doc_parryCueText = document.getElementById('parry-cue-text') as HTMLDivElement;
const battlePanelEl = document.getElementById('battle-panel') as HTMLDivElement;
const bpAllyCount = document.getElementById('bp-ally-count') as HTMLSpanElement;
const bpFoeCount = document.getElementById('bp-foe-count') as HTMLSpanElement;
const bpAllyFill = document.getElementById('bp-ally-fill') as HTMLDivElement;
const bpFoeFill = document.getElementById('bp-foe-fill') as HTMLDivElement;
const bpOrderEl = document.getElementById('bp-order') as HTMLDivElement;
const measureStateEl = document.getElementById('measure-state') as HTMLElement;
const measureHintEl = document.getElementById('measure-hint') as HTMLElement;
const lblMindEl = document.getElementById('lbl-mind') as HTMLSpanElement;
const lensBlood = document.getElementById('lens-blood') as HTMLDivElement;

const stanceBladeVec = document.getElementById('stance-blade-vec') as unknown as SVGLineElement;
const stanceTargetDot = document.getElementById('stance-target-dot') as unknown as SVGCircleElement;
const stanceActualDot = document.getElementById('stance-actual-dot') as unknown as SVGCircleElement;

const lockModeText = document.getElementById('lock-mode-text') as HTMLSpanElement;
const timeModeText = document.getElementById('time-mode-text') as HTMLSpanElement;
const timeScaleReadout = document.getElementById('time-scale-readout') as HTMLSpanElement;
const gripModeText = document.getElementById('grip-mode-text') as HTMLSpanElement;
const postureReadout = document.getElementById('posture-readout') as HTMLSpanElement;

const telSpeed = document.getElementById('tel-speed') as HTMLSpanElement;
const telKe = document.getElementById('tel-ke') as HTMLSpanElement;
const telFps = document.getElementById('tel-fps') as HTMLSpanElement;

// --- Language Helper (Global Ready: 中文 & English) ---
let lang: Lang = 'en';
/**
 * Emoji in UI copy is an icon, not text: on machines with no colour-emoji font
 * (a lot of Linux and Windows installs) it renders as a tofu box. This swaps the
 * decorative glyphs for geometric ones drawn by the body font, and leaves the
 * text — including CJK — untouched. Applied centrally at every HUD write below.
 */
const UTF8_JOINERS = /[\uFE0E\uFE0F\u200D]/g;
const GLYPH_FALLBACK: ReadonlyArray<readonly [RegExp, string]> = [
  [/[\u2694\u{1F5E1}\u{1F5E1}\uFE0F]/gu, '✕'], // swords, dagger
  [/[\u{1F451}]/gu, '◆'], // crown
  [/[\u{1F50D}\u{1F50E}]/gu, '◎'], // magnifier
  [/[\u{1F9E0}]/gu, '✦'], // brain
  [/[\u{1F464}\u{1F465}]/gu, '◑'], // busts
  [/[\u{1FA78}\u{1F9B8}]/gu, '✦'], // blood, coat
  [/[\u{1FAB5}\u{1F333}]/gu, '❖'], // wood, tree
  [/[\u{1F310}\u{1F5FA}]/gu, '◑'], // globe, map
  [/[\u2699\u{1F527}]/gu, '◆'], // gear, wrench
  [/[\u{1F3AF}]/gu, '◎'], // target
  [/[\u26A0]\uFE0F?/gu, '△'], // warning
  [/[\u{1F525}]/gu, '▲'], // fire
];
const stripPua = (text: string): string => {
  let out = text;
  for (const [re, glyph] of GLYPH_FALLBACK) out = out.replace(re, glyph);
  return out.replace(UTF8_JOINERS, '');
};
const t = (zh: string, en: string): string => stripPua(lang === 'zh' ? zh : en);

// --- Renderer & Scene ---
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.06, 85);
const STAND_EYE_HEIGHT = 1.62;
const CROUCH_EYE_HEIGHT = 0.98;

const post = new PostFX(renderer, scene, camera);
const matLib = createArenaMaterials(renderer);
const arena = buildCathedralArena(scene, matLib);
const crowd = new SoldierCrowd(scene, matLib, 40);
crowd.group.visible = true;

// ---------------------------------------------------------------------------
// 2.5D campaign board (v0.6 foundation)
// ---------------------------------------------------------------------------
// the cathedral's moon/rim lights live on the scene, not in its group, so they
// have to be switched off by hand when the fight moves out to the field
const arenaLights: THREE.Light[] = [];
scene.traverse((o) => {
  if ((o as THREE.Light).isLight) arenaLights.push(o as THREE.Light);
});
for (const l of arenaLights) l.visible = true;

const field = buildGrassField(scene);

/**
 * Chapter locations beyond the courtyard. Built on demand (a camp is ~40 ms of
 * geometry) and kept so a rematch does not rebuild it.
 */
const chapterScenes = new Map<string, ChapterScene>();

function showChapterScene(id: string | null): void {
  // the courtyard, the grass field and the cathedral are mutually exclusive
  courtyard.setVisible(false);
  field.setVisible(false);
  arena.group.visible = false;
  for (const l of arenaLights) l.visible = false;
  for (const [key, s] of chapterScenes) if (key !== id) s.setVisible(false);

  if (id === null) {
    arena.group.visible = true;
    for (const l of arenaLights) l.visible = true;
    arena.setBloodSurface(null, arena.arenaRadius - 0.3);
    return;
  }

  let s = chapterScenes.get(id);
  if (!s) {
    s = buildChapterScene(id as Parameters<typeof buildChapterScene>[0]);
    scene.add(s.group);
    chapterScenes.set(id, s);
  }
  s.setVisible(true);
  arena.setBloodSurface(s.bloodGroup, s.playRadius);
}

/** the location a scripted encounter takes place in, or null for the cathedral */
let encounterSceneId: string | null = null;
field.setVisible(false);

// --- story mode: the prologue courtyard and the cutscene camera ---
const courtyard = buildCourtyard(scene, { paving: pavingImage, plaster: plasterImage, wood: woodImage, roof: roofImage, pavingNormal, plasterNormal, woodNormal, roofNormal, pavingRoughness, plasterRoughness, woodRoughness, roofRoughness });
courtyard.setVisible(false);
const cinematic = new Cinematic(camera);
const storyOverlay = new StoryOverlay(() => lang);
/** the brother's face while he talks: jaw on the syllables, brow on the hard lines */
let face: FacePerformance | null = null;
const storyVoice = new StoryVoice();
if (import.meta.env.DEV) {
  // QA handle: lets the browser smoke test measure the real audio analyser and
  // pin the post stack instead of guessing from screenshots.
  (window as unknown as { __ironVow?: unknown }).__ironVow = {
    post, storyVoice, cinematic,
    // read-only QA probes (hud-qa.ts asserts distances from the real player
    // position rather than hard-coding where the pell should be)
    probePell: () => ({ pTip: pTip.clone(), pBase: pBase.clone(), player: playerPos.clone(), pell: arena.pell.position.clone(), tipSpeed: bladeState.tipSpeed }),
    // QA only: drop the current duelist straight into the death state so the
    // chapter card can be exercised without ten minutes of swordplay.
    slayEnemy: () => { if (enemy.phase !== 'dead') { enemy.hp = 0; enemy.phase = 'dead'; enemy.root.rotation.x = -0.42; pendingWaveModalTimer = 0.05; } },
  };
}
const voiceTracks = [narrator1, brother1, brother2, brother3, narrator2, brother4, narrator3];
cinematic.onFocus = (amount) => post.setFocus(amount > 0.5);
cinematic.onCue = (cue) => {
  storyOverlay.showCue(cue);
  if (!cue) { storyVoice.stop(); return; }
  const track = voiceTracks[PROLOGUE_CUES.indexOf(cue)];
  if (track) storyVoice.play(track, cue.who === '兄长');
  if (cue.who === '兄长') {
    const hard = /杀我|记住/.test(cue.zh) ? 1 : 0.3;
    face?.speak(PROLOGUE_VOICE_SECONDS[PROLOGUE_CUES.indexOf(cue)] ?? 2.5, hard);
  }
};

const worldMap = new WorldMap(renderer.domElement);
const qa = (window as unknown as { __ironVow?: Record<string, unknown> }).__ironVow;
if (import.meta.env.DEV && qa) { qa.worldMap = worldMap; }
const campUI = new CampaignUI(worldMap, {
  onBattle: (id) => {
    const enemy = worldMap.armies.find((a) => a.id === id);
    if (enemy) beginEncounterBattle(enemy);
  },
  onRetreat: () => {},
  onOpenBattlefield: () => {},
});
worldMap.setActive(false);
if (import.meta.env.DEV && qa) { qa.campUI = campUI; }
let mapMode = false;
let mapBattleActive = false;
let mapBattleEnemyTroops = 0;

function toggleMapMode(): void {
  mapMode = !mapMode;
  worldMap.setActive(mapMode);
  campUI.setActive(mapMode);
  document.body.classList.toggle('campaign-mode', mapMode);
  if (mapMode) {
    document.exitPointerLock();
  } else if (gameStarted && !mapBattleActive) {
    requestSafePointerLock();
  }
}

/** Leave the battlefield and hand the result back to the campaign board. */
function enterField(): void {
  arena.group.visible = false;
  for (const l of arenaLights) l.visible = false;
  field.setVisible(true);
  arena.setBloodSurface(field.bloodGroup, field.playRadius);
}

function enterCourtyard(): void {
  arena.group.visible = false;
  for (const l of arenaLights) l.visible = false;
  field.setVisible(false);
  courtyard.setVisible(true);
  arena.setBloodSurface(courtyard.bloodGroup, courtyard.playRadius);
}

function leaveCourtyard(): void {
  courtyard.setVisible(false);
  arena.group.visible = true;
  for (const l of arenaLights) l.visible = true;
  arena.setBloodSurface(null, arena.arenaRadius - 0.3);
}

let prologueDone = false;
let prologueShots = PROLOGUE_SHOTS.map((shot) => ({ ...shot }));
let storyLights: (() => void) | null = null;

/** 序章：运镜过场 → 与兄长在园中对练。 */
function storyOverlayActive(): boolean {
  return cinematic.playing;
}

function startPrologue(): void {
  prologueDone = false;
  practiceMode = false;
  duelLockEnabled = true;
  gameStarted = true;
  titleOverlay.classList.add('hidden');
  applyLanguageUI();
  enterCourtyard();
  document.body.classList.add('cine-mode');
  swordPivot.visible = false;
  storyOverlay.setActive(true);
  storyOverlay.showTitle('PROLOGUE', '', 'THE COURTYARD', 'THE NORTH · YEAR SEVEN', 5200);
  // stage first: the actor's assembled eye line is what the final lens frames
  prologueShots = PROLOGUE_SHOTS.map((shot) => ({ ...shot }));
  stageBrother();
  cinematic.play(prologueShots, PROLOGUE_CUES, finishPrologue);
}

/** 兄长此刻就站在桩边——镜头绕着的是人，不是空院子。 */
function stageBrother(): void {
  spawnWave(0, true);
  enemy.root.visible = true;
  enemy.trail.mesh.visible = false;
  enemy.setTrainingWeapon(true);
  enemy.setHelmVisible(false);
  const p = courtyard.pell;
  // stand a little off the pell, three-quarter to the camera
  // stands west of the pell and turns to the final lens, whose sight line runs
  // through him into the plum crown
  enemy.position.set(p.x - 2.9, 0, p.z + 1.0);
  enemy.facingYaw = 0.97;
  enemy.root.position.copy(enemy.position);
  enemy.root.rotation.y = enemy.facingYaw;
  enemy.root.updateMatrixWorld(true);
  face = new FacePerformance(enemy.headRig, enemy.headRig ? enemy.headRig.group : null);
  updateEnemyHud();
  // the final lens is built from where the rig actually put his eyes
  if (enemy.headRig) {
    const head = enemy.headRig.group.getWorldPosition(new THREE.Vector3());
    head.y += 0.02;
    prologueShots[prologueShots.length - 1] = closeUpShot(head, enemy.facingYaw);
    storyLights?.();
    storyLights = addCloseUpLights(courtyard.group, head, enemy.facingYaw + 0.16, 1);
  }
}

function finishPrologue(): void {
  if (!cinematic.playing && prologueDone) return;
  encounter = FIRST_CHAPTER;
  prologueDone = true;
  face = null;
  enemy.setHelmVisible(true);
  storyLights?.();
  storyLights = null;
  storyVoice.stop();
  storyOverlay.setActive(false);
  document.body.classList.remove('cine-mode');
  swordPivot.visible = true;
  startNewRun(0);
  showClashBanner(
    t(`第一章 · ${encounter.title === FIRST_CHAPTER.title ? '与兄对练' : encounter.title}`, `${encounter.chapter} · ${encounter.title}`),
    '#ffd88a'
  );
  requestSafePointerLock();
}

/** 过场可跳过：Esc 或点击画面。 */
function skipPrologue(): void {
  if (!cinematic.playing) return;
  cinematic.stop();
  finishPrologue();
}

function leaveField(): void {
  field.setVisible(false);
  arena.group.visible = true;
  for (const l of arenaLights) l.visible = true;
  arena.setBloodSurface(null, arena.arenaRadius - 0.3);
}

let pendingSpoils: { loot: number; prisoners: number; factionZh: string; lordZh: string } | null = null;

function endMapBattle(won: boolean): void {
  mapBattleActive = false;
  leaveField();
  pendingSpoils = null;
  if (mapBattleKind === 'assault') worldMap.resolveAssault(won);
  else if (mapBattleKind === 'defence') worldMap.resolveDefence(won);
  else {
    const spoils = worldMap.resolvePlayerBattle(won);
    if (spoils) {
      pendingSpoils = spoils;
    }
  }
  mapBattleKind = 'encounter';
  crowd.clear();
  pendingDeathModalTimer = 0;
  if (!won) {
    playerHp = Math.max(42, playerHp);
    playerHpFill.style.width = `${playerHp}%`;
    playerHpNum.textContent = `${Math.round(playerHp)}`;
  }
  mapMode = true;
  worldMap.setActive(true);
  campUI.setActive(true);
  document.body.classList.add('campaign-mode');
  document.exitPointerLock();
  // the spoils of war, the way a campaign should end a fight
  if (pendingSpoils) {
    const sp = pendingSpoils;
    pendingSpoils = null;
    campUI.showSpoils(sp.loot, sp.prisoners, sp.factionZh, sp.lordZh, (choice) => {
      worldMap.handlePrisoners(sp.prisoners, choice);
    });
  }
}
const audio = new ForgeAudioEngine();

const fx = new CombatEffectsManager(
  scene,
  () => {
    audio.playSteelClash(880, 0.35, false);
  },
  (bx, bz, scale) => {
    arena.spawnBloodStain(bx, bz, scale);
  }
);

// --- v0.4 Blood Physics: sticky blade coats, drips, slings, pools, gore ---
const blood = new BloodSystem(scene, (bx, bz, scale) => {
  arena.spawnBloodStain(bx, bz, scale);
  if (scale > 0.95) blood.spawnPool(bx, bz, 0.28 + scale * 0.26);
});

// --- Player State, Roguelite Vows & Run Chronicle Stats ---
const feel: FeelParams = { ...DEFAULT_FEEL_PARAMS };

let currentWeaponId: WeaponId = 'longsword';
let currentWeapon: WeaponSpec = WEAPON_SPECS[currentWeaponId];
let bladeState: BladeActuatorState = createBladeActuatorState(currentWeapon);

const playerPos = new THREE.Vector3(0, 0, 3.8);
const playerVel = new THREE.Vector3();
let playerYaw = 0; // facing -Z toward opponent
let playerEyeHeight = STAND_EYE_HEIGHT;
let isCrouched = false;

let duelLockEnabled = true; // Restored! Default ON so mouse purely drives sword arcs!

let playerHp = 100;
let playerStamina = 100;
let dashCooldown = 0;
let dashMomentumTimer = 0;
let pommelCooldown = 0;
let pommelBashAnim = 0;

// Off-hand Forged Iron Buckler [E]
let bucklerCooldown = 0;
let bucklerParryWindow = 0;
let bucklerAnim = 0;
let riposteBonusTimer = 0;

let parryStreak = 0;
let parryStreakDecayTimer = 0;

let gameStarted = false;
let practiceMode = false;
let chronosEnabled = true;
let difficultyMult = 1.15;
let currentWaveIndex = 0;
let awaitingVowChoice = false;
/**
 * The Forge Vow upgrade cards are cut with the tower (docs/STORY-DIRECTION.md):
 * growth now comes from the story, not from a three-card picker. The query stays
 * so the combat code keeps compiling; every upgrade tier reads as zero.
 */
const activeVows = new Map<string, number>();
const FORGE_VOW_POOL: { id: string; nameZh: string; nameEn: string; icon: string }[] = [];

const runStats = {
  maxWave: 1,
  kills: 0,
  severedCount: 0,
  armorShattered: 0,
  maxStreak: 0,
  swordsBroken: 0,
};

function hasVow(id: string): number {
  return activeVows.get(id) || 0;
}

// Time dilation & impact hitstop
let currentTimeScale = 1.0;
let hitstopTimer = 0;
let slowMoTimer = 0;
let slowMoTargetScale = 0.1;
let cameraShake = 0;
let cameraRoll = 0;
let clashCooldown = 0;
let pellHitCooldown = 0;
let enemyBodyHitCooldown = 0;
let playerHitInvuln = 0;
let crowdKillFeedTimer = 0;
let chiburiCooldown = 0;
let elapsedSimTime = 0;

// --- v0.4 博弈 (DUEL MIND) player-side state ---
let playerRecklessness = 0; // 0..1: how mindlessly you are spamming
let playerCommitTimer = 0; // over-extension after a whiffed full swing
let swingPeakSpeed = 0;
let swingDidHit = false;
let swingTracking = false;
let guardUp = false;
let lastAttackSide = 0;
let whiffPulse = 0;
let telegraphCueRatio = -1;
let parryCueShown = 0;
let bleedingOnLens = 0;
let chiburiFlickCd = 0;
let lastAttackCue = 0;
let lastHurtCue = 0;
let heartbeatTimer = 0;
let fovPunch = 0;
let swingCamRoll = 0;
let cineDolly = 0;
let pendingWaveModalTimer = 0;
let pendingDeathModalTimer = 0;

// --- First-Person Held Weapon Rig, Gauntlets & Off-Hand Iron Buckler ---
const fpRoot = new THREE.Group();
scene.add(fpRoot);

const swordPivot = new THREE.Group();
fpRoot.add(swordPivot);

const gauntletGroup = new THREE.Group();
const rightHandMesh = new THREE.Mesh(
  new THREE.BoxGeometry(0.068, 0.088, 0.072),
  matLib.armorPlateBlack
);
rightHandMesh.position.set(0, -0.055, 0);

const leftHandMesh = new THREE.Mesh(
  new THREE.BoxGeometry(0.064, 0.084, 0.068),
  matLib.armorPlateBlack
);
leftHandMesh.position.set(0, -0.155, 0.008);

const cuffTrim = new THREE.Mesh(
  new THREE.CylinderGeometry(0.044, 0.05, 0.04, 10),
  matLib.pommelBronze
);
cuffTrim.position.set(0, -0.105, 0);
gauntletGroup.add(rightHandMesh, leftHandMesh, cuffTrim);
swordPivot.add(gauntletGroup);

// First-Person Forged Fluted Iron Buckler [E] on Left Forearm!
const bucklerGroup = new THREE.Group();
const bucklerDisc = new THREE.Mesh(
  new THREE.CylinderGeometry(0.165, 0.175, 0.016, 20),
  matLib.armorPlateBright
);
bucklerDisc.rotation.x = Math.PI / 2;
bucklerGroup.add(bucklerDisc);

const bucklerRim = new THREE.Mesh(
  new THREE.TorusGeometry(0.17, 0.012, 8, 24),
  matLib.pommelBronze
);
bucklerGroup.add(bucklerRim);

const bucklerUmbo = new THREE.Mesh(
  new THREE.SphereGeometry(0.055, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
  matLib.pommelBronze
);
bucklerUmbo.rotation.x = -Math.PI / 2;
bucklerUmbo.position.z = -0.006;
bucklerGroup.add(bucklerUmbo);

const bucklerSpike = new THREE.Mesh(
  new THREE.ConeGeometry(0.016, 0.055, 6),
  matLib.bladeSteel
);
bucklerSpike.rotation.x = -Math.PI / 2;
bucklerSpike.position.z = -0.065;
bucklerGroup.add(bucklerSpike);

bucklerGroup.position.set(-0.36, -0.30, -0.44);
fpRoot.add(bucklerGroup);

let playerWeaponRig: BuiltWeaponRig = buildHistoricalWeapon(currentWeaponId, matLib);
swordPivot.add(playerWeaponRig.root);
let playerBloodCoat = new BladeBloodCoat(
  playerWeaponRig.bloodOverlay,
  playerWeaponRig.steelMaterial,
  blood.bladeSheet
);
let enemyBloodCoat: BladeBloodCoat | null = null;

const playerRibbon = new BladeRibbonTrail(scene, 20, currentWeapon.trailColor);

// --- v0.4 预兆弧形 (CUT-LINE FORECAST): the incoming danger zone, drawn in 3D ---
const telegraphArcMat = new THREE.MeshBasicMaterial({
  color: 0xffb058,
  transparent: true,
  opacity: 0,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  depthTest: false,
});
const telegraphArc = new THREE.Mesh(
  new THREE.RingGeometry(0.62, 1.85, 48, 1, -0.62, 1.24),
  telegraphArcMat
);
telegraphArc.rotation.x = -Math.PI / 2;
telegraphArc.renderOrder = 5;
telegraphArc.visible = false;
scene.add(telegraphArc);

// --- Enemy Duelist ---
let enemy: EnemyDuelist = new EnemyDuelist(scene, matLib, buildWaveArchetype(0), difficultyMult);

const prevPlayerBase = new THREE.Vector3();
const prevPlayerTip = new THREE.Vector3();
let hasPrevPositions = false;

function equipWeapon(id: WeaponId): void {
  const keepHalfSword = bladeState.halfSwording;
  currentWeaponId = id;
  currentWeapon = WEAPON_SPECS[id];

  swordPivot.remove(playerWeaponRig.root);
  playerWeaponRig = buildHistoricalWeapon(currentWeaponId, matLib);
  swordPivot.add(playerWeaponRig.root);

  bladeState = createBladeActuatorState(currentWeapon);
  bladeState.halfSwording = keepHalfSword;
  playerRibbon.clear();
  hasPrevPositions = false;
  playerBloodCoat = new BladeBloodCoat(
    playerWeaponRig.bloodOverlay,
    playerWeaponRig.steelMaterial,
    blood.bladeSheet
  );

  document.querySelectorAll('.weapon-slot').forEach((btn) => {
    const el = btn as HTMLButtonElement;
    el.classList.toggle('active', el.dataset.weapon === id);
  });

  updatePlayerBladeHud();
  showClashBanner(
    t(
      `◈ 佩剑切换 · ${currentWeapon.nameZh} (${currentWeapon.massKg.toFixed(2)} kg)`,
      `◈ EQUIPPED · ${currentWeapon.nameEn} (${currentWeapon.massKg.toFixed(2)} kg)`
    )
  );
}

function restorePlayerBrokenSword(): void {
  bladeState.isBroken = false;
  bladeState.durability = currentWeapon.maxDurability;
  playerWeaponRig.upperBladeGroup.visible = true;
  playerWeaponRig.fractureCap.visible = false;
  (playerWeaponRig.stressCracks.material as THREE.MeshBasicMaterial).opacity = 0;
  updatePlayerBladeHud();
}

/**
 * ENDLESS towers are gone (docs/STORY-DIRECTION.md). A run is now one scripted
 * encounter: the story picks which duelist stands in the courtyard, and clearing
 * it ends the chapter instead of rolling into wave N+1.
 */
interface StoryEncounter {
  /** index into DUELIST_ROSTER, or an endless archetype for post-story duels */
  archetypeIndex: number;
  chapter: string;
  title: string;
  /** line played over the slow-mo kill */
  slainLine: string;
  /** which chapter location this takes place in; null = the cathedral */
  sceneId: string | null;
  /** the encounter the story hands you next, or null at the end of a chapter */
  next: StoryEncounter | null;
}

/**
 * 第一幕：与兄对练 → 营地（第一把真剑）→ 水寨。
 * 后两段是本轮新做的场景，剧情台词先给最短的一版，等章节系统接上再扩写。
 */
const CAMP_ENCOUNTER: StoryEncounter = {
  archetypeIndex: 1,
  chapter: 'CHAPTER II',
  title: 'THE BORDER CAMP',
  slainLine: 'Your first real blade. It does not feel like the stick.',
  sceneId: 'camp',
  next: null,
};

const RIVER_ENCOUNTER: StoryEncounter = {
  archetypeIndex: 2,
  chapter: 'CHAPTER III',
  title: 'THE RIVER FORT',
  slainLine: 'The water carries the blood away before you can look at it.',
  sceneId: 'river-fort',
  next: null,
};

const FIRST_CHAPTER: StoryEncounter = {
  archetypeIndex: 0,
  chapter: 'CHAPTER I',
  title: 'SPAR WITH YOUR BROTHER',
  slainLine: 'You have learned to mean it.',
  sceneId: null,
  next: CAMP_ENCOUNTER,
};
CAMP_ENCOUNTER.next = RIVER_ENCOUNTER;

let encounter: StoryEncounter = FIRST_CHAPTER;
/** true once the end-of-chapter card is up; the loop then freezes */
let chapterEnded = false;

function spawnWave(waveIdx: number, clearFloorRelics: boolean): void {
  currentWaveIndex = Math.max(0, waveIdx);
  runStats.maxWave = Math.max(runStats.maxWave, currentWaveIndex + 1);

  enemy.dispose(scene);
  if (clearFloorRelics) {
    fx.clearSeveredShards();
    blood.clearFloor();
    bleedingOnLens = 0;
    playerRecklessness = 0;
    playerCommitTimer = 0;
    swingTracking = false;
  }

  const arch = buildWaveArchetype(encounter.archetypeIndex);
  enemy = new EnemyDuelist(scene, matLib, arch, difficultyMult);
  enemy.root.visible = !practiceMode;
  enemy.trail.mesh.visible = !practiceMode;
  enemyBloodCoat = new BladeBloodCoat(
    enemy.weaponRig.bloodOverlay,
    enemy.weaponRig.steelMaterial,
    blood.bladeSheet
  );

  hasPrevPositions = false;
  riposteBonusTimer = 0;
  parryStreak = 0;
  updateStreakHud();
  updateEnemyHud();
}

// --- Language Switcher ---
function applyLanguageUI(): void {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  const compact: Array<[string, string, string]> = [
    ['lock-mode-text-compact', '锁定', 'LOCK'],
    ['time-mode-text-compact', '时流', 'FLOW'],
    ['grip-mode-text-compact', '握法', 'GRIP'],
  ];
  for (const [id, zh, en] of compact) {
    const el = document.getElementById(id);
    if (el) el.textContent = t(zh, en);
  }
  // Icon prefixes inside the corner pills are bare text nodes, not elements:
  // swap them here so they follow the same no-emoji rule as every other label.
  for (const [id, glyph] of [
    ['lock-pill', '◎'],
    ['time-pill', '◇'],
    ['grip-pill', '◈'],
  ] as const) {
    const pill = document.getElementById(id);
    const first = pill?.firstChild;
    if (first && first.nodeType === Node.TEXT_NODE) {
      const text = first.nodeValue ?? '';
      const cut = text.indexOf(' ');
      if (cut > 0) first.nodeValue = `${glyph}${text.slice(cut)}`;
    }
  }
  const langLabel = lang === 'zh' ? '◑ 中文 / EN' : '◑ EN / 中文';
  document.getElementById('btn-lang')!.textContent = langLabel;
  const titleLang = document.getElementById('btn-title-lang');
  if (titleLang) titleLang.textContent = langLabel;
  document.getElementById('title-eyebrow')!.textContent = t('序章 · 园中', 'PROLOGUE · THE COURTYARD');
  const pills = document.querySelectorAll('#title-pills span');
  const pillCopy = [
    t('◆ 线性剧情 · 一场决斗一段故事', '◆ A linear story — every duel is a scene'),
    t('◆ 可见对手的面容与表情', '◆ Face-to-face duels with expressive opponents'),
    t('◆ 物理驱动的钢刃与战斗反馈', '◆ Physics-driven steel and visceral combat'),
    t('◆ 关于兄弟、野心与代价的故事', '◆ A story of brothers, ambition and its price'),
  ];
  pills.forEach((pill, i) => { pill.textContent = pillCopy[i] ?? ''; });
  document.getElementById('lbl-diff')!.textContent = t('💀 难度:', '💀 TIER:');
  const diffBtns = document.querySelectorAll('.diff-btn');
  const diffLabels = lang === 'zh' ? ['骑士', '硬核', '炼狱'] : ['Knight', 'Hardcore', 'Inferno'];
  diffBtns.forEach((b, i) => {
    b.textContent = diffLabels[i];
  });

  lockModeText.textContent = duelLockEnabled
    ? t('决斗锁定对手', 'LOCKED ON')
    : t('自由环顾视角', 'FREE LOOK');
  timeModeText.textContent = chronosEnabled
    ? t('CHRONOS 战术慢镜', 'CHRONOS TACTICAL')
    : t('REALTIME 1:1 实战', 'REALTIME 1:1');
  gripModeText.textContent = bladeState.halfSwording
    ? t('半剑握刃破甲', 'HALBSCHWERT')
    : t('标准握剑', 'STANDARD GRIP');

  document.getElementById('lbl-hp')!.textContent = t('生命 VITALITY', 'VITALITY HP');
  document.getElementById('lbl-stamina')!.textContent = t('挥剑体力 STAMINA', 'SWING STAMINA');
  document.getElementById('lbl-blade')!.textContent = t('我方剑刃 BLADE', 'MY BLADE');
  lblMindEl.textContent = t('心境 COMPOSURE', 'COMPOSURE');
  if (document.getElementById('vow-heading')) {
    // (vow modal copy is refreshed on open)
  }

  document.querySelectorAll('.weapon-slot').forEach((slot) => {
    const n = slot.querySelector('.slot-name') as HTMLElement;
    const m = slot.querySelector('.slot-mass') as HTMLElement;
    if (n) n.textContent = lang === 'zh' ? n.dataset.zh! : n.dataset.en!;
    if (m) m.textContent = lang === 'zh' ? m.dataset.zh! : m.dataset.en!;
  });

  document.getElementById('controls-hint-box')!.innerHTML =
    lang === 'zh'
      ? `<span><b>F</b> 锁定对手 · <b>左键+甩鼠</b> 重劈 / 迎刃真弹反</span>
         <span><b>E</b> 铁拳盾脆响弹反 · <b>G</b> 振血甩刀</span>
         <span><b>Ctrl</b> 下蹲躲高斩 + <b>右键</b> 潜身刺下盘</span>
         <span><b>X</b> 半剑破甲 · <b>1-6</b> 换兵器 · 盯住<b>预兆弧光</b>与<b>弹反环</b></span>`
      : `<span><b>F</b> Target Lock · <b>LMB+Flick</b> Heavy Cut / True Parry</span>
         <span><b>E</b> Buckler Flash Parry · <b>G</b> Chiburi Blood-Fling</span>
         <span><b>Ctrl</b> Duck High Cuts + <b>RMB</b> Low Groin Pierce</span>
         <span><b>X</b> Half-Sword · <b>1-6</b> Weapons · Watch the <b>cut arc</b> &amp; <b>parry ring</b></span>`;

  document.getElementById('title-sub')!.textContent = t('烬 铁 誓 约', 'ASHES & STEEL');
  document.getElementById('title-desc')!.textContent = t(
    '一段关于兄弟、责任与刀剑的故事。从故事开始的庭院踏出第一步。',
    'A story of brothers, duty and the blade. Begin in the courtyard where it all started.'
  );
  document.getElementById('btn-start-duel')!.textContent = t(
    '⚔ 开启无尽血誓连战 (WAVE 1 → ∞)',
    'BEGIN THE STORY'
  );
  document.getElementById('btn-start-duel')!.insertAdjacentHTML('afterbegin', '<i class="fx" aria-hidden="true">✕</i>');
  document.getElementById('btn-start-boss')!.textContent = t(
    '档案决斗 · 灰烬巨像',
    'ARCHIVE DUEL · THE ASHEN COLOSSUS'
  );
  document.getElementById('btn-start-pell')!.textContent = t(
    '练习场',
    'PRACTICE YARD'
  );
  document.getElementById('title-tip')!.innerHTML =
    lang === 'zh'
      ? `<b>全新大招提示</b>：默认已开启<b>决斗锁定对手 [F]</b>，放心大幅甩鼠挥剑！敌刀劈来瞬间按 <b>[E] 祭出左手小圆拳盾</b>可打出清脆金钟弹反、直接震碎 BOSS 霸体并开启<b>红光处决暴击窗</b>！对无盔敌人重斩颈部将直接触发 <b>0.07x 慢镜枭首飞头</b>！`
      : `<b>COMBAT MASTERY</b>: <b>Target-Lock [F]</b> keeps your eyes on the knight so 100% of mouse motion drives your blade! Tap <b>[E] Iron Buckler</b> right as steel swings in to shatter Boss Poise &amp; open a <b>Crimson Riposte</b>! Cleave unhelmed necks for <b>3D Slow-Mo Decapitations</b>!`;

  renderActiveVowPills();
  updateEnemyHud();
  updatePlayerBladeHud();
  // The campaign board owns its own copy; keep it on the same language.
  campUI.setLanguage(lang);
}

function toggleLanguage(): void {
  lang = lang === 'zh' ? 'en' : 'zh';
  applyLanguageUI();
  storyOverlay.setSkipHint(storyOverlayActive());
}
document.getElementById('btn-lang')?.addEventListener('click', toggleLanguage);
document.getElementById('btn-title-lang')?.addEventListener('click', toggleLanguage);

// --- Banner & Screen Flash Helpers ---
let bannerTimeout = 0;
function showClashBanner(text: string, highlightColor = '#ffe1a8'): void {
  clashBanner.textContent = text;
  clashBanner.style.color = highlightColor;
  clashBanner.classList.add('visible');
  window.clearTimeout(bannerTimeout);
  bannerTimeout = window.setTimeout(() => {
    clashBanner.classList.remove('visible');
  }, 1450);
}

let fxTimeout = 0;
function triggerScreenFlash(kind: 'parry-flash' | 'hurt-flash' | 'armor-break-flash'): void {
  screenFx.classList.remove('parry-flash', 'hurt-flash', 'armor-break-flash');
  void screenFx.offsetWidth;
  screenFx.classList.add(kind);
  window.clearTimeout(fxTimeout);
  fxTimeout = window.setTimeout(() => {
    screenFx.classList.remove('parry-flash', 'hurt-flash', 'armor-break-flash');
  }, 210);
}

function triggerImpactSlowMo(durationRealSec: number, scale: number, hitstopSec = 0.032): void {
  hitstopTimer = Math.max(hitstopTimer, hitstopSec);
  slowMoTimer = Math.max(slowMoTimer, durationRealSec);
  slowMoTargetScale = scale;
  document.body.classList.add('slowmo-cine');
}

function updateStreakHud(): void {
  runStats.maxStreak = Math.max(runStats.maxStreak, parryStreak);
  if (parryStreak >= 2) {
    streakBadge.textContent = t(
      `✦ 连环真弹反 STREAK x${parryStreak}`,
      `✦ PARRY STREAK x${parryStreak}`
    );
    streakBadge.classList.remove('hidden');
  } else {
    streakBadge.classList.add('hidden');
  }
}

function updateZoneBadge(
  el: HTMLSpanElement,
  labelZh: string,
  labelEn: string,
  hp: number,
  maxHp: number,
  broken: boolean
): void {
  const label = lang === 'zh' ? labelZh : labelEn;
  el.classList.remove('intact', 'dented', 'broken');
  if (broken || hp <= 0) {
    el.classList.add('broken');
    el.textContent = t(`💥 ${label}已碎`, `💥 ${label} GONE`);
  } else if (hp < maxHp * 0.62) {
    el.classList.add('dented');
    el.textContent = `⚡ ${label} ${Math.ceil((hp / maxHp) * 100)}%`;
  } else {
    el.classList.add('intact');
    el.textContent = `◆ ${label}`;
  }
}

function updateEnemyHud(): void {
  if (practiceMode) {
    enemyTierTag.textContent = 'PRACTICE PELL';
    enemyNameEl.textContent = t('圣堂试剑栎木桩 · OAKEN PELL', 'SANCTUM OAKEN PELL');
    enemySwordStatusEl.textContent = t('自由试招 (已解锁自由视角)', 'FREE PRACTICE');
    enemyHpFill.style.width = '100%';
    enemyArmorFill.style.width = '0%';
    enemyBladeFill.style.width = '100%';
    azHelmEl.textContent = t('🪵 左侧木桩', '🪵 Oak Pell');
    azCuirassEl.textContent = t('[E] 拳盾弹反', '[E] Buckler');
    azRPaulEl.textContent = t('[X] 半剑点刺', '[X] Half-Sword');
    azLPaulEl.textContent = t('[Ctrl] 潜身刺', '[Ctrl] Low Lunge');
    if (enemyIntentEl) enemyIntentEl.textContent = '';
    return;
  }

  // One encounter per chapter, so there is no wave counter to show any more.
  const isBoss = encounter.archetypeIndex >= DUELIST_ROSTER.length - 1;
  enemyTierTag.textContent = `${encounter.chapter}${isBoss ? ' · DUEL' : ''}`;
  enemyNameEl.textContent =
    lang === 'zh'
      ? `${enemy.archetype.titleZh} · ${enemy.archetype.titleEn}`
      : enemy.archetype.titleEn;

  const hpPct = Math.max(0, (enemy.hp / enemy.maxHp) * 100);
  enemyHpFill.style.width = `${hpPct.toFixed(1)}%`;

  const armorPct = Math.max(0, enemy.getTotalArmorRatio() * 100);
  enemyArmorFill.style.width = `${armorPct.toFixed(1)}%`;

  const maxEnemySwordDur =
    enemy.weaponSpec.maxDurability * (1 + (enemy.archetype.tier - 1) * 0.22);

  if (enemy.armSevered) {
    enemySwordStatusEl.textContent = t('🩸 持剑右臂已斩断！', '🩸 SWORD-ARM SEVERED!');
    enemySwordStatusEl.style.color = '#ff7b7b';
    enemyBladeFill.style.width = '0%';
  } else if (enemy.bladeState.isBroken) {
    enemySwordStatusEl.textContent = t('⚡ 敌剑已断！乘胜枭首', '⚡ ENEMY SWORD SHATTERED!');
    enemySwordStatusEl.style.color = '#ffcf70';
    enemyBladeFill.style.width = '0%';
  } else {
    const bPct = Math.max(0, Math.round((enemy.bladeState.durability / maxEnemySwordDur) * 100));
    enemySwordStatusEl.textContent = t(`敌刃 ${bPct}%`, `STEEL ${bPct}%`);
    enemySwordStatusEl.style.color = '#9db2ce';
    enemyBladeFill.style.width = `${bPct}%`;
  }

  updateZoneBadge(azHelmEl, '头盔', 'Helm', enemy.armor.helm.hp, enemy.armor.helm.maxHp, enemy.armor.helm.broken);
  updateZoneBadge(azCuirassEl, '胸甲', 'Cuirass', enemy.armor.cuirass.hp, enemy.armor.cuirass.maxHp, enemy.armor.cuirass.broken);
  updateZoneBadge(azRPaulEl, '右肩', 'R.Pauldron', enemy.armor.rightPauldron.hp, enemy.armor.rightPauldron.maxHp, enemy.armor.rightPauldron.broken);
  updateZoneBadge(azLPaulEl, '左肩', 'L.Pauldron', enemy.armor.leftPauldron.hp, enemy.armor.leftPauldron.maxHp, enemy.armor.leftPauldron.broken);

  // --- v0.4 DUEL INTENT READOUT: you can see him thinking ---
  let intentText = '';
  let intentColor = '#9db2ce';
  switch (enemy.intent) {
    case 'bait':
      intentText = t('🎣 故意卖破绽 · 别抢刀！', '🎣 BAITING — DO NOT BITE');
      intentColor = '#ffb26a';
      break;
    case 'read':
      intentText = t('👁 他读懂了你的连招', '👁 HE READ YOUR PATTERN');
      intentColor = '#ff8a5c';
      break;
    case 'punish':
      intentText = t('⚡ 抓你破绽·反斩', '⚡ PUNISHING YOUR WHIFF');
      intentColor = '#ff6a4a';
      break;
    case 'recover':
      intentText = t('🫁 换气破绽 · 现在压上去！', '🫁 HE IS OUT OF BREATH — PRESS!');
      intentColor = '#9ef0ff';
      break;
    case 'pressure':
      intentText = t('⚔ 压步逼近', '⚔ PRESSING IN');
      intentColor = '#ffd27d';
      break;
    default:
      intentText = t('🔍 试探你的架势', '🔍 PROBING YOUR GUARD');
      intentColor = '#9db2ce';
  }
  enemyIntentEl.textContent = intentText;
  enemyIntentEl.style.color = intentColor;
  enemyIntentEl.style.opacity = enemy.breath < 0.3 ? '1' : '0.85';
}

function updatePlayerBladeHud(): void {
  const pct = bladeState.isBroken
    ? 0
    : Math.max(0, Math.round((bladeState.durability / currentWeapon.maxDurability) * 100));
  playerBladeFill.style.width = `${pct}%`;
  playerBladePct.textContent = bladeState.isBroken
    ? t('已折断 [按R重铸]', 'BROKEN [Press R]')
    : `${pct}%`;

  const durRatio = bladeState.durability / currentWeapon.maxDurability;
  (playerWeaponRig.stressCracks.material as THREE.MeshBasicMaterial).opacity = bladeState.isBroken
    ? 0
    : Math.max(0, (0.72 - durRatio) * 1.25);
}

// --- Roguelite FORGE VOW Selection System ---
function renderActiveVowPills(): void {
  activeVowsBar.innerHTML = '';
  for (const [id, count] of activeVows.entries()) {
    const def = FORGE_VOW_POOL.find((v) => v.id === id);
    if (!def) continue;
    const pill = document.createElement('span');
    pill.className = 'vow-mini-pill';
    const title = lang === 'zh' ? def.nameZh : def.nameEn;
    pill.textContent = `${def.icon} ${title}${count > 1 ? ` x${count}` : ''}`;
    activeVowsBar.appendChild(pill);
  }
}

function openForgeVowModal(): void {
  awaitingVowChoice = true;
  chapterEnded = true;
  if (document.pointerLockElement) {
    try {
      document.exitPointerLock();
    } catch {
      // ignore
    }
  }

  // Heal +35 HP after surviving a duel!
  playerHp = Math.min(100, playerHp + 35);
  playerStamina = 100;
  playerHpFill.style.width = `${playerHp}%`;
  playerHpNum.textContent = `${Math.round(playerHp)}`;
  if (bladeState.isBroken) {
    restorePlayerBrokenSword();
  } else {
    bladeState.durability = Math.min(
      currentWeapon.maxDurability,
      bladeState.durability + currentWeapon.maxDurability * 0.4
    );
    updatePlayerBladeHud();
  }

  document.getElementById('vow-eyebrow')!.textContent = `${encounter.chapter} · COMPLETE`;
  document.getElementById('vow-heading')!.textContent = encounter.slainLine;
  document.getElementById('vow-tip')!.innerHTML = encounter.next
    ? t(
        `下一站：<b>${encounter.next.title}</b> · <b>[R] 继续</b>`,
        `Next: <b>${encounter.next.title}</b> · <b>[R] to continue</b>`
      )
    : t('本章结束 · <b>[R] 再战一场</b>', 'End of chapter · <b>[R] duel again</b>');

  vowChoicesEl.innerHTML = '';
  vowModal.classList.remove('hidden');
}

/**
 * Close the chapter card: step into the next scripted encounter if the story has
 * one, otherwise replay this one (that is the end of the currently written arc).
 */
function closeChapterCard(): void {
  if (!awaitingVowChoice) return;
  awaitingVowChoice = false;
  chapterEnded = false;
  vowModal.classList.add('hidden');
  encounter = encounter.next ?? encounter;
  startNewRun(0);
  showClashBanner(`${encounter.chapter} · ${encounter.title}`, '#ffe1a8');
  requestSafePointerLock();
}

function openRunSummaryModal(): void {
  if (document.pointerLockElement) {
    try {
      document.exitPointerLock();
    } catch {
      // ignore
    }
  }
  document.getElementById('sum-title')!.textContent = t(
    `誓约陨落 · 鏖战至第 ${currentWaveIndex + 1} 阶`,
    `FALLEN IN GLORY · REACHED WAVE ${currentWaveIndex + 1}`
  );
  document.getElementById('sum-wave')!.textContent = `${currentWaveIndex + 1}`;
  document.getElementById('sum-kills')!.textContent = `${runStats.kills}`;
  document.getElementById('sum-decap')!.textContent = `${runStats.severedCount}`;
  document.getElementById('sum-armor')!.textContent = `${runStats.armorShattered}`;
  document.getElementById('sum-streak')!.textContent = `x${runStats.maxStreak}`;
  document.getElementById('sum-swords')!.textContent = `${runStats.swordsBroken}`;
  document.getElementById('btn-sum-retry')!.textContent = t(
    '⚔ 重新踏入无尽血誓 [R]',
    '⚔ NEW BLOOD OATH RUN [R]'
  );
  document.getElementById('btn-sum-copy')!.textContent = t(
    '📋 复制战报分享 (Reddit / X)',
    '📋 COPY BATTLE CHRONICLE'
  );
  summaryModal.classList.remove('hidden');
}

// --- Input Handling (Pointer Lock + Safe Fallback) ---
const keys: Record<string, boolean> = {};
let lmbHeld = false;
let rmbHeld = false;
let pointerLocked = false;
let lastMouseX = window.innerWidth * 0.5;
let lastMouseY = window.innerHeight * 0.5;
let mouseActivityAccum = 0;

function requestSafePointerLock(): void {
  try {
    if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
      const promise = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {});
      }
    }
  } catch {
    // Fallback works cleanly
  }
}

document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  if (pointerLocked) {
    // When the lock engages the cursor is warped to the centre of the canvas.
    // Browsers report that warp as one large movementX/Y on the next event,
    // which used to whip the sword to the floor the instant a duel began.
    // Swallow movement for the first few frames after the handover.
    lockGraceFrames = 6;
  }
});

let lockGraceFrames = 0;

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('mousedown', (e) => {
  if (mapMode) return;
  if (!gameStarted || awaitingVowChoice || !summaryModal.classList.contains('hidden')) return;
  audio.unlock();
  const labOpen = !document.getElementById('feel-lab')?.classList.contains('hidden');
  if (!labOpen && !pointerLocked) {
    requestSafePointerLock();
  }
  if (e.button === 0) {
    lmbHeld = true;
  } else if (e.button === 2) {
    rmbHeld = true;
  }
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) lmbHeld = false;
  if (e.button === 2) rmbHeld = false;
});

window.addEventListener('mousemove', (e) => {
  if (!gameStarted || awaitingVowChoice) return;
  const labOpen = !document.getElementById('feel-lab')?.classList.contains('hidden');
  if (labOpen && !pointerLocked) return;

  let dx = 0;
  let dy = 0;
  if (pointerLocked) {
    if (lockGraceFrames > 0) { lockGraceFrames--; return; }
    dx = e.movementX || 0;
    dy = e.movementY || 0;
    // A trusted, real hand never moves the mouse 400 px between two frames;
    // a lock handover, a tab refocus or a remote-desktop jump can. Dropping
    // those spikes keeps the blade where the player left it.
    if (Math.abs(dx) > 400 || Math.abs(dy) > 400) return;
  } else {
    dx = e.clientX - lastMouseX;
    dy = e.clientY - lastMouseY;
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
  }

  feedMouseSwingInput(
    bladeState,
    dx * (lmbHeld ? 1.25 : 0.96),
    dy * (lmbHeld ? 1.25 : 0.96),
    feel,
    1 / 60
  );

  // Only turn camera manually when Target-Lock is OFF (or in Practice Pell / after enemy dies)
  const activelyLocked = duelLockEnabled && !practiceMode && enemy.phase !== 'dead';
  if (!activelyLocked) {
    if (Math.abs(bladeState.target.x) > 0.62 || !lmbHeld) {
      playerYaw -= dx * 0.0011 * feel.mouseSensitivity;
    }
  }

  mouseActivityAccum = Math.min(1.5, mouseActivityAccum + Math.hypot(dx, dy) * 0.018);
});

function toggleDuelLock(): void {
  duelLockEnabled = !duelLockEnabled;
  lockModeText.textContent = duelLockEnabled
    ? t('决斗锁定对手', 'LOCKED ON')
    : t('自由环顾视角', 'FREE LOOK');
  lockModeText.style.color = duelLockEnabled ? '#ffe1a8' : '#9db2ce';
  showClashBanner(
    duelLockEnabled
      ? t('🎯 已锁定对手 · 鼠标 100% 专注控剑挥砍！', '🎯 TARGET LOCKED · 100% MOUSE BLADE CONTROL!')
      : t('👁 已切换自由视角 · 再次按 [F] 重新锁定对手', '👁 FREE LOOK ENABLED · PRESS [F] TO LOCK ON')
  );
}

function toggleHalfSwording(): void {
  bladeState.halfSwording = !bladeState.halfSwording;
  audio.unlock();
  audio.playPommelBash();
  gripModeText.textContent = bladeState.halfSwording
    ? t('半剑握刃破甲', 'HALBSCHWERT')
    : t('标准握剑', 'STANDARD GRIP');
  gripModeText.style.color = bladeState.halfSwording ? '#ffe1a8' : '#d9a75c';
  showClashBanner(
    bladeState.halfSwording
      ? t(
          '🗡 半剑架势 [Halbschwert] · 左手握刃 突刺破甲+85%',
          '🗡 HALBSCHWERT GRIP · +85% THRUST ARMOR PENETRATION'
        )
      : t('⚔ 标准双手握剑 · 大开大合挥斩距离全开', '⚔ STANDARD TWO-HANDED GRIP · FULL CLEAVE REACH'),
    '#ffe1a8'
  );
}

/**
 * [E] Off-Hand Forged Iron Buckler Flash Parry & Shield Rim Bash!
 */
function triggerBucklerAction(): void {
  if (bucklerCooldown > 0 || playerStamina < 14) {
    if (playerStamina < 14) {
      showClashBanner(t('⚠ 体力不足，无法祭出铁拳盾！', '⚠ LOW STAMINA FOR BUCKLER!'), '#ff8e7a');
    }
    return;
  }

  const saintStacks = hasVow('buckler_saint');
  bucklerCooldown = 0.78;
  bucklerAnim = 1.0;
  bucklerParryWindow = 0.28 + saintStacks * 0.11;
  playerStamina = Math.max(0, playerStamina - 14);
  audio.unlock();

  if (!practiceMode && enemy.phase !== 'dead') {
    const toEnemy = new THREE.Vector3().subVectors(enemy.position, playerPos);
    toEnemy.y = 0;
    const dist = toEnemy.length();

    // If enemy is already mid-swing in range -> IMMEDIATE BUCKLER FLASH PARRY!
    if (enemy.phase === 'swing' && dist < 2.45) {
      executeBucklerFlashParry();
      return;
    }

    // Otherwise if right in their face (< 1.92m) and they aren't swinging -> Shield Rim Bash!
    if (dist < 1.92 && enemy.phase !== 'swing') {
      const pushDir = toEnemy.normalize();
      enemy.applyPommelBashStagger(pushDir);
      audio.playPommelBash();

      const targetZone: ArmorZoneId = !enemy.armor.helm.broken ? 'helm' : 'cuirass';
      const z = enemy.armor[targetZone];
      const bashDmg = 28 * (1 + hasVow('anvil_breaker') * 0.45);
      if (!z.broken) {
        z.hp -= bashDmg;
        if (z.hp <= 0) {
          const piece = enemy.detachArmorPiece(targetZone);
          if (piece) {
            runStats.armorShattered++;
            fx.spawnSeveredBlade(piece.shardGroup, piece.worldPos, piece.worldQuat, pushDir);
            audio.playArmorShatter();
            triggerScreenFlash('armor-break-flash');
            triggerImpactSlowMo(0.32, feel.clashSlowMoScale, 0.045);
            showClashBanner(
              t(`💥 拳盾重锤砸飞敌方${piece.pieceNameZh}！`, `💥 BUCKLER BASH SHATTERED ARMOR!`),
              '#ffd27d'
            );
          }
        } else {
          showClashBanner(
            t('🛡 拳盾迎面猛撞 · 敌方破防硬直！', '🛡 BUCKLER RIM BASH · GUARD BROKEN!'),
            '#ffe1a8'
          );
        }
      } else {
        enemy.applyHitRecoil(15, pushDir, true);
        showClashBanner(
          t('🛡 拳盾迎面重击 · 破招硬直！', '🛡 BUCKLER BASH STAGGER!'),
          '#ffe1a8'
        );
      }
      const zones = enemy.getHitZonesWorld();
      fx.spawnSteelSparks(zones.headCenter, pushDir.clone().negate(), 16, 0.9);
      cameraShake = Math.max(cameraShake, 0.34);
      updateEnemyHud();
      return;
    }
  }

  audio.playCloseDodgeWhoosh();
}

function executeBucklerFlashParry(): void {
  bucklerParryWindow = 0;
  clashCooldown = 0.25;
  playerHitInvuln = 0.45;
  parryStreak += 1;
  parryStreakDecayTimer = 7.0;
  riposteBonusTimer = 1.55; // Golden 1.55s Crimson Execution Riposte window!
  playerStamina = Math.min(100, playerStamina + 36);

  if (hasVow('executioner_zeal') > 0 && !bladeState.isBroken) {
    bladeState.durability = Math.min(
      currentWeapon.maxDurability,
      bladeState.durability + currentWeapon.maxDurability * 0.25
    );
    updatePlayerBladeHud();
  }

  // Buckler Saint Vow cracks enemy armor on parry!
  const saintStacks = hasVow('buckler_saint');
  if (saintStacks > 0) {
    const intactZones = (['helm', 'cuirass', 'rightPauldron', 'leftPauldron'] as ArmorZoneId[]).filter(
      (k) => !enemy.armor[k].broken
    );
    if (intactZones.length > 0) {
      const zk = intactZones[Math.floor(Math.random() * intactZones.length)];
      enemy.armor[zk].hp -= 34 * saintStacks;
      if (enemy.armor[zk].hp <= 0) {
        const piece = enemy.detachArmorPiece(zk);
        if (piece) {
          runStats.armorShattered++;
          fx.spawnSeveredBlade(
            piece.shardGroup,
            piece.worldPos,
            piece.worldQuat,
            new THREE.Vector3(0, 0.5, -1)
          );
          audio.playArmorShatter();
        }
      }
    }
  }

  // Instant 100% Boss Poise Break!
  enemy.receiveActiveParry(1, 0.6, 99);
  const zones = enemy.getHitZonesWorld();
  const flashPos = zones.chestTop.clone().lerp(camera.position, 0.45);
  arena.clashFlashLight.position.copy(flashPos);
  arena.clashFlashLight.intensity = 46;

  fx.spawnSteelSparks(flashPos, new THREE.Vector3(0, 0.8, -1), 46, 1.35);
  fx.spawnClashRing(flashPos, true);
  audio.playBucklerParry();
  triggerScreenFlash('parry-flash');
  triggerImpactSlowMo(0.36, feel.clashSlowMoScale * 0.85, 0.048);
  cameraShake = 0.52;

  updateStreakHud();
  updateEnemyHud();
  showClashBanner(
    t(
      `🛡 拳盾金钟弹反！霸体击碎 · 1.5秒红光处决暴击窗开启！`,
      `🛡 BUCKLER FLASH PARRY! POISE BROKEN · RIPOSTE NOW!`
    ),
    '#ffd978'
  );
}

/** [G] 振血: snap the blade to throw the accumulated coat off in a crimson arc. */
function chiburiFlick(): void {
  if (chiburiFlickCd > 0 || bladeState.bloodCoat < 0.06) return;
  chiburiFlickCd = 0.55;
  const dir = new THREE.Vector3(bladeState.vel.x, 0.25, -1).normalize();
  const origin = pBase.clone().lerp(pTip, 0.7);
  blood.spawnSpray(origin, dir, Math.round(28 + bladeState.bloodCoat * 60), 5.5);
  fx.spawnBloodSpray(origin, dir, 14);
  for (let i = 0; i < 3; i++) {
    const t2 = 0.4 + i * 0.22;
    const at = pBase.clone().lerp(pTip, t2).addScaledVector(dir, 0.5 + i * 0.35);
    arena.spawnBloodStain(at.x, at.z, 0.45 + i * 0.2);
  }
  audio.playCloseDodgeWhoosh();
  bladeState.bloodCoat = Math.max(0, bladeState.bloodCoat - 0.72);
  showClashBanner(t('🩸 振血！刀身血污甩落', '🩸 CHIBURI — BLOOD FLUNG OFF'), '#ff9494');
}

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;

  if (mapMode) {
    if (e.code === 'Escape' && campUI.busy) {
      campUI.closeSheet();
      e.preventDefault();
      return;
    }
    if (e.code === 'Space') {
      worldMap.togglePause();
      e.preventDefault();
    }
    if (e.code === 'Digit1') worldMap.setSpeed(1);
    if (e.code === 'Digit2') worldMap.setSpeed(2);
    if (e.code === 'Digit3') worldMap.setSpeed(4);
    if (e.code === 'KeyM') toggleMapMode();
    return;
  }

  // Vow Modal Hotkeys [Z] / [C] / [V]
  if (awaitingVowChoice) {
    if (e.code === 'KeyR' || e.code === 'Enter' || e.code === 'Escape') closeChapterCard();
    return;
  }

  if (e.code === 'Digit1') equipWeapon('longsword');
  if (e.code === 'Digit2') equipWeapon('zweihander');
  if (e.code === 'Digit3') equipWeapon('uchigatana');
  if (e.code === 'Digit4') equipWeapon('pollaxe');
  if (e.code === 'Digit5') equipWeapon('falchion');
  if (e.code === 'Digit6') equipWeapon('spear');

  if (e.code === 'KeyF' && gameStarted) {
    toggleDuelLock();
  }

  if (e.code === 'KeyX') {
    toggleHalfSwording();
  }

  if (e.code === 'KeyG' && gameStarted) {
    chiburiFlick();
  }

  if (e.code === 'KeyM' && gameStarted) {
    toggleMapMode();
  }

  // [B] Muster a skirmish line — a first look at mass melee
  if (e.code === 'KeyB' && gameStarted && playerHp > 0) {
    crowd.spawnBattle(6, 10, playerPos, arena.arenaRadius);
    showClashBanner(
      t('⚔ 遭遇战 · 6名誓约兄弟 vs 10名敌军', '⚔ SKIRMISH · 6 OATH-BROTHERS vs 10 FOES'),
      '#ffd88a'
    );
    audio.playTelegraphCue(false);
  }

  // [H] shout a formation order at your own men
  if (e.code === 'KeyH' && gameStarted && playerHp > 0 && crowd.total > 0) {
    const o = crowd.cycleOrder();
    const info = ORDER_INFO[o];
    showClashBanner(t(`⚑ ${info.zh} · ${info.desc}`, `⚑ ${info.en}`), '#ffd88a');
  }

  if ((e.code === 'KeyE' || e.code === 'KeyQ') && gameStarted && playerHp > 0) {
    triggerBucklerAction();
  }

  if (e.code === 'KeyT') {
    chronosEnabled = !chronosEnabled;
    timeModeText.textContent = chronosEnabled
      ? t('CHRONOS 战术慢镜', 'CHRONOS TACTICAL')
      : t('REALTIME 1:1 实战', 'REALTIME 1:1');
    showClashBanner(
      chronosEnabled
        ? t('⏳ 开启 CHRONOS 战术慢镜', '⏳ CHRONOS SLOW-MO ON')
        : t('⚡ 切换 REALTIME 1:1 真实流速', '⚡ REALTIME 1:1 SPEED')
    );
  }

  if (e.code === 'KeyR' && gameStarted) {
    if (playerHp <= 0 || !summaryModal.classList.contains('hidden')) {
      summaryModal.classList.add('hidden');
      startNewRun(0);
    } else if (bladeState.isBroken) {
      restorePlayerBrokenSword();
      showClashBanner(t('🔥 断刃重铸完毕！', '🔥 BLADE REFORGED!'));
    } else if (enemy.phase === 'dead' && pendingWaveModalTimer > 0) {
      pendingWaveModalTimer = 0;
      openForgeVowModal();
    }
  }

  const dashCost = hasVow('viper_greaves') > 0 ? 8 : 16;
  if (e.code === 'Space' && gameStarted && dashCooldown <= 0 && playerStamina >= dashCost) {
    e.preventDefault();
    performFootworkDash(dashCost);
  }

  if (e.code === 'Tab') {
    e.preventDefault();
    toggleFeelLab();
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

function performFootworkDash(staminaCost: number): void {
  const forward = new THREE.Vector3(-Math.sin(playerYaw), 0, -Math.cos(playerYaw));
  const right = new THREE.Vector3(Math.cos(playerYaw), 0, -Math.sin(playerYaw));
  const dir = new THREE.Vector3();

  if (keys['KeyW']) dir.add(forward);
  if (keys['KeyS']) dir.sub(forward);
  if (keys['KeyD']) dir.add(right);
  if (keys['KeyA']) dir.sub(right);
  if (dir.lengthSq() < 0.01) {
    if (isCrouched || rmbHeld) dir.copy(forward);
    else dir.copy(forward).multiplyScalar(-1);
  }
  dir.normalize();

  const viperBoost = 1 + hasVow('viper_greaves') * 0.24;
  const dashPower = (isCrouched ? 9.6 : 8.8) * viperBoost;
  playerVel.addScaledVector(dir, dashPower);
  playerStamina = Math.max(0, playerStamina - staminaCost);
  dashCooldown = 0.40;
  dashMomentumTimer = 0.58;
  audio.playCloseDodgeWhoosh();
}

function startNewRun(startWaveIdx: number): void {
  chapterEnded = false;
  showChapterScene(encounter.sceneId);
  playerHp = 100;
  playerStamina = 100;
  playerHpFill.style.width = '100%';
  playerHpNum.textContent = '100';
  playerPos.set(0, 0, 3.8);
  playerVel.set(0, 0, 0);
  playerYaw = 0;
  pendingWaveModalTimer = 0;
  pendingDeathModalTimer = 0;
  awaitingVowChoice = false;
  vowModal.classList.add('hidden');
  summaryModal.classList.add('hidden');

  activeVows.clear();
  renderActiveVowPills();

  runStats.maxWave = startWaveIdx + 1;
  runStats.kills = 0;
  runStats.severedCount = 0;
  runStats.armorShattered = 0;
  runStats.maxStreak = 0;
  runStats.swordsBroken = 0;

  const keepHalf = bladeState.halfSwording;
  restorePlayerBrokenSword();
  bladeState = createBladeActuatorState(currentWeapon);
  bladeState.halfSwording = keepHalf;
  updatePlayerBladeHud();

  spawnWave(startWaveIdx, true);
  const isBoss = (currentWaveIndex + 1) % 5 === 0;
  showClashBanner(
    practiceMode
      ? t(
          '🪵 自由试剑场 · 左前方栎木桩可试劈砍、半剑与潜身刺',
          '🪵 PRACTICE ARENA · TEST SWINGS ON THE OAKEN PELL'
        )
      : isBoss
        ? t(`👑 终极领主降临 · ${enemy.archetype.titleZh}`, `👑 FINAL BOSS · ${enemy.archetype.titleEn}`)
        : t(`⚔ 第 ${currentWaveIndex + 1} 战 · ${enemy.archetype.titleZh}`, `⚔ WAVE ${currentWaveIndex + 1} · ${enemy.archetype.titleEn}`),
    isBoss ? '#ffd478' : '#ffe1a8'
  );
}

// --- Feel Tuning Lab & Modal Buttons ---
function toggleFeelLab(forceState?: boolean): void {
  const lab = document.getElementById('feel-lab') as HTMLElement;
  const willOpen = forceState !== undefined ? forceState : lab.classList.contains('hidden');
  lab.classList.toggle('hidden', !willOpen);
  if (willOpen && document.pointerLockElement) {
    try {
      document.exitPointerLock();
    } catch {
      // ignore
    }
  }
}

function bindSlider(
  id: string,
  valId: string,
  formatter: (v: number) => string,
  onChange: (v: number) => void
): void {
  const input = document.getElementById(id) as HTMLInputElement;
  const label = document.getElementById(valId) as HTMLElement;
  input.addEventListener('input', () => {
    const v = parseFloat(input.value);
    label.textContent = formatter(v);
    onChange(v);
  });
}

bindSlider('sl-torque', 'val-torque', (v) => v.toFixed(2), (v) => (feel.muscleTorqueScale = v));
bindSlider('sl-inertia', 'val-inertia', (v) => v.toFixed(2), (v) => (feel.inertiaWeightScale = v));
bindSlider('sl-brake', 'val-brake', (v) => v.toFixed(2), (v) => (feel.brakeEnvelopeSafety = v));
bindSlider('sl-carry', 'val-carry', (v) => v.toFixed(2), (v) => (feel.followThroughScale = v));
bindSlider('sl-sens', 'val-sens', (v) => v.toFixed(2), (v) => (feel.mouseSensitivity = v));
bindSlider('sl-chronos', 'val-chronos', (v) => `${v.toFixed(2)}x`, (v) => (feel.chronosMinScale = v));
bindSlider('sl-slowmo', 'val-slowmo', (v) => `${v.toFixed(2)}x`, (v) => (feel.clashSlowMoScale = v));
bindSlider('sl-break', 'val-break', (v) => v.toFixed(2), (v) => (feel.swordBreakRate = v));

document.querySelectorAll('.diff-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const el = btn as HTMLButtonElement;
    difficultyMult = parseFloat(el.dataset.diff || '1.15');
    document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('active'));
    el.classList.add('active');
    if (gameStarted && !practiceMode) {
      startNewRun(currentWaveIndex);
    }
  });
});

document.getElementById('btn-toggle-lab')?.addEventListener('click', () => toggleFeelLab());
document.getElementById('btn-close-lab')?.addEventListener('click', () => toggleFeelLab(false));

document.getElementById('btn-jump-boss')?.addEventListener('click', () => {
  practiceMode = false;
  duelLockEnabled = true;
  applyLanguageUI();
  toggleFeelLab(false);
  startNewRun(DUELIST_ROSTER.length - 1);
  requestSafePointerLock();
});

window.addEventListener(
  'keydown',
  (e) => {
    if (e.code === 'Escape' && cinematic.playing) {
      e.preventDefault();
      skipPrologue();
    }
    if (e.code === 'KeyN' && cinematic.playing) skipPrologue();
  },
  true
);
canvas.addEventListener('mousedown', () => {
  if (cinematic.playing) skipPrologue();
});

document.getElementById('btn-spawn-practice')?.addEventListener('click', () => {
  practiceMode = !practiceMode;
  enemy.root.visible = !practiceMode;
  enemy.trail.mesh.visible = !practiceMode;
  updateEnemyHud();
  showClashBanner(
    practiceMode
      ? t('🪵 已切换：自由木桩试剑', '🪵 PRACTICE MODE')
      : t('⚔ 已切换：无尽骑士死斗', '⚔ DUEL MODE')
  );
});

document.getElementById('btn-copy-params')?.addEventListener('click', () => {
  const payload = JSON.stringify(feel, null, 2);
  navigator.clipboard?.writeText(payload).catch(() => {});
  showClashBanner(t('📋 手感参数已复制到剪贴板！', '📋 FEEL PARAMS COPIED!'));
});

document.getElementById('btn-reset-params')?.addEventListener('click', () => {
  Object.assign(feel, DEFAULT_FEEL_PARAMS);
  (document.getElementById('sl-torque') as HTMLInputElement).value = '1.00';
  (document.getElementById('sl-inertia') as HTMLInputElement).value = '1.00';
  (document.getElementById('sl-brake') as HTMLInputElement).value = '0.80';
  (document.getElementById('sl-carry') as HTMLInputElement).value = '1.00';
  (document.getElementById('sl-sens') as HTMLInputElement).value = '1.00';
  (document.getElementById('sl-chronos') as HTMLInputElement).value = '0.30';
  (document.getElementById('sl-slowmo') as HTMLInputElement).value = '0.10';
  (document.getElementById('sl-break') as HTMLInputElement).value = '1.00';
  document.getElementById('val-torque')!.textContent = '1.00';
  document.getElementById('val-inertia')!.textContent = '1.00';
  document.getElementById('val-brake')!.textContent = '0.80';
  document.getElementById('val-carry')!.textContent = '1.00';
  document.getElementById('val-sens')!.textContent = '1.00';
  document.getElementById('val-chronos')!.textContent = '0.30x';
  document.getElementById('val-slowmo')!.textContent = '0.10x';
  document.getElementById('val-break')!.textContent = '1.00';
  showClashBanner(t('↺ 已恢复默认出厂手感', '↺ RESET TO DEFAULT FEEL'));
});

document.getElementById('btn-sum-retry')?.addEventListener('click', () => {
  summaryModal.classList.add('hidden');
  startNewRun(0);
  requestSafePointerLock();
});

document.getElementById('btn-sum-copy')?.addEventListener('click', () => {
  const shareText =
    `⚔️ IRON VOW (烬铁誓约) — BLOOD OATH CHRONICLE\n` +
    `👑 Wave Reached: ${currentWaveIndex + 1} | Knights Slain: ${runStats.kills}\n` +
    `💀 Decapitations & Limbs Severed: ${runStats.severedCount}\n` +
    `🛡 Armor Plates Shattered: ${runStats.armorShattered} | Swords Broken: ${runStats.swordsBroken}\n` +
    `✦ Peak Parry Streak: x${runStats.maxStreak} | Weapon: ${currentWeapon.nameEn}`;
  navigator.clipboard?.writeText(shareText).catch(() => {});
  showClashBanner(t('📋 荣耀战报已复制！可直接发给朋友或贴到社区', '📋 BATTLE CHRONICLE COPIED TO CLIPBOARD!'));
});

document.querySelectorAll('.weapon-slot').forEach((btn) => {
  btn.addEventListener('click', () => {
    const id = (btn as HTMLButtonElement).dataset.weapon as WeaponId;
    equipWeapon(id);
  });
});

// Start Overlay Buttons
document.getElementById('btn-start-duel')?.addEventListener('click', () => {
  audio.unlock();
  storyVoice.unlock();
  startPrologue();
});

document.getElementById('btn-start-boss')?.addEventListener('click', () => {
  audio.unlock();
  practiceMode = false;
  duelLockEnabled = true;
  gameStarted = true;
  encounter = {
    archetypeIndex: DUELIST_ROSTER.length - 1,
    chapter: 'ARCHIVE',
    title: 'THE ASHEN COLOSSUS',
    slainLine: 'The giant kneels. Nothing is settled.',
    sceneId: null,
    next: null,
  };
  titleOverlay.classList.add('hidden');
  applyLanguageUI();
  startNewRun(0);
  showClashBanner(t('档案决斗 · 灰烬巨像', 'ARCHIVE DUEL · THE ASHEN COLOSSUS'), '#ffd478');
  requestSafePointerLock();
});

document.getElementById('btn-start-pell')?.addEventListener('click', () => {
  audio.unlock();
  encounter = FIRST_CHAPTER;
  practiceMode = true;
  gameStarted = true;
  titleOverlay.classList.add('hidden');
  applyLanguageUI();
  startNewRun(0);
  requestSafePointerLock();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  post.setSize(window.innerWidth, window.innerHeight);
  worldMap.resize();
});

// --- World-Space Sword & Buckler Pose + Swept Combat Solver ---
const pBase = new THREE.Vector3();
const pTip = new THREE.Vector3();
const pMid = new THREE.Vector3();
const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpUp = new THREE.Vector3(0, 1, 0);
const tmpClashPt = new THREE.Vector3();
const tmpSparkDir = new THREE.Vector3();
const tmpTipDir = new THREE.Vector3();
const tmpEdgeDir = new THREE.Vector3();
const tmpFlatDir = new THREE.Vector3();
const tmpSwordBasis = new THREE.Matrix4();
const tmpLockProj = new THREE.Vector3();
const tmpTelegraphQ = new THREE.Quaternion();
const tmpTelegraphYawQ = new THREE.Quaternion();
const tmpUpAxis = new THREE.Vector3(0, 1, 0);
const tmpTelegraphEuler = new THREE.Euler();

function updateFirstPersonSwordTransform(): void {
  camera.position.set(playerPos.x, playerEyeHeight, playerPos.z);
  if (cineDolly > 0.002) {
    // Cinematic push-in toward the kill — the executed enemy fills the frame.
    camera.position.x -= Math.sin(playerYaw) * cineDolly;
    camera.position.z -= Math.cos(playerYaw) * cineDolly;
    camera.position.y += cineDolly * 0.06;
  }

  const shakeX = (Math.random() - 0.5) * cameraShake * 0.045;
  const shakeY = (Math.random() - 0.5) * cameraShake * 0.045;

  camera.rotation.order = 'YXZ';
  camera.rotation.y = playerYaw + shakeX;
  camera.rotation.x = THREE.MathUtils.clamp(
    bladeState.pos.y * 0.068 - (STAND_EYE_HEIGHT - playerEyeHeight) * 0.06 + shakeY,
    -0.38,
    0.38
  );
  // Body-weight camera: the blade's own momentum drags the horizon a little
  camera.rotation.z = cameraRoll + swingCamRoll;

  const targetFov = 64 + fovPunch;
  if (Math.abs(camera.fov - targetFov) > 0.02) {
    camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 0.22);
    camera.updateProjectionMatrix();
  }

  fpRoot.position.copy(camera.position);
  fpRoot.quaternion.copy(camera.quaternion);

  // Half-Swording slides left armored gauntlet onto the middle of the steel blade!
  const halfBlend = bladeState.halfSwording ? 1 : 0;
  leftHandMesh.position.y = THREE.MathUtils.lerp(
    leftHandMesh.position.y,
    halfBlend ? 0.36 : -0.155,
    0.22
  );
  leftHandMesh.position.z = THREE.MathUtils.lerp(
    leftHandMesh.position.z,
    halfBlend ? 0.014 : 0.008,
    0.22
  );

  // Animate Off-Hand Iron Buckler [E] punching forward into center guard!
  const bArc = Math.sin(bucklerAnim * Math.PI);
  bucklerGroup.visible = !bladeState.halfSwording || bucklerAnim > 0.02;
  bucklerGroup.position.set(
    THREE.MathUtils.lerp(-0.37, -0.06, bArc),
    THREE.MathUtils.lerp(-0.31, -0.09, bArc),
    THREE.MathUtils.lerp(-0.42, -0.76, bArc)
  );
  bucklerGroup.rotation.set(
    THREE.MathUtils.lerp(0.32, 0.02, bArc),
    THREE.MathUtils.lerp(0.58, 0.08, bArc),
    0
  );

  const halbschwertReachBonus = bladeState.halfSwording && hasVow('halbschwert_master') > 0 ? 0.14 : 0;
  const thrustReach = (bladeState.halfSwording ? 0.54 : 0.44) + halbschwertReachBonus;
  const bashArc = Math.sin(pommelBashAnim * Math.PI);
  const thrustZ = -0.52 - bladeState.thrustPos * thrustReach - bashArc * 0.40;
  const handOffsetX = (bladeState.halfSwording ? 0.09 : 0.18) + bladeState.pos.x * 0.34;
  const handOffsetY =
    (bladeState.halfSwording ? -0.24 : -0.30) + bladeState.pos.y * 0.26 + bashArc * 0.08;

  swordPivot.position.set(handOffsetX, handOffsetY, thrustZ);

  // Orthonormal forward-striking blade orientation in camera space (-Z is forward toward enemy!)
  const swingSpanX = bladeState.halfSwording ? 0.66 : 0.94;
  const swingSpanY = bladeState.halfSwording ? 0.64 : 0.88;
  tmpTipDir
    .set(
      bladeState.pos.x * swingSpanX - (bladeState.halfSwording ? 0.10 : 0),
      0.24 + bladeState.pos.y * swingSpanY + bashArc * 0.32,
      -(0.88 + bladeState.thrustPos * 1.18)
    )
    .normalize();

  tmpEdgeDir.set(Math.cos(bladeState.edgeRoll), Math.sin(bladeState.edgeRoll), 0);
  tmpEdgeDir.addScaledVector(tmpTipDir, -tmpEdgeDir.dot(tmpTipDir));
  if (tmpEdgeDir.lengthSq() < 1e-5) {
    tmpEdgeDir.set(1, 0, 0).addScaledVector(tmpTipDir, -tmpTipDir.x);
  }
  tmpEdgeDir.normalize();

  tmpFlatDir.crossVectors(tmpEdgeDir, tmpTipDir).normalize();
  tmpSwordBasis.makeBasis(tmpEdgeDir, tmpTipDir, tmpFlatDir);
  swordPivot.quaternion.setFromRotationMatrix(tmpSwordBasis);

  (playerWeaponRig.bloodOverlay.material as THREE.MeshStandardMaterial).opacity =
    bladeState.bloodCoat * 0.86;

  fpRoot.updateMatrixWorld(true);

  const activeLen = bladeState.isBroken
    ? playerWeaponRig.fractureLocalY
    : currentWeapon.bladeLength;
  pBase.set(0, 0, 0).applyMatrix4(playerWeaponRig.root.matrixWorld);
  pTip.set(0, activeLen, 0).applyMatrix4(playerWeaponRig.root.matrixWorld);
  pMid.lerpVectors(pBase, pTip, 0.55);
}

function updateLockDiamondProjection(): void {
  const activelyLocked =
    gameStarted && duelLockEnabled && !practiceMode && enemy.phase !== 'dead';
  if (!activelyLocked) {
    lockDiamond.classList.add('hidden');
    return;
  }

  const zones = enemy.getHitZonesWorld();
  tmpLockProj.copy(zones.chestBottom).lerp(zones.chestTop, 0.58);
  tmpLockProj.project(camera);

  if (tmpLockProj.z > 1) {
    lockDiamond.classList.add('hidden');
    return;
  }

  const sx = (tmpLockProj.x * 0.5 + 0.5) * window.innerWidth;
  const sy = (-tmpLockProj.y * 0.5 + 0.5) * window.innerHeight;
  lockDiamond.style.left = `${sx.toFixed(1)}px`;
  lockDiamond.style.top = `${sy.toFixed(1)}px`;
  lockDiamond.classList.remove('hidden');
  lockDiamond.classList.toggle(
    'riposte-ready',
    riposteBonusTimer > 0 || enemy.phase === 'staggered'
  );
}

// ==================== v0.4 DUEL MIND (player side) ====================

/**
 * Tracks how the player actually fights. Wild spam raises recklessness -> the AI
 * starts baiting and reading you; whiffing a full-commit swing leaves you open.
 */
function tickPlayerMind(simDt: number): void {
  playerCommitTimer = Math.max(0, playerCommitTimer - simDt);
  whiffPulse = Math.max(0, whiffPulse - simDt * 2.4);

  const tipSpd = bladeState.tipSpeed;

  if (tipSpd > 6.4) {
    if (!swingTracking) {
      swingTracking = true;
      swingPeakSpeed = 0;
      swingDidHit = false;
      playerRecklessness = Math.min(1, playerRecklessness + 0.14);
      enemy.notifyPlayerAttack(bladeState.pos.x >= 0 ? 1 : -1, Math.hypot(
        enemy.position.x - playerPos.x,
        enemy.position.z - playerPos.z
      ));
    }
    swingPeakSpeed = Math.max(swingPeakSpeed, tipSpd);
    lastAttackSide = bladeState.pos.x >= 0 ? 1 : -1;
    playerRecklessness = Math.min(1, playerRecklessness + simDt * 0.42);
  } else if (swingTracking && tipSpd < 2.5) {
    swingTracking = false;
    if (!swingDidHit && swingPeakSpeed > 7.4) {
      playerCommitTimer = 0.44;
      playerRecklessness = Math.min(1, playerRecklessness + 0.24);
      whiffPulse = 1;
      enemy.notifyPlayerWhiff();
      showClashBanner(
        t('⚠ 挥空露破绽！敌方已抓住机会反斩！', '⚠ WHIFF · YOU ARE WIDE OPEN — COUNTER INCOMING!'),
        '#ffb26a'
      );
    }
  } else if (!swingTracking) {
    playerRecklessness = Math.max(0, playerRecklessness - simDt * 0.40);
  }

  guardUp = !swingTracking && tipSpd < 2.6 && Math.abs(bladeState.pos.x) < 0.62;
  doc_recklessness_fill.style.width = `${(playerRecklessness * 100).toFixed(0)}%`;
  doc_recklessness_fill.style.background =
    playerRecklessness > 0.66
      ? 'linear-gradient(90deg,#ff7a2f,#ff2d1a)'
      : 'linear-gradient(90deg,#6fa8d6,#a8cbe8)';
  doc_recklessness_tag.textContent =
    playerRecklessness > 0.66
      ? t('疯狗式乱砍', 'RECKLESS')
      : playerRecklessness > 0.32
        ? t('节奏紊乱', 'LOOSE')
        : t('沉着', 'COMPOSED');
  doc_recklessness_tag.style.color =
    playerRecklessness > 0.66 ? '#ff8a5c' : '#a8cbe8';
}

/** 3D cut-line forecast + centre parry prompt: you can SEE the parry moment coming. */
function updateDuelTelegraph(rawDt: number): void {
  const cue = doc_parryCue;
  if (practiceMode || !gameStarted || enemy.phase === 'dead' || playerHp <= 0) {
    telegraphArc.visible = false;
    cue.style.opacity = '0';
    telegraphCueRatio = -1;
    return;
  }

  const tg = enemy.getTelegraph();

  if (enemy.phase === 'swing') {
    telegraphArcMat.opacity = Math.max(0, telegraphArcMat.opacity - rawDt * 5.5);
    if (telegraphArcMat.opacity <= 0.01) telegraphArc.visible = false;
    cue.style.opacity = '0';
  } else if (tg.active) {
    const r = THREE.MathUtils.clamp(tg.ratio, 0, 1);
    const dx = playerPos.x - enemy.position.x;
    const dz = playerPos.z - enemy.position.z;
    const yaw = Math.atan2(dx, dz) + Math.PI;
    const reach = enemy.getActiveBladeLength() + 0.42;
    const s = reach / 1.85;

    telegraphArc.visible = true;
    telegraphArc.position.set(
      enemy.position.x,
      1.08 * enemy.archetype.scale,
      enemy.position.z
    );
    telegraphArc.scale.set(s, s, s);
    tmpTelegraphEuler.set(-Math.PI / 2, 0, 0);
    tmpTelegraphQ.setFromEuler(tmpTelegraphEuler);
    tmpTelegraphYawQ.setFromAxisAngle(tmpUpAxis, yaw);
    telegraphArc.quaternion.copy(tmpTelegraphQ).premultiply(tmpTelegraphYawQ);
    telegraphArcMat.color.setHex(
      tg.crushing ? 0xff2a1c : r > 0.72 ? 0xff6a2a : 0xffb058
    );
    telegraphArcMat.opacity = 0.08 + r * r * 0.42;

    // Parry prompt: ring collapses onto the exact active-parry moment.
    const showCue = r > 0.24;
    cue.style.opacity = showCue ? String(0.35 + r * 0.65) : '0';
    const scale = 1.75 - r * 0.95;
    cue.style.transform = `translate(-50%,-50%) scale(${scale.toFixed(3)})`;
    const perfect = r > 0.80;
    cue.classList.toggle('perfect', perfect);
    doc_parryCueText.textContent = perfect
      ? t('⚡ 现在弹反！', '⚡ PARRY NOW!')
      : tg.crushing
        ? t('⚠ 重劈 · 铁拳盾 [E]', '⚠ CRUSH · [E] BUCKLER')
        : t('迎刃弹反', 'PARRY');
    parryCueShown = 1;

    if (telegraphCueRatio < 0.7 && r >= 0.7) {
      telegraphCueRatio = r;
      audio.playTelegraphCue(tg.crushing);
    }
  } else {
    telegraphArc.visible = false;
    if (parryCueShown === 1) {
      cue.style.opacity = '0';
      parryCueShown = 0;
    }
    telegraphCueRatio = -1;
  }
}

/** 距离 (Mensur) readout — the single most important skill in real swordplay. */
function updateMeasureHud(): void {
  if (!gameStarted || practiceMode || enemy.phase === 'dead' || playerHp <= 0) {
    measureStateEl.textContent = t('—', '—');
    return;
  }
  const dist = Math.hypot(enemy.position.x - playerPos.x, enemy.position.z - playerPos.z);
  const reach = currentWeapon.bladeLength + 0.42;
  const enemyReach = enemy.getActiveBladeLength() + 0.5;

  let label = '';
  let hint = '';
  let color = '#9ec8ef';
  if (dist > reach + 0.75) {
    label = t('远距', 'WIDE');
    hint = t('双方都打不到 · 可回气', 'BOTH OUT OF MEASURE · BREATHE');
  } else if (dist > reach) {
    label = t('中距', 'MEASURE');
    hint = t('你的剑刚好够到 · 出手即中', 'EXACTLY YOUR MEASURE · STRIKE NOW');
    color = '#ffe1a8';
  } else if (dist < enemyReach) {
    label = t('贴身', 'CLOSE');
    hint = t('敌刃也够到你 · 用 [E] 拳盾/下蹲', 'HIS BLADE REACHES TOO · [E] BUCKLER');
    color = '#ff9482';
  } else {
    label = t('内线', 'INSIDE');
    hint = t('可半剑 [X] 或右键刺下盘', 'HALF-SWORD [X] OR RMB LOW PIERCE');
    color = '#a8e6c8';
  }
  measureStateEl.textContent = label;
  measureStateEl.style.color = color;
  measureHintEl.textContent = hint;
}

function selectHitArmorZone(
  hitPoint: THREE.Vector3,
  zones: ReturnType<EnemyDuelist['getHitZonesWorld']>
): {
  key: ArmorZoneId;
  exposedMult: number;
} {
  const dHead = hitPoint.distanceTo(zones.headCenter);
  const dRPaul = hitPoint.distanceTo(zones.rightShoulderCenter);
  const dLPaul = hitPoint.distanceTo(zones.leftShoulderCenter);
  const chestMid = zones.chestBottom.clone().lerp(zones.chestTop, 0.5);
  const dTorso = hitPoint.distanceTo(chestMid);

  if (dHead <= zones.headRadius * 1.6 && dHead <= dRPaul && dHead <= dLPaul) {
    return { key: 'helm', exposedMult: 1.44 };
  }
  if (dRPaul < dTorso && dRPaul < dLPaul && dRPaul < zones.shoulderRadius * 1.85) {
    return { key: 'rightPauldron', exposedMult: 1.12 };
  }
  if (dLPaul < dTorso && dLPaul < zones.shoulderRadius * 1.85) {
    return { key: 'leftPauldron', exposedMult: 1.08 };
  }
  return { key: 'cuirass', exposedMult: 1.18 };
}

function resolveCombatInteractions(simDt: number): void {
  clashCooldown = Math.max(0, clashCooldown - simDt);
  pellHitCooldown = Math.max(0, pellHitCooldown - simDt);
  enemyBodyHitCooldown = Math.max(0, enemyBodyHitCooldown - simDt);
  playerHitInvuln = Math.max(0, playerHitInvuln - simDt);
  chiburiCooldown = Math.max(0, chiburiCooldown - simDt);

  const tipSpeed = bladeState.tipSpeed;
  const kineticEnergy = bladeState.kineticEnergy;

  // --- 0. Chiburi Blood-Fling (`振血拭刃`) ---
  if (
    bladeState.bloodCoat > 0.26 &&
    tipSpeed > 9.2 &&
    clashCooldown <= 0 &&
    enemyBodyHitCooldown <= 0 &&
    chiburiCooldown <= 0
  ) {
    chiburiCooldown = 0.22;
    const flingDir = new THREE.Vector3(bladeState.vel.x, bladeState.vel.y, -0.45).normalize();
    fx.spawnBloodSpray(pTip, flingDir, 14);
    arena.spawnBloodStain(
      pTip.x + flingDir.x * 0.65,
      pTip.z + flingDir.z * 0.65,
      0.55 + bladeState.bloodCoat * 0.45
    );
    const wasHeavyBlood = bladeState.bloodCoat > 0.65;
    bladeState.bloodCoat = Math.max(0, bladeState.bloodCoat - 0.55);
    if (wasHeavyBlood) {
      showClashBanner(t('🩸 振血拭刃 · 寒锋重现', '🩸 CHIBURI BLOOD-FLING'), '#ff9e9e');
    }
  }

  // --- 1. Practice Heavy Oak Pell Impact ---
  const pellSeg = closestSegmentPair3D(
    pBase,
    pTip,
    arena.pell.baseSegmentBottom,
    arena.pell.baseSegmentTop
  );
  if (pellSeg.distance < 0.24 && tipSpeed > 3.2 && pellHitCooldown <= 0) {
    pellHitCooldown = 0.22;
    const hitPt = new THREE.Vector3(pellSeg.midpoint.x, pellSeg.midpoint.y, pellSeg.midpoint.z);
    fx.spawnSteelSparks(hitPt, new THREE.Vector3(0, 0.5, 1), 12, 0.75);
    audio.playBodyImpact(false, tipSpeed > 7.5);
    arena.pell.velX += bladeState.vel.x * 0.45;
    arena.pell.velZ -= 1.6;
    applyBladeClashImpulse(
      bladeState,
      -Math.sign(bladeState.vel.x || 1),
      -Math.sign(bladeState.vel.y || 1),
      2.6,
      0.14
    );
    cameraShake = Math.min(0.45, cameraShake + 0.16);
    showClashBanner(
      t(
        `🪵 命中栎木桩 · 剑尖 ${tipSpeed.toFixed(1)}m/s · 动能 ${kineticEnergy.toFixed(0)}J`,
        `🪵 PELL HIT · TIP ${tipSpeed.toFixed(1)}m/s · KE ${kineticEnergy.toFixed(0)}J`
      )
    );
  }

  if (practiceMode || enemy.phase === 'dead') return;

  // --- 1.5 Active [E] Buckler Parry Window Catching Incoming Swing! ---
  if (bucklerParryWindow > 0 && enemy.phase === 'swing' && !enemy.armSevered) {
    const dist = Math.hypot(enemy.position.x - playerPos.x, enemy.position.z - playerPos.z);
    if (dist < 2.48) {
      executeBucklerFlashParry();
      return;
    }
  }

  // --- 2. Swept Blade-vs-Blade Physical Parry & Sword Fracture ---
  if (clashCooldown <= 0 && !enemy.armSevered) {
    const nowHit = closestSegmentPair3D(pBase, pTip, enemy.hiltWorld, enemy.tipWorld);
    const midPBase = hasPrevPositions ? prevPlayerBase.clone().lerp(pBase, 0.5) : pBase;
    const midPTip = hasPrevPositions ? prevPlayerTip.clone().lerp(pTip, 0.5) : pTip;
    const midEBase = enemy.prevHiltWorld.clone().lerp(enemy.hiltWorld, 0.5);
    const midETip = enemy.prevTipWorld.clone().lerp(enemy.tipWorld, 0.5);
    const sweptHit = closestSegmentPair3D(midPBase, midPTip, midEBase, midETip);

    const bestHit = sweptHit.distance < nowHit.distance ? sweptHit : nowHit;
    // Slightly fatter parry volume while he is committed to a cut: readable parries,
    // never a "my blade went right through his" moment.
    const collisionRadius =
      (bladeState.halfSwording ? 0.172 : 0.15) + (enemy.phase === 'swing' ? 0.05 : 0);

    if (bestHit.distance < collisionRadius && (enemy.phase === 'swing' || tipSpeed > 3.2)) {
      clashCooldown = 0.19;
      tmpClashPt.set(bestHit.midpoint.x, bestHit.midpoint.y, bestHit.midpoint.z);

      const enemySwingSpeed = enemy.bladeState.tipSpeed;
      const relativeSpeed = tipSpeed + enemySwingSpeed;
      const forteThreshold = bladeState.halfSwording ? 0.68 : 0.54;
      const playerForteAdvantage = bestHit.sA < forteThreshold ? 1.28 : 0.88;
      const activeParry = tipSpeed > 3.4 && enemy.phase === 'swing';

      // ===== ENEMY STOP-CUT (Absetzen): he beat your cut aside and is already countering =====
      if (enemy.isStopCutting && !activeParry) {
        clashCooldown = 0.26;
        parryStreak = 0;
        updateStreakHud();
        playerStamina = Math.max(0, playerStamina - 24);
        playerRecklessness = Math.min(1, playerRecklessness + 0.26);
        arena.clashFlashLight.position.copy(tmpClashPt);
        arena.clashFlashLight.intensity = 24;
        fx.spawnSteelSparks(tmpClashPt, new THREE.Vector3(0, 0.6, 1), 26, 1.0);
        fx.spawnClashRing(tmpClashPt, false);
        audio.playSteelClash(currentWeapon.ringFreqHz, 1.15, false, 0);
        applyBladeClashImpulse(
          bladeState,
          bladeState.pos.x >= 0 ? 1 : -1,
          -0.9,
          8.4,
          0.5
        );
        playerVel.z += 3.4;
        cameraShake = 0.55;
        enemy.isStopCutting = false;
        enemy.forceRiposte();
        showClashBanner(
          t(
            '🧠 他截住了你的刀！ABSCHETZEN 反斩已出手——立刻回防！',
            '🧠 YOUR CUT WAS BEATEN ASIDE! ABSETZEN — RECOVER NOW!'
          ),
          '#ff8a5c'
        );
        return;
      }

      arena.clashFlashLight.position.copy(tmpClashPt);
      arena.clashFlashLight.intensity = activeParry ? 38 : 20;

      // --- GUARD CRUSH CHECK ---
      if (
        !activeParry &&
        enemy.phase === 'swing' &&
        (enemy.currentSwingIsCrushing || playerStamina < 12)
      ) {
        playerStamina = 0;
        parryStreak = 0;
        updateStreakHud();
        const chipDmg = enemy.currentSwingIsCrushing ? 18 : 11;
        playerHp = Math.max(0, playerHp - chipDmg);
        playerHpFill.style.width = `${playerHp}%`;
        playerHpNum.textContent = `${Math.round(playerHp)}`;

        audio.playArmorShatter();
        fx.spawnSteelSparks(tmpClashPt, new THREE.Vector3(0, 0.7, 1), 30, 1.25);
        fx.spawnClashRing(tmpClashPt, true);
        triggerScreenFlash('hurt-flash');
        cameraShake = 0.72;
        applyBladeClashImpulse(
          bladeState,
          bladeState.pos.x >= 0 ? 1 : -1,
          -0.8,
          7.5,
          0.45
        );
        playerVel.z += 5.0;

        showClashBanner(
          t(
            '💀 破防崩架！红光重劈请主动挥剑弹反或按 [E] 铁拳盾！',
            '💀 GUARD CRUSHED! ACTIVE PARRY OR [E] BUCKLER!'
          ),
          '#ff6e59'
        );
        checkPlayerDeath();
        return;
      }

      const clashIntensity = THREE.MathUtils.clamp(relativeSpeed / 14.5, 0.35, 1.5);
      const zones = enemy.getHitZonesWorld();
      tmpSparkDir
        .subVectors(tmpClashPt, zones.chestTop)
        .normalize()
        .addScaledVector(tmpUp, 0.48)
        .normalize();

      if (activeParry) {
        parryStreak += 1;
        parryStreakDecayTimer = 6.5;
        playerStamina = Math.min(100, playerStamina + 28);
        riposteBonusTimer = Math.max(riposteBonusTimer, 1.0);
        if (hasVow('executioner_zeal') > 0 && !bladeState.isBroken) {
          bladeState.durability = Math.min(
            currentWeapon.maxDurability,
            bladeState.durability + currentWeapon.maxDurability * 0.25
          );
        }
      }
      updateStreakHud();

      fx.spawnSteelSparks(
        tmpClashPt,
        tmpSparkDir,
        activeParry ? 38 + parryStreak * 6 : 20,
        activeParry ? 1.25 : 0.9
      );
      fx.spawnClashRing(tmpClashPt, activeParry);
      audio.playSteelClash(currentWeapon.ringFreqHz, clashIntensity, activeParry, parryStreak);

      const reboundSignX = bladeState.vel.x !== 0 ? -Math.sign(bladeState.vel.x) : 1;
      const reboundSignY = bladeState.vel.y !== 0 ? -Math.sign(bladeState.vel.y) : 1;
      applyBladeClashImpulse(
        bladeState,
        reboundSignX,
        reboundSignY,
        activeParry ? 4.0 : 5.8,
        activeParry ? 0.15 : 0.28
      );

      const anvilMult = 1 + hasVow('anvil_breaker') * 0.45;
      const crushBonus = enemy.currentSwingIsCrushing ? 1.45 : 1.0;
      const enemyBladeDmg =
        (activeParry ? 25 : 9) *
        currentWeapon.breakPower *
        playerForteAdvantage *
        crushBonus *
        anvilMult *
        (1 + Math.min(0.5, parryStreak * 0.1)) *
        feel.swordBreakRate;
      const myBladeDmg =
        (activeParry ? 4.2 : 13.0) *
        (bestHit.sA > 0.7 ? 1.38 : 0.72) *
        feel.swordBreakRate;

      if (!enemy.bladeState.isBroken) {
        enemy.bladeState.durability -= enemyBladeDmg;
      }
      if (!bladeState.isBroken) {
        bladeState.durability -= myBladeDmg;
      }

      if (enemy.bladeState.durability <= 0 && !enemy.bladeState.isBroken) {
        runStats.swordsBroken++;
        const snap = enemy.shatterSword();
        if (snap) {
          fx.spawnSeveredBlade(snap.shardGroup, snap.worldPos, snap.worldQuat, tmpSparkDir);
        }
        enemy.receiveActiveParry(-reboundSignX, 0.5, 99);
        audio.playSwordBreak(enemy.weaponSpec.ringFreqHz);
        triggerScreenFlash('parry-flash');
        triggerImpactSlowMo(0.58, feel.clashSlowMoScale * 0.75, 0.06);
        cameraShake = 0.76;
        showClashBanner(
          t('💥 迎刃断剑 · SHATTERED ENEMY STEEL!', '💥 SHATTERED ENEMY BLADE!'),
          '#ffe699'
        );
      } else if (bladeState.durability <= 0 && !bladeState.isBroken) {
        bladeState.isBroken = true;
        bladeState.durability = 0;
        const wPos = new THREE.Vector3();
        const wQuat = new THREE.Quaternion();
        playerWeaponRig.upperBladeGroup.getWorldPosition(wPos);
        playerWeaponRig.upperBladeGroup.getWorldQuaternion(wQuat);
        playerWeaponRig.upperBladeGroup.visible = false;
        playerWeaponRig.fractureCap.visible = true;
        fx.spawnSeveredBlade(
          playerWeaponRig.createSeveredShard(),
          wPos,
          wQuat,
          new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.8, -1).normalize()
        );
        audio.playSwordBreak(currentWeapon.ringFreqHz);
        triggerImpactSlowMo(0.45, feel.clashSlowMoScale, 0.05);
        cameraShake = 0.65;
        showClashBanner(
          t('⚠ 我方剑刃崩断！用残剑死战或按 [R] 重铸！', '⚠ BLADE BROKEN! PRESS [R] TO REFORGE!'),
          '#ff9b7a'
        );
      } else if (activeParry) {
        const poiseDmg =
          (0.85 + 0.35 * currentWeapon.breakPower) *
          playerForteAdvantage *
          (parryStreak >= 2 ? 1.35 : 1.0);
        const fullyStaggered = enemy.receiveActiveParry(-reboundSignX, 0.45, poiseDmg);
        triggerScreenFlash('parry-flash');
        triggerImpactSlowMo(0.28, feel.clashSlowMoScale, currentWeapon.hitstopBase * 0.6);
        cameraShake = 0.46;
        fovPunch = 4.2;
        cameraRoll = reboundSignX * 0.036;
        showClashBanner(
          fullyStaggered
            ? parryStreak >= 2
              ? t(
                  `✦ 连环真弹反 x${parryStreak} · 破势硬直！(+28体力)`,
                  `✦ PARRY STREAK x${parryStreak} · STAGGERED! (+28 STAM)`
                )
              : t('✦ 迎刃真弹反 · ACTIVE PARRY! (+28体力)', '✦ ACTIVE PARRY! (+28 STAMINA)')
            : t(
                '⚡ 弹开首击！领主霸体未破，准备连续弹反下一刀！',
                '⚡ PARRIED! BOSS POISE HELD — PARRY THE FOLLOW-UP!'
              ),
          '#ffe699'
        );
      } else {
        enemy.receiveActiveParry(-reboundSignX, 0.3, 0.45);
        playerStamina = Math.max(0, playerStamina - 14);
        cameraShake = 0.26;
        showClashBanner(
          t('🛡 剑身格挡 (-14体力 · 迎刃挥砍或按[E]拳盾回体破势)', '🛡 PASSIVE BLOCK (-14 STAM)')
        );
      }

      updateEnemyHud();
      updatePlayerBladeHud();
      return;
    }
  }

  const zones = enemy.getHitZonesWorld();

  // --- 3. Player Blade Hitting Enemy (Groin Pierce + 4-Zone Armor + 3D Decapitation & Arm Sever!) ---
  if (
    (tipSpeed > 3.5 || bladeState.thrustPos > 0.30) &&
    enemyBodyHitCooldown <= 0 &&
    enemy.invulnTimer <= 0
  ) {
    const riposteMult = riposteBonusTimer > 0 ? 1.52 : 1.0;
    const halbschwertGlobalBonus = 1 + hasVow('halbschwert_master') * 0.20;
    const thirstStacks = hasVow('bloodthirsty_edge');

    // 3A. EMERGENT TECHNIQUE: Crouch-Lunge Thrust (`🐍 潜身破隙刺`)
    const distToGroinGap = pTip.distanceTo(zones.groinGapCenter);
    if (
      (isCrouched || pTip.y < 1.04) &&
      (bladeState.thrustPos > 0.25 || rmbHeld || tipSpeed > 5.0) &&
      distToGroinGap < zones.groinGapRadius + 0.24
    ) {
      enemyBodyHitCooldown = 0.30;
      swingDidHit = true;
      const dashBonus = dashMomentumTimer > 0 ? 1.26 : 1.0;
      const viperBonus = 1 + hasVow('viper_greaves') * 0.35;
      const rawViperDmg =
        (42 + Math.min(28, kineticEnergy * 0.78)) *
        dashBonus *
        viperBonus *
        riposteMult *
        halbschwertGlobalBonus;
      const cappedDmg = Math.min(enemy.maxHp * 0.40, rawViperDmg);
      riposteBonusTimer = 0;

      const cutDir = new THREE.Vector3().subVectors(zones.groinGapCenter, pBase).normalize();
      const killed = enemy.applyHitRecoil(cappedDmg, cutDir, true);

      if (thirstStacks > 0) {
        playerHp = Math.min(100, playerHp + 9 * thirstStacks);
        playerHpFill.style.width = `${playerHp}%`;
        playerHpNum.textContent = `${Math.round(playerHp)}`;
      }

      bladeState.bloodCoat = Math.min(1, bladeState.bloodCoat + 0.55);
      fx.spawnBloodSpray(zones.groinGapCenter, cutDir, 26);
      arena.spawnBloodStain(enemy.position.x, enemy.position.z, 0.95);
      audio.playBodyImpact(false, true);
      triggerImpactSlowMo(0.24, feel.clashSlowMoScale * 1.1, 0.032);
      cameraShake = 0.38;

      showClashBanner(
        t(
          `🐍 潜身破隙刺！绕过板甲直穿下盘动脉 -${Math.round(cappedDmg)}`,
          `🐍 VIPER LOW PIERCE! BYPASSED ARMOR -${Math.round(cappedDmg)}`
        ),
        '#ff9980'
      );
      if (killed) onEnemySlain(false, cutDir);
      updateEnemyHud();
      return;
    }

    // 3B. Swept 3D Capsule Check against Upper Body & Head
    const bodySeg = closestSegmentPair3D(pBase, pTip, zones.chestBottom, zones.headCenter);
    if (bodySeg.distance < zones.chestRadius + 0.08) {
      enemyBodyHitCooldown = 0.27;
      swingDidHit = true;
      const isThrust = bladeState.thrustPos > 0.30 || rmbHeld;
      const hitPoint = new THREE.Vector3(bodySeg.pointB.x, bodySeg.pointB.y, bodySeg.pointB.z);

      const { key: zoneKey, exposedMult } = selectHitArmorZone(hitPoint, zones);
      const zone = enemy.armor[zoneKey];

      const sweetFactor =
        1.0 - Math.min(0.32, Math.abs(bodySeg.sA - currentWeapon.sweetSpot) * 0.55);
      const dashMult = dashMomentumTimer > 0 ? 1.24 : 1.0;
      const counterMult = enemy.phase === 'staggered' ? 1.28 : 1.0;
      const brokenSwordPenalty = bladeState.isBroken ? 0.48 : 1.0;

      const composureMult = 1 - playerRecklessness * 0.22;
      const baseStrikePower =
        (18 + Math.min(44, kineticEnergy * 0.92 * currentWeapon.cleaveMultiplier * sweetFactor)) *
        composureMult *
        dashMult *
        counterMult *
        riposteMult *
        halbschwertGlobalBonus *
        brokenSwordPenalty;
      const hadRiposte = riposteBonusTimer > 0;
      riposteBonusTimer = 0;

      const cutDir = new THREE.Vector3(bladeState.vel.x, bladeState.vel.y, -0.55).normalize();

      if (!zone.broken && zone.hp > 0) {
        // --- STRIKING SOLID MEDIEVAL PLATE ARMOR ---
        const halfSwordArmorMult = bladeState.halfSwording && isThrust ? 1.85 : 1.0;
        const anvilMult = 1 + hasVow('anvil_breaker') * 0.45;
        const armorCrushFactor =
          (0.55 + currentWeapon.armorPiercing * 1.35) * halfSwordArmorMult * anvilMult;
        const armorDamage = baseStrikePower * armorCrushFactor;
        zone.hp -= armorDamage;

        const halbschwertPierceBleed =
          bladeState.halfSwording && isThrust && hasVow('halbschwert_master') > 0 ? 0.42 : 0;
        const bleedRatio = Math.max(
          halbschwertPierceBleed,
          currentWeaponId === 'pollaxe'
            ? 0.20
            : bladeState.halfSwording && isThrust
              ? 0.26
              : currentWeaponId === 'zweihander'
                ? 0.13
                : 0.06
        );
        const bluntHpDmg = Math.max(2, baseStrikePower * bleedRatio);
        const killedByBlunt = enemy.applyHitRecoil(bluntHpDmg, cutDir, armorDamage > 34);

        applyBladeClashImpulse(
          bladeState,
          -Math.sign(bladeState.vel.x || 1),
          -Math.sign(bladeState.vel.y || 1),
          3.4,
          0.16
        );

        if (zone.hp <= 0) {
          runStats.armorShattered++;
          const detached = enemy.detachArmorPiece(zoneKey);
          if (detached) {
            fx.spawnSeveredBlade(detached.shardGroup, detached.worldPos, detached.worldQuat, cutDir);
            showClashBanner(
              t(
                `💥 ${detached.pieceNameZh}击碎飞脱！血肉要害彻底暴露！`,
                `💥 ARMOR PLATE SHATTERED! FLESH EXPOSED!`
              ),
              '#ffd27d'
            );
          }
          enemy.phase = 'staggered';
          enemy.phaseTimer = 0.78;
          fx.spawnSteelSparks(hitPoint, cutDir.clone().negate(), 34, 1.2);
          fx.spawnClashRing(hitPoint, true);
          audio.playArmorShatter();
          triggerScreenFlash('armor-break-flash');
          triggerImpactSlowMo(0.36, feel.clashSlowMoScale, 0.048);
          cameraShake = 0.56;
        } else {
          fx.spawnSteelSparks(hitPoint, cutDir.clone().negate(), 16, 0.85);
          audio.playBodyImpact(true, armorDamage > 32);
          cameraShake = 0.24;
          const pctLeft = Math.max(1, Math.ceil((zone.hp / zone.maxHp) * 100));
          showClashBanner(
            armorCrushFactor >= 1.25
              ? t(`⚒ 破甲重创！敌${zone.nameZh}剩余 ${pctLeft}%`, `⚒ ARMOR CRACKED (${pctLeft}% LEFT)`)
              : t(
                  `🛡 刀锋擦过${zone.nameZh} (${pctLeft}%) · 换战锤/[X]半剑刺/[Ctrl]刺下盘破甲！`,
                  `🛡 GLANCED OFF PLATE (${pctLeft}%) · USE POLLAXE / [X] HALF-SWORD / LOW LUNGE!`
                ),
            armorCrushFactor >= 1.25 ? '#ffd27d' : '#c8d7eb'
          );
        }

        if (killedByBlunt) onEnemySlain(zoneKey === 'helm', cutDir);
      } else {
        // --- STRIKING EXPOSED FLESH / SHATTERED ARMOR ZONE! ---
        const maxSingleHitCap = enemy.maxHp * (hadRiposte ? 0.48 : 0.38);
        let fleshDamage = Math.min(maxSingleHitCap, baseStrikePower * exposedMult);

        // Instant Execution Threshold on unhelmed neck/head cleave!
        const executeThresh = hasVow('executioner_zeal') > 0 ? 0.22 : 0.15;
        if (
          zoneKey === 'helm' &&
          !isThrust &&
          enemy.hp - fleshDamage <= enemy.maxHp * executeThresh
        ) {
          fleshDamage = enemy.hp + 10;
        }

        const killed = enemy.applyHitRecoil(fleshDamage, cutDir, fleshDamage > 25);

        if (thirstStacks > 0) {
          playerHp = Math.min(100, playerHp + 9 * thirstStacks);
          playerHpFill.style.width = `${playerHp}%`;
          playerHpNum.textContent = `${Math.round(playerHp)}`;
        }

        bladeState.bloodCoat = Math.min(1, bladeState.bloodCoat + 0.48);
        enemy.addWound(hitPoint);
        fx.spawnBloodSpray(hitPoint, cutDir, fleshDamage > 32 ? 30 : 18);
        blood.spawnSpray(
          hitPoint,
          cutDir,
          fleshDamage > 32 ? 46 : 24,
          4.2 + Math.min(4.5, kineticEnergy * 0.08),
          new THREE.Vector3(bladeState.vel.x, bladeState.vel.y, -0.5)
        );
        if (fleshDamage > 30) blood.spawnGore(hitPoint, cutDir, 3);
        arena.spawnBloodStain(
          enemy.position.x + (Math.random() - 0.5) * 0.45,
          enemy.position.z + (Math.random() - 0.5) * 0.45,
          fleshDamage > 32 ? 1.05 : 0.65
        );

        // Check Sword-Arm Dismemberment on Exposed Right Shoulder!
        if (
          !killed &&
          zoneKey === 'rightPauldron' &&
          !enemy.armSevered &&
          !isThrust &&
          (fleshDamage > 30 || enemy.hp < enemy.maxHp * 0.34)
        ) {
          const severedArm = enemy.severRightArm();
          if (severedArm) {
            runStats.severedCount++;
            if (thirstStacks > 0) {
              playerHp = Math.min(100, playerHp + 20 * thirstStacks);
              playerHpFill.style.width = `${playerHp}%`;
              playerHpNum.textContent = `${Math.round(playerHp)}`;
            }
            fx.spawnSeveredBlade(
              severedArm.shardGroup,
              severedArm.worldPos,
              severedArm.worldQuat,
              cutDir
            );
            fx.spawnBloodSpray(severedArm.worldPos, cutDir, 38);
            audio.playDismemberFinisher();
            triggerImpactSlowMo(0.46, 0.085, 0.055);
            cameraShake = 0.68;
            showClashBanner(
              t('🩸 断臂卸刃！敌方持剑右臂被整条斩飞！', '🩸 SWORD-ARM SEVERED! ENEMY DISARMED!'),
              '#ff7066'
            );
            updateEnemyHud();
            return;
          }
        }

        if (tryExtraDismember(hitPoint, zoneKey, fleshDamage, cutDir, isThrust)) return;

        audio.playBodyImpact(false, fleshDamage > 30);
        cameraShake = Math.min(0.58, cameraShake + (fleshDamage > 34 ? 0.36 : 0.2));
        fovPunch = Math.min(7.5, 2.2 + fleshDamage * 0.14);

        if (killed) {
          onEnemySlain((zoneKey === 'helm' || zoneKey === 'cuirass') && !isThrust, cutDir);
        } else {
          const riposteTag = hadRiposte ? t('🎯处决暴击 · ', '🎯RIPOSTE CRIT · ') : '';
          const zoneCrit =
            zoneKey === 'helm' ? t('致命裂颅斩', 'HEAD CLEAVE') : t('破甲透肉斩', 'FLESH CLEAVE');
          showClashBanner(`${riposteTag}🩸 ${zoneCrit} -${Math.round(fleshDamage)}`, '#ff9482');
        }
      }

      updateEnemyHud();
    }
  }

  // --- 3.5 Mass melee: your blade against the rank and file ---
  if (crowd.total > 0 && tipSpeed > 4.2 && enemyBodyHitCooldown <= 0) {
    const crowdHit = crowd.testBladeHit(pBase, pTip, tipSpeed);
    if (crowdHit) {
      enemyBodyHitCooldown = 0.16;
      bladeState.bloodCoat = Math.min(1, bladeState.bloodCoat + 0.16);
      audio.playBodyImpact(false, crowdHit.killed);
      blood.spawnSpray(crowdHit.point, crowdHit.dir, crowdHit.killed ? 24 : 12, crowdHit.killed ? 3.6 : 2.2);
      fx.spawnBloodSpray(crowdHit.point, crowdHit.dir, crowdHit.killed ? 14 : 8);
      if (crowdHit.killed) {
        arena.spawnBloodStain(crowdHit.point.x, crowdHit.point.z, 0.7);
        cameraShake = Math.min(0.55, cameraShake + 0.10);
      }
      if (crowdKillFeedTimer <= 0) {
        crowdKillFeedTimer = 0.9;
        showClashBanner(
          t(
            `⚔ 敌阵 ${crowd.countSide('foe')} · 誓约兄弟 ${crowd.countSide('ally')}`,
            `⚔ FOES ${crowd.countSide('foe')} · OATH-BROTHERS ${crowd.countSide('ally')}`
          ),
          '#ffd88a'
        );
      }
    }
  }

  // --- 4. Enemy Blade Hitting Player + Physical Crouch-Duck under High Sweeps! ---
  if (enemy.phase === 'swing' && !enemy.armSevered && playerHitInvuln <= 0) {
    const playerChestPos = new THREE.Vector3(playerPos.x, playerEyeHeight - 0.38, playerPos.z);
    const playerHeadPos = new THREE.Vector3(playerPos.x, playerEyeHeight - 0.04, playerPos.z);

    const planarDistToEnemy = Math.hypot(
      enemy.position.x - playerPos.x,
      enemy.position.z - playerPos.z
    );
    if (
      isCrouched &&
      enemy.currentSwingIsHigh &&
      planarDistToEnemy < 2.25 &&
      !enemy.closeDodgeTriggeredThisSwing &&
      enemy.tipWorld.y > playerHeadPos.y + 0.22
    ) {
      const tipPlanarToPlayer = Math.hypot(
        enemy.tipWorld.x - playerPos.x,
        enemy.tipWorld.z - playerPos.z
      );
      if (tipPlanarToPlayer < 0.92) {
        enemy.closeDodgeTriggeredThisSwing = true;
        playerStamina = Math.min(100, playerStamina + 22);
        audio.playCloseDodgeWhoosh();
        triggerImpactSlowMo(0.20, 0.22, 0.01);
        showClashBanner(
          t(
            '🐍 贴地潜身闪过斩首剑锋！(+22体力 · 立即右键反刺下盘！)',
            '🐍 HIGH CUT DUCKED! (+22 STAM · RMB TO PIERCE GROIN!)'
          ),
          '#9ef0ff'
        );
      }
    }

    const hitSeg = closestSegmentPair3D(
      enemy.hiltWorld,
      enemy.tipWorld,
      playerChestPos,
      playerHeadPos
    );

    if (hitSeg.distance < 0.30 && enemy.bladeState.tipSpeed > 3.2) {
      playerHitInvuln = 0.42;
      parryStreak = 0;
      updateStreakHud();

      const baseEnemyDmg = enemy.bladeState.isBroken
        ? 12
        : enemy.currentSwingIsCrushing
          ? 31
          : 20;
      const dmg = Math.round(baseEnemyDmg * (0.85 + 0.15 * difficultyMult));
      playerHp = Math.max(0, playerHp - dmg);
      playerHpFill.style.width = `${playerHp}%`;
      playerHpNum.textContent = `${Math.round(playerHp)}`;

      audio.playBodyImpact(false, true);
      triggerScreenFlash('hurt-flash');
      cameraShake = 0.65;
      enemy.notifyEnemyLandedHit();
      enemyBloodCoat?.addBlood(0.34);
      blood.spawnSpray(
        playerChestPos,
        new THREE.Vector3(0, 0.4, 1),
        18,
        3.2
      );
      bleedingOnLens = Math.min(1, bleedingOnLens + 0.7);
      arena.spawnBloodStain(playerPos.x, playerPos.z, 0.72);

      showClashBanner(
        enemy.currentSwingIsCrushing
          ? t(
              `🩸 遭红光重劈命中 -${dmg}！用挥剑真弹反或 [E] 铁拳盾反制！`,
              `🩸 CRUSHING HIT -${dmg}! USE ACTIVE PARRY OR [E] BUCKLER!`
            )
          : t(`🩸 受创 -${dmg} · 盯紧抬手迎刃弹反！`, `🩸 HIT -${dmg} · PARRY THEIR SWING!`),
        '#ff8f7d'
      );
      checkPlayerDeath();
    }
  }
}

/**
 * v0.4 full-body dismemberment: left arm, both legs, waist bisection.
 * Each one is a cinematic 0.07x finisher with gore, arterial spray and floor trophies.
 */
function tryExtraDismember(
  hitPoint: THREE.Vector3,
  zoneKey: ArmorZoneId,
  fleshDamage: number,
  cutDir: THREE.Vector3,
  isThrust: boolean
): boolean {
  if (isThrust) return false;

  const finish = (
    shard: { shardGroup: THREE.Group; worldPos: THREE.Vector3; worldQuat: THREE.Quaternion },
    dir: THREE.Vector3,
    zh: string,
    en: string,
    slowScale: number,
    lethal: boolean
  ) => {
    runStats.severedCount++;
    fx.spawnSeveredBlade(shard.shardGroup, shard.worldPos, shard.worldQuat, dir);
    fx.spawnBloodSpray(shard.worldPos, dir, 52);
    blood.spawnSpray(shard.worldPos, dir, 70, 6.4, new THREE.Vector3(bladeState.vel.x, bladeState.vel.y, -0.4));
    blood.spawnGore(shard.worldPos, dir, 6);
    blood.spawnPool(shard.worldPos.x, shard.worldPos.z, 1.15);
    audio.playDismemberFinisher();
    triggerImpactSlowMo(0.62, slowScale, 0.06);
    cameraShake = 0.82;
    fovPunch = -7.5;
    cineDolly = 0.5;
    showClashBanner(t(zh, en), '#ff7066');
    updateEnemyHud();
    if (lethal) {
      enemy.applyHitRecoil(enemy.hp + 20, dir, true);
      onEnemySlain(false, dir);
    }
  };

  // --- LEFT ARM ---
  if (
    zoneKey === 'leftPauldron' &&
    !enemy.leftArmSevered &&
    (fleshDamage > 30 || enemy.hp < enemy.maxHp * 0.45)
  ) {
    const shard = enemy.severLeftArm();
    if (shard) {
      finish(
        shard,
        cutDir,
        '🩸 左臂齐肩斩落！他连格挡的手都没了！',
        '🩸 LEFT ARM HEWN AT THE SHOULDER!',
        0.075,
        false
      );
      return true;
    }
  }

  // --- BOTH LEGS (low sweeping cut through the knee) ---
  if (
    hitPoint.y < 0.70 &&
    !enemy.legsSevered &&
    !enemy.bisected &&
    (fleshDamage > 26 || enemy.hp < enemy.maxHp * 0.55)
  ) {
    const shard = enemy.severLegs();
    if (shard) {
      finish(
        shard,
        cutDir,
        '🦵 双腿自膝盖齐断！巨像轰然跪塌！',
        '🦵 BOTH LEGS CUT THROUGH — HE COLLAPSES!',
        0.07,
        true
      );
      return true;
    }
  }

  // --- WAIST BISECTION through an opened cuirass ---
  if (
    zoneKey === 'cuirass' &&
    enemy.armor.cuirass.broken &&
    !enemy.bisected &&
    !enemy.headSevered &&
    hitPoint.y < 1.22 &&
    (fleshDamage > 34 || enemy.hp < enemy.maxHp * 0.30)
  ) {
    const shard = enemy.bisectTorso();
    if (shard) {
      finish(
        shard,
        cutDir,
        '💀 腰斩！上身整段飞脱，双腿仍立在原地痉挛！',
        '💀 BISECTED AT THE WAIST — LEGS STILL STANDING!',
        0.068,
        true
      );
      return true;
    }
  }

  return false;
}

function checkPlayerDeath(): void {
  if (playerHp <= 0 && pendingDeathModalTimer <= 0) {
    playerHp = 0;
    pendingDeathModalTimer = 1.15;
    triggerImpactSlowMo(0.65, 0.15, 0.04);
    showClashBanner(
      t('☠ 誓约陨落 · 正在铭刻本局烬铁战纪...', '☠ FALLEN IN BATTLE...'),
      '#ff705c'
    );
  }
}

function onEnemySlain(canDecapitate: boolean, cutDir: THREE.Vector3): void {
  runStats.kills++;
  arena.spawnBloodStain(enemy.position.x, enemy.position.z, 1.45);

  let didDecap = false;
  if (canDecapitate && !enemy.headSevered) {
    const headShard = enemy.severHead();
    if (headShard) {
      didDecap = true;
      runStats.severedCount++;
      const thirstStacks = hasVow('bloodthirsty_edge');
      if (thirstStacks > 0) {
        playerHp = Math.min(100, playerHp + 20 * thirstStacks);
        playerHpFill.style.width = `${playerHp}%`;
        playerHpNum.textContent = `${Math.round(playerHp)}`;
      }
      fx.spawnSeveredBlade(
        headShard.shardGroup,
        headShard.worldPos,
        headShard.worldQuat,
        cutDir.clone().add(new THREE.Vector3(0, 0.45, 0)).normalize()
      );
      fx.spawnBloodSpray(headShard.worldPos, new THREE.Vector3(0, 1, 0), 44);
      blood.spawnSpray(
        headShard.worldPos,
        new THREE.Vector3(0, 1, 0),
        90,
        7.2,
        new THREE.Vector3(bladeState.vel.x * 0.6, 0.4, -0.4)
      );
      blood.spawnPool(enemy.position.x, enemy.position.z, 1.5);
      audio.playDismemberFinisher();
    }
  }

  triggerImpactSlowMo(didDecap ? 0.92 : 0.68, didDecap ? 0.068 : 0.12, 0.06);
  cameraShake = didDecap ? 0.78 : 0.48;
  if (didDecap) {
    fovPunch = -8.5;
    cineDolly = 0.55;
  }

  showClashBanner(
    didDecap
      ? t(
          `枭首终结 · DECAPITATION`,
          `DECAPITATION FINISHER`
        )
      : t(`斩决「${enemy.archetype.titleZh}」`, `SLAIN ${enemy.archetype.titleEn}`),
    didDecap ? '#ff7a66' : '#ffe699'
  );

  // Savour the slow-mo kill, then close the chapter.
  pendingWaveModalTimer = 2.35;
}

// ==================== v0.4 BLOOD UPKEEP ====================
const tmpBladeLow = new THREE.Vector3();
const tmpBladeSling = new THREE.Vector3();
let stumpBleedTimer = 0;

function updateBloodUpkeep(simDt: number, tipSpeed: number): void {
  // Player blade: bloodCoat -> sticky coat with drips & sling
  playerBloodCoat.setAmount(bladeState.bloodCoat);
  tmpBladeLow.copy(pBase).lerp(pTip, 0.15);
  if (pBase.y > pTip.y) tmpBladeLow.copy(pTip).lerp(pBase, 0.15);
  tmpBladeSling.subVectors(pTip, prevPlayerTip);
  if (tmpBladeSling.lengthSq() < 1e-6) tmpBladeSling.set(0, -0.4, -1);
  playerBloodCoat.update(
    simDt,
    blood,
    tmpBladeLow,
    pTip,
    tipSpeed,
    tmpBladeSling.normalize()
  );

  if (enemyBloodCoat && enemy.phase !== 'dead') {
    enemyBloodCoat.update(
      simDt,
      blood,
      enemy.hiltWorld,
      enemy.tipWorld,
      enemy.bladeState.tipSpeed,
      tmpBladeSling
    );
  }

  // Freshly opened arteries keep pumping until the body is cold
  const stumps =
    (enemy.headSevered ? 1 : 0) +
    (enemy.armSevered ? 1 : 0) +
    (enemy.leftArmSevered ? 1 : 0) +
    (enemy.legsSevered ? 1 : 0) +
    (enemy.bisected ? 1 : 0);
  if (stumps > 0) {
    stumpBleedTimer -= simDt;
    if (stumpBleedTimer <= 0) {
      stumpBleedTimer = enemy.phase === 'dead' ? 0.34 : 0.17;
      const sx = enemy.position.x + (Math.random() - 0.5) * 0.2;
      const sz = enemy.position.z + (Math.random() - 0.5) * 0.2;
      const sy = (enemy.bisected ? 1.0 : enemy.headSevered ? 1.55 : 1.15) * enemy.archetype.scale;
      blood.spawnBleed(new THREE.Vector3(sx, sy, sz), stumps + 2);
      if (Math.random() < 0.5) arena.spawnBloodStain(sx, sz, 0.3);
    }
  }

  blood.update(simDt);

  // --- Human presence: his breath, his grunts, your heartbeat ---
  if (enemy.attackCueSerial !== lastAttackCue) {
    lastAttackCue = enemy.attackCueSerial;
    audio.playGrunt(enemy.breath < 0.3 ? 'exhaust' : 'attack');
  }
  if (enemy.hurtCueSerial !== lastHurtCue) {
    lastHurtCue = enemy.hurtCueSerial;
    audio.playGrunt(enemy.phase === 'dead' ? 'death' : 'hurt');
  }
  if (playerHp > 0 && playerHp < 34) {
    heartbeatTimer -= simDt;
    if (heartbeatTimer <= 0) {
      heartbeatTimer = playerHp < 18 ? 0.72 : 1.05;
      audio.playHeartbeat();
    }
  }
}

// --- HUD Compass Updater ---
function updateStanceReticle(): void {
  const tx = THREE.MathUtils.clamp(bladeState.target.x * 32, -36, 36);
  const ty = THREE.MathUtils.clamp(-bladeState.target.y * 32, -36, 36);
  const ax = THREE.MathUtils.clamp(bladeState.pos.x * 32, -38, 38);
  const ay = THREE.MathUtils.clamp(-bladeState.pos.y * 32, -38, 38);

  stanceTargetDot.setAttribute('cx', tx.toFixed(1));
  stanceTargetDot.setAttribute('cy', ty.toFixed(1));
  stanceActualDot.setAttribute('cx', ax.toFixed(1));
  stanceActualDot.setAttribute('cy', ay.toFixed(1));
  stanceBladeVec.setAttribute('x2', ax.toFixed(1));
  stanceBladeVec.setAttribute('y2', ay.toFixed(1));
}

// --- Main Fixed-Substep Game Loop ---
let lastTime = performance.now();
let fpsFrames = 0;
let fpsTimer = 0;

function animate(now: number): void {
  requestAnimationFrame(animate);

  const rawDt = Math.min(0.05, Math.max(0.0005, (now - lastTime) / 1000));
  lastTime = now;

  fpsFrames++;
  fpsTimer += rawDt;
  if (fpsTimer >= 0.4) {
    telFps.textContent = `${Math.round(fpsFrames / fpsTimer)}`;
    fpsFrames = 0;
    fpsTimer = 0;
  }

  // Post-kill chapter card, or post-death chronicle modal
  if (pendingWaveModalTimer > 0) {
    pendingWaveModalTimer -= rawDt;
    if (pendingWaveModalTimer <= 0 && enemy.phase === 'dead' && playerHp > 0) {
      openForgeVowModal();
    }
  }
  if (pendingDeathModalTimer > 0) {
    pendingDeathModalTimer -= rawDt;
    if (pendingDeathModalTimer <= 0 && playerHp <= 0) {
      openRunSummaryModal();
    }
  }

  // Pause simulation while the chapter card or the summary is up
  if (awaitingVowChoice || !summaryModal.classList.contains('hidden')) {
    post.render(rawDt);
    return;
  }

  // --- 2.5D campaign board ---
  if (mapMode) {
    worldMap.update(rawDt);
    campUI.tick(rawDt);
    renderer.render(worldMap.scene, worldMap.camera);
    return;
  }

  // --- story cutscene: the camera is on rails, the world keeps living ---
  if (cinematic.playing) {
    courtyard.update(rawDt);
    // a stalled tab must not fast-forward the cutscene past a line
    const cineDt = Math.min(rawDt, 0.1);
    if (face) {
      face.lookAt(
        camera.position,
        new THREE.Vector3(enemy.root.position.x, enemy.root.position.y + 1.5, enemy.root.position.z),
        enemy.facingYaw
      );
      face.update(cineDt, storyVoice.mouthLevel());
    }
    cinematic.update(cineDt);
    post.render(cineDt);
    return;
  }

  // --- a battle fought for the campaign: resolve when one side breaks ---
  if (mapBattleActive) {
    if (playerHp <= 0) {
      endMapBattle(false);
    } else if (crowd.total > 0 && crowd.countSide('foe') === 0) {
      endMapBattle(true);
    } else if (crowd.routing === 'foe') {
      // the enemy line has broken — give it a moment to be run down
      routTimer += rawDt;
      if (routTimer > 2.4) endMapBattle(true);
    } else {
      routTimer = 0;
    }
  }

  // Crouch / Low Duck state (`Ctrl` or `ShiftLeft`)
  isCrouched = Boolean(
    gameStarted && (keys['ControlLeft'] || keys['ControlRight'] || keys['ShiftLeft'])
  );
  const targetEyeH = isCrouched ? CROUCH_EYE_HEIGHT : STAND_EYE_HEIGHT;
  playerEyeHeight = THREE.MathUtils.lerp(playerEyeHeight, targetEyeH, Math.min(1, rawDt * 13));
  postureReadout.textContent = isCrouched
    ? t('🐍 潜身下蹲', '🐍 CROUCHED')
    : t('站立', 'STANDING');
  postureReadout.style.color = isCrouched ? '#9ef0ff' : '#9ec8ef';

  // Cooldowns
  dashCooldown = Math.max(0, dashCooldown - rawDt);
  dashMomentumTimer = Math.max(0, dashMomentumTimer - rawDt);
  pommelCooldown = Math.max(0, pommelCooldown - rawDt);
  pommelBashAnim = Math.max(0, pommelBashAnim - rawDt * 4.5);
  bucklerCooldown = Math.max(0, bucklerCooldown - rawDt);
  bucklerParryWindow = Math.max(0, bucklerParryWindow - rawDt);
  bucklerAnim = Math.max(0, bucklerAnim - rawDt * 3.6);
  riposteBonusTimer = Math.max(0, riposteBonusTimer - rawDt);

  if (parryStreak > 0) {
    parryStreakDecayTimer -= rawDt;
    if (parryStreakDecayTimer <= 0) {
      parryStreak = 0;
      updateStreakHud();
    }
  }

  // --- DUEL TARGET-LOCK CAMERA TRACKING ([F] Default ON!) ---
  if (gameStarted && duelLockEnabled && !practiceMode && enemy.phase !== 'dead' && playerHp > 0) {
    const dx = enemy.position.x - playerPos.x;
    const dz = enemy.position.z - playerPos.z;
    // Camera faces -Z when playerYaw = 0 -> desiredYaw = atan2(-dx, -dz)
    const desiredYaw = Math.atan2(-dx, -dz);
    let yawDiff = desiredYaw - playerYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    playerYaw += yawDiff * Math.min(1, rawDt * 12.5);
  }

  // --- SUPERHOT / Hitstop Time-Dilation Controller ---
  const moveIntent =
    (keys['KeyW'] ? 1 : 0) +
    (keys['KeyS'] ? 1 : 0) +
    (keys['KeyA'] ? 1 : 0) +
    (keys['KeyD'] ? 1 : 0) +
    (isCrouched ? 0.55 : 0) +
    (bucklerParryWindow > 0 ? 0.85 : 0);
  mouseActivityAccum = Math.max(0, mouseActivityAccum - rawDt * 3.4);

  let desiredScale = 1.0;
  if (hitstopTimer > 0) {
    hitstopTimer -= rawDt;
    desiredScale = 0.025;
  } else if (slowMoTimer > 0) {
    slowMoTimer -= rawDt;
    desiredScale = slowMoTargetScale;
    if (slowMoTimer <= 0) {
      document.body.classList.remove('slowmo-cine');
    }
  } else if (chronosEnabled && gameStarted && !practiceMode && enemy.phase !== 'dead') {
    const actionDrive = Math.min(
      1,
      mouseActivityAccum * 0.9 + moveIntent * 0.85 + (lmbHeld || rmbHeld ? 0.72 : 0)
    );
    desiredScale = THREE.MathUtils.lerp(feel.chronosMinScale, 1.0, actionDrive);
  } else {
    document.body.classList.remove('slowmo-cine');
  }

  currentTimeScale = THREE.MathUtils.lerp(currentTimeScale, desiredScale, Math.min(1, rawDt * 18));
  timeScaleReadout.textContent = `${currentTimeScale.toFixed(2)}x`;

  const simDt = rawDt * currentTimeScale;
  elapsedSimTime += simDt;

  // --- Player Footwork & Enclosed Cathedral Wall / Pillar Constraints ---
  let isMovingFootwork = false;
  if (gameStarted && playerHp > 0) {
    tmpForward.set(-Math.sin(playerYaw), 0, -Math.cos(playerYaw));
    tmpRight.set(Math.cos(playerYaw), 0, -Math.sin(playerYaw));

    const moveVec = new THREE.Vector3();
    if (keys['KeyW']) moveVec.add(tmpForward);
    if (keys['KeyS']) moveVec.sub(tmpForward);
    if (keys['KeyD']) moveVec.add(tmpRight);
    if (keys['KeyA']) moveVec.sub(tmpRight);

    if (moveVec.lengthSq() > 0.001) {
      isMovingFootwork = true;
      moveVec.normalize();
      const moveSpeed = isCrouched ? 3.65 : 4.75;
      playerPos.addScaledVector(moveVec, moveSpeed * simDt);
    }

    playerPos.addScaledVector(playerVel, simDt);
    playerVel.multiplyScalar(Math.exp(-8.8 * simDt));

    const chapterScene = encounter.sceneId ? chapterScenes.get(encounter.sceneId) : undefined;
    const walkLimitR = field.active
      ? field.playRadius - 1.2
      : courtyard.active
        ? courtyard.playRadius - 0.7
        : chapterScene
          ? chapterScene.playRadius - 0.7
          : arena.arenaRadius - 0.55;
    const distFromCenter = Math.hypot(playerPos.x, playerPos.z);
    if (distFromCenter > walkLimitR) {
      const pull = walkLimitR / distFromCenter;
      playerPos.x *= pull;
      playerPos.z *= pull;
    }

    if (!field.active && !courtyard.active) for (const p of arena.pillars) {
      const dx = playerPos.x - p.x;
      const dz = playerPos.z - p.y;
      const d = Math.hypot(dx, dz);
      const minD = arena.pillarRadius + 0.38;
      if (d < minD && d > 1e-4) {
        playerPos.x = p.x + (dx / d) * minD;
        playerPos.z = p.y + (dz / d) * minD;
      }
    }

    if (!practiceMode && enemy.phase !== 'dead') {
      const dx = playerPos.x - enemy.position.x;
      const dz = playerPos.z - enemy.position.z;
      const d = Math.hypot(dx, dz);
      const minPersonalSpace = enemy.archetype.scale > 1.1 ? 1.14 : 0.94;
      if (d < minPersonalSpace && d > 0.001) {
        const push = (minPersonalSpace - d) * 0.65;
        playerPos.x += (dx / d) * push;
        playerPos.z += (dz / d) * push;
      }
    }
  }

  // --- High-Frequency 240Hz Sub-Stepped Zero-Spring Sword Actuator + Swing Stamina Drain ---
  const forgeLungStacks = hasVow('forge_lung');
  const isExhausted = playerStamina < 18;
  const staminaFatigueMult = isExhausted && forgeLungStacks === 0 ? 0.52 : 1.0;

  // Apply Quicksilver Sinew Vow torque boost dynamically
  const sinewBoost = 1 + hasVow('quicksilver_sinew') * 0.28;
  // Over-extension: a whiffed full swing leaves you off-balance and weaker for a beat
  const overextend = playerCommitTimer > 0 ? 0.80 : 1.0;
  const effectiveFeel: FeelParams = {
    ...feel,
    muscleTorqueScale: feel.muscleTorqueScale * sinewBoost * overextend,
  };

  const bladeDt = hitstopTimer > 0 ? rawDt * 0.08 : rawDt * Math.max(0.35, currentTimeScale);
  const subSteps = Math.max(1, Math.ceil(bladeDt / (1 / 240)));
  const subDt = bladeDt / subSteps;

  let totalWorkImpulse = 0;
  for (let i = 0; i < subSteps; i++) {
    totalWorkImpulse += stepBladeActuator(
      bladeState,
      currentWeapon,
      effectiveFeel,
      lmbHeld,
      rmbHeld,
      subDt,
      staminaFatigueMult
    );
  }

  const swingStaminaCost = totalWorkImpulse * 1.42;
  if (swingStaminaCost > 0.04) {
    playerStamina = Math.max(0, playerStamina - swingStaminaCost);
  } else {
    const regenMult = 1 + forgeLungStacks * 0.45;
    const regenRate = (isMovingFootwork ? 16.0 : 24.0) * regenMult;
    playerStamina = Math.min(100, playerStamina + regenRate * rawDt);
  }

  playerStaminaFill.style.width = `${playerStamina.toFixed(1)}%`;
  playerStaminaFill.classList.toggle('low', isExhausted);
  screenFx.classList.toggle('exhausted-vignette', isExhausted && forgeLungStacks === 0);
  screenFx.classList.toggle('whiff-open', playerCommitTimer > 0);
  staminaStateTag.textContent = isExhausted
    ? t('⚠ 气竭', '⚠ LOW')
    : playerStamina > 70
      ? t('充沛', 'READY')
      : t('激战', 'COMBAT');
  staminaStateTag.style.color = isExhausted ? '#ff7c6b' : '#ffe1a8';

  updateFirstPersonSwordTransform();
  telSpeed.textContent = bladeState.tipSpeed.toFixed(1);
  telKe.textContent = bladeState.kineticEnergy.toFixed(1);

  audio.updateSwingWhoosh(
    gameStarted ? bladeState.tipSpeed : 0,
    currentWeapon.massKg,
    currentTimeScale
  );

  tickPlayerMind(simDt);

  if (!practiceMode && gameStarted) {
    const ctx: DuelContext = {
      playerCommitted: playerCommitTimer > 0 || swingTracking,
      playerRecklessness,
      playerGuardUp: guardUp,
      playerJustWhiffed: playerCommitTimer > 0.25,
      playerCrouched: isCrouched,
      playerAttackSide: lastAttackSide,
    };
    enemy.stepAI(
      simDt,
      playerPos,
      bladeState.pos,
      bladeState.tipSpeed,
      arena.arenaRadius,
      arena.pillars,
      arena.pillarRadius,
      ctx
    );
  }
  arena.updateAtmosphere(simDt, elapsedSimTime);
  if (courtyard.active) courtyard.update(simDt);
  const liveScene = encounter.sceneId ? chapterScenes.get(encounter.sceneId) : undefined;
  if (liveScene?.active) liveScene.update(simDt, playerPos);

  const trailIntensity = Math.min(0.95, Math.max(0, (bladeState.tipSpeed - 2.4) * 0.16));
  const trailHex =
    riposteBonusTimer > 0
      ? 0xff4b3a
      : bladeState.bloodCoat > 0.35
        ? 0xd01824
        : lmbHeld
          ? currentWeapon.powerTrailColor
          : currentWeapon.trailColor;
  playerRibbon.pushSample(pBase, pTip, trailIntensity, trailHex);

  if (gameStarted && playerHp > 0) {
    resolveCombatInteractions(simDt);
  }

  prevPlayerBase.copy(pBase);
  prevPlayerTip.copy(pTip);
  hasPrevPositions = true;

  cameraShake = Math.max(0, cameraShake - rawDt * 2.6);
  // Negative fov = cinematic zoom-in; positive = impact punch-out
  fovPunch =
    fovPunch > 0
      ? Math.max(0, fovPunch - rawDt * 26)
      : Math.min(0, fovPunch + rawDt * 9);
  cineDolly = Math.max(0, cineDolly - rawDt * 1.35);
  const swingRollTarget = THREE.MathUtils.clamp(-bladeState.vel.x * 0.010, -0.035, 0.035);
  swingCamRoll = THREE.MathUtils.lerp(swingCamRoll, swingRollTarget, Math.min(1, rawDt * 14));
  cameraRoll = THREE.MathUtils.lerp(cameraRoll, 0, Math.min(1, rawDt * 10));

  bleedingOnLens = Math.max(0, bleedingOnLens - rawDt * 0.14);
  chiburiFlickCd = Math.max(0, chiburiFlickCd - rawDt);
  lensBlood.style.opacity = (bleedingOnLens * 0.9).toFixed(3);

  fx.update(simDt);
  crowd.update(simDt, playerPos, gameStarted && playerHp > 0);
  crowdKillFeedTimer = Math.max(0, crowdKillFeedTimer - rawDt);
  updateBloodUpkeep(simDt, bladeState.tipSpeed);
  updateDuelTelegraph(rawDt);
  updateStanceReticle();
  updateLockDiamondProjection();
  if (fpsFrames % 3 === 0) {
    updateMeasureHud();
    updateEnemyHud();
    updateBattlePanel();
  }

  post.render(rawDt);
}

/** Commander's readout for the mass melee: numbers, morale, current order. */
function updateBattlePanel(): void {
  const total = crowd.total;
  if (total <= 0) {
    battlePanelEl.classList.add('hidden');
    battlePanelEl.classList.remove('rout-ally', 'rout-foe');
    return;
  }
  battlePanelEl.classList.remove('hidden');
  const allies = crowd.countSide('ally');
  const foes = crowd.countSide('foe');
  const allyMax = Math.max(1, crowd.initialCount('ally'));
  const foeMax = Math.max(1, crowd.initialCount('foe'));
  bpAllyCount.textContent = String(allies);
  bpFoeCount.textContent = String(foes);
  bpAllyFill.style.width = `${Math.min(100, (allies / allyMax) * 100)}%`;
  bpFoeFill.style.width = `${Math.min(100, (foes / foeMax) * 100)}%`;
  const order = ORDER_INFO[crowd.getOrder()];
  const routing = crowd.routing;
  bpOrderEl.textContent = routing
    ? routing === 'foe'
      ? '敌军溃散'
      : '我军溃散'
    : `${order.zh} [H]`;
  battlePanelEl.classList.toggle('rout-ally', routing === 'ally');
  battlePanelEl.classList.toggle('rout-foe', routing === 'foe');
}

// ---------------------------------------------------------------------------
// Mass-melee wiring: the crowd answers to the same damage / blood / audio
// language as a single duelist, so the pivot to battles does not feel bolted on.
// ---------------------------------------------------------------------------
crowd.onPlayerStruck = (dmg, from) => {
  if (playerHp <= 0 || playerHitInvuln > 0) return;
  playerHitInvuln = 0.5;
  parryStreak = 0;
  updateStreakHud();
  playerHp = Math.max(0, playerHp - Math.round(dmg * (0.85 + 0.15 * difficultyMult)));
  playerHpFill.style.width = `${playerHp}%`;
  playerHpNum.textContent = `${Math.round(playerHp)}`;
  audio.playBodyImpact(false, true);
  triggerScreenFlash('hurt-flash');
  cameraShake = 0.5;
  const chest = new THREE.Vector3(playerPos.x, playerEyeHeight - 0.38, playerPos.z);
  const dir = new THREE.Vector3(chest.x - from.x, 0, chest.z - from.z);
  if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
  dir.normalize();
  blood.spawnSpray(chest, dir, 16, 3.0);
  bleedingOnLens = Math.min(1, bleedingOnLens + 0.55);
  arena.spawnBloodStain(playerPos.x, playerPos.z, 0.6);
};

crowd.onRout = (side) => {
  if (side === 'foe') {
    showClashBanner(t('⚑ 敌军溃散了 — 追杀！', '⚑ THE ENEMY LINE BREAKS — RUN THEM DOWN'), '#8fd7a0');
    audio.playTelegraphCue(true);
  } else {
    showClashBanner(t('⚑ 你的人崩溃了', '⚑ YOUR LINE BREAKS'), '#e08a7c');
  }
};

crowd.onBlood = (point, dir, power) => {
  blood.spawnSpray(point, dir, Math.round(10 * power) + 4, 2.2 * power);
};

crowd.onKill = (_side, point) => {
  arena.spawnBloodStain(point.x, point.z, 0.5);
};

// Campaign encounter → drop into the battlefield with both armies' strength.
type MapBattleKind = 'encounter' | 'assault' | 'defence';
let mapBattleKind: MapBattleKind = 'encounter';
let routTimer = 0;

function startMapBattle(foeTroops: number, banner: string): void {
  if (mapBattleActive) return;
  mapBattleEnemyTroops = foeTroops;
  mapBattleActive = true;
  mapMode = false;
  document.body.classList.remove('campaign-mode');
  worldMap.setActive(false);
  campUI.setActive(false);
  crowd.clear();
  enterField();
  const foes = Math.max(6, Math.min(16, Math.round(foeTroops / 4)));
  const allies = Math.max(4, Math.min(11, Math.round(worldMap.player.troops / 5)));
  crowd.spawnBattle(allies, foes, playerPos, field.playRadius);
  crowd.setOrder('charge');
  showClashBanner(banner, '#ffd88a');
  requestSafePointerLock();
}

function beginEncounterBattle(enemyArmy: typeof worldMap.armies[number]): void {
  mapBattleKind = 'encounter';
  startMapBattle(
    enemyArmy.troops,
    t(
      `⚔ 遭遇战 · 敌军 ${Math.round(enemyArmy.troops)} 人 · 你的部队 ${Math.round(worldMap.player.troops)} 人`,
      `⚔ BATTLE · ${Math.round(enemyArmy.troops)} FOES · ${Math.round(worldMap.player.troops)} OF YOURS`
    )
  );
}

worldMap.onEncounter = (enemyArmy) => {
  if (mapBattleActive) return;
  const view = worldMap.armyView(enemyArmy.id);
  if (!view) return;
  campUI.showEncounter(
    view,
    () => {
      campUI.closeSheet();
      beginEncounterBattle(enemyArmy);
    },
    () => {
      // parley bought a truce: both sides disengage and back off a step
      enemyArmy.engagedWith = null;
      worldMap.player.engagedWith = null;
      campUI.closeSheet();
    },
    () => {
      enemyArmy.engagedWith = null;
      worldMap.player.engagedWith = null;
      const dx = worldMap.player.pos.x - enemyArmy.pos.x;
      const dz = worldMap.player.pos.z - enemyArmy.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      worldMap.marchTo(
        worldMap.player.pos.x + (dx / len) * 16,
        worldMap.player.pos.z + (dz / len) * 16,
        null
      );
      worldMap.supply = Math.max(0, worldMap.supply - 6);
      campUI.closeSheet();
    }
  );
};

worldMap.onDefence = (st, attacker) => {
  if (mapBattleActive) return;
  campUI.showDefence(
    st,
    Math.round(attacker.troops),
    () => {
      campUI.closeSheet();
      mapBattleKind = 'defence';
      startMapBattle(
        attacker.troops,
        t(`🛡 守城 · ${st.nameZh} 城下 ${Math.round(attacker.troops)} 敌军`, `🛡 DEFEND ${st.nameEn.toUpperCase()}`)
      );
    },
    () => {
      campUI.closeSheet();
    }
  );
};

worldMap.onAssault = (st) => {
  if (mapBattleActive) return;
  campUI.closeSheet();
  mapBattleKind = 'assault';
  startMapBattle(
    st.garrison,
    t(`🔥 强攻 · ${st.nameZh} · 守军 ${st.garrison} 人`, `🔥 ASSAULT ON ${st.nameEn.toUpperCase()}`)
  );
};

// Initialize title camera preview
equipWeapon('longsword');
applyLanguageUI();
spawnWave(0, true);
updateFirstPersonSwordTransform();
requestAnimationFrame(animate);
