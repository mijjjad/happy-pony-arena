/* =============================================================================
 * weapons/arcane.js — 第三档：灵力与东方名刀（5 件）
 * -----------------------------------------------------------------------------
 * 这一档开始“有光”，但光必须是从刀上长出来的，不是贴上去：
 *   樱花打刀  —— 粉色柄 + 樱纹 + 花瓣绕刃 + 挥砍时“斩开时空”的白痕
 *   雷切太刀  —— 刀刃上随机游走的电弧 + 雷光
 *   墨玉宝剑  —— 墨色雾刃，挥动时留下一道墨迹
 *   霜月胁差  —— 霜雾 + 冰晶
 *   薙刀·狐火 —— 长柄，蓝色狐火沿刃口燃烧
 * ========================================================================== */
import * as THREE from 'three';
import { defineWeapon } from '../core/builder.js';
import { blades } from '../core/blades.js';
import { PartBuilder, lathe, box, torus, ellipsoid, tube, pathTube, lerp, rand, mergeGeos } from '../core/cg.js';
import {
  europeanGrip, crossguard, pommel, katanaTsuka, tsuba, habaki, tassel, gem, trimBand,
  poleHaft, rivetLine, chain,
} from '../core/kits.js';
import { profileHead, spearHead, warHammerHead, morningStarHead, sakuraTsuba, petalRelief, ribbonBlade, beardedAxeHead } from '../core/heads.js';

const PI = Math.PI;

/* ===================================================== 06 樱花打刀（招牌） */
defineWeapon({
  id: 'katana-sakura',
  name: '樱花打刀 · 时雨',
  nameEn: 'Sakura Katana — Shigure',
  tier: 'arcane', tierName: '灵力',
  type: '打刀', origin: '日本 · 传说',
  mass: 1.15,
  palette: ['#ffb7d5', '#ff5fa2', '#f3e6ef'],
  lore: '刀匠在刃纹里藏了一整棵樱树。挥出去的那一瞬，花瓣落下的速度比时间快——所以被切断的东西，会晚一拍才分开。',
  grip: [0.02, 0.28],
  hand: { roll: 0 },
  fx: {
    label: '樱花 · 断时',
    preset: 'petal', aura: true, mode: 0,
    auraColor: '#ff8fc4', auraColor2: '#fff0f7', auraWidth: 0.004, auraIntensity: 1.15,
    particles: true, presetParticles: 'petal', count: 180,
    particleColor: '#ffc2dc', particleColor2: '#ff4f9c',
    trail: true, trailColor: '#ffd0e4',
    rift: true,           // 斩开时空的白痕
  },
  build({ spec, matFor }) {
    const parts = [];
    // 刃：镐造，sori 弯
    const blade = blades.katana({ len: 0.70, width: 0.038, baseY: 0.30 });
    // 刃上樱纹：顶点色（沿刃身的花瓣浮雕 + 刃纹波浪）
    const p = blade.attributes.position;
    const sh = blade.attributes.aShade;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), x = p.getX(i), z = p.getZ(i);
      // 刃纹（hamon）：波浪状亮带
      const hamon = Math.sin(y * 78 + Math.sin(y * 23) * 2.2) * 0.5 + 0.5;
      let s = sh.getX(i);
      if (Math.abs(x) < 0.0018 && z > 0.004) s *= 0.96 + hamon * 0.10;
      // 樱花瓣：沿刃身分布的浅浮雕（用高频函数模拟）
      const petal = Math.sin(y * 61) * Math.sin(Math.atan2(z + 0.01, y * 3) * 5);
      if (petal > 0.86) s *= 1.06;
      sh.setX(i, s);
    }
    blade.computeVertexNormals();
    sh.needsUpdate = true;

    // 柄：粉色柄卷（用户点名要的粉柄）
    parts.push(...katanaTsuka({
      y0: 0.028, y1: 0.286, r: 0.0175, flatten: 0.70, sori: 0.026,
      itoMat: 'fabric-pink', woodMat: 'wood-pink', metalMat: 'gold', wrapTurns: 12,
      itoColor: '#ff6fae',
    }));
    // 镡：樱花形铁盘 + 金色花蕊浮雕
    parts.push(...sakuraTsuba({ y: 0.30, R: 0.041, mat: 'iron', rimMat: 'gold', thickness: 0.005 }));
    // 吞口
    parts.push(...habaki({ y0: 0.306, h: 0.03, w: 0.03, d: 0.010, mat: 'gold' }));
    // 刀身中段的樱纹金具（笄/小柄的鞘）
    const kozuka = new PartBuilder('kozuka', 'gold');
    kozuka.add(box(0.006, 0.075, 0.006, { pos: [0.012, 0.322, -0.018], rot: [0, 0, 0.02] }));
    parts.push(kozuka);
    // 刃面浅浮雕樱花（沿刃身 3 处）
    const relief = new PartBuilder('sakura-engrave', 'gold');
    for (const [yy, s2] of [[0.52, 1], [0.66, -1], [0.86, 1]]) {
      const rg = petalRelief({ r: 0.0085, thickness: 0.0005 });
      rg.rotateX(Math.PI / 2);
      rg.translate(s2 * 0.0016, yy, 0.006);
      relief.add(rg);
    }
    parts.push(relief);
    // 目贯宝石
    parts.push(gem([0.012, 0.16, 0.010], 0.006, { mat: 'gem-ruby' }));
    return {
      bladeGeo: blade, parts,
      materials: {
        'fabric-pink': { kind: 'fabric', color: '#ff8fc0', clearcoat: 0.25 },
        'wood-pink': { kind: 'wood', color: '#e79bb0' },
      },
    };
  },
});

