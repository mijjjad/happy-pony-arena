#!/usr/bin/env node
/**
 * Creator Studio — meme / gameplay SFX synth
 * ---------------------------------------------------------------------------
 * Pure Node, zero dependencies. Writes 16-bit mono WAV into `public/sfx/` and
 * regenerates `public/manifest.json`, which `public/index.html` reads.
 *
 *   node generate-sfx.mjs            # regenerate everything
 *   node generate-sfx.mjs --check    # print the analysis table, write nothing
 *
 * Everything here is built from oscillators and noise, so there is no
 * third-party sample, no licence to track, and nothing that can get a
 * monetized video claimed. Spoken lines live in public/sfx/voice/ (TTS) and
 * are picked up automatically — this script never overwrites them.
 *
 * Tier system (see GUIDE / EDITING docs):
 *   A = timeless. Game-native sounds and "punctuation" sounds. Use as your main layer.
 *   B = current meme. Use 1–2 per video, for self-deprecation and absurd beats.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const OUT_DIR = path.join(ROOT, 'public/sfx/synth');
const VOICE_DIR = path.join(OUT_DIR, 'voice');
const MANIFEST = path.join(ROOT, 'public/synth.json');
const SR = 44100;
const CHECK_ONLY = process.argv.includes('--check');

/* ------------------------------------------------------------------ */
/* DSP toolkit                                                         */
/* ------------------------------------------------------------------ */

let seed = 1;
const reseed = (s) => (seed = s >>> 0 || 1);
/** deterministic white noise in [-1, 1) — DC-free, or band-pass filters eat it */
function rnd() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 4294967296) * 2 - 1;
}
function noiseBuf(n) {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = rnd();
  return a;
}
const secs = (s) => Math.round(s * SR);
const TAU = Math.PI * 2;

/** Chamberlin state-variable filter; fc may be a function of time in seconds. */
function svf(input, fc, { q = 1, mode = 'bp' } = {}) {
  const out = new Float32Array(input.length);
  const damp = 1 / q;
  let low = 0;
  let band = 0;
  for (let i = 0; i < input.length; i++) {
    // The SVF diverges once the coefficient passes ~2·sin(pi/6); clamp well below SR/8.
    const hz = Math.min(Math.max(typeof fc === 'function' ? fc(i / SR) : fc, 20), SR * 0.11);
    const f = 2 * Math.sin((Math.PI * hz) / SR);
    low += f * band;
    const high = input[i] - low - damp * band;
    band += f * high;
    out[i] = mode === 'lp' ? low : mode === 'hp' ? high : mode === 'bp' ? band : (low + band) / 2;
  }
  return out;
}

const gain = (buf, g) => buf.map((v) => v * g);
const add = (a, b) => {
  const n = Math.max(a.length, b.length);
  const out = new Float32Array(n);
  out.set(a);
  for (let i = 0; i < b.length; i++) out[i] += b[i];
  return out;
};
function saturate(buf, drive = 1.6) {
  const out = new Float32Array(buf.length);
  const norm = Math.tanh(drive);
  for (let i = 0; i < buf.length; i++) out[i] = Math.tanh(buf[i] * drive) / norm;
  return out;
}
/** comb-style echo, the cheap "reverb" that makes meme sounds feel big */
function echo(buf, delaySec, decay, taps = 4) {
  const d = secs(delaySec);
  const out = new Float32Array(buf.length + d * taps);
  out.set(buf);
  for (let t = 1; t <= taps; t++) {
    const g = decay ** t;
    for (let i = 0; i < buf.length; i++) out[i + d * t] += buf[i] * g;
  }
  return out;
}
function track() {
  return { buf: new Float32Array(1), len: 0 };
}
function overlay(t, part, at, g = 1) {
  const start = Math.max(0, secs(at));
  const need = start + part.length;
  let buf = t.buf;
  if (need > buf.length) {
    const next = new Float32Array(need);
    next.set(buf);
    t.buf = buf = next;
  }
  for (let i = 0; i < part.length; i++) buf[start + i] += part[i] * g;
  if (need > t.len) t.len = need;
  return t;
}
function finalize(t, { trimTo = null, ceiling = 0.94 } = {}) {
  const n = trimTo ? Math.min(secs(trimTo), t.len) : t.len;
  const out = new Float32Array(n);
  out.set(t.buf.subarray(0, n));
  for (let i = 0; i < n; i++) if (!Number.isFinite(out[i])) out[i] = 0; // never ship NaN as "silence"
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
  const g = peak > 0 ? ceiling / peak : 1;
  for (let i = 0; i < n; i++) out[i] *= g;
  const f = Math.min(secs(0.004), n);
  for (let i = 0; i < f; i++) out[n - 1 - i] *= i / f;
  return out;
}

/** tone with optional pitch sweep + vibrato + exponential decay */
function tone(dur, f0, { f1 = null, type = 'sine', decay = 5, attack = 0.004, vibHz = 0, vibDepth = 0 } = {}) {
  const n = secs(dur);
  const out = new Float32Array(n);
  let ph = 0;
  const at = secs(attack);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const k = n === 1 ? 0 : i / (n - 1);
    let f = f1 === null ? f0 : f0 + (f1 - f0) * k;
    if (vibHz) f *= 1 + vibDepth * Math.sin(TAU * vibHz * t);
    ph += (TAU * f) / SR;
    const u = ((ph / TAU) % 1 + 1) % 1;
    let s;
    if (type === 'square') s = Math.sin(ph) >= 0 ? 1 : -1;
    else if (type === 'saw') s = 2 * u - 1;
    else if (type === 'tri') s = 2 * Math.abs(2 * u - 1) - 1;
    else s = Math.sin(ph);
    out[i] = s * (i < at ? i / at : 1) * Math.exp(-decay * t);
  }
  return out;
}
function noiseHit(dur, { decay = 20, attack = 0.001, lp = null, hp = null, q = 1 } = {}) {
  let b = noiseBuf(secs(dur));
  if (hp) b = svf(b, hp, { q, mode: 'hp' });
  if (lp) b = svf(b, lp, { q, mode: 'lp' });
  const at = secs(attack);
  for (let i = 0; i < b.length; i++) b[i] *= (i < at ? i / at : 1) * Math.exp(-decay * (i / SR));
  return b;
}
function env(buf, { a = 0.005, d = 0.05, s = 0.7, r = 0.08 } = {}) {
  const n = buf.length;
  const na = secs(a);
  const nd = secs(d);
  const nr = secs(r);
  for (let i = 0; i < n; i++) {
    const rel = n - i;
    let e = i < na ? i / na : i < na + nd ? 1 + (s - 1) * ((i - na) / nd) : s;
    if (rel < nr) e *= rel / nr;
    buf[i] *= e;
  }
  return buf;
}
/** inharmonic bell / metallic partials */
function bell(dur, f0, { ratios = [1, 2.02, 2.98, 4.21, 5.43], decays = null, bright = 1 } = {}) {
  const n = secs(dur);
  const out = new Float32Array(n);
  ratios.forEach((r, k) => {
    const dec = decays ? decays[k] : 4 + k * 3.4;
    const amp = bright / (k + 1.4);
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      out[i] += Math.sin(TAU * f0 * r * t) * amp * Math.exp(-dec * t);
    }
  });
  return out;
}
/** resonant wood knock (the tung-tung / bonk family) */
function wood(dur, f0, { q = 9 } = {}) {
  const t = track();
  overlay(t, gain(svf(noiseBuf(secs(0.008)), f0 * 1.6, { q, mode: 'bp' }), 3), 0);
  overlay(t, gain(tone(dur, f0, { f1: f0 * 0.82, decay: 26 }), 0.8), 0);
  overlay(t, gain(tone(dur * 0.6, f0 * 2.7, { decay: 40 }), 0.25), 0);
  return finalize(t, { trimTo: dur });
}
/** brassy stack used by airhorn / womp / stings */
function brass(dur, freqs, { decay = 4, a = 0.012, r = 0.05, vibHz = 5.3, vibDepth = 0.006, lp = 2200 } = {}) {
  const n = secs(dur);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let s = 0;
    for (const f of freqs) {
      for (const h of [1, 2, 3]) {
        const det = 1 + vibDepth * Math.sin(TAU * vibHz * t + h);
        s += Math.sin(TAU * f * h * det * t) / (h * 1.9);
      }
    }
    out[i] = (s / freqs.length) * (0.98 + 0.02 * rnd());
  }
  env(out, { a, d: 0.06, s: 0.85, r });
  return gain(svf(out, lp, { q: 0.8, mode: 'lp' }), 1);
}

/* ------------------------------------------------------------------ */
/* the sounds                                                          */
/* ------------------------------------------------------------------ */

