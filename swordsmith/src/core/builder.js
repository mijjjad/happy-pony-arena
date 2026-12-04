/* =============================================================================
 * builder.js — 武器装配：把零件拼成组、算握持坐标系、挂特效
 * -----------------------------------------------------------------------------
 * 对外只需要两个函数：
 *   defineWeapon(spec)    注册武器定义（构建函数 + 材质 + 特效 + 手感数值）
 *   buildWeapon(spec)     实例化 THREE.Group（含 raw 模型层 + 手部坐标系）
 *
 * 坐标系约定（关键，游戏侧接入只看这一段）：
 *   模型层（raw）：+Y = 刃尖方向，+Z = 刃口方向，原点 = 柄底。
 *   手部层（group）：原点 = 握点（grip 区间中点），
 *                    +Z = 刃尖方向，+Y = 刃口朝上（或 spec.hand.roll 微调）。
 *   直接把 group 挂到手部骨骼，或按 spec.mass 当刚体用即可。
 *
 * 每个武器对象暴露：
 *   group      THREE.Group（手部坐标系，直接可挂）
 *   raw        THREE.Group（模型坐标系，图鉴展示用）
 *   spec       原始定义
 *   grip       { point, axis, up }  世界/模型坐标里的握点与朝向
 *   mass       kg（物理游戏直接用）
 *   length     m（全长）
 *   edgeCurve  模型坐标的刃线（米，供特效/斩击判定）
 *   fx         特效 rig（可空）
 *   materialList  所有材质（每帧 tickMaterials 更新流光）
 *   update(t, dt, swing)  驱动特效
 *   dispose()
 * ========================================================================== */
import * as THREE from 'three';
import { mergeGeos, PartBuilder } from './cg.js';
import { resolveMaterial, tickMaterials, resetMaterials } from './materials.js';
import { createFx, extractEdgeCurve } from './effects.js';

/** 导出模式：去掉贴图（300KB 的 glb 只剩几十 KB，游戏再按需贴） */
function stripTextures(m) {
  if (m.map) m.map = null;
  if (m.normalMap) m.normalMap = null;
  if (m.roughnessMap) m.roughnessMap = null;
  if (m.metalnessMap) m.metalnessMap = null;
  /* 贴图去掉了，但顶点色 COLOR_0 还在 —— 必须打开 vertexColors，
     否则几何里带着顶点色、材质却不采样，等于白导。 */
  m.vertexColors = true;
  // 纯色需要更亮一点来补偿贴图里被平均掉的细节
  m.color.multiplyScalar(1.04);
  m.needsUpdate = true;
}

/**
 * 把自定义顶点属性 aShade 转成 glTF 标准 COLOR_0。
 *
 * GLB 导出时贴图被 stripTextures 去掉了，预览里那些锻打纹 / 血槽 / 刃口研磨带
 * 有一大半是靠 aShade 顶点色撑起来的。不转成 COLOR_0 的话，游戏里拿到的就是一片素色
 * 金属 —— 看着比预览里差一大截。
 *
 * three 的 GLTFExporter 会自动把 COLOR_0 挂成 vertexColors，material.vertexColors
 * 不需要手动开（导出器会处理），所以这里只管把属性名换掉。
 */
function aShadeToVertexColor(geo) {
  const sh = geo.attributes.aShade;
  if (!sh) return geo;
  const n = sh.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = Math.max(0, Math.min(2, sh.getX(i)));   // aShade 会略微 >1（刃口亮线）
    // 顶点色是线性空间的乘数：>1 的亮部压到 1，否则会被裁掉
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.min(1, v);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute('aShade');
  return geo;
}

/* ------------------------------------------------------------ 注册表 */

const REGISTRY = new Map();
export function defineWeapon(spec) {
  if (!spec || !spec.id) throw new Error('weapon spec 需要 id');
  REGISTRY.set(spec.id, spec);
  return spec;
}
export function getWeapon(id) { return REGISTRY.get(id); }
export function allWeapons() { return [...REGISTRY.values()]; }

/* ------------------------------------------------------------ 构建 */

