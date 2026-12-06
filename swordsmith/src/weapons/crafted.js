/* =============================================================================
 * weapons/crafted.js — 第二档：名匠与名器（6 件）
 * -----------------------------------------------------------------------------
 * 共同点：无魔法，但每把都有“一眼认出”的历史器型 + 金工细节。
 *   · 大马士革弯刀（水纹钢 + 十字护手）
 *   · 德国双手大剑（Zweihänder，副护手 + ricasso + flammenschwert 波浪刃）
 *   · 意大利五指剑（cinquedea，五指宽的宽刃，文艺复兴）
 *   · 清代雁翎刀（中国，鎏金护手）
 *   · 苏格兰阔剑（claymore，十字护手 + 皮柄 + 蓟形配重）
 *   · 印度虎爪（katar，拳握，H 形护手）
 * ========================================================================== */
import * as THREE from 'three';
import { defineWeapon } from '../core/builder.js';
import { blades } from '../core/blades.js';
import { PartBuilder, lathe, box, torus, ellipsoid, tube, pathTube, lerp, rand, mergeGeos, extrudeY, sweep } from '../core/cg.js';
import {
  europeanGrip, crossguard, pommel, katanaTsuka, tsuba, habaki, tassel, gem, trimBand,
  poleHaft, rivetLine, chain, dishGuard, knuckleBow, longGrip,
} from '../core/kits.js';
import { profileHead, petalRelief, ribbonBlade, spearHead, warAxeHead } from '../core/heads.js';

const PI = Math.PI;

/* ============================================================ 11 大马士革弯刀 */
defineWeapon({
  id: 'damascus-scimitar',
  name: '大马士革弯刀',
  nameEn: 'Damascus Shamshir',
  tier: 'forged', tierName: '名匠',
  type: '弯刀', origin: '波斯 · 萨非王朝',
  mass: 1.05,
  palette: ['#aeb6c0', '#8a6b3a', '#4a3a2c'],
  lore: '钢里的水纹是一层层折叠打出来的，每一道纹都代表一次折叠——四万次。刀匠把它交出去时说过一句话：“它不缺口，只会变钝。”',
  grip: [0.02, 0.19],
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.scimitar({ len: 0.78, width: 0.043, thickness: 0.008, sori: 0.10, baseY: 0.225 });
    // 刃根加一道“错金”铭文带
    const band = trimBand({ y: 0.245, r: 0.024, h: 0.010, mat: 'gold', flatten: 0.8 });
    band.name = 'inscription';
    parts.push(band);
    // 十字护手：两端拉长并向刃口侧弯（shamshir 的经典护手）
    parts.push(...crossguard({ y: 0.226, width: 0.11, thick: 0.012, depth: 0.022, mat: 'brass', tipsUp: 0.012, taper: 0.45 }));
    // 柄：深色木 + 铜箍 + 弯钩柄头
    parts.push(...europeanGrip({ y0: 0.03, y1: 0.215, r: 0.014, flatten: 0.7, coreMat: 'wood', wrapMat: 'leather', wrapTurns: 7, ferruleMat: 'brass' }));
    parts.push(pommel('crescent', { y: 0.006, r: 0.028, mat: 'brass' }));
    return { bladeGeo: blade, parts, materials: { blade: { kind: 'damascus', color: '#d4dade' } } };
  },
});

/* ============================================================ 12 德国双手大剑 */
defineWeapon({
  id: 'zweihander',
  name: '德意志双手大剑',
  nameEn: 'Zweihänder — Flammenschwert',
  tier: 'forged', tierName: '名匠',
  type: '双手大剑', origin: '神圣罗马帝国 · 16 世纪',
  mass: 3.4,
  palette: ['#c9ced6', '#7a5a3a', '#4a4d53'],
  lore: '火焰刃（Flammenschwert）的波浪是为了增加切割面积，也是为了吓人。它属于 Landsknecht 的双薪佣兵——两倍的钱，干两倍的活。',
  grip: [0.06, 0.36],
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    // 火焰刃：用 blades.zweihander 生成基础刃，再用“沿 y 的正弦缩放”把刃缘做成
    // 真正的波浪（缩放 x 而不是平移 z，这样不会把三角形拉花）
    const blade = blades.zweihander({ len: 1.22, width: 0.062, thickness: 0.0115, baseY: 0.37 });
    {
      const p = blade.attributes.position;
      const yMin = 0.37, span = 1.22;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), z = p.getZ(i);
        const t = (y - yMin) / span;
        if (t <= 0.02 || t >= 0.99) continue;
        // 中心线在 x=0，刃缘在 |z| 最大处；对 |z| 做调制 → 刃口变成波浪
        const ramp = Math.min(1, (t - 0.02) * 9) * Math.min(1, (0.99 - t) * 22);
        const wav = Math.sin((t - 0.02) * Math.PI * 7.0) * 0.0042 * ramp;
        const edgeAmt = Math.min(1, Math.abs(z) / 0.031);
        p.setZ(i, z + Math.sign(z) * wav * edgeAmt);
      }
      blade.computeVertexNormals();
    }
    // 大护手 + 副护手（parry hooks）
    parts.push(...crossguard({ y: 0.37, width: 0.30, thick: 0.022, depth: 0.036, mat: 'steelDark', tipsUp: 0.02, taper: 0.5 }));
    const hooks = new PartBuilder('parry-hooks', 'steelDark');
    for (const s of [-1, 1]) {
      const hook = new THREE.TorusGeometry(0.022, 0.005, 6, 14, PI * 1.2);
      hook.rotateY(PI / 2);
      hook.rotateZ(PI * 0.4 * s);
      hook.translate(0, 0.43, s * 0.024);
      hooks.add(hook);
    }
    parts.push(hooks);
    // ricasso 上的皮革护套 + 长柄
    parts.push(...longGrip({ y0: 0.05, y1: 0.35, r: 0.017, flatten: 0.74, mat: 'leather', wrapTurns: 16 }));
    // 柄首配重
    parts.push(pommel('scent', { y: 0.01, r: 0.030, mat: 'steelDark' }));
    return { bladeGeo: blade, parts };
  },
});