const SYNTHS = {
  /* ---- A · punctuation ------------------------------------------ */
  vineBoom() {
    const t = track();
    overlay(t, gain(noiseHit(0.05, { decay: 90, hp: 900 }), 0.5), 0);
    overlay(t, saturate(gain(tone(1.7, 118, { f1: 34, decay: 2.4, attack: 0.002 }), 1.15), 2.2), 0);
    overlay(t, gain(tone(1.5, 47, { f1: 29, decay: 3.1 }), 0.85), 0.004);
    overlay(t, gain(tone(0.5, 236, { f1: 90, decay: 9 }), 0.18), 0);
    return finalize(t);
  },
  impactHit() {
    const t = track();
    overlay(t, gain(tone(1.3, 92, { f1: 38, decay: 3.4, attack: 0.002 }), 1), 0);
    overlay(t, saturate(gain(tone(1.1, 46, { f1: 30, decay: 3.0 }), 1.1), 2.4), 0);
    overlay(t, gain(noiseHit(0.5, { decay: 7, lp: 500 }), 0.7), 0);
    overlay(t, gain(noiseHit(0.05, { decay: 120, hp: 1200 }), 0.4), 0);
    const swell = gain(svf(noiseBuf(secs(0.6)), (tt) => 400 + 2600 * tt, { q: 1.6, mode: 'bp' }), 0.5);
    for (let i = 0; i < swell.length; i++) swell[i] *= (i / swell.length) ** 2;
    overlay(t, Float32Array.from(swell).reverse(), -0.58, 1);
    return finalize(t, { trimTo: 1.45 });
  },
  whoosh() {
    const dur = 0.75;
    const bp = svf(noiseBuf(secs(dur)), (tt) => 260 + 5200 * Math.sin(Math.PI * (tt / dur)), { q: 2.2, mode: 'bp' });
    for (let i = 0; i < bp.length; i++) bp[i] *= Math.sin(Math.PI * (i / bp.length)) ** 1.4;
    const t = track();
    overlay(t, bp, 0, 1.5);
    overlay(t, gain(noiseHit(0.14, { decay: 26, lp: 220 }), 0.5), dur * 0.52);
    return finalize(t, { trimTo: dur });
  },
  recordScratch() {
    const dur = 1.05;
    const n = secs(dur);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const scrub = 0.9 * Math.sin(TAU * 2.1 * tt) * Math.exp(-2.1 * tt) + 0.55 * Math.sin(TAU * 3.4 * tt + 1.1) * Math.exp(-3.4 * tt);
      const speed = Math.abs(0.9 * TAU * 2.1 * Math.cos(TAU * 2.1 * tt) * Math.exp(-2.1 * tt)) + 0.12;
      ph += (TAU * (240 + 450 * speed * (scrub >= 0 ? 1 : -1))) / SR;
      out[i] = (0.55 * Math.sin(ph) + 0.3 * Math.sin(2 * ph) + 0.2 * rnd()) * Math.min(1, speed * 0.85) * Math.exp(-1.1 * tt);
    }
    const t = track();
    overlay(t, svf(out, (tt) => 900 + 2600 * tt, { q: 1.4, mode: 'bp' }), 0, 1);
    overlay(t, gain(svf(out, 2600, { q: 0.8, mode: 'lp' }), 0.5), 0);
    overlay(t, gain(tone(0.4, 92, { f1: 44, decay: 9 }), 0.55), dur - 0.3);
    return finalize(t, { trimTo: dur });
  },
  dramaticSting() {
    const t = track();
    overlay(t, brass(0.4, [110, 164.8], { r: 0.08 }), 0, 0.9);
    overlay(t, gain(noiseHit(0.09, { decay: 42, lp: 420 }), 0.6), 0);
    overlay(t, brass(0.4, [110, 164.8], { r: 0.08 }), 0.36, 0.9);
    overlay(t, gain(noiseHit(0.09, { decay: 42, lp: 420 }), 0.6), 0.36);
    overlay(t, brass(1.9, [103.8, 155.6, 207.7], { r: 0.5 }), 0.72, 1);
    overlay(t, gain(tone(1.7, 52, { f1: 41, decay: 2.6 }), 0.75), 0.72);
    overlay(t, gain(noiseHit(0.25, { decay: 12, lp: 300 }), 0.7), 0.72);
    return finalize(t, { trimTo: 2.7 });
  },
  metalPipe() {
    const dur = 1.9;
    const n = secs(dur);
    const out = new Float32Array(n);
    for (const [f, d] of [[884, 0.9], [1436, 2.4], [2287, 4.1], [3141, 6.2], [4382, 9.0]]) {
      for (let i = 0; i < n; i++) {
        const tt = i / SR;
        const bend = 1 - 0.012 * Math.exp(-26 * tt);
        out[i] += (Math.sin(TAU * f * bend * tt) * 0.9 + Math.sin(TAU * f * 1.41 * bend * tt) * 0.16) * Math.exp(-d * tt) / 5;
      }
    }
    const t = track();
    overlay(t, gain(noiseHit(0.02, { decay: 260, hp: 1600 }), 0.9), 0);
    overlay(t, svf(out, 4600, { q: 0.7, mode: 'lp' }), 0, 1.4);
    overlay(t, gain(tone(0.28, 132, { f1: 78, decay: 15 }), 0.35), 0);
    return finalize(t, { trimTo: dur });
  },

  /* ---- A · game-native (the layer young shooter audiences actually feel) ---- */
  hitmarker() {
    const t = track();
    const click = () => gain(noiseHit(0.018, { decay: 320, hp: 1800 }), 0.9);
    overlay(t, click(), 0);
    overlay(t, click(), 0.045);
    overlay(t, gain(bell(0.09, 2450, { ratios: [1, 1.9], bright: 0.5 }), 0.5), 0);
    return finalize(t, { trimTo: 0.16 });
  },
  killConfirm() {
    // the "cha-ching" cash-register confirm: two metallic blips + a coin tail
    const t = track();
    overlay(t, gain(bell(0.16, 1860, { ratios: [1, 2.4, 3.6], decays: [22, 40, 60], bright: 0.9 }), 0.9), 0);
    overlay(t, gain(bell(0.3, 2500, { ratios: [1, 2.1, 3.1], decays: [16, 30, 46], bright: 1 }), 1), 0.06);
    overlay(t, gain(bell(1.1, 3200, { ratios: [1, 1.5, 2.02], decays: [5, 7, 9], bright: 0.35 }), 0.5), 0.12);
    return finalize(t, { trimTo: 1.25 });
  },
  headshotDing() {
    const t = track();
    overlay(t, gain(bell(0.5, 2093, { ratios: [1, 2.01, 3.02], decays: [9, 16, 26], bright: 0.9 }), 1), 0);
    overlay(t, gain(noiseHit(0.012, { decay: 400, hp: 2600 }), 0.4), 0);
    return finalize(t, { trimTo: 0.55 });
  },
  oof() {
    // short breathy low "oof": formant-shaped, not a sampled voice
    const n = secs(0.34);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      ph += (TAU * (240 - 90 * tt)) / SR;
      out[i] = (0.7 * Math.sin(ph) + 0.3 * Math.sin(2 * ph) + 0.22 * rnd()) * Math.exp(-11 * tt) * Math.min(1, tt / 0.012);
    }
    const t = track();
    overlay(t, svf(out, 620, { q: 2.2, mode: 'bp' }), 0, 1.6);
    overlay(t, gain(svf(out, 300, { q: 0.8, mode: 'lp' }), 0.7), 0);
    return finalize(t, { trimTo: 0.36 });
  },
  wastedSting() {
    // the "death freeze" feel: descending drone + thud + tail, no copyrighted melody
    const t = track();
    overlay(t, gain(tone(1.5, 220, { f1: 74, decay: 1.9 }), 0.8), 0);
    overlay(t, gain(tone(1.5, 110, { f1: 37, decay: 2.2 }), 0.9), 0);
    overlay(t, gain(noiseHit(0.4, { decay: 9, lp: 380 }), 0.8), 0);
    overlay(t, echo(gain(bell(0.9, 320, { ratios: [1, 1.5, 2.2], decays: [3, 4, 6], bright: 0.4 }), 0.5), 0.11, 0.4, 3), 0.05);
    return finalize(t, { trimTo: 1.7 });
  },
  villagerHmm() {
    const n = secs(0.42);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const f = 168 + 22 * Math.sin(TAU * 3.1 * tt);
      ph += (TAU * f) / SR;
      const src = 0.8 * Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.1 * rnd();
      out[i] = src * Math.min(1, tt / 0.03) * Math.exp(-3.2 * tt) * (tt > 0.3 ? (0.42 - tt) / 0.12 : 1);
    }
    const t = track();
    overlay(t, svf(out, 780, { q: 3.2, mode: 'bp' }), 0, 1.5);
    overlay(t, gain(svf(out, 260, { q: 0.9, mode: 'lp' }), 0.5), 0);
    return finalize(t, { trimTo: 0.45 });
  },
  creeperBoom() {
    const t = track();
    // hiss (0.7s, rising) → explosion
    const hiss = gain(svf(noiseBuf(secs(0.72)), 3400, { q: 0.9, mode: 'hp' }), 1);
    for (let i = 0; i < hiss.length; i++) hiss[i] *= (i / hiss.length) ** 2.1 * 0.6;
    overlay(t, hiss, 0, 1);
    overlay(t, saturate(gain(tone(1.2, 88, { f1: 31, decay: 3.2, attack: 0.002 }), 1.2), 2.6), 0.72);
    overlay(t, gain(noiseHit(0.7, { decay: 5.5, lp: 700 }), 0.9), 0.72);
    overlay(t, gain(noiseHit(0.05, { decay: 140, hp: 900 }), 0.5), 0.72);
    return finalize(t, { trimTo: 2 });
  },
  anvilDrop() {
    const t = track();
    overlay(t, gain(svf(noiseBuf(secs(0.35)), (tt) => 700 + 2600 * tt, { q: 1.4, mode: 'bp' }), 0.35), 0);
    overlay(t, gain(bell(2.1, 392, { ratios: [1, 1.71, 2.63, 3.9, 5.2], decays: [2.2, 3.4, 5, 7, 9], bright: 1 }), 1), 0.34);
    overlay(t, gain(tone(0.6, 110, { f1: 52, decay: 8 }), 0.9), 0.34);
    overlay(t, gain(noiseHit(0.12, { decay: 30, lp: 900 }), 0.7), 0.34);
    return finalize(t, { trimTo: 2.5 });
  },
  discordJoin() {
    const t = track();
    overlay(t, gain(bell(0.34, 587.3, { ratios: [1, 2.0], decays: [10, 22], bright: 0.7 }), 0.8), 0);
    overlay(t, gain(bell(0.6, 880, { ratios: [1, 2.0, 3.0], decays: [7, 14, 24], bright: 0.75 }), 0.9), 0.11);
    return finalize(t, { trimTo: 0.8 });
  },
  windowsError() {
    const t = track();
    const dun = (f, dur) => gain(svf(brass(dur, [f], { a: 0.006, r: 0.06, lp: 1900, vibHz: 0 }), 1200, { q: 0.7, mode: 'lp' }), 1);
    overlay(t, dun(392, 0.2), 0, 0.9);
    overlay(t, dun(311, 0.5), 0.19, 1);
    return finalize(t, { trimTo: 0.75 });
  },

  /* ---- B · current memes ---------------------------------------- */
  tungTungSahur() {
    // three wood knocks, the rhythm IS the meme
    const t = track();
    overlay(t, wood(0.16, 420, { q: 11 }), 0, 1);
    overlay(t, wood(0.16, 420, { q: 11 }), 0.19, 1);
    overlay(t, wood(0.3, 330, { q: 9 }), 0.38, 1.05);
    overlay(t, gain(tone(0.3, 92, { f1: 62, decay: 12 }), 0.4), 0.38);
    return finalize(t, { trimTo: 0.8 });
  },
  wompWomp() {
    const t = track();
    const womp = (f0) => {
      const n = secs(0.42);
      const out = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const tt = i / SR;
        ph += (TAU * (f0 - 120 * tt)) / SR;
        out[i] = (0.7 * Math.sin(ph) + 0.3 * Math.sin(2 * ph) + 0.12 * Math.sin(3 * ph)) * Math.min(1, tt / 0.02) * Math.exp(-4.4 * tt);
      }
      return svf(out, 900, { q: 0.8, mode: 'lp' });
    };
    overlay(t, womp(330), 0, 1);
    overlay(t, womp(280), 0.46, 1);
    return finalize(t, { trimTo: 0.95 });
  },
  smokeChirp() {
    const t = track();
    overlay(t, gain(tone(0.055, 3120, { decay: 60, attack: 0.001 }), 1), 0);
    overlay(t, gain(tone(0.04, 4180, { decay: 90 }), 0.35), 0);
    return finalize(t, { trimTo: 0.09 });
  },
  auraUp() {
    const t = track();
    const notes = [784, 988, 1319, 1568, 2093];
    notes.forEach((f, i) => overlay(t, gain(bell(0.5, f, { ratios: [1, 2.0], decays: [8, 18], bright: 0.6 }), 0.5), i * 0.055));
    overlay(t, gain(svf(noiseBuf(secs(0.5)), (tt) => 2600 + 4000 * tt, { q: 2.4, mode: 'bp' }), 0.12), 0);
    return finalize(t, { trimTo: 0.85 });
  },
  auraDown() {
    const t = track();
    const notes = [1046, 784, 587, 415, 261];
    notes.forEach((f, i) => overlay(t, gain(bell(0.55, f, { ratios: [1, 1.47, 2.03], decays: [7, 11, 16], bright: 0.55 }), 0.5), i * 0.07));
    overlay(t, gain(tone(0.9, 180, { f1: 62, decay: 3.4 }), 0.4), 0.1);
    return finalize(t, { trimTo: 1.1 });
  },
  huhCat() {
    const n = secs(0.2);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      ph += (TAU * (190 + 40 * Math.sin(TAU * 6 * tt))) / SR;
      out[i] = (0.8 * Math.sin(ph) + 0.4 * Math.sin(2 * ph) + 0.1 * rnd()) * Math.min(1, tt / 0.015) * Math.exp(-9 * tt);
    }
    const t = track();
    overlay(t, svf(out, 700, { q: 3, mode: 'bp' }), 0, 1.7);
    overlay(t, gain(svf(out, 240, { q: 0.8, mode: 'lp' }), 0.6), 0);
    return finalize(t, { trimTo: 0.24 });
  },
  chantCrowd() {
    // stadium two-syllable chant ("six-sev'n") built from gated crowd noise
    const dur = 2.6;
    const base = svf(noiseBuf(secs(dur)), 1400, { q: 0.8, mode: 'bp' });
    const out = new Float32Array(base.length);
    const syll = [0, 0.22, 0.62, 0.84, 1.44, 1.66];
    for (let i = 0; i < base.length; i++) {
      const tt = i / SR;
      let e = 0;
      for (const [k, s] of syll.entries()) {
        const dt = tt - s;
        if (dt >= 0 && dt < 0.17) e = Math.max(e, Math.exp(-16 * dt) * (k % 2 === 0 ? 1 : 0.72));
      }
      const f = 1 + 0.06 * Math.sin(TAU * 2.6 * tt);
      out[i] = base[i] * e * 3.2 * f;
    }
    const t = track();
    overlay(t, svf(out, 3800, { q: 0.6, mode: 'lp' }), 0, 1);
    return finalize(t, { trimTo: dur });
  },
  skillIssueSting() {
    // two-note mocking cadence, the "skill issue" punctuation
    const t = track();
    overlay(t, brass(0.22, [392], { a: 0.008, r: 0.04, lp: 2600 }), 0, 0.85);
    overlay(t, brass(0.5, [311], { a: 0.008, r: 0.16, lp: 2600 }), 0.24, 0.95);
    overlay(t, gain(bell(0.4, 1568, { ratios: [1, 2.01], decays: [12, 24], bright: 0.25 }), 0.4), 0.24);
    return finalize(t, { trimTo: 0.85 });
  },

  /* ---- B · goofy-ahh family -------------------------------------- */
  boing() {
    const n = secs(0.5);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const f = 180 + 620 * Math.exp(-7 * tt) * (1 + 0.35 * Math.sin(TAU * 22 * tt));
      ph += (TAU * f) / SR;
      out[i] = Math.sin(ph) * Math.exp(-5.5 * tt) * Math.min(1, tt / 0.006);
    }
    const t = track();
    overlay(t, svf(out, 1600, { q: 0.9, mode: 'lp' }), 0, 1.3);
    return finalize(t, { trimTo: 0.52 });
  },
  bonk() {
    const t = track();
    overlay(t, wood(0.13, 620, { q: 13 }), 0, 1);
    overlay(t, gain(tone(0.18, 300, { f1: 120, decay: 22 }), 0.5), 0);
    return finalize(t, { trimTo: 0.24 });
  },
  slideWhistle() {
    const dur = 0.95;
    const n = secs(dur);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const k = tt / dur;
      const f = 700 + 1500 * Math.sin(Math.PI * k) + 26 * Math.sin(TAU * 6.4 * tt);
      ph += (TAU * f) / SR;
      out[i] = (0.85 * Math.sin(ph) + 0.25 * Math.sin(2 * ph) + 0.1 * rnd()) * Math.min(1, tt / 0.02) * (1 - 0.25 * k);
    }
    const t = track();
    overlay(t, svf(out, 3000, { q: 1.2, mode: 'bp' }), 0, 1.4);
    overlay(t, gain(svf(out, 1200, { q: 0.7, mode: 'lp' }), 0.4), 0);
    return finalize(t, { trimTo: dur });
  },
  cartoonRun() {
    const t = track();
    let gap = 0.11;
    let at = 0;
    for (let i = 0; i < 9; i++) {
      const f = i % 2 === 0 ? 190 : 142;
      overlay(t, wood(0.09, f, { q: 6 }), at, 0.85);
      overlay(t, gain(noiseHit(0.03, { decay: 150, lp: 600 }), 0.3), at);
      at += gap;
      gap *= 0.88;
    }
    return finalize(t, { trimTo: at + 0.12 });
  },
  chomp() {
    const t = track();
    overlay(t, gain(noiseHit(0.05, { decay: 90, lp: 900 }), 1), 0);
    overlay(t, gain(tone(0.1, 210, { f1: 70, decay: 34 }), 0.8), 0.02);
    overlay(t, gain(noiseHit(0.03, { decay: 200, hp: 1400 }), 0.4), 0.06);
    return finalize(t, { trimTo: 0.16 });
  },
  springJump() {
    const n = secs(0.4);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const f = 200 + 1400 * (tt / 0.4) * (1 + 0.2 * Math.sin(TAU * 30 * tt));
      ph += (TAU * f) / SR;
      out[i] = Math.sin(ph) * Math.exp(-4 * tt) * Math.min(1, tt / 0.005);
    }
    const t = track();
    overlay(t, svf(out, 2400, { q: 0.9, mode: 'lp' }), 0, 1.3);
    return finalize(t, { trimTo: 0.42 });
  },
  timpaniRoll() {
    const t = track();
    let gap = 0.085;
    let at = 0;
    for (let i = 0; i < 12; i++) {
      overlay(t, gain(tone(0.14, 96 + i * 1.5, { f1: 62, decay: 26 }), 0.75), at);
      overlay(t, gain(noiseHit(0.03, { decay: 180, lp: 400 }), 0.25), at);
      at += gap;
      gap *= 0.93;
    }
    overlay(t, gain(saturate(tone(1.1, 88, { f1: 48, decay: 3.6 }), 1.8), 1), at);
    overlay(t, gain(noiseHit(0.3, { decay: 14, lp: 500 }), 0.7), at);
    return finalize(t, { trimTo: at + 1.2 });
  },
  gongRip() {
    const t = track();
    overlay(t, gain(bell(3.4, 116, { ratios: [1, 1.47, 2.1, 2.83, 3.6, 4.7], decays: [0.9, 1.2, 1.6, 2, 2.6, 3.2], bright: 1 }), 1), 0);
    overlay(t, gain(noiseHit(0.18, { decay: 22, lp: 1400 }), 0.5), 0);
    overlay(t, echo(gain(bell(1.2, 233, { ratios: [1, 2.01], decays: [3, 5], bright: 0.2 }), 0.3), 0.13, 0.35, 3), 0.02);
    return finalize(t, { trimTo: 3.6 });
  },
  taDa() {
    const t = track();
    overlay(t, brass(0.16, [523.3, 659.3], { a: 0.006, r: 0.03, lp: 3200 }), 0, 0.8);
    overlay(t, brass(0.7, [784, 1046.5, 1318.5], { a: 0.006, r: 0.28, lp: 3400 }), 0.15, 1);
    overlay(t, gain(bell(0.7, 2093, { ratios: [1, 2], decays: [9, 18], bright: 0.22 }), 0.4), 0.15);
    return finalize(t, { trimTo: 0.95 });
  },
  saxLick() {
    // cheesy 80s sax: portamento + breath, four notes
    const notes = [[0, 0.22, 587.3, 659.3], [0.22, 0.2, 659.3, 784], [0.42, 0.2, 784, 880], [0.62, 0.7, 880, 1046.5]];
    const dur = 1.4;
    const n = secs(dur);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const seg = notes.find(([s, d]) => tt >= s && tt < s + d) || notes[notes.length - 1];
      const k = Math.min(1, (tt - seg[0]) / (seg[1] * 0.6));
      const f = (seg[2] + (seg[3] - seg[2]) * k) * (1 + 0.012 * Math.sin(TAU * 5.8 * tt));
      ph += (TAU * f) / SR;
      const src = 0.62 * Math.sin(ph) + 0.3 * Math.sin(2 * ph) + 0.16 * Math.sin(3 * ph) + 0.08 * rnd();
      const e = Math.min(1, (tt - seg[0]) / 0.02) * (tt > seg[0] + seg[1] - 0.05 ? Math.max(0, (seg[0] + seg[1] - tt) / 0.05) : 1);
      out[i] = src * e;
    }
    const t = track();
    overlay(t, svf(out, 2100, { q: 1.1, mode: 'lp' }), 0, 1.3);
    overlay(t, echo(gain(svf(out, 1500, { q: 0.8, mode: 'lp' }), 0.25), 0.09, 0.3, 3), 0);
    return finalize(t, { trimTo: dur });
  },
  angelShimmer() {
    const dur = 2.4;
    const n = secs(dur);
    const out = new Float32Array(n);
    const chord = [523.3, 659.3, 784, 1046.5];
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      let s = 0;
      for (const [k, f] of chord.entries()) {
        const trem = 1 + 0.08 * Math.sin(TAU * (3.1 + k * 0.4) * tt);
        s += Math.sin(TAU * f * tt) * trem * Math.exp(-0.9 * tt) / (k + 1.2);
      }
      out[i] = s * Math.min(1, tt / 0.25) * (1 - 0.35 * (tt / dur));
    }
    const t = track();
    overlay(t, svf(out, 3600, { q: 0.7, mode: 'lp' }), 0, 1.5);
    overlay(t, gain(bell(1.6, 2093, { ratios: [1, 2.0], decays: [2.4, 4], bright: 0.3 }), 0.5), 0.1);
    overlay(t, echo(gain(svf(noiseBuf(secs(0.6)), 5200, { q: 1.6, mode: 'hp' }), 0.08), 0.14, 0.4, 3), 0);
    return finalize(t, { trimTo: dur });
  },
  fartReverb() {
    const n = secs(0.42);
    const out = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const tt = i / SR;
      const f = 150 - 70 * tt + 60 * Math.sin(TAU * 26 * tt) * Math.exp(-3 * tt);
      ph += (TAU * f) / SR;
      out[i] = (0.7 * Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.25 * rnd()) * Math.min(1, tt / 0.01) * Math.exp(-4.5 * tt);
    }
    const t = track();
    overlay(t, svf(out, 480, { q: 1.1, mode: 'lp' }), 0, 1.2);
    overlay(t, echo(gain(svf(out, 700, { q: 0.9, mode: 'lp' }), 0.6), 0.11, 0.5, 5), 0.03);
    return finalize(t, { trimTo: 1.3 });
  },
  teleportYoink() {
    const t = track();
    overlay(t, gain(tone(0.22, 300, { f1: 2400, decay: 3.4, vibHz: 18, vibDepth: 0.02 }), 0.8), 0);
    overlay(t, gain(noiseHit(0.05, { decay: 120, hp: 1800 }), 0.5), 0.2);
    overlay(t, gain(bell(0.2, 1800, { ratios: [1, 2.2], decays: [26, 40], bright: 0.4 }), 0.5), 0.22);
    return finalize(t, { trimTo: 0.42 });
  },

  /* ---- A · hype / fail / tension / info (the workhorses) --------- */
  airhorn() {
    const t = track();
    overlay(t, brass(0.34, [466.2, 587.3, 698.5], { r: 0.05 }), 0, 0.95);
    overlay(t, brass(0.3, [466.2, 587.3, 698.5], { r: 0.05 }), 0.4, 0.95);
    overlay(t, brass(0.6, [466.2, 587.3, 698.5], { r: 0.09 }), 0.78, 1);
    return finalize(t, { trimTo: 1.45 });
  },
  sadTrombone() {
    const t = track();
    for (const [at, dur, f0, f1] of [[0, 0.42, 311, 297], [0.42, 0.4, 293, 279], [0.82, 0.4, 277, 262], [1.22, 1.35, 260, 175]]) {
      const n = secs(dur);
      const out = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const tt = i / SR;
        const k = i / (n - 1);
        const f = (f0 + (f1 - f0) * k * k) * (1 + 0.022 * Math.sin(TAU * 5.6 * tt) * Math.min(1, tt * 4));
        ph += (TAU * f) / SR;
        out[i] = 0.6 * Math.sin(ph) + 0.34 * Math.sin(2 * ph) + 0.2 * Math.sin(3 * ph) + 0.09 * Math.sin(4 * ph) + rnd() * 0.03;
      }
      env(out, { a: 0.035, d: 0.09, s: 0.8, r: at > 1 ? 0.45 : 0.05 });
      overlay(t, svf(out, 1500, { q: 0.9, mode: 'lp' }), at, 0.8);
    }
    return finalize(t, { trimTo: 2.6 });
  },
  errorBuzzer() {
    const t = track();
    const buzz = (dur, f0, f1) => {
      const n = secs(dur);
      const out = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const k = i / (n - 1);
        ph += (TAU * (f0 + (f1 - f0) * k)) / SR;
        out[i] = 0.62 * (Math.sin(ph) >= 0 ? 1 : -1) + 0.3 * Math.sin(2 * ph) + 0.12 * Math.sin(3 * ph);
      }
      return env(svf(out, 1700, { q: 0.8, mode: 'lp' }), { a: 0.006, d: 0.03, s: 0.9, r: 0.03 });
    };
    overlay(t, buzz(0.24, 196, 180), 0, 0.9);
    overlay(t, buzz(0.5, 174, 128), 0.27, 1);
    return finalize(t, { trimTo: 0.82 });
  },
  heartbeat() {
    const t = track();
    const thump = (f, g) => gain(saturate(tone(0.3, f, { f1: f * 0.62, decay: 11, attack: 0.006 }), 1.5), g);
    for (const [at, g] of [[0, 0.85], [0.78, 1], [1.56, 1.05]]) {
      overlay(t, thump(62, g), at);
      overlay(t, thump(54, g * 0.72), at + 0.19);
    }
    return finalize(t, { trimTo: 2.15 });
  },
  crickets() {
    const dur = 2.6;
    const t = track();
    const chirp = () => {
      const n = secs(0.09);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const tt = i / SR;
        out[i] = (Math.sin(TAU * 4600 * tt) * 0.8 + Math.sin(TAU * 6100 * tt) * 0.3) * (Math.sin(TAU * 62 * tt) > 0.1 ? 1 : 0) * Math.exp(-9 * tt);
      }
      return out;
    };
    let at = 0.05;
    while (at < dur - 0.2) {
      overlay(t, chirp(), at, 0.75 + rnd() * 0.3);
      overlay(t, chirp(), at + 0.13, 0.5);
      at += 0.38 + rnd() * 0.34;
    }
    overlay(t, gain(svf(noiseBuf(secs(dur)), 3200, { q: 0.5, mode: 'lp' }), 0.012), 0, 1);
    return finalize(t, { trimTo: dur });
  },
  crowdAww() {
    const dur = 1.9;
    const bp = svf(noiseBuf(secs(dur)), (tt) => 900 - 380 * tt + 120 * Math.sin(TAU * 3.1 * tt), { q: 1.1, mode: 'bp' });
    const out = new Float32Array(bp.length);
    for (let i = 0; i < bp.length; i++) {
      const tt = i / SR;
      out[i] = bp[i] * Math.sin(Math.PI * Math.min(1, tt / (dur * 0.82))) ** 1.3 * (0.82 + 0.18 * Math.sin(TAU * 6.3 * tt + 0.6) * Math.sin(TAU * 1.7 * tt)) * 2.4;
    }
    const t = track();
    overlay(t, svf(out, 2600, { q: 0.6, mode: 'lp' }), 0, 1);
    return finalize(t, { trimTo: dur });
  },
  crowdCheer() {
    const dur = 2.6;
    const bp = svf(noiseBuf(secs(dur)), 1500, { q: 0.7, mode: 'bp' });
    const out = new Float32Array(bp.length);
    for (let i = 0; i < bp.length; i++) {
      const tt = i / SR;
      out[i] = bp[i] * Math.min(1, tt / 0.16) * Math.exp(-0.55 * tt) * (0.78 + 0.22 * Math.sin(TAU * 4.2 * tt)) * 3.1;
    }
    const t = track();
    overlay(t, svf(out, 4200, { q: 0.6, mode: 'lp' }), 0, 1);
    for (const [at, f0, f1] of [[0.1, 1900, 2900], [0.55, 2300, 3200], [1.1, 1700, 2600]]) {
      overlay(t, gain(tone(0.3, f0, { f1, decay: 5, vibHz: 22, vibDepth: 0.01, attack: 0.02 }), 0.1), at);
    }
    return finalize(t, { trimTo: dur });
  },
  crowdGasp() {
    const dur = 0.85;
    const bp = svf(noiseBuf(secs(dur)), (tt) => 500 + 2400 * (tt / dur), { q: 1.3, mode: 'bp' });
    const out = new Float32Array(bp.length);
    for (let i = 0; i < bp.length; i++) out[i] = bp[i] * Math.min(1, (i / SR) / 0.07) * Math.exp(-3.6 * (i / SR)) * 3.4;
    const t = track();
    overlay(t, svf(out, 4200, { q: 0.6, mode: 'lp' }), 0, 1);
    return finalize(t, { trimTo: dur });
  },
  ding() {
    const t = track();
    overlay(t, gain(tone(1.0, 1046.5, { decay: 5.5 }), 0.7), 0);
    overlay(t, gain(tone(1.0, 1568, { decay: 6.5 }), 0.42), 0);
    overlay(t, gain(tone(0.7, 2876, { decay: 9 }), 0.16), 0);
    overlay(t, gain(noiseHit(0.02, { decay: 200, hp: 3000 }), 0.25), 0);
    return finalize(t, { trimTo: 1.05 });
  },
  coinBlip() {
    const t = track();
    overlay(t, gain(tone(0.1, 987.8, { type: 'square', decay: 12 }), 0.4), 0);
    overlay(t, gain(tone(0.42, 1318.5, { type: 'square', decay: 7 }), 0.4), 0.075);
    return finalize(t, { trimTo: 0.5 });
  },
  pop() {
    const t = track();
    overlay(t, gain(tone(0.1, 780, { f1: 190, decay: 42 }), 0.9), 0);
    overlay(t, gain(noiseHit(0.02, { decay: 220, lp: 1200 }), 0.35), 0);
    return finalize(t, { trimTo: 0.13 });
  },
  timerBeep() {
    const t = track();
    for (let i = 0; i < 3; i++) overlay(t, gain(tone(0.09, 880, { type: 'square', decay: 26 }), 0.32), i * 0.36);
    overlay(t, gain(tone(0.34, 1320, { type: 'square', decay: 9 }), 0.36), 1.08);
    return finalize(t, { trimTo: 1.5 });
  },
  uiTick() {
    const t = track();
    overlay(t, gain(noiseHit(0.035, { decay: 130, hp: 2200 }), 0.8), 0);
    overlay(t, gain(tone(0.05, 2400, { decay: 70 }), 0.3), 0);
    return finalize(t, { trimTo: 0.06 });
  },
};

