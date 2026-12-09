import * as THREE from 'three';
import {
  ARMY_SCALE_SPECS,
  FORMATION_DEFS,
  TROOP_DEFS,
  troopCounterMult,
} from '../data/threeKingdoms.ts';
import type {
  ArmyScaleId,
  BattleDef,
  FormationId,
  OrderId,
  Side,
  SquadTemplate,
  TroopType,
} from '../data/threeKingdoms.ts';
import { buildWarBanner } from '../scene/tkBattlefield.ts';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';
import {
  computeFlankFactor,
  computeFormationOffsets,
  evaluateCommanderAI,
  localToWorldXZ,
} from './tacticalAI.ts';
import type { CommanderPlan, SquadSnapshot } from './tacticalAI.ts';

/**
 * High-Craft Three Kingdoms Army Simulation (up to 160 armored soldiers at 60fps!)
 *
 * Unlike the old smooth Lego capsules (`soldier-preview.png`), every instanced soldier
 * uses anatomically tapered lamellar armor geometry (`札甲`), angled shoulder guards (`披膊`),
 * split flaring armored war skirts (`腿裙`), Han domed iron helmets (`兜鍪`) with cheek-flaps,
 * weathered bronze trims, warm painted faces, distinct troop-type weapons (`环首刀+漆盾`,
 * tall `汉戟`, `强弩`, heavy `关刀`), and real fluttering squad standard banners (`军旗`)!
 *
 * Also drives:
 *  - Physical parabolic arrows & flaming fire arrows (InstancedMesh)
 *  - Dual-layer morale (per-squad + global) & authentic routing/rally behavior
 *  - High-IQ enemy commander AI (`evaluateCommanderAI`)
 *  - 3D Tactical Sand-Table visual overlay (formation ghosts, waypoint arrows, range cones)
 */

export interface Squad {
  id: number;
  side: Side;
  indexInSide: number;
  nameZh: string;
  nameEn: string;
  type: TroopType;
  glyph: string;
  formation: FormationId;
  order: OrderId;
  targetX: number;
  targetZ: number;
  facing: number;
  morale: number;
  routing: boolean;
  initialCount: number;
  aliveCount: number;
  cx: number;
  cz: number;
  underArrowFire: number;
  engagedCount: number;
  markedTimer: number;
  focusEnemySquadId: number | null;
  reasonZh: string;
  reasonEn: string;
  banner: THREE.Group;
  volleyTimer: number;
  soldierIndices: number[];
}

interface Soldier {
  id: number;
  squadId: number;
  side: Side;
  type: TroopType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  airY: number;
  airVy: number;
  facing: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  fall: number;
  deadAge: number;
  corpseCleared: boolean;
  walkPhase: number;
  atkCd: number;
  atkAnim: number; // 0 idle, >0 swinging/thrusting
  stagger: number;
  slotX: number;
  slotZ: number;
  targetSoldier: number;
  burning: number;
  tint: THREE.Color;
  armorTint: THREE.Color;
  stain: number; // 0 (spotless) .. 1 (heavily bloodied/weathered from real hits!)
  stainSeed: number; // deterministic asymmetry so soldiers never darken identically
  hitCooldown: number;
}

interface ArrowProj {
  alive: boolean;
  stuck: boolean;
  stuckAge: number;
  side: Side;
  isFire: boolean;
  damage: number;
  isPlayerBolt: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

export interface PlayerMeleeHit {
  point: THREE.Vector3;
  dir: THREE.Vector3;
  killed: boolean;
  blockedByShield: boolean;
  damage: number;
  isFlank: boolean;
  isHeavyArmor: boolean;
}

const MAX_SOLDIERS = 2000;
const MAX_ARROWS = 480;

// Flat zero-GC Uniform Spatial Hash Grid covering the entire 460m grand battlefield
const GRID_MIN_X = -112;
const GRID_MIN_Z = -168;
const GRID_CELL = 2.8;
const GRID_W = 80;  // 80 * 2.8 = 224m (-112..+112)
const GRID_H = 112; // 112 * 2.8 = 313.6m (-168..+145.6)
const GRID_TOTAL = GRID_W * GRID_H;

/** Sculpted tapered lamellar cuirass geometry for instanced soldiers (NOT a capsule!) */
function makeSoldierTorsoGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.155, -0.22),
    new THREE.Vector2(0.142, -0.11),
    new THREE.Vector2(0.176, 0.08),
    new THREE.Vector2(0.194, 0.21),
    new THREE.Vector2(0.125, 0.27),
  ];
  const g = new THREE.LatheGeometry(pts, 8);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setZ(i, p.getZ(i) * 0.68);
  }
  g.computeVertexNormals();
  return g;
}

/** Flaring angled Han iron helmet (兜鍪) with swept neck skirt (NOT a plain half-sphere!) */
function makeHanHelmGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.118, -0.055), // flared lamellar neck skirt (顿项)
    new THREE.Vector2(0.098, 0.005),
    new THREE.Vector2(0.096, 0.055),
    new THREE.Vector2(0.072, 0.105),
    new THREE.Vector2(0.022, 0.132),
    new THREE.Vector2(0.012, 0.195), // bronze crest spike
    new THREE.Vector2(0.001, 0.215),
  ];
  const g = new THREE.LatheGeometry(pts, 8);
  g.computeVertexNormals();
  return g;
}

/** Layered Han war skirt / thigh tassets (腿裙) */
function makeTassetSkirtGeo(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.165, 0.26, 0.44, 10, 2, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const y = p.getY(i);
    const pleat = 1 + Math.sin(Math.atan2(z, x) * 4) * 0.08 * (y < 0 ? 1 : 0.2);
    p.setXYZ(i, x * pleat * 1.06, y, z * pleat * 0.78);
  }
  g.computeVertexNormals();
  return g;
}

/** Angled Han lamellar shoulder guard pair (披膊 — replaces old ping-pong-ball spheres!) */
function makeShoulderPlateGeo(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.145, 0.14, 0.175, 2, 2, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const x = p.getX(i);
    if (y > 0) p.setX(i, x * 0.72);
    else p.setX(i, x * 1.18);
  }
  g.computeVertexNormals();
  return g;
}

/** Hexagonal Han war shield (汉代漆盾) */
function makeSoldierShieldGeo(): THREE.BufferGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.36);
  sh.lineTo(0.21, 0.28);
  sh.lineTo(0.23, 0);
  sh.lineTo(0.21, -0.28);
  sh.lineTo(0, -0.36);
  sh.lineTo(-0.21, -0.28);
  sh.lineTo(-0.23, 0);
  sh.lineTo(-0.21, 0.28);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.032, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 });
  g.translate(0, 0, -0.016);
  return g;
}

export class ArmySystem {
  readonly group = new THREE.Group();
  readonly sandTableGroup = new THREE.Group();
  squads: Squad[] = [];
  private soldiers: Soldier[] = [];
  private arrows: ArrowProj[] = [];
  private heightAt: (x: number, z: number) => number;
  private mats: TKMaterialBank;
  private battle: BattleDef;

  // Instanced body parts (11 draw calls total for up to 160 detailed armored warriors!)
  private imTorso!: THREE.InstancedMesh;
  private imSkirt!: THREE.InstancedMesh;
  private imHead!: THREE.InstancedMesh;
  private imHelm!: THREE.InstancedMesh;
  private imLPaul!: THREE.InstancedMesh;
  private imRPaul!: THREE.InstancedMesh;
  private imLLeg!: THREE.InstancedMesh;
  private imRLeg!: THREE.InstancedMesh;
  private imShield!: THREE.InstancedMesh;
  private imBlade!: THREE.InstancedMesh; // Dao + Guandao
  private imPole!: THREE.InstancedMesh;  // Tall Han Halberd / Spear + Crossbow
  private imShadow!: THREE.InstancedMesh; // Soft grounded contact-shadow ellipse (1 DC for entire army!)
  private imArrow!: THREE.InstancedMesh;
  private imFireTip!: THREE.InstancedMesh;
  private shadowOffX = 0.24;
  private shadowOffZ = 0.20;
  private shadowYaw = 0.72;

  // Reusable scratch transforms
  private dummy = new THREE.Object3D();
  private zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

  // Macro state
  allyMorale = 84;
  foeMorale = 84;
  ironWallBuffTimer = 0;
  speedBuffTimer = 0;
  private aiTimer = 0;
  public readonly soloMode: boolean;
  public readonly outnumberedMode: boolean;
  private playerMeleeSlotCd = 0;
  aiPosture: CommanderPlan['posture'] = 'advance_line';
  private elapsed = 0;
  selectedSquadIds = new Set<number>();

  // Siege state & callbacks to main engine
  gateZ = -98;
  gateOpen = false;
  mapHalfW = 86;
  southLimit = 104;
  scaleId: ArmyScaleId = 'grand';
  /** Off-field historic camp reserves that reinforce depleted frontline squads automatically! */
  allyReserves = 0;
  foeReserves = 0;
  private reinforceTimer = 18;
  private frameTick = 0;
  /** Last CPU simulation tick duration in milliseconds (telemetry) */
  public lastSimMs = 0;

  // Flat zero-GC Spatial Hash buffers
  private gridHead = new Int32Array(GRID_TOTAL);
  private gridNext = new Int32Array(MAX_SOLDIERS);
  private readonly tmpArrowLook = new THREE.Vector3();
  private readonly tmpArrowDir = new THREE.Vector3();
  private prevArrowHighWater = 0;

  clampPos: ((p: { x: number; z: number }, margin?: number) => void) | null = null;
  onGateSiegeHit: ((dmg: number, pos: THREE.Vector3) => void) | null = null;
  onBlood: ((pos: THREE.Vector3, dir: THREE.Vector3, power: number) => void) | null = null;
  onSpark: ((pos: THREE.Vector3, count: number) => void) | null = null;
  onPlayerStruck: ((dmg: number, fromPos: THREE.Vector3, isArrow: boolean) => void) | null = null;
  onSoldierKilled: ((side: Side, byPlayer: boolean, pos: THREE.Vector3) => void) | null = null;
  onAlert: ((zh: string, en: string, tone?: 'warn' | 'good' | 'info') => void) | null = null;
  onVolleySound: (() => void) | null = null;
  onHeroArrowHit: ((side: Side, pos: THREE.Vector3, dmg: number, isPlayerBolt: boolean) => boolean) | null = null;

  constructor(
    scene: THREE.Scene,
    battle: BattleDef,
    mats: TKMaterialBank,
    heightAt: (x: number, z: number) => number,
    scaleId: ArmyScaleId = 'grand',
    soloMode = false
  ) {
    this.battle = battle;
    this.mats = mats;
    this.heightAt = heightAt;
    this.scaleId = scaleId;
    this.soloMode = soloMode;
    this.outnumberedMode = soloMode || Boolean(battle.noAllyReserves);
    const scSpec = ARMY_SCALE_SPECS[scaleId] ?? ARMY_SCALE_SPECS.grand;
    this.allyReserves = this.outnumberedMode ? 0 : scSpec.reservePerSide;
    this.foeReserves = this.outnumberedMode ? Math.round(scSpec.reservePerSide * 1.15) : scSpec.reservePerSide;
    if (this.soloMode) this.allyMorale = 100;
    this.group.name = 'tk-army-system';
    this.sandTableGroup.name = 'tk-sand-table';
    this.sandTableGroup.visible = false;
    scene.add(this.group);
    scene.add(this.sandTableGroup);

    this.initInstancedMeshes();
    this.initArrowPool();
    this.spawnBattle(battle);
  }

  private cellCoordX(x: number): number {
    const cx = Math.floor((x - GRID_MIN_X) / GRID_CELL);
    return cx < 0 ? 0 : cx >= GRID_W ? GRID_W - 1 : cx;
  }

  private cellCoordZ(z: number): number {
    const cz = Math.floor((z - GRID_MIN_Z) / GRID_CELL);
    return cz < 0 ? 0 : cz >= GRID_H ? GRID_H - 1 : cz;
  }

  private rebuildSpatialGrid(): void {
    this.gridHead.fill(-1);
    const n = this.soldiers.length;
    for (let i = 0; i < n; i++) {
      const s = this.soldiers[i];
      if (!s.alive) continue;
      const cell = this.cellCoordZ(s.z) * GRID_W + this.cellCoordX(s.x);
      this.gridNext[i] = this.gridHead[cell];
      this.gridHead[cell] = i;
    }
  }

  private nearLodSq = 38 * 38;
  private midLodSq = 95 * 95;

  /** Toggle Bannerlord-style dynamic shadows on instanced soldier torsos (instant zero-rebuild toggle) */
  setDynamicShadows(enabled: boolean): void {
    if (this.imTorso) this.imTorso.castShadow = enabled;
  }

  /** Adjust distance-tiered soldier animation/mesh LOD radii (Mount & Blade / Total War style) */
  setLodBias(mode: 'quality' | 'balanced' | 'performance'): void {
    if (mode === 'quality') {
      this.nearLodSq = 50 * 50;
      this.midLodSq = 122 * 122;
    } else if (mode === 'performance') {
      this.nearLodSq = 24 * 24;
      this.midLodSq = 62 * 62;
    } else {
      this.nearLodSq = 38 * 38;
      this.midLodSq = 95 * 95;
    }
  }