/* ============================================================ 13 意大利五指剑 */
defineWeapon({
  id: 'cinquedea',
  name: '五指剑',
  nameEn: 'Cinquedea',
  tier: 'forged', tierName: '名匠',
  type: '短剑', origin: '意大利 · 文艺复兴',
  mass: 0.9,
  palette: ['#d8c9a8', '#c9a26a', '#8a2f3a'],
  lore: '名字的意思是“五指宽”——剑身宽到能挡住一只手。意大利贵族用它做仪仗，也用它刺穿绸缎下的肋。',
  grip: [0.02, 0.18],
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    // 宽三角剑身（双刃、中脊）
    const blade = blades.longsword({
      len: 0.40, width: 0.089, thickness: 0.011, baseY: 0.19, segments: 26,
      widthProfile: [[0, 0.96], [0.12, 1.0], [0.45, 0.85], [0.72, 0.6], [0.9, 0.32], [1, 0.0]],
    });
    // 护手：短横档 + 中央宝石
    parts.push(...crossguard({ y: 0.19, width: 0.115, thick: 0.014, depth: 0.026, mat: 'gold', tipsUp: 0.008, taper: 0.56 }));
    parts.push(gem([0, 0.196, 0.016], 0.0075, { mat: 'gem-ruby' }));
    // 柄：象牙/骨 + 金箍
    parts.push(...europeanGrip({ y0: 0.02, y1: 0.178, r: 0.014, flatten: 0.68, coreMat: 'bone', wrapMat: 'bone', wrapTurns: 0, ferruleMat: 'gold' }));
    // 柄首：地中海式“船形”配重
    const pom = new PartBuilder('pommel', 'gold');
    pom.add(lathe([[0.006, 0], [0.018, 0.004], [0.020, 0.018], [0.010, 0.026], [0, 0.027]], { segments: 16, pos: [0, 0.002, 0] }));
    parts.push(pom);
    return { bladeGeo: blade, parts };
  },
});

/* ============================================================ 14 雁翎刀 */
defineWeapon({
  id: 'yanlingdao',
  name: '雁翎刀',
  nameEn: 'Yànlíngdāo — Goose-Feather Saber',
  tier: 'forged', tierName: '名匠',
  type: '单手刀', origin: '清 · 中国',
  mass: 1.2,
  palette: ['#c9a26a', '#8a2f2f', '#c9ced6'],
  lore: '刀身像雁翎一样前宽后窄，刀尖上挑。清代侍卫的标准配置——它砍的不是人，是马的脖子。',
  grip: [0.02, 0.20],
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.saber({
      len: 0.82, width: 0.035, thickness: 0.0072, sori: 0.055, baseY: 0.225, curvePow: 1.9,
      widthProfile: [[0, 0.82], [0.1, 0.95], [0.4, 1.0], [0.7, 0.9], [0.88, 0.7], [0.97, 0.4], [1, 0.0]],
    });
    // 刀根吞口（鎏金兽首）
    const socket = new PartBuilder('socket', 'gold');
    socket.add(box(0.030, 0.028, 0.026, { segments: 2, bevel: 0.005, pos: [0, 0.232, 0] }));
    socket.add(ellipsoid(0.008, 0.008, 0.004, { pos: [0, 0.238, 0.016], w: 6, h: 5, shade: () => 0.55 }));
    parts.push(socket);
    // 圆盘护手
    parts.push(...dishGuard({ y: 0.223, r: 0.032, mat: 'gold', kind: 'disc', rimMat: null, thickness: 0.005 }));
    // 直柄 + 鎏金箍
    parts.push(...europeanGrip({ y0: 0.02, y1: 0.205, r: 0.014, flatten: 0.72, coreMat: 'wood', wrapMat: 'fabric-red', wrapTurns: 8, ferruleMat: 'gold' }));
    parts.push(pommel('disc', { y: 0.004, r: 0.022, mat: 'gold', flatten: 0.55 }));
    // 刀穗
    parts.push(tassel({ x: 0, y: 0.01, z: 0.018, len: 0.13, r: 0.006, mat: 'fabric-red' }));
    return {
      bladeGeo: blade, parts,
      materials: { 'fabric-red': { kind: 'fabric', color: '#a8323a' } },
    };
  },
});