/* ------------------------------------------------------------------ */
/* the library — every entry carries tier + when + where + budget       */
/* ------------------------------------------------------------------ */

const LIBRARY = [
  /* --- A · game-native --- */
  { id: 'hitmarker', tier: 'A', cat: 'game', catZh: '游戏原生', name: 'Hitmarker', nameZh: '命中标记',
    when: 'Every confirmed hit in a firefight. The sound young shooter audiences are conditioned to feel.',
    whenZh: '交火里每一次确认命中。年轻射击玩家被这个声音训练过，一听就有反应。',
    where: 'Exactly on the hit frame. Can be dense (every hit) but must stay quiet — it is texture, not a punchline.',
    whereZh: '正好压在命中那一帧。可以密集（每次命中都给），但必须小声——它是质感，不是笑点。',
    budget: 'unlimited · −12 dB', budgetZh: '不限次数 · −12 dB' },
  { id: 'kill-confirm', tier: 'A', cat: 'game', catZh: '游戏原生', name: 'Kill confirm (cha-ching)', nameZh: '击杀确认（收银机）',
    when: 'A kill that mattered: the last enemy, a revenge kill, the kill that saved the match.',
    whenZh: '有价值的击杀：最后一个人、复仇杀、救回整局的那一杀。',
    where: 'On the kill banner frame. Do NOT use it on every kill — then it stops meaning anything.',
    whereZh: '压在击杀提示出现那一帧。不要每一杀都放，放了就不值钱了。',
    budget: '≤ 4 per video · −9 dB', budgetZh: '每条 ≤ 4 次 · −9 dB' },
  { id: 'headshot-ding', tier: 'A', cat: 'game', catZh: '游戏原生', name: 'Headshot ding', nameZh: '爆头叮',
    when: 'A clean headshot, especially one you called before taking it.',
    whenZh: '干净利落的爆头，尤其是你开枪前就说过"我要爆他头"的那一枪。',
    where: 'On the hit frame, then hold the kill-cam without any other sound.',
    whereZh: '压在命中帧，之后的击杀回放不要再叠任何音效。',
    budget: '≤ 5 per video · −11 dB', budgetZh: '每条 ≤ 5 次 · −11 dB' },
  { id: 'oof', tier: 'A', cat: 'game', catZh: '游戏原生', name: 'Oof', nameZh: 'Oof（倒地）',
    when: 'A dumb, low-energy death. Yours or a physics fail — never a rival player.',
    whenZh: '蠢且没力气的死法。你自己的，或者物理鬼畜——绝不用于对手。',
    where: 'Exactly on the death frame, then 0.5 s of nothing. Do not add a second sound on top.',
    whereZh: '正好压在死亡帧，然后留 0.5 秒空白。不要再叠第二个音效。',
    budget: '≤ 3 per video · −8 dB', budgetZh: '每条 ≤ 3 次 · −8 dB' },
  { id: 'wasted-sting', tier: 'A', cat: 'game', catZh: '游戏原生', name: 'Wasted sting', nameZh: '死亡定格音效',
    when: 'A death you want to dramatize: freeze the frame, desaturate, let it sting.',
    whenZh: '你想戏剧化处理的一次死亡：定格、去色、让音效拉长。',
    where: 'Under the freeze-frame (2 s). Pair with a desaturated look or a slow zoom-in.',
    whereZh: '垫在 2 秒定格下面。配去色或缓慢推镜。',
    budget: '≤ 2 per video · −8 dB', budgetZh: '每条 ≤ 2 次 · −8 dB' },
  { id: 'villager-hmm', tier: 'A', cat: 'meme', catZh: '梗', name: 'Villager hmm', nameZh: '村民"嗯"',
    when: 'You are judging something: a loadout, a teammate, an update. Deadpan judgement.',
    whenZh: '你在"审视"某个东西：配装、队友、版本更新。冷面评判。',
    where: 'On a freeze-frame of the thing you are judging, held 1 s. Then cut away without commenting.',
    whereZh: '压在被你审视的那个东西的定格上，停 1 秒，然后不评论直接切走。',
    budget: '≤ 2 per video · −10 dB', budgetZh: '每条 ≤ 2 次 · −10 dB' },
  { id: 'creeper-boom', tier: 'A', cat: 'game', catZh: '游戏原生', name: 'Hiss → boom', nameZh: '嘶嘶 → 爆炸',
    when: 'A disaster you saw coming and could not stop. The hiss is the joke, not the boom.',
    whenZh: '你看见但拦不住的灾难。笑点在"嘶嘶"那 0.7 秒，不在爆炸。',
    where: 'Start the hiss the moment you realize, let it run under your "no no no", boom on the death.',
    whereZh: '意识到的那一刻起嘶嘶声，铺在你那句"no no no"下面，爆炸压在死亡帧。',
    budget: '≤ 1 per video · −7 dB', budgetZh: '每条 ≤ 1 次 · −7 dB' },
  { id: 'anvil-drop', tier: 'A', cat: 'goofy', catZh: '卡通/抽象', name: 'Anvil drop', nameZh: '铁砧落地',
    when: 'Something heavy lands on a plan: a nerf, a patch note, a teammate leaving.',
    whenZh: '有"重物"砸在你的计划上：削弱、更新公告、队友退出。',
    where: 'The clang lands on the frame the bad news appears on screen.',
    whereZh: '金属声压在坏消息出现在画面上那一帧。',
    budget: '≤ 1 per video · −7 dB', budgetZh: '每条 ≤ 1 次 · −7 dB' },
  { id: 'discord-join', tier: 'A', cat: 'game', catZh: '游戏原生', name: 'Voice-chat join', nameZh: '语音进房',
    when: 'A friend joins the call, or you cut to a "someone entered the lobby" beat.',
    whenZh: '朋友进语音，或者你要切一个"有人进来了"的节拍。',
    where: 'On the cut, 0.2 s before the new footage starts — it acts as an audio door.',
    whereZh: '压在切点上，新画面开始前 0.2 秒——它起"开门"的作用。',
    budget: '≤ 3 per video · −14 dB', budgetZh: '每条 ≤ 3 次 · −14 dB' },
  { id: 'windows-error', tier: 'A', cat: 'meme', catZh: '梗', name: 'System error', nameZh: '系统错误音',
    when: 'Your brain returns an error: you forgot the ammo, walked into a wall, missed an open enemy.',
    whenZh: '你的大脑报错：忘了换弹、撞墙、放走了一个大空人。',
    where: 'On a freeze of your face-cam, not the gameplay. The error is YOU, not the game.',
    whereZh: '压在你摄像头的定格里，不是游戏画面。报错的是你，不是游戏。',
    budget: '≤ 2 per video · −10 dB', budgetZh: '每条 ≤ 2 次 · −10 dB' },

  /* --- B · current memes --- */
  { id: 'tung-tung-sahur', tier: 'B', cat: 'meme', catZh: '梗', name: 'Tung tung (3 knocks)', nameZh: '木鱼三敲',
    when: 'Something is absurdly serious: a "NPC" walk, you staring at a menu, a teammate doing nothing.',
    whenZh: '某件事荒谬地"严肃"：NPC 式走路、你盯着菜单发呆、队友全程不动。',
    where: 'Three knocks must land on three visible beats (three steps, three clicks, three frames).',
    whereZh: '三下必须对上三个可见节拍（三步、三次点击、三帧）。对不齐就别用。',
    budget: '1 per video · −9 dB', budgetZh: '每条 1 次 · −9 dB' },
  { id: 'womp-womp', tier: 'B', cat: 'fail', catZh: '翻车', name: 'Womp womp', nameZh: 'womp womp',
    when: 'A small, unserious failure that you are not even mad about.',
    whenZh: '小而不好笑的失败，你甚至都没生气。',
    where: 'Right after the failure, while you stay completely deadpan. Do not laugh over it.',
    whereZh: '紧跟失败之后，你全程冷脸。不要盖着它笑。',
    budget: '≤ 2 per video · −10 dB', budgetZh: '每条 ≤ 2 次 · −10 dB' },
  { id: 'smoke-chirp', tier: 'B', cat: 'meme', catZh: '梗', name: 'Smoke detector chirp', nameZh: '烟雾报警器单响',
    when: 'A single annoying thing happens once: one bad teammate, one lag spike, one whiff.',
    whenZh: '发生了一次"烦人的小事"：一个坑队友、一次卡顿、一次打空。',
    where: 'One chirp only, on the frame it happens. The joke is that it is too short to react to.',
    whereZh: '只响一声，压在发生那一帧。笑点在于它短到你来不及反应。',
    budget: '1–2 per video · −8 dB', budgetZh: '每条 1–2 次 · −8 dB' },
  { id: 'aura-up', tier: 'B', cat: 'hype', catZh: '爆点', name: '+1000 aura', nameZh: '+1000 aura（上升）',
    when: 'You did something cool and you are naming it out loud: a no-scope, a calm 1v2, a perfect call.',
    whenZh: '你做了一件帅的事，并且大声把它命名出来：盲狙、冷静 1v2、完美指挥。',
    where: 'Shimmer starts on the kill frame; put "+1000 AURA" text on screen for 1.2 s.',
    whereZh: '闪光从击杀帧开始；屏幕上打 "+1000 AURA" 字样停 1.2 秒。',
    budget: '≤ 2 per video · −10 dB', budgetZh: '每条 ≤ 2 次 · −10 dB' },
  { id: 'aura-down', tier: 'B', cat: 'fail', catZh: '翻车', name: '−1000 aura', nameZh: '−1000 aura（下降）',
    when: 'You lost aura on purpose: you begged, you celebrated too early, you missed an open shot.',
    whenZh: '你主动"掉气场"：求饶、提前庆祝、大空人打空。',
    where: 'Text "−1000 AURA" on screen. Works best when you say the number out loud yourself.',
    whereZh: '屏幕上打 "−1000 AURA"。你自己嘴里也念出这个数字时最好笑。',
    budget: '≤ 2 per video · −10 dB', budgetZh: '每条 ≤ 2 次 · −10 dB' },
  { id: 'huh-cat', tier: 'B', cat: 'meme', catZh: '梗', name: 'Huh?', nameZh: 'Huh?（那只猫）',
    when: 'Pure confusion with zero words: a glitch, a shot that should not have landed, a teammate\'s choice.',
    whenZh: '完全无法理解、一句话都不用说：穿模、不该命中的枪、队友的选择。',
    where: 'On a freeze-frame, then cut away within 0.6 s. Never explain it afterwards.',
    whereZh: '压在定格上，0.6 秒内切走。之后绝不解释。',
    budget: '≤ 2 per video · −9 dB', budgetZh: '每条 ≤ 2 次 · −9 dB' },
  { id: 'chant-crowd', tier: 'B', cat: 'hype', catZh: '爆点', name: 'Stadium chant', nameZh: '体育场齐喊',
    when: 'The crowd joins your joke — the "6 7" chant energy, for a moment the whole lobby felt.',
    whenZh: '"全场跟你一起喊"的能量（6 7 那种），用于整个大厅都有感觉的瞬间。',
    where: 'Layer under your own shout at 40%. Two chant cues in one video is already too many.',
    whereZh: '垫在你自己的喊声下面，40%。一条视频两次已经太多。',
    budget: '1 per video · −11 dB', budgetZh: '每条 1 次 · −11 dB' },
  { id: 'skill-issue-sting', tier: 'B', cat: 'fail', catZh: '翻车', name: 'Skill issue sting', nameZh: 'skill issue 音',
    when: 'Someone (usually you) gets told it is a skill issue — or you say it about yourself.',
    whenZh: '有人（通常是你自己）被判"技术问题"——或者你自己这么说自己。',
    where: 'Two-note cadence lands as you say "skill issue". Self-directed only; aimed at others it reads as toxic.',
    whereZh: '两个音正好落在你说 "skill issue" 的时候。只用于自嘲；对着别人用会显得有毒。',
    budget: '≤ 2 per video · −10 dB', budgetZh: '每条 ≤ 2 次 · −10 dB' },

  /* --- B · goofy-ahh family --- */
  { id: 'boing', tier: 'B', cat: 'goofy', catZh: '卡通/抽象', name: 'Boing', nameZh: '弹簧 boing',
    when: 'A bounce, a fall, a ragdoll, a jump that went wrong.',
    whenZh: '弹一下、摔一跤、布娃娃物理、跳歪了。',
    where: 'On the impact frame. Pair with a 130% zoom punch for the full goofy-ahh read.',
    whereZh: '压在碰撞帧。配 130% 缩放打击，才有完整的 goofy ahh 味。',
    budget: '≤ 3 per video · −11 dB', budgetZh: '每条 ≤ 3 次 · −11 dB' },
  { id: 'bonk', tier: 'B', cat: 'goofy', catZh: '卡通/抽象', name: 'Bonk', nameZh: '敲头 bonk',
    when: 'You hit your head on a decision: walked into the wrong door, shot a wall, picked the wrong gun.',
    whenZh: '你被自己的决定"敲了一下"：走错门、打墙、选错枪。',
    where: 'On the freeze of the mistake. One bonk, then silence — do not stack it with a boom.',
    whereZh: '压在失误定格上。一记就够，然后安静——不要再叠 boom。',
    budget: '≤ 2 per video · −11 dB', budgetZh: '每条 ≤ 2 次 · −11 dB' },
  { id: 'slide-whistle', tier: 'B', cat: 'goofy', catZh: '卡通/抽象', name: 'Slide whistle', nameZh: '滑哨',
    when: 'Something goes up and then very much comes down: your rank, your confidence, your HP bar.',
    whenZh: '某样东西升上去又狠狠掉下来：你的段位、你的自信、你的血条。',
    where: 'Sync the whistle top to the peak of whatever is falling. If it drifts, cut it.',
    whereZh: '滑哨的顶点必须对上"开始下跌"的那一点。对不齐就删掉。',
    budget: '≤ 1 per video · −13 dB', budgetZh: '每条 ≤ 1 次 · −13 dB' },
  { id: 'cartoon-run', tier: 'B', cat: 'goofy', catZh: '卡通/抽象', name: 'Cartoon run', nameZh: '卡通跑步',
    when: 'You are running away, rotating late, or chasing someone who is clearly faster.',
    whenZh: '你在逃跑、转点晚了、或者追一个明显比你快的人。',
    where: 'Start it when the running starts and CUT it when the running ends. Do not let it tail out.',
    whereZh: '开始跑就起、停下就切掉。别让它拖尾。',
    budget: '≤ 2 per video · −13 dB', budgetZh: '每条 ≤ 2 次 · −13 dB' },
  { id: 'chomp', tier: 'B', cat: 'goofy', catZh: '卡通/抽象', name: 'Chomp', nameZh: '咬一口',
    when: 'Something gets eaten: your HP, your ammo, your trophies, your aura.',
    whenZh: '有什么被"吃掉"了：血量、弹药、奖杯、aura。',
    where: 'On the frame the number drops. Tiny and fast; it should feel like a bite, not an explosion.',
    whereZh: '压在数字下降那一帧。要小、要快，像咬一口，不像爆炸。',
    budget: '≤ 3 per video · −14 dB', budgetZh: '每条 ≤ 3 次 · −14 dB' },
  { id: 'spring-jump', tier: 'B', cat: 'goofy', catZh: '卡通/抽象', name: 'Spring jump', nameZh: '弹簧起跳',
    when: 'An over-confident jump or push that is about to go badly.',
    whenZh: '一次过度自信的跳跃或推进，而且马上要出事。',
    where: 'On the jump frame, so the viewer hears the mistake before it happens.',
    whereZh: '压在起跳帧，让观众"听到"错误发生在它真的发生之前。',
    budget: '≤ 2 per video · −13 dB', budgetZh: '每条 ≤ 2 次 · −13 dB' },
  { id: 'timpani-roll', tier: 'B', cat: 'tension', catZh: '紧张', name: 'Drum roll', nameZh: '鼓点滚奏',
    when: 'A reveal: opening a chest, reading the final score, showing the loadout.',
    whenZh: '揭晓时刻：开箱、看最终分数、亮出配装。',
    where: 'Roll runs under the build-up, the final hit lands exactly on the reveal frame.',
    whereZh: '滚奏铺在铺垫下面，最后那一下重击必须正好压在揭晓帧。',
    budget: '≤ 2 per video · −10 dB', budgetZh: '每条 ≤ 2 次 · −10 dB' },
  { id: 'gong-rip', tier: 'B', cat: 'fail', catZh: '翻车', name: 'Gong (R.I.P.)', nameZh: '丧钟 / 锣',
    when: 'A run, a streak, or a whole weekend dies. Use it as a funeral, not as a fail sound.',
    whenZh: '一段连赢、一个纪录、或整个周末"死了"。当丧礼用，不要当失误音用。',
    where: 'One strike, then 2 s of held footage with no commentary. Long tail does the work.',
    whereZh: '敲一记，然后画面停 2 秒不说话。长余音自己会工作。',
    budget: '1 per video · −8 dB', budgetZh: '每条 1 次 · −8 dB' },
  { id: 'ta-da', tier: 'B', cat: 'hype', catZh: '爆点', name: 'Ta-da', nameZh: '哒哒！',
    when: 'A small proud reveal: the loadout you are committing to, the rank you just hit.',
    whenZh: '小小的得意揭晓：你要用的配装、你刚打上的段位。',
    where: 'On the reveal frame with a 2-frame white flash. Irony only works if you stay deadpan.',
    whereZh: '压在揭晓帧 + 2 帧白闪。只有你全程冷脸，它的反讽才成立。',
    budget: '≤ 2 per video · −11 dB', budgetZh: '每条 ≤ 2 次 · −11 dB' },
  { id: 'sax-lick', tier: 'B', cat: 'absurd', catZh: '抽象', name: 'Cheesy 80s sax', nameZh: '80 年代油腻萨克斯',
    when: 'You are being deliberately smooth about something that was not smooth at all.',
    whenZh: '你对一件一点都不帅的事装帅。',
    where: 'Play it over a slow-motion replay with a fake "dating profile" text card.',
    whereZh: '铺在慢放回放上，配一张假的"相亲资料"字卡。',
    budget: '1 per video · −13 dB', budgetZh: '每条 1 次 · −13 dB' },
  { id: 'angel-shimmer', tier: 'B', cat: 'absurd', catZh: '抽象', name: 'Angel shimmer', nameZh: '天使圣光',
    when: 'Divine intervention: a shot that landed for no reason, a spawn that saved you.',
    whenZh: '神迹：毫无道理命中的一枪、救了你一命的出生点。',
    where: 'Under a slow zoom on the miracle, with a light-bloom effect if you have one.',
    whereZh: '垫在对"神迹"的缓慢推镜下面，有泛光效果就加一点。',
    budget: '≤ 1 per video · −13 dB', budgetZh: '每条 ≤ 1 次 · −13 dB' },
  { id: 'fart-reverb', tier: 'B', cat: 'absurd', catZh: '抽象', name: 'Fart (with reverb)', nameZh: '带混音的屁',
    when: 'Total absurdity, self-directed only. The reverb tail is the entire joke.',
    whenZh: '纯抽象，只用于自嘲。那条混音尾巴就是笑点本身。',
    where: 'Drop it and immediately cut to something else. If you laugh, the joke dies.',
    whereZh: '放完立刻切到别的画面。你一笑，笑点就没了。',
    budget: '1 per video max · −10 dB', budgetZh: '每条最多 1 次 · −10 dB' },
  { id: 'teleport-yoink', tier: 'B', cat: 'goofy', catZh: '卡通/抽象', name: 'Yoink / teleport', nameZh: '偷走 yoink',
    when: 'You steal something: the kill someone else set up, the last loot, the trophy.',
    whenZh: '你"偷"到东西：抢了别人打残的人头、最后一个掉落、那个奖杯。',
    where: 'On the frame the steal lands, with a quick zoom-punch on your face.',
    whereZh: '压在偷到那一帧，配一个对你脸部的快速缩放。',
    budget: '≤ 2 per video · −12 dB', budgetZh: '每条 ≤ 2 次 · −12 dB' },

  /* --- A · punctuation / hype / fail / tension / info --- */
  { id: 'vine-boom', tier: 'A', cat: 'punct', catZh: '标点', name: 'Vine boom', nameZh: '低音爆',
    when: 'The single funniest frame of a clip — usually a freeze-frame on a stupid death.',
    whenZh: '整段里最好笑的那一帧，通常是"离谱死法"的定格。',
    where: 'Freeze 2–4 frames after the impact, zoom 115%, boom on the freeze. One per clip, never two in a row.',
    whereZh: '命中后 2–4 帧定格 + 放大 115%，定格那一刻砸下去。一个片段一次，绝不连放。',
    budget: '≤ 4 per video · −6 dB', budgetZh: '每条 ≤ 4 次 · −6 dB' },
  { id: 'impact-hit', tier: 'A', cat: 'transition', catZh: '转场', name: 'Impact hit', nameZh: '电影级重击',
    when: 'Cold-open slam and chapter titles — your "act break".',
    whenZh: '冷开场那一记重击，以及章节标题——相当于"幕间"。',
    where: 'On the title card with a 2-frame white flash. Max twice per video or it stops meaning anything.',
    whereZh: '压在标题卡上，配 2 帧白闪。每条最多两次，否则失去意义。',
    budget: '≤ 2 per video · −6 dB', budgetZh: '每条 ≤ 2 次 · −6 dB' },
  { id: 'whoosh', tier: 'A', cat: 'transition', catZh: '转场', name: 'Whoosh', nameZh: '呼啸转场',
    when: 'Every chapter change: lobby → match, match → the numbers, one topic → the next.',
    whenZh: '每次换章节：大厅 → 对局、对局 → 数字段、一个话题 → 下一个。',
    where: 'Center it on the cut: 0.35 s before, 0.35 s after. It hides the seam.',
    whereZh: '以切点为中心：前 0.35 秒起、后 0.35 秒落。作用是藏接缝。',
    budget: 'as many as chapters · −12 dB', budgetZh: '有几个章节用几次 · −12 dB' },
  { id: 'record-scratch', tier: 'A', cat: 'turn', catZh: '转折', name: 'Record scratch', nameZh: '唱片急停',
    when: 'The moment a plan dies: you were winning the trade and then you were not.',
    whenZh: '计划崩掉那一秒：本来在赢这个交换，然后就不赢了。',
    where: 'Hard-cut to the mistake, or freeze your face-cam mid-sentence. Also a strong cold-open device.',
    whereZh: '硬切到失误画面，或把摄像头定格在话说到一半。也很适合做冷开场。',
    budget: '≤ 3 per video · −8 dB', budgetZh: '每条 ≤ 3 次 · −8 dB' },
  { id: 'dramatic-sting', tier: 'A', cat: 'punct', catZh: '标点', name: 'Dramatic sting', nameZh: '戏剧重音',
    when: 'Over-dramatizing a tiny decision: which gun to bring, reading a patch note.',
    whenZh: '把很小的决定演成大事：选哪把枪、念一条更新公告。',
    where: 'The third hit lands exactly when the item or stat appears on screen.',
    whereZh: '第三下重音必须正好压在物品/数据出现那一帧。',
    budget: '≤ 2 per video · −8 dB', budgetZh: '每条 ≤ 2 次 · −8 dB' },
  { id: 'metal-pipe', tier: 'A', cat: 'absurd', catZh: '抽象', name: 'Metal pipe', nameZh: '金属管掉落',
    when: 'Something happened that has no explanation: a glitch, a physics fail, an impossible shot.',
    whenZh: '完全无法解释的事：穿模、物理鬼畜、不可能命中的一枪。',
    where: 'Do NOT explain it. Drop the pipe, say nothing, cut away within 1.5 s.',
    whereZh: '不要解释。扔下管子、一句话别说、1.5 秒内切走。',
    budget: '1 per video · −9 dB', budgetZh: '每条 1 次 · −9 dB' },
  { id: 'airhorn', tier: 'A', cat: 'hype', catZh: '爆点', name: 'Airhorn', nameZh: '气喇叭',
    when: 'A win you earned on camera: tournament victory, rank-up, a 1v3 you closed.',
    whenZh: '镜头前真赢下来的东西：锦标赛获胜、上段、真收掉的 1v3。',
    where: 'First frame of the kill-cam or victory banner. Nothing else for 0.6 s around it.',
    whereZh: '击杀回放/胜利结算的第一帧。前后 0.6 秒别叠任何其他音效。',
    budget: '1–2 per video · −6 dB', budgetZh: '每条 1–2 次 · −6 dB' },
  { id: 'crowd-cheer', tier: 'A', cat: 'hype', catZh: '爆点', name: 'Crowd cheer', nameZh: '观众欢呼',
    when: 'The biggest single moment of the video, and only that one.',
    whenZh: '整条视频最大的那一个瞬间，只用在那一处。',
    where: 'Layer UNDER your own scream, never over it. Sidechain to your mic if you can.',
    whereZh: '垫在你自己的喊声下面，绝不盖过去。能做侧链就联动麦克风。',
    budget: '1 per video · −11 dB (45%)', budgetZh: '每条 1 次 · −11 dB（45%）' },
  { id: 'crowd-gasp', tier: 'A', cat: 'tension', catZh: '紧张', name: 'Crowd gasp', nameZh: '观众倒吸气',
    when: 'The half-second where the viewer understands something bad is coming before you do.',
    whenZh: '观众比你先意识到"要出事"的那半秒。',
    where: 'On the freeze of the realization, then immediately cut to the consequence.',
    whereZh: '压在"意识到"的定格上，然后立刻切到后果。',
    budget: '≤ 2 per video · −11 dB', budgetZh: '每条 ≤ 2 次 · −11 dB' },
  { id: 'crowd-aww', tier: 'A', cat: 'fail', catZh: '翻车', name: 'Crowd aww', nameZh: '观众叹息',
    when: 'The near miss: the 1 HP kill that got away, second place, a loss by one match.',
    whenZh: '差一点：残血反杀没成、第二名、差一场。',
    where: 'Over the slow-motion replay, right after your "NO!" — it makes the reaction feel shared.',
    whereZh: '盖在慢放上，紧跟你的 "NO!" 之后——让反应显得有人陪。',
    budget: '≤ 2 per video · −11 dB', budgetZh: '每条 ≤ 2 次 · −11 dB' },
  { id: 'sad-trombone', tier: 'A', cat: 'fail', catZh: '翻车', name: 'Sad trombone', nameZh: '悲伤长号',
    when: 'A slow, embarrassing failure — not a fast one. Whiffed shots, a win with 0 kills.',
    whenZh: '"慢慢地、丢脸地"失败，不是瞬间暴毙。打空一整梭、赢了但 0 杀。',
    where: 'Over a 60%-speed replay, no commentary, let it run 2 s. Silence is the joke.',
    whereZh: '盖在 60% 慢放上，这段时间别说话，让它响满 2 秒。',
    budget: '≤ 1 per video · −9 dB', budgetZh: '每条 ≤ 1 次 · −9 dB' },
  { id: 'error-buzzer', tier: 'A', cat: 'fail', catZh: '翻车', name: 'Error buzzer', nameZh: '错误蜂鸣',
    when: 'A clear wrong decision that you state as wrong: "that was the wrong gun."',
    whenZh: '明确的错误决定，并且你自己承认："这枪选错了。"',
    where: 'After you admit the mistake — never before. Buzzer first reads as scripted.',
    whereZh: '在你承认错误之后响，绝不要在前面。先响再承认会显得像剧本。',
    budget: '≤ 3 per video · −9 dB', budgetZh: '每条 ≤ 3 次 · −9 dB' },
  { id: 'heartbeat', tier: 'A', cat: 'tension', catZh: '紧张', name: 'Heartbeat', nameZh: '心跳',
    when: 'The clutch window: last circle, 1v2, low HP, timer under 10 seconds.',
    whenZh: '关键局面：最后一个圈、1v2、残血、倒计时不到 10 秒。',
    where: 'Duck game audio −6 dB, run 4–8 s, then CUT it dead at the first gunshot.',
    whereZh: '游戏音量压 −6 dB，铺 4–8 秒，然后在第一枪响那一帧硬切掉。',
    budget: '1–2 per video · −9 dB', budgetZh: '每条 1–2 次 · −9 dB' },
  { id: 'timer-beep', tier: 'A', cat: 'tension', catZh: '紧张', name: 'Timer beeps', nameZh: '倒计时哔',
    when: 'Tournament circle closing, last 10 seconds, a loading bar.',
    whenZh: '锦标赛缩圈、最后 10 秒、读条。',
    where: 'Sync the last long beep to the exact frame the fight starts.',
    whereZh: '最后那声长哔必须对齐开打那一帧。',
    budget: '≤ 2 per video · −12 dB', budgetZh: '每条 ≤ 2 次 · −12 dB' },
  { id: 'crickets', tier: 'A', cat: 'fail', catZh: '翻车', name: 'Crickets', nameZh: '蟋蟀冷场',
    when: 'A joke that landed on nobody, or a teammate who did absolutely nothing.',
    whenZh: '一个没人接的梗，或者一个全程没做事的队友。',
    where: 'Hold 1.5–2.5 s with no talking. Talk over crickets and you killed the joke.',
    whereZh: '留 1.5–2.5 秒完全不说话。盖着蟋蟀说话，笑点就没了。',
    budget: '≤ 2 per video · −13 dB', budgetZh: '每条 ≤ 2 次 · −13 dB' },
  { id: 'ding', tier: 'A', cat: 'info', catZh: '信息点', name: 'Bright ding', nameZh: '清脆叮',
    when: 'A fact lands: an ELO number, a rule, "so here is the thing".',
    whenZh: '一个知识点出现：ELO 数字、规则、"重点来了"。',
    where: 'On the frame the number or text pops in. It is a highlighter, not a firework.',
    whereZh: '压在数字/文字弹出那一帧。它是荧光笔，不是烟花。',
    budget: '≤ 6 per video · −18 dB', budgetZh: '每条 ≤ 6 次 · −18 dB' },
  { id: 'coin-blip', tier: 'A', cat: 'info', catZh: '信息点', name: 'Coin blip', nameZh: '金币音',
    when: 'Pony coins, loot, a rank tick — any counter going up.',
    whenZh: '小马币、掉落、段位跳动——任何数字往上走。',
    where: 'Once per counter change. If it changes 5× fast, blip only first and last.',
    whereZh: '每次变化响一次。连续跳 5 次就只给第一次和最后一次。',
    budget: '≤ 8 per video · −18 dB', budgetZh: '每条 ≤ 8 次 · −18 dB' },
  { id: 'pop', tier: 'A', cat: 'info', catZh: '信息点', name: 'Pop', nameZh: '啵',
    when: 'Zoom punches, subtitle pops, meme images flashing on screen for 0.4 s.',
    whenZh: '缩放打击感、字幕弹出、只闪 0.4 秒的表情包图片。',
    where: 'On the first frame of the pop. Two pops closer than 0.8 s sound like a mistake.',
    whereZh: '压在弹出第一帧。两个 pop 间隔小于 0.8 秒会像失误。',
    budget: 'unlimited, never back-to-back · −18 dB', budgetZh: '不限，但绝不背靠背 · −18 dB' },
  { id: 'ui-tick', tier: 'A', cat: 'info', catZh: '信息点', name: 'UI tick', nameZh: '界面轻响',
    when: 'Lower thirds, stat lines typing in, ladder rows scrolling.',
    whenZh: '下三分之一字幕、逐字打出的数据行、排行榜滚动。',
    where: 'One per text line, never per word. It should be felt, not heard.',
    whereZh: '每行文字一次，绝不每个字一次。应该"感觉到"，不该"听到"。',
    budget: 'unlimited · −24 dB', budgetZh: '不限 · −24 dB' },
];

