/* =============================================================================
 * weapons/apocalypse.js — 第六档：末日（6 件）
 * -----------------------------------------------------------------------------
 * 规则：材料是“捡来的”。焊上去的、绑上去的、从别的东西上拆下来的。
 *   · 废铁链锯刀（把锯片焊在钢管上）
 *   · 消防斧（真的消防斧，锈 + 血槽）
 *   · 汽油锯大砍刀（锯齿背 + 油桶配重）
 *   · 辐射钉锤（钢筋焊成的钉锤，核符 + 绿光）
 *   · 骨头大镰（兽骨柄 + 骨刃，部落感）
 *   · 电磁长枪（电磁线圈 + 蓝白光，未来末日）
 * ========================================================================== */
import * as THREE from 'three';
import { defineWeapon } from '../core/builder.js';
import { blades } from '../core/blades.js';
import { PartBuilder, lathe, box, torus, ellipsoid, tube, pathTube, lerp, rand, extrudeY, mergeGeos, sweep } from '../core/cg.js';
import {
  europeanGrip, crossguard, pommel, katanaTsuka, tassel, gem, trimBand,
  poleHaft, rivetLine, chain, dishGuard, longGrip,
} from '../core/kits.js';
import { profileHead, spearHead, warAxeHead, morningStarHead, kanaboHead, petalRelief, ribbonBlade } from '../core/heads.js';

const PI = Math.PI;

/* ==================================================== 29 废铁链锯刀 */
defineWeapon({
  id: 'scrap-sawblade',
  name: '废铁链锯刀',
  nameEn: 'Scrap Sawblade Cleaver',
  tier: 'apocalypse', tierName: '末日',
  type: '大砍刀', origin: '废土 · 拾荒者',
  mass: 3.9,
  palette: ['#8a5a2a', '#ff7a2a', '#5a5a5a'],
  lore: '一片从工厂锯床上拆下来的锯片，焊在一根钢管上。锯片上的锈是真的，血也是。',
  grip: [0.10, 0.42],
  fx: {
    label: '锈火 · 火星',
    preset: 'flame', aura: true, mode: 1,
    auraColor: '#ff6a2a', auraColor2: '#ffdf9a', auraWidth: 0.004, auraIntensity: 1.0,
    particles: true, presetParticles: 'spark', count: 100,
    particleColor: '#ffa04a', particleColor2: '#ffe8b0',
    trail: true, trailColor: '#ffa06a',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 主刃：厚背砍刀（锯片风格，背上是锯齿）
    const blade = blades.machete({
      len: 0.72, width: 0.085, thickness: 0.016, baseY: 0.40, segments: 30,
      widthProfile: [[0, 0.92], [0.06, 1.0], [0.55, 0.98], [0.8, 0.9], [0.93, 0.7], [1, 0.3]],
    });
    // 背上的锯齿（真实锯片：朝一侧倒的齿）
    const p = blade.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i);
      if (z < -0.036 && y > 0.44 && y < 1.06) {
        const t = (y - 0.44) / 0.62;
        const saw = Math.abs(((t * 26) % 1) - 0.5) * 2;
        p.setZ(i, z - saw * 0.012);
      }
    }
    blade.computeVertexNormals();
    // 钢管柄（直接就是柄）
    parts.push(...poleHaft({ y0: 0.05, y1: 0.44, r: 0.019, mat: 'steel-rust', wrapMat: 'tape', wraps: 8, ferruleMat: 'steelDark', butt: false }));
    // 焊点（锯片与钢管的连接处，一圈不规则的铁疙瘩）
    const weld = new PartBuilder('weld', 'iron');
    const rnd = rand(13);
    for (let i = 0; i < 9; i++) {
      const a = rnd() * PI * 2, rr = 0.020 + rnd() * 0.008;
      weld.add(ellipsoid(0.007 + rnd() * 0.004, 0.010 + rnd() * 0.006, 0.010, {
        pos: [Math.cos(a) * rr, 0.38 + rnd() * 0.05, Math.sin(a) * rr * 0.7 - 0.02], w: 6, h: 5,
      }));
    }
    parts.push(weld);
    // 胶带缠绕（末日风格）
    const tape = new PartBuilder('tape-wrap', 'tape');
    for (let i = 0; i < 8; i++) {
      const y = 0.10 + i * 0.024;
      tape.add(torus(0.0205, 0.0030, { radial: 4, tubular: 10, pos: [0, y, 0], rot: [PI / 2, 0.05, 0] }));
    }
    parts.push(tape);
    // 尾部配重（一个焊上去的螺帽）
    const nut = new PartBuilder('butt-nut', 'steelDark');
    nut.add(lathe([[0.024, 0], [0.028, 0.006], [0.028, 0.032], [0.024, 0.038]], { segments: 6, pos: [0, -0.02, 0] }));
    parts.push(nut);
    const bladePart = new PartBuilder('blade', 'steel-rust-blade');
    bladePart.add(blade);
    parts.push(bladePart);
    return {
      bladeGeo: blade, parts,
      materials: {
        'steel-rust': { kind: 'iron', color: '#8a7a6a', roughness: 0.7 },
        'steel-rust-blade': { kind: 'steel', color: '#c0b49a', roughness: 0.36 },
        tape: { kind: 'leather', color: '#3a3230' },
      },
    };
  },
});

