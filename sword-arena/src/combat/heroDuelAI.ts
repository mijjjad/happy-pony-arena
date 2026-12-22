import * as THREE from 'three';
import type { DifficultySpec, HeroVisualProfile, Side } from '../data/threeKingdoms.ts';
import { buildHeroGeneral } from '../models/tkCharacters.ts';
import type { ArmorZoneId, HeroCharacterRig } from '../models/tkCharacters.ts';
import { buildNpcWarhorseRig, type NpcWarhorseRig } from '../models/tkNpcWarhorse.ts';
import type { HorseId } from '../models/tkWarhorse.ts';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';
import type { WeaponId } from '../weapons/specs.ts';
import { createTKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';
import { createWeaponFlameMaterial } from '../fx/inkFlameVfx.ts';

/**
 * High-IQ Named General Duel & Officer Combat AI
 *
 * Drives BOTH enemy legendary generals (吕布 Lu Bu, 华雄 Hua Xiong, 夏侯惇 Xiahou Dun,
 * 颜良 Yan Liang) AND allied legendary brothers (关羽 Guan Yu, 张飞 Zhang Fei, 赵云 Zhao Yun)!
 *
 * Key AAA combat craft:
 *  - Reads the player's actual 2D physical blade stance (`pos.x, pos.y`), velocity,
 *    and repetitive spam bias (counters Half Sword "lawn-mower" wiggle spam with active parry + riposte!).
 *  - Multi-phase martial FSM: `guard_probe`, `windup`, `feint`, `strike`, `recover`,
 *    `unblockable_windup` (crimson/amber telegraph glint!), `riposte`, `staggered`, `broken` (outer fortitude down!), `dead`.
 *  - Exports real-time 3D blade segment (`base`, `tip`) for `closestSegmentPair3D` steel clashes!
 */

export type StrikeDir = 'high_right' | 'high_left' | 'low_right' | 'low_left' | 'overhead' | 'thrust';

/** 3-color combat readability code inspired by Dynasty Warriors: Origins & Wo Long */
export type TelegraphKind = 'white' | 'red' | 'gold';

export type HeroSkillId =
  | 'leap_slam'
  | 'cyclone'
  | 'crescent_wave'
  | 'drag_slash'
  | 'thunder_roar'
  | 'dragon_dash'
  | 'musou_awaken'
  | 'cavalry_charge'
  | 'horse_rear_slam'
  | 'flurry_thrust'
  | 'sky_breaker'
  | 'earth_triple'
  | 'flash_blink'
  // v8.0 Lu Bu Demon-God exclusive moveset & iconic boss arts
  | 'lubu_fire_stampede'
  | 'lubu_bow_volley'
  | 'lubu_dismount_meteor'
  | 'lubu_halberd_triad'
  | 'lubu_flame_impale'
  | 'lubu_gold_trifan'
  | 'lubu_whistle_hare'
  | 'lubu_wushuang_flurry'
  | 'lubu_apocalypse_rings'
  | 'xuchu_shoulder_ram'
  | 'xiahoudun_vengeance'
  // V10.3 BOSS 大招扩展 —— 吕布三式 & 华雄三式（均复用既有特效管线，0 新着色器/0 新纹理）
  | 'lubu_heaven_split'
  | 'lubu_soul_rend'
  | 'lubu_crimson_eclipse'
  | 'huaxiong_axe_wall'
  | 'huaxiong_ember_cleave'
  | 'huaxiong_tiger_slaughter';

export interface HeroSkillEvent {
  hero: HeroController;
  skillId: HeroSkillId;
  nameZh: string;
  origin: THREE.Vector3;
  prevOrigin?: THREE.Vector3;
  dirX: number;
  dirZ: number;
  radius: number;
  damage: number;
  colorHex: number;
  waveCount?: number;
  unblockable?: boolean;
  isHigh?: boolean;
  stepIndex?: number;
  crossWave?: boolean;
  igniteTrail?: boolean;
}

export interface HeroSkillTelegraph {
  key: string;
  x: number;
  z: number;
  radius: number;
  progress: number;
  colorHex: number;
  nameZh: string;
  flashKind?: TelegraphKind;
  overheadY?: number;
}

export type HeroAIState =
  | 'guard_probe'
  | 'windup'
  | 'feint'
  | 'strike'
  | 'recover'
  | 'unblockable_windup'
  | 'skill_windup'
  | 'skill_active'
  | 'parry_riposte'
  | 'staggered'
  | 'broken'
  | 'dead';

export type GuardDir = 'left' | 'right' | 'high' | 'low';

export interface PlayerBladeObservation {
  pos: THREE.Vector3;
  stanceX: number;
  stanceY: number;
  speed: number;
  isThrusting: boolean;
  isSwingingHorizontal: boolean;
  isMounted?: boolean;
  /** V10.0 Player swing incoming direction relative to defender (for deterministic 4-dir guard!). */
  attackDir?: GuardDir;
  /** V10.0 Continuous committed arc length in stance-units (<0.28 = micro-wiggle scrape). */
  committedArc?: number;
  /** V10.0 Rapid reversal wiggle heat (>1.8 = mindless mouse shaking). */
  reversalHeat?: number;
  /** V10.0 True when player executed a clean feint switch or whiff-evade counter (bypasses directional guard!). */
  isFeintOrEvade?: boolean;
}

export interface HeroStrikeEvent {
  hero: HeroController;
  damage: number;
  unblockable: boolean;
  dir: StrikeDir;
  fromPos: THREE.Vector3;
}

let sharedAuraTex: THREE.CanvasTexture | null = null;
function getQiAuraTexture(): THREE.CanvasTexture {
  if (sharedAuraTex) return sharedAuraTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);
  // Soft vertical wispy flame/qi streaks fading smoothly to 0 at top & bottom!
  for (let i = 0; i < 28; i++) {
    const x = (i / 28) * 256 + (Math.sin(i * 3.7) * 5);
    const w = 6 + (i % 4) * 5;
    const h = 68 + ((i * 37) % 52);
    const g = ctx.createLinearGradient(x, 128, x, 128 - h);
    g.addColorStop(0.0, 'rgba(255,255,255,0.0)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.52)');
    g.addColorStop(0.55, 'rgba(255,245,220,0.28)');
    g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, 128 - h * 0.45, w, h * 0.55, (i % 2 === 0 ? 0.14 : -0.14), 0, Math.PI * 2);
    ctx.fill();
  }
  const baseG = ctx.createLinearGradient(0, 128, 0, 74);
  baseG.addColorStop(0, 'rgba(255,255,255,0.0)');
  baseG.addColorStop(0.28, 'rgba(255,255,255,0.42)');
  baseG.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = baseG;
  ctx.fillRect(0, 74, 256, 54);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  sharedAuraTex = tex;
  return tex;
}

export class HeroController {
  readonly rig: HeroCharacterRig;
  readonly profile: HeroVisualProfile;
  readonly side: Side;
  readonly isBoss: boolean;

  hp: number;
  maxHp: number;
  fortitude: number;
  maxFortitude: number;
  bossPhase: 1 | 2 | 3 = 1;
  bladeIntegrity = 100;
  armorHp: Record<ArmorZoneId, number> = { helm: 140, cuirass: 240, rPauldron: 120, lPauldron: 120 };
  armorBroken: Record<ArmorZoneId, boolean> = { helm: false, cuirass: false, rPauldron: false, lPauldron: false };

  // Deployment pacing ("兵先上，将后战" — 4-Act Siege Dais Watch!)
  holdAtPost = false;
  postPos = new THREE.Vector3();
  daisHoldY: number | null = null;
  deployDelay = 0;

  // Multi-stage choreographed Musou signature skill runtime state
  activeSkill: HeroSkillId | null = null;
  activeSkillNameZh = '';
  activeSkillColor = 0xff3b1f;
  activeSkillRadius = 5.0;
  private skillCooldown = 3.8 + Math.random() * 2.2;
  private skillDuration = 0.6;
  private skillElapsed = 0;
  private skillTickCount = 0;
  private skillTargetPos = new THREE.Vector3();
  private skillStartPos = new THREE.Vector3();
  private prevBlinkPos = new THREE.Vector3();
  private activeFlashKind: TelegraphKind = 'red';
  /** Demon Flame Halberd buff (Wo Long style: ignited by red lunge, extinguished by perfect parry / break!) */
  flameBuffTimer = 0;
  /** Environmental frost / flood slow timer (Tongguan ice collapse, Fancheng flood wave) */
  slowTimer = 0;
  /** Linked rage flag (e.g. Yan Liang / Wen Chou twin vengeance, Pang De coffin resolve) */
  enragedLink = false;
  /** Active execution-ready posture-break window (seconds remaining) */
  postureBrokenTimer = 0;
  private weaponFlameMat: THREE.ShaderMaterial | null = null;
  private weaponFlameMesh: THREE.Mesh | null = null;
  private hareWhistleUsed = false;
  private apocalypseUsed = false;
  private vengeanceTriggered = false;
  private jumpY = 0;
  private spinYaw = 0;
  private lShX = -0.35;
  private lShY = 0.35;
  private lShZ = 0.24;
  private lElX = -0.45;
  private auraMesh: THREE.Mesh;
  private phase2Triggered = false;
  private phase3Triggered = false;
  private diffWindupMult = 1.0;
  private diffSkillCdMult = 1.0;
  private diffFortRegenMult = 1.0;
  private diffParryBonus = 0.0;
  private bashPoiseCd = 0;

  /** A2 Posture/Stance direct break damage (weapon signature arts, blade-lock clash wins, siege hits, ice/oil traps!) */
  applyPostureDamage(amount: number, stunSec = 3.2): boolean {
    if (this.state === 'dead' || amount <= 0) return false;
    this.fortitude = Math.max(0, this.fortitude - amount);
    if (this.fortitude <= 0 && this.postureBrokenTimer <= 0) {
      this.activeSkill = null;
      this.unblockable = false;
      this.state = 'staggered';
      this.stateTimer = Math.max(this.stateTimer, stunSec);
      this.postureBrokenTimer = stunSec;
      this.flameBuffTimer = Math.max(0, this.flameBuffTimer - 8);
      this.intentZh = '【破防失衡！】速按 [R] 处决重创！';
      this.intentEn = 'POSTURE BROKEN — PRESS [R] TO EXECUTE!';
      return true;
    }
    return false;
  }

  /** A3 Linked twin-boss rage awakening (e.g. 颜良/文丑 or 曹仁/庞德) */
  triggerLinkedRage(fallenNameZh: string): void {
    if (this.state === 'dead' || this.enragedLink) return;
    this.enragedLink = true;
    this.bossPhase = 3;
    this.flameBuffTimer = Math.max(this.flameBuffTimer, 24);
    this.diffSkillCdMult = Math.min(this.diffSkillCdMult, 0.72);
    this.fortitude = this.maxFortitude;
    this.startSignatureSkill(this.pos, 'musou_awaken');
    this.onBattleCry?.(this, `${fallenNameZh}！！尔敢伤吾袍泽，今日必碎尸万段！`);
  }

  /** A3/B1 Frost or flood environmental slow */
  applySlow(seconds: number): void {
    if (this.state === 'dead') return;
    this.slowTimer = Math.max(this.slowTimer, seconds);
  }

  /** Scale enemy general tuning dynamically for 无双 / 铁血 / 修罗 difficulties */
  applyDifficulty(spec: DifficultySpec): void {
    if (this.side !== 'foe') return;
    // v7.3: Bosses & officers gain real staying power on 铁血/修罗 so duels feel weighty & dialogues breathe!
    const duelTankBonus = spec.id === 'musou' ? 1.0 : this.isBoss ? 1.28 : 1.18;
    this.maxHp = Math.round(this.profile.maxHp * spec.foeHeroHpMult * duelTankBonus);
    this.hp = this.maxHp;
    this.diffWindupMult = spec.foeWindupMult;
    this.diffSkillCdMult = spec.foeSkillCdMult;
    this.diffFortRegenMult = spec.foeFortRegenMult;
    this.diffParryBonus = spec.foeParryBonus;
    this.skillCooldown *= spec.foeSkillCdMult;
  }

  state: HeroAIState = 'guard_probe';
  stateTimer = 0;
  windupDuration = 0.58;
  strikeDir: StrikeDir = 'high_right';
  unblockable = false;
  /** V10.0 Visible deterministic 4-direction guard sector during `guard_probe` / `recover`. */
  guardDir: GuardDir = 'high';
  private guardShiftTimer = 1.1;
  private lastStruckDir: GuardDir | null = null;
  private repeatedDirCount = 0;
  comboLeft = 0;
  hasStruckThisSwing = false;
  closeDodgeTriggeredThisSwing = false;
  intentZh = '沉着试探 · 伺机出刃';
  intentEn = 'PROBING YOUR MEASURE';

  // Anti-spam learning counter (punishes horizontal lawn-mower wiggle spam!)
  private horizontalSpamHeat = 0;
  private orbitDir = 1;
  private hitCooldown = 0;
  private walkPhase = 0;
  private curSpeed = 0;
  private cleaveCooldown = 0;
  private cryTimer = 9 + Math.random() * 12;

  // Smooth interpolated pose angles
  private rShX = -0.35;
  private rShY = -0.15;
  private rShZ = -0.18;
  private rElX = -0.55;
  private torsoY = 0;
  private torsoX = 0;
  private hitRecoilX = 0;
  private hitRecoilY = 0;
  private hitRecoilZ = 0;
  private fallProgress = 0;
  private deathAge = 0;
  /** True once a defeated general's corpse has cleanly faded/dissolved off the battlefield */
  public corpseCleared = false;

  // World position & facing (+Z local)
  pos = new THREE.Vector3();
  facing = 0;

  // Swept blade segment history for tunneling-free active parry detection
  prevBaseWorld = new THREE.Vector3();
  prevTipWorld = new THREE.Vector3();
  hasPrevSeg = false;

  // Optional full-body 3D warhorse mount for mounted generals (Lu Bu on Red Hare, Zhao Yun / Ma Chao on Yushizi, etc.!)
  public mountRig: NpcWarhorseRig | null = null;
  public isMounted = false;
  public horseHp = 0;
  public horseMaxHp = 0;
  private mountRearAmt = 0;
  private mountHitFlash = 0;
  private prevFacing = 0;
  private sceneRef: THREE.Scene;
  private matsRef: TKMaterialBank;

  private heightAt: (x: number, z: number) => number;
  private tmpBase = new THREE.Vector3();
  private tmpTip = new THREE.Vector3();

  clampPos: ((p: { x: number; z: number }, margin?: number) => void) | null = null;
  onStrikePlayer: ((ev: HeroStrikeEvent) => void) | null = null;
  onSkillEffect: ((ev: HeroSkillEvent) => void) | null = null;
  onSkillTelegraph: ((tg: HeroSkillTelegraph) => void) | null = null;
  onSkillAnnounce: ((hero: HeroController, skillNameZh: string, colorHex: number, isAwaken: boolean) => void) | null = null;
  onDismounted: ((hero: HeroController, horseNameZh: string) => void) | null = null;
  onCleaveSoldiers: ((side: Side, pos: THREE.Vector3, radius: number, dmg: number) => number) | null = null;
  onBattleCry: ((hero: HeroController, textZh: string) => void) | null = null;
  onArmorBreak: ((hero: HeroController, zone: ArmorZoneId, worldPos: THREE.Vector3) => void) | null = null;
  onDefeated: ((hero: HeroController) => void) | null = null;

  constructor(
    scene: THREE.Scene,
    profile: HeroVisualProfile,
    side: Side,
    isBoss: boolean,
    startX: number,
    startZ: number,
    mats: TKMaterialBank,
    heightAt: (x: number, z: number) => number
  ) {
    this.sceneRef = scene;
    this.matsRef = mats;
    this.profile = profile;
    this.side = side;
    this.isBoss = isBoss;
    this.heightAt = heightAt;
    this.maxHp = profile.maxHp;
    this.hp = profile.maxHp;
    this.maxFortitude = profile.fortitude;
    this.fortitude = profile.fortitude;
    const armScale = profile.id === 'lubu' ? 1.85 : isBoss ? 1.35 : 1.0;
    this.armorHp = {
      helm: Math.round(130 * armScale),
      cuirass: Math.round(220 * armScale),
      rPauldron: Math.round(115 * armScale),
      lPauldron: Math.round(115 * armScale),
    };

    this.rig = buildHeroGeneral(profile, mats);
    this.pos.set(startX, heightAt(startX, startZ), startZ);
    this.postPos.copy(this.pos);
    this.facing = side === 'ally' ? Math.PI : 0;

    // Wispy feathered Musou Qi flame aura ring (ignites during signature skills & Lu Bu Phase 2/3!)
    const baseAuraColor = this.getSignatureColor();
    this.auraMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1.12, 1.38, 2.25, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: baseAuraColor,
        map: getQiAuraTexture(),
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.auraMesh.position.y = 1.08;
    this.rig.root.add(this.auraMesh);

    // GLSL weapon flame sheath for Lu Bu's Demon Flame Halberd buff (extinguishable by parry / poise break!)
    if (profile.id === 'lubu') {
      const fGeo = new THREE.CylinderGeometry(0.15, 0.24, 0.98, 10, 6, true);
      this.weaponFlameMat = createWeaponFlameMaterial(0xff2e14);
      this.weaponFlameMesh = new THREE.Mesh(fGeo, this.weaponFlameMat);
      this.weaponFlameMesh.position.copy(this.rig.weapon.sweetSpotMarker.position);
      this.weaponFlameMesh.visible = false;
      this.rig.weapon.root.add(this.weaponFlameMesh);
    }

    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.y = this.facing;
    this.prevFacing = this.facing;
    scene.add(this.rig.root);
  }

  /** Summon & mount a full-body sculpted 3D Han-armored warhorse (`chitu`/`yushizi`/`wuzhui`/`jueying`)! */
  setMounted(horseId: HorseId | null): void {
    if (!horseId) {
      if (this.mountRig) {
        this.mountRig.root.visible = false;
      }
      this.isMounted = false;
      this.horseHp = 0;
      this.horseMaxHp = 0;
      this.mountRearAmt = 0;
      return;
    }
    if (!this.mountRig || this.mountRig.horseId !== horseId) {
      if (this.mountRig) {
        this.mountRig.root.parent?.remove(this.mountRig.root);
        this.mountRig.dispose();
      }
      this.mountRig = buildNpcWarhorseRig(horseId, this.matsRef);
      this.sceneRef.add(this.mountRig.root);
    }
    this.isMounted = true;
    this.horseMaxHp = this.profile.id === 'lubu' ? 460 : this.isBoss ? 340 : 240;
    this.horseHp = this.horseMaxHp;
    this.mountRearAmt = 0;
    this.mountRig.root.visible = this.rig.root.visible && !this.corpseCleared;
    this.syncMountVisual(0, 0.016);
  }

  /** Knock a mounted general cleanly out of the saddle (`斩马落鞍` — triggers furious foot phase!) */
  forceDismount(notify = true): boolean {
    if (!this.isMounted) return false;
    const hName = this.mountRig?.nameZh ?? '战马';
    this.isMounted = false;
    this.horseHp = 0;
    this.mountRearAmt = 0;
    if (this.mountRig) this.mountRig.root.visible = false;
    this.rig.rHip.rotation.z = 0;
    this.rig.lHip.rotation.z = 0;
    if (this.activeSkill === 'cavalry_charge' || this.activeSkill === 'horse_rear_slam') {
      this.activeSkill = null;
      this.unblockable = false;
    }
    if (notify) {
      this.state = 'staggered';
      this.stateTimer = 1.45;
      this.intentZh = `【斩马落鞍】跌落${hName}，怒而步战！`;
      this.intentEn = 'UNHORSED — FURIOUS FOOT DUEL!';
      this.onDismounted?.(this, hName);
    }
    return true;
  }

  /** Apply direct horse poise damage (e.g., player Couched Lance jousting / Perfect Parry vs cavalry charge!) */
  damageMount(amount: number): boolean {
    if (!this.isMounted || amount <= 0) return false;
    this.horseHp = Math.max(0, this.horseHp - amount);
    this.mountHitFlash = 0.85;
    if (this.horseHp <= 0) {
      return this.forceDismount(true);
    }
    return false;
  }

  /** Sync world visibility of BOTH rider and optional warhorse (used during time-freeze Ougi CG!) */
  setWorldVisible(vis: boolean): void {
    const show = vis && !this.corpseCleared;
    this.rig.root.visible = show;
    if (this.mountRig) {
      this.mountRig.root.visible = show && this.isMounted && this.alive && this.daisHoldY === null;
    }
  }

  private syncMountVisual(t: number, dt: number): void {
    if (!this.mountRig) return;
    const activeMount = this.isMounted && this.alive && !this.corpseCleared && this.daisHoldY === null && this.rig.root.visible;
    this.mountRig.root.visible = activeMount;
    if (!activeMount) return;

    let yawDelta = this.facing - this.prevFacing;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    const turnRate = yawDelta / Math.max(dt, 0.008);
    this.prevFacing = this.facing;
    if (this.mountHitFlash > 0) this.mountHitFlash = Math.max(0, this.mountHitFlash - dt * 3.8);

    this.mountRig.root.position.set(this.pos.x, this.pos.y + this.jumpY * 0.55, this.pos.z);
    this.mountRig.root.rotation.set(0, this.facing, 0);
    this.mountRig.update(t, dt, this.curSpeed, turnRate, this.mountRearAmt, this.mountHitFlash);

    // Seat general upright directly on saddle pivot (+ lift during dramatic horse rearing!)
    const seatWorldY = this.pos.y + 0.94 + this.mountRearAmt * 0.42 + (this.curSpeed > 0.6 ? Math.sin(t * 14) * 0.04 : 0) + this.jumpY * 0.55;
    const seatBack = -this.mountRearAmt * 0.24;
    this.rig.root.position.set(
      this.pos.x + Math.sin(this.facing) * seatBack,
      seatWorldY,
      this.pos.z + Math.cos(this.facing) * seatBack
    );
    this.rig.root.rotation.y = this.facing + this.spinYaw;
  }

