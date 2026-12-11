/**
 * WORLD WAR III: THEATER — Phase 0
 * 最小可运行第一人称场景（Phase 0 验收标准）：
 *   1. 页面能打开
 *   2. 3D 场景能渲染
 *   3. 摄像机能移动（WASD + 鼠标视角）
 *   4. 鼠标输入正常（Pointer Lock）
 *   5. 资源能加载（Three.js 通过 Vite 打包加载）
 *   6. 游戏不会立即报错
 *
 * 枪械、环境、NPC 均为 Phase 0 程序化占位，Phase 2+ 替换为真实资产。
 * 所有占位资源在代码中标记 TODO-PHASE2。
 */

import * as THREE from 'three';

// ---------- 配置 ----------
const CFG = {
  playerHeight: 1.75,      // 米，真实人身高比例
  playerRadius: 0.35,
  moveSpeed: 5.6,
  sprintSpeed: 8.6,
  crouchSpeed: 2.6,
  jumpForce: 7.2,
  gravity: 30.0,
  mouseSensitivity: 0.0025,
  fovHip: 75,
  fovAim: 45,
  gunBobAmt: 0.04,
} as const;

// ---------- 全局状态 ----------
const state = {
  locked: false,
  move: { forward: 0, right: 0 },
  sprint: false,
  crouch: false,
  aim: false,
  shoot: false,
  reload: false,
  yaw: 0,
  pitch: 0,
  pitchMin: -Math.PI / 2 + 0.05,
  pitchMax: Math.PI / 2 - 0.05,
  vel: new THREE.Vector3(),
  grounded: false,
  ammo: { mag: 30, reserve: 120 },
  reloading: false,
  lastShot: 0,
  fireRate: 0.09, // 秒/发（突击步枪）
  hitFlash: 0,
};

const elems = {
  canvas: document.getElementById('canvas')!,
  lock: document.getElementById('lock')!,
  btnStart: document.getElementById('btnStart')!,
  msg: document.getElementById('msg')!,
  ammo: document.getElementById('ammo')!,
  dmgFlash: document.getElementById('dmgFlash')!,
};

// ---------- Three.js 基础 ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f172a);
scene.fog = new THREE.FogExp2(0x0f172a, 0.018);

const camera = new THREE.PerspectiveCamera(CFG.fovHip, window.innerWidth / window.innerHeight, 0.1, 1200);
camera.position.set(0, CFG.playerHeight, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
elems.canvas.appendChild(renderer.domElement);

const ambient = new THREE.AmbientLight(0xffffff, 0.35);
scene.add(ambient);

const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(60, 80, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 250;
sun.shadow.camera.left = -100;
sun.shadow.camera.right = 100;
sun.shadow.camera.top = 100;
sun.shadow.camera.bottom = -100;
scene.add(sun);

// ---------- 地面（占位，Phase 3 替换为真实地形）----------
const groundGeo = new THREE.PlaneGeometry(400, 400);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x3a4a3a, roughness: 0.9, metalness: 0.05 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// 网格参考（便于比例感），Phase 3 移除
const grid = new THREE.GridHelper(400, 80, 0x1f2933, 0x374151);
grid.position.y = 0.01;
scene.add(grid);

// 简单掩体（碰撞+视觉占位）
const cover = new THREE.Mesh(
  new THREE.BoxGeometry(2, 1.6, 2),
  new THREE.MeshStandardMaterial({ color: 0x5b6b5b, roughness: 0.85 })
);
cover.position.set(6, 0.8, 6);
cover.castShadow = true;
cover.receiveShadow = true;
scene.add(cover);

// ---------- 第一人称武器（程序化占位，Phase 2 替换为真实模型+PBR贴图）----------
const gun = new THREE.Group();
gun.name = 'FPS-Gun-PLACEHOLDER';
gun.position.set(0.42, -0.28, -0.9);
gun.rotation.set(-0.12, 0.05, 0);

const matMetal = new THREE.MeshStandardMaterial({ color: 0x2b323a, roughness: 0.35, metalness: 0.85 });
const matPoly = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.6, metalness: 0.2 });
const matDark = new THREE.MeshStandardMaterial({ color: 0x11181f, roughness: 0.4, metalness: 0.9 });

const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.62, 12), matDark);
barrel.position.set(0, 0.08, 0.45);
barrel.castShadow = true;
gun.add(barrel);

const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.34), matMetal);
receiver.position.set(0, 0.02, 0.08);
receiver.castShadow = true;
gun.add(receiver);

