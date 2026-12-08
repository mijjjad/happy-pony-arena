/* =============================================================================
 * weapons/legend.js — 第四档：史诗与神魂（6 件）
 * -----------------------------------------------------------------------------
 * 共同点：有自己的一套“规则”，特效是规则的具象化，不是随便加光。
 *   · 誓约圣剑（Excalibur 系）—— 金色圣光 + 祭坛环 + 圣痕
 *   · 噬魂镰（soul reaper）—— 黑雾 + 幽绿魂火 + 刃上“空洞”
 *   · 星陨大剑（陨铁）—— 蓝白星尘 + 陨铁魏德曼纹
 *   · 赤龙偃月刀 —— 火焰 + 龙鳞 + 红缨
 *   · 霜之巨斧（frost giant axe）—— 冰晶 + 寒气
 *   · 黄金双刃（dual blades）—— 双手各一把的金色短剑，光刃
 * ========================================================================== */
import * as THREE from 'three';
import { defineWeapon } from '../core/builder.js';
import { blades } from '../core/blades.js';
import { PartBuilder, lathe, box, torus, ellipsoid, tube, pathTube, lerp, rand, extrudeY, mergeGeos, sweep } from '../core/cg.js';
import {
  europeanGrip, crossguard, pommel, katanaTsuka, tsuba, habaki, tassel, gem, trimBand,
  poleHaft, rivetLine, chain, dishGuard, knuckleBow, longGrip,
} from '../core/kits.js';
import { profileHead, petalRelief, spearHead, beardedAxeHead, ribbonBlade } from '../core/heads.js';

const PI = Math.PI;

/* ==================================================== 17 誓约圣剑 */
defineWeapon({
  id: 'excalibur-oath',
  name: '誓约圣剑 · 石中之剑',
  nameEn: 'Oathkeeper — Sword in the Stone',
  tier: 'legend', tierName: '史诗',
  type: '圣剑', origin: '不列颠 · 传说',
  mass: 2.1,
  palette: ['#ffe9a8', '#fff6dc', '#c9a26a'],
  lore: '剑身上刻着一行没人能读完的誓词。拔出来的人会得到王位——所以石头上写着：想清楚再拔。',
  grip: [0.04, 0.28],
  fx: {
    label: '圣光 · 誓约环',
    preset: 'gold', aura: true, mode: 5,
    auraColor: '#ffe08a', auraColor2: '#fff8e0', auraWidth: 0.0062, auraIntensity: 1.35,
    particles: true, presetParticles: 'spark', count: 100,
    particleColor: '#ffe9a8', particleColor2: '#ffffff',
    trail: true, trailColor: '#ffedb8',
    runeRing: { r: 0.10, y: 0.30, color: '#ffe6a0', runes: 12, spin: 0.45 },
    voidDisk: { r: 0.16, y: 0.30, color: '#8a6a20', color2: '#ffe9a8', opacity: 0.5, spin: 0.4 },
  },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.longsword({ len: 1.02, width: 0.058, thickness: 0.010, baseY: 0.31, segments: 44 });
    // 刃身刻“誓约符文”（顶点色亮线）
    const p = blade.attributes.position, sh = blade.attributes.aShade;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), x = p.getX(i);
      const rune = Math.sin(y * 190) * Math.sin(y * 61 + 2.0);
      if (Math.abs(x) > 0.0005 && rune > 0.55) sh.setX(i, sh.getX(i) * 1.22);
    }
    sh.needsUpdate = true; blade.computeVertexNormals();
    // 护手：宽大金十字 + 中央宝石
    parts.push(...crossguard({ y: 0.31, width: 0.26, thick: 0.020, depth: 0.034, mat: 'gold', tipsUp: 0.016, taper: 0.44, blockH: 0.036 }));
    parts.push(gem([0, 0.318, 0.020], 0.0105, { mat: 'gem-sapphire' }));
    // 柄：白金色皮革 + 金箍
    parts.push(...europeanGrip({ y0: 0.05, y1: 0.29, r: 0.017, flatten: 0.72, coreMat: 'leather-white', wrapMat: 'leather-white', wrapTurns: 9, ferruleMat: 'gold' }));
    // 剑首：王冠形
    const pom = new PartBuilder('pommel', 'gold');
    pom.add(lathe([[0, 0], [0.024, 0.004], [0.028, 0.014], [0.024, 0.026], [0.012, 0.030], [0, 0.031]], { segments: 14, pos: [0, 0.006, 0] }));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      pom.add(ellipsoid(0.005, 0.012, 0.005, { pos: [Math.cos(a) * 0.022, 0.042, Math.sin(a) * 0.022], w: 6, h: 5 }));
    }
    parts.push(pom);
    parts.push(tassel({ x: 0, y: 0.012, z: 0, len: 0.12, r: 0.006, mat: 'fabric-white' }));
    return {
      bladeGeo: blade, parts,
      materials: {
        'leather-white': { kind: 'leather', color: '#e8e2d2' },
        'fabric-white': { kind: 'fabric', color: '#efe9dc' },
      },
    };
  },
});

