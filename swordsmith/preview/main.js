/* =============================================================================
 * preview/main.js — 武器库浏览器（给美术验收 / 游戏内图鉴都能用）
 * -----------------------------------------------------------------------------
 * 用法：cd swordsmith && npx serve . （或任意静态服务器）
 *      打开 /preview/
 * 查询参数：
 *   ?id=<weapon-id>     直接展示某把
 *   ?shot=1             截图模式（隐藏 UI，用于自检）
 *   ?y=1.2&d=3.2&rx=0.2 相机预设
 * ========================================================================== */
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/loaders/GLTFExporter.js';
import { buildWeapon, allWeapons, catalogEntry } from '../src/index.js';
import { studioEnv, resetMaterials } from '../src/core/materials.js';
import { setTextureSize } from '../src/core/textures.js';

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') === '1';

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(canvas.clientWidth || 900, canvas.clientHeight || 700, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0c12);
scene.environment = studioEnv(renderer);
scene.environmentIntensity = 0.85;

const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 50);

/* ---------------------------------------------------------------- 灯光 */

// 三灯“摄影棚”布光：主光负责形，侧逆光负责金属轮廓，底部补光负责反光。
// 只有主光投影，且用大半径软阴影 —— 避免出现“墙角一样的硬阴影楔形”。
const key = new THREE.DirectionalLight(0xfff4e2, 4.6);
key.position.set(2.6, 3.0, 1.1);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.near = 0.1;
key.shadow.camera.far = 14;
key.shadow.camera.left = -1.4;
key.shadow.camera.right = 1.4;
key.shadow.camera.top = 1.8;
key.shadow.camera.bottom = -0.6;
key.shadow.bias = -0.0006;
key.shadow.radius = 6;
key.shadow.blurSamples = 16;
scene.add(key);

const rim = new THREE.DirectionalLight(0xa8c8ff, 5.6);
rim.position.set(-2.8, 1.4, -1.0);
scene.add(rim);

const rim2 = new THREE.DirectionalLight(0xffd9a8, 2.6);
rim2.position.set(-1.2, 0.4, 2.6);
scene.add(rim2);

const fill = new THREE.DirectionalLight(0xffd9a8, 1.6);
fill.position.set(0.2, -1.4, 1.0);
scene.add(fill);

const hemi = new THREE.HemisphereLight(0x4a5878, 0x070810, 1.05);
scene.add(hemi);

/* 展示台：一个带微弱反射的深色圆台 + 一圈光晕 */
const turntable = new THREE.Group();
scene.add(turntable);
const podium = new THREE.Mesh(
  new THREE.CylinderGeometry(0.7, 0.76, 0.035, 64),
  new THREE.MeshPhysicalMaterial({ color: 0x11141c, roughness: 0.22, metalness: 0.75, clearcoat: 1, clearcoatRoughness: 0.08 }),
);
podium.position.y = -0.9;
turntable.add(podium);
const ringGlow = new THREE.Mesh(
  new THREE.RingGeometry(0.705, 0.735, 96),
  new THREE.MeshBasicMaterial({ color: 0xe8c47a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }),
);
ringGlow.rotation.x = -Math.PI / 2;
ringGlow.position.y = -0.881;
turntable.add(ringGlow);

/* ---------------------------------------------------------------- 状态 */

let current = null;
let currentId = params.get('id') || null;
/* 默认「静止正面展示」，不自动旋转。
   自动转的话，转到刃身侧面时剑就变成一条线，第一眼会以为模型是坏的。 */
let autoRotate = false;
let swing = 0;
let swingPhase = 0;
const clock = new THREE.Clock();
let t = 0;

/* ------------------------------------------------------------ 构建 / 切换 */

function disposeCurrent() {
  if (!current) return;
  turntable.remove(current.__holder);
  current.dispose();
  current = null;
}

function show(id) {
  const specs = allWeapons();
  const spec = specs.find((s) => s.id === id) || specs[0];
  if (!spec) return;
  currentId = spec.id;
  disposeCurrent();
  const w = buildWeapon(spec, { fx: params.get('nofx') !== '1' });
  // 截图/图鉴模式：拖尾只应该在挥砍瞬间出现；静止帧里不要留下“灰色楔形”
  if (SHOT && w.fx && w.fx.trail) w.fx.trail.mesh.visible = false;
  current = w;
  // 图鉴展示：用 raw 模型坐标（+Y 刃尖朝上），绕 Y 转 90° 让刃口朝向观察者
  const holder = new THREE.Group();
  holder.rotation.y = Math.PI / 2;
  holder.add(w.raw);
  turntable.add(holder);
  w.__holder = holder;
  const box = new THREE.Box3().setFromObject(w.raw);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  w.raw.position.set(-center.x, -center.y, -center.z);
  holder.position.y = 0.02;
  const maxDim = Math.max(size.y, size.x, size.z);
  // 按视锥精确取景：保证武器占据画面高度约 82%，长兵器不会被裁、短兵器不会缩成一点
  const vFov = (camera.fov * Math.PI) / 180;
  const aspect = camera.aspect;
  const fill = 0.82;
  const distForHeight = (size.y / fill * 0.5) / Math.tan(vFov / 2);
  const distForWidth = (Math.max(size.x, size.z) / fill * 0.5) / (Math.tan(vFov / 2) * aspect);
  const fitDist = Math.max(distForHeight, distForWidth, 0.42);
  document.getElementById('wname').textContent = spec.name;
  document.getElementById('wen').textContent = spec.nameEn;
  document.getElementById('wmeta').innerHTML =
    `<span><b>${spec.tier}</b> · ${spec.tierName || ''}</span>` +
    `<span>质量 <b>${w.mass.toFixed(2)} kg</b></span>` +
    `<span>全长 <b>${(w.length * 100).toFixed(0)} cm</b></span>` +
    `<span>特效 <b>${spec.fx?.label || '—'}</b></span>`;
  camDist = fitDist;
  camTargetY = 0.05;
  updateListSelection();
}