/* ============================================================ 15 苏格兰阔剑 */
defineWeapon({
  id: 'claymore',
  name: '苏格兰阔剑',
  nameEn: 'Highland Claymore',
  tier: 'forged', tierName: '名匠',
  type: '双手剑', origin: '苏格兰高地',
  mass: 2.35,
  palette: ['#b9bfc7', '#3a2a22', '#7a5a3a'],
  lore: 'Claidheamh-mòr = 大剑。护手是四个圆环的“蓟”形，倾斜伸向刃口——为了挡下英格兰人的马刀。',
  grip: [0.05, 0.32],
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    const blade = blades.longsword({ len: 0.98, width: 0.056, thickness: 0.0095, baseY: 0.33 });
    // 十字护手：两端向刃口倾斜
    parts.push(...crossguard({ y: 0.33, width: 0.245, thick: 0.018, depth: 0.032, mat: 'steelDark', tipsUp: -0.048, tipsForward: 0.02, taper: 0.62, blockH: 0.034 }));
    // 蓟形环（护手两端各两个小环）
    const rings = new PartBuilder('thistle-rings', 'steelDark');
    for (const s of [-1, 1]) {
      for (const k of [0.55, 0.92]) {
        const ring = new THREE.TorusGeometry(0.017, 0.0035, 6, 14);
        ring.rotateY(PI / 2);
        ring.translate(0, 0.33 - 0.05 * Math.pow(k, 1.5), s * 0.12 * k);
        rings.add(ring);
      }
    }
    parts.push(rings);
    // 长皮革柄
    parts.push(...longGrip({ y0: 0.05, y1: 0.31, r: 0.0165, flatten: 0.72, mat: 'leather', wrapTurns: 14 }));
    // 蓟形柄首
    parts.push(pommel('scent', { y: 0.008, r: 0.030, mat: 'steelDark' }));
    // 柄首流苏
    parts.push(tassel({ x: 0, y: 0.01, z: -0.024, len: 0.1, r: 0.005, mat: 'fabric' }));
    return { bladeGeo: blade, parts, materials: { fabric: { kind: 'fabric', color: '#2f4a3a' } } };
  },
});

/* ============================================================ 16 印度虎爪 */
defineWeapon({
  id: 'katar',
  name: '印度虎爪',
  nameEn: 'Katar — Tiger Claw',
  tier: 'forged', tierName: '名匠',
  type: '拳刃', origin: '印度 · 拉杰普特',
  mass: 0.6,
  palette: ['#c9ced6', '#c9a26a', '#3a2a22'],
  lore: '不是拿在手里，是戴在拳头前面。H 形护手把两臂锁在一起，出拳时刃就是爪。',
  grip: [0.02, 0.16],
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build({ spec, matFor }) {
    const parts = [];
    // 刃：宽三角、双刃，从护手中间伸出
    const blade = blades.dagger({
      len: 0.30, width: 0.062, thickness: 0.012, baseY: 0.13, segments: 18,
      widthProfile: [[0, 0.9], [0.2, 1.0], [0.55, 0.82], [0.8, 0.5], [0.95, 0.2], [1, 0.0]],
    });
    // H 形护手：两根竖柱 + 横档
    const hg = new PartBuilder('h-guard', 'steel');
    for (const s of [-1, 1]) {
      hg.add(box(0.010, 0.13, 0.016, { segments: 2, bevel: 0.003, pos: [s * 0.032, 0.075, 0.008] }));
      hg.add(tube([s * 0.032, 0.135, 0.008], [0, 0.145, 0.008], 0.007, { segments: 8 }));
      hg.add(tube([s * 0.032, 0.015, 0.008], [0, 0.005, 0.008], 0.007, { segments: 8 }));
    }
    hg.add(box(0.07, 0.012, 0.014, { segments: 2, bevel: 0.003, pos: [0, 0.145, 0.008] }));
    hg.add(box(0.06, 0.010, 0.012, { segments: 2, bevel: 0.003, pos: [0, 0.01, 0.008] }));
    parts.push(hg);
    // 横握柄（垂直于刀身）
    const handle = new PartBuilder('handle', 'wood');
    handle.add(box(0.058, 0.012, 0.020, { segments: 2, bevel: 0.004, pos: [0, 0.075, 0.010] }));
    parts.push(handle);
    // 金饰
    const trim = new PartBuilder('trim', 'gold');
    for (const s of [-1, 1]) trim.add(box(0.012, 0.020, 0.018, { pos: [s * 0.032, 0.075, 0.008] }));
    parts.push(trim);
    return { bladeGeo: blade, parts };
  },
});

