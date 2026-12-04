/* =============================================================================
 * weapons/chaos.js — 第五档：狂想与异形（6 件）
 * -----------------------------------------------------------------------------
 * 这一档的规则：器型本身就“不合理”，但做成实物必须说得通。
 *   · 链锯剑 —— 真的会转的锯齿链（可动）
 *   · 双头战刃（double-bladed glaive）—— 两端都有刃，中段握持
 *   · 三叉戟 —— 海神，水波 + 气泡
 *   · 战轮（chakram 巨轮）—— 圆环刃，旋转时发光
 *   · 齿轮战锤 —— 机械感，火星 + 齿轮屑
 *   · 纸伞剑 —— 竹骨伞面里藏刃，落樱/雨滴
 * ========================================================================== */
import * as THREE from 'three';
import { defineWeapon } from '../core/builder.js';
import { blades } from '../core/blades.js';
import { PartBuilder, lathe, box, torus, ellipsoid, tube, pathTube, lerp, rand, extrudeY, mergeGeos, sweep } from '../core/cg.js';
import {
  europeanGrip, crossguard, pommel, katanaTsuka, tassel, gem, trimBand,
  poleHaft, rivetLine, chain, dishGuard, longGrip,
} from '../core/kits.js';
import { profileHead, spearHead, chakramHead, warHammerHead, morningStarHead, petalRelief, ribbonBlade } from '../core/heads.js';

const PI = Math.PI;

/* ==================================================== 23 链锯剑 */
defineWeapon({
  id: 'chainsaw-sword',
  name: '链锯剑',
  nameEn: 'Chainblade — Ripper',
  tier: 'chaos', tierName: '狂想',
  type: '链锯剑', origin: '废土 · 工坊',
  mass: 4.6,
  palette: ['#8a9099', '#ff7a2a', '#3a3d44'],
  lore: '它不是在“切”，是在“磨”。四十节淬火齿链在剑脊里跑圈，声音像一台不肯死的发动机。',
  grip: [0.06, 0.26],
  fx: {
    label: '火星 · 齿轮',
    preset: 'flame', aura: true, mode: 1,
    auraColor: '#ff8a2a', auraColor2: '#ffe6a0', auraWidth: 0.0035, auraIntensity: 1.0,
    particles: true, presetParticles: 'spark', count: 120,
    particleColor: '#ffb04a', particleColor2: '#fff0c0',
    trail: true, trailColor: '#ffb066',
    animatedChain: true,
  },
  build({ spec, matFor }) {
    const parts = [];
    // 剑身：厚背 + 齿链槽（用厚板 + 一排可动齿节）
    const blade = blades.machete({
      len: 0.78, width: 0.075, thickness: 0.02, baseY: 0.28, segments: 26,
      widthProfile: [[0, 0.98], [0.08, 1.0], [0.6, 0.98], [0.85, 0.92], [0.95, 0.7], [1, 0.4]],
    });
    // 剑背上的链槽（一条凹槽，用顶点色压暗）
    const p = blade.attributes.position, sh = blade.attributes.aShade;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i);
      if (y > 0.3 && y < 1.02 && z < -0.028) sh.setX(i, 0.62);
    }
    sh.needsUpdate = true; blade.computeVertexNormals();
    // 链齿：沿刃口外侧一排 T 形齿（用实例化的 box 拼）
    const teeth = new PartBuilder('teeth', 'steelDark');
    const N = 26;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = 0.32 + t * 0.70;
      const z = 0.036 + Math.sin(t * PI * 0.9) * 0.006;
      teeth.add(box(0.030, 0.012, 0.010, { pos: [0, y, z + 0.006], rot: [0, 0, 0.1] }));
      teeth.add(box(0.008, 0.018, 0.014, { pos: [0, y, z + 0.011] }));
    }
    parts.push(teeth);
    // 护手：工业风方档
    parts.push(...crossguard({ y: 0.28, width: 0.16, thick: 0.022, depth: 0.04, mat: 'steelDark', tipsUp: 0, taper: 0.9, blockH: 0.036 }));
    // 柄 + 后部发动机
    parts.push(...europeanGrip({ y0: 0.06, y1: 0.26, r: 0.020, flatten: 0.8, coreMat: 'leather', wrapMat: 'leather', wrapTurns: 6, ferruleMat: 'steelDark' }));
    const engine = new PartBuilder('engine', 'iron');
    engine.add(box(0.075, 0.11, 0.070, { segments: 2, bevel: 0.006, pos: [0, 0.075, -0.02] }));
    engine.add(lathe([[0.018, 0], [0.024, 0.006], [0.024, 0.03], [0.018, 0.036]], { segments: 10, pos: [0, 0.13, -0.02], rot: [0, 0, PI / 2] }));
    parts.push(engine);
    // 排气管
    const pipe = new PartBuilder('pipe', 'steelDark');
    pipe.add(tube([0.03, 0.06, -0.06], [0.03, 0.02, -0.10], 0.008, { segments: 8 }));
    pipe.add(tube([-0.03, 0.06, -0.06], [-0.03, 0.02, -0.10], 0.008, { segments: 8 }));
    parts.push(pipe);
    return { bladeGeo: blade, parts };
  },
});