/* ------------------------------------------------------------------ */
/* run                                                                 */
/* ------------------------------------------------------------------ */

function writeWav(file, samples) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  fs.writeFileSync(file, buf);
  return buf.length;
}
const rms = (s) => Math.sqrt(s.reduce((a, v) => a + v * v, 0) / Math.max(1, s.length));
const camel = (id) => id.replace(/-(\w)/g, (_, c) => c.toUpperCase());

const rows = [];
for (const entry of LIBRARY) {
  const fn = SYNTHS[camel(entry.id)];
  if (!fn) throw new Error(`no synth registered for "${entry.id}"`);
  reseed(0x5eed + entry.id.length * 7919);
  const samples = fn();
  const bytes = CHECK_ONLY ? 44 + samples.length * 2 : writeWav(path.join(OUT_DIR, `${entry.id}.wav`), samples);
  rows.push({ id: entry.id, tier: entry.tier, dur: (samples.length / SR).toFixed(2), kb: Math.round(bytes / 1024), rms: (20 * Math.log10(Math.max(rms(samples), 1e-9))).toFixed(1) });
}

const total = rows.reduce((a, r) => a + r.kb, 0);
console.log(`sfx → public/sfx  (${rows.length} clips, ${(total / 1024).toFixed(1)} MB, ${SR} Hz mono 16-bit)`);
console.table(rows);

if (!CHECK_ONLY) {
  const voices = fs.existsSync(VOICE_DIR)
    ? fs.readdirSync(VOICE_DIR).filter((f) => /\.(wav|mp3|ogg|m4a)$/i.test(f)).sort()
    : [];
  const manifest = {
    generated: new Date().toISOString(),
    sampleRate: SR,
    counts: { sfx: LIBRARY.length, voice: voices.length },
    sfx: LIBRARY.map((e) => {
      const row = rows.find((r) => r.id === e.id) || {};
      return { ...e, file: `sfx/${e.id}.wav`, dur: Number(row.dur || 0), kb: row.kb || 0 };
    }),
    voice: voices.map((f) => ({ file: `sfx/voice/${f}`, id: f.replace(/\.[a-z0-9]+$/i, '') })),
  };
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  console.log(`synth library → public/synth.json  (${LIBRARY.length} sfx, ${voices.length} voice lines)`);
}
