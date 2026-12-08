import type { WeaponAudioClass } from '../weapons/specs.ts';

export class ForgeAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private whooshGain: GainNode | null = null;
  private whooshFilter: BiquadFilterNode | null = null;
  // v8.5 3-Layer Weapon Air-Displacement Engine (Sub-bass WHOOM + Wind Tear + Steel Edge Whistle!)
  private whooshSubGain: GainNode | null = null;
  private whooshSubFilter: BiquadFilterNode | null = null;
  private whooshEdgeGain: GainNode | null = null;
  private whooshEdgeFilter: BiquadFilterNode | null = null;
  private muted = false;
  // C3: Adaptive Multi-Track Procedural Han Battle Music Engine
  private musicEnabled = true;
  private musicBeatAcc = 0;
  private battleMusicStep = 0;
  private musicHornCd = 6.0;
  private musicDroneGain: GainNode | null = null;
  private musicDroneOsc: OscillatorNode | null = null;
  // v9.8: 6-Mood Procedural Atmospheric Ambient Soundscape & Impact Micro-Ducking
  private ambGain: GainNode | null = null;
  private ambFilter: BiquadFilterNode | null = null;
  private ambSource: AudioBufferSourceNode | null = null;
  private ambClock = 0;
  private ambCrackleCd = 0.4;
  private duckTimer = 0;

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

    // Layer B: Core Wind-Cleave Tear
    this.whooshFilter = this.ctx.createBiquadFilter();
    this.whooshFilter.type = 'bandpass';
    this.whooshFilter.frequency.value = 260;
    this.whooshFilter.Q.value = 1.9;
    this.whooshGain = this.ctx.createGain();
    this.whooshGain.gain.value = 0.0;
    src.connect(this.whooshFilter);
    this.whooshFilter.connect(this.whooshGain);
    this.whooshGain.connect(this.ctx.destination);

    // Layer A: Sub-Bass Air-Displacement Rumble (heavy polearm/halberd/axe/hammer WHOOM!)
    this.whooshSubFilter = this.ctx.createBiquadFilter();
    this.whooshSubFilter.type = 'lowpass';
    this.whooshSubFilter.frequency.value = 135;
    this.whooshSubFilter.Q.value = 2.6;
    this.whooshSubGain = this.ctx.createGain();
    this.whooshSubGain.gain.value = 0.0;
    src.connect(this.whooshSubFilter);
    this.whooshSubFilter.connect(this.whooshSubGain);
    this.whooshSubGain.connect(this.ctx.destination);

    // Layer C: Razor Steel Edge Whistle (high-definition wind slice!)
    this.whooshEdgeFilter = this.ctx.createBiquadFilter();
    this.whooshEdgeFilter.type = 'bandpass';
    this.whooshEdgeFilter.frequency.value = 1350;
    this.whooshEdgeFilter.Q.value = 3.8;
    this.whooshEdgeGain = this.ctx.createGain();
    this.whooshEdgeGain.gain.value = 0.0;
    src.connect(this.whooshEdgeFilter);
    this.whooshEdgeFilter.connect(this.whooshEdgeGain);
    this.whooshEdgeGain.connect(this.ctx.destination);

    src.start();

    // Subtle low bronze Bianzhong atmospheric battle drone (D2 = 73.42 Hz)
    this.musicDroneOsc = this.ctx.createOscillator();
    this.musicDroneOsc.type = 'triangle';
    this.musicDroneOsc.frequency.value = 73.42;
    const droneLp = this.ctx.createBiquadFilter();
    droneLp.type = 'lowpass';
    droneLp.frequency.value = 155;
    this.musicDroneGain = this.ctx.createGain();
    this.musicDroneGain.gain.value = 0;
    this.musicDroneOsc.connect(droneLp);
    droneLp.connect(this.musicDroneGain);
    this.musicDroneGain.connect(this.ctx.destination);
    this.musicDroneOsc.start();
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (m && this.ctx) {
      const now = this.ctx.currentTime;
      this.whooshGain?.gain.setTargetAtTime(0, now, 0.02);
      this.whooshSubGain?.gain.setTargetAtTime(0, now, 0.02);
      this.whooshEdgeGain?.gain.setTargetAtTime(0, now, 0.02);
      this.musicDroneGain?.gain.setTargetAtTime(0, now, 0.08);
      this.ambGain?.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!enabled && this.ctx && this.musicDroneGain) {
      this.musicDroneGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    }
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public updateSwingWhoosh(
    tipSpeed: number,
    massKg: number,
    timeScale: number,
    audioClass: WeaponAudioClass = 'curved_blade',
    surge = 0
  ): void {
    if (!this.ctx || !this.whooshGain || !this.whooshFilter || this.muted) return;
    if (!Number.isFinite(tipSpeed) || !Number.isFinite(massKg) || !Number.isFinite(timeScale)) return;
    const safeSurge = Number.isFinite(surge) ? Math.max(0, Math.min(2, surge)) : 0;
    const now = this.ctx.currentTime;
    const activeSpeed = Math.max(0, Math.min(60, tipSpeed) - 1.9);
    const ts = Math.max(0.45, Math.min(2.0, timeScale));
    const isHeavy =
      massKg >= 2.2 ||
      audioClass === 'heavy_polearm' ||
      audioClass === 'heavy_axe' ||
      audioClass === 'heavy_blunt' ||
      audioClass === 'heavy_sword';

    // Core wind-cleave band
    const coreMul = audioClass === 'heavy_blunt' ? 0.036 : isHeavy ? 0.038 : 0.026;
    const vol = Math.min(isHeavy ? 0.42 : 0.28, activeSpeed * coreMul * (0.8 + safeSurge * 0.48));
    const basePitch =
      audioClass === 'heavy_blunt'
        ? 165
        : audioClass === 'heavy_axe'
          ? 205
          : audioClass === 'heavy_polearm'
            ? 235
            : audioClass === 'heavy_sword'
              ? 285
              : audioClass === 'spear'
                ? 440
                : 520 / Math.pow(Math.max(0.6, massKg), 0.36);
    const freq = Math.max(85, (basePitch + activeSpeed * (isHeavy ? 28 : 44)) * ts);
    this.whooshGain.gain.setTargetAtTime(vol, now, 0.018);
    this.whooshFilter.frequency.setTargetAtTime(freq, now, 0.018);
    this.whooshFilter.Q.setTargetAtTime(isHeavy ? 1.35 : 2.35, now, 0.03);

    // Sub-bass air-displacement WHOOM (gives 方天画戟/青龙刀/大斧/重锤 unmistakable chest weight!)
    if (this.whooshSubGain && this.whooshSubFilter) {
      const subScale =
        audioClass === 'heavy_blunt'
          ? 0.072
          : audioClass === 'heavy_polearm' || audioClass === 'heavy_axe'
            ? 0.064
            : audioClass === 'heavy_sword'
              ? 0.050
              : 0.016;
      const subVol = Math.min(0.58, activeSpeed * subScale * (0.72 + Math.min(massKg, 6) * 0.14 + safeSurge * 0.45));
      const subHz = Math.max(62, (98 + activeSpeed * 9.5) * ts);
      this.whooshSubGain.gain.setTargetAtTime(subVol, now, 0.016);
      this.whooshSubFilter.frequency.setTargetAtTime(subHz, now, 0.02);
    }

    // Razor steel edge whistle (sharp blade sing / crescent wind-howl!)
    if (this.whooshEdgeGain && this.whooshEdgeFilter) {
      const edgeScale =
        audioClass === 'heavy_blunt'
          ? 0.002
          : audioClass === 'straight_sword' || audioClass === 'spear'
            ? 0.022
            : audioClass === 'curved_blade'
              ? 0.018
              : 0.014;
      const edgeVol = Math.min(0.22, Math.max(0, tipSpeed - 3.6) * edgeScale * (0.7 + safeSurge * 0.5));
      const edgeHz =
        audioClass === 'heavy_polearm'
          ? (880 + activeSpeed * 68) * ts
          : audioClass === 'heavy_axe'
            ? (660 + activeSpeed * 48) * ts
            : (1320 + activeSpeed * 92) * ts;
      this.whooshEdgeGain.gain.setTargetAtTime(edgeVol, now, 0.02);
      this.whooshEdgeFilter.frequency.setTargetAtTime(Math.min(3800, edgeHz), now, 0.02);
    }
  }

  /** v8.5 One-shot explosive air-rip / weighted kinetic boost roar when whipping a weapon hard! */
  public playHeavySwingSurge(audioClass: WeaponAudioClass, massKg: number, power = 1.0): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const p = Math.min(1.4, Math.max(0.4, power));
    const heavy =
      massKg >= 2.2 ||
      audioClass === 'heavy_polearm' ||
      audioClass === 'heavy_axe' ||
      audioClass === 'heavy_blunt' ||
      audioClass === 'heavy_sword';

    // Low chest-punch air displacement wave (WHOOM!)
    const sub = this.ctx.createOscillator();
    sub.type = heavy ? 'triangle' : 'sine';
    const fStart =
      audioClass === 'heavy_blunt'
        ? 112
        : audioClass === 'heavy_polearm' || audioClass === 'heavy_axe'
          ? 128
          : audioClass === 'heavy_sword'
            ? 148
            : 195;
    sub.frequency.setValueAtTime(fStart, now);
    sub.frequency.exponentialRampToValueAtTime(heavy ? 36 : 62, now + (heavy ? 0.19 : 0.11));
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.001, now);
    sg.gain.linearRampToValueAtTime((heavy ? 0.34 : 0.14) * p, now + 0.022);
    sg.gain.exponentialRampToValueAtTime(0.0008, now + (heavy ? 0.21 : 0.12));
    sub.connect(sg);
    sg.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.23);

    // Sweeping air-cleave whip snap
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = heavy ? 1.45 : 2.6;
    const hiHz =
      audioClass === 'heavy_polearm'
        ? 640
        : audioClass === 'heavy_axe'
          ? 520
          : audioClass === 'heavy_blunt'
            ? 340
            : audioClass === 'heavy_sword'
              ? 780
              : 1380;
    bp.frequency.setValueAtTime(hiHz * 0.45, now);
    bp.frequency.exponentialRampToValueAtTime(hiHz * 1.42, now + 0.065);
    bp.frequency.exponentialRampToValueAtTime(hiHz * 0.32, now + (heavy ? 0.23 : 0.14));
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime((heavy ? 0.38 : 0.20) * p, now + 0.045);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + (heavy ? 0.24 : 0.15));
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.ctx.destination);
    src.start(now, Math.random() * 0.6, 0.26);

    // Subtle iron-collar / twin-crescent bronze ring shimmer on 方天画戟 / 青龙刀 / 蛇矛!
    if (audioClass === 'heavy_polearm') {
      const hum = this.ctx.createOscillator();
      hum.type = 'sine';
      hum.frequency.setValueAtTime(310 + Math.random() * 45, now);
      hum.frequency.exponentialRampToValueAtTime(195, now + 0.22);
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.001, now);
      hg.gain.linearRampToValueAtTime(0.075 * p, now + 0.03);
      hg.gain.exponentialRampToValueAtTime(0.0005, now + 0.23);
      hum.connect(hg);
      hg.connect(this.ctx.destination);
      hum.start(now);
      hum.stop(now + 0.24);
    }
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

  /** 5-Layer Visceral Ancient Warfare Impact tailored by WeaponAudioClass (mass, crunch, bronze hum & sub-slam!) */
  public playBodyImpact(
    isArmoredDent: boolean,
    heavy: boolean,
    weaponCat: 'polearm' | 'sword' | 'axe' | 'spear' = 'sword',
    audioClass?: WeaponAudioClass,
    massKg = 1.6
  ): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const cls: WeaponAudioClass =
      audioClass ??
      (weaponCat === 'axe'
        ? 'heavy_axe'
        : weaponCat === 'polearm'
          ? 'heavy_polearm'
          : weaponCat === 'spear'
            ? 'spear'
            : 'curved_blade');
    const isUltraHeavy =
      massKg >= 2.6 ||
      cls === 'heavy_polearm' ||
      cls === 'heavy_axe' ||
      cls === 'heavy_blunt' ||
      cls === 'heavy_sword';
    const wScale = Math.min(1.45, 0.85 + Math.min(massKg, 6.0) * 0.10);

    if (isArmoredDent) {
      // Heavy bronze/iron lamellar plate dent + low dull gong ring + shock slam
      const baseHz = cls === 'heavy_blunt' ? 245 : cls === 'heavy_axe' ? 305 : cls === 'heavy_polearm' ? 330 : 460;
      this.playSteelClash(baseHz, (heavy || isUltraHeavy ? 1.12 : 0.72) * wScale, false);
      const dent = this.ctx.createOscillator();
      dent.type = 'triangle';
      dent.frequency.setValueAtTime(isUltraHeavy ? 118 : 168, now);
      dent.frequency.exponentialRampToValueAtTime(34, now + 0.21);
      const dg = this.ctx.createGain();
      dg.gain.setValueAtTime((isUltraHeavy ? 0.56 : 0.30) * wScale, now);
      dg.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      dent.connect(dg);
      dg.connect(this.ctx.destination);
      dent.start(now);
      dent.stop(now + 0.25);
      return;
    }

    // Layer 1: Fibrous meat/armor tear or blunt bone-crunch burst
    const tear = this.ctx.createBufferSource();
    tear.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const startHz =
      cls === 'heavy_blunt'
        ? 620
        : cls === 'heavy_axe'
          ? 920
          : cls === 'heavy_polearm'
            ? 1120
            : cls === 'heavy_sword'
              ? 1360
              : cls === 'spear'
                ? 1880
                : cls === 'straight_sword'
                  ? 2350
                  : 1960;
    bp.frequency.setValueAtTime((heavy || isUltraHeavy) ? startHz * 1.18 : startHz, now);
    bp.frequency.exponentialRampToValueAtTime(isUltraHeavy ? 135 : 220, now + (isUltraHeavy ? 0.24 : 0.14));
    bp.Q.value = cls === 'straight_sword' ? 1.65 : isUltraHeavy ? 0.78 : 1.15;
    const tg1 = this.ctx.createGain();
    tg1.gain.setValueAtTime(Math.min(0.85, (heavy || isUltraHeavy ? 0.64 : 0.42) * wScale), now);
    tg1.gain.exponentialRampToValueAtTime(0.001, now + (isUltraHeavy ? 0.26 : 0.16));
    tear.connect(bp);
    bp.connect(tg1);
    tg1.connect(this.ctx.destination);
    tear.start(now, Math.random() * 0.45, 0.28);

    // Layer 2: Seismic sub-bass chest/ground slam (42–108 Hz -> 22 Hz!)
    const thump = this.ctx.createOscillator();
    thump.type = isUltraHeavy ? 'triangle' : 'sine';
    const f0 =
      cls === 'heavy_blunt'
        ? 86
        : cls === 'heavy_axe'
          ? 94
          : cls === 'heavy_polearm'
            ? 102
            : cls === 'heavy_sword'
              ? 108
              : 104;
    thump.frequency.setValueAtTime(heavy ? f0 * 1.08 : f0, now);
    thump.frequency.exponentialRampToValueAtTime(isUltraHeavy ? 22 : 30, now + (isUltraHeavy ? 0.30 : 0.18));
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(Math.min(0.92, (isUltraHeavy ? 0.74 : heavy ? 0.56 : 0.38) * wScale), now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + (isUltraHeavy ? 0.32 : 0.20));
    thump.connect(tg);
    tg.connect(this.ctx.destination);
    thump.start(now);
    thump.stop(now + 0.34);

    // Layer 3: Sharp transient "CRACK / THWACK" attack punch (eliminates "like hitting nothing"!)
    const punch = this.ctx.createOscillator();
    punch.type = 'sawtooth';
    const pLp = this.ctx.createBiquadFilter();
    pLp.type = 'lowpass';
    pLp.frequency.setValueAtTime(isUltraHeavy ? 480 : 880, now);
    pLp.frequency.exponentialRampToValueAtTime(95, now + 0.065);
    punch.frequency.setValueAtTime(isUltraHeavy ? 175 : 250, now);
    punch.frequency.exponentialRampToValueAtTime(48, now + 0.055);
    const pg = this.ctx.createGain();
    pg.gain.setValueAtTime((isUltraHeavy ? 0.42 : 0.22) * wScale, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.072);
    punch.connect(pLp);
    pLp.connect(pg);
    pg.connect(this.ctx.destination);
    punch.start(now);
    punch.stop(now + 0.08);

    // Layer 4: Signature Forged-Steel / Bronze Polearm Resonance (unique metallic texture per class!)
    if (isUltraHeavy || heavy) {
      const resHz =
        cls === 'heavy_blunt'
          ? 185
          : cls === 'heavy_axe'
            ? 275
            : cls === 'heavy_polearm'
              ? 365
              : cls === 'heavy_sword'
                ? 490
                : 780;
      const res = this.ctx.createOscillator();
      res.type = 'triangle';
      res.frequency.setValueAtTime(resHz * (0.97 + Math.random() * 0.06), now);
      res.frequency.exponentialRampToValueAtTime(resHz * 0.84, now + 0.22);
      const rg2 = this.ctx.createGain();
      rg2.gain.setValueAtTime(isUltraHeavy ? 0.14 : 0.07, now);
      rg2.gain.exponentialRampToValueAtTime(0.0005, now + (cls === 'heavy_blunt' ? 0.34 : 0.22));
      res.connect(rg2);
      rg2.connect(this.ctx.destination);
      res.start(now);
      res.stop(now + 0.36);
    }

    // Layer 5: Han lamellar iron scale clatter rattle
    const rattle = this.ctx.createBufferSource();
    rattle.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(isUltraHeavy ? 2750 : 3050, now + 0.012);
    hp.Q.value = 2.6;
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.001, now);
    rg.gain.linearRampToValueAtTime(isUltraHeavy ? 0.25 : heavy ? 0.18 : 0.11, now + 0.016);
    rg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    rattle.connect(hp);
    hp.connect(rg);
    rg.connect(this.ctx.destination);
    rattle.start(now + 0.008, Math.random() * 0.4, 0.16);

    // Layer 6 (v8.6): Visceral heavy-iron "KRA-THOOM" soft-clipped bone/armor shear transient!
    if (isUltraHeavy || heavy) {
      const crunchOsc = this.ctx.createOscillator();
      crunchOsc.type = 'sawtooth';
      crunchOsc.frequency.setValueAtTime(isUltraHeavy ? 138 : 190, now);
      crunchOsc.frequency.exponentialRampToValueAtTime(isUltraHeavy ? 34 : 58, now + 0.13);
      const crunchLp = this.ctx.createBiquadFilter();
      crunchLp.type = 'lowpass';
      crunchLp.frequency.setValueAtTime(isUltraHeavy ? 720 : 980, now);
      crunchLp.frequency.exponentialRampToValueAtTime(110, now + 0.14);
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(Math.min(0.75, (isUltraHeavy ? 0.56 : 0.28) * wScale), now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      crunchOsc.connect(crunchLp);
      crunchLp.connect(cg);
      cg.connect(this.ctx.destination);
      crunchOsc.start(now);
      crunchOsc.stop(now + 0.16);

      // High-impact steel-through-leather/mail bite snap
      const snap = this.ctx.createBufferSource();
      snap.buffer = this.noiseBuffer;
      const sbp = this.ctx.createBiquadFilter();
      sbp.type = 'bandpass';
      sbp.frequency.setValueAtTime(isUltraHeavy ? 1680 : 2150, now);
      sbp.Q.value = 1.4;
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(isUltraHeavy ? 0.48 : 0.24, now);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
      snap.connect(sbp);
      sbp.connect(sg);
      sg.connect(this.ctx.destination);
      snap.start(now, Math.random() * 0.3, 0.055);
    }
  }

  /** v8.6 Grounded leather-gauntlet + heavy iron polearm catch THUD when halting a strong swing */
  public playHaftStopThud(massKg: number, intensity = 0.7): void {
    if (!this.ctx || !this.noiseBuffer || this.muted || massKg < 2.2) return;
    const now = this.ctx.currentTime;
    const scale = Math.min(1.0, Math.max(0.25, intensity * ((massKg - 1.6) / 2.6)));
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(76, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.095);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18 * scale, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.105);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.115);

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, now);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.075 * scale, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    n.connect(lp);
    lp.connect(ng);
    ng.connect(this.ctx.destination);
    n.start(now, Math.random() * 0.4, 0.08);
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

  /** Crisp jade-steel chime when a 9-dot blade-gesture pattern locks in! */
  public playGestureReady(slot: 0 | 1): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = slot === 1 ? [587.33, 880, 1174.66] : [523.25, 783.99];
    notes.forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + i * 0.045);
      g.gain.setValueAtTime(0.095, now + i * 0.045);
      g.gain.exponentialRampToValueAtTime(0.0004, now + i * 0.045 + 0.36);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now + i * 0.045);
      o.stop(now + i * 0.045 + 0.38);
    });
  }

  /** Supersonic rapid spear thrust air-rip (lightweight for 18–34 rapid beats without clipping!). */
  public playRapidThrustTick(pitchScale = 1.0, idx = 0): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const jitter = 0.92 + ((idx * 37) % 19) * 0.01;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1950 * pitchScale * jitter, now);
      bp.frequency.exponentialRampToValueAtTime(540 * pitchScale, now + 0.055);
      bp.Q.value = 2.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.095, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.062);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      src.start(now, (idx * 0.07) % 0.6, 0.065);
    }
    const o = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(420 * pitchScale * jitter, now);
    o.frequency.exponentialRampToValueAtTime(140 * pitchScale, now + 0.042);
    og.gain.setValueAtTime(0.042, now);
    og.gain.exponentialRampToValueAtTime(0.0005, now + 0.048);
    o.connect(og);
    og.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.052);
  }

  /** Vergil-inspired crystalline dimensional rift cut (etch) & simultaneous glass-shatter boom (detonate)! */
  public playDimensionalRift(isDetonate: boolean, pitchScale = 1.0): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (!isDetonate) {
      // Razor high-frequency space-slice screech + metallic harmonic
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(1880 * pitchScale, now);
      o.frequency.exponentialRampToValueAtTime(620 * pitchScale, now + 0.14);
      g.gain.setValueAtTime(0.065, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.16);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.17);
      if (this.noiseBuffer) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(3200, now);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.11, now);
        ng.gain.exponentialRampToValueAtTime(0.0006, now + 0.11);
        src.connect(hp);
        hp.connect(ng);
        ng.connect(this.ctx.destination);
        src.start(now, Math.random() * 0.4, 0.12);
      }
      return;
    }
    // Simultaneous shatter detonation: crisp sub-bass drop + crystalline chord + ripping shear!
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(160, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + 0.42);
    sg.gain.setValueAtTime(0.32, now);
    sg.gain.exponentialRampToValueAtTime(0.0005, now + 0.46);
    sub.connect(sg);
    sg.connect(this.ctx.destination);
    sub.start(now);
    sub.stop(now + 0.48);

    const chord = [1046.5, 1396.9, 1760.0, 2349.3];
    chord.forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = i % 2 === 0 ? 'triangle' : 'sawtooth';
      o.frequency.setValueAtTime(f * pitchScale, now + i * 0.012);
      o.frequency.exponentialRampToValueAtTime(f * pitchScale * 0.72, now + 0.34);
      g.gain.setValueAtTime(0.048 / (1 + i * 0.35), now + i * 0.012);
      g.gain.exponentialRampToValueAtTime(0.0004, now + 0.38);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now + i * 0.012);
      o.stop(now + 0.40);
    });
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3600, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + 0.46);
      bp.Q.value = 0.9;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.28, now);
      ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.50);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      src.start(now, 0.05, 0.52);
    }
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

  /**
   * C3 · Adaptive Multi-Track Procedural Han Battle Music Engine
   * Layers: War Drum (战鼓), Drum Rim Click, Pentatonic Guzheng Ostinato (D-E-G-A-C),
   * Bronze Bianzhong Drone & Swelling Brass Battle Horn.
   * `intensity` in [0..1]: 0=march, 0.35=skirmish, 0.65=heavy assault, 0.9+=boss duel/clash!
   */
  public updateBattleMusic(
    dt: number,
    intensity: number,
    allyMoraleRatio: number,
    isDuel: boolean,
    timeScale = 1.0
  ): void {
    if (!this.ctx || this.muted || !this.musicEnabled || this.ctx.state !== 'running') {
      if (this.ctx && this.musicDroneGain) {
        this.musicDroneGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
      }
      return;
    }
    const now = this.ctx.currentTime;
    const inten = Math.max(0, Math.min(1, intensity));
    const ts = Math.max(0.55, Math.min(1.1, timeScale));

    // Dynamic drone floor (shifts slightly darker when morale < 0.35!)
    if (this.musicDroneGain && this.musicDroneOsc) {
      const targetDrone = 0.018 + inten * 0.028 + (isDuel ? 0.012 : 0);
      this.musicDroneGain.gain.setTargetAtTime(targetDrone, now, 0.25);
      this.musicDroneOsc.frequency.setTargetAtTime(allyMoraleRatio < 0.35 ? 69.3 : 73.42, now, 0.6);
    }

    // Tempo scales smoothly from 78 BPM (march) -> 132 BPM (boss duel!)
    const bpm = (78 + inten * 44 + (isDuel ? 12 : 0)) * ts;
    const stepDur = 60 / bpm / 2; // eighth-note grid
    this.musicBeatAcc += Math.min(0.1, dt);
    if (this.musicBeatAcc < stepDur) return;
    this.musicBeatAcc -= stepDur;

    const st = this.battleMusicStep % 16;
    this.battleMusicStep++;

    // Track 1: Han Taiko War Drum (战鼓)
    const heavyBeat = st === 0 || st === 8 || (inten > 0.32 && (st === 4 || st === 12));
    const drivingFill =
      (inten > 0.45 && (st === 6 || st === 14)) ||
      (inten > 0.72 && (st === 3 || st === 10 || st === 11 || st === 15));
    if (heavyBeat || drivingFill) {
      const accent = st === 0 ? 1.0 : heavyBeat ? 0.78 : 0.48;
      const d = this.ctx.createOscillator();
      d.type = 'sine';
      d.frequency.setValueAtTime(heavyBeat ? 98 : 114, now);
      d.frequency.exponentialRampToValueAtTime(heavyBeat ? 41 : 54, now + 0.19);
      const dg = this.ctx.createGain();
      const vol = (0.042 + inten * 0.068) * accent;
      dg.gain.setValueAtTime(vol, now);
      dg.gain.exponentialRampToValueAtTime(0.0006, now + (heavyBeat ? 0.24 : 0.13));
      d.connect(dg);
      dg.connect(this.ctx.destination);
      d.start(now);
      d.stop(now + 0.26);
    }

    // Track 2: Wooden War-Drum Rim Clack (梆子/鼓边) in active combat
    if (this.noiseBuffer && inten > 0.28 && (st === 2 || st === 6 || st === 10 || st === 14 || (isDuel && st % 2 === 1))) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = st % 4 === 2 ? 1280 : 1680;
      bp.Q.value = 5.5;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.014 + inten * 0.022, now);
      ng.gain.exponentialRampToValueAtTime(0.0005, now + 0.045);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.ctx.destination);
      n.start(now, Math.random() * 0.3, 0.05);
    }

    // Track 3: Pentatonic Guzheng Tension Motif (古筝五声 D-E-G-A-C-D)
    const scale = allyMoraleRatio < 0.35
      ? [293.66, 311.13, 392.0, 440.0, 466.16, 587.33] // darker Phrygian-tinged siege tension
      : [293.66, 329.63, 392.0, 440.0, 523.25, 587.33]; // heroic Han Shang/Zhi pentatonic
    const motif = [0, -1, 3, -1, 2, -1, 0, 4, 3, -1, 5, -1, 3, 2, 1, -1];
    const deg = motif[st];
    if (deg >= 0 && (inten > 0.36 || isDuel || st === 0 || st === 8)) {
      const f = scale[deg] * (isDuel && st >= 8 ? 1.0 : 0.5);
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(f * 3.8, now);
      lp.frequency.exponentialRampToValueAtTime(f * 1.2, now + 0.38);
      const og = this.ctx.createGain();
      const mv = 0.012 + inten * 0.024 + (isDuel ? 0.012 : 0);
      og.gain.setValueAtTime(mv, now);
      og.gain.exponentialRampToValueAtTime(0.0004, now + 0.42);
      o.connect(lp);
      lp.connect(og);
      og.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.44);
    }

    // Track 4: Distant Han Bronze Battle Horn swell on high-drama peaks
    this.musicHornCd -= stepDur;
    if (this.musicHornCd <= 0 && (inten > 0.62 || isDuel) && st === 0) {
      this.musicHornCd = isDuel ? 10.5 : 14.5;
      const baseF = allyMoraleRatio > 0.55 ? 146.83 : 130.81; // D3 or C3
      [1.0, 1.498].forEach((ratio, idx) => {
        if (!this.ctx) return;
        const h = this.ctx.createOscillator();
        h.type = 'sawtooth';
        h.frequency.setValueAtTime(baseF * ratio, now);
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(220, now);
        lp.frequency.linearRampToValueAtTime(480, now + 0.7);
        lp.frequency.exponentialRampToValueAtTime(190, now + 2.3);
        const hg = this.ctx.createGain();
        hg.gain.setValueAtTime(0.0004, now);
        hg.gain.linearRampToValueAtTime(idx === 0 ? 0.026 : 0.014, now + 0.55);
        hg.gain.exponentialRampToValueAtTime(0.0004, now + 2.4);
        h.connect(lp);
        lp.connect(hg);
        hg.connect(this.ctx.destination);
        h.start(now);
        h.stop(now + 2.5);
      });
    }
  }

  /** v9.8: Brief theatrical audio-ducking on heavy steel hits / parries so impacts punch cleanly without ear fatigue. */
  public triggerImpactDuck(durationSec = 0.16): void {
    this.duckTimer = Math.max(this.duckTimer, Math.min(0.6, durationSec));
  }

  public isDucked(): boolean {
    return this.duckTimer > 0.01;
  }

  /**
   * v9.8: Continuous gentle 6-mood procedural atmospheric soundscape (0 KB external audio):
   *   - dusk_pass  : canyon howling sunset wind
   *   - misty_dawn : soft highland pine breeze
   *   - ember_camp : warm night wind + organic fire-camp wood crackle pops
   *   - snow_pass  : crisp whistling northern blizzard wind
   *   - river_dawn : dual-LFO gentle Yangtze / Fei river shoreline tide
   *   - storm_siege: lush enveloping rain curtain (paired with playDistantThunder)
   */
  public stepAmbientBed(
    dt: number,
    mood: 'dusk_pass' | 'misty_dawn' | 'ember_camp' | 'snow_pass' | 'river_dawn' | 'storm_siege',
    active: boolean,
    intensity = 0.35,
    extraDuck = false
  ): void {
    if (this.duckTimer > 0) this.duckTimer = Math.max(0, this.duckTimer - Math.max(0, dt));
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (!Number.isFinite(now)) return;

    if (!this.ambGain || !this.ambFilter || !this.ambSource) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        src.loop = true;
        const flt = this.ctx.createBiquadFilter();
        flt.type = 'bandpass';
        flt.frequency.setValueAtTime(320, now);
        flt.Q.setValueAtTime(1.1, now);
        const gn = this.ctx.createGain();
        gn.gain.setValueAtTime(0.0001, now);
        src.connect(flt);
        flt.connect(gn);
        gn.connect(this.ctx.destination);
        src.start(now);
        this.ambSource = src;
        this.ambFilter = flt;
        this.ambGain = gn;
      } catch {
        return;
      }
    }

    if (this.muted || !active) {
      this.ambGain.gain.setTargetAtTime(0, now, 0.16);
      return;
    }

    this.ambClock += Math.max(0, Math.min(0.08, dt));
    const t = this.ambClock;
    const duckMul = extraDuck ? 0.42 : this.duckTimer > 0 ? 0.55 : 1.0;
    const swell = 0.5 + 0.5 * Math.sin(t * 0.42 + Math.sin(t * 0.19) * 1.4);

    let freq = 280;
    let q = 1.4;
    let gain = 0.018;
    let fType: BiquadFilterType = 'bandpass';

    if (mood === 'dusk_pass') {
      fType = 'bandpass';
      freq = 210 + swell * 190 + intensity * 60;
      q = 1.85;
      gain = (0.016 + swell * 0.012) * duckMul;
    } else if (mood === 'misty_dawn') {
      fType = 'bandpass';
      freq = 360 + swell * 160;
      q = 1.25;
      gain = (0.011 + swell * 0.008) * duckMul;
    } else if (mood === 'ember_camp') {
      fType = 'lowpass';
      freq = 260 + swell * 140;
      q = 0.7;
      gain = (0.017 + swell * 0.009) * duckMul;
      // Organic random campfire charcoal crackle pops!
      this.ambCrackleCd -= Math.max(0, dt);
      if (this.ambCrackleCd <= 0 && !extraDuck) {
        this.ambCrackleCd = 0.22 + Math.random() * 0.75;
        const pop = this.ctx.createBufferSource();
        pop.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(1800 + Math.random() * 2400, now);
        hp.Q.setValueAtTime(3.2, now);
        const pg = this.ctx.createGain();
        const pa = (0.008 + Math.random() * 0.014) * duckMul;
        pg.gain.setValueAtTime(pa, now);
        pg.gain.exponentialRampToValueAtTime(0.0002, now + 0.018 + Math.random() * 0.022);
        pop.connect(hp);
        hp.connect(pg);
        pg.connect(this.ctx.destination);
        pop.start(now, Math.random() * 1.5, 0.05);
      }
    } else if (mood === 'snow_pass') {
      fType = 'bandpass';
      freq = 440 + swell * 340 + Math.sin(t * 1.3) * 45;
      q = 2.9;
      gain = (0.018 + swell * 0.014) * duckMul;
    } else if (mood === 'river_dawn') {
      fType = 'lowpass';
      const tide = 0.5 + 0.5 * Math.sin(t * 0.58) * Math.cos(t * 0.23);
      freq = 320 + tide * 340;
      q = 0.85;
      gain = (0.014 + tide * 0.015) * duckMul;
    } else {
      // storm_siege: lush steady rain curtain
      fType = 'bandpass';
      freq = 1150 + swell * 380 + intensity * 260;
      q = 0.62;
      gain = (0.024 + swell * 0.010 + intensity * 0.008) * duckMul;
    }

    if (this.ambFilter.type !== fType) this.ambFilter.type = fType;
    if (Number.isFinite(freq)) this.ambFilter.frequency.setTargetAtTime(freq, now, 0.14);
    if (Number.isFinite(q)) this.ambFilter.Q.setTargetAtTime(q, now, 0.14);
    if (Number.isFinite(gain)) this.ambGain.gain.setTargetAtTime(Math.max(0, Math.min(0.055, gain)), now, 0.18);
  }

  /** Deep rolling distant thunder for Fancheng storm siege lightning flashes. */
  public playDistantThunder(strength = 0.8): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime + 0.42;
    const s = Math.max(0.2, Math.min(1.0, strength));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(155, now);
    lp.frequency.exponentialRampToValueAtTime(52, now + 2.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0002, now);
    g.gain.linearRampToValueAtTime(0.095 * s, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.032 * s, now + 0.85);
    g.gain.exponentialRampToValueAtTime(0.0003, now + 2.6);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 2.7);
  }

  /** v9.8 Standoff Mode: tense double-thump ox-hide drum heartbeat */
  public playStandoffHeartbeat(intensity = 0.65): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const a = 0.08 + Math.min(1, Math.max(0, intensity)) * 0.10;
    [0, 0.16].forEach((off, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(i === 0 ? 78 : 66, now + off);
      o.frequency.exponentialRampToValueAtTime(34, now + off + 0.22);
      g.gain.setValueAtTime(i === 0 ? a : a * 0.62, now + off);
      g.gain.exponentialRampToValueAtTime(0.0004, now + off + 0.25);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now + off);
      o.stop(now + off + 0.28);
    });
  }

  /** v9.8 Standoff Mode: subtle deceptive boot-shift & leather scrape on enemy FEINT (no bell chime!) */
  public playStandoffFeint(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(220, now + 0.16);
    bp.Q.setValueAtTime(1.8, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0002, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0004, now + 0.19);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.ctx.destination);
    src.start(now, 0.2, 0.22);
  }

  /** v9.8 Standoff Mode: crystalline piercing unsheathe bell chime ("叮——!") on TRUE lethal flash! */
  public playStandoffFlash(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.triggerImpactDuck(0.35);
    [1318.5, 2637.0, 3951.0].forEach((f, idx) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = idx === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(f, now);
      o.frequency.exponentialRampToValueAtTime(f * 0.992, now + 0.55);
      const amp = idx === 0 ? 0.14 : idx === 1 ? 0.095 : 0.045;
      g.gain.setValueAtTime(0.0002, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0003, now + (idx === 0 ? 0.62 : 0.42));
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now);
      o.stop(now + 0.66);
    });
  }

  /** v9.8 Standoff Mode: dramatic Kurosawa cross-cut sword slash + deep taiko slam! */
  public playStandoffCut(isPerfect: boolean): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.triggerImpactDuck(0.45);
    // Razor steel tear
    if (this.noiseBuffer) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isPerfect ? 3400 : 2400, now);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.28);
      bp.Q.setValueAtTime(1.4, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(isPerfect ? 0.24 : 0.17, now);
      g.gain.exponentialRampToValueAtTime(0.0004, now + 0.30);
      s.connect(bp);
      bp.connect(g);
      g.connect(this.ctx.destination);
      s.start(now, 0, 0.32);
    }
    // High ringing overtone + delayed sub-bass drop
    const ring = this.ctx.createOscillator();
    const rg = this.ctx.createGain();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(isPerfect ? 1760 : 1174.66, now);
    ring.frequency.exponentialRampToValueAtTime(isPerfect ? 880 : 587.33, now + 0.72);
    rg.gain.setValueAtTime(isPerfect ? 0.11 : 0.075, now);
    rg.gain.exponentialRampToValueAtTime(0.0003, now + 0.75);
    ring.connect(rg);
    rg.connect(this.ctx.destination);
    ring.start(now);
    ring.stop(now + 0.78);

    // Delayed iconic post-cut enemy collapse drum boom!
    const boomT = now + 0.26;
    const b = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    b.type = 'sine';
    b.frequency.setValueAtTime(118, boomT);
    b.frequency.exponentialRampToValueAtTime(28, boomT + 0.55);
    bg.gain.setValueAtTime(isPerfect ? 0.24 : 0.16, boomT);
    bg.gain.exponentialRampToValueAtTime(0.0004, boomT + 0.58);
    b.connect(bg);
    bg.connect(this.ctx.destination);
    b.start(boomT);
    b.stop(boomT + 0.62);
  }

  /** v9.8 Standoff Mode: heavy dull steel deflection thud on early flinch / late hit */
  public playStandoffFail(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.triggerImpactDuck(0.32);
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(165, now);
    o.frequency.exponentialRampToValueAtTime(48, now + 0.34);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(460, now);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.0004, now + 0.36);
    o.connect(lp);
    lp.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.40);
  }
}