/* ==================================================== 24 双头战刃 */
defineWeapon({
  id: 'double-glaive',
  name: '双头战刃',
  nameEn: 'Twin-Fang Double Glaive',
  tier: 'chaos', tierName: '狂想',
  type: '双头长刀', origin: '东方 · 异族',
  mass: 4.0,
  palette: ['#6fd4c0', '#c9ced6', '#2a3a3a'],
  lore: '两端都是刃，中间是握持。它不给你退路——每一次格挡都要用另一边去挡。',
  grip: [0.55, 0.95],
  fx: {
    label: '翠光 · 双翼',
    preset: 'frost', aura: true, mode: 2,
    auraColor: '#4fe0c0', auraColor2: '#e6fff8', auraWidth: 0.0044, auraIntensity: 1.15,
    particles: true, presetParticles: 'mist', count: 100,
    particleColor: '#7ff0d8', particleColor2: '#ffffff',
    trail: true, trailColor: '#9ff0e0',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 上下两片长刃：ribbonBlade 沿一条“先直后弯”的中心线生成（不会自交）
    const up = ribbonBlade({
      centerline: (t) => ({
        y: 1.16 + 0.56 * t,
        z: 0.010 + 0.115 * Math.pow(t, 2.0) - 0.030 * Math.pow(t, 2.8),
      }),
      wIn: (t) => lerp(0.045, 0.135, Math.sin(Math.pow(t, 0.55) * PI)) * (t > 0.90 ? (1 - t) / 0.10 : 1) + 0.002,
      wOut: (t) => lerp(0.030, 0.090, Math.sin(Math.pow(t, 0.65) * PI * 0.92)) * (t > 0.86 ? (1 - t) / 0.14 : 1) + 0.0015,
      thick: 0.018, rows: 40, cols: 10,
      shadeFn: (t, u) => 1 - 0.10 * (1 - u) + (u > 0.9 ? 0.14 : 0),
    });
    const gUp = up.geo;
    const gDown = gUp.clone();
    const gp = gDown.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      gp.setY(i, 2.26 - gp.getY(i));
      gp.setZ(i, -gp.getZ(i));
    }
    gDown.computeVertexNormals();
    const both = mergeGeos([gUp, gDown]);
    // 握持段（中间）
    parts.push(...poleHaft({ y0: 0.94, y1: 1.30, r: 0.017, mat: 'wood-black', wrapMat: 'fabric-teal', wraps: 9, ferruleMat: 'brass', butt: false }));
    // 两端金属套
    const collar = new PartBuilder('collar', 'brass');
    collar.add(lathe([[0.019, 0], [0.025, 0.012], [0.023, 0.07], [0.016, 0.095]], { segments: 14, pos: [0, 1.12, 0] }));
    collar.add(lathe([[0.019, 0], [0.025, 0.012], [0.023, 0.07], [0.016, 0.095]], { segments: 14, pos: [0, 1.12, 0], rot: [0, 0, PI] }));
    parts.push(collar);
    const bladePart = new PartBuilder('double-blade', 'blade');
    bladePart.add(both);
    parts.push(bladePart);
    return {
      bladeGeo: both, parts, edgeCurve: up.edgeCurve,
      materials: { 'wood-black': { kind: 'wood', color: '#1c2624' }, 'fabric-teal': { kind: 'fabric', color: '#3a8a7a' } },
    };
  },
});

