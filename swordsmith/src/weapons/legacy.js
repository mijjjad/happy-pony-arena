/* =============================================================================
 * weapons/legacy.js — 第一档：黑铁与凡兵（5 件）
 * -----------------------------------------------------------------------------
 * 共同点：没有任何魔法光。全靠材质、形制、缠绳、锈蚀、金工细活。
 * 验收：只看截图能不能一眼认出这是哪种兵器、哪个时代、怎么用。
 * ========================================================================== */
import * as THREE from 'three';
import { defineWeapon } from '../core/builder.js';
import { blades } from '../core/blades.js';
import { PartBuilder, lathe, box, torus, ellipsoid, tube, pathTube, sweep, shadeGeo, lerp, rand, mergeGeos } from '../core/cg.js';
import {
  europeanGrip, crossguard, pommel, tassel, chain, rivetLine, trimBand, dishGuard,
  poleHaft, knuckleBow, katanaTsuka,
} from '../core/kits.js';
import { beardedAxeHead, warAxeHead, guandaoHead, spearHead, scytheHead, sickleHead, warHammerHead, morningStarHead, kanaboHead, chakramHead, ribbonBlade, sakuraTsuba } from '../core/heads.js';

const PI = Math.PI;

/* ============================================================ 01 黑铁长剑 */
defineWeapon({
  id: 'iron-longsword',
  name: '黑铁长剑',
  nameEn: 'Blackiron Longsword',
  tier: 'iron', tierName: '黑铁',
  type: '双手剑', origin: '欧洲 · 平民军械',
  mass: 1.55,
  palette: ['#3a3d44', '#6b5443', '#8a6b4a'],
  lore: '这不是贵族的剑。铁匠用最便宜的碳钢打了它，刀身上还留着上一场雨的水锈。',
  grip: [0.05, 0.30],
  hand: { roll: 0.0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.longsword({
      len: 0.98, width: 0.052, thickness: 0.011, baseY: 0.30,
      shadeFn: (v) => {
        const n = Math.sin(v.y * 37 + v.z * 61) * Math.sin(v.y * 13 - v.x * 29);
        let s = 1;
        if (n > 0.55) s *= 0.82 - (n - 0.55) * 0.4;
        if (v.z < -0.015 && v.y < 0.5) s *= 0.9;
        return s;
      },
    });
    // 刃身缺口（打过的痕迹）
    const p = blade.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i);
      if (y > 0.52 && y < 0.53 && Math.abs(z) > 0.018) p.setZ(i, z - Math.sign(z) * 0.0035);
      if (y > 0.88 && y < 0.885 && Math.abs(z) > 0.019) p.setZ(i, z - Math.sign(z) * 0.002);
    }
    blade.computeVertexNormals();
    parts.push(...crossguard({ y: 0.30, width: 0.235, thick: 0.017, depth: 0.03, mat: 'iron', tipsUp: 0.01, taper: 0.5 }));
    parts.push(...europeanGrip({ y0: 0.045, y1: 0.29, r: 0.017, flatten: 0.75, coreMat: 'leather', wrapMat: 'leather', wrapTurns: 10, ferruleMat: 'iron' }));
    parts.push(pommel('wheel', { y: 0.004, r: 0.028, mat: 'iron', flatten: 0.85 }));
    parts.push(rivetLine([0, 0.31, 0.018], [0, 0.31, -0.018], 3, 0.004, { mat: 'iron' }));
    return { bladeGeo: blade, parts };
  },
});