/* ------------------------------------------------------------- 相机 */

let camDist = 2.2;
let camTargetY = 0.1;
/* cz=0 才是「刃面正对镜头」——这时看得到完整刃宽、血槽、刃口高光。
   往 ±π/2 转就变成刀背朝前，薄成一条线，第一眼会以为模型是坏的。 */
let camRot = Number(new URLSearchParams(location.search).get('cz') || 0.0);
let camPitch = 0.08;
function updateCamera() {
  const y = Number(params.get('y') || camTargetY);
  const d = Number(params.get('d') || camDist);
  const rx = Number(params.get('rx') || 0);
  const px = camPitch + rx;
  const targetY = y;
  camera.position.set(
    Math.sin(camRot) * d * Math.cos(px),
    targetY + Math.sin(px) * d,
    Math.cos(camRot) * d * Math.cos(px),
  );
  camera.lookAt(0, targetY, 0);
}

/* ------------------------------------------------------------- 交互 */

let dragging = false, lastX = 0, lastY = 0;
canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
window.addEventListener('pointerup', () => { dragging = false; });
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  camRot -= (e.clientX - lastX) * 0.008;
  camPitch = Math.max(-0.9, Math.min(1.1, camPitch + (e.clientY - lastY) * 0.006));
  lastX = e.clientX; lastY = e.clientY;
});
canvas.addEventListener('wheel', (e) => {
  camDist = Math.max(0.5, Math.min(6, camDist + e.deltaY * 0.0016));
  e.preventDefault();
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') {
    autoRotate = !autoRotate;
    document.body.classList.toggle('spinning', autoRotate);
    e.preventDefault();
  }
  const specs = allWeapons();
  const i = specs.findIndex((s) => s.id === currentId);
  if (e.code === 'ArrowRight') show(specs[(i + 1) % specs.length].id);
  if (e.code === 'ArrowLeft') show(specs[(i - 1 + specs.length) % specs.length].id);
});

/* ------------------------------------------------------------- UI 列表 */

const listEl = document.getElementById('list');
const tabsEl = document.getElementById('tabs');
let filterTier = 'all';

const TIERS = [
  ['all', '全部'],
  ['iron', '黑铁'],
  ['forged', '名匠'],
  ['arcane', '灵力'],
  ['legend', '史诗'],
  ['chaos', '狂想'],
  ['apocalypse', '末日'],
];

function updateListSelection() {
  [...listEl.querySelectorAll('.item')].forEach((el) => {
    el.classList.toggle('on', el.dataset.id === currentId);
  });
}

function renderList() {
  const specs = allWeapons();
  document.getElementById('count').textContent = `${specs.length} 件 · 全部程序化生成`;
  tabsEl.innerHTML = '';
  for (const [k, label] of TIERS) {
    const b = document.createElement('button');
    b.className = 'tab' + (filterTier === k ? ' on' : '');
    b.textContent = label;
    b.onclick = () => { filterTier = k; renderList(); };
    tabsEl.appendChild(b);
  }
  listEl.innerHTML = '';
  for (const spec of specs) {
    if (filterTier !== 'all' && spec.tier !== filterTier) continue;
    const el = document.createElement('div');
    el.className = 'item';
    el.dataset.id = spec.id;
    const thumb = `../thumbs/${spec.id}.png`;
    el.innerHTML = `
      <img src="${thumb}" alt="" onerror="this.style.opacity=0.12" />
      <div>
        <div class="n">${spec.name}<span class="tier" style="background:${tierColor(spec.tier)}22;color:${tierColor(spec.tier)}">${spec.tierName || spec.tier}</span></div>
        <div class="d">${spec.type || ''} · ${(spec.mass ?? 0).toFixed(2)}kg · ${spec.fx?.label || ''}</div>
      </div>`;
    el.onclick = () => show(spec.id);
    listEl.appendChild(el);
  }
  updateListSelection();
}

function tierColor(tier) {
  return ({
    iron: '#9aa4b2', forged: '#c9a26a', arcane: '#6fd4ff', legend: '#ffcf6b',
    chaos: '#c58bff', apocalypse: '#ff6a4d',
  })[tier] || '#c9a26a';
}

/* ------------------------------------------------------------- 主循环 */