/* ==================================================== 30 消防斧 */
defineWeapon({
  id: 'fire-axe',
  name: '消防斧',
  nameEn: 'Fireman\'s Axe — Last Call',
  tier: 'apocalypse', tierName: '末日',
  type: '单刃斧', origin: '城市废墟 · 消防队',
  mass: 1.9,
  palette: ['#c9302c', '#8a9099', '#3a3d44'],
  lore: '红色漆已经掉了一半。它救过人，也破过门。最后那扇门后面是什么，没人提。',
  grip: [0.10, 0.52],
  fx: {
    label: '无 · 但刃口有火光',
    preset: 'flame', aura: true, mode: 1,
    auraColor: '#ff5a2a', auraColor2: '#ffd9a0', auraWidth: 0.0026, auraIntensity: 0.85,
    particles: true, presetParticles: 'spark', count: 60,
    particleColor: '#ff8a4a', particleColor2: '#ffe0b0',
    trail: true, trailColor: '#ff9a6a',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 斧头：单刃 + 背面平锤（消防斧的标准配置）
    const axe = warAxeHead({ y0: 1.10, height: 0.32, reach: 0.185, thick: 0.044 });
    const axePart = new PartBuilder('axe-head', 'axe-red');
    axePart.add(axe.geo);
    // 背面平锤
    axePart.add(box(0.034, 0.075, 0.058, { segments: 2, bevel: 0.004, pos: [0, 1.21, -0.045] }));
    parts.push(axePart);
    // 柄（红色漆木，带黑胶握把）
    parts.push(...poleHaft({ y0: 0.03, y1: 1.18, r: 0.0172, mat: 'wood-red', wrapMat: 'rubber', wraps: 11, ferruleMat: 'steelDark', butt: false }));
    // 柄底破门锥
    const spike = new PartBuilder('butt-spike', 'steelDark');
    spike.add(lathe([[0.017, 0], [0.022, 0.012], [0.014, 0.04], [0, 0.075]], { segments: 10, pos: [0, -0.055, 0] }));
    parts.push(spike);
    // 斧头与柄的连接铁箍
    const collar = new PartBuilder('collar', 'steelDark');
    collar.add(lathe([[0.021, 0], [0.026, 0.009], [0.026, 0.055], [0.021, 0.066]], { segments: 12, pos: [0, 1.08, 0] }));
    parts.push(collar);
    return {
      bladeGeo: null, parts, edgeCurve: axe.edgeCurve,
      materials: {
        'axe-red': { kind: 'steel', color: '#9c2e22', roughness: 0.52, metalness: 0.7, envMapIntensity: 0.6 },
        'wood-red': { kind: 'wood', color: '#a83a30' },
        rubber: { kind: 'leather', color: '#24222a' },
      },
    };
  },
});