/* ===================================================== 07 雷切太刀 */
defineWeapon({
  id: 'tachi-raikiri',
  name: '雷切太刀',
  nameEn: 'Raikiri — Lightning Cutter',
  tier: 'arcane', tierName: '灵力',
  type: '太刀', origin: '日本 · 名刀',
  mass: 1.28,
  palette: ['#8fe9ff', '#c8a4ff', '#2b3448'],
  lore: '传说它曾劈开落下的雷。刀身上永远有电弧在爬，握柄却是冷的。',
  grip: [0.02, 0.30],
  hand: { roll: 0 },
  fx: {
    label: '雷电',
    preset: 'storm', aura: true, mode: 3,
    auraColor: '#7fd6ff', auraColor2: '#e6f6ff', auraWidth: 0.0026, auraIntensity: 1.3,
    particles: true, presetParticles: 'spark', count: 110,
    particleColor: '#9fe4ff', particleColor2: '#ffffff',
    lightning: true, lightningColor: '#a8ecff', lightningIntensity: 1.4,
    trail: true, trailColor: '#9fe4ff',
  },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.tachi({ len: 0.73, width: 0.030, baseY: 0.32, sori: 0.038 });
    // 刃上刻雷纹（顶点色）
    const p = blade.attributes.position, sh = blade.attributes.aShade;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const bolt = Math.sin(y * 130) * Math.sin(y * 47 + 1.2);
      if (bolt > 0.5) sh.setX(i, sh.getX(i) * 1.12);
    }
    blade.computeVertexNormals();
    sh.needsUpdate = true;

    parts.push(...katanaTsuka({ y0: 0.03, y1: 0.30, r: 0.0155, flatten: 0.68, sori: 0.013, itoMat: 'fabric', woodMat: 'wood', metalMat: 'steelDark', wrapTurns: 12 }));
    parts.push(...tsuba({ y: 0.32, R: 0.042, mat: 'steelDark', shape: 'round', thickness: 0.005, rimMat: 'steel' }));
    parts.push(...habaki({ y0: 0.326, h: 0.032, w: 0.029, d: 0.010, mat: 'steel' }));
    // 柄头的雷纹金具
    const cap = new PartBuilder('cap', 'steel');
    cap.add(ellipsoid(0.014, 0.012, 0.010, { pos: [0, 0.30, 0.014], w: 8, h: 6 }));
    parts.push(cap);
    return { bladeGeo: blade, parts };
  },
});

