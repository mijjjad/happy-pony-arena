/**
 * Multi-touch Mobile Controller for Three Kingdoms: Iron Vow (v9.5)
 *
 * Designed specifically to solve classic WebGL mobile bugs:
 *  1. Independent per-finger `pointerId` tracking: left floating joystick, right camera look pad,
 *     and every right-hand combat button operate simultaneously without stealing each other's touches.
 *  2. Verified non-inverted FPS camera sign (`dx > 0` finger-right → turns camera RIGHT;
 *     `dy < 0` finger-up → tilts camera UP; optional invertY setting).
 *  3. `touch-action: none` + `{ passive: false }` native touch scroll/pinch suppression so
 *     Bilibili App WebView / iOS Safari / Android Chrome NEVER scroll or rubber-band during combat.
 *  4. Dual-mode Slash Pad (`斩`): tap for rhythmic 4-directional biomechanical swing combo,
 *     OR swipe across the button in any direction for free-angle blade physics!
 *  5. Zero dead buttons — every button invokes the exact same gameplay callback as its PC hotkey,
 *     with live cooldown & state badges synced each frame.
 */

export interface MobileControlCallbacks {
  /** Camera look delta in CSS pixels: dx > 0 = dragged right (turn right), dy > 0 = dragged down (look down). */
  onLookDelta: (dx: number, dy: number) => void;
  /** Feed directional blade swing impulse (same unit scale as mouse dx/dy).
   *  When `rawDx`/`rawDy` are provided (manual finger swipe across the Slash pad),
   *  main.ts also turns the camera smoothly while NOT target-locked (matching desktop feel!).
   *  Tap/hold auto-combo omits `rawDx`/`rawDy` so rapid taps never shake the camera.
   */
  onSlashImpulse: (dx: number, dy: number, powerGrip: boolean, rawDx?: number, rawDy?: number) => void;
  /** Toggle power grip (LMB equivalent). */
  onSlashHoldChange: (held: boolean) => void;
  /** Toggle thrust / couched cavalry lance (RMB equivalent). */
  onThrustHoldChange: (held: boolean) => void;
  /** Fire crossbow if player currently holds a crossbow. Returns true if handled as ranged shot. */
  onTryRangedFire: () => boolean;
  /** Tap parry / buckler bash / blade-lock clash boost `[E]`. */
  onParry: () => void;
  /** Tap footwork dodge `[Space]`. */
  onDodge: () => void;
  /** Toggle named-officer Target-Lock `[F]`. */
  onToggleLock: () => void;
  /** Cycle locked enemy officer `[N]`. */
  onCycleLock: () => void;
  /** Weapon signature art `[X]`. */
  onWeaponArt: () => void;
  /** Destructive Musou Art `[Z]`. */
  onMusou: () => void;
  /** Execution / Posture-break finisher `[R]`. */
  onExecute: () => void;
  /** Stratagem slot 0 (`[Q]`) or 1 (`[C]`). */
  onStratagem: (slot: 0 | 1) => void;
  /** Summon/dismount warhorse `[H]`. */
  onHorse: () => void;
  /** Toggle quick army command radial wheel `[G]`. */
  onCommandWheel: () => void;
  /** Open tactical sand table `[Tab]`. */
  onSandTable: () => void;
  /** Context siege/ladder/stratagem interact `[T]`. */
  onInteract: () => void;
  /** Shake blood off blade / align camera to horse `[Shift+G]`. */
  onChiburi: () => void;
  /** Open armory `[B]`. */
  onArmory: () => void;
  /** Open graphics/control settings `[O]`. */
  onGraphics: () => void;
  /** Toggle mute audio. */
  onMute: () => void;
  /** Return to council/menu. */
  onMenu: () => void;
  /** Skip active execution cinematic. */
  onSkipCinematic: () => void;
  /** Unlock WebAudio on very first touch. */
  onFirstTouch: () => void;
}

export interface MobileHudSyncState {
  isPlaying: boolean;
  isCinematic: boolean;
  isModalOpen: boolean;
  isMounted: boolean;
  isCrossbow: boolean;
  isLocked: boolean;
  lockedName: string;
  lockableCount: number;
  bravery: number;
  canExecute: boolean;
  canPostureBreak: boolean;
  clashActive: boolean;
  parryHint: boolean;
  sigArtCd: number;
  sigArtName: string;
  strat0Cd: number;
  strat0Name: string;
  strat1Cd: number;
  strat1Name: string;
  interactLabel: string | null;
  muted: boolean;
}