/* ==================================================== 31 汽油锯大砍刀 */
defineWeapon({
  id: 'fuel-chopper',
  name: '汽油锯大砍刀',
  nameEn: 'Fuel-Chopper',
  tier: 'apocalypse', tierName: '末日',
  type: '大砍刀', origin: '废土 · 车队',
  mass: 4.4,
  palette: ['#c9a23a', '#ff6a2a', '#4a3a2a'],
  lore: '从割草机、摩托车、油桶上各拆一点东西，焊成一把刀。油箱还在，摇一摇还有声音。',
  grip: [0.08, 0.40],
  fx: {
    label: '油气 · 余烬',
    preset: 'flame', aura: true, mode: 1,
    auraColor: '#ff7a2a', auraColor2: '#ffe0a0', auraWidth: 0.0035, auraIntensity: 1.0,
    particles: true, presetParticles: 'ember', count: 110,
    particleColor: '#ff8a3a', particleColor2: '#ffd890',
    trail: true, trailColor: '#ffa070',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 长弯砍刀身 + 锯齿背
    const blade = blades.kukri({
      len: 0.44, width: 0.062, thickness: 0.014, baseY: 0.42, segments: 30,
    });
    // 背部锯齿
    const p = blade.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i);
      if (z < -0.03 && y > 0.44 && y < 0.82) {
        const t = (y - 0.44) / 0.38;
        p.setZ(i, z - Math.abs(((t * 16) % 1) - 0.5) * 0.018);
      }
    }
    blade.computeVertexNormals();
    // 焊在钢管上的长柄
    parts.push(...poleHaft({ y0: 0.04, y1: 0.46, r: 0.020, mat: 'steel-dark-pipe', wrapMat: 'tape', wraps: 10, ferruleMat: 'steelDark', butt: false }));
    // 油箱（焊在柄尾的旧油桶）
    const tank = new PartBuilder('fuel-tank', 'axe-yellow');
    tank.add(box(0.10, 0.13, 0.075, { segments: 2, bevel: 0.006, pos: [0, 0.10, -0.045] }));
    tank.add(lathe([[0.020, 0], [0.024, 0.006], [0.024, 0.02], [0.018, 0.026]], { segments: 10, pos: [0, 0.16, -0.045] }));
    // 油管
    tank.add(pathTube([
      { x: 0.02, y: 0.16, z: -0.045 }, { x: 0.06, y: 0.20, z: -0.03 }, { x: 0.06, y: 0.26, z: 0.0 },
    ], 0.006, { sides: 5 }));
    parts.push(tank);
    // 焊接痕
    const weld = new PartBuilder('weld', 'iron');
    const rnd = rand(29);
    for (let i = 0; i < 12; i++) {
      const a = rnd() * PI * 2;
      weld.add(ellipsoid(0.006 + rnd() * 0.005, 0.008, 0.008, {
        pos: [Math.cos(a) * 0.024, 0.40 + rnd() * 0.06, Math.sin(a) * 0.018], w: 6, h: 5,
      }));
    }
    parts.push(weld);
    const bladePart = new PartBuilder('blade', 'steel-worn');
    bladePart.add(blade);
    parts.push(bladePart);
    return {
      bladeGeo: blade, parts,
      materials: {
        'steel-dark-pipe': { kind: 'steel', color: '#4a4a4e', roughness: 0.6, metalness: 0.9 },
        'steel-worn': { kind: 'steel', color: '#b0b0aa', roughness: 0.35 },
        'axe-yellow': { kind: 'steel', color: '#c9a23a', roughness: 0.5, metalness: 0.6 },
        tape: { kind: 'leather', color: '#2a2622' },
      },
    };
  },
});