/* ============================================================ 35 罗马短剑 */
defineWeapon({
  id: 'gladius',
  name: '罗马军团短剑',
  nameEn: 'Gladius Hispaniensis',
  tier: 'forged', tierName: '名匠',
  type: '单手剑', origin: '罗马共和国',
  mass: 1.0,
  palette: ['#c9ced6', '#c9a26a', '#5a3a2a'],
  lore: '短、宽、重心靠前。罗马人不挥它——他们躲在盾后，往前捅。',
  grip: [0.02, 0.17],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    const blade = blades.longsword({
      len: 0.50, width: 0.052, thickness: 0.009, baseY: 0.185,
      widthProfile: [[0, 0.96], [0.1, 1.0], [0.35, 1.02], [0.55, 0.94], [0.72, 0.72], [0.85, 0.42], [1, 0.0]],
      tipStart: 0.86,
    });
    // 球形护手盘（罗马式）
    parts.push(...dishGuard({ y: 0.185, r: 0.040, mat: 'brass', kind: 'cup', rimMat: null, dome: 0.014 }));
    // 骨柄
    parts.push(...europeanGrip({ y0: 0.02, y1: 0.175, r: 0.0145, flatten: 0.78, coreMat: 'bone', wrapMat: 'bone', wrapTurns: 0, ferruleMat: 'brass', ferrules: false }));
    // 球形剑首
    parts.push(pommel('sphere', { y: 0.004, r: 0.024, mat: 'brass' }));
    return { bladeGeo: blade, parts };
  },
});

/* ============================================================ 36 团扇中的刀 */
defineWeapon({
  id: 'gunbai-tessen',
  name: '军配团扇刀',
  nameEn: 'Gunbai Tessen',
  tier: 'forged', tierName: '名匠',
  type: '奇门兵器', origin: '日本 · 军师',
  mass: 0.85,
  palette: ['#d8b06a', '#2a2a34', '#8a2f2f'],
  lore: '军师手里那把扇子。看着是扇子，扇骨里嵌着三寸刀；还有，铁的。',
  grip: [0.05, 0.20],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    // 扇面：一个完整的铁盘（军配），立起来、法线朝 X。
    // 用 lathe 造“有厚度的圆盘”，再压成椭圆。
    const disc = lathe([
      [0.002, -0.004], [0.070, -0.0035], [0.078, -0.001], [0.078, 0.001],
      [0.070, 0.0035], [0.002, 0.004],
    ], { segments: 40 });
    disc.rotateZ(PI / 2);            // 轴 → X（盘面在 YZ）
    disc.scale(1, 1.0, 1.28);        // 拉成竖长椭圆
    disc.translate(0, 0.335, 0);
    const fan = new PartBuilder('fan', 'dark-iron');
    fan.add(disc);
    // 扇面上的放射状凸筋（明显突出扇面，这样侧光能读出“扇骨”）
    for (let i = 0; i < 9; i++) {
      const a = (-0.70 + (i / 8) * 1.40);
      const len = 0.066;
      const y0 = 0.335, z0 = 0;
      const y1 = y0 + Math.cos(a) * len, z1 = z0 + Math.sin(a) * len * 1.28;
      const mid = [0.0072, (y0 + y1) / 2, (z0 + z1) / 2];
      fan.add(tube([0.0062, y0, z0], mid, 0.0042, { r2: 0.0034, segments: 5 }));
      fan.add(tube(mid, [0.0055, y1, z1], 0.0034, { r2: 0.0016, segments: 5 }));
    }
    // 扇心：金太阳（同心圆 + 放射光）
    const sun = new PartBuilder('sun', 'gold');
    // 金面：朝 +X 的薄圆盘
    const sunDisc = lathe([[0.016, 0], [0.019, 0.0022], [0.019, 0.0052], [0.015, 0.0072], [0.001, 0.008]], { segments: 22 });
    sunDisc.rotateZ(-PI / 2);
    sunDisc.translate(0.0068, 0.335, 0);
    sun.add(sunDisc);
    const sunDisc2 = lathe([[0.016, 0], [0.019, 0.0022], [0.019, 0.0052], [0.015, 0.0072], [0.001, 0.008]], { segments: 22 });
    sunDisc2.rotateZ(PI / 2);
    sunDisc2.translate(-0.0068, 0.335, 0);
    sun.add(sunDisc2);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * PI * 2;
      sun.add(box(0.0036, 0.0135, 0.0038, {
        pos: [0.0072, 0.335 + Math.cos(a) * 0.0265, Math.sin(a) * 0.0265 * 1.28],
        rot: [a, 0, 0],
      }));
      sun.add(box(0.0036, 0.0135, 0.0038, {
        pos: [-0.0072, 0.335 + Math.cos(a) * 0.0265, Math.sin(a) * 0.0265 * 1.28],
        rot: [a, 0, 0],
      }));
    }
    parts.push(sun);
    // 扇顶红缨
    const tasselRed = new PartBuilder('fan-tassel', 'lacquer-red');
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      tasselRed.add(tube([0, 0.412, 0], [0, 0.400 - t * 0.02, (t - 0.5) * 0.045], 0.0026, { r2: 0.0012, segments: 5 }));
    }
    parts.push(tasselRed);
    // 扇缘的红漆圈
    const rim = new PartBuilder('fan-rim', 'lacquer-red');
    const rimPts = [];
    for (let i = 0; i <= 56; i++) {
      const a = (i / 56) * PI * 2;
      rimPts.push({ x: 0, y: 0.335 + Math.cos(a) * 0.0772, z: Math.sin(a) * 0.0772 * 1.28 });
    }
    rim.add(pathTube(rimPts, 0.0042, { sides: 6 }));
    parts.push(fan, rim);
    // 柄：短木柄 + 金箍
    parts.push(...europeanGrip({ y0: 0.03, y1: 0.225, r: 0.0125, flatten: 0.9, coreMat: 'wood-black', wrapMat: 'fabric-red', wrapTurns: 5, ferruleMat: 'gold', ferrules: false }));
    // 扇轴
    const hub = new PartBuilder('hub', 'gold');
    hub.add(lathe([[0.012, 0], [0.016, 0.006], [0.016, 0.02], [0.012, 0.026]], { segments: 10, pos: [0, 0.222, 0] }));
    hub.add(torus(0.013, 0.004, { radial: 6, tubular: 14, pos: [0, 0.248, 0], rot: [PI / 2, 0, 0] }));
    parts.push(hub);
    // 扇面顶部露出的刀尖（藏在扇中的短刀）
    const tip = blades.dagger({ len: 0.15, width: 0.026, thickness: 0.006, baseY: 0.398, segments: 12 });
    const tipPart = new PartBuilder('hidden-blade', 'blade');
    tipPart.add(tip);
    parts.push(tipPart);
    return {
      bladeGeo: tip, parts,
      materials: {
        'wood-black': { kind: 'wood', color: '#1e1a18' },
        'dark-iron': { kind: 'iron', color: '#5d6168', roughness: 0.42 },
        'lacquer-red': { kind: 'fabric', color: '#8e2028', roughness: 0.35, clearcoat: 0.9 },
      },
    };
  },
});