/* ==================================================== 18 噬魂镰 */
defineWeapon({
  id: 'reaper-scythe',
  name: '噬魂镰',
  nameEn: 'Reaper — Soul Harvester',
  tier: 'legend', tierName: '史诗',
  type: '战镰', origin: '未知 · 死域',
  mass: 3.1,
  palette: ['#5c2f8a', '#8fe0b0', '#1a1226'],
  lore: '刃上有一道缝，缝后面是空的。被它割到的东西不会流血——会安静下来。',
  grip: [0.12, 0.6],
  fx: {
    label: '魂火 · 虚空缝',
    preset: 'void', aura: true, mode: 4,
    auraColor: '#7a3fd0', auraColor2: '#9fffd0', auraWidth: 0.0066, auraIntensity: 1.2,
    particles: true, presetParticles: 'ash', count: 150,
    particleColor: '#7a4fd0', particleColor2: '#9fffc0',
    trail: true, trailColor: '#c6a8ff',
    voidDisk: { r: 0.12, y: 1.30, color: '#2a0a40', color2: '#9fffd0', opacity: 0.8, spin: 0.9 },
  },
  build({ spec, matFor }) {
    const parts = [];
    // 长弯镰刃（profileHead 的“内缘为柄、外缘为刃”形态）
    // 镰刃：窄长的钩形弯刃，从柄顶向上伸出后狠狠勾下
    const head = ribbonBlade({
      centerline: (t) => ({
        // 根部落在柄顶之下 4 cm（插进去），否则看起来是“飘着的一把刀”
        y: 1.34 + 0.52 * t - 0.16 * Math.pow(t, 2.4),
        z: 0.015 + 0.66 * Math.pow(t, 2.2),
      }),
      wIn: (t) => lerp(0.028, 0.058, Math.sin(Math.pow(t, 0.6) * PI)) * (t > 0.9 ? (1 - t) / 0.1 : 1) + 0.002,
      wOut: (t) => lerp(0.020, 0.050, Math.sin(Math.pow(t, 0.75) * PI * 0.95)) * (t > 0.86 ? (1 - t) / 0.14 : 1) + 0.0015,
      thick: 0.013, rows: 42, cols: 9,
      shadeFn: (t, u) => 1 - 0.12 * (1 - u) + (u > 0.88 ? 0.18 : 0) + Math.sin(t * 24) * 0.04,
    });
    const scytheCurve = head.edgeCurve;
    parts.push(...poleHaft({ y0: 0.03, y1: 1.38, r: 0.017, mat: 'wood-black', wrapMat: 'leather', wraps: 14, ferruleMat: 'steelDark', butt: false }));
    // 柄尾骷髅
    const skull = new PartBuilder('skull', 'bone');
    skull.add(ellipsoid(0.032, 0.030, 0.028, { pos: [0, -0.02, 0], w: 14, h: 10 }));
    skull.add(ellipsoid(0.009, 0.008, 0.007, { pos: [-0.012, 0.001, 0.022], w: 6, h: 5, shade: () => 0.2 }));
    skull.add(ellipsoid(0.009, 0.008, 0.007, { pos: [0.012, 0.001, 0.022], w: 6, h: 5, shade: () => 0.2 }));
    parts.push(skull);
    // 刃与柄的关节：黑铁箍 + 一圈小刺
    const joint = new PartBuilder('joint', 'steelDark');
    joint.add(lathe([[0.020, 0], [0.026, 0.01], [0.026, 0.08], [0.020, 0.09]], { segments: 12, pos: [0, 1.30, 0] }));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2;
      joint.add(tube([Math.cos(a) * 0.024, 1.345, Math.sin(a) * 0.024], [Math.cos(a) * 0.042, 1.345, Math.sin(a) * 0.042], 0.005, { r2: 0.001, segments: 4 }));
    }
    parts.push(joint);
    const headPart = new PartBuilder('scythe-blade', 'steel-soul');
    headPart.add(head.geo);
    parts.push(headPart);
    // 链条装饰
    parts.push(chain([0.02, 0.1, 0.02], [0.05, 0.42, 0.03], 7, { r: 0.005 }));
    return {
      bladeGeo: head.geo, parts, edgeCurve: head.edgeCurve,
      materials: {
        'wood-black': { kind: 'wood', color: '#241820' },
        'steel-soul': { kind: 'steel', color: '#b9a8cc', roughness: 0.12, clearcoat: 0.8 },
      },
    };
  },
});

