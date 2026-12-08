import * as THREE from 'three';
import type { BattleMood } from '../data/threeKingdoms.ts';
import { heightToNormalTexture } from './humanMaterials.ts';

import pavingUrl from '../assets/textures/paving.jpg';
import pavingNormUrl from '../assets/textures/paving-normal.jpg';
import pavingRoughUrl from '../assets/textures/paving-roughness.jpg';
import plasterUrl from '../assets/textures/plaster.jpg';
import plasterNormUrl from '../assets/textures/plaster-normal.jpg';
import plasterRoughUrl from '../assets/textures/plaster-roughness.jpg';
import roofUrl from '../assets/textures/roof.jpg';
import roofNormUrl from '../assets/textures/roof-normal.jpg';
import roofRoughUrl from '../assets/textures/roof-roughness.jpg';
import woodUrl from '../assets/textures/wood.jpg';
import woodNormUrl from '../assets/textures/wood-normal.jpg';
import woodRoughUrl from '../assets/textures/wood-roughness.jpg';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function loadRepeatTex(url: string, rx: number, ry: number, srgb: boolean): THREE.Texture {
  const tex = new THREE.TextureLoader().load(url);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface PBRSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Han Dynasty iron/bronze lamellar armor texture set (汉代札甲):
 * Overlapping rows of rectangular metal lamellae with leather/crimson lacing knots,
 * brushed chamfer wear on plate bottoms, dark oxide in seams, hammered micro-pitting.
 */
function buildLamellarTextures(opts: {
  plateRgb: [number, number, number];
  laceRgb: [number, number, number];
  scale?: 'rect' | 'fish' | 'band_mail';
  seed?: number;
}): PBRSet {
  const S = 512;
  const rnd = seededRand(opts.seed ?? 1091);
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);

  const [pr, pg, pb] = opts.plateRgb;
  const [lr, lg, lb] = opts.laceRgb;

  ax.fillStyle = `rgb(${Math.max(8, pr * 0.25)},${Math.max(8, pg * 0.24)},${Math.max(8, pb * 0.24)})`;
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#181818';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#d8d8d8';
  rx.fillRect(0, 0, S, S);

  const mode = opts.scale ?? 'rect';

  if (mode === 'rect') {
    const rows = 10;
    const cols = 16;
    const rh = S / rows;
    const cw = S / cols;
    for (let r = 0; r < rows; r++) {
      const stagger = (r % 2) * (cw * 0.35);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + stagger;
        const y = r * rh;
        const v = 0.86 + rnd() * 0.28;
        const ox = rnd() > 0.72 ? 14 : 0; // occasional rust warmth
        const rr = Math.min(255, Math.round(pr * v + ox));
        const gg = Math.min(255, Math.round(pg * v + ox * 0.45));
        const bb = Math.min(255, Math.round(pb * v));

        const g = ax.createLinearGradient(x, y, x, y + rh - 2);
        g.addColorStop(0, `rgb(${Math.round(rr * 0.56)},${Math.round(gg * 0.56)},${Math.round(bb * 0.58)})`);
        g.addColorStop(0.28, `rgb(${rr},${gg},${bb})`);
        g.addColorStop(0.84, `rgb(${Math.min(255, Math.round(rr * 1.18))},${Math.min(255, Math.round(gg * 1.18))},${Math.min(255, Math.round(bb * 1.2))})`);
        g.addColorStop(1, `rgb(${Math.min(255, Math.round(rr * 1.32))},${Math.min(255, Math.round(gg * 1.3))},${Math.min(255, Math.round(bb * 1.28))})`);

        ax.fillStyle = g;
        ax.beginPath();
        ax.roundRect(x + 1.5, y + 1.5, cw - 3, rh - 3.5, 4);
        ax.fill();

        // Dark overlap groove under each plate
        ax.fillStyle = 'rgba(8,6,5,0.68)';
        ax.fillRect(x, y + rh - 2.6, cw, 2.8);

        // Height bevel
        const hg = hx.createLinearGradient(x, y, x, y + rh);
        hg.addColorStop(0, '#444');
        hg.addColorStop(0.2, '#b0b0b0');
        hg.addColorStop(0.82, '#ececec');
        hg.addColorStop(1, '#121212');
        hx.fillStyle = hg;
        hx.beginPath();
        hx.roundRect(x + 1.5, y + 1.5, cw - 3, rh - 3.5, 4);
        hx.fill();

        // Roughness: polished edge, matte crevice/oxide
        const roughBase = Math.round(82 + rnd() * 58 + (ox > 0 ? 45 : 0));
        rx.fillStyle = `rgb(${roughBase},${roughBase},${roughBase})`;
        rx.fillRect(x + 2, y + 2, cw - 4, rh - 5);
        rx.fillStyle = 'rgb(52,52,52)';
        rx.fillRect(x + 2, y + rh - 6, cw - 4, 2.5);

        // Twin silk lacing cords across upper-middle of each plate
        const ly = y + rh * 0.42;
        ax.fillStyle = `rgb(${lr},${lg},${lb})`;
        ax.fillRect(x + cw * 0.24, ly - 2.4, cw * 0.16, 5.2);
        ax.fillRect(x + cw * 0.60, ly - 2.4, cw * 0.16, 5.2);
        hx.fillStyle = '#ffffff';
        hx.fillRect(x + cw * 0.24, ly - 2.4, cw * 0.16, 5.2);
        hx.fillRect(x + cw * 0.60, ly - 2.4, cw * 0.16, 5.2);
        rx.fillStyle = '#e5e5e5';
        rx.fillRect(x + cw * 0.24, ly - 2.4, cw * 0.16, 5.2);
        rx.fillRect(x + cw * 0.60, ly - 2.4, cw * 0.16, 5.2);

        // Horizontal suspension lace line
        ax.fillStyle = `rgba(${lr},${lg},${lb},0.85)`;
        ax.fillRect(x + 1, y + rh * 0.14, cw - 2, 2.6);
      }
    }
  } else if (mode === 'fish') {
    const rows = 14;
    const cols = 14;
    const rh = S / rows;
    const cw = S / cols;
    for (let r = -1; r <= rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const cx = c * cw + off;
        const cy = r * rh;
        const v = 0.88 + rnd() * 0.24;
        const rr = Math.min(255, Math.round(pr * v));
        const gg = Math.min(255, Math.round(pg * v));
        const bb = Math.min(255, Math.round(pb * v));

        const g = ax.createRadialGradient(cx, cy + rh * 0.45, 2, cx, cy + rh * 0.4, cw * 0.65);
        g.addColorStop(0, `rgb(${Math.min(255, rr + 34)},${Math.min(255, gg + 36)},${Math.min(255, bb + 38)})`);
        g.addColorStop(0.7, `rgb(${rr},${gg},${bb})`);
        g.addColorStop(1, `rgb(${Math.round(rr * 0.42)},${Math.round(gg * 0.44)},${Math.round(bb * 0.48)})`);
        ax.fillStyle = g;
        ax.beginPath();
        ax.moveTo(cx - cw * 0.52, cy);
        ax.lineTo(cx + cw * 0.52, cy);
        ax.quadraticCurveTo(cx + cw * 0.52, cy + rh * 1.15, cx, cy + rh * 1.28);
        ax.quadraticCurveTo(cx - cw * 0.52, cy + rh * 1.15, cx - cw * 0.52, cy);
        ax.closePath();
        ax.fill();
        ax.strokeStyle = 'rgba(12,14,18,0.62)';
        ax.lineWidth = 2;
        ax.stroke();

        // Central embossed rib on each scale
        ax.strokeStyle = `rgba(255,255,255,0.22)`;
        ax.lineWidth = 1.4;
        ax.beginPath();
        ax.moveTo(cx, cy + 3);
        ax.lineTo(cx, cy + rh * 1.05);
        ax.stroke();

        const hg = hx.createRadialGradient(cx, cy + rh * 0.5, 1, cx, cy + rh * 0.5, cw * 0.62);
        hg.addColorStop(0, '#f5f5f5');
        hg.addColorStop(0.75, '#999999');
        hg.addColorStop(1, '#181818');
        hx.fillStyle = hg;
        hx.beginPath();
        hx.moveTo(cx - cw * 0.5, cy);
        hx.lineTo(cx + cw * 0.5, cy);
        hx.quadraticCurveTo(cx + cw * 0.5, cy + rh * 1.12, cx, cy + rh * 1.24);
        hx.quadraticCurveTo(cx - cw * 0.5, cy + rh * 1.12, cx - cw * 0.5, cy);
        hx.closePath();
        hx.fill();

        const rVal = Math.round(58 + rnd() * 44);
        rx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
        rx.fillRect(cx - cw * 0.45, cy, cw * 0.9, rh);
      }
    }
  } else {
    // Lu Bu's broad brushed steel horizontal plates + chainmail rings (板链甲)
    const rows = 8;
    const rh = S / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      // Chainmail inter-strip at bottom 22% of row
      for (let mx = 0; mx < S; mx += 11) {
        ax.strokeStyle = `rgba(${Math.round(pr * 0.65)},${Math.round(pg * 0.65)},${Math.round(pb * 0.68)},0.9)`;
        ax.lineWidth = 2.2;
        ax.beginPath();
        ax.arc(mx + (r % 2) * 5, y + rh * 0.88, 4.6, 0, Math.PI * 2);
        ax.stroke();
        hx.strokeStyle = '#c8c8c8';
        hx.lineWidth = 2.2;
        hx.beginPath();
        hx.arc(mx + (r % 2) * 5, y + rh * 0.88, 4.6, 0, Math.PI * 2);
        hx.stroke();
      }
      // Broad steel plates
      const cols = 4;
      const cw = S / cols;
      for (let c = 0; c < cols; c++) {
        const x = c * cw;
        const v = 0.88 + rnd() * 0.24;
        const g = ax.createLinearGradient(x, y, x, y + rh * 0.78);
        g.addColorStop(0, `rgb(${Math.round(pr * 0.55 * v)},${Math.round(pg * 0.56 * v)},${Math.round(pb * 0.58 * v)})`);
        g.addColorStop(0.35, `rgb(${Math.min(255, Math.round(pr * 1.14 * v))},${Math.min(255, Math.round(pg * 1.12 * v))},${Math.min(255, Math.round(pb * 1.1 * v))})`);
        g.addColorStop(0.92, `rgb(${Math.min(255, Math.round(pr * 1.25 * v))},${Math.min(255, Math.round(pg * 1.2 * v))},${Math.min(255, Math.round(pb * 1.15 * v))})`);
        g.addColorStop(1, `rgb(${Math.round(pr * 0.4)},${Math.round(pg * 0.4)},${Math.round(pb * 0.4)})`);
        ax.fillStyle = g;
        ax.fillRect(x + 2, y + 2, cw - 4, rh * 0.74);

        // Gold/crimson rivet trim along edge
        ax.fillStyle = `rgb(${lr},${lg},${lb})`;
        for (let k = 0; k < 4; k++) {
          const rxp = x + 16 + k * ((cw - 32) / 3);
          ax.beginPath();
          ax.arc(rxp, y + rh * 0.63, 3.0, 0, Math.PI * 2);
          ax.fill();
          hx.fillStyle = '#ffffff';
          hx.beginPath();
          hx.arc(rxp, y + rh * 0.63, 3.2, 0, Math.PI * 2);
          hx.fill();
        }
        const hg = hx.createLinearGradient(x, y, x, y + rh * 0.74);
        hg.addColorStop(0, '#555');
        hg.addColorStop(0.4, '#e5e5e5');
        hg.addColorStop(0.9, '#f0f0f0');
        hg.addColorStop(1, '#1a1a1a');
        hx.fillStyle = hg;
        hx.fillRect(x + 2, y + 2, cw - 4, rh * 0.74);
        const rv = Math.round(52 + rnd() * 44);
        rx.fillStyle = `rgb(${rv},${rv},${rv})`;
        rx.fillRect(x + 2, y + 2, cw - 4, rh * 0.74);
      }
    }
  }

  // Universal battle scratches & hammered micro-pitting across ALL armor (anti-Lego!)
  for (let i = 0; i < 650; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const len = 6 + rnd() * 28;
    const a = (rnd() - 0.5) * 1.8;
    const bright = rnd() > 0.45;
    ax.strokeStyle = bright ? 'rgba(235,240,248,0.16)' : 'rgba(18,14,12,0.22)';
    ax.lineWidth = 0.7 + rnd() * 1.0;
    ax.beginPath();
    ax.moveTo(x, y);
    ax.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ax.stroke();
    hx.strokeStyle = bright ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.25)';
    hx.beginPath();
    hx.moveTo(x, y);
    hx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    hx.stroke();
  }

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = heightToNormalTexture(hc, 2.8);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  return { map, normalMap, roughnessMap };
}

/**
 * Woven Han Dynasty silk brocade with embroidered cloud-scroll motif (云气纹蜀锦)
 * and weathered battle dirt/wrinkles so robes feel like heavy cloth, never plastic.
 */
function buildBrocadeTextures(hex: string, trimHex: string, seed = 404): PBRSet {
  const S = 512;
  const rnd = seededRand(seed);
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);

  const c = new THREE.Color(hex);
  const t = new THREE.Color(trimHex);
  const br = Math.round(c.r * 255);
  const bg = Math.round(c.g * 255);
  const bb = Math.round(c.b * 255);
  const tr = Math.round(t.r * 255);
  const tg = Math.round(t.g * 255);
  const tb = Math.round(t.b * 255);

  ax.fillStyle = `rgb(${br},${bg},${bb})`;
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#cfcfcf';
  rx.fillRect(0, 0, S, S);

  // Subtle fabric fold shadows
  for (let i = 0; i < 42; i++) {
    const x = rnd() * S;
    const w = 14 + rnd() * 44;
    const g = ax.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, rnd() > 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(255,248,232,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ax.fillStyle = g;
    ax.fillRect(x, 0, w, S);
    const hg = hx.createLinearGradient(x, 0, x + w, 0);
    hg.addColorStop(0, 'rgba(128,128,128,0)');
    hg.addColorStop(0.5, rnd() > 0.5 ? 'rgba(82,82,82,0.45)' : 'rgba(178,178,178,0.45)');
    hg.addColorStop(1, 'rgba(128,128,128,0)');
    hx.fillStyle = hg;
    hx.fillRect(x, 0, w, S);
  }

  // Fine cross-thread silk weave
  for (let i = 0; i < S; i += 3) {
    ax.fillStyle = i % 6 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
    ax.fillRect(0, i, S, 1);
    ax.fillRect(i, 0, 1, S);
    hx.fillStyle = i % 6 === 0 ? 'rgba(170,170,170,0.35)' : 'rgba(90,90,90,0.35)';
    hx.fillRect(0, i, S, 1);
    hx.fillRect(i, 0, 1, S);
  }

  // Han cloud-scroll embroidery spirals (云气纹)
  ax.strokeStyle = `rgba(${tr},${tg},${tb},0.28)`;
  ax.lineWidth = 2.4;
  hx.strokeStyle = 'rgba(235,235,235,0.48)';
  hx.lineWidth = 2.6;
  rx.strokeStyle = 'rgba(120,120,120,0.55)';
  rx.lineWidth = 2.4;

  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const cx = (col + (row % 2) * 0.5) * 128 + 32;
      const cy = row * 128 + 64;
      for (const ctx of [ax, hx, rx]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 18, 0.2, Math.PI * 1.55);
        ctx.arc(cx - 10, cy + 4, 11, Math.PI * 0.5, Math.PI * 1.9);
        ctx.moveTo(cx + 12, cy - 10);
        ctx.bezierCurveTo(cx + 38, cy - 28, cx + 52, cy + 16, cx + 24, cy + 18);
        ctx.stroke();
      }
    }
  }

  // Subtle dusty/weathered mottling
  for (let i = 0; i < 65; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const rad = 16 + rnd() * 52;
    const dg = ax.createRadialGradient(x, y, 0, x, y, rad);
    dg.addColorStop(0, 'rgba(92,74,52,0.13)');
    dg.addColorStop(1, 'rgba(92,74,52,0)');
    ax.fillStyle = dg;
    ax.beginPath();
    ax.arc(x, y, rad, 0, Math.PI * 2);
    ax.fill();
  }

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = heightToNormalTexture(hc, 1.5);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  return { map, normalMap, roughnessMap };
}