/* ===================================================== 08 墨玉宝剑 */
defineWeapon({
  id: 'jian-moyu',
  name: '墨玉剑',
  nameEn: 'Ink Jade Jian',
  tier: 'arcane', tierName: '灵力',
  type: '双刃剑', origin: '中国 · 道家',
  mass: 0.95,
  palette: ['#1b1820', '#6b4fa0', '#e6e0f0'],
  lore: '剑身是一整块墨玉磨出来的。它不反光——它把光吸进去，挥动时甩出一线墨色的夜。',
  grip: [0.02, 0.21],
  hand: { roll: 0 },
  fx: {
    label: '墨雾',
    preset: 'ink', aura: true, mode: 6,
    auraColor: '#3a2350', auraColor2: '#9b7bd0', auraWidth: 0.0057, auraIntensity: 1.0,
    particles: true, presetParticles: 'ash', count: 120,
    particleColor: '#2a1b3d', particleColor2: '#8f6ac0',
    trail: true, trailColor: '#b39ce0',
    runeRing: { r: 0.036, y: 0.235, color: '#a98cff', runes: 8, spin: 1.1 },
  },
  build({ spec, matFor }) {
    const parts = [];
    // 直身双刃，细长
    const blade = blades.longsword({ len: 0.86, width: 0.036, thickness: 0.008, baseY: 0.24, segments: 36 });
    // 剑柄：黑檀 + 玉箍
    parts.push(...europeanGrip({ y0: 0.04, y1: 0.215, r: 0.0145, flatten: 0.72, coreMat: 'wood-dark', wrapMat: 'fabric', wrapTurns: 8, ferruleMat: 'brass' }));
    // 中式护手：短而宽的“剑格”
    const guard = new PartBuilder('guard', 'brass');
    guard.add(box(0.052, 0.020, 0.030, { segments: 2, bevel: 0.006, pos: [0, 0.228, 0] }));
    guard.add(ellipsoid(0.030, 0.008, 0.014, { pos: [0, 0.238, 0], w: 10, h: 6 }));
    parts.push(guard);
    // 剑首：玉璧
    const p = new PartBuilder('pommel', 'gem-jade');
    p.add(torus(0.021, 0.008, { radial: 8, tubular: 20, scale: [1, 1, 0.7], pos: [0, 0.015, 0] }));
    parts.push(p);
    // 剑穗
    parts.push(tassel({ x: 0, y: 0.02, z: 0, len: 0.13, r: 0.0055, mat: 'fabric' }));
    return { bladeGeo: blade, parts, materials: { 'wood-dark': { kind: 'wood', color: '#2a2018' } } };
  },
});

/* ===================================================== 09 霜月胁差 */
defineWeapon({
  id: 'wakizashi-frost',
  name: '霜月胁差',
  nameEn: 'Frostmoon Wakizashi',
  tier: 'arcane', tierName: '灵力',
  type: '短刀', origin: '日本 · 冬',
  mass: 0.72,
  palette: ['#bfe8ff', '#ffffff', '#33406b'],
  lore: '刃上结的霜不是天气造成的。它在任何季节都结，握久了手会失去知觉。',
  grip: [0.02, 0.20],
  hand: { roll: 0 },
  fx: {
    label: '霜雾',
    preset: 'frost', aura: true, mode: 2,
    auraColor: '#8fd7ff', auraColor2: '#ffffff', auraWidth: 0.0035, auraIntensity: 1.0,
    particles: true, presetParticles: 'mist', count: 90,
    particleColor: '#cfeaff', particleColor2: '#ffffff',
    trail: true, trailColor: '#bfe8ff',
  },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.wakizashi({ len: 0.47, width: 0.029, baseY: 0.22 });
    parts.push(...katanaTsuka({ y0: 0.025, y1: 0.20, r: 0.014, flatten: 0.66, sori: 0.008, itoMat: 'fabric-blue', woodMat: 'bone', metalMat: 'steel', wrapTurns: 10 }));
    parts.push(...tsuba({ y: 0.218, R: 0.034, mat: 'steel', shape: 'round', thickness: 0.004, rimMat: null }));
    parts.push(...habaki({ y0: 0.224, h: 0.024, w: 0.026, d: 0.009, mat: 'steel' }));
    return { bladeGeo: blade, parts, materials: { 'fabric-blue': { kind: 'fabric', color: '#7fa8d8' } } };
  },
});