/* ==================================================== 32 辐射钉锤 */
defineWeapon({
  id: 'rad-mace',
  name: '辐射钉锤',
  nameEn: 'Rad-Hammer',
  tier: 'apocalypse', tierName: '末日',
  type: '钉锤', origin: '禁区 · 拾荒者',
  mass: 6.2,
  palette: ['#7fff6a', '#a8b0a0', '#3a2a1a'],
  lore: '锤头是从反应堆外壳上切下来的。它自己会发出一点点绿光——拿久了，你的手会先知道。',
  grip: [0.10, 0.50],
  fx: {
    label: '辐射 · 绿屑',
    preset: 'void', aura: true, mode: 4,
    auraColor: '#5aff8a', auraColor2: '#d8ffb0', auraWidth: 0.0035, auraIntensity: 1.1,
    particles: true, presetParticles: 'gear', count: 90,
    particleColor: '#7aff9a', particleColor2: '#e0ffc0',
    trail: true, trailColor: '#a0ffb0',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 锤头：钢筋焊成的球 + 焊上去的螺栓尖刺
    const head = new PartBuilder('mace-head', 'rad-metal');
    head.add(ellipsoid(0.075, 0.072, 0.075, { pos: [0, 1.18, 0], w: 16, h: 12 }));
    const rnd = rand(41);
    for (let i = 0; i < 18; i++) {
      const phi = Math.acos(1 - 2 * (i + 0.5) / 18);
      const theta = PI * (1 + Math.sqrt(5)) * i;
      const dx = Math.sin(phi) * Math.cos(theta), dy = Math.cos(phi), dz = Math.sin(phi) * Math.sin(theta);
      head.add(tube(
        [dx * 0.07, 1.18 + dy * 0.07, dz * 0.07],
        [dx * 0.115, 1.18 + dy * 0.115, dz * 0.115],
        0.011, { r2: 0.003, segments: 5 },
      ));
    }
    parts.push(head);
    // 辐射符（三叶）——三片薄板
    const tri = new PartBuilder('rad-symbol', 'rad-glow');
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2 - PI / 2;
      const shape = [];
      // 一片扇形的符号
      for (let k = 0; k <= 6; k++) {
        const aa = a - 0.4 + (k / 6) * 0.8;
        shape.push([Math.cos(aa) * 0.052, Math.sin(aa) * 0.052]);
      }
      for (let k = 6; k >= 0; k--) {
        const aa = a - 0.32 + (k / 6) * 0.64;
        shape.push([Math.cos(aa) * 0.024, Math.sin(aa) * 0.024]);
      }
      const g = extrudeY(shape, { y0: -0.002, y1: 0.002 });
      g.rotateX(-PI / 2);
      g.translate(0, 1.18, 0);
      tri.add(g);
    }
    parts.push(tri);
    // 柄：粗钢管 + 缠胶带
    parts.push(...poleHaft({ y0: 0.03, y1: 1.12, r: 0.019, mat: 'pipe', wrapMat: 'tape', wraps: 12, ferruleMat: 'steelDark', butt: false }));
    // 尾部配重
    const butt = new PartBuilder('butt', 'rad-metal');
    butt.add(lathe([[0.026, 0], [0.032, 0.008], [0.024, 0.04], [0, 0.08]], { segments: 8, pos: [0, -0.04, 0] }));
    parts.push(butt);
    return {
      bladeGeo: null, parts,
      edgeCurve: [new THREE.Vector3(0, 1.18, 0.07), new THREE.Vector3(0, 1.25, 0.075), new THREE.Vector3(0, 1.18, 0.07)],
      materials: {
        'rad-metal': { kind: 'iron', color: '#9a9a5a', roughness: 0.6 },
        'rad-glow': { type: 'emissive', color: '#6aff8a', base: '#1a3a20', intensity: 1.6, pulse: 0.25 },
        pipe: { kind: 'steel', color: '#5a5a58', roughness: 0.55 },
        tape: { kind: 'leather', color: '#2a2622' },
      },
    };
  },
});