/* ==================================================== 19 星陨大剑 */
defineWeapon({
  id: 'starfall-greatsword',
  name: '星陨巨剑',
  nameEn: 'Starfall Greatsword',
  tier: 'legend', tierName: '史诗',
  type: '巨剑', origin: '陨落之地',
  mass: 4.2,
  palette: ['#9aa3ad', '#7fb4ff', '#ffffff'],
  lore: '剑身是从一颗坠落的星里切出来的。魏德曼纹在夜里会自己亮——那是它还记得自己来自哪里。',
  grip: [0.05, 0.38],
  fx: {
    label: '星尘 · 引力',
    preset: 'void', aura: true, mode: 4,
    auraColor: '#5f8fff', auraColor2: '#d8e8ff', auraWidth: 0.0053, auraIntensity: 1.1,
    particles: true, presetParticles: 'mist', count: 120,
    particleColor: '#9ad0ff', particleColor2: '#ffffff', speed: 0.6,
    trail: true, trailColor: '#a8d0ff',
    voidDisk: { r: 0.10, y: 0.10, color: '#1a2a5a', color2: '#7fb4ff', opacity: 0.45, spin: 0.3 },
  },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.zweihander({ len: 1.32, width: 0.070, thickness: 0.013, baseY: 0.39, segments: 50 });
    // 刃身刻星辰（顶点色）
    const p = blade.attributes.position, sh = blade.attributes.aShade;
    const rnd = rand(7);
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const star = Math.sin(y * 240) * Math.sin(y * 91 + 1.3);
      if (star > 0.86) sh.setX(i, sh.getX(i) * 1.25);
    }
    sh.needsUpdate = true; blade.computeVertexNormals();
    // 护手：厚重的黑铁十字 + 星形端头
    parts.push(...crossguard({ y: 0.39, width: 0.31, thick: 0.028, depth: 0.042, mat: 'steelDark', tipsUp: 0.02, taper: 0.55, blockH: 0.04 }));
    const starTips = new PartBuilder('star-tips', 'steel');
    for (const s of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * PI * 2;
        starTips.add(tube(
          [s * 0.15, 0.41, 0],
          [s * 0.15 + Math.cos(a) * 0.022, 0.41 + Math.sin(a) * 0.022, 0],
          0.004, { r2: 0.001, segments: 4 },
        ));
      }
    }
    parts.push(starTips);
    // 长柄 + 陨铁配重
    parts.push(...longGrip({ y0: 0.05, y1: 0.37, r: 0.018, flatten: 0.74, mat: 'leather', wrapTurns: 16 }));
    parts.push(pommel('sphere', { y: 0.008, r: 0.032, mat: 'meteor', flatten: 0.9 }));
    return { bladeGeo: blade, parts, materials: { blade: { kind: 'meteor', color: '#bcc6d2' } } };
  },
});