/* ============================================================ 02 维京胡须斧 */
defineWeapon({
  id: 'viking-bearded-axe',
  name: '维京胡须斧',
  nameEn: 'Bearded Axe of the North',
  tier: 'iron', tierName: '黑铁',
  type: '战斧', origin: '北欧 · 8–10 世纪',
  mass: 1.35,
  palette: ['#5c4a35', '#4a4d53', '#3a3d44'],
  lore: '斯堪的纳维亚的农夫用它砍柴，也用它劈开盾牌。“胡须”是那下垂的刃口——能钩住敌人的盾沿。',
  grip: [0.14, 0.52],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    const head = beardedAxeHead({ y0: 0.94, height: 0.31, reach: 0.155, thick: 0.034 });
    // 柄：白蜡木，轻微弯
    parts.push(...poleHaft({ y0: 0.03, y1: 1.02, r: 0.0165, mat: 'wood', wrapMat: 'leather', wraps: 14, ferruleMat: 'iron', butt: false }));
    // 斧眼上下两道铁箍（真实斧头在柄上的固定方式）
    const socket = new PartBuilder('socket', 'iron');
    socket.add(lathe([[0.0195, 0], [0.0235, 0.008], [0.0235, 0.032], [0.0195, 0.04]], { segments: 14, pos: [0, 0.975, 0] }));
    socket.add(lathe([[0.0195, 0], [0.0235, 0.008], [0.0235, 0.030], [0.0195, 0.038]], { segments: 14, pos: [0, 1.145, 0] }));
    parts.push(socket);
    // 尾部石突
    const butt = new PartBuilder('butt', 'iron');
    butt.add(lathe([[0.019, 0], [0.0205, 0.008], [0.016, 0.02], [0.0, 0.055]], { segments: 10, pos: [0, -0.025, 0] }));
    parts.push(butt);
    const headPart = new PartBuilder('axe-head', 'axe-iron');
    headPart.add(head.geo);
    parts.push(headPart);
    // 柄上装饰皮条
    const wrap = new PartBuilder('haft-wrap', 'leather');
    for (let i = 0; i < 10; i++) {
      const y = 0.40 + i * 0.031;
      wrap.add(torus(0.0172, 0.0028, { radial: 4, tubular: 10, pos: [0, y, 0], rot: [PI / 2, 0.5, 0] }));
    }
    parts.push(wrap);
    // 斧头直接作为零件挂 axe-iron 材质（不能用 bladeGeo，那条会强制走 blade 材质）
    return {
      bladeGeo: null, parts, edgeCurve: head.edgeCurve,
      materials: { 'axe-iron': { kind: 'iron', color: '#4a4f57', roughness: 0.62, metalness: 0.82, envMapIntensity: 0.55 } },
    };
  },
});

/* ============================================================ 03 唐横刀 */
defineWeapon({
  id: 'tang-hengdao',
  name: '唐横刀',
  nameEn: 'Tang Hèngdāo',
  tier: 'iron', tierName: '黑铁',
  type: '单手刀', origin: '唐 · 中国',
  mass: 1.1,
  palette: ['#8a6b45', '#c9a26a', '#4a3a2c'],
  lore: '直身、直背、无弯。唐代军士与水手都用它。刀首的环是挂绳的，也是最后一击的配重。',
  grip: [0.03, 0.22],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.dao({ len: 0.84, width: 0.034, thickness: 0.0075, sori: 0.006, baseY: 0.238 });
    parts.push(...europeanGrip({ y0: 0.05, y1: 0.21, r: 0.015, flatten: 0.7, coreMat: 'wood', wrapMat: 'leather', wrapTurns: 6, ferruleMat: 'brass', ferrules: false }));
    parts.push(...crossguard({ y: 0.232, width: 0.085, thick: 0.011, depth: 0.024, mat: 'brass', tipsUp: 0.004, taper: 0.72, block: true, blockH: 0.018 }));
    parts.push(pommel('ring', { y: 0.006, r: 0.026, mat: 'brass', flatten: 0.9 }));
    // 环与刀头的连接颈
    const neck = new PartBuilder('neck', 'brass');
    neck.add(lathe([[0.009, 0], [0.011, 0.005], [0.011, 0.02], [0.009, 0.024]], { segments: 10, pos: [0, 0.028, 0] }));
    parts.push(neck);
    // 刀根金具（鞘口对应件）
    const fit = new PartBuilder('fittings', 'brass');
    fit.add(lathe([[0.019, 0], [0.0205, 0.004], [0.0205, 0.018], [0.019, 0.022]], { segments: 12, pos: [0, 0.24, 0] }));
    parts.push(fit);
    return { bladeGeo: blade, parts };
  },
});

