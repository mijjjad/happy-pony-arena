import * as THREE from 'three';
import { WeaponId, WEAPON_SPECS, WeaponSpec } from '../weapons/specs';
import { buildHistoricalWeapon, BuiltWeaponRig } from '../weapons/weaponMeshes';
import {
  BladeActuatorState,
  createBladeActuatorState,
  stepBladeActuator,
  applyBladeClashImpulse,
  DEFAULT_FEEL_PARAMS,
} from '../physics/bladeDynamics';
import { ArenaMaterialLibrary } from '../scene/materials';
import { BladeRibbonTrail } from '../fx/combatEffects';
import { buildHumanHead, HumanHeadRig } from './humanHead';

export type EnemyPhase =
  | 'stalk'
  | 'windup'
  | 'swing'
  | 'recover'
  | 'staggered'
  | 'dead';

export type ArmorZoneId = 'helm' | 'cuirass' | 'leftPauldron' | 'rightPauldron';

/** v0.4 strategic layer: what the duelist is trying to DO to you right now. */
export type DuelIntent =
  | 'probe' // testing your guard with feints
  | 'pressure' // walking you down, chaining cuts
  | 'bait' // deliberately dropping guard to invite a greedy swing
  | 'read' // read your repeated pattern -> pre-emptive riposte
  | 'punish' // you whiffed; instant counter-cut
  | 'recover'; // out of breath, must breathe (your opening)

export interface DuelContext {
  /** player is inside swing commitment / recovery and cannot defend */
  playerCommitted: boolean;
  /** 0..1 how mindlessly the player is spamming */
  playerRecklessness: number;
  /** player's blade is parked in a guard pose */
  playerGuardUp: boolean;
  /** player just whiffed a full swing in range */
  playerJustWhiffed: boolean;
  playerCrouched: boolean;
  /** -1 / +1 side of the player's most recent cut */
  playerAttackSide: number;
}

export interface ArmorPieceState {
  id: ArmorZoneId;
  nameZh: string;
  hp: number;
  maxHp: number;
  broken: boolean;
  meshGroup: THREE.Group;
}

export interface DuelistArchetype {
  tier: number;
  titleZh: string;
  titleEn: string;
  weaponId: WeaponId;
  maxHp: number;
  armorMultiplier: number;
  scale: number;
  darkArmor: boolean;
  goldTrim: boolean;
  crimsonCloth: boolean;
  hornStyle: 'none' | 'crescent' | 'wings' | 'bullHorns' | 'colossusCrown';
  hasCape: boolean;
  aggression: number;
  parrySkill: number;
  feintChance: number;
  maxComboHits: number;
  poiseMax: number; // Bosses can absorb 1 light parry before full stagger -> enables 2x Parry Rally!
  windupDuration: number;
  /** Open-faced nasal/barbute helm: you can see his actual human face while duelling */
  openFace?: boolean;
}

export const DUELIST_ROSTER: DuelistArchetype[] = [
  {
    tier: 1,
    titleZh: '北境将军·兄长',
    titleEn: 'THE BROTHER · NORTHERN GENERAL',
    weaponId: 'longsword',
    maxHp: 145,
    armorMultiplier: 0.75,
    scale: 1.0,
    darkArmor: false,
    goldTrim: false,
    crimsonCloth: true,
    hornStyle: 'none',
    hasCape: false,
    aggression: 0.92,
    parrySkill: 0.48,
    feintChance: 0.0,
    maxComboHits: 2,
    poiseMax: 1,
    windupDuration: 0.52,
    openFace: true,
  },
  {
    tier: 2,
    titleZh: '灰烬浪人剑豪',
    titleEn: 'ASHEN BLADEMASTER',
    weaponId: 'uchigatana',
    maxHp: 175,
    armorMultiplier: 0.85,
    scale: 1.01,
    darkArmor: true,
    goldTrim: true,
    crimsonCloth: true,
    hornStyle: 'crescent',
    hasCape: false,
    aggression: 1.15,
    parrySkill: 0.72,
    feintChance: 0.28,
    maxComboHits: 3,
    poiseMax: 1,
    windupDuration: 0.42,
    openFace: true,
  },
  {
    tier: 3,
    titleZh: '铁誓飞翼审判官',
    titleEn: 'WINGED INQUISITOR',
    weaponId: 'pollaxe',
    maxHp: 215,
    armorMultiplier: 1.15,
    scale: 1.06,
    darkArmor: false,
    goldTrim: true,
    crimsonCloth: false,
    hornStyle: 'wings',
    hasCape: true,
    aggression: 1.06,
    parrySkill: 0.62,
    feintChance: 0.22,
    maxComboHits: 2,
    poiseMax: 1.4,
    windupDuration: 0.54,
  },
  {
    tier: 4,
    titleZh: '金狮双角督军 · 精英',
    titleEn: 'GOLDEN HORNED WARLORD',
    weaponId: 'longsword',
    maxHp: 255,
    armorMultiplier: 1.35,
    scale: 1.10,
    darkArmor: true,
    goldTrim: true,
    crimsonCloth: true,
    hornStyle: 'bullHorns',
    hasCape: true,
    aggression: 1.24,
    parrySkill: 0.78,
    feintChance: 0.36,
    maxComboHits: 3,
    poiseMax: 1.9,
    windupDuration: 0.44,
  },
  {
    tier: 5,
    titleZh: '烬铁圣堂巨像 · 终极领主',
    titleEn: 'THE ASHEN COLOSSUS',
    weaponId: 'zweihander',
    maxHp: 340,
    armorMultiplier: 1.65,
    scale: 1.19,
    darkArmor: true,
    goldTrim: true,
    crimsonCloth: false,
    hornStyle: 'colossusCrown',
    hasCape: true,
    aggression: 1.28,
    parrySkill: 0.82,
    feintChance: 0.34,
    maxComboHits: 3,
    poiseMax: 2.1,
    windupDuration: 0.50,
  },
];

const ENDLESS_WEAPONS: WeaponId[] = ['zweihander', 'pollaxe', 'uchigatana', 'longsword'];
const ENDLESS_HORNS: DuelistArchetype['hornStyle'][] = [
  'colossusCrown',
  'bullHorns',
  'wings',
  'crescent',
];

export function buildWaveArchetype(waveZeroIndexed: number): DuelistArchetype {
  if (waveZeroIndexed < DUELIST_ROSTER.length) {
    return DUELIST_ROSTER[waveZeroIndexed];
  }
  const extra = waveZeroIndexed - (DUELIST_ROSTER.length - 1);
  const wId = ENDLESS_WEAPONS[waveZeroIndexed % ENDLESS_WEAPONS.length];
  const horn = ENDLESS_HORNS[waveZeroIndexed % ENDLESS_HORNS.length];
  return {
    tier: waveZeroIndexed + 1,
    titleZh: `深渊血誓魔君 · 第 ${waveZeroIndexed + 1} 阶`,
    titleEn: `ASCENDANT DREAD LORD · TIER ${waveZeroIndexed + 1}`,
    weaponId: wId,
    maxHp: Math.round(340 + extra * 48),
    armorMultiplier: 1.65 + extra * 0.22,
    scale: Math.min(1.26, 1.14 + (waveZeroIndexed % 3) * 0.04),
    darkArmor: waveZeroIndexed % 2 === 0,
    goldTrim: true,
    crimsonCloth: waveZeroIndexed % 2 === 1,
    hornStyle: horn,
    hasCape: true,
    aggression: Math.min(1.52, 1.28 + extra * 0.04),
    parrySkill: Math.min(0.92, 0.82 + extra * 0.02),
    feintChance: Math.min(0.50, 0.35 + extra * 0.03),
    maxComboHits: 3,
    poiseMax: Math.min(3.0, 2.1 + extra * 0.15),
    windupDuration: Math.max(0.36, 0.48 - extra * 0.015),
  };
}

interface AttackPattern {
  name: string;
  windup: { x: number; y: number };
  follow: { x: number; y: number };
  isThrust: boolean;
  isHighSweep: boolean; // Can be ducked under with [Ctrl]!
  isCrushing: boolean; // Crushes passive blocks; demands Active Parry or Dodge!
  isLow?: boolean; // Low shin cut: cannot be ducked, punishes crouching turtles
}