/* ==================================================== 20 青龙偃月刀 */
/*
 * 形制依据（联网核对）：
 *  - 明代程子颐《武备要略·大刀制说》“三停偃月刀”：刀头占全长三分之一，钻、柄占三分之二；
 *    “刀形如半月”；“铜铁务熟练，夹钢打就，两边须起剑脊，自下而上渐薄至刀尖、刀口，不宜太弯”。
 *  - 《武经总要》“掩月刀”：刀头阔长似半弦月，背有歧刃（钩/锯），刀身穿孔垂旄，刀头与柄连接处
 *    为龙形吞口，长杆末有鐏。
 *  - 明清实物常见全长 1.8–2.3m（刀头 ≈0.7m，杆 ≈1.4m）；影视/雕塑常用的“青龙”版为龙头鎏金吞口、
 *    枣红漆杆、三叶式长鐏。
 * 建模重点（对齐上面三条）：① 刀刃只占全长约三分之一；② 偃月弧线克制不外翻、刀背起脊；
 * ③ 刀背歧刃朝刀尖方向倾斜（带钩挂感）；④ 龙首吞口真正“咬”住刀根；⑤ 刀身穿孔 + 垂旄；⑥ 三叶长鐏。
 * 注意：本武器同时是关羽本将的兵器，所以走“钢+金+漆木”，不用火山熔岩那种传说色。
 */