/* ============================================================ 04 农夫战镰 */
defineWeapon({
  id: 'war-scythe',
  name: '农夫战镰',
  nameEn: 'Peasant War Scythe',
  tier: 'iron', tierName: '黑铁',
  type: '长柄镰', origin: '欧洲 · 农民起义',
  mass: 2.4,
  palette: ['#4a3a2c', '#3a3d44', '#5c4a35'],
  lore: '把镰刀从柄上卸下来、竖着装回去——农民军就这么干。一面是收割，一面是收命。',
  grip: [0.10, 0.55],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    const head = scytheHead({ len: 1.0, y0: 1.30, curve: 0.5, width: 0.062, thick: 0.007, rise: 0.24 });
    const bladePart = new PartBuilder('scythe-blade', 'blade');
    bladePart.add(head.geo);
    parts.push(bladePart);
    parts.push(...poleHaft({ y0: 0.04, y1: 1.42, r: 0.017, mat: 'wood', wrapMat: 'leather', wraps: 12, ferruleMat: 'iron', butt: false }));
    // 两截接柄的铁箍（真实战镰就是两截拼的）
    const fer = new PartBuilder('join', 'iron');
    fer.add(lathe([[0.0205, 0], [0.023, 0.008], [0.023, 0.05], [0.0205, 0.058]], { segments: 12, pos: [0, 0.86, 0] }));
    fer.add(lathe([[0.019, 0], [0.022, 0.01], [0.021, 0.10], [0.0185, 0.12]], { segments: 12, pos: [0, 1.26, 0] }));
    parts.push(fer);
    const butt = new PartBuilder('butt', 'iron');
    butt.add(lathe([[0.019, 0], [0.021, 0.008], [0.016, 0.022], [0.0, 0.06]], { segments: 10, pos: [0, -0.03, 0] }));
    parts.push(butt);
    return { bladeGeo: head.geo, parts, edgeCurve: head.edgeCurve };
  },
});

/* ============================================================ 05 关刀 */
defineWeapon({
  id: 'guandao',
  name: '偃月关刀',
  nameEn: 'Guandao — Crescent Moon',
  tier: 'iron', tierName: '黑铁',
  type: '长刀', origin: '中国 · 明清',
  mass: 3.2,
  palette: ['#8c2f2f', '#c9a26a', '#2f3a44'],
  lore: '刀背上的锯齿叫“龙鳞”，刀头后的钩叫“龙尾”。不是用来斩的，是用来让对手的后退变成失误。',
  grip: [0.12, 0.72],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    const head = guandaoHead({ y0: 1.32, len: 0.62, width: 0.115, thick: 0.011 });
    parts.push(...poleHaft({ y0: 0.04, y1: 1.38, r: 0.0155, mat: 'wood', wrapMat: 'fabric', wraps: 16, ferruleMat: 'gold', butt: false }));
    // 刀头套筒
    const socket = new PartBuilder('socket', 'gold');
    socket.add(lathe([[0.0175, 0], [0.021, 0.01], [0.021, 0.09], [0.019, 0.12], [0.016, 0.14]], { segments: 14, pos: [0, 1.30, 0] }));
    parts.push(socket);
    // 龙吞口（护手处的兽首）
    const dragon = new PartBuilder('dragon', 'gold');
    dragon.add(ellipsoid(0.022, 0.028, 0.03, { pos: [0, 1.32, 0.02], w: 10, h: 8 }));
    dragon.add(ellipsoid(0.007, 0.007, 0.004, { pos: [-0.014, 1.335, 0.044], w: 6, h: 5, shade: () => 0.2 }));
    dragon.add(ellipsoid(0.007, 0.007, 0.004, { pos: [0.014, 1.335, 0.044], w: 6, h: 5, shade: () => 0.2 }));
    parts.push(dragon);
    // 红缨
    const tasselPart = tassel({ x: 0, y: 1.22, z: 0.0, len: 0.16, r: 0.008, mat: 'fabric' });
    parts.push(tasselPart);
    const headPart = new PartBuilder('guandao-head', 'blade');
    headPart.add(head.geo);
    parts.push(headPart);
    // 刀尾配重锥
    const butt = new PartBuilder('butt', 'gold');
    butt.add(lathe([[0.018, 0], [0.022, 0.006], [0.017, 0.03], [0.0, 0.075]], { segments: 12, pos: [0, -0.032, 0] }));
    parts.push(butt);
    return { bladeGeo: head.geo, parts, edgeCurve: head.edgeCurve };
  },
});


