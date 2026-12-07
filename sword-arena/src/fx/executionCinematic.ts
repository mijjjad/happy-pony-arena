import * as THREE from 'three';
import { getSoftParticleSpriteTexture } from '../scene/tkMaterials.ts';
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
    titleZh: '当阳震天',
    subtitleZh: '声震长坂 · 双波裂地',
    speakerZh: '张飞',
    quoteZh: '「燕人张翼德在此，谁敢来决一死战！」',
    sealZh: '万人敌',
    imgUrl: ougiOverlordUrl,
    accentHex: '#ffd166',
    accentNum: 0xffbf3c,
    secondaryNum: 0xe6392e,
    textSide: 'left',
    durationSec: 8.6,
    impactStart: 3.45,
    impactEnd: 4.70,
    cardStart: 6.10,
  },
};

export function resolveOugiStyle(
  pref: OugiStylePref,
  weaponId: WeaponId,
  avatarHeroId: string,
  customSw?: string
): OugiStyleId {
  if (pref !== 'auto') return pref;
  // Honor the 4 iconic named generals first so their chosen character ALWAYS performs their signature CG!
  if (avatarHeroId === 'guanyu') return 'dragon';
  if (avatarHeroId === 'zhaoyun') return 'spear';
  if (avatarHeroId === 'lubu') return 'crimson';
  if (avatarHeroId === 'zhangfei') return 'overlord';
  if (customSw) return 'overlord';
  if (weaponId === 'guandao' || weaponId === 'yanling_dao') return 'dragon';
  if (weaponId === 'silver_spear') return 'spear';
  if (weaponId === 'fangtian' || weaponId === 'war_axe') return 'crimson';
  if (weaponId === 'serpent_spear') return 'overlord';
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

  // 3-point theatrical chiaroscuro driven through the scene's existing pooled PointLights
  // (keeps NUM_SPOT_LIGHTS=0 & NUM_POINT_LIGHTS constant so landing a finisher NEVER triggers shader recompile stutter!)
  public onDriveLight: ((slot: number, x: number, y: number, z: number, colorHex: number, intensity: number, distance: number) => void) | null = null;
  private rimAccentHex = 0xd9f2ff;
  private tmpLightPos = new THREE.Vector3();
  private stageBackdropSphere: THREE.Mesh;
  private stageBackdropMat: THREE.MeshBasicMaterial;
  private groundVignette: THREE.Mesh;
  private slashRibbon: THREE.Mesh;
  private slashRibbonMat: THREE.MeshBasicMaterial;
  private shockRing: THREE.Mesh;
  private shockRingMat: THREE.MeshBasicMaterial;
  private spearStreak: THREE.Mesh;
  private spearStreakMat: THREE.MeshBasicMaterial;
  /** v9.0 Layered action-driven 3D VFX meshes (Lu Bu vortex rings, Zhang Fei roar waves & twin golden crescents, ground dust!) */
  private vortexInner: THREE.Mesh;
  private vortexInnerMat: THREE.MeshBasicMaterial;
  private vortexOuter: THREE.Mesh;
  private vortexOuterMat: THREE.MeshBasicMaterial;
  private dustRing: THREE.Mesh;
  private dustRingMat: THREE.MeshBasicMaterial;
  private roarRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
  private twinWaves: Array<{ group: THREE.Group; coreMat: THREE.MeshBasicMaterial; auraMat: THREE.MeshBasicMaterial }> = [];
  /** Optional hook driving PostFX GPU Selective-Crimson Kurosawa monochrome [0..1]! */
  public onSetKurosawa?: (amount: number) => void;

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

    // Spear piercing razor-thin silver trail (Zhao Yun — slim needle, NEVER hides his sprinting body!)
    const streakGeo = new THREE.CylinderGeometry(0.012, 0.055, 3.6, 10, 1, true);
    streakGeo.rotateX(Math.PI * 0.5);
    this.spearStreakMat = new THREE.MeshBasicMaterial({
      color: 0xbfeaff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.spearStreak = new THREE.Mesh(streakGeo, this.spearStreakMat);
    this.spearStreak.visible = false;
    this.stageRoot.add(this.spearStreak);

    // v9.0 Lu Bu counter-rotating layered crimson vortex rings (thin, crisp — frames silhouette without obscuring face!)
    this.vortexInnerMat = new THREE.MeshBasicMaterial({
      color: 0xffc864,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.vortexInner = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.38, 40, 1, 0, Math.PI * 1.48), this.vortexInnerMat);
    this.vortexInner.visible = false;
    this.stageRoot.add(this.vortexInner);

    this.vortexOuterMat = new THREE.MeshBasicMaterial({
      color: 0xff2b1c,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.vortexOuter = new THREE.Mesh(new THREE.RingGeometry(1.62, 2.08, 44, 1, 0, Math.PI * 1.65), this.vortexOuterMat);
    this.vortexOuter.visible = false;
    this.stageRoot.add(this.vortexOuter);

    // Ground launch / stomp / sprint dust shock ring
    this.dustRingMat = new THREE.MeshBasicMaterial({
      color: 0xe8d5b0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.dustRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 1.12, 28), this.dustRingMat);
    this.dustRing.rotation.x = -Math.PI * 0.5;
    this.dustRing.visible = false;
    this.stageRoot.add(this.dustRing);

    // Zhang Fei 当阳桥 3-layer concentric acoustic roar shockwave rings!
    const roarGeo = new THREE.TorusGeometry(0.62, 0.032, 8, 36);
    for (let i = 0; i < 3; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xfff2c6 : 0xffbe4a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(roarGeo, rMat);
      rMesh.visible = false;
      this.stageRoot.add(rMesh);
      this.roarRings.push({ mesh: rMesh, mat: rMat });
    }

    // Zhang Fei TWO sculpted 3D double-layered tapered golden-amber crescent moon-wave blades!
    // (Bow lies in XZ/XY curved cleanly forward toward -Z with sharp pointed crescent tips — zero boxy bloom!)
    const buildCrescentWaveGeo = (radius: number, maxChord: number, arcRad: number, thickness: number): THREE.BufferGeometry => {
      const segs = 28;
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const ang = (u - 0.5) * arcRad;
        const taper = Math.pow(Math.sin(u * Math.PI), 0.85); // crisp pointed tips at both ends!
        const x = Math.sin(ang) * radius;
        const zFront = -(Math.cos(ang) - Math.cos(arcRad * 0.5)) * radius * 0.95; // sharp forward-curved crescent bow (-Z)!
        const zBack = zFront + maxChord * taper;
        const th = thickness * taper;
        // 0: razor front leading edge, 1: upper trailing ridge, 2: lower trailing ridge
        pos.push(
          x, 0, zFront,
          x * 0.94, th, zBack,
          x * 0.94, -th, zBack
        );
        if (i < segs) {
          const b = i * 3;
          idx.push(b, b + 1, b + 3, b + 1, b + 4, b + 3);
          idx.push(b, b + 3, b + 2, b + 2, b + 3, b + 5);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    const waveCoreGeo = buildCrescentWaveGeo(1.65, 0.34, Math.PI * 0.78, 0.045);
    const waveAuraGeo = buildCrescentWaveGeo(1.78, 0.72, Math.PI * 0.86, 0.11);
    for (let i = 0; i < 2; i++) {
      const wg = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffd978,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const auraMat = new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xd97d14 : 0xc84e12,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      wg.add(new THREE.Mesh(waveAuraGeo, auraMat), new THREE.Mesh(waveCoreGeo, coreMat));
      wg.visible = false;
      this.stageRoot.add(wg);
      this.twinWaves.push({ group: wg, coreMat, auraMat });
    }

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
      size: 0.085,
      map: getSoftParticleSpriteTexture(),
      alphaTest: 0.02,
      transparent: true,
      opacity: 0.80,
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
    this.vortexInner.visible = false;
    this.vortexOuter.visible = false;
    this.dustRing.visible = false;
    for (const r of this.roarRings) r.mesh.visible = false;
    for (const w of this.twinWaves) w.group.visible = false;
    this.onSetKurosawa?.(0);
    this.stageBackdropMat.opacity = 0;
    this.rimAccentHex = meta.accentNum;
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
    const isZhangFeiStyle = params.style === 'overlord' && (attProf.id === 'zhangfei' || useWeaponId === 'serpent_spear');
    if (this.titleEl) {
      this.titleEl.textContent = params.style === 'overlord' && !isZhangFeiStyle ? '霸王裂空' : meta.titleZh;
    }
    if (this.subEl) {
      const subBase = params.style === 'overlord' && !isZhangFeiStyle ? '水墨绝杀 · 铁誓斩山' : meta.subtitleZh;
      this.subEl.textContent = `${subBase} · ${this.isKill ? '斩杀' : '重创'} ${this.victimNameZh}`;
    }
    if (this.sealEl) {
      this.sealEl.textContent = params.style === 'overlord' && !isZhangFeiStyle ? '铁誓' : meta.sealZh;
      this.sealEl.classList.remove('stamped');
    }
    if (this.quoteSpeakerEl) this.quoteSpeakerEl.textContent = attProf.nameZh;
    if (this.quoteTextEl) {
      this.quoteTextEl.textContent =
        params.style === 'overlord' && !isZhangFeiStyle && attProf.battleCriesZh[0]
          ? `「${attProf.battleCriesZh[0]}」`
          : meta.quoteZh;
    }
    if (this.cardWrapEl) this.cardWrapEl.classList.remove('show');
    if (this.monochromeEl) this.monochromeEl.style.opacity = '0';
    this.resizeCanvas();
    // Always wipe any leftover 2D ink-slash pixels from a prior execution/preview!
    if (this.ctx && this.canvasEl) this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);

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
    if (this.ctx && this.canvasEl) {
      this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    }
    this.shockRing.visible = false;
    this.slashRibbon.visible = false;
    this.spearStreak.visible = false;
    this.hideOptionalStageVfx();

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
    if (inImpact) {
      // Advance 3D blood droplets slightly so scrub previews show the live erupting crimson fountain!
      for (let k = 0; k < 6; k++) this.step3DParticles(0.08);
    }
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

  /**
   * v9.0 Natural articulated beard-stroke pose for Guan Yu:
   * Slow gliding pinch from chin down through long ebony beard strands with realistic shoulder roll,
   * wrist draw-out at the tip, slight proud nod, and two-axis beard displacement (ZERO robotic waving!).
   */
  private poseLeftHandStrokeBeard(rig: HeroCharacterRig, phase: number): void {
    const cyc = phase - Math.floor(phase);
    // Asymmetric human rhythm: deliberate downward comb (0..0.68), smooth unhurried return (0.68..1.0)
    const down = cyc < 0.68
      ? smooth(cyc / 0.68)
      : 1 - smooth((cyc - 0.68) / 0.32);
    const contact = cyc < 0.68 ? Math.sin((cyc / 0.68) * Math.PI) : 0;
    rig.lShoulder.rotation.set(-1.16 - down * 0.12 + contact * 0.04, 0.14 + contact * 0.08, 0.24 - down * 0.05);
    rig.lElbow.rotation.set(-1.08 + down * 0.36, 0.18 + contact * 0.10, -0.84 + down * 0.16);
    if (rig.beardPivot) {
      // Beard actually follows the descending fingers forward & down, then settles gently!
      rig.beardPivot.rotation.x = 0.04 + contact * 0.22 + down * 0.06;
      rig.beardPivot.rotation.z = Math.sin(phase * Math.PI * 2) * 0.035;
    }
  }

  private hideOptionalStageVfx(): void {
    this.vortexInner.visible = false;
    this.vortexOuter.visible = false;
    this.dustRing.visible = false;
    for (const r of this.roarRings) r.mesh.visible = false;
    for (const w of this.twinWaves) w.group.visible = false;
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
    let crimsonInt = 0;
    if (this.overlayEl && this.monochromeEl) {
      if (inImpact) {
        this.overlayEl.classList.add('mono-active');
        const fade = Math.min(1, seg(t, meta.impactStart, meta.impactStart + 0.08) * 1.2) *
          (1 - seg(t, meta.impactEnd - 0.16, meta.impactEnd));
        this.monochromeEl.style.opacity = String(clamp01(fade));
        this.stageBackdropMat.opacity = clamp01(fade * 0.94);
        crimsonInt = 11.5 * fade;
      } else {
        this.overlayEl.classList.remove('mono-active');
        this.monochromeEl.style.opacity = '0';
        // Dramatic dark-ink atmospheric time-stop isolation (dissolves background clutter/tents into moody sumi-e shadow!)
        this.stageBackdropMat.opacity = t >= meta.cardStart ? 0.96 : 0.72;
      }
    }
    if (this.onDriveLight) {
      this.stageRoot.updateMatrixWorld(false);
      // Warm sculpted 3-point key light positioned for crisp cheekbones, brows, nose ridge & beard contour!
      const attZ = att.root.position.z;
      this.tmpLightPos.set(-1.25, 2.75, attZ - 1.85).applyMatrix4(this.stageRoot.matrixWorld);
      this.onDriveLight(0, this.tmpLightPos.x, this.tmpLightPos.y, this.tmpLightPos.z, 0xffe8c4, inImpact ? 6.2 : 5.8, 22);
      // Crisp hero-signature rim edge separation behind attacker's shoulders, crown & plumes!
      this.tmpLightPos.set(2.45, 3.45, attZ + 2.65).applyMatrix4(this.stageRoot.matrixWorld);
      this.onDriveLight(1, this.tmpLightPos.x, this.tmpLightPos.y, this.tmpLightPos.z, this.rimAccentHex, 4.4, 22);
      // Stark silver-white rim contrast fill during Kurosawa impact (so armor/stone stay crisp B&W ink,
      // letting ONLY real 3D crimson blood bursts blaze pure scarlet — zero muddy red floodlight!)
      this.tmpLightPos.set(0.15, 2.25, inImpact ? 0.35 : attZ - 1.15).applyMatrix4(this.stageRoot.matrixWorld);
      this.onDriveLight(
        2,
        this.tmpLightPos.x,
        this.tmpLightPos.y,
        this.tmpLightPos.z,
        inImpact ? 0xe4eeff : 0xffd2a0,
        inImpact ? Math.min(3.2, 2.2 + crimsonInt * 0.12) : 1.45,
        18
      );
    }
    // Drive TRUE GPU Selective-Crimson Kurosawa monochrome in PostFX (3D red blood stays blazing crimson!)
    if (this.onSetKurosawa) {
      const kuroFade = inImpact
        ? Math.min(1, seg(t, meta.impactStart, meta.impactStart + 0.06) * 1.4) *
          Math.min(1, seg(meta.impactEnd, t, meta.impactEnd - 0.12) * 1.1 || 1)
        : 0;
      const kuroVal = inImpact
        ? Math.min(1, seg(t, meta.impactStart, meta.impactStart + 0.05) * 1.5) *
          Math.min(1, (meta.impactEnd - t) / 0.14)
        : 0;
      this.onSetKurosawa(meta.id === 'spear' ? Math.min(1, kuroVal * 1.05) : kuroVal * 0.92);
      void kuroFade;
    }
    this.hideOptionalStageVfx();
    att.setEyeGlow?.(meta.id === 'crimson' ? 0.95 : meta.id === 'overlord' ? 0.45 : meta.id === 'spear' ? 0.25 : 0.12);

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
      // Shot 2 · 沉腰抬刀（双雄对峙低机位：关羽沉髋蓄力、腰背转肩、双手托举青龙偃月刀的真实重量感！）
      const pRaw = seg(t, 1.55, 2.65);
      const sink = smooth(seg(pRaw, 0.0, 0.42));      // 1st beat: sink hips & coil right
      const raise = smooth(seg(pRaw, 0.36, 1.0));     // 2nd beat: weighty hip-driven Guandao lift!
      this.cue('drag_drum', true, () => this.audio.onDrum(1, 0.62));
      att.root.position.set(0, -0.15 * sink + 0.05 * raise, lerp(3.2, 3.42, sink));
      att.torsoPivot.rotation.set(0.24 * sink - 0.14 * raise, -0.82 * sink - 0.14 * raise, -0.06 * raise);
      att.headPivot.rotation.set(-0.10 * sink + 0.06 * raise, 0.78 * sink + 0.12 * raise, 0);
      att.rHip.rotation.set(-0.46 * sink, 0, -0.20 * sink);
      att.lHip.rotation.set(0.48 * sink, 0, 0.16 * sink);
      att.rKnee.rotation.set(0.66 * sink - 0.12 * raise, 0, 0);
      att.lKnee.rotation.set(0.46 * sink - 0.08 * raise, 0, 0);
      // Heavy polearm arc: starts dropped behind hip, heaves upward behind right shoulder with delayed blade inertia!
      const bladeLag = smooth(seg(pRaw, 0.48, 1.0));
      att.rShoulder.rotation.set(lerp(0.52 * sink, -1.68, raise), -0.48 * sink, lerp(-0.82 * sink, -0.58, raise));
      att.rElbow.rotation.set(lerp(-0.20, -0.46, raise), 0, 0);
      att.weapon.root.rotation.set(lerp(Math.PI * 0.62, Math.PI * 0.24, bladeLag), 0, lerp(-0.28, -0.12, bladeLag));
      // Left hand grips up toward shaft middle to support the steel weight
      att.lShoulder.rotation.set(lerp(-0.58 * sink, -1.28, raise), lerp(0.32 * sink, 0.62, raise), 0.28);
      att.lElbow.rotation.set(lerp(-0.68 * sink, -0.86, raise), 0, 0);

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '二 · 沉腰抬刀';
      // Wide clean OTS left angle: kneeling victim tucked at far right edge while Guan Yu + towering Guandao shine 100% unobstructed!
      this.setCameraLocal(
        lerp(1.92, 1.56, smooth(pRaw)),
        lerp(1.06, 1.18, smooth(pRaw)),
        lerp(-1.42, -0.95, smooth(pRaw)),
        -0.12, lerp(1.22, 1.56, raise), 2.75,
        lerp(44, 41, raise)
      );
    } else if (t < meta.impactStart) {
      // Shot 3 · 低角一刀绝斩（干脆利落，低机位仰拍无遮挡展现青龙偃月刀一击斩首！）
      const p = seg(t, 2.65, meta.impactStart);
      const dash = easeOutCubic(clamp01(p * 1.38));
      const swing = easeInQuart(clamp01(seg(p, 0.20, 0.96)));
      this.cue('drag_whoosh', true, () => this.audio.onWhoosh(true));

      att.root.position.set(lerp(0, -0.34, dash), -0.09, lerp(3.42, 1.56, dash));
      att.torsoPivot.rotation.set(lerp(0.10, 0.24, swing), lerp(-0.98, 1.16, swing), 0);
      att.headPivot.rotation.set(-0.06, lerp(0.86, -0.88, swing), 0);
      att.rHip.rotation.set(-0.50, 0, -0.16);
      att.lHip.rotation.set(0.54, 0, 0.16);
      att.rKnee.rotation.set(0.54, 0, 0);
      att.rShoulder.rotation.set(lerp(-1.62, -1.06, swing), lerp(-0.88, 1.32, swing), lerp(-0.62, -1.34, swing));
      att.rElbow.rotation.set(-0.14, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.50, 0, 0);
      att.lShoulder.rotation.set(-0.88, 0.68, 0.45);
      att.lElbow.rotation.set(-0.62, 0, 0);

      // Clean ground pivot dust & single razor-crisp emerald-gold crescent ribbon (never buries characters!)
      this.dustRing.visible = p < 0.55;
      this.dustRing.position.set(0, 0.04, 3.0);
      this.dustRing.scale.setScalar(0.5 + dash * 2.2);
      this.dustRingMat.opacity = Math.max(0, 1 - p * 1.9) * 0.34;

      this.slashRibbon.visible = swing > 0.14;
      this.slashRibbon.position.set(0, 1.22, 0.28);
      this.slashRibbon.rotation.set(0.14, lerp(1.65, -0.82, swing), -0.16);
      this.slashRibbonMat.color.setHex(meta.accentNum);
      this.slashRibbonMat.opacity = Math.sin(swing * Math.PI) * 0.88;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '三 · 青龙斩将';
      // Lower heroic angle (y=0.96 -> 1.08) so towering Guan Yu + gleaming Guandao arc read unmistakably!
      this.setCameraLocal(
        lerp(2.72, 2.08, dash),
        lerp(0.96, 1.08, dash),
        lerp(1.42, 0.38, dash),
        -0.02, 1.24, 0.52,
        lerp(43, 49, swing),
        swing > 0.76 ? 0.09 : 0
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
      const rScale = 0.55 + easeOutCubic(p) * 2.3;
      this.shockRing.scale.setScalar(rScale);
      this.shockRingMat.color.setHex(0xd4141e);
      this.shockRingMat.opacity = (1 - p) * 0.42;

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

      // Tighter dignified 3/4 portrait close-up showing face, eyes, tall Guandao & calm second beard stroke!
      if (this.shotCaptionEl && t < meta.cardStart) this.shotCaptionEl.textContent = '四 · 立刀拂须';
      this.setCameraLocal(
        lerp(-0.96, -0.60, smooth(p)),
        lerp(hY - 0.30, hY - 0.08, smooth(p)),
        lerp(-1.46, -1.04, smooth(p)),
        -0.14, hY - 0.15, lerp(1.12, 0.56, stepP),
        lerp(37, 30, smooth(p))
      );
    }
  }

  /**
   * 2. 游龙贯阵（赵云 — 100% 精准还原哥们描述的分镜！！）：
   * 敌背过肩看远方止步赵云 → 龙胆寒眸与枪尖特写 → 疾电直线贯穿 → 黑白红血墨定格 → 穿身背对振枪甩血 + 敌将应声倒地 → 水墨奥义图！
   */
  private choreographSpear(t: number, att: HeroCharacterRig, vic: HeroCharacterRig, meta: OugiMeta): void {
    this.poseVictimKneel(vic, t, 0.34, 0.26);

    if (t < 1.50) {
      // Shot 1 · 远距凝煞 · 长枪前指（敌背过肩深景走廊：前景跪地敌将，远端 z=+7.35m 白袍赵云平静止步，银枪笔直前指！）
      const p = seg(t, 0, 1.50);
      const halt = easeOutCubic(clamp01(p * 2.6));
      const point = smooth(seg(p, 0.38, 0.88));
      att.root.position.set(0, -0.05 * (1 - halt), lerp(7.85, 7.35, halt));
      att.torsoPivot.rotation.set(0.06, -0.24, 0);
      att.headPivot.rotation.set(0.03, 0.22, 0);
      // Calm, understated, dead-straight forward spear point (no heavy bloated over-charge!)
      att.rShoulder.rotation.set(lerp(0.14, -1.16, point), -0.10, lerp(-0.26, -0.08, point));
      att.rElbow.rotation.set(lerp(-0.36, -0.14, point), 0, 0);
      att.weapon.root.rotation.set(lerp(Math.PI * 0.42, Math.PI * 0.50, point), 0, lerp(0.10, 0, point));
      att.lShoulder.rotation.set(lerp(-0.30, -0.52, point), 0.20, 0.22);
      att.lElbow.rotation.set(-0.48, 0, 0);
      att.capePivot.rotation.x = 0.42 * (1 - halt) + 0.16 + Math.sin(t * 3.4) * 0.05;

      this.spearStreak.visible = false;
      this.shockRing.visible = false;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '一 · 远距指枪';
      // Dramatic deep corridor OTS over left shoulder of kneeling victim -> distant silver Zhao Yun 100% unobstructed!
      this.setCameraLocal(
        lerp(-1.32, -1.12, smooth(p)),
        lerp(1.56, 1.44, smooth(p)),
        lerp(-2.48, -2.18, smooth(p)),
        0.22, 1.28, 5.9,
        lerp(39, 34, smooth(p))
      );
    } else if (t < 2.22) {
      // Shot 2 · 龙胆寒眸 · 平枪蓄势（利落近景切镜 + 轻微屈膝蹬地！）
      const p = smooth(seg(t, 1.50, 2.22));
      this.cue('spear_lock', true, () => this.audio.onSteelRing(880));
      att.root.position.set(0, -0.16 * p, 7.35);
      att.torsoPivot.rotation.set(0.24 * p, -0.44 * p, 0);
      att.headPivot.rotation.set(-0.14 * p, 0.42 * p, 0);
      att.rHip.rotation.set(-0.42 * p, 0, 0);
      att.lHip.rotation.set(0.46 * p, 0, 0);
      att.rKnee.rotation.set(0.58 * p, 0, 0);
      att.lKnee.rotation.set(0.42 * p, 0, 0);
      att.rShoulder.rotation.set(-1.12, -0.12, -0.12);
      att.rElbow.rotation.set(-0.22, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.50, 0, 0);
      att.lShoulder.rotation.set(-0.88 * p, 0.54 * p, 0.12);
      att.lElbow.rotation.set(-0.55 * p, 0, 0);

      // Subtle hairline wind-condense ring at spear tip
      this.shockRing.visible = true;
      this.shockRing.position.set(0.14, 1.26, 6.05);
      this.shockRing.rotation.set(0, 0, t * 4);
      this.shockRing.scale.setScalar(lerp(0.58, 0.16, p));
      this.shockRingMat.color.setHex(0xd4f4ff);
      this.shockRingMat.opacity = 0.48 * p;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '二 · 枪尖凝芒';
      const sHY = (att.profile.heightScale || 1.08) * 1.695;
      this.setCameraLocal(
        lerp(0.52, 0.34, p),
        sHY - 0.10 - 0.10 * p,
        lerp(5.22, 5.65, p),
        0.04, sHY - 0.14 - 0.10 * p, 7.35,
        lerp(31, 26, p)
      );
    } else if (t < meta.impactStart) {
      // Shot 3 · 疾步贯阵（完整可见 7.35m 爆发奔袭突刺 — 绝不瞬移！真实蹬地扬尘 + 高频步幅 + 低位跟拍！）
      const p = seg(t, 2.22, meta.impactStart);
      // Smooth readable acceleration (p^1.65) so EVERY stride across the corridor is crisp & exhilarating!
      const rush = Math.pow(clamp01(p), 1.65);
      this.cue('spear_whoosh', true, () => { this.audio.onWhoosh(true); this.audio.onDrum(1, 0.52); });

      // Takeoff ground dust burst right where Zhao Yun launched (z=7.35)
      this.dustRing.visible = p < 0.42;
      this.dustRing.position.set(0, 0.05, 7.35);
      this.dustRing.scale.setScalar(0.45 + easeOutCubic(p * 2.4) * 2.9);
      this.dustRingMat.opacity = Math.max(0, 1 - p * 2.4) * 0.55;

      const curZ = lerp(7.35, 0.82, rush);
      // Real alternating explosive sprint strides (3 full driving strides while rushing toward enemy, locking into lunge at end!)
      const strideEnv = 1 - smooth(seg(p, 0.72, 0.96));
      const stride = Math.sin(p * Math.PI * 5.5) * strideEnv;
      const bounceY = Math.abs(Math.cos(p * Math.PI * 5.5)) * 0.08 * strideEnv;

      att.root.position.set(lerp(0, 0.28, rush), -0.18 + bounceY, curZ);
      att.torsoPivot.rotation.set(lerp(0.36, 0.48, p), lerp(-0.18, -0.28, p), 0);
      att.headPivot.rotation.set(-0.28, 0.22, 0);
      att.rHip.rotation.set(-0.62 * (1 - strideEnv) + stride * 0.78, 0, 0);
      att.lHip.rotation.set(0.68 * (1 - strideEnv) - stride * 0.78, 0, 0);
      att.rKnee.rotation.set(0.48 + Math.max(0, -stride) * 0.65, 0, 0);
      att.lKnee.rotation.set(0.42 + Math.max(0, stride) * 0.65, 0, 0);
      att.rShoulder.rotation.set(-1.38, 0.08, -0.04);
      att.rElbow.rotation.set(-0.06, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.49, 0, 0);
      att.lShoulder.rotation.set(0.42 - stride * 0.28, 0.14, 0.32);
      att.capePivot.rotation.x = 0.95 + Math.sin(t * 24) * 0.10;

      this.spearStreak.visible = p > 0.16;
      // Slim icy needle trailing cleanly BEHIND Zhao Yun's spear shaft so his sprinting armor & legs are 100% crystal clear!
      this.spearStreak.position.set(att.root.position.x + 0.18, 1.02, curZ + 1.15);
      this.spearStreak.scale.set(0.75, 0.75, lerp(0.5, 1.05, p));
      this.spearStreakMat.color.setHex(0xbfeaff);
      this.spearStreakMat.opacity = clamp01((p - 0.16) * 2.0) * 0.34;

      this.shockRing.visible = p > 0.72;
      this.shockRing.position.set(0, 0.96, 0.28);
      this.shockRing.rotation.set(0, 0, 0);
      this.shockRing.scale.setScalar(0.35 + (p - 0.72) * 4.5);
      this.shockRingMat.color.setHex(0xd8f4ff);
      this.shockRingMat.opacity = 0.62;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '三 · 疾步贯阵';
      // True dynamic lateral tracking shot flying directly BESIDE sprinting Zhao Yun so EVERY stride + victim ahead read unmistakably!
      this.setCameraLocal(
        lerp(3.25, 2.75, rush),
        lerp(1.16, 1.08, rush),
        curZ - lerp(1.45, 0.95, p),
        0.10, 1.04, lerp(curZ - 0.55, 0.25, p * p),
        lerp(45, 52, rush),
        p > 0.80 ? 0.09 : 0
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
      this.shockRing.scale.setScalar(0.55 + easeOutCubic(p) * 2.2);
      this.shockRingMat.color.setHex(0xd4141e);
      this.shockRingMat.opacity = (1 - p) * 0.44;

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

      // Crisp two-beat inertial spear blood-flick (`振枪甩血`) + damped shaft tremor settle!
      const flick1 = Math.sin(clamp01(seg(p, 0.24, 0.43)) * Math.PI);
      const flick2 = Math.sin(clamp01(seg(p, 0.47, 0.65)) * Math.PI);
      const settleP = seg(p, 0.64, 0.92);
      const shaftTremor = settleP > 0 && settleP < 1 ? Math.sin(settleP * Math.PI * 6.5) * Math.exp(-settleP * 5.0) * 0.10 : 0;
      const flick = flick1 * 0.78 + flick2 * 1.18 + shaftTremor;
      att.rShoulder.rotation.set(-0.42 - flick * 0.36, -0.15 + flick * 0.56, -0.45 - flick * 0.50);
      att.rElbow.rotation.set(-0.38 + flick * 0.34, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.52 + flick * 0.28, shaftTremor * 0.8, -0.15 - flick * 0.34);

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

  /** 3. 鬼神灭世 / 赤焰旋斩（吕布 / 方天画戟 — 爆发蹬地腾空 + 惯性旋戟 + 分层猩红旋环收束 + 甩戟背负 + 脸部霸气近景！） */
  private choreographCrimson(t: number, att: HeroCharacterRig, vic: HeroCharacterRig, meta: OugiMeta): void {
    this.poseVictimKneel(vic, t, 0.10, 0.16); // enemy looks up in terror!
    const lHY = (att.profile.heightScale || 1.19) * 1.695;

    if (t < 1.45) {
      // Shot 1 · 魔神俯瞰 · 蓄势深蹲蹬地
      const p = seg(t, 0, 1.45);
      const sp = smooth(p);
      const crouch = smooth(seg(p, 0.62, 1.0));
      att.root.position.set(0, -0.26 * crouch, 2.95);
      att.torsoPivot.rotation.set(0.30 * crouch, -0.14 * crouch, 0);
      att.headPivot.rotation.set(lerp(0.18, -0.22, sp), 0.12, 0);
      att.rHip.rotation.set(-0.52 * crouch, 0, -0.18 * crouch);
      att.lHip.rotation.set(0.32 * crouch, 0, 0.18 * crouch);
      att.rKnee.rotation.set(0.86 * crouch, 0, 0);
      att.lKnee.rotation.set(0.74 * crouch, 0, 0);
      att.rShoulder.rotation.set(lerp(-0.32, 0.35, crouch), -0.18, -0.38);
      att.rElbow.rotation.set(-0.42, 0, 0);
      att.weapon.root.rotation.set(lerp(0.28, 0.72, crouch), 0, 0.14);
      att.lShoulder.rotation.set(lerp(-0.18, -0.58, crouch), 0, 0.34);
      att.capePivot.rotation.x = 0.22 + crouch * 0.45 + Math.sin(t * 4.5) * 0.06;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '一 · 魔神俯瞰';
      this.setCameraLocal(
        lerp(0.74, 0.44, sp),
        lerp(lHY - 0.62, lHY - 0.36 - crouch * 0.18, sp),
        lerp(0.88, 1.24, sp),
        0, lHY - 0.06 - crouch * 0.22, 2.95,
        lerp(36, 31, sp)
      );
    } else if (t < 2.55) {
      // Shot 2 · 爆发腾空 + 重惯性方天画戟旋斩 + 双层猩红金焰旋环（中空不遮挡人物轮廓！）
      const p = seg(t, 1.45, 2.55);
      this.cue('lu_jump', true, () => { this.audio.onWhoosh(true); this.audio.onDrum(1, 0.68); });
      const arc = Math.sin(clamp01(p * 0.94) * Math.PI * 0.5);
      // Launch dust ring on ground at z=2.95
      this.dustRing.visible = p < 0.48;
      this.dustRing.position.set(0, 0.05, 2.95);
      this.dustRing.scale.setScalar(0.6 + easeOutCubic(p * 2.1) * 3.8);
      this.dustRingMat.opacity = Math.max(0, 1 - p * 2.1) * 0.55;

      // Heavy inertial spinning cadence (accelerates rapidly then hangs briefly at apex!)
      const spinAngle = Math.PI + (p * 1.15 - 0.15 * Math.sin(p * Math.PI)) * Math.PI * 2.2;
      att.root.position.set(0, arc * 3.45, lerp(2.95, 1.25, smooth(p)));
      att.root.rotation.set(0, spinAngle, 0.14 * Math.sin(p * Math.PI));
      att.torsoPivot.rotation.set(0.28, 0.18 * Math.cos(p * 10), 0);
      // Dynamic mid-air bent knee martial-god tuck
      att.rHip.rotation.set(-0.58, 0, -0.14);
      att.lHip.rotation.set(0.32, 0, 0.14);
      att.rKnee.rotation.set(0.88, 0, 0);
      att.lKnee.rotation.set(0.42, 0, 0);
      att.rShoulder.rotation.set(-2.38 + Math.sin(p * 12) * 0.16, 0, -0.52);
      att.rElbow.rotation.set(-0.20, 0, 0);
      // Heavy precession tilt makes 方天画戟 read as a massive weighted steel polearm!
      att.weapon.root.rotation.set(Math.PI * 0.42, p * 6.5, 0.22 * Math.sin(p * 9));
      att.lShoulder.rotation.set(-1.85, 0.34, 0.54);
      att.capePivot.rotation.x = 0.85 + Math.sin(t * 16) * 0.14;

      // Layered hollow crimson & gold energy rings (clean aperture around Lu Bu!)
      this.slashRibbon.visible = true;
      this.slashRibbon.position.set(0, att.root.position.y + 1.48, att.root.position.z);
      this.slashRibbon.rotation.set(0.32, t * 14, 0.22);
      this.slashRibbonMat.color.setHex(0xff3818);
      this.slashRibbonMat.opacity = 0.72;

      this.vortexOuter.visible = true;
      this.vortexOuter.position.set(0, att.root.position.y + 1.32, att.root.position.z);
      this.vortexOuter.rotation.set(Math.PI * 0.46 + 0.18 * Math.sin(p * 6), 0.16, -t * 11);
      this.vortexOuter.scale.setScalar(lerp(0.85, 1.38, arc));
      this.vortexOuterMat.opacity = 0.62 * Math.min(1, p * 4);

      this.vortexInner.visible = true;
      this.vortexInner.position.set(0, att.root.position.y + 1.52, att.root.position.z);
      this.vortexInner.rotation.set(Math.PI * 0.54 - 0.15 * Math.cos(p * 7), -0.14, t * 15);
      this.vortexInner.scale.setScalar(lerp(0.72, 1.16, arc));
      this.vortexInnerMat.opacity = 0.58 * Math.min(1, p * 4);

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '二 · 腾空旋戟';
      // Frame ENTIRE leaping Lu Bu silhouette (head, twin pheasant feathers, billowing cape, spinning halberd & both hollow vortex rings!)
      const midY = att.root.position.y + 1.18;
      const midZ = att.root.position.z;
      this.setCameraLocal(
        4.35 * Math.cos(p * 0.85),
        midY - 0.45,
        midZ - 2.65 + Math.sin(p) * 1.1,
        0, midY + 0.12, midZ,
        52
      );
    } else if (t < meta.impactStart) {
      // Shot 3 · 猩红涡环收束绞杀 + 裂地天诛急坠！
      const pRaw = seg(t, 2.55, meta.impactStart);
      const p = easeInQuart(pRaw);
      this.cue('lu_drop', true, () => this.audio.onWhoosh(true));
      att.root.position.set(0, lerp(3.45, 0.0, p), lerp(1.25, 1.40, p));
      att.torsoPivot.rotation.set(lerp(-0.28, 0.52, p), 0, 0);
      att.rShoulder.rotation.set(lerp(-2.85, -0.78, p), 0.16, -0.14);
      att.weapon.root.rotation.set(Math.PI * 0.58, 0, 0);
      att.capePivot.rotation.x = 1.05;

      // Constricting crimson ring snaps tight around the kneeling victim right before impact!
      this.vortexOuter.visible = true;
      this.vortexOuter.position.set(0, lerp(1.85, 0.95, pRaw), 0.15);
      this.vortexOuter.rotation.set(Math.PI * 0.5, 0, -t * 16);
      this.vortexOuter.scale.setScalar(lerp(1.95, 0.42, easeOutCubic(pRaw)));
      this.vortexOuterMat.opacity = 0.78;
      this.vortexInner.visible = true;
      this.vortexInner.position.set(0, lerp(1.55, 0.92, pRaw), 0.15);
      this.vortexInner.rotation.set(Math.PI * 0.5, 0, t * 20);
      this.vortexInner.scale.setScalar(lerp(1.45, 0.30, easeOutCubic(pRaw)));
      this.vortexInnerMat.opacity = 0.72;
      this.slashRibbon.visible = false;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '三 · 裂地天诛';
      this.setCameraLocal(2.42, lerp(2.25, 0.94, p), 0.32, 0, lerp(1.92, 0.85, p), 0.48, 51, p * 0.12);
    } else if (t < meta.impactEnd) {
      // Shot 4 · 鬼神断灭（GPU 选择性猩红定格 + 红环炸裂！）
      const p = seg(t, meta.impactStart, meta.impactEnd);
      this.cue('impact', true, () => {
        this.audio.onInkSlash();
        this.audio.onSteelRing(480);
        this.audio.onDrum(3, 0.88);
        this.triggerImpactFrameVfx(meta);
        this.spawnBloodBurst(new THREE.Vector3(0, 1.12, 0), new THREE.Vector3(0, 1, -0.32).normalize(), 38, 5.6, 3.2, 5.8);
        if (this.severedHeadGroup && this.isKill) {
          this.headDetached = true;
          vic.headPivot.visible = false;
          this.severedHeadGroup.visible = true;
          this.severedHeadGroup.position.set(0, 1.28, 0);
          this.headVel.set(-0.68, 2.85, -1.12);
          this.headSpin.set(6.4, -3.2, 4.6);
        }
      });
      att.root.position.set(0, -0.15, 1.38);
      att.torsoPivot.rotation.set(0.46, 0.22, 0);
      att.rShoulder.rotation.set(-0.82, 0.2, -0.12);
      att.weapon.root.rotation.set(Math.PI * 0.62, 0, 0);
      this.shockRing.visible = true;
      this.shockRing.position.set(0, 0.10, 0.22);
      this.shockRing.rotation.set(-Math.PI * 0.5, 0, 0);
      this.shockRing.scale.setScalar(0.65 + easeOutCubic(p) * 5.8);
      this.shockRingMat.color.setHex(0xff2c18);
      this.shockRingMat.opacity = (1 - p) * 0.84;
      // Shattering ring expands outward in slow-mo!
      this.vortexOuter.visible = true;
      this.vortexOuter.position.set(0, 0.92, 0.15);
      this.vortexOuter.rotation.set(Math.PI * 0.48, 0.12, p * 4);
      this.vortexOuter.scale.setScalar(0.45 + easeOutCubic(p) * 3.4);
      this.vortexOuterMat.opacity = (1 - p) * 0.72;
      this.slashRibbon.visible = false;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '';
      this.setCameraLocal(2.42, 0.96, -0.88, 0, 0.98, 0.36, lerp(44, 35, p), p < 0.2 ? 0.18 * (1 - p / 0.2) : 0);
    } else {
      // Shot 5 · 甩戟背负 · 无双近景（吕布新标志性收尾：惯性甩戟 → 斜背于身后沉肩顿响 → 镜头急推赤眸雉翎霸气特写！）
      const pRaw = seg(t, meta.impactEnd, meta.cardStart);
      this.shockRing.visible = false;
      if (this.isKill) {
        this.poseVictimCollapse(vic, clamp01(pRaw * 1.45), -1);
      } else {
        this.poseVictimKneel(vic, t, 0.55, 0.42);
      }
      const rise = smooth(seg(pRaw, 0.0, 0.28));
      const twirl = seg(pRaw, 0.12, 0.44);
      const sling = smooth(seg(pRaw, 0.36, 0.66));
      // Subtle damped metallic recoil bounce when heavy halberd settles across back armor!
      const settleT = seg(pRaw, 0.64, 0.90);
      const settleBump = settleT > 0 && settleT < 1 ? Math.sin(settleT * Math.PI * 2.5) * Math.exp(-settleT * 4.2) * 0.09 : 0;

      this.cue('lu_twirl', pRaw >= 0.16, () => {
        this.audio.onWhoosh(false);
        this.audio.onSteelRing(620);
      });
      this.cue('lu_sling_clank', pRaw >= 0.64, () => {
        this.audio.onSteelRing(340);
        this.audio.onDrum(1, 0.46);
      });

      att.root.position.set(0, -0.02 * Math.abs(settleBump), lerp(1.38, 0.88, rise));
      att.torsoPivot.rotation.set(
        lerp(0.42, -0.08, rise) + settleBump * 0.45,
        lerp(0.24, -0.22, smooth(seg(pRaw, 0.0, 0.55))),
        settleBump * 0.35
      );
      att.headPivot.rotation.set(lerp(0.10, -0.06, sling), lerp(-0.12, 0.22, sling), 0);
      att.capePivot.rotation.x = 0.22 + (1 - sling) * 0.34 + Math.sin(t * 3.8) * 0.05;

      if (pRaw < 0.38) {
        // Inertial whipping flourish off right side!
        const sw = smooth(clamp01(twirl));
        att.rShoulder.rotation.set(lerp(-0.82, -2.05, sw), lerp(0.2, -0.55, sw), lerp(-0.12, -0.78, sw));
        att.rElbow.rotation.set(lerp(-0.22, -0.55, sw), 0, 0);
        att.weapon.root.rotation.set(Math.PI * 0.58 + sw * Math.PI * 1.15, sw * 0.8, 0.24);
      } else {
        // Sling 方天画戟 diagonally behind right shoulder across back, heavy crescents framing his silhouette!
        att.rShoulder.rotation.set(lerp(-2.05, -2.42, sling) + settleBump, -0.45, lerp(-0.78, -0.26, sling));
        att.rElbow.rotation.set(lerp(-0.55, -1.62, sling), 0.18, -0.24);
        att.weapon.root.rotation.set(lerp(Math.PI * 1.73, Math.PI * 1.18, sling), 0.35, lerp(0.24, -0.62, sling));
      }
      att.lShoulder.rotation.set(-0.22, 0.12, 0.48);
      att.lElbow.rotation.set(-0.92, 0, 0);

      if (this.shotCaptionEl && t < meta.cardStart) this.shotCaptionEl.textContent = '四 · 甩戟背负';
      // Push from low 3/4 wide into fierce tight close-up on Lu Bu's glowing crimson eyes, helmet & twin pheasant feathers!
      const push = smooth(seg(pRaw, 0.42, 0.98));
      this.setCameraLocal(
        lerp(-0.98, -0.36, push),
        lerp(1.12, lHY - 0.14, push),
        lerp(-1.25, -0.42, push),
        0.02, lerp(1.42, lHY - 0.08, push), lerp(1.02, 0.88, rise),
        lerp(41, 26, push)
      );
    }
  }

  /**
   * 4. 张飞·当阳震天 / 霸王裂空（丈八蛇矛 / 全部自定义神兵）：
   * 虎视握矛 → 当阳喝断声浪怒吼（三道立体金色声波环！）→ 双重重劈放出两道 3D 立体鎏金月牙波 → 猩红定格 → 扛矛于肩·横眉怒目近景！
   */
  private choreographOverlord(t: number, att: HeroCharacterRig, vic: HeroCharacterRig, meta: OugiMeta): void {
    const ovHY = (att.profile.heightScale || 1.16) * 1.695;
    const isZhangFei = att.profile.id === 'zhangfei' || att.profile.weapon === 'serpent_spear';

    if (t < 1.15) {
      // Shot 1 · 虎视握矛（宽肩低桩、双手死握蛇矛、猛兽压境！）
      this.poseVictimKneel(vic, t, 0.28, 0.24);
      const p = smooth(seg(t, 0, 1.15));
      att.root.position.set(0, -0.12 * p, 4.35);
      att.torsoPivot.rotation.set(0.18 * p, -0.36 * p, 0);
      att.headPivot.rotation.set(-0.08 * p, 0.34 * p, 0);
      att.rHip.rotation.set(-0.36 * p, 0, -0.24 * p);
      att.lHip.rotation.set(0.32 * p, 0, 0.24 * p);
      att.rKnee.rotation.set(0.48 * p, 0, 0);
      att.lKnee.rotation.set(0.42 * p, 0, 0);
      att.rShoulder.rotation.set(-0.48, -0.32, -0.58);
      att.rElbow.rotation.set(-0.56, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.44, 0, -0.22);
      att.lShoulder.rotation.set(-0.72, 0.42, 0.26);
      att.lElbow.rotation.set(-0.68, 0, 0);
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = isZhangFei ? '一 · 虎视握矛' : '一 · 执刃对峙';
      this.setCameraLocal(lerp(0.95, 0.58, p), 1.02, lerp(-1.82, -1.48, p), 0, 1.28, 3.65, lerp(40, 36, p));
    } else if (t < 2.15) {
      // Shot 2 · 当阳震吼（仰天怒啸 + 三重立体声波震荡环 + 敌将骇然震颤！）
      const p = seg(t, 1.15, 2.15);
      const swell = Math.sin(clamp01(p * 1.2) * Math.PI * 0.5);
      this.cue('zf_roar', true, () => { this.audio.onDrum(2, 0.78); this.audio.onWhoosh(true); });
      // Enemy recoils backward from the sheer acoustic shockwave!
      this.poseVictimKneel(vic, t, 0.65, 0.55);
      vic.torsoPivot.rotation.x = -0.18 - swell * 0.28 + Math.sin(t * 28) * 0.04;

      att.root.position.set(0, -0.14, 4.35);
      att.torsoPivot.rotation.set(lerp(0.22, -0.24, swell), 0, 0);
      att.headPivot.rotation.set(lerp(0.06, -0.28, swell), Math.sin(t * 24) * 0.03, 0);
      att.rHip.rotation.set(-0.38, 0, -0.28);
      att.lHip.rotation.set(0.34, 0, 0.28);
      att.rKnee.rotation.set(0.52, 0, 0);
      att.lKnee.rotation.set(0.46, 0, 0);
      // Throws arms & serpent spear wide open in raw unstoppable roar!
      att.rShoulder.rotation.set(-0.62, -0.58, -0.92);
      att.rElbow.rotation.set(-0.42, 0, 0);
      att.weapon.root.rotation.set(Math.PI * 0.34, 0, -0.18);
      att.lShoulder.rotation.set(-0.78, 0.42, 0.88);
      att.lElbow.rotation.set(-0.76, 0, 0);
      att.capePivot.rotation.x = 0.72 + Math.sin(t * 22) * 0.14;

      // 3 staggered concentric acoustic shockwave rings rippling out toward the enemy!
      for (let i = 0; i < this.roarRings.length; i++) {
        const rp = (p * 1.45 - i * 0.26);
        const rr = this.roarRings[i];
        if (rp > 0 && rp < 1) {
          rr.mesh.visible = true;
          rr.mesh.position.set(0, ovHY - 0.12, lerp(4.05, 1.35, rp));
          rr.mesh.scale.setScalar(0.42 + easeOutCubic(rp) * 3.2);
          rr.mat.opacity = Math.sin(rp * Math.PI) * 0.72;
        }
      }
      this.dustRing.visible = true;
      this.dustRing.position.set(0, 0.05, 4.35);
      this.dustRing.scale.setScalar(0.8 + easeOutCubic(p) * 3.4);
      this.dustRingMat.opacity = (1 - p) * 0.46;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = isZhangFei ? '二 · 当阳震吼' : '二 · 霸气震岳';
      // Dynamic 3/4 side-front angle showing Zhang Fei roaring AND all 3 concentric golden acoustic shockwave rings rippling forward!
      this.setCameraLocal(
        lerp(-2.25, -2.55, swell),
        ovHY - 0.22,
        lerp(1.65, 1.35, swell),
        0, ovHY - 0.16, 3.35,
        lerp(42, 46, swell),
        0.045 * Math.sin(p * Math.PI)
      );
    } else if (t < meta.impactStart) {
      // Shot 3 · 重劈双波（连续两记沉重蛇矛横斩，实体放出两道分层 3D 鎏金月牙气浪呼啸冲杀！）
      this.poseVictimKneel(vic, t, 0.45, 0.35);
      const p = seg(t, 2.15, meta.impactStart);
      const s1 = smooth(seg(p, 0.02, 0.44)); // Wave 1 sweep (right -> left)
      const s2 = smooth(seg(p, 0.46, 0.88)); // Wave 2 sweep (left -> right, stepping forward!)
      this.cue('zf_wave1', p >= 0.10, () => { this.audio.onWhoosh(true); this.audio.onDrum(1, 0.64); });
      this.cue('zf_wave2', p >= 0.50, () => { this.audio.onWhoosh(true); this.audio.onSteelRing(540); this.audio.onDrum(2, 0.72); });

      const stepZ = lerp(4.35, 2.65, smooth(p));
      att.root.position.set(0, -0.14, stepZ);
      att.rHip.rotation.set(-0.46, 0, -0.22);
      att.lHip.rotation.set(0.48, 0, 0.22);
      att.rKnee.rotation.set(0.58, 0, 0);
      att.lKnee.rotation.set(0.42, 0, 0);

      if (p < 0.46) {
        att.torsoPivot.rotation.set(0.24, lerp(-0.98, 1.05, s1), -0.08);
        att.headPivot.rotation.set(-0.08, lerp(0.82, -0.82, s1), 0);
        att.rShoulder.rotation.set(-1.12, lerp(-0.92, 1.24, s1), -1.26);
        att.lShoulder.rotation.set(-0.88, 0.55, 0.42);
        att.weapon.root.rotation.set(Math.PI * 0.52, 0, -0.16);
      } else {
        att.torsoPivot.rotation.set(0.28, lerp(1.05, -1.08, s2), 0.10);
        att.headPivot.rotation.set(-0.10, lerp(-0.82, 0.86, s2), 0);
        att.rShoulder.rotation.set(-1.18, lerp(1.24, -1.08, s2), -1.32);
        att.lShoulder.rotation.set(-0.92, -0.35, 0.52);
        att.weapon.root.rotation.set(Math.PI * 0.48, 0, 0.20);
      }

      // Launch TWO sculpted 3D forward-bowed tapered golden crescent moon-waves racing from Zhang Fei's spear straight at the enemy!
      const w1p = seg(p, 0.12, 0.94);
      if (w1p > 0 && w1p < 1) {
        const w1 = this.twinWaves[0];
        w1.group.visible = true;
        w1.group.position.set(lerp(0.18, -0.05, w1p), 1.24, lerp(3.15, 0.35, easeOutCubic(w1p)));
        w1.group.rotation.set(0.06, 0, 0.26); // sleek sweeping golden crescent (slightly angled!)
        w1.group.scale.set(0.82 + w1p * 0.42, 1.0, 0.85 + w1p * 0.38);
        const op1 = Math.min(1, w1p * 5) * Math.min(1, (1 - w1p) * 4);
        w1.coreMat.opacity = 0.88 * op1;
        w1.auraMat.opacity = 0.48 * op1;
      }
      const w2p = seg(p, 0.42, 1.0);
      if (w2p > 0) {
        const w2 = this.twinWaves[1];
        w2.group.visible = true;
        w2.group.position.set(lerp(-0.18, 0.04, w2p), 1.02, lerp(2.75, 0.65, easeOutCubic(w2p)));
        w2.group.rotation.set(-0.06, 0, -0.28); // opposing second golden crescent wave!
        w2.group.scale.set(0.86 + w2p * 0.46, 1.0, 0.88 + w2p * 0.40);
        const op2 = Math.min(1, w2p * 5);
        w2.coreMat.opacity = 0.92 * op2;
        w2.auraMat.opacity = 0.52 * op2;
      }

      this.dustRing.visible = true;
      this.dustRing.position.set(0, 0.05, stepZ);
      this.dustRing.scale.setScalar(0.85 + ((p * 2) % 1) * 1.9);
      this.dustRingMat.opacity = (1 - ((p * 2) % 1)) * 0.28;

      if (this.shotCaptionEl) this.shotCaptionEl.textContent = isZhangFei ? '三 · 双波裂地' : '三 · 双浪裂空';
      // Elevated dynamic 3/4 wide shot showcasing BOTH Zhang Fei's sweep, BOTH curved golden crescents, and the kneeling target!
      this.setCameraLocal(
        lerp(3.65, 3.15, p),
        lerp(2.15, 1.88, p),
        lerp(2.15, 0.95, p),
        0, 1.12, lerp(1.85, 1.25, p),
        lerp(47, 50, p),
        p > 0.78 ? 0.08 : 0
      );
    } else if (t < meta.impactEnd) {
      // Shot 4 · 震天破阵（双波交汇轰击 + GPU 选择性猩红定格！）
      const p = seg(t, meta.impactStart, meta.impactEnd);
      this.cue('impact', true, () => {
        this.audio.onInkSlash();
        this.audio.onSteelRing(460);
        this.audio.onDrum(3, 0.90);
        this.triggerImpactFrameVfx(meta);
        this.spawnBloodBurst(new THREE.Vector3(0, 1.22, 0), new THREE.Vector3(-0.25, 0.88, -0.45).normalize(), 36, 5.4, 3.1, 5.5);
        if (this.severedHeadGroup && this.isKill) {
          this.headDetached = true;
          vic.headPivot.visible = false;
          this.severedHeadGroup.visible = true;
          this.severedHeadGroup.position.set(0, 1.32, 0);
          this.headVel.set(0.75, 2.6, -1.05);
          this.headSpin.set(5.2, 3.4, -5.0);
        }
      });
      att.root.position.set(-0.22, -0.12, 2.35);
      att.torsoPivot.rotation.set(0.24, -0.95, 0.08);
      att.rShoulder.rotation.set(-1.12, -1.02, -1.26);
      att.weapon.root.rotation.set(Math.PI * 0.5, 0, 0.18);
      // Both crescent waves cross-shatter right around the target!
      for (let i = 0; i < 2; i++) {
        const w = this.twinWaves[i];
        w.group.visible = true;
        w.group.position.set(0, 1.18, -0.15 - p * 0.9);
        w.group.rotation.set(0, 0, i === 0 ? 0.42 : -0.42);
        w.group.scale.setScalar(1.35 + easeOutCubic(p) * 1.45);
        w.coreMat.opacity = (1 - p) * 0.88;
        w.auraMat.opacity = (1 - p) * 0.65;
      }
      this.shockRing.visible = true;
      this.shockRing.position.set(0, 0.10, 0.0);
      this.shockRing.rotation.set(-Math.PI * 0.5, 0, 0);
      this.shockRing.scale.setScalar(0.8 + easeOutCubic(p) * 5.2);
      this.shockRingMat.color.setHex(0xffb830);
      this.shockRingMat.opacity = (1 - p) * 0.82;
      if (this.shotCaptionEl) this.shotCaptionEl.textContent = '';
      this.setCameraLocal(2.45, 1.10, -0.82, 0, 1.08, 0.15, lerp(43, 35, p), p < 0.22 ? 0.18 * (1 - p / 0.22) : 0);
    } else {
      // Shot 5 · 扛矛怒视（张飞独有标志性收尾！甩起丈八蛇矛重重扛上右肩，左手叉腰，仰拍怒目霸气近景！）
      const pRaw = seg(t, meta.impactEnd, meta.cardStart);
      this.shockRing.visible = false;
      if (this.isKill) {
        this.poseVictimCollapse(vic, seg(pRaw, 0.08, 0.65), -1);
      } else {
        this.poseVictimKneel(vic, t, 0.56, 0.44);
      }
      const hoist = smooth(seg(pRaw, 0.05, 0.52));
      const bumpT = seg(pRaw, 0.50, 0.78);
      const shoulderBump = bumpT > 0 && bumpT < 1 ? Math.sin(bumpT * Math.PI * 2.2) * Math.exp(-bumpT * 4.5) * 0.08 : 0;
      this.cue('zf_shoulder_thud', pRaw >= 0.50, () => {
        this.audio.onSteelRing(310);
        this.audio.onDrum(1, 0.52);
      });

      att.root.position.set(0, -0.02 * Math.abs(shoulderBump), lerp(2.35, 1.65, smooth(seg(pRaw, 0, 0.45))));
      att.root.rotation.set(0, Math.PI * 0.94, 0);
      att.torsoPivot.rotation.set(lerp(0.22, -0.10, hoist) + shoulderBump * 0.4, lerp(-0.65, -0.16, hoist), shoulderBump * 0.5);
      att.headPivot.rotation.set(-0.08, 0.20, -0.04);
      att.rHip.rotation.set(-0.18, 0, -0.18);
      att.lHip.rotation.set(0.14, 0, 0.18);
      att.rKnee.rotation.set(0.18, 0, 0);
      att.lKnee.rotation.set(0.14, 0, 0);
      // Right hand lifts & rests massive serpent spear comfortably across right shoulder!
      att.rShoulder.rotation.set(lerp(-1.10, -1.48, hoist) + shoulderBump, lerp(-0.85, 0.14, hoist), lerp(-1.15, -0.32, hoist));
      att.rElbow.rotation.set(lerp(-0.22, -1.28, hoist), 0.12, -0.16);
      att.weapon.root.rotation.set(lerp(Math.PI * 0.50, Math.PI * 0.92, hoist), 0.12, lerp(0.18, -0.14, hoist));
      // Left fist planted boldly on hip (叉腰豪迈势！)
      att.lShoulder.rotation.set(0.18, 0.15, 0.62);
      att.lElbow.rotation.set(-1.32, -0.18, -0.36);

      if (this.shotCaptionEl && t < meta.cardStart) this.shotCaptionEl.textContent = isZhangFei ? '四 · 扛矛怒目' : '四 · 扛刃傲视';
      // Keep serpent spear draped clearly across right shoulder + fierce glared face in frame!
      const push = smooth(seg(pRaw, 0.32, 0.96));
      this.setCameraLocal(
        lerp(-1.18, -0.78, push),
        lerp(1.26, ovHY - 0.18, push),
        lerp(-0.65, -0.18, push),
        0.08, lerp(1.42, ovHY - 0.12, push), lerp(2.05, 1.65, smooth(seg(pRaw, 0, 0.45))),
        lerp(42, 35, push)
      );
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

    // Clear blunt impact strokes immediately once impact freeze-frame ends so Shot 5 stays razor-clean
    // AND hide the full-screen 2D canvas whenever empty (zero GPU compositor blend overhead & zero stale tile flicker!).
    if (!inImpact && t < meta.cardStart) {
      this.inkStrokes = [];
      this.inkSplashes = this.inkSplashes.filter((sp) => sp.isGold);
      cv.style.visibility = this.inkSplashes.length > 0 ? 'visible' : 'hidden';
      if (this.inkSplashes.length === 0) return;
    } else {
      cv.style.visibility = 'visible';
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
    this.hideOptionalStageVfx();
    this.onSetKurosawa?.(0);
    if (this.ctx && this.canvasEl) this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    this.inkStrokes = [];
    this.inkSplashes = [];
    this.stageBackdropMat.opacity = 0;
    if (this.onDriveLight) {
      this.onDriveLight(0, 0, -100, 0, 0xffe4bc, 0, 14);
      this.onDriveLight(1, 0, -100, 0, 0xd9f2ff, 0, 14);
      this.onDriveLight(2, 0, -100, 0, 0xff2b22, 0, 14);
    }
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
          const dropPrivateMat = (mt: THREE.Material | undefined) => {
            if (!mt || mt === this.mats.brightGold || mt === this.mats.crimsonSilk) return;
            mt.dispose();
          };
          if (Array.isArray(m.material)) m.material.forEach(dropPrivateMat);
          else dropPrivateMat(m.material as THREE.Material);
        }
      });
      this.severedHeadGroup = null;
    }
  }
}