/* ===================================================== 10 薙刀·狐火 */
defineWeapon({
  id: 'naginata-foxfire',
  name: '薙刀 · 狐火',
  nameEn: 'Naginata of Foxfire',
  tier: 'arcane', tierName: '灵力',
  type: '长柄刀', origin: '日本 · 神社',
  mass: 2.6,
  palette: ['#6fd8ff', '#ffb45c', '#25324a'],
  lore: '稻荷神社的巫女用它扫开夜里的东西。刀脊上烧着的蓝火不是火，是照亮“不该存在之物”的光。',
  grip: [0.1, 0.62],
  hand: { roll: 0 },
  fx: {
    label: '狐火',
    preset: 'flame', aura: true, mode: 1,
    auraColor: '#4fd2ff', auraColor2: '#ffe9b0', auraWidth: 0.0048, auraIntensity: 1.15,
    particles: true, presetParticles: 'ember', count: 130,
    particleColor: '#5fd8ff', particleColor2: '#ffcf7a',
    trail: true, trailColor: '#8fe6ff',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 薙刀刃：细长弯刃
    const head = profileHead({
      inner: (t) => ({ y: lerp(1.36, 1.86, t), z: -0.012 }),
      outer: (t) => {
        const y = lerp(1.36, 1.87, t);
        const z = 0.052 * Math.sin(Math.pow(t, 0.7) * Math.PI * 0.92) + 0.008;
        return { y, z };
      },
      rows: 24, cols: 8, thick: 0.012, edgeThick: 0.0011,
      shadeFn: (y, z, t, u) => 1 - 0.1 * (1 - u) + (u > 0.92 ? 0.12 : 0),
    });
    parts.push(...poleHaft({ y0: 0.03, y1: 1.52, r: 0.0145, mat: 'wood-laquer', wrapMat: 'fabric', wraps: 14, ferruleMat: 'brass', butt: false }));
    // 刃与柄的过渡（中茎）金具
    const collar = new PartBuilder('collar', 'brass');
    collar.add(lathe([[0.017, 0], [0.020, 0.008], [0.019, 0.05], [0.015, 0.07]], { segments: 12, pos: [0, 1.50, 0] }));
    parts.push(collar);
    // 尾部石突
    const butt = new PartBuilder('butt', 'brass');
    butt.add(lathe([[0.016, 0], [0.019, 0.01], [0.014, 0.06], [0, 0.10]], { segments: 10, pos: [0, -0.03, 0] }));
    parts.push(butt);
    // 红白绳结
    const knot = new PartBuilder('knot', 'fabric');
    knot.add(torus(0.018, 0.003, { radial: 4, tubular: 12, pos: [0, 1.40, 0], rot: [PI / 2, 0, 0] }));
    parts.push(knot);
    const headPart = new PartBuilder('naginata-head', 'blade');
    headPart.add(head.geo);
    parts.push(headPart);
    return {
      bladeGeo: head.geo, parts, edgeCurve: head.edgeCurve,
      materials: { 'wood-laquer': { kind: 'wood', color: '#2c1c12', roughness: 0.3, clearcoat: 0.8 } },
    };
  },
});


