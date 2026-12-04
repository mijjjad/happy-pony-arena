// Procedural PBR texture foundry. Every material is generated at boot from a seed:
// albedo + roughness + normal maps, all seamless-tiling, all grimy and rough.
import * as THREE from 'three';
import { mulberry32, RNG, hash2, clamp, lerp, smoothstep } from '../core/rng.js';

const TEX_CACHE = new Map();

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function texFrom(c, { repeat = 1, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// ---- seamless periodic value noise -------------------------------------
function pnoise(x, y, period, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (n) => ((n % period) + period) % period;
  const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}
// fbm on a tiling domain; freq must divide period for continuity
function pfbm(x, y, period, seed, oct = 4, gain = 0.5) {
  let amp = 1, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * pnoise(x * f % period, y * f % period, period * f, seed + i * 77);
    norm += amp; amp *= gain; f *= 2;
  }
  return sum / norm;
}

function imageDataFill(w, h, fn) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const [r, g, b, a = 255] = fn(x, y);
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = a;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// height (0..1) canvas -> normal map canvas
function heightToNormal(heightCanvas, strength = 2.0) {
  const w = heightCanvas.width, h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const H = (x, y) => {
    x = (x + w) % w; y = (y + h) % h;
    return src[(y * w + x) * 4] / 255;
  };
  return imageDataFill(w, h, (x, y) => {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
    const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const nz = 1.0;
    const len = Math.sqrt(dx * dx + dy * dy + nz * nz);
    return [
      Math.round(((-dx / len) * 0.5 + 0.5) * 255),
      Math.round(((dy / len) * 0.5 + 0.5) * 255),
      Math.round(((nz / len) * 0.5 + 0.5) * 255),
      255,
    ];
  });
}

// roughness canvas from a grayscale fn (low ROUGH = shiny; we keep everything matte)
function roughFrom(w, h, fn) {
  return imageDataFill(w, h, (x, y) => { const v = Math.round(clamp(fn(x, y), 0, 1) * 255); return [v, v, v, 255]; });
}

// draw with 9x wrap so features stay seamless
function wrapDraw(ctx, w, h, fn) {
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    ctx.save();
    ctx.translate(ox * w, oy * h);
    fn(ctx);
    ctx.restore();
  }
}

