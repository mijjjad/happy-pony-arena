// Boot: title screen, pointer lock, profiling overlay, game start.
import * as THREE from 'three';
import { Game } from './game/game.js';
import { UI } from './ui/ui.js';
import { PROFESSIONS } from './data/recipes.js';
import { SURVIVOR_STATS } from './game/zombies.js';
import { MAIN_QUEST } from './data/narrative.js';

const canvas = document.getElementById('game-canvas');
let game = null;
let ui = null;
let mouseDown = false;
let rightDown = false;

// debug/fps overlay (only ?debug)
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');

function titleAtmosphere() {
  // render a slow, dim terrain-ish backdrop on the title canvas with three
  const cv = document.getElementById('title-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.4));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0d0c0a, 0.09);
  const cam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(0, 1.6, 6);
  const hemi = new THREE.HemisphereLight(0x4a5460, 0x1a1612, 0.5);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xb06a3a, 1.2);
  key.position.set(-4, 6, -8);
  scene.add(key);
  // silhouettes: twisted trunks and a far fire
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x14110d, roughness: 1 });
  for (let i = 0; i < 26; i++) {
    const h = 2 + Math.random() * 7;
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.04 + Math.random() * 0.1, 0.1 + Math.random() * 0.2, h, 5), trunkMat);
    t.position.set(-14 + Math.random() * 28, h / 2, -4 - Math.random() * 22);
    t.rotation.z = (Math.random() - 0.5) * 0.25;
    scene.add(t);
  }
  const fire = new THREE.PointLight(0xff7a30, 6, 14, 2);
  fire.position.set(2.5, 0.8, -3.5);
  scene.add(fire);
  const ember = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffb060 }));
  ember.position.copy(fire.position);
  scene.add(ember);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x171512, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const clock = new THREE.Clock();
  function loop() {
    requestAnimationFrame(loop);
    const t = clock.getElapsedTime();
    fire.intensity = 5 + Math.sin(t * 9) * 1.4 + Math.sin(t * 23) * 0.5;
    cam.position.x = Math.sin(t * 0.07) * 0.6;
    cam.rotation.y = Math.sin(t * 0.05) * 0.05;
    renderer.render(scene, cam);
  }
  loop();
  window.addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight, false);
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
  });
}

function setupTitle() {
  titleAtmosphere();
  const newBtn = document.getElementById('btn-new');
  const contBtn = document.getElementById('btn-continue');
  const helpBtn = document.getElementById('btn-help');
  const aboutBtn = document.getElementById('btn-about');
  if (localStorage.getItem('deadlight_save_v1')) contBtn.disabled = false;
  newBtn.onclick = () => startFlow(true);
  contBtn.onclick = () => startFlow(false);
  helpBtn.onclick = () => showSimpleModal('生存手册', [
    ['W A S D', '移动'], ['Shift', '冲刺'], ['C', '蹲伏（更不容易被发现）'],
    ['E', '互动 / 搜刮 / 交谈'], ['左键', '攻击 / 射击'], ['右键', '瞄准'],
    ['R', '装填'], ['F', '手电筒'], ['Tab', '背包'], ['M', '地图'],
    ['J', '任务'], ['B', '建造'], ['G', '社区'], ['Esc', '暂停'],
  ].map(([k, d]) => `<div class="help-row"><span class="k">${k}</span><span class="d">${d}</span></div>`).join(''));
  aboutBtn.onclick = () => showSimpleModal('关于 DEAD LIGHT', `
    <div style="font-family:var(--serif);font-size:14px;line-height:2;color:var(--paper-dim)">
      一个单机、无联网的末日生存沙盒。<br><br>
      世界是程序化生成的——在同一颗种子下，每一棵树、每一道门、每一个抽屉都是固定的。
      没有资源刷新，没有商店，没有充值。你搜过的地方就是搜过了。<br><br>
      丧尸不快，不跳，不会喷火。它们的问题是：它们永远都在，而且会越聚越多。<br><br>
      活下来的人会记住你做过什么。你救了谁、骗了谁、把谁留在门外。信任是这里唯一的货币。<br><br>
      <span style="color:var(--paper-dark);font-size:12px">技术栈：Three.js · 无外部美术资源 · 全部纹理、模型、音效均为运行时程序化生成</span>
    </div>
  `);
}

function showSimpleModal(title, html) {
  const layer = document.getElementById('modal-layer');
  layer.classList.add('open');
  layer.innerHTML = `<div class="panel" style="width:min(80vw,720px)">
    <div class="panel-head"><div class="panel-title">${title}</div><button class="panel-close" data-x>×</button></div>
    <div class="panel-body">${html}</div></div>`;
  layer.querySelector('[data-x]').onclick = () => { layer.classList.remove('open'); layer.innerHTML = ''; };
}

async function startFlow(isNew) {
  const title = document.getElementById('title-screen');
  const loading = document.getElementById('title-loading');
  loading.classList.remove('hidden');
  const fill = loading.querySelector('.fill');
  const txt = loading.querySelector('.txt');
  const setP = (p, msg) => { fill.style.width = `${Math.round(p * 100)}%`; if (msg) txt.textContent = msg; };

  // init audio on user gesture
  try { } catch (e) { }

  game = new Game({ canvas, ui: null, seed: 41 });
  ui = new UI(game);
  game.setUI(ui);

  // hook loop pause checks
  await game.init((p, msg) => setP(p, msg));
  setP(1, '准备完成');
  ui.mount();
  game.audio.init();

  if (!isNew) {
    const ok = game.load();
    if (!ok) isNew = true;
  }
  if (isNew) {
    // show profession selection before entering
    game.playing = true;
    game.clock.start();
    game.loop();
    ui.openModal('profession');
  } else {
    game.playing = true;
    game.clock.start();
    game.loop();
    requestPointerLock();
  }

  // fade title
  setTimeout(() => {
    title.classList.add('fade');
    setTimeout(() => title.style.display = 'none', 1200);
  }, 350);
  if (DEBUG) setupDebug();
}