defineWeapon({
  id: 'dragon-guandao',
  name: '青龙偃月刀',
  nameEn: 'Green Dragon Crescent Blade',
  tier: 'legend', tierName: '史诗',
  type: '长刀', origin: '汉 · 武圣关羽',
  mass: 3.8,
  palette: ['#5b7a68', '#d8b25a', '#4a1512'],
  lore: '三停之制：刀头一分，柄钻二分。刀背歧刃如锯，故又名「冷艳锯」；龙首吞口咬住刀根，垂旄过处血不沾刃。',
  grip: [0.12, 0.60],
  fx: {
    label: '青龙', aura: true, mode: 0,
    auraColor: '#7fe3c0', auraColor2: '#ffe6a8', auraWidth: 0.0042, auraIntensity: 0.55,
    particles: false, trail: true, trailColor: '#a9f0d8',
  },
  build({ spec, matFor }) {
    const parts = [];
    const HEAD_Y0 = 1.34;     // 刀根（吞口处）
    const HEAD_Y1 = 2.04;     // 刀尖 —— 刀头 0.70m，占全长 2.04 的 34%，即“三停”
    const haft = 1.34;        // 杆长

    // ── 刀身：偃月弧 ─────────────────────────────────────────────
    // 传统关刀不是一把夸张的大弯刀：刀根一段近乎笔直，只在靠近刀尖处急剧上弯（“偃月”就是这道弧）。
    // 刃口外挑最宽处控制在 0.135m，刀背（inner）则顺着杆向上走，形成“前锐后斜阔”的轮廓。
    const head = profileHead({
      inner: (t) => {
        // 刀背：先向外凹一点（这才是“偃月”那道月牙），再顺着刀尖收拢
        const y = lerp(HEAD_Y0, HEAD_Y1, t);
        const z = t < 0.70
          ? 0.006 - 0.026 * Math.sin((t / 0.70) * PI)   // 凹背
          : lerp(0.004, 0.002, (t - 0.70) / 0.30);
        return { y, z };
      },
      outer: (t) => {
        // 刃口：前 62% 宽而近乎平行（阔刃），62% 之后上挑收尖，整体不宜太弯
        const y = lerp(HEAD_Y0, HEAD_Y1, t) + 0.030 * Math.pow(Math.max(0, t - 0.62) / 0.38, 2);
        const bulge = t < 0.62
          ? 0.138 * Math.pow(t / 0.62, 0.55)          // 阔刃：一开始就宽，不再像镰刀
          : lerp(0.138, 0.0, Math.pow((t - 0.62) / 0.38, 1.28));
        return { y, z: 0.016 + bulge };
      },
      rows: 40, cols: 12, thick: 0.019, edgeThick: 0.0011,
      shadeFn: (y, z, t, u) => {
        // 刀脊起脊（中部一条高压亮线）+ 刃口开锋亮边 + 刀根暗部
        const ridge = Math.exp(-Math.pow((u - 0.42) / 0.12, 2)) * 0.16;
        const edge = u > 0.93 ? 0.20 : 0;
        const root = u < 0.10 ? -0.10 : 0;
        return 1 + ridge + edge + root - 0.06 * (1 - u);
      },
    });
    parts.push(...poleHaft({ y0: 0.03, y1: haft + 0.02, r: 0.0165, mat: 'wood-lacquer', wrapMat: 'cord-dark', wraps: 14, ferruleMat: 'gold', butt: false }));

    // ── 刀背歧刃（“冷艳锯”的锯）──
    // 旧版是两根直径不到 5cm 的圆锥，插在刀背里，远看只是两个黑点，完全撑不起「背有歧刃，如锯齿」。
    // 现在改成两枚真正的翼刃：一根从刀背向外挑出的扁锥（压扁到 40% 厚度，侧看像刃、正看是一条亮边），
    // 顶端再接一小段急弯的倒钩尖 —— 钩住敌将兵器的那一下就有形可看了。
    const barb = new PartBuilder('back-barb', 'blade');
    const wing = (by, h, reach, r) => {
      const g1 = tube([0, by, -0.004], [0, by + h * 0.86, -reach * 0.92], r, { r2: 0.0035, segments: 7 });
      g1.scale(0.38, 1, 1);                                  // 压扁：从“锥子”变成“刃”
      const g2 = tube(
        [0, by + h * 0.84, -reach * 0.90],
        [0, by + h * 1.02, -reach * 1.16],
        r * 0.45, { r2: 0.0007, segments: 6 }
      );
      g2.scale(0.30, 1, 1);                                  // 钩尖
      return [g1, g2];
    };
    for (const g of wing(1.452, 0.150, 0.098, 0.0165)) barb.add(g);
    for (const g of wing(1.572, 0.112, 0.074, 0.0135)) barb.add(g);
    parts.push(barb);

    // ── 刀身穿孔 + 垂旄 ──
    const rivet = new PartBuilder('blade-eyes', 'gold');
    for (const ry of [1.44, 1.49]) rivet.add(ellipsoid(0.0075, 0.0075, 0.010, { pos: [0, ry, 0.030], w: 7, h: 5 }));
    parts.push(rivet);
    parts.push(tassel({ x: 0, y: 1.42, z: 0.036, len: 0.235, r: 0.011, mat: 'fabric-red' }));

    // ── 龙首吞口：真正“咬”住刀根（下颌在刃前、上颚压刀背、双眼分列两侧）──
    const dragon = new PartBuilder('dragon-head', 'gold');
    dragon.add(ellipsoid(0.034, 0.030, 0.046, { pos: [0, 1.318, 0.020], w: 14, h: 9 }));       // 颅
    dragon.add(ellipsoid(0.026, 0.013, 0.052, { pos: [0, 1.352, 0.030], w: 12, h: 7 }));      // 上颚
    dragon.add(ellipsoid(0.022, 0.011, 0.044, { pos: [0, 1.283, 0.032], w: 12, h: 7 }));      // 下颌
    for (const s of [-1, 1]) {
      dragon.add(ellipsoid(0.0085, 0.0085, 0.006, { pos: [s * 0.026, 1.330, 0.030], w: 7, h: 6, shade: () => 0.14 })); // 眼
      dragon.add(tube([s * 0.020, 1.336, 0.006], [s * 0.044, 1.398, -0.026], 0.0075, { r2: 0.0016, segments: 6 }));   // 角
      dragon.add(tube([s * 0.030, 1.300, 0.010], [s * 0.052, 1.262, -0.020], 0.005, { r2: 0.0012, segments: 5 }));    // 须
    }
    parts.push(dragon);
    // 吞口鎏金箍
    const collar = new PartBuilder('ferrule', 'gold');
    collar.add(lathe([[0.0245, 0], [0.0275, 0.006], [0.0250, 0.030], [0.0205, 0.040], [0, 0.041]], { segments: 14, pos: [0, 1.240, 0] }));
    parts.push(collar);

    // ── 长鐏（三叶式）：平衡沉重刀头，回身可戳 ──
    const butt = new PartBuilder('butt-spade', 'gold');
    butt.add(lathe([[0.019, 0], [0.0235, 0.010], [0.019, 0.052], [0.011, 0.080], [0, 0.086]], { segments: 14, pos: [0, -0.062, 0] }));
    for (const s of [-1, 1]) {
      butt.add(tube([0, -0.030, 0], [s * 0.030, -0.118, 0], 0.0075, { r2: 0.0018, segments: 5 }));
    }
    parts.push(butt);

    const headPart = new PartBuilder('guandao-head', 'blade');
    headPart.add(head.geo);
    parts.push(headPart);

    return {
      bladeGeo: head.geo, parts, edgeCurve: head.edgeCurve,
      materials: {
        'wood-lacquer': { kind: 'wood', color: '#4a1512' },   // 枣红大漆杆
        'cord-dark': { kind: 'fabric', color: '#221a16' },
        'fabric-red': { kind: 'fabric', color: '#8d1f1a' },    // 垂旄
      },
    };
  },
});