/* ==================================================== 06 烈焰大剑 */
defineWeapon({
  id: 'ember-greatsword',
  name: '烬火大剑',
  nameEn: 'Embergreat — Cinder Oath',
  tier: 'arcane', tierName: '灵力',
  type: '双手大剑', origin: '火山口 · 铸剑师遗作',
  mass: 3.9,
  palette: ['#ff7a3a', '#ffd0a0', '#2a1a14'],
  lore: '剑身是冷却到一半就被抽出来的熔岩。它一直在“想”重新变回岩浆。',
  grip: [0.06, 0.34],
  hand: { roll: 0 },
  fx: {
    label: '烬火 · 熔流',
    preset: 'flame', aura: true, mode: 1,
    auraColor: '#ff6a28', auraColor2: '#ffd79a', auraWidth: 0.0062, auraIntensity: 1.35,
    particles: true, presetParticles: 'ember', count: 120,
    particleColor: '#ff8a3a', particleColor2: '#ffdda0',
    trail: true, trailColor: '#ff8a4a',
    lightning: false,
  },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.zweihander({ len: 1.24, width: 0.078, thickness: 0.011, baseY: 0.36, section: 'shinogi' });
    // 剑身中段的“熔流槽”：一条发光的凹线
    const channel = new PartBuilder('lava-channel', 'lava-core');
    channel.add(box(0.012, 1.05, 0.004, { pos: [0, 0.94, 0], segments: 1 }));
    parts.push(channel);
    // 护手：烧红的铁
    parts.push(...crossguard({ y: 0.36, width: 0.28, thick: 0.020, depth: 0.032, mat: 'scorched-iron', tipsUp: 0.018, taper: 0.55 }));
    parts.push(...europeanGrip({ y0: 0.05, y1: 0.345, r: 0.018, flatten: 0.78, coreMat: 'charred-wood', wrapMat: 'fabric-ash', wrapTurns: 9, ferruleMat: 'scorched-iron' }));
    parts.push(pommel('sphere', { y: 0.03, r: 0.028, mat: 'scorched-iron' }));
    // 剑身上的裂纹（几条细的不规则暗线）
    const cracks = new PartBuilder('cracks', 'ember-line');
    for (let i = 0; i < 7; i++) {
      const y = 0.50 + i * 0.13;
      const sx = (i % 2 ? 1 : -1) * 0.016;
      cracks.add(box(0.0018, 0.09, 0.0016, { pos: [sx, y, 0.006], rot: [0, 0, 0.4 + i * 0.3] }));
    }
    parts.push(cracks);
    return {
      bladeGeo: blade, parts,
      materials: {
        'lava-core': { kind: 'steel', color: '#ff5a1e', emissive: '#ff4a10', emissiveIntensity: 2.4, roughness: 0.5, metalness: 0.4 },
        'ember-line': { kind: 'steel', color: '#ffb060', emissive: '#ff8a30', emissiveIntensity: 1.6 },
        'scorched-iron': { kind: 'iron', color: '#3a3532', roughness: 0.68, metalness: 0.8 },
        'charred-wood': { kind: 'wood', color: '#241c18' },
        'fabric-ash': { kind: 'fabric', color: '#4a4340' },
      },
    };
  },
});