  private mkIM(geo: THREE.BufferGeometry, mat: THREE.Material, cap = MAX_SOLDIERS, cast = true): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(geo, mat, cap);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.castShadow = cast;
    im.receiveShadow = true;
    im.frustumCulled = false;
    for (let i = 0; i < cap; i++) im.setMatrixAt(i, this.zeroMat);
    this.group.add(im);
    return im;
  }

  private initInstancedMeshes(): void {
    const cuirassMat = this.mats.ironLamellar.clone();
    cuirassMat.color.set('#d2d4d8'); // allows per-instance faction tinting without muddying!
    // 小兵盔甲性能取舍：1,800 名士兵共用同一套 PBR 材质，反光（metalness + envMapIntensity）
    // 是软渲染与集显上最贵的一项逐像素计算。压低反光、提高粗糙度，再把法线强度提一点，
    // 让札甲细节靠“锐”而不是靠“亮”撑住 —— 观感不掉，逐像素成本明显下降。
    cuirassMat.metalness = Math.min(cuirassMat.metalness ?? 0.5, 0.34);
    cuirassMat.roughness = Math.max(cuirassMat.roughness ?? 0.5, 0.62);
    cuirassMat.envMapIntensity = Math.min(cuirassMat.envMapIntensity ?? 1, 0.55);
    if (cuirassMat.normalMap) {
      cuirassMat.normalScale = cuirassMat.normalScale
        ? cuirassMat.normalScale.clone().multiplyScalar(1.25)
        : new THREE.Vector2(1.25, 1.25);
    }
    const skirtMat = this.mats.makeBrocade('#d8d4c8', '#b89452', 202).clone();
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xc29372, roughness: 0.72 });
    const helmMat = this.mats.darkBronzeLamellar.clone();
    helmMat.color.set('#c4c0b8');
    helmMat.metalness = Math.min(helmMat.metalness ?? 0.5, 0.38);
    helmMat.roughness = Math.max(helmMat.roughness ?? 0.5, 0.58);
    helmMat.envMapIntensity = Math.min(helmMat.envMapIntensity ?? 1, 0.6);
    if (helmMat.normalMap) {
      helmMat.normalScale = helmMat.normalScale
        ? helmMat.normalScale.clone().multiplyScalar(1.3)
        : new THREE.Vector2(1.3, 1.3);
    }
    const shieldMat = this.mats.makeBrocade('#c8c4b8', '#c8a052', 303).clone();
    shieldMat.roughness = 0.56;
    shieldMat.metalness = 0.25;
    const legMat = this.mats.darkLeather.clone();

    // Only torso casts crisp directional sun shadows — cuts GPU shadow-pass geometry by ~90% across 1,800 soldiers!
    this.imTorso = this.mkIM(makeSoldierTorsoGeo(), cuirassMat, MAX_SOLDIERS, true);
    this.imSkirt = this.mkIM(makeTassetSkirtGeo(), skirtMat, MAX_SOLDIERS, false);
    this.imHead = this.mkIM(new THREE.SphereGeometry(0.095, 7, 5), skinMat, MAX_SOLDIERS, false);
    this.imHelm = this.mkIM(makeHanHelmGeo(), helmMat, MAX_SOLDIERS, false);
    this.imLPaul = this.mkIM(makeShoulderPlateGeo(), helmMat, MAX_SOLDIERS, false);
    this.imRPaul = this.mkIM(makeShoulderPlateGeo(), helmMat, MAX_SOLDIERS, false);
    this.imLLeg = this.mkIM(new THREE.CylinderGeometry(0.064, 0.052, 0.56, 5), legMat, MAX_SOLDIERS, false);
    this.imRLeg = this.mkIM(new THREE.CylinderGeometry(0.064, 0.052, 0.56, 5), legMat, MAX_SOLDIERS, false);
    this.imShield = this.mkIM(makeSoldierShieldGeo(), shieldMat, MAX_SOLDIERS, false);

    // Forged steel blade (scaled differently for Dao vs heavy 2H Guandao)
    const bGeo = new THREE.BoxGeometry(0.022, 0.96, 0.068);
    bGeo.translate(0, 0.48, 0);
    this.imBlade = this.mkIM(bGeo, this.mats.forgedSteel, MAX_SOLDIERS, false);

    // Tall shaft (Han halberd / spear + iron tip tint)
    const pGeo = new THREE.CylinderGeometry(0.018, 0.022, 2.35, 5);
    pGeo.translate(0, 1.05, 0);
    this.imPole = this.mkIM(pGeo, this.mats.lacquerTimber, MAX_SOLDIERS, false);

    // Single-draw-call soft directional contact shadow ellipse beneath EVERY soldier (grounds army on ALL presets!)
    const shCv = document.createElement('canvas');
    shCv.width = 64;
    shCv.height = 64;
    const sctx = shCv.getContext('2d');
    if (sctx) {
      const grad = sctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0.0, 'rgba(10, 12, 18, 0.56)');
      grad.addColorStop(0.48, 'rgba(10, 12, 18, 0.30)');
      grad.addColorStop(1.0, 'rgba(10, 12, 18, 0.0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 64, 64);
    }
    const shTex = new THREE.CanvasTexture(shCv);
    const shGeo = new THREE.PlaneGeometry(1.18, 1.85);
    shGeo.rotateX(-Math.PI * 0.5);
    const shMat = new THREE.MeshBasicMaterial({
      map: shTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    });
    this.imShadow = this.mkIM(shGeo, shMat, MAX_SOLDIERS, false);
    this.imShadow.receiveShadow = false;
    // Align elongation strictly parallel to real directional sun shadow cast direction
    const isEastSun = this.battle.mood === 'misty_dawn' || this.battle.mood === 'river_dawn' || this.battle.mood === 'storm_siege';
    const castX = isEastSun ? -0.95 : 0.95;
    const castZ = -0.31;
    this.shadowOffX = castX * 0.44;
    this.shadowOffZ = castZ * 0.44;
    this.shadowYaw = Math.atan2(castX, castZ);

    // Arrows & fire arrow heads
    const aGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.88, 4);
    aGeo.rotateX(Math.PI * 0.5);
    this.imArrow = this.mkIM(aGeo, this.mats.hanTimber, MAX_ARROWS, false);
    this.imArrow.count = 0;
    this.imFireTip = this.mkIM(
      new THREE.SphereGeometry(0.068, 5, 4),
      new THREE.MeshBasicMaterial({
        color: 0xff8a24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      MAX_ARROWS,
      false
    );
    this.imFireTip.count = 0;

    // Micro soldier limbs & projectiles cast negligible screen-space AO while inflating GTAO vertex pass!
    // Keep torso, skirt, head, helm & shield active so formations retain rich grounded AO creases.
    this.imLPaul.userData.skipAO = true;
    this.imRPaul.userData.skipAO = true;
    this.imLLeg.userData.skipAO = true;
    this.imRLeg.userData.skipAO = true;
    this.imBlade.userData.skipAO = true;
    this.imPole.userData.skipAO = true;
    this.imShadow.userData.skipAO = true;
    this.imArrow.userData.skipAO = true;
    this.imFireTip.userData.skipAO = true;
  }

  private initArrowPool(): void {
    this.arrows = [];
    for (let i = 0; i < MAX_ARROWS; i++) {
      this.arrows.push({
        alive: false,
        stuck: false,
        stuckAge: 0,
        side: 'ally',
        isFire: false,
        damage: 12,
        isPlayerBolt: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
      });
    }
  }

  private spawnBattle(battle: BattleDef): void {
    let squadId = 0;
    let soldierId = 0;
    const allyColor = new THREE.Color(battle.allyColor);
    const foeColor = new THREE.Color(battle.foeColor);

    const addSide = (list: SquadTemplate[], side: Side, baseCol: THREE.Color) => {
      list.forEach((tpl, idx) => {
        const def = TROOP_DEFS[tpl.type];
        const facing = side === 'ally' ? Math.PI : 0; // allies face -Z (toward gate), foes face +Z
        const banner = buildWarBanner(
          tpl.glyph,
          side === 'ally' ? battle.allyColor : battle.foeColor,
          4.1,
          2.05,
          1.05,
          this.mats,
          squadId * 1.15,
          side === 'ally' ? '#f0e2be' : '#f2d6b0',
          side === 'ally' ? '#b89048' : '#2a1414'
        );
        banner.position.set(tpl.x, this.heightAt(tpl.x, tpl.z), tpl.z);
        this.group.add(banner);

        const sq: Squad = {
          id: squadId,
          side,
          indexInSide: idx,
          nameZh: tpl.nameZh,
          nameEn: tpl.nameEn,
          type: tpl.type,
          glyph: tpl.glyph,
          formation: tpl.formation,
          order: tpl.order,
          targetX: tpl.x,
          targetZ: tpl.z,
          facing,
          morale: 86,
          routing: false,
          initialCount: 0,
          aliveCount: 0,
          cx: tpl.x,
          cz: tpl.z,
          underArrowFire: 0,
          engagedCount: 0,
          markedTimer: 0,
          focusEnemySquadId: null,
          reasonZh: tpl.order === 'hold' ? '列阵待命' : '推进接敌',
          reasonEn: tpl.order === 'hold' ? 'Holding formation' : 'Advancing',
          banner,
          volleyTimer: 1.5 + Math.random() * 2.0,
          soldierIndices: [],
        };

        const scMult = (ARMY_SCALE_SPECS[this.scaleId] ?? ARMY_SCALE_SPECS.grand).mult;
        const scaledCount = tpl.fixedCount ? tpl.count : Math.max(8, Math.round(tpl.count * scMult));
        const offsets = computeFormationOffsets(scaledCount, tpl.formation);
        let spawnedHere = 0;
        for (let k = 0; k < scaledCount && soldierId < MAX_SOLDIERS; k++) {
          const wp = localToWorldXZ(tpl.x, tpl.z, facing, offsets[k]);
          const vary = 0.85 + ((soldierId * 37) % 100) / 330;
          const tint = baseCol.clone().multiplyScalar(vary);
          const armorTint =
            tpl.type === 'vanguard'
              ? new THREE.Color(side === 'ally' ? '#6c7c72' : '#7b6658')
              : tpl.type === 'archer'
                ? new THREE.Color('#6b5e4c')
                : new THREE.Color(side === 'ally' ? '#7b8482' : '#6c686a');
          const s: Soldier = {
            id: soldierId,
            squadId,
            side,
            type: tpl.type,
            x: wp.x,
            y: this.heightAt(wp.x, wp.z),
            z: wp.z,
            vx: 0,
            vz: 0,
            airY: 0,
            airVy: 0,
            facing,
            hp: def.maxHp,
            maxHp: def.maxHp,
            alive: true,
            fall: 0,
            deadAge: 0,
            corpseCleared: false,
            walkPhase: Math.random() * Math.PI * 2,
            atkCd: 0.4 + Math.random() * 0.9,
            atkAnim: 0,
            stagger: 0,
            slotX: wp.x,
            slotZ: wp.z,
            targetSoldier: -1,
            burning: 0,
            tint,
            armorTint,
            stain: 0,
            stainSeed: ((soldierId * 2654435761) >>> 0) % 1000 / 1000,
            hitCooldown: 0,
          };
          this.soldiers.push(s);
          sq.soldierIndices.push(soldierId);
          spawnedHere++;
          // Set per-instance colors once (100% spotless at battle start!)
          this.imTorso.setColorAt(soldierId, armorTint);
          this.imSkirt.setColorAt(soldierId, tint);
          this.imShield.setColorAt(soldierId, tint.clone().multiplyScalar(1.12));
          this.imHelm.setColorAt(
            soldierId,
            tpl.type === 'vanguard' ? new THREE.Color('#c9a45a') : new THREE.Color('#7a7e84')
          );
          this.imLPaul.setColorAt(soldierId, armorTint);
          this.imRPaul.setColorAt(soldierId, armorTint);
          soldierId++;
        }

        sq.initialCount = spawnedHere;
        sq.aliveCount = spawnedHere;
        this.squads.push(sq);
        if (side === 'ally') this.selectedSquadIds.add(squadId);
        squadId++;
      });
    };

    if (!this.soloMode) {
      addSide(battle.allySquads, 'ally', allyColor);
    }
    addSide(battle.foeSquads, 'foe', foeColor);

    const activeCap = this.soldiers.length;
    [
      this.imTorso,
      this.imSkirt,
      this.imHead,
      this.imHelm,
      this.imLPaul,
      this.imRPaul,
      this.imLLeg,
      this.imRLeg,
      this.imShield,
      this.imBlade,
      this.imPole,
      this.imShadow,
    ].forEach((im) => {
      im.count = activeCap;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });

    this.rebuildSpatialGrid();
    this.syncInstanceMatrices(0, 58, true);
  }

  private readonly stainScratch = new THREE.Color();
  private readonly oxbloodArmor = new THREE.Color('#7a0712');
  private readonly oxbloodCloth = new THREE.Color('#640610');
  private stainColorsDirty = false;

  /**
   * V9.0 Event-driven progressive per-soldier stain via existing InstancedMesh colors (0 extra draw calls!).
   * Uninjured soldiers stay 100% spotless; each hit shifts torso/pauldrons/skirt/shield asymmetrically
   * toward realistic dark oxidized blood/grime, strictly capped so faction colors remain crisp.
   */
  private applySoldierStain(s: Soldier, dmg: number, shielded = false): void {
    if (dmg <= 0) return;
    const step = THREE.MathUtils.clamp((dmg / Math.max(20, s.maxHp)) * (shielded ? 0.35 : 0.78), 0.06, 0.55);
    const next = Math.min(1.0, s.stain + step);
    if (next - s.stain < 0.02) return;
    s.stain = next;
    const id = s.id;
    const seed = s.stainSeed;
    // Asymmetric distribution across left/right pauldron, torso & war skirt (never uniform bright red!)
    const torsoMix = Math.min(0.46, next * (0.30 + seed * 0.18));
    const lPaulMix = Math.min(0.50, next * (seed > 0.5 ? 0.44 : 0.14));
    const rPaulMix = Math.min(0.50, next * (seed <= 0.5 ? 0.44 : 0.14));
    const skirtMix = Math.min(0.48, next * (0.28 + ((seed * 7.3) % 1) * 0.22));
    const shieldMix = Math.min(0.45, next * (shielded ? 0.42 : 0.22));

    this.stainScratch.copy(s.armorTint).lerp(this.oxbloodArmor, torsoMix);
    this.imTorso.setColorAt(id, this.stainScratch);
    this.stainScratch.copy(s.armorTint).lerp(this.oxbloodArmor, lPaulMix);
    this.imLPaul.setColorAt(id, this.stainScratch);
    this.stainScratch.copy(s.armorTint).lerp(this.oxbloodArmor, rPaulMix);
    this.imRPaul.setColorAt(id, this.stainScratch);
    this.stainScratch.copy(s.tint).lerp(this.oxbloodCloth, skirtMix);
    this.imSkirt.setColorAt(id, this.stainScratch);
    this.stainScratch.copy(s.tint).multiplyScalar(1.12).lerp(this.oxbloodCloth, shieldMix);
    this.imShield.setColorAt(id, this.stainScratch);
    this.stainColorsDirty = true;
  }

  private flushStainColors(): void {
    if (!this.stainColorsDirty) return;
    this.stainColorsDirty = false;
    for (const im of [this.imTorso, this.imLPaul, this.imRPaul, this.imSkirt, this.imShield]) {
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  getAllySquads(): Squad[] {
    return this.squads.filter((s) => s.side === 'ally');
  }

  getCounts(): { allyAlive: number; allyInit: number; foeAlive: number; foeInit: number } {
    let allyAlive = 0,
      allyInit = 0,
      foeAlive = 0,
      foeInit = 0;
    for (const s of this.squads) {
      if (s.side === 'ally') {
        allyAlive += s.aliveCount;
        allyInit += s.initialCount;
      } else {
        foeAlive += s.aliveCount;
        foeInit += s.initialCount;
      }
    }
    return { allyAlive, allyInit, foeAlive, foeInit };
  }

  selectSquad(indexOrAll: number | 'all'): void {
    this.selectedSquadIds.clear();
    const allies = this.getAllySquads();
    if (indexOrAll === 'all') {
      allies.forEach((s) => this.selectedSquadIds.add(s.id));
    } else if (allies[indexOrAll]) {
      this.selectedSquadIds.add(allies[indexOrAll].id);
    }
  }

  issueOrderToSelected(order: OrderId): void {
    for (const id of this.selectedSquadIds) {
      const sq = this.squads[id];
      if (!sq || sq.side !== 'ally') continue;
      sq.order = order;
      if (order === 'fallback') {
        sq.targetZ = Math.min(39, sq.cz + 14);
      }
    }
  }

  issueFormationToSelected(formation: FormationId): void {
    for (const id of this.selectedSquadIds) {
      const sq = this.squads[id];
      if (!sq || sq.side !== 'ally') continue;
      sq.formation = formation;
    }
  }

  moveSelectedTo(wx: number, wz: number, instantTeleport = false): void {
    const ids = [...this.selectedSquadIds].filter((id) => this.squads[id]?.side === 'ally');
    if (ids.length === 0) return;
    const spread = ids.length > 1 ? 11.5 : 0;
    ids.forEach((id, i) => {
      const sq = this.squads[id];
      const offX = (i - (ids.length - 1) * 0.5) * spread;
      const tx = THREE.MathUtils.clamp(wx + offX, -this.mapHalfW + 6, this.mapHalfW - 6);
      const tz = THREE.MathUtils.clamp(wz, instantTeleport ? 10 : this.gateZ - 26, this.southLimit - 8);
      sq.targetX = tx;
      sq.targetZ = tz;
      if (sq.order === 'follow' || sq.order === 'fallback') sq.order = 'hold';
      if (instantTeleport) {
        sq.cx = tx;
        sq.cz = tz;
        const alive = sq.soldierIndices.map((idx) => this.soldiers[idx]).filter((s) => s.alive);
        const offsets = computeFormationOffsets(alive.length, sq.formation);
        alive.forEach((s, k) => {
          const p = localToWorldXZ(tx, tz, sq.facing, offsets[k]);
          s.x = s.slotX = p.x;
          s.z = s.slotZ = p.z;
          s.y = this.heightAt(p.x, p.z);
        });
        sq.banner.position.set(tx, this.heightAt(tx, tz), tz);
      }
    });
    if (instantTeleport) this.syncInstanceMatrices(wx, wz, true);
  }

  /** Apply a one-click historic tactic preset to player squads */
  applyPreset(
    placements: Array<{ x: number; z: number; formation: FormationId; order: OrderId }>,
    instantTeleport: boolean
  ): void {
    const allies = this.getAllySquads();
    allies.forEach((sq, i) => {
      const p = placements[i % placements.length];
      sq.targetX = THREE.MathUtils.clamp(p.x, -this.mapHalfW + 6, this.mapHalfW - 6);
      sq.targetZ = THREE.MathUtils.clamp(p.z, instantTeleport ? 10 : this.gateZ + 8, this.southLimit - 8);
      sq.formation = p.formation;
      sq.order = p.order;
      sq.facing = Math.PI;
      if (instantTeleport) {
        sq.cx = sq.targetX;
        sq.cz = sq.targetZ;
        const alive = sq.soldierIndices.map((idx) => this.soldiers[idx]).filter((s) => s.alive);
        const offsets = computeFormationOffsets(alive.length, sq.formation);
        alive.forEach((s, k) => {
          const wp = localToWorldXZ(sq.targetX, sq.targetZ, sq.facing, offsets[k]);
          s.x = s.slotX = wp.x;
          s.z = s.slotZ = wp.z;
          s.y = this.heightAt(wp.x, wp.z);
        });
        sq.banner.position.set(sq.cx, this.heightAt(sq.cx, sq.cz), sq.cz);
      }
    });
    if (instantTeleport) this.syncInstanceMatrices();
  }

  /** Spawn a single physical parabolic arrow or player crossbow bolt */
  spawnArrow(
    origin: THREE.Vector3,
    target: THREE.Vector3,
    side: Side,
    damage: number,
    isFire = false,
    speed = 36,
    isPlayerBolt = false
  ): void {
    const slot = this.arrows.find((a) => !a.alive && !a.stuck) ?? this.arrows.find((a) => a.stuck);
    if (!slot) return;
    const dx = target.x - origin.x;
    const dz = target.z - origin.z;
    const dy = target.y - origin.y;
    const dist = Math.hypot(dx, dz);
    const flightT = Math.max(0.18, dist / speed);
    const g = 16.5;

    slot.alive = true;
    slot.stuck = false;
    slot.stuckAge = 0;
    slot.side = side;
    slot.isFire = isFire;
    slot.damage = damage;
    slot.isPlayerBolt = isPlayerBolt;
    slot.pos.copy(origin);
    slot.vel.set(dx / flightT, (dy + 0.5 * g * flightT * flightT) / flightT, dz / flightT);
  }

  /** Direct forward-aimed player crossbow bolt */
  firePlayerBolt(origin: THREE.Vector3, dir: THREE.Vector3, damage = 44, isFire = false): void {
    const slot = this.arrows.find((a) => !a.alive && !a.stuck) ?? this.arrows.find((a) => a.stuck);
    if (!slot) return;
    slot.alive = true;
    slot.stuck = false;
    slot.stuckAge = 0;
    slot.side = 'ally';
    slot.isFire = isFire;
    slot.damage = damage;
    slot.isPlayerBolt = true;
    slot.pos.copy(origin);
    slot.vel.copy(dir).normalize().multiplyScalar(58);
  }

  /** Call an awesome sky-darkening fire arrow or precision volley onto target XZ! */
  triggerStratagemVolley(targetX: number, targetZ: number, isFire: boolean, count = 42): void {
    this.onVolleySound?.();
    const allyArchers = this.squads.filter((s) => s.side === 'ally' && s.type === 'archer' && s.aliveCount > 0);
    const ox = allyArchers[0]?.cx ?? 0;
    const oz = allyArchers[0]?.cz ?? 36;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 11.5;
      const start = new THREE.Vector3(
        ox + (Math.random() - 0.5) * 14,
        this.heightAt(ox, oz) + 2.2 + Math.random() * 1.4,
        oz + (Math.random() - 0.5) * 4
      );
      const end = new THREE.Vector3(
        targetX + Math.cos(a) * r,
        this.heightAt(targetX, targetZ) + 0.5,
        targetZ + Math.sin(a) * r
      );
      this.spawnArrow(start, end, 'ally', isFire ? 29 : 34, isFire, 31 + Math.random() * 7, false);
    }
  }

  /** Morale shockwave (e.g. Guan Yu killing enemy officer or War Roar stratagem) */
  applyMoraleWave(side: Side, delta: number, center?: THREE.Vector3, radius = 999): void {
    for (const sq of this.squads) {
      if (sq.side !== side || sq.aliveCount <= 0) continue;
      if (center && Math.hypot(sq.cx - center.x, sq.cz - center.z) > radius) continue;
      sq.morale = THREE.MathUtils.clamp(sq.morale + delta, 0, 100);
      if (sq.morale >= 44 && sq.routing) {
        sq.routing = false;
      }
      if (delta < -14) {
        // Stagger shocked enemies!
        for (const si of sq.soldierIndices) {
          const s = this.soldiers[si];
          if (s.alive && (!center || Math.hypot(s.x - center.x, s.z - center.z) <= radius)) {
            s.stagger = Math.max(s.stagger, 0.75);
          }
        }
      }
    }
    if (side === 'ally') this.allyMorale = THREE.MathUtils.clamp(this.allyMorale + delta * 0.6, 0, 100);
    else this.foeMorale = THREE.MathUtils.clamp(this.foeMorale + delta * 0.6, 0, 100);
  }

  /** Allows autonomous named heroes (Guan Yu / Lu Bu / Zhao Yun) to cleave nearby soldiers! */
  applyHeroCleave(
    attackerSide: Side,
    center: THREE.Vector3,
    radius: number,
    damage: number
  ): number {
    let kills = 0;
    for (const s of this.soldiers) {
      if (!s.alive || s.side === attackerSide) continue;
      const d = Math.hypot(s.x - center.x, s.z - center.z);
      if (d <= radius) {
        s.hp -= damage;
        this.applySoldierStain(s, damage);
        s.stagger = 0.45;
        const push = 3.2;
        const inv = 1 / Math.max(0.2, d);
        s.vx += (s.x - center.x) * inv * push;
        s.vz += (s.z - center.z) * inv * push;
        if (s.hp <= 0) {
          this.killSoldier(s, false, new THREE.Vector3(s.x - center.x, 0.4, s.z - center.z).normalize());
          kills++;
        }
      }
    }
    return kills;
  }

  /** Tests player's real physical blade segment against every living enemy soldier */
  testPlayerBladeHit(
    bladeBase: THREE.Vector3,
    bladeTip: THREE.Vector3,
    tipSpeed: number,
    baseDamage: number,
    armorPiercing: number,
    playerPos: THREE.Vector3,
    swingDirWorld: THREE.Vector3,
    flankBonusMult = 1.0,
    opts?: { knockback?: number; radiusBonus?: number; shieldCrush?: number; maxRange?: number }
  ): PlayerMeleeHit[] {
    const hits: PlayerMeleeHit[] = [];
    if (tipSpeed < 1.85) return hits;

    const ab = bladeTip.clone().sub(bladeBase);
    const abLenSq = Math.max(1e-5, ab.lengthSq());
    const closest = new THREE.Vector3();
    const hitRad = 0.78 + (opts?.radiusBonus ?? 0);
    const maxR = opts?.maxRange ?? 4.9;
    const kbPower = opts?.knockback ?? 5.6;
    const shieldCrush = opts?.shieldCrush ?? 0;

    for (const s of this.soldiers) {
      if (!s.alive || s.side === 'ally' || s.hitCooldown > 0) continue;
      // Fast XZ reject
      if (Math.hypot(s.x - playerPos.x, s.z - playerPos.z) > maxR) continue;

      const bodyCenter = new THREE.Vector3(s.x, s.y + 1.08, s.z);
      const t = THREE.MathUtils.clamp(bodyCenter.clone().sub(bladeBase).dot(ab) / abLenSq, 0, 1);
      closest.copy(bladeBase).addScaledVector(ab, t);
      const dist = closest.distanceTo(bodyCenter);
      if (dist > hitRad) continue;

      s.hitCooldown = 0.21;
      const sq = this.squads[s.squadId];
      const def = TROOP_DEFS[s.type];
      const flank = computeFlankFactor(playerPos.x, playerPos.z, s.x, s.z, s.facing);

      // V10.0 Authentic `先登伏楯` frontal shield brace discipline: shields braced in formation resist light frontal wiggles;
      // heavy polearms/axes, flanking rear strikes, and gesture arts shatter straight through!
      const rawBlockChance = sq.formation === 'shieldwall' ? 0.62 : 0.34;
      const effBlockChance = Math.max(0.05, rawBlockChance * (1 - shieldCrush));
      const blocked = def.hasShield && !flank.isFlank && Math.random() < effBlockChance;
      const effArmor = def.armor * (1 - armorPiercing * 0.74);
      // V10.4 「打小兵像打棉花」: rank-and-file infantry must actually die to a committed cleave.
      // A 1.45x cut multiplier means light troops fall to one solid swing, braced shieldwall troops to two,
      // and the heavy vanguard to three — decisive without inflating the per-soldier HP pool.
      let dmg = baseDamage * 1.45 * (1 - effArmor) * flank.dmgMult * (flank.isFlank ? flankBonusMult : 1.0);
      if (sq.formation === 'shieldwall' && !flank.isFlank) dmg *= Math.min(0.95, 0.66 + shieldCrush * 0.28);
      if (blocked) dmg *= 0.32;
      if (sq.markedTimer > 0) dmg *= 1.30;

      s.hp -= dmg;
      this.applySoldierStain(s, dmg, blocked);
      s.stagger = blocked ? 0.42 : Math.min(1.15, 0.72 + (kbPower - 5.0) * 0.06);
      const pushDir = new THREE.Vector3(s.x - playerPos.x, 0, s.z - playerPos.z).normalize();
      const sLen = Math.hypot(swingDirWorld.x, swingDirWorld.z);
      const swX = sLen > 0.05 ? swingDirWorld.x / sLen : pushDir.x;
      const swZ = sLen > 0.05 ? swingDirWorld.z / sLen : pushDir.z;
      // Blend radial knockback + tangential cut direction scaled by REAL weapon mass & cleave power!
      const force = blocked ? Math.max(2.6, kbPower * 0.46) : kbPower;
      s.vx += (pushDir.x * 0.44 + swX * 0.56) * force;
      s.vz += (pushDir.z * 0.44 + swZ * 0.56) * force;

      let killed = false;
      if (s.hp <= 0) {
        killed = true;
        // Dramatic momentum launch along cleave arc on heavy lethal blows!
        const launchMult = Math.max(1.0, kbPower / 5.4);
        s.vx += swX * 3.8 * launchMult + pushDir.x * 1.4 * launchMult;
        s.vz += swZ * 3.8 * launchMult + pushDir.z * 1.4 * launchMult;
        s.airVy = Math.max(s.airVy, 1.5 + Math.min(4.2, dmg * 0.026 + (launchMult - 1) * 1.9));
        this.killSoldier(s, true, swingDirWorld);
        // V10.0 Proportion-scaled morale shock (fixes double-dipping that routed entire squads after ~10 kills!)
        const flankExtra = (flank.isFlank ? 1.15 : 0.42) * (28 / Math.max(24, sq.initialCount)) * Math.min(1.25, launchMult);
        sq.morale = Math.max(0, sq.morale - Math.min(1.6, flankExtra));
        // Disciplined neighboring soldiers only flinch briefly (shieldwall troops brace steadfastly!)
        if (sq.formation !== 'shieldwall') {
          this.fearNearbyFoes(s.x, s.z, playerPos.x, playerPos.z, 3.2 + (launchMult - 1) * 1.4);
        }
      } else if (blocked) {
        this.onSpark?.(closest.clone(), 14);
      } else {
        this.onBlood?.(closest.clone(), swingDirWorld.clone(), Math.min(1.9, dmg / 26));
      }

      hits.push({
        point: closest.clone(),
        dir: swingDirWorld.clone(),
        killed,
        blockedByShield: blocked,
        damage: dmg,
        isFlank: flank.isFlank,
        isHeavyArmor: def.armor >= 0.28,
      });
    }
    return hits;
  }

  /** Nearby enemy footmen visibly flinch & step back when a comrade beside them is brutally cut down */
  private fearNearbyFoes(kx: number, kz: number, px: number, pz: number, radius: number): void {
    const r2 = radius * radius;
    let affected = 0;
    for (let i = 0; i < this.soldiers.length && affected < 6; i++) {
      const o = this.soldiers[i];
      if (!o.alive || o.side === 'ally' || o.stagger > 0.35) continue;
      const dx = o.x - kx;
      const dz = o.z - kz;
      if (dx * dx + dz * dz > r2) continue;
      const fx = o.x - px;
      const fz = o.z - pz;
      const fl = Math.hypot(fx, fz) || 1;
      o.stagger = Math.max(o.stagger, 0.38);
      o.vx += (fx / fl) * 1.9;
      o.vz += (fz / fl) * 1.9;
      affected++;
    }
  }

  /** Staggers & pushes back nearby enemy soldiers on active blade parry or [E] buckler bash */
  staggerNearbyFoes(origin: THREE.Vector3, radius: number, pushDist = 0.95): number {
    let hitCount = 0;
    for (const s of this.soldiers) {
      if (!s.alive || s.side === 'ally') continue;
      const dx = s.x - origin.x;
      const dz = s.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const inv = d > 0.01 ? 1 / d : 1;
      s.x += dx * inv * pushDist;
      s.z += dz * inv * pushDist;
      s.stagger = Math.max(s.stagger, 0.9);
      s.atkCd = Math.max(s.atkCd, 0.95);
      hitCount++;
    }
    return hitCount;
  }

  /** Physically launch soldiers UP & OUTWARD in an airborne arc (Lu Bu Leap Slam, Guan Yu Dragon Wave, Musou!) */
  launchSoldiersInRadius(
    attackerSide: Side,
    origin: THREE.Vector3,
    radius: number,
    damage: number,
    horizPower = 11.5,
    upPower = 7.8,
    byPlayer = false
  ): number {
    let hitCount = 0;
    for (const s of this.soldiers) {
      if (!s.alive || s.side === attackerSide) continue;
      const dx = s.x - origin.x;
      const dz = s.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const falloff = Math.max(0.45, 1 - (d / Math.max(0.1, radius)) * 0.55);
      const nx = d > 0.05 ? dx / d : Math.cos(s.id * 2.1);
      const nz = d > 0.05 ? dz / d : Math.sin(s.id * 2.1);
      s.vx += nx * horizPower * falloff;
      s.vz += nz * horizPower * falloff;
      s.airVy = Math.max(s.airVy, upPower * (0.75 + Math.random() * 0.45) * falloff);
      s.stagger = Math.max(s.stagger, 0.95);
      s.atkCd = Math.max(s.atkCd, 1.15);
      s.hp -= damage * falloff;
      this.applySoldierStain(s, damage * falloff);
      hitCount++;
      if (s.hp <= 0) {
        this.killSoldier(s, byPlayer, new THREE.Vector3(nx, 0.65, nz));
      } else if (hitCount <= 6) {
        this.onBlood?.(new THREE.Vector3(s.x, s.y + 1.1, s.z), new THREE.Vector3(nx, 0.5, nz), 3.4);
      }
    }
    return hitCount;
  }

  /** V10.0 Directional capsule/corridor multi-hit for rapid thrust barrages (`七探盘蛇`) & rift slices! */
  strikeSoldiersInCorridor(
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    reach: number,
    halfWidth: number,
    damage: number,
    bloodScale = 1.8,
    knockback = 1.8,
    maxBloodEvents = 4
  ): { hits: number; kills: number } {
    const dl = Math.hypot(dirX, dirZ) || 1;
    const fx = dirX / dl;
    const fz = dirZ / dl;
    let hits = 0;
    let kills = 0;
    let bloodSent = 0;
    const rMax = reach + halfWidth;
    for (const s of this.soldiers) {
      if (!s.alive || s.side === 'ally') continue;
      const dx = s.x - origin.x;
      const dz = s.z - origin.z;
      if (Math.abs(dx) > rMax || Math.abs(dz) > rMax) continue;
      const proj = dx * fx + dz * fz;
      if (proj < -0.35 || proj > reach) continue;
      const perp = Math.abs(dx * -fz + dz * fx);
      if (perp > halfWidth) continue;

      s.hp -= damage;
      this.applySoldierStain(s, damage * 1.15);
      s.stagger = Math.max(s.stagger, 0.34);
      s.atkCd = Math.max(s.atkCd, 0.45);
      s.vx += fx * knockback;
      s.vz += fz * knockback;
      hits++;
      if (s.hp <= 0) {
        kills++;
        s.airVy = Math.max(s.airVy, 1.4 + Math.random() * 1.6);
        this.killSoldier(s, true, new THREE.Vector3(fx, 0.38, fz));
      } else if (bloodSent < maxBloodEvents) {
        bloodSent++;
        this.onBlood?.(
          new THREE.Vector3(s.x, s.y + 1.02 + (Math.random() - 0.5) * 0.28, s.z),
          new THREE.Vector3(fx + (Math.random() - 0.5) * 0.45, 0.28 + Math.random() * 0.3, fz + (Math.random() - 0.5) * 0.45),
          bloodScale
        );
      }
    }
    return { hits, kills };
  }

  private grassStampCursor = 0;

  /** Round-robin sample of active marching soldiers & cavalry stamping persistent lanes into the 128×128 GPU grass trail! */
  stampActiveGrassTrails(
    stampFn: (wx: number, wz: number, radius: number, strength: number, dirX: number, dirZ: number) => void,
    sampleCount = 16
  ): void {
    const n = this.soldiers.length;
    if (n === 0) return;
    let stamped = 0;
    const maxScan = Math.min(n, sampleCount * 4);
    for (let k = 0; k < maxScan && stamped < sampleCount; k++) {
      const idx = (this.grassStampCursor + k) % n;
      const s = this.soldiers[idx];
      if (!s.alive) continue;
      const spd2 = s.vx * s.vx + s.vz * s.vz;
      if (spd2 < 0.25) continue;
      const isCav = s.type === 'vanguard';
      const inv = 1 / Math.sqrt(spd2);
      stampFn(s.x, s.z, isCav ? 2.4 : 1.45, isCav ? 0.84 : 0.54, s.vx * inv, s.vz * inv);
      stamped++;
    }
    this.grassStampCursor = (this.grassStampCursor + maxScan) % n;
  }

  /** B1 Environmental slow / stagger from Tongguan ice collapse or Fancheng flood wave */
  applyAreaSlow(targetSide: Side, cx: number, cz: number, radius: number, staggerSec = 2.0): void {
    const r2 = radius * radius;
    for (const s of this.soldiers) {
      if (!s.alive || s.side !== targetSide) continue;
      const dx = s.x - cx;
      const dz = s.z - cz;
      if (dx * dx + dz * dz <= r2) {
        s.stagger = Math.max(s.stagger, staggerSec * (0.65 + Math.random() * 0.45));
        s.atkCd = Math.max(s.atkCd, staggerSec * 0.8);
        s.vx *= 0.25;
        s.vz *= 0.25;
      }
    }
  }

  /** B2 Direct Quick-Command rally push for nearby allied bodyguard squad */
  rallyBodyguardsNearPlayer(
    playerPos: THREE.Vector3,
    order: 'follow' | 'charge' | 'shield' | 'volley' | 'focus_boss',
    bossPos?: THREE.Vector3 | null
  ): number {
    let rallied = 0;
    const maxGuards = 32;
    for (const s of this.soldiers) {
      if (!s.alive || s.side !== 'ally') continue;
      const d = Math.hypot(s.x - playerPos.x, s.z - playerPos.z);
      if (d > 48 && order !== 'charge') continue;
      rallied++;
      if (order === 'follow') {
        const ang = (rallied / maxGuards) * Math.PI * 2;
        const tx = playerPos.x + Math.cos(ang) * (4.2 + (rallied % 3) * 1.4);
        const tz = playerPos.z + Math.sin(ang) * (4.2 + (rallied % 3) * 1.4) + 1.8;
        s.vx += THREE.MathUtils.clamp(tx - s.x, -4.5, 4.5);
        s.vz += THREE.MathUtils.clamp(tz - s.z, -4.5, 4.5);
      } else if (order === 'shield') {
        s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.14);
        s.stagger = 0;
        const lane = ((rallied % 16) - 7.5) * 1.15;
        const row = Math.floor(rallied / 16) * 1.6;
        s.vx += THREE.MathUtils.clamp(playerPos.x + lane - s.x, -4, 4);
        s.vz += THREE.MathUtils.clamp(playerPos.z - 4.2 - row - s.z, -4, 4);
      } else if (order === 'charge') {
        s.atkCd = Math.min(s.atkCd, 0.15);
        s.vz -= 4.8;
      } else if (order === 'focus_boss' && bossPos) {
        const dx = bossPos.x - s.x;
        const dz = bossPos.z - s.z;
        const l = Math.max(0.1, Math.hypot(dx, dz));
        s.vx += (dx / l) * 5.2;
        s.vz += (dz / l) * 5.2;
        s.atkCd = Math.min(s.atkCd, 0.2);
      } else if (order === 'volley' && s.type === 'archer') {
        s.atkCd = 0;
      }
      if (rallied >= maxGuards && order !== 'volley' && order !== 'charge') break;
    }
    return rallied;
  }

  /** Count living soldiers of a side inside a stronghold base capture circle */
  countSideInRadius(side: Side, cx: number, cz: number, radius: number): number {
    let c = 0;
    const rSq = radius * radius;
    for (const s of this.soldiers) {
      if (!s.alive || s.side !== side) continue;
      const dx = s.x - cx;
      const dz = s.z - cz;
      if (dx * dx + dz * dz <= rSq) c++;
    }
    return c;
  }

  /** Count living enemy soldiers outside the fortress gate */
  getOuterFoeCount(): number {
    let c = 0;
    for (const s of this.soldiers) {
      if (s.alive && s.side === 'foe' && s.z > this.gateZ + 1.5) c++;
    }
    return c;
  }

  /** Helper: also allow enemy soldiers to NOT cross through closed walls when searching targets */

  private killSoldier(s: Soldier, byPlayer: boolean, dir: THREE.Vector3): void {
    if (!s.alive) return;
    s.alive = false;
    s.hp = 0;
    s.fall = 0.01;
    const sq = this.squads[s.squadId];
    if (!sq) return;
    sq.aliveCount = Math.max(0, sq.aliveCount - 1);
    // V10.0 Scale morale loss by actual fraction of squad lost (~55–70% casualties to break under discipline!)
    const propLoss = (92 / Math.max(20, sq.initialCount)) * (byPlayer ? 0.92 : 0.72);
    sq.morale = Math.max(0, sq.morale - THREE.MathUtils.clamp(propLoss, 0.45, 2.15));
    const p = new THREE.Vector3(s.x, s.y + 0.95, s.z);
    this.onBlood?.(p, dir, 1.45);
    this.onSoldierKilled?.(s.side, byPlayer, p);
  }

  /** Nearest living enemy soldier for allied hero AI or archer targeting */
  findNearestEnemy(side: Side, x: number, z: number, maxDist = 60): { x: number; y: number; z: number } | null {
    let best: Soldier | null = null;
    let bd = maxDist;
    for (const s of this.soldiers) {
      if (!s.alive || s.side === side) continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best ? { x: best.x, y: best.y, z: best.z } : null;
  }

  /** Fast count of living enemy soldiers inside a radius (for VoiceDirector surrounded callout) */
  countFoesNear(x: number, z: number, radius = 9.5): number {
    const r2 = radius * radius;
    let n = 0;
    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      if (!s.alive || s.side !== 'foe') continue;
      const dx = s.x - x;
      const dz = s.z - z;
      if (dx * dx + dz * dz <= r2) n++;
    }
    return n;
  }

  /** Updates the entire battlefield simulation: commander AI, squads, soldiers, arrows, morale */
  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerRadiusBonus: number,
    bossPos: THREE.Vector3,
    allyHeroPos: THREE.Vector3 | null,
    duelLocked: boolean
  ): void {
    const tStart = performance.now();
    this.frameTick++;
    this.elapsed += dt;
    if (this.ironWallBuffTimer > 0) this.ironWallBuffTimer = Math.max(0, this.ironWallBuffTimer - dt);
    if (this.speedBuffTimer > 0) this.speedBuffTimer = Math.max(0, this.speedBuffTimer - dt);
    if (this.playerMeleeSlotCd > 0) this.playerMeleeSlotCd = Math.max(0, this.playerMeleeSlotCd - dt);

    // Automatic historic Reserve Reinforcements marching from camp when frontline suffers casualties!
    this.reinforceTimer -= dt;
    if (this.reinforceTimer <= 0 && !duelLocked) {
      this.reinforceTimer = 20.0;
      this.tryDeployReserves();
    }

    // 1. Update per-squad centroids, morale recovery/decay, routing check
    let allyMoraleSum = 0,
      allyActive = 0,
      foeMoraleSum = 0,
      foeActive = 0;

    for (const sq of this.squads) {
      sq.underArrowFire = Math.max(0, sq.underArrowFire - dt * 0.45);
      sq.markedTimer = Math.max(0, sq.markedTimer - dt);
      sq.engagedCount = 0;

      let sx = 0,
        sz = 0,
        cnt = 0;
      for (const si of sq.soldierIndices) {
        const s = this.soldiers[si];
        if (!s.alive) continue;
        sx += s.x;
        sz += s.z;
        cnt++;
      }
      sq.aliveCount = cnt;
      if (cnt === 0) {
        sq.banner.visible = false;
        continue;
      }
      sq.cx = sx / cnt;
      sq.cz = sz / cnt;
      sq.banner.visible = true;
      sq.banner.position.set(sq.cx, this.heightAt(sq.cx, sq.cz), sq.cz);

      // Gentle friendly commander morale aura!
      if (sq.side === 'ally') {
        const dp = Math.hypot(sq.cx - playerPos.x, sq.cz - playerPos.z);
        if (dp < playerRadiusBonus) sq.morale = Math.min(100, sq.morale + dt * 2.1);
        if (allyHeroPos && Math.hypot(sq.cx - allyHeroPos.x, sq.cz - allyHeroPos.z) < 15) {
          sq.morale = Math.min(100, sq.morale + dt * 1.4);
        }
        if (this.ironWallBuffTimer > 0) sq.morale = Math.min(100, sq.morale + dt * 3.0);
      } else {
        // V10.0 曹操《步战令》督战定军: commander proximity stiffens veteran Three Kingdoms morale!
        const bossDist = Math.hypot(sq.cx - bossPos.x, sq.cz - bossPos.z);
        if (bossDist < 38) {
          sq.morale = Math.min(100, sq.morale + dt * (bossDist < 18 ? 2.4 : 1.55));
        }
        // Routing squads that put safe distance between themselves & the player regroup to re-enter combat!
        if (sq.routing) {
          const dp = Math.hypot(sq.cx - playerPos.x, sq.cz - playerPos.z);
          if (dp > 15 && cnt >= 5) {
            sq.morale = Math.min(100, sq.morale + dt * 5.2);
          }
        }
      }

      // Heavy casualties pull down morale ONLY once the squad is truly mauled (<26% left)
      const aliveRatio = cnt / Math.max(1, sq.initialCount);
      if (aliveRatio < 0.26) sq.morale = Math.max(0, sq.morale - dt * 1.15);

      // Provost spine (`伍中有不进者，伍长杀之`): intact enemy squads (>32% alive) refuse to collapse early!
      const canRout =
        sq.side === 'ally'
          ? sq.morale < 16
          : (sq.morale < 14 && aliveRatio <= 0.34) || (sq.morale < 6 && aliveRatio <= 0.52);

      if (!sq.routing && canRout) {
        sq.routing = true;
        this.onAlert?.(
          sq.side === 'foe' ? `捷报：敌军【${sq.nameZh}】伤亡惨重，动摇后撤！` : `告急：我军【${sq.nameZh}】动摇溃散，速鸣鼓重整！`,
          sq.side === 'foe' ? `ROUT: Enemy ${sq.nameEn} broke and fell back!` : `ALERT: Allied ${sq.nameEn} is routing!`,
          sq.side === 'foe' ? 'good' : 'warn'
        );
      } else if (sq.routing && sq.morale >= 38 && cnt >= 5) {
        sq.routing = false;
        sq.formation = sq.type === 'archer' ? 'loose' : 'shieldwall';
        sq.order = 'advance';
        if (sq.side === 'foe') {
          this.onAlert?.(
            `敌军【${sq.nameZh}】督战鸣鼓，复结方阵反扑！`,
            `RALLY: Enemy ${sq.nameEn} reformed ranks!`,
            'warn'
          );
        }
      }

      if (sq.side === 'ally') {
        allyMoraleSum += sq.morale;
        allyActive++;
      } else {
        foeMoraleSum += sq.morale;
        foeActive++;
      }
    }

    if (this.soloMode) {
      this.allyMorale = 100;
    } else if (allyActive > 0) {
      this.allyMorale = THREE.MathUtils.lerp(this.allyMorale, allyMoraleSum / allyActive, dt * 1.5);
    }
    if (foeActive > 0) this.foeMorale = THREE.MathUtils.lerp(this.foeMorale, foeMoraleSum / foeActive, dt * 1.5);

    // 2. High-IQ Enemy Commander AI tick (every 0.85s)
    this.aiTimer += dt;
    if (this.aiTimer >= 0.85) {
      this.aiTimer = 0;
      const snaps: SquadSnapshot[] = this.squads.map((sq) => ({
        id: sq.id,
        side: sq.side,
        nameZh: sq.nameZh,
        type: sq.type,
        alive: sq.aliveCount,
        initial: sq.initialCount,
        x: sq.cx,
        z: sq.cz,
        facing: sq.facing,
        targetX: sq.targetX,
        targetZ: sq.targetZ,
        formation: sq.formation,
        order: sq.order,
        morale: sq.morale,
        routing: sq.routing,
        underArrowFire: sq.underArrowFire,
        engagedCount: sq.engagedCount,
        elevation: this.heightAt(sq.cx, sq.cz),
        markedTimer: sq.markedTimer,
      }));
      const plan = evaluateCommanderAI(
        snaps,
        'foe',
        { x: bossPos.x, z: bossPos.z },
        this.aiPosture,
        this.elapsed,
        { halfW: this.mapHalfW - 6, minZ: this.gateZ + 8, maxZ: this.southLimit - 8 }
      );
      this.aiPosture = plan.posture;
      for (const dec of plan.decisions) {
        const sq = this.squads[dec.squadId];
        if (!sq) continue;
        // Keep Inner Castle Citadel Garrison stationed behind the gate until breached!
        if (!this.gateOpen && sq.cz < this.gateZ - 2) {
          sq.order = 'hold';
          sq.targetX = 0;
          sq.targetZ = this.gateZ - 16;
          sq.facing = 0;
          sq.reasonZh = '固守内城帅旗';
          sq.reasonEn = 'Holding inner citadel';
          continue;
        }
        sq.order = dec.order;
        sq.formation = dec.formation;
        sq.targetX = dec.targetX;
        sq.targetZ = this.gateOpen ? dec.targetZ : Math.max(this.gateZ + 6.5, dec.targetZ);
        sq.facing = dec.facing;
        sq.focusEnemySquadId = dec.focusEnemySquadId;
        if (dec.reasonZh) sq.reasonZh = dec.reasonZh;
        if (dec.reasonEn) sq.reasonEn = dec.reasonEn;
      }
      if (plan.alertZh && plan.alertEn) {
        this.onAlert?.(plan.alertZh, plan.alertEn, 'info');
      }
    }

    // 3. Assign formation slot targets & handle squad ranged arrow volleys
    for (const sq of this.squads) {
      if (sq.aliveCount <= 0) continue;

      if (sq.side === 'ally' && sq.order === 'follow') {
        const offX = (sq.indexInSide - 3) * 5.2;
        sq.targetX = THREE.MathUtils.clamp(playerPos.x + offX, -this.mapHalfW + 6, this.mapHalfW - 6);
        sq.targetZ = THREE.MathUtils.clamp(playerPos.z + 7.5, this.gateZ - 26, this.southLimit - 8);
      }

      // Nearest reachable enemy squad for orientation / advancing (ignore garrison inside closed gate!)
      let nearestFoeSq: Squad | null = null;
      let nd = Infinity;
      for (const other of this.squads) {
        if (other.side === sq.side || other.aliveCount <= 0) continue;
        if (!this.gateOpen && (sq.cz > this.gateZ) !== (other.cz > this.gateZ)) continue;
        const d = Math.hypot(other.cx - sq.cx, other.cz - sq.cz);
        // Allies prioritize marked enemy squads for focus fire!
        const weight = sq.side === 'ally' && other.markedTimer > 0 ? d * 0.45 : d;
        if (weight < nd) {
          nd = weight;
          nearestFoeSq = other;
        }
      }

      const isRangedSq = TROOP_DEFS[sq.type].isRanged;
      if (sq.side === 'ally' && (sq.order === 'advance' || sq.order === 'charge')) {
        if (nearestFoeSq) {
          const wantDist = isRangedSq ? 21 : 0;
          const dx = nearestFoeSq.cx - sq.cx;
          const dz = nearestFoeSq.cz - sq.cz;
          const dist = Math.hypot(dx, dz) || 1;
          sq.facing = Math.atan2(dx, dz);
          // Funnel smoothly through the open fortress archway when crossing wallZ!
          const crossingGate = this.gateOpen && (sq.cz > this.gateZ + 2 && nearestFoeSq.cz < this.gateZ - 2);
          const gx = crossingGate ? 0 : nearestFoeSq.cx - (dx / dist) * wantDist;
          const gz = crossingGate ? this.gateZ - 5 : nearestFoeSq.cz - (dz / dist) * wantDist;
          const lerpSpd = sq.order === 'charge' ? 2.4 : 1.55;
          sq.targetX = THREE.MathUtils.lerp(sq.targetX, gx, Math.min(1, dt * lerpSpd));
          sq.targetZ = THREE.MathUtils.lerp(sq.targetZ, gz, Math.min(1, dt * lerpSpd));
          sq.reasonZh = crossingGate ? '破门涌入内城！' : sq.order === 'charge' ? '全军突击接敌！' : '自动推进交锋';
          sq.reasonEn = crossingGate ? 'Storming the gate!' : 'Advancing to engage';
        } else if (!this.gateOpen && !isRangedSq) {
          // Outer enemy cleared! Auto-march right up against the wooden doors inside the archway!
          sq.targetX = THREE.MathUtils.lerp(sq.targetX, (sq.indexInSide - 2) * 1.15, Math.min(1, dt * 1.8));
          sq.targetZ = THREE.MathUtils.lerp(sq.targetZ, this.gateZ + 1.35, Math.min(1, dt * 1.8));
          sq.facing = Math.PI;
          sq.reasonZh = '围攻撞击城门！';
          sq.reasonEn = 'Battering the city gate!';
        } else if (this.gateOpen) {
          // Gate is open! Pour inside to capture the Inner Citadel stronghold!
          const inside = sq.cz < this.gateZ - 3;
          const gx = inside ? (sq.indexInSide - 2) * 4.2 : 0;
          const gz = inside ? (isRangedSq ? this.gateZ - 11 : this.gateZ - 20) : this.gateZ - 6;
          sq.targetX = THREE.MathUtils.lerp(sq.targetX, gx, Math.min(1, dt * 1.8));
          sq.targetZ = THREE.MathUtils.lerp(sq.targetZ, gz, Math.min(1, dt * 1.8));
          sq.facing = Math.PI;
          sq.reasonZh = inside ? '占领内城帅旗！' : '杀入城池！';
          sq.reasonEn = inside ? 'Capturing inner citadel!' : 'Marching into the castle!';
        }
      } else if (nearestFoeSq && sq.order === 'hold') {
        sq.facing = Math.atan2(nearestFoeSq.cx - sq.cx, nearestFoeSq.cz - sq.cz);
      }

      const living = sq.soldierIndices.map((idx) => this.soldiers[idx]).filter((s) => s.alive);
      const offsets = computeFormationOffsets(living.length, sq.formation);
      living.forEach((s, k) => {
        const wp = localToWorldXZ(sq.targetX, sq.targetZ, sq.facing, offsets[k]);
        s.slotX = wp.x;
        s.slotZ = wp.z;
      });

      // Coordinated Crossbow / Archer Volley!
      const tDef = TROOP_DEFS[sq.type];
      if (tDef.isRanged && !sq.routing && sq.order !== 'fallback' && !duelLocked) {
        sq.volleyTimer -= dt;
        const volleyTarget =
          (sq.focusEnemySquadId !== null && this.squads[sq.focusEnemySquadId]?.aliveCount > 0
            ? this.squads[sq.focusEnemySquadId]
            : nearestFoeSq);
        if (sq.volleyTimer <= 0 && (volleyTarget || sq.side === 'foe')) {
          // V10.0 `麴义强弩齐射`: if player charges exposed ahead of friendly troops, enemy crossbowmen focus a disciplined volley!
          const pDist = sq.side === 'foe' ? Math.hypot(playerPos.x - sq.cx, playerPos.z - sq.cz) : 999;
          const snipePlayer =
            sq.side === 'foe' &&
            pDist > 10.5 &&
            pDist < tDef.rangeMax + 6 &&
            (this.soloMode ||
              !volleyTarget ||
              (pDist < Math.hypot((volleyTarget as Squad).cx - sq.cx, (volleyTarget as Squad).cz - sq.cz) + 4 &&
                Math.random() < 0.42));
          // V10.6 HARD FIX 「卡死」: `volleyTarget` can be null here — enemy archers are allowed to volley with no
          // living target (`sq.side === 'foe'` opens the outer gate above), and when sniping is ruled out by range
          // the old `volleyTarget!.cx` threw a TypeError EVERY FRAME. The exception aborted the whole rest of
          // stepGameplay (movement, combat, render prep) — the browser log filled with thousands of identical
          // errors while the battle simply froze. Resolve a non-null aim point before touching cx/cz.
          let aimTarget: Squad | null = volleyTarget;
          if (!aimTarget && sq.side === 'foe') {
            for (const other of this.squads) {
              if (other.side !== sq.side && other.aliveCount > 0) { aimTarget = other; break; }
            }
          }
          if (!aimTarget && !snipePlayer) {
            sq.volleyTimer = 0.6;
            continue;
          }
          const aimX = snipePlayer ? playerPos.x : (aimTarget as Squad).cx;
          const aimZ = snipePlayer ? playerPos.z : (aimTarget as Squad).cz;
          const dist = snipePlayer ? pDist : Math.hypot(aimX - sq.cx, aimZ - sq.cz);
          if (dist < tDef.rangeMax + 8 && dist > 6.5) {
            sq.volleyTimer = tDef.attackCd * (snipePlayer ? 1.12 : 0.96) + Math.random() * 0.75;
            const elevBonus =
              this.heightAt(sq.cx, sq.cz) - this.heightAt(aimX, aimZ) > 1.2
                ? 1.28
                : 1.0;
            const shots = Math.min(living.length, snipePlayer ? 10 : 15);
            const isFire = (this.battle.id === 'guandu' && Math.random() < 0.35) || (snipePlayer && Math.random() < 0.22);
            const stride = Math.max(1, Math.floor(living.length / Math.max(1, shots)));
            for (let k = 0; k < shots; k++) {
              const shooter = living[(k * stride + this.frameTick) % living.length];
              shooter.atkAnim = 0.35;
              const start = new THREE.Vector3(shooter.x, shooter.y + 1.48, shooter.z);
              const scatter = snipePlayer ? 2.4 + dist * 0.045 : 3.1 + dist * 0.058;
              const end = new THREE.Vector3(
                aimX + (Math.random() - 0.5) * scatter * 2,
                this.heightAt(aimX, aimZ) + (snipePlayer ? 1.15 : 0.9),
                aimZ + (Math.random() - 0.5) * scatter * 2
              );
              this.spawnArrow(start, end, sq.side, tDef.damage * elevBonus, isFire, snipePlayer ? 32 : 35);
            }
          } else {
            sq.volleyTimer = 0.6;
          }
        }
      }
    }

    // 4. Rebuild zero-GC Uniform Spatial Hash Grid before O(N) soldier physics & combat!
    this.rebuildSpatialGrid();
    const n = this.soldiers.length;
    const fTick = this.frameTick;
    for (let i = 0; i < n; i++) {
      const s = this.soldiers[i];
      if (!s.alive) {
        if (s.fall < 1) s.fall = Math.min(1, s.fall + dt * 3.4);
        if (!s.corpseCleared) {
          s.deadAge += dt;
          if (s.deadAge >= 6.8) s.corpseCleared = true;
        }
        continue;
      }
      if (s.hitCooldown > 0) s.hitCooldown = Math.max(0, s.hitCooldown - dt);
      if (s.atkCd > 0) s.atkCd = Math.max(0, s.atkCd - dt);
      if (s.atkAnim > 0) s.atkAnim = Math.max(0, s.atkAnim - dt);
      if (s.burning > 0) {
        s.burning -= dt;
        s.hp -= dt * 7.5;
        if (s.hp <= 0) {
          this.killSoldier(s, false, new THREE.Vector3(0, 1, 0));
          continue;
        }
      }

      const sq = this.squads[s.squadId];
      const def = TROOP_DEFS[s.type];
      const form = FORMATION_DEFS[sq.formation];

      // Decay knockback impulse & step airborne physics gravity!
      s.vx *= Math.exp(-dt * (s.airY > 0.05 ? 2.1 : 6.5));
      s.vz *= Math.exp(-dt * (s.airY > 0.05 ? 2.1 : 6.5));
      if (s.airY > 0 || s.airVy !== 0) {
        s.airVy -= 21.0 * dt;
        s.airY += s.airVy * dt;
        if (s.airY <= 0) {
          s.airY = 0;
          s.airVy = Math.abs(s.airVy) > 4.2 ? -s.airVy * 0.22 : 0;
        }
      }

      if (s.stagger > 0 || s.airY > 0.08) {
        s.stagger = Math.max(0, s.stagger - dt);
        s.x += s.vx * dt;
        s.z += s.vz * dt;
        if (this.clampPos) this.clampPos(s, 0.45);
        s.y = this.heightAt(s.x, s.z) + s.airY;
        continue;
      }

      // V10.0 Authentic `溃而不散 · 退回主将重整` (routing soldiers regroup toward boss/rear rally instead of edge suicide!)
      if (sq.routing) {
        const rallyX = s.side === 'foe' ? bossPos.x + Math.sin(s.id * 1.9) * 8.5 : Math.sin(s.id * 1.9) * 10;
        const rallyZ = s.side === 'ally' ? this.southLimit - 6 : Math.min(bossPos.z - 6, this.gateZ + 12);
        const dx = rallyX - s.x;
        const dz = rallyZ - s.z;
        const fl = Math.hypot(dx, dz) || 1;
        if (fl > 2.5) {
          const spd = def.speed * 1.18;
          s.x += (dx / fl) * spd * dt;
          s.z += (dz / fl) * spd * dt;
          s.facing = Math.atan2(dx, dz);
          s.walkPhase += dt * spd * 3.0;
        } else {
          // Turn back to face player once rallied at rear line!
          s.facing = Math.atan2(playerPos.x - s.x, playerPos.z - s.z);
        }
        if (this.clampPos) this.clampPos(s, 0.45);
        s.y = this.heightAt(s.x, s.z);
        continue;
      }

      // Dramatic Dynasty Warriors: Origins Officer Duel Encirclement Ring!
      if (duelLocked) {
        const dp = Math.hypot(s.x - playerPos.x, s.z - playerPos.z);
        if (dp < 11.2) {
          if (dp < 8.4) {
            const awayX = (s.x - playerPos.x) / Math.max(0.2, dp);
            const awayZ = (s.z - playerPos.z) / Math.max(0.2, dp);
            s.x += awayX * 4.4 * dt;
            s.z += awayZ * 4.4 * dt;
          }
          s.facing = Math.atan2(playerPos.x - s.x, playerPos.z - s.z);
          // Pump weapons upward cheering the generals!
          if (s.atkAnim <= 0 && Math.sin(this.elapsed * 4.2 + s.id * 1.7) > 0.88) {
            s.atkAnim = 0.36;
          }
          if (this.clampPos) this.clampPos(s, 0.45);
          s.y = this.heightAt(s.x, s.z) + s.airY;
          continue;
        }
      }

      // Ally melee soldiers march deep inside the archway and physically batter the closed fortress gate!
      if (
        s.side === 'ally' &&
        !this.gateOpen &&
        !def.isRanged &&
        !duelLocked &&
        Math.abs(s.x) < 4.4 &&
        s.z <= this.gateZ + 4.4 &&
        s.z >= this.gateZ - 0.5
      ) {
        s.facing = Math.PI;
        if (s.atkCd <= 0) {
          s.atkCd = def.attackCd * (0.95 + Math.random() * 0.35);
          s.atkAnim = 0.42;
          this.onGateSiegeHit?.(def.damage * 0.52, new THREE.Vector3(s.x, s.y + 1.5, this.gateZ + 0.1));
        }
        s.y = this.heightAt(s.x, s.z) + s.airY;
        continue;
      }

      // Find nearest close enemy soldier (engage window depends on order!)
      const seekRange =
        sq.order === 'charge'
          ? 24
          : sq.order === 'advance'
            ? 11.5
            : sq.order === 'fallback'
              ? 2.2
              : def.isRanged
                ? 4.0
                : 5.5;

      let target: Soldier | null = null;
      let td = seekRange;
      if (s.targetSoldier >= 0) {
        const cur = this.soldiers[s.targetSoldier];
        if (cur && cur.alive) {
          const cd = Math.hypot(cur.x - s.x, cur.z - s.z);
          if (cd < seekRange * 1.25) {
            target = cur;
            td = cd;
          }
        }
      }
      // O(1) amortized Spatial-Hash enemy search (staggered 1-in-4 frames when acquiring a new foe!)
      if (!target && ((i + fTick) & 3) === 0) {
        const gx = this.cellCoordX(s.x);
        const gz = this.cellCoordZ(s.z);
        const maxRing = sq.order === 'charge' ? 5 : 3;
        let tdSq = td * td;
        for (let ring = 0; ring <= maxRing && !target; ring++) {
          const x0 = Math.max(0, gx - ring);
          const x1 = Math.min(GRID_W - 1, gx + ring);
          const z0 = Math.max(0, gz - ring);
          const z1 = Math.min(GRID_H - 1, gz + ring);
          for (let cz = z0; cz <= z1; cz++) {
            const rowOff = cz * GRID_W;
            for (let cx = x0; cx <= x1; cx++) {
              if (ring > 0 && cx > x0 && cx < x1 && cz > z0 && cz < z1) continue;
              let j = this.gridHead[rowOff + cx];
              while (j !== -1) {
                const o = this.soldiers[j];
                if (o.alive && o.side !== s.side) {
                  if (this.gateOpen || (s.z > this.gateZ) === (o.z > this.gateZ)) {
                    const dx = o.x - s.x;
                    const dz = o.z - s.z;
                    const dSq = dx * dx + dz * dz;
                    if (dSq < tdSq) {
                      tdSq = dSq;
                      target = o;
                      s.targetSoldier = j;
                    }
                  }
                }
                j = this.gridNext[j];
              }
            }
          }
        }
        if (target) td = Math.sqrt(tdSq);
      }

      // V10.0 `一部受敌，余部进救` (Cao Cao 《步战令》): nearby melee squads actively coordinate to pinch an exposed player!
      const playerDist = s.side === 'foe' && !duelLocked ? Math.hypot(playerPos.x - s.x, playerPos.z - s.z) : 999;
      const pinchRange =
        def.isRanged
          ? 0
          : sq.order === 'charge'
            ? 20.5
            : s.type === 'vanguard'
              ? 16.5
              : 12.2;
      const chasePlayer =
        s.side === 'foe' && !def.isRanged && playerDist < pinchRange && (!target || playerDist < td * 1.08);

      const allyBoost = s.side === 'ally' && this.speedBuffTimer > 0 ? 1.32 : 1.0;
      const moveSpd = def.speed * form.moveMult * allyBoost * (sq.order === 'charge' ? 1.22 : 1.0);

      let goalX = s.slotX;
      let goalZ = s.slotZ;
      let wantFace = sq.facing;
      let attacking = false;

      if (chasePlayer) {
        sq.engagedCount++;
        // V10.0 Combined-Arms Encirclement Ring (`盾矛配合 · 鹤翼合围 · 钩形包抄`, zero GC allocations!):
        // Base axis points from player toward enemy squad centroid (so player's front faces enemy line)
        const baseAng = Math.atan2(sq.cx - playerPos.x, sq.cz - playerPos.z);
        const slotHash = ((s.id * 2654435761) >>> 0) / 4294967296; // deterministic [0, 1)
        const sideSign = (s.id & 1) === 0 ? 1 : -1;
        let ringAng = baseAng;
        let ringRad = def.reach * 0.92;

        if (s.type === 'shield') {
          // `先登伏楯`: lock a tight frontal shield wall (±58° arc) pinning the player!
          ringAng = baseAng + (slotHash - 0.5) * 1.98;
          ringRad = 1.92 + (s.id % 3) * 0.22;
        } else if (s.type === 'spear') {
          // `盾矛配合`: 2nd-rank halberds/spears stand behind shields and thrust past with superior reach!
          ringAng = baseAng + (slotHash - 0.5) * 2.45;
          ringRad = 2.68 + (s.id % 3) * 0.26;
        } else {
          // `钩形包抄`: vanguards curve wide onto player's FLANKS & BACK (±102°..175°) to break guard!
          ringAng = baseAng + sideSign * (1.76 + slotHash * 1.24);
          ringRad = 2.05 + (s.id % 2) * 0.35;
        }

        const slotGoalX = playerPos.x + Math.sin(ringAng) * ringRad;
        const slotGoalZ = playerPos.z + Math.cos(ringAng) * ringRad;
        // Blend into wide flanking detour when vanguard is still on player's frontal side
        if (s.type === 'vanguard' && playerDist > 3.2 && playerDist < 9.5) {
          const wideAng = baseAng + sideSign * 1.48;
          goalX = playerPos.x + Math.sin(wideAng) * Math.max(3.6, playerDist * 0.68);
          goalZ = playerPos.z + Math.cos(wideAng) * Math.max(3.6, playerDist * 0.68);
        } else {
          goalX = slotGoalX;
          goalZ = slotGoalZ;
        }

        wantFace = Math.atan2(playerPos.x - s.x, playerPos.z - s.z);
        const effReach = s.type === 'spear' ? def.reach + 0.82 : def.reach + 0.44;
        if (playerDist <= effReach) {
          attacking = true;
          // Coordinated staggered strikes: flanks & rear punish faster so players MUST use footwork!
          const canSwing = !this.outnumberedMode || this.playerMeleeSlotCd <= 0;
          if (s.atkCd <= 0 && canSwing) {
            // Subtle synchronized rhythm wave every 2.8s (coordinated spear-wall surge!)
            const surgePhase = Math.sin(this.elapsed * 2.25) > 0.72 ? 0.84 : 1.0;
            s.atkCd = def.attackCd * surgePhase * (0.94 + Math.random() * 0.34);
            s.atkAnim = 0.42;
            if (this.outnumberedMode) this.playerMeleeSlotCd = 0.20;
            // Meaningful soldier threat! Flank vanguards & 2nd-rank spears chunk HP if ignored
            const roleMult = s.type === 'vanguard' ? 1.22 : s.type === 'spear' ? 1.12 : 0.96;
            this.onPlayerStruck?.(def.damage * roleMult, new THREE.Vector3(s.x, s.y + 1.2, s.z), false);
          }
        }
      } else if (target) {
        sq.engagedCount++;
        goalX = target.x;
        goalZ = target.z;
        wantFace = Math.atan2(target.x - s.x, target.z - s.z);
        if (td <= def.reach) {
          attacking = true;
          if (s.atkCd <= 0) {
            s.atkCd = def.attackCd * (0.85 + Math.random() * 0.35);
            s.atkAnim = 0.38;
            const tSq = this.squads[target.squadId];
            const tForm = FORMATION_DEFS[tSq.formation];
            const cMult = troopCounterMult(s.type, target.type);
            const flank = computeFlankFactor(s.x, s.z, target.x, target.z, target.facing);
            const moraleMult = 0.78 + (sq.morale / 100) * 0.40;
            const braceMult = s.type === 'spear' && target.type === 'vanguard' && sq.order === 'hold' ? 1.35 : 1.0;
            const wallDef = tSq.side === 'ally' && this.ironWallBuffTimer > 0 ? 0.60 : 1.0;
            const dmg =
              (def.damage * cMult * flank.dmgMult * moraleMult * form.chargeMult * braceMult * wallDef) /
              tForm.meleeDefMult *
              (1 - TROOP_DEFS[target.type].armor * 0.55);

            target.hp -= dmg;
            this.applySoldierStain(target, dmg);
            if (flank.isFlank) tSq.morale = Math.max(0, tSq.morale - flank.moralePenalty * 0.18);
            if (target.hp <= 0) {
              this.killSoldier(
                target,
                false,
                new THREE.Vector3(target.x - s.x, 0.25, target.z - s.z).normalize()
              );
              s.targetSoldier = -1;
            }
          }
        }
      }

      if (!attacking) {
        const dx = goalX - s.x;
        const dz = goalZ - s.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.22) {
          const step = Math.min(dist, moveSpd * dt);
          s.x += (dx / dist) * step;
          s.z += (dz / dist) * step;
          s.walkPhase += step * 3.8;
          if (dist > 1.0) wantFace = Math.atan2(dx, dz);
        }
      }

      // Smooth yaw turning
      let diff = wantFace - s.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      s.facing += diff * Math.min(1, dt * 8.0);

      // O(1) Spatial-Hash soft personal-space separation (3x3 cells, capped push budget — 200x faster at 2,000 troops!)
      {
        const gx = this.cellCoordX(s.x);
        const gz = this.cellCoordZ(s.z);
        const x0 = gx > 0 ? gx - 1 : 0;
        const x1 = gx < GRID_W - 1 ? gx + 1 : GRID_W - 1;
        const z0 = gz > 0 ? gz - 1 : 0;
        const z1 = gz < GRID_H - 1 ? gz + 1 : GRID_H - 1;
        let checks = 0;
        const minD = 0.86;
        const minDSq = minD * minD;
        for (let cz = z0; cz <= z1 && checks < 10; cz++) {
          const rowOff = cz * GRID_W;
          for (let cx = x0; cx <= x1 && checks < 10; cx++) {
            let j = this.gridHead[rowOff + cx];
            while (j !== -1 && checks < 10) {
              if (j > i) {
                const o = this.soldiers[j];
                const dx = s.x - o.x;
                const dz = s.z - o.z;
                const dSq = dx * dx + dz * dz;
                if (dSq > 0.0001 && dSq < minDSq) {
                  const d = Math.sqrt(dSq);
                  const push = (minD - d) * 0.38;
                  const nx = dx / d;
                  const nz = dz / d;
                  s.x += nx * push;
                  s.z += nz * push;
                  o.x -= nx * push;
                  o.z -= nz * push;
                  checks++;
                }
              }
              j = this.gridNext[j];
            }
          }
        }
      }

      s.x += s.vx * dt;
      s.z += s.vz * dt;
      if (this.clampPos) {
        this.clampPos(s, 0.45);
      } else {
        s.x = THREE.MathUtils.clamp(s.x, -this.mapHalfW, this.mapHalfW);
        s.z = THREE.MathUtils.clamp(s.z, this.gateZ - 32, this.southLimit);
      }
      s.y = this.heightAt(s.x, s.z) + s.airY;
    }

    // 5. Update Physical Parabolic Arrows & Fire Arrows (uses Spatial Hash!)
    this.updateArrows(dt, playerPos);

    // 6. Write 3-tier camera-distance LOD instanced transforms to GPU
    this.syncInstanceMatrices(playerPos.x, playerPos.z, false);
    this.lastSimMs = performance.now() - tStart;
  }

  /** Recycles long-cleared fallen soldier slots from camp flanks as historic reinforcement waves! */
  private tryDeployReserves(): void {
    const deploySide = (side: Side) => {
      const avail = side === 'ally' ? this.allyReserves : this.foeReserves;
      if (avail <= 0) return;
      const sideSquads = this.squads.filter((q) => q.side === side && q.aliveCount < q.initialCount * 0.65);
      if (sideSquads.length === 0) return;
      let spawned = 0;
      const capBatch = Math.min(avail, 70);
      for (const sq of sideSquads) {
        const def = TROOP_DEFS[sq.type];
        const spawnZ = side === 'ally' ? this.southLimit - 9 : this.gateZ + 7;
        for (const si of sq.soldierIndices) {
          if (spawned >= capBatch) break;
          const s = this.soldiers[si];
          if (s.alive || !s.corpseCleared) continue;
          const spreadX = THREE.MathUtils.clamp(sq.cx + (Math.random() - 0.5) * 18, -this.mapHalfW + 8, this.mapHalfW - 8);
          const spreadZ = spawnZ + (Math.random() - 0.5) * 8;
          s.alive = true;
          s.corpseCleared = false;
          s.fall = 0;
          s.deadAge = 0;
          s.hp = def.maxHp;
          s.burning = 0;
          s.stagger = 0;
          s.airY = 0;
          s.airVy = 0;
          s.vx = 0;
          s.vz = 0;
          s.targetSoldier = -1;
          s.x = spreadX;
          s.z = spreadZ;
          s.y = this.heightAt(s.x, s.z);
          sq.aliveCount++;
          spawned++;
        }
        if (spawned >= capBatch) break;
      }
      if (spawned > 0) {
        if (side === 'ally') this.allyReserves = Math.max(0, this.allyReserves - spawned);
        else this.foeReserves = Math.max(0, this.foeReserves - spawned);
        this.onAlert?.(
          side === 'ally'
            ? `【援军驰援】我军后营 ${spawned} 名生力军杀入战场！（余备 ${this.allyReserves}）`
            : `【敌军增援】关内涌出 ${spawned} 名敌军援兵！（敌余备 ${this.foeReserves}）`,
          side === 'ally' ? `Allied reinforcements +${spawned}!` : `Enemy reinforcements +${spawned}!`,
          side === 'ally' ? 'good' : 'warn'
        );
      }
    };
    deploySide('ally');
    deploySide('foe');
  }

  private updateArrows(dt: number, playerPos: THREE.Vector3): void {
    const g = 16.5;
    let highWater = 0;
    let dirty = false;
    for (let i = 0; i < this.arrows.length; i++) {
      const a = this.arrows[i];
      if (!a.alive && !a.stuck) {
        if (i < this.prevArrowHighWater) {
          this.imArrow.setMatrixAt(i, this.zeroMat);
          this.imFireTip.setMatrixAt(i, this.zeroMat);
          dirty = true;
        }
        continue;
      }
      if (a.stuck) {
        a.stuckAge += dt;
        if (a.stuckAge > 14) {
          a.stuck = false;
          this.imArrow.setMatrixAt(i, this.zeroMat);
          this.imFireTip.setMatrixAt(i, this.zeroMat);
          dirty = true;
        } else {
          highWater = i + 1;
        }
        continue;
      }

      a.vel.y -= g * dt;
      a.pos.addScaledVector(a.vel, dt);
      dirty = true;

      // Check ground impact
      const gy = this.heightAt(a.pos.x, a.pos.z);
      if (a.pos.y <= gy + 0.05) {
        a.pos.y = gy + 0.05;
        a.alive = false;
        a.stuck = true;
        a.stuckAge = 0;
        this.dummy.position.copy(a.pos);
        this.tmpArrowLook.copy(a.pos).add(a.vel);
        this.dummy.lookAt(this.tmpArrowLook);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.imArrow.setMatrixAt(i, this.dummy.matrix);
        this.imFireTip.setMatrixAt(i, this.zeroMat);
        highWater = i + 1;
        continue;
      }

      // Check hero hit callback
      if (this.onHeroArrowHit && this.onHeroArrowHit(a.side, a.pos, a.damage, a.isPlayerBolt)) {
        a.alive = false;
        this.imArrow.setMatrixAt(i, this.zeroMat);
        this.imFireTip.setMatrixAt(i, this.zeroMat);
        continue;
      }

      // Check enemy arrow hitting player
      if (a.side === 'foe' && Math.hypot(a.pos.x - playerPos.x, a.pos.z - playerPos.z) < 0.55 && a.pos.y > playerPos.y + 0.1 && a.pos.y < playerPos.y + 1.85) {
        a.alive = false;
        this.onPlayerStruck?.(a.damage * 0.82, a.pos.clone(), true);
        this.imArrow.setMatrixAt(i, this.zeroMat);
        this.imFireTip.setMatrixAt(i, this.zeroMat);
        continue;
      }

      // O(1) Spatial-Hash soldier arrow hit check (250x faster than scanning 2,000 soldiers per arrow!)
      let hit = false;
      const agx = this.cellCoordX(a.pos.x);
      const agz = this.cellCoordZ(a.pos.z);
      const ax0 = agx > 0 ? agx - 1 : 0;
      const ax1 = agx < GRID_W - 1 ? agx + 1 : GRID_W - 1;
      const az0 = agz > 0 ? agz - 1 : 0;
      const az1 = agz < GRID_H - 1 ? agz + 1 : GRID_H - 1;
      for (let cz = az0; cz <= az1 && !hit; cz++) {
        const rowOff = cz * GRID_W;
        for (let cx = ax0; cx <= ax1 && !hit; cx++) {
          let si = this.gridHead[rowOff + cx];
          while (si !== -1) {
            const s = this.soldiers[si];
            if (s.alive && s.side !== a.side) {
              if (
                Math.abs(s.x - a.pos.x) <= 0.62 &&
                Math.abs(s.z - a.pos.z) <= 0.62 &&
                a.pos.y >= s.y &&
                a.pos.y <= s.y + 1.85
              ) {
                const sq = this.squads[s.squadId];
                sq.underArrowFire = Math.min(2.0, sq.underArrowFire + 0.22);
                if (a.isPlayerBolt) sq.markedTimer = 8.0;
                const def = TROOP_DEFS[s.type];
                const form = FORMATION_DEFS[sq.formation];
                const cMult = troopCounterMult('archer', s.type);
                const wallDef = sq.side === 'ally' && this.ironWallBuffTimer > 0 ? 0.55 : 1.0;
                const dmg = (a.damage * cMult * wallDef) / form.arrowDefMult;
                s.hp -= dmg;
                this.applySoldierStain(s, dmg, def.hasShield && sq.formation === 'shieldwall');
                if (a.isFire) {
                  s.burning = 3.5;
                  sq.morale = Math.max(0, sq.morale - 1.35);
                }
                if (def.hasShield && sq.formation === 'shieldwall') {
                  this.onSpark?.(a.pos.clone(), 3);
                }
                if (s.hp <= 0) {
                  this.killSoldier(s, a.isPlayerBolt, this.tmpArrowDir.copy(a.vel).normalize());
                }
                a.alive = false;
                hit = true;
                break;
              }
            }
            si = this.gridNext[si];
          }
        }
      }

      if (hit) {
        this.imArrow.setMatrixAt(i, this.zeroMat);
        this.imFireTip.setMatrixAt(i, this.zeroMat);
      } else {
        highWater = i + 1;
        this.dummy.position.copy(a.pos);
        this.tmpArrowLook.copy(a.pos).add(a.vel);
        this.dummy.lookAt(this.tmpArrowLook);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.imArrow.setMatrixAt(i, this.dummy.matrix);
        if (a.isFire) {
          this.dummy.scale.set(1.2, 1.2, 2.2);
          this.dummy.updateMatrix();
          this.imFireTip.setMatrixAt(i, this.dummy.matrix);
        } else {
          this.imFireTip.setMatrixAt(i, this.zeroMat);
        }
      }
    }
    const uploadCount = Math.max(highWater, this.prevArrowHighWater);
    this.imArrow.count = highWater;
    this.imFireTip.count = highWater;
    this.prevArrowHighWater = highWater;
    if (dirty && uploadCount > 0) {
      const floats = uploadCount * 16;
      this.imArrow.instanceMatrix.clearUpdateRanges();
      this.imArrow.instanceMatrix.addUpdateRange(0, floats);
      this.imArrow.instanceMatrix.needsUpdate = true;
      this.imFireTip.instanceMatrix.clearUpdateRanges();
      this.imFireTip.instanceMatrix.addUpdateRange(0, floats);
      this.imFireTip.instanceMatrix.needsUpdate = true;
    }
  }

  /** 3-tier distance LOD instanced sync (<38m full 11-part, 38-95m 6-part staggered /2, >95m 3-part phalanx /4!) */
  private syncInstanceMatrices(refX = 0, refZ = 0, forceAll = false): void {
    const d = this.dummy;
    const sin = Math.sin;
    const cos = Math.cos;
    const tick = this.frameTick;
    const nearSq = this.nearLodSq;
    const midSq = this.midLodSq;

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      const yaw = s.facing;
      const sx = sin(yaw);
      const cz = cos(yaw);
      const rx = cz; // local +X right in world
      const rz = -sx;

      if (!s.alive) {
        if (s.corpseCleared) {
          if (s.deadAge < 7.2 || forceAll) {
            this.imTorso.setMatrixAt(i, this.zeroMat);
            this.imSkirt.setMatrixAt(i, this.zeroMat);
            this.imHead.setMatrixAt(i, this.zeroMat);
            this.imHelm.setMatrixAt(i, this.zeroMat);
            this.imLPaul.setMatrixAt(i, this.zeroMat);
            this.imRPaul.setMatrixAt(i, this.zeroMat);
            this.imLLeg.setMatrixAt(i, this.zeroMat);
            this.imRLeg.setMatrixAt(i, this.zeroMat);
            this.imShield.setMatrixAt(i, this.zeroMat);
            this.imBlade.setMatrixAt(i, this.zeroMat);
            this.imPole.setMatrixAt(i, this.zeroMat);
            this.imShadow.setMatrixAt(i, this.zeroMat);
            s.deadAge = 99; // freeze cleared slot until reinforced!
          }
          continue;
        }
        // Smooth sink after 4.6s before disappearing cleanly
        const fallAng = s.fall * (Math.PI * 0.48);
        const sink = s.deadAge > 4.6 ? (s.deadAge - 4.6) * 0.25 : 0;
        const dropY = s.y + (1 - s.fall) * 0.9 + 0.14 - sink;
        d.position.set(s.x, dropY, s.z);
        d.rotation.set(fallAng, yaw, 0, 'YXZ');
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.imTorso.setMatrixAt(i, d.matrix);
        this.imSkirt.setMatrixAt(i, this.zeroMat);
        this.imHead.setMatrixAt(i, this.zeroMat);
        this.imHelm.setMatrixAt(i, this.zeroMat);
        this.imLPaul.setMatrixAt(i, this.zeroMat);
        this.imRPaul.setMatrixAt(i, this.zeroMat);
        this.imLLeg.setMatrixAt(i, this.zeroMat);
        this.imRLeg.setMatrixAt(i, this.zeroMat);
        this.imShield.setMatrixAt(i, this.zeroMat);
        this.imBlade.setMatrixAt(i, this.zeroMat);
        this.imPole.setMatrixAt(i, this.zeroMat);
        this.imShadow.setMatrixAt(i, this.zeroMat);
        continue;
      }

      const ddx = s.x - refX;
      const ddz = s.z - refZ;
      const distSq = ddx * ddx + ddz * ddz;
      const lod = distSq < nearSq ? 0 : distSq < midSq ? 1 : 2;
      if (!forceAll) {
        if (lod === 1 && ((i + tick) & 1) !== 0) continue;
        if (lod === 2 && ((i + tick) & 3) !== 0) continue;
      }

      const sq = this.squads[s.squadId];
      const baseSc = s.type === 'vanguard' ? 1.08 : s.type === 'archer' ? 0.96 : 1.0;

      // Grounded directional contact shadow ellipse beneath every living soldier
      d.position.set(s.x + this.shadowOffX * baseSc, s.y + 0.045, s.z + this.shadowOffZ * baseSc);
      d.rotation.set(0, this.shadowYaw, 0, 'YXZ');
      d.scale.set(baseSc, 1, baseSc);
      d.updateMatrix();
      this.imShadow.setMatrixAt(i, d.matrix);

      // ── LOD 2 (>95m): Bold 3-part heroic mass phalanx (torso+skirt, gleaming helm, tall bristling spear!) ──
      if (lod === 2) {
        const bob = Math.abs(sin(s.walkPhase)) * 0.04;
        d.position.set(s.x, s.y + 0.96 * baseSc + bob, s.z);
        d.rotation.set(0, yaw, 0, 'YXZ');
        d.scale.set(baseSc * 1.18, baseSc * 1.95, baseSc * 1.15);
        d.updateMatrix();
        this.imTorso.setMatrixAt(i, d.matrix);

        d.position.set(s.x, s.y + 1.56 * baseSc + bob, s.z);
        d.scale.set(baseSc * 1.1, baseSc * 1.12, baseSc * 1.1);
        d.updateMatrix();
        this.imHelm.setMatrixAt(i, d.matrix);

        if (s.type === 'spear' || s.type === 'vanguard') {
          d.position.set(s.x - rx * 0.24, s.y + 1.05 + bob, s.z - rz * 0.24);
          d.rotation.set(0.22, yaw, 0, 'YXZ');
          d.scale.set(1.15, 1.25, 1.15);
          d.updateMatrix();
          this.imPole.setMatrixAt(i, d.matrix);
        } else {
          this.imPole.setMatrixAt(i, this.zeroMat);
        }
        this.imSkirt.setMatrixAt(i, this.zeroMat);
        this.imHead.setMatrixAt(i, this.zeroMat);
        this.imLPaul.setMatrixAt(i, this.zeroMat);
        this.imRPaul.setMatrixAt(i, this.zeroMat);
        this.imLLeg.setMatrixAt(i, this.zeroMat);
        this.imRLeg.setMatrixAt(i, this.zeroMat);
        this.imShield.setMatrixAt(i, this.zeroMat);
        this.imBlade.setMatrixAt(i, this.zeroMat);
        continue;
      }

      const bob = Math.abs(sin(s.walkPhase)) * 0.045;
      const swing = s.atkAnim > 0 ? sin((s.atkAnim / 0.42) * Math.PI) : 0;
      const brace = sq.formation === 'shieldwall' ? 1 : 0;
      const lean = s.airY > 0.15 ? -0.75 - Math.min(0.6, s.airY * 0.25) : s.stagger > 0 ? -0.26 : swing * 0.24 + brace * 0.08;

      // Torso (lamellar cuirass)
      d.position.set(s.x, s.y + 1.15 * baseSc + bob, s.z);
      d.rotation.set(lean, yaw + swing * 0.32, 0, 'YXZ');
      d.scale.set(baseSc * (s.type === 'vanguard' ? 1.08 : 1), baseSc, baseSc);
      d.updateMatrix();
      this.imTorso.setMatrixAt(i, d.matrix);

      // Layered pleated skirt / tassets
      d.position.set(s.x, s.y + 0.78 * baseSc + bob * 0.6, s.z);
      d.rotation.set(0, yaw, 0, 'YXZ');
      d.scale.set(baseSc, baseSc * (lod === 1 ? 1.35 : 1.0), baseSc);
      d.updateMatrix();
      this.imSkirt.setMatrixAt(i, d.matrix);

      // Han iron domed helmet (兜鍪)
      d.position.set(s.x + sx * lean * 0.2, s.y + 1.55 * baseSc + bob, s.z + cz * lean * 0.2);
      d.rotation.set(lean * 0.4, yaw, 0, 'YXZ');
      d.scale.set(baseSc, baseSc * (s.type === 'archer' ? 0.85 : 1.06), baseSc);
      d.updateMatrix();
      this.imHelm.setMatrixAt(i, d.matrix);

      if (lod === 0) {
        // Close-up FULL 11-part articulated soldier!
        const stride = sin(s.walkPhase) * 0.36;
        d.position.set(s.x + sx * lean * 0.2, s.y + 1.54 * baseSc + bob, s.z + cz * lean * 0.2);
        d.scale.set(baseSc, baseSc, baseSc);
        d.updateMatrix();
        this.imHead.setMatrixAt(i, d.matrix);

        for (const side of [-1, 1]) {
          const pw = (s.type === 'vanguard' ? 0.26 : 0.23) * baseSc;
          d.position.set(s.x + rx * side * pw, s.y + 1.32 * baseSc + bob, s.z + rz * side * pw);
          d.rotation.set(lean, yaw, side * -0.32, 'YXZ');
          d.scale.set(baseSc, baseSc, baseSc);
          d.updateMatrix();
          if (side < 0) this.imRPaul.setMatrixAt(i, d.matrix);
          else this.imLPaul.setMatrixAt(i, d.matrix);
        }

        for (const side of [-1, 1]) {
          const lx = side * 0.11 * baseSc;
          d.position.set(s.x + rx * lx, s.y + 0.32 * baseSc, s.z + rz * lx);
          d.rotation.set(side * stride, yaw, 0, 'YXZ');
          d.scale.set(baseSc, baseSc, baseSc);
          d.updateMatrix();
          if (side < 0) this.imRLeg.setMatrixAt(i, d.matrix);
          else this.imLLeg.setMatrixAt(i, d.matrix);
        }
      } else {
        // LOD 1 (38-95m): zero tiny face/pauldrons/calves for massive GPU vertex savings
        this.imHead.setMatrixAt(i, this.zeroMat);
        this.imLPaul.setMatrixAt(i, this.zeroMat);
        this.imRPaul.setMatrixAt(i, this.zeroMat);
        this.imLLeg.setMatrixAt(i, this.zeroMat);
        this.imRLeg.setMatrixAt(i, this.zeroMat);
      }

      // Shield (刀盾兵)
      if (s.type === 'shield') {
        const fwd = brace ? 0.34 : 0.22;
        const lat = brace ? 0.08 : 0.26;
        d.position.set(s.x + rx * lat + sx * fwd, s.y + 1.08 + bob, s.z + rz * lat + cz * fwd);
        d.rotation.set(brace ? -0.15 : 0, yaw + (brace ? 0.08 : 0.48), 0, 'YXZ');
        d.scale.set(1.05, 1.08, 1);
        d.updateMatrix();
        this.imShield.setMatrixAt(i, d.matrix);
      } else {
        this.imShield.setMatrixAt(i, this.zeroMat);
      }

      // Distinct weapon silhouettes per troop class!
      if (s.type === 'shield') {
        // Han ring-pommel Dao (环首刀)
        d.position.set(s.x - rx * 0.28 + sx * 0.14, s.y + 1.06 + bob, s.z - rz * 0.28 + cz * 0.14);
        d.rotation.set(0.35 + swing * 1.45, yaw, -0.18 + swing * 0.4, 'YXZ');
        d.scale.set(1.0, 0.92, 0.92);
        d.updateMatrix();
        this.imBlade.setMatrixAt(i, d.matrix);
        this.imPole.setMatrixAt(i, this.zeroMat);
      } else if (s.type === 'spear') {
        // Tall gleaming Han halberd / spear (长戟 — leveled horizontally when braced or thrusting!)
        const pitch = brace ? 1.18 : 0.42 + swing * 0.95;
        const thrustOff = swing * 0.52;
        d.position.set(
          s.x - rx * 0.24 + sx * (0.1 + thrustOff),
          s.y + 0.98 + bob,
          s.z - rz * 0.24 + cz * (0.1 + thrustOff)
        );
        d.rotation.set(pitch, yaw, 0, 'YXZ');
        d.scale.set(1, 1.15, 1);
        d.updateMatrix();
        this.imPole.setMatrixAt(i, d.matrix);
        // Steel spearhead at top of shaft
        const tipDist = 2.42;
        d.position.set(
          s.x - rx * 0.24 + sx * (0.1 + thrustOff + sin(pitch) * tipDist),
          s.y + 0.98 + bob + cos(pitch) * tipDist,
          s.z - rz * 0.24 + cz * (0.1 + thrustOff + sin(pitch) * tipDist)
        );
        d.scale.set(0.95, 0.48, 0.95);
        d.updateMatrix();
        this.imBlade.setMatrixAt(i, d.matrix);
      } else if (s.type === 'vanguard') {
        // Heavy 2H Crescent Guandao (重甲关刀)
        const pitch = 0.55 + swing * 1.45;
        d.position.set(s.x - rx * 0.28 + sx * 0.16, s.y + 1.02 + bob, s.z - rz * 0.28 + cz * 0.16);
        d.rotation.set(pitch, yaw + swing * 0.55, -0.22, 'YXZ');
        d.scale.set(1.15, 0.84, 1.15);
        d.updateMatrix();
        this.imPole.setMatrixAt(i, d.matrix);
        const tipD = 1.62;
        d.position.set(
          s.x - rx * 0.28 + sx * (0.16 + sin(pitch) * tipD),
          s.y + 1.02 + bob + cos(pitch) * tipD,
          s.z - rz * 0.28 + cz * (0.16 + sin(pitch) * tipD)
        );
        d.scale.set(1.3, 0.72, 2.2); // broad gleaming crescent blade!
        d.updateMatrix();
        this.imBlade.setMatrixAt(i, d.matrix);
      } else {
        // Crossbow (强弩) held level across chest
        d.position.set(s.x + sx * 0.28, s.y + 1.24 + bob, s.z + cz * 0.28);
        d.rotation.set(Math.PI * 0.44, yaw, Math.PI * 0.5, 'YXZ');
        d.scale.set(1.2, 0.34, 1.2);
        d.updateMatrix();
        this.imPole.setMatrixAt(i, d.matrix);
        this.imBlade.setMatrixAt(i, this.zeroMat);
      }
    }

    const activeFloats = this.soldiers.length * 16;
    if (activeFloats > 0) {
      const soldierMeshes = [
        this.imTorso,
        this.imSkirt,
        this.imHead,
        this.imHelm,
        this.imLPaul,
        this.imRPaul,
        this.imLLeg,
        this.imRLeg,
        this.imShield,
        this.imBlade,
        this.imPole,
        this.imShadow,
      ];
      for (let m = 0; m < soldierMeshes.length; m++) {
        const attr = soldierMeshes[m].instanceMatrix;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, activeFloats);
        attr.needsUpdate = true;
      }
    }
    this.flushStainColors();
  }

  /**
   * Rebuilds the crisp 3D tactical sand-table overlay (formation slot ghosts, waypoint arrows,
   * archer firing arcs, high-ground tactical rings, and Strategist enemy AI prediction vectors!).
   */
  refreshSandTableOverlay(revealEnemyIntent: boolean): void {
    while (this.sandTableGroup.children.length > 0) {
      const ch = this.sandTableGroup.children.pop()!;
      if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
    }

    const allyGhostMat = new THREE.MeshBasicMaterial({ color: 0x4ae0a2, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false });
    const selRingMat = new THREE.MeshBasicMaterial({ color: 0xf4cf76, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false });
    const foeRingMat = new THREE.MeshBasicMaterial({ color: 0xd94b43, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const arcMat = new THREE.MeshBasicMaterial({ color: 0xe6c878, transparent: true, opacity: 0.055, side: THREE.DoubleSide, depthWrite: false });
    const arcEdgeMat = new THREE.LineBasicMaterial({ color: 0xf4d27c, transparent: true, opacity: 0.45 });

    // Subtle high-ground contour indicator circles on tactical flank ridges
    for (const [hx, hz] of [[-28, 12], [28, 12], [-22, 30], [22, 30]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(6.8, 7.3, 28), new THREE.MeshBasicMaterial({ color: 0xd8b464, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI * 0.5;
      ring.position.set(hx, this.heightAt(hx, hz) + 0.35, hz);
      this.sandTableGroup.add(ring);
    }

    for (const sq of this.squads) {
      if (sq.aliveCount <= 0) continue;
      const isAlly = sq.side === 'ally';
      const isSel = isAlly && this.selectedSquadIds.has(sq.id);

      // Ring under current squad centroid
      const rMesh = new THREE.Mesh(
        new THREE.RingGeometry(isSel ? 3.2 : 2.5, isSel ? 3.7 : 2.9, 24),
        isSel ? selRingMat : isAlly ? allyGhostMat : foeRingMat
      );
      rMesh.rotation.x = -Math.PI * 0.5;
      rMesh.position.set(sq.cx, this.heightAt(sq.cx, sq.cz) + 0.28, sq.cz);
      this.sandTableGroup.add(rMesh);

      // Formation ghost pips at target waypoint (allies always; enemies when Strategist foresight!)
      if (isAlly || revealEnemyIntent) {
        const dist = Math.hypot(sq.targetX - sq.cx, sq.targetZ - sq.cz);
        if (dist > 2.2) {
          const pts: THREE.Vector3[] = [];
          for (let k = 0; k <= 8; k++) {
            const t = k / 8;
            const px = THREE.MathUtils.lerp(sq.cx, sq.targetX, t);
            const pz = THREE.MathUtils.lerp(sq.cz, sq.targetZ, t);
            pts.push(new THREE.Vector3(px, this.heightAt(px, pz) + 0.45, pz));
          }
          const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
          const line = new THREE.Line(
            lineGeo,
            new THREE.LineBasicMaterial({ color: isAlly ? (isSel ? 0xf7d67e : 0x52e2a5) : 0xe85a4f })
          );
          this.sandTableGroup.add(line);

          // Arrowhead cone at target
          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(0.65, 1.5, 4),
            isAlly ? (isSel ? selRingMat : allyGhostMat) : foeRingMat
          );
          cone.position.set(sq.targetX, this.heightAt(sq.targetX, sq.targetZ) + 0.5, sq.targetZ);
          cone.rotation.x = Math.PI * 0.5;
          cone.rotation.z = -Math.atan2(sq.targetX - sq.cx, sq.targetZ - sq.cz);
          this.sandTableGroup.add(cone);
        }

        if (isAlly) {
          const offs = computeFormationOffsets(sq.aliveCount, sq.formation);
          for (const o of offs) {
            const p = localToWorldXZ(sq.targetX, sq.targetZ, sq.facing, o);
            const dot = new THREE.Mesh(new THREE.CircleGeometry(0.32, 8), isSel ? selRingMat : allyGhostMat);
            dot.rotation.x = -Math.PI * 0.5;
            dot.position.set(p.x, this.heightAt(p.x, p.z) + 0.24, p.z);
            this.sandTableGroup.add(dot);
          }

          // Archer firing arc cone (subtle translucent fill + crisp gilded perimeter)
          if (sq.type === 'archer' && isSel) {
            const coneGeo = new THREE.CircleGeometry(42, 28, -Math.PI * 0.24, Math.PI * 0.48);
            coneGeo.rotateX(-Math.PI * 0.5);
            const arc = new THREE.Mesh(coneGeo, arcMat);
            const rimPts: THREE.Vector3[] = [new THREE.Vector3(0, 0.04, 0)];
            for (let k = 0; k <= 28; k++) {
              const a = -Math.PI * 0.24 + (k / 28) * Math.PI * 0.48;
              rimPts.push(new THREE.Vector3(Math.cos(a) * 42, 0.04, -Math.sin(a) * 42));
            }
            rimPts.push(new THREE.Vector3(0, 0.04, 0));
            arc.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rimPts), arcEdgeMat));
            arc.position.set(sq.targetX, this.heightAt(sq.targetX, sq.targetZ) + 0.22, sq.targetZ);
            arc.rotation.y = sq.facing - Math.PI * 0.5;
            this.sandTableGroup.add(arc);
          }
        }
      }
    }
  }

  /**
   * Physical Mid-Air Arrow Slicing & Reflection (物理劈箭 / 弹箭反杀!):
   * Tests live enemy arrows against the player's 240Hz blade segment [base -> tip].
   */
  public sliceArrowsWithBlade(
    base: THREE.Vector3,
    tip: THREE.Vector3,
    tipSpeed: number,
    forwardDir: THREE.Vector3
  ): { sliced: number; reflected: number; hitPoint: THREE.Vector3 | null } {
    let sliced = 0;
    let reflected = 0;
    let hitPoint: THREE.Vector3 | null = null;
    const abX = tip.x - base.x;
    const abY = tip.y - base.y;
    const abZ = tip.z - base.z;
    const abLenSq = Math.max(0.0001, abX * abX + abY * abY + abZ * abZ);
    const padSq = 0.68 * 0.68;

    for (let i = 0; i < this.arrows.length; i++) {
      const a = this.arrows[i];
      if (!a.alive || a.stuck || a.side !== 'foe') continue;
      const apX = a.pos.x - base.x;
      const apY = a.pos.y - base.y;
      const apZ = a.pos.z - base.z;
      const t = Math.max(0, Math.min(1, (apX * abX + apY * abY + apZ * abZ) / abLenSq));
      const cx = base.x + abX * t;
      const cy = base.y + abY * t;
      const cz = base.z + abZ * t;
      const dx = a.pos.x - cx;
      const dy = a.pos.y - cy;
      const dz = a.pos.z - cz;
      if (dx * dx + dy * dy + dz * dz <= padSq) {
        if (!hitPoint) hitPoint = a.pos.clone();
        if (tipSpeed >= 11.5) {
          // Reflect arrow straight back at enemy formation as a flaming allied bolt!
          a.side = 'ally';
          a.isFire = true;
          a.isPlayerBolt = true;
          a.damage = 75;
          a.vel.set(forwardDir.x * 38, Math.max(1.8, forwardDir.y * 38 + 2.2), forwardDir.z * 38);
          reflected++;
        } else {
          a.alive = false;
          sliced++;
        }
      }
    }
    return { sliced, reflected, hitPoint };
  }

  /** Burns enemy soldiers standing inside persistent Fire-Oil Seas! */
  public burnSoldiersInRadius(x: number, z: number, radius: number, dps: number, dt: number): number {
    let killed = 0;
    const rSq = radius * radius;
    const dmg = dps * dt;
    for (const s of this.soldiers) {
      if (!s.alive || s.side !== 'foe') continue;
      const dx = s.x - x;
      const dz = s.z - z;
      if (dx * dx + dz * dz <= rSq) {
        s.hp -= dmg;
        this.applySoldierStain(s, dmg);
        if (s.hp <= 0) {
          this.killSoldier(s, true, new THREE.Vector3(dx, 0.35, dz).normalize());
          killed++;
        }
      }
    }
    return killed;
  }

  /** D1 Free 1v1 Duel Arena: clears background infantry so the two generals duel with zero interference! */
  public clearAllForDuel(): void {
    for (const s of this.soldiers) {
      s.alive = false;
      s.hp = 0;
      s.corpseCleared = true;
      s.fall = 1;
      s.deadAge = 999;
      s.y = -40;
    }
    for (const sq of this.squads) sq.aliveCount = 0;
    this.allyReserves = 0;
    this.foeReserves = 0;
    this.reinforceTimer = 99999;
  }

  /** D1 Endless Blood-Battle Survival: spawns a fresh enemy wave around a battlefield ring! */
  public spawnEndlessFoeWave(count: number, centerX: number, centerZ: number, hpMult = 1.0): number {
    let spawned = 0;
    const foeSquadIds = this.squads.filter((q) => q.side === 'foe').map((q) => q.id);
    const defaultSqId = foeSquadIds[0] ?? 0;
    for (const s of this.soldiers) {
      if (spawned >= count) break;
      if (s.alive || s.side !== 'foe') continue;
      const angle = (spawned / Math.max(1, count)) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const dist = 20 + Math.random() * 14;
      const sx = THREE.MathUtils.clamp(centerX + Math.cos(angle) * dist, -68, 68);
      const sz = THREE.MathUtils.clamp(centerZ + Math.sin(angle) * dist, -62, 82);
      const sy = this.heightAt(sx, sz);
      const def = TROOP_DEFS[s.type];
      s.alive = true;
      s.corpseCleared = false;
      s.fall = 0;
      s.burning = 0;
      s.airY = 0;
      s.x = sx;
      s.y = sy;
      s.z = sz;
      s.vx = 0;
      s.vz = 0;
      s.airVy = 0;
      s.maxHp = Math.round(def.maxHp * hpMult);
      s.hp = s.maxHp;
      s.deadAge = 0;
      s.stagger = 0;
      s.hitCooldown = 0;
      s.targetSoldier = -1;
      s.facing = Math.atan2(centerX - sx, centerZ - sz);
      if (this.squads[s.squadId]?.side !== 'foe') s.squadId = defaultSqId;
      this.squads[s.squadId].aliveCount++;
      spawned++;
    }
    for (const sq of this.squads) {
      if (sq.side === 'foe') {
        sq.morale = 100;
        sq.targetX = centerX;
        sq.targetZ = centerZ;
        sq.order = 'charge';
      }
    }
    this.reinforceTimer = 99999;
    return spawned;
  }

  /** Telemetry summary of real combat-event-driven instanced soldier stains. */
  getStainStats(): { total: number; stained: number; maxStain: number; avgStained: number } {
    let stained = 0;
    let maxStain = 0;
    let sum = 0;
    for (let i = 0; i < this.soldiers.length; i++) {
      const st = this.soldiers[i].stain;
      if (st > 0.005) {
        stained++;
        sum += st;
        if (st > maxStain) maxStain = st;
      }
    }
    return {
      total: this.soldiers.length,
      stained,
      maxStain: Math.round(maxStain * 1000) / 1000,
      avgStained: stained > 0 ? Math.round((sum / stained) * 1000) / 1000 : 0,
    };
  }

  dispose(): void {
    const seenGeos = new Set<THREE.BufferGeometry>();
    const dropGeos = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        const g = (obj as THREE.Mesh).geometry;
        if (g && !seenGeos.has(g)) {
          seenGeos.add(g);
          g.dispose();
        }
      });
    };
    if (this.imShadow) {
      const m = this.imShadow.material as THREE.MeshBasicMaterial;
      m.map?.dispose();
      m.dispose();
    }
    dropGeos(this.group);
    dropGeos(this.sandTableGroup);
    this.group.parent?.remove(this.group);
    this.sandTableGroup.parent?.remove(this.sandTableGroup);
  }
}