/* ==================================================== 21 霜之巨斧 */
defineWeapon({
  id: 'frost-axe',
  name: '霜巨人之斧',
  nameEn: 'Frost Giant\'s Axe',
  tier: 'legend', tierName: '史诗',
  type: '双刃战斧', origin: '尼福尔海姆',
  mass: 5.6,
  palette: ['#bfe8ff', '#ffffff', '#4a6a8a'],
  lore: '斧刃上结着一层永远化不掉的霜。它砍到的地方，伤口不会流血——会冻住。',
  grip: [0.1, 0.55],
  fx: {
    label: '霜冻 · 冰晶',
    preset: 'frost', aura: true, mode: 2,
    auraColor: '#9fe0ff', auraColor2: '#ffffff', auraWidth: 0.007, auraIntensity: 1.2,
    particles: true, presetParticles: 'mist', count: 130,
    particleColor: '#cfeeff', particleColor2: '#ffffff',
    trail: true, trailColor: '#d0f0ff',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 双刃巨斧：两片「单边」斧头背靠背。
    // 注意：beardedAxeHead 生成的是左右对称的一整片，所以不能直接镜像叠加（会完全重合，
    // 视觉上糊成一团）。这里用 clipSide 各取一半，再背靠背拼成真正的双刃。
    const axe = new PartBuilder('axe-head', 'steel-frost');
    const front = beardedAxeHead({ y0: 0.96, height: 0.30, reach: 0.185, thick: 0.030, topCut: 0.075 });
    const backGeo = front.geo.clone();
    backGeo.scale(1, 1, -1);            // 沿 Z 镜像 → 刃口朝后
    backGeo.computeVertexNormals();
    if (backGeo.index) {                // 镜像会翻转手性，索引必须跟着翻，否则背面剔除穿帮
      const idx = backGeo.index.array;
      for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      backGeo.index.needsUpdate = true;
    }
    axe.add(front.geo);
    axe.add(backGeo);
    parts.push(axe);
    // 柄：冰纹木 + 皮革缠
    parts.push(...poleHaft({ y0: 0.03, y1: 1.02, r: 0.021, mat: 'wood-frost', wrapMat: 'leather', wraps: 12, ferruleMat: 'steelDark', butt: false }));
    // 斧眼铁箍
    const collar = new PartBuilder('collar', 'steelDark');
    collar.add(lathe([[0.026, 0], [0.031, 0.01], [0.031, 0.12], [0.026, 0.13]], { segments: 14, pos: [0, 0.93, 0] }));
    collar.add(lathe([[0.026, 0], [0.031, 0.01], [0.031, 0.07], [0.026, 0.08]], { segments: 14, pos: [0, 1.24, 0] }));
    parts.push(collar);
    // 尾刺
    const butt = new PartBuilder('butt', 'steelDark');
    butt.add(lathe([[0.020, 0], [0.024, 0.01], [0.016, 0.05], [0, 0.12]], { segments: 12, pos: [0, -0.05, 0] }));
    parts.push(butt);
    // 冰晶（装饰，不发光，靠材质）
    const ice = new PartBuilder('ice', 'gem-sapphire');
    const rnd = rand(31);
    for (let i = 0; i < 8; i++) {
      const a = rnd() * PI * 2, rr = 0.05 + rnd() * 0.03;
      const g2 = new THREE.ConeGeometry(0.008, 0.04 + rnd() * 0.03, 5);
      g2.rotateZ(rnd() * PI);
      g2.translate(Math.cos(a) * rr, 1.0 + rnd() * 0.2, Math.sin(a) * rr);
      ice.add(g2);
    }
    parts.push(ice);
    return {
      bladeGeo: null, parts, edgeCurve: front.edgeCurve,   // 斧头走 parts，避免再叠一层 blade
      materials: {
        'wood-frost': { kind: 'wood', color: '#4a3a30' },
        'steel-frost': { kind: 'steel', color: '#cfe8ff', roughness: 0.16, clearcoat: 0.7 },
      },
    };
  },
});