/* ==================================================== 07 霜噬细剑 */
defineWeapon({
  id: 'frost-rapier',
  name: '霜噬细剑',
  nameEn: 'Frostbite Rapier',
  tier: 'arcane', tierName: '灵力',
  type: '刺剑', origin: '北方 · 冰宫护卫',
  mass: 0.95,
  palette: ['#a8dcff', '#eaf8ff', '#2a3a4a'],
  lore: '刺进去的时候听不见声音。血迹会在伤口周围结成一圈白霜。',
  grip: [0.03, 0.16],
  hand: { roll: 0 },
  fx: {
    label: '霜噬 · 冰棱',
    preset: 'frost', aura: true, mode: 2,
    auraColor: '#7fd0ff', auraColor2: '#eafaff', auraWidth: 0.0038, auraIntensity: 1.3,
    particles: true, presetParticles: 'frost', count: 90,
    particleColor: '#a8e0ff', particleColor2: '#ffffff',
    trail: true, trailColor: '#bfe8ff',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 极细的四棱刺剑身
    const blade = blades.longsword({
      len: 1.02, width: 0.017, thickness: 0.0085, baseY: 0.20, section: 'diamond', segments: 30,
      widthProfile: [[0, 0.55], [0.06, 0.95], [0.3, 1.0], [0.75, 0.7], [1, 0.0]],
    });
    // 护手：细长的环形护指（swept hilt）
    const hilt = new PartBuilder('swept-hilt', 'frost-brass');
    for (const s of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        pts.push({
          x: 0, y: 0.208 - t * 0.02, z: s * (0.012 + Math.sin(t * PI * 0.85) * 0.055),
        });
      }
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        pts.push({ x: 0, y: 0.208 - t * 0.13, z: s * (0.012 + (1 - t) * 0.012) });
      }
      hilt.add(pathTube(pts, 0.0032, { sides: 5 }));
    }
    hilt.add(ellipsoid(0.014, 0.010, 0.018, { pos: [0, 0.213, 0], w: 10, h: 6 }));
    parts.push(hilt);
    parts.push(...europeanGrip({ y0: 0.03, y1: 0.20, r: 0.0128, flatten: 0.88, coreMat: 'ice-wood', wrapMat: 'frost-cloth', wrapTurns: 10, ferruleMat: 'frost-brass' }));
    parts.push(pommel('sphere', { y: 0.014, r: 0.020, mat: 'frost-brass' }));
    // 剑身上的冰棱（几片薄冰，沿刃口生长）
    const rime = new PartBuilder('rime', 'ice');
    for (let i = 0; i < 9; i++) {
      const y = 0.34 + i * 0.075;
      const s = i % 2 ? 1 : -1;
      const g = lathe([[0.001, 0], [0.008, 0.012], [0.004, 0.030], [0, 0.042]], { segments: 4 });
      g.rotateX(s * PI / 2);
      g.translate(0.004, y, 0);
      rime.add(g);
    }
    parts.push(rime);
    return {
      bladeGeo: blade, parts,
      materials: {
        'frost-brass': { kind: 'brass', color: '#b8d8e8', roughness: 0.26 },
        'ice-wood': { kind: 'wood', color: '#2c3c48' },
        'frost-cloth': { kind: 'fabric', color: '#dfeef7' },
        ice: { kind: 'obsidian', color: '#cfeaff', roughness: 0.06, clearcoat: 1.0, metalness: 0.2 },
      },
    };
  },
});

/* ==================================================== 08 雷牙巨斧 */
defineWeapon({
  id: 'thunder-fang',
  name: '雷牙巨斧',
  nameEn: 'Thunderfang',
  tier: 'arcane', tierName: '灵力',
  type: '双手战斧', origin: '北欧 · 雷神祭坛',
  mass: 4.6,
  palette: ['#9fd0ff', '#e8f4ff', '#3a3a44'],
  lore: '斧刃上缠着一条没劈完的闪电。它每次落下，云层都会亮一下。',
  grip: [0.10, 0.52],
  hand: { roll: 0 },
  fx: {
    label: '雷霆 · 电弧',
    preset: 'storm', aura: true, mode: 3,
    auraColor: '#7fb8ff', auraColor2: '#eaf4ff', auraWidth: 0.0055, auraIntensity: 1.4,
    particles: true, presetParticles: 'spark', count: 110,
    particleColor: '#a8d8ff', particleColor2: '#ffffff',
    trail: true, trailColor: '#c0e0ff',
    lightning: true, lightningColor: '#bfe0ff', lightningIntensity: 1.7,
  },
  build({ spec, matFor }) {
    const parts = [];
    const axe = beardedAxeHead({ y0: 1.02, height: 0.38, reach: 0.20, thick: 0.050 });
    // 斧背上的雷纹浮雕
    const runes = new PartBuilder('runes', 'rune-glow');
    for (let i = 0; i < 5; i++) {
      const y = 0.92 + i * 0.075;
      runes.add(box(0.004, 0.030, 0.004, { pos: [0.026, y, 0.03], rot: [0, 0, (i % 2 ? 1 : -1) * 0.55] }));
      runes.add(box(0.004, 0.030, 0.004, { pos: [-0.026, y, 0.03], rot: [0, 0, (i % 2 ? -1 : 1) * 0.55] }));
    }
    parts.push(runes);
    parts.push(...poleHaft({ y0: 0.04, y1: 1.10, r: 0.0195, mat: 'storm-ash', wrapMat: 'leather-dark', wraps: 14, ferruleMat: 'storm-brass', butt: false }));
    const butt = new PartBuilder('butt', 'storm-brass');
    butt.add(lathe([[0.022, 0], [0.026, 0.010], [0.018, 0.032], [0, 0.075]], { segments: 10, pos: [0, -0.03, 0] }));
    parts.push(butt);
    return {
      bladeGeo: null,
      parts: [(() => { const pb = new PartBuilder('axe-head', 'storm-steel'); pb.add(axe.geo); return pb; })(), ...parts],
      edgeCurve: axe.edgeCurve,
      materials: {
        'storm-steel': { kind: 'steel', color: '#c8d6e4', roughness: 0.24, metalness: 1.0 },
        'storm-ash': { kind: 'wood', color: '#3a3228' },
        'storm-brass': { kind: 'brass', color: '#c8b070' },
        'leather-dark': { kind: 'leather', color: '#2e2620' },
        'rune-glow': { kind: 'steel', color: '#bfe0ff', emissive: '#7fc0ff', emissiveIntensity: 1.8, roughness: 0.4 },
      },
    };
  },
});