/* ==================================================== 25 三叉戟 */
defineWeapon({
  id: 'trident-poseidon',
  name: '海皇三叉戟',
  nameEn: 'Trident of the Deep',
  tier: 'chaos', tierName: '狂想',
  type: '长柄', origin: '深海 · 神殿',
  mass: 3.0,
  palette: ['#4fc8ff', '#1a5a8a', '#c9ced6'],
  lore: '三根叉齿，一根压海，一根压风，一根压人。三齿同时落下的时候，海会安静下来。',
  grip: [0.12, 0.62],
  fx: {
    label: '潮汐 · 水泡',
    preset: 'frost', aura: true, mode: 2,
    auraColor: '#3fc8ff', auraColor2: '#e0f8ff', auraWidth: 0.0053, auraIntensity: 1.15,
    particles: true, presetParticles: 'bubble', count: 90,
    particleColor: '#8fe8ff', particleColor2: '#ffffff',
    trail: true, trailColor: '#8fe0ff',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 三叉：中央长齿 + 两侧短齿
    const makeTine = (h, off) => spearHead({ y0: 1.30 + off, len: h, width: 0.052, thick: 0.022, socket: false }).geo;
    const center = spearHead({ y0: 1.40, len: 0.36, width: 0.078, thick: 0.026, socket: false });
    // 侧齿是弯的（向外再收）
    // 侧齿：粗壮的外张弯齿（不是细针）
    const sideTine = (sgn) => ribbonBlade({
      centerline: (t) => ({
        y: 1.33 + 0.40 * t - 0.10 * Math.pow(t, 2.6),
        z: sgn * (0.030 + 0.155 * Math.pow(t, 1.25)),
      }),
      wIn: (t) => lerp(0.026, 0.030, Math.sin(t * PI)) * (t > 0.9 ? (1 - t) / 0.1 : 1) + 0.002,
      wOut: (t) => lerp(0.022, 0.026, Math.sin(t * PI)) * (t > 0.88 ? (1 - t) / 0.12 : 1) + 0.0015,
      thick: 0.024, rows: 28, cols: 8,
      shadeFn: (t, u) => 1 - 0.08 * (1 - u) + (u > 0.9 ? 0.12 : 0),
    }).geo;
    const merged = mergeGeos([center.geo, sideTine(1), sideTine(-1)]);
    // 海水纹的连接环（三叉根部的“浪”）
    parts.push(...poleHaft({ y0: 0.03, y1: 1.36, r: 0.017, mat: 'wood-sea', wrapMat: 'leather', wraps: 12, ferruleMat: 'brass', butt: false }));
    const crown = new PartBuilder('crown', 'brass');
    crown.add(lathe([[0.022, 0], [0.028, 0.012], [0.032, 0.05], [0.024, 0.09], [0.018, 0.11]], { segments: 14, pos: [0, 1.30, 0] }));
    // 贝壳装饰
    for (const s of [-1, 1]) {
      crown.add(ellipsoid(0.020, 0.014, 0.008, { pos: [s * 0.026, 1.355, 0.01], rot: [0, 0, s * 0.5], w: 10, h: 6 }));
    }
    parts.push(crown);
    const bladePart = new PartBuilder('trident-head', 'steel');
    bladePart.add(merged);
    parts.push(bladePart);
    // 尾部珊瑚
    const butt = new PartBuilder('butt', 'brass');
    butt.add(lathe([[0.020, 0], [0.026, 0.01], [0.018, 0.06], [0, 0.14]], { segments: 12, pos: [0, -0.06, 0] }));
    parts.push(butt);
    return {
      bladeGeo: merged, parts, edgeCurve: center.edgeCurve,
      materials: { 'wood-sea': { kind: 'wood', color: '#26363f' } },
    };
  },
});