window.__startProfession = (id) => { game.startNewGame(id); };

function requestPointerLock() {
  if (document.pointerLockElement === canvas) return;
  canvas.requestPointerLock?.();
}

// ------------------------------------------------------------------
// pointer lock and mouse
// ------------------------------------------------------------------
document.addEventListener('pointerlockchange', () => {
  if (!game || !game.loaded) return;
  const locked = document.pointerLockElement === canvas;
  document.getElementById('crosshair').style.opacity = locked ? '0.85' : '0.2';
});

canvas.addEventListener('mousedown', (e) => {
  if (!game || !game.loaded) return;
  if (ui.modal || ui.dialogueOpen || ui.buildMode) return;
  if (document.pointerLockElement !== canvas) { requestPointerLock(); return; }
  if (e.button === 0) {
    mouseDown = true;
    game.tryAttack();
  }
  if (e.button === 2) {
    rightDown = true;
    game.player.aiming = true;
  }
});
canvas.addEventListener('mouseup', (e) => {
  if (!game) return;
  if (e.button === 0) mouseDown = false;
  if (e.button === 2) { rightDown = false; game.player.aiming = false; }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

document.addEventListener('mousemove', (e) => {
  if (!game || !game.loaded) return;
  if (document.pointerLockElement !== canvas) return;
  if (ui.modal || ui.dialogueOpen) return;
  const sens = game.settings?.sens ?? 1;
  game.player.applyLook(e.movementX, e.movementY, sens * 0.9);
});

// continuous automatic fire + swing holding
let lastAuto = 0;
function autoFireLoop(t) {
  requestAnimationFrame(autoFireLoop);
  if (!game || !game.loaded) return;
  if (mouseDown && !ui.modal && !ui.dialogueOpen && !game.player.dead) {
    const def = game.currentWeaponDef;
    if (def && def.type === 'gun' && !game.reloading) {
      if (t - lastAuto > 0) { game.tryAttack(); lastAuto = t; }
    } else if (def && def.type === 'melee') {
      if (t - lastAuto > 220) { game.tryAttack(); lastAuto = t; }
    }
  }
}
requestAnimationFrame(autoFireLoop);

// keyup handling (keydown handled in UI)
window.addEventListener('keyup', (e) => {
  if (!ui) return;
  ui.onKeyUp(e);
});

// prevent page scroll on space/tab
window.addEventListener('keydown', (e) => {
  if ([' ', 'tab'].includes(e.key.toLowerCase()) && game && game.loaded) e.preventDefault();
}, { passive: false });

// click to relock pointer
canvas.addEventListener('click', () => {
  if (game && game.loaded && !ui.modal && !ui.dialogueOpen) requestPointerLock();
});

// pause when tab hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && game.loaded) {
    game.paused = true;
    if (!ui.modal && !ui.dialogueOpen) ui.openModal('pause');
  }
});

// ------------------------------------------------------------------
// game start helper
// ------------------------------------------------------------------
Game.prototype.startNewGame = function (professionId) {
  if (!this.loaded) return;
  this.closeAllUI = () => { };
  const prof = PROFESSIONS[professionId] || PROFESSIONS.none;
  this.profession = professionId;
  // apply skill bonus
  for (const [s, v] of Object.entries(prof.bonus || {})) {
    this.skills[s] = (this.skills[s] || 1) + v;
  }
  if (prof.start) for (const [id, n] of Object.entries(prof.start)) { if (id !== 'flashloser') this.addItem(id, n); }
  // starting kit
  this.addItem('bandage', 2);
  this.addItem('water_bottle', 1);
  this.addItem('canned_food', 1);
  this.addItem('scrap', 3);
  this.equip('fists');
  this.refreshWeaponModel();
  this.ui.closeModal();
  this.ui.toast('第 20 天', '你醒在松林营地。沈队在等你说话。', 'info');
  this.ui.showLocation({ name: '松林营地', en: 'Pinewood Camp', desc: '你在瘟疫爆发的第 20 天醒来。木墙还没塌，火还没灭。' });
  // auto-open shen dialogue after a beat
  setTimeout(() => {
    const shen = this.survivors.find(s => s.id === 'shen');
    if (shen && !shen.met) { this.ui.showDialogue(shen, 'shen_intro', this); }
  }, 2600);
  requestPointerLock();
};

// ------------------------------------------------------------------
// debug overlay
// ------------------------------------------------------------------
function setupDebug() {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:10px;top:10px;z-index:999;font:11px/1.5 monospace;color:#9adf9a;background:rgba(0,0,0,0.6);padding:8px;white-space:pre;pointer-events:none';
  document.body.appendChild(box);
  let frames = 0, last = performance.now(), fps = 0;
  function tick() {
    requestAnimationFrame(tick);
    frames++;
    const now = performance.now();
    if (now - last > 500) { fps = Math.round(frames * 1000 / (now - last)); frames = 0; last = now; }
    if (game) {
      box.textContent = `FPS ${fps}\npos ${game.player.pos.x.toFixed(0)}, ${game.player.pos.z.toFixed(0)}\nzombies ${game.zombies.filter(z => !z.dead).length}\ncells ${game.activeCells.size}\nhour ${game.hour.toFixed(1)}\nweapon ${game.equipped}\nmeshes ${game.renderer.info.render.calls} calls`;
    }
  }
  tick();
}

setupTitle();
window.__game = () => game;