/* ==================================================== 09 月影双刃 */
defineWeapon({
  id: 'moon-shadow',
  name: '月影双刃',
  nameEn: 'Moon Shadow Twins',
  tier: 'arcane', tierName: '灵力',
  type: '双持短剑', origin: '月神教团',
  mass: 1.4,
  palette: ['#cdb8ff', '#f0e8ff', '#2a2438'],
  lore: '两把，一明一暗。亮的那把砍人，暗的那把砍影子。',
  grip: [0.03, 0.17],
  hand: { roll: 0 },
  fx: {
    label: '月影 · 双辉',
    preset: 'void', aura: true, mode: 4,
    auraColor: '#a98cff', auraColor2: '#f0e8ff', auraWidth: 0.0042, auraIntensity: 1.2,
    particles: true, presetParticles: 'mist', count: 80,
    particleColor: '#c0a8ff', particleColor2: '#ffffff',
    trail: true, trailColor: '#d8c8ff',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 主刃：细长微弯
    const blade = blades.saber({ len: 0.58, width: 0.028, thickness: 0.008, baseY: 0.19, sori: 0.042 });
    // 第二刃：镜像、稍微错位
    const blade2 = blade.clone();
    blade2.rotateZ(Math.PI);
    blade2.translate(0, 0.02, 0.052);
    // 护手
    const guard = new PartBuilder('crescent-guard', 'moon-silver');
    const arc = new THREE.TorusGeometry(0.048, 0.0055, 6, 22, PI * 1.15);
    arc.rotateY(PI / 2);
    arc.rotateZ(PI * 0.42);
    arc.translate(0, 0.196, 0);
    guard.add(arc);
    parts.push(guard);
    parts.push(...europeanGrip({ y0: 0.02, y1: 0.188, r: 0.0135, flatten: 0.8, coreMat: 'night-wood', wrapMat: 'moon-cloth', wrapTurns: 8, ferruleMat: 'moon-silver' }));
    // 柄首：月牙
    const moon = new PartBuilder('moon-pommel', 'moon-silver');
    const mp = new THREE.TorusGeometry(0.022, 0.0045, 6, 18, PI * 1.35);
    mp.rotateY(PI / 2);
    mp.translate(0, 0.012, 0);
    moon.add(mp);
    parts.push(moon);
    return {
      bladeGeo: mergeGeos([blade, blade2]), parts,
      materials: {
        'moon-silver': { kind: 'steel', color: '#dfe4f2', roughness: 0.18, metalness: 1.0 },
        'night-wood': { kind: 'wood', color: '#251f2e' },
        'moon-cloth': { kind: 'fabric', color: '#b8a8e8' },
      },
    };
  },
});