/* ============================================================ 06 钩镰枪 */
defineWeapon({
  id: 'bill-guisarme',
  name: '英式钩镰枪',
  nameEn: 'Bill — the English Hook',
  tier: 'iron', tierName: '黑铁',
  type: '长柄枪', origin: '英格兰 · 农夫与弓手',
  mass: 2.6,
  palette: ['#6a5a44', '#b6bcc6', '#3a3a40'],
  lore: '弓手把它插在阵前。钩住马腿，刃落下去。英格兰人用它赢过很多不该赢的仗。',
  grip: [0.14, 0.62],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    // 主刃：宽背、尖端上挑的长刃
    const head = ribbonBlade({
      centerline: (t) => ({ y: 1.40 + 0.62 * t - 0.10 * Math.pow(t, 3), z: 0.01 + 0.02 * t }),
      wIn: (t) => lerp(0.038, 0.010, Math.pow(t, 1.7)),
      wOut: (t) => lerp(0.012, 0.060, Math.sin(t * PI * 0.75)) * (t > 0.88 ? 0.35 : 1) + 0.002,
      thick: 0.013, rows: 30, cols: 8,
    });
    // 钩：从刃根向 -Z 甩出的尖钩
    const hook = ribbonBlade({
      centerline: (t) => ({ y: 1.46 + 0.10 * Math.sin(t * PI * 0.7), z: -0.02 - 0.20 * Math.pow(t, 0.9) }),
      wIn: (t) => lerp(0.014, 0.002, Math.pow(t, 1.4)),
      wOut: (t) => lerp(0.016, 0.002, Math.pow(t, 1.2)),
      thick: 0.011, rows: 22, cols: 6,
    });
    // 顶部尖刺：一段小方锥
    const spike = new PartBuilder('spike', 'iron');
    spike.add(lathe([[0.012, 0], [0.010, 0.03], [0.005, 0.10], [0, 0.20]], { segments: 6, pos: [0, 1.88, 0.02] }));
    parts.push(spike);
    parts.push(...poleHaft({ y0: 0.04, y1: 1.48, r: 0.0175, mat: 'wood', wrapMat: 'leather', wraps: 13, ferruleMat: 'iron', butt: false }));
    // 刃根两个铁箍
    const coll = new PartBuilder('collar', 'iron');
    coll.add(lathe([[0.021, 0], [0.025, 0.01], [0.024, 0.06], [0.020, 0.075]], { segments: 12, pos: [0, 1.36, 0] }));
    coll.add(lathe([[0.019, 0], [0.022, 0.008], [0.021, 0.045], [0.018, 0.055]], { segments: 12, pos: [0, 1.60, 0] }));
    parts.push(coll);
    const butt = new PartBuilder('butt', 'iron');
    butt.add(lathe([[0.020, 0], [0.023, 0.008], [0.016, 0.025], [0, 0.07]], { segments: 10, pos: [0, -0.02, 0] }));
    parts.push(butt);
    const blade = mergeGeos([head.geo, hook.geo]);
    return { bladeGeo: blade, parts, edgeCurve: head.edgeCurve };
  },
});