/** Aged patinated bronze (汉代鎏金青铜) with hammered pitting & subtle dark recesses */
function buildBronzeTextures(hex = '#b88f46'): PBRSet {
  const S = 256;
  const rnd = seededRand(887);
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);
  const c = new THREE.Color(hex);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);

  ax.fillStyle = `rgb(${r},${g},${b})`;
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#6c6c6c';
  rx.fillRect(0, 0, S, S);

  for (let i = 0; i < 420; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const rad = 2 + rnd() * 14;
    const dark = rnd() > 0.45;
    const gr = ax.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, dark ? 'rgba(38,32,20,0.34)' : 'rgba(255,232,168,0.22)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    ax.fillStyle = gr;
    ax.beginPath();
    ax.arc(x, y, rad, 0, Math.PI * 2);
    ax.fill();

    hx.fillStyle = dark ? 'rgba(60,60,60,0.35)' : 'rgba(205,205,205,0.35)';
    hx.beginPath();
    hx.arc(x, y, rad * 0.65, 0, Math.PI * 2);
    hx.fill();

    rx.fillStyle = dark ? 'rgba(175,175,175,0.4)' : 'rgba(55,55,55,0.35)';
    rx.beginPath();
    rx.arc(x, y, rad * 0.7, 0, Math.PI * 2);
    rx.fill();
  }
  // Subtle patina specks
  for (let i = 0; i < 70; i++) {
    ax.fillStyle = 'rgba(58,92,76,0.16)';
    ax.beginPath();
    ax.arc(rnd() * S, rnd() * S, 1.5 + rnd() * 5, 0, Math.PI * 2);
    ax.fill();
  }

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(hc, 2.0);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  return { map, normalMap, roughnessMap };
}

/** Deeply stratified loess / sandstone canyon cliff rock (虎牢关黄土砂岩峭壁) */
function buildCliffTextures(warmOchre: boolean): PBRSet {
  const S = 512;
  const rnd = seededRand(warmOchre ? 3031 : 7071);
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);

  ax.fillStyle = warmOchre ? '#7c5c3e' : '#585c5e';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#e8e8e8';
  rx.fillRect(0, 0, S, S);

  // Horizontal sedimentary strata bands
  let y = 0;
  while (y < S) {
    const h = 6 + rnd() * 26;
    const tone = 0.68 + rnd() * 0.56;
    const cr = Math.min(255, Math.round((warmOchre ? 132 : 90) * tone + (rnd() - 0.5) * 18));
    const cg = Math.min(255, Math.round((warmOchre ? 96 : 92) * tone + (rnd() - 0.5) * 14));
    const cb = Math.min(255, Math.round((warmOchre ? 62 : 88) * tone + (rnd() - 0.5) * 12));
    ax.fillStyle = `rgb(${cr},${cg},${cb})`;
    ax.fillRect(0, y, S, h);

    // Undulating shelf ledge shadow
    ax.fillStyle = `rgba(22,15,10,${0.25 + rnd() * 0.35})`;
    ax.fillRect(0, y + h - 2.5, S, 3);

    const hv = Math.round(98 + rnd() * 68);
    hx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hx.fillRect(0, y, S, h);
    hx.fillStyle = '#484848';
    hx.fillRect(0, y + h - 2.5, S, 3);
    y += h;
  }

  // Vertical rain-erosion gullies & fissures
  for (let i = 0; i < 160; i++) {
    let fx = rnd() * S;
    let fy = rnd() * S;
    ax.strokeStyle = rnd() > 0.35 ? 'rgba(26,18,12,0.34)' : 'rgba(182,148,108,0.18)';
    ax.lineWidth = 1 + rnd() * 3.5;
    hx.strokeStyle = 'rgba(16,16,16,0.52)';
    hx.lineWidth = 1.5 + rnd() * 3;
    ax.beginPath();
    hx.beginPath();
    ax.moveTo(fx, fy);
    hx.moveTo(fx, fy);
    for (let s = 0; s < 6; s++) {
      fx += (rnd() - 0.5) * 14;
      fy += 12 + rnd() * 24;
      ax.lineTo(fx, fy);
      hx.lineTo(fx, fy);
    }
    ax.stroke();
    hx.stroke();
  }

  // Granular mineral speckle & dry moss ledges
  for (let i = 0; i < 4200; i++) {
    const px = rnd() * S;
    const py = rnd() * S;
    const b = rnd() > 0.5;
    ax.fillStyle = b ? 'rgba(210,180,140,0.14)' : 'rgba(22,16,12,0.18)';
    ax.fillRect(px, py, 2 + rnd() * 3, 2);
    hx.fillStyle = b ? 'rgba(240,240,240,0.22)' : 'rgba(30,30,30,0.24)';
    hx.fillRect(px, py, 2, 2);
  }
  for (let i = 0; i < 38; i++) {
    const mx = rnd() * S;
    const my = rnd() * S;
    const mg = ax.createRadialGradient(mx, my, 0, mx, my, 12 + rnd() * 34);
    mg.addColorStop(0, 'rgba(66,78,44,0.32)');
    mg.addColorStop(1, 'rgba(66,78,44,0)');
    ax.fillStyle = mg;
    ax.fillRect(mx - 40, my - 40, 80, 80);
  }

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = heightToNormalTexture(hc, 1.55);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  return { map, normalMap, roughnessMap };
}

/** Battleground layered clay / matted turf / moss / snow / storm mud / gravel PBR ground (1024×1024 seamless-tiled!) */
function buildGroundTextures(mood: BattleMood): PBRSet {
  const S = 1024;
  const seedMap: Record<BattleMood, number> = {
    dusk_pass: 501,
    misty_dawn: 502,
    ember_camp: 503,
    snow_pass: 504,
    river_dawn: 505,
    storm_siege: 506,
  };
  const rnd = seededRand(seedMap[mood]);
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);

  // Seamless helper: wraps strokes near tile border onto opposite side so repeat shows zero seam!
  const drawWrappedDisc = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    rad: number,
    fill: string | CanvasGradient
  ) => {
    const offsetsX = x - rad < 0 ? [0, S] : x + rad > S ? [0, -S] : [0];
    const offsetsY = y - rad < 0 ? [0, S] : y + rad > S ? [0, -S] : [0];
    ctx.fillStyle = fill;
    for (const ox of offsetsX) {
      for (const oy of offsetsY) {
        if (ox === 0 && oy === 0) {
          ctx.beginPath();
          ctx.arc(x, y, rad, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.save();
          ctx.translate(ox, oy);
          ctx.beginPath();
          ctx.arc(x, y, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  };

  const baseMap: Record<BattleMood, string> = {
    dusk_pass: '#5d472f',
    misty_dawn: '#3e5928', // deep verdant Changban meadow base — zero bald mud!
    ember_camp: '#403429',
    snow_pass: '#aab6c2',
    river_dawn: '#3f5034',
    storm_siege: '#2d3439',
  };
  ax.fillStyle = baseMap[mood];
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#787878';
  hx.fillRect(0, 0, S, S);
  // High matte base roughness to eliminate flat plastic sheen!
  rx.fillStyle = mood === 'storm_siege' ? '#c6c6c6' : mood === 'snow_pass' ? '#dcdcdc' : '#f0f0f0';
  rx.fillRect(0, 0, S, S);

  // 1. Broad multi-layer soil / matted turf / moss / ash / snow-drift / mud blotches (with synced height & roughness!)
  for (let i = 0; i < 340; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const rad = 26 + rnd() * 125;
    const pick = rnd();
    const g = ax.createRadialGradient(x, y, 0, x, y, rad);
    let roughShade = 242;
    let hShade = 128;

    if (mood === 'dusk_pass') {
      if (pick < 0.36) {
        g.addColorStop(0, 'rgba(84,78,42,0.44)'); // matted autumn turf carpet!
        roughShade = 250;
        hShade = 152;
      } else if (pick < 0.68) {
        g.addColorStop(0, 'rgba(130,94,58,0.38)'); // dry ochre loess dust
        roughShade = 244;
        hShade = 138;
      } else {
        g.addColorStop(0, 'rgba(54,40,25,0.46)'); // deep root loam shadow
        roughShade = 224;
        hShade = 96;
      }
    } else if (mood === 'misty_dawn') {
      if (pick < 0.56) {
        g.addColorStop(0, 'rgba(66,104,42,0.58)'); // lush emerald Changban meadow carpet
        roughShade = 248;
        hShade = 160;
      } else if (pick < 0.88) {
        g.addColorStop(0, 'rgba(104,132,58,0.44)'); // sunlit spring clover & young sedge
        roughShade = 244;
        hShade = 148;
      } else {
        g.addColorStop(0, 'rgba(46,72,30,0.52)'); // deep dewy moss shade under tall grass
        roughShade = 236;
        hShade = 114;
      }
    } else if (mood === 'river_dawn') {
      if (pick < 0.48) {
        g.addColorStop(0, 'rgba(62,92,48,0.50)'); // lush riverside turf
        roughShade = 246;
        hShade = 156;
      } else if (pick < 0.78) {
        g.addColorStop(0, 'rgba(98,114,66,0.36)'); // reed-bank grass mat
        roughShade = 240;
        hShade = 144;
      } else {
        g.addColorStop(0, 'rgba(58,52,38,0.48)'); // moist alluvial silt
        roughShade = 186;
        hShade = 88;
      }
    } else if (mood === 'snow_pass') {
      if (pick < 0.46) {
        g.addColorStop(0, 'rgba(226,236,246,0.52)'); // wind-packed frost snow
        roughShade = 228;
        hShade = 166;
      } else if (pick < 0.76) {
        g.addColorStop(0, 'rgba(128,136,142,0.38)'); // frozen trampled slate soil
        roughShade = 212;
        hShade = 112;
      } else {
        g.addColorStop(0, 'rgba(84,78,66,0.40)'); // exposed dead winter tussock
        roughShade = 248;
        hShade = 94;
      }
    } else if (mood === 'storm_siege') {
      if (pick < 0.36) {
        g.addColorStop(0, 'rgba(44,62,48,0.46)'); // rain-soaked dark grass mat
        roughShade = 222;
        hShade = 148;
      } else if (pick < 0.68) {
        g.addColorStop(0, 'rgba(58,68,74,0.46)'); // wet clay
        roughShade = 156;
        hShade = 118;
      } else {
        g.addColorStop(0, 'rgba(22,26,30,0.52)'); // deep trampled rain mud puddle
        roughShade = 118;
        hShade = 74;
      }
    } else {
      // ember_camp (Guandu)
      if (pick < 0.35) {
        g.addColorStop(0, 'rgba(72,64,38,0.42)'); // scorched dry grass mat
        roughShade = 250;
        hShade = 148;
      } else if (pick < 0.68) {
        g.addColorStop(0, 'rgba(92,68,46,0.42)'); // compacted ochre soil
        roughShade = 242;
        hShade = 132;
      } else {
        g.addColorStop(0, 'rgba(26,21,18,0.52)'); // char ash patch
        roughShade = 252;
        hShade = 92;
      }
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    drawWrappedDisc(ax, x, y, rad, g);

    const hg = hx.createRadialGradient(x, y, 0, x, y, rad);
    hg.addColorStop(0, `rgba(${hShade},${hShade},${hShade},0.34)`);
    hg.addColorStop(1, 'rgba(0,0,0,0)');
    drawWrappedDisc(hx, x, y, rad, hg);

    const rg = rx.createRadialGradient(x, y, 0, x, y, rad);
    rg.addColorStop(0, `rgba(${roughShade},${roughShade},${roughShade},0.48)`);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    drawWrappedDisc(rx, x, y, rad, rg);
  }

  // 2. Subtle dried earth fissures / hoof-churned soil clods / wheel-rut micro striations
  for (let i = 0; i < 420; i++) {
    let cx = rnd() * S;
    let cy = rnd() * S;
    ax.strokeStyle =
      mood === 'snow_pass'
        ? 'rgba(110,124,138,0.22)'
        : 'rgba(28,22,15,0.28)';
    ax.lineWidth = 0.9 + rnd() * 1.4;
    hx.strokeStyle = 'rgba(42,42,42,0.42)';
    hx.lineWidth = ax.lineWidth + 0.6;
    ax.beginPath();
    hx.beginPath();
    ax.moveTo(cx, cy);
    hx.moveTo(cx, cy);
    const segs = 3 + Math.floor(rnd() * 4);
    let ang = rnd() * Math.PI * 2;
    for (let s = 0; s < segs; s++) {
      ang += (rnd() - 0.5) * 1.1;
      cx += Math.cos(ang) * (7 + rnd() * 14);
      cy += Math.sin(ang) * (7 + rnd() * 14);
      ax.lineTo(cx, cy);
      hx.lineTo(cx, cy);
    }
    ax.stroke();
    hx.stroke();
  }

  // 3. Dense crisp ground-level matted grass fibers, clover flecks, root shadows & gravel pebbles (all 6 moods!)
  for (let i = 0; i < 42000; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const roll = rnd();
    if (roll > 0.88) {
      // Tactile battlefield pebble / soil clod with AO rim & raised height normal!
      const pr = 1.2 + rnd() * 3.4;
      const pv = mood === 'snow_pass' ? 120 + Math.floor(rnd() * 80) : 52 + Math.floor(rnd() * 78);
      ax.fillStyle = 'rgba(18,14,10,0.34)';
      ax.beginPath();
      ax.arc(x + 0.8, y + 0.9, pr * 1.15, 0, Math.PI * 2);
      ax.fill();
      ax.fillStyle = `rgba(${pv + 14},${pv + 8},${pv - 2},0.62)`;
      ax.beginPath();
      ax.arc(x, y, pr, 0, Math.PI * 2);
      ax.fill();
      const hv = 195 + Math.floor(rnd() * 58);
      hx.fillStyle = `rgba(${hv},${hv},${hv},0.78)`;
      hx.beginPath();
      hx.arc(x, y, pr, 0, Math.PI * 2);
      hx.fill();
      rx.fillStyle = mood === 'storm_siege' ? 'rgba(128,128,128,0.65)' : 'rgba(198,198,198,0.45)';
      rx.beginPath();
      rx.arc(x, y, pr, 0, Math.PI * 2);
      rx.fill();
    } else {
      // Directional matted grass blades & crushed straw creating rich tactile micro-turf!
      const len = 4.5 + rnd() * 11.5;
      const ang = rnd() * Math.PI * 2;
      const ex = x + Math.cos(ang) * len;
      const ey = y + Math.sin(ang) * len;
      const bright = rnd();
      if (mood === 'misty_dawn') {
        ax.strokeStyle =
          bright > 0.35
            ? `rgba(${56 + rnd() * 56},${82 + rnd() * 54},${34 + rnd() * 26},0.46)`
            : `rgba(${32 + rnd() * 24},${46 + rnd() * 24},${20 + rnd() * 14},0.48)`;
      } else if (mood === 'river_dawn') {
        ax.strokeStyle =
          bright > 0.32
            ? `rgba(${52 + rnd() * 56},${86 + rnd() * 56},${38 + rnd() * 28},0.48)`
            : `rgba(${28 + rnd() * 22},${44 + rnd() * 22},${22 + rnd() * 14},0.48)`;
      } else if (mood === 'snow_pass') {
        ax.strokeStyle =
          bright > 0.42
            ? `rgba(${186 + rnd() * 58},${198 + rnd() * 48},${210 + rnd() * 40},0.44)`
            : `rgba(${86 + rnd() * 44},${82 + rnd() * 38},${68 + rnd() * 32},0.36)`;
      } else if (mood === 'storm_siege') {
        ax.strokeStyle =
          bright > 0.40
            ? `rgba(${42 + rnd() * 36},${58 + rnd() * 36},${44 + rnd() * 28},0.44)`
            : `rgba(${22 + rnd() * 18},${28 + rnd() * 18},${26 + rnd() * 16},0.48)`;
      } else if (mood === 'ember_camp') {
        ax.strokeStyle =
          bright > 0.42
            ? `rgba(${92 + rnd() * 48},${76 + rnd() * 38},${44 + rnd() * 24},0.40)`
            : `rgba(${34 + rnd() * 24},${26 + rnd() * 18},${18 + rnd() * 14},0.44)`;
      } else {
        // dusk_pass (Hulao): mix golden-olive dry autumn grass & dark root turf!
        ax.strokeStyle =
          bright > 0.56
            ? `rgba(${114 + rnd() * 58},${98 + rnd() * 44},${48 + rnd() * 26},0.42)`
            : bright > 0.25
              ? `rgba(${78 + rnd() * 42},${78 + rnd() * 36},${36 + rnd() * 20},0.44)`
              : `rgba(${40 + rnd() * 24},${32 + rnd() * 18},${18 + rnd() * 12},0.44)`;
      }
      ax.lineWidth = 0.9 + rnd() * 1.35;
      ax.beginPath();
      ax.moveTo(x, y);
      ax.lineTo(ex, ey);
      ax.stroke();

      const hv = bright > 0.5 ? 165 + Math.floor(rnd() * 75) : 72 + Math.floor(rnd() * 55);
      hx.strokeStyle = `rgba(${hv},${hv},${hv},0.56)`;
      hx.lineWidth = ax.lineWidth;
      hx.beginPath();
      hx.moveTo(x, y);
      hx.lineTo(ex, ey);
      hx.stroke();
    }
  }

  const REP = 54;
  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(REP, REP);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  const normalMap = heightToNormalTexture(hc, 4.2);
  normalMap.repeat.set(REP, REP);
  normalMap.anisotropy = 16;
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(REP, REP);
  roughnessMap.anisotropy = 8;
  return { map, normalMap, roughnessMap };
}

/** Deeply fissured ancient Chinese black pine / cypress bark (古松皴裂树皮) */
function buildBarkTextures(pale = false): PBRSet {
  const S = 512;
  const rnd = seededRand(pale ? 912 : 911);
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);

  ax.fillStyle = pale ? '#564d42' : '#352b22';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#1d1d1d';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#f0f0f0';
  rx.fillRect(0, 0, S, S);

  // Interlocking vertical scaly bark plates
  for (let i = 0; i < 240; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const w = 10 + rnd() * 24;
    const h = 38 + rnd() * 95;
    const v = 0.72 + rnd() * 0.56;
    const r = Math.min(255, Math.round((pale ? 114 : 74) * v + rnd() * 14));
    const g = Math.min(255, Math.round((pale ? 102 : 59) * v + rnd() * 10));
    const b = Math.min(255, Math.round((pale ? 88 : 47) * v + rnd() * 8));

    ax.fillStyle = `rgb(${r},${g},${b})`;
    ax.beginPath();
    ax.roundRect(x, y, w, h, 4);
    ax.fill();
    ax.strokeStyle = 'rgba(14,10,8,0.82)';
    ax.lineWidth = 2.4;
    ax.stroke();

    const hv = Math.round(135 + rnd() * 110);
    hx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hx.beginPath();
    hx.roundRect(x + 1, y + 1, w - 2, h - 2, 3);
    hx.fill();
    hx.strokeStyle = '#0c0c0c';
    hx.lineWidth = 3;
    hx.stroke();
  }

  // Fine vertical fibers + pale grey-green moss lichen accents
  for (let i = 0; i < 1600; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    ax.strokeStyle = rnd() > 0.5 ? 'rgba(16,12,9,0.28)' : 'rgba(145,126,106,0.14)';
    ax.lineWidth = 1;
    ax.beginPath();
    ax.moveTo(x, y);
    ax.lineTo(x + (rnd() - 0.5) * 4, y + 14 + rnd() * 28);
    ax.stroke();
  }
  for (let i = 0; i < 28; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const g = ax.createRadialGradient(x, y, 0, x, y, 8 + rnd() * 18);
    g.addColorStop(0, 'rgba(96,108,82,0.28)');
    g.addColorStop(1, 'rgba(96,108,82,0)');
    ax.fillStyle = g;
    ax.fillRect(x - 24, y - 24, 48, 48);
  }

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 4);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = heightToNormalTexture(hc, 3.8);
  normalMap.repeat.set(2, 4);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  return { map, normalMap, roughnessMap };
}

/** Weathered Han ashlar blue-grey fortress masonry (汉代关城青砖墙) */
function buildHanWallTextures(): PBRSet {
  const S = 512;
  const rnd = seededRand(190);
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);

  ax.fillStyle = '#25282c';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#181818';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#ebebeb';
  rx.fillRect(0, 0, S, S);

  const rows = 12;
  const cols = 6;
  const rh = S / rows;
  const cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + off;
      const y = r * rh;
      const t = 0.72 + rnd() * 0.48;
      const warm = rnd() > 0.65 ? 10 : 0;
      const br = Math.round(74 * t + warm);
      const bg = Math.round(78 * t + warm * 0.7);
      const bb = Math.round(84 * t);
      ax.fillStyle = `rgb(${br},${bg},${bb})`;
      ax.fillRect(x + 2, y + 2, cw - 4, rh - 4);

      // Subtle bevel edge lighting
      ax.fillStyle = 'rgba(200,208,216,0.09)';
      ax.fillRect(x + 2, y + 2, cw - 4, 3);
      ax.fillStyle = 'rgba(10,12,16,0.28)';
      ax.fillRect(x + 2, y + rh - 5, cw - 4, 3);

      const hv = Math.round(130 + rnd() * 95);
      hx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hx.fillRect(x + 2.5, y + 2.5, cw - 5, rh - 5);

      const rv = Math.round(195 + rnd() * 52);
      rx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
    }
  }

  // Vertical rain grime streaks & battle soot
  for (let i = 0; i < 60; i++) {
    const x = rnd() * S;
    const w = 6 + rnd() * 24;
    const g = ax.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, 'rgba(16,18,22,0.34)');
    g.addColorStop(0.6, 'rgba(24,26,28,0.08)');
    g.addColorStop(1, 'rgba(46,56,38,0.26)');
    ax.fillStyle = g;
    ax.fillRect(x, 0, w, S);
  }
  for (let i = 0; i < 3200; i++) {
    ax.fillStyle = rnd() > 0.5 ? 'rgba(20,22,26,0.18)' : 'rgba(165,172,180,0.12)';
    ax.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 2, 2);
  }

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normalMap = heightToNormalTexture(hc, 3.2);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  return { map, normalMap, roughnessMap };
}