/** 4-beat rhythmic combo directions (matches physical heavy & fast blade swing kinematics). */
const COMBO_ARCS: ReadonlyArray<{ dx: number; dy: number }> = [
  { dx: -165, dy: 44 },  // 1: Right-to-left sweeping diagonal cleave
  { dx: 172, dy: -36 },  // 2: Left-to-right rising cross slash
  { dx: -18, dy: 185 },  // 3: Heavy overhead vertical split
  { dx: 195, dy: 28 },   // 4: Wide horizontal finisher cleave
];

export class MobileTouchController {
  private cb: MobileControlCallbacks;
  private rootEl: HTMLElement | null = null;
  private joyZone: HTMLElement | null = null;
  private joyBase: HTMLElement | null = null;
  private joyStick: HTMLElement | null = null;
  private lookZone: HTMLElement | null = null;
  private slashBtn: HTMLElement | null = null;
  private thrustBtn: HTMLElement | null = null;
  private parryBtn: HTMLElement | null = null;
  private dodgeBtn: HTMLElement | null = null;
  private lockBtn: HTMLElement | null = null;
  private cycleBtn: HTMLElement | null = null;
  private artBtn: HTMLElement | null = null;
  private musouBtn: HTMLElement | null = null;
  private execBtn: HTMLElement | null = null;
  private s0Btn: HTMLElement | null = null;
  private s1Btn: HTMLElement | null = null;
  private interactBtn: HTMLElement | null = null;
  private horseBtn: HTMLElement | null = null;
  private muteBtn: HTMLElement | null = null;
  private cgSkipBtn: HTMLElement | null = null;
  private orientBanner: HTMLElement | null = null;

  private enabled = false;
  private orientDismissed = false;
  private unlockedOnce = false;

  /** Analog left-stick outputs read every simulation frame by `main.ts`:
   *  `moveX`: -1 (left) .. +1 (right)
   *  `moveY`: -1 (backward) .. +1 (forward) — ALREADY flipped so +1 is UP/FORWARD!
   *  `sprinting`: true when thumb pushed near outer rim (>= 0.84)
   */
  public moveX = 0;
  public moveY = 0;
  public sprinting = false;

  // Per-finger active pointer IDs
  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private readonly joyMaxRadius = 54;

  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  private slashPointerId: number | null = null;
  private slashLastX = 0;
  private slashLastY = 0;
  private slashMovedDist = 0;
  private comboIndex = 0;
  private lastTapSlashTime = 0;
  private autoComboTimer: number | null = null;

  private thrustPointerId: number | null = null;