const ATTACK_PATTERNS: AttackPattern[] = [
  // 1. High Horizontal Neck Decapitator (DUCKABLE with [Ctrl]!)
  {
    name: 'High Neck Decapitator',
    windup: { x: 0.96, y: 0.56 },
    follow: { x: -0.96, y: 0.48 },
    isThrust: false,
    isHighSweep: true,
    isCrushing: false,
  },
  // 2. Reverse High Horizontal Sweep (DUCKABLE with [Ctrl]!)
  {
    name: 'Reverse High Sweep',
    windup: { x: -0.96, y: 0.54 },
    follow: { x: 0.96, y: 0.46 },
    isThrust: false,
    isHighSweep: true,
    isCrushing: false,
  },
  // 3. High Right Zornhau -> Lower Left diagonal cleave
  {
    name: 'Right Wrath Cleave',
    windup: { x: 0.86, y: 0.80 },
    follow: { x: -0.86, y: -0.58 },
    isThrust: false,
    isHighSweep: false,
    isCrushing: false,
  },
  // 4. High Left -> Lower Right diagonal cleave
  {
    name: 'Left Wrath Cleave',
    windup: { x: -0.86, y: 0.80 },
    follow: { x: 0.86, y: -0.58 },
    isThrust: false,
    isHighSweep: false,
    isCrushing: false,
  },
  // 5. Crimson Crushing Overhead Splitter (Breaks passive guard -> Active Parry or Sidestep!)
  {
    name: 'Crushing Overhead',
    windup: { x: 0.05, y: 0.98 },
    follow: { x: -0.05, y: -0.78 },
    isThrust: false,
    isHighSweep: false,
    isCrushing: true,
  },
  // 6. Low Rising Fang Cut
  {
    name: 'Rising Fang Cut',
    windup: { x: -0.78, y: -0.62 },
    follow: { x: 0.78, y: 0.66 },
    isThrust: false,
    isHighSweep: false,
    isCrushing: false,
  },
  // 7. Heart Piercer Lunge Thrust
  {
    name: 'Heart Piercer Thrust',
    windup: { x: 0.12, y: -0.14 },
    follow: { x: 0.0, y: 0.08 },
    isThrust: true,
    isHighSweep: false,
    isCrushing: false,
  },
  // 8. Mordschlag / Murder-Stroke: pommel-first hammer blow, eats passive guards
  {
    name: 'Murder Stroke',
    windup: { x: 0.02, y: 0.94 },
    follow: { x: -0.02, y: -0.62 },
    isThrust: false,
    isHighSweep: false,
    isCrushing: true,
  },
  // 9. Throat Feint Thrust (looks like a high cut, arrives as a point)
  {
    name: 'Throat Feint Thrust',
    windup: { x: 0.14, y: 0.38 },
    follow: { x: 0.0, y: 0.16 },
    isThrust: true,
    isHighSweep: false,
    isCrushing: false,
  },
  // 10. Low Shin Cut: punishes crouching and greedy low lunges
  {
    name: 'Low Shin Cut',
    windup: { x: 0.86, y: -0.42 },
    follow: { x: -0.78, y: -0.72 },
    isThrust: false,
    isHighSweep: false,
    isCrushing: false,
    isLow: true,
  },
];

export class EnemyDuelist {
  public root: THREE.Group;
  public archetype: DuelistArchetype;
  public weaponSpec: WeaponSpec;
  public weaponRig: BuiltWeaponRig;
  public trainingWeapon: THREE.Group;
  public bladeState: BladeActuatorState;
  public trail: BladeRibbonTrail;

  public position = new THREE.Vector3(0, 0, -3.4);
  public velocity = new THREE.Vector3();
  public facingYaw = 0;

  public hp: number;
  public maxHp: number;
  public poise: number;
  public armor: Record<ArmorZoneId, ArmorPieceState>;

  public phase: EnemyPhase = 'stalk';
  public phaseTimer = 0.75;
  public invulnTimer = 0;
  public currentSwingIsCrushing = false;
  public currentSwingIsHigh = false;
  public closeDodgeTriggeredThisSwing = false;
  public headSevered = false;
  public armSevered = false;
  public leftArmSevered = false;
  public legsSevered = false;
  public bisected = false;

  // --- v0.4 duel mind ---
  public intent: DuelIntent = 'probe';
  public breath = 1;
  public anticipation = 0;
  public isStopCutting = false;
  public landedHitThisSwing = false;
  public windupTotal = 0.5;
  public punishFlash = 0;
  /** Increments every time he commits to a cut — lets the HUD play his grunt. */
  public attackCueSerial = 0;
  public hurtCueSerial = 0;
  public headRig: HumanHeadRig | null = null;
  private stopCutTimer = 0;
  private riposteCooldown = 0;
  private riposteAfterStopCut = 0;
  private didSlipThisWindup = false;
  private counterParryReady = false;
  private slipReady = false;
  private intentSwitchTimer = 0;
  private baitTimer = 0;
  private sideMemory: number[] = [];
  private bleedTimer = 0;
  private wounds: THREE.Mesh[] = [];
  private deathTime = 0;
  public bleedRate = 0;

  public prevHiltWorld = new THREE.Vector3();
  public prevTipWorld = new THREE.Vector3();
  public hiltWorld = new THREE.Vector3();
  public tipWorld = new THREE.Vector3();
  public bladeMidVelocity = new THREE.Vector3();

  private pelvisGroup: THREE.Group;
  private torsoGroup: THREE.Group;
  private headGroup: THREE.Group;
  private capeMesh: THREE.Mesh | null = null;
  private rightShoulder: THREE.Group;
  private leftShoulder: THREE.Group;
  private handMount: THREE.Group;
  private leftLeg: THREE.Group;
  private rightLeg: THREE.Group;
  private telegraphGlow: THREE.Mesh;

  private currentPattern: AttackPattern = ATTACK_PATTERNS[2];
  private comboRemaining = 0;
  private didFeintThisWindup = false;
  private strafeDir = 1;
  private strafeSwitchTimer = 1.8;
  private ragdollFallAngle = 0;
  private ragdollFallVel = 0;
  private gaitTime = 0;
  private torsoRecoilPitch = 0;
  private torsoRecoilRoll = 0;