/* ============================================================ 37 双钩 */
defineWeapon({
  id: 'twin-hooks',
  name: '虎头双钩',
  nameEn: 'Tiger-Head Twin Hooks',
  tier: 'forged', tierName: '名匠',
  type: '双钩', origin: '中国 · 江湖',
  mass: 1.25,
  palette: ['#c9ced6', '#c9a26a', '#2a1a18'],
  lore: '一把两件，钩、锟、刺三用。会用的人，钩住就不松。',
  grip: [0.02, 0.18],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    /* 双钩：一把握在手里，钩身靠「刃背凹进去的钩口」实现。
       钩刃整体是一片 profileHead 板件：内缘(刀背)在 0.55~0.88 段向内凹出钩口，
       外缘(刃口)顺势外凸，这样钩是长在刀身上的，不会悬空。 */
    const hookBlade = profileHead({
      inner: (t) => {
        const y = lerp(0.205, 0.83, t);
        // 刀背：直，但在中后段凹出一个大钩口
        const notch = (t > 0.52 && t < 0.92) ? -0.075 * Math.sin(((t - 0.52) / 0.40) * PI) : 0;
        const flare = t > 0.90 ? 0.010 * ((t - 0.90) / 0.10) : 0;   // 钩尖向外挑
        return { y, z: -0.014 + notch + flare };
      },
      outer: (t) => {
        const y = lerp(0.205, 0.85, t);
        // 刃口：向外弧出，靠近尖端收成锋
        const z = 0.020 + 0.040 * Math.sin(Math.pow(t, 0.9) * PI * 0.9) - 0.014 * Math.pow(t, 5);
        return { y, z };
      },
      rows: 46, cols: 9, thick: 0.011, edgeThick: 0.001,
      shadeFn: (y, z, t, u) => 1 - 0.10 * (1 - u) + (u > 0.9 ? 0.14 : 0) + (t > 0.88 ? 0.06 : 0),
    });
    // 钩口里再长一枚向内回勾的倒刺（起点贴在刀背上，尖端向前）
    const barbGeo = ribbonBlade({
      centerline: (t) => ({
        y: 0.735 - 0.055 * Math.pow(t, 0.8),
        z: -0.082 + 0.105 * Math.pow(t, 0.7),
      }),
      wIn: (t) => lerp(0.013, 0.002, Math.pow(t, 1.2)),
      wOut: (t) => lerp(0.011, 0.0015, Math.pow(t, 1.1)),
      thick: 0.011, rows: 20, cols: 6,
    });
    const bladeGeo = mergeGeos([hookBlade.geo, barbGeo.geo]);
    // 护手：月牙（向上翘）
    parts.push(...crossguard({ y: 0.208, width: 0.082, thick: 0.011, depth: 0.020, mat: 'brass', tipsUp: 0.009, taper: 0.55 }));
    parts.push(...europeanGrip({ y0: 0.02, y1: 0.198, r: 0.0142, flatten: 0.82, coreMat: 'wood-black', wrapMat: 'fabric', wrapTurns: 8, ferruleMat: 'brass', ferrules: false }));
    parts.push(pommel('ring', { y: 0.004, r: 0.021, mat: 'brass' }));
    // 柄底短刺（第三用途）
    const buttSpike = new PartBuilder('butt-spike', 'steel');
    buttSpike.add(lathe([[0.009, 0], [0.011, 0.005], [0.004, 0.024], [0.0015, 0.052]], { segments: 8, pos: [0, -0.048, 0] }));
    parts.push(buttSpike);
    return {
      bladeGeo, parts, edgeCurve: hookBlade.edgeCurve,
      materials: { 'wood-black': { kind: 'wood', color: '#241a16' } },
    };
  },
});