/** Alpha-cutout Chinese black pine needle cluster frond (古松针簇) */
function buildPineNeedleTexture(autumnTint = false): THREE.CanvasTexture {
  const S = 256;
  const rnd = seededRand(autumnTint ? 771 : 770);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  // Sub-twigs radiating outward from center-bottom
  const hubs: Array<[number, number, number]> = [
    [S * 0.5, S * 0.58, 1.0],
    [S * 0.28, S * 0.54, 0.85],
    [S * 0.72, S * 0.54, 0.85],
    [S * 0.38, S * 0.34, 0.88],
    [S * 0.62, S * 0.34, 0.88],
    [S * 0.50, S * 0.25, 0.78],
    [S * 0.22, S * 0.38, 0.70],
    [S * 0.78, S * 0.38, 0.70],
  ];

  // Woody central twigs first
  ctx.strokeStyle = '#3b2b1d';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const [hx, hy] of hubs) {
    ctx.beginPath();
    ctx.moveTo(S * 0.5, S * 0.86);
    ctx.quadraticCurveTo(S * 0.5 + (hx - S * 0.5) * 0.4, S * 0.68, hx, hy);
    ctx.stroke();
  }

  // Dark inner occlusion needles first, then bright outer sunlit needles
  for (let pass = 0; pass < 3; pass++) {
    for (const [hx, hy, sc] of hubs) {
      const count = pass === 0 ? 44 : pass === 1 ? 52 : 36;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
        const len = (24 + rnd() * 34) * sc * (pass === 0 ? 0.78 : pass === 1 ? 1.0 : 0.92);
        const ex = hx + Math.cos(ang) * len;
        const ey = hy + Math.sin(ang) * len * 0.82 - (pass === 2 ? 4 : 0);

        const baseBright = pass === 0 ? 0.45 : pass === 1 ? 0.82 : 1.15;
        const jitter = 0.85 + rnd() * 0.3;
        const m = baseBright * jitter;
        const r = Math.min(255, Math.round((autumnTint ? 66 : 36) * m));
        const g = Math.min(255, Math.round((autumnTint ? 76 : 62) * m));
        const b = Math.min(255, Math.round((autumnTint ? 38 : 34) * m));

        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.lineWidth = pass === 0 ? 3.2 : pass === 1 ? 2.4 : 1.8;
        ctx.beginPath();
        ctx.moveTo(hx + Math.cos(ang) * 3, hy + Math.sin(ang) * 3);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** High-density multi-tone alpha-cutout wild grass tuft (512×512 with root shadow, mid-blades, straw & seed tips!) */
/**
 * Fill RGB of near-transparent pixels (preserving alpha!) with the mid-foliage color so WebGL
 * bilinear filtering & mipmaps NEVER bleed transparent black (0,0,0) dark halos onto grass/reed edges!
 * Eliminates harsh crunchy/noisy alpha-cutout shimmer on both PC and mobile screens.
 */
function bleedTransparentAlphaBg(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number
): void {
  try {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 20) {
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
      }
    }
    ctx.putImageData(img, 0, 0);
  } catch {
    // Ignore in stripped Node test canvas mocks without getImageData
  }
}

function moodFoliageBleedRgb(mood: BattleMood): [number, number, number] {
  if (mood === 'misty_dawn') return [82, 108, 56];
  if (mood === 'river_dawn') return [76, 108, 60];
  if (mood === 'snow_pass') return [134, 145, 156];
  if (mood === 'storm_siege') return [50, 72, 62];
  if (mood === 'ember_camp') return [92, 78, 48];
  return [110, 96, 52]; // dusk_pass warm steppe
}

