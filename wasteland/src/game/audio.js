// Procedural audio. Everything is synthesized at runtime: footsteps by surface,
// gunshots with a body + mechanical tail, zombie moans from filtered noise glides,
// rain, wind, and a low ominous drone. No audio files ship with the game.
import { RNG, clamp, lerp } from '../core/rng.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = false;
    this.rng = new RNG(555);
    this.noiseBuf = null;
  }

  init() {
    if (this.enabled) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.65;
    this.master.connect(this.ctx.destination);
    this.noiseBuf = this.makeNoise(2.2);
    this.initAmbience();
    this.enabled = true;
  }

  makeNoise(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = this.rng.next() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      d[i] = last * 3.2 + white * 0.16;
    }
    return buf;
  }

  noiseSource(loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = loop;
    return s;
  }

  initAmbience() {
    const ctx = this.ctx;
    // wind bed
    const wind = this.noiseSource(true);
    const windF = ctx.createBiquadFilter();
    windF.type = 'lowpass'; windF.frequency.value = 380; windF.Q.value = 0.4;
    const windG = ctx.createGain(); windG.gain.value = 0.045;
    const windLfo = ctx.createOscillator(); windLfo.frequency.value = 0.11;
    const windLfoG = ctx.createGain(); windLfoG.gain.value = 0.02;
    windLfo.connect(windLfoG); windLfoG.connect(windG.gain);
    wind.connect(windF); windF.connect(windG); windG.connect(this.master);
    wind.start(); windLfo.start();
    // low drone
    const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = 47;
    const osc2 = ctx.createOscillator(); osc2.type = 'sine'; osc2.frequency.value = 47.8;
    const droneG = ctx.createGain(); droneG.gain.value = 0.028;
    osc.connect(droneG); osc2.connect(droneG); droneG.connect(this.master);
    osc.start(); osc2.start();
    this.droneG = droneG;
    this.windG = windG;
    // rain bed (off by default)
    const rain = this.noiseSource(true);
    const rainF = ctx.createBiquadFilter(); rainF.type = 'highpass'; rainF.frequency.value = 900;
    const rainG = ctx.createGain(); rainG.gain.value = 0;
    rain.connect(rainF); rainF.connect(rainG); rainG.connect(this.master);
    rain.start();
    this.rainG = rainG;
    // distant settle creaks timer
    this.ambientT = 0;
  }

  setWeather(rain, inside = false) {
    if (!this.enabled) return;
    this.rainG.gain.value = this.ctx ? rain * (inside ? 0.06 : 0.22) : 0;
    this.windG.gain.value = inside ? 0.02 : 0.045 + rain * 0.03;
  }

  setThreat(level) {
    if (!this.enabled) return;
    this.droneG.gain.value = 0.028 + level * 0.05;
  }

  // ------------------------------------------------------------------
  footstep(surface, running) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    let freq = 300, q = 1, dur = 0.09, vol = 0.2;
    switch (surface) {
      case 'gravel': freq = 1600; q = 0.7; dur = 0.11; vol = 0.24; break;
      case 'wood': freq = 450; q = 2.4; dur = 0.09; vol = 0.2; break;
      case 'water': freq = 700; q = 0.8; dur = 0.2; vol = 0.26; break;
      case 'grass': freq = 2200; q = 0.4; dur = 0.07; vol = 0.1; break;
      default: freq = 280; q = 0.8; dur = 0.1; vol = 0.2;
    }
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol * (running ? 1.6 : 1), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur);
  }

  shoot(type) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const params = {
      pistol: { vol: 0.5, freq: 900, dur: 0.16, body: 90 },
      smg: { vol: 0.4, freq: 1100, dur: 0.12, body: 110 },
      shotgun: { vol: 0.85, freq: 500, dur: 0.3, body: 60 },
      rifle: { vol: 0.9, freq: 700, dur: 0.36, body: 50 },
    }[type] || { vol: 0.5, freq: 900, dur: 0.15, body: 90 };
    // crack
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = params.freq; f.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(params.vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + params.dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + params.dur);
    // body thump
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(params.body, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + params.dur * 1.6);
    const og = ctx.createGain();
    og.gain.setValueAtTime(params.vol * 1.1, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + params.dur * 1.8);
    osc.connect(og); og.connect(this.master);
    osc.start(t); osc.stop(t + params.dur * 2);
    // echo tail in valley
    const echo = this.noiseSource();
    const ef = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 320;
    const eg = ctx.createGain();
    eg.gain.setValueAtTime(0.0, t + 0.09);
    eg.gain.linearRampToValueAtTime(params.vol * 0.18, t + 0.14);
    eg.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    echo.connect(ef); ef.connect(eg); eg.connect(this.master);
    echo.start(t + 0.09); echo.stop(t + 1.0);
  }

  meleeHit(flesh = true) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter();
    f.type = flesh ? 'lowpass' : 'bandpass';
    f.frequency.value = flesh ? 340 : 1800; if (!flesh) f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(flesh ? 0.38 : 0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (flesh ? 0.13 : 0.07));
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.15);
    if (flesh) {
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(120, t); osc.frequency.exponentialRampToValueAtTime(50, t + 0.1);
      const og = ctx.createGain(); og.gain.value = 0.2;
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(og); og.connect(this.master);
      osc.start(t); osc.stop(t + 0.13);
    }
  }

  zombieVoice(kind, dist = 10) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const vol = clamp(14 / (dist + 6), 0.02, 0.3);
    const src = this.noiseSource();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3.2;
    const base = kind === 'snarl' ? 260 : kind === 'die' ? 180 : 130 + this.rng.next() * 60;
    const dur = kind === 'die' ? 0.9 : 1.1 + this.rng.next() * 0.6;
    bp.frequency.setValueAtTime(base * 2, t);
    bp.frequency.linearRampToValueAtTime(base * (kind === 'snarl' ? 3.2 : 1.1), t + dur * 0.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.15);
    g.gain.setValueAtTime(vol, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    // throat wobble
    const lfo = ctx.createOscillator(); lfo.frequency.value = 6 + this.rng.next() * 5;
    const lfoG = ctx.createGain(); lfoG.gain.value = base * 0.4;
    lfo.connect(lfoG); lfoG.connect(bp.frequency);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur);
    lfo.start(t); lfo.stop(t + dur);
  }

  survivorVoice(kind) {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const f0 = kind === 'fear' ? 210 : kind === 'angry' ? 150 : 120;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.linearRampToValueAtTime(f0 * (kind === 'fear' ? 1.4 : 0.92), t + 0.4);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    osc.connect(f); f.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.55);
  }

  pickup() {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator(); osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, t); osc.frequency.exponentialRampToValueAtTime(300, t + 0.1);
    const g = ctx.createGain(); g.gain.value = 0.08;
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.16);
  }

  ui(kind = 'hover') {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.value = kind === 'confirm' ? 640 : kind === 'deny' ? 180 : 880;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.04, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.08);
  }

  door() {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.noiseSource();
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.5);
  }

  reload() {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [delay, freq] of [[0, 1200], [0.12, 700], [0.3, 900]]) {
      const osc = ctx.createOscillator(); osc.type = 'square'; osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.03, t + delay);
      g.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.04);
      osc.connect(g); g.connect(this.master);
      osc.start(t + delay); osc.stop(t + delay + 0.05);
    }
  }

  heart() {
    if (!this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [delay, vol] of [[0, 0.16], [0.18, 0.1]]) {
      const osc = ctx.createOscillator(); osc.type = 'sine';
      osc.frequency.setValueAtTime(64, t + delay);
      osc.frequency.exponentialRampToValueAtTime(38, t + delay + 0.1);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t + delay);
      g.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.16);
      osc.connect(g); g.connect(this.master);
      osc.start(t + delay); osc.stop(t + delay + 0.18);
    }
  }

  update(dt, state) {
    if (!this.enabled) return;
    this.ambientT += dt;
    if (this.ambientT > 18 + this.rng.next() * 20) {
      this.ambientT = 0;
      // far-off settling creak / metal knock
      const ctx = this.ctx, t = ctx.currentTime;
      const osc = ctx.createOscillator(); osc.type = 'triangle';
      osc.frequency.setValueAtTime(700 + this.rng.next() * 600, t);
      osc.frequency.exponentialRampToValueAtTime(300, t + 0.8);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.012, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      const delay = ctx.createDelay(); delay.delayTime.value = 0.24;
      const fb = ctx.createGain(); fb.gain.value = 0.3;
      osc.connect(f); f.connect(g);
      g.connect(delay); delay.connect(fb); fb.connect(delay);
      g.connect(this.master); delay.connect(this.master);
      osc.start(t); osc.stop(t + 1.5);
    }
    if (state && state.heartRate > 0) {
      this._heartT = (this._heartT || 0) + dt;
      if (this._heartT > 60 / state.heartRate) { this._heartT = 0; this.heart(); }
    }
  }
}