/* ==================================================== 40 锁链镰（锁镰） */
defineWeapon({
  id: 'kusarigama',
  name: '锁镰',
  nameEn: 'Kusarigama',
  tier: 'forged', tierName: '名匠',
  type: '链镰', origin: '日本 · 忍者',
  mass: 1.35,
  palette: ['#d0d6de', '#3a2a1a', '#2a2a30'],
  lore: '镰刀切人，锁链缠刀。真正致命的不是刃，是那两米铁链。',
  grip: [0.36, 0.52],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    // 短柄
    parts.push(...europeanGrip({ y0: 0.34, y1: 0.55, r: 0.016, flatten: 0.85, coreMat: 'wood-black', wrapMat: 'leather', wrapTurns: 6, ferruleMat: 'iron', ferrules: true }));
    // 镰刃：从柄首横向伸出、向下钩
    const head = ribbonBlade({
      centerline: (t) => ({
        y: 0.565 + 0.16 * Math.sin(t * PI * 0.35),
        z: 0.012 + 0.30 * Math.pow(t, 0.85),
      }),
      wIn: (t) => lerp(0.022, 0.004, Math.pow(t, 0.7)),
      wOut: (t) => lerp(0.010, 0.040, Math.sin(Math.pow(t, 0.85) * PI * 0.72)) * (t > 0.86 ? (1 - t) / 0.14 : 1) + 0.0015,
      thick: 0.011, rows: 30, cols: 8,
      shadeFn: (t, u) => 1 - 0.08 * (1 - u) + (u > 0.9 ? 0.14 : 0),
    });
    const bladePart = new PartBuilder('kama-blade', 'blade');
    bladePart.add(head.geo);
    parts.push(bladePart);
    // 柄头铁环（接锁链）
    const ring = new PartBuilder('chain-ring', 'iron');
    const rg = new THREE.TorusGeometry(0.020, 0.005, 6, 16);
    rg.translate(0, 0.325, 0);
    ring.add(rg);
    parts.push(ring);
    // 锁链：从柄头往下垂一小段（游戏里可拖拽延伸）
    parts.push(chain([0, 0.318, 0], [0, 0.20, 0.045], 5, { r: 0.0090, sag: 0.012 }));
    // 链端配重球
    const weight = new PartBuilder('chain-weight', 'iron');
    weight.add(ellipsoid(0.024, 0.024, 0.024, { pos: [0, 0.185, 0.048], w: 12, h: 10 }));
    parts.push(weight);
    return {
      bladeGeo: head.geo, parts, edgeCurve: head.edgeCurve,
      materials: { 'wood-black': { kind: 'wood', color: '#241a16' } },
    };
  },
});

/* ==================================================== 41 日本枪（大身枪） */
defineWeapon({
  id: 'yari',
  name: '大身枪',
  nameEn: 'Ōmi Yari',
  tier: 'forged', tierName: '名匠',
  type: '长枪', origin: '日本 · 战国',
  mass: 2.9,
  palette: ['#d8dee6', '#2a3a2a', '#3a2a1a'],
  lore: '三间长的柄，一尺半的刃。战国合战里最不浪漫、也最有效的东西。',
  grip: [0.18, 0.70],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    // 枪头：细长的三角截面
    const head = spearHead({ y0: 1.86, len: 0.46, width: 0.048, thick: 0.016, socket: false });
    const headPart = new PartBuilder('yari-blade', 'blade');
    headPart.add(head.geo);
    parts.push(headPart);
    // 柄：黑漆木，中段有防滑绳卷
    parts.push(...poleHaft({ y0: 0.04, y1: 1.90, r: 0.0155, mat: 'lacquer-shaft', wrapMat: 'cord-wrap', wraps: 26, ferruleMat: 'brass', butt: false }));
    // 石突（尾端铁帽）
    const butt = new PartBuilder('butt', 'brass');
    butt.add(lathe([[0.019, 0], [0.021, 0.010], [0.015, 0.03], [0, 0.070]], { segments: 10, pos: [0, -0.02, 0] }));
    parts.push(butt);
    // 枪头的套筒
    const socket = new PartBuilder('socket', 'brass');
    socket.add(lathe([[0.0185, 0], [0.022, 0.010], [0.021, 0.055], [0.017, 0.085]], { segments: 12, pos: [0, 1.79, 0] }));
    parts.push(socket);
    // 枪缨
    parts.push(tassel({ x: 0, y: 1.60, z: 0, len: 0.14, r: 0.007, mat: 'cord-wrap' }));
    return {
      bladeGeo: null, parts, edgeCurve: head.edgeCurve,
      materials: {
        'lacquer-shaft': { kind: 'wood', color: '#1e2420', roughness: 0.3, clearcoat: 0.9 },
        'cord-wrap': { kind: 'fabric', color: '#8a2a2a' },
      },
    };
  },
});