  /** Swap the visible 3D weapon in this hero's right hand (used for live War Council & Armory previews!) */
  swapHeldWeapon(weaponId: WeaponId, customSwordsmithId: string | undefined, mats: TKMaterialBank): void {
    const old = this.rig.weapon;
    const parent = old.root.parent;
    if (parent) parent.remove(old.root);
    old.dispose();
    const next = createTKWeaponRig(weaponId, mats, {
      swordsmithOverrideId: customSwordsmithId,
      shieldColor: this.profile.robeColor,
      forHero: true,
    });
    next.root.position.set(0, -0.31, 0.025);
    next.root.rotation.set(Math.PI * 0.42, 0, 0);
    if (parent) parent.add(next.root);
    (this.rig as { weapon: typeof next }).weapon = next;
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  getWeaponSegment(): { base: THREE.Vector3; tip: THREE.Vector3 } {
    this.rig.root.updateMatrixWorld(true);
    this.rig.weapon.root.getWorldPosition(this.tmpBase);
    this.rig.weapon.bladeTipMarker.getWorldPosition(this.tmpTip);
    this.tmpBase.lerp(this.tmpTip, this.rig.weapon.spec.category === 'polearm' ? 0.14 : 0.03);
    return { base: this.tmpBase.clone(), tip: this.tmpTip.clone() };
  }

  recordPrevWeaponSegment(): void {
    const seg = this.getWeaponSegment();
    this.prevBaseWorld.copy(seg.base);
    this.prevTipWorld.copy(seg.tip);
    this.hasPrevSeg = true;
  }

  getTelegraph(): {
    active: boolean;
    ratio: number;
    crushing: boolean;
    isHigh: boolean;
    dir: StrikeDir;
  } {
    const isWind =
      this.state === 'windup' ||
      this.state === 'unblockable_windup' ||
      this.state === 'feint' ||
      this.state === 'skill_windup';
    const isHigh =
      this.state === 'skill_windup' || this.state === 'skill_active'
        ? this.activeSkill === 'cyclone' || this.activeSkill === 'leap_slam'
        : this.strikeDir === 'high_right' || this.strikeDir === 'high_left' || this.strikeDir === 'overhead';
    if (!isWind) {
      return {
        active: false,
        ratio: this.state === 'strike' || this.state === 'skill_active' ? 1 : 0,
        crushing: this.unblockable || this.state === 'skill_active',
        isHigh,
        dir: this.strikeDir,
      };
    }
    const denom = Math.max(0.18, this.windupDuration);
    const ratio = THREE.MathUtils.clamp(1 - this.stateTimer / denom, 0, 1);
    return {
      active: true,
      ratio,
      crushing: this.unblockable || this.state === 'skill_windup',
      isHigh,
      dir: this.strikeDir,
    };
  }

  getSignatureColor(): number {
    switch (this.profile.id) {
      case 'lubu': return 0xff2e18;      // Blazing Flying-General Crimson Flame!
      case 'guanyu': return 0x36e095;    // Iconic Azure-Dragon Emerald Jade!
      case 'zhangfei': return 0xffb336;  // Thunderous Amber Roar!
      case 'zhaoyun': return 0x7fd8ff;   // Silver-Lightning Dragon!
      case 'machao': return 0xd8f4ff;    // Splendid Silver-Lion Frost Radiance!
      case 'zhangliao': return 0x38b6ff; // Xiaoyaojin Storm-Lightning Cyan!
      case 'xiahoudun': return 0x5c9eff; // Wei Azure Steel!
      case 'yanliang': return 0xffc84a;  // Yuan Golden Halberd!
      case 'wenchou': return 0xf27d32;   // Hebei Bronze-Serpent Flame!
      case 'xuchu': return 0xff9224;     // Tiger-Fool Earth-Shatter Gold!
      case 'huaxiong': return 0xff6e2b;  // Xiliang Ember Axe!
      default: return 0x9cf0c8;
    }
  }

  /** Interruptible / parryable check including late skill windup & active cyclone/dash! */
  isActiveStrikeWindow(): boolean {
    return (
      (this.state === 'strike' && this.stateTimer > 0.04 && !this.hasStruckThisSwing) ||
      (this.state === 'skill_active' && this.activeSkill !== 'musou_awaken')
    );
  }

  isParryableTelegraph(strict = true): boolean {
    if (this.state === 'strike' && !this.hasStruckThisSwing) {
      // Unblockable crimson strike cannot be casually shield-parried on 铁血/修罗
      if (this.unblockable && strict) return false;
      return true;
    }
    if (
      this.state === 'skill_active' &&
      (this.activeSkill === 'cyclone' ||
        this.activeSkill === 'dragon_dash' ||
        this.activeSkill === 'drag_slash' ||
        this.activeSkill === 'cavalry_charge' ||
        this.activeSkill === 'flurry_thrust' ||
        this.activeSkill === 'flash_blink')
    ) {
      if (this.unblockable && strict) return false;
      return true;
    }
    if (this.state === 'windup') {
      return this.getTelegraph().ratio >= (strict ? 0.66 : 0.48);
    }
    if (this.state === 'unblockable_windup') {
      // Crimson unblockables demand [Space] dodge or [Z] Musou break on 铁血/修罗 (razor window on 无双)
      return !strict && this.getTelegraph().ratio >= 0.80;
    }
    if (this.state === 'skill_windup' && this.activeSkill !== 'musou_awaken') {
      if (this.unblockable && strict) return false;
      return this.getTelegraph().ratio >= (strict ? 0.80 : 0.66);
    }
    return false;
  }

  /** Force-break any skill with a Player [Z] Musou "发劲破招" interrupt! */
  applyMusouInterrupt(fortDmg = 85, hpDmg = 72): boolean {
    if (!this.alive) return false;
    const wasGold = this.state === 'skill_windup' && this.activeFlashKind === 'gold';
    const wasLit = this.flameBuffTimer > 0;
    this.activeSkill = null;
    this.jumpY = 0;
    this.spinYaw = 0;
    this.unblockable = false;
    this.hasStruckThisSwing = true;
    this.flameBuffTimer = 0; // Interrupting Lu Bu extinguishes his Demon Flame Halberd!
    const bonusFort = (wasGold ? 55 : 0) + (wasLit ? 30 : 0);
    const bonusHp = wasGold ? 45 : 0;
    const totalHpDmg = hpDmg + bonusHp;
    this.fortitude = Math.max(0, this.fortitude - (fortDmg + bonusFort));
    this.hp = Math.max(1, this.hp - totalHpDmg);
    this.rig.applyDamageStain({
      zone: wasGold ? 'helm' : 'cuirass',
      hpRatioAfter: this.hp / Math.max(1, this.maxHp),
      severity: THREE.MathUtils.clamp(totalHpDmg / Math.max(60, this.maxHp * 0.10), 0.45, 0.92),
      localX: (Math.random() - 0.5) * 0.18,
      localY: wasGold ? 0.42 : 0.28 + (Math.random() - 0.5) * 0.14,
      localZ: 0.135,
    });
    if (this.fortitude <= 0) {
      this.state = 'broken';
      this.stateTimer = 2.9;
      this.intentZh = wasGold ? '【金光破招 · 崩防！】跪地处决！' : '【破招崩防】外功尽碎 · 跪地可处决！';
      this.intentEn = 'GOLD ART SHATTERED — EXECUTE NOW!';
      return true;
    }
    this.state = 'staggered';
    this.stateTimer = wasGold ? 1.85 : 1.25;
    this.intentZh = wasLit
      ? '【发劲破招 · 炎戟熄灭！】大硬直！'
      : wasGold
        ? '【金光蓄力打断！】重创大硬直！'
        : '【发劲打断】遭无双震退硬直！';
    this.intentEn = 'INTERRUPTED BY MUSOU!';
    return false;
  }

  /** Whether hero is currently channeling an interruptible GOLD charge skill */
  isGoldInterruptible(): boolean {
    return (
      (this.state === 'skill_windup' || this.activeSkill === 'lubu_apocalypse_rings') &&
      this.activeFlashKind === 'gold'
    );
  }

  /** Get active 3-color readability hex (`white` parryable / `red` dodge / `gold` interruptible) */
  getTelegraphColorHex(): number {
    if (this.state === 'skill_windup' || this.state === 'skill_active') {
      if (this.activeFlashKind === 'white') return 0xeef5ff;
      if (this.activeFlashKind === 'gold') return 0xffcc33;
      return 0xff2b16;
    }
    return this.unblockable ? 0xff2b16 : 0xeef5ff;
  }

  /**
   * Resolves a [R] Ink-Wash Ougi Execution cleanly:
   * - If `isLethal` (low-HP execution) or `hp <= hpDamage`: GUARANTEED kill (`hp = 0`, `state = 'dead'`,
   *   invokes `onDefeated` so kills/morale/siege-act/victory trigger, and immediately dissolves corpse so
   *   NO headless/fallen body lingers on the floor!).
   * - If non-lethal (high-HP full-bravery Ougi heavy strike): deducts real `hpDamage` (min 1 HP) & staggers.
   */
  executeFromOugi(hpDamage: number, isLethal: boolean): { killed: boolean; appliedDamage: number } {
    if (!this.alive) return { killed: false, appliedDamage: 0 };
    this.activeSkill = null;
    this.jumpY = 0;
    this.spinYaw = 0;
    this.unblockable = false;
    this.hasStruckThisSwing = true;

    const dmg = Math.max(1, Math.round(hpDamage));
    if (isLethal || this.hp <= dmg) {
      const dealt = Math.ceil(this.hp);
      this.hp = 0;
      this.fortitude = 0;
      this.state = 'dead';
      this.fallProgress = 1;
      this.deathAge = 99;
      this.corpseCleared = true;
      this.intentZh = '水墨伏诛';
      this.intentEn = 'EXECUTED';
      (this.rig.telegraphGlint.material as THREE.MeshBasicMaterial).opacity = 0;
      this.rig.telegraphGlint.visible = false;
      (this.auraMesh.material as THREE.MeshBasicMaterial).opacity = 0;
      this.auraMesh.visible = false;
      // Clear model & warhorse immediately after the dramatic 3D execution CG finishes
      this.isMounted = false;
      if (this.mountRig) this.mountRig.root.visible = false;
      this.rig.root.visible = false;
      this.onDefeated?.(this);
      return { killed: true, appliedDamage: dealt };
    }

    const dealt = Math.min(Math.max(1, Math.floor(this.hp - 1)), dmg);
    this.hp = Math.max(1, this.hp - dealt);
    this.fortitude = Math.max(0, this.fortitude - 70);
    // Heavy Ougi / Standoff slash leaves unmistakable crimson battle wounds & facial blood!
    this.rig.applyDamageStain({
      zone: 'cuirass',
      hpRatioAfter: this.hp / Math.max(1, this.maxHp),
      severity: 0.92,
      localX: (Math.random() - 0.5) * 0.14,
      localY: 0.30,
      localZ: 0.138,
      brokeZone: true,
    });
    this.rig.applyDamageStain({
      zone: 'helm',
      hpRatioAfter: this.hp / Math.max(1, this.maxHp),
      severity: 0.85,
      localX: (Math.random() - 0.5) * 0.10,
      localY: 0.45,
      localZ: 0.11,
    });
    if (this.isMounted) this.damageMount(140);
    this.state = 'staggered';
    this.stateTimer = 1.45;
    this.intentZh = '【奥义重创】气血大损！';
    this.intentEn = 'HEAVILY WOUNDED BY OUGI!';
    return { killed: false, appliedDamage: dealt };
  }

  /** Choose and trigger an authentic, high-tempo signature martial art shaped by general archetype, phase & mount! */
  startSignatureSkill(targetPos: THREE.Vector3, forcedId?: HeroSkillId): void {
    const id = this.profile.id;
    const style = this.profile.combatStyle ?? 'blade_saint';
    const distToTarget = Math.hypot(targetPos.x - this.pos.x, targetPos.z - this.pos.z);
    let skill: HeroSkillId = forcedId ?? 'crescent_wave';
    if (!forcedId) {
      const r = Math.random();
      if (id === 'lubu') {
        if (this.isMounted) {
          // Phase 1 · 飞将临阵 (Mounted on Red Hare — boomerang fire stampede, bow volley, drag rake, rear slam!)
          if (distToTarget > 10.5 && r < 0.42) skill = 'lubu_bow_volley';
          else if (r < 0.44) skill = 'lubu_fire_stampede';
          else if (r < 0.72) skill = 'cavalry_charge';
          else if (r < 0.88) skill = 'horse_rear_slam';
          else skill = 'drag_slash';
        } else if (this.bossPhase >= 3) {
          // Phase 3 · 天下无双·焚城 (relentless Wushuang flurry, X-waves, gold trifan, flame impale, apocalypse!)
          if (!this.apocalypseUsed && this.hp <= this.maxHp * 0.24) {
            this.apocalypseUsed = true;
            skill = 'lubu_apocalypse_rings';
          } else if (r < 0.14) skill = 'lubu_wushuang_flurry';
          else if (r < 0.26) skill = 'lubu_flame_impale';
          else if (r < 0.38) skill = 'lubu_gold_trifan';
          else if (r < 0.50) skill = 'lubu_halberd_triad';
          else if (r < 0.60) skill = 'lubu_heaven_split';
          else if (r < 0.70) skill = 'lubu_soul_rend';
          else if (r < 0.78) skill = 'sky_breaker';
          else if (r < 0.88) skill = 'cyclone';
          else skill = 'leap_slam';
        } else {
          // Phase 2 · 鬼神步战 (3-beat快慢刀, flame-buff impale, gold interruptible trifan, whistle Red Hare, bow!)
          if (!this.hareWhistleUsed && this.hp <= this.maxHp * 0.54) {
            this.hareWhistleUsed = true;
            skill = 'lubu_whistle_hare';
          } else if (distToTarget > 10.0 && r < 0.30) skill = 'lubu_bow_volley';
          else if (r < 0.20) skill = 'lubu_halberd_triad';
          else if (r < 0.34 && this.flameBuffTimer <= 2) skill = 'lubu_flame_impale';
          else if (r < 0.46) skill = 'lubu_gold_trifan';
          else if (r < 0.58) skill = 'lubu_heaven_split';
          else if (r < 0.70) skill = 'lubu_soul_rend';
          else if (r < 0.80) skill = 'cyclone';
          else if (r < 0.90) skill = 'leap_slam';
          else skill = 'flurry_thrust';
        }
      } else if (this.isMounted && r < 0.56) {
        // Mounted warlords unleash blistering cavalry passes & rearing hoof shockwaves!
        skill = r < 0.36 ? 'cavalry_charge' : 'horse_rear_slam';
      } else if (style === 'overlord') {
        if (r < 0.24) skill = 'sky_breaker';
        else if (r < 0.46) skill = 'leap_slam';
        else if (r < 0.66) skill = 'flurry_thrust';
        else if (r < 0.84) skill = 'cyclone';
        else skill = 'crescent_wave';
      } else if (id === 'zhangliao' || style === 'flash_raider') {
        if (r < 0.56) skill = 'flash_blink';
        else if (r < 0.80) skill = 'cyclone';
        else skill = 'crescent_wave';
      } else if (id === 'zhaoyun' || id === 'machao' || style === 'dragon_lancer') {
        // 龙骑将（赵云/马超）：疾刺 + 游龙突刺 + 旋斩 + 破阵波
        if (r < 0.32) skill = 'flurry_thrust';
        else if (r < 0.58) skill = 'dragon_dash';
        else if (r < 0.80) skill = 'cyclone';
        else skill = 'crescent_wave';
      } else if (id === 'xuchu') {
        if (r < 0.42) skill = 'earth_triple';
        else if (r < 0.72) skill = 'xuchu_shoulder_ram';
        else skill = 'leap_slam';
      } else if (id === 'huaxiong') {
        // 华雄 · 西凉斧霸：斧墙压阵、焦土横劈、回旋屠阵，叠 earth_triple / leap_slam
        if (r < 0.26) skill = 'huaxiong_axe_wall';
        else if (r < 0.46) skill = 'huaxiong_ember_cleave';
        else if (r < 0.64) skill = 'huaxiong_tiger_slaughter';
        else if (r < 0.82) skill = 'earth_triple';
        else skill = 'leap_slam';
      } else if (id === 'zhangfei' || style === 'juggernaut') {
        // 张飞 · 燕人咆哮：三连震地 + 当阳怒吼 + 裂地天坠 + 旋斩 + 破阵波
        if (r < 0.26) skill = 'earth_triple';
        else if (r < 0.48) skill = id === 'zhangfei' ? 'thunder_roar' : 'leap_slam';
        else if (r < 0.66) skill = 'leap_slam';
        else if (r < 0.82) skill = 'cyclone';
        else skill = 'thunder_roar';
      } else if (id === 'guanyu') {
        // 关羽 · 武圣：拖刀墨斩 + 偃月破阵波 + 裂岳斩 + 旋斩 + 天坠
        if (r < 0.28) skill = 'drag_slash';
        else if (r < 0.50) skill = 'crescent_wave';
        else if (r < 0.68) skill = 'sky_breaker';
        else if (r < 0.84) skill = 'cyclone';
        else skill = 'leap_slam';
      } else if (id === 'xiahoudun') {
        // 夏侯惇 · 独目修罗：拔矢反斩 + 裂地 + 旋斩 + 破阵波
        if (r < 0.26) skill = 'xiahoudun_vengeance';
        else if (r < 0.46) skill = 'sky_breaker';
        else if (r < 0.64) skill = 'crescent_wave';
        else if (r < 0.82) skill = 'cyclone';
        else skill = 'drag_slash';
      } else if (id === 'yanliang') {
        // 颜良 · 河北名将：裂岳 + 破阵波 + 回身斩 + 天坠
        if (r < 0.28) skill = 'sky_breaker';
        else if (r < 0.52) skill = 'crescent_wave';
        else if (r < 0.74) skill = 'drag_slash';
        else if (r < 0.88) skill = 'leap_slam';
        else skill = 'cyclone';
      } else if (id === 'wenchou') {
        // 文丑 · 盘蛇穿阵：突刺 + 裂岳 + 破阵波 + 回身斩
        if (r < 0.28) skill = 'dragon_dash';
        else if (r < 0.50) skill = 'sky_breaker';
        else if (r < 0.70) skill = 'crescent_wave';
        else if (r < 0.86) skill = 'drag_slash';
        else skill = 'cyclone';
      } else if (id === 'taishici') {
        // 太史慈 · 神射戟将：游龙刺 + 破阵波 + 裂岳 + 突进
        if (r < 0.26) skill = 'dragon_dash';
        else if (r < 0.46) skill = 'crescent_wave';
        else if (r < 0.64) skill = 'sky_breaker';
        else if (r < 0.80) skill = 'flurry_thrust';
        else skill = 'cyclone';
      } else if (id === 'ganning') {
        // 甘宁 · 锦帆百骑：闪袭 + 旋斩 + 突刺 + 破阵波
        if (r < 0.26) skill = 'flash_blink';
        else if (r < 0.48) skill = 'cyclone';
        else if (r < 0.68) skill = 'crescent_wave';
        else if (r < 0.84) skill = 'flurry_thrust';
        else skill = 'dragon_dash';
      } else {
        // 诸葛 & 其余谋将/杂将：仍保留震雷与破阵波，但不再是唯一选项
        if (r < 0.40) skill = 'thunder_roar';
        else if (r < 0.66) skill = 'crescent_wave';
        else if (r < 0.86) skill = 'cyclone';
        else skill = 'leap_slam';
      }
    }

    const nameMap: Record<HeroSkillId, string> = {
      leap_slam:
        id === 'lubu' ? '裂地天坠' : id === 'guanyu' ? '威震华夏' : id === 'xuchu' ? '虎痴泰山压顶' : '撼岳裂甲劈',
      cyclone:
        id === 'lubu' ? '炎龙回旋破' : id === 'zhangliao' ? '疾风双月旋' : id === 'zhaoyun' ? '回风扫叶' : '烈风旋斩',
      crescent_wave:
        id === 'lubu'
          ? this.bossPhase >= 3 ? '三绝画戟破阵波' : '画戟破阵波'
          : id === 'guanyu'
            ? '青龙偃月墨斩'
            : id === 'yanliang'
              ? '河北断岳波'
              : '狂涛断岳波',
      drag_slash: id === 'guanyu' ? '青龙拖刀墨斩' : id === 'lubu' ? '赤兔拖戟刮地斩' : '回身夺命斩',
      thunder_roar: id === 'zhangfei' ? '当阳怒吼 · 断桥' : id === 'xuchu' ? '虎痴震山吼' : '八阵震雷',
      dragon_dash:
        id === 'machao' ? '锦狮破甲突' : id === 'wenchou' ? '盘蛇穿阵刺' : '七进七出 · 游龙刺',
      musou_awaken:
        id === 'lubu'
          ? this.bossPhase >= 3 ? '鬼神降世 · 天下无双' : '无双觉醒 · 赤焰燃天'
          : '绝境觉醒 · 战意沸腾',
      cavalry_charge:
        id === 'lubu'
          ? '赤兔奔雷掠斩'
          : id === 'machao'
            ? '玉狮银枪冲阵'
            : id === 'zhangliao'
              ? '逍遥津铁骑突袭'
              : '纵马铁骑掠斩',
      horse_rear_slam:
        id === 'lubu' ? '赤兔人立踏天' : '战马人立踏岳',
      flurry_thrust:
        id === 'lubu'
          ? '鬼神百烈画戟刺'
          : id === 'machao'
            ? '锦马超 · 银狮七连枪'
            : id === 'wenchou'
              ? '蛇矛狂乱穿刺'
              : '百鸟朝凤 · 七探蛇盘',
      sky_breaker:
        id === 'lubu'
          ? '天下无双 · 十字裂空'
          : id === 'guanyu'
            ? '青龙十字断江'
            : '苍狼十字裂斩',
      earth_triple:
        id === 'xuchu'
          ? '虎痴撼岳拔岩'
          : id === 'zhangfei'
            ? '狂雷三连震岳'
            : '西凉霸王三连劈',
      flash_blink: '逍遥津 · 雷影三闪',
      // v8.0 Exclusive Boss Signatures
      lubu_fire_stampede: '赤兔踏炎 · 折返冲阵',
      lubu_bow_volley: '辕门射戟 · 三连烈火箭',
      lubu_dismount_meteor: '裂地落鞍 · 天坠',
      lubu_halberd_triad: '方天三连 · 快慢刀',
      lubu_flame_impale: '赤炎贯阵 · 燃戟杀',
      lubu_gold_trifan: '焚天三绝波',
      lubu_whistle_hare: '啸召赤兔 · 烈焰踏阵',
      lubu_wushuang_flurry: '鬼神五连 · 无双乱舞',
      lubu_apocalypse_rings: '灭世赤环 · 焚城',
      xuchu_shoulder_ram: '虎痴 · 铁山靠',
      xiahoudun_vengeance: '刚烈 · 拔矢反斩',
      lubu_heaven_split: '力劈华山 · 一戟断天',
      lubu_soul_rend: '鬼神裂魂 · 三道追命',
      lubu_crimson_eclipse: '赤日蚀天 · 焚尽八荒',
      huaxiong_axe_wall: '西凉斧墙 · 三段碾压',
      huaxiong_ember_cleave: '烈焰横劈 · 焦土开山',
      huaxiong_tiger_slaughter: '熊虎屠阵 · 回旋连环斩',
    };

    this.activeSkill = skill;
    this.activeSkillNameZh = nameMap[skill];
    this.activeSkillColor = this.getSignatureColor();
    this.vengeanceTriggered = false;

    // 3-color readability classification (WHITE = parryable [E], GOLD = interruptible [Z], RED = dodge [Space]!)
    const isWhite =
      skill === 'dragon_dash' ||
      skill === 'flurry_thrust' ||
      skill === 'flash_blink' ||
      skill === 'cavalry_charge' ||
      skill === 'lubu_halberd_triad' ||
      skill === 'lubu_bow_volley' ||
      skill === 'lubu_wushuang_flurry' ||
      skill === 'lubu_heaven_split' ||
      skill === 'huaxiong_axe_wall' ||
      skill === 'huaxiong_tiger_slaughter';
    const isGold =
      skill === 'lubu_gold_trifan' ||
      skill === 'lubu_apocalypse_rings' ||
      skill === 'lubu_whistle_hare' ||
      skill === 'lubu_crimson_eclipse' ||
      skill === 'huaxiong_ember_cleave';
    this.activeFlashKind = isGold ? 'gold' : isWhite ? 'white' : 'red';
    this.unblockable = !isWhite;
    this.hasStruckThisSwing = false;
    this.skillTickCount = 0;
    this.skillElapsed = 0;
    this.spinYaw = 0;
    this.jumpY = 0;
    this.mountRearAmt = 0;
    this.skillStartPos.copy(this.pos);
    this.prevBlinkPos.copy(this.pos);
    this.skillTargetPos.copy(targetPos);

    // Snappy, readable, high-intensity boss skill tempos!
    if (skill === 'musou_awaken') {
      this.windupDuration = 0.50;
      this.skillDuration = 0.68;
      this.activeSkillRadius = id === 'lubu' ? 9.8 : 7.4;
      this.intentZh = `【红光 · ${this.activeSkillNameZh}】气浪爆发 · 速退！`;
      this.intentEn = 'MUSOU AWAKENING — STAND BACK!';
    } else if (skill === 'lubu_fire_stampede') {
      this.windupDuration = 0.56;
      this.skillDuration = 1.65; // Outbound blazing dash + sharp drift + return kill pass!
      this.activeSkillRadius = 4.2;
      this.intentZh = `【红光骑技 · ${this.activeSkillNameZh}】注意二段折返火道！`;
      this.intentEn = 'RED HARE BOOMERANG STAMPEDE — DODGE TWICE!';
    } else if (skill === 'lubu_bow_volley') {
      this.windupDuration = 0.54;
      this.skillDuration = 0.64;
      this.activeSkillRadius = 3.2;
      this.intentZh = `【白光神射 · ${this.activeSkillNameZh}】[E] 可弹飞火箭或侧闪！`;
      this.intentEn = 'FLAMING ARROW VOLLEY — [E] DEFLECT OR DODGE!';
    } else if (skill === 'lubu_dismount_meteor') {
      this.windupDuration = 0.58;
      this.skillDuration = 0.88;
      this.activeSkillRadius = 8.4;
      this.intentZh = `【红光转阶 · ${this.activeSkillNameZh}】人马凌空砸落 · 速闪！`;
      this.intentEn = 'METEOR DISMOUNT — EVADE IMPACT ZONE!';
    } else if (skill === 'lubu_halberd_triad') {
      this.windupDuration = 0.42;
      this.skillDuration = 1.28; // Beat 1 (0.18), Beat 2 (0.48), DELAYED Beat 3 (0.90) — crisp快慢刀!
      this.activeSkillRadius = 4.4;
      this.intentZh = `【白光连招 · ${this.activeSkillNameZh}】[E] 三连弹反 · 小心第三刀延迟！`;
      this.intentEn = 'HALBERD TRIAD — PARRY 1-2...3!';
    } else if (skill === 'lubu_flame_impale') {
      this.windupDuration = 0.58;
      this.skillDuration = 0.56;
      this.activeSkillRadius = 4.0;
      this.intentZh = `【红光燃戟 · ${this.activeSkillNameZh}】速闪或 [Z] 破招防炎戟附魔！`;
      this.intentEn = 'DEMON FLAME IMPALE — DODGE OR [Z] BREAK!';
    } else if (skill === 'lubu_gold_trifan') {
      this.windupDuration = 0.96; // Generous window to rush in and press [Z] to shatter!
      this.skillDuration = 0.50;
      this.activeSkillRadius = 5.4;
      this.intentZh = `【金光蓄力 · ${this.activeSkillNameZh}】贴脸按 [Z] 发劲直接破招！`;
      this.intentEn = 'GOLD CHARGE — PRESS [Z] TO INTERRUPT!';
    } else if (skill === 'lubu_whistle_hare') {
      this.windupDuration = 0.72;
      this.skillDuration = 0.55;
      this.activeSkillRadius = 4.5;
      this.intentZh = `【金光召骑 · ${this.activeSkillNameZh}】赤兔烈焰奔袭 · 速横移！`;
      this.intentEn = 'RED HARE SUMMON — SIDESTEP CORRIDOR!';
    } else if (skill === 'lubu_wushuang_flurry') {
      this.windupDuration = 0.44;
      this.skillDuration = 1.48; // 4 lightning cross-slashes + final giant X-wave!
      this.activeSkillRadius = 4.6;
      this.intentZh = `【白光乱舞 · ${this.activeSkillNameZh}】连弹交叉斩 · 躲末段十字波！`;
      this.intentEn = 'WUSHUANG 5-FLURRY — PARRY & EVADE X-WAVE!';
    } else if (skill === 'lubu_apocalypse_rings') {
      this.windupDuration = 1.15;
      this.skillDuration = 2.15; // 3 successive expanding molten rings!
      this.activeSkillRadius = 5.5;
      this.intentZh = `【金光终技 · ${this.activeSkillNameZh}】跃/闪过三道赤环 · 贴脸 [Z] 破之！`;
      this.intentEn = 'APOCALYPSE RINGS — JUMP/DODGE OR [Z] BREAK!';
    } else if (skill === 'lubu_heaven_split') {
      // 力劈华山: rooted overhead cleave that carves a fissure down the lane.
      this.windupDuration = 0.62;
      this.skillDuration = 0.72;
      this.activeSkillRadius = 6.4;
      this.intentZh = `【白光重劈 · ${this.activeSkillNameZh}】[E] 迎刃弹反 · 别从正面硬顶！`;
      this.intentEn = 'HEAVEN-SPLIT CLEAVE — PARRY ON THE RISE!';
    } else if (skill === 'lubu_soul_rend') {
      // 鬼神裂魂: three chasing crescents that curve after the player.
      this.windupDuration = 0.50;
      this.skillDuration = 1.14;
      this.activeSkillRadius = 4.8;
      this.intentZh = `【红光追斩 · ${this.activeSkillNameZh}】三道追踪裂波 · 连续侧闪！`;
      this.intentEn = 'SOUL-REND CRESCENTS — CHAIN YOUR SIDESTEPS!';
    } else if (skill === 'lubu_crimson_eclipse') {
      // 赤日蚀天: phase-3 only, a black-red sun that detonates the whole arena floor in rings.
      this.windupDuration = 1.30;
      this.skillDuration = 2.30;
      this.activeSkillRadius = 8.6;
      this.intentZh = `【金光终技 · ${this.activeSkillNameZh}】赤日悬空 · 三圈焚地 · 贴脸 [Z] 可破！`;
      this.intentEn = 'CRIMSON ECLIPSE — [Z] THE WINDUP OR DODGE EVERY RING!';
    } else if (skill === 'huaxiong_axe_wall') {
      // 西凉斧墙: three rooted axe chops in a widening wedge.
      this.windupDuration = 0.48;
      this.skillDuration = 1.22;
      this.activeSkillRadius = 4.6;
      this.intentZh = `【白光三连 · ${this.activeSkillNameZh}】三段横斧 · 步步弹反！`;
      this.intentEn = 'AXE WALL — PARRY ALL THREE CHOPS!';
    } else if (skill === 'huaxiong_ember_cleave') {
      // 烈焰横劈: gold charge into a fan of burning ground.
      this.windupDuration = 0.88;
      this.skillDuration = 0.62;
      this.activeSkillRadius = 5.2;
      this.intentZh = `【金光蓄力 · ${this.activeSkillNameZh}】贴脸 [Z] 发劲破招！`;
      this.intentEn = 'EMBER CLEAVE CHARGE — [Z] TO BREAK!';
    } else if (skill === 'huaxiong_tiger_slaughter') {
      // 熊虎屠阵: whirlwind reaping slashes on a chained orbit.
      this.windupDuration = 0.44;
      this.skillDuration = 1.36;
      this.activeSkillRadius = 5.6;
      this.intentZh = `【白光旋斩 · ${this.activeSkillNameZh}】环身回旋四刀 · [Shift] 下蹲可避！`;
      this.intentEn = 'TIGER SLAUGHTER WHIRL — CROUCH OR PARRY!';
    } else if (skill === 'xuchu_shoulder_ram') {
      this.windupDuration = 0.46;
      this.skillDuration = 0.52;
      this.activeSkillRadius = 4.1;
      this.intentZh = `【红光霸体 · ${this.activeSkillNameZh}】猛撞破防 · 速侧闪！`;
      this.intentEn = 'IRON MOUNTAIN RAM — SIDESTEP!';
    } else if (skill === 'xiahoudun_vengeance') {
      this.windupDuration = 0.72;
      this.skillDuration = 0.46;
      this.activeSkillRadius = 4.9;
      this.intentZh = `【红光架势 · ${this.activeSkillNameZh}】蓄势反斩 · 切忌贪刀！`;
      this.intentEn = 'VENGEANCE COUNTER — DO NOT SPAM!';
    } else if (skill === 'cavalry_charge') {
      this.windupDuration = 0.56;
      this.skillDuration = 0.92;
      this.activeSkillRadius = 3.8;
      this.intentZh = `【白光骑技 · ${this.activeSkillNameZh}】[E] 弹反可斩马落鞍！`;
      this.intentEn = 'CAVALRY CHARGE — PARRY TO UNHORSE!';
    } else if (skill === 'horse_rear_slam') {
      this.windupDuration = 0.54;
      this.skillDuration = 0.52;
      this.activeSkillRadius = id === 'lubu' ? 6.2 : 5.2;
      this.intentZh = `【红光骑技 · ${this.activeSkillNameZh}】速侧闪避开铁蹄！`;
      this.intentEn = 'REARING HOOF SLAM — SIDESTEP!';
    } else if (skill === 'flurry_thrust') {
      this.windupDuration = 0.42;
      this.skillDuration = 0.94;
      this.activeSkillRadius = 3.6;
      this.intentZh = `【白光连刺 · ${this.activeSkillNameZh}】连续 [E] 弹反 / 侧移！`;
      this.intentEn = 'FLURRY THRUST — DEFLECT OR FLANK!';
    } else if (skill === 'sky_breaker') {
      this.windupDuration = id === 'lubu' ? 0.56 : 0.62;
      this.skillDuration = 0.66;
      this.activeSkillRadius = id === 'lubu' ? 6.5 : 5.2;
      this.intentZh = `【红光绝技 · ${this.activeSkillNameZh}】腾空十字斩波！`;
      this.intentEn = 'SKY BREAKER X-WAVE — DODGE!';
    } else if (skill === 'earth_triple') {
      this.windupDuration = 0.54;
      this.skillDuration = 1.28;
      this.activeSkillRadius = 4.9;
      this.intentZh = `【红光三连 · ${this.activeSkillNameZh}】连闪三段地裂岩刺！`;
      this.intentEn = 'TRIPLE EARTH SLAM — KEEP DODGING!';
    } else if (skill === 'flash_blink') {
      this.windupDuration = 0.36;
      this.skillDuration = 0.96;
      this.activeSkillRadius = 3.5;
      this.intentZh = `【白光雷闪 · ${this.activeSkillNameZh}】注意左右电弧突袭！`;
      this.intentEn = 'TRIPLE FLASH DASH — WATCH FLANKS!';
    } else if (skill === 'leap_slam') {
      this.windupDuration = id === 'lubu' ? 0.58 : 0.66;
      this.skillDuration = 0.56;
      this.activeSkillRadius = id === 'lubu' ? (this.bossPhase >= 3 ? 6.6 : 5.6) : 4.8;
      this.intentZh = `【红光绝技 · ${this.activeSkillNameZh}】速 [Space] 闪避或 [E] 盾反！`;
      this.intentEn = 'SKY SLAM — DODGE OR [E] PARRY!';
    } else if (skill === 'cyclone') {
      this.windupDuration = 0.52;
      this.skillDuration = id === 'lubu' && this.bossPhase >= 3 ? 0.98 : 0.78;
      this.activeSkillRadius = id === 'lubu' ? 5.2 : 4.3;
      this.intentZh = `【红光绝技 · ${this.activeSkillNameZh}】[Shift] 下蹲 / 迎刃弹反！`;
      this.intentEn = 'CYCLONE — CROUCH OR PARRY!';
    } else if (skill === 'thunder_roar') {
      this.windupDuration = 0.52;
      this.skillDuration = 0.48;
      this.activeSkillRadius = 8.0;
      this.intentZh = `【霸体绝技 · ${this.activeSkillNameZh}】声浪震退！`;
      this.intentEn = 'THUNDER ROAR SHOCKWAVE!';
    } else if (skill === 'dragon_dash') {
      this.windupDuration = 0.40;
      this.skillDuration = 0.54;
      this.activeSkillRadius = 3.5;
      this.intentZh = `【疾电绝技 · ${this.activeSkillNameZh}】迎刃弹反或侧闪！`;
      this.intentEn = 'DRAGON DASH — PARRY OR SIDESTEP!';
    } else if (skill === 'drag_slash') {
      this.windupDuration = 0.52;
      this.skillDuration = 0.44;
      this.activeSkillRadius = 4.8;
      this.intentZh = `【名将绝技 · ${this.activeSkillNameZh}】回马惊雷斩！`;
      this.intentEn = 'DRAGGING-BLADE REVERSAL!';
    } else {
      // crescent_wave
      this.windupDuration = 0.56;
      this.skillDuration = 0.42;
      this.activeSkillRadius = 4.6;
      this.intentZh = `【红光绝技 · ${this.activeSkillNameZh}】剑气破阵 · 侧步闪避！`;
      this.intentEn = 'CRESCENT WAVE — SIDESTEP!';
    }

    this.windupDuration = Math.max(0.24, this.windupDuration * this.diffWindupMult);
    this.state = 'skill_windup';
    this.stateTimer = this.windupDuration;
    // V10.4 「精英与BOSS都要更难」: every named officer now keeps a real skill cadence
    // (bosses 2.5–4.0 s, swift raiders 3.0–4.0 s, standard officers 3.4–4.8 s) instead of a
    // long dead window where they only poked with basics.
    // V10.6 「帧率掉得厉害」的真正原因就在这里：V10.4 把每位名将的绝学间隔整体压短了约 35%
    // （精英 4.35s → 3.5s，其他 5.4s → 4.1s），又叠上难度系数 0.72，实战里变成每 2.5-3 秒就有一发大特效。
    // 单帧成本没变（sim 与 draw call 实测完全一致），是「大特效同时在场的数量」翻了近一倍 —— 透明叠层
    // 的 overdraw 才是掉帧的来源。这里把节奏改回 V10.4 之前的水准（难度靠血量/护体/连段，不靠刷技能）。
    const baseCd =
      id === 'lubu'
        ? (this.bossPhase === 3 ? 2.5 : this.bossPhase === 2 ? 3.2 : 4.2)
        : id === 'zhangliao' || id === 'machao' || id === 'taishici' || id === 'ganning'
          ? 3.7 + Math.random() * 1.3
          : 4.5 + Math.random() * 1.8;
    this.skillCooldown = Math.max(1.6, baseCd * this.diffSkillCdMult);

    this.onSkillAnnounce?.(this, this.activeSkillNameZh, this.activeSkillColor, skill === 'musou_awaken');
  }

  /** Shield/Buckler [E] rim bash stagger — respects boss hyper-armor & bash poise cooldown! */
  applyShieldBashStagger(pushDir: THREE.Vector3, fortDmg = 18): boolean {
    // v7.3: Never let cheap [E] bash cancel red unblockables or boss signature skills (use [Z] Musou or [Space] dodge!)
    if (
      this.state === 'skill_windup' ||
      this.state === 'skill_active' ||
      this.state === 'unblockable_windup' ||
      this.state === 'windup' ||
      this.state === 'strike'
    ) {
      return false;
    }
    if (this.bashPoiseCd > 0) {
      this.fortitude = Math.max(1, this.fortitude - fortDmg * 0.35);
      return false;
    }
    this.bashPoiseCd = this.isBoss ? 3.8 : 2.8;
    this.hasStruckThisSwing = true;
    this.hitRecoilX = THREE.MathUtils.clamp(this.hitRecoilX - 0.28, -0.45, 0.40);
    this.hitRecoilZ = THREE.MathUtils.clamp(this.hitRecoilZ - 0.16, -0.38, 0.38);
    this.pos.x += pushDir.x * 0.36;
    this.pos.z += pushDir.z * 0.36;
    if (this.clampPos) this.clampPos(this.pos, 0.75);
    else {
      this.pos.x = THREE.MathUtils.clamp(this.pos.x, -38, 38);
      this.pos.z = THREE.MathUtils.clamp(this.pos.z, -76, 45);
    }
    this.fortitude = Math.max(0, this.fortitude - fortDmg);
    if (this.isMounted) this.damageMount(fortDmg * 1.15);
    if (this.fortitude <= 0) {
      if (this.isMounted) this.forceDismount(true);
      this.state = 'broken';
      this.stateTimer = 2.05;
      this.intentZh = '外功崩碎 · 跪地破防 · 重斩处决！';
      this.intentEn = 'FORTITUDE BROKEN — EXECUTE!';
      return true;
    }
    this.state = 'staggered';
    this.stateTimer = 1.05;
    this.intentZh = '遭盾缘猛撞 · 破防硬直！';
    this.intentEn = 'SHIELD BASHED — STAGGERED!';
    return false;
  }

  /** Clear brief hit-invulnerability window (used by multi-hit QA verification). */
  clearHitCooldown(): void {
    this.hitCooldown = 0;
  }

  /** Called when player whiffs a full-commit swing right in front of this general */
  notifyPlayerWhiff(): void {
    if (this.state === 'guard_probe' && this.stateTimer > 0.16) {
      this.stateTimer = 0.12;
      this.intentZh = '抓到挥空破绽 · 反斩将至！';
      this.intentEn = 'PUNISHING YOUR WHIFF!';
    }
  }

  /** Called when player parries or clashes blades with this hero! Returns true if staggered/broken. */
  onParriedByPlayer(isPerfectActiveParry: boolean, breakStress: number): boolean {
    const wasSkill = this.state === 'skill_windup' || this.state === 'skill_active';
    const wasCavCharge = wasSkill && (this.activeSkill === 'cavalry_charge' || this.activeSkill === 'lubu_fire_stampede');
    const hadFlame = this.flameBuffTimer > 0;
    if (wasSkill && this.activeSkill === 'musou_awaken') return false;
    this.activeSkill = null;
    this.jumpY = 0;
    this.spinYaw = 0;
    this.mountRearAmt = 0;
    this.unblockable = false;
    this.hasStruckThisSwing = true;
    const parryJolt = isPerfectActiveParry ? 0.30 : 0.15;
    this.hitRecoilX = THREE.MathUtils.clamp(this.hitRecoilX - parryJolt, -0.45, 0.40);
    this.hitRecoilZ = THREE.MathUtils.clamp(this.hitRecoilZ + parryJolt * 0.58, -0.38, 0.38);
    this.bladeIntegrity = Math.max(20, this.bladeIntegrity - breakStress * 0.45);
    // Perfect parry extinguishes Lu Bu's Demon Flame Halberd buff & deals bonus poise shock (Wo Long style!)
    if (isPerfectActiveParry && hadFlame) {
      this.flameBuffTimer = 0;
    }
    // v7.3/v8.0: Authentic warlord poise — takes 3–4 crisp parries to shatter a legendary general!
    const fortDmg = (isPerfectActiveParry ? (wasSkill ? 44 : 28) : 12) + (isPerfectActiveParry && hadFlame ? 26 : 0);
    this.fortitude = Math.max(0, this.fortitude - fortDmg);
    if (this.isMounted) {
      this.damageMount(wasCavCharge && isPerfectActiveParry ? 165 : isPerfectActiveParry ? 62 : 24);
    }

    if (this.fortitude <= 0) {
      if (this.isMounted) this.forceDismount(true);
      this.flameBuffTimer = 0;
      this.state = 'broken';
      this.stateTimer = 2.05;
      this.intentZh = '外功崩碎 · 跪地破防 · 重斩处决！';
      this.intentEn = 'FORTITUDE BROKEN — EXECUTE!';
      return true;
    } else if (isPerfectActiveParry) {
      // Crisp 1-riposte stagger opening (prevents cheap endless combo locks on bosses)
      this.state = 'staggered';
      this.stateTimer = this.profile.id === 'lubu' ? (hadFlame ? 0.92 : 0.62) : this.isBoss ? 0.68 : 0.76;
      this.intentZh = hadFlame ? '【完美弹反 · 炎戟震灭！】趁隙重击！' : '被弹反震退 · 趁隙反击！';
      this.intentEn = hadFlame ? 'FLAME EXTINGUISHED — RIPOSTE!' : 'STAGGERED — RIPOSTE!';
      return true;
    } else {
      this.state = 'recover';
      this.stateTimer = 0.36;
      this.intentZh = '双刃相交 · 卸力变招';
      this.intentEn = 'DEFLECTED — RECOVERING';
      return false;
    }
  }

  /** Receives physical damage from player's blade or arrow; checks active AI parry against spam! */
  receiveHit(
    rawDamage: number,
    hitWorld: THREE.Vector3,
    armorPiercing: number,
    playerObs: PlayerBladeObservation | null,
    isArrow = false,
    swingDirWorld?: THREE.Vector3
  ): {
    appliedDamage: number;
    parriedByHero: boolean;
    brokeZone: ArmorZoneId | null;
    killed: boolean;
    brokeFortitude: boolean;
    openGate?: boolean;
    parryReason?: 'guard' | 'wiggle' | 'read';
  } {
    if (!this.alive || this.hitCooldown > 0) {
      return { appliedDamage: 0, parriedByHero: false, brokeZone: null, killed: false, brokeFortitude: false };
    }

    // V10.0 Deterministic 4-direction visible guard + anti-wiggle deflection!
    // (No more backwards AI-fortitude loss when the AI cleanly parries player spam!)
    let isOpenGateHit = false;
    if (
      !isArrow &&
      playerObs &&
      (this.state === 'guard_probe' || this.state === 'recover')
    ) {
      const atkDir = playerObs.attackDir;
      const committedArc = playerObs.committedArc ?? 0.6;
      const reversalHeat = playerObs.reversalHeat ?? 0;
      const feintBypass = !!playerObs.isFeintOrEvade;

      // Track whether player keeps spamming the same direction
      if (atkDir) {
        if (atkDir === this.lastStruckDir) this.repeatedDirCount = Math.min(5, this.repeatedDirCount + 1);
        else {
          this.lastStruckDir = atkDir;
          this.repeatedDirCount = 1;
        }
      }

      const isWiggleSpam = !playerObs.isThrusting && (reversalHeat >= 2.0 || (committedArc < 0.24 && this.horizontalSpamHeat >= 1.2));
      const hitGuardedSide = !!atkDir && atkDir === this.guardDir && !feintBypass;
      const isMusouCasual = this.diffParryBonus <= -0.15;

      // 1) Mindless mouse wiggle gets decisively deflected during neutral guard!
      if (isWiggleSpam && (!isMusouCasual || Math.random() < 0.55)) {
        this.hitCooldown = 0.24;
        this.state = 'parry_riposte';
        this.stateTimer = 0.34;
        this.fortitude = Math.min(this.maxFortitude, this.fortitude + 8);
        this.intentZh = '看穿乱挥 · 震刃反刺！';
        this.intentEn = 'WIGGLE DEFLECTED — RIPOSTE!';
        return { appliedDamage: 0, parriedByHero: true, brokeZone: null, killed: false, brokeFortitude: false, parryReason: 'wiggle' };
      }

      // 2) Striking into the officer's visible guarded quadrant is parried — but no longer for free forever:
      //    a fully committed heavy blow (long committed arc) smashes through the brace, and even a normal
      //    guard only deflects part of the time, so the fight can actually be pushed forward.
      const smashThrough = committedArc >= 0.85 && (playerObs?.speed ?? 0) >= 11.5;
      const guardRoll = smashThrough ? Math.random() < 0.30 : Math.random() < 0.62;
      if (hitGuardedSide && !isMusouCasual && !guardRoll) {
        // partially braced: eat a share of the damage instead of a clean parry
        isOpenGateHit = true;
      } else if (hitGuardedSide && (!isMusouCasual || Math.random() < 0.52)) {
        this.hitCooldown = 0.25;
        this.state = 'parry_riposte';
        this.stateTimer = 0.38;
        this.horizontalSpamHeat = Math.max(0, this.horizontalSpamHeat - 0.8);
        // Parrying rewards the DEFENDER (recovers small posture instead of draining AI fortitude!)
        this.fortitude = Math.min(this.maxFortitude, this.fortitude + 6);
        const dirZh = this.guardDir === 'left' ? '左' : this.guardDir === 'right' ? '右' : this.guardDir === 'high' ? '上' : '下';
        this.intentZh = `${dirZh}路铁壁架开 · 反刺！`;
        this.intentEn = `GUARDED ${this.guardDir.toUpperCase()} — RIPOSTING!`;
        return { appliedDamage: 0, parriedByHero: true, brokeZone: null, killed: false, brokeFortitude: false, parryReason: 'guard' };
      }

      // 3) Striking an UNGUARDED direction (or clean feint / whiff-evade) breaks the open gate (`破空门`) — ZERO RNG parry!
      if (atkDir && (atkDir !== this.guardDir || feintBypass) && (committedArc >= 0.30 || playerObs.isThrusting || feintBypass)) {
        isOpenGateHit = true;
        // Smart veteran officers shift their guard toward the side they just got hit on next!
        if (this.repeatedDirCount >= 2 || Math.random() < this.profile.parrySkill * 0.72) {
          this.guardDir = atkDir;
          this.guardShiftTimer = 0.85 + Math.random() * 0.65;
        }
      }
    }

    this.hitCooldown = isArrow ? 0.08 : 0.24;

    // Determine struck armor zone from local height & lateral offset
    const relY = (hitWorld.y - this.pos.y) / this.profile.heightScale;
    const toHitX = hitWorld.x - this.pos.x;
    const toHitZ = hitWorld.z - this.pos.z;
    const rightDot = toHitX * Math.cos(this.facing) - toHitZ * Math.sin(this.facing);

    let zone: ArmorZoneId = 'cuirass';
    if (relY > 1.52) zone = 'helm';
    else if (relY > 1.24 && rightDot < -0.14) zone = 'rPauldron';
    else if (relY > 1.24 && rightDot > 0.14) zone = 'lPauldron';

    let brokeZone: ArmorZoneId | null = null;
    let mitigation = 1.0;
    if (!this.armorBroken[zone]) {
      mitigation = zone === 'cuirass' ? 0.66 : 0.78;
      mitigation += armorPiercing * 0.24;
      mitigation = Math.min(1.0, mitigation);
      this.armorHp[zone] -= rawDamage * (0.65 + armorPiercing * 0.6);
      if (this.armorHp[zone] <= 0) {
        this.armorBroken[zone] = true;
        brokeZone = zone;
        const wp = this.rig.breakArmorZone(zone);
        this.onArmorBreak?.(this, zone, wp);
      }
    } else if (zone === 'helm') {
      mitigation = 1.48; // unhelmeted headshot crit!
    }

    // Authentic Dynasty Warriors: Origins Outer Armor (外功/Fortitude) Hyper-Armor & Damage Cap!
    // While Fortitude is intact, direct slashes chip HP mildly — PARRY / [E] SHIELD BASH / [Z] MUSOU
    // shatter Fortitude first, THEN your red execution slash deals MASSIVE burst damage!
    const clampedRaw = Math.min(isArrow ? 26 : 95, Math.max(4, rawDamage));
    const hasFortArmor =
      this.fortitude > 0 && this.state !== 'broken' && this.state !== 'staggered';
    const fortGuardMult = hasFortArmor
      ? this.profile.id === 'lubu'
        ? 0.36
        : this.isBoss
          ? 0.45
          : 0.58
      : 1.0;
    const executeBonus =
      this.state === 'broken' ? 2.55 : this.state === 'staggered' ? 1.48 : 1.0;
    const openGateMult = isOpenGateHit ? 1.22 : 1.0;
    const dmg = Math.max(3, clampedRaw * mitigation * fortGuardMult * executeBonus * openGateMult);
    this.hp = Math.max(0, this.hp - dmg);

    // V9.0 Event-driven progressive battle stains mapped to exact hero-local impact position
    const fwdDot = toHitX * Math.sin(this.facing) + toHitZ * Math.cos(this.facing);
    const bodyLocalY = THREE.MathUtils.clamp((relY - 1.04) * 0.92, 0.04, 0.50);
    const bodyLocalX = THREE.MathUtils.clamp(rightDot / Math.max(0.75, this.profile.broadness), -0.25, 0.25);
    const bodyLocalZ = fwdDot >= -0.05 ? 0.135 : -0.115;
    const hitSeverity = THREE.MathUtils.clamp(dmg / Math.max(24, this.maxHp * 0.14) + (brokeZone ? 0.35 : 0), 0.16, 1.0);
    this.rig.applyDamageStain({
      zone,
      hpRatioAfter: this.hp / Math.max(1, this.maxHp),
      severity: hitSeverity,
      localX: bodyLocalX,
      localY: bodyLocalY,
      localZ: bodyLocalZ,
      isArrow,
      brokeZone: brokeZone !== null,
    });

    let brokeFortitude = false;
    if (this.state !== 'broken') {
      const fortHit = clampedRaw * (isArrow ? 0.14 : this.state === 'skill_windup' ? 0.42 : 0.36);
      this.fortitude = Math.max(0, this.fortitude - fortHit);
      if (this.fortitude <= 0 && this.activeSkill !== 'musou_awaken') {
        this.activeSkill = null;
        this.jumpY = 0;
        this.spinYaw = 0;
        this.unblockable = false;
        this.state = 'broken';
        this.stateTimer = 2.85;
        brokeFortitude = true;
        this.intentZh = '外功崩碎 · 跪地破防 · 重斩处决！';
        this.intentEn = 'FORTITUDE BROKEN — EXECUTE!';
      }
    }

    // Xiahou Dun "刚烈·拔矢反斩" counter-stance: eating a melee blow snaps instantly into furious slash!
    if (
      !isArrow &&
      this.state === 'skill_windup' &&
      this.activeSkill === 'xiahoudun_vengeance' &&
      !this.vengeanceTriggered &&
      this.hp > 0
    ) {
      this.vengeanceTriggered = true;
      this.stateTimer = Math.min(this.stateTimer, 0.08);
      this.intentZh = '【刚烈触发！】硬吃一刀 · 惊雷反斩！';
      this.intentEn = 'VENGEANCE COUNTER TRIGGERED!';
    }

    // Heavy blow against GOLD charge skill deals dramatic bonus poise shock!
    if (this.isGoldInterruptible() && !isArrow && clampedRaw >= 58 && this.hp > 0) {
      this.fortitude = Math.max(0, this.fortitude - clampedRaw * 0.55);
    }

    // A3 Multi-Phase Boss Musou Awakening across ALL major campaigns!
    const hpRatio = this.hp / Math.max(1, this.maxHp);
    if (this.isBoss && this.side === 'foe' && this.hp > 0) {
      const hid = this.profile.id;
      const p2Thresh = hid === 'lubu' ? 0.70 : hid === 'huaxiong' ? 0.66 : 0.64;
      if (!this.phase2Triggered && hpRatio <= p2Thresh) {
        this.phase2Triggered = true;
        this.bossPhase = 2;
        this.fortitude = Math.max(this.fortitude, this.maxFortitude * 0.80);
        this.diffSkillCdMult = Math.min(this.diffSkillCdMult, 0.84);
        const p2Skill: HeroSkillId =
          hid === 'lubu' && this.isMounted
            ? 'lubu_dismount_meteor'
            : hid === 'machao'
              ? 'dragon_dash'
              : hid === 'zhangliao' || hid === 'ganning'
                ? 'flash_blink'
                : 'musou_awaken';
        this.startSignatureSkill(playerObs ? playerObs.pos : this.pos, p2Skill);
        const p2Cry: Record<string, string> = {
          lubu: '有点意思……赤兔且退，本侯亲自步战斩你！',
          machao: '西凉锦马超在此！尝我神威天雷枪！',
          zhangliao: '张文远在此！雷影连闪，叫汝无处遁形！',
          taishici: '东莱太史慈！神亭酣战，再接我三枪！',
          ganning: '锦帆贼甘宁来也！百骑劫营斩将夺旗！',
          huaxiong: '区区关东鼠辈，也敢挡华雄大刀！',
          yanliang: '河北名将颜良，今日一刀斩你立威！',
          wenchou: '吃我一枪！叫尔等见识河北双雄之怒！',
          xiahoudun: '好枪法！拔矢啖睛之怒，你可接得住？',
          xuchu: '痛快！虎痴卸甲，与你血战到底！',
        };
        this.onBattleCry?.(this, p2Cry[hid] ?? '休得猖狂！且尝我绝学！');
      } else if (
        !this.phase3Triggered &&
        hpRatio <= (hid === 'xuchu' ? 0.40 : 0.36) &&
        (hid === 'lubu' || hid === 'machao' || hid === 'zhangliao' || hid === 'xiahoudun' || hid === 'xuchu' || hid === 'yanliang' || hid === 'wenchou' || hid === 'taishici' || hid === 'ganning')
      ) {
        this.phase3Triggered = true;
        this.bossPhase = 3;
        this.flameBuffTimer = Math.max(this.flameBuffTimer, hid === 'lubu' ? 22 : 16);
        this.diffSkillCdMult = Math.min(this.diffSkillCdMult, 0.72);
        this.fortitude = Math.max(this.fortitude, this.maxFortitude * 0.88);
        this.startSignatureSkill(playerObs ? playerObs.pos : this.pos, 'musou_awaken');
        const p3Cry: Record<string, string> = {
          lubu: '杂鱼们，见证天下无双之鬼神威势吧！',
          machao: '血债血偿！西凉铁骑，踏碎苍穹！',
          zhangliao: '逍遥津之夜，无人能生离此桥！',
          taishici: '大丈夫生于乱世，当带三尺剑立不世之功！',
          ganning: '锦帆血战，痛快至极！',
          yanliang: '河北颜良，宁战死不退半步！',
          wenchou: '双雄血怒，破阵斩首！',
          xiahoudun: '刚烈血勇，不死不休！',
          xuchu: '吼——！！虎痴拼命了！',
        };
        this.onBattleCry?.(this, p3Cry[hid] ?? '倾尽全力，决一死战！');
      }
    }

    let killed = false;
    // Directional physical hit flinch: snap torso along incoming blade cut vector!
    if (dmg > 0) {
      const mag = THREE.MathUtils.clamp(0.14 + dmg * 0.0042, 0.14, 0.56) * (isArrow ? 0.55 : 1.0);
      if (swingDirWorld && swingDirWorld.lengthSq() > 0.01) {
        const rightX = Math.cos(this.facing);
        const rightZ = -Math.sin(this.facing);
        const lat = THREE.MathUtils.clamp(swingDirWorld.x * rightX + swingDirWorld.z * rightZ, -1, 1);
        this.hitRecoilY = THREE.MathUtils.clamp(this.hitRecoilY + lat * mag * 1.15, -0.68, 0.68);
        this.hitRecoilZ = THREE.MathUtils.clamp(this.hitRecoilZ - lat * mag * 0.62, -0.38, 0.38);
        this.hitRecoilX = THREE.MathUtils.clamp(this.hitRecoilX - mag * (swingDirWorld.y < -0.35 ? -0.55 : 0.72), -0.45, 0.40);
      } else {
        this.hitRecoilX = THREE.MathUtils.clamp(this.hitRecoilX - mag * 0.65, -0.42, 0.32);
        this.hitRecoilY = THREE.MathUtils.clamp(this.hitRecoilY + (Math.random() - 0.5) * mag, -0.55, 0.55);
      }
    }
    if (this.hp <= 0) {
      killed = true;
      this.activeSkill = null;
      this.jumpY = 0;
      this.spinYaw = 0;
      this.state = 'dead';
      this.fallProgress = 0;
      this.intentZh = '已斩落马下';
      this.intentEn = 'DEFEATED';
      this.onDefeated?.(this);
    }

    return { appliedDamage: dmg, parriedByHero: false, brokeZone, killed, brokeFortitude, openGate: isOpenGateHit };
  }

  update(
    t: number,
    dt: number,
    playerObs: PlayerBladeObservation,
    nearestSoldierTarget: { x: number; y: number; z: number } | null,
    otherHeroTarget: HeroController | null,
    forcedDuelWithPlayer: boolean,
    isLiveBattle: boolean
  ): void {
    if (this.hitCooldown > 0) this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    if (this.cleaveCooldown > 0) this.cleaveCooldown = Math.max(0, this.cleaveCooldown - dt);
    if (this.slowTimer > 0) {
      this.slowTimer = Math.max(0, this.slowTimer - dt);
      dt *= 0.62; // Frost / flood environmental slow!
    }
    if (this.postureBrokenTimer > 0) {
      this.postureBrokenTimer = Math.max(0, this.postureBrokenTimer - dt);
      if (this.postureBrokenTimer <= 0 && this.fortitude <= 0) {
        this.fortitude = Math.round(this.maxFortitude * 0.55);
      }
    }
    if (this.skillCooldown > 0) this.skillCooldown = Math.max(0, this.skillCooldown - dt);
    if (this.bashPoiseCd > 0) this.bashPoiseCd = Math.max(0, this.bashPoiseCd - dt);
    if (this.deployDelay > 0 && isLiveBattle) this.deployDelay = Math.max(0, this.deployDelay - dt);

    if (this.state === 'dead') {
      if (this.mountRig) this.mountRig.root.visible = false;
      this.isMounted = false;
      if (this.corpseCleared) {
        this.rig.root.visible = false;
        this.auraMesh.visible = false;
        return;
      }
      this.deathAge += dt;
      this.fallProgress = Math.min(1, this.fallProgress + dt * 2.2);
      this.rig.root.rotation.x = this.fallProgress * Math.PI * 0.48;
      const baseGroundY = this.heightAt(this.pos.x, this.pos.z) + (1 - this.fallProgress) * 0.1 + 0.16 * this.fallProgress;
      // Smoothly sink & remove defeated hero body after 3.2s so fallen models never clutter the arena forever!
      const sink = this.deathAge > 3.2 ? (this.deathAge - 3.2) * 0.65 : 0;
      this.rig.root.position.y = baseGroundY - sink;
      (this.rig.telegraphGlint.material as THREE.MeshBasicMaterial).opacity = 0;
      (this.auraMesh.material as THREE.MeshBasicMaterial).opacity = 0;
      if (this.deathAge >= 4.4) {
        this.corpseCleared = true;
        this.rig.root.visible = false;
        this.auraMesh.visible = false;
      }
      return;
    }

    if (!isLiveBattle) {
      // Commanding classical heroic warrior stance during Title & War Council (NOT stiff A-pose!)
      const breathe = Math.sin(t * 1.4) * 0.02;
      this.rig.torsoPivot.rotation.set(breathe, this.side === 'ally' ? 0.14 : -0.14, 0);
      this.rig.headPivot.rotation.set(-0.02 + breathe * 0.6, this.side === 'ally' ? -0.12 : 0.12, 0);
      // Right arm firmly raised & bent gripping polearm planted diagonally at warrior's side-front!
      this.rig.rShoulder.rotation.set(-0.52 + breathe, -0.18, -0.26);
      this.rig.rElbow.rotation.set(-0.78, 0.12, 0.18);
      // Left arm bent naturally resting confidently across hip / crimson belt sash!
      this.rig.lShoulder.rotation.set(-0.22, 0.28, 0.34);
      this.rig.lElbow.rotation.set(-0.88, -0.25, -0.42);
      // Slight proud martial foot stance
      this.rig.rHip.rotation.set(-0.08, -0.1, -0.06);
      this.rig.lHip.rotation.set(0.08, 0.1, 0.06);
      this.rig.animateSecondary(t, 0.35, 0);
      this.rig.weapon.update(t, dt, 0.2);
      this.pos.y = this.heightAt(this.pos.x, this.pos.z);
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.facing;
      return;
    }

    // Track player horizontal swing spam to punish mindlessly wiggling the mouse
    if (playerObs.isSwingingHorizontal && playerObs.speed > 5.2) {
      this.horizontalSpamHeat = Math.min(4.0, this.horizontalSpamHeat + dt * 2.4);
    } else {
      this.horizontalSpamHeat = Math.max(0, this.horizontalSpamHeat - dt * 0.75);
    }

    // Periodic dramatic Chinese battle cries!
    this.cryTimer -= dt;
    if (this.cryTimer <= 0 && this.profile.battleCriesZh.length > 0) {
      this.cryTimer = 18 + Math.random() * 14;
      const line = this.profile.battleCriesZh[Math.floor(Math.random() * this.profile.battleCriesZh.length)];
      this.onBattleCry?.(this, line);
    }

    const distToPlayer = Math.hypot(playerObs.pos.x - this.pos.x, playerObs.pos.z - this.pos.z);

    // Authentic Three Kingdoms pacing ("兵先上，将后战"):
    // If holding fortress/inner courtyard post (or vanguard deployDelay ticking),
    // stand in commanding gaze until player steps close, gate breaches, or duel begins!
    if ((this.holdAtPost || this.deployDelay > 0) && !forcedDuelWithPlayer && (this.daisHoldY !== null || distToPlayer > 11.5)) {
      this.turnToward(playerObs.pos.x, playerObs.pos.z, dt, 3.2);
      this.curSpeed *= Math.exp(-dt * 8);
      this.jumpY = 0;
      this.spinYaw = 0;
      this.intentZh = this.daisHoldY !== null
        ? '高踞帅台 · 俯瞰全局（清步将后降临）'
        : this.holdAtPost
          ? '坐镇瓮城 · 待破门迎战'
          : '压阵观战 · 前锋先接战';
      this.intentEn = this.daisHoldY !== null
        ? 'OVERLOOKING FROM DAIS'
        : this.holdAtPost
          ? 'GUARDING INNER COURTYARD'
          : 'OVERSEEING VANGUARD';
      this.pos.y = this.daisHoldY !== null ? this.daisHoldY : this.heightAt(this.pos.x, this.pos.z);
      this.rig.root.position.copy(this.pos);
      this.rig.root.rotation.y = this.facing;
      // Proud poised warlord stance while perched on the elevated Command Dais!
      if (this.daisHoldY !== null) {
        const br = Math.sin(t * 1.6) * 0.02;
        this.rig.torsoPivot.rotation.set(br, 0.08, 0);
        this.rig.rShoulder.rotation.set(-0.56 + br, -0.18, -0.24);
        this.rig.rElbow.rotation.set(-0.76, 0.1, 0.15);
        this.rig.lShoulder.rotation.set(-0.22, 0.28, 0.34);
        this.rig.lElbow.rotation.set(-0.88, -0.25, -0.4);
        this.rig.animateSecondary(t, 0.6, 0);
        return;
      }
      this.applyMartialPose(t, dt, playerObs);
      return;
    }

    // Active choreographed signature skill takes priority in BOTH duels & mass battle!
    if (this.state === 'skill_windup' || this.state === 'skill_active') {
      const targetPt =
        this.side === 'foe' && (forcedDuelWithPlayer || distToPlayer < 16)
          ? playerObs.pos
          : otherHeroTarget?.alive
            ? otherHeroTarget.pos
            : nearestSoldierTarget
              ? new THREE.Vector3(nearestSoldierTarget.x, nearestSoldierTarget.y, nearestSoldierTarget.z)
              : playerObs.pos;
      this.stepActiveSkill(dt, targetPt);
      if (this.clampPos) this.clampPos(this.pos, 0.75);
      else {
        this.pos.x = THREE.MathUtils.clamp(this.pos.x, -38, 38);
        this.pos.z = THREE.MathUtils.clamp(this.pos.z, -76, 45);
      }
    this.pos.y = this.heightAt(this.pos.x, this.pos.z);
    this.rig.root.position.set(this.pos.x, this.pos.y + this.jumpY, this.pos.z);
    this.rig.root.rotation.y = this.facing + this.spinYaw;
      this.applyMartialPose(t, dt, playerObs);
      this.syncMountVisual(t, dt);
      return;
    }

    this.jumpY = THREE.MathUtils.lerp(this.jumpY, 0, Math.min(1, dt * 14));
    this.spinYaw = THREE.MathUtils.lerp(this.spinYaw, 0, Math.min(1, dt * 12));
    this.mountRearAmt = THREE.MathUtils.lerp(this.mountRearAmt, 0, Math.min(1, dt * 8));

    // Auto-unhorse if boss drops below 42% HP so final climax transitions into furious foot duel!
    if (this.isMounted && this.hp <= this.maxHp * 0.42 && this.daisHoldY === null) {
      this.forceDismount(true);
    }

    const engageRange = this.isMounted ? 28.0 : 18.5;
    const engagePlayer =
      this.side === 'foe' &&
      (forcedDuelWithPlayer || distToPlayer < engageRange || (!nearestSoldierTarget && !otherHeroTarget));

    let goalX = this.pos.x;
    let goalZ = this.pos.z;
    let speed = 0;

    if (engagePlayer) {
      this.stepDuelBrain(dt, playerObs, distToPlayer, (gx, gz, sp) => {
        goalX = gx;
        goalZ = gz;
        speed = sp;
      });
    } else {
      // Autonomous battlefield warrior AI (Guan Yu / Zhang Fei / Zhao Yun / distant enemy generals!)
      let tx = this.pos.x;
      let tz = this.pos.z;
      let hasT = false;
      if (otherHeroTarget && otherHeroTarget.alive && Math.hypot(otherHeroTarget.pos.x - this.pos.x, otherHeroTarget.pos.z - this.pos.z) < 20) {
        tx = otherHeroTarget.pos.x;
        tz = otherHeroTarget.pos.z;
        hasT = true;
      } else if (nearestSoldierTarget) {
        tx = nearestSoldierTarget.x;
        tz = nearestSoldierTarget.z;
        hasT = true;
      } else if (this.side === 'ally') {
        tx = playerObs.pos.x + (this.isBoss ? -3.5 : 3.5);
        tz = playerObs.pos.z - 2.5;
        hasT = true;
      }

      if (hasT) {
        const d = Math.hypot(tx - this.pos.x, tz - this.pos.z);
        this.turnToward(tx, tz, dt, 6.0);
        // Famous allied & enemy generals periodically unleash EPIC signature skills into enemy crowds!
        if (this.skillCooldown <= 0 && d < 9.5 && (nearestSoldierTarget || otherHeroTarget)) {
          this.startSignatureSkill(new THREE.Vector3(tx, this.heightAt(tx, tz), tz));
        } else if (d > (this.isMounted ? 3.2 : 2.4)) {
          goalX = tx;
          goalZ = tz;
          speed = this.isMounted ? 11.4 : 5.45;
        } else if (this.cleaveCooldown <= 0) {
          this.cleaveCooldown = (this.isMounted ? 0.95 : 1.18) + Math.random() * 0.42;
          this.state = 'strike';
          this.stateTimer = 0.42;
          this.strikeDir = Math.random() > 0.5 ? 'high_right' : 'high_left';
          const swingCenter = new THREE.Vector3(
            this.pos.x + Math.sin(this.facing) * 1.9,
            this.pos.y + 1.0,
            this.pos.z + Math.cos(this.facing) * 1.9
          );
          const cleaved = this.onCleaveSoldiers?.(this.side, swingCenter, 2.75, 62) ?? 0;
          if (cleaved > 0) {
            this.rig.weapon.registerBloodHit(Math.min(0.85, 0.22 + cleaved * 0.16), { isKill: cleaved >= 2 });
          }
          if (otherHeroTarget && otherHeroTarget.alive && Math.hypot(otherHeroTarget.pos.x - this.pos.x, otherHeroTarget.pos.z - this.pos.z) < 3.4) {
            otherHeroTarget.receiveHit(22, otherHeroTarget.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), 0.5, null, false);
            this.rig.weapon.registerBloodHit(0.32, { hitFrac: 0.65 });
          }
        }
      }
      if (this.state === 'strike') {
        this.stateTimer -= dt;
        if (this.stateTimer <= 0) this.state = 'guard_probe';
      }
    }

    // Move hero smoothly over terrain heightfield
    const mdx = goalX - this.pos.x;
    const mdz = goalZ - this.pos.z;
    const md = Math.hypot(mdx, mdz);
    if (speed > 0.05 && md > 0.15) {
      const step = Math.min(md, speed * dt);
      this.pos.x += (mdx / md) * step;
      this.pos.z += (mdz / md) * step;
      if (this.clampPos) this.clampPos(this.pos, 0.75);
      else {
        this.pos.x = THREE.MathUtils.clamp(this.pos.x, -38, 38);
        this.pos.z = THREE.MathUtils.clamp(this.pos.z, -76, 45);
      }
      this.curSpeed = step / Math.max(dt, 0.001);
      this.walkPhase += step * 3.1;
    } else {
      this.curSpeed *= Math.exp(-dt * 8);
    }

    // V9.0 Soft capsule separation against player so rushing bosses (e.g. Xu Chu Iron Mountain Ram)
    // never step INSIDE a mounted player's capsule and cause 60Hz camera collision ping-pong!
    if (this.side === 'foe' && this.daisHoldY === null && playerObs) {
      const sdx = this.pos.x - playerObs.pos.x;
      const sdz = this.pos.z - playerObs.pos.z;
      const sd = Math.hypot(sdx, sdz);
      const minSep = playerObs.isMounted
        ? (this.isMounted ? 2.40 : 2.02)
        : (this.isMounted ? 1.72 : 1.32);
      if (sd < minSep && sd > 1e-4) {
        const push = (minSep - sd) * 0.62;
        this.pos.x += (sdx / sd) * push;
        this.pos.z += (sdz / sd) * push;
        if (this.clampPos) this.clampPos(this.pos, 0.75);
      }
    }

    this.pos.y = this.heightAt(this.pos.x, this.pos.z);
    this.rig.root.position.set(this.pos.x, this.pos.y + this.jumpY, this.pos.z);
    this.rig.root.rotation.y = this.facing + this.spinYaw;

    // Apply martial skeletal pose + telegraph glint + cape/beard/feather secondary motion + sync warhorse mount!
    this.applyMartialPose(t, dt, playerObs);
    this.syncMountVisual(t, dt);
  }