/* ==================================================== 33 骨头大镰 */
defineWeapon({
  id: 'bone-scythe',
  name: '兽骨大镰',
  nameEn: 'Boneclaw Scythe',
  tier: 'apocalypse', tierName: '末日',
  type: '长柄镰', origin: '荒原 · 骨部落',
  mass: 3.4,
  palette: ['#d8c8a8', '#8a2f2a', '#3a2a1a'],
  lore: '不是铁打的。刃是一整根巨兽的肋骨，柄是腿骨，绑绳是它自己的筋。部落的人说，这把镰会自己找猎物。',
  grip: [0.14, 0.60],
  fx: {
    label: '骨火 · 血雾',
    preset: 'flame', aura: true, mode: 1,
    auraColor: '#ff4a2a', auraColor2: '#ffd0a0', auraWidth: 0.0044, auraIntensity: 1.05,
    particles: true, presetParticles: 'ash', count: 90,
    particleColor: '#c86a4a', particleColor2: '#ffe0c0',
    trail: true, trailColor: '#ffb090',
  },
  build({ spec, matFor }) {
    const parts = [];
    // 骨刃：肋骨形状的弧刃（径向板件，保证不自交）
    // 骨镰：巨大的肋骨形弯刃（沿一条先直后猛弯的中心线）
    const head = ribbonBlade({
      centerline: (t) => ({
        y: 1.26 + 0.56 * t,          // 根部插进骨柄（柄顶 ≈1.30）
        z: 0.02 + 0.60 * Math.pow(t, 2.3),
      }),
      wIn: (t) => lerp(0.030, 0.080, Math.sin(Math.pow(t, 0.55) * PI)) * (t > 0.88 ? (1 - t) / 0.12 : 1) + 0.003,
      wOut: (t) => lerp(0.024, 0.062, Math.sin(Math.pow(t, 0.7) * PI * 0.95)) * (t > 0.85 ? (1 - t) / 0.15 : 1) + 0.002,
      thick: 0.020, rows: 40, cols: 8,
      shadeFn: (t, u) => 1 - 0.06 * (1 - u) + (u > 0.9 ? 0.10 : 0),
    });
    const headGeo = head.geo;
    const headPart = new PartBuilder('bone-blade', 'bone-blade');
    headPart.add(headGeo);
    parts.push(headPart);
    // 骨柄：一根连续的骨干 + 外面裹一圈圈脊椎骨（骨节之间有骨体连着，不会浮空）
    const haftParts = new PartBuilder('bone-haft', 'bone');
    haftParts.add(lathe([
      [0.017, 0.03], [0.020, 0.08], [0.019, 0.60], [0.021, 1.10], [0.019, 1.28], [0.016, 1.32],
    ], { segments: 12 }));
    for (let i = 0; i < 9; i++) {
      const y = 0.11 + i * 0.128;
      // 每节：球体中间的“椎体”，上下各收一点，彼此咬合
      haftParts.add(lathe([
        [0.020, 0], [0.030, 0.010], [0.033, 0.034], [0.030, 0.062], [0.020, 0.074],
      ], { segments: 10, pos: [0, y, 0] }));
      // 横向的棘突（脊椎骨的横突，做成小翼）
      for (const sgn of [-1, 1]) {
        haftParts.add(box(0.010, 0.020, 0.052, { pos: [sgn * 0.030, y + 0.036, 0], rot: [0, 0, sgn * 0.10], bevel: 0.003 }));
      }
    }
    parts.push(haftParts);
    // 绑绳（筋）
    const binding = new PartBuilder('binding', 'sinew');
    for (let i = 0; i < 12; i++) {
      const y = 0.115 + i * 0.092;
      binding.add(torus(0.0335, 0.0034, { radial: 4, tubular: 10, pos: [0, y, 0], rot: [PI / 2, 0.2, 0] }));
    }
    parts.push(binding);
    // 头骨装饰
    const skull = new PartBuilder('skull', 'bone');
    skull.add(ellipsoid(0.040, 0.036, 0.05, { pos: [0, 1.28, -0.03], w: 12, h: 8 }));
    skull.add(ellipsoid(0.011, 0.010, 0.008, { pos: [-0.017, 1.295, 0.012], w: 6, h: 5, shade: () => 0.2 }));
    skull.add(ellipsoid(0.011, 0.010, 0.008, { pos: [0.017, 1.295, 0.012], w: 6, h: 5, shade: () => 0.2 }));
    parts.push(skull);
    return {
      bladeGeo: headGeo, parts, edgeCurve: head.edgeCurve,
      materials: {
        bone: { kind: 'bone', color: '#d8c8a8' },
        'bone-blade': { kind: 'bone', color: '#e8dcc0', roughness: 0.45, clearcoat: 0.35 },
        sinew: { kind: 'leather', color: '#7a5a3a' },
      },
    };
  },
});