/* ============================================================ 07 大太刀 */
defineWeapon({
  id: 'odachi',
  name: '大太刀',
  nameEn: 'Ōdachi — Field Cutter',
  tier: 'iron', tierName: '黑铁',
  type: '双手长刀', origin: '日本 · 南北朝',
  mass: 5.4,
  palette: ['#1e2630', '#c8a05a', '#2a2a30'],
  lore: '出门要两人抬，上阵只砍一刀。太长了，长到拔刀的动作本身就是仪式。',
  grip: [0.10, 0.52],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    const blade = blades.nodachi({ len: 1.72, width: 0.040, thickness: 0.0095, sori: 0.062, baseY: 0.40 });
    parts.push(...katanaTsuka({ y0: 0.05, y1: 0.40, r: 0.0195, wrapMat: 'fabric-dark', diamond: true }));
    // 镡：大圆盘
    parts.push(...sakuraTsuba({ y: 0.405, R: 0.062, mat: 'iron', rimMat: 'gold', thickness: 0.007 }));
    // 柄卷末端的金具
    const kashira = new PartBuilder('kashira', 'gold');
    kashira.add(lathe([[0.020, 0], [0.024, 0.008], [0.022, 0.028], [0.014, 0.040]], { segments: 14, pos: [0, 0.045, 0] }));
    parts.push(kashira);
    // 刀鞘口（habaki）
    const habaki = new PartBuilder('habaki', 'gold');
    habaki.add(box(0.030, 0.055, 0.026, { segments: 2, bevel: 0.003, pos: [0, 0.44, 0] }));
    parts.push(habaki);
    return { bladeGeo: blade, parts, materials: { 'fabric-dark': { kind: 'fabric', color: '#1a1c22' } } };
  },
});

/* ============================================================ 08 罗斯弯刀 */
defineWeapon({
  id: 'shashka',
  name: '哥萨克恰西克',
  nameEn: 'Shashka — Cossack Sabre',
  tier: 'iron', tierName: '黑铁',
  type: '单手弯刀', origin: '高加索 · 哥萨克',
  mass: 1.15,
  palette: ['#d8dee6', '#3a2a1c', '#a88040'],
  lore: '没有护手。哥萨克说护手会挂住袖子，而他们从不格挡——只在你举刀的瞬间已经绕到侧面。',
  grip: [0.02, 0.19],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    const blade = blades.saber({ len: 0.82, width: 0.036, thickness: 0.009, sori: 0.075, baseY: 0.22 });
    // 无护手，只有一个小小的刀镡脊
    const collar = new PartBuilder('collar', 'brass');
    collar.add(box(0.026, 0.026, 0.040, { segments: 2, bevel: 0.003, pos: [0, 0.222, 0] }));
    parts.push(collar);
    // 典型恰西克柄：无护手、末端分叉
    const grip = new PartBuilder('grip', 'wood-dark');
    grip.add(lathe([
      [0.017, 0], [0.019, 0.02], [0.018, 0.10], [0.0165, 0.16], [0.017, 0.19],
    ], { segments: 12, pos: [0, 0.02, 0] }));
    parts.push(grip);
    const pommel = new PartBuilder('pommel', 'brass');
    pommel.add(lathe([[0.018, 0], [0.021, 0.006], [0.020, 0.018], [0.012, 0.026], [0.014, 0.040], [0.010, 0.050]], { segments: 12, pos: [0, 0.005, 0] }));
    parts.push(pommel);
    return { bladeGeo: blade, parts, materials: { 'wood-dark': { kind: 'wood', color: '#2a1e14' } } };
  },
});

