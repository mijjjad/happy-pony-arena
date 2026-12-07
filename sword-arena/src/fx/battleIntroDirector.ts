/**
 * v9.8 · BattleIntroDirector — 「山河入画」六大战役开战电影运镜
 *
 * Plays a brief, graceful, 1-tap-skippable sweeping crane flyover when entering a fresh
 * campaign battle, framing the sunset/dawn/fire-night skybox, flanking canyon cliffs,
 * 1,000-soldier army lines, and towering fortress gate with 2.39:1 cinema letterbox bars,
 * classical vertical calligraphy seal stamp, and authentic historical couplet.
 *
 * Comfort mode automatically converts the sweeping crane orbit into a calm, steady drift
 * dissolve with zero camera banking or fast parallax.
 */

import * as THREE from 'three';
import type { BattleId } from '../data/threeKingdoms.ts';

interface IntroScrollCopy {
  eraZh: string;
  eraEn: string;
  sealZh: string;
  titleZh: string;
  coupletZh: string;
  coupletEn: string;
  accent: string;
}

const INTRO_SCROLLS: Record<BattleId, IntroScrollCopy> = {
  hulao: {
    eraZh: '初平元年 · 公元一九〇',
    eraEn: '190 AD · Hulao Pass',
    sealZh: '讨董',
    titleZh: '虎牢关血战',
    coupletZh: '温酒未寒千骑动，画戟横空万里秋',
    coupletEn: 'Before the wine cools, ten thousand riders charge the dusk.',
    accent: '#f0b868',
  },
  changban: {
    eraZh: '建安十三年 · 公元二〇八',
    eraEn: '208 AD · Changban Slope',
    sealZh: '孤胆',
    titleZh: '长坂坡突围',
    coupletZh: '七进七出浑身胆，单骑横枪护幼主',
    coupletEn: 'A lone silver spear defies the Tiger-Leopard tide at dawn.',
    accent: '#b6dfc2',
  },
  guandu: {
    eraZh: '建安五年 · 公元二〇〇',
    eraEn: '200 AD · Battle of Guandu',
    sealZh: '火袭',
    titleZh: '官渡火夜决战',
    coupletZh: '烈焰照彻乌巢夜，铁甲连营定中原',
    coupletEn: 'Wuchao burns red across the midnight plains.',
    accent: '#ff8a52',
  },
  tongguan: {
    eraZh: '建安十六年 · 公元二一一',
    eraEn: '211 AD · Tongguan Pass',
    sealZh: '冰原',
    titleZh: '潼关雪原马战',
    coupletZh: '朔风卷雪马蹄寒，铁骑横渡渭水关',
    coupletEn: 'Iron hooves shatter frozen snow along the Wei River.',
    accent: '#a8d0f2',
  },
  xiaoyaojin: {
    eraZh: '建安二十年 · 公元二一五',
    eraEn: '215 AD · Xiaoyao Ford',
    sealZh: '威震',
    titleZh: '逍遥津奇袭',
    coupletZh: '八百虎贲破十万，江东夜闻不敢啼',
    coupletEn: 'Eight hundred fearless riders break a hundred thousand sails.',
    accent: '#a2d9cf',
  },
  fancheng: {
    eraZh: '建安二十四年 · 公元二一九',
    eraEn: '219 AD · Siege of Fancheng',
    sealZh: '水淹',
    titleZh: '樊城暴雨围城',
    coupletZh: '秋雨连江淹七军，青龙映月震华夏',
    coupletEn: 'Storm waters flood seven armies beneath the Green Dragon blade.',
    accent: '#9ec4e8',
  },
};

