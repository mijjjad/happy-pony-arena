import * as THREE from 'three';
import type { DifficultySpec, HeroVisualProfile, Side } from '../data/threeKingdoms.ts';
import { buildHeroGeneral } from '../models/tkCharacters.ts';
import type { ArmorZoneId, HeroCharacterRig } from '../models/tkCharacters.ts';
import { buildNpcWarhorseRig, type NpcWarhorseRig } from '../models/tkNpcWarhorse.ts';
import type { HorseId } from '../models/tkWarhorse.ts';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';
import type { WeaponId } from '../weapons/specs.ts';
import { createTKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';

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
  | 'flash_blink';

export interface HeroSkillEvent {
  hero: HeroController;
  skillId: HeroSkillId;
  nameZh: string;
  origin: THREE.Vector3;
  dirX: number;
  dirZ: number;
  radius: number;
  damage: number;
  colorHex: number;
  waveCount?: number;
  unblockable?: boolean;
  isHigh?: boolean;
}

export interface HeroSkillTelegraph {
  key: string;
  x: number;
  z: number;
  radius: number;
  progress: number;
  colorHex: number;
  nameZh: string;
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

export interface PlayerBladeObservation {
  pos: THREE.Vector3;
  stanceX: number;
  stanceY: number;
  speed: number;
  isThrusting: boolean;
  isSwingingHorizontal: boolean;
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
    this.activeSkill = null;
    this.jumpY = 0;
    this.spinYaw = 0;
    this.unblockable = false;
    this.hasStruckThisSwing = true;
    this.fortitude = Math.max(0, this.fortitude - fortDmg);
    this.hp = Math.max(1, this.hp - hpDmg);
    if (this.fortitude <= 0) {
      this.state = 'broken';
      this.stateTimer = 2.9;
      this.intentZh = '【破招崩防】外功尽碎 · 跪地可处决！';
      this.intentEn = 'ART BROKEN — EXECUTE NOW!';
      return true;
    }
    this.state = 'staggered';
    this.stateTimer = 1.25;
    this.intentZh = '【发劲打断】遭无双震退硬直！';
    this.intentEn = 'INTERRUPTED BY MUSOU!';
    return false;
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
    if (this.isMounted) this.damageMount(140);
    this.state = 'staggered';
    this.stateTimer = 1.45;
    this.intentZh = '【奥义重创】气血大损！';
    this.intentEn = 'HEAVILY WOUNDED BY OUGI!';
    return { killed: false, appliedDamage: dealt };
  }

  /** Choose and trigger an authentic, high-tempo signature martial art shaped by general archetype & mount! */
  startSignatureSkill(targetPos: THREE.Vector3, forcedId?: HeroSkillId): void {
    const id = this.profile.id;
    const style = this.profile.combatStyle ?? 'blade_saint';
    let skill: HeroSkillId = forcedId ?? 'crescent_wave';
    if (!forcedId) {
      const r = Math.random();
      if (this.isMounted && r < 0.56) {
        // Mounted warlords unleash blistering cavalry passes & rearing hoof shockwaves!
        skill = r < 0.36 ? 'cavalry_charge' : 'horse_rear_slam';
      } else if (id === 'lubu' || style === 'overlord') {
        if (r < 0.24) skill = 'sky_breaker';
        else if (r < 0.46) skill = 'leap_slam';
        else if (r < 0.66) skill = 'flurry_thrust';
        else if (r < 0.84) skill = 'cyclone';
        else skill = 'crescent_wave';
      } else if (id === 'zhangliao' || style === 'flash_raider') {
        if (r < 0.48) skill = 'flash_blink';
        else if (r < 0.78) skill = 'cyclone';
        else skill = 'crescent_wave';
      } else if (id === 'zhaoyun' || id === 'machao' || id === 'wenchou' || style === 'dragon_lancer') {
        if (r < 0.44) skill = 'flurry_thrust';
        else if (r < 0.78) skill = 'dragon_dash';
        else skill = 'cyclone';
      } else if (id === 'xuchu' || id === 'huaxiong' || id === 'zhangfei' || style === 'juggernaut') {
        if (r < 0.46) skill = 'earth_triple';
        else if (r < 0.76) skill = id === 'zhangfei' ? 'thunder_roar' : 'leap_slam';
        else skill = 'thunder_roar';
      } else if (id === 'guanyu') {
        if (r < 0.38) skill = 'crescent_wave';
        else if (r < 0.72) skill = 'drag_slash';
        else skill = 'sky_breaker';
      } else if (id === 'xiahoudun' || id === 'yanliang') {
        if (r < 0.38) skill = 'sky_breaker';
        else if (r < 0.72) skill = 'crescent_wave';
        else skill = 'drag_slash';
      } else {
        skill = 'thunder_roar';
      }
    }

    const nameMap: Record<HeroSkillId, string> = {
      leap_slam:
        id === 'lubu' ? '裂地天坠' : id === 'guanyu' ? '威震华夏' : id === 'xuchu' ? '虎痴泰山压顶' : '撼岳裂甲劈',
      cyclone:
        id === 'lubu' ? '无双赤焰旋' : id === 'zhangliao' ? '疾风双月旋' : id === 'zhaoyun' ? '回风扫叶' : '烈风旋斩',
      crescent_wave:
        id === 'lubu'
          ? this.bossPhase >= 3 ? '三绝画戟破阵波' : '画戟破阵波'
          : id === 'guanyu'
            ? '青龙偃月斩'
            : id === 'yanliang'
              ? '河北断岳波'
              : '狂涛断岳波',
      drag_slash: id === 'guanyu' ? '拖刀回马斩' : '回身夺命斩',
      thunder_roar: id === 'zhangfei' ? '当阳怒喝' : id === 'xuchu' ? '虎痴震山吼' : '八阵震雷',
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
              : '龙胆七连枪',
      sky_breaker:
        id === 'lubu'
          ? '天下无双 · 十字裂空'
          : id === 'guanyu'
            ? '青龙十字断江'
            : '苍狼十字裂斩',
      earth_triple:
        id === 'xuchu'
          ? '虎痴撼地三连斧'
          : id === 'zhangfei'
            ? '狂雷三连震岳'
            : '西凉霸王三连劈',
      flash_blink: '逍遥津 · 疾影三闪',
    };

    this.activeSkill = skill;
    this.activeSkillNameZh = nameMap[skill];
    this.activeSkillColor = this.getSignatureColor();
    this.unblockable =
      skill !== 'dragon_dash' && skill !== 'flurry_thrust' && skill !== 'flash_blink' && skill !== 'cavalry_charge';
    this.hasStruckThisSwing = false;
    this.skillTickCount = 0;
    this.skillElapsed = 0;
    this.spinYaw = 0;
    this.jumpY = 0;
    this.mountRearAmt = 0;
    this.skillStartPos.copy(this.pos);
    this.skillTargetPos.copy(targetPos);

    // Snappy, readable, high-intensity boss skill tempos!
    if (skill === 'musou_awaken') {
      this.windupDuration = 0.50;
      this.skillDuration = 0.68;
      this.activeSkillRadius = id === 'lubu' ? 9.4 : 7.4;
      this.intentZh = `【${this.activeSkillNameZh}】气浪爆发 · 速退！`;
      this.intentEn = 'MUSOU AWAKENING — STAND BACK!';
    } else if (skill === 'cavalry_charge') {
      this.windupDuration = 0.56;
      this.skillDuration = 0.92;
      this.activeSkillRadius = 3.8;
      this.intentZh = `【骑战绝技 · ${this.activeSkillNameZh}】[E] 盾反可斩马落鞍！`;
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
      this.intentZh = `【疾连刺 · ${this.activeSkillNameZh}】连续迎刃弹反 / 侧移！`;
      this.intentEn = 'FLURRY THRUST — DEFLECT OR FLANK!';
    } else if (skill === 'sky_breaker') {
      this.windupDuration = id === 'lubu' ? 0.56 : 0.62;
      this.skillDuration = 0.66;
      this.activeSkillRadius = id === 'lubu' ? 6.5 : 5.2;
      this.intentZh = `【红光绝技 · ${this.activeSkillNameZh}】腾空双斩波！`;
      this.intentEn = 'SKY BREAKER X-WAVE — DODGE!';
    } else if (skill === 'earth_triple') {
      this.windupDuration = 0.54;
      this.skillDuration = 1.28;
      this.activeSkillRadius = 4.9;
      this.intentZh = `【三连重砸 · ${this.activeSkillNameZh}】连闪三段地裂波！`;
      this.intentEn = 'TRIPLE EARTH SLAM — KEEP DODGING!';
    } else if (skill === 'flash_blink') {
      this.windupDuration = 0.36;
      this.skillDuration = 0.96;
      this.activeSkillRadius = 3.5;
      this.intentZh = `【极速三闪 · ${this.activeSkillNameZh}】注意左右突袭！`;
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
    const wasCavCharge = wasSkill && this.activeSkill === 'cavalry_charge';
    if (wasSkill && this.activeSkill === 'musou_awaken') return false;
    this.activeSkill = null;
    this.jumpY = 0;
    this.spinYaw = 0;
    this.mountRearAmt = 0;
    this.unblockable = false;
    this.hasStruckThisSwing = true;
    this.bladeIntegrity = Math.max(20, this.bladeIntegrity - breakStress * 0.45);
    // v7.3: Authentic warlord poise — takes 3–4 crisp parries to shatter a legendary general!
    const fortDmg = isPerfectActiveParry ? (wasSkill ? 42 : 28) : 12;
    this.fortitude = Math.max(0, this.fortitude - fortDmg);
    if (this.isMounted) {
      this.damageMount(wasCavCharge && isPerfectActiveParry ? 165 : isPerfectActiveParry ? 62 : 24);
    }

    if (this.fortitude <= 0) {
      if (this.isMounted) this.forceDismount(true);
      this.state = 'broken';
      this.stateTimer = 2.05;
      this.intentZh = '外功崩碎 · 跪地破防 · 重斩处决！';
      this.intentEn = 'FORTITUDE BROKEN — EXECUTE!';
      return true;
    } else if (isPerfectActiveParry) {
      // Crisp 1-riposte stagger opening (prevents cheap endless combo locks on bosses)
      this.state = 'staggered';
      this.stateTimer = this.profile.id === 'lubu' ? 0.58 : this.isBoss ? 0.68 : 0.76;
      this.intentZh = '被弹反震退 · 趁隙反击！';
      this.intentEn = 'STAGGERED — RIPOSTE!';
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
  ): { appliedDamage: number; parriedByHero: boolean; brokeZone: ArmorZoneId | null; killed: boolean; brokeFortitude: boolean } {
    if (!this.alive || this.hitCooldown > 0) {
      return { appliedDamage: 0, parriedByHero: false, brokeZone: null, killed: false, brokeFortitude: false };
    }

    // High-IQ active blade parry: if hero is in guard_probe/recover & not staggered/broken,
    // reads spam heat & parry skill to physically chamber/deflect predictable swings!
    if (
      !isArrow &&
      playerObs &&
      (this.state === 'guard_probe' || this.state === 'recover')
    ) {
      const spamBonus = Math.min(0.42, this.horizontalSpamHeat * 0.14);
      const parryProb = Math.min(0.88, Math.max(0.08, this.profile.parrySkill * 0.44 + this.diffParryBonus + spamBonus));
      if (Math.random() < parryProb) {
        this.hitCooldown = 0.25;
        this.state = 'parry_riposte';
        this.stateTimer = 0.38;
        this.horizontalSpamHeat = Math.max(0, this.horizontalSpamHeat - 1.2);
        this.intentZh = '看破挥砍 · 格挡反刺！';
        this.intentEn = 'READ YOUR SWING — RIPOSTING!';
        this.fortitude = Math.max(0, this.fortitude - rawDamage * 0.22);
        return { appliedDamage: 0, parriedByHero: true, brokeZone: null, killed: false, brokeFortitude: false };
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
    const dmg = Math.max(3, clampedRaw * mitigation * fortGuardMult * executeBonus);
    this.hp = Math.max(0, this.hp - dmg);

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

    // Multi-Phase Boss Musou Awakening (65% HP -> Phase 2, 30% HP -> Phase 3!)
    const hpRatio = this.hp / Math.max(1, this.maxHp);
    if (this.isBoss && this.side === 'foe' && this.hp > 0) {
      if (!this.phase2Triggered && hpRatio <= 0.65) {
        this.phase2Triggered = true;
        this.bossPhase = 2;
        this.fortitude = Math.max(this.fortitude, this.maxFortitude * 0.78);
        this.startSignatureSkill(playerObs ? playerObs.pos : this.pos, 'musou_awaken');
        this.onBattleCry?.(
          this,
          this.profile.id === 'lubu'
            ? '有点意思……终于能让本侯动真格了！'
            : '休得猖狂！且尝我绝学！'
        );
      } else if (!this.phase3Triggered && hpRatio <= 0.30 && this.profile.id === 'lubu') {
        this.phase3Triggered = true;
        this.bossPhase = 3;
        this.fortitude = Math.max(this.fortitude, this.maxFortitude * 0.90);
        this.startSignatureSkill(playerObs ? playerObs.pos : this.pos, 'musou_awaken');
        this.onBattleCry?.(this, '杂鱼们，见证天下无双之鬼神威势吧！');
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

    return { appliedDamage: dmg, parriedByHero: false, brokeZone, killed, brokeFortitude };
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
          this.onCleaveSoldiers?.(this.side, swingCenter, 2.75, 62);
          if (otherHeroTarget && otherHeroTarget.alive && Math.hypot(otherHeroTarget.pos.x - this.pos.x, otherHeroTarget.pos.z - this.pos.z) < 3.4) {
            otherHeroTarget.receiveHit(22, otherHeroTarget.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), 0.5, null, false);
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
    const baseDmg = this.profile.id === 'lubu' ? (this.bossPhase >= 3 ? 36 : 29) : this.isBoss ? 25 : 21;

    if (this.state === 'skill_windup') {
      this.stateTimer -= dt;
      const ratio = THREE.MathUtils.clamp(1 - this.stateTimer / Math.max(0.15, this.windupDuration), 0, 1);

      if (sk === 'leap_slam') {
        // Track target gently for first half of crouch, then lock landing spot so player can dodge!
        if (ratio < 0.55) {
          this.skillTargetPos.lerp(liveTarget, Math.min(1, dt * 6));
          const d = Math.hypot(this.skillTargetPos.x - this.pos.x, this.skillTargetPos.z - this.pos.z);
          if (d > 8.5) {
            const ang = Math.atan2(this.skillTargetPos.x - this.pos.x, this.skillTargetPos.z - this.pos.z);
            this.skillTargetPos.set(this.pos.x + Math.sin(ang) * 8.5, 0, this.pos.z + Math.cos(ang) * 8.5);
          }
        }
        this.turnToward(this.skillTargetPos.x, this.skillTargetPos.z, dt, 10);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-slam`,
          x: this.skillTargetPos.x,
          z: this.skillTargetPos.z,
          radius: this.activeSkillRadius,
          progress: ratio,
          colorHex: this.activeSkillColor,
          nameZh: this.activeSkillNameZh,
        });
      } else if (sk === 'cyclone' || sk === 'thunder_roar' || sk === 'musou_awaken' || sk === 'horse_rear_slam') {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 8);
        if (sk === 'horse_rear_slam') this.mountRearAmt = Math.min(1, ratio * 1.15);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-aoe`,
          x: this.pos.x,
          z: this.pos.z,
          radius: this.activeSkillRadius,
          progress: ratio,
          colorHex: this.activeSkillColor,
          nameZh: this.activeSkillNameZh,
        });
      } else if (sk === 'cavalry_charge') {
        // Warhorse paws & locks direction toward rider before blistering gallop charge!
        this.turnToward(liveTarget.x, liveTarget.z, dt, 10);
        this.skillTargetPos.copy(liveTarget);
        this.mountRearAmt = Math.sin(ratio * Math.PI) * 0.45;
      } else if (sk === 'sky_breaker') {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 10);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-aoe`,
          x: liveTarget.x,
          z: liveTarget.z,
          radius: this.activeSkillRadius * 0.72,
          progress: ratio,
          colorHex: this.activeSkillColor,
          nameZh: this.activeSkillNameZh,
        });
      } else if (sk === 'earth_triple') {
        this.turnToward(liveTarget.x, liveTarget.z, dt, 9);
        this.onSkillTelegraph?.({
          key: `hero-${this.profile.id}-aoe`,
          x: this.pos.x + Math.sin(this.facing) * 2.2,
          z: this.pos.z + Math.cos(this.facing) * 2.2,
          radius: this.activeSkillRadius,
          progress: ratio,
          colorHex: this.activeSkillColor,
          nameZh: this.activeSkillNameZh,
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
      // Zhang Liao's Xiaoyaojin lightning zig-zag 3-dash flank slash!
      const segIdx = Math.min(2, Math.floor(u * 3));
      const sideSign = segIdx === 1 ? -1 : 1;
      const toAng = Math.atan2(liveTarget.x - this.pos.x, liveTarget.z - this.pos.z);
      const dashAng = segIdx === 2 ? toAng : toAng + sideSign * 0.62;
      const dSpd = this.isMounted ? 17.5 : 15.8;
      this.pos.x += Math.sin(dashAng) * dSpd * dt;
      this.pos.z += Math.cos(dashAng) * dSpd * dt;
      this.curSpeed = dSpd;
      this.turnToward(liveTarget.x, liveTarget.z, dt, 14);
      if (segIdx + 1 > this.skillTickCount && (u * 3) % 1 >= 0.45) {
        this.skillTickCount = segIdx + 1;
        this.onSkillEffect?.({
          hero: this,
          skillId: 'flash_blink',
          nameZh: this.activeSkillNameZh,
          origin: this.pos.clone().add(new THREE.Vector3(Math.sin(this.facing) * 1.5, 1.0, Math.cos(this.facing) * 1.5)),
          dirX: Math.sin(this.facing),
          dirZ: Math.cos(this.facing),
          radius: 3.6,
          damage: Math.round(baseDmg * 0.62),
          colorHex: this.activeSkillColor,
          waveCount: segIdx === 2 ? 1 : 0,
          unblockable: false,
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

      const skillTriggerRange = this.isMounted ? 18.0 : 12.0;
      if (this.stateTimer <= 0 && dist < skillTriggerRange && this.skillCooldown <= 0) {
        const wantSkill =
          dist > probeIdeal + 1.5
            ? Math.random() < (this.profile.id === 'lubu' ? 0.78 : 0.56)
            : Math.random() < (this.profile.id === 'lubu' ? 0.58 : 0.44);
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
        const speedMult = this.profile.id === 'lubu'
          ? (this.bossPhase >= 3 ? 0.68 : this.bossPhase >= 2 ? 0.76 : 0.82)
          : isSwift
            ? 0.76
            : 0.88;
        const baseChain = this.profile.id === 'lubu'
          ? (this.bossPhase >= 3 ? 3 : 2)
          : isSwift
            ? 2
            : 1;
        this.comboLeft = Math.random() < this.profile.aggression * 0.78 ? baseChain : 0;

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
        if (this.comboLeft > 0 && dist < idealDist + (this.isMounted ? 2.8 : 1.8)) {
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
          this.stateTimer = this.profile.id === 'lubu' ? 0.36 : 0.44;
          this.intentZh = '收招破绽 · 乘隙反攻！';
          this.intentEn = 'RECOVERY OPENING!';
        }
      }
      return;
    }

    if (this.state === 'recover') {
      if (this.stateTimer <= 0) {
        this.state = 'guard_probe';
        this.stateTimer = 0.52 + (1 - this.profile.aggression) * 0.7;
      }
    }
  }

  private pickSmartStrikeDir(p: PlayerBladeObservation): StrikeDir {
    const r = Math.random();
    if (r < 0.16) return 'overhead';
    if (r < 0.30) return 'thrust';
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
      glintMat.color.setHex(this.activeSkillColor);
      glintOp = 0.78 + Math.sin(t * 32) * 0.22;
      this.rig.telegraphGlint.scale.setScalar(1.95);
      auraOp = 0.72 + Math.sin(t * 22) * 0.18;
      if (sk === 'leap_slam') {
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
      } else if (sk === 'thunder_roar' || sk === 'musou_awaken') {
        // Skyward war-god roar throwing chest, arms & feathers WIDE OPEN!
        tx = -0.44;
        rx = -1.85;
        rz = -1.25;
        ex = -0.12;
        lx = -1.85;
        lz = 1.25;
        lex = -0.15;
      } else if (sk === 'dragon_dash' || sk === 'cavalry_charge') {
        // Couched lance / horizontal sweeping cavalry pass!
        tx = sk === 'cavalry_charge' ? 0.36 : 0.52;
        ty = sk === 'cavalry_charge' ? -0.42 + Math.sin(u * Math.PI * 2) * 0.72 : 0.42;
        rx = -1.52;
        ry = sk === 'cavalry_charge' ? 0.45 * Math.sin(u * Math.PI * 2) : 0.06;
        rz = sk === 'cavalry_charge' ? -0.35 : 0;
        ex = -0.04;
        lx = 0.45;
        lz = 0.48;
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
      // Live dynamic blade mirroring during guard_probe!
      rx = -0.48 - p.stanceY * 0.28;
      ry = -p.stanceX * 0.32;
      rz = -0.2 + p.stanceX * 0.25;
      ex = -0.62;
      ty = Math.sin(t * 1.9) * 0.08;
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
    auraMat.opacity += (auraOp - auraMat.opacity) * Math.min(1, dt * 10);
    this.auraMesh.rotation.y += dt * (this.state === 'skill_active' ? 9.5 : 3.2);
    const auraSc = this.state === 'skill_active' ? 1.28 + Math.sin(t * 24) * 0.1 : 1.0 + Math.sin(t * 8) * 0.06;
    this.auraMesh.scale.set(auraSc, 1, auraSc);

    const swingSpd = this.state === 'strike' || this.state === 'skill_active' ? 16 : 0.8;
    this.rig.animateSecondary(t, this.curSpeed, swingSpd);
    this.rig.weapon.update(t, dt, swingSpd);
  }

  dispose(): void {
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