const stock = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.28), matPoly);
stock.position.set(0, -0.04, -0.22);
stock.castShadow = true;
gun.add(stock);

const grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.075), matPoly);
grip.position.set(0, -0.075, -0.02);
grip.castShadow = true;
gun.add(grip);

const mag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.13, 0.045), matDark);
mag.position.set(0, -0.125, 0.02);
mag.castShadow = true;
gun.add(mag);

const muzzleFlash = new THREE.Mesh(
  new THREE.SphereGeometry(0.03, 8, 8),
  new THREE.MeshBasicMaterial({ color: 0xffaa00 })
);
muzzleFlash.position.set(0, 0.08, 0.8);
muzzleFlash.visible = false;
gun.add(muzzleFlash);

camera.add(gun);
scene.add(camera);

// ---------- HUD ----------
function updateAmmo() {
  elems.ammo.textContent = `${state.ammo.mag} / ${state.ammo.reserve}`;
}
updateAmmo();

function flashDamage() {
  elems.dmgFlash.classList.add('active');
  setTimeout(() => elems.dmgFlash.classList.remove('active'), 180);
}

// ---------- 射击 ----------
function shoot() {
  if (state.reloading || state.ammo.mag <= 0 || Date.now() - state.lastShot < state.fireRate * 1000) return;
  state.lastShot = Date.now();
  state.ammo.mag--;
  updateAmmo();

  // 后坐力：视角 + 枪身
  state.pitch -= 0.14;
  const kick = new THREE.Vector3(
    (Math.random() - 0.5) * 0.03,
    -0.05,
    -0.12
  );
  gun.position.x += kick.x;
  gun.position.y += kick.y;
  gun.position.z += kick.z;

  // 枪口焰
  muzzleFlash.visible = true;
  muzzleFlash.scale.setScalar(1);
  setTimeout(() => { muzzleFlash.visible = false; }, 60);

  // 命中检测（射线，从摄像机中心向前）
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hits = raycaster.intersectObjects([cover], false);
  if (hits.length > 0) {
    flashDamage(); // 视觉反馈占位
    console.log('[hit]', hits[0].object.name || 'cover', hits[0].distance.toFixed(1), 'm');
  }

  if (state.ammo.mag <= 0) startReload();
}

function startReload() {
  if (state.reloading || state.ammo.reserve <= 0 || state.ammo.mag >= 30) return;
  state.reloading = true;
  elems.msg.textContent = '换弹中……';
  const need = 30 - state.ammo.mag;
  const take = Math.min(need, state.ammo.reserve);
  setTimeout(() => {
    state.ammo.reserve -= take;
    state.ammo.mag += take;
    state.reloading = false;
    updateAmmo();
    elems.msg.textContent = '鼠标看方向 · WASD 移动 · 右键瞄准 · R 换弹';
  }, 900);
}

// ---------- 输入 ----------
const keys = new Set<string>();

function onKeyDown(e: KeyboardEvent) {
  keys.add(e.code);
  if (e.code === 'KeyR') startReload();
  if (e.code === 'Escape' && state.locked) releaseLock();
}
function onKeyUp(e: KeyboardEvent) { keys.delete(e.code); }

function onMouseMove(e: MouseEvent) {
  if (!state.locked) return;
  state.yaw -= e.movementX * CFG.mouseSensitivity;
  state.pitch -= e.movementY * CFG.mouseSensitivity;
  state.pitch = Math.max(state.pitchMin, Math.min(state.pitchMax, state.pitch));
}
function onPointerDown(e: MouseEvent) {
  if (e.button === 0) state.shoot = true;
  if (e.button === 2) state.aim = true;
  e.preventDefault();
}
function onPointerUp(e: MouseEvent) {
  if (e.button === 0) state.shoot = false;
  if (e.button === 2) state.aim = false;
}

function lockPointer() {
  elems.canvas.requestPointerLock();
}
function releaseLock() {
  document.exitPointerLock();
}
document.addEventListener('pointerlockchange', () => {
  state.locked = document.pointerLockElement === elems.canvas;
  elems.lock.classList.toggle('hidden', state.locked);
  if (state.locked) elems.msg.textContent = '鼠标看方向 · WASD 移动 · 右键瞄准 · R 换弹';
});
elems.btnStart.addEventListener('click', lockPointer);
window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('mousemove', onMouseMove);
window.addEventListener('mousedown', onPointerDown);
window.addEventListener('mouseup', onPointerUp);
window.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- 物理/移动 ----------
const moveDir = new THREE.Vector3();
const cameraForward = new THREE.Vector3();
const cameraRight = new THREE.Vector3();