/* ==================================================== 26 战轮 */
defineWeapon({
  id: 'chakram-wheel',
  name: '战轮 · 日蚀',
  nameEn: 'Chakram of the Eclipse',
  tier: 'chaos', tierName: '狂想',
  type: '环刃', origin: '天竺 · 神庙',
  mass: 2.2,
  palette: ['#ffcf6b', '#ff5a2a', '#2a1a10'],
  lore: '它不是被扔出去的，是被“放”出去的。转起来的时候边缘会亮成一圈日食。',
  grip: [0.33, 0.51],
  fx: {
    label: '日轮 · 金环',
    preset: 'gold', aura: true, mode: 5,
    auraColor: '#ffcf6b', auraColor2: '#fff6d8', auraWidth: 0.0044, auraIntensity: 1.0,
    particles: true, presetParticles: 'spark', count: 80,
    particleColor: '#ffd77a', particleColor2: '#ffffff',
    trail: true, trailColor: '#ffe0a0',
  },
  build({ spec, matFor }) {
    /* 统一在「环面 = YZ 平面」里造（从 +X 看是一个整圆），最后不再旋转。 */
    const R = 0.30;
    const CY = 0.56;
    const parts = [];
    // ---- 主刃环：外缘极薄、内缘厚 ----
    const ringMat = new PartBuilder('ring-blade', 'blade');
    ringMat.add(chakramHead({ y0: CY, R, r: 0.02 }).geo);   // 生成在 XY → 下面转
    const ringGeo = ringMat.build();
    ringGeo.rotateY(PI / 2);                                // XY → ZY（环面竖立）
    const ringPart = new PartBuilder('ring-blade', 'blade');
    ringPart.add(ringGeo);
    parts.push(ringPart);

    // ---- 内握环 ----
    const inner = new PartBuilder('inner-ring', 'steelDark');
    const ir = new THREE.TorusGeometry(R * 0.40, 0.010, 8, 44);
    ir.rotateY(PI / 2);
    ir.scale(0.6, 1, 1);          // 压扁厚度
    ir.translate(0, CY, 0);
    inner.add(ir);
    parts.push(inner);

    // ---- 四根扁辐条（在 YZ 平面内） ----
    const spokes = new PartBuilder('spokes', 'steelDark');
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2 + PI / 4;
      const p0 = [0, CY + Math.cos(a) * R * 0.40, Math.sin(a) * R * 0.40];
      const p1 = [0, CY + Math.cos(a) * R * 0.94, Math.sin(a) * R * 0.94];
      spokes.add(tube(p0, p1, 0.013, { r2: 0.009, segments: 6 }));
    }
    parts.push(spokes);

    // ---- 中央太阳浮雕（两面） ----
    const sun = new PartBuilder('sun', 'gold');
    for (const xs of [1, -1]) {
      sun.add(lathe([[0.032, 0], [0.036, 0.005], [0.033, 0.011], [0.021, 0.015]], {
        segments: 18, pos: [xs * 0.007, CY, 0], rot: [0, 0, -xs * PI / 2],
      }));
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * PI * 2;
        sun.add(box(0.005, 0.022, 0.006, {
          pos: [xs * 0.009, CY + Math.cos(a) * 0.050, Math.sin(a) * 0.050],
          rot: [-a, 0, 0],
        }));
      }
    }
    parts.push(sun);

    // ---- 握把：横穿中心的短柄（手握住，环在前后） ----
    const handle = new PartBuilder('handle', 'leather');
    const hg = new THREE.CylinderGeometry(0.015, 0.015, 0.10, 12);
    hg.rotateZ(PI / 2);
    hg.translate(0, CY, 0);
    handle.add(hg);
    // 两端的铜箍
    const hcfg = new PartBuilder('handle-ferrule', 'brass');
    for (const xs of [1, -1]) {
      const f = new THREE.CylinderGeometry(0.019, 0.019, 0.012, 12);
      f.rotateZ(PI / 2);
      f.translate(xs * 0.046, CY, 0);
      hcfg.add(f);
    }
    parts.push(handle, hcfg);

    // ---- 刃线（整圈，拖尾沿环） ----
    const edgeCurve = Array.from({ length: 49 }, (_, i) => {
      const a = (i / 48) * PI * 2;
      return new THREE.Vector3(0, CY + Math.cos(a) * R, Math.sin(a) * R);
    });
    return { bladeGeo: ringGeo, parts, edgeCurve };
  },
});