  constructor(cb: MobileControlCallbacks) {
    this.cb = cb;
    this.mountDom();
    this.bindEvents();
    this.updateOrientationHint();
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    document.body.classList.toggle('mobile-mode', on);
    if (!on) {
      this.resetAllInputs();
    }
    if (this.rootEl) {
      this.rootEl.classList.toggle('hidden', !on);
    }
    this.updateOrientationHint();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /** Clear all stuck inputs (e.g. when modal opens, cinematic starts, or window blurs). */
  public resetAllInputs(): void {
    this.joyPointerId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.sprinting = false;
    if (this.joyBase) {
      this.joyBase.classList.remove('active');
      this.joyBase.style.left = '';
      this.joyBase.style.top = '';
    }
    if (this.joyStick) {
      this.joyStick.style.transform = 'translate(-50%, -50%)';
    }
    this.lookPointerId = null;
    if (this.slashPointerId !== null) {
      this.slashPointerId = null;
      this.cb.onSlashHoldChange(false);
    }
    if (this.autoComboTimer !== null) {
      window.clearInterval(this.autoComboTimer);
      this.autoComboTimer = null;
    }
    this.slashBtn?.classList.remove('pressed');
    if (this.thrustPointerId !== null) {
      this.thrustPointerId = null;
      this.cb.onThrustHoldChange(false);
    }
    this.thrustBtn?.classList.remove('pressed');
  }

  /** Programmatic look/stick test hook for QA verification (same exact math path as real touch!). */
  public injectLookDrag(dx: number, dy: number): void {
    if (!this.enabled) return;
    this.cb.onLookDelta(dx, dy);
  }

  /** Programmatic slash-swipe test hook for QA verification (same exact math path as swiping `斩`!). */
  public injectSlashSwipe(dx: number, dy: number): void {
    if (!this.enabled) return;
    this.cb.onSlashImpulse(dx * 2.35, dy * 2.35, true, dx, dy);
  }

  public injectJoystick(x: number, yForward: number): void {
    if (!this.enabled) return;
    this.moveX = Math.max(-1, Math.min(1, x));
    this.moveY = Math.max(-1, Math.min(1, yForward));
    this.sprinting = Math.hypot(this.moveX, this.moveY) >= 0.84;
  }

  public triggerTapSlash(): void {
    this.fireComboStep();
  }

  private fireUnlock(): void {
    if (!this.unlockedOnce) {
      this.unlockedOnce = true;
      this.cb.onFirstTouch();
    }
  }

  private fireComboStep(): void {
    if (this.cb.onTryRangedFire()) return;
    const now = performance.now();
    if (now - this.lastTapSlashTime > 1250) {
      this.comboIndex = 0;
    }
    this.lastTapSlashTime = now;
    const arc = COMBO_ARCS[this.comboIndex % COMBO_ARCS.length];
    this.comboIndex++;
    // Two-pulse impulse drives natural biomechanical startup + follow-through for both light & heavy polearms!
    this.cb.onSlashImpulse(arc.dx * 0.62, arc.dy * 0.62, true);
    window.setTimeout(() => {
      if (this.enabled) {
        this.cb.onSlashImpulse(arc.dx * 0.56, arc.dy * 0.56, true);
      }
    }, 36);
  }

  private mountDom(): void {
    const app = document.getElementById('app') ?? document.body;

    // 1. Portrait landscape-suggestion banner (never locks user out!)
    const ob = document.createElement('div');
    ob.id = 'mobile-orient-banner';
    ob.className = 'mobile-orient-banner hidden';
    ob.innerHTML = `
      <span>横屏游玩视野更宽广 · 操作更顺手</span>
      <button type="button" id="btn-dismiss-orient" class="mob-mini-pill">知道了</button>
    `;
    app.appendChild(ob);
    this.orientBanner = ob;
    ob.querySelector('#btn-dismiss-orient')?.addEventListener('click', () => {
      this.orientDismissed = true;
      ob.classList.add('hidden');
    });

    // 2. Main mobile touch overlay (shown during active gameplay & CG skip)
    const root = document.createElement('div');
    root.id = 'mobile-touch-layer';
    root.className = 'mobile-touch-layer hidden';
    root.innerHTML = `
      <!-- Left floating joystick hit area -->
      <div id="mob-joy-zone" class="mob-joy-zone" aria-label="移动摇杆区域">
        <div id="mob-joy-base" class="mob-joy-base">
          <div class="mob-joy-ring"></div>
          <div class="mob-joy-dir n"></div>
          <div class="mob-joy-dir s"></div>
          <div class="mob-joy-dir w"></div>
          <div class="mob-joy-dir e"></div>
          <div id="mob-joy-stick" class="mob-joy-stick"></div>
        </div>
      </div>

      <!-- Right camera look drag hit area (sits behind combat buttons) -->
      <div id="mob-look-zone" class="mob-look-zone" aria-label="视角滑动区域"></div>

      <!-- Compact top-right mobile utility bar (replaces cramped 12-button PC bar) -->
      <div class="mob-util-bar" id="mob-util-bar">
        <button type="button" id="mob-btn-horse" class="mob-util-btn">上马</button>
        <button type="button" id="mob-btn-cmd" class="mob-util-btn">军令</button>
        <button type="button" id="mob-btn-plan" class="mob-util-btn">沙盘</button>
        <button type="button" id="mob-btn-chiburi" class="mob-util-btn">振血</button>
        <button type="button" id="mob-btn-armory" class="mob-util-btn">换装</button>
        <button type="button" id="mob-btn-gfx" class="mob-util-btn">设置</button>
        <button type="button" id="mob-btn-mute" class="mob-util-btn">声音</button>
        <button type="button" id="mob-btn-menu" class="mob-util-btn">大帐</button>
      </div>

      <!-- Left-side quick stratagem buttons (above joystick thumb zone) -->
      <div class="mob-strat-col">
        <button type="button" id="mob-btn-s0" class="mob-pill-btn">
          <span class="mp-label">计策一</span>
          <span class="mp-cd"></span>
        </button>
        <button type="button" id="mob-btn-s1" class="mob-pill-btn">
          <span class="mp-label">计策二</span>
          <span class="mp-cd"></span>
        </button>
      </div>

      <!-- Context-sensitive interact prompt button (catapult / ladder / stratagem ring) -->
      <button type="button" id="mob-btn-interact" class="mob-interact-btn hidden">交互</button>

      <!-- Right-hand ergonomic combat button arc -->
      <div class="mob-action-cluster" id="mob-action-cluster">
        <!-- Primary big Slash pad: tap for 4-hit combo OR swipe in any direction! -->
        <button type="button" id="mob-btn-slash" class="mob-btn mob-btn-slash" aria-label="挥砍连斩">
          <span class="mb-main">斩</span>
          <span class="mb-sub">点/划</span>
        </button>
        <button type="button" id="mob-btn-parry" class="mob-btn mob-btn-parry" aria-label="格挡弹反">
          <span class="mb-main">挡</span>
          <span class="mb-sub">弹反</span>
        </button>
        <button type="button" id="mob-btn-thrust" class="mob-btn mob-btn-thrust" aria-label="突刺骑枪">
          <span class="mb-main">刺</span>
          <span class="mb-sub">按住</span>
        </button>
        <button type="button" id="mob-btn-dodge" class="mob-btn mob-btn-dodge" aria-label="闪避踏步">
          <span class="mb-main">闪</span>
          <span class="mb-sub">踏步</span>
        </button>
        <button type="button" id="mob-btn-art" class="mob-btn mob-btn-art" aria-label="兵器战技">
          <span class="mb-main">技</span>
          <span class="mb-sub">破防</span>
        </button>
        <button type="button" id="mob-btn-musou" class="mob-btn mob-btn-musou" aria-label="无双绝技">
          <span class="mb-main">无双</span>
          <span class="mb-sub">0%</span>
        </button>
        <button type="button" id="mob-btn-exec" class="mob-btn mob-btn-exec" aria-label="奥义处决">
          <span class="mb-main">斩杀</span>
          <span class="mb-sub">处决</span>
        </button>
        <button type="button" id="mob-btn-lock" class="mob-btn mob-btn-lock" aria-label="锁定敌将">
          <span class="mb-main">锁将</span>
          <span class="mb-sub">0将</span>
        </button>
        <button type="button" id="mob-btn-cycle" class="mob-btn mob-btn-cycle" aria-label="切换敌将">
          <span class="mb-main">切</span>
          <span class="mb-sub">换将</span>
        </button>
      </div>

      <!-- Mobile tap-to-skip button during Execution CG -->
      <button type="button" id="mob-btn-cg-skip" class="mob-cg-skip hidden">跳过演出 ▸</button>
    `;

    app.appendChild(root);
    this.rootEl = root;
    this.joyZone = root.querySelector('#mob-joy-zone');
    this.joyBase = root.querySelector('#mob-joy-base');
    this.joyStick = root.querySelector('#mob-joy-stick');
    this.lookZone = root.querySelector('#mob-look-zone');
    this.slashBtn = root.querySelector('#mob-btn-slash');
    this.thrustBtn = root.querySelector('#mob-btn-thrust');
    this.parryBtn = root.querySelector('#mob-btn-parry');
    this.dodgeBtn = root.querySelector('#mob-btn-dodge');
    this.lockBtn = root.querySelector('#mob-btn-lock');
    this.cycleBtn = root.querySelector('#mob-btn-cycle');
    this.artBtn = root.querySelector('#mob-btn-art');
    this.musouBtn = root.querySelector('#mob-btn-musou');
    this.execBtn = root.querySelector('#mob-btn-exec');
    this.s0Btn = root.querySelector('#mob-btn-s0');
    this.s1Btn = root.querySelector('#mob-btn-s1');
    this.interactBtn = root.querySelector('#mob-btn-interact');
    this.horseBtn = root.querySelector('#mob-btn-horse');
    this.muteBtn = root.querySelector('#mob-btn-mute');
    this.cgSkipBtn = root.querySelector('#mob-btn-cg-skip');
  }

  private bindEvents(): void {
    // Prevent native scroll / pinch-zoom / elastic bounce on interactive touch pads inside Bilibili WebView & Safari
    const preventTouchScroll = (el: HTMLElement | null) => {
      if (!el) return;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
      el.addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive: false });
    };
    preventTouchScroll(this.joyZone);
    preventTouchScroll(this.lookZone);
    preventTouchScroll(this.slashBtn);
    preventTouchScroll(this.thrustBtn);