/* ==================================================== 42 双节棍 */
defineWeapon({
  id: 'nunchaku',
  name: '双节棍',
  nameEn: 'Nunchaku',
  tier: 'forged', tierName: '名匠',
  type: '双节棍', origin: '冲绳 · 古武道',
  mass: 0.72,
  palette: ['#c9a26a', '#2a2420', '#8a6a3a'],
  lore: '两截硬木，一段绳子。它不需要锋利——角动量自己会杀人。',
  grip: [0.02, 0.30],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    // v3：真冲绳双节棍是八角硬木——lathe 的 segments 只是圆周细分，
    // 8 段仍然是个圆，所以必须用 CylinderGeometry（radialSegments=8）
    // 才是真正的棱柱。铜箍收窄到只比木身大 2 mm，不再像扳指。
    const parts = [];
    const STICK = 0.30;
    const R = 0.0175;
    const stick = (name, tiltX, offset) => {
      const g = new THREE.CylinderGeometry(R, R * 1.03, STICK, 8, 1);
      g.rotateY(Math.PI / 8); // 让平面正对镜头，棱角更清楚
      if (tiltX) g.rotateX(tiltX);
      if (offset) g.translate(...offset);
      g.translate(0, STICK / 2, 0);
      return { g };
    };
    const addStick = (name, tilt, dy) => {
      const pb = new PartBuilder(name, 'hardwood');
      const g = new THREE.CylinderGeometry(R, R * 1.03, STICK, 8, 1);
      g.rotateY(Math.PI / 8);
      g.translate(0, STICK / 2, 0);
      if (tilt) g.rotateX(tilt);
      g.translate(0, dy, 0);
      pb.add(g);
      return pb;
    };
    // 第一节：竖直，握把在 y 0.02…0.30
    parts.push(addStick('stick-a', 0, 0.0));
    // 手侧口金 + 底端铜帽
    const brassRing = (pos, tilt) => {
      const pb = new PartBuilder('brass-fit', 'brass');
      const g = new THREE.CylinderGeometry(R + 0.0016, R + 0.0016, 0.020, 8, 1);
      g.rotateY(Math.PI / 8);
      g.translate(0, 0.010, 0);
      if (tilt) g.rotateX(tilt);
      g.translate(...pos);
      pb.add(g);
      return pb;
    };
    parts.push(brassRing([0, 0.276, 0]));
    parts.push(brassRing([0, 0.000, 0], 0));
    // 第二节：沿 -Z 甩出去，侧视图不重叠
    const TILT = Math.PI * 0.34;
    const PIVOT = [0, 0.306, 0];
    const stickB = new PartBuilder('stick-b', 'hardwood');
    const gb = new THREE.CylinderGeometry(R, R * 1.03, STICK, 8, 1);
    gb.rotateY(Math.PI / 8);
    gb.translate(0, STICK / 2, 0);
    gb.rotateX(TILT);
    gb.translate(...PIVOT);
    stickB.add(gb);
    parts.push(stickB);
    // 第二节两端铜箍
    const ringB1 = new PartBuilder('brass-fit', 'brass');
    const r1 = new THREE.CylinderGeometry(R + 0.0016, R + 0.0016, 0.020, 8, 1);
    r1.rotateY(Math.PI / 8);
    r1.translate(0, 0.026, 0);
    r1.rotateX(TILT);
    r1.translate(PIVOT[0], PIVOT[1], PIVOT[2]);
    ringB1.add(r1);
    parts.push(ringB1);
    const ringB2 = new PartBuilder('brass-fit', 'brass');
    const r2 = new THREE.CylinderGeometry(R + 0.0016, R + 0.0016, 0.020, 8, 1);
    r2.rotateY(Math.PI / 8);
    r2.translate(0, STICK - 0.010, 0);
    r2.rotateX(TILT);
    r2.translate(PIVOT[0], PIVOT[1], PIVOT[2]);
    ringB2.add(r2);
    parts.push(ringB2);
    // 节间棉绳：从第一节顶端到第二节根端，中间垂一点
    const cord = new PartBuilder('cord', 'cord');
    cord.add(pathTube([
      { x: 0, y: 0.300, z: 0.004 },
      { x: 0, y: 0.312, z: -0.016 },
      { x: 0, y: 0.310, z: -0.032 },
      { x: 0, y: 0.304, z: -0.044 },
    ], 0.0048, { sides: 7 }));
    parts.push(cord);
    return {
      bladeGeo: null, parts,
      materials: {
        hardwood: { kind: 'wood', color: '#8f5f2c', roughness: 0.30, clearcoat: 0.65 },
        cord: { kind: 'fabric', color: '#2a2420' },
        brass: { kind: 'brass', color: '#f0cd86', roughness: 0.24, metalness: 1.0, envMapIntensity: 1.5 },
      },
    };
  },
});