/* ==================================================== 22 黄金双刃 */
/* ==================================================== 22 黄金双刃 */
defineWeapon({
  id: 'twin-gold-blades',
  name: '黄金双刃',
  nameEn: 'Twin Blades of Aurum',
  tier: 'legend', tierName: '史诗',
  type: '双短剑', origin: '黄金之城',
  mass: 1.3,
  palette: ['#ffd76a', '#fff3c4', '#8a6a20'],
  lore: '两把剑的剑身里封着同一道日光。分开用是两把刀，交叉时能烧掉影子。',
  grip: [0.02, 0.16],
  fx: {
    label: '日光 · 交叉焰',
    preset: 'gold', aura: true, mode: 5,
    auraColor: '#ffcf5a', auraColor2: '#fff6d8', auraWidth: 0.0044, auraIntensity: 1.25,
    particles: true, presetParticles: 'spark', count: 90,
    particleColor: '#ffe08a', particleColor2: '#ffffff',
    trail: true, trailColor: '#ffe6a8',
  },
  build({ spec, matFor }) {
    const parts = [];
    /* 双生刃：两把完整的短剑呈 X 交叉。
       之前只是把第二片刃平移 28 mm 贴在主刃旁边，两片几乎重合，看起来就是一把剑；
       这里让两把各自带护手 + 柄 + 剑首，反向约 20° 交叉，一眼就是“两把”。 */
    const mkBlade = () => blades.longsword({
      len: 0.44, width: 0.042, thickness: 0.009, baseY: 0.19, segments: 26,
      widthProfile: [[0, 0.94], [0.15, 1.0], [0.55, 0.88], [0.8, 0.6], [0.94, 0.3], [1, 0.0]],
    });
    /* 两把剑各自的“剑根”在 y≈0.19。想以刃身中段（y≈0.40）为交叉点，
       就得让每把剑绕 (−DX·s, 0.40) 这个点旋转。
       rotateZ 是绕原点转的，所以：先平移到「交叉点相对剑的原点」= −P，再转，再平移 +P。 */
    const TILT = 0.34;      // ≈ 19.5°，两把剑各向外倾
    const DX = 0.050;       // 交叉中心到各剑中轴的距离
    const PIVOT_Y = 0.40;   // 交叉点高度（刃身中段）
    const put = (builder, geo, sign) => {
      const g = geo.clone();
      g.translate(-sign * DX, -PIVOT_Y, 0);   // 把交叉点挪到原点
      g.rotateZ(-sign * TILT);                 // 绕交叉点转
      g.translate(sign * DX, PIVOT_Y, 0);      // 挪回去
      builder.add(g);
    };
    const putAll = (builder, list, sign) => {
      list.forEach((pb) => put(builder, pb.build ? pb.build() : pb, sign));
    };

    // ---- 剑 A（右倾）----
    const A = new PartBuilder('blade-a', 'blade');
    put(A, mkBlade(), +1);
    parts.push(A);

    const guardA = new PartBuilder('guard-a', 'gold');
    crossguard({ y: 0.19, width: 0.13, thick: 0.012, depth: 0.022, mat: 'gold', tipsUp: 0.008, taper: 0.5 })
      .forEach((pb) => put(guardA, pb.build(), +1));
    parts.push(guardA);

    const gripA = new PartBuilder('grip-a', 'leather-white');
    europeanGrip({ y0: 0.02, y1: 0.178, r: 0.014, flatten: 0.7, coreMat: 'leather-white', wrapMat: 'gold', wrapTurns: 9, ferruleMat: 'gold' })
      .forEach((pb) => { if (pb.name !== 'grip-wrap') put(gripA, pb.build(), +1); });
    parts.push(gripA);

    const pommelA = new PartBuilder('pommel-a', 'gold');
    put(pommelA, pommel('sphere', { y: 0.004, r: 0.018, mat: 'gold' }).build(), +1);
    parts.push(pommelA);

    // ---- 剑 B（左倾，镜像）----
    const B = new PartBuilder('blade-b', 'blade');
    put(B, mkBlade(), -1);
    parts.push(B);

    const guardB = new PartBuilder('guard-b', 'gold');
    crossguard({ y: 0.19, width: 0.13, thick: 0.012, depth: 0.022, mat: 'gold', tipsUp: 0.008, taper: 0.5 })
      .forEach((pb) => put(guardB, pb.build(), -1));
    parts.push(guardB);

    const gripB = new PartBuilder('grip-b', 'leather-white');
    europeanGrip({ y0: 0.02, y1: 0.178, r: 0.014, flatten: 0.7, coreMat: 'leather-white', wrapMat: 'gold', wrapTurns: 9, ferruleMat: 'gold' })
      .forEach((pb) => { if (pb.name !== 'grip-wrap') put(gripB, pb.build(), -1); });
    parts.push(gripB);

    const pommelB = new PartBuilder('pommel-b', 'gold');
    put(pommelB, pommel('sphere', { y: 0.004, r: 0.018, mat: 'gold' }).build(), -1);
    parts.push(pommelB);

    // ---- 交叉处的金环：把两把“箍”在一起，也是视觉焦点 ----
    const clasp = new PartBuilder('clasp', 'gold');
    clasp.add(torus(0.029, 0.0072, { radial: 8, tubular: 20, pos: [0, 0.212, 0], rot: [PI / 2, 0, 0] }));
    clasp.add(torus(0.038, 0.0042, { radial: 8, tubular: 20, pos: [0, 0.186, 0], rot: [PI / 2, 0, 0] }));
    parts.push(clasp);

    return {
      bladeGeo: null, parts,
      materials: { 'leather-white': { kind: 'leather', color: '#f2e8cc' } },
    };
  },
});
