export class ForgeAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private whooshGain: GainNode | null = null;
  private whooshFilter: BiquadFilterNode | null = null;
  private muted = false;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    const sr = this.ctx.sampleRate;
    const len = sr * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.18) * 1.6;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    this.whooshFilter = this.ctx.createBiquadFilter();
    this.whooshFilter.type = 'bandpass';
    this.whooshFilter.frequency.value = 280;
    this.whooshFilter.Q.value = 2.4;

    this.whooshGain = this.ctx.createGain();
    this.whooshGain.gain.value = 0.0;

    src.connect(this.whooshFilter);
    this.whooshFilter.connect(this.whooshGain);
    this.whooshGain.connect(this.ctx.destination);
    src.start();
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (m && this.whooshGain && this.ctx) {
      this.whooshGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    }
  }

  public updateSwingWhoosh(tipSpeed: number, massKg: number, timeScale: number): void {
    if (!this.ctx || !this.whooshGain || !this.whooshFilter || this.muted) return;
    const now = this.ctx.currentTime;
    const activeSpeed = Math.max(0, tipSpeed - 2.4);
    const vol = Math.min(0.26, activeSpeed * 0.024 * (0.75 + massKg * 0.16));
    const basePitch = 560 / Math.pow(massKg, 0.45);
    const freq = Math.max(110, (basePitch + activeSpeed * 42) * Math.max(0.45, timeScale));

    this.whooshGain.gain.setTargetAtTime(vol, now, 0.025);
    this.whooshFilter.frequency.setTargetAtTime(freq, now, 0.025);
  }

  public playSteelClash(
    ringBaseHz: number,
    intensity: number,
    isActiveParry: boolean,
    parryStreak = 1
  ): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const power = Math.min(1.5, Math.max(0.35, intensity));

    // Escalate harmonic pitch slightly on consecutive active parries (x2, x3, x4!)
    const streakPitch = isActiveParry
      ? 1 + Math.min(4, Math.max(0, parryStreak - 1)) * 0.085
      : 1.0;

    // Layer 1: Crisp anvil transient burst
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime((isActiveParry ? 4200 : 2600) * streakPitch, now);
    hp.Q.value = 1.6;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.44 * power, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    nSrc.connect(hp);
    hp.connect(nGain);
    nGain.connect(this.ctx.destination);
    nSrc.start(now, Math.random() * 0.8, 0.09);

    // Layer 2: Inharmonic forged steel blade partials
    const ratios = isActiveParry
      ? [1.0, 1.5, 2.24, 3.17, 4.32]
      : [1.0, 1.47, 2.09, 2.88];
    const sustain = isActiveParry ? 0.65 + Math.min(0.3, parryStreak * 0.07) : 0.28;

    ratios.forEach((ratio, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      const detune = 1 + (Math.random() - 0.5) * 0.01;
      const f = ringBaseHz * streakPitch * ratio * detune;
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.992, now + sustain);

      const g = this.ctx.createGain();
      const partialAmp = (0.165 * power) / (1 + idx * 0.72);
      g.gain.setValueAtTime(partialAmp, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + sustain / (1 + idx * 0.28));

      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + sustain + 0.03);
    });

    // Layer 3: Low kinetic shock punch
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(150, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    const subG = this.ctx.createGain();
    subG.gain.setValueAtTime(0.38 * power, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    sub.connect(subG);
    subG.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.16);
  }

  public playSwordBreak(ringBaseHz: number): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    this.playSteelClash(ringBaseHz * 1.18, 1.35, true, 3);

    const snapOsc = this.ctx.createOscillator();
    snapOsc.type = 'sawtooth';
    snapOsc.frequency.setValueAtTime(2400, now);
    snapOsc.frequency.exponentialRampToValueAtTime(620, now + 0.18);

    const snapG = this.ctx.createGain();
    snapG.gain.setValueAtTime(0.28, now);
    snapG.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    snapOsc.connect(snapG);
    snapG.connect(this.ctx.destination);
    snapOsc.start(now);
    snapOsc.stop(now + 0.22);

    const spinOsc = this.ctx.createOscillator();
    spinOsc.type = 'sine';
    spinOsc.frequency.setValueAtTime(ringBaseHz * 2.65, now + 0.04);
    spinOsc.frequency.linearRampToValueAtTime(ringBaseHz * 2.4, now + 0.95);
    const spinG = this.ctx.createGain();
    spinG.gain.setValueAtTime(0.12, now + 0.04);
    spinG.gain.exponentialRampToValueAtTime(0.0005, now + 0.95);
    spinOsc.connect(spinG);
    spinG.connect(this.ctx.destination);
    spinOsc.start(now + 0.04);
    spinOsc.stop(now + 1.0);
  }

  /**
   * Heavy riveted plate armor buckling & flying off!
   */
  public playArmorShatter(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    this.playSteelClash(420, 1.3, false);

    const crunch = this.ctx.createBufferSource();
    crunch.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1250, now);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.22);
    bp.Q.value = 1.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.52, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crunch.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    crunch.start(now, 0.2, 0.25);
  }

  /**
   * Hair-raising close-call blade whoosh right over your head when ducking/dodging!
   */
  public playCloseDodgeWhoosh(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(380, now);
    bp.frequency.exponentialRampToValueAtTime(1650, now + 0.07);
    bp.frequency.exponentialRampToValueAtTime(320, now + 0.2);
    bp.Q.value = 3.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.34, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.5, 0.24);
  }

  /**
   * Heavy pommel/shoulder bash impact!
   */
  public playPommelBash(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.5, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);

    this.playSteelClash(540, 0.55, false);
  }

  /**
   * Crisp resonant forged-iron Buckler [E] parry bell chime!
   */
  public playBucklerParry(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const partials = [920, 1480, 2310, 3420];
    partials.forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.985, now + 0.72);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.24 / (1 + i * 0.55), now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.72 / (1 + i * 0.25));
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.75);
    });

    this.playPommelBash();
  }

  /**
   * Visceral execution chord when decapitating or severing a sword-arm!
   */
  public playDismemberFinisher(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    this.playBodyImpact(false, true);

    // Deep cathedral brass-like sub boom
    const boom = this.ctx.createOscillator();
    boom.type = 'sawtooth';
    boom.frequency.setValueAtTime(92, now);
    boom.frequency.exponentialRampToValueAtTime(31, now + 0.65);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(260, now);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.42, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    boom.connect(lp);
    lp.connect(bg);
    bg.connect(this.ctx.destination);
    boom.start(now);
    boom.stop(now + 0.7);
  }

  /** Rising "inhale + click" cue exactly on the parry frame — you HEAR the opening. */
  public playTelegraphCue(crushing: boolean): void {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;

    // Sharp metallic tick that lands with the incoming edge
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(crushing ? 880 : 1320, t0);
    osc.frequency.exponentialRampToValueAtTime(crushing ? 440 : 660, t0 + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(crushing ? 0.13 : 0.09, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.14);

    // Rising airy inhale underneath (the duelist's breath before the cut)
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(420, t0);
      bp.frequency.exponentialRampToValueAtTime(1500, t0 + 0.16);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t0);
      ng.gain.linearRampToValueAtTime(0.06, t0 + 0.12);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + 0.22);
    }
  }

  /** Human vocal grunt / death rattle — synthesised, no samples needed. */
  public playGrunt(kind: 'attack' | 'hurt' | 'death' | 'exhaust'): void {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const base =
      kind === 'death' ? 78 : kind === 'hurt' ? 128 : kind === 'exhaust' ? 104 : 148;
    const dur = kind === 'death' ? 0.75 : kind === 'hurt' ? 0.22 : 0.16;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base * 1.15, t0);
    osc.frequency.exponentialRampToValueAtTime(
      kind === 'death' ? base * 0.45 : base * 0.8,
      t0 + dur
    );

    // Formant-ish band passed noise = throat
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(kind === 'death' ? 320 : 620, t0);
    bp.frequency.exponentialRampToValueAtTime(kind === 'death' ? 180 : 420, t0 + dur);
    bp.Q.value = 4.5;

    const g = ctx.createGain();
    const peak = kind === 'death' ? 0.12 : 0.075;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.05, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);

    if (this.noiseBuffer) {
      const nsrc = ctx.createBufferSource();
      nsrc.buffer = this.noiseBuffer;
      nsrc.loop = true;
      const nbp = ctx.createBiquadFilter();
      nbp.type = 'bandpass';
      nbp.frequency.value = kind === 'death' ? 260 : 900;
      nbp.Q.value = 1.6;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t0);
      ng.gain.linearRampToValueAtTime(peak * 0.6, t0 + 0.03);
      ng.gain.exponentialRampToValueAtTime(0.0001, t0 + dur * 0.9);
      nsrc.connect(nbp);
      nbp.connect(ng);
      ng.connect(ctx.destination);
      nsrc.start(t0);
      nsrc.stop(t0 + dur);
    }
  }

  /** Low double-thump heartbeat under a bleeding-out player. */
  public playHeartbeat(): void {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    for (const [delay, gain] of [
      [0, 0.16],
      [0.16, 0.10],
    ] as [number, number][]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(62, t0 + delay);
      osc.frequency.exponentialRampToValueAtTime(38, t0 + delay + 0.16);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + delay);
      g.gain.linearRampToValueAtTime(gain, t0 + delay + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.22);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t0 + delay);
      osc.stop(t0 + delay + 0.24);
    }
  }

  /** 3-Layer Visceral Ancient Warfare Impact: wet flesh tear + deep chest thud + Han lamellar armor rattle! */
  public playBodyImpact(isArmoredDent: boolean, heavy: boolean, weaponCat: 'polearm' | 'sword' | 'axe' | 'spear' = 'sword'): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    if (isArmoredDent) {
      // Heavy bronze/iron lamellar plate dent + low dull ring
      this.playSteelClash(heavy ? 360 : 460, heavy ? 0.92 : 0.62, false);
      const dent = this.ctx.createOscillator();
      dent.type = 'triangle';
      dent.frequency.setValueAtTime(heavy ? 145 : 175, now);
      dent.frequency.exponentialRampToValueAtTime(48, now + 0.14);
      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime(heavy ? 0.38 : 0.24, now);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      dent.connect(dg);
      dg.connect(this.ctx.destination);
      dent.start(now);
      dent.stop(now + 0.17);
      return;
    }

    // Layer 1: Wet fibrous flesh tear / slice (bandpass sweep, sharper for swords/spears, meatier for axes/polearms)
    const tear = this.ctx.createBufferSource();
    tear.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const startHz = weaponCat === 'sword' ? 2150 : weaponCat === 'spear' ? 1850 : weaponCat === 'axe' ? 1150 : 1420;
    bp.frequency.setValueAtTime(heavy ? startHz * 1.15 : startHz, now);
    bp.frequency.exponentialRampToValueAtTime(220, now + (heavy ? 0.19 : 0.12));
    bp.Q.value = weaponCat === 'sword' ? 1.55 : 0.95;
    const tg1 = this.ctx.createGain();
    tg1.gain.setValueAtTime(heavy ? 0.56 : 0.36, now);
    tg1.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.21 : 0.14));
    tear.connect(bp);
    bp.connect(tg1);
    tg1.connect(this.ctx.destination);
    tear.start(now, Math.random() * 0.45, 0.24);

    // Layer 2: Sub-bass chest cavity punch (68–112Hz dropping to 28Hz)
    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    const f0 = weaponCat === 'axe' ? 102 : weaponCat === 'polearm' ? 110 : 94;
    thump.frequency.setValueAtTime(heavy ? f0 * 1.12 : f0, now);
    thump.frequency.exponentialRampToValueAtTime(28, now + (heavy ? 0.24 : 0.16));
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(heavy ? 0.58 : 0.34, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.26 : 0.18));
    thump.connect(tg);
    tg.connect(this.ctx.destination);
    thump.start(now);
    thump.stop(now + 0.28);

    // Layer 3: Subtle Han lamellar iron scale clatter rattle (authentic ancient armor weight!)
    const rattle = this.ctx.createBufferSource();
    rattle.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(heavy ? 3100 : 2600, now + 0.015);
    hp.Q.value = 3.2;
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.001, now);
    rg.gain.linearRampToValueAtTime(heavy ? 0.19 : 0.11, now + 0.018);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    rattle.connect(hp);
    hp.connect(rg);
    rg.connect(this.ctx.destination);
    rattle.start(now + 0.01, Math.random() * 0.4, 0.14);
  }

  /** Broad flat-of-blade / blade-back slap thwack (刀背拍击) */
  public playFlatBladeSlap(heavy = false): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(heavy ? 680 : 820, now);
    bp.frequency.exponentialRampToValueAtTime(160, now + 0.10);
    bp.Q.value = 1.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.48 : 0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    n.start(now, Math.random() * 0.3, 0.14);
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.32, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(og);
    og.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** Gritty ancient bone-snap & clean sever sound for brutal dismemberments */
  public playBoneCleave(isDecap = false): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    // Crisp high-transient bone crack
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isDecap ? 2400 : 1950, now);
    bp.frequency.exponentialRampToValueAtTime(380, now + 0.085);
    bp.Q.value = 2.1;
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(isDecap ? 0.62 : 0.48, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    crack.connect(bp);
    bp.connect(cg);
    cg.connect(this.ctx.destination);
    crack.start(now, Math.random() * 0.4, 0.12);

    // Delayed wet arterial spray rush
    const wet = this.ctx.createBufferSource();
    wet.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now + 0.03);
    lp.frequency.exponentialRampToValueAtTime(280, now + 0.30);
    const wg = this.ctx.createGain();
    wg.gain.setValueAtTime(0.001, now);
    wg.gain.linearRampToValueAtTime(isDecap ? 0.36 : 0.26, now + 0.04);
    wg.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    wet.connect(lp);
    lp.connect(wg);
    wg.connect(this.ctx.destination);
    wet.start(now + 0.02, Math.random() * 0.35, 0.34);

    // Heavy low impact drop
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isDecap ? 118 : 96, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.25);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(isDecap ? 0.54 : 0.40, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
    sub.connect(sg);
    sg.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.28);
  }

  /** Sharp wet extraction whisper when pulling an impaled spear/halberd free */
  public playSpearYank(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620, now);
    bp.frequency.exponentialRampToValueAtTime(2600, now + 0.09);
    bp.Q.value = 2.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    n.start(now, Math.random() * 0.4, 0.12);
  }

  /** Gritty stone-on-steel spark scrape when long polearms clip brick castle walls (擦墙火花) */
  public playWallScrape(intensity = 0.8): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3400, now);
    hp.frequency.exponentialRampToValueAtTime(1400, now + 0.14);
    hp.Q.value = 4.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.42, 0.34 * intensity), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    n.connect(hp);
    hp.connect(g);
    g.connect(this.ctx.destination);
    n.start(now, Math.random() * 0.3, 0.18);
    this.playSteelClash(920, 0.38 * intensity, false);
  }

  /** Cinematic air-compression sonic boom on mounted-vs-mounted high-speed joust clash (双骑错镫) */
  public playCavalryClashBoom(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.42);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.75, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    sub.connect(sg);
    sg.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.48);

    const ring = this.ctx.createOscillator();
    ring.type = 'sawtooth';
    ring.frequency.setValueAtTime(520, now);
    ring.frequency.exponentialRampToValueAtTime(280, now + 0.35);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = 1180;
    lp.Q.value = 3.5;
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.28, now);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    ring.connect(lp);
    lp.connect(rg);
    rg.connect(this.ctx.destination);
    ring.start(now);
    ring.stop(now + 0.40);
    this.playWarDrum(1, 0.65);
  }

  /** Deep ox-hide Three Kingdoms war drum hit (战鼓) */
  public playWarDrum(hits = 1, volume = 0.42): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const base = this.ctx.currentTime;
    for (let i = 0; i < hits; i++) {
      const now = base + i * 0.26;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(98, now);
      osc.frequency.exponentialRampToValueAtTime(40, now + 0.36);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(volume * (i === hits - 1 ? 1.15 : 0.82), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);

      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(420, now);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(volume * 0.28, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      nSrc.connect(lp);
      lp.connect(ng);
      ng.connect(this.ctx.destination);
      nSrc.start(now, Math.random() * 0.4, 0.16);
    }
  }

  /** Low bronze Han war horn (号角) for charge, duel, or stratagem */
  public playBattleHorn(pitch = 138, duration = 1.35): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const ratios = [1.0, 1.5, 2.0, 3.0];
    ratios.forEach((r, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(pitch * r * 0.94, now);
      osc.frequency.exponentialRampToValueAtTime(pitch * r, now + 0.22);
      osc.frequency.setValueAtTime(pitch * r * 1.005, now + duration * 0.72);
      osc.frequency.exponentialRampToValueAtTime(pitch * r * 0.96, now + duration);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(680, now);
      lp.frequency.linearRampToValueAtTime(1150, now + 0.35);
      lp.frequency.exponentialRampToValueAtTime(420, now + duration);

      const g = this.ctx.createGain();
      const amp = 0.095 / (1 + idx * 0.85);
      g.gain.setValueAtTime(0.0005, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.22);
      g.gain.setValueAtTime(amp * 0.9, now + duration * 0.65);
      g.gain.exponentialRampToValueAtTime(0.0005, now + duration);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.04);
    });
  }

  /** Crisp crossbow snap / volley release (连弩箭雨) */
  public playCrossbowShot(isVolley = false): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isVolley ? 1850 : 2600, now);
    bp.frequency.exponentialRampToValueAtTime(520, now + (isVolley ? 0.32 : 0.11));
    bp.Q.value = isVolley ? 1.2 : 2.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isVolley ? 0.22 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isVolley ? 0.36 : 0.13));
    nSrc.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    nSrc.start(now, Math.random() * 0.6, isVolley ? 0.38 : 0.14);

    if (!isVolley) {
      const twang = this.ctx.createOscillator();
      twang.type = 'triangle';
      twang.frequency.setValueAtTime(340, now);
      twang.frequency.exponentialRampToValueAtTime(110, now + 0.09);
      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(0.14, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      twang.connect(tg);
      tg.connect(this.ctx.destination);
      twang.start(now);
      twang.stop(now + 0.11);
    }
  }

  /** Bronze retreat/command gong (鸣金) */
  public playRallyGong(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [245, 368, 524, 712, 980];
    freqs.forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.985, now + 1.2);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11 / (1 + i * 0.55), now);
      g.gain.exponentialRampToValueAtTime(0.0004, now + 1.15 - i * 0.12);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 1.25);
    });
  }

  // ═══ v5.0 Dynamic 4-Act Pentatonic War Music, Cavalry & Ink-Wash Ougi Cinema SFX ═══
  private musicTimer = 0;
  private musicStep = 0;

  /**
   * Subtle procedural Three Kingdoms pentatonic soundtrack (D minor / Yu mode: D-F-G-A-C)
   * that escalates dynamically across Act 1 (stance) -> Act 2 (ram) -> Act 3 (courtyard) -> Act 4 (boss)!
   */
  public stepBattleMusic(dt: number, act: 1 | 2 | 3 | 4, playing: boolean, duck = false): void {
    if (!this.ctx || this.muted || !playing) return;
    const tempoSec = act === 1 ? 0.56 : act === 2 ? 0.44 : act === 3 ? 0.36 : 0.29;
    this.musicTimer += dt;
    if (this.musicTimer < tempoSec) return;
    this.musicTimer -= tempoSec;

    const now = this.ctx.currentTime;
    const step = this.musicStep++ % 16;
    const volMul = duck ? 0.28 : 1.0;

    // Deep Han war drum pulse (taiko-like sine pitch drop)
    const heavyBeat = step === 0 || (act >= 2 && step === 8) || (act >= 4 && (step === 4 || step === 12));
    const accentBeat = act >= 2 && (step === 6 || step === 14 || (act >= 3 && (step === 3 || step === 10)));
    if (heavyBeat || accentBeat) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      const f0 = heavyBeat ? 98 : 126;
      o.frequency.setValueAtTime(f0, now);
      o.frequency.exponentialRampToValueAtTime(heavyBeat ? 42 : 58, now + (heavyBeat ? 0.28 : 0.14));
      const amp = (heavyBeat ? 0.085 : 0.042) * (0.75 + act * 0.1) * volMul;
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + (heavyBeat ? 0.34 : 0.17));
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.36);
    }

    // Plucked guzheng pentatonic motif (D4-F4-G4-A4-C5-D5)
    const scale = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33];
    const motif =
      act <= 2
        ? [0, -1, 3, -1, 2, -1, 1, -1, 0, -1, -1, 3, 4, -1, 3, -1]
        : [0, 3, 2, 3, 5, -1, 4, 3, 1, 3, 2, 0, 3, 4, 5, 3];
    const noteIdx = motif[step];
    if (noteIdx >= 0 && (act >= 3 || step % 2 === 0)) {
      const freq = scale[noteIdx] * (act === 4 && step === 14 ? 1.5 : 1.0);
      const pl = this.ctx.createOscillator();
      const lp = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      pl.type = 'triangle';
      pl.frequency.setValueAtTime(freq, now);
      pl.frequency.exponentialRampToValueAtTime(freq * 0.996, now + 0.45);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1850 + act * 280, now);
      lp.frequency.exponentialRampToValueAtTime(420, now + 0.48);
      const amp = (0.022 + act * 0.004) * volMul;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0003, now + 0.52);
      pl.connect(lp);
      lp.connect(g);
      g.connect(this.ctx.destination);
      pl.start(now);
      pl.stop(now + 0.55);
    }

    // Distant bronze bianzhong chime on bar downbeat
    if (step === 0) {
      const ch = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      ch.type = 'sine';
      ch.frequency.setValueAtTime(act === 4 ? 146.83 : 110.0, now);
      g.gain.setValueAtTime(0.028 * volMul, now);
      g.gain.exponentialRampToValueAtTime(0.0003, now + 1.4);
      ch.connect(g);
      g.connect(this.ctx.destination);
      ch.start(now);
      ch.stop(now + 1.45);
    }
  }

  /** Cavalry whistle + spirited warhorse neigh when pressing [H] */
  public playHorseWhistleAndNeigh(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    // Sharp rider whistle
    const w = this.ctx.createOscillator();
    const wg = this.ctx.createGain();
    w.type = 'sine';
    w.frequency.setValueAtTime(1650, now);
    w.frequency.exponentialRampToValueAtTime(2420, now + 0.14);
    w.frequency.exponentialRampToValueAtTime(1920, now + 0.28);
    wg.gain.setValueAtTime(0.0001, now);
    wg.gain.linearRampToValueAtTime(0.055, now + 0.03);
    wg.gain.exponentialRampToValueAtTime(0.0004, now + 0.30);
    w.connect(wg);
    wg.connect(this.ctx.destination);
    w.start(now);
    w.stop(now + 0.32);

    // Synthesized formant warhorse neigh slightly after whistle
    const t1 = now + 0.16;
    const n = this.ctx.createOscillator();
    const vib = this.ctx.createOscillator();
    const vibG = this.ctx.createGain();
    const bp = this.ctx.createBiquadFilter();
    const ng = this.ctx.createGain();
    n.type = 'sawtooth';
    n.frequency.setValueAtTime(640, t1);
    n.frequency.linearRampToValueAtTime(790, t1 + 0.12);
    n.frequency.exponentialRampToValueAtTime(360, t1 + 0.56);
    vib.frequency.value = 18;
    vibG.gain.value = 34;
    vib.connect(vibG);
    vibG.connect(n.frequency);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1180, t1);
    bp.frequency.exponentialRampToValueAtTime(680, t1 + 0.55);
    bp.Q.value = 3.6;
    ng.gain.setValueAtTime(0.0001, t1);
    ng.gain.linearRampToValueAtTime(0.068, t1 + 0.06);
    ng.gain.exponentialRampToValueAtTime(0.0004, t1 + 0.58);
    n.connect(bp);
    bp.connect(ng);
    ng.connect(this.ctx.destination);
    n.start(t1);
    vib.start(t1);
    n.stop(t1 + 0.6);
    vib.stop(t1 + 0.6);
  }

  /** Rhythmic hoofbeat thud synced to gallop stride phase */
  public playHoofBeat(speedRatio: number): void {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0.25, Math.min(1.2, speedRatio));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 210 + Math.random() * 140;
    bp.Q.value = 2.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.055 * s, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.065);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.6, 0.07);
  }

  /** Crisp metallic ping when slicing or reflecting an enemy arrow mid-air! */
  public playArrowDeflect(reflected: boolean): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const base = reflected ? 1480 : 1080;
    [1, 1.52, 2.24].forEach((mul, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = i === 0 ? 'sine' : 'triangle';
      o.frequency.setValueAtTime(base * mul, now);
      o.frequency.exponentialRampToValueAtTime(base * mul * 0.94, now + (reflected ? 0.28 : 0.16));
      g.gain.setValueAtTime((reflected ? 0.085 : 0.055) / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.0004, now + (reflected ? 0.30 : 0.18));
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.32);
    });
  }

  /** Cinema time-freeze bass drop + bronze bell resonance when triggering [R] Ougi Execution! */
  public playOugiTimeStop(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(160, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.95);
    sg.gain.setValueAtTime(0.24, now);
    sg.gain.exponentialRampToValueAtTime(0.0004, now + 1.2);
    sub.connect(sg);
    sg.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 1.25);
    this.playRallyGong();
  }

  /** Wet ink-brush rip + sharp steel cut during black-crimson impact frame! */
  public playOugiInkSlash(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2800, now);
      bp.frequency.exponentialRampToValueAtTime(340, now + 0.42);
      bp.Q.value = 1.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.0006, now + 0.46);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now, 0.1, 0.48);
    }
    const ring = this.ctx.createOscillator();
    const rg = this.ctx.createGain();
    ring.type = 'sawtooth';
    ring.frequency.setValueAtTime(920, now);
    ring.frequency.exponentialRampToValueAtTime(210, now + 0.35);
    rg.gain.setValueAtTime(0.08, now);
    rg.gain.exponentialRampToValueAtTime(0.0004, now + 0.38);
    ring.connect(rg);
    rg.connect(this.ctx.destination);
    ring.start(now);
    ring.stop(now + 0.4);
  }

  /** Heavy cinnabar stone seal stamp THUD + guzheng harmonic chord! */
  public playOugiSealStamp(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const thud = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(145, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.24);
    tg.gain.setValueAtTime(0.28, now);
    tg.gain.exponentialRampToValueAtTime(0.0005, now + 0.28);
    thud.connect(tg);
    tg.connect(this.ctx.destination);
    thud.start(now);
    thud.stop(now + 0.3);

    [293.66, 440.0, 587.33, 880.0].forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + i * 0.025);
      g.gain.setValueAtTime(0.055 / (1 + i * 0.45), now + i * 0.025);
      g.gain.exponentialRampToValueAtTime(0.0003, now + 1.35);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now + i * 0.025);
      o.stop(now + 1.4);
    });
  }
}