/* ==================================================== 10 血月弯刀 */
defineWeapon({
  id: 'blood-moon',
  name: '血月弯刀',
  nameEn: 'Bloodmoon Falchion',
  tier: 'arcane', tierName: '灵力',
  type: '单刃弯刀', origin: '沙漠 · 血月教派',
  mass: 1.6,
  palette: ['#d02a3a', '#ffb0b8', '#241418'],
  lore: '刀身的弧线是照着血月画的。月圆那一夜它最锋利——也最饿。',
  grip: [0.03, 0.19],
  hand: { roll: 0 },
  fx: {
    label: '血月 · 猩潮',
    preset: 'void', aura: true, mode: 4,
    auraColor: '#e0304a', auraColor2: '#ffc0c8', auraWidth: 0.0055, auraIntensity: 1.25,
    particles: true, presetParticles: 'ember', count: 90,
    particleColor: '#e04050', particleColor2: '#ffb0b8',
    trail: true, trailColor: '#ff6a7a',
    rift: true,
  },
  build({ spec, matFor }) {
    const parts = [];
    // 血月弯刀：宽刃、刀背近直、刃口大弧，刀尖上挑
    const blade = ribbonBlade({
      centerline: (t) => ({ y: 0.20 + 0.66 * t, z: 0.02 + 0.10 * Math.pow(t, 2.2) }),
      wIn: (t) => lerp(0.030, 0.026, Math.sin(t * PI * 0.8)) * (t > 0.9 ? (1 - t) / 0.1 : 1) + 0.002,
      wOut: (t) => lerp(0.016, 0.072, Math.sin(Math.pow(t, 0.7) * PI * 0.92)) * (t > 0.87 ? (1 - t) / 0.13 : 1) + 0.0015,
      thick: 0.011, rows: 34, cols: 9,
      shadeFn: (t, u) => 1 - 0.10 * (1 - u) + (u > 0.9 ? 0.15 : 0),
    });
    // 护手：锯齿状（血月教派的标志）
    const guard = new PartBuilder('spiked-guard', 'blood-iron');
    for (let i = -2; i <= 2; i++) {
      guard.add(tube([i * 0.020, 0.20, 0.004], [i * 0.026, 0.20, 0.030], 0.006, { r2: 0.001, segments: 5 }));
    }
    guard.add(box(0.070, 0.012, 0.026, { segments: 2, bevel: 0.002, pos: [0, 0.20, 0] }));
    parts.push(guard);
    parts.push(...europeanGrip({ y0: 0.02, y1: 0.195, r: 0.0155, flatten: 0.75, coreMat: 'blood-wood', wrapMat: 'blood-cloth', wrapTurns: 10, ferruleMat: 'blood-iron' }));
    // 柄首：一颗红宝石
    const pom = new PartBuilder('pommel', 'blood-iron');
    pom.add(ellipsoid(0.026, 0.020, 0.024, { pos: [0, 0.012, 0], w: 12, h: 8 }));
    parts.push(pom);
    const gem = new PartBuilder('pommel-gem', 'gem-ruby');
    gem.add(ellipsoid(0.011, 0.013, 0.011, { pos: [0, 0.012, 0.022], w: 10, h: 8 }));
    parts.push(gem);
    // 刃根的“血槽”
    const groove = new PartBuilder('blood-groove', 'blood-glow');
    groove.add(box(0.0035, 0.44, 0.0035, { pos: [0, 0.44, 0.012] }));
    parts.push(groove);
    return {
      bladeGeo: blade.geo, parts, edgeCurve: blade.edgeCurve,
      materials: {
        'blood-iron': { kind: 'iron', color: '#4a2a30', roughness: 0.5, metalness: 0.85 },
        'blood-wood': { kind: 'wood', color: '#2a1418' },
        'blood-cloth': { kind: 'fabric', color: '#7a1e28' },
        'blood-glow': { kind: 'steel', color: '#ff4050', emissive: '#e02030', emissiveIntensity: 1.5, roughness: 0.4 },
      },
    };
  },
});