  /** Multi-stage choreographed signature skill kinematic & VFX solver! */
  private stepActiveSkill(dt: number, liveTarget: THREE.Vector3): void {
    const sk = this.activeSkill;
    if (!sk) {
      this.state = 'guard_probe';
      return;
    }
    const flameMult = this.flameBuffTimer > 0 ? 1.24 : 1.0;
    const baseDmg = Math.round(
      (this.profile.id === 'lubu' ? (this.bossPhase >= 3 ? 36 : 29) : this.isBoss ? 25 : 21) * flameMult
    );
    const teleCol = this.getTelegraphColorHex();

    if (this.state === 'skill_windup') {
      this.stateTimer -= dt;
      const ratio = THREE.MathUtils.clamp(1 - this.stateTimer / Math.max(0.15, this.windupDuration), 0, 1);

      if (sk === 'leap_slam' || sk === 'lubu_dismount_meteor') {
        // Track target gently for first half of crouch, then lock landing spot so player can dodge!
        if (ratio < 0.55) {
          this.skillTargetPos.lerp(liveTarget, Math.min(1, dt * 6));
          const maxLeap = sk === 'lubu_dismount_meteor' ? 12.0 : 8.5;
          const d = Math.hypot(this.skillTargetPos.x - this.pos.x, this.skillTargetPos.z - this.pos.z);
          if (d > maxLeap) {
            const ang = Math.atan2(this.skillTargetPos.x - this.pos.x, this.skillTargetPos.z - this.pos.z);
            this.skillTargetPos.set(this.pos.x + Math.sin(ang) * maxLeap, 0, this.pos.z + Math.cos(ang) * maxLeap);
          }
        }
        this.turnToward(this.skillTargetPos.x, this.skillTargetPos.z, dt, 10);
        if (sk === 'lubu_dismount_meteor') this.mountRearAmt = Math.min(1, ratio * 1.2);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-slam`,
          x: this.skillTargetPos.x,
          z: this.skillTargetPos.z,
          radius: this.activeSkillRadius,
          progress: ratio,
          colorHex: teleCol,
          nameZh: this.activeSkillNameZh,
          flashKind: this.activeFlashKind,
        });
      } else if (
        sk === 'cyclone' ||
        sk === 'thunder_roar' ||
        sk === 'musou_awaken' ||
        sk === 'horse_rear_slam' ||
        sk === 'lubu_apocalypse_rings' ||
        sk === 'lubu_gold_trifan' ||
        sk === 'lubu_whistle_hare' ||
        sk === 'xiahoudun_vengeance'
      ) {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 8);
        if (sk === 'horse_rear_slam') this.mountRearAmt = Math.min(1, ratio * 1.15);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-aoe`,
          x: this.pos.x,
          z: this.pos.z,
          radius: this.activeSkillRadius,
          progress: ratio,
          colorHex: teleCol,
          nameZh: this.activeSkillNameZh,
          flashKind: this.activeFlashKind,
          overheadY: sk === 'lubu_apocalypse_rings' || sk === 'lubu_gold_trifan' ? this.pos.y : undefined,
        });
      } else if (sk === 'cavalry_charge' || sk === 'lubu_fire_stampede') {
        // Warhorse paws & locks direction toward rider before blistering gallop charge!
        this.turnToward(liveTarget.x, liveTarget.z, dt, 10);
        this.skillTargetPos.copy(liveTarget);
        this.mountRearAmt = Math.sin(ratio * Math.PI) * 0.55;
      } else if (sk === 'sky_breaker') {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 10);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-aoe`,
          x: liveTarget.x,
          z: liveTarget.z,
          radius: this.activeSkillRadius * 0.72,
          progress: ratio,
          colorHex: teleCol,
          nameZh: this.activeSkillNameZh,
          flashKind: this.activeFlashKind,
        });
      } else if (sk === 'earth_triple') {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 9);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-aoe`,
          x: this.pos.x + Math.sin(this.facing) * 2.2,
          z: this.pos.z + Math.cos(this.facing) * 2.2,
          radius: this.activeSkillRadius,
          progress: ratio,
          colorHex: teleCol,
          nameZh: this.activeSkillNameZh,
          flashKind: this.activeFlashKind,
        });
      } else if (sk === 'lubu_crimson_eclipse') {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 5);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-eclipse`,
          x: this.pos.x,
          z: this.pos.z,
          radius: this.activeSkillRadius,
          progress: ratio,
          colorHex: teleCol,
          nameZh: this.activeSkillNameZh,
          flashKind: this.activeFlashKind,
          overheadY: this.pos.y + 1.6,
        });
      } else if (
        sk === 'lubu_heaven_split' ||
        sk === 'huaxiong_ember_cleave' ||
        sk === 'lubu_soul_rend' ||
        sk === 'huaxiong_axe_wall' ||
        sk === 'huaxiong_tiger_slaughter'
      ) {
        // Lane-cleaves lock the lane early (so the sidestep is the answer), whirls track a touch longer.
        const trackRate = sk === 'huaxiong_tiger_slaughter' ? 6 : sk === 'lubu_heaven_split' ? 7 : 9;
        this.turnToward(liveTarget.x, liveTarget.z, dt, trackRate);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-lane`,
          x: this.pos.x + Math.sin(this.facing) * 2.6,
          z: this.pos.z + Math.cos(this.facing) * 2.6,
          radius: this.activeSkillRadius * 0.8,
          progress: ratio,
          colorHex: teleCol,
          nameZh: this.activeSkillNameZh,
          flashKind: this.activeFlashKind,
        });
      } else if (sk === 'lubu_flame_impale' || sk === 'xuchu_shoulder_ram') {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 11);
        this.skillTargetPos.copy(liveTarget);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-lunge`,
          x: this.pos.x + Math.sin(this.facing) * 3.8,
          z: this.pos.z + Math.cos(this.facing) * 3.8,
          radius: this.activeSkillRadius * 0.85,
          progress: ratio,
          colorHex: teleCol,
          nameZh: this.activeSkillNameZh,
          flashKind: this.activeFlashKind,
        });
      } else if (sk === 'drag_slash') {
        // Classic Guan Yu step-back dragging blade pose!
        this.turnToward(liveTarget.x, liveTarget.z, dt, 8);
        const backX = -Math.sin(this.facing);
        const backZ = -Math.cos(this.facing);
        this.pos.x += backX * 2.1 * dt;
        this.pos.z += backZ * 2.1 * dt;
      } else {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 9);
      }

      if (this.stateTimer <= 0) {
        this.state = 'skill_active';
        this.stateTimer = this.skillDuration;
        this.skillElapsed = 0;
        this.skillTickCount = 0;
        this.skillStartPos.copy(this.pos);
      }
      return;
    }

    // SKILL ACTIVE PHASE!
    this.skillElapsed += dt;
    this.stateTimer -= dt;
    const u = THREE.MathUtils.clamp(this.skillElapsed / Math.max(0.1, this.skillDuration), 0, 1);
    const fx = Math.sin(this.facing);
    const fz = Math.cos(this.facing);

    if (sk === 'leap_slam') {
      // Parabolic skyward vault (0..0.72) -> earth-shattering slam impact at u=0.72 -> knee drop!
      if (u < 0.72) {
        const airU = u / 0.72;
        this.pos.x = THREE.MathUtils.lerp(this.skillStartPos.x, this.skillTargetPos.x, airU);
        this.pos.z = THREE.MathUtils.lerp(this.skillStartPos.z, this.skillTargetPos.z, airU);
        const peak = this.profile.id === 'lubu' ? 3.55 : 2.75;
        this.jumpY = Math.sin(airU * Math.PI) * peak;
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-slam`,
          x: this.skillTargetPos.x,
          z: this.skillTargetPos.z,
          radius: this.activeSkillRadius,
          progress: 1.0,
          colorHex: this.activeSkillColor,
          nameZh: this.activeSkillNameZh,
        });
      } else {
        this.jumpY = 0;
        if (this.skillTickCount === 0) {
          this.skillTickCount = 1;
          this.onSkillEffect?.({
            hero: this,
            skillId: 'leap_slam',
            nameZh: this.activeSkillNameZh,
            origin: this.pos.clone(),
            dirX: fx,
            dirZ: fz,
            radius: this.activeSkillRadius,
            damage: baseDmg + 8,
            colorHex: this.activeSkillColor,
            unblockable: true,
          });
        }
      }
    } else if (sk === 'cyclone') {
      // Blazing 720-degree horizontal halberd/spear hurricane!
      const totalRot = this.profile.id === 'lubu' && this.bossPhase >= 3 ? Math.PI * 6 : Math.PI * 4;
      this.spinYaw = u * totalRot;
      const dx = liveTarget.x - this.pos.x;
      const dz = liveTarget.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      if (d > 1.6) {
        this.pos.x += (dx / d) * 3.1 * dt;
        this.pos.z += (dz / d) * 3.1 * dt;
      }
      const wantTicks = u > 0.7 ? 3 : u > 0.36 ? 2 : u > 0.08 ? 1 : 0;
      while (this.skillTickCount < wantTicks) {
        this.skillTickCount++;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'cyclone',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone(),
          dirX: fx,
          dirZ: fz,
          radius: this.activeSkillRadius,
          damage: Math.round(baseDmg * 0.62),
          colorHex: this.activeSkillColor,
          unblockable: false,
          isHigh: true, // Can crouch-duck [Shift] underneath!
        });
      }
    } else if (sk === 'crescent_wave') {
      if (u < 0.35) {
        this.pos.x += fx * 4.2 * dt;
        this.pos.z += fz * 4.2 * dt;
      }
      if (this.skillTickCount === 0 && u >= 0.28) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'crescent_wave',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.1, 0, fz * 1.1)),
          dirX: fx,
          dirZ: fz,
          radius: this.activeSkillRadius,
          damage: baseDmg,
          colorHex: this.activeSkillColor,
          waveCount: this.profile.id === 'lubu' && this.bossPhase >= 3 ? 3 : 1,
          unblockable: true,
        });
      }
    } else if (sk === 'drag_slash') {
      // Explosive pivot lunge + emerald vertical wave!
      this.spinYaw = Math.sin(u * Math.PI) * 0.9;
      if (u < 0.52) {
        this.pos.x += fx * 9.8 * dt;
        this.pos.z += fz * 9.8 * dt;
      }
      if (this.skillTickCount === 0 && u >= 0.32) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'drag_slash',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.4, 0, fz * 1.4)),
          dirX: fx,
          dirZ: fz,
          radius: this.activeSkillRadius,
          damage: baseDmg + 6,
          colorHex: this.activeSkillColor,
          waveCount: 1,
          unblockable: true,
        });
      }
    } else if (sk === 'thunder_roar' || sk === 'musou_awaken') {
      this.jumpY = sk === 'musou_awaken' ? Math.sin(Math.min(1, u * 2.2) * Math.PI) * 0.45 : 0;
      if (this.skillTickCount === 0 && u >= 0.16) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: sk,
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone(),
          dirX: fx,
          dirZ: fz,
          radius: this.activeSkillRadius,
          damage: sk === 'musou_awaken' ? 18 : baseDmg,
          colorHex: this.activeSkillColor,
          unblockable: true,
        });
      }
    } else if (sk === 'dragon_dash') {
      // Zhao Yun / Ma Chao / Wen Chou lightning-fast piercing spiral charge!
      const dashSpd = this.isMounted ? 18.5 : 16.5;
      this.pos.x += fx * dashSpd * dt;
      this.pos.z += fz * dashSpd * dt;
      this.curSpeed = dashSpd;
      this.spinYaw = this.isMounted ? 0 : u * Math.PI * 2;
      if (this.skillTickCount === 0 && u >= 0.12) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'dragon_dash',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.2, 0, fz * 1.2)),
          dirX: fx,
          dirZ: fz,
          radius: 3.8,
          damage: baseDmg,
          colorHex: this.activeSkillColor,
          waveCount: 1,
          unblockable: false,
        });
      }
    } else if (sk === 'cavalry_charge') {
      // Blistering mounted sweeping pass (Red Hare / Yushizi / Wuzhui / Jueying!) — cleaves infantry & challenges player!
      this.mountRearAmt = 0;
      const chargeSpd = this.profile.id === 'lubu' ? 17.8 : 15.6;
      // Gently bend toward target in first 35%, then commit cleanly past the flank!
      if (u < 0.35) this.turnToward(liveTarget.x, liveTarget.z, dt, 2.8);
      const cfx = Math.sin(this.facing);
      const cfz = Math.cos(this.facing);
      this.pos.x += cfx * chargeSpd * dt;
      this.pos.z += cfz * chargeSpd * dt;
      this.curSpeed = chargeSpd;
      // Trigger two sweeping pass pulses so sweeping cavalry feels menacing & cleaves soldiers!
      const tickIdx = Math.floor(u * 3);
      if (tickIdx > this.skillTickCount && u < 0.88) {
        this.skillTickCount = tickIdx;
        this.onCleaveSoldiers?.(this.side, this.pos.clone().add(new THREE.Vector3(cfx * 1.6, 0.8, cfz * 1.6)), 3.6, 95);
        this.onSkillEffect?.({
          hero: this,
          skillId: 'cavalry_charge',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(cfx * 1.6, 0.9, cfz * 1.6)),
          dirX: cfx,
          dirZ: cfz,
          radius: 4.1,
          damage: baseDmg + 5,
          colorHex: this.activeSkillColor,
          waveCount: 1,
          unblockable: false,
        });
      }
    } else if (sk === 'horse_rear_slam') {
      // Warhorse hangs upright then SLAMS hooves into earth with radial shockwave!
      this.mountRearAmt = u < 0.36 ? 1.0 - u * 0.4 : Math.max(0, 1 - (u - 0.36) * 4.5);
      this.curSpeed = 0;
      if (this.skillTickCount === 0 && u >= 0.42) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'horse_rear_slam',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.4, 0, fz * 1.4)),
          dirX: fx,
          dirZ: fz,
          radius: this.activeSkillRadius,
          damage: baseDmg + 4,
          colorHex: this.activeSkillColor,
          unblockable: true,
        });
      }
    } else if (sk === 'flurry_thrust') {
      // Rapid 5-hit advancing spear/halberd barrage!
      this.turnToward(liveTarget.x, liveTarget.z, dt, 6.5);
      const adv = this.isMounted ? 8.2 : 5.2;
      this.pos.x += Math.sin(this.facing) * adv * dt;
      this.pos.z += Math.cos(this.facing) * adv * dt;
      this.curSpeed = adv;
      const stepHit = Math.floor(u * 5) + 1;
      if (stepHit > this.skillTickCount && stepHit <= 5) {
        this.skillTickCount = stepHit;
        const nfx = Math.sin(this.facing);
        const nfz = Math.cos(this.facing);
        this.onSkillEffect?.({
          hero: this,
          skillId: 'flurry_thrust',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(nfx * 2.1, 1.1, nfz * 2.1)),
          dirX: nfx,
          dirZ: nfz,
          radius: 3.1,
          damage: Math.round(baseDmg * 0.42),
          colorHex: this.activeSkillColor,
          waveCount: stepHit === 5 ? 1 : 0,
          unblockable: false,
        });
      }
    } else if (sk === 'sky_breaker') {
      // Soaring back-flip / forward vault discharging twin X-shaped crescent waves!
      this.turnToward(liveTarget.x, liveTarget.z, dt, 5.5);
      const peak = this.isMounted ? 1.8 : 3.2;
      this.jumpY = Math.sin(u * Math.PI) * peak;
      this.pos.x += fx * 6.5 * dt;
      this.pos.z += fz * 6.5 * dt;
      if (this.skillTickCount === 0 && u >= 0.44) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'sky_breaker',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.4, 1.2, fz * 1.4)),
          dirX: fx,
          dirZ: fz,
          radius: this.activeSkillRadius,
          damage: baseDmg + 8,
          colorHex: this.activeSkillColor,
          waveCount: this.profile.id === 'lubu' ? 3 : 2,
          unblockable: true,
        });
      }
    } else if (sk === 'earth_triple') {
      // Xu Chu / Hua Xiong / Zhang Fei relentless 3-slam advancing earth-shatter chain!
      this.turnToward(liveTarget.x, liveTarget.z, dt, 5.2);
      const localU = (u * 3) % 1;
      this.jumpY = Math.sin(localU * Math.PI) * 0.95;
      const slamNum = Math.floor(u * 3) + 1;
      if (localU < 0.55) {
        this.pos.x += Math.sin(this.facing) * 6.4 * dt;
        this.pos.z += Math.cos(this.facing) * 6.4 * dt;
      }
      if (slamNum > this.skillTickCount && localU >= 0.52 && slamNum <= 3) {
        this.skillTickCount = slamNum;
        const nfx = Math.sin(this.facing);
        const nfz = Math.cos(this.facing);
        this.onSkillEffect?.({
          hero: this,
          skillId: 'earth_triple',
          nameZh: `${this.activeSkillNameZh} · ${slamNum}段`,
          origin: this.pos.clone().add(new THREE.Vector3(nfx * 2.0, 0, nfz * 2.0)),
          dirX: nfx,
          dirZ: nfz,
          radius: this.activeSkillRadius + (slamNum === 3 ? 1.4 : 0),
          damage: Math.round(baseDmg * (slamNum === 3 ? 1.15 : 0.72)),
          colorHex: this.activeSkillColor,
          unblockable: true,
        });
      }
    } else if (sk === 'flash_blink') {
      // Zhang Liao's Xiaoyaojin lightning zig-zag 3-dash flank slash with crackling chain arcs & ghosts!
      const segIdx = Math.min(2, Math.floor(u * 3));
      const sideSign = segIdx === 1 ? -1 : 1;
      const toAng = Math.atan2(liveTarget.x - this.pos.x, liveTarget.z - this.pos.z);
      const dashAng = segIdx === 2 ? toAng : toAng + sideSign * 0.62;
      const dSpd = this.isMounted ? 18.2 : 16.5;
      this.pos.x += Math.sin(dashAng) * dSpd * dt;
      this.pos.z += Math.cos(dashAng) * dSpd * dt;
      this.curSpeed = dSpd;
      this.turnToward(liveTarget.x, liveTarget.z, dt, 14);
      if (segIdx + 1 > this.skillTickCount && (u * 3) % 1 >= 0.42) {
        const prev = this.prevBlinkPos.clone();
        this.prevBlinkPos.copy(this.pos);
        this.skillTickCount = segIdx + 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'flash_blink',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(Math.sin(this.facing) * 1.4, 1.0, Math.cos(this.facing) * 1.4)),
          prevOrigin: prev.add(new THREE.Vector3(0, 1.15, 0)),
          dirX: Math.sin(this.facing),
          dirZ: Math.cos(this.facing),
          radius: 3.7,
          damage: Math.round(baseDmg * 0.62),
          colorHex: this.activeSkillColor,
          waveCount: segIdx === 2 ? 1 : 0,
          stepIndex: segIdx,
          unblockable: false,
        });
      }
    } else if (sk === 'lubu_fire_stampede') {
      // Phase 1 mounted boomerang fire stampede: outbound blaze (0..0.44), sharp drift (0.44..0.58), return kill pass!
      this.mountRearAmt = 0;
      if (u < 0.44) {
        if (u < 0.16) this.turnToward(liveTarget.x, liveTarget.z, dt, 3.6);
        const spd = 20.5;
        this.pos.x += Math.sin(this.facing) * spd * dt;
        this.pos.z += Math.cos(this.facing) * spd * dt;
        this.curSpeed = spd;
      } else if (u < 0.58) {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 15.0);
        this.mountRearAmt = 0.42;
        this.curSpeed = 6.5;
      } else {
        if (u < 0.68) this.turnToward(liveTarget.x, liveTarget.z, dt, 4.2);
        const spd = 22.0;
        this.pos.x += Math.sin(this.facing) * spd * dt;
        this.pos.z += Math.cos(this.facing) * spd * dt;
        this.curSpeed = spd;
      }
      const wantTick = Math.floor(u * 6);
      if (wantTick > this.skillTickCount && wantTick <= 5) {
        this.skillTickCount = wantTick;
        const cfx = Math.sin(this.facing);
        const cfz = Math.cos(this.facing);
        this.onSkillEffect?.({
          hero: this,
          skillId: 'lubu_fire_stampede',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone(),
          dirX: cfx,
          dirZ: cfz,
          radius: 4.3,
          damage: Math.round(baseDmg * 0.85),
          colorHex: 0xff3414,
          unblockable: true,
          igniteTrail: true,
          stepIndex: wantTick,
        });
      }
    } else if (sk === 'lubu_bow_volley') {
      // Iconic historical Lu Bu archery (`辕门射戟`): fires 3 flaming heavy arrows in rapid burst!
      this.turnToward(liveTarget.x, liveTarget.z, dt, 12);
      const wantShot = u >= 0.72 ? 3 : u >= 0.42 ? 2 : u >= 0.12 ? 1 : 0;
      while (this.skillTickCount < wantShot) {
        this.skillTickCount++;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'lubu_bow_volley',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(Math.sin(this.facing) * 1.1, 0, Math.cos(this.facing) * 1.1)),
          dirX: Math.sin(this.facing),
          dirZ: Math.cos(this.facing),
          radius: 2.2,
          damage: Math.round(baseDmg * 0.68),
          colorHex: 0xff5a18,
          stepIndex: this.skillTickCount,
          unblockable: false,
        });
      }
    } else if (sk === 'lubu_dismount_meteor') {
      // Dramatic Phase 1->2 transition: Red Hare vaults sky-high, slams ground -> 3D spikes -> dismounts!
      if (u < 0.62) {
        const airU = u / 0.62;
        this.pos.x = THREE.MathUtils.lerp(this.skillStartPos.x, this.skillTargetPos.x, airU);
        this.pos.z = THREE.MathUtils.lerp(this.skillStartPos.z, this.skillTargetPos.z, airU);
        this.jumpY = Math.sin(airU * Math.PI) * 4.6;
        this.mountRearAmt = Math.sin(airU * Math.PI) * 0.85;
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-slam`,
          x: this.skillTargetPos.x,
          z: this.skillTargetPos.z,
          radius: this.activeSkillRadius,
          progress: 1.0,
          colorHex: 0xff2b16,
          nameZh: this.activeSkillNameZh,
          flashKind: 'red',
        });
      } else {
        this.jumpY = 0;
        this.mountRearAmt = 0;
        if (this.skillTickCount === 0) {
          this.skillTickCount = 1;
          if (this.isMounted) this.forceDismount(false);
          this.onSkillEffect?.({
            hero: this,
            skillId: 'lubu_dismount_meteor',
            nameZh: this.activeSkillNameZh,
            origin: this.pos.clone(),
            dirX: fx,
            dirZ: fz,
            radius: this.activeSkillRadius,
            damage: baseDmg + 12,
            colorHex: 0xff2b14,
            unblockable: true,
          });
        }
      }
    } else if (sk === 'lubu_halberd_triad') {
      // Rhythmic 3-beat快慢刀 (Beat 1: 0.16, Beat 2: 0.44, DELAYED heavy Beat 3: 0.84) — WHITE parryable!
      this.turnToward(liveTarget.x, liveTarget.z, dt, 9.5);
      const stepSpd = u < 0.22 || (u > 0.36 && u < 0.50) || (u > 0.76 && u < 0.90) ? 9.8 : 1.8;
      this.pos.x += Math.sin(this.facing) * stepSpd * dt;
      this.pos.z += Math.cos(this.facing) * stepSpd * dt;
      this.jumpY = u > 0.66 && u < 0.88 ? Math.sin(((u - 0.66) / 0.22) * Math.PI) * 1.15 : 0;
      const beats = [0.16, 0.44, 0.84];
      for (let b = this.skillTickCount; b < beats.length; b++) {
        if (u >= beats[b]) {
          this.skillTickCount = b + 1;
          const nfx = Math.sin(this.facing);
          const nfz = Math.cos(this.facing);
          this.onSkillEffect?.({
            hero: this,
            skillId: 'lubu_halberd_triad',
            nameZh: `${this.activeSkillNameZh} · ${b + 1}式`,
            origin: this.pos.clone().add(new THREE.Vector3(nfx * 1.8, 1.1, nfz * 1.8)),
            dirX: nfx,
            dirZ: nfz,
            radius: b === 2 ? 5.2 : 4.2,
            damage: Math.round(baseDmg * (b === 2 ? 1.25 : 0.72)),
            colorHex: this.flameBuffTimer > 0 ? 0xff4514 : 0xff2e18,
            stepIndex: b,
            unblockable: false,
          });
        }
      }
    } else if (sk === 'lubu_heaven_split') {
      // Two-handed overhead cleave: a short step-in, then the halberd bites the ground.
      const spd = u < 0.45 ? 7.6 : 0.6;
      this.pos.x += fx * spd * dt;
      this.pos.z += fz * spd * dt;
      this.curSpeed = spd;
      if (this.skillTickCount === 0 && u >= 0.34) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'lubu_heaven_split',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 2.4, 0, fz * 2.4)),
          dirX: fx,
          dirZ: fz,
          radius: this.activeSkillRadius,
          damage: baseDmg + 14,
          colorHex: 0xff2a14,
          unblockable: false,
        });
      }
    } else if (sk === 'lubu_soul_rend') {
      // Three chasing crescents: lock only the first lane, later waves curve toward the player.
      this.turnToward(liveTarget.x, liveTarget.z, dt, 3.4);
      const beats = [0.16, 0.44, 0.72];
      for (let b = this.skillTickCount; b < beats.length; b++) {
        if (u >= beats[b]) {
          this.skillTickCount = b + 1;
          const chase = b === 0 ? 0 : b === 1 ? 0.22 : -0.2;
          const ang = Math.atan2(liveTarget.x - this.pos.x, liveTarget.z - this.pos.z) + chase;
          this.onSkillEffect?.({
            hero: this,
            skillId: 'lubu_soul_rend',
            nameZh: `${this.activeSkillNameZh} · ${b + 1}道`,
            origin: this.pos.clone().add(new THREE.Vector3(Math.sin(ang) * 1.6, 1.0, Math.cos(ang) * 1.6)),
            dirX: Math.sin(ang),
            dirZ: Math.cos(ang),
            radius: 4.4,
            damage: Math.round(baseDmg * (b === 2 ? 1.15 : 0.72)),
            colorHex: 0xff3a12,
            waveCount: 1,
            stepIndex: b,
            unblockable: b === 2,
          });
        }
      }
    } else if (sk === 'lubu_crimson_eclipse') {
      // Black-red sun: hovers, then five staged ground detonations sweep outward from the caster.
      this.turnToward(liveTarget.x, liveTarget.z, dt, 4.5);
      this.jumpY = Math.sin(Math.min(1, u * 1.15) * Math.PI) * 0.55;
      const beats = [0.18, 0.34, 0.50, 0.66, 0.84];
      for (let b = this.skillTickCount; b < beats.length; b++) {
        if (u >= beats[b]) {
          this.skillTickCount = b + 1;
          const ang = (b / beats.length) * Math.PI * 2 + this.facing;
          const ringR = 1.8 + b * 1.15;
          this.onSkillEffect?.({
            hero: this,
            skillId: 'lubu_crimson_eclipse',
            nameZh: `${this.activeSkillNameZh} · ${b + 1}爆`,
            origin: this.pos.clone().add(new THREE.Vector3(Math.sin(ang) * ringR, 0.1, Math.cos(ang) * ringR)),
            dirX: Math.sin(ang),
            dirZ: Math.cos(ang),
            radius: 3.9,
            damage: Math.round(baseDmg * 0.82),
            colorHex: 0xff3b0e,
            stepIndex: b,
            unblockable: true,
          });
        }
      }
    } else if (sk === 'huaxiong_axe_wall') {
      // Three rooted chops, each one wider than the last: 斧墙 presses forward.
      this.turnToward(liveTarget.x, liveTarget.z, dt, 8.5);
      const spd = u < 0.9 ? 3.4 : 0.4;
      this.pos.x += fx * spd * dt;
      this.pos.z += fz * spd * dt;
      const beats = [0.16, 0.44, 0.74];
      for (let b = this.skillTickCount; b < beats.length; b++) {
        if (u >= beats[b]) {
          this.skillTickCount = b + 1;
          this.onSkillEffect?.({
            hero: this,
            skillId: 'huaxiong_axe_wall',
            nameZh: `${this.activeSkillNameZh} · ${b + 1}劈`,
            origin: this.pos.clone().add(new THREE.Vector3(fx * (1.6 + b * 0.5), 1.0, fz * (1.6 + b * 0.5))),
            dirX: fx,
            dirZ: fz,
            radius: 3.8 + b * 0.7,
            damage: Math.round(baseDmg * (b === 2 ? 1.2 : 0.7)),
            colorHex: 0xff6a24,
            stepIndex: b,
            unblockable: false,
          });
        }
      }
    } else if (sk === 'huaxiong_ember_cleave') {
      // Ember charge then a fan of burning ground in front of the axe.
      this.turnToward(liveTarget.x, liveTarget.z, dt, 7);
      if (this.skillTickCount === 0 && u >= 0.26) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'huaxiong_ember_cleave',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.8, 0, fz * 1.8)),
          dirX: fx,
          dirZ: fz,
          radius: 5.2,
          damage: baseDmg + 10,
          colorHex: 0xff4a18,
          waveCount: 3,
          unblockable: true,
          igniteTrail: true,
        });
      }
    } else if (sk === 'huaxiong_tiger_slaughter') {
      // Whirlwind reaper: 4 orbiting slashes while the body spins, then a final wide reap.
      const totalRot = Math.PI * 5;
      this.spinYaw = u * totalRot;
      const ang = Math.atan2(liveTarget.x - this.pos.x, liveTarget.z - this.pos.z);
      this.pos.x += Math.sin(ang) * 2.6 * dt;
      this.pos.z += Math.cos(ang) * 2.6 * dt;
      const beats = [0.14, 0.34, 0.54, 0.74, 0.9];
      for (let b = this.skillTickCount; b < beats.length; b++) {
        if (u >= beats[b]) {
          this.skillTickCount = b + 1;
          const sAng = ang + b * 1.25;
          this.onSkillEffect?.({
            hero: this,
            skillId: 'huaxiong_tiger_slaughter',
            nameZh: b === beats.length - 1 ? `${this.activeSkillNameZh} · 终式` : `${this.activeSkillNameZh} · ${b + 1}旋`,
            origin: this.pos.clone(),
            dirX: Math.sin(sAng),
            dirZ: Math.cos(sAng),
            radius: b === beats.length - 1 ? this.activeSkillRadius : 4.2,
            damage: Math.round(baseDmg * (b === beats.length - 1 ? 1.3 : 0.6)),
            colorHex: 0xff7a2e,
            stepIndex: b,
            unblockable: false,
            isHigh: b !== beats.length - 1,
          });
        }
      }
    } else if (sk === 'lubu_flame_impale') {
      // Blazing spiral crimson thrust — completing it ignites Lu Bu's Demon Flame Halberd for 18s!
      const spd = u < 0.62 ? 21.5 : 2.5;
      this.pos.x += fx * spd * dt;
      this.pos.z += fz * spd * dt;
      this.curSpeed = spd;
      if (this.skillTickCount === 0 && u >= 0.28) {
        this.skillTickCount = 1;
        this.flameBuffTimer = Math.max(this.flameBuffTimer, 18.0);
        this.onSkillEffect?.({
          hero: this,
          skillId: 'lubu_flame_impale',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 2.1, 0.9, fz * 2.1)),
          dirX: fx,
          dirZ: fz,
          radius: 4.4,
          damage: baseDmg + 10,
          colorHex: 0xff2c10,
          unblockable: true,
          igniteTrail: true,
        });
      }
    } else if (sk === 'lubu_gold_trifan') {
      // Gold interruptible -> unleashes 3 colossal diverging crimson-gold crescent waves!
      this.turnToward(liveTarget.x, liveTarget.z, dt, 6);
      if (this.skillTickCount === 0 && u >= 0.24) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'lubu_gold_trifan',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.5, 0, fz * 1.5)),
          dirX: fx,
          dirZ: fz,
          radius: 5.5,
          damage: baseDmg + 8,
          colorHex: 0xff3b14,
          waveCount: this.bossPhase >= 3 ? 5 : 3,
          unblockable: true,
        });
      }
    } else if (sk === 'lubu_whistle_hare') {
      // Summons blazing spectral Red Hare charging straight down player's lane!
      this.turnToward(liveTarget.x, liveTarget.z, dt, 8);
      if (this.skillTickCount === 0 && u >= 0.25) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'lubu_whistle_hare',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(-fx * 5.0, 0, -fz * 5.0)),
          dirX: fx,
          dirZ: fz,
          radius: 4.5,
          damage: baseDmg + 12,
          colorHex: 0xff2e14,
          unblockable: true,
        });
      }
    } else if (sk === 'lubu_wushuang_flurry') {
      // Phase 3 signature: 4 blink-step diagonal cross slashes + giant flying X-shaped crimson-ink wave!
      const stepIdx = Math.min(4, Math.floor(u * 5));
      const toAng = Math.atan2(liveTarget.x - this.pos.x, liveTarget.z - this.pos.z);
      const zig = stepIdx < 4 ? (stepIdx % 2 === 0 ? 0.45 : -0.45) : 0;
      const spd = stepIdx < 4 ? 14.5 : 4.2;
      this.pos.x += Math.sin(toAng + zig) * spd * dt;
      this.pos.z += Math.cos(toAng + zig) * spd * dt;
      this.turnToward(liveTarget.x, liveTarget.z, dt, 15);
      if (stepIdx === 4) {
        this.jumpY = Math.sin(((u * 5) % 1) * Math.PI) * 1.85;
      }
      if (stepIdx + 1 > this.skillTickCount && (u * 5) % 1 >= 0.40) {
        const prev = this.prevBlinkPos.clone();
        this.prevBlinkPos.copy(this.pos);
        this.skillTickCount = stepIdx + 1;
        const nfx = Math.sin(this.facing);
        const nfz = Math.cos(this.facing);
        const isFinale = stepIdx === 4;
        this.unblockable = isFinale;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'lubu_wushuang_flurry',
          nameZh: isFinale ? '无双乱舞 · 十字灭斩' : this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(nfx * 1.6, 1.15, nfz * 1.6)),
          prevOrigin: prev.add(new THREE.Vector3(0, 1.2, 0)),
          dirX: nfx,
          dirZ: nfz,
          radius: isFinale ? 5.6 : 4.2,
          damage: Math.round(baseDmg * (isFinale ? 1.3 : 0.56)),
          colorHex: 0xff2212,
          stepIndex: stepIdx,
          crossWave: isFinale,
          unblockable: isFinale,
        });
      }
    } else if (sk === 'lubu_apocalypse_rings') {
      // Phase 3 ultimate: hovering red-gold head rings pulse out 3 successive expanding molten shockwaves!
      this.turnToward(liveTarget.x, liveTarget.z, dt, 4);
      this.onSkillTelegraph?.({
        key: `hero-${this.profile.id}-apoc`,
        x: this.pos.x,
        z: this.pos.z,
        radius: 4.5,
        progress: 1.0,
        colorHex: 0xffcc33,
        nameZh: this.activeSkillNameZh,
        flashKind: 'gold',
        overheadY: this.pos.y,
      });
      const wantRing = u >= 0.72 ? 3 : u >= 0.38 ? 2 : u >= 0.06 ? 1 : 0;
      while (this.skillTickCount < wantRing) {
        this.skillTickCount++;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'lubu_apocalypse_rings',
          nameZh: `${this.activeSkillNameZh} · 第${this.skillTickCount}环`,
          origin: this.pos.clone(),
          dirX: fx,
          dirZ: fz,
          radius: 19.0,
          damage: Math.round(baseDmg * 0.92),
          colorHex: this.skillTickCount === 3 ? 0xff1e0e : 0xff4c18,
          stepIndex: this.skillTickCount,
          unblockable: true,
        });
      }
    } else if (sk === 'xuchu_shoulder_ram') {
      // Xu Chu armored Iron Mountain body-check (铁山靠) — stops cleanly at clash distance instead of telescoping inside rider!
      const distToT = Math.hypot(liveTarget.x - this.pos.x, liveTarget.z - this.pos.z);
      const spd = u < 0.65 ? (distToT > 2.25 ? 16.5 : distToT > 1.75 ? 4.5 : 0.0) : 1.8;
      this.pos.x += fx * spd * dt;
      this.pos.z += fz * spd * dt;
      this.curSpeed = spd;
      if (this.skillTickCount === 0 && u >= 0.34) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'xuchu_shoulder_ram',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.4, 0.8, fz * 1.4)),
          dirX: fx,
          dirZ: fz,
          radius: 4.5,
          damage: baseDmg + 8,
          colorHex: 0xff9a24,
          unblockable: true,
        });
      }
    } else if (sk === 'xiahoudun_vengeance') {
      // Xiahou Dun furious azure-steel horizontal guillotine counter slash!
      this.spinYaw = Math.sin(u * Math.PI) * 1.15;
      if (u < 0.45) {
        this.pos.x += fx * 11.2 * dt;
        this.pos.z += fz * 11.2 * dt;
      }
      if (this.skillTickCount === 0 && u >= 0.25) {
        this.skillTickCount = 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'xiahoudun_vengeance',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(fx * 1.9, 1.1, fz * 1.9)),
          dirX: fx,
          dirZ: fz,
          radius: 5.4,
          damage: Math.round(baseDmg * (this.vengeanceTriggered ? 1.42 : 1.08)),
          colorHex: 0x4ca2ff,
          waveCount: 1,
          unblockable: true,
        });
      }
    }

    if (this.stateTimer <= 0) {
      this.activeSkill = null;
      this.unblockable = false;
      this.jumpY = 0;
      this.spinYaw = 0;
      this.mountRearAmt = 0;
      this.state = 'recover';
      this.stateTimer = sk === 'musou_awaken' ? 0.32 : this.profile.id === 'lubu' ? 0.46 : 0.56;
      this.intentZh = '绝技收招破绽 · 乘隙重击！';
      this.intentEn = 'SKILL RECOVERY — PUNISH!';
    }
  }

  private turnToward(tx: number, tz: number, dt: number, rate: number): void {
    const want = Math.atan2(tx - this.pos.x, tz - this.pos.z);
    let diff = want - this.facing;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facing += diff * Math.min(1, dt * rate);
  }

  private stepDuelBrain(
    dt: number,
    p: PlayerBladeObservation,
    dist: number,
    setMove: (gx: number, gz: number, sp: number) => void
  ): void {
    this.stateTimer -= dt;
    // Authentic tight fencing measure (Mensur) so player & enemy blades physically meet in midair!
    const idealDist = Math.min(2.35, this.rig.weapon.spec.bladeLength * 0.68 + 0.92);
    this.turnToward(p.pos.x, p.pos.z, dt, this.state === 'strike' ? 3.2 : 8.5);

    if (this.state === 'broken') {
      if (this.stateTimer <= 0) {
        this.fortitude = this.maxFortitude * 0.72;
        this.state = 'guard_probe';
        this.stateTimer = 0.6;
        this.intentZh = '重整架势 · 外功恢复';
        this.intentEn = 'RECOVERING GUARD';
      }
      return;
    }

    if (this.state === 'staggered') {
      if (this.stateTimer <= 0) {
        this.state = 'guard_probe';
        this.stateTimer = 0.55;
      }
      return;
    }

    if (this.state === 'parry_riposte') {
      if (this.stateTimer <= 0) {
        this.strikeDir = 'thrust';
        this.unblockable = false;
        this.hasStruckThisSwing = false;
        this.state = 'strike';
        this.stateTimer = 0.34;
        this.intentZh = '疾电反刺！立即格挡！';
        this.intentEn = 'RIPOSTE THRUST — PARRY!';
      }
      return;
    }

    if (this.state === 'guard_probe') {
      // V10.0 Readable 4-direction guard cadence (holds steady long enough to read & punish!)
      this.guardShiftTimer -= dt;
      if (this.guardShiftTimer <= 0) {
        const dirs: GuardDir[] = ['left', 'right', 'high', 'low'];
        if (this.lastStruckDir && Math.random() < 0.48 + this.profile.parrySkill * 0.22) {
          this.guardDir = this.lastStruckDir;
        } else {
          const mirrorDir: GuardDir =
            Math.abs(p.stanceX) > Math.abs(p.stanceY) + 0.12
              ? (p.stanceX < 0 ? 'left' : 'right')
              : (p.stanceY >= -0.05 ? 'high' : 'low');
          this.guardDir = Math.random() < 0.55 ? mirrorDir : dirs[Math.floor(Math.random() * dirs.length)];
        }
        this.guardShiftTimer = 1.05 + (1 - this.profile.parrySkill) * 0.75 + Math.random() * 0.45;
      }
      // Slow passive fortitude regen while circling purposefully
      this.fortitude = Math.min(this.maxFortitude, this.fortitude + dt * 5.2 * this.diffFortRegenMult);
      const isSwift = this.profile.id === 'lubu' || this.profile.id === 'zhangliao' || this.profile.id === 'zhaoyun' || this.profile.id === 'machao';
      const mountBonus = this.isMounted ? 1.0 : 0.0;
      const probeIdeal = idealDist + mountBonus;

      if (dist > probeIdeal + 0.55) {
        const chaseSpd = this.isMounted
          ? (this.profile.id === 'lubu' ? 13.8 : 11.8)
          : isSwift
            ? 6.65
            : 5.55;
        setMove(p.pos.x, p.pos.z, chaseSpd);
        this.intentZh = this.isMounted ? '策马疾驱 · 势不可挡！' : '疾步逼近 · 寻隙破招';
        this.intentEn = this.isMounted ? 'CAVALRY INTERCEPT!' : 'CLOSING MEASURE';
      } else {
        // Mounted generals sweep wide lateral orbits; foot generals duel briskly!
        const ang = Math.atan2(this.pos.z - p.pos.z, this.pos.x - p.pos.x) + this.orbitDir * (this.isMounted ? 0.92 : 0.72);
        const rad = dist < probeIdeal - 0.55 ? probeIdeal + 0.65 : probeIdeal + (this.isMounted ? 1.8 : 0);
        setMove(p.pos.x + Math.cos(ang) * rad, p.pos.z + Math.sin(ang) * rad, this.isMounted ? 8.8 : isSwift ? 3.85 : 3.15);
        this.intentZh =
          this.horizontalSpamHeat > 1.8
            ? '识破横扫习惯 · 准备格挡反击'
            : this.isMounted
              ? '控缰游走 · 蓄势掠斩'
              : '沉着试探 · 伺机出刃';
        this.intentEn =
          this.horizontalSpamHeat > 1.8
            ? 'READING YOUR HORIZONTAL SPAM'
            : 'PROBING YOUR GUARD';
      }

      const skillTriggerRange = this.isMounted ? 18.0 : 13.5;
      if (this.stateTimer <= 0 && dist < skillTriggerRange && this.skillCooldown <= 0) {
        const wantSkill =
          dist > probeIdeal + 1.5
            ? Math.random() < (this.profile.id === 'lubu' ? 0.78 : this.isBoss ? 0.62 : 0.56)
            : Math.random() < (this.profile.id === 'lubu' ? 0.58 : this.isBoss ? 0.50 : 0.44);
        if (wantSkill) {
          const midForced: HeroSkillId | undefined =
            this.isMounted && dist > 6.5
              ? 'cavalry_charge'
              : dist > probeIdeal + 2.2
                ? this.profile.id === 'lubu'
                  ? (Math.random() < 0.5 ? 'sky_breaker' : 'leap_slam')
                  : this.profile.id === 'zhangliao'
                    ? 'flash_blink'
                    : this.profile.id === 'zhaoyun' || this.profile.id === 'machao'
                      ? 'dragon_dash'
                      : 'crescent_wave'
                : undefined;
          this.startSignatureSkill(p.pos, midForced);
          return;
        }
      }

      if (this.stateTimer <= 0 && dist < probeIdeal + 1.25) {
        if (Math.random() < 0.42) this.orbitDir *= -1;
        this.strikeDir = this.pickSmartStrikeDir(p);
        const wantUnblockable = Math.random() < (this.isBoss ? 0.28 : 0.18);
        const wantFeint = !wantUnblockable && Math.random() < this.profile.feintChance;
        const isBossMelee = this.isBoss || this.profile.id === 'lubu' || this.profile.id === 'huaxiong';
        const speedMult = this.profile.id === 'lubu'
          ? (this.bossPhase >= 3 ? 0.66 : this.bossPhase >= 2 ? 0.74 : 0.80)
          : isBossMelee
            ? 0.80
            : isSwift
              ? 0.76
              : 0.88;
        // V10.3 「BOSS 普攻太单薄」: bosses now string 1-3 extra swings together instead of one poke +
        // a long recovery, so a fight is a conversation rather than a wait. The final swing of a chain
        // is still the telegraphed heavy (parry it and the whole chain collapses).
        // V10.4 「所有的精英和Boss都要更多普攻」: named elites/bosses chain 2–4 swings
        // (Lu Bu reaches 3–4 fully enraged) and ordinary officers still string 2 when aggressive.
        const isElite = this.isBoss || this.profile.id === 'lubu' || this.profile.id === 'huaxiong' ||
          this.profile.id === 'xiahoudun' || this.profile.id === 'xuchu' || this.profile.id === 'yanliang' ||
          this.profile.id === 'zhangliao' || this.profile.id === 'machao' || this.profile.id === 'taishici';
        const baseChain = this.profile.id === 'lubu'
          ? (this.bossPhase >= 3 ? 4 : this.bossPhase >= 2 ? 3 : 3)
          : isElite
            ? 3
            : isBossMelee
              ? 2
              : isSwift
                ? 2
                : this.profile.aggression > 0.9
                  ? 2
                  : 1;
        this.comboLeft = Math.random() < Math.min(0.96, this.profile.aggression + (isBossMelee ? 0.08 : 0)) ? baseChain : 0;

        if (wantUnblockable) {
          this.unblockable = true;
          this.state = 'unblockable_windup';
          this.windupDuration = 0.66 * speedMult + 0.12;
          this.stateTimer = this.windupDuration;
          this.intentZh = '【重劈蓄力】挥刃迎击 / [E] 盾反 / [Space] 闪避！';
          this.intentEn = 'CRUSHING HEAVY — ACTIVE PARRY / [E] BUCKLER!';
        } else if (wantFeint) {
          this.unblockable = false;
          this.state = 'feint';
          this.windupDuration = 0.34 * speedMult + 0.06;
          this.stateTimer = this.windupDuration;
          this.intentZh = `蓄势${dirLabelZh(this.strikeDir)}…`;
          this.intentEn = `WINDING ${this.strikeDir.toUpperCase()}…`;
        } else {
          this.unblockable = false;
          this.state = 'windup';
          this.windupDuration = Math.max(0.32, (0.50 - this.profile.aggression * 0.07) * speedMult);
          this.stateTimer = this.windupDuration;
          this.intentZh = `来招：${dirLabelZh(this.strikeDir)} — 迎刃弹反！`;
          this.intentEn = `INCOMING ${this.strikeDir.toUpperCase()} — PARRY!`;
        }
      }
      return;
    }

    if (this.state === 'feint') {
      // Snap mid-windup to the OPPOSITE side!
      if (this.stateTimer <= 0) {
        this.strikeDir = oppositeDir(this.strikeDir);
        this.state = 'windup';
        this.windupDuration = this.profile.id === 'lubu' || this.profile.id === 'zhangliao' ? 0.30 : 0.36;
        this.stateTimer = this.windupDuration;
        this.intentZh = `虚晃变招！转攻${dirLabelZh(this.strikeDir)}！`;
        this.intentEn = `FEINT! SWITCHED TO ${this.strikeDir.toUpperCase()}!`;
      }
      return;
    }

    if (this.state === 'windup' || this.state === 'unblockable_windup') {
      if (dist > idealDist * 0.78) setMove(p.pos.x, p.pos.z, this.isMounted ? 7.8 : 3.6);
      if (this.stateTimer <= 0) {
        this.state = 'strike';
        this.stateTimer = this.profile.id === 'lubu' || this.profile.id === 'zhangliao' ? 0.32 : 0.36;
        this.hasStruckThisSwing = false;
        this.closeDodgeTriggeredThisSwing = false;
      }
      return;
    }

    if (this.state === 'strike') {
      if (dist > 1.35) setMove(p.pos.x, p.pos.z, this.isMounted ? 11.2 : this.unblockable ? 6.6 : 5.1);
      if (!this.hasStruckThisSwing && this.stateTimer < 0.16 && this.stateTimer > 0.03) {
        const reach = Math.min(this.isMounted ? 3.9 : 3.05, this.rig.weapon.spec.bladeLength * 0.96 + (this.isMounted ? 1.55 : 1.12));
        if (dist <= reach) {
          this.hasStruckThisSwing = true;
          const baseDmg = this.profile.id === 'lubu'
            ? (this.unblockable ? 38 : 23)
            : this.isBoss
              ? (this.unblockable ? 32 : 20)
              : this.unblockable ? 26 : 16;
          this.onStrikePlayer?.({
            hero: this,
            damage: baseDmg,
            unblockable: this.unblockable,
            dir: this.strikeDir,
            fromPos: this.pos.clone(),
          });
        }
      }
      if (this.stateTimer <= 0) {
        if (this.comboLeft > 0 && dist < idealDist + (this.isMounted ? 2.8 : 1.9)) {
          this.comboLeft--;
          this.strikeDir = this.comboLeft === 0 && this.isBoss ? 'overhead' : oppositeDir(this.strikeDir);
          this.unblockable = this.comboLeft === 0 && this.profile.id === 'lubu' && this.bossPhase >= 2;
          this.state = this.unblockable ? 'unblockable_windup' : 'windup';
          this.windupDuration = this.unblockable ? 0.50 : this.profile.id === 'lubu' || this.profile.id === 'zhangliao' ? 0.28 : 0.34;
          this.stateTimer = this.windupDuration;
          this.intentZh = this.unblockable
            ? `【终结重劈】${dirLabelZh(this.strikeDir)}！`
            : `疾风连斩：${dirLabelZh(this.strikeDir)}！`;
          this.intentEn = `COMBO CHAIN: ${this.strikeDir.toUpperCase()}!`;
        } else {
          this.unblockable = false;
          this.state = 'recover';
          this.stateTimer = this.profile.id === 'lubu' ? 0.30 : this.profile.id === 'huaxiong' ? 0.34 : 0.44;
          this.intentZh = '收招破绽 · 乘隙反攻！';
          this.intentEn = 'RECOVERY OPENING!';
        }
      }
      return;
    }

    if (this.state === 'recover') {
      if (this.stateTimer <= 0) {
        this.state = 'guard_probe';
        this.stateTimer = this.profile.id === 'lubu' ? 0.30 : this.profile.id === 'huaxiong' ? 0.36 : 0.52 + (1 - this.profile.aggression) * 0.7;
      }
    }
  }

  private pickSmartStrikeDir(p: PlayerBladeObservation): StrikeDir {
    const r = Math.random();
    const bossMelee = this.isBoss || this.profile.id === 'lubu' || this.profile.id === 'huaxiong';
    // Bosses mix in more vertical/diagonal lines so the four-direction guard read (支柱 A) actually matters.
    if (r < (bossMelee ? 0.24 : 0.16)) return 'overhead';
    if (r < (bossMelee ? 0.44 : 0.30)) return 'thrust';
    // Strike away from where the player currently holds their blade!
    const atkRight = p.stanceX < 0;
    const atkHigh = p.stanceY < 0.1;
    if (atkHigh && atkRight) return 'high_right';
    if (atkHigh && !atkRight) return 'high_left';
    if (!atkHigh && atkRight) return 'low_right';
    return 'low_left';
  }

  private applyMartialPose(t: number, dt: number, p: PlayerBladeObservation): void {
    let tx = 0,
      ty = 0,
      rx = -0.35,
      ry = -0.15,
      rz = -0.18,
      ex = -0.58,
      lx = -0.35,
      ly = 0.35,
      lz = 0.24,
      lex = -0.52,
      kneeBend = 0;

    const glintMat = this.rig.telegraphGlint.material as THREE.MeshBasicMaterial;
    const auraMat = this.auraMesh.material as THREE.MeshBasicMaterial;
    let glintOp = 0;
    const auraOpBase = this.bossPhase >= 3 ? 0.58 + Math.sin(t * 14) * 0.14 : this.bossPhase === 2 ? 0.36 + Math.sin(t * 9) * 0.08 : 0;
    let auraOp = auraOpBase;

    if (this.state === 'broken') {
      // Dramatic one-knee submission crouch (跪地破防收击!)
      tx = 0.56;
      rx = 0.32;
      rz = -0.68;
      ex = -0.18;
      lx = 0.22;
      lz = 0.52;
      kneeBend = 0.85;
    } else if (this.state === 'staggered') {
      tx = -0.28;
      ty = -0.45;
      rx = -0.95;
      rz = -0.78;
      ex = -0.22;
      lx = -0.62;
      lz = 0.72;
    } else if (this.state === 'skill_windup') {
      const sk = this.activeSkill;
      // Crisp 3-color readability glint: WHITE = parryable, GOLD = [Z] interruptible, RED = dodge!
      glintMat.color.setHex(this.getTelegraphColorHex());
      glintOp = 0.82 + Math.sin(t * (this.activeFlashKind === 'gold' ? 38 : 30)) * 0.18;
      this.rig.telegraphGlint.scale.setScalar(this.activeFlashKind === 'gold' ? 2.45 : 2.05);
      auraOp = 0.72 + Math.sin(t * 22) * 0.18;
      if (sk === 'leap_slam' || sk === 'lubu_dismount_meteor') {
        tx = 0.34;
        rx = -2.45;
        rz = -0.15;
        ex = -0.55;
        lx = -1.65;
        lz = 0.42;
        kneeBend = 0.72;
      } else if (sk === 'cyclone') {
        tx = 0.22;
        ty = -0.95;
        rx = -1.28;
        ry = -0.95;
        rz = -1.18;
        ex = -0.18;
        lx = -0.95;
        ly = -0.5;
        lz = 0.65;
        kneeBend = 0.48;
      } else if (sk === 'drag_slash') {
        // Iconic Guan Yu 拖刀回马 stance: blade trailed low behind right hip, left hand stroking beard!
        tx = 0.14;
        ty = -0.88;
        rx = 0.68;
        ry = -0.42;
        rz = -0.62;
        ex = -0.15;
        lx = -1.35;
        ly = -0.58;
        lz = -0.25;
        lex = -1.25;
        kneeBend = 0.35;
      } else if (sk === 'thunder_roar' || sk === 'musou_awaken') {
        tx = 0.30;
        rx = -0.45;
        rz = -0.35;
        lx = -0.45;
        lz = 0.35;
        lex = -1.1;
        kneeBend = 0.58;
      } else if (sk === 'lubu_heaven_split') {
        // Two-handed overhead coil: both hands stacked high, knees loaded, halberd vertical behind the head.
        tx = 0.16;
        ty = 0.0;
        rx = -2.72;
        ry = -0.06;
        rz = -0.12;
        ex = -1.15;
        lx = -1.55;
        ly = 0.12;
        lz = 0.2;
        kneeBend = 0.62;
      } else if (sk === 'lubu_crimson_eclipse' || sk === 'huaxiong_ember_cleave') {
        // Gold charge: weapon thrust skyward, off-hand raised, weight sunk — reads as "interrupt me now".
        tx = 0.2;
        ty = 0.55;
        rx = -1.05;
        rz = -0.42;
        ex = -0.62;
        lx = -0.95;
        ly = 0.5;
        lz = 0.28;
        kneeBend = 0.5;
      } else if (sk === 'huaxiong_axe_wall') {
        // Axe wall: side-on braced stance, blade cocked at the hip for the first chop.
        tx = -0.1;
        ty = -0.75;
        rx = -1.62;
        ry = -0.66;
        rz = -0.9;
        ex = -0.3;
        lx = -0.55;
        lz = 0.4;
        kneeBend = 0.46;
      } else if (sk === 'huaxiong_tiger_slaughter' || sk === 'lubu_soul_rend') {
        tx = 0.3;
        ty = -0.98;
        rx = -1.35;
        ry = -1.0;
        rz = -1.5;
        ex = -0.2;
        lx = -0.9;
        ly = -0.4;
        lz = 0.6;
        kneeBend = 0.52;
      } else if (sk === 'dragon_dash') {
        tx = 0.44;
        ty = -0.55;
        rx = -0.52;
        ry = -0.2;
        rz = -0.25;
        ex = -1.35;
        lx = -1.1;
        lz = 0.28;
        kneeBend = 0.62;
      } else {
        // crescent_wave rear heavy coil
        tx = -0.16;
        ty = -0.85;
        rx = -1.95;
        ry = -0.88;
        rz = -1.05;
        ex = -0.32;
        lx = -1.05;
        lz = 0.55;
        kneeBend = 0.36;
      }
    } else if (this.state === 'skill_active') {
      const sk = this.activeSkill;
      const u = THREE.MathUtils.clamp(this.skillElapsed / Math.max(0.1, this.skillDuration), 0, 1);
      glintMat.color.setHex(this.activeSkillColor);
      glintOp = 0.88;
      this.rig.telegraphGlint.scale.setScalar(2.15);
      auraOp = 0.88;
      if (sk === 'leap_slam') {
        if (u < 0.72) {
          // Soaring mid-air pose: arching back, halberd raised sky-high!
          tx = -0.32 + u * 0.6;
          rx = -2.92;
          rz = 0.02;
          ex = -0.15;
          lx = -2.25;
          lz = 0.45;
          kneeBend = 0.38;
        } else {
          // CRATER IMPACT knee-drop smash!
          tx = 0.62;
          rx = 0.18;
          rz = 0.08;
          ex = -0.08;
          lx = -0.25;
          lz = 0.85;
          kneeBend = 0.92;
        }
      } else if (sk === 'lubu_heaven_split') {
        // Descending overhead cleave: the halberd falls from the sky into the ground.
        const chop = THREE.MathUtils.clamp((u - 0.12) / 0.26, 0, 1);
        tx = 0.1 + chop * 0.5;
        rx = THREE.MathUtils.lerp(-2.8, 0.28, chop);
        rz = -0.1 - chop * 0.2;
        ex = -0.9 + chop * 0.7;
        lx = -1.5 + chop * 1.2;
        lz = 0.3;
        kneeBend = 0.3 + chop * 0.5;
      } else if (sk === 'lubu_crimson_eclipse') {
        // Feet off the ground, halberd held out like a scythe while the black sun builds overhead.
        tx = -0.2;
        ty = 0.35 + Math.sin(u * 9) * 0.12;
        rx = -2.3 + Math.sin(u * 7) * 0.18;
        rz = -0.9;
        ex = -0.1;
        lx = -1.9;
        lz = 1.2;
        kneeBend = 0.2;
      } else if (sk === 'huaxiong_axe_wall') {
        // A grind of short, brutal side chops — shoulder-led, never a clean duelist swing.
        const chopIdx = Math.floor(u * 3) % 3;
        ty = chopIdx === 1 ? -0.9 : 0.5;
        tx = 0.16;
        rx = chopIdx === 1 ? -0.9 : -1.7;
        rz = chopIdx === 1 ? -1.4 : -0.7;
        ex = -0.22;
        lx = -0.85;
        lz = 0.5;
        kneeBend = 0.42;
      } else if (sk === 'huaxiong_ember_cleave') {
        tx = 0.28;
        ty = 0.3;
        rx = -1.9;
        rz = -1.3;
        ex = -0.3;
        lx = -1.4;
        lz = 0.7;
        kneeBend = 0.4;
      } else if (sk === 'huaxiong_tiger_slaughter') {
        tx = 0.2;
        ty = -0.7 + Math.sin(u * Math.PI * 4) * 0.5;
        rx = -1.3;
        ry = Math.sin(u * Math.PI * 4) * 1.1;
        rz = -1.2;
        ex = -0.15;
        lx = -1.2;
        lz = 0.9;
        kneeBend = 0.36;
      } else if (sk === 'lubu_soul_rend') {
        // Alternating diagonal reaps that chase the player.
        const side = Math.floor(u * 3) % 2 === 0 ? 1 : -1;
        tx = 0.24;
        ty = side * 1.0;
        rx = -1.4;
        ry = side * 1.05;
        rz = -0.85 * side;
        ex = -0.2;
        lx = -0.8;
        lz = 0.6;
        kneeBend = 0.38;
      } else if (sk === 'cyclone') {
        // Arms wide holding weapon flat in blazing horizontal helicopter arc!
        tx = 0.18;
        ty = 0.45;
        rx = -1.52;
        ry = 0.22;
        rz = -1.35;
        ex = -0.06;
        lx = -1.38;
        lz = 1.15;
        kneeBend = 0.32;
      } else if (sk === 'thunder_roar' || sk === 'musou_awaken' || sk === 'lubu_whistle_hare' || sk === 'lubu_apocalypse_rings' || sk === 'lubu_gold_trifan') {
        // Skyward war-god roar / gathering ultimate pose!
        tx = -0.38;
        rx = -2.1;
        rz = -1.1;
        ex = -0.14;
        lx = -1.95;
        lz = 1.15;
        lex = -0.18;
      } else if (sk === 'dragon_dash' || sk === 'cavalry_charge' || sk === 'lubu_fire_stampede' || sk === 'lubu_flame_impale') {
        // Couched lance / blazing flame impale / sweeping cavalry pass!
        tx = sk === 'cavalry_charge' || sk === 'lubu_fire_stampede' ? 0.36 : 0.56;
        ty = sk === 'cavalry_charge' || sk === 'lubu_fire_stampede' ? -0.42 + Math.sin(u * Math.PI * 2) * 0.72 : 0.42;
        rx = -1.52;
        ry = sk === 'cavalry_charge' || sk === 'lubu_fire_stampede' ? 0.45 * Math.sin(u * Math.PI * 2) : 0.06;
        rz = sk === 'cavalry_charge' || sk === 'lubu_fire_stampede' ? -0.35 : 0;
        ex = -0.04;
        lx = 0.45;
        lz = 0.48;
      } else if (sk === 'lubu_bow_volley') {
        // Heroic side-drawn archery release posture!
        tx = -0.08;
        ty = -0.72;
        lx = -1.48;
        ly = 0.45;
        lex = -0.08;
        rx = -1.42;
        ry = -0.45;
        ex = u % 0.3 < 0.14 ? -1.45 : -0.55;
      } else if (sk === 'lubu_halberd_triad') {
        // Dramatic 3-beat 快慢刀 pose: wide sweep -> reverse rise -> delayed sky cleave!
        if (u < 0.32) {
          tx = 0.24; ty = THREE.MathUtils.lerp(-0.9, 0.95, u / 0.32); rx = -1.2; rz = -0.85; ex = -0.15;
        } else if (u < 0.60) {
          tx = 0.16; ty = THREE.MathUtils.lerp(0.95, -0.95, (u - 0.32) / 0.28); rx = -1.65; rz = 0.82; ex = -0.15;
        } else if (u < 0.82) {
          tx = -0.34; ty = 0.08; rx = -2.92; rz = -0.12; ex = -0.35; lx = -2.2; kneeBend = 0.32;
        } else {
          tx = 0.62; ty = 0.1; rx = 0.22; rz = 0.06; ex = -0.06; kneeBend = 0.82;
        }
      } else if (sk === 'lubu_wushuang_flurry') {
        const flip = Math.floor(u * 5) % 2 === 0 ? 1 : -1;
        tx = 0.42; ty = flip * 0.92; rx = -1.35; ry = flip * 1.05; rz = flip * -0.82; ex = -0.08; kneeBend = 0.44;
      } else if (sk === 'xuchu_shoulder_ram') {
        // Low explosive Iron Mountain shoulder ram!
        tx = 0.58; ty = -1.05; rx = -0.45; rz = -0.3; lx = -0.75; lz = 0.15; lex = -1.3; kneeBend = 0.62;
      } else if (sk === 'xiahoudun_vengeance') {
        tx = 0.32; ty = THREE.MathUtils.lerp(-1.1, 1.15, Math.min(1, u * 2.2)); rx = -1.38; rz = -1.1; ex = -0.06; kneeBend = 0.42;
      } else if (sk === 'lubu_dismount_meteor') {
        tx = u < 0.62 ? -0.35 : 0.68;
        rx = u < 0.62 ? -2.95 : 0.26;
        lx = u < 0.62 ? -2.35 : -0.2;
        kneeBend = u < 0.62 ? 0.35 : 0.95;
      } else if (sk === 'horse_rear_slam') {
        tx = -0.28 + u * 0.55;
        rx = u < 0.4 ? -2.75 : -0.32;
        rz = -0.35;
        lx = -0.95;
        lz = 0.65;
      } else if (sk === 'flurry_thrust') {
        // Blistering alternating high-speed spear/halberd jabs!
        const jab = Math.sin(u * Math.PI * 10);
        tx = 0.34;
        ty = 0.32 * jab;
        rx = -1.48 + jab * 0.28;
        ry = jab * 0.24;
        ex = jab > 0 ? -0.05 : -1.25;
        lx = -0.82;
        lz = 0.36;
      } else if (sk === 'sky_breaker') {
        // Dramatic mid-air X-shaped twin crescent slash!
        const s = u < 0.45 ? u / 0.45 : (u - 0.45) / 0.55;
        tx = u < 0.45 ? -0.36 : 0.48;
        ty = THREE.MathUtils.lerp(-0.95, 0.95, s);
        rx = THREE.MathUtils.lerp(-2.8, -0.2, s);
        ry = THREE.MathUtils.lerp(-0.85, 0.92, s);
        rz = THREE.MathUtils.lerp(-0.9, 0.85, s);
        ex = -0.08;
        lx = -1.65;
        lz = 0.85;
      } else if (sk === 'earth_triple') {
        // 3 rhythmic overhead heavy axe/spear smashes!
        const lu = (u * 3) % 1;
        const down = lu >= 0.48;
        tx = down ? 0.58 : -0.26;
        rx = down ? 0.14 : -2.88;
        rz = down ? 0.12 : -0.18;
        ex = down ? -0.08 : -0.42;
        lx = down ? -0.15 : -2.15;
        lz = 0.48;
        kneeBend = down ? 0.75 : 0.25;
      } else if (sk === 'flash_blink') {
        // Low crouched rapid side-to-side lightning slash!
        const flip = Math.floor(u * 3) % 2 === 0 ? 1 : -1;
        tx = 0.48;
        ty = flip * 0.78;
        rx = -1.25;
        ry = flip * 0.95;
        rz = flip * -0.68;
        ex = -0.12;
        lx = -0.65;
        lz = 0.88;
        kneeBend = 0.48;
      } else {
        // crescent_wave / drag_slash massive follow-through cleave!
        tx = 0.34;
        ty = 0.96;
        rx = -1.18;
        ry = 1.12;
        rz = 0.92;
        ex = -0.06;
        lx = 0.25;
        lz = 0.72;
        kneeBend = 0.35;
      }
    } else if (this.state === 'parry_riposte') {
      tx = 0.08;
      ty = 0.22;
      rx = -1.15;
      ry = 0.45;
      rz = 0.42;
      ex = -0.45;
      glintMat.color.setHex(0xffffff);
      glintOp = 0.9;
    } else if (this.state === 'windup' || this.state === 'feint' || this.state === 'unblockable_windup') {
      const pose = windupAngles(this.strikeDir);
      rx = pose.rx;
      ry = pose.ry;
      rz = pose.rz;
      ex = pose.ex;
      ty = pose.ty;
      tx = -0.12;
      glintMat.color.setHex(this.unblockable ? 0xff3b1f : 0xffdf99);
      glintOp = this.unblockable ? 0.72 + Math.sin(t * 28) * 0.28 : 0.45;
      const gs = this.unblockable ? 1.55 : 0.95;
      this.rig.telegraphGlint.scale.setScalar(gs);
    } else if (this.state === 'strike') {
      const pose = strikeAngles(this.strikeDir);
      rx = pose.rx;
      ry = pose.ry;
      rz = pose.rz;
      ex = pose.ex;
      ty = pose.ty;
      tx = 0.24;
      glintOp = this.unblockable ? 0.65 : 0.25;
    } else {
      // V10.0 Visible 4-direction martial guard posture during guard_probe!
      const gx = this.guardDir === 'left' ? -0.44 : this.guardDir === 'right' ? 0.44 : 0;
      const gy = this.guardDir === 'high' ? 0.42 : this.guardDir === 'low' ? -0.44 : 0.04;
      rx = -0.52 - gy * 0.55 - p.stanceY * 0.12;
      ry = -gx * 0.62 - p.stanceX * 0.12;
      rz = -0.18 + gx * 0.48 + p.stanceX * 0.10;
      ex = this.guardDir === 'high' ? -0.82 : this.guardDir === 'low' ? -0.34 : -0.62;
      ty = gx * 0.22 + Math.sin(t * 1.9) * 0.06;
    }

    const lerpRate = this.state === 'strike' || this.state === 'skill_active' ? 24 : 11;
    const k = Math.min(1, dt * lerpRate);
    this.rShX += (rx - this.rShX) * k;
    this.rShY += (ry - this.rShY) * k;
    this.rShZ += (rz - this.rShZ) * k;
    this.rElX += (ex - this.rElX) * k;
    this.lShX += (lx - this.lShX) * k;
    this.lShY += (ly - this.lShY) * k;
    this.lShZ += (lz - this.lShZ) * k;
    this.lElX += (lex - this.lElX) * k;
    this.torsoY += (ty - this.torsoY) * k;
    this.torsoX += (tx - this.torsoX) * k;

    const recDecay = Math.exp(-dt * 11.5);
    this.hitRecoilX *= recDecay;
    this.hitRecoilY *= recDecay;
    this.hitRecoilZ *= recDecay;

    this.rig.rShoulder.rotation.set(this.rShX, this.rShY, this.rShZ);
    this.rig.rElbow.rotation.set(this.rElX, 0, 0);
    this.rig.torsoPivot.rotation.set(
      this.torsoX + this.hitRecoilX,
      this.torsoY + this.hitRecoilY,
      this.hitRecoilZ
    );
    this.rig.lShoulder.rotation.set(this.lShX, this.lShY, this.lShZ);
    this.rig.lElbow.rotation.set(this.lElX, 0, 0);

    // Athletic leg stride OR dramatic knee-bend crouch / broken kneel!
    if (kneeBend > 0.05) {
      this.rig.rHip.rotation.x = -kneeBend * 0.65;
      this.rig.lHip.rotation.x = this.state === 'broken' ? 0.48 : -kneeBend * 0.55;
      this.rig.rKnee.rotation.x = kneeBend * 1.1;
      this.rig.lKnee.rotation.x = this.state === 'broken' ? 1.25 : kneeBend * 0.95;
      this.rig.root.position.y -= kneeBend * 0.34;
    } else {
      if (this.isMounted && this.daisHoldY === null) {
        // Authentic seated warhorse stirrup stance hugging saddle cantle!
        this.rig.rHip.rotation.set(-0.72, 0, -0.44);
        this.rig.lHip.rotation.set(-0.72, 0, 0.44);
        this.rig.rKnee.rotation.set(0.88, 0, 0);
        this.rig.lKnee.rotation.set(0.88, 0, 0);
      } else {
        const stride = this.curSpeed > 0.3 ? Math.sin(this.walkPhase) * Math.min(0.55, this.curSpeed * 0.11) : 0;
        this.rig.rHip.rotation.set(stride, 0, 0);
        this.rig.lHip.rotation.set(-stride, 0, 0);
        this.rig.rKnee.rotation.x = Math.max(0, -stride * 0.8);
        this.rig.lKnee.rotation.x = Math.max(0, stride * 0.8);
      }
    }

    glintMat.opacity = glintOp;
    this.rig.telegraphGlint.rotation.y += dt * 8;
    // Update Demon Flame Halberd buff & Phase 3 eye ember glow!
    if (this.flameBuffTimer > 0) {
      this.flameBuffTimer = Math.max(0, this.flameBuffTimer - dt);
    }
    if (this.weaponFlameMesh && this.weaponFlameMat) {
      const lit = this.alive && (this.flameBuffTimer > 0 || (this.profile.id === 'lubu' && this.bossPhase >= 3));
      this.weaponFlameMesh.visible = lit;
      if (lit) {
        this.weaponFlameMat.uniforms.uTime.value = t;
        this.weaponFlameMat.uniforms.uIntensity.value = this.bossPhase >= 3 ? 1.15 : Math.min(1, this.flameBuffTimer * 0.5);
      }
    }
    if (this.profile.id === 'lubu') {
      const glow = !this.alive ? 0 : this.bossPhase >= 3 ? 0.95 : this.flameBuffTimer > 0 ? 0.55 : 0.14;
      this.rig.setEyeGlow(glow, 0xff2b10);
    }
    auraMat.opacity += (auraOp - auraMat.opacity) * Math.min(1, dt * 10);
    this.auraMesh.rotation.y += dt * (this.state === 'skill_active' ? 9.5 : 3.2);
    const auraSc = this.state === 'skill_active' ? 1.28 + Math.sin(t * 24) * 0.1 : 1.0 + Math.sin(t * 8) * 0.06;
    this.auraMesh.scale.set(auraSc, 1, auraSc);

    const swingSpd = this.state === 'strike' || this.state === 'skill_active' ? 16 : 0.8;
    this.rig.animateSecondary(t, this.curSpeed, swingSpd);
    this.rig.weapon.update(t, dt, swingSpd);
  }

  dispose(): void {
    if (this.weaponFlameMesh) {
      this.weaponFlameMesh.geometry.dispose();
      this.weaponFlameMesh = null;
    }
    if (this.weaponFlameMat) {
      this.weaponFlameMat.dispose();
      this.weaponFlameMat = null;
    }
    if (this.mountRig) {
      this.mountRig.root.parent?.remove(this.mountRig.root);
      this.mountRig.dispose();
      this.mountRig = null;
    }
    this.rig.root.parent?.remove(this.rig.root);
    this.rig.dispose();
  }
}

function windupAngles(dir: StrikeDir) {
  switch (dir) {
    case 'high_right': return { rx: -2.1, ry: -0.65, rz: -0.85, ex: -0.45, ty: -0.48 };
    case 'high_left':  return { rx: -1.9, ry: 0.72, rz: 0.75, ex: -0.62, ty: 0.48 };
    case 'low_right':  return { rx: -0.4, ry: -0.85, rz: -1.05, ex: -0.35, ty: -0.52 };
    case 'low_left':   return { rx: -0.35, ry: 0.82, rz: 0.88, ex: -0.5, ty: 0.52 };
    case 'overhead':   return { rx: -2.65, ry: 0, rz: -0.1, ex: -0.4, ty: 0 };
    case 'thrust':     return { rx: -0.55, ry: -0.35, rz: -0.25, ex: -1.15, ty: -0.35 };
  }
}

function strikeAngles(dir: StrikeDir) {
  switch (dir) {
    case 'high_right': return { rx: -0.45, ry: 0.85, rz: 0.65, ex: -0.15, ty: 0.52 };
    case 'high_left':  return { rx: -0.45, ry: -0.82, rz: -0.68, ex: -0.15, ty: -0.52 };
    case 'low_right':  return { rx: -1.35, ry: 0.88, rz: 0.58, ex: -0.12, ty: 0.48 };
    case 'low_left':   return { rx: -1.35, ry: -0.88, rz: -0.58, ex: -0.12, ty: -0.48 };
    case 'overhead':   return { rx: 0.05, ry: 0.05, rz: 0.08, ex: -0.08, ty: 0.12 };
    case 'thrust':     return { rx: -1.38, ry: 0.12, rz: 0.0, ex: -0.05, ty: 0.32 };
  }
}

function oppositeDir(dir: StrikeDir): StrikeDir {
  switch (dir) {
    case 'high_right': return 'low_left';
    case 'high_left':  return 'low_right';
    case 'low_right':  return 'high_left';
    case 'low_left':   return 'high_right';
    case 'overhead':   return 'thrust';
    case 'thrust':     return 'high_left';
  }
}

function dirLabelZh(dir: StrikeDir): string {
  switch (dir) {
    case 'high_right': return '右上斜劈';
    case 'high_left':  return '左上横斩';
    case 'low_right':  return '右下撩斩';
    case 'low_left':   return '左下反撩';
    case 'overhead':   return '力劈华山';
    case 'thrust':     return '中宫直刺';
  }
}