/* ==================================================== 27 齿轮战锤 */
defineWeapon({
  id: 'gear-hammer',
  name: '齿轮战锤',
  nameEn: 'Gearbreaker Maul',
  tier: 'chaos', tierName: '狂想',
  type: '战锤', origin: '机械城 · 工坊',
  mass: 5.2,
  palette: ['#8a6a3a', '#ff7a2a', '#3a3d44'],
  lore: '锤头里嵌着一个一直在转的齿轮。它不需要电——你挥它就转，你停它也停。',
  grip: [0.10, 0.55],
  fx: {
    label: '齿轮 · 火星',
    preset: 'flame', aura: true, mode: 1,
    auraColor: '#ff7a2a', auraColor2: '#ffe6a0', auraWidth: 0.004, auraIntensity: 1.0,
    particles: true, presetParticles: 'gear', count: 80,
    particleColor: '#ffb04a', particleColor2: '#ffe0a0',
    trail: true, trailColor: '#ffa070',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 锤头：一个大方块 + 两侧可动的齿轮盘
    // 锤头：自己造（warHammerHead 的打击面是薄片，斜角下几乎看不见）
    const hammer = new PartBuilder('hammer', 'iron');
    hammer.add(box(0.100, 0.170, 0.110, { segments: 2, bevel: 0.008, pos: [0, 1.18, 0] }));
    hammer.add(box(0.108, 0.178, 0.022, { bevel: 0.004, pos: [0, 1.18, 0.064] }));
    hammer.add(box(0.108, 0.178, 0.022, { bevel: 0.004, pos: [0, 1.18, -0.064] }));
    hammer.add(lathe([[0.022, 0], [0.017, 0.03], [0.008, 0.085], [0, 0.135]], { segments: 8, pos: [0, 1.26, 0] }));
    // 侧面铆钉
    for (const sx of [-1, 1]) {
      for (const sy of [-0.045, 0.045]) {
        hammer.add(ellipsoid(0.010, 0.010, 0.010, { pos: [sx * 0.052, 1.18 + sy, 0], w: 8, h: 6 }));
      }
    }
    parts.push(hammer);
    // 齿轮：沿周向的齿
    const gears = new PartBuilder('gears', 'brass');
    for (const s of [-1, 1]) {
      const gear = buildGearGeo(0.080, 0.014, 14, 0.016);
      gear.rotateZ(PI / 2);   // 盘面朝 ±X
      gear.translate(s * 0.060, 1.18, 0);
      gears.add(gear);
      gears.add(lathe([[0.010, 0], [0.014, 0.004], [0.014, 0.012], [0.008, 0.016]], { segments: 8, pos: [s * 0.058, 1.18, 0], rot: [0, 0, s * PI / 2] }));
    }
    parts.push(gears);
    // 锤柄
    parts.push(...poleHaft({ y0: 0.03, y1: 1.14, r: 0.019, mat: 'wood-gear', wrapMat: 'leather', wraps: 12, ferruleMat: 'steelDark', butt: false }));
    // 柄尾
    const butt = new PartBuilder('butt', 'brass');
    butt.add(lathe([[0.022, 0], [0.028, 0.01], [0.020, 0.04], [0, 0.09]], { segments: 12, pos: [0, -0.04, 0] }));
    parts.push(butt);
    return {
      bladeGeo: null, parts,
      edgeCurve: [
        new THREE.Vector3(0, 1.18, 0.05), new THREE.Vector3(0, 1.28, 0.055),
        new THREE.Vector3(0, 1.18, 0.05),
      ],
      materials: { 'wood-gear': { kind: 'wood', color: '#3a2a1a' } },
    };
  },
});

function buildGearGeo(radius, depth, teeth, toothH) {
  const geos = [];
  // 主盘
  const disc = new THREE.CylinderGeometry(radius, radius, depth, 28);
  geos.push(disc);
  // 齿
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * PI * 2;
    const t = new THREE.BoxGeometry(toothH, depth * 1.1, depth * 0.9);
    t.translate(radius + toothH * 0.35, 0, 0);
    t.rotateY(-a);
    // 把 box 的 Y 轴对齐到圆柱轴（Y 轴）
    geos.push(t);
  }
  // 中心孔（用一个更小的深色圆柱模拟）
  const hole = new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, depth * 1.2, 12);
  geos.push(hole);
  return mergeGeos(geos);
}