function updatePlayer(dt: number) {
  const isSprint = state.sprint && state.move.forward > 0 && !state.crouch;
  const speed = state.crouch ? CFG.crouchSpeed : (isSprint ? CFG.sprintSpeed : CFG.moveSpeed);
  const targetH = state.crouch ? CFG.playerHeight * 0.55 : CFG.playerHeight;

  // 平滑身高
  const curH = camera.position.y;
  camera.position.y += (targetH - curH) * Math.min(dt * 8, 1);

  // 方向
  camera.getWorldDirection(cameraForward);
  cameraForward.y = 0;
  cameraForward.normalize();
  cameraRight.copy(cameraForward).cross(new THREE.Vector3(0, 1, 0)).normalize();

  moveDir.set(0, 0, 0);
  if (state.move.forward !== 0) moveDir.addScaledVector(cameraForward, state.move.forward);
  if (state.move.right !== 0) moveDir.addScaledVector(cameraRight, state.move.right);
  if (moveDir.lengthSq() > 0) moveDir.normalize();

  const wish = moveDir.clone().multiplyScalar(speed);
  const accel = 14;
  state.vel.x += (wish.x - state.vel.x) * Math.min(dt * accel, 1);
  state.vel.z += (wish.z - state.vel.z) * Math.min(dt * accel, 1);

  // 重力
  state.vel.y -= CFG.gravity * dt;

  // 碰撞（极简：地面 + 覆盖物 AABB，Phase 4 替换为真实物理）
  const nextPos = camera.position.clone().addScaledVector(state.vel, dt);
  const radius = CFG.playerRadius;
  let hitFloor = false;

  // 地面
  if (nextPos.y - radius <= 0.05) {
    nextPos.y = 0.05 + radius;
    state.vel.y = 0;
    hitFloor = true;
  }
  state.grounded = hitFloor;

  // 掩体 AABB（极简滑动，足够 Phase 0 可走动）
  const box = new THREE.Box3().setFromObject(cover);
  const px = nextPos.x, pz = nextPos.z;
  if (px > box.min.x - radius && px < box.max.x + radius &&
      pz > box.min.z - radius && pz < box.max.z + radius &&
      nextPos.y < box.max.y + 0.5 && nextPos.y > box.min.y - 0.5) {
    // 被挡住：沿掩体侧面滑动
    const dx = Math.max(box.min.x - radius - px, 0, px - (box.max.x + radius));
    const dz = Math.max(box.min.z - radius - pz, 0, pz - (box.max.z + radius));
    if (Math.abs(dx) > Math.abs(dz)) nextPos.x += dx; else nextPos.z += dz;
    state.vel.x *= 0.2; state.vel.z *= 0.2;
  }

  camera.position.copy(nextPos);
  camera.position.y = Math.max(camera.position.y, 0.05 + radius);
}

// ---------- 枪身呼吸/后坐回弹 ----------
let time = 0;
function updateGun(dt: number) {
  time += dt;
  const bob = state.move.forward !== 0 || state.move.right !== 0
    ? Math.sin(time * 12) * CFG.gunBobAmt * (state.sprint ? 1.6 : 1)
    : 0;
  gun.position.y = -0.28 + bob + (state.crouch ? -0.12 : 0);
  gun.position.x = 0.42 + (state.sprint ? 0.18 : 0) + bob * 0.3;

  // 后坐回弹
  gun.position.lerp(new THREE.Vector3(0.42, -0.28, -0.9), Math.min(dt * 10, 1));
  const targetRot = new THREE.Euler(-0.12, 0.05, 0);
  const k = Math.min(dt * 10, 1);
  gun.rotation.x += (targetRot.x - gun.rotation.x) * k;
  gun.rotation.y += (targetRot.y - gun.rotation.y) * k;
  gun.rotation.z += (targetRot.z - gun.rotation.z) * k;

  // 瞄准 FOV
  const targetFov = state.aim ? CFG.fovAim : CFG.fovHip;
  camera.fov += (targetFov - camera.fov) * Math.min(dt * 10, 1);
  camera.updateProjectionMatrix();
}

// ---------- 主循环 ----------
let last = performance.now();
function animate() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  // 视角应用
  camera.rotation.order = 'YXZ';
  camera.rotation.y = state.yaw;
  camera.rotation.x = state.pitch;

  updatePlayer(dt);
  updateGun(dt);

  if (state.shoot) shoot();

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// 启动
animate();
console.log('[ww3-theater] Phase 0 scene running. First-person camera + pointer lock active.');