/* ============================================================ 09 直刃短剑 */
defineWeapon({
  id: 'rondel-dagger',
  name: '圆盘护手短剑',
  nameEn: 'Rondel Dagger',
  tier: 'iron', tierName: '黑铁',
  type: '短剑', origin: '欧洲 · 中世纪',
  mass: 0.42,
  palette: ['#c9ced6', '#8a6a3a', '#2e2a26'],
  lore: '骑士的“仁慈之刃”。设计只为一件事：从甲缝里进去。圆盘护手是为了压住锁子甲。',
  grip: [0.02, 0.145],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    // 细长的三角截面直刃
    const blade = blades.dagger({ len: 0.34, width: 0.022, thickness: 0.012, baseY: 0.17, section: 'diamond', segments: 20 });
    // 两片圆盘
    const discs = new PartBuilder('discs', 'steelDark');
    for (const y of [0.168, 0.012]) {
      const d = lathe([[0.028, 0], [0.032, -0.002], [0.032, 0.003], [0.024, 0.006]], { segments: 24 });
      d.translate(0, y, 0);
      discs.add(d);
    }
    parts.push(discs);
    parts.push(...europeanGrip({ y0: 0.02, y1: 0.16, r: 0.0125, flatten: 0.85, coreMat: 'wood-dark', wrapMat: 'leather', wrapTurns: 6, ferruleMat: 'brass', ferrules: false }));
    const wheel = new PartBuilder('pommel-wheel', 'steelDark');
    wheel.add(lathe([[0.020, 0], [0.023, 0.004], [0.023, 0.010], [0.020, 0.014]], { segments: 16, pos: [0, -0.004, 0] }));
    parts.push(wheel);
    return { bladeGeo: blade, parts, materials: { 'wood-dark': { kind: 'wood', color: '#2a2018' } } };
  },
});

/* ============================================================ 10 环首刀 */
defineWeapon({
  id: 'huan-shou-dao',
  name: '汉代环首刀',
  nameEn: 'Han Huan Shou Dao',
  tier: 'iron', tierName: '黑铁',
  type: '单手长刀', origin: '中国 · 汉代',
  mass: 1.05,
  palette: ['#d2d8e0', '#8a6a3a', '#3c2e1c'],
  lore: '一面开刃，直背到底，柄尾一个环。汉军的标准配置，也是后来所有长刀的老祖宗。',
  grip: [0.02, 0.20],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    const blade = blades.longsword({
      len: 0.92, width: 0.030, thickness: 0.0085, baseY: 0.22, section: 'saber', sori: 0.012, segments: 36,
      widthProfile: [[0, 0.94], [0.12, 1.0], [0.70, 0.92], [0.88, 0.66], [1, 0.0]],
    });
    // 无护手：只有一道短短的铜刀镡
    const collar = new PartBuilder('collar', 'brass');
    collar.add(box(0.038, 0.018, 0.028, { segments: 2, bevel: 0.002, pos: [0, 0.222, 0] }));
    parts.push(collar);
    // 缠绳木柄
    parts.push(...europeanGrip({ y0: 0.02, y1: 0.215, r: 0.0145, flatten: 0.80, coreMat: 'wood-dark', wrapMat: 'leather', wrapTurns: 9, ferruleMat: 'brass', ferrules: false }));
    // 环首：一个厚实的铜/铁环
    const ring = new PartBuilder('ring-pommel', 'brass');
    const rg = new THREE.TorusGeometry(0.026, 0.0065, 8, 22);
    rg.rotateY(PI / 2);
    rg.translate(0, 0.006, 0);
    ring.add(rg);
    parts.push(ring);
    return { bladeGeo: blade, parts, materials: { 'wood-dark': { kind: 'wood', color: '#3a2a1a' } } };
  },
});