  constructor(
    scene: THREE.Scene,
    mats: ArenaMaterialLibrary,
    archetype: DuelistArchetype,
    difficultyScale = 1.0
  ) {
    this.archetype = archetype;
    this.weaponSpec = WEAPON_SPECS[archetype.weaponId];
    this.maxHp = Math.round(archetype.maxHp * difficultyScale);
    this.hp = this.maxHp;
    this.poise = archetype.poiseMax;
    this.bladeState = createBladeActuatorState(this.weaponSpec);
    // Boost enemy blade durability slightly on higher tiers so sword-fights have epic multi-parry rallies!
    const swordDurBoost = 1 + (archetype.tier - 1) * 0.22;
    this.bladeState.durability = this.weaponSpec.maxDurability * swordDurBoost;

    this.root = new THREE.Group();
    this.root.scale.setScalar(archetype.scale);
    scene.add(this.root);

    const armorMat = archetype.darkArmor ? mats.armorPlateBlack : mats.armorPlateBright;
    const trimMat = archetype.goldTrim ? mats.pommelBronze : mats.crossguardIron;
    const clothMat = archetype.crimsonCloth ? mats.tabardCrimson : mats.tabardObsidian;

    // Pelvis & Unarmored Mail/Cloth Lower Gap
    this.pelvisGroup = new THREE.Group();
    this.pelvisGroup.position.y = 0.94;
    this.root.add(this.pelvisGroup);

    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.24), mats.armorMail);
    this.pelvisGroup.add(hips);

    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.27, 0.36, 10), clothMat);
    skirt.position.y = -0.14;
    skirt.scale.set(1.05, 1, 0.78);
    skirt.castShadow = true;
    this.pelvisGroup.add(skirt);

    const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.26), trimMat);
    beltBuckle.position.y = -0.01;
    this.pelvisGroup.add(beltBuckle);

    const buildLeg = (xOff: number) => {
      const leg = new THREE.Group();
      leg.position.set(xOff, -0.06, 0);
      const thigh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.088, 0.072, 0.44, 10),
        mats.armorMail
      );
      thigh.position.y = -0.22;
      thigh.castShadow = true;
      leg.add(thigh);

      const kneeCop = new THREE.Mesh(new THREE.DodecahedronGeometry(0.078, 0), armorMat);
      kneeCop.position.set(0, -0.44, 0.03);
      leg.add(kneeCop);

      const greave = new THREE.Mesh(
        new THREE.CylinderGeometry(0.072, 0.056, 0.44, 10),
        armorMat
      );
      greave.position.y = -0.66;
      greave.castShadow = true;
      leg.add(greave);

      const sabaton = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.24), armorMat);
      sabaton.position.set(0, -0.86, 0.05);
      leg.add(sabaton);
      this.pelvisGroup.add(leg);
      return leg;
    };

    this.leftLeg = buildLeg(-0.115);
    this.rightLeg = buildLeg(0.115);

    // Torso Base (Under-armor chainmail hauberk + surcoat always remains when cuirass shatters!)
    this.torsoGroup = new THREE.Group();
    this.torsoGroup.position.y = 0.08;
    this.pelvisGroup.add(this.torsoGroup);

    const innerHauberk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.205, 0.165, 0.46, 10),
      mats.armorMail
    );
    innerHauberk.scale.set(1.08, 1, 0.74);
    innerHauberk.position.y = 0.24;
    innerHauberk.castShadow = true;
    this.torsoGroup.add(innerHauberk);

    const innerSurcoat = new THREE.Mesh(
      new THREE.BoxGeometry(0.21, 0.44, 0.255),
      clothMat
    );
    innerSurcoat.position.y = 0.23;
    this.torsoGroup.add(innerSurcoat);

    // Flowing Medieval Cape / Mantle for Elite & Boss Knights!
    if (archetype.hasCape) {
      const capeGeo = new THREE.PlaneGeometry(0.58, 1.12, 4, 6);
      this.capeMesh = new THREE.Mesh(
        capeGeo,
        new THREE.MeshStandardMaterial({
          color: archetype.crimsonCloth ? 0x5c0e14 : 0x181522,
          roughness: 0.88,
          side: THREE.DoubleSide,
        })
      );
      this.capeMesh.position.set(0, 0.02, -0.19);
      this.capeMesh.rotation.x = 0.16;
      this.capeMesh.castShadow = true;
      this.torsoGroup.add(this.capeMesh);
    }

    // DETACHABLE ARMOR PIECE 1: Cuirass Breastplate (with ornate gothic ribs!)
    const cuirassGroup = new THREE.Group();
    cuirassGroup.position.set(0, 0.25, 0);
    this.torsoGroup.add(cuirassGroup);

    const breastplate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.238, 0.186, 0.47, 10),
      armorMat
    );
    breastplate.scale.set(1.13, 1, 0.79);
    breastplate.castShadow = true;
    breastplate.receiveShadow = true;
    cuirassGroup.add(breastplate);

    // Gilded Gothic V-ribs on chestplate
    for (const sgn of [-1, 1]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.32, 0.025), trimMat);
      rib.position.set(sgn * 0.08, 0.02, 0.185);
      rib.rotation.z = -sgn * 0.28;
      cuirassGroup.add(rib);
    }
    const centerCrest = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.40, 0.03), trimMat);
    centerCrest.position.set(0, 0.0, 0.19);
    cuirassGroup.add(centerCrest);

    // DETACHABLE ARMOR PIECES 2 & 3: Ornate Layered Pauldrons (Right & Left Shoulders)
    const buildPauldronGroup = (sgn: number) => {
      const pg = new THREE.Group();
      pg.position.set(sgn * 0.275, 0.44, 0);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.142, 10, 8), armorMat);
      dome.scale.set(1.12, 0.88, 1.04);
      dome.castShadow = true;
      pg.add(dome);

      // Haute-piece vertical neck-guard blade on pauldron!
      const haute = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.14, 0.16), trimMat);
      haute.position.set(-sgn * 0.06, 0.09, 0);
      haute.rotation.z = sgn * 0.22;
      pg.add(haute);

      this.torsoGroup.add(pg);
      return pg;
    };

    const rightPauldronGroup = buildPauldronGroup(-1);
    const leftPauldronGroup = buildPauldronGroup(1);

    // Head Base (Chainmail Coif Head underneath so knocking off the helmet reveals the warrior's head!)
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.55, 0);
    this.torsoGroup.add(this.headGroup);

    const neckGorget = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.112, 0.11, 10),
      mats.armorMail
    );
    neckGorget.position.y = 0.04;
    this.headGroup.add(neckGorget);

    // Mail collar + aventail hanging BELOW the chin (never covers the face)
    const coifCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.079, 0.019, 6, 14),
      mats.armorMail
    );
    coifCollar.rotation.x = Math.PI / 2;
    coifCollar.position.y = 0.088;
    this.headGroup.add(coifCollar);

    const aventail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.098, 0.075, 12, 1, true),
      mats.armorMail
    );
    aventail.position.y = 0.045;
    this.headGroup.add(aventail);

    const headSKinVariants = [0, 1, 2];
    this.headRig = buildHumanHead(mats.human, {
      skinIndex: headSKinVariants[(archetype.tier + 1) % 3],
      irisIndex: archetype.tier % 4,
      hair: archetype.tier >= 3 ? 'bald' : 'short',
      beard: archetype.tier >= 3 ? 'full' : 'stubble',
      scar: archetype.tier >= 2,
      hairGrey: archetype.tier >= 4,
    });
    this.headRig.group.position.set(0, 0.19, 0.012);
    this.headRig.group.scale.setScalar(1.02);
    this.headRig.setMouthOpen(0);
    this.headGroup.add(this.headRig.group);

    // DETACHABLE ARMOR PIECE 4: Ornate Medieval Greathelm / Horned / Winged Helm!
    const helmGroup = new THREE.Group();
    helmGroup.position.set(0, 0.19, 0);
    this.headGroup.add(helmGroup);

    if (archetype.openFace) {
      // Nasal / barbute: brow band, skull cap and a single nasal bar — FACE VISIBLE.
      const skullCap = new THREE.Mesh(
        new THREE.SphereGeometry(0.128, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.42),
        armorMat
      );
      skullCap.position.y = 0.045;
      skullCap.castShadow = true;
      helmGroup.add(skullCap);

      const browBand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.128, 0.13, 0.036, 16, 1, true),
        trimMat
      );
      browBand.position.y = 0.058;
      helmGroup.add(browBand);

      // Nasal bar: brow ridge down to the bridge of the nose only — eyes stay visible
      const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.072, 0.022), armorMat);
      nasal.position.set(0, 0.014, 0.126);
      helmGroup.add(nasal);

      const nasalRidge = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.068, 0.012), trimMat);
      nasalRidge.position.set(0, 0.014, 0.137);
      helmGroup.add(nasalRidge);

      for (const sgn of [-1, 1]) {
        const cheekGuard = new THREE.Mesh(
          new THREE.BoxGeometry(0.026, 0.072, 0.05),
          armorMat
        );
        cheekGuard.position.set(sgn * 0.09, -0.048, 0.072);
        cheekGuard.rotation.z = -sgn * 0.16;
        helmGroup.add(cheekGuard);
      }
    } else {
      const helmShell = new THREE.Mesh(
        new THREE.CylinderGeometry(0.122, 0.134, 0.26, 12),
        armorMat
      );
      helmShell.castShadow = true;
      helmGroup.add(helmShell);

      const helmCrown = new THREE.Mesh(new THREE.SphereGeometry(0.124, 12, 8), armorMat);
      helmCrown.position.y = 0.10;
      helmGroup.add(helmCrown);
    }

    // Cross face-plate + visor slit only exist on CLOSED greathelms — an open-faced
    // nasal helm must never have a steel bar across the man's eyes.
    if (!archetype.openFace) {
      const faceCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.22, 0.03), trimMat);
      faceCrossV.position.set(0, -0.01, 0.122);
      helmGroup.add(faceCrossV);

      const visorSlit = new THREE.Mesh(
        new THREE.BoxGeometry(0.17, 0.026, 0.05),
        new THREE.MeshBasicMaterial({
          color: archetype.tier >= 4 ? 0xff6e1a : 0x090b10,
        })
      );
      visorSlit.position.set(0, 0.02, 0.112);
      helmGroup.add(visorSlit);
    }

    // Ornate Horn / Wing / Crown Crests!
    if (archetype.hornStyle === 'crescent') {
      const crescent = new THREE.Mesh(
        new THREE.TorusGeometry(0.11, 0.014, 6, 16, Math.PI * 1.25),
         mats.pommelBronze
      );
      crescent.position.set(0, 0.17, 0.09);
      crescent.rotation.z = -Math.PI * 0.12;
      helmGroup.add(crescent);
    } else if (archetype.hornStyle === 'wings') {
      for (const sgn of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.28, 0.14), trimMat);
        wing.position.set(sgn * 0.15, 0.14, -0.02);
        wing.rotation.z = -sgn * 0.38;
        helmGroup.add(wing);
      }
    } else if (archetype.hornStyle === 'bullHorns') {
      for (const sgn of [-1, 1]) {
        const hornBase = new THREE.Mesh(
          new THREE.ConeGeometry(0.034, 0.26, 8),
          mats.pommelBronze
        );
        hornBase.position.set(sgn * 0.17, 0.16, 0.02);
        hornBase.rotation.z = -sgn * 0.72;
        hornBase.rotation.x = 0.25;
        helmGroup.add(hornBase);
      }
    } else if (archetype.hornStyle === 'colossusCrown') {
      // Towering Crown + Twin Great Demon/Dragon Horns!
      for (let c = -2; c <= 2; c++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.15, 5), mats.pommelBronze);
        spike.position.set(c * 0.048, 0.22, 0.03);
        helmGroup.add(spike);
      }
      for (const sgn of [-1, 1]) {
        const greatHorn = new THREE.Mesh(
          new THREE.ConeGeometry(0.042, 0.34, 8),
          mats.armorPlateBlack
        );
        greatHorn.position.set(sgn * 0.19, 0.21, 0.02);
        greatHorn.rotation.z = -sgn * 0.58;
        greatHorn.rotation.x = 0.32;
        helmGroup.add(greatHorn);
      }
    }

    const aMult = archetype.armorMultiplier * difficultyScale;
    this.armor = {
      helm: {
        id: 'helm',
        nameZh: '头盔',
        hp: Math.round(58 * aMult),
        maxHp: Math.round(58 * aMult),
        broken: false,
        meshGroup: helmGroup,
      },
      cuirass: {
        id: 'cuirass',
        nameZh: '胸甲',
        hp: Math.round(92 * aMult),
        maxHp: Math.round(92 * aMult),
        broken: false,
        meshGroup: cuirassGroup,
      },
      rightPauldron: {
        id: 'rightPauldron',
        nameZh: '右肩甲',
        hp: Math.round(48 * aMult),
        maxHp: Math.round(48 * aMult),
        broken: false,
        meshGroup: rightPauldronGroup,
      },
      leftPauldron: {
        id: 'leftPauldron',
        nameZh: '左肩甲',
        hp: Math.round(48 * aMult),
        maxHp: Math.round(48 * aMult),
        broken: false,
        meshGroup: leftPauldronGroup,
      },
    };

    // Arms & Weapon Mount
    this.rightShoulder = new THREE.Group();
    this.rightShoulder.position.set(-0.25, 0.42, 0.04);
    this.torsoGroup.add(this.rightShoulder);

    const rUpper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.062, 0.054, 0.30, 8),
      mats.armorMail
    );
    rUpper.rotation.x = Math.PI / 2;
    rUpper.position.z = 0.14;
    this.rightShoulder.add(rUpper);

    const vambrace = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.048, 0.28, 8),
      armorMat
    );
    vambrace.rotation.x = Math.PI / 2;
    vambrace.position.z = 0.40;
    this.rightShoulder.add(vambrace);

    // Bare human fists gripping the weapon — the man inside the armour
    const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), mats.human.skins[1]);
    rHand.position.set(0, 0, 0.54);
    rHand.scale.set(0.78, 0.95, 1.2);
    rHand.castShadow = true;
    this.rightShoulder.add(rHand);

    this.leftShoulder = new THREE.Group();
    this.leftShoulder.position.set(0.25, 0.40, 0.04);
    this.torsoGroup.add(this.leftShoulder);

    const lArm = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.48, 8), armorMat);
    lArm.rotation.x = Math.PI / 2;
    lArm.position.z = 0.22;
    this.leftShoulder.add(lArm);

    const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 8), mats.human.skins[1]);
    lHand.position.set(0, 0, 0.48);
    lHand.scale.set(0.8, 0.95, 1.15);
    this.leftShoulder.add(lHand);

    this.handMount = new THREE.Group();
    this.torsoGroup.add(this.handMount);

    this.weaponRig = buildHistoricalWeapon(archetype.weaponId, mats);
    this.handMount.add(this.weaponRig.root);
    // Story-only wooden practice sword. It shares the same hand mount and pose
    // as the combat weapon, so the dialogue about stick work is visible, not lore-only.
    this.trainingWeapon = new THREE.Group();
    const staffLength = Math.min(0.98, Math.max(0.82, this.weaponSpec.bladeLength));
    const staff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.021, staffLength, 10, 1),
      mats.ashShaftWood
    );
    staff.position.y = staffLength * 0.5;
    staff.castShadow = true;
    this.trainingWeapon.add(staff);
    const wrapMat = new THREE.MeshStandardMaterial({ color: 0x3f3026, roughness: 0.96 });
    for (const y of [0.08, 0.13, 0.18, staffLength - 0.12]) {
      const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.012, 10), wrapMat);
      wrap.position.y = y;
      this.trainingWeapon.add(wrap);
    }
    this.trainingWeapon.visible = false;
    this.handMount.add(this.trainingWeapon);

    this.telegraphGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.025, this.weaponSpec.bladeLength * 0.86, 6),
      new THREE.MeshBasicMaterial({
        color: 0xffaa55,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.telegraphGlow.position.y = this.weaponSpec.bladeLength * 0.46;
    this.weaponRig.root.add(this.telegraphGlow);

    this.trail = new BladeRibbonTrail(scene, 14, 0xff944d);
    this.updateWeaponWorldTransforms(1 / 60, true);
  }

  public setTrainingWeapon(active: boolean): void {
    this.trainingWeapon.visible = active;
    this.weaponRig.root.visible = !active;
  }

  /**
   * Story close-ups go bare-headed. The nasal helm is correct for the duel, but
   * at 1.4 m it reads as a bucket over the eyes and hides the face the scene is
   * about. This only touches visibility; the helm's durability is untouched, so
   * the fight after the cutscene still starts with a helmet you can knock off.
   */
  public setHelmVisible(visible: boolean): void {
    const piece = this.armor.helm;
    if (!piece || piece.broken) return;
    piece.meshGroup.visible = visible;
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    scene.remove(this.trail.mesh);
  }

  public getTotalArmorRatio(): number {
    const pieces = Object.values(this.armor);
    const cur = pieces.reduce((acc, p) => acc + (p.broken ? 0 : p.hp), 0);
    const max = pieces.reduce((acc, p) => acc + p.maxHp, 0);
    return max > 0 ? cur / max : 0;
  }

  public getIntactArmorCount(): number {
    return Object.values(this.armor).filter((p) => !p.broken).length;
  }

  public getActiveBladeLength(): number {
    if (this.armSevered || this.bisected || this.legsSevered) return 0.08;
    const raw = this.bladeState.isBroken
      ? this.weaponRig.fractureLocalY
      : this.weaponSpec.bladeLength;
    return raw * this.archetype.scale;
  }

  /**
   * Detaches a shattered armor plate so it can fly across the stone floor as a 3D physics object!
   */
  public detachArmorPiece(zone: ArmorZoneId): {
    shardGroup: THREE.Group;
    worldPos: THREE.Vector3;
    worldQuat: THREE.Quaternion;
    pieceNameZh: string;
  } | null {
    const piece = this.armor[zone];
    if (!piece || piece.broken) return null;
    piece.broken = true;
    piece.hp = 0;
    if (zone === 'helm') this.splashFaceBlood();

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    piece.meshGroup.getWorldPosition(worldPos);
    piece.meshGroup.getWorldQuaternion(worldQuat);

    const clone = piece.meshGroup.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.setScalar(this.archetype.scale);

    piece.meshGroup.visible = false;

    return {
      shardGroup: clone,
      worldPos,
      worldQuat,
      pieceNameZh: piece.nameZh,
    };
  }

  public shatterSword(): {
    shardGroup: THREE.Group;
    worldPos: THREE.Vector3;
    worldQuat: THREE.Quaternion;
  } | null {
    if (this.bladeState.isBroken) return null;
    this.bladeState.isBroken = true;
    this.bladeState.durability = 0;

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    this.weaponRig.upperBladeGroup.getWorldPosition(worldPos);
    this.weaponRig.upperBladeGroup.getWorldQuaternion(worldQuat);

    this.weaponRig.upperBladeGroup.visible = false;
    this.weaponRig.fractureCap.visible = true;
    this.telegraphGlow.scale.y = 0.44;
    this.telegraphGlow.position.y = this.weaponRig.fractureLocalY * 0.5;

    const clone = this.weaponRig.createSeveredShard();
    clone.scale.setScalar(this.archetype.scale);

    return {
      shardGroup: clone,
      worldPos,
      worldQuat,
    };
  }

  /**
   * Lethal Decapitation Finisher: severs the entire 3D head + helm so it tumbles across the floor!
   */
  public severHead(): {
    shardGroup: THREE.Group;
    worldPos: THREE.Vector3;
    worldQuat: THREE.Quaternion;
  } | null {
    if (this.headSevered) return null;
    this.headSevered = true;
    this.armor.helm.broken = true;
    this.armor.helm.hp = 0;

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    this.headGroup.getWorldPosition(worldPos);
    this.headGroup.getWorldQuaternion(worldQuat);

    const clone = this.headGroup.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.setScalar(this.archetype.scale);

    this.headGroup.visible = false;

    const neckCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.075, 0.06, 10),
      new THREE.MeshStandardMaterial({ color: 0x6e060b, roughness: 0.25 })
    );
    neckCap.position.set(0, 0.54, 0.02);
    this.torsoGroup.add(neckCap);

    return { shardGroup: clone, worldPos, worldQuat };
  }

  /**
   * Visceral Sword-Arm Severing: severs the knight's right arm + weapon!
   */
  public severRightArm(): {
    shardGroup: THREE.Group;
    worldPos: THREE.Vector3;
    worldQuat: THREE.Quaternion;
  } | null {
    if (this.armSevered) return null;
    this.armSevered = true;
    this.armor.rightPauldron.broken = true;
    this.armor.rightPauldron.hp = 0;

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    this.rightShoulder.getWorldPosition(worldPos);
    this.rightShoulder.getWorldQuaternion(worldQuat);

    const armBundle = new THREE.Group();
    const armClone = this.rightShoulder.clone(true);
    armClone.position.set(0, 0, 0);
    armBundle.add(armClone);

    const wepClone = this.weaponRig.root.clone(true);
    wepClone.position.set(0, -0.05, 0.45);
    wepClone.rotation.set(Math.PI / 2, 0, 0);
    armBundle.add(wepClone);
    armBundle.scale.setScalar(this.archetype.scale);

    this.rightShoulder.visible = false;
    this.handMount.visible = false;

    const armStump = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0x6e060b, roughness: 0.25 })
    );
    armStump.position.copy(this.rightShoulder.position);
    this.torsoGroup.add(armStump);

    return { shardGroup: armBundle, worldPos, worldQuat };
  }

  /** Left-arm severing: the shield arm goes flying. */
  public severLeftArm(): {
    shardGroup: THREE.Group;
    worldPos: THREE.Vector3;
    worldQuat: THREE.Quaternion;
  } | null {
    if (this.leftArmSevered) return null;
    this.leftArmSevered = true;
    this.armor.leftPauldron.broken = true;
    this.armor.leftPauldron.hp = 0;

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    this.leftShoulder.getWorldPosition(worldPos);
    this.leftShoulder.getWorldQuaternion(worldQuat);

    const bundle = new THREE.Group();
    const clone = this.leftShoulder.clone(true);
    clone.position.set(0, 0, 0);
    bundle.add(clone);
    bundle.scale.setScalar(this.archetype.scale);

    this.leftShoulder.visible = false;
    const stump = new THREE.Mesh(
      new THREE.SphereGeometry(0.066, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x5d0509, roughness: 0.2 })
    );
    stump.position.copy(this.leftShoulder.position);
    this.torsoGroup.add(stump);

    return { shardGroup: bundle, worldPos, worldQuat };
  }

  /** Both legs hewn through: the knight collapses into a stump of a man. */
  public severLegs(): {
    shardGroup: THREE.Group;
    worldPos: THREE.Vector3;
    worldQuat: THREE.Quaternion;
  } | null {
    if (this.legsSevered) return null;
    this.legsSevered = true;

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    this.leftLeg.getWorldPosition(worldPos);
    this.leftLeg.getWorldQuaternion(worldQuat);

    const bundle = new THREE.Group();
    const lClone = this.leftLeg.clone(true);
    const rClone = this.rightLeg.clone(true);
    lClone.position.set(-0.115, -0.06, 0);
    rClone.position.set(0.115, -0.06, 0);
    bundle.add(lClone, rClone);
    bundle.scale.setScalar(this.archetype.scale);

    this.leftLeg.visible = false;
    this.rightLeg.visible = false;

    const hipGore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.10, 0.06, 10),
      new THREE.MeshStandardMaterial({ color: 0x5a0408, roughness: 0.22 })
    );
    hipGore.position.y = -0.08;
    this.pelvisGroup.add(hipGore);

    return { shardGroup: bundle, worldPos, worldQuat };
  }

  /** Clean waist bisection: the top half leaves the bottom half standing. */
  public bisectTorso(): {
    shardGroup: THREE.Group;
    worldPos: THREE.Vector3;
    worldQuat: THREE.Quaternion;
  } | null {
    if (this.bisected || this.headSevered) return null;
    this.bisected = true;

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    this.torsoGroup.getWorldPosition(worldPos);
    this.torsoGroup.getWorldQuaternion(worldQuat);

    const upper = this.torsoGroup.clone(true);
    upper.position.set(0, 0, 0);
    upper.rotation.set(0, 0, 0);
    upper.visible = true;
    const holder = new THREE.Group();
    holder.add(upper);
    holder.scale.setScalar(this.archetype.scale);

    this.torsoGroup.visible = false;
    this.handMount.visible = false;
    this.trail.clear();

    const waistGore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.155, 0.14, 0.05, 12),
      new THREE.MeshStandardMaterial({ color: 0x540307, roughness: 0.24 })
    );
    waistGore.position.set(0, 0.02, 0);
    this.pelvisGroup.add(waistGore);

    return { shardGroup: holder, worldPos, worldQuat };
  }

  /** Persistent bloody gash left where the blade opened the flesh. */
  public addWound(worldPoint: THREE.Vector3): void {
    if (!this.torsoGroup.visible) return;
    const local = this.torsoGroup.worldToLocal(worldPoint.clone());
    const radius = 0.026 + Math.random() * 0.024;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x5a0408,
      roughness: 0.16,
      metalness: 0.05,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
    });
    const dir = local.clone();
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize();
    const wound = new THREE.Mesh(new THREE.CircleGeometry(radius, 9), mat);
    wound.position.copy(local).addScaledVector(dir, 0.012);
    wound.scale.set(1, 0.45 + Math.random() * 0.9, 1);
    wound.rotation.z = Math.random() * Math.PI;
    wound.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    this.torsoGroup.add(wound);
    this.wounds.push(wound);
    if (this.wounds.length > 14) {
      const oldest = this.wounds.shift()!;
      this.torsoGroup.remove(oldest);
      (oldest.material as THREE.Material).dispose();
      oldest.geometry.dispose();
    }
  }

  /** Called when the greathelm shatters: blood sheets down the exposed face. */
  public splashFaceBlood(): void {
    if (!this.headRig || this.headSevered) return;
    const gore = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x6b0509, roughness: 0.14, transparent: true, opacity: 0.92 })
    );
    gore.position.set(-0.028, 0.048, 0.072);
    gore.scale.set(1.1, 1.6, 0.5);
    this.headRig.group.add(gore);
  }

  /**
   * Returns true if full stagger broke enemy poise; false if Boss tanked 1st parry and chains counter!
   */
  public receiveActiveParry(
    deflectX: number,
    deflectY: number,
    poiseDamage: number
  ): boolean {
    if (this.phase === 'dead') return true;
    this.poise -= poiseDamage;

    if (this.poise <= 0) {
      this.poise = this.archetype.poiseMax;
      this.comboRemaining = 0;
      this.currentSwingIsCrushing = false;
      this.phase = 'staggered';
      this.phaseTimer = 0.92;
      this.torsoRecoilPitch = -0.30;
      this.torsoRecoilRoll = deflectX * 0.26;
      applyBladeClashImpulse(this.bladeState, deflectX, deflectY, 7.2, 0.52);
      return true;
    } else {
      // Boss Poise held! Rebounds into a furious immediate chained counter-swing!
      this.torsoRecoilPitch = -0.14;
      applyBladeClashImpulse(this.bladeState, deflectX, 0.45, 5.2, 0.16);
      this.currentPattern =
        deflectX > 0 ? ATTACK_PATTERNS[2] : ATTACK_PATTERNS[3];
      this.phase = 'windup';
      this.phaseTimer = 0.29; // Fast thrilling 2nd strike for Consecutive Parry x2!!
      this.currentSwingIsCrushing = false;
      this.currentSwingIsHigh = false;
      return false;
    }
  }

  public applyPommelBashStagger(pushDirWorld: THREE.Vector3): void {
    if (this.phase === 'dead') return;
    const pl = Math.hypot(pushDirWorld.x, pushDirWorld.z) || 1;
    this.velocity.x += (pushDirWorld.x / pl) * (4.4 / this.archetype.scale);
    this.velocity.z += (pushDirWorld.z / pl) * (4.4 / this.archetype.scale);
    this.velocity.y = 0;
    this.poise = this.archetype.poiseMax;
    this.comboRemaining = 0;
    this.currentSwingIsCrushing = false;
    this.phase = 'staggered';
    this.phaseTimer = 0.72;
    this.torsoRecoilPitch = -0.34;
    applyBladeClashImpulse(this.bladeState, 0.8, 0.5, 5.5, 0.4);
  }

  public applyHitRecoil(damage: number, hitDirWorld: THREE.Vector3, heavyReaction: boolean): boolean {
    if (this.phase === 'dead') return false;
    this.hp = Math.max(0, this.hp - damage);
    this.invulnTimer = 0.17;
    this.hurtCueSerial++;

    // Ground-locked body: only the horizontal component of an impact may move him.
    const push = (heavyReaction ? 2.5 : 1.35) / this.archetype.scale;
    const planarLen = Math.hypot(hitDirWorld.x, hitDirWorld.z) || 1;
    this.velocity.x += (hitDirWorld.x / planarLen) * push;
    this.velocity.z += (hitDirWorld.z / planarLen) * push;
    this.velocity.y = 0;
    this.torsoRecoilPitch = heavyReaction ? -0.32 : -0.16;
    this.torsoRecoilRoll = (Math.random() - 0.5) * 0.3;

    if (this.hp <= 0) {
      this.phase = 'dead';
      this.ragdollFallVel = 2.6;
      this.headRig?.setMouthOpen(1);
      this.headRig?.setExpression(1);
      return true;
    }

    if (heavyReaction && this.phase !== 'swing') {
      this.phase = 'staggered';
      this.phaseTimer = 0.48;
      this.comboRemaining = 0;
    }
    return false;
  }

  public getHitZonesWorld(): {
    headCenter: THREE.Vector3;
    headRadius: number;
    leftShoulderCenter: THREE.Vector3;
    rightShoulderCenter: THREE.Vector3;
    shoulderRadius: number;
    chestBottom: THREE.Vector3;
    chestTop: THREE.Vector3;
    chestRadius: number;
    groinGapCenter: THREE.Vector3;
    groinGapRadius: number;
  } {
    const s = this.archetype.scale;
    const headCenter = new THREE.Vector3();
    this.headGroup.getWorldPosition(headCenter);
    headCenter.y += 0.19 * s;

    const rightShoulderCenter = new THREE.Vector3();
    this.rightShoulder.getWorldPosition(rightShoulderCenter);

    const leftShoulderCenter = new THREE.Vector3();
    this.leftShoulder.getWorldPosition(leftShoulderCenter);

    const chestBottom = new THREE.Vector3(this.position.x, 1.02 * s, this.position.z);
    const chestTop = new THREE.Vector3(this.position.x, 1.48 * s, this.position.z);

    // Unarmored groin / femoral / under-belt gap! Rewarding low crouch thrusts!
    const groinGapCenter = new THREE.Vector3(this.position.x, 0.78 * s, this.position.z);

    return {
      headCenter,
      headRadius: 0.20 * s,
      leftShoulderCenter,
      rightShoulderCenter,
      shoulderRadius: 0.19 * s,
      chestBottom,
      chestTop,
      chestRadius: 0.29 * s,
      groinGapCenter,
      groinGapRadius: 0.24 * s,
    };
  }

  public stepAI(
    dt: number,
    playerPos: THREE.Vector3,
    playerStancePos: { x: number; y: number },
    playerTipSpeed: number,
    arenaRadius: number,
    pillars: THREE.Vector2[],
    pillarRadius: number,
    ctx?: DuelContext
  ): void {
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.stopCutTimer > 0) {
      this.stopCutTimer = Math.max(0, this.stopCutTimer - dt);
      if (this.stopCutTimer <= 0) this.isStopCutting = false;
    }
    if (this.riposteCooldown > 0) this.riposteCooldown = Math.max(0, this.riposteCooldown - dt);
    if (this.punishFlash > 0) this.punishFlash = Math.max(0, this.punishFlash - dt * 1.4);

    const durRatio =
      this.bladeState.durability /
      (this.weaponSpec.maxDurability * (1 + (this.archetype.tier - 1) * 0.22));
    const crackMat = this.weaponRig.stressCracks.material as THREE.MeshBasicMaterial;
    crackMat.opacity = this.bladeState.isBroken ? 0 : Math.max(0, (0.75 - durRatio) * 1.25);

    if (this.phase === 'dead') {
      this.velocity.multiplyScalar(Math.exp(-dt * 6));
      this.velocity.y = 0;
      this.position.addScaledVector(this.velocity, dt);
      this.position.y = 0;
      this.clampArenaBounds(arenaRadius, pillars, pillarRadius);
      this.root.position.copy(this.position);

      // Authored collapse: knees buckle, then the trunk slumps forward.
      // Every key value is chosen so no limb ever crosses the flagstones.
      this.deathTime += dt;
      const k = Math.min(1, this.deathTime / 0.85);
      const e = 1 - Math.pow(1 - k, 3);
      const slump = Math.max(0, (k - 0.22) / 0.78);
      this.pelvisGroup.position.y = THREE.MathUtils.lerp(
        0.94,
        this.bisected ? 0.9 : 0.5,
        e
      );
      this.pelvisGroup.rotation.x = THREE.MathUtils.lerp(0, -0.26, e);
      if (!this.bisected) {
        this.torsoGroup.rotation.x = THREE.MathUtils.lerp(0, -1.02, slump);
        this.torsoGroup.rotation.z = THREE.MathUtils.lerp(0, 0.2, slump);
      }
      if (this.headRig && !this.headSevered) {
        this.headGroup.rotation.x = THREE.MathUtils.lerp(0, 0.5, slump);
      }
      this.trail.pushSample(this.hiltWorld, this.tipWorld, 0, 0xff944d);
      return;
    }

    if (this.legsSevered || this.bisected) {
      this.velocity.multiplyScalar(Math.exp(-dt * 6));
      this.velocity.y = 0;
      this.position.addScaledVector(this.velocity, dt);
      this.position.y = 0;
      this.clampArenaBounds(arenaRadius, pillars, pillarRadius);
      this.root.position.copy(this.position);
      this.pelvisGroup.position.y = THREE.MathUtils.lerp(
        this.pelvisGroup.position.y,
        this.bisected ? 0.94 : 0.34,
        Math.min(1, dt * 5)
      );
      if (this.bisected) {
        this.pelvisGroup.rotation.x = THREE.MathUtils.lerp(
          this.pelvisGroup.rotation.x,
          0.18,
          Math.min(1, dt * 4)
        );
      }
      this.phase = 'staggered';
      this.phaseTimer = Math.max(this.phaseTimer, 0.2);
      this.updateWeaponWorldTransforms(dt, false);
      this.trail.pushSample(this.hiltWorld, this.tipWorld, 0, 0xff944d);
      return;
    }

    const toPlayer = new THREE.Vector3().subVectors(playerPos, this.position);
    toPlayer.y = 0;
    const distToPlayer = toPlayer.length();
    const desiredYaw = Math.atan2(toPlayer.x, toPlayer.z);
    let yawDiff = desiredYaw - this.facingYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const turnRate = this.phase === 'staggered' ? 2.4 : 8.2;
    this.facingYaw += yawDiff * Math.min(1, dt * turnRate);

    const idealDist = this.getActiveBladeLength() + 0.88;
    const forward = new THREE.Vector3(Math.sin(this.facingYaw), 0, Math.cos(this.facingYaw));
    const right = new THREE.Vector3(forward.z, 0, -forward.x);

    this.strafeSwitchTimer -= dt;
    if (this.strafeSwitchTimer <= 0) {
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
      this.strafeSwitchTimer = 1.3 + Math.random() * 1.6;
    }

    const desiredVel = new THREE.Vector3();
    if (this.phase === 'stalk') {
      const distErr = distToPlayer - idealDist;
      const moveFwd =
        THREE.MathUtils.clamp(distErr * 2.1, -1.7, 2.75) * this.archetype.aggression;
      desiredVel.addScaledVector(forward, moveFwd);
      desiredVel.addScaledVector(right, this.strafeDir * 1.45 * this.archetype.aggression);
      // Intent shapes the footwork: backing off, baiting, or lunging in for the kill.
      if (this.intent === 'recover') {
        desiredVel.addScaledVector(forward, -1.55);
        desiredVel.addScaledVector(right, this.strafeDir * 1.1);
      } else if (this.intent === 'bait') {
        desiredVel.addScaledVector(forward, -0.5);
      } else if (this.intent === 'pressure') {
        desiredVel.addScaledVector(forward, 1.15);
      } else if (this.intent === 'punish' || this.intent === 'read') {
        desiredVel.addScaledVector(forward, 1.95);
      }
    } else if (this.phase === 'windup') {
      desiredVel.addScaledVector(forward, distToPlayer > idealDist * 0.85 ? 1.85 : 0.35);
    } else if (this.phase === 'swing') {
      desiredVel.addScaledVector(forward, distToPlayer > 1.12 ? 2.55 : 0.15);
    } else if (this.phase === 'recover') {
      desiredVel.addScaledVector(forward, -1.25);
      desiredVel.addScaledVector(right, this.strafeDir * 0.95);
    } else if (this.phase === 'staggered') {
      desiredVel.addScaledVector(forward, -0.65);
    }

    this.velocity.lerp(desiredVel, Math.min(1, dt * 9.0));
    this.velocity.y = 0;
    this.position.addScaledVector(this.velocity, dt);
    this.position.y = 0;

    const afterToPlayer = new THREE.Vector3().subVectors(this.position, playerPos);
    afterToPlayer.y = 0;
    const minBodyDist = 1.02;
    if (afterToPlayer.length() < minBodyDist) {
      if (afterToPlayer.lengthSq() < 1e-4) afterToPlayer.set(0, 0, -1);
      afterToPlayer.normalize().multiplyScalar(minBodyDist);
      this.position.x = playerPos.x + afterToPlayer.x;
      this.position.z = playerPos.z + afterToPlayer.z;
    }

    this.clampArenaBounds(arenaRadius, pillars, pillarRadius);
    this.root.position.copy(this.position);
    this.root.rotation.y = this.facingYaw;

    const speedHoriz = Math.hypot(this.velocity.x, this.velocity.z);
    this.gaitTime += speedHoriz * dt * 4.5;
    const stride = Math.min(0.45, speedHoriz * 0.17);
    this.leftLeg.rotation.x = Math.sin(this.gaitTime) * stride;
    this.rightLeg.rotation.x = -Math.sin(this.gaitTime) * stride;
    this.pelvisGroup.position.y = 0.94 - Math.abs(Math.cos(this.gaitTime)) * stride * 0.08;

    if (this.capeMesh) {
      this.capeMesh.rotation.x = 0.16 + Math.min(0.45, speedHoriz * 0.12) + Math.sin(this.gaitTime) * 0.05;
    }

    this.torsoRecoilPitch *= Math.exp(-dt * 7.5);
    this.torsoRecoilRoll *= Math.exp(-dt * 7.5);

    this.phaseTimer -= dt;
    let powerGrip = false;
    let thrustHeld = false;
    const glowMat = this.telegraphGlow.material as THREE.MeshBasicMaterial;

    if (this.phase === 'stalk') {
      glowMat.opacity = THREE.MathUtils.lerp(glowMat.opacity, 0.0, dt * 10);
      this.poise = Math.min(this.archetype.poiseMax, this.poise + dt * 0.45);

      // ================= STRATEGIC INTENT LAYER (the mind game) =================
      this.breath = Math.min(1, this.breath + dt * (this.intent === 'recover' ? 0.62 : 0.24));
      this.anticipation = Math.max(0, this.anticipation - dt * 0.16);
      this.intentSwitchTimer -= dt;
      if (this.intentSwitchTimer <= 0) {
        this.chooseIntent(ctx, distToPlayer);
        this.intentSwitchTimer = 0.24 + Math.random() * 0.22;
      }
      if (this.baitTimer > 0) this.baitTimer -= dt;

      // A whiff is punished IMMEDIATELY — no polite waiting for the intent tick.
      if (
        ctx &&
        ctx.playerJustWhiffed &&
        this.riposteCooldown <= 0 &&
        distToPlayer < this.getActiveBladeLength() + 1.35
      ) {
        this.riposteCooldown = 1.1;
        this.intent = 'punish';
        this.punishFlash = 1;
        this.launchAttack(playerStancePos, 0.24);
      }

      // Baiting guard: deliberately sloppy & low, practically begging for a greedy cut
      const isLuring = this.intent === 'bait';
      const guardX = isLuring
        ? 0.16 + Math.sin(this.gaitTime * 0.8) * 0.12
        : Math.sin(this.gaitTime * 0.5) * 0.52;
      const guardY = isLuring
        ? -0.30 + Math.cos(this.gaitTime * 0.6) * 0.14
        : 0.25 + Math.cos(this.gaitTime * 0.38) * 0.28;

      if (playerTipSpeed > 2.9 && distToPlayer < idealDist + 0.95) {
        const mirrorX = -playerStancePos.x * 0.94;
        const mirrorY = THREE.MathUtils.clamp(playerStancePos.y * 0.95, -0.55, 0.85);
        this.bladeState.target.x +=
          (mirrorX - this.bladeState.target.x) *
          Math.min(1, dt * (9 + 14 * this.archetype.parrySkill));
        this.bladeState.target.y +=
          (mirrorY - this.bladeState.target.y) *
          Math.min(1, dt * (9 + 14 * this.archetype.parrySkill));
      } else {
        this.bladeState.target.x += (guardX - this.bladeState.target.x) * Math.min(1, dt * 5.0);
        this.bladeState.target.y += (guardY - this.bladeState.target.y) * Math.min(1, dt * 5.0);
      }

      // --- TRAP SPRUNG: greedy swing into a bait -> Absetzen stop-cut ---
      if (
        isLuring &&
        ctx &&
        (ctx.playerCommitted || playerTipSpeed > 3.6) &&
        distToPlayer < idealDist + 1.05
      ) {
        this.isStopCutting = true;
        this.stopCutTimer = 0.32;
        this.baitTimer = 0;
        this.anticipation = Math.min(1, this.anticipation + 0.55);
        this.bladeState.target.x = -Math.sign(playerStancePos.x || 1) * 0.5;
        this.bladeState.target.y = 0.46;
        if (this.riposteAfterStopCut <= 0) this.riposteAfterStopCut = 0.20;
      }

      if (this.riposteAfterStopCut > 0) {
        this.riposteAfterStopCut -= dt;
        if (this.riposteAfterStopCut <= 0) {
          this.isStopCutting = false;
          this.intent = 'read';
          this.launchAttack(playerStancePos, 0.20);
        }
      }

      // --- READ: your repeated cut gets pre-empted by a snap counter ---
      if (
        this.intent === 'read' &&
        ctx &&
        ctx.playerCommitted &&
        this.riposteCooldown <= 0 &&
        distToPlayer < idealDist + 0.95
      ) {
        this.riposteCooldown = 2.4;
        this.punishFlash = 1;
        this.anticipation = Math.max(0, this.anticipation - 0.45);
        this.launchAttack(playerStancePos, 0.17);
      }

      if (
        this.phase === 'stalk' &&
        this.phaseTimer <= 0 &&
        distToPlayer < idealDist + 0.72 &&
        this.intent !== 'recover' &&
        this.baitTimer <= 0
      ) {
        this.launchAttack(playerStancePos, 0);
      }
    } else if (this.phase === 'windup') {
      // Elite footwork: slip off the line of your incoming edge instead of eating it
      if (
        this.slipReady &&
        !this.didSlipThisWindup &&
        ctx &&
        ctx.playerCommitted &&
        distToPlayer < idealDist + 0.9
      ) {
        this.didSlipThisWindup = true;
        this.slipReady = false;
        this.velocity.addScaledVector(right, this.strafeDir * 4.6);
        this.torsoRecoilRoll = this.strafeDir * 0.2;
      }

      // Counter-parry: a skilled duelist aborts his cut and stops yours cold.
      if (
        this.counterParryReady &&
        ctx &&
        ctx.playerCommitted &&
        !this.isStopCutting &&
        distToPlayer < idealDist + 0.85
      ) {
        this.counterParryReady = false;
        this.isStopCutting = true;
        this.stopCutTimer = 0.26;
        this.phaseTimer = Math.min(this.phaseTimer + 0.10, this.windupTotal);
        this.bladeState.target.x = -Math.sign(playerStancePos.x || 1) * 0.55;
        this.bladeState.target.y = 0.44;
      }

      // Feint check halfway through windup for skilled duelists!
      if (
        !this.didFeintThisWindup &&
        this.phaseTimer < this.windupTotal * 0.45 &&
        Math.random() < this.archetype.feintChance * dt * 8
      ) {
        this.didFeintThisWindup = true;
        this.currentPattern =
          this.currentPattern.windup.x > 0 ? ATTACK_PATTERNS[3] : ATTACK_PATTERNS[2];
        this.currentSwingIsCrushing = false;
        this.currentSwingIsHigh = false;
        this.phaseTimer += 0.22;
        this.windupTotal += 0.22;
      }

      glowMat.color.setHex(this.currentPattern.isCrushing ? 0xff3b2f : 0xffaa55);
      glowMat.opacity = THREE.MathUtils.lerp(
        glowMat.opacity,
        this.currentPattern.isCrushing ? 0.72 : 0.38,
        dt * 11
      );
      this.bladeState.target.x = this.currentPattern.windup.x;
      this.bladeState.target.y = this.currentPattern.windup.y;
      this.torsoRecoilPitch = 0.16;
      this.headRig?.setExpression(0.75);

      if (this.phaseTimer <= 0) {
        this.phase = 'swing';
        this.closeDodgeTriggeredThisSwing = false;
        this.landedHitThisSwing = false;
        this.currentSwingIsCrushing = this.currentPattern.isCrushing;
        this.currentSwingIsHigh = this.currentPattern.isHighSweep;
        this.phaseTimer = this.currentPattern.isThrust ? 0.32 : 0.36;
        this.bladeState.target.x = this.currentPattern.follow.x;
        this.bladeState.target.y = this.currentPattern.follow.y;
        this.breath = Math.max(0, this.breath - 0.09);
      }
    } else if (this.phase === 'swing') {
      powerGrip = true;
      thrustHeld = this.currentPattern.isThrust;
      glowMat.opacity = THREE.MathUtils.lerp(glowMat.opacity, 0.58, dt * 14);
      this.bladeState.target.x = this.currentPattern.follow.x;
      this.bladeState.target.y = this.currentPattern.follow.y;
      this.torsoRecoilPitch = -0.18;

      if (this.phaseTimer <= 0) {
        const whiffed = !this.landedHitThisSwing;
        this.currentSwingIsCrushing = false;
        this.currentSwingIsHigh = false;
        this.headRig?.setExpression(0.15);
        if (whiffed) {
          // Committed cut that hit nothing: wide open, this is YOUR window.
          this.intent = 'recover';
          this.phase = 'recover';
          this.phaseTimer = 0.62 + Math.random() * 0.2;
          this.breath = Math.max(0, this.breath - 0.14);
        } else if (this.comboRemaining > 0 && distToPlayer < idealDist + 0.9) {
          // Chain directly into flowing follow-up cut!
          this.comboRemaining--;
          const prevFollowX = this.currentPattern.follow.x;
          this.currentPattern =
            prevFollowX < 0 ? ATTACK_PATTERNS[3] : ATTACK_PATTERNS[2];
          this.didFeintThisWindup = true; // no double-feint mid-combo
          this.phase = 'windup';
          this.phaseTimer = this.archetype.windupDuration * 0.64;
        } else {
          this.phase = 'recover';
          this.phaseTimer = (0.30 + Math.random() * 0.20) / this.archetype.aggression;
        }
      }
    } else if (this.phase === 'recover') {
      glowMat.opacity = THREE.MathUtils.lerp(glowMat.opacity, 0.0, dt * 12);
      if (this.phaseTimer <= 0) {
        this.phase = 'stalk';
        this.phaseTimer = (0.32 + Math.random() * 0.42) / this.archetype.aggression;
      }
    } else if (this.phase === 'staggered') {
      glowMat.opacity = 0;
      this.currentSwingIsCrushing = false;
      this.currentSwingIsHigh = false;
      if (this.phaseTimer <= 0) {
        this.phase = 'stalk';
        this.phaseTimer = 0.25;
      }
    }

    const subSteps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const subDt = dt / subSteps;
    const aiParams = {
      ...DEFAULT_FEEL_PARAMS,
      muscleTorqueScale: 1.02 * this.archetype.aggression,
    };
    for (let s = 0; s < subSteps; s++) {
      stepBladeActuator(
        this.bladeState,
        this.weaponSpec,
        aiParams,
        powerGrip,
        thrustHeld,
        subDt
      );
    }

    this.torsoGroup.rotation.x = -this.bladeState.pos.y * 0.14 + this.torsoRecoilPitch;
    this.torsoGroup.rotation.y = this.bladeState.pos.x * 0.22;
    this.torsoGroup.rotation.z = this.torsoRecoilRoll;

    this.updateWeaponWorldTransforms(dt, false);

    const trailHue = this.currentSwingIsCrushing ? 0xff3b2f : 0xff7b38;
    const trailIntensity =
      this.phase === 'swing'
        ? Math.min(0.95, Math.max(0, (this.bladeState.tipSpeed - 2.1) * 0.17))
        : 0.0;
    this.trail.pushSample(this.hiltWorld, this.tipWorld, trailIntensity, trailHue);
  }

  private pickNextPattern(playerStancePos: { x: number; y: number }): void {
    const candidates = ATTACK_PATTERNS.filter(
      (p) =>
        (!p.isCrushing || this.archetype.tier >= 2) &&
        (!p.isLow || this.archetype.tier >= 2) &&
        p.name !== this.currentPattern.name
    ).sort((a, b) => {
      const dA = Math.hypot(-a.windup.x - playerStancePos.x, a.windup.y - playerStancePos.y);
      const dB = Math.hypot(-b.windup.x - playerStancePos.x, b.windup.y - playerStancePos.y);
      return dB - dA + (Math.random() - 0.5) * 1.1;
    });
    this.currentPattern = candidates[0];
  }

  // ==================== v0.4 DUEL MIND ====================

  /** The player pressed attack: remember the line, and notice if it is a repeat. */
  public notifyPlayerAttack(side: number, dist: number): void {
    if (Math.abs(side) > 0.12) {
      const last = this.sideMemory[this.sideMemory.length - 1];
      if (last !== undefined && Math.sign(last) === Math.sign(side)) {
        this.anticipation = Math.min(1, this.anticipation + 0.34);
      } else {
        this.anticipation = Math.max(0, this.anticipation - 0.16);
      }
      this.sideMemory.push(side);
      if (this.sideMemory.length > 3) this.sideMemory.shift();
    }
    if (dist < this.getActiveBladeLength() + 1.0) {
      this.anticipation = Math.min(1, this.anticipation + 0.1);
    }
  }

  public notifyPlayerWhiff(): void {
    if (this.phase === 'stalk' || this.phase === 'recover') {
      this.intent = 'punish';
      this.intentSwitchTimer = 0.5;
    }
  }

  public notifyEnemyLandedHit(): void {
    this.landedHitThisSwing = true;
  }

  /** He beat your blade aside — this is the follow-up cut, already in motion. */
  public forceRiposte(): void {
    if (this.phase === 'dead' || this.bisected) return;
    this.isStopCutting = false;
    this.riposteAfterStopCut = 0;
    this.intent = 'read';
    this.phase = 'windup';
    this.pickNextPattern({ x: 0, y: 0 });
    this.windupTotal = 0.19;
    this.phaseTimer = 0.19;
    this.comboRemaining = 1;
    this.didFeintThisWindup = true;
    this.punishFlash = 1;
    this.breath = Math.max(0, this.breath - 0.12);
  }

  /** Structural readout for the HUD: how close the incoming cut is to landing. */
  public getTelegraph(): {
    active: boolean;
    ratio: number;
    remaining: number;
    crushing: boolean;
    high: boolean;
    side: number;
    intent: DuelIntent;
    pattern: string;
    breath: number;
  } {
    return {
      active: this.phase === 'windup',
      ratio:
        this.phase === 'windup' && this.windupTotal > 0
          ? 1 - Math.max(0, this.phaseTimer) / this.windupTotal
          : 0,
      remaining: Math.max(0, this.phaseTimer),
      crushing: this.currentPattern.isCrushing,
      high: this.currentPattern.isHighSweep,
      side: Math.sign(this.currentPattern.windup.x) || 1,
      intent: this.intent,
      pattern: this.currentPattern.name,
      breath: this.breath,
    };
  }

  private chooseIntent(ctx: DuelContext | undefined, dist: number): void {
    // Out of breath? He must recover — that pause is the player's real opening.
    if (this.breath < 0.26) {
      this.intent = 'recover';
      return;
    }
    if (!ctx) {
      this.intent = Math.random() < 0.5 ? 'probe' : 'pressure';
      return;
    }
    const reach = this.getActiveBladeLength();
    if (ctx.playerJustWhiffed && dist < reach + 1.15) {
      this.intent = 'punish';
      return;
    }
    if (this.anticipation > 0.62 && dist < reach + 0.95) {
      this.intent = 'read';
      return;
    }
    if (ctx.playerRecklessness > 0.40 && dist < 2.5) {
      this.intent = 'bait';
      if (this.baitTimer <= 0) this.baitTimer = 0.85 + Math.random() * 0.55;
      return;
    }
    if (ctx.playerGuardUp && dist > 1.55) {
      this.intent = 'pressure';
      return;
    }
    this.intent = Math.random() < 0.55 ? 'probe' : 'pressure';
  }

  private launchAttack(playerStancePos: { x: number; y: number }, override = 0): void {
    this.pickNextPattern(playerStancePos);
    this.comboRemaining = Math.floor(Math.random() * this.archetype.maxComboHits);
    this.didFeintThisWindup = false;
    this.didSlipThisWindup = false;
    // One-shot decision per windup (never a per-frame dice roll)
    this.counterParryReady =
      this.archetype.parrySkill > 0.5 &&
      Math.random() < this.archetype.parrySkill * 0.34 &&
      this.archetype.tier >= 2;
    this.slipReady = this.archetype.tier >= 3 && Math.random() < 0.34;
    this.phase = 'windup';

    const brokenSpeedup = this.bladeState.isBroken ? 0.78 : 1.0;
    const crushSlow = this.currentPattern.isCrushing ? 1.22 : 1.0;
    let base = this.archetype.windupDuration * brokenSpeedup * crushSlow;
    if (this.intent === 'punish') base = Math.min(base, 0.26);
    if (this.intent === 'read') base = Math.min(base, 0.28);
    if (this.intent === 'pressure') base *= 0.92;
    if (this.breath < 0.55) base *= 1.08;
    // Enrage as HP drops: a wounded duelist commits harder.
    const hpRatio = this.hp / this.maxHp;
    if (hpRatio < 0.42) base *= 0.9;
    if (override > 0) base = override;

    this.windupTotal = base;
    this.phaseTimer = base;
    this.attackCueSerial++;
    this.breath = Math.max(0, this.breath - (this.currentPattern.isCrushing ? 0.30 : 0.20));
  }

  private updateWeaponWorldTransforms(dt: number, init: boolean): void {
    const px = this.bladeState.pos.x;
    const py = this.bladeState.pos.y;
    const thrust = this.bladeState.thrustPos;

    // Raise vertical mount during High Horizontal Sweep so ducking [Ctrl] cleanly slips underneath!
    const highSweepBoost = this.currentSwingIsHigh ? 0.20 : 0.0;
    const hx = -px * 0.38;
    const hy = 0.28 + py * 0.34 + highSweepBoost;
    const hz = 0.42 + thrust * 0.48 + (this.phase === 'swing' ? 0.15 : 0);
    this.handMount.position.set(hx, hy, hz);

    const tipDirLocal = new THREE.Vector3(
      -px * 0.92,
      py * 0.88 + (this.currentSwingIsHigh ? 0.04 : 0.14),
      0.85 + thrust * 0.95
    ).normalize();

    if (this.phase === 'staggered') {
      tipDirLocal.set(-Math.sign(px || 1) * 1.1, 0.35, 0.15).normalize();
    }

    const up = new THREE.Vector3(0, 1, 0);
    const alignQuat = new THREE.Quaternion().setFromUnitVectors(up, tipDirLocal);
    const twistQuat = new THREE.Quaternion().setFromAxisAngle(
      tipDirLocal,
      this.bladeState.edgeRoll
    );
    this.handMount.quaternion.copy(twistQuat).multiply(alignQuat);

    this.rightShoulder.lookAt(
      this.torsoGroup.localToWorld(this.handMount.position.clone())
    );
    this.leftShoulder.lookAt(
      this.torsoGroup.localToWorld(
        this.handMount.position.clone().add(new THREE.Vector3(0, -0.14, -0.04))
      )
    );

    this.root.updateMatrixWorld(true);

    if (!init) {
      this.prevHiltWorld.copy(this.hiltWorld);
      this.prevTipWorld.copy(this.tipWorld);
    }

    const localActiveLen = this.bladeState.isBroken
      ? this.weaponRig.fractureLocalY
      : this.weaponSpec.bladeLength;
    this.hiltWorld.set(0, 0, 0).applyMatrix4(this.weaponRig.root.matrixWorld);
    this.tipWorld.set(0, localActiveLen, 0).applyMatrix4(this.weaponRig.root.matrixWorld);

    if (init) {
      this.prevHiltWorld.copy(this.hiltWorld);
      this.prevTipWorld.copy(this.tipWorld);
      this.bladeMidVelocity.set(0, 0, 0);
    } else if (dt > 1e-5) {
      const prevMid = this.prevHiltWorld.clone().add(this.prevTipWorld).multiplyScalar(0.5);
      const curMid = this.hiltWorld.clone().add(this.tipWorld).multiplyScalar(0.5);
      this.bladeMidVelocity.subVectors(curMid, prevMid).divideScalar(dt);
    }
  }

  private clampArenaBounds(
    arenaRadius: number,
    pillars: THREE.Vector2[],
    pillarRadius: number
  ): void {
    const r = Math.hypot(this.position.x, this.position.z);
    const maxR = arenaRadius - 0.55;
    if (r > maxR) {
      const s = maxR / r;
      this.position.x *= s;
      this.position.z *= s;
    }
    for (const p of pillars) {
      const dx = this.position.x - p.x;
      const dz = this.position.z - p.y;
      const d = Math.hypot(dx, dz);
      const minD = pillarRadius + 0.42;
      if (d < minD && d > 1e-4) {
        this.position.x = p.x + (dx / d) * minD;
        this.position.z = p.y + (dz / d) * minD;
      }
    }
  }
}