/* ==================================================== 43 长戟 */
defineWeapon({
  id: 'halberd',
  name: '瑞士长戟',
  nameEn: 'Swiss Halberd',
  tier: 'forged', tierName: '名匠',
  type: '长戟', origin: '瑞士 · 14 世纪',
  mass: 3.6,
  palette: ['#c9ced6', '#6a4a2a', '#3a3a40'],
  lore: '斧、钩、矛三合一。瑞士人用它把骑士从马上拽下来——从此骑士不再是战场的主角。',
  grip: [0.14, 0.62],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    // 斧头：单刃斧（朝 +Z）
    const axe = warAxeHead({ y0: 1.42, height: 0.30, reach: 0.175, thick: 0.038 });
    const axePart = new PartBuilder('halberd-axe', 'blade');
    axePart.add(axe.geo);
    // 背钩：朝 -Z 的倒钩（把骑士钩下来）
    const hookGeo = ribbonBlade({
      centerline: (t) => ({
        y: 1.50 - 0.20 * Math.pow(t, 1.7),
        z: -0.03 - 0.22 * Math.pow(t, 0.75),
      }),
      wIn: (t) => lerp(0.018, 0.003, Math.pow(t, 1.2)),
      wOut: (t) => lerp(0.020, 0.003, Math.pow(t, 1.1)),
      thick: 0.014, rows: 24, cols: 7,
    });
    axePart.add(hookGeo.geo);
    // 顶部矛尖
    const spike = spearHead({ y0: 1.56, len: 0.34, width: 0.046, thick: 0.020, socket: false });
    axePart.add(spike.geo);
    parts.push(axePart);
    // 柄
    parts.push(...poleHaft({ y0: 0.04, y1: 1.56, r: 0.019, mat: 'wood', wrapMat: 'leather', wraps: 15, ferruleMat: 'iron', butt: false }));
    // 加固铁条（沿柄两侧，瑞士长戟的典型特征）
    const langets = new PartBuilder('langets', 'iron');
    for (const s of [-1, 1]) {
      langets.add(box(0.008, 0.34, 0.012, { pos: [s * 0.018, 1.36, 0.006] }));
    }
    parts.push(langets);
    const butt = new PartBuilder('butt', 'iron');
    butt.add(lathe([[0.021, 0], [0.024, 0.010], [0.017, 0.032], [0, 0.075]], { segments: 10, pos: [0, -0.025, 0] }));
    parts.push(butt);
    return {
      bladeGeo: null, parts, edgeCurve: axe.edgeCurve,
      materials: {},
    };
  },
});

/* ==================================================== 44 三节棍 */
defineWeapon({
  id: 'san-jie-gun',
  name: '三节棍',
  nameEn: 'Three-Section Staff',
  tier: 'forged', tierName: '名匠',
  type: '三节棍', origin: '中国 · 少林',
  mass: 1.5,
  palette: ['#b89158', '#8a2a2a', '#3a2a1a'],
  lore: '三截木棍，两段铁环。收起来一尺，放开一丈。',
  grip: [0.05, 0.34],
  hand: { roll: 0 },
  fx: { label: '无', preset: null, aura: false, particles: false, trail: false, enabled: false },
  build() {
    const parts = [];
    const SEG = 0.38, R = 0.020;
    // 相邻两节在关节处只差一个折角（真实三节棍就是这样连的）
    const fold = 0.34;                       // 每节的额外折角（弧度）
    let px = 0, py = 0.86;                   // 起点（最上一节的上端）
    let ang = -PI * 0.5;                     // 第一节方向：竖直向下
    const segs = [];
    for (let i = 0; i < 3; i++) {
      const a = ang + i * fold;
      const nx = px + Math.cos(a) * SEG;
      const ny = py + Math.sin(a) * SEG;
      segs.push({ x0: px, y0: py, x1: nx, y1: ny, a });
      px = nx; py = ny;
    }
    for (const sg of segs) {
      const pb = new PartBuilder('segment', 'waxwood');
      // 从关节中心到下一个关节中心，中间不留缝（棍端本身就要顶到铁环里）
      const g = lathe([[R * 0.92, 0], [R, 0.012], [R, SEG - 0.012], [R * 0.92, SEG]], { segments: 12 });
      g.rotateZ(sg.a - PI / 2);
      g.translate(sg.x0, sg.y0, 0);
      pb.add(g);
      // 两端铁箍（稍微包住关节）
      for (const [ex, ey] of [[sg.x0, sg.y0], [sg.x1, sg.y1]]) {
        const fer = lathe([[R * 1.05, -0.004], [R * 1.12, 0.004], [R * 1.12, 0.020], [R * 1.05, 0.028]], { segments: 12 });
        fer.rotateZ(sg.a - PI / 2);
        fer.translate(ex, ey, 0);
        pb.add(fer);
      }
      parts.push(pb);
    }
    // 关节环
    const rings = new PartBuilder('joint-rings', 'iron');
    for (let i = 0; i < segs.length - 1; i++) {
      const rg = new THREE.TorusGeometry(R * 1.5, 0.005, 6, 16);
      rg.rotateY(PI / 2);
      rg.translate(segs[i].x1, segs[i].y1, 0);
      rings.add(rg);
    }
    parts.push(rings);
    return {
      bladeGeo: null, parts,
      materials: { waxwood: { kind: 'wood', color: '#b89158', roughness: 0.38, clearcoat: 0.55 } },
    };
  },
});