export interface BattleIntroStartParams {
  battleId: BattleId;
  camera: THREE.PerspectiveCamera;
  endPos: THREE.Vector3;
  endYaw: number;
  endPitch: number;
  endFov: number;
  gateZ: number;
  comfortMode: boolean;
  onUpdateSun?: (x: number, z: number, fx: number, fz: number) => void;
  onFinish?: () => void;
  onPlayHorn?: () => void;
}

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const easeOutQuart = (t: number): number => 1 - Math.pow(1 - t, 4);

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export class BattleIntroDirector {
  public active = false;
  private elapsed = 0;
  private duration = 4.3;
  private comfortMode = false;
  private camera: THREE.PerspectiveCamera | null = null;
  private startPos = new THREE.Vector3();
  private midPos = new THREE.Vector3();
  private endPos = new THREE.Vector3();
  private startLook = new THREE.Vector3();
  private midLook = new THREE.Vector3();
  private endLook = new THREE.Vector3();
  private tmpPos = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private endFov = 64;
  private onUpdateSun: ((x: number, z: number, fx: number, fz: number) => void) | null = null;
  private onFinish: (() => void) | null = null;
  private rootEl: HTMLElement | null = null;
  private cardEl: HTMLElement | null = null;
  private eraEl: HTMLElement | null = null;
  private titleEl: HTMLElement | null = null;
  private sealEl: HTMLElement | null = null;
  private coupletEl: HTMLElement | null = null;
  private barTopEl: HTMLElement | null = null;
  private barBotEl: HTMLElement | null = null;
  private skipBound = false;

  constructor() {
    this.ensureDom();
  }

  private ensureDom(): void {
    if (typeof document === 'undefined' || this.rootEl) return;
    const root = document.createElement('div');
    root.id = 'battle-intro-overlay';
    root.className = 'bi-overlay hidden';
    root.innerHTML = `
      <div class="bi-bar bi-bar-top"></div>
      <div class="bi-bar bi-bar-bot"></div>
      <div class="bi-vignette"></div>
      <div class="bi-card">
        <div class="bi-era-row">
          <span class="bi-line"></span>
          <span class="bi-era"></span>
          <span class="bi-line"></span>
        </div>
        <div class="bi-title-row">
          <h2 class="bi-title"></h2>
          <span class="bi-seal"></span>
        </div>
        <p class="bi-couplet"></p>
      </div>
      <button type="button" class="bi-skip-btn">点击 / 按任意键跳过</button>
    `;
    document.body.appendChild(root);
    this.rootEl = root;
    this.cardEl = root.querySelector('.bi-card');
    this.eraEl = root.querySelector('.bi-era');
    this.titleEl = root.querySelector('.bi-title');
    this.sealEl = root.querySelector('.bi-seal');
    this.coupletEl = root.querySelector('.bi-couplet');
    this.barTopEl = root.querySelector('.bi-bar-top');
    this.barBotEl = root.querySelector('.bi-bar-bot');

    if (!this.skipBound) {
      this.skipBound = true;
      root.addEventListener('pointerdown', (e) => {
        if (!this.active) return;
        e.stopPropagation();
        this.skip();
      });
    }
  }

  public start(params: BattleIntroStartParams): void {
    try {
      this.ensureDom();
      this.active = true;
      this.elapsed = 0;
      this.comfortMode = params.comfortMode;
      this.duration = params.comfortMode ? 2.6 : 4.3;
      this.camera = params.camera;
      this.endFov = params.endFov;
      this.onUpdateSun = params.onUpdateSun ?? null;
      this.onFinish = params.onFinish ?? null;

      this.endPos.copy(params.endPos);
      const fwdX = -Math.sin(params.endYaw);
      const fwdZ = -Math.cos(params.endYaw);
      this.endLook.set(
        this.endPos.x + fwdX * 42,
        this.endPos.y + Math.sin(params.endPitch) * 42,
        this.endPos.z + fwdZ * 42
      );

      if (params.comfortMode) {
        // Gentle calm elevation drift with zero lateral sweep or banking
        this.startPos.set(this.endPos.x, this.endPos.y + 4.2, this.endPos.z + 7.5);
        this.midPos.set(this.endPos.x, this.endPos.y + 1.8, this.endPos.z + 3.2);
        this.startLook.set(0, 8.5, params.gateZ + 12);
        this.midLook.copy(this.startLook).lerp(this.endLook, 0.55);
      } else {
        // Dramatic sweeping crane shot across flanking cliffs, sunset sky, armies & fortress wall!
        this.startPos.set(-28, this.endPos.y + 16.5, this.endPos.z - 30);
        this.midPos.set(11, this.endPos.y + 7.8, this.endPos.z + 5.5);
        this.startLook.set(2, 10.5, params.gateZ + 4);
        this.midLook.set(0, 6.2, params.gateZ + 28);
      }

      const copy = INTRO_SCROLLS[params.battleId] ?? INTRO_SCROLLS.hulao;
      if (this.eraEl) this.eraEl.textContent = copy.eraZh;
      if (this.titleEl) this.titleEl.textContent = copy.titleZh;
      if (this.sealEl) {
        this.sealEl.textContent = copy.sealZh;
        this.sealEl.classList.remove('stamped');
      }
      if (this.coupletEl) this.coupletEl.textContent = copy.coupletZh;
      if (this.rootEl) {
        this.rootEl.style.setProperty('--bi-accent', copy.accent);
        this.rootEl.classList.remove('hidden');
        this.rootEl.style.opacity = '1';
      }

      const hudEl = document.getElementById('screen-hud');
      if (hudEl) hudEl.style.opacity = '0';

      params.onPlayHorn?.();
      this.applyAtTime(0);
    } catch {
      this.skip();
    }
  }

  public update(dt: number): void {
    if (!this.active) return;
    try {
      this.elapsed += Math.max(0, Math.min(0.08, dt));
      if (this.elapsed >= this.duration) {
        this.finish();
        return;
      }
      this.applyAtTime(this.elapsed);
    } catch {
      this.skip();
    }
  }

  public scrubTo(tSec: number): void {
    if (!this.active) return;
    this.elapsed = Math.max(0, Math.min(this.duration - 0.01, tSec));
    this.applyAtTime(this.elapsed);
  }

  private applyAtTime(t: number): void {
    if (!this.camera) return;
    const p = clamp01(t / this.duration);
    const e = easeInOutCubic(p);

    // Quadratic Bezier crane path -> settles smoothly right into first-person eyes!
    const inv = 1 - e;
    this.tmpPos.set(
      inv * inv * this.startPos.x + 2 * inv * e * this.midPos.x + e * e * this.endPos.x,
      inv * inv * this.startPos.y + 2 * inv * e * this.midPos.y + e * e * this.endPos.y,
      inv * inv * this.startPos.z + 2 * inv * e * this.midPos.z + e * e * this.endPos.z
    );
    const le = easeOutQuart(p);
    const li = 1 - le;
    this.tmpLook.set(
      li * li * this.startLook.x + 2 * li * le * this.midLook.x + le * le * this.endLook.x,
      li * li * this.startLook.y + 2 * li * le * this.midLook.y + le * le * this.endLook.y,
      li * li * this.startLook.z + 2 * li * le * this.midLook.z + le * le * this.endLook.z
    );

    this.camera.position.copy(this.tmpPos);
    this.camera.lookAt(this.tmpLook);
    const targetFov = this.comfortMode ? this.endFov : THREE.MathUtils.lerp(52, this.endFov, easeInOutCubic(p));
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    const dx = this.tmpLook.x - this.tmpPos.x;
    const dz = this.tmpLook.z - this.tmpPos.z;
    const len = Math.hypot(dx, dz) || 1;
    this.onUpdateSun?.(this.tmpPos.x, this.tmpPos.z, dx / len, dz / len);

    // Animate 2.39:1 letterbox bars retracting smoothly in final 24%
    const barOpen = p < 0.76 ? 1 : 1 - easeInOutCubic((p - 0.76) / 0.24);
    const barPct = (barOpen * 10.5).toFixed(2);
    if (this.barTopEl) this.barTopEl.style.height = `${barPct}vh`;
    if (this.barBotEl) this.barBotEl.style.height = `${barPct}vh`;

    // Fade calligraphic scroll card in cleanly (0.08..0.24) and out gracefully (0.64..0.82)
    const cardIn = clamp01((p - 0.07) / 0.16);
    const cardOut = 1 - clamp01((p - 0.64) / 0.18);
    const cardOp = cardIn * cardOut;
    if (this.cardEl) {
      this.cardEl.style.opacity = cardOp.toFixed(3);
      const lift = (1 - cardIn) * 14 - (1 - cardOut) * 8;
      this.cardEl.style.transform = `translateY(${lift.toFixed(1)}px)`;
    }
    if (this.sealEl && p >= 0.20) {
      this.sealEl.classList.add('stamped');
    }

    // Fade gameplay HUD gently back in right before handover so there is zero hard pop
    const hudEl = document.getElementById('screen-hud');
    if (hudEl) {
      hudEl.style.opacity = p > 0.78 ? clamp01((p - 0.78) / 0.22).toFixed(3) : '0';
    }
  }

  public skip(): void {
    if (!this.active) return;
    this.finish();
  }

  private finish(): void {
    this.active = false;
    if (this.camera) {
      this.camera.fov = this.endFov;
      this.camera.updateProjectionMatrix();
    }
    if (this.rootEl) {
      this.rootEl.classList.add('hidden');
      this.rootEl.style.opacity = '0';
    }
    const hudEl = document.getElementById('screen-hud');
    if (hudEl) hudEl.style.opacity = '1';
    const cb = this.onFinish;
    this.onFinish = null;
    this.onUpdateSun = null;
    cb?.();
  }
}