/* ==================================================== 34 电磁长枪 */
defineWeapon({
  id: 'rail-lance',
  name: '电磁长枪',
  nameEn: 'Rail Lance — MK-IX',
  tier: 'apocalypse', tierName: '末日',
  type: '长枪', origin: '前文明 · 军工',
  mass: 7.5,
  palette: ['#6fb0ff', '#e8f4ff', '#2a3448'],
  lore: '它没有刃。两根导轨，一组线圈，一块还剩 12% 的电池。开一枪要充三秒——这三秒里，它在发蓝光。',
  grip: [0.16, 0.66],
  fx: {
    label: '电磁 · 蓝色电弧',
    preset: 'storm', aura: true, mode: 3,
    auraColor: '#5fa8ff', auraColor2: '#e0f0ff', auraWidth: 0.0044, auraIntensity: 1.35,
    particles: true, presetParticles: 'spark', count: 110,
    particleColor: '#8fc8ff', particleColor2: '#ffffff',
    lightning: true, lightningColor: '#9fd8ff', lightningIntensity: 1.6,
    trail: true, trailColor: '#a8d0ff',
    runeRing: { r: 0.055, y: 0.70, color: '#7fc0ff', runes: 8, spin: 2.2 },
  },
  build({ spec, matFor }) {
    const parts = [];
    // 枪头：金属尖（但其实靠导轨放电）
    const tip = spearHead({ y0: 1.32, len: 0.34, width: 0.058, thick: 0.024, socket: false });
    // 两根平行导轨
    const rails = new PartBuilder('rails', 'gunmetal');
    for (const s of [-1, 1]) {
      rails.add(box(0.026, 0.80, 0.034, { segments: 2, bevel: 0.004, pos: [s * 0.030, 0.94, 0] }));
    }
    // 线圈（沿导轨的环）
    for (let i = 0; i < 7; i++) {
      const y = 0.66 + i * 0.085;
      rails.add(torus(0.042, 0.010, { radial: 6, tubular: 20, pos: [0, y, 0], rot: [PI / 2, 0, 0], scale: [1, 1, 1] }));
    }
    parts.push(rails);
    // 发光导轨槽（两条 emissive 薄片）
    const glowSlots = new PartBuilder('glow-slots', 'rail-glow');
    for (const s of [-1, 1]) {
      glowSlots.add(box(0.008, 0.72, 0.008, { pos: [s * 0.016, 0.94, 0.014] }));
    }
    parts.push(glowSlots);
    // 能源盒
    const power = new PartBuilder('power-cell', 'gunmetal');
    power.add(box(0.055, 0.10, 0.06, { segments: 2, bevel: 0.005, pos: [0, 0.58, -0.05] }));
    power.add(box(0.040, 0.02, 0.045, { segments: 1, pos: [0, 0.64, -0.05] }));
    parts.push(power);
    // 电池指示灯
    const lights = new PartBuilder('lights', 'light-green');
    for (let i = 0; i < 3; i++) lights.add(box(0.008, 0.008, 0.004, { pos: [0.018, 0.60 + i * 0.02, -0.079] }));
    parts.push(lights);
    // 长柄（后半段）
    parts.push(...poleHaft({ y0: 0.03, y1: 0.70, r: 0.018, mat: 'gunmetal-dark', wrapMat: 'rubber', wraps: 10, ferruleMat: 'gunmetal', butt: false }));
    // 尾部线圈
    const rear = new PartBuilder('rear', 'gunmetal');
    rear.add(lathe([[0.022, 0], [0.030, 0.01], [0.030, 0.05], [0.022, 0.06]], { segments: 10, pos: [0, -0.03, 0] }));
    parts.push(rear);
    const tipPart = new PartBuilder('lance-tip', 'gunmetal-bright');
    tipPart.add(tip.geo);
    parts.push(tipPart);
    return {
      bladeGeo: tip.geo, parts, edgeCurve: tip.edgeCurve,
      materials: {
        gunmetal: { kind: 'steel', color: '#3a4658', roughness: 0.35, metalness: 1 },
        'gunmetal-bright': { kind: 'steel', color: '#c8d8ea', roughness: 0.12 },
        'gunmetal-dark': { kind: 'steel', color: '#262e3a', roughness: 0.5 },
        'rail-glow': { type: 'emissive', color: '#6fc0ff', base: '#10324a', intensity: 2.2, pulse: 0.3 },
        'light-green': { type: 'emissive', color: '#6aff8a', base: '#0a2a10', intensity: 2.0 },
        rubber: { kind: 'leather', color: '#1a1c22' },
      },
    };
  },
});
