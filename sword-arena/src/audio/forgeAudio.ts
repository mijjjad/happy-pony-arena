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

  public playBodyImpact(isArmoredDent: boolean, heavy: boolean): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    if (isArmoredDent) {
      this.playSteelClash(heavy ? 430 : 510, heavy ? 0.85 : 0.6, false);
      return;
    }

    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(heavy ? 1450 : 1050, now);
    lp.frequency.exponentialRampToValueAtTime(240, now + 0.16);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.48 : 0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    nSrc.connect(lp);
    lp.connect(g);
    g.connect(this.ctx.destination);
    nSrc.start(now, Math.random() * 0.5, 0.2);

    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(heavy ? 115 : 95, now);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(heavy ? 0.45 : 0.28, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thump.connect(tg);
    tg.connect(this.ctx.destination);
    thump.start(now);
    thump.stop(now + 0.25);
  }
}