/* ==================================================== 28 纸伞剑 */
defineWeapon({
  id: 'paper-umbrella-sword',
  name: '纸伞剑',
  nameEn: 'Karakasa Blade',
  tier: 'chaos', tierName: '狂想',
  type: '奇门兵器', origin: '日本 · 妖怪',
  mass: 1.8,
  palette: ['#e8607a', '#f2d8b8', '#2a1a20'],
  lore: '一把能撑开的刀。伞骨是刀刃，伞面是纸——下雨的时候最好用，晴天的时候最危险。',
  grip: [0.10, 0.30],
  fx: {
    label: '落樱 · 雨',
    preset: 'petal', aura: true, mode: 0,
    auraColor: '#ff8fb0', auraColor2: '#fff0f6', auraWidth: 0.0035, auraIntensity: 0.9,
    particles: true, presetParticles: 'petal', count: 120,
    particleColor: '#ffb0c8', particleColor2: '#ff5a8a',
    trail: true, trailColor: '#ffc0d8',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 伞轴 = 刀柄；沿轴向前端伸出的“刀尖”
    const blade = blades.saber({ len: 0.62, width: 0.026, thickness: 0.007, baseY: 0.30, sori: 0.02 });
    // 伞骨：12 根竹骨（弧形，从伞顶向外撑开再下垂）
    const ribs = new PartBuilder('ribs', 'bamboo');
    const RIBS = 12;
    for (let i = 0; i < RIBS; i++) {
      const a = (i / RIBS) * PI * 2;
      const pts = [];
      for (let k = 0; k <= 6; k++) {
        const t = k / 6;
        const rad = lerp(0.030, 0.255, Math.sin(t * PI * 0.5)) * (1 - 0.03 * t);
        const y = 0.66 - t * 0.30 - Math.pow(t, 2) * 0.045;
        pts.push({ x: Math.cos(a) * rad, y, z: Math.sin(a) * rad });
      }
      ribs.add(pathTube(pts, 0.0042, { sides: 4 }));
      // 骨端小球（日本和伞的骨珠）
      const end0 = pts[pts.length - 1];
      ribs.add(ellipsoid(0.0062, 0.0062, 0.0062, { pos: [end0.x, end0.y, end0.z], w: 6, h: 5 }));
    }
    parts.push(ribs);
    // 伞面：曲面（每片是两个三角形，带一点下垂弧度）
    const canopy = new PartBuilder('canopy', 'paper');
    for (let i = 0; i < RIBS; i++) {
      const a0 = (i / RIBS) * PI * 2, a1 = ((i + 1) / RIBS) * PI * 2, am = (a0 + a1) / 2;
      // 沿半径分 4 段，让它成为真正的锥面而不是平片
      const ringR = [], ringY = [];
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        ringR.push(lerp(0.030, 0.255, t));
        ringY.push(0.66 - t * 0.30 - Math.pow(t, 2) * 0.045);
      }
      for (let k = 0; k < 4; k++) {
        const r0 = ringR[k], r1 = ringR[k + 1], y0c = ringY[k], y1c = ringY[k + 1];
        const verts = [
          [Math.cos(a0) * r0, y0c, Math.sin(a0) * r0],
          [Math.cos(a1) * r0, y0c, Math.sin(a1) * r0],
          [Math.cos(a1) * r1, y1c, Math.sin(a1) * r1],
          [Math.cos(a0) * r1, y1c, Math.sin(a0) * r1],
        ];
        const g = new THREE.BufferGeometry();
        const arr = [];
        for (const v of verts) arr.push(...v);
        g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
        g.setIndex([0, 1, 2, 0, 2, 3]);
        g.computeVertexNormals();
        // 双面：纸伞从里面也要看得见
        const back = g.clone();
        back.setIndex([0, 2, 1, 0, 3, 2]);
        back.computeVertexNormals();
        canopy.add(g); canopy.add(back);
      }
    }
    parts.push(canopy);
    // 伞缘红漆环
    const rimLacquer = new PartBuilder('canopy-rim', 'lacquer-red');
    const rimPts = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * PI * 2;
      rimPts.push({ x: Math.cos(a) * 0.256, y: 0.315, z: Math.sin(a) * 0.256 });
    }
    rimLacquer.add(pathTube(rimPts, 0.0042, { sides: 6 }));
    parts.push(rimLacquer);
    // 伞顶金饰（宝珠）
    const finial = new PartBuilder('finial', 'gold');
    finial.add(lathe([[0.020, 0], [0.024, 0.008], [0.018, 0.020], [0.010, 0.028], [0.002, 0.034]], { segments: 14, pos: [0, 0.655, 0] }));
    parts.push(finial);
    // 伞柄/刀柄
    parts.push(...europeanGrip({ y0: 0.08, y1: 0.32, r: 0.014, flatten: 0.9, coreMat: 'wood-black', wrapMat: 'fabric-pink', wrapTurns: 8, ferruleMat: 'gold' }));
    const bladePart = new PartBuilder('blade', 'blade');
    bladePart.add(blade);
    parts.push(bladePart);
    return {
      bladeGeo: blade, parts, edgeCurve: blade.userData.edgeCurve,
      materials: {
        bamboo: { kind: 'wood', color: '#b89158' },
        paper: { kind: 'fabric', color: '#e6d8bc', roughness: 0.86 },
        'lacquer-red': { kind: 'fabric', color: '#8e2028', roughness: 0.32 },
        'wood-black': { kind: 'wood', color: '#241a18' },
        'fabric-pink': { kind: 'fabric', color: '#d87a98' },
      },
    };
  },
});
