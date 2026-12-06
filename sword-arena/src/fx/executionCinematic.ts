import * as THREE from 'three';
import { HERO_PROFILES } from '../data/threeKingdoms.ts';
import type { HeroId, HeroVisualProfile } from '../data/threeKingdoms.ts';
import type { WeaponId } from '../weapons/specs.ts';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';
import { buildHeroGeneral } from '../models/tkCharacters.ts';
import type { HeroCharacterRig } from '../models/tkCharacters.ts';
import { createTKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';
import type { TKWeaponRig } from '../weapons/threeKingdomsWeapons.ts';

import ougiDragonUrl from '../assets/ougi/ougi_dragon.jpg';
import ougiCrimsonUrl from '../assets/ougi/ougi_crimson.jpg';
import ougiSpearUrl from '../assets/ougi/ougi_spear.jpg';
import ougiOverlordUrl from '../assets/ougi/ougi_overlord.jpg';

export type OugiStyleId = 'dragon' | 'spear' | 'crimson' | 'overlord';
export type OugiStylePref = 'auto' | OugiStyleId;

export interface OugiMeta {
  id: OugiStyleId;
  titleZh: string;
  subtitleZh: string;
  speakerZh: string;
  quoteZh: string;
  sealZh: string;
  imgUrl: string;
  accentHex: string;
  accentNum: number;
  secondaryNum: number;
  /** Where to align the giant calligraphy block so it rests inside the artwork's negative space! */
  textSide: 'left' | 'right';
  durationSec: number;
  /** Time when the Kurosawa black-and-crimson blood-splatter freeze frame starts/ends */
  impactStart: number;
  impactEnd: number;
  /** Time when the full-bleed Naruto-Mobile ink-wash illustration bursts in */
  cardStart: number;
}

export const OUGI_CATALOG: Record<OugiStyleId, OugiMeta> = {
  dragon: {
    id: 'dragon',
    titleZh: '青龙破阵',
    subtitleZh: '水墨绝杀 · 偃月断魂',
    speakerZh: '关羽',
    quoteZh: '「插标卖首之徒，也敢在关某面前放肆！」',
    sealZh: '武圣',
    imgUrl: ougiDragonUrl,
    accentHex: '#4be3a8',
    accentNum: 0x35d494,
    secondaryNum: 0xf4c868,
    textSide: 'left',
    durationSec: 8.6,
    impactStart: 3.35,
    impactEnd: 4.75,
    cardStart: 6.1,
  },
  spear: {
    id: 'spear',
    titleZh: '游龙贯阵',
    subtitleZh: '水墨绝杀 · 血振收枪',
    speakerZh: '赵云',
    quoteZh: '「常山赵子龙在此，七进七出，谁可当锋！」',
    sealZh: '常胜',
    imgUrl: ougiSpearUrl,
    accentHex: '#a8e6ff',
    accentNum: 0x8cdbff,
    secondaryNum: 0xffffff,
    textSide: 'left',
    durationSec: 8.6,
    impactStart: 3.25,
    impactEnd: 4.6,
    cardStart: 6.05,
  },
  crimson: {
    id: 'crimson',
    titleZh: '赤焰旋斩',
    subtitleZh: '水墨绝杀 · 无双天诛',
    speakerZh: '吕布',
    quoteZh: '「天下英雄皆草芥，人中吕布，谁敢一战！」',
    sealZh: '飞将',
    imgUrl: ougiCrimsonUrl,
    accentHex: '#ff6442',
    accentNum: 0xff4c29,
    secondaryNum: 0xffc857,
    textSide: 'right',
    durationSec: 8.4,
    impactStart: 3.3,
    impactEnd: 4.6,
    cardStart: 5.9,
  },
  overlord: {
    id: 'overlord',
    titleZh: '霸王裂空',
    subtitleZh: '水墨绝杀 · 铁誓斩山',
    speakerZh: '主将',
    quoteZh: '「铁誓如山，此刃所指，万军皆破！」',
    sealZh: '铁誓',
    imgUrl: ougiOverlordUrl,
    accentHex: '#ffd166',
    accentNum: 0xffbf3c,
    secondaryNum: 0xe6392e,
    textSide: 'left',
    durationSec: 8.4,
    impactStart: 3.25,
    impactEnd: 4.55,
    cardStart: 5.85,
  },
};

export function resolveOugiStyle(
  pref: OugiStylePref,
  weaponId: WeaponId,
  avatarHeroId: string,
  customSw?: string
): OugiStyleId {
  if (pref !== 'auto') return pref;
  if (customSw) return 'overlord';
  if (weaponId === 'guandao' || weaponId === 'yanling_dao') return 'dragon';
  if (weaponId === 'silver_spear' || weaponId === 'serpent_spear') return 'spear';
  if (weaponId === 'fangtian' || weaponId === 'war_axe') return 'crimson';
  if (avatarHeroId === 'guanyu') return 'dragon';
  if (avatarHeroId === 'zhaoyun') return 'spear';
  if (avatarHeroId === 'lubu') return 'crimson';
  return 'overlord';
}

export interface ExecutionAudioHooks {
  onTimeStop(): void;
  onWhoosh(heavy: boolean): void;
  onInkSlash(): void;
  onSteelRing(hz: number): void;
  onDrum(hits: number, vol: number): void;
  onSealStamp(): void;
}

export interface StartExecutionParams {
  style: OugiStyleId;
  attackerHeroId: string;
  attackerWeaponId: WeaponId;
  attackerCustomSw?: string;
  victimProfile: HeroVisualProfile;
  /** Safe flat open anchor in world space (away from walls/gates) */
  stagePos: THREE.Vector3;
  /** Base yaw of the paired stage (radians) */
  stageYaw: number;
  /** Whether the execution finishes the target (shows head/helm cleave cleanly!) */
  isKill: boolean;
  onComplete: () => void;
}

interface BloodDrop3D {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  active: boolean;
  gravity: number;
}

interface InkSplash2D {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  isGold: boolean;
}

interface InkStroke2D {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  color: string;
  progress: number;
  speed: number;
  alpha: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (v: number): number => {
  const c = clamp01(v);
  return c * c * (3 - 2 * c);
};
const easeOutCubic = (v: number): number => 1 - Math.pow(1 - clamp01(v), 3);
const easeInQuart = (v: number): number => Math.pow(clamp01(v), 4);
const seg = (t: number, a: number, b: number): number => clamp01((t - a) / Math.max(0.001, b - a));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * AAA Paired 3D Execution Cinematic Director
 * (Call of Duty sync-stage isolation + Sekiro/Ghost of Tsushima Kurosawa black-crimson
 * impact freeze frame + Naruto Mobile bespoke sumi-e ink-wash Ougi splash card!)
 */
export class ExecutionCinematicDirector {
  public active = false;
  public currentTime = 0;
  public currentMeta: OugiMeta | null = null;

  private readonly scene: THREE.Scene;
  private readonly mats: TKMaterialBank;
  private readonly audio: ExecutionAudioHooks;

  private stageRoot = new THREE.Group();
  private attackerRig: HeroCharacterRig | null = null;
  private victimRig: HeroCharacterRig | null = null;
  private severedHeadGroup: THREE.Group | null = null;
  private headVel = new THREE.Vector3();
  private headSpin = new THREE.Vector3();
  private headDetached = false;
  private headBounces = 0;

  // Dramatic 3-point chiaroscuro lighting + ground aura disc
  private keyLight = new THREE.SpotLight(0xffdfb0, 8.5, 22, Math.PI * 0.36, 0.55, 1.1);
  private rimLight = new THREE.PointLight(0xd9f2ff, 6.2, 18, 1.2);
  private crimsonLight = new THREE.PointLight(0xff2b22, 0, 14, 1.3);
  private stageBackdropSphere: THREE.Mesh;
  private stageBackdropMat: THREE.MeshBasicMaterial;
  private groundVignette: THREE.Mesh;
  private slashRibbon: THREE.Mesh;
  private slashRibbonMat: THREE.MeshBasicMaterial;
  private shockRing: THREE.Mesh;
  private shockRingMat: THREE.MeshBasicMaterial;
  private spearStreak: THREE.Mesh;
  private spearStreakMat: THREE.MeshBasicMaterial;

  // 3D particles: tumbling blood drops & frozen gold-ink dust embers
  private bloodDrops: BloodDrop3D[] = [];
  private dustPoints: THREE.Points;
  private dustBasePos: Float32Array;

  // Trigger-once sound/VFX cues
  private firedCues = new Set<string>();
  private onCompleteCb: (() => void) | null = null;
  private isKill = true;
  private savedFov = 58;
  private activeCamera: THREE.PerspectiveCamera | null = null;
  private victimNameZh = '';

  // DOM overlay references
  private overlayEl: HTMLElement | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private cardWrapEl: HTMLElement | null = null;
  private cardImgEl: HTMLImageElement | null = null;
  private titleEl: HTMLElement | null = null;
  private subEl: HTMLElement | null = null;
  private sealEl: HTMLElement | null = null;
  private quoteSpeakerEl: HTMLElement | null = null;
  private quoteTextEl: HTMLElement | null = null;
  private shotCaptionEl: HTMLElement | null = null;
  private monochromeEl: HTMLElement | null = null;
  private inkSplashes: InkSplash2D[] = [];
  private inkStrokes: InkStroke2D[] = [];

  // Reusable math vectors
  private tmpCam = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private tmpMat = new THREE.Matrix4();

  constructor(scene: THREE.Scene, mats: TKMaterialBank, audio: ExecutionAudioHooks) {
    this.scene = scene;
    this.mats = mats;
    this.audio = audio;

    this.stageRoot.visible = false;
    this.scene.add(this.stageRoot);

    // 3-point theatrical chiaroscuro lighting locked to paired stage (front-key illuminates faces looking toward -Z!)
    this.keyLight.position.set(-2.4, 4.2, -3.2);
    this.keyLight.intensity = 3.2;
    this.keyLight.target.position.set(0, 1.75, 2.2);
    this.stageRoot.add(this.keyLight, this.keyLight.target);
    this.rimLight.position.set(2.8, 3.6, 5.4);
    this.rimLight.intensity = 2.8;
    this.stageRoot.add(this.rimLight);
    this.crimsonLight.position.set(0, 2.1, 0.2);
    this.stageRoot.add(this.crimsonLight);
    const faceFill = new THREE.PointLight(0xffead2, 2.6, 12, 1.4);
    faceFill.position.set(-0.9, 2.15, 0.8);
    this.stageRoot.add(faceFill);

    // Dark ink sky-dome shell during the Kurosawa monochrome blood-splatter freeze frame!
    this.stageBackdropMat = new THREE.MeshBasicMaterial({
      color: 0x090708,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.stageBackdropSphere = new THREE.Mesh(
      new THREE.SphereGeometry(12.2, 24, 16),
      this.stageBackdropMat
    );
    this.stageBackdropSphere.position.set(0, 2, 1.8);
    this.stageRoot.add(this.stageBackdropSphere);

    // Crisp subtle stone-ink stage grounding disc (adds dramatic theatrical contrast & hides tiny slope wobble)
    const gCanvas = document.createElement('canvas');
    gCanvas.width = 256;
    gCanvas.height = 256;
    const gx = gCanvas.getContext('2d')!;
    const grad = gx.createRadialGradient(128, 128, 22, 128, 128, 126);
    grad.addColorStop(0, 'rgba(12, 9, 8, 0.56)');
    grad.addColorStop(0.6, 'rgba(8, 6, 6, 0.72)');
    grad.addColorStop(1, 'rgba(8, 6, 6, 0.0)');
    gx.fillStyle = grad;
    gx.fillRect(0, 0, 256, 256);
    const gTex = new THREE.CanvasTexture(gCanvas);
    this.groundVignette = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ map: gTex, transparent: true, opacity: 0.72, depthWrite: false })
    );
    this.groundVignette.rotation.x = -Math.PI * 0.5;
    this.groundVignette.position.set(0, 0.025, 2.0);
    this.stageRoot.add(this.groundVignette);

    // Sweeping 3D crescent blade-arc ribbon mesh
    const arcGeo = new THREE.RingGeometry(1.15, 2.38, 36, 1, -Math.PI * 0.65, Math.PI * 1.3);
    arcGeo.rotateX(-Math.PI * 0.5);
    this.slashRibbonMat = new THREE.MeshBasicMaterial({
      color: 0x4be3a8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.slashRibbon = new THREE.Mesh(arcGeo, this.slashRibbonMat);
    this.slashRibbon.visible = false;
    this.stageRoot.add(this.slashRibbon);

    // 3D shockwave ring (pierce / ground slam / dragon step)
    const ringGeo = new THREE.RingGeometry(0.42, 1.05, 32);
    this.shockRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shockRing = new THREE.Mesh(ringGeo, this.shockRingMat);
    this.shockRing.visible = false;
    this.stageRoot.add(this.shockRing);

    // Spear piercing lightning cylinder streak (Zhao Yun!)
    const streakGeo = new THREE.CylinderGeometry(0.03, 0.24, 8.2, 12, 1, true);
    streakGeo.rotateX(Math.PI * 0.5);
    this.spearStreakMat = new THREE.MeshBasicMaterial({
      color: 0xd6f4ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.spearStreak = new THREE.Mesh(streakGeo, this.spearStreakMat);
    this.spearStreak.visible = false;
    this.stageRoot.add(this.spearStreak);

    // Pool of 42 gleaming 3D crimson blood droplets (for decapitation fountain & Chiburi blood-flick!)
    const dropGeo = new THREE.SphereGeometry(0.042, 6, 5);
    dropGeo.scale(0.85, 0.85, 2.1);
    const dropMat = new THREE.MeshBasicMaterial({ color: 0xb80d14 });
    for (let i = 0; i < 42; i++) {
      const m = new THREE.Mesh(dropGeo, dropMat);
      m.visible = false;
      this.stageRoot.add(m);
      this.bloodDrops.push({ mesh: m, vel: new THREE.Vector3(), active: false, gravity: 12.5 });
    }

    // Suspended time-stopped gold-and-ash floating dust embers around the stage!
    const dustCount = 110;
    const dPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dPos[i * 3] = (Math.random() - 0.5) * 11.5;
      dPos[i * 3 + 1] = 0.2 + Math.random() * 4.2;
      dPos[i * 3 + 2] = -3.0 + Math.random() * 11.0;
    }
    this.dustBasePos = new Float32Array(dPos);
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    const dustMat = new THREE.PointsMaterial({
      color: 0xffd890,
      size: 0.065,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.stageRoot.add(this.dustPoints);

    // Preload all 4 ink-wash paintings into browser cache for zero stutter on cut-in!
    Object.values(OUGI_CATALOG).forEach((m) => {
      const img = new Image();
      img.src = m.imgUrl;
    });

    this.bindDom();
  }

  private bindDom(): void {
    this.overlayEl = document.getElementById('ougi-overlay');
    this.canvasEl = document.getElementById('ougi-ink-canvas') as HTMLCanvasElement | null;
    this.ctx = this.canvasEl ? this.canvasEl.getContext('2d') : null;
    this.cardWrapEl = document.getElementById('ougi-card-wrap');
    this.cardImgEl = document.getElementById('ougi-card-img') as HTMLImageElement | null;
    this.titleEl = document.getElementById('ougi-title');
    this.subEl = document.getElementById('ougi-sub');
    this.sealEl = document.getElementById('ougi-seal');
    this.quoteSpeakerEl = document.getElementById('ougi-quote-speaker');
    this.quoteTextEl = document.getElementById('ougi-quote-text');
    this.shotCaptionEl = document.getElementById('ougi-shot-caption');
    this.monochromeEl = document.getElementById('ougi-mono-grade');

    const skipBtn = document.getElementById('btn-ougi-skip');
    skipBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.skip();
    });
  }

  /** Builds a stylized dark-armored tumbling head + war-helm prop synced to victim's colors */
  private buildSeveredHelmHead(victimProfile: HeroVisualProfile): THREE.Group {
    const g = new THREE.Group();
    const darkInkMat = new THREE.MeshStandardMaterial({
      color: 0x1a1514,
      roughness: 0.72,
      metalness: 0.15,
    });
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), darkInkMat);
    skull.scale.set(0.92, 1.08, 0.96);
    g.add(skull);

    // Iconic bronze/gold Han war helmet dome & side cheek-guards
    const helmMat = new THREE.MeshStandardMaterial({
      color: victimProfile.id === 'lubu' ? 0xd4a442 : victimProfile.armorTint ?? 0x3f352e,
      metalness: 0.78,
      roughness: 0.28,
    });
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      helmMat
    );
    dome.position.y = 0.025;
    g.add(dome);
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.124, 0.015, 6, 16), this.mats.brightGold);
    brim.rotation.x = Math.PI * 0.5;
    brim.position.y = 0.028;
    g.add(brim);

    // Crimson plume / twin pheasant feathers for Lu Bu!
    if (victimProfile.id === 'lubu') {
      for (const s of [-1, 1]) {
        const feather = new THREE.Mesh(
          new THREE.ConeGeometry(0.018, 0.58, 5),
          new THREE.MeshStandardMaterial({ color: 0x8b2016, roughness: 0.65 })
        );
        feather.position.set(s * 0.09, 0.28, -0.14);
        feather.rotation.set(-0.68, 0, -s * 0.34);
        g.add(feather);
      }
    } else {
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.24, 7), this.mats.crimsonSilk);
      crest.position.set(0, 0.20, -0.02);
      crest.rotation.x = -0.35;
      g.add(crest);
    }

    // Stylized crimson ink splatter collar ring on underside
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.072, 0.06, 0.03, 10),
      new THREE.MeshBasicMaterial({ color: 0x9e0a10 })
    );
    collar.position.y = -0.11;
    g.add(collar);
    return g;
  }

  public start(camera: THREE.PerspectiveCamera, params: StartExecutionParams): void {
    this.cleanupRigs();
    this.active = true;
    this.currentTime = 0;
    this.firedCues.clear();
    this.inkSplashes = [];
    this.inkStrokes = [];
    this.isKill = params.isKill;
    this.onCompleteCb = params.onComplete;
    this.activeCamera = camera;
    this.savedFov = camera.fov;
    this.victimNameZh = params.victimProfile.nameZh;

    const meta = OUGI_CATALOG[params.style];
    this.currentMeta = meta;

    // Position the isolated flat paired stage
    this.stageRoot.position.copy(params.stagePos);
    this.stageRoot.rotation.set(0, params.stageYaw, 0);
    this.stageRoot.visible = true;

    // Choose the cleanest matching attacker hero profile (respecting player's chosen armor!)
    const profMap = HERO_PROFILES as Record<HeroId | string, HeroVisualProfile>;
    let attProf = profMap[params.attackerHeroId] ?? HERO_PROFILES.guanyu;
    // If player explicitly forced 'dragon' on beardless armor, keep their armor (or honor Guan Yu's beard animation naturally)
    if (params.style === 'dragon' && params.attackerHeroId === 'guanyu') attProf = HERO_PROFILES.guanyu;
    if (params.style === 'spear' && params.attackerHeroId === 'zhaoyun') attProf = HERO_PROFILES.zhaoyun;
    if (params.style === 'crimson' && params.attackerHeroId === 'lubu') attProf = HERO_PROFILES.lubu;

    const attRig = buildHeroGeneral(attProf, this.mats);
    // Swap to player's EXACT active weapon (including all 53 swordsmith weapons!)
    const oldW = attRig.weapon;
    const wParent = oldW.root.parent;
    if (wParent) wParent.remove(oldW.root);
    oldW.dispose();
    const useWeaponId: WeaponId =
      params.attackerCustomSw
        ? params.attackerWeaponId
        : params.style === 'dragon' && params.attackerWeaponId === 'crossbow'
          ? 'guandao'
          : params.style === 'spear' && params.attackerWeaponId === 'crossbow'
            ? 'silver_spear'
            : params.attackerWeaponId;
    const nextW: TKWeaponRig = createTKWeaponRig(useWeaponId, this.mats, {
      swordsmithOverrideId: params.attackerCustomSw,
      shieldColor: attProf.robeColor,
      forHero: true,
    });
    nextW.root.position.set(0, -0.31, 0.025);
    nextW.root.rotation.set(Math.PI * 0.42, 0, 0);
    if (wParent) wParent.add(nextW.root);
    (attRig as { weapon: TKWeaponRig }).weapon = nextW;
    // Hide offhand shields during paired CG to guarantee ZERO face/beard/spear clipping!
    if (nextW.shieldGroup) nextW.shieldGroup.visible = false;
    attRig.telegraphGlint.visible = false;
    this.stageRoot.add(attRig.root);
    this.attackerRig = attRig;

    // Build clean paired victim hero rig!
    const vicRig = buildHeroGeneral(params.victimProfile, this.mats);
    if (vicRig.weapon.shieldGroup) vicRig.weapon.shieldGroup.visible = false;
    vicRig.weapon.root.visible = false; // disarmed & defeated on knees!
    vicRig.telegraphGlint.visible = false;
    this.stageRoot.add(vicRig.root);
    this.victimRig = vicRig;

    // Prepare detachable head/helm prop (hidden until exact blade-contact frame!)
    this.severedHeadGroup = this.buildSeveredHelmHead(params.victimProfile);
    this.severedHeadGroup.visible = false;
    this.headDetached = false;
    this.headBounces = 0;
    this.stageRoot.add(this.severedHeadGroup);

    // Reset 3D VFX
    this.slashRibbon.visible = false;
    this.slashRibbonMat.color.setHex(meta.accentNum);
    this.shockRing.visible = false;
    this.spearStreak.visible = false;
    this.stageBackdropMat.opacity = 0;
    this.crimsonLight.intensity = 0;
    this.rimLight.color.setHex(meta.accentNum);
    for (const d of this.bloodDrops) {
      d.active = false;
      d.mesh.visible = false;
    }

    // Configure DOM overlay + bespoke sumi-e Ougi splash card
    if (this.overlayEl) {
      this.overlayEl.classList.remove('hidden', 'card-active', 'mono-active', 'side-left', 'side-right');
      this.overlayEl.classList.add(meta.textSide === 'right' ? 'side-right' : 'side-left');
      this.overlayEl.style.setProperty('--ougi-accent', meta.accentHex);
    }
    if (this.cardImgEl) this.cardImgEl.src = meta.imgUrl;
    if (this.titleEl) this.titleEl.textContent = meta.titleZh;
    if (this.subEl) this.subEl.textContent = `${meta.subtitleZh} · ${this.isKill ? '斩杀' : '重创'} ${this.victimNameZh}`;
    if (this.sealEl) {
      this.sealEl.textContent = meta.sealZh;
      this.sealEl.classList.remove('stamped');
    }
    if (this.quoteSpeakerEl) this.quoteSpeakerEl.textContent = attProf.nameZh;
    if (this.quoteTextEl) {
      this.quoteTextEl.textContent =
        params.style === 'overlord' && attProf.battleCriesZh[0]
          ? `「${attProf.battleCriesZh[0]}」`
          : meta.quoteZh;
    }
    if (this.cardWrapEl) this.cardWrapEl.classList.remove('show');
    if (this.monochromeEl) this.monochromeEl.style.opacity = '0';
    this.resizeCanvas();

    this.audio.onTimeStop();
    // Apply t=0 immediately so the very first rendered frame is framed cleanly
    this.applyPoseAndCamera(0, 0.016);
  }

  public resizeCanvas(): void {
    if (!this.canvasEl) return;
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    if (this.canvasEl.width !== w || this.canvasEl.height !== h) {
      this.canvasEl.width = w;
      this.canvasEl.height = h;
    }
  }

  /** Jump directly to a timestamp (used by headless QA to inspect every shot for zero clipping!) */
  public scrubTo(tSec: number): void {
    if (!this.active || !this.currentMeta) return;
    const meta = this.currentMeta;
    this.currentTime = Math.max(0, Math.min(meta.durationSec - 0.05, tSec));
    this.inkStrokes = [];
    this.inkSplashes = [];

    const inImpact = this.currentTime >= meta.impactStart && this.currentTime < meta.impactEnd;
    if (inImpact) {
      this.triggerImpactFrameVfx(meta);
      this.firedCues.add('impact');
    }
    if (
      this.isKill &&
      this.currentTime >= meta.impactStart &&
      (meta.id === 'dragon' || meta.id === 'crimson' || meta.id === 'overlord')
    ) {
      this.headDetached = true;
      if (this.victimRig) this.victimRig.headPivot.visible = false;
      if (this.severedHeadGroup) {
        this.severedHeadGroup.visible = true;
        const dtH = this.currentTime - meta.impactStart;
        const arcY = Math.max(0.14, 1.38 + dtH * 1.45 - 0.5 * 4.2 * dtH * dtH);
        this.severedHeadGroup.position.set(0.38 + dtH * 0.65, arcY, -0.25 - dtH * 0.55);
        this.severedHeadGroup.rotation.set(dtH * 4.5, dtH * 2.2, dtH * 3.8);
      }
    } else {
      this.headDetached = false;
      if (this.victimRig) this.victimRig.headPivot.visible = true;
      if (this.severedHeadGroup) this.severedHeadGroup.visible = false;
    }
    if (this.currentTime >= meta.cardStart) {
      this.spawnCardInkBurst(meta);
      this.firedCues.add('card');
    }
    this.applyPoseAndCamera(this.currentTime, 0.016);
    this.render2DInkCanvas(0.02);
  }

  public skip(): void {
    if (!this.active) return;
    this.finish();
  }

  public update(rawDt: number): void {
    if (!this.active || !this.currentMeta) return;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.currentTime += dt;

    if (this.currentTime >= this.currentMeta.durationSec) {
      this.finish();
      return;
    }

    this.applyPoseAndCamera(this.currentTime, dt);
    this.step3DParticles(dt);
    this.render2DInkCanvas(dt);
  }

  private cue(id: string, cond: boolean, fn: () => void): void {
    if (cond && !this.firedCues.has(id)) {
      this.firedCues.add(id);
      fn();
    }
  }

  private spawnBloodBurst(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    count: number,
    speed: number,
    spread: number,
    gravity = 11.5
  ): void {
    let spawned = 0;
    for (const d of this.bloodDrops) {
      if (d.active) continue;
      d.active = true;
      d.mesh.visible = true;
      d.mesh.position.copy(origin);
      const s = speed * (0.48 + Math.random() * 0.85);
      d.vel.set(
        dir.x * s + (Math.random() - 0.5) * spread,
        dir.y * s + Math.random() * spread * 0.65,
        dir.z * s + (Math.random() - 0.5) * spread
      );
      d.gravity = gravity;
      const sc = 0.65 + Math.random() * 1.45;
      d.mesh.scale.set(sc * 0.75, sc * 0.75, sc * 1.9);
      spawned++;
      if (spawned >= count) break;
    }
  }

  /** Fires stylized Kurosawa / Sin-City pitch-black & vivid crimson ink-blood splashes on the 2D overlay canvas! */
  private triggerImpactFrameVfx(meta: OugiMeta): void {
    const w = this.canvasEl?.width || 1280;
    const h = this.canvasEl?.height || 720;

    // 1. Razor-sharp tapered calligraphic blade-slash ribbons (needle-pointed diamond arcs, ZERO blunt round bars!)
    if (meta.id === 'dragon') {
      this.inkStrokes.push(
        { x0: -20, y0: h * 0.56, x1: w + 20, y1: h * 0.34, width: 11, color: '#ffffff', progress: 0.92, speed: 6.5, alpha: 0.98 },
        { x0: -20, y0: h * 0.57, x1: w + 20, y1: h * 0.33, width: 32, color: '#b80a14', progress: 0.88, speed: 5.2, alpha: 0.84 },
        { x0: w * 0.08, y0: h * 0.60, x1: w * 0.96, y1: h * 0.38, width: 18, color: '#070405', progress: 0.85, speed: 4.5, alpha: 0.72 }
      );
    } else if (meta.id === 'spear') {
      this.inkStrokes.push(
        { x0: w * 0.98, y0: h * 0.49, x1: -20, y1: h * 0.51, width: 10, color: '#f2fcff', progress: 0.94, speed: 7.0, alpha: 0.98 },
        { x0: w * 0.78, y0: h * 0.50, x1: w * 0.02, y1: h * 0.47, width: 28, color: '#b80a14', progress: 0.90, speed: 5.2, alpha: 0.86 },
        { x0: w * 0.72, y0: h * 0.51, x1: w * 0.06, y1: h * 0.57, width: 14, color: '#78060c', progress: 0.86, speed: 4.8, alpha: 0.78 }
      );
    } else if (meta.id === 'crimson') {
      this.inkStrokes.push(
        { x0: w * 0.24, y0: -20, x1: w * 0.76, y1: h + 20, width: 26, color: '#e02418', progress: 0.92, speed: 6.2, alpha: 0.90 },
        { x0: w * 0.78, y0: -20, x1: w * 0.22, y1: h + 20, width: 12, color: '#ffffff', progress: 0.94, speed: 6.6, alpha: 0.98 }
      );
    } else {
      this.inkStrokes.push(
        { x0: -20, y0: h * 0.76, x1: w + 20, y1: h * 0.16, width: 13, color: '#ffe8a3', progress: 0.94, speed: 6.4, alpha: 0.98 },
        { x0: -20, y0: h * 0.77, x1: w + 20, y1: h * 0.17, width: 34, color: '#b80a14', progress: 0.90, speed: 5.0, alpha: 0.84 }
      );
    }

    // 2. Authentic Kurosawa / Sumi-e organic wide-fanned crimson blood spray & fine black ink spatter mist!
    const cx = w * (meta.id === 'spear' ? 0.48 : 0.52);
    const cy = h * 0.46;
    for (let i = 0; i < 165; i++) {
      const fan = (Math.random() - 0.5) * (i < 110 ? 0.88 : Math.PI * 1.9);
      const baseAng = meta.id === 'spear' ? Math.PI : -0.22;
      const ang = baseAng + fan;
      const dist = Math.pow(Math.random(), 0.72) * (i < 110 ? w * 0.44 : w * 0.30);
      const spd = 25 + Math.random() * 210;
      const isBlood = Math.random() < 0.76;
      const isFineMist = Math.random() < 0.78;
      const r = isFineMist
        ? 1.2 + Math.random() * 4.4
        : 4.5 + Math.random() * 8.5;
      this.inkSplashes.push({
        x: cx + Math.cos(ang) * dist + (Math.random() - 0.5) * 44,
        y: cy + Math.sin(ang) * dist * 0.62 + (Math.random() - 0.5) * 32,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd * 0.65,
        r,
        color: isBlood ? (Math.random() < 0.5 ? '#9c0810' : Math.random() < 0.75 ? '#c8101a' : '#e0202a') : '#080506',
        alpha: isFineMist ? 0.68 + Math.random() * 0.30 : 0.78 + Math.random() * 0.18,
        life: 0,
        maxLife: 1.25 + Math.random() * 0.25,
        isGold: false,
      });
    }
  }

  /** Spawns golden leaf & sumi-e droplets floating over the final Naruto-Mobile ink-wash Ougi splash card! */
  private spawnCardInkBurst(meta: OugiMeta): void {
    const w = this.canvasEl?.width || 1280;
    const h = this.canvasEl?.height || 720;
    for (let i = 0; i < 62; i++) {
      const isGold = Math.random() < 0.58;
      this.inkSplashes.push({
        x: Math.random() * w,
        y: h * (0.1 + Math.random() * 0.85),
        vx: (meta.textSide === 'left' ? 1 : -1) * (18 + Math.random() * 95),
        vy: -14 - Math.random() * 48,
        r: isGold ? 1.8 + Math.random() * 4.5 : 3 + Math.random() * 14,
        color: isGold ? meta.accentHex : Math.random() < 0.35 ? '#a80f18' : '#0b0909',
        alpha: isGold ? 0.92 : 0.48,
        life: 0,
        maxLife: 2.2 + Math.random() * 1.4,
        isGold,
      });
    }
  }

  private setCameraLocal(
    lx: number, ly: number, lz: number,
    tx: number, ty: number, tz: number,
    fov: number,
    shakeAmp = 0
  ): void {
    if (!this.activeCamera) return;
    this.stageRoot.updateMatrixWorld(true);
    this.tmpMat.copy(this.stageRoot.matrixWorld);
    this.tmpCam.set(lx, ly, lz).applyMatrix4(this.tmpMat);
    this.tmpLook.set(tx, ty, tz).applyMatrix4(this.tmpMat);
    if (shakeAmp > 0) {
      this.tmpCam.x += (Math.random() - 0.5) * shakeAmp;
      this.tmpCam.y += (Math.random() - 0.5) * shakeAmp;
      this.tmpLook.x += (Math.random() - 0.5) * shakeAmp * 0.6;
      this.tmpLook.y += (Math.random() - 0.5) * shakeAmp * 0.6;
    }
    this.activeCamera.position.copy(this.tmpCam);
    this.activeCamera.lookAt(this.tmpLook);
    if (Math.abs(this.activeCamera.fov - fov) > 0.05) {
      this.activeCamera.fov = fov;
      this.activeCamera.updateProjectionMatrix();
    }
  }

  /** Grounded kneeling victim pose (both knees touching paving stones at y=0, zero floor-sinking!) */
  private poseVictimKneel(rig: HeroCharacterRig, t: number, headDroop = 0.36, slump = 0.24): void {
    const breath = Math.sin(t * 5.2) * 0.03;
    rig.root.position.set(0, -0.41, 0);
    rig.root.rotation.set(0, 0, 0);
    rig.torsoPivot.rotation.set(slump + breath, 0, 0);
    rig.headPivot.rotation.set(headDroop + breath * 1.3, 0, 0);
    rig.rHip.rotation.set(-0.12, 0, -0.10);
    rig.lHip.rotation.set(-0.12, 0, 0.10);
    rig.rKnee.rotation.set(1.56, 0, 0);
    rig.lKnee.rotation.set(1.56, 0, 0);
    // Exhausted arms resting forward toward thighs/ground
    rig.rShoulder.rotation.set(-0.42, 0.15, -0.18);
    rig.rElbow.rotation.set(-0.55, 0, 0);
    rig.lShoulder.rotation.set(-0.42, -0.15, 0.18);
    rig.lElbow.rotation.set(-0.55, 0, 0);
    rig.capePivot.rotation.x = 0.22 + Math.sin(t * 2.1) * 0.04;
  }

  /** Smooth collapse from kneeling onto the flagstones (forward = +1, backward = -1) */
  private poseVictimCollapse(rig: HeroCharacterRig, p: number, dir: 1 | -1): void {
    const e = easeInQuart(p);
    if (dir === -1) {
      // Slump backwards onto stone
      rig.root.position.set(0, lerp(-0.41, 0.12, e), lerp(0, -0.58, e));
      rig.root.rotation.set(lerp(0, -Math.PI * 0.48, e), 0, lerp(0, 0.14, e));
      rig.torsoPivot.rotation.set(lerp(0.24, -0.18, e), 0, 0);
    } else {
      // Pitch heavily face-down forward! (Classic Zhao Yun post-pierce delayed fall!)
      rig.root.position.set(0, lerp(-0.41, 0.12, e), lerp(0, 0.56, e));
      rig.root.rotation.set(lerp(0, Math.PI * 0.49, e), 0, lerp(0, -0.1, e));
      rig.torsoPivot.rotation.set(lerp(0.32, 0.12, e), 0, 0);
    }
    rig.rShoulder.rotation.set(lerp(-0.42, -1.25, e), 0, lerp(-0.2, -0.78, e));
    rig.lShoulder.rotation.set(lerp(-0.42, -1.15, e), 0, lerp(0.2, 0.85, e));
    rig.rKnee.rotation.set(lerp(1.56, 0.32, e), 0, 0);
    rig.lKnee.rotation.set(lerp(1.56, 0.24, e), 0, 0);
  }

  /** Analytical beard-stroke pose for Guan Yu (left hand glides below chin across ebony beard — clearly visible, ZERO clipping!) */
  private poseLeftHandStrokeBeard(rig: HeroCharacterRig, phase: number): void {
    const stroke = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2); // 0 -> 1 -> 0 downward sweep
    rig.lShoulder.rotation.set(-1.12 - stroke * 0.14, 0.10, 0.26);
    rig.lElbow.rotation.set(-1.02 + stroke * 0.30, 0.16, -0.82 + stroke * 0.12);
    if (rig.beardPivot) {
      rig.beardPivot.rotation.x = 0.06 + stroke * 0.16;
      rig.beardPivot.rotation.z = Math.sin(phase * Math.PI * 2) * 0.04;
    }
  }

  private resetAttackerNeutral(rig: HeroCharacterRig): void {
    rig.root.rotation.set(0, Math.PI, 0); // face -Z toward victim at origin!
    rig.torsoPivot.rotation.set(0, 0, 0);
    rig.headPivot.rotation.set(0, 0, 0);
    rig.rHip.rotation.set(0, 0, 0);
    rig.lHip.rotation.set(0, 0, 0);
    rig.rKnee.rotation.set(0, 0, 0);
    rig.lKnee.rotation.set(0, 0, 0);
    rig.rShoulder.rotation.set(0, 0, 0);
    rig.rElbow.rotation.set(0, 0, 0);
    rig.lShoulder.rotation.set(0, 0, 0);
    rig.lElbow.rotation.set(0, 0, 0);
    rig.weapon.root.rotation.set(Math.PI * 0.42, 0, 0);
  }

  private applyPoseAndCamera(t: number, dt: number): void {
    const meta = this.currentMeta;
    const att = this.attackerRig;
    const vic = this.victimRig;
    if (!meta || !att || !vic) return;

    this.resetAttackerNeutral(att);

    // Suspended time-stopped gold dust embers
    const attr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const inImpact = t >= meta.impactStart && t < meta.impactEnd;
    const driftSpeed = inImpact ? 0.04 : 0.28;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] = this.dustBasePos[i + 1] + Math.sin(t * driftSpeed + i) * 0.18;
      arr[i] = this.dustBasePos[i] + Math.cos(t * driftSpeed * 0.8 + i) * 0.12;
    }
    attr.needsUpdate = true;

    // Monochrome Kurosawa black-and-crimson blood-splatter freeze frame control!
    if (this.overlayEl && this.monochromeEl) {
      if (inImpact) {
        this.overlayEl.classList.add('mono-active');
        const fade = Math.min(1, seg(t, meta.impactStart, meta.impactStart + 0.08) * 1.2) *
          (1 - seg(t, meta.impactEnd - 0.16, meta.impactEnd));
        this.monochromeEl.style.opacity = String(clamp01(fade));
        this.stageBackdropMat.opacity = clamp01(fade * 0.94);
        this.crimsonLight.intensity = 11.5 * fade;
      } else {
        this.overlayEl.classList.remove('mono-active');
        this.monochromeEl.style.opacity = '0';
        // Dramatic dark-ink atmospheric time-stop isolation (dissolves background clutter/tents into moody sumi-e shadow!)
        this.stageBackdropMat.opacity = t >= meta.cardStart ? 0.96 : 0.72;
        this.crimsonLight.intensity = 0;
      }
    }

    // Naruto-Mobile final ink-wash splash card transition (declarative classes so BOTH live play & scrub work 100%!)
    const showCard = t >= meta.cardStart;
    const showSeal = t >= meta.cardStart + 0.42;
    if (this.overlayEl) this.overlayEl.classList.toggle('card-active', showCard);
    if (this.cardWrapEl) this.cardWrapEl.classList.toggle('show', showCard);
    if (this.sealEl) this.sealEl.classList.toggle('stamped', showSeal);
    if (showCard) {
      this.cue('card', true, () => {
        this.audio.onInkSlash();
        this.audio.onDrum(2, 0.72);
        this.inkStrokes = [];
        this.inkSplashes = [];
        this.spawnCardInkBurst(meta);
        if (this.overlayEl) this.overlayEl.classList.add('card-active');
        if (this.cardWrapEl) this.cardWrapEl.classList.add('show');
      });
      this.cue('seal', t >= meta.cardStart + 0.42, () => {
        this.audio.onSealStamp();
        if (this.sealEl) this.sealEl.classList.add('stamped');
      });
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '';
      // Still gently ease last 3D hero pose beneath the semi-transparent wipe edge
    }

    // Gentle cape & plume breeze (almost frozen during impact frame!)
    att.animateSecondary(inImpact ? meta.impactStart : t * 0.55, inImpact ? 0.05 : 1.4, inImpact ? 0 : 1.0);
    att.weapon.update(t, dt, inImpact ? 0.2 : 3.2);

    // ════════ Dispatch exact hand-choreographed multi-shot 3D script! ════════
    if (meta.id === 'dragon') {
      this.choreographDragon(t, att, vic, meta);
    } else if (meta.id === 'spear') {
      this.choreographSpear(t, att, vic, meta);
    } else if (meta.id === 'crimson') {
      this.choreographCrimson(t, att, vic, meta);
    } else {
      this.choreographOverlord(t, att, vic, meta);
    }
  }

  /**
   * 1. 青龙破阵（关羽）：
   * 铁面抚须特写 → 拖刀蓄势双人对峙 → 一刀横斩 → 黑白血渍断首慢镜定格 → 往前踏步收刀再抚长须 → 水墨奥义图！
   */
  private choreographDragon(t: number, att: HeroCharacterRig, vic: HeroCharacterRig, meta: OugiMeta): void {
    const hY = (att.profile.heightScale || 1.14) * 1.695; // true world head height (1.93m for Guan Yu!)
    this.poseVictimKneel(vic, t, 0.38, 0.28);

    if (t < 1.55) {
      // Shot 1 · 铁面抚须（3/4 英雄近景 — 完整展现枣红铁面、青巾、丹凤眼、飘逸长髯与抚须左手 + 偃月刀！）
      const p = seg(t, 0, 1.55);
      att.root.position.set(0, 0, 3.2);
      att.torsoPivot.rotation.set(0.02, -0.14, 0);
      att.headPivot.rotation.set(0.04, 0.16, 0); // cool stern gaze right past lens!
      // Plant Guandao upright on right side, blade gleaming cleanly in frame!
      att.rShoulder.rotation.set(-0.26, 0, -0.26);
      att.rElbow.rotation.set(-0.48, 0, 0);
      att.weapon.root.rotation.set(0.16, 0, 0.08);
      this.poseLeftHandStrokeBeard(att, p * 1.45);
      this.slashRibbon.visible = false;
      this.shockRing.visible = false;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '一 · 铁面抚须';
      this.setCameraLocal(
        lerp(-0.62, -0.44, smooth(p)),
        lerp(hY - 0.16, hY - 0.08, smooth(p)),
        lerp(1.06, 1.24, smooth(p)),
        0.02, hY - 0.20, 3.2,
        lerp(38, 34, smooth(p))
      );
    } else if (t < 2.65) {
      // Shot 2 · 拖刀蓄势（双雄对峙低机位：前景跪地敌将，远端关羽沉腰拖刀！）
      const p = smooth(seg(t, 1.55, 2.65));
      this.cue('drag_drum', true, () => this.audio.onDrum(1, 0.55));
      att.root.position.set(0, -0.12 * p, lerp(3.2, 3.45, p));
      att.torsoPivot.rotation.set(0.20 * p, -0.78 * p, 0);
      att.headPivot.rotation.set(-0.08 * p, 0.72 * p, 0);
      att.rHip.rotation.set(-0.42 * p, 0, -0.18 * p);
      att.lHip.rotation.set(0.45 * p, 0, 0.14 * p);
      att.rKnee.rotation.set(0.58 * p, 0, 0);
      att.lKnee.rotation.set(0.42 * p, 0, 0);
      // Sweeping Guandao back behind right hip ready to cleave!
      att.rShoulder.rotation.set(0.48 * p, -0.45 * p, -0.78 * p);
      att.rElbow.rotation.set(-0.22, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.58, 0, -0.25);
      att.lShoulder.rotation.set(-0.62 * p, 0.35 * p, 0.25);
      att.lElbow.rotation.set(-0.75 * p, 0, 0);

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '二 · 拖刀蓄势';
      this.setCameraLocal(
        lerp(1.25, 0.88, p),
        lerp(0.95, 1.12, p),
        lerp(-1.55, -1.25, p),
        0.0, 1.18, 2.35,
        42
      );
    } else if (t < meta.impactStart) {
      // Shot 3 · 一刀绝斩（暴冲贴近 + 200° 青金半月横斩！）
      const p = seg(t, 2.65, meta.impactStart);
      const dash = easeOutCubic(clamp01(p * 1.35));
      const swing = smooth(seg(p, 0.25, 0.96));
      this.cue('drag_whoosh', true, () => this.audio.onWhoosh(true));

      att.root.position.set(lerp(0, -0.35, dash), -0.08, lerp(3.45, 1.62, dash));
      att.torsoPivot.rotation.set(0.22, lerp(-0.92, 1.12, swing), 0);
      att.headPivot.rotation.set(-0.08, lerp(0.8, -0.82, swing), 0);
      att.rHip.rotation.set(-0.48, 0, -0.15);
      att.lHip.rotation.set(0.52, 0, 0.15);
      att.rKnee.rotation.set(0.52, 0, 0);
      att.rShoulder.rotation.set(-1.12, lerp(-0.95, 1.28, swing), -1.32);
      att.rElbow.rotation.set(-0.14, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.50, 0, 0);
      att.lShoulder.rotation.set(-0.85, 0.65, 0.45);
      att.lElbow.rotation.set(-0.62, 0, 0);

      // Emerald-gold sweeping crescent slash ribbon across victim's collar height!
      this.slashRibbon.visible = swing > 0.18;
      this.slashRibbon.position.set(0, 1.18, 0.32);
      this.slashRibbon.rotation.set(0.16, lerp(1.6, -0.8, swing), -0.14);
      this.slashRibbonMat.opacity = Math.sin(swing * Math.PI) * 0.92;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '三 · 偃月绝斩';
      this.setCameraLocal(
        lerp(2.75, 2.15, dash),
        lerp(1.26, 1.38, dash),
        lerp(1.45, 0.42, dash),
        0.0, 1.18, 0.55,
        lerp(44, 52, swing),
        swing > 0.72 ? 0.10 : 0
      );
    } else if (t < meta.impactEnd) {
      // Shot 4 · 墨血断首定格（黑底 + 猩红飞溅血渍水墨定格 1.40s + 战盔头颅慢镜翻滚弹地！）
      const p = seg(t, meta.impactStart, meta.impactEnd);
      this.cue('impact', true, () => {
        this.audio.onInkSlash();
        this.audio.onSteelRing(640);
        this.audio.onDrum(2, 0.78);
        this.triggerImpactFrameVfx(meta);
        this.spawnBloodBurst(
          new THREE.Vector3(0, 1.24, 0.02),
          new THREE.Vector3(0.25, 0.92, -0.35).normalize(),
          34, 4.6, 2.8, 5.2
        );
        if (this.severedHeadGroup && this.isKill) {
          this.headDetached = true;
          vic.headPivot.visible = false;
          this.severedHeadGroup.visible = true;
          this.severedHeadGroup.position.set(0, 1.32, 0.02);
          this.headVel.set(0.75, 2.35, -0.92);
          this.headSpin.set(5.4, 2.6, -4.8);
        }
      });

      // Attacker frozen in majestic follow-through!
      att.root.position.set(-0.38, -0.06, 1.48);
      att.torsoPivot.rotation.set(0.18, 1.18 + p * 0.08, 0);
      att.headPivot.rotation.set(-0.06, -0.95, 0);
      att.rShoulder.rotation.set(-1.08, 1.35, -1.28);
      att.weapon.root.rotation.set(Math.PI * 0.5, 0, 0);
      att.lShoulder.rotation.set(-0.45, 0.55, 0.42);
      // Victim stays frozen upright briefly on knees as severed dark helm arcs & bounces!
      vic.torsoPivot.rotation.set(0.12 - p * 0.22, 0, p * 0.08);

      this.slashRibbon.visible = true;
      this.slashRibbon.position.set(0, 1.22, 0.15);
      this.slashRibbon.rotation.set(0.14, -0.55, -0.18);
      this.slashRibbonMat.color.setHex(0xe81722);
      this.slashRibbonMat.opacity = (1 - p) * 0.85;

      this.shockRing.visible = true;
      this.shockRing.position.set(0, 1.22, 0);
      this.shockRing.rotation.set(Math.PI * 0.42, 0, 0);
      const rScale = 0.6 + easeOutCubic(p) * 3.8;
      this.shockRing.scale.setScalar(rScale);
      this.shockRingMat.color.setHex(0xff2b2b);
      this.shockRingMat.opacity = (1 - p) * 0.65;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '';
      this.setCameraLocal(
        lerp(2.45, 2.12, p),
        lerp(1.18, 0.88, p),
        lerp(-0.18, -0.68, p),
        0.16, lerp(1.16, 0.72, p), 0.12,
        lerp(42, 34, p),
        p < 0.18 ? 0.14 * (1 - p / 0.18) : 0
      );
    } else {
      // Shot 5 · 踏步收刀·再抚长须（敌将仰倒，关羽沉稳往前迈一步，立刀顿地，从容再抹长须！）
      const p = seg(t, meta.impactEnd, meta.cardStart);
      this.slashRibbon.visible = false;
      this.shockRing.visible = false;
      this.slashRibbonMat.color.setHex(meta.accentNum);

      // Only collapse dead on lethal execution; on non-lethal heavy Ougi stay wounded on knees with head intact!
      if (this.isKill) {
        this.poseVictimCollapse(vic, clamp01(p * 1.45), -1);
      } else {
        this.poseVictimKneel(vic, t, 0.58, 0.44);
      }

      // Guan Yu takes ONE deliberate commanding step forward from z=1.48 -> z=0.65
      const stepP = smooth(seg(p, 0.0, 0.46));
      const stride = Math.sin(stepP * Math.PI);
      this.cue('step_plant', p >= 0.42, () => {
        this.audio.onSteelRing(410);
        this.audio.onDrum(1, 0.42);
      });
      att.root.position.set(lerp(-0.38, -0.18, stepP), stride * 0.04, lerp(1.48, 0.58, stepP));
      att.root.rotation.set(0, lerp(Math.PI * 1.06, Math.PI * 0.92, stepP), 0);
      att.rHip.rotation.set(stride * 0.36, 0, 0);
      att.lHip.rotation.set(-stride * 0.36, 0, 0);
      att.rKnee.rotation.set(Math.max(0, stride * 0.42), 0, 0);
      att.torsoPivot.rotation.set(0.02, -0.12, 0);
      att.headPivot.rotation.set(0.04, 0.22, 0);
      // Plant Guandao tall & noble at right side
      att.rShoulder.rotation.set(-0.24, 0, -0.22);
      att.rElbow.rotation.set(-0.55, 0, 0);
      att.weapon.root.rotation.set(0.15, 0, 0.06);
      // Calm, dignified second beard stroke!
      this.poseLeftHandStrokeBeard(att, seg(p, 0.32, 0.98) * 1.1);

      if (this.shotCaptionEl && t < meta.cardStart) this.shotCaptionEl.textContent = '四 · 踏步拂须';
      this.setCameraLocal(
        lerp(-1.05, -0.78, smooth(p)),
        lerp(hY - 0.34, hY - 0.12, smooth(p)),
        lerp(-1.68, -1.32, smooth(p)),
        -0.12, hY - 0.16, lerp(1.18, 0.55, stepP),
        lerp(39, 34, smooth(p))
      );
    }
  }

  /**
   * 2. 游龙贯阵（赵云 — 100% 精准还原哥们描述的分镜！！）：
   * 敌背过肩看远方止步赵云 → 龙胆寒眸与枪尖特写 → 疾电直线贯穿 → 黑白红血墨定格 → 穿身背对振枪甩血 + 敌将应声倒地 → 水墨奥义图！
   */
  private choreographSpear(t: number, att: HeroCharacterRig, vic: HeroCharacterRig, meta: OugiMeta): void {
    this.poseVictimKneel(vic, t, 0.34, 0.26);

    if (t < 1.60) {
      // Shot 1 · 敌背过肩仰望：敌人跪在前景，赵云在远处 (z = +6.4m) 猛然止步凝煞！
      const p = seg(t, 0, 1.60);
      const halt = easeOutCubic(clamp01(p * 3.0));
      att.root.position.set(0, -0.05 * (1 - halt), lerp(7.0, 6.25, halt));
      att.torsoPivot.rotation.set(0.06, -0.28, 0);
      att.headPivot.rotation.set(0.04, 0.26, 0);
      // Hold Dragon Spear poised low-diagonal, crimson tassel ruffling in silence
      att.rShoulder.rotation.set(0.18, -0.2, -0.26);
      att.rElbow.rotation.set(-0.35, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.44, 0, 0.12);
      att.lShoulder.rotation.set(-0.32, 0.18, 0.22);
      att.lElbow.rotation.set(-0.48, 0, 0);
      att.capePivot.rotation.x = 0.42 * (1 - halt) + 0.18 + Math.sin(t * 3.4) * 0.06;

      this.spearStreak.visible = false;
      this.shockRing.visible = false;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '一 · 止步凝煞';
      // Camera tucked over left shoulder of kneeling enemy (right-third foreground) so distant silver Zhao Yun stands 100% UNOBSTRUCTED!
      this.setCameraLocal(
        lerp(-1.26, -1.10, smooth(p)),
        lerp(1.56, 1.48, smooth(p)),
        lerp(-2.42, -2.18, smooth(p)),
        0.22, 1.32, 5.2,
        lerp(40, 35, smooth(p))
      );
    } else if (t < 2.50) {
      // Shot 2 · 龙胆寒眸 · 银枪平架特写（极窄 25° 长焦切镜！）
      const p = smooth(seg(t, 1.60, 2.50));
      this.cue('spear_lock', true, () => this.audio.onSteelRing(880));
      att.root.position.set(0, -0.10 * p, 6.25);
      att.torsoPivot.rotation.set(0.14 * p, -0.52 * p, 0);
      att.headPivot.rotation.set(-0.04, 0.50 * p, 0);
      att.rShoulder.rotation.set(-0.78 * p, -0.15, -0.18);
      att.rElbow.rotation.set(-0.42 * p, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.50, 0, 0);
      att.lShoulder.rotation.set(-0.88 * p, 0.58 * p, 0.12);
      att.lElbow.rotation.set(-0.55 * p, 0, 0);

      // Subtle glowing charging ring around spear shaft
      this.shockRing.visible = true;
      this.shockRing.position.set(0.18, 1.32, 5.15);
      this.shockRing.rotation.set(0, 0, t * 4);
      this.shockRing.scale.setScalar(lerp(0.75, 0.22, p));
      this.shockRingMat.color.setHex(0xb8ecff);
      this.shockRingMat.opacity = 0.55 * p;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '二 · 枪尖聚芒';
      const sHY = (att.profile.heightScale || 1.08) * 1.695;
      this.setCameraLocal(
        lerp(0.52, 0.36, p),
        sHY - 0.10,
        lerp(4.15, 4.55, p),
        0.04, sHY - 0.12, 6.25,
        lerp(32, 27, p)
      );
    } else if (t < meta.impactStart) {
      // Shot 3 · 疾电贯胸（暴冲 6.25m 直线穿透跪地敌将！）
      const p = seg(t, 2.50, meta.impactStart);
      const rush = easeInQuart(clamp01(p * 1.15));
      this.cue('spear_whoosh', true, () => this.audio.onWhoosh(true));

      // Slight +0.26m lateral pass-by keeps armor plates clean while spear drives straight through victim chest!
      att.root.position.set(lerp(0, 0.28, rush), -0.16, lerp(6.25, 0.85, rush));
      att.torsoPivot.rotation.set(0.42, -0.25, 0);
      att.headPivot.rotation.set(-0.26, 0.22, 0);
      att.rHip.rotation.set(-0.62, 0, 0);
      att.lHip.rotation.set(0.68, 0, 0);
      att.rKnee.rotation.set(0.55, 0, 0);
      att.rShoulder.rotation.set(-1.38, 0.08, -0.05);
      att.rElbow.rotation.set(-0.08, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.48, 0, 0);
      att.lShoulder.rotation.set(0.45, 0.15, 0.35);

      this.spearStreak.visible = true;
      this.spearStreak.position.set(0.06, 0.96, lerp(4.2, 0.4, rush));
      this.spearStreakMat.opacity = clamp01(p * 1.6) * 0.82;
      this.shockRing.visible = p > 0.65;
      this.shockRing.position.set(0, 0.96, 0.2);
      this.shockRing.rotation.set(0, 0, 0);
      this.shockRing.scale.setScalar(0.5 + (p - 0.65) * 6.5);
      this.shockRingMat.opacity = 0.85;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '三 · 游龙贯胸';
      this.setCameraLocal(
        lerp(0.95, 2.55, rush),
        lerp(0.98, 1.06, rush),
        lerp(-1.95, -0.55, rush),
        0.04, 1.02, lerp(1.6, 0.1, rush),
        lerp(42, 56, rush),
        p > 0.78 ? 0.12 : 0
      );
    } else if (t < meta.impactEnd) {
      // Shot 4 · 墨血贯穿定格（黑白红水墨冲击帧 1.35s！背部炸出猩红血瀑！）
      const p = seg(t, meta.impactStart, meta.impactEnd);
      this.cue('impact', true, () => {
        this.audio.onInkSlash();
        this.audio.onSteelRing(960);
        this.audio.onDrum(2, 0.8);
        this.triggerImpactFrameVfx(meta);
        // Back exit blood burst erupting out behind the kneeling enemy (-Z)!
        this.spawnBloodBurst(
          new THREE.Vector3(0, 0.96, -0.22),
          new THREE.Vector3(0.05, 0.32, -1.0).normalize(),
          36, 5.8, 2.4, 4.8
        );
      });

      att.root.position.set(0.28, -0.14, 0.72 - p * 0.25);
      att.torsoPivot.rotation.set(0.36, -0.18, 0);
      att.rShoulder.rotation.set(-1.42, 0.12, -0.04);
      att.rElbow.rotation.set(-0.05, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.49, 0, 0);
      // Victim arched backward slightly from piercing impact
      vic.torsoPivot.rotation.set(-0.14 - p * 0.08, 0, 0);
      vic.headPivot.rotation.set(-0.28, 0, 0.08);
      vic.rShoulder.rotation.set(0.28, 0, -0.68);
      vic.lShoulder.rotation.set(0.28, 0, 0.68);

      this.spearStreak.visible = true;
      this.spearStreak.position.set(0.02, 0.96, -0.8);
      this.spearStreakMat.color.setHex(0xffffff);
      this.spearStreakMat.opacity = (1 - p) * 0.92;

      this.shockRing.visible = true;
      this.shockRing.position.set(0, 0.96, -0.25);
      this.shockRing.rotation.set(0, 0, 0);
      this.shockRing.scale.setScalar(0.8 + easeOutCubic(p) * 4.2);
      this.shockRingMat.color.setHex(0xff262e);
      this.shockRingMat.opacity = (1 - p) * 0.75;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '';
      this.setCameraLocal(
        lerp(2.85, 2.52, p),
        lerp(1.04, 0.96, p),
        lerp(-0.42, -0.92, p),
        0.04, 0.96, -0.15,
        lerp(40, 34, p),
        p < 0.16 ? 0.15 * (1 - p / 0.16) : 0
      );
    } else {
      // Shot 5 · 穿身背对·振枪甩血（血振 Chiburi！）→ 后方跪地敌将应声前扑倒地！
      const p = seg(t, meta.impactEnd, meta.cardStart);
      this.spearStreak.visible = false;
      this.shockRing.visible = false;

      // Zhao Yun stands calmly 2.5m past the enemy, back turned to them!
      const slide = easeOutCubic(clamp01(p * 3.2));
      att.root.position.set(0.32, 0, lerp(-1.25, -2.45, slide));
      att.root.rotation.set(0, Math.PI * 0.86, 0);
      att.torsoPivot.rotation.set(0.04, 0.16, 0);
      att.headPivot.rotation.set(0.05, -0.22, 0);
      att.lShoulder.rotation.set(-0.22, 0.12, 0.18);
      att.lElbow.rotation.set(-0.42, 0, 0);

      // Crisp two-beat spear blood-flick (`血振`)!
      const flick1 = Math.sin(clamp01(seg(p, 0.24, 0.44)) * Math.PI);
      const flick2 = Math.sin(clamp01(seg(p, 0.48, 0.68)) * Math.PI);
      const flick = flick1 * 0.75 + flick2 * 1.15;
      att.rShoulder.rotation.set(-0.42 - flick * 0.35, -0.15 + flick * 0.55, -0.45 - flick * 0.48);
      att.rElbow.rotation.set(-0.38 + flick * 0.32, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.52 + flick * 0.24, 0, -0.15 - flick * 0.32);

      this.cue('chiburi_1', p >= 0.30, () => {
        this.audio.onWhoosh(false);
        this.audio.onSteelRing(1120);
        this.spawnBloodBurst(
          new THREE.Vector3(1.15, 0.92, -2.95),
          new THREE.Vector3(0.85, -0.15, -0.5).normalize(),
          14, 3.8, 1.4, 9.5
        );
      });
      this.cue('chiburi_2', p >= 0.54, () => {
        this.audio.onWhoosh(false);
        this.audio.onSteelRing(1260);
        this.spawnBloodBurst(
          new THREE.Vector3(1.22, 0.85, -3.10),
          new THREE.Vector3(0.92, -0.22, -0.35).normalize(),
          18, 4.4, 1.6, 10.5
        );
      });

      // Right after the second blood flick, the kneeling enemy behind Zhao Yun silently pitches forward & dies (only on lethal kill)!
      if (p < 0.56 || !this.isKill) {
        this.poseVictimKneel(vic, meta.impactEnd, 0.58, 0.38);
      } else {
        this.cue('vic_thud', p >= 0.84, () => this.audio.onDrum(1, 0.45));
        this.poseVictimCollapse(vic, seg(p, 0.56, 0.88), 1);
      }

      if (this.shotCaptionEl && t < meta.cardStart) this.shotCaptionEl.textContent = '四 · 振枪甩血';
      const sHY2 = (att.profile.heightScale || 1.08) * 1.695;
      this.setCameraLocal(
        lerp(-0.78, -1.08, smooth(p)),
        lerp(sHY2 - 0.22, sHY2 - 0.14, smooth(p)),
        lerp(-4.95, -4.65, smooth(p)),
        0.18, sHY2 - 0.38, -1.55,
        lerp(40, 36, smooth(p))
      );
    }
  }

  /** 3. 赤焰旋斩（吕布 / 方天画戟 / 宣花大斧） */
  private choreographCrimson(t: number, att: HeroCharacterRig, vic: HeroCharacterRig, meta: OugiMeta): void {
    this.poseVictimKneel(vic, t, 0.12, 0.16); // enemy looks up in terror!

    if (t < 1.45) {
      const p = smooth(seg(t, 0, 1.45));
      att.root.position.set(0, 0, 2.85);
      att.headPivot.rotation.set(lerp(0.18, -0.06, p), 0.12, 0);
      att.rShoulder.rotation.set(-0.32, -0.18, -0.38);
      att.rElbow.rotation.set(-0.42, 0, 0);
      att.weapon.root.rotation.set(0.28, 0, 0.14);
      att.lShoulder.rotation.set(-0.18, 0, 0.28);
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '一 · 魔神俯瞰';
      const lHY = (att.profile.heightScale || 1.19) * 1.695;
      this.setCameraLocal(lerp(0.72, 0.48, p), lerp(lHY - 0.65, lHY - 0.35, p), lerp(0.85, 1.15, p), 0, lHY - 0.04, 2.85, 36);
    } else if (t < 2.55) {
      const p = seg(t, 1.45, 2.55);
      this.cue('lu_jump', true, () => { this.audio.onWhoosh(true); this.audio.onDrum(1, 0.58); });
      const arc = Math.sin(clamp01(p * 0.92) * Math.PI * 0.5);
      att.root.position.set(0, arc * 3.25, lerp(2.85, 1.25, smooth(p)));
      att.root.rotation.set(0, Math.PI + p * Math.PI * 2, 0);
      att.torsoPivot.rotation.set(0.25, 0, 0);
      att.rShoulder.rotation.set(-2.45, 0, -0.45);
      att.rElbow.rotation.set(-0.22, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.38, 0, 0);
      att.lShoulder.rotation.set(-1.95, 0.3, 0.5);
      this.slashRibbon.visible = true;
      this.slashRibbon.position.set(0, att.root.position.y + 1.5, att.root.position.z);
      this.slashRibbon.rotation.set(0.32, t * 14, 0.22);
      this.slashRibbonMat.color.setHex(0xff4c29);
      this.slashRibbonMat.opacity = 0.85;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '二 · 腾空旋戟';
      this.setCameraLocal(2.85 * Math.cos(p * 1.1), 1.15 + arc * 1.4, -1.6 + Math.sin(p) * 1.4, 0, 1.2 + arc * 2.2, 1.5, 48);
    } else if (t < meta.impactStart) {
      const p = easeInQuart(seg(t, 2.55, meta.impactStart));
      this.cue('lu_drop', true, () => this.audio.onWhoosh(true));
      att.root.position.set(0, lerp(3.25, 0.0, p), lerp(1.25, 1.42, p));
      att.torsoPivot.rotation.set(lerp(-0.25, 0.48, p), 0, 0);
      att.rShoulder.rotation.set(lerp(-2.8, -0.78, p), 0.15, -0.15);
      att.weapon.root.rotation.set(Math.PI * 0.58, 0, 0);
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '三 · 裂地天诛';
      this.setCameraLocal(2.35, lerp(2.2, 0.92, p), 0.35, 0, lerp(1.9, 0.8, p), 0.5, 52, p * 0.12);
    } else if (t < meta.impactEnd) {
      const p = seg(t, meta.impactStart, meta.impactEnd);
      this.cue('impact', true, () => {
        this.audio.onInkSlash();
        this.audio.onSteelRing(520);
        this.audio.onDrum(3, 0.85);
        this.triggerImpactFrameVfx(meta);
        this.spawnBloodBurst(new THREE.Vector3(0, 1.1, 0), new THREE.Vector3(0, 1, -0.3).normalize(), 36, 5.4, 3.2, 5.8);
        if (this.severedHeadGroup && this.isKill) {
          this.headDetached = true;
          vic.headPivot.visible = false;
          this.severedHeadGroup.visible = true;
          this.severedHeadGroup.position.set(0, 1.28, 0);
          this.headVel.set(-0.65, 2.8, -1.1);
          this.headSpin.set(6.2, -3.1, 4.4);
        }
      });
      att.root.position.set(0, -0.14, 1.38);
      att.torsoPivot.rotation.set(0.45, 0.22, 0);
      att.rShoulder.rotation.set(-0.82, 0.2, -0.12);
      att.weapon.root.rotation.set(Math.PI * 0.62, 0, 0);
      this.shockRing.visible = true;
      this.shockRing.position.set(0, 0.08, 0.25);
      this.shockRing.rotation.set(-Math.PI * 0.5, 0, 0);
      this.shockRing.scale.setScalar(0.8 + easeOutCubic(p) * 5.6);
      this.shockRingMat.color.setHex(0xff381c);
      this.shockRingMat.opacity = (1 - p) * 0.85;
      this.slashRibbon.visible = false;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '';
      this.setCameraLocal(2.4, 0.95, -0.85, 0, 0.95, 0.35, lerp(44, 35, p), p < 0.2 ? 0.18 * (1 - p / 0.2) : 0);
    } else {
      const p = smooth(seg(t, meta.impactEnd, meta.cardStart));
      this.shockRing.visible = false;
      if (this.isKill) {
        this.poseVictimCollapse(vic, clamp01(p * 1.5), -1);
      } else {
        this.poseVictimKneel(vic, t, 0.55, 0.42);
      }
      att.root.position.set(0, 0, lerp(1.38, 0.95, p));
      att.torsoPivot.rotation.set(lerp(0.42, -0.06, p), lerp(0.22, -0.18, p), 0);
      att.headPivot.rotation.set(-0.10, 0.22, 0);
      att.rShoulder.rotation.set(lerp(-0.82, -0.45, p), 0, -0.42);
      att.weapon.root.rotation.set(lerp(Math.PI * 0.6, 0.22, p), 0, 0.18);
      att.lShoulder.rotation.set(-0.22, 0, 0.55);
      att.lElbow.rotation.set(-0.95, 0, 0);
      if (this.shotCaptionEl && t < meta.cardStart) this.shotCaptionEl.textContent = '四 · 戟指苍穹';
      this.setCameraLocal(-0.85, lerp(1.02, 1.24, p), lerp(-0.95, -0.68, p), 0, 1.48, 1.0, lerp(39, 32, p));
    }
  }

  /** 4. 霸王裂空（汉剑 / 环首刀 / 全部 53 把自定义 swordsmith 神兵通用！） */
  private choreographOverlord(t: number, att: HeroCharacterRig, vic: HeroCharacterRig, meta: OugiMeta): void {
    this.poseVictimKneel(vic, t, 0.32, 0.22);

    if (t < 1.50) {
      const p = smooth(seg(t, 0, 1.50));
      att.root.position.set(0, 0, 4.4);
      att.torsoPivot.rotation.set(0.08, -0.45, 0);
      att.headPivot.rotation.set(0.02, 0.42, 0);
      att.rShoulder.rotation.set(-0.45, -0.35, -0.52);
      att.rElbow.rotation.set(-0.52, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.42, 0, -0.18);
      att.lShoulder.rotation.set(-0.45, 0.25, 0.25);
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '一 · 执刃对峙';
      this.setCameraLocal(lerp(0.85, 0.62, p), 1.06, lerp(-1.85, -1.55, p), 0, 1.25, 3.6, 38);
    } else if (t < 2.45) {
      // Close-up across your ACTUAL custom swordsmith blade to the hero's face!
      const p = smooth(seg(t, 1.50, 2.45));
      this.cue('ov_glint', true, () => this.audio.onSteelRing(760));
      att.root.position.set(0, -0.06, 4.4);
      att.torsoPivot.rotation.set(0.06, -0.18, 0);
      att.rShoulder.rotation.set(-1.12, 0.42, -0.22);
      att.rElbow.rotation.set(-0.62, 0, 0);
      att.weapon.root.rotation.set(0.28, 0.2, 0.32);
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '二 · 剑脊映眸';
      const ovHY = (att.profile.heightScale || 1.12) * 1.695;
      this.setCameraLocal(lerp(-0.56, -0.34, p), ovHY - 0.08, lerp(2.75, 3.02, p), 0.02, ovHY - 0.10, 4.4, 31);
    } else if (t < meta.impactStart) {
      const p = seg(t, 2.45, meta.impactStart);
      const dash = easeInQuart(clamp01(p * 1.15));
      this.cue('ov_whoosh', true, () => this.audio.onWhoosh(true));
      att.root.position.set(lerp(0, -0.58, dash), -0.12, lerp(4.4, -1.85, dash));
      att.torsoPivot.rotation.set(0.32, lerp(-0.85, 1.15, dash), 0);
      att.rShoulder.rotation.set(-1.05, lerp(-1.0, 1.35, dash), -1.18);
      att.weapon.root.rotation.set(Math.PI * 0.5, 0, 0);
      this.slashRibbon.visible = p > 0.25;
      this.slashRibbon.position.set(0, 1.15, 0.1);
      this.slashRibbon.rotation.set(0.35, lerp(1.5, -0.9, p), -0.45);
      this.slashRibbonMat.color.setHex(0xffc94d);
      this.slashRibbonMat.opacity = Math.sin(p * Math.PI) * 0.95;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '三 · 居合裂空';
      this.setCameraLocal(lerp(2.6, 2.1, dash), 1.22, lerp(0.8, -0.8, dash), 0, 1.12, 0, 50, p > 0.72 ? 0.12 : 0);
    } else if (t < meta.impactEnd) {
      const p = seg(t, meta.impactStart, meta.impactEnd);
      this.cue('impact', true, () => {
        this.audio.onInkSlash();
        this.audio.onSteelRing(820);
        this.audio.onDrum(2, 0.78);
        this.triggerImpactFrameVfx(meta);
        this.spawnBloodBurst(new THREE.Vector3(0, 1.22, 0), new THREE.Vector3(-0.35, 0.85, -0.3).normalize(), 32, 4.9, 2.9, 5.2);
        if (this.severedHeadGroup && this.isKill) {
          this.headDetached = true;
          vic.headPivot.visible = false;
          this.severedHeadGroup.visible = true;
          this.severedHeadGroup.position.set(0, 1.32, 0);
          this.headVel.set(0.82, 2.4, -0.65);
          this.headSpin.set(4.8, 3.2, -5.1);
        }
      });
      att.root.position.set(-0.58, -0.06, -2.05);
      att.torsoPivot.rotation.set(0.14, 0.85, 0);
      att.rShoulder.rotation.set(-0.65, 1.15, -0.85);
      this.slashRibbon.visible = true;
      this.slashRibbon.rotation.set(0.35, -0.85, -0.45);
      this.slashRibbonMat.color.setHex(0xff3322);
      this.slashRibbonMat.opacity = (1 - p) * 0.88;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '';
      this.setCameraLocal(2.35, 1.12, -0.75, -0.1, 1.02, -0.45, lerp(41, 34, p), p < 0.18 ? 0.15 : 0);
    } else {
      const p = smooth(seg(t, meta.impactEnd, meta.cardStart));
      this.slashRibbon.visible = false;
      if (this.isKill) {
        this.poseVictimCollapse(vic, seg(p, 0.15, 0.78), 1);
      } else {
        this.poseVictimKneel(vic, t, 0.52, 0.40);
      }
      att.root.position.set(-0.35, 0, -2.15);
      att.root.rotation.set(0, Math.PI * 1.12, 0);
      att.headPivot.rotation.set(0.04, 0.35, 0);
      const flick = Math.sin(clamp01(seg(p, 0.25, 0.55)) * Math.PI);
      att.rShoulder.rotation.set(-0.32, flick * 0.48, -0.45 - flick * 0.45);
      att.rElbow.rotation.set(-0.35, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.58, 0, -0.25);
      this.cue('ov_flick', p >= 0.35, () => {
        this.audio.onSteelRing(1040);
        this.spawnBloodBurst(new THREE.Vector3(-0.95, 0.88, -2.45), new THREE.Vector3(-0.85, -0.2, -0.4).normalize(), 16, 4.0, 1.3, 9.5);
      });
      if (this.shotCaptionEl && t < meta.cardStart) this.shotCaptionEl.textContent = '四 · 振刃归势';
      this.setCameraLocal(lerp(0.65, 0.45, p), 1.34, lerp(-3.85, -3.55, p), -0.22, 1.24, -1.65, lerp(36, 31, p));
    }
  }

  private step3DParticles(dt: number): void {
    const meta = this.currentMeta;
    const inImpact = Boolean(meta && this.currentTime >= meta.impactStart && this.currentTime < meta.impactEnd);
    // True time-freeze slow-motion physics during the black-crimson impact window!
    const simDt = inImpact ? dt * 0.26 : dt;

    if (this.headDetached && this.severedHeadGroup && this.severedHeadGroup.visible) {
      this.headVel.y -= 9.8 * simDt;
      this.severedHeadGroup.position.addScaledVector(this.headVel, simDt);
      this.severedHeadGroup.rotation.x += this.headSpin.x * simDt;
      this.severedHeadGroup.rotation.y += this.headSpin.y * simDt;
      this.severedHeadGroup.rotation.z += this.headSpin.z * simDt;
      if (this.severedHeadGroup.position.y < 0.13) {
        this.severedHeadGroup.position.y = 0.13;
        if (this.headBounces < 2 && Math.abs(this.headVel.y) > 0.6) {
          this.headVel.y = Math.abs(this.headVel.y) * 0.42;
          this.headVel.x *= 0.62;
          this.headVel.z *= 0.62;
          this.headSpin.multiplyScalar(0.55);
          this.headBounces++;
        } else {
          this.headVel.set(0, 0, 0);
          this.headSpin.set(0, 0, 0);
        }
      }
    }

    for (const d of this.bloodDrops) {
      if (!d.active) continue;
      d.vel.y -= d.gravity * simDt;
      d.mesh.position.addScaledVector(d.vel, simDt);
      if (d.mesh.position.y <= 0.04) {
        d.mesh.position.y = 0.04;
        d.vel.set(0, 0, 0);
        d.mesh.scale.set(2.4, 0.12, 2.4); // turns into wet crimson blood splatter puddle on flagstones!
      }
    }
  }

  private render2DInkCanvas(dt: number): void {
    const ctx = this.ctx;
    const cv = this.canvasEl;
    if (!ctx || !cv || !this.currentMeta) return;
    const w = cv.width;
    const h = cv.height;
    ctx.clearRect(0, 0, w, h);

    const t = this.currentTime;
    const meta = this.currentMeta;
    const inImpact = t >= meta.impactStart && t < meta.impactEnd;

    // Subtle dark-ink vignette corners during impact frame for unmistakable Sin-City / Sumi-e graphic power!
    if (inImpact) {
      const p = seg(t, meta.impactStart, meta.impactEnd);
      const env = Math.min(1, p * 10) * Math.min(1, (1 - p) * 6);
      const vg = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.18, w * 0.5, h * 0.48, w * 0.64);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(0.75, `rgba(10,4,5,${0.48 * env})`);
      vg.addColorStop(1, `rgba(6,2,3,${0.86 * env})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, w, h);

      // Dramatic crisp diagonal ink speed-lines converging around the cut!
      ctx.save();
      ctx.strokeStyle = `rgba(210, 16, 28, ${0.28 * env})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 18; i++) {
        const y = (i / 18) * h;
        ctx.beginPath();
        ctx.moveTo(0, y + 40);
        ctx.lineTo(w * (0.22 + (i % 3) * 0.08), y - 10);
        ctx.moveTo(w, y - 40);
        ctx.lineTo(w * (0.78 - (i % 4) * 0.06), y + 10);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Clear blunt impact strokes immediately once impact freeze-frame ends so Shot 5 stays razor-clean!
    if (!inImpact && t < meta.cardStart) {
      this.inkStrokes = [];
      this.inkSplashes = this.inkSplashes.filter((sp) => sp.isGold);
    }

    // Tapered calligraphic dry-brush blade-slash strokes (razor-pointed diamond curves!)
    for (let i = this.inkStrokes.length - 1; i >= 0; i--) {
      const s = this.inkStrokes[i];
      s.progress = Math.min(1, s.progress + s.speed * dt);
      s.alpha = Math.max(0, s.alpha - dt * 0.72);
      if (s.alpha <= 0.01) {
        this.inkStrokes.splice(i, 1);
        continue;
      }
      const ex = lerp(s.x0, s.x1, s.progress);
      const ey = lerp(s.y0, s.y1, s.progress);
      const dx = ex - s.x0;
      const dy = ey - s.y0;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const mx = (s.x0 + ex) * 0.5;
      const my = (s.y0 + ey) * 0.5;
      const halfW = s.width * 0.5 * (0.55 + 0.45 * s.alpha);
      ctx.save();
      ctx.globalAlpha = s.alpha;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(s.x0, s.y0);
      ctx.quadraticCurveTo(mx + nx * halfW, my + ny * halfW, ex, ey);
      ctx.quadraticCurveTo(mx - nx * halfW, my - ny * halfW, s.x0, s.y0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Splashing crimson blood drops, wet black sumi-e ink blobs & shimmering gold leaf!
    for (let i = this.inkSplashes.length - 1; i >= 0; i--) {
      const sp = this.inkSplashes[i];
      sp.life += dt;
      if (sp.life >= sp.maxLife) {
        this.inkSplashes.splice(i, 1);
        continue;
      }
      const drag = sp.isGold ? 0.992 : Math.pow(0.08, dt);
      sp.vx *= drag;
      sp.vy *= drag;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      const fade = 1 - Math.pow(sp.life / sp.maxLife, 1.8);
      ctx.save();
      ctx.globalAlpha = sp.alpha * fade;
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      if (sp.isGold) {
        ctx.translate(sp.x, sp.y);
        ctx.rotate(sp.life * 3.2 + i);
        ctx.fillRect(-sp.r, -sp.r * 0.55, sp.r * 2, sp.r * 1.1);
      } else {
        const vMag = Math.hypot(sp.vx, sp.vy);
        const stretch = 1 + Math.min(2.6, vMag * 0.0085);
        const ry = vMag > 90 ? sp.r * 0.44 : sp.r * 0.86;
        ctx.ellipse(sp.x, sp.y, sp.r * stretch, ry, Math.atan2(sp.vy, sp.vx), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /** Clean abort without firing onComplete damage (used when restarting battle or returning to council) */
  public forceCancel(): void {
    if (!this.active && !this.attackerRig && !this.victimRig && !this.severedHeadGroup) return;
    this.onCompleteCb = null;
    this.finish();
  }

  private finish(): void {
    this.active = false;
    this.headDetached = false;
    this.stageRoot.visible = false;
    this.slashRibbon.visible = false;
    this.shockRing.visible = false;
    this.spearStreak.visible = false;
    this.stageBackdropMat.opacity = 0;
    this.crimsonLight.intensity = 0;
    for (const d of this.bloodDrops) {
      d.active = false;
      d.mesh.visible = false;
    }
    this.inkSplashes = [];
    this.inkStrokes = [];
    if (this.ctx && this.canvasEl) {
      this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    }
    if (this.overlayEl) {
      this.overlayEl.classList.add('hidden');
      this.overlayEl.classList.remove('card-active', 'mono-active');
    }
    if (this.cardWrapEl) this.cardWrapEl.classList.remove('show');
    if (this.sealEl) this.sealEl.classList.remove('stamped');
    if (this.monochromeEl) this.monochromeEl.style.opacity = '0';
    if (this.activeCamera) {
      this.activeCamera.fov = this.savedFov;
      this.activeCamera.updateProjectionMatrix();
    }
    this.cleanupRigs();
    const cb = this.onCompleteCb;
    this.onCompleteCb = null;
    cb?.();
  }

  private cleanupRigs(): void {
    if (this.attackerRig) {
      this.stageRoot.remove(this.attackerRig.root);
      try {
        this.attackerRig.weapon.dispose();
        this.attackerRig.dispose();
      } catch {
        /* guard disposal so removal always completes */
      }
      this.attackerRig = null;
    }
    if (this.victimRig) {
      this.victimRig.headPivot.visible = true;
      this.stageRoot.remove(this.victimRig.root);
      try {
        this.victimRig.dispose();
      } catch {
        /* guard disposal */
      }
      this.victimRig = null;
    }
    if (this.severedHeadGroup) {
      this.severedHeadGroup.visible = false;
      this.stageRoot.remove(this.severedHeadGroup);
      this.severedHeadGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else (m.material as THREE.Material)?.dispose();
        }
      });
      this.severedHeadGroup = null;
    }
  }
}