const WEAPON_DEFAULT_MATS = {
  blade: { kind: 'blade' },
  steel: { kind: 'steel' },
  steelDark: { kind: 'steelDark' },
  iron: { kind: 'iron' },
  brass: { kind: 'brass' },
  gold: { kind: 'gold' },
  wood: { kind: 'wood' },
  leather: { kind: 'leather' },
  fabric: { kind: 'fabric' },
  bone: { kind: 'bone' },
  obsidian: { kind: 'obsidian' },
  filigree: { kind: 'filigree' },
  scale: { kind: 'scale' },
  meteor: { kind: 'meteor' },
  gem: { type: 'gem', kind: 'gem' },
  'gem-ruby': { type: 'gem', kind: 'gem-ruby' },
  'gem-sapphire': { type: 'gem', kind: 'gem-sapphire' },
  'gem-jade': { type: 'gem', kind: 'gem-jade' },
  'gem-topaz': { type: 'gem', kind: 'gem-topaz' },
  'gem-amethyst': { type: 'gem', kind: 'gem-amethyst' },
};

/**
 * 构建武器
 * @param {object} spec
 * @param {object} opts  { fx: boolean, quality: 'high'|'low' }
 */
export function buildWeapon(spec, opts = {}) {
  const { fx = true, exportMode = false } = opts;
  const raw = new THREE.Group();
  raw.name = 'raw-model';
  const materials = [];
  const materialByKey = new Map();

  const matFor = (key) => {
    if (materialByKey.has(key)) return materialByKey.get(key);
    // 皮肤槽：spec.materials 里声明了就按皮肤的 kind 建（例如 fabric-pink 是织物）
    const sk = spec.materials?.[key];
    const base = WEAPON_DEFAULT_MATS[key] || (sk ? { kind: sk.kind || 'steel' } : { kind: 'steel' });
    const def = { ...base, ...(sk || {}) };
    const m = resolveMaterial(def);
    if (exportMode) stripTextures(m);
    m.userData.key = key;
    materialByKey.set(key, m);
    materials.push(m);
    return m;
  };

  // 1) 构建函数返回 { bladeGeo, parts, extras }
  const built = spec.build({ spec, matFor });
  // 共享材质登记：同一把武器的所有槽都可能引用这些覆盖（build 里通过 matFor 也会查）
  if (spec.materials) {
    for (const [k, v] of Object.entries(spec.materials)) {
      if (materialByKey.has(k)) continue;
      const m = resolveMaterial({ ...(WEAPON_DEFAULT_MATS[k] || {}), ...v });
      if (exportMode) stripTextures(m);
      m.userData.key = k;
      materialByKey.set(k, m);
      materials.push(m);
    }
  }
  // spec.build 也可以返回材质槽（例如粉色柄卷），一并登记
  if (built.materials) {
    for (const [k, v] of Object.entries(built.materials)) {
      const m = resolveMaterial(v);
      if (exportMode) stripTextures(m);
      m.userData.key = k;
      materialByKey.set(k, m);
      materials.push(m);
    }
  }
  const bladeGeo = built.bladeGeo;
  const parts = built.parts || [];
  const extras = built.extras || [];   // { geo, matKey } 任意附加网格

  // 2) 刃身
  if (bladeGeo) {
    const mat = matFor(spec.bladeMat || 'blade');
    if (exportMode) aShadeToVertexColor(bladeGeo);
    const mesh = new THREE.Mesh(bladeGeo, mat);
    mesh.name = 'blade';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    raw.add(mesh);
  }

  // 3) 零件
  for (const pb of parts) {
    if (!pb || !pb.geos || !pb.geos.length) continue;
    const geo = mergeGeos(pb.geos);
    if (exportMode) aShadeToVertexColor(geo);
    const mat = matFor(pb.matKey);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = pb.name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    raw.add(mesh);
  }
  for (const ex of extras) {
    if (!ex.geo) continue;
    if (exportMode) aShadeToVertexColor(ex.geo);
    const mesh = new THREE.Mesh(ex.geo, matFor(ex.matKey || 'steel'));
    mesh.name = ex.name || 'extra';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    raw.add(mesh);
  }

  // 4) 包围盒 / 握点 / 方向
  raw.updateMatrixWorld(true);
  const bbox = new THREE.Box3().setFromObject(raw);
  const size = bbox.getSize(new THREE.Vector3());
  const grip = spec.grip || [0.045, 0.24];
  const gripY = (grip[0] + grip[1]) * 0.5;
  const gripLen = Math.max(0.02, grip[1] - grip[0]);

  // 刃线（模型坐标）：优先用 build 产出的，否则从几何里抽
  let edgeCurve = built.edgeCurve || (bladeGeo && bladeGeo.userData.edgeCurve) || [];
  if (Array.isArray(edgeCurve) && edgeCurve.length && !edgeCurve[0]?.isVector3) {
    edgeCurve = edgeCurve.map((p) => new THREE.Vector3(Array.isArray(p) ? p[0] : p.x, Array.isArray(p) ? p[1] : p.y, Array.isArray(p) ? p[2] : p.z));
  }
  if ((!edgeCurve || edgeCurve.length < 4) && bladeGeo) {
    edgeCurve = extractEdgeCurve(bladeGeo, 40, { minZ: -1 });
  }

  // 5) 手部坐标系：模型 +Y→世界 +Z；+Z→世界 +Y
  const hand = spec.hand || {};
  const qAxes = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(-1, 0, 0),   // 模型 X → -X
    new THREE.Vector3(0, 0, 1),    // 模型 Y → +Z
    new THREE.Vector3(0, 1, 0),    // 模型 Z → +Y
  ));
  const qExtra = new THREE.Quaternion().setFromEuler(new THREE.Euler(
    hand.pitch || 0, hand.yaw || 0, hand.roll || 0, 'XYZ',
  ));
  const qHand = qExtra.multiply(qAxes);

  // 握点：沿刃身轴线。弯刀刃身有曲率，握点取根部轴线中点（grip 区间）
  const gripPoint = new THREE.Vector3(0, gripY, 0);
  // raw 永远保持在“模型坐标”（原点=柄底，+Y=刃尖），图鉴/导出直接用它。
  // handPivot 负责把模型摆进游戏的手部坐标系：握点→原点，+Y→+Z。
  const handPivot = new THREE.Group();
  handPivot.name = 'hand-pivot';
  handPivot.position.copy(gripPoint).multiplyScalar(-1);
  handPivot.quaternion.copy(qHand);
  handPivot.add(raw);
  const outer = new THREE.Group();
  outer.name = spec.id || 'weapon';
  outer.add(handPivot);

  // 特效挂在 raw 上（模型坐标，跟刃走）
  let fxRig = null;
  if (fx && spec.fx && spec.fx.enabled !== false) {
    const fakeWeapon = { group: raw, edgeCurve, spec, seed: spec.seed || 3 };
    fxRig = createFx(fakeWeapon, opts);
    // 粒子原点从模型底部移到刃身中段
    if (fxRig.particles) fxRig.particles.origin.set(0, (grip[1] + size.y) * 0.55, 0);
  }

  const weapon = {
    id: spec.id,
    spec,
    group: outer,      // 游戏直接挂手
    handPivot,
    raw,
    materials,
    materialByKey,
    grip: { point: gripPoint, y: gripY, length: gripLen },
    mass: spec.mass ?? 1.2,
    length: size.y,
    bbox,
    edgeCurve,
    fx: fxRig,
    update(t, dt, swing = 0) {
      tickMaterials(materials, t);
      if (fxRig) fxRig.update(t, dt, swing);
      weapon.swing = swing;
    },
    dispose() {
      raw.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
      if (fxRig) fxRig.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    },
  };
  return weapon;
}

/* ------------------------------------------------------------ 图鉴辅助 */

/** 从 spec 生成“卡片元数据”（名字、稀有度、质量、描述），不构建几何 */
export function catalogEntry(spec) {
  return {
    id: spec.id,
    name: spec.name,
    nameEn: spec.nameEn,
    tier: spec.tier,
    mass: spec.mass,
    lengthHint: spec.lengthHint || '',
    type: spec.type || 'sword',
    origin: spec.origin || '',
    lore: spec.lore || '',
    fx: spec.fx?.preset || 'none',
    palette: spec.palette || [],
  };
}

export { resetMaterials };