function buildGrassTuftTexture(mood: BattleMood): THREE.CanvasTexture {
  const S = 512;
  const rnd = seededRand(612);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  const pickPalette = (dry: boolean): [string, string, string] => {
    if (mood === 'misty_dawn') {
      return dry ? ['#282918', '#6e6a3a', '#bfb46e'] : ['#182412', '#446630', '#96b862'];
    }
    if (mood === 'river_dawn') {
      return dry ? ['#262919', '#6c6f3e', '#c2bc76'] : ['#152414', '#3d6636', '#8eb668'];
    }
    if (mood === 'snow_pass') {
      return dry ? ['#35332d', '#747065', '#c8c3b8'] : ['#3d444b', '#87939e', '#ebf2fa'];
    }
    if (mood === 'storm_siege') {
      return dry ? ['#1a201b', '#3b483d', '#6e7e6e'] : ['#111c18', '#2a4239', '#5a786c'];
    }
    if (mood === 'ember_camp') {
      return dry ? ['#1d1610', '#5a472c', '#a4844c'] : ['#212014', '#585332', '#948650'];
    }
    // dusk_pass (Hulao Pass autumn steppe)
    return dry ? ['#261c10', '#7c6236', '#d2af68'] : ['#232614', '#5c6030', '#a89c52'];
  };

  // Back dark root undergrowth blades (fills gap near earth so tuft looks thick & rooted!)
  for (let i = 0; i < 32; i++) {
    const bx = 36 + rnd() * (S - 72);
    const h = S * (0.24 + rnd() * 0.34);
    const bend = (rnd() - 0.5) * 140;
    const w = 10 + rnd() * 11;
    const [c0, c1] = pickPalette(rnd() > 0.6);
    const g = ctx.createLinearGradient(bx, S, bx + bend, S - h);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.55, S);
    ctx.quadraticCurveTo(bx + bend * 0.4 - w * 0.25, S - h * 0.55, bx + bend, S - h);
    ctx.quadraticCurveTo(bx + bend * 0.4 + w * 0.25, S - h * 0.55, bx + w * 0.55, S);
    ctx.closePath();
    ctx.fill();
  }

  // Hero tapered curving wild blades (with crisp central midrib highlight!)
  const blades = 56;
  for (let i = 0; i < blades; i++) {
    const bx = 28 + rnd() * (S - 56);
    const h = S * (0.42 + rnd() * 0.55);
    const sideBias = ((bx / S) - 0.5) * 130; // fan gracefully outward from clump crown!
    const bend = sideBias + (rnd() - 0.5) * 145;
    // Slightly fuller brush-painted blades avoid sub-pixel 1px glittering shimmer on mobile OLEDs
    const w = 7.2 + rnd() * 8.8;
    const isDry = rnd() < (mood === 'dusk_pass' || mood === 'ember_camp' ? 0.58 : 0.26);
    const [c0, c1, c2] = pickPalette(isDry);
    const g = ctx.createLinearGradient(bx, S, bx + bend, S - h);
    g.addColorStop(0, c0);
    g.addColorStop(0.46, c1);
    g.addColorStop(1, c2);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.5, S);
    ctx.quadraticCurveTo(bx + bend * 0.34 - w * 0.28, S - h * 0.54, bx + bend, S - h);
    ctx.quadraticCurveTo(bx + bend * 0.34 + w * 0.28, S - h * 0.54, bx + w * 0.5, S);
    ctx.closePath();
    ctx.fill();

    // Subtle sunlit midrib vein on thicker blades
    if (w > 9.5) {
      ctx.strokeStyle = 'rgba(255,246,214,0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx, S - h * 0.12);
      ctx.quadraticCurveTo(bx + bend * 0.34, S - h * 0.54, bx + bend * 0.92, S - h * 0.92);
      ctx.stroke();
    }
  }

  // Delicate grass seed-spikelets nodding at top of selected stalks
  for (let i = 0; i < 9; i++) {
    const bx = 70 + rnd() * (S - 140);
    const h = S * (0.76 + rnd() * 0.20);
    const bend = (rnd() - 0.5) * 150;
    const tx = bx + bend;
    const ty = S - h;
    ctx.strokeStyle = mood === 'snow_pass' ? '#cbd6e0' : mood === 'storm_siege' ? '#586c62' : '#c8b472';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(bx, S);
    ctx.quadraticCurveTo(bx + bend * 0.38, S - h * 0.55, tx, ty);
    ctx.stroke();
    ctx.fillStyle = mood === 'snow_pass' ? '#f0f6fc' : mood === 'storm_siege' ? '#7c8f86' : '#e6d39c';
    for (let k = 0; k < 7; k++) {
      const f = k / 7;
      const sx = tx - bend * f * 0.22 + (k % 2 === 0 ? -4.5 : 4.5);
      const sy = ty + f * 38;
      ctx.beginPath();
      ctx.ellipse(sx, sy, 3.2, 6.2, (k % 2 === 0 ? -0.45 : 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const [br, bg, bb] = moodFoliageBleedRgb(mood);
  bleedTransparentAlphaBg(ctx, S, S, br, bg, bb);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Alpha-cutout tall arching autumn pampas / silver-grass / riverside reed plumes (芒草 · 芦苇) */
function buildTallReedTexture(mood: BattleMood): THREE.CanvasTexture {
  const W = 256;
  const H = 512;
  const rnd = seededRand(839);
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);

  const stalkCol =
    mood === 'snow_pass'
      ? ['#3c4146', '#7b848c', '#c8d2dc']
      : mood === 'storm_siege'
        ? ['#151f1b', '#34473f', '#60756c']
        : mood === 'misty_dawn' || mood === 'river_dawn'
          ? ['#1d2817', '#4e6638', '#98a662']
          : ['#261d12', '#6a5532', '#b89758'];
  const plumeCol =
    mood === 'snow_pass'
      ? 'rgba(204,218,232,0.88)'
      : mood === 'storm_siege'
        ? 'rgba(104,120,114,0.86)'
        : mood === 'ember_camp'
          ? 'rgba(168,134,86,0.86)'
          : mood === 'misty_dawn' || mood === 'river_dawn'
            ? 'rgba(190,180,142,0.86)'
            : 'rgba(194,162,108,0.88)';
  const plumeTipCol =
    mood === 'snow_pass'
      ? 'rgba(226,236,246,0.78)'
      : mood === 'storm_siege'
        ? 'rgba(126,142,136,0.72)'
        : mood === 'ember_camp'
          ? 'rgba(198,162,110,0.75)'
          : mood === 'misty_dawn' || mood === 'river_dawn'
            ? 'rgba(216,208,172,0.76)'
            : 'rgba(222,190,132,0.78)';

  // Lower leafy reed blades hugging base
  for (let i = 0; i < 16; i++) {
    const bx = 48 + rnd() * (W - 96);
    const h = H * (0.28 + rnd() * 0.36);
    const bend = ((bx / W) - 0.5) * 140 + (rnd() - 0.5) * 65;
    const w = 6 + rnd() * 6;
    const g = ctx.createLinearGradient(bx, H, bx + bend, H - h);
    g.addColorStop(0, stalkCol[0]);
    g.addColorStop(0.55, stalkCol[1]);
    g.addColorStop(1, stalkCol[2]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.5, H);
    ctx.quadraticCurveTo(bx + bend * 0.35 - w * 0.25, H - h * 0.5, bx + bend, H - h);
    ctx.quadraticCurveTo(bx + bend * 0.35 + w * 0.25, H - h * 0.5, bx + w * 0.5, H);
    ctx.closePath();
    ctx.fill();
  }

  // Tall graceful stalks topped with feathery backlit panicle plumes!
  for (let i = 0; i < 8; i++) {
    const bx = 66 + (i / 7) * (W - 132) + (rnd() - 0.5) * 16;
    const h = H * (0.66 + rnd() * 0.30);
    const arch = ((i / 7) - 0.5) * 120 + (rnd() - 0.5) * 44;
    const tx = bx + arch;
    const ty = H - h;
    const cpx = bx + arch * 0.28;
    const cpy = H - h * 0.56;

    const g = ctx.createLinearGradient(bx, H, tx, ty);
    g.addColorStop(0, stalkCol[0]);
    g.addColorStop(0.6, stalkCol[1]);
    g.addColorStop(1, stalkCol[2]);
    ctx.strokeStyle = g;
    ctx.lineWidth = 3.2 + rnd() * 1.4;
    ctx.beginPath();
    ctx.moveTo(bx, H);
    ctx.quadraticCurveTo(cpx, cpy, tx, ty);
    ctx.stroke();

    // Feathery airy plume tassels flaring gently along top 28% of stalk (fine strokes so bloom stays crisp!)
    const plumeSteps = 18;
    for (let k = 0; k < plumeSteps; k++) {
      const f = k / plumeSteps;
      ctx.strokeStyle = f > 0.45 ? plumeTipCol : plumeCol;
      const st = 0.70 + f * 0.30;
      const omt = 1 - st;
      const px = omt * omt * bx + 2 * omt * st * cpx + st * st * tx;
      const py = omt * omt * H + 2 * omt * st * cpy + st * st * ty;
      const spread = (1 - Math.abs(f - 0.40) * 1.42) * 21 + 3.5;
      for (const side of [-1, 1]) {
        ctx.lineWidth = 1.05 + (1 - f) * 0.85;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.quadraticCurveTo(
          px + side * spread * 0.55 + arch * 0.08,
          py - 7,
          px + side * spread + arch * 0.16,
          py - 12 + rnd() * 7
        );
        ctx.stroke();
      }
    }
  }

  const [rBr, rBg, rBb] = moodFoliageBleedRgb(mood);
  bleedTransparentAlphaBg(ctx, W, H, rBr, rBg, rBb);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Alpha-cutout delicate peach/plum blossom twig spray (桃花/梅花枝) */
function buildBlossomTexture(): THREE.CanvasTexture {
  const S = 256;
  const rnd = seededRand(418);
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);

  const pts: Array<[number, number]> = [];
  ctx.strokeStyle = '#3c2a21';
  ctx.lineCap = 'round';
  for (let b = 0; b < 5; b++) {
    let x = S * 0.5 + (rnd() - 0.5) * 30;
    let y = S * 0.9;
    let ang = -Math.PI * 0.5 + (b - 2) * 0.36;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      ang += (rnd() - 0.5) * 0.42;
      x += Math.cos(ang) * 34;
      y += Math.sin(ang) * 34;
      ctx.lineTo(x, y);
      if (s >= 1) pts.push([x, y]);
    }
    ctx.stroke();
  }

  // Clusters of crisp 5-petal blossoms & small olive leaves
  for (const [bx, by] of pts) {
    for (let l = 0; l < 2; l++) {
      const a = rnd() * Math.PI * 2;
      ctx.fillStyle = '#4f6236';
      ctx.save();
      ctx.translate(bx + Math.cos(a) * 10, by + Math.sin(a) * 10);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.ellipse(6, 0, 9, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    for (let f = 0; f < 4; f++) {
      const fx = bx + (rnd() - 0.5) * 34;
      const fy = by + (rnd() - 0.5) * 30;
      const rad = 6 + rnd() * 5.5;
      const blush = Math.floor(rnd() * 28);
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * Math.PI * 2 + rnd() * 0.2;
        ctx.fillStyle = `rgb(${238 - blush},${196 - blush},${198 - blush})`;
        ctx.beginPath();
        ctx.ellipse(
          fx + Math.cos(pa) * rad * 0.6,
          fy + Math.sin(pa) * rad * 0.6,
          rad * 0.55,
          rad * 0.4,
          pa,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.fillStyle = '#8e3b46';
      ctx.beginPath();
      ctx.arc(fx, fy, rad * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates an atmospheric HDR-like Three Kingdoms PMREM environment map
 * so steel weapons & bronze lamellar armor gleam realistically (never pitch black!).
 */
export function createTKBattleEnvironment(
  renderer: THREE.WebGLRenderer,
  mood: BattleMood
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const skyGeo = new THREE.SphereGeometry(40, 32, 24);
  const pos = skyGeo.attributes.position;
  const cols = new Float32Array(pos.count * 3);

  const topMap: Record<BattleMood, number> = {
    dusk_pass: 0x3b5372,
    misty_dawn: 0x708ea6,
    ember_camp: 0x262f42,
    snow_pass: 0x5c7da6,
    river_dawn: 0x588c99,
    storm_siege: 0x263547,
  };
  const midMap: Record<BattleMood, number> = {
    dusk_pass: 0xc27d48,
    misty_dawn: 0xc9d0ce,
    ember_camp: 0x8f4e2a,
    snow_pass: 0xd0dfed,
    river_dawn: 0xd4ccae,
    storm_siege: 0x5d7080,
  };
  const botMap: Record<BattleMood, number> = {
    dusk_pass: 0x4b3826,
    misty_dawn: 0x3b4232,
    ember_camp: 0x2e2118,
    snow_pass: 0x8f9dad,
    river_dawn: 0x38483c,
    storm_siege: 0x222c33,
  };
  const cTop = new THREE.Color(topMap[mood]);
  const cMid = new THREE.Color(midMap[mood]);
  const cBot = new THREE.Color(botMap[mood]);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 40;
    if (y >= 0) {
      tmp.copy(cMid).lerp(cTop, Math.pow(y, 0.55));
    } else {
      tmp.copy(cMid).lerp(cBot, Math.min(1, -y * 2.0));
    }
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  envScene.add(
    new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }))
  );

  // Blazing directional sun reflection panel (lights sword bevels crisply)
  const sunStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 18),
    new THREE.MeshBasicMaterial({
      color:
        mood === 'dusk_pass'
          ? new THREE.Color(4.8, 3.1, 1.8)
          : mood === 'misty_dawn'
            ? new THREE.Color(4.2, 4.0, 3.5)
            : new THREE.Color(4.6, 2.3, 1.1),
      side: THREE.DoubleSide,
    })
  );
  sunStrip.position.set(-22, 16, -24);
  sunStrip.lookAt(0, 0, 0);
  envScene.add(sunStrip);

  // Cool sky counter-reflection panel so camera-facing blades never turn dark
  const skyStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(28, 18),
    new THREE.MeshBasicMaterial({
      color:
        mood === 'dusk_pass'
          ? new THREE.Color(1.9, 2.3, 3.0)
          : mood === 'misty_dawn'
            ? new THREE.Color(2.4, 2.8, 3.2)
            : new THREE.Color(1.6, 1.9, 2.5),
      side: THREE.DoubleSide,
    })
  );
  skyStrip.position.set(18, 22, 22);
  skyStrip.lookAt(0, 0, 0);
  envScene.add(skyStrip);

  // Warm ground-fire rim bounce
  const fireStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 10),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 1.2, 0.55),
      side: THREE.DoubleSide,
    })
  );
  fireStrip.position.set(16, 4, -18);
  fireStrip.lookAt(0, 0, 0);
  envScene.add(fireStrip);

  const rt = pmrem.fromScene(envScene, 0.03);
  skyGeo.dispose();
  sunStrip.geometry.dispose();
  skyStrip.geometry.dispose();
  fireStrip.geometry.dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Creates a weathered Han horizontal split-tail tattered war banner (旌旗)
 * matching our Total War: Three Kingdoms Hulao Gate reference!
 * Renders crisp Chinese serif calligraphy into a high-res alpha-cutout canvas texture.
 */
