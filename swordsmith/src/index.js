/* =============================================================================
 * swordsmith — 物理剑斗游戏 · 冷兵器库（30 件）
 * -----------------------------------------------------------------------------
 * 对外 API（游戏侧只需要这几行）：
 *
 *   import { allWeapons } from './swordsmith/src/index.js';
 *   import { buildWeapon } from './swordsmith/src/index.js';
 *
 *   const spec = allWeapons()[0];                    // 或按 id 查
 *   const weapon = buildWeapon(spec);                // THREE.Group（手部坐标系）
 *   scene.add(weapon.group);                         // 直接挂手
 *   weapon.update(time, dt, swingAmount);            // 每帧：驱动流光/粒子
 *   weapon.mass / weapon.length / weapon.edgeCurve   // 物理 / 判定用
 *
 * 没有别的要求：不用改任何既有代码，不依赖贴图文件，不依赖外部资源。
 * ========================================================================== */
import './weapons/legacy.js';
import './weapons/crafted.js';
import './weapons/arcane.js';
import './weapons/legend.js';
import './weapons/chaos.js';
import './weapons/apocalypse.js';

export {
  defineWeapon, buildWeapon, allWeapons, getWeapon, catalogEntry,
} from './core/builder.js';
export { studioEnv, resetMaterials, tickMaterials } from './core/materials.js';
export { disposeSurfaces } from './core/textures.js';