function stains(ctx, rng, w, h, n, dark = 'rgba(20,16,10,', alphaMax = 0.35, rMax = 0.25) {
  for (let i = 0; i < n; i++) {
    const x = rng.next() * w, y = rng.next() * h, r = rng.range(0.03, rMax) * w;
    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    const a = rng.range(0.05, alphaMax);
    g.addColorStop(0, dark + a + ')');
    g.addColorStop(0.7, dark + a * 0.35 + ')');
    g.addColorStop(1, dark + '0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
}

function cracks(ctx, rng, w, h, n, color = 'rgba(15,12,9,0.8)', width = 1.2) {
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    let x = rng.next() * w, y = rng.next() * h;
    let ang = rng.next() * Math.PI * 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = width * rng.range(0.5, 1.6);
    ctx.beginPath(); ctx.moveTo(x, y);
    const steps = rng.int(6, 22);
    for (let s = 0; s < steps; s++) {
      ang += rng.gauss(0, 0.5);
      const len = rng.range(2, 9);
      x += Math.cos(ang) * len; y += Math.sin(ang) * len;
      ctx.lineTo(x, y);
      if (rng.chance(0.12)) { // branch
        ctx.save();
        ctx.strokeStyle = color.replace(/[\d.]+\)$/, (width * 0.5) + ')');
        const bx = x, by = y, ba = ang + rng.gauss(0, 0.9);
        ctx.moveTo(bx, by);
        for (let k = 0; k < 5; k++) ctx.lineTo(bx + Math.cos(ba) * k * 3, by + Math.sin(ba) * k * 3);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.stroke();
  }
}

function speckle(ctx, rng, w, h, n, colors, rMin = 0.5, rMax = 2.5, alpha = 1) {
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = alpha * rng.range(0.3, 1);
    ctx.fillStyle = rng.pick(colors);
    const r = rng.range(rMin, rMax);
    ctx.beginPath();
    ctx.ellipse(rng.next() * w, rng.next() * h, r, r * rng.range(0.5, 1), rng.next() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------------
// Concrete / asphalt / dirt
// ------------------------------------------------------------------------
// Roughness that actually varies. A constant roughness map is the single most
// common reason procedural PBR looks like plastic: every pixel responds the
// same way to light, so the surface degenerates to flat lambert shading no
// matter how good the albedo and normal maps are.
function weatheredRough(seed, size, { base = 0.94, spread = 0.09, wet = 0.22, wetFreq = 0.55, patches = 0.14 } = {}) {
  return roughFrom(size, size, (x, y) => {
    const u = x / size, v = y / size;
    const n = pfbm(u * 6, v * 6, 6, seed, 4);
    const blotch = pfbm(u * wetFreq, v * wetFreq, 4, seed + 71, 3);
    const grain = hash2(x, y, seed + 91);
    let r = base + (n - 0.5) * spread * 2;
    r -= smoothstep(0.46, 0.26, blotch) * wet;
    r += (grain - 0.5) * 0.06;
    r -= smoothstep(0.68, 0.86, pfbm(u * 2.2, v * 2.2, 3, seed + 131, 2)) * patches;
    return clamp(r, 0.5, 1.0);
  });
}

function genAsphalt(seed = 11, size = 512) {
  const rng = new RNG(seed);
  const albedo = imageDataFill(size, size, (x, y) => {
    const u = x / size * 8, v = y / size * 8;
    const n = pfbm(u, v, 8, seed, 5);
    const grain = hash2(x, y, seed + 3);
    const patch = pfbm(u * 0.5, v * 0.5, 4, seed + 9, 3);
    let base = 52 + n * 26 + (grain - 0.5) * 22;
    if (patch < 0.34) base -= 14; // tar patches
    return [base * 0.98, base, base * 1.02, 255];
  });
  const ctx = albedo.getContext('2d');
  ctx.globalAlpha = 0.5;
  speckle(ctx, rng, size, size, 2600, ['#8b8b83', '#3c3c38', '#6f6f68', '#22221f'], 0.4, 1.6);
  ctx.globalAlpha = 1;
  cracks(ctx, rng, size, size, 9, 'rgba(10,10,10,0.85)', 1.1);
  stains(ctx, rng, size, size, 8, 'rgba(12,10,8,', 0.4, 0.2);
  // faded oil drips
  ctx.globalAlpha = 0.18;
  speckle(ctx, rng, size, size, 60, ['#0a0a08'], 2, 7);
  ctx.globalAlpha = 1;

  const height = imageDataFill(size, size, (x, y) => {
    const u = x / size * 8, v = y / size * 8;
    const n = pfbm(u, v, 8, seed, 5);
    const grain = hash2(x, y, seed + 3);
    const g = clamp(0.45 + n * 0.3 + (grain - 0.5) * 0.5, 0, 1);
    return [g * 255, g * 255, g * 255, 255];
  });
  const rough = roughFrom(size, size, (x, y) => {
    const n = pfbm(x / size * 8, y / size * 8, 8, seed + 40, 3);
    return 0.78 + n * 0.2;
  });
  return { map: albedo, normalMap: heightToNormal(height, 1.6), roughnessMap: rough };
}

function genConcrete(seed = 21, size = 512, tint = [150, 143, 130]) {
  const rng = new RNG(seed);
  const albedo = imageDataFill(size, size, (x, y) => {
    const u = x / size * 6, v = y / size * 6;
    const n = pfbm(u, v, 6, seed, 4);
    const grain = hash2(x, y, seed + 2);
    const streak = pfbm(u * 0.4, v * 3, 6, seed + 5, 3); // vertical water streaks
    let m = 0.75 + n * 0.3 + (grain - 0.5) * 0.12;
    m *= 1 - clamp((streak - 0.55) * 1.4, 0, 0.3);
    return [tint[0] * m, tint[1] * m, tint[2] * m, 255];
  });
  const ctx = albedo.getContext('2d');
  stains(ctx, rng, size, size, 12, 'rgba(30,26,18,', 0.3, 0.3);
  cracks(ctx, rng, size, size, 7, 'rgba(22,18,14,0.55)', 1.0);
  speckle(ctx, rng, size, size, 900, ['#5b554a', '#c9c1ae', '#8d8574'], 0.4, 1.4, 0.5);
  const height = imageDataFill(size, size, (x, y) => {
    const u = x / size * 6, v = y / size * 6;
    const n = pfbm(u, v, 6, seed, 4);
    const grain = hash2(x, y, seed + 2);
    const g = clamp(0.5 + n * 0.25 + (grain - 0.5) * 0.4 - (hash2(x, y, seed + 8) > 0.996 ? 0.35 : 0), 0, 1);
    return [g * 255, g * 255, g * 255, 255];
  });
  const rough = roughFrom(size, size, (x, y) => 0.85 + pfbm(x / size * 5, y / size * 5, 5, seed + 3, 3) * 0.12);
  return { map: albedo, normalMap: heightToNormal(height, 1.8), roughnessMap: rough };
}

function genDirt(seed = 31, size = 512) {
  const rng = new RNG(seed);
  const albedo = imageDataFill(size, size, (x, y) => {
    const u = x / size * 7, v = y / size * 7;
    const n = pfbm(u, v, 7, seed, 5);
    const n2 = pfbm(u * 2.2, v * 2.2, 14, seed + 4, 3);
    const grain = hash2(x, y, seed + 7);
    const dry = pfbm(u * 0.6, v * 0.6, 4, seed + 13, 3);
    let r = 96 + n * 42 + (grain - 0.5) * 26, g = 82 + n * 30 + (grain - 0.5) * 22, b = 62 + n * 22 + (grain - 0.5) * 18;
    // dry-dead grass flecks
    if (n2 > 0.62) { const d = (n2 - 0.62) * 2.2; r += 28 * d; g += 32 * d; b += 6 * d; }
    if (dry < 0.36) { r += 12; g += 6; b -= 2; }
    return [r, g, b, 255];
  });
  const ctx = albedo.getContext('2d');
  speckle(ctx, rng, size, size, 1400, ['#4e4234', '#8a7a5e', '#6b5c44', '#3a3226'], 0.5, 2.4, 0.7);
  stains(ctx, rng, size, size, 10, 'rgba(30,24,14,', 0.28, 0.24);
  const height = imageDataFill(size, size, (x, y) => {
    const u = x / size * 7, v = y / size * 7;
    const n = pfbm(u, v, 7, seed, 5);
    const grain = hash2(x, y, seed + 7);
    const pebble = hash2(x >> 1, y >> 1, seed + 11);
    const g = clamp(0.4 + n * 0.3 + (grain - 0.5) * 0.5 + (pebble > 0.985 ? 0.3 : 0), 0, 1);
    return [g * 255, g * 255, g * 255, 255];
  });
  // Variable roughness is what actually separates dirt from plastic. Damp
  // hollows sit near 0.72, dry dust and grit up at 0.98.
  const rough = roughFrom(size, size, (x, y) => {
    const u = x / size * 7, v = y / size * 7;
    const n = pfbm(u, v, 7, seed, 5);
    const wet = pfbm(u * 0.7, v * 0.7, 5, seed + 31, 3);
    const grit = hash2(x, y, seed + 17);
    let r = 0.96 - n * 0.10;
    r -= smoothstep(0.42, 0.28, wet) * 0.20;
    r += (grit - 0.5) * 0.10;
    return clamp(r, 0.55, 1);
  });
  return { map: albedo, normalMap: heightToNormal(height, 2.4), roughnessMap: rough };
}

function genGravel(seed = 41, size = 512) {
  const rng = new RNG(seed);
  const albedo = imageDataFill(size, size, (x, y) => {
    const grain = hash2(x, y, seed);
    const n = pfbm(x / size * 10, y / size * 10, 10, seed + 2, 3);
    const base = 78 + n * 36 + (grain - 0.5) * 40;
    return [base, base * 0.98, base * 0.92, 255];
  });
  const ctx = albedo.getContext('2d');
  // individual stones
  for (let i = 0; i < 420; i++) {
    const x = rng.next() * size, y = rng.next() * size, r = rng.range(1.5, 5.5);
    const g = rng.range(70, 150);
    ctx.fillStyle = `rgb(${g},${g * 0.97},${g * 0.9})`;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * rng.range(0.6, 1), rng.next() * 3, 0, Math.PI * 2); ctx.fill();
  }
  stains(ctx, rng, size, size, 6, 'rgba(24,20,14,', 0.3, 0.25);
  const height = imageDataFill(size, size, (x, y) => {
    const grain = hash2(x >> 1, y >> 1, seed);
    const n = pfbm(x / size * 10, y / size * 10, 10, seed + 2, 3);
    const g = clamp(0.35 + n * 0.3 + (grain - 0.5) * 0.6, 0, 1);
    return [g * 255, g * 255, g * 255, 255];
  });
  return { map: albedo, normalMap: heightToNormal(height, 3.0), roughnessMap: weatheredRough(seed, size, { base: 0.95, spread: 0.06, wet: 0.16, wetFreq: 0.5, patches: 0.08 }) };
}

// ------------------------------------------------------------------------
// Walls: plaster, brick, wood, corrugated, concrete block
// ------------------------------------------------------------------------
function genPlaster(seed = 51, size = 512, tint = [158, 152, 138]) {
  const rng = new RNG(seed);
  const albedo = imageDataFill(size, size, (x, y) => {
    const u = x / size * 5, v = y / size * 5;
    const n = pfbm(u, v, 5, seed, 4);
    const grain = hash2(x, y, seed + 1);
    const damp = pfbm(u * 0.5, v * 0.5, 5, seed + 6, 3);
    let m = 0.72 + n * 0.34 + (grain - 0.5) * 0.08;
    let r = tint[0] * m, g = tint[1] * m, b = tint[2] * m;
    if (damp < 0.4) { r *= 0.82; g *= 0.84; b *= 0.8; }
    return [r, g, b, 255];
  });
  const ctx = albedo.getContext('2d');
  // Peeling paint flaking off to reveal brick and grey render underneath.
  // Kept low-contrast and *vertical* — big round orange blobs read as autumn
  // leaves stuck on the wall, which is the fastest way to break believability.
  for (let i = 0; i < 16; i++) {
    const x = rng.next() * size, y = rng.next() * size;
    const w = rng.range(14, 54), h = rng.range(26, 96);
    const dark = i % 3 === 0;
    wrapDraw(ctx, size, size, (c) => {
      c.fillStyle = dark ? 'rgba(92,74,62,0.30)' : 'rgba(112,102,92,0.22)';
      c.beginPath();
      // ragged vertical flake: many small steps, no smooth polygon
      let px = x, py = y - h / 2;
      c.moveTo(px, py);
      for (let p = 0; p < 9; p++) {
        px += rng.range(-1, 1) * w * 0.42;
        py += h / 9 * rng.range(0.6, 1.4);
        c.lineTo(px, py);
      }
      for (let p = 0; p < 4; p++) {
        px += w * 0.42;
        py -= h / 4 * rng.range(0.3, 0.8);
        c.lineTo(px, py);
      }
      c.closePath(); c.fill();
    });
    // brick course showing through the flake
    if (dark) {
      wrapDraw(ctx, size, size, (c) => {
        c.fillStyle = 'rgba(120,84,66,0.35)';
        c.fillRect(x - w * 0.16, y - h * 0.06, w * 0.30, h * 0.34);
      });
    }
  }
  cracks(ctx, rng, size, size, 8, 'rgba(40,32,24,0.5)', 0.9);
  stains(ctx, rng, size, size, 14, 'rgba(36,28,16,', 0.3, 0.35);
  // rain streaks from top
  ctx.globalAlpha = 0.12;
  for (let i = 0; i < 40; i++) {
    const x = rng.next() * size, w = rng.range(1, 5), h = rng.range(40, 220);
    const g = ctx.createLinearGradient(x, 0, x, h);
    g.addColorStop(0, 'rgba(30,25,18,1)'); g.addColorStop(1, 'rgba(30,25,18,0)');
    ctx.fillStyle = g; ctx.fillRect(x, 0, w, h);
  }
  ctx.globalAlpha = 1;
  const height = imageDataFill(size, size, (x, y) => {
    const u = x / size * 5, v = y / size * 5;
    const n = pfbm(u, v, 5, seed, 4);
    const grain = hash2(x, y, seed + 1);
    const g = clamp(0.5 + n * 0.2 + (grain - 0.5) * 0.25, 0, 1);
    return [g * 255, g * 255, g * 255, 255];
  });
  return { map: albedo, normalMap: heightToNormal(height, 1.2), roughnessMap: weatheredRough(seed, size, { base: 0.93, spread: 0.08, wet: 0.14, wetFreq: 0.7, patches: 0.10 }) };
}

function genBrick(seed = 61, size = 512) {
  const rng = new RNG(seed);
  const w = size, h = size;
  const albedo = canvas(w, h);
  const ctx = albedo.getContext('2d');
  ctx.fillStyle = '#6e675c'; ctx.fillRect(0, 0, w, h); // mortar
  const rows = 12, bh = h / rows, bw = w / 6;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * bw * 0.5;
    for (let b = -1; b < 7; b++) {
      const x = b * bw + off + 3, y = r * bh + 3;
      const v = rng.range(0.55, 1.0);
      const hue = rng.range(-8, 10);
      const cr = 128 * v + hue, cg = 62 * v + hue * 0.4, cb = 48 * v;
      ctx.fillStyle = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
      ctx.fillRect(x, y, bw - 6, bh - 6);
      // per-brick grime
      ctx.fillStyle = `rgba(30,20,14,${rng.range(0, 0.28)})`;
      ctx.fillRect(x, y, bw - 6, bh - 6);
      if (rng.chance(0.3)) { ctx.fillStyle = 'rgba(150,120,90,0.14)'; ctx.fillRect(x, y, bw - 6, 4); }
    }
  }
  stains(ctx, rng, w, h, 12, 'rgba(26,20,12,', 0.35, 0.3);
  speckle(ctx, rng, w, h, 500, ['#3a2c22', '#8a6a52', '#2a211a'], 0.4, 1.6, 0.4);
  // height
  const height = imageDataFill(w, h, (x, y) => {
    const r = Math.floor(y / bh), off = (r % 2) * bw * 0.5;
    const bx = (x - off + bw * 2) % bw;
    const by = y % bh;
    const isBrick = bx > 3 && bx < bw - 3 && by > 3 && by < bh - 3;
    const grain = hash2(x, y, seed + 5);
    const g = isBrick ? 0.72 + grain * 0.24 : 0.3 + grain * 0.15;
    return [g * 255, g * 255, g * 255, 255];
  });
  return { map: albedo, normalMap: heightToNormal(height, 3.2), roughnessMap: roughFrom(w, h, () => 0.96) };
}

function genWood(seed = 71, size = 512, tone = [98, 76, 52]) {
  const rng = new RNG(seed);
  const albedo = imageDataFill(size, size, (x, y) => {
    const plank = Math.floor(x / (size / 5));
    const seedP = seed + plank * 13;
    const grain = pfbm(x / size * 3 + plank * 7, y / size * 42, 42, seedP, 4);
    const knot = Math.abs(pfbm(x / size * 6, y / size * 6, 6, seedP + 3, 3) - 0.5);
    let m = 0.6 + grain * 0.55;
    if (knot < 0.04) m *= 0.7;
    const edge = Math.min(x % (size / 5), size / 5 - (x % (size / 5)));
    if (edge < 3) m *= 0.55;
    return [tone[0] * m, tone[1] * m, tone[2] * m, 255];
  });
  const ctx = albedo.getContext('2d');
  stains(ctx, rng, size, size, 10, 'rgba(28,20,12,', 0.35, 0.3);
  cracks(ctx, rng, size, size, 5, 'rgba(30,22,14,0.5)', 0.8);
  // nail heads
  for (let i = 0; i < 24; i++) {
    const x = rng.next() * size, y = rng.next() * size;
    ctx.fillStyle = 'rgba(40,34,28,0.85)';
    ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
  }
  const height = imageDataFill(size, size, (x, y) => {
    const plank = Math.floor(x / (size / 5));
    const seedP = seed + plank * 13;
    const grain = pfbm(x / size * 3 + plank * 7, y / size * 42, 42, seedP, 4);
    const edge = Math.min(x % (size / 5), size / 5 - (x % (size / 5)));
    let g = 0.55 + grain * 0.3;
    if (edge < 3) g = 0.25;
    return [g * 255, g * 255, g * 255, 255];
  });
  return { map: albedo, normalMap: heightToNormal(height, 2.2), roughnessMap: weatheredRough(seed, size, { base: 0.90, spread: 0.10, wet: 0.16, wetFreq: 0.8, patches: 0.12 }) };
}

function genCorrugated(seed = 81, size = 512) {
  const rng = new RNG(seed);
  const albedo = imageDataFill(size, size, (x, y) => {
    const stripe = Math.sin(x / size * Math.PI * 2 * 14) * 0.5 + 0.5;
    const n = pfbm(x / size * 6, y / size * 6, 6, seed, 4);
    const rust = pfbm(x / size * 3.5, y / size * 3.5, 3, seed + 9, 4);
    const g = 120 + stripe * 34 + n * 30;
    let r = g * 0.94, gg = g * 0.9, b = g * 0.84;
    if (rust > 0.52) {
      const t = clamp((rust - 0.52) * 3, 0, 1);
      r = lerp(r, 118 + n * 50, t); gg = lerp(gg, 66 + n * 22, t); b = lerp(b, 38 + n * 10, t);
    }
    return [r, gg, b, 255];
  });
  const ctx = albedo.getContext('2d');
  stains(ctx, rng, size, size, 14, 'rgba(40,22,10,', 0.35, 0.35);
  // rust drip stains
  ctx.globalAlpha = 0.2;
  for (let i = 0; i < 26; i++) {
    const x = rng.next() * size, hh = rng.range(20, 160);
    const g = ctx.createLinearGradient(x, 0, x, hh);
    g.addColorStop(0, 'rgba(96,50,20,1)'); g.addColorStop(1, 'rgba(96,50,20,0)');
    ctx.fillStyle = g; ctx.fillRect(x, 0, rng.range(1, 4), hh);
  }
  ctx.globalAlpha = 1;
  const height = imageDataFill(size, size, (x, y) => {
    const stripe = Math.sin(x / size * Math.PI * 2 * 14) * 0.5 + 0.5;
    const n = pfbm(x / size * 6, y / size * 6, 6, seed, 4);
    const g = clamp(0.25 + stripe * 0.6 + (n - 0.5) * 0.2, 0, 1);
    return [g * 255, g * 255, g * 255, 255];
  });
  return { map: albedo, normalMap: heightToNormal(height, 3.4), roughnessMap: roughFrom(size, size, (x, y) => 0.62 + pfbm(x / size * 4, y / size * 4, 4, seed + 2, 3) * 0.3) };
}

function genBark(seed = 91, size = 512) {
  const rng = new RNG(seed);
  // vertical fissures -> wrap in x with 8 wraps
  const albedo = imageDataFill(size, size, (x, y) => {
    const u = x / size * 6, v = y / size * 2;
    const fis = pfbm(u * 2, v, 12, seed, 4);
    const n = pfbm(u, v, 6, seed + 3, 4);
    const grain = hash2(x, y, seed + 6);
    let m = 0.45 + n * 0.35 + (grain - 0.5) * 0.1;
    if (fis < 0.42) m *= 0.45; // fissures
    const moss = pfbm(u * 1.5 + 3, v * 0.8, 9, seed + 11, 3);
    let r = 108 * m, g = 92 * m, b = 74 * m;
    if (moss > 0.62) { g += (moss - 0.62) * 90; b += (moss - 0.62) * 22; }
    return [r, g, b, 255];
  });
  const ctx = albedo.getContext('2d');
  speckle(ctx, rng, size, size, 1000, ['#3a3026', '#6a5844', '#231c14'], 0.4, 1.8, 0.4);
  const height = imageDataFill(size, size, (x, y) => {
    const u = x / size * 6, v = y / size * 2;
    const fis = pfbm(u * 2, v, 12, seed, 4);
    const n = pfbm(u, v, 6, seed + 3, 4);
    const grain = hash2(x, y, seed + 6);
    let g = 0.5 + n * 0.25 + (grain - 0.5) * 0.2;
    if (fis < 0.42) g *= 0.35;
    return [g * 255, g * 255, g * 255, 255];
  });
  return { map: albedo, normalMap: heightToNormal(height, 4.2), roughnessMap: weatheredRough(seed, size, { base: 0.96, spread: 0.07, wet: 0.10, wetFreq: 0.6, patches: 0.06 }) };
}

function genTileFloor(seed = 101, size = 512) {
  const rng = new RNG(seed);
  const albedo = canvas(size, size);
  const ctx = albedo.getContext('2d');
  ctx.fillStyle = '#4a453c'; ctx.fillRect(0, 0, size, size);
  const n = 8, s = size / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = rng.range(0.6, 1);
    ctx.fillStyle = `rgb(${122 * v},${114 * v},${100 * v})`;
    ctx.fillRect(x * s + 1.5, y * s + 1.5, s - 3, s - 3);
    if (rng.chance(0.18)) { ctx.fillStyle = 'rgba(30,26,20,0.5)'; ctx.fillRect(x * s + 1.5, y * s + 1.5, s - 3, s - 3); }
  }
  stains(ctx, rng, size, size, 16, 'rgba(24,20,14,', 0.4, 0.4);
  cracks(ctx, rng, size, size, 10, 'rgba(20,16,12,0.55)', 1);
  const height = imageDataFill(size, size, (x, y) => {
    const gx = x % s, gy = y % s;
    const isGrout = gx < 2 || gy < 2 || gx > s - 2 || gy > s - 2;
    const grain = hash2(x, y, seed);
    const g = isGrout ? 0.25 : 0.6 + grain * 0.2;
    return [g * 255, g * 255, g * 255, 255];
  });
  return { map: albedo, normalMap: heightToNormal(height, 2.6), roughnessMap: roughFrom(size, size, (x, y) => 0.55 + hash2(x, y, seed + 2) * 0.25) };
}

// ------------------------------------------------------------------------
// Alpha / decal / sprite textures
// ------------------------------------------------------------------------
function genBloodDecal(seed = 111, size = 256) {
  const rng = new RNG(seed);
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2, cy = size / 2;
  // pool
  const g = ctx.createRadialGradient(cx, cy, 6, cx, cy, size * 0.40);
  g.addColorStop(0, 'rgba(72,6,6,0.92)');
  g.addColorStop(0.65, 'rgba(52,4,4,0.8)');
  g.addColorStop(1, 'rgba(30,2,2,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const a = i / 40 * Math.PI * 2;
    const r = size * (0.26 + 0.11 * Math.sin(a * 3 + 1.2) + rng.range(-0.02, 0.02));
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.82;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  // splatter
  for (let i = 0; i < 80; i++) {
    const a = rng.next() * Math.PI * 2, d = rng.range(size * 0.15, size * 0.46);
    const r = rng.range(0.8, 5.5) * (1 - d / size);
    ctx.fillStyle = `rgba(${rng.int(40, 80)},4,4,${rng.range(0.5, 0.95)})`;
    ctx.beginPath(); ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.85, r, r * rng.range(0.5, 1), a, 0, Math.PI * 2); ctx.fill();
  }
  // drag smears
  ctx.globalAlpha = 0.35;
  for (let i = 0; i < 5; i++) {
    const a = rng.next() * Math.PI * 2;
    ctx.strokeStyle = 'rgba(48,4,4,0.6)';
    ctx.lineWidth = rng.range(4, 12); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * size * 0.4, cy + Math.sin(a) * size * 0.4); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return c;
}

function genChainlink(seed = 121, size = 256) {
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(150,150,140,0.95)';
  ctx.lineWidth = 2.2;
  const n = 8, s = size / n;
  for (let i = -n; i < n * 2; i++) {
    ctx.beginPath(); ctx.moveTo(i * s, 0); ctx.lineTo(i * s + size, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i * s, size); ctx.lineTo(i * s + size, 0); ctx.stroke();
  }
  // rust dots
  const rng = new RNG(seed);
  for (let i = 0; i < 300; i++) {
    ctx.fillStyle = `rgba(${rng.int(90, 130)},${rng.int(45, 70)},20,${rng.range(0.2, 0.6)})`;
    ctx.fillRect(rng.next() * size, rng.next() * size, 2, 2);
  }
  return c;
}

function genSmoke(seed = 131, size = 128) {
  const rng = new RNG(seed);
  return imageDataFill(size, size, (x, y) => {
    const dx = (x - size / 2) / (size / 2), dy = (y - size / 2) / (size / 2);
    const d = Math.sqrt(dx * dx + dy * dy);
    const n = pnoise(x / size * 4, y / size * 4, 4, seed);
    const a = clamp((1 - d) * 1.2 - 0.2, 0, 1) * (0.5 + n * 0.5);
    return [235, 235, 230, Math.round(a * 255)];
  });
}

function genGlow(size = 128) {
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,250,235,1)');
  g.addColorStop(0.25, 'rgba(255,240,200,0.55)');
  g.addColorStop(1, 'rgba(255,230,180,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  return c;
}

function genWindowGlass(seed = 141, size = 256) {
  const rng = new RNG(seed);
  return imageDataFill(size, size, (x, y) => {
    const n = pfbm(x / size * 5, y / size * 5, 5, seed, 4);
    const dirt = pfbm(x / size * 2, y / size * 2, 2, seed + 5, 3);
    const a = 0.55 + n * 0.2;
    let r = 38 + n * 30, g = 46 + n * 30, b = 52 + n * 36;
    // stains
    const s = clamp((dirt - 0.55) * 2, 0, 1);
    r = lerp(r, 24, s); g = lerp(g, 22, s); b = lerp(b, 18, s);
    return [r, g, b, Math.round(a * 255)];
  });
}

// ------------------------------------------------------------------------
// Public factory
// ------------------------------------------------------------------------
const RECIPES = {
  asphalt: () => genAsphalt(11),
  concrete: () => genConcrete(21),
  concreteRed: () => genConcrete(27, 512, [140, 120, 112]),
  dirt: () => genDirt(31),
  gravel: () => genGravel(41),
  plaster: () => genPlaster(51),
  // Muted, sun-bleached wall colours. Saturated tints were reading as painted
  // camo once the vertex grime multiplied on top of them.
  plasterBlue: () => genPlaster(53, 512, [124, 132, 128]),
  plasterRose: () => genPlaster(57, 512, [148, 132, 120]),
  brick: () => genBrick(61),
  wood: () => genWood(71),
  woodDark: () => genWood(73, 512, [70, 54, 40]),
  corrugated: () => genCorrugated(81),
  bark: () => genBark(91),
  tile: () => genTileFloor(101),
  blood: () => genBloodDecal(111),
  chainlink: () => genChainlink(121),
  smoke: () => genSmoke(131),
  glow: () => genGlow(128),
  glass: () => genWindowGlass(141),
};

export function getTextureSet(name) {
  if (TEX_CACHE.has(name)) return TEX_CACHE.get(name);
  const recipe = RECIPES[name];
  if (!recipe) throw new Error('Unknown texture ' + name);
  const raw = recipe();
  const set = {};
  if (raw.map !== undefined) {
    set.map = texFrom(raw.map);
    if (raw.normalMap) set.normalMap = texFrom(raw.normalMap, { srgb: false });
    if (raw.roughnessMap) set.roughnessMap = texFrom(raw.roughnessMap, { srgb: false });
  } else {
    set.map = texFrom(raw);
  }
  set.canvas = raw;
  TEX_CACHE.set(name, set);
  return set;
}

export { genBloodDecal, genSmoke, genGlow };