export function createBannerTexture(
  glyph: string,
  bgHex: string,
  textHex = '#dfd1ad',
  stripeHex = '#9a3a2c',
  seed = 101
): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const rnd = seededRand(seed + glyph.charCodeAt(0));
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);

  // Left solid body panel (attached to flagpole at u=0)
  const bodyW = W * 0.56;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 8, bodyW, H - 16);

  // Split horizontal streamer tails on right half (like authentic Han/Total War flags!)
  const strips = 6;
  const sh = (H - 16) / strips;
  for (let i = 0; i < strips; i++) {
    const sy = 8 + i * sh + 3;
    const len = W - bodyW - rnd() * 52;
    ctx.fillStyle = i % 2 === 0 ? bgHex : stripeHex;
    ctx.beginPath();
    ctx.moveTo(bodyW - 2, sy);
    ctx.lineTo(bodyW + len, sy + sh * 0.14);
    ctx.lineTo(bodyW + len - 14 - rnd() * 16, sy + sh * 0.42);
    ctx.lineTo(bodyW + len - 4, sy + sh * 0.72);
    ctx.lineTo(bodyW - 2, sy + sh - 6);
    ctx.closePath();
    ctx.fill();
  }

  // Woven silk borders
  ctx.strokeStyle = textHex;
  ctx.globalAlpha = 0.72;
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 20, bodyW - 24, H - 40);
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 30, bodyW - 44, H - 60);
  ctx.globalAlpha = 1;

  // Fabric weave grain & dirt/soot staining
  for (let y = 8; y < H - 8; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(0, y, W, 1);
  }
  for (let i = 0; i < 45; i++) {
    const sx = rnd() * W;
    const sy = rnd() * H;
    const sr = 12 + rnd() * 44;
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
    g.addColorStop(0, 'rgba(18,12,8,0.28)');
    g.addColorStop(1, 'rgba(18,12,8,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  }

  // Bold classical calligraphic Chinese glyph
  ctx.save();
  ctx.fillStyle = textHex;
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 8;
  ctx.font = '900 132px "Noto Serif SC", "Songti SC", "STSong", "SimSun", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, bodyW * 0.5, H * 0.53);
  ctx.restore();

  // Subtle battle wear notches along tails
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 16; i++) {
    ctx.beginPath();
    ctx.arc(bodyW + 60 + rnd() * (W - bodyW - 60), 10 + rnd() * (H - 20), 2 + rnd() * 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Shared feathered radial particle texture so every PointsMaterial renders soft circular glows/flakes instead of sharp GPU squares. */
let _softParticleTex: THREE.CanvasTexture | null = null;
export function getSoftParticleSpriteTexture(): THREE.CanvasTexture {
  if (_softParticleTex) return _softParticleTex;
  const [c, ctx] = makeCanvas(64, 64);
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.86)');
  g.addColorStop(0.68, 'rgba(255,255,255,0.28)');
  g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  _softParticleTex = tex;
  return tex;
}

/** v9.9 Seamless periodic multi-wave water ripple normal & roughness pair (for animated rivers & floodwaters). */
let _waterRippleCache: { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } | null = null;
export function getWaterRippleTextures(): { normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  if (_waterRippleCache) return _waterRippleCache;
  const S = 256;
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);
  const hImg = hx.createImageData(S, S);
  const rImg = rx.createImageData(S, S);
  const TAU = Math.PI * 2;
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      // Integer harmonic frequencies guarantee 100% seamless UV-scroll wrapping!
      const w1 = Math.sin(TAU * (u * 3 + v * 2)) * 0.30;
      const w2 = Math.sin(TAU * (u * 5 - v * 4) + 1.3) * 0.22;
      const w3 = Math.sin(TAU * (u * 8 + v * 7) + 2.7) * 0.16;
      const w4 = Math.cos(TAU * (u * 13 - v * 9) + 0.6) * 0.12;
      const w5 = Math.sin(TAU * (u * 21 + v * 16) + 4.1) * 0.08;
      const w6 = Math.cos(TAU * (u * 2 + v * 11) + 2.1) * 0.12;
      const h = 0.5 + (w1 + w2 + w3 + w4 + w5 + w6) * 0.48;
      const hv = Math.max(0, Math.min(255, Math.round(h * 255)));
      // Foam crests slightly rougher, troughs mirror-glossy
      const rv = Math.max(24, Math.min(180, Math.round(42 + Math.max(0, h - 0.58) * 260)));
      const idx = (y * S + x) * 4;
      hImg.data[idx] = hImg.data[idx + 1] = hImg.data[idx + 2] = hv;
      hImg.data[idx + 3] = 255;
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  hx.putImageData(hImg, 0, 0);
  rx.putImageData(rImg, 0, 0);
  const normalMap = heightToNormalTexture(hc, 2.2);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(16, 4);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(16, 4);
  _waterRippleCache = { normalMap, roughnessMap };
  return _waterRippleCache;
}

/** v9.9 Glacial cracked ice & sparkling frost PBR set (for Tongguan frozen moat & snow ridges). */
let _frostIceCache: PBRSet | null = null;
export function getFrostIceTextures(): PBRSet {
  if (_frostIceCache) return _frostIceCache;
  const S = 256;
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);
  const rnd = seededRand(6117);

  ax.fillStyle = '#d4e5f2';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#555555';
  rx.fillRect(0, 0, S, S);

  // Drifted wind-packed frost patches
  for (let i = 0; i < 65; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const rad = 16 + rnd() * 44;
    const g = ax.createRadialGradient(x, y, 2, x, y, rad);
    const bright = rnd() > 0.4;
    g.addColorStop(0, bright ? 'rgba(244,250,255,0.42)' : 'rgba(130,172,204,0.32)');
    g.addColorStop(1, 'rgba(210,230,245,0)');
    ax.fillStyle = g;
    ax.fillRect(x - rad, y - rad, rad * 2, rad * 2);

    const rh = bright ? 'rgba(215,215,215,0.35)' : 'rgba(40,40,40,0.35)';
    rx.fillStyle = rh;
    rx.beginPath();
    rx.arc(x, y, rad * 0.72, 0, Math.PI * 2);
    rx.fill();
  }

  // Deep crisp ice fracture fissures
  for (let i = 0; i < 22; i++) {
    let x = rnd() * S;
    let y = rnd() * S;
    let ang = rnd() * Math.PI * 2;
    const segs = 3 + Math.floor(rnd() * 5);
    ax.strokeStyle = 'rgba(248,253,255,0.72)';
    ax.lineWidth = 0.8 + rnd() * 1.4;
    hx.strokeStyle = 'rgba(20,20,20,0.85)';
    hx.lineWidth = 1.4 + rnd() * 1.5;
    ax.beginPath();
    hx.beginPath();
    ax.moveTo(x, y);
    hx.moveTo(x, y);
    for (let s = 0; s < segs; s++) {
      ang += (rnd() - 0.5) * 1.15;
      x += Math.cos(ang) * (12 + rnd() * 24);
      y += Math.sin(ang) * (12 + rnd() * 24);
      ax.lineTo(x, y);
      hx.lineTo(x, y);
    }
    ax.stroke();
    hx.stroke();
  }

  // Sparkling crystal micro-specks
  for (let i = 0; i < 420; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const v = 160 + Math.floor(rnd() * 95);
    hx.fillStyle = `rgb(${v},${v},${v})`;
    hx.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14, 4);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(hc, 2.0);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(14, 4);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(14, 4);
  _frostIceCache = { map, normalMap, roughnessMap };
  return _frostIceCache;
}

/** v9.9 Taut aged ox-hide Han war-drum head with radial tack shadow & cinnabar battle motif. */
let _drumHeadTex: THREE.CanvasTexture | null = null;
export function getDrumHeadTexture(): THREE.CanvasTexture {
  if (_drumHeadTex) return _drumHeadTex;
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const rnd = seededRand(3391);
  const cx = S * 0.5;
  const cy = S * 0.5;

  const base = ctx.createRadialGradient(cx, cy, 12, cx, cy, S * 0.52);
  base.addColorStop(0.0, '#ead8b2');
  base.addColorStop(0.62, '#d5bc8e');
  base.addColorStop(0.88, '#a9895b');
  base.addColorStop(1.0, '#6e5132');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);

  // Subtle organic hide grain & mallet strike wear in center
  for (let i = 0; i < 520; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * (S * 0.48);
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(92,64,34,0.08)' : 'rgba(255,244,218,0.08)';
    ctx.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 3, 2);
  }
  const wear = ctx.createRadialGradient(cx, cy, 2, cx, cy, 42);
  wear.addColorStop(0, 'rgba(72,48,26,0.22)');
  wear.addColorStop(1, 'rgba(72,48,26,0)');
  ctx.fillStyle = wear;
  ctx.fillRect(cx - 44, cy - 44, 88, 88);

  // Traditional concentric cinnabar & bronze-ink rings
  ctx.strokeStyle = 'rgba(138,30,22,0.78)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, S * 0.39, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(34,22,14,0.68)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, S * 0.33, 0, Math.PI * 2);
  ctx.stroke();

  // Four cardinal decorative thunder-cloud scallops
  ctx.fillStyle = 'rgba(138,30,22,0.58)';
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * S * 0.44, cy + Math.sin(a) * S * 0.44, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bold weathered brush emblem
  ctx.fillStyle = 'rgba(42,20,14,0.76)';
  ctx.font = 'bold 78px "Noto Serif SC", "Songti SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('戰', cx, cy + 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  _drumHeadTex = tex;
  return tex;
}

/** v9.9 Ribbed bamboo-batten Eastern Wu war-junk canvas sail textures (Xiaoyaojin). */
let _bambooSailCache: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } | null = null;
export function getBambooSailTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  if (_bambooSailCache) return _bambooSailCache;
  const S = 256;
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const rnd = seededRand(7213);

  ax.fillStyle = '#dfd0b0';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, S, S);

  // Woven hemp canvas streaks + salt/river weather gradients
  for (let i = 0; i < 420; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    ax.fillStyle = rnd() > 0.5 ? 'rgba(130,104,68,0.09)' : 'rgba(252,244,224,0.10)';
    ax.fillRect(x, y, 16 + rnd() * 26, 2);
    ax.fillRect(x, y, 2, 16 + rnd() * 26);
  }
  const salt = ax.createLinearGradient(0, 0, 0, S);
  salt.addColorStop(0, 'rgba(92,68,42,0.22)');
  salt.addColorStop(0.5, 'rgba(255,248,230,0)');
  salt.addColorStop(1, 'rgba(68,52,32,0.34)');
  ax.fillStyle = salt;
  ax.fillRect(0, 0, S, S);

  // Vertical stitched sail cloth seams
  for (let c = 1; c < 4; c++) {
    const sx = (c * S) / 4;
    ax.fillStyle = 'rgba(84,62,38,0.34)';
    ax.fillRect(sx - 1, 0, 2, S);
    hx.fillStyle = '#5a5a5a';
    hx.fillRect(sx - 1, 0, 2, S);
  }

  // Horizontal bamboo batten ribs with billow shading between them
  const ribs = 6;
  const step = S / ribs;
  for (let r = 0; r < ribs; r++) {
    const y0 = r * step;
    const billow = ax.createLinearGradient(0, y0, 0, y0 + step);
    billow.addColorStop(0.0, 'rgba(42,28,16,0.34)');
    billow.addColorStop(0.35, 'rgba(255,248,232,0.12)');
    billow.addColorStop(0.85, 'rgba(72,54,32,0.10)');
    billow.addColorStop(1.0, 'rgba(38,24,14,0.38)');
    ax.fillStyle = billow;
    ax.fillRect(0, y0, S, step);

    ax.fillStyle = '#6f522e';
    ax.fillRect(0, y0, S, 6);
    hx.fillStyle = '#e8e8e8';
    hx.fillRect(0, y0, S, 5);
    hx.fillStyle = '#303030';
    hx.fillRect(0, y0 + 5, S, 2);
  }

  const map = new THREE.CanvasTexture(ac);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const normalMap = heightToNormalTexture(hc, 2.2);
  _bambooSailCache = { map, normalMap };
  return _bambooSailCache;
}

/** v9.9 Wheel-thrown glazed Han ceramic texture set (oil jars, celadon wine urns & clay shards). */
let _potteryGlazeCache: PBRSet | null = null;
export function getPotteryGlazeTextures(): PBRSet {
  if (_potteryGlazeCache) return _potteryGlazeCache;
  const S = 128;
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);
  const rnd = seededRand(5521);

  ax.fillStyle = '#d8d4cc';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#707070';
  rx.fillRect(0, 0, S, S);

  // Horizontal lathe throwing bands + subtle kiln soot variation
  for (let y = 0; y < S; y++) {
    const wave = Math.sin(y * 0.55) * 0.5 + Math.sin(y * 1.4) * 0.25;
    const tone = Math.round(212 + wave * 22);
    ax.fillStyle = `rgba(${tone},${tone - 4},${tone - 10},0.45)`;
    ax.fillRect(0, y, S, 1);
    const hv = Math.round(128 + wave * 42);
    hx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hx.fillRect(0, y, S, 1);
  }
  // Fine ceramic glaze crackle lines & earthy base patina
  ax.strokeStyle = 'rgba(40,28,22,0.22)';
  ax.lineWidth = 0.8;
  for (let i = 0; i < 24; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    ax.beginPath();
    ax.moveTo(x, y);
    ax.lineTo(x + (rnd() - 0.5) * 34, y + (rnd() - 0.5) * 34);
    ax.stroke();
  }
  const soot = ax.createLinearGradient(0, 0, 0, S);
  soot.addColorStop(0, 'rgba(255,250,240,0.16)');
  soot.addColorStop(0.65, 'rgba(120,105,90,0)');
  soot.addColorStop(1, 'rgba(34,26,20,0.42)');
  ax.fillStyle = soot;
  ax.fillRect(0, 0, S, S);

  const roughGrad = rx.createLinearGradient(0, 0, 0, S);
  roughGrad.addColorStop(0, 'rgba(62,62,62,0.85)');
  roughGrad.addColorStop(0.7, 'rgba(118,118,118,0.65)');
  roughGrad.addColorStop(1, 'rgba(218,218,218,0.92)');
  rx.fillStyle = roughGrad;
  rx.fillRect(0, 0, S, S);

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(hc, 1.4);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  _potteryGlazeCache = { map, normalMap, roughnessMap };
  return _potteryGlazeCache;
}

/** v9.9 Silky directional horsehair-hide & mane PBR set (eliminates flat plastic warhorse coats, +0 draw calls!). */
let _horseCoatCache: PBRSet | null = null;
export function getHorseCoatTextures(): PBRSet {
  if (_horseCoatCache) return _horseCoatCache;
  const S = 128;
  const [ac, ax] = makeCanvas(S, S);
  const [hc, hx] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);
  const rnd = seededRand(9043);

  ax.fillStyle = '#e8e4dc';
  ax.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080';
  hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#929292';
  rx.fillRect(0, 0, S, S);

  // Subtle dappled muscular coat shading
  for (let i = 0; i < 36; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 10 + rnd() * 20;
    const g = ax.createRadialGradient(x, y, 1, x, y, r);
    const hi = rnd() > 0.48;
    g.addColorStop(0, hi ? 'rgba(255,252,246,0.16)' : 'rgba(90,78,66,0.14)');
    g.addColorStop(1, 'rgba(200,195,188,0)');
    ax.fillStyle = g;
    ax.fillRect(x - r, y - r, r * 2, r * 2);

    rx.fillStyle = hi ? 'rgba(110,110,110,0.22)' : 'rgba(182,182,182,0.20)';
    rx.beginPath();
    rx.arc(x, y, r * 0.85, 0, Math.PI * 2);
    rx.fill();
  }

  // Fine directional combed horsehair fibers (sleek anisotropic satin shimmer under dusk light!)
  for (let i = 0; i < 680; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const len = 7 + rnd() * 14;
    const bright = rnd() > 0.5;
    ax.fillStyle = bright ? 'rgba(255,250,242,0.14)' : 'rgba(56,42,32,0.13)';
    ax.fillRect(x, y, 1.2, len);
    hx.fillStyle = bright ? 'rgba(178,178,178,0.42)' : 'rgba(84,84,84,0.42)';
    hx.fillRect(x, y, 1.2, len);
  }

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(hc, 1.25);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(3, 3);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);
  _horseCoatCache = { map, normalMap, roughnessMap };
  return _horseCoatCache;
}

/** Delicate painted wildflower meadow cluster (pale cosmos, buttercups, asters on slender stalks; tinted per-instance). */
function buildWildflowerClusterTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const rnd = seededRand(8471);
  ctx.clearRect(0, 0, S, S);

  // Soft green basal stems & narrow leaves
  for (let i = 0; i < 20; i++) {
    const bx = 26 + rnd() * (S - 52);
    const lean = (rnd() - 0.5) * 44;
    const h = 105 + rnd() * 112;
    const g = ctx.createLinearGradient(bx, S, bx + lean, S - h);
    g.addColorStop(0, '#2e4a22');
    g.addColorStop(0.6, '#4f7a34');
    g.addColorStop(1, '#79a64c');
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.6 + rnd() * 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, S);
    ctx.quadraticCurveTo(bx + lean * 0.45, S - h * 0.55, bx + lean, S - h);
    ctx.stroke();

    // Small blossom heads near upper third (neutral off-white/warm cream so setColorAt produces rich multi-hue flowers!)
    if (i < 13) {
      const fx = bx + lean;
      const fy = S - h;
      const petals = 5 + (i % 3);
      const pr = 5.5 + rnd() * 6.5;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(rnd() * Math.PI * 2);
      ctx.fillStyle = i % 4 === 0 ? '#fff6dc' : '#ffffff';
      for (let p = 0; p < petals; p++) {
        const a = (p / petals) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(Math.cos(a) * pr * 0.68, Math.sin(a) * pr * 0.68, pr * 0.54, pr * 0.30, a, 0, Math.PI * 2);
        ctx.fill();
      }
      // Bright golden stamen core
      ctx.fillStyle = '#f2c144';
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2.1, pr * 0.28), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  bleedTransparentAlphaBg(ctx, S, S, 86, 122, 60);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 128×128 World-Space Interactive Grass Influence Map (covers 208m × 208m around arena center):
 *   R = persistent bend dir X (128 = neutral, 0 = -1, 255 = +1)
 *   G = persistent bend dir Z (128 = neutral, 0 = -1, 255 = +1)
 *   B = persistent trample crush (0 = upright, 255 = flattened; elastically springs back over ~10s)
 *   A = blade mow cut (1..175) & fire scorch/burn (176..255 = glowing ember border -> charred black ash!)
 */