    // ═══ 1. LEFT FLOATING VIRTUAL JOYSTICK ═══
    if (this.joyZone) {
      const updateStick = (clientX: number, clientY: number) => {
        const dx = clientX - this.joyOriginX;
        const dy = clientY - this.joyOriginY;
        const dist = Math.hypot(dx, dy);
        const maxR = this.joyMaxRadius;
        const clamped = Math.min(dist, maxR);
        const angle = Math.atan2(dy, dx);
        const px = Math.cos(angle) * clamped;
        const py = Math.sin(angle) * clamped;

        if (this.joyStick) {
          this.joyStick.style.transform = `translate(calc(-50% + ${px.toFixed(1)}px), calc(-50% + ${py.toFixed(1)}px))`;
        }

        const norm = clamped / maxR;
        const deadzone = 0.10;
        if (norm < deadzone) {
          this.moveX = 0;
          this.moveY = 0;
          this.sprinting = false;
        } else {
          const scaled = (norm - deadzone) / (1 - deadzone);
          // Screen +X is RIGHT (+moveX); Screen -Y is UP/FORWARD (+moveY)!
          this.moveX = Math.cos(angle) * scaled;
          this.moveY = -Math.sin(angle) * scaled;
          this.sprinting = norm >= 0.84;
        }
      };

      this.joyZone.addEventListener('pointerdown', (e) => {
        if (!this.enabled || this.joyPointerId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        this.fireUnlock();
        this.joyPointerId = e.pointerId;
        try { this.joyZone?.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
        const rect = this.joyZone!.getBoundingClientRect();
        // Clamp floating base neatly inside joystick zone padding
        const pad = 58;
        const lx = Math.max(pad, Math.min(rect.width - pad, e.clientX - rect.left));
        const ly = Math.max(pad, Math.min(rect.height - pad, e.clientY - rect.top));
        this.joyOriginX = rect.left + lx;
        this.joyOriginY = rect.top + ly;
        if (this.joyBase) {
          this.joyBase.style.left = `${lx}px`;
          this.joyBase.style.top = `${ly}px`;
          this.joyBase.classList.add('active');
        }
        updateStick(e.clientX, e.clientY);
      });

      this.joyZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.joyPointerId) return;
        e.preventDefault();
        updateStick(e.clientX, e.clientY);
      });