function resize() {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  t += dt;
  if (autoRotate) { camRot += dt * 0.24; }
  // 挥砍演示：4 秒一次
  swingPhase += dt;
  const cyc = swingPhase % 4.0;
  let target = 0;
  if (cyc > 2.6 && cyc < 3.4) {
    const u = (cyc - 2.6) / 0.8;
    target = Math.sin(u * Math.PI);
  }
  swing += (target - swing) * Math.min(1, dt * 14);
  if (current) {
    current.update(t, dt, swing);
    current.__holder.rotation.z = Math.sin(t * 0.4) * 0.025;
    // 挥砍时轻微摆动
    turntable.rotation.y = Math.sin(swing * Math.PI) * 0.22;
    // 拖尾：从剑刃采样（raw 世界矩阵）
    if (current.fx && current.fx.trail && current.edgeCurve?.length) {
      current.fx.trail.mesh.visible = swing > 0.12;
      current.raw.updateWorldMatrix(true, false);
      const m = current.raw.matrixWorld;
      const tip = current.edgeCurve[current.edgeCurve.length - 1];
      const base = current.edgeCurve[Math.floor(current.edgeCurve.length * 0.2)];
      current.fx.trail.push(base.clone().applyMatrix4(m), tip.clone().applyMatrix4(m));
      // 只在挥砍时保留轨迹
      if (swing < 0.05) current.fx.trail.points.forEach((p) => { p.life *= 0.92; });
    }
  }
  updateCamera();
  renderer.render(scene, camera);
}

/* ------------------------------------------------------------- 启动 */

resize();
renderList();
show(currentId);
setTimeout(() => {
  document.getElementById('loading').style.opacity = '0';
  setTimeout(() => document.getElementById('loading').remove(), 450);
}, 60);
if (SHOT) {
  document.getElementById('panel').style.display = 'none';
  document.getElementById('app').style.gridTemplateColumns = '1fr';
  document.querySelector('.hud').style.display = 'none';
  document.body.style.background = '#0a0c12';
  autoRotate = false;
  camRot = Number(params.get('cz') || 0.6);
}
animate();
window.__ready = () => !!current;
window.__debugHideStage = () => { turntable.visible = false; };
window.__debugShowStage = () => { turntable.visible = true; };
window.__debugHideFx = () => { if (current?.fx) current.fx.group.visible = false; };
window.__disableShadows = () => { renderer.shadowMap.enabled = false; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); };
window.__current = () => current;
window.__ids = () => allWeapons().map((s) => s.id);
// 标题里的计数永远跟注册表真实数量同步（免得写死数字）
{
  const specs = allWeapons();
  const c = document.getElementById('wcount');
  const t = document.getElementById('wtotal');
  if (c) c.textContent = String(specs.length);
  if (t) t.textContent = String(specs.length);
}
window.THREE = THREE;
window.__bbox = (id) => {
  const prev = current && current.spec.id;
  if (id && id !== prev) show(id);
  const w = current;
  if (!w) return null;
  w.raw.updateWorldMatrix(true, true);
  const bb = new THREE.Box3().setFromObject(w.raw);
  return { h: bb.max.y - bb.min.y, w: bb.max.x - bb.min.x, d: bb.max.z - bb.min.z, y0: bb.min.y, y1: bb.max.y };
};
window.__export = async (id, opts = {}) => {
  const withTextures = !!opts.textures;
  // HQ 导出默认用 256px 贴图：512 的话 53 件要 145 MB，256 大约 1/4
  if (withTextures) {
    setTextureSize(opts.texSize || window.__TEX_SIZE || 256);
    resetMaterials();   // 清掉已缓存的材质，否则还是 512 贴图
  }
  const specs = allWeapons();
  const spec = specs.find((s) => s.id === id) || specs[0];
  show(spec.id);
  await new Promise((r) => setTimeout(r, 30));
  const w = current;
  const fxGroup = w.fx ? w.fx.group : null;
  if (fxGroup) fxGroup.visible = false;
  // 导出专用重建：默认去掉贴图（小），withTextures=true 时保留贴图（像预览）
  const specNow = w.spec;
  turntable.remove(w.__holder);
  w.dispose();
  const w2 = buildWeapon(specNow, { fx: false, exportMode: !withTextures });
  const exporter = new GLTFExporter();
  const glb = await new Promise((resolve, reject) => {
    try {
      exporter.parse(w2.raw, (res) => resolve(res), (err) => reject(err), { binary: true, onlyVisible: true });
    } catch (e) { reject(e); }
  });
  w2.dispose();
  show(specNow.id);
  return Array.from(new Uint8Array(glb));
};
window.__show = (id) => { show(id); };
window.__shot = () => {
  const w = current;
  const info = {
    id: w.id, mass: w.mass, len: w.length,

    tris: (() => { let n = 0; w.raw.traverse((o) => { if (o.geometry) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); return Math.round(n); })(),
    meshes: (() => { let n = 0; w.raw.traverse((o) => { if (o.isMesh) n++; }); return n; })(),
    bbox: w.bbox.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)),
  };
  return info;
};