/* ============================================================ 11 萨克斯短刀 */
defineWeapon({
  id: 'seax',
  name: '盎格鲁-撒克逊萨克斯',
  nameEn: 'Seax of the Settlements',
  tier: 'iron', tierName: '黑铁',
  type: '单刃短刀', origin: '不列颠 · 五六世纪',
  mass: 0.55,
  palette: ['#cfd5dd', '#7a5a34', '#2a2622'],
  lore: '工具、餐具、武器，三合一。刃背是一条直线，刃口往上斜——它本来就是个多用刀。',
  grip: [0.02, 0.16],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    // 萨克斯：直背，刃口向上收成尖，断面是楔形。
    // v2：旧版刃口起得太晚、收得太快，凑近看只是一把刀片。现在
    //   - 刃根加宽，脊线（wIn）跟着放大，楔形断面才立得住
    //   - 刃身往下伸进柄里，不再「悬空拼在柄上」
    //   - 补上锻造箍（ferrule）、护手垫（bolster）和骨柄头，三点金工才像件器物
    const head = ribbonBlade({
      centerline: (t) => ({ y: 0.145 + 0.435 * t, z: 0 }),
      wIn: (t) => lerp(0.034, 0.007, Math.pow(t, 1.7)),
      wOut: (t) => lerp(0.020, 0.060, Math.pow(t, 0.7)) * (t > 0.84 ? (1 - t) / 0.16 : 1) + 0.0015,
      thick: 0.0125, rows: 34, cols: 10,
    });
    parts.push(...europeanGrip({
      y0: 0.012, y1: 0.165, r: 0.0158, flatten: 0.70,
      coreMat: 'wood-dark', wrapMat: 'leather', wrapTurns: 7,
      ferruleMat: 'iron-fit', ferrules: true,
    }));
    // 护手垫与柄尾，尺寸全部来自实测（render/detail + 临时量测脚本）：
    //   刃根 y=0.145，x 只 ±0.007（板厚 14 mm），z 跨 -0.034…+0.056（宽 90 mm）
    //   grip  y 0.012…0.165，x ±0.017
    // 所以护手垫必须横跨整个刃宽（z 向），只比刃厚一点点；柄头落在握把底端之上。
    // 护手垫：一段微微上翘的扁铁，自己扫出来。
    // crossguard() 的端头球是按 thickness 缩放的，做成窄护手时那两个球会
    // 大过刃身（试过两轮），所以这里只取它的思路，不用它的端头。
    // 尺寸按实测：刃根 y=0.145、刃宽 z -0.034…+0.056、板厚仅 14 mm。
    const ROOT_Y = 0.145;
    const guard = new PartBuilder('guard', 'iron-fit');
    const guardPath = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const x = lerp(-0.040, 0.040, t);
      const k = Math.abs(x) / 0.040;
      guardPath.push({ x, y: ROOT_Y - 0.002 + 0.004 * k * k, z: 0.004 });
    }
    const guardSec = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      guardSec.push([Math.cos(a) * 0.0085, Math.sin(a) * 0.0135]);
    }
    guard.add(sweep(guardPath, guardSec, {
      sectionScale: (t) => {
        const k = Math.abs(t * 2 - 1);
        const sc = lerp(1, 0.55, Math.pow(k, 2.2));
        return [sc, sc];
      },
    }));
    parts.push(guard);
    // 柄尾：铁箍压在 grip 底端，骨柄头从 y=0.010 往下长，不越过握把
    parts.push(trimBand({ y: 0.011, r: 0.0195, h: 0.010, mat: 'iron-fit', flatten: 0.72, segments: 14 }));
    const cap = new PartBuilder('bone-cap', 'bone');
    cap.add(lathe([[0.019, -0.014], [0.023, -0.006], [0.022, 0.004], [0.015, 0.012], [0.006, 0.015]], { segments: 14, pos: [0, 0.014, 0] }));
    parts.push(cap);
    return {
      bladeGeo: head.geo,
      parts,
      edgeCurve: head.edgeCurve,
      materials: {
        'wood-dark': { kind: 'wood', color: '#3a2a1a' },
        // 锻铁：比刃身暗、比柄亮，用来把金工从木头里分出来
        'iron-fit': { kind: 'iron', color: '#6a6560', roughness: 0.38, metalness: 0.9 },
      },
    };
  },
});