const GRASS_TRAIL_SIZE = 128;
const GRASS_TRAIL_HALF_WORLD = 104; // covers [-104, +104] in X & Z
const _grassTrailData = new Uint8Array(GRASS_TRAIL_SIZE * GRASS_TRAIL_SIZE * 4);
for (let i = 0; i < GRASS_TRAIL_SIZE * GRASS_TRAIL_SIZE; i++) {
  _grassTrailData[i * 4] = 128;
  _grassTrailData[i * 4 + 1] = 128;
  _grassTrailData[i * 4 + 2] = 0;
  _grassTrailData[i * 4 + 3] = 0;
}
const _grassTrailTex = new THREE.DataTexture(
  _grassTrailData,
  GRASS_TRAIL_SIZE,
  GRASS_TRAIL_SIZE,
  THREE.RGBAFormat,
  THREE.UnsignedByteType
);
_grassTrailTex.magFilter = THREE.LinearFilter;
_grassTrailTex.minFilter = THREE.LinearFilter;
_grassTrailTex.wrapS = THREE.ClampToEdgeWrapping;
_grassTrailTex.wrapT = THREE.ClampToEdgeWrapping;
_grassTrailTex.generateMipmaps = false;
_grassTrailTex.needsUpdate = true;
let _grassTrailDirty = false;
let _grassTrailRecoverAccum = 0;

export function resetGrassTrail(): void {
  for (let i = 0; i < GRASS_TRAIL_SIZE * GRASS_TRAIL_SIZE; i++) {
    const o = i * 4;
    _grassTrailData[o] = 128;
    _grassTrailData[o + 1] = 128;
    _grassTrailData[o + 2] = 0;
    _grassTrailData[o + 3] = 0;
  }
  _grassTrailTex.needsUpdate = true;
  _grassTrailDirty = false;
}

/** Stamps persistent elastic grass bend/trample (horses, player boots, heroes, marching cavalry/infantry). */
export function stampGrassTrample(
  wx: number,
  wz: number,
  radius: number,
  strength: number,
  dirX = 0,
  dirZ = 0
): void {
  const invSpan = GRASS_TRAIL_SIZE / (GRASS_TRAIL_HALF_WORLD * 2);
  const cx = (wx + GRASS_TRAIL_HALF_WORLD) * invSpan;
  const cz = (wz + GRASS_TRAIL_HALF_WORLD) * invSpan;
  const rPx = Math.max(1, radius * invSpan);
  const x0 = Math.max(0, Math.floor(cx - rPx));
  const x1 = Math.min(GRASS_TRAIL_SIZE - 1, Math.ceil(cx + rPx));
  const z0 = Math.max(0, Math.floor(cz - rPx));
  const z1 = Math.min(GRASS_TRAIL_SIZE - 1, Math.ceil(cz + rPx));
  if (x0 > x1 || z0 > z1) return;
  const r2 = rPx * rPx;
  const str = Math.max(0, Math.min(1, strength));
  const hasDir = dirX * dirX + dirZ * dirZ > 0.01;
  for (let z = z0; z <= z1; z++) {
    const dz = z - cz;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r2) continue;
      const f = 1 - Math.sqrt(d2) / rPx;
      const w = f * f * str;
      const o = (z * GRASS_TRAIL_SIZE + x) * 4;
      let px = dx;
      let pz = dz;
      const dl = Math.hypot(px, pz);
      if (dl > 0.05) {
        px /= dl;
        pz /= dl;
      } else if (hasDir) {
        px = dirX;
        pz = dirZ;
      } else {
        px = 0.7;
        pz = 0.7;
      }
      if (hasDir) {
        px = px * 0.55 + dirX * 0.45;
        pz = pz * 0.55 + dirZ * 0.45;
      }
      const targetR = Math.max(0, Math.min(255, Math.round(128 + px * 124)));
      const targetG = Math.max(0, Math.min(255, Math.round(128 + pz * 124)));
      const blend = Math.min(0.82, w * 0.85);
      _grassTrailData[o] = Math.round(_grassTrailData[o] * (1 - blend) + targetR * blend);
      _grassTrailData[o + 1] = Math.round(_grassTrailData[o + 1] * (1 - blend) + targetG * blend);
      const nextB = Math.min(255, Math.round(w * 255));
      if (nextB > _grassTrailData[o + 2]) _grassTrailData[o + 2] = nextB;
    }
  }
  _grassTrailDirty = true;
}

/** Shears/mows grass short along weapon slash arcs, shockwaves & blasts! */
export function stampGrassSlashMow(
  wx: number,
  wz: number,
  radius: number,
  cutAmt = 0.82,
  dirX = 0,
  dirZ = 0
): void {
  stampGrassTrample(wx, wz, radius * 1.18, 0.95, dirX, dirZ);
  const invSpan = GRASS_TRAIL_SIZE / (GRASS_TRAIL_HALF_WORLD * 2);
  const cx = (wx + GRASS_TRAIL_HALF_WORLD) * invSpan;
  const cz = (wz + GRASS_TRAIL_HALF_WORLD) * invSpan;
  const rPx = Math.max(1, radius * invSpan);
  const x0 = Math.max(0, Math.floor(cx - rPx));
  const x1 = Math.min(GRASS_TRAIL_SIZE - 1, Math.ceil(cx + rPx));
  const z0 = Math.max(0, Math.floor(cz - rPx));
  const z1 = Math.min(GRASS_TRAIL_SIZE - 1, Math.ceil(cz + rPx));
  const r2 = rPx * rPx;
  const maxCut = Math.min(172, Math.round(Math.max(0.2, cutAmt) * 172));
  for (let z = z0; z <= z1; z++) {
    const dz = z - cz;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r2) continue;
      const f = 1 - Math.sqrt(d2) / rPx;
      const o = (z * GRASS_TRAIL_SIZE + x) * 4;
      const v = Math.round(f * maxCut);
      if (v > _grassTrailData[o + 3] && _grassTrailData[o + 3] < 176) {
        _grassTrailData[o + 3] = v;
      }
    }
  }
  _grassTrailDirty = true;
}

/** Scorches grass with amber-to-charcoal burn around oil-jar explosions & fire stratagems! */
export function stampGrassScorch(wx: number, wz: number, radius: number, burnAmt = 1.0): void {
  stampGrassTrample(wx, wz, radius * 1.25, 0.96, 0, 0);
  const invSpan = GRASS_TRAIL_SIZE / (GRASS_TRAIL_HALF_WORLD * 2);
  const cx = (wx + GRASS_TRAIL_HALF_WORLD) * invSpan;
  const cz = (wz + GRASS_TRAIL_HALF_WORLD) * invSpan;
  const rPx = Math.max(1.2, radius * invSpan);
  const x0 = Math.max(0, Math.floor(cx - rPx));
  const x1 = Math.min(GRASS_TRAIL_SIZE - 1, Math.ceil(cx + rPx));
  const z0 = Math.max(0, Math.floor(cz - rPx));
  const z1 = Math.min(GRASS_TRAIL_SIZE - 1, Math.ceil(cz + rPx));
  const r2 = rPx * rPx;
  for (let z = z0; z <= z1; z++) {
    const dz = z - cz;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r2) continue;
      const f = 1 - Math.sqrt(d2) / rPx;
      const o = (z * GRASS_TRAIL_SIZE + x) * 4;
      const targetA = Math.min(255, Math.round(176 + f * burnAmt * 79));
      if (targetA > _grassTrailData[o + 3]) _grassTrailData[o + 3] = targetA;
    }
  }
  _grassTrailDirty = true;
}

/** Smooth elastic spring-back recovery for trampled grass (~14 Hz throttled, <0.12ms CPU). */
export function stepGrassTrailRecovery(dt: number): void {
  _grassTrailRecoverAccum += dt;
  if (_grassTrailRecoverAccum >= 0.072) {
    const stepB = Math.max(1, Math.round(_grassTrailRecoverAccum * 24));
    _grassTrailRecoverAccum = 0;
    let changed = false;
    for (let i = 0; i < GRASS_TRAIL_SIZE * GRASS_TRAIL_SIZE; i++) {
      const o = i * 4;
      const b = _grassTrailData[o + 2];
      if (b > 0) {
        _grassTrailData[o + 2] = b > stepB ? b - stepB : 0;
        const r = _grassTrailData[o];
        const g = _grassTrailData[o + 1];
        if (r !== 128) _grassTrailData[o] = r > 128 ? Math.max(128, r - 1) : Math.min(128, r + 1);
        if (g !== 128) _grassTrailData[o + 1] = g > 128 ? Math.max(128, g - 1) : Math.min(128, g + 1);
        changed = true;
      }
    }
    if (changed) _grassTrailDirty = true;
  }
  if (_grassTrailDirty) {
    _grassTrailTex.needsUpdate = true;
    _grassTrailDirty = false;
  }
}

/** Shared uniform updated each frame so every banner, tree leaf, and grass tuft sways smoothly */
export const WIND_UNIFORM = { uTime: { value: 0 } };

/**
 * Shared real-time interactive grass physics uniforms (ZERO per-blade CPU loop!).
 *  - uTramplers[8]: vec4(worldX, worldZ, radius, bendStrength)
 *      [0] player / warhorse, [1..3] decaying elastic hoof wake behind player, [4..7] nearest generals/horses
 *  - uBladeGust: vec4(bladeTipX, bladeTipZ, windPushX, windPushZ) — weapon swing ripples grass!
 *  - uGrassTrail: 128×128 persistent world-space DataTexture (bend dir, trample wake, mow height, fire scorch)
 *  - uSunSheen: warm backlit translucent tip highlight synchronized to current battle mood
 */
export const GRASS_INTERACT_UNIFORM = {
  uTramplers: {
    value: Array.from({ length: 8 }, () => new THREE.Vector4(9999, 9999, 1.8, 0)),
  },
  uBladeGust: { value: new THREE.Vector4(9999, 9999, 0, 0) },
  uGrassTrail: { value: _grassTrailTex },
  uTrailBounds: { value: new THREE.Vector2(GRASS_TRAIL_HALF_WORLD, 1 / (GRASS_TRAIL_HALF_WORLD * 2)) },
  uSunSheen: { value: new THREE.Color('#ffcf84') },
  // Ghost of Tsushima GPU distance horizon cull: x = fadeStart^2, y = fadeEnd^2 (in meters^2)
  uGrassCull: { value: new THREE.Vector2(92 * 92, 128 * 128) },
  // V10.1 x = anti-shimmer LOD sharpness exponent (1 = crisp near-field, <1 = broad soft bands).
  // Under-sampled phone pixels turn dense alpha-tested grass into crawling aliasing teeth; exponent +
  // the field-density uniform below keep the field legible instead of sparkling.
  uGrassLod: { value: new THREE.Vector2(1.0, 1.0) },
  // y = fraction of blades kept alive (rank = instance index, so 1.0 keeps all). Kills whole blades
  // instead of thinning their alpha, which is what produced the crunchy see-through grass on low tiers.
  uGrassDensity: { value: new THREE.Vector2(0.0, 1.0) },
};

/**
 * Tune GPU vertex-stage grass horizon fade/cull distance per graphics tier (zero CPU loop, zero pop-in!).
 * `lodSoftness` (0..1) broadens the near→far LOD bands so a low-resolution buffer stops sparkling;
 * `densityKeep` (0.35..1) retires whole distant blades (rank-based) so the field thins gracefully
 * instead of dissolving into aliased holes.
 */
export function setGrassCullDistance(
  startM: number,
  endM: number,
  lodSoftness = 0,
  densityKeep = 1
): void {
  const s = Math.max(24, startM);
  const e = Math.max(s + 12, endM);
  GRASS_INTERACT_UNIFORM.uGrassCull.value.set(s * s, e * e);
  const soft = THREE.MathUtils.clamp(lodSoftness, 0, 1);
  GRASS_INTERACT_UNIFORM.uGrassLod.value.set(1.0 - soft * 0.62, soft);
  GRASS_INTERACT_UNIFORM.uGrassDensity.value.set(0, THREE.MathUtils.clamp(densityKeep, 0.30, 1));
}

function sunSheenForMood(mood: BattleMood): string {
  switch (mood) {
    case 'misty_dawn': return '#d9e8b8';
    case 'river_dawn': return '#f0dca2';
    case 'snow_pass': return '#dceeff';
    case 'storm_siege': return '#7d98a4';
    case 'ember_camp': return '#f59c56';
    default: return '#ffd082';
  }
}

/** Applies gentle vertex wind-flutter to a horizontal banner anchored at local x = 0 */
export function applyBannerWind(mat: THREE.MeshStandardMaterial, phase = 0): void {
  mat.userData.noBatch = true;
  mat.customProgramCacheKey = () => 'tk-banner-wind-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = WIND_UNIFORM.uTime;
    shader.uniforms.uPhase = { value: phase };
    shader.vertexShader =
      `uniform float uTime;\nuniform float uPhase;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       float pin = clamp(uv.x, 0.0, 1.0);
       float wave1 = sin(uv.x * 7.0 - uTime * 4.2 + uPhase) * 0.18 * pin * pin;
       float wave2 = cos(uv.x * 13.0 - uTime * 7.1 + uv.y * 4.0 + uPhase) * 0.06 * pin;
       transformed.z += wave1 + wave2;
       transformed.y += sin(uv.x * 4.5 - uTime * 2.8 + uPhase) * 0.07 * pin;`
    );
  };
}