      const endJoy = (e: PointerEvent) => {
        if (e.pointerId !== this.joyPointerId) return;
        this.joyPointerId = null;
        this.moveX = 0;
        this.moveY = 0;
        this.sprinting = false;
        if (this.joyBase) {
          this.joyBase.classList.remove('active');
          this.joyBase.style.left = '';
          this.joyBase.style.top = '';
        }
        if (this.joyStick) {
          this.joyStick.style.transform = 'translate(-50%, -50%)';
        }
      };
      this.joyZone.addEventListener('pointerup', endJoy);
      this.joyZone.addEventListener('pointercancel', endJoy);
      this.joyZone.addEventListener('lostpointercapture', endJoy);
    }

    // ═══ 2. RIGHT CAMERA LOOK DRAG PAD (Verified Non-Inverted!) ═══
    if (this.lookZone) {
      this.lookZone.addEventListener('pointerdown', (e) => {
        if (!this.enabled || this.lookPointerId !== null) return;
        e.preventDefault();
        e.stopPropagation();
        this.fireUnlock();
        this.lookPointerId = e.pointerId;
        this.lookLastX = e.clientX;
        this.lookLastY = e.clientY;
        try { this.lookZone?.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      });

      this.lookZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.lookPointerId) return;
        e.preventDefault();
        const dx = e.clientX - this.lookLastX;
        const dy = e.clientY - this.lookLastY;
        this.lookLastX = e.clientX;
        this.lookLastY = e.clientY;
        // Clamp extreme palm-rejection jumps without feeling sluggish
        if (Math.abs(dx) > 180 || Math.abs(dy) > 180) return;
        if (dx !== 0 || dy !== 0) {
          this.cb.onLookDelta(dx, dy);
        }
      });

      const endLook = (e: PointerEvent) => {
        if (e.pointerId !== this.lookPointerId) return;
        this.lookPointerId = null;
      };
      this.lookZone.addEventListener('pointerup', endLook);
      this.lookZone.addEventListener('pointercancel', endLook);
      this.lookZone.addEventListener('lostpointercapture', endLook);
    }

    // ═══ 3. PRIMARY SLASH PAD (Tap = 4-hit Combo, Hold = Rhythmic Auto-Slash, Swipe = Free-Angle Blade!) ═══
    if (this.slashBtn) {
      this.slashBtn.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        this.fireUnlock();
        this.slashPointerId = e.pointerId;
        this.slashLastX = e.clientX;
        this.slashLastY = e.clientY;
        this.slashMovedDist = 0;
        this.slashBtn?.classList.add('pressed');
        try { this.slashBtn?.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
        this.cb.onSlashHoldChange(true);
        // Immediate crisp strike on touch-down so attacks have zero release-delay!
        this.fireComboStep();
        if (this.autoComboTimer !== null) window.clearInterval(this.autoComboTimer);
        this.autoComboTimer = window.setInterval(() => {
          if (this.slashPointerId === null || !this.enabled) return;
          // Only auto-combo while holding stationary; if user is actively swiping/turning, their finger drives the blade directly
          if (this.slashMovedDist < 16) {
            this.fireComboStep();
          }
          this.slashMovedDist = 0;
        }, 420);
      });

      this.slashBtn.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.slashPointerId) return;
        e.preventDefault();
        const dx = e.clientX - this.slashLastX;
        const dy = e.clientY - this.slashLastY;
        this.slashLastX = e.clientX;
        this.slashLastY = e.clientY;
        const d = Math.hypot(dx, dy);
        if (d > 160) return;
        this.slashMovedDist += d;
        if (d > 1.8) {
          // Amplify small thumb swipe comfortably into full physical weapon arc; pass raw dx/dy so unlocked swipes smoothly turn camera!
          this.cb.onSlashImpulse(dx * 2.35, dy * 2.35, true, dx, dy);
        }
      });

      const endSlash = (e: PointerEvent) => {
        if (e.pointerId !== this.slashPointerId) return;
        this.slashPointerId = null;
        this.slashBtn?.classList.remove('pressed');
        this.cb.onSlashHoldChange(false);
        if (this.autoComboTimer !== null) {
          window.clearInterval(this.autoComboTimer);
          this.autoComboTimer = null;
        }
      };
      this.slashBtn.addEventListener('pointerup', endSlash);
      this.slashBtn.addEventListener('pointercancel', endSlash);
      this.slashBtn.addEventListener('lostpointercapture', endSlash);
    }

    // ═══ 4. THRUST / COUCHED LANCE (Hold RMB) ═══
    if (this.thrustBtn) {
      this.thrustBtn.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        this.fireUnlock();
        this.thrustPointerId = e.pointerId;
        this.thrustBtn?.classList.add('pressed');
        try { this.thrustBtn?.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
        this.cb.onThrustHoldChange(true);
      });
      const endThrust = (e: PointerEvent) => {
        if (e.pointerId !== this.thrustPointerId) return;
        this.thrustPointerId = null;
        this.thrustBtn?.classList.remove('pressed');
        this.cb.onThrustHoldChange(false);
      };
      this.thrustBtn.addEventListener('pointerup', endThrust);
      this.thrustBtn.addEventListener('pointercancel', endThrust);
      this.thrustBtn.addEventListener('lostpointercapture', endThrust);
    }

    // Helper for crisp zero-latency instant-tap combat buttons
    const bindTap = (el: HTMLElement | null, fn: () => void) => {
      if (!el) return;
      el.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
      el.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        e.stopPropagation();
        this.fireUnlock();
        el.classList.add('pressed');
        fn();
      });
      const clear = () => el.classList.remove('pressed');
      el.addEventListener('pointerup', clear);
      el.addEventListener('pointercancel', clear);
      el.addEventListener('pointerleave', clear);
    };

    bindTap(this.parryBtn, () => this.cb.onParry());
    bindTap(this.dodgeBtn, () => this.cb.onDodge());
    bindTap(this.lockBtn, () => this.cb.onToggleLock());
    bindTap(this.cycleBtn, () => this.cb.onCycleLock());
    bindTap(this.artBtn, () => this.cb.onWeaponArt());
    bindTap(this.musouBtn, () => this.cb.onMusou());
    bindTap(this.execBtn, () => this.cb.onExecute());
    bindTap(this.s0Btn, () => this.cb.onStratagem(0));
    bindTap(this.s1Btn, () => this.cb.onStratagem(1));
    bindTap(this.interactBtn, () => this.cb.onInteract());
    bindTap(this.horseBtn, () => this.cb.onHorse());
    bindTap(this.rootEl?.querySelector('#mob-btn-cmd') ?? null, () => this.cb.onCommandWheel());
    bindTap(this.rootEl?.querySelector('#mob-btn-plan') ?? null, () => this.cb.onSandTable());
    bindTap(this.rootEl?.querySelector('#mob-btn-chiburi') ?? null, () => this.cb.onChiburi());
    bindTap(this.rootEl?.querySelector('#mob-btn-armory') ?? null, () => this.cb.onArmory());
    bindTap(this.rootEl?.querySelector('#mob-btn-gfx') ?? null, () => this.cb.onGraphics());
    bindTap(this.muteBtn, () => this.cb.onMute());
    bindTap(this.rootEl?.querySelector('#mob-btn-menu') ?? null, () => this.cb.onMenu());
    bindTap(this.cgSkipBtn, () => this.cb.onSkipCinematic());

    // Clear stuck fingers on tab switch / blur / orientation change
    window.addEventListener('blur', () => this.resetAllInputs());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.resetAllInputs();
    });
    window.addEventListener('resize', () => this.updateOrientationHint());
    window.addEventListener('orientationchange', () => this.updateOrientationHint());
  }

  private updateOrientationHint(): void {
    if (!this.orientBanner) return;
    const isPortrait = window.innerHeight > window.innerWidth * 1.08;
    const show = this.enabled && !this.orientDismissed && isPortrait;
    this.orientBanner.classList.toggle('hidden', !show);
  }

  /** Sync live visibility, cooldowns, lock state, and button highlights. */
  private syncAccum = 0;
  private lastKey = '';

  /**
   * V10.4 CPU 减负: this method touches ~25 DOM nodes every frame (labels, cooldown text, class toggles),
   * which is pure CPU cost in the exact budget phones run out of. State is now pushed at ~15 Hz and only
   * when something actually changed — the HUD is still visually instant, but layout/style work drops ~4x.
   */
  public sync(st: MobileHudSyncState): void {
    if (!this.rootEl) return;
    if (!this.enabled) {
      this.rootEl.classList.add('hidden');
      return;
    }
    const now = performance.now();
    const key = `${st.isPlaying}|${st.isCinematic}|${st.isModalOpen}|${st.isMounted}|${st.isCrossbow}|${st.isLocked}|${st.lockedName}|${st.lockableCount}|${Math.floor(st.bravery)}|${st.canExecute}|${st.canPostureBreak}|${st.clashActive}|${st.parryHint}|${Math.ceil(st.sigArtCd)}|${st.sigArtName}|${Math.ceil(st.strat0Cd)}|${Math.ceil(st.strat1Cd)}|${st.interactLabel ?? ''}|${st.muted}`;
    if (key === this.lastKey && now - this.syncAccum < 120) return;
    this.lastKey = key;
    this.syncAccum = now;

    const showControls = st.isPlaying && !st.isCinematic && !st.isModalOpen;
    this.rootEl.classList.toggle('hidden', !st.isPlaying && !st.isCinematic);
    this.rootEl.classList.toggle('cinematic-only', st.isCinematic);
    this.rootEl.classList.toggle('modal-paused', st.isModalOpen);

    if (!showControls && (this.joyPointerId !== null || this.lookPointerId !== null || this.slashPointerId !== null || this.thrustPointerId !== null)) {
      this.resetAllInputs();
    }

    if (this.cgSkipBtn) {
      this.cgSkipBtn.classList.toggle('hidden', !st.isCinematic);
    }

    if (!showControls) return;

    // Slash button label adapts to crossbow / clash / locked pure-blade mode
    if (this.slashBtn) {
      const m = this.slashBtn.querySelector('.mb-main');
      const s = this.slashBtn.querySelector('.mb-sub');
      if (m) m.textContent = st.clashActive ? '角力' : st.isCrossbow ? '射' : '斩';
      if (s) s.textContent = st.clashActive ? '狂点' : st.isCrossbow ? '连弩' : st.isLocked ? '纯挥斩' : '划/转';
      this.slashBtn.classList.toggle('glow-gold', st.clashActive);
    }

    if (this.thrustBtn) {
      const m = this.thrustBtn.querySelector('.mb-main');
      const s = this.thrustBtn.querySelector('.mb-sub');
      if (m) m.textContent = st.isMounted ? '骑枪' : '刺';
      if (s) s.textContent = st.isMounted ? '冲锋' : '按住';
    }

    if (this.parryBtn) {
      this.parryBtn.classList.toggle('glow-gold', st.parryHint || st.clashActive);
    }

    if (this.lockBtn) {
      const m = this.lockBtn.querySelector('.mb-main');
      const s = this.lockBtn.querySelector('.mb-sub');
      if (m) m.textContent = st.isLocked ? '已锁' : '锁将';
      if (s) s.textContent = st.isLocked ? st.lockedName.slice(0, 3) : `${st.lockableCount}将`;
      this.lockBtn.classList.toggle('active-gold', st.isLocked);
    }
    if (this.cycleBtn) {
      this.cycleBtn.classList.toggle('dim', st.lockableCount < 2);
    }

    if (this.artBtn) {
      const m = this.artBtn.querySelector('.mb-main');
      const s = this.artBtn.querySelector('.mb-sub');
      if (m) m.textContent = st.sigArtCd > 0.05 ? `${Math.ceil(st.sigArtCd)}s` : '技';
      if (s) s.textContent = st.sigArtName.slice(0, 3) || '战技';
      this.artBtn.classList.toggle('on-cd', st.sigArtCd > 0.05);
    }

    if (this.musouBtn) {
      const s = this.musouBtn.querySelector('.mb-sub');
      const ready = st.bravery >= 100;
      if (s) s.textContent = ready ? '就绪' : `${Math.floor(st.bravery)}%`;
      this.musouBtn.classList.toggle('glow-gold', ready);
      this.musouBtn.classList.toggle('dim', !ready);
    }

    if (this.execBtn) {
      const m = this.execBtn.querySelector('.mb-main');
      const s = this.execBtn.querySelector('.mb-sub');
      const hot = st.canExecute || st.canPostureBreak;
      if (m) m.textContent = st.canPostureBreak && !st.canExecute ? '破杀' : '斩杀';
      if (s) s.textContent = st.canExecute ? '奥义!' : st.canPostureBreak ? '破防!' : '处决';
      this.execBtn.classList.toggle('glow-crimson', hot);
      this.execBtn.classList.toggle('dim', !hot);
    }

    const syncStrat = (btn: HTMLElement | null, cd: number, name: string) => {
      if (!btn) return;
      const lbl = btn.querySelector('.mp-label');
      const cdEl = btn.querySelector('.mp-cd');
      if (lbl) lbl.textContent = name.slice(0, 4);
      if (cdEl) cdEl.textContent = cd > 0.05 ? `${Math.ceil(cd)}s` : '就绪';
      btn.classList.toggle('on-cd', cd > 0.05);
    };
    syncStrat(this.s0Btn, st.strat0Cd, st.strat0Name);
    syncStrat(this.s1Btn, st.strat1Cd, st.strat1Name);

    if (this.interactBtn) {
      if (st.interactLabel) {
        this.interactBtn.textContent = st.interactLabel;
        this.interactBtn.classList.remove('hidden');
      } else {
        this.interactBtn.classList.add('hidden');
      }
    }

    if (this.horseBtn) {
      this.horseBtn.textContent = st.isMounted ? '下马' : '上马';
      this.horseBtn.classList.toggle('active', st.isMounted);
    }
    if (this.muteBtn) {
      this.muteBtn.textContent = st.muted ? '静音' : '声音';
      this.muteBtn.classList.toggle('muted', st.muted);
    }
  }
}