export interface TKMaterialBank {
  envMap: THREE.Texture;
  /** Armor sets */
  ironLamellar: THREE.MeshStandardMaterial;
  darkBronzeLamellar: THREE.MeshStandardMaterial;
  silverScale: THREE.MeshStandardMaterial;
  steelMail: THREE.MeshStandardMaterial;
  agedBronze: THREE.MeshStandardMaterial;
  brightGold: THREE.MeshStandardMaterial;
  forgedSteel: THREE.MeshStandardMaterial;
  darkLeather: THREE.MeshStandardMaterial;
  crimsonSilk: THREE.MeshStandardMaterial;
  /** Architectural sets (photographic PBR + weathered procedural) */
  hanWallBrick: THREE.MeshStandardMaterial;
  stonePaving: THREE.MeshStandardMaterial;
  hanPlaster: THREE.MeshStandardMaterial;
  hanRoofTile: THREE.MeshStandardMaterial;
  hanTimber: THREE.MeshStandardMaterial;
  lacquerTimber: THREE.MeshStandardMaterial;
  cliffRock: THREE.MeshStandardMaterial;
  darkRock: THREE.MeshStandardMaterial;
  stoneBeast: THREE.MeshStandardMaterial;
  groundMat: THREE.MeshStandardMaterial;
  /** Foliage sets */
  pineBark: THREE.MeshStandardMaterial;
  paleBark: THREE.MeshStandardMaterial;
  pineCanopy: THREE.MeshStandardMaterial;
  autumnPineCanopy: THREE.MeshStandardMaterial;
  blossomCanopy: THREE.MeshStandardMaterial;
  grassMat: THREE.MeshStandardMaterial;
  reedMat: THREE.MeshStandardMaterial;
  flowerMat: THREE.MeshStandardMaterial;
  /** Factory helpers */
  makeBrocade(hex: string, trimHex: string, seed?: number): THREE.MeshStandardMaterial;
  makeHeroArmor(kind: 'iron_lamellar' | 'silver_scale' | 'dark_bronze' | 'steel_mail', tint: string): THREE.MeshStandardMaterial;
  makeBronze(hex: string): THREE.MeshStandardMaterial;
  setMood(renderer: THREE.WebGLRenderer, mood: BattleMood): void;
  setAnisotropyCap(maxAniso: number): void;
}

export function createTKMaterialBank(
  renderer: THREE.WebGLRenderer,
  initialMood: BattleMood = 'dusk_pass'
): TKMaterialBank {
  const envMap = createTKBattleEnvironment(renderer, initialMood);

  const ironTex = buildLamellarTextures({ plateRgb: [86, 90, 96], laceRgb: [132, 36, 30], scale: 'rect', seed: 11 });
  const darkBrTex = buildLamellarTextures({ plateRgb: [78, 72, 62], laceRgb: [148, 42, 32], scale: 'rect', seed: 22 });
  const silverTex = buildLamellarTextures({ plateRgb: [188, 196, 206], laceRgb: [56, 86, 98], scale: 'fish', seed: 33 });
  const mailTex = buildLamellarTextures({ plateRgb: [164, 168, 174], laceRgb: [192, 152, 78], scale: 'band_mail', seed: 44 });
  const bronzeTex = buildBronzeTextures('#c4984c');
  const wallTex = buildHanWallTextures();
  const cliffWarmTex = buildCliffTextures(true);
  const cliffCoolTex = buildCliffTextures(false);
  const pineBarkTex = buildBarkTextures(false);
  const paleBarkTex = buildBarkTextures(true);
  const groundTex = buildGroundTextures(initialMood);
  const leatherTex = buildBrocadeTextures('#3a271c', '#261810', 99);
  const crimsonTex = buildBrocadeTextures('#781c1a', '#c9a156', 77);

  const makeStd = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);

  const ironLamellar = makeStd({
    map: ironTex.map,
    normalMap: ironTex.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: ironTex.roughnessMap,
    metalness: 0.84,
    roughness: 0.46,
    envMapIntensity: 1.5,
  });

  const darkBronzeLamellar = makeStd({
    map: darkBrTex.map,
    normalMap: darkBrTex.normalMap,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughnessMap: darkBrTex.roughnessMap,
    metalness: 0.82,
    roughness: 0.44,
    envMapIntensity: 1.55,
  });

  const silverScale = makeStd({
    map: silverTex.map,
    normalMap: silverTex.normalMap,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughnessMap: silverTex.roughnessMap,
    metalness: 0.90,
    roughness: 0.34,
    envMapIntensity: 1.75,
  });

  const steelMail = makeStd({
    map: mailTex.map,
    normalMap: mailTex.normalMap,
    normalScale: new THREE.Vector2(1.6, 1.6),
    roughnessMap: mailTex.roughnessMap,
    metalness: 0.88,
    roughness: 0.36,
    envMapIntensity: 1.7,
  });

  const agedBronze = makeStd({
    map: bronzeTex.map,
    normalMap: bronzeTex.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: bronzeTex.roughnessMap,
    metalness: 0.88,
    roughness: 0.36,
    envMapIntensity: 1.85,
  });

  const brightGold = makeStd({
    map: bronzeTex.map,
    normalMap: bronzeTex.normalMap,
    color: new THREE.Color('#ffd87a'),
    metalness: 0.94,
    roughness: 0.24,
    envMapIntensity: 2.0,
  });

  const forgedSteel = makeStd({
    map: bronzeTex.map,
    normalMap: bronzeTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: new THREE.Color('#d2dae2'),
    metalness: 0.96,
    roughness: 0.24,
    envMapIntensity: 2.2,
  });

  const darkLeather = makeStd({
    map: leatherTex.map,
    normalMap: leatherTex.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.82,
    metalness: 0.08,
  });

  const crimsonSilk = makeStd({
    map: crimsonTex.map,
    normalMap: crimsonTex.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.78,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });

  wallTex.map.repeat.set(4, 2);
  wallTex.normalMap.repeat.set(4, 2);
  wallTex.roughnessMap.repeat.set(4, 2);

  const hanWallBrick = makeStd({
    map: wallTex.map,
    normalMap: wallTex.normalMap,
    normalScale: new THREE.Vector2(1.6, 1.6),
    roughnessMap: wallTex.roughnessMap,
    roughness: 0.90,
    metalness: 0.04,
  });

  // Real photographic PBR textures bundled in repo!
  const stonePaving = makeStd({
    map: loadRepeatTex(pavingUrl, 8, 8, true),
    normalMap: loadRepeatTex(pavingNormUrl, 8, 8, false),
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: loadRepeatTex(pavingRoughUrl, 8, 8, false),
    color: new THREE.Color('#8e857a'),
    roughness: 0.88,
    metalness: 0.04,
  });

  const hanPlaster = makeStd({
    map: loadRepeatTex(plasterUrl, 2, 2, true),
    normalMap: loadRepeatTex(plasterNormUrl, 2, 2, false),
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: loadRepeatTex(plasterRoughUrl, 2, 2, false),
    color: new THREE.Color('#c8baa2'),
    roughness: 0.92,
    metalness: 0.02,
  });

  const hanRoofTile = makeStd({
    map: loadRepeatTex(roofUrl, 5, 2.5, true),
    normalMap: loadRepeatTex(roofNormUrl, 5, 2.5, false),
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughnessMap: loadRepeatTex(roofRoughUrl, 5, 2.5, false),
    color: new THREE.Color('#5a6068'),
    roughness: 0.72,
    metalness: 0.14,
  });

  const hanTimber = makeStd({
    map: loadRepeatTex(woodUrl, 2, 2, true),
    normalMap: loadRepeatTex(woodNormUrl, 2, 2, false),
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: loadRepeatTex(woodRoughUrl, 2, 2, false),
    color: new THREE.Color('#6a4b34'),
    roughness: 0.82,
    metalness: 0.04,
  });

  const lacquerTimber = makeStd({
    map: loadRepeatTex(woodUrl, 1.5, 2.5, true),
    normalMap: loadRepeatTex(woodNormUrl, 1.5, 2.5, false),
    normalScale: new THREE.Vector2(1.0, 1.0),
    color: new THREE.Color('#5b241d'), // Authentic Han cinnabar-brown dark lacquered wood!
    roughness: 0.62,
    metalness: 0.08,
  });

  cliffWarmTex.map.repeat.set(3, 2);
  cliffWarmTex.normalMap.repeat.set(3, 2);
  cliffCoolTex.map.repeat.set(2, 2);
  cliffCoolTex.normalMap.repeat.set(2, 2);

  const cliffRock = makeStd({
    map: cliffWarmTex.map,
    normalMap: cliffWarmTex.normalMap,
    normalScale: new THREE.Vector2(2.0, 2.0),
    roughnessMap: cliffWarmTex.roughnessMap,
    roughness: 0.94,
    metalness: 0.02,
  });

  const darkRock = makeStd({
    map: cliffCoolTex.map,
    normalMap: cliffCoolTex.normalMap,
    normalScale: new THREE.Vector2(1.8, 1.8),
    roughness: 0.92,
    metalness: 0.04,
  });

  const stoneBeast = makeStd({
    map: cliffCoolTex.map,
    normalMap: cliffCoolTex.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    color: new THREE.Color('#8e9498'),
    roughness: 0.78,
    metalness: 0.08,
  });

  const groundMat = makeStd({
    map: groundTex.map,
    normalMap: groundTex.normalMap,
    // Calibrated from 2.35 -> 1.12 so grazing golden-hour sun reads as rich smooth packed loess (zero dark pebble speckle!)
    // and directional cast shadows from towers, horses & infantry stay crisp and readable!
    normalScale: new THREE.Vector2(1.12, 1.12),
    roughnessMap: groundTex.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.42,
    vertexColors: true,
  });
  // World-space multi-octave macro breakup kills tile repetition & gives authentic matte earth/turf contrast!
  groundMat.customProgramCacheKey = () => 'tk-ground-macro-v71';
  groundMat.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 vGroundWPos;\n` + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
       vGroundWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
    );
    shader.fragmentShader = `varying vec3 vGroundWPos;\n` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
       vec2 gxz = vGroundWPos.xz;
       float macroA = sin(gxz.x * 0.055 + cos(gxz.y * 0.047) * 1.4) * cos(gxz.y * 0.052 - gxz.x * 0.023);
       float macroB = sin(gxz.x * 0.19 - gxz.y * 0.16) * cos(gxz.x * 0.14 + gxz.y * 0.21);
       float microG = sin(gxz.x * 1.7 + sin(gxz.y * 1.5)) * cos(gxz.y * 1.9 - gxz.x * 1.3);
       float shadeMod = 0.90 + macroA * 0.12 + macroB * 0.07 + microG * 0.020;
       vec3 turfTint = mix(vec3(0.96, 1.02, 0.90), vec3(1.06, 0.98, 0.90), clamp(macroA * 0.5 + 0.5, 0.0, 1.0));
       diffuseColor.rgb *= shadeMod * turfTint;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
       float rPatch = sin(vGroundWPos.x * 0.11 + vGroundWPos.z * 0.09) * cos(vGroundWPos.z * 0.13 - vGroundWPos.x * 0.07);
       roughnessFactor = clamp(roughnessFactor + rPatch * 0.08, 0.58, 0.99);`
    );
  };

  const pineBark = makeStd({
    map: pineBarkTex.map,
    normalMap: pineBarkTex.normalMap,
    normalScale: new THREE.Vector2(2.2, 2.2),
    roughnessMap: pineBarkTex.roughnessMap,
    roughness: 0.95,
    metalness: 0.01,
  });

  const paleBark = makeStd({
    map: paleBarkTex.map,
    normalMap: paleBarkTex.normalMap,
    normalScale: new THREE.Vector2(2.2, 2.2),
    roughnessMap: paleBarkTex.roughnessMap,
    roughness: 0.94,
    metalness: 0.01,
  });

  const injectCanopyWind = (mat: THREE.MeshStandardMaterial, amp: number) => {
    const key = `tk-canopy-wind-v1-${amp.toFixed(4)}`;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = WIND_UNIFORM.uTime;
      shader.vertexShader = `uniform float uTime;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wp = modelMatrix * vec4(transformed, 1.0);
         float sway = sin(uTime * 1.45 + wp.x * 0.45 + wp.z * 0.35) * ${amp.toFixed(4)};
         transformed.x += sway * (uv.y);
         transformed.z += cos(uTime * 1.15 + wp.z * 0.5) * ${(amp * 0.7).toFixed(4)} * (uv.y);`
      );
    };
  };

  const pineCanopy = makeStd({
    map: buildPineNeedleTexture(false),
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.86,
    metalness: 0.0,
  });
  injectCanopyWind(pineCanopy, 0.08);

  const autumnPineCanopy = makeStd({
    map: buildPineNeedleTexture(true),
    alphaTest: 0.38,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
  });
  injectCanopyWind(autumnPineCanopy, 0.09);

  const blossomCanopy = makeStd({
    map: buildBlossomTexture(),
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
  });
  injectCanopyWind(blossomCanopy, 0.11);

  GRASS_INTERACT_UNIFORM.uSunSheen.value.set(sunSheenForMood(initialMood));

  const injectInteractiveGrassShader = (
    mat: THREE.MeshStandardMaterial,
    cacheKey: string,
    windAmp: number,
    bendScale: number,
    sheenAmt: number
  ) => {
    mat.customProgramCacheKey = () => `${cacheKey}-lod2`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = WIND_UNIFORM.uTime;
      shader.uniforms.uTramplers = GRASS_INTERACT_UNIFORM.uTramplers;
      shader.uniforms.uBladeGust = GRASS_INTERACT_UNIFORM.uBladeGust;
      shader.uniforms.uGrassTrail = GRASS_INTERACT_UNIFORM.uGrassTrail;
      shader.uniforms.uTrailBounds = GRASS_INTERACT_UNIFORM.uTrailBounds;
      shader.uniforms.uSunSheen = GRASS_INTERACT_UNIFORM.uSunSheen;
      shader.uniforms.uGrassCull = GRASS_INTERACT_UNIFORM.uGrassCull;
      shader.uniforms.uGrassLod = GRASS_INTERACT_UNIFORM.uGrassLod;
      shader.uniforms.uGrassDensity = GRASS_INTERACT_UNIFORM.uGrassDensity;
      shader.vertexShader =
        `uniform float uTime;\nuniform vec4 uTramplers[8];\nuniform vec4 uBladeGust;\nuniform sampler2D uGrassTrail;\nuniform vec2 uTrailBounds;\nuniform vec2 uGrassCull;\nuniform vec2 uGrassLod;\nuniform vec2 uGrassDensity;\nvarying float vGrassUvY;\nvarying float vGrassGust;\nvarying float vGrassScorch;\nvarying float vGrassCamDist;\n` +
        shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vGrassUvY = clamp(uv.y, 0.0, 1.0);
         vGrassScorch = 0.0;
         #ifdef USE_INSTANCING
           vec3 instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
           vec2 camDeltaXZ = instOrigin.xz - cameraPosition.xz;
           float camDist2 = dot(camDeltaXZ, camDeltaXZ);
           vGrassCamDist = sqrt(camDist2);
           #ifdef USE_INSTANCING
           // Whole-blade retirement by deterministic per-tuft rank (stable, never flickers!)
           if (uGrassDensity.y < 0.999) {
             float rank = fract(sin(dot(instOrigin.xz, vec2(12.9898, 78.233))) * 43758.5453);
             float retireT = smoothstep(900.0, 3600.0, camDist2) * (1.0 - uGrassDensity.y);
             if (rank < retireT) {
               transformed = vec3(0.0);
             }
           }
           #endif
           if (camDist2 > uGrassCull.y) {
             // Degenerate triangle past fog horizon: GPU discards before generating a single fragment!
             transformed = vec3(0.0);
             vGrassGust = 0.0;
           } else {
           float lodScale = 1.0 - smoothstep(uGrassCull.x, uGrassCull.y, camDist2);
           lodScale = pow(clamp(lodScale, 0.0, 1.0), uGrassLod.x);
           float tip = pow(vGrassUvY, 1.55);
           vec4 wv = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
           vec2 axX = vec2(instanceMatrix[0][0], instanceMatrix[0][2]);
           vec2 axZ = vec2(instanceMatrix[2][0], instanceMatrix[2][2]);
           float invLenX2 = 1.0 / max(dot(axX, axX), 0.0001);
           float invLenZ2 = 1.0 / max(dot(axZ, axZ), 0.0001);
         #else
           vec3 instOrigin = vec3(0.0);
           vec4 wv = modelMatrix * vec4(transformed, 1.0);
           vec2 camDeltaXZ = wv.xz - cameraPosition.xz;
           float camDist2 = dot(camDeltaXZ, camDeltaXZ);
           vGrassCamDist = sqrt(camDist2);
           float lodScale = 1.0 - smoothstep(uGrassCull.x, uGrassCull.y, camDist2);
           float tip = pow(vGrassUvY, 1.55);
           vec2 axX = vec2(1.0, 0.0);
           vec2 axZ = vec2(0.0, 1.0);
           float invLenX2 = 1.0;
           float invLenZ2 = 1.0;
           {
         #endif
         // Coherent world-space rolling wind waves sweeping across the plain!
         float gustBand = 0.5 + 0.5 * sin(uTime * 0.78 - (instOrigin.x * 0.052 + instOrigin.z * 0.041));
         vGrassGust = gustBand;
         float phaseA = uTime * 1.95 - (wv.x * 0.135 + wv.z * 0.095);
         float phaseB = uTime * 3.65 - (wv.x * 0.36 - wv.z * 0.28);
         float waveMag = (0.14 + 0.24 * gustBand) * sin(phaseA) + 0.07 * sin(phaseB) + 0.11 * gustBand;
         vec2 worldPush = vec2(0.86, 0.51) * (waveMag * ${windAmp.toFixed(3)});
         worldPush += vec2(-0.51, 0.86) * (sin(uTime * 2.75 + instOrigin.x * 0.44 + instOrigin.z * 0.51) * 0.055 * ${windAmp.toFixed(3)});

         float squash = 0.0;
         float mowCut = 0.0;
         // Ghost of Tsushima near-field physics LOD: only run 8-trampler wake, 128x128 trail fetch
         // and blade-gust ripple within 52m of the camera (distant hills keep smooth rolling wind!).
         if (camDist2 < 2704.0) {
           for (int ti = 0; ti < 8; ti++) {
             vec4 tr = uTramplers[ti];
             if (tr.w <= 0.001) continue;
             vec2 delta = wv.xz - tr.xy;
             float d2 = dot(delta, delta);
             float r = tr.z;
             if (d2 < r * r) {
               float dist = sqrt(max(d2, 0.0004));
               float fall = 1.0 - dist / r;
               fall = fall * fall * tr.w;
               vec2 pushDir = dist > 0.03 ? (delta / dist) : vec2(0.82, 0.57);
               worldPush += pushDir * (fall * 1.05 * ${bendScale.toFixed(3)});
               squash = max(squash, clamp(fall * 0.92, 0.0, 0.86));
             }
           }
           // Persistent 128x128 GPU influence map (army/cavalry trample lanes, blade-mow cut, fire scorch!)
           vec2 trailUv = (wv.xz + vec2(uTrailBounds.x)) * uTrailBounds.y;
           if (trailUv.x > 0.004 && trailUv.x < 0.996 && trailUv.y > 0.004 && trailUv.y < 0.996) {
             vec4 td = texture2D(uGrassTrail, trailUv);
             float persistBend = td.b;
             if (persistBend > 0.01) {
               vec2 pDir = (td.rg - 0.5) * 2.0;
               worldPush += pDir * (persistBend * 0.92 * ${bendScale.toFixed(3)});
               squash = max(squash, clamp(persistBend * 0.80, 0.0, 0.82));
             }
             if (td.a > 0.005) {
               if (td.a < 0.69) {
                 mowCut = (td.a / 0.69) * 0.72;
               } else {
                 mowCut = 0.52 + ((td.a - 0.69) / 0.31) * 0.34;
                 vGrassScorch = clamp((td.a - 0.69) / 0.31, 0.0, 1.0);
               }
             }
           }
           // Weapon-swing air-pressure ripple along blade arc!
           if (dot(uBladeGust.zw, uBladeGust.zw) > 0.001) {
             vec2 bDelta = wv.xz - uBladeGust.xy;
             float bd2 = dot(bDelta, bDelta);
             if (bd2 < 17.64) {
               float bf = 1.0 - sqrt(bd2) / 4.2;
               bf = bf * bf;
               worldPush += uBladeGust.zw * (bf * 0.86 * ${bendScale.toFixed(3)});
               squash = max(squash, bf * 0.44);
             }
           }
         }
         float pushLen = length(worldPush);
         float maxPush = ${(1.38 * bendScale).toFixed(3)};
         if (pushLen > maxPush) worldPush *= maxPush / pushLen;
         // Project world-space displacement back into this tuft's rotated local XZ frame
         transformed.x += dot(worldPush, axX) * invLenX2 * tip;
         transformed.z += dot(worldPush, axZ) * invLenZ2 * tip;
         // Arc-preserving vertical depression + blade-mow height reduction + smooth horizon sink!
         transformed.y *= (1.0 - squash * 0.64 * tip) * (1.0 - mowCut * 0.78) * lodScale;
         transformed.xz *= (0.45 + 0.55 * lodScale);
         transformed.y -= min(0.32, pushLen * 0.24) * tip * lodScale;
         }`
      );
      shader.fragmentShader =
        `uniform vec3 uSunSheen;\nuniform vec2 uGrassLod;\nvarying float vGrassUvY;\nvarying float vGrassGust;\nvarying float vGrassScorch;\nvarying float vGrassCamDist;\n` +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        `// Mipmap alpha coverage preservation: prevents mid/distant grass blades from thinning into noisy sparkling specks!
         diffuseColor.a *= 1.0 + smoothstep(8.0, 56.0, vGrassCamDist) * 0.52;
         // V10.1 Low-tier anti-shimmer: widen far blade silhouettes & dim their specular teeth so a
         // 400–600p phone buffer reads as soft meadow haze instead of crawling aliasing.
         float farHaze = smoothstep(24.0, 84.0, vGrassCamDist) * (1.0 - uGrassLod.y);
         diffuseColor.a *= 1.0 + farHaze * 0.85;
         #include <alphatest_fragment>`
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         // Grounded root AO up close + silky Ghost-of-Tsushima anti-shimmer softening across distant meadows!
         float farSoft = smoothstep(20.0, 72.0, vGrassCamDist);
         float nearAo = mix(0.42, 1.09, smoothstep(0.0, 0.44, vGrassUvY));
         float farAo = mix(0.72, 1.03, smoothstep(0.0, 0.52, vGrassUvY));
         float rootAo = mix(nearAo, farAo, farSoft * 0.72);
         float tipSheen = smoothstep(0.50, 1.0, vGrassUvY) * (${sheenAmt.toFixed(3)} + ${(sheenAmt * 1.25).toFixed(3)} * vGrassGust) * (1.0 - farSoft * 0.35);
         diffuseColor.rgb = diffuseColor.rgb * rootAo + uSunSheen * tipSheen;
         // Fire scorch transition: glowing amber singe edge -> charred black ash!
         if (vGrassScorch > 0.01) {
           vec3 singeCol = vec3(0.46, 0.20, 0.06);
           vec3 ashCol = vec3(0.07, 0.06, 0.055);
           float ashMix = smoothstep(0.28, 0.88, vGrassScorch);
           vec3 burnt = mix(singeCol, ashCol, ashMix);
           diffuseColor.rgb = mix(diffuseColor.rgb, burnt, clamp(vGrassScorch * 1.15, 0.0, 0.94));
         }`
      );
    };
  };

  const initGrassMap = buildGrassTuftTexture(initialMood);
  const grassMat = makeStd({
    map: initGrassMap,
    alphaTest: 0.28,
    side: THREE.DoubleSide,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.48,
  });
  injectInteractiveGrassShader(grassMat, 'tk-grass-phys-v84', 1.04, 1.06, 0.048);

  const initReedMap = buildTallReedTexture(initialMood);
  const reedMat = makeStd({
    map: initReedMap,
    alphaTest: 0.26,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.46,
  });
  injectInteractiveGrassShader(reedMat, 'tk-reed-phys-v84', 1.52, 1.38, 0.056);

  const initFlowerMap = buildWildflowerClusterTexture();
  const flowerMat = makeStd({
    map: initFlowerMap,
    alphaTest: 0.28,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
    envMapIntensity: 0.52,
  });
  injectInteractiveGrassShader(flowerMat, 'tk-flower-phys-v84', 1.18, 1.16, 0.042);

  // Cache per-mood PMREM environment & procedural terrain/foliage maps so switching/replaying battles
  // never re-runs PMREMGenerator or 1024x1024 Sobel normal generation (and avoids double-building at boot!)
  let activeMood: BattleMood = initialMood;
  const moodCache = new Map<BattleMood, {
    envMap: THREE.Texture;
    ground: PBRSet;
    grass: THREE.CanvasTexture;
    reed: THREE.CanvasTexture;
  }>();
  moodCache.set(initialMood, {
    envMap,
    ground: groundTex,
    grass: initGrassMap,
    reed: initReedMap,
  });

  const brocadeCache = new Map<string, THREE.MeshStandardMaterial>();
  const bronzeCache = new Map<string, THREE.MeshStandardMaterial>();

  const bank: TKMaterialBank = {
    envMap,
    ironLamellar,
    darkBronzeLamellar,
    silverScale,
    steelMail,
    agedBronze,
    brightGold,
    forgedSteel,
    darkLeather,
    crimsonSilk,
    hanWallBrick,
    stonePaving,
    hanPlaster,
    hanRoofTile,
    hanTimber,
    lacquerTimber,
    cliffRock,
    darkRock,
    stoneBeast,
    groundMat,
    pineBark,
    paleBark,
    pineCanopy,
    autumnPineCanopy,
    blossomCanopy,
    grassMat,
    reedMat,
    flowerMat,
    makeBrocade(hex, trimHex, seed = 404) {
      const key = `${hex}_${trimHex}`;
      const hit = brocadeCache.get(key);
      if (hit) return hit;
      const set = buildBrocadeTextures(hex, trimHex, seed);
      set.map.repeat.set(1.4, 1.4);
      set.normalMap.repeat.set(1.4, 1.4);
      const m = makeStd({
        map: set.map,
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: set.roughnessMap,
        roughness: 0.80,
        metalness: 0.06,
        side: THREE.DoubleSide,
      });
      brocadeCache.set(key, m);
      return m;
    },
    makeHeroArmor(kind, tint) {
      const base =
        kind === 'silver_scale'
          ? silverScale
          : kind === 'steel_mail'
            ? steelMail
            : kind === 'dark_bronze'
              ? darkBronzeLamellar
              : ironLamellar;
      const m = base.clone();
      m.color = new THREE.Color(tint).lerp(new THREE.Color('#ffffff'), 0.45);
      return m;
    },
    makeBronze(hex) {
      const hit = bronzeCache.get(hex);
      if (hit) return hit;
      const set = buildBronzeTextures(hex);
      const m = makeStd({
        map: set.map,
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughnessMap: set.roughnessMap,
        metalness: 0.89,
        roughness: 0.34,
        envMapIntensity: 1.85,
      });
      bronzeCache.set(hex, m);
      return m;
    },
    setMood(r, mood) {
      if (mood === activeMood) return;
      activeMood = mood;
      let entry = moodCache.get(mood);
      if (!entry) {
        entry = {
          envMap: createTKBattleEnvironment(r, mood),
          ground: buildGroundTextures(mood),
          grass: buildGrassTuftTexture(mood),
          reed: buildTallReedTexture(mood),
        };
        moodCache.set(mood, entry);
      }
      bank.envMap = entry.envMap;
      // Swapping already-present texture uniforms does NOT require material.needsUpdate = true;
      // omitting it prevents needless recompilation of custom onBeforeCompile terrain/grass/cliff shaders!
      groundMat.map = entry.ground.map;
      groundMat.normalMap = entry.ground.normalMap;
      groundMat.roughnessMap = entry.ground.roughnessMap;
      grassMat.map = entry.grass;
      reedMat.map = entry.reed;

      GRASS_INTERACT_UNIFORM.uSunSheen.value.set(sunSheenForMood(mood));

      if (mood === 'misty_dawn') {
        cliffRock.map = cliffCoolTex.map;
        cliffRock.normalMap = cliffCoolTex.normalMap;
        cliffRock.color.set('#7a827d');
      } else if (mood === 'snow_pass') {
        cliffRock.map = cliffCoolTex.map;
        cliffRock.normalMap = cliffCoolTex.normalMap;
        cliffRock.color.set('#b8c8d8');
      } else if (mood === 'river_dawn') {
        cliffRock.map = cliffCoolTex.map;
        cliffRock.normalMap = cliffCoolTex.normalMap;
        cliffRock.color.set('#73867a');
      } else if (mood === 'storm_siege') {
        cliffRock.map = cliffCoolTex.map;
        cliffRock.normalMap = cliffCoolTex.normalMap;
        cliffRock.color.set('#55636e');
      } else if (mood === 'ember_camp') {
        cliffRock.map = cliffWarmTex.map;
        cliffRock.normalMap = cliffWarmTex.normalMap;
        cliffRock.color.set('#806650');
      } else {
        cliffRock.map = cliffWarmTex.map;
        cliffRock.normalMap = cliffWarmTex.normalMap;
        cliffRock.color.set('#b8926a');
      }
      if (activeAnisoCap > 0) applyAnisoToBank(activeAnisoCap);
    },
    setAnisotropyCap(maxAniso: number) {
      const cap = Math.max(1, Math.min(16, Math.round(maxAniso)));
      if (cap === activeAnisoCap) return;
      activeAnisoCap = cap;
      applyAnisoToBank(cap);
    },
  };

  let activeAnisoCap = 0;
  const applyAnisoToBank = (cap: number) => {
    const clampTex = (t: THREE.Texture | null | undefined) => {
      if (!t || !t.generateMipmaps) return;
      const base = (t.userData._baseAniso as number | undefined) ?? t.anisotropy;
      if (t.userData._baseAniso === undefined) t.userData._baseAniso = base;
      const next = Math.min(base, cap);
      if (t.anisotropy !== next) {
        t.anisotropy = next;
        t.needsUpdate = true;
      }
    };
    for (const val of Object.values(bank)) {
      if (val && typeof val === 'object' && (val as THREE.MeshStandardMaterial).isMaterial) {
        const m = val as THREE.MeshStandardMaterial;
        clampTex(m.map);
        clampTex(m.normalMap);
        clampTex(m.roughnessMap);
        clampTex(m.metalnessMap);
      }
    }
  };

  return bank;
}
