// LET GO — playable basin preview.
//
// Loads the exported GLBs straight from /assets (no copy step) and puts the
// three world states, the six animals and every prop family in one scene, so
// layout, scale and silhouettes can be judged in motion instead of in a sheet.
//
//   python3 -m tools.serve          (repo: cd letsgo-planet)
//   -> http://localhost:8080/preview/
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const ASSETS = '../assets';
const ANIMALS = [
  { id: 'wolf', name: '灰狼', cn: '灰狼', note: '肩高 0.82 m · 蓝灰背鞍' },
  { id: 'deer', name: '赤鹿', cn: '赤鹿（母）', note: '肩高 0.95 m · 主角动物' },
  { id: 'fox', name: '赤狐', cn: '赤狐', note: '小型 · 尾巴蓬松' },
  { id: 'bear', name: '棕熊', cn: '棕熊', note: '肩高 1.05 m · 重体型' },
  { id: 'hare', name: '野兔', cn: '野兔', note: '蹲姿 · 长耳' },
  { id: 'boar', name: '野猪', cn: '野猪', note: '獠牙 · 鬃毛' },
];
const STATES = [
  { id: 'dry', label: '干枯' },
  { id: 'restored', label: '繁茂' },
  { id: 'anomaly', label: '崩坏' },
];
const PROP_FAMILIES = ['trees', 'shrubs', 'grass', 'rocks', 'logs', 'ground', 'water',
  'feeding', 'shelter', 'fence', 'camera', 'anomaly'];

const view = document.getElementById('view');
const toastEl = document.getElementById('toast');
let toastT = 0;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => toastEl.classList.remove('on'), 1800);
}

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.outputColorSpace = THREE.SRGBColorSpace;
view.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const SKY = { dry: 0xa9a294, restored: 0x9fb2a6, anomaly: 0x6f6357 };
scene.background = new THREE.Color(SKY.dry);
scene.fog = new THREE.Fog(SKY.dry, 46, 132);

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 900);
camera.position.set(27, 17, 31);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.5, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.492;
controls.minDistance = 4;
controls.maxDistance = 140;

// ---------------------------------------------------------------- lighting
const hemi = new THREE.HemisphereLight(0xdfe7f2, 0x4a4034, 0.55);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffeccd, 2.1);
sun.position.set(-26, 34, 18);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.far = 140;
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0012;
sun.shadow.normalBias = 0.035;
scene.add(sun);
const fill = new THREE.DirectionalLight(0x9fb4cf, 0.42);
fill.position.set(24, 12, -22);
scene.add(fill);

// ---------------------------------------------------------------- loaders
const loader = new GLTFLoader();
const bar = document.querySelector('#bar i');
let done = 0;
let total = 1;
function step() {
  done++;
  bar.style.width = `${Math.min(100, (done / total) * 100).toFixed(0)}%`;
}
function loadGLB(url) {
  return new Promise((res) => loader.load(url, (g) => { step(); res(g); },
    undefined, (e) => { console.warn('load failed', url, e); step(); res(null); }));
}

// Surface a real failure instead of a spinner that never ends: if the basin
// cannot be fetched we stop the boot and print what actually went wrong.
function fatal(title, detail) {
  const el = document.getElementById('loading');
  if (!el) return;
  el.dataset.failed = '1';
  el.classList.remove('gone');
  const msg = document.getElementById('load-msg');
  if (msg) msg.innerHTML = `<b>${title}</b><br><span style="color:#9b968b">${detail}</span>`;
  const side = document.getElementById('load-side');
  if (side) side.textContent = '';
  const bar = document.getElementById('bar');
  if (bar) bar.style.display = 'none';
}

function prepMaterials(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      // our cards use MASK alpha and double-sided panels; three respects both
      if (m.alphaTest > 0) m.alphaTest = Math.max(m.alphaTest, 0.42);
      if (m.map) m.map.anisotropy = 4;
      m.envMapIntensity = 0.55;
    }
  });
}

// ---------------------------------------------------------------- ground
const world = new THREE.Group();
scene.add(world);

let basin = null;
let basinHeight = () => 0;
let stateGroup = new THREE.Group();
world.add(stateGroup);

const clock = new THREE.Clock();
const mixers = [];
const animals = new Map();
let playing = true;
let currentState = 'dry';

function clearGroup(g) {
  // NB: no geometry.dispose() here. Placed props are clone(true) of the cached
  // family nodes and therefore share their BufferGeometries; disposing would
  // blank out every prop placed afterwards.
  for (const c of [...g.children]) g.remove(c);
}

// ---------------------------------------------------------------- states
// Placement mirrors tools/render_scene.build_state() so the preview and the
// reference renders agree about where things stand.
const LAYOUT = {
  dry: {
    ground: 0x6b5b3f,
    props: [
      ['hide_shelter', -9, 7], ['feed_pile', -4.5, 5.5], ['observe_post', 12, -4],
    ],
    scatter: [['tree_dead_a', 10, 0.5], ['bush_dead_a', 22, 0.45],
      ['grass_dry', 120, 0.35], ['rock_a', 14, 0.5]],
  },
  restored: {
    ground: 0x43552f,
    props: [
      ['water_trough', -6, 4.5], ['feed_pile', -3.2, 3.5], ['observe_post', 13, -5],
      ['hide_shelter', -12, 8], ['fence', -2, 9.5], ['fence', 0.4, 9.5], ['fence', 2.8, 9.5],
    ],
    scatter: [['tree_living_a', 22, 0.5], ['shrub_a', 26, 0.45],
      ['grass_lush', 140, 0.35], ['fern_a', 22, 0.4], ['rock_a', 14, 0.5]],
  },
  anomaly: {
    ground: 0x2a2926,
    props: [['glyph_plank', 0, 6], ['glyph_plank', -7, -6], ['glyph_plank', 9, 3],
      ['hide_shelter', -11, 8]],
    scatter: [['tree_dead_c', 6, 0.6], ['bush_dead_b', 22, 0.45], ['rock_a', 14, 0.5]],
  },
};

const propCache = new Map(); // family -> {name: Object3D}
const propIndex = [];        // {name, family, footprint, height, states, tags, size, variants}

function findProp(name) {
  for (const [fam, map] of propCache) {
    if (map[name]) return { fam, node: map[name] };
  }
  return null;
}

function instantiate(name) {
  const hit = findProp(name);
  if (!hit) return null;
  const clone = hit.node.clone(true);
  prepMaterials(clone);
  return clone;
}

function placeProp(name, x, z, yaw, scale = 1) {
  const g = instantiate(name);
  if (!g) return null;
  g.position.set(x, basinHeight(x, z), z);
  g.rotation.y = yaw;
  g.scale.setScalar(scale);
  g.userData.propName = name;
  stateGroup.add(g);
  return g;
}

// ---------------------------------------------------------------- HUD
const stateRow = document.getElementById('states');
const animalRow = document.getElementById('animals');
const famRow = document.getElementById('fams');
const plist = document.getElementById('plist');
const infoEl = document.getElementById('info');

let selectedProp = null;

STATES.forEach((s) => {
  const b = document.createElement('button');
  b.textContent = s.label;
  b.dataset.state = s.id;
  b.onclick = () => setState(s.id);
  stateRow.appendChild(b);
});

let animalSel = null;
ANIMALS.forEach((a, i) => {
  const b = document.createElement('button');
  b.textContent = `${i + 1} ${a.name}`;
  b.onclick = () => focusAnimal(a);
  animalRow.appendChild(b);
});

PROP_FAMILIES.forEach((f) => {
  const b = document.createElement('button');
  b.textContent = f;
  b.onclick = () => showFamily(f, b);
  famRow.appendChild(b);
});

function showInfo(html) {
  infoEl.innerHTML = html;
}

function showFamily(fam, btn) {
  [...famRow.children].forEach((c) => c.classList.toggle('on', c === btn));
  plist.innerHTML = '';
  const list = propIndex.filter((p) => p.family === fam);
  if (!list.length) {
    plist.innerHTML = '<div style="color:#9b968b;font-size:11.5px">这一族还没导出</div>';
    return;
  }
  for (const p of list) {
    const b = document.createElement('button');
    b.innerHTML = `<span>${p.name}</span><span class="meta">${p.size} · ${p.states.join('/')}</span>`;
    b.onclick = () => {
      selectedProp = p.name;
      [...plist.children].forEach((c) => c.classList.toggle('on', c === b));
      toast(`点击地面放置 ${p.name}（右键取消）`);
      showInfo(`<b>${p.name}</b><div>${p.family} · ${p.size} 级</div>
        <div class="kv"><span>占地半径</span><span>${p.footprint.toFixed(2)} m</span></div>
        <div class="kv"><span>高度</span><span>${p.height.toFixed(2)} m</span></div>
        <div class="kv"><span>状态</span><span>${p.states.join(', ') || '—'}</span></div>
        <div class="kv"><span>标签</span><span>${(p.tags || []).join(', ') || '—'}</span></div>
        ${p.variants.length ? `<div class="kv"><span>变体</span><span>${p.variants.join(', ')}</span></div>` : ''}`);
    };
    plist.appendChild(b);
  }
}
famRow.children[0]?.click();

function setState(id) {
  currentState = id;
  [...stateRow.children].forEach((c) => c.classList.toggle('on', c.dataset.state === id));
  scene.background = new THREE.Color(SKY[id]);
  scene.fog.color.set(SKY[id]);
  sun.intensity = id === 'anomaly' ? 1.35 : 2.1;
  hemi.intensity = id === 'anomaly' ? 0.35 : 0.55;
  buildState(id);
}

function buildState(id) {
  clearGroup(stateGroup);
  world.remove(stateGroup);
  stateGroup = new THREE.Group();
  world.add(stateGroup);
  // tint the terrain per state (multiplies the baked albedo)
  for (const m of (Array.isArray(basin.material) ? basin.material : [basin.material])) {
    if (m?.color) m.color.setHex(LAYOUT[id].ground);
  }
  const rnd = mulberry(11);
  for (const [name, x, z] of LAYOUT[id].props) {
    placeProp(name, x, z, rnd() * Math.PI * 2);
  }
  for (const [name, count, slope] of LAYOUT[id].scatter) {
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 3 + Math.sqrt(rnd()) * 26;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const g = placeProp(name, x, z, rnd() * Math.PI * 2, 0.75 + rnd() * 0.6);
      if (g && (name.startsWith('tree') || name.startsWith('bush') || name.startsWith('shrub'))) {
        g.scale.multiplyScalar(0.9 + rnd() * 0.5);
      }
    }
  }
}

function mulberry(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- picking
const ray = new THREE.Raycaster();
const ptr = new THREE.Vector2();
let down = null;

renderer.domElement.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, t: performance.now() };
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const quick = performance.now() - down.t < 450;
  down = null;
  if (moved > 5 || !quick) return;
  ptr.x = (e.clientX / innerWidth) * 2 - 1;
  ptr.y = -(e.clientY / innerHeight) * 2 + 1;
  ray.setFromCamera(ptr, camera);

  if (e.button === 2) {
    selectedProp = null;
    toast('已取消放置');
    return;
  }
  if (selectedProp) {
    const hit = ray.intersectObject(basin, false)[0];
    if (hit) {
      const g = placeProp(selectedProp, hit.point.x, hit.point.z, Math.random() * Math.PI * 2);
      if (g) toast(`放置 ${selectedProp}`);
    }
    return;
  }
  // pick an animal under the cursor
  const hits = ray.intersectObjects([...animals.values()].map((a) => a.root), true);
  if (hits.length) {
    let o = hits[0].object;
    while (o && !o.userData.animalId) o = o.parent;
    if (o) {
      const a = animals.get(o.userData.animalId);
      if (a) {
        controls.target.copy(a.root.position).setY(a.root.position.y + 0.6);
        showInfo(`<b>${a.meta.cn}</b>
          <div class="kv"><span>id</span><span>${a.meta.id}</span></div>
          <div class="kv"><span>动作</span><span>${a.clipNames.length} clips</span></div>
          <div class="kv"><span>当前</span><span>${a.action?.getClip().name ?? '—'}</span></div>
          <div style="margin-top:6px">${a.meta.note}</div>`);
      }
    }
  } else {
    showInfo('<b>地面</b><div>盆地中心 · 半径约 32 m</div>');
  }
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

function focusAnimal(a) {
  controls.target.copy(a.root.position).setY(a.root.position.y + 0.7);
  const d = new THREE.Vector3(3.2, 2.0, 3.2);
  camera.position.copy(a.root.position).add(d);
  [...animalRow.children].forEach((c, i) => c.classList.toggle('on', ANIMALS[i].id === a.meta.id));
  showInfo(`<b>${a.meta.cn}</b><div>${a.meta.note}</div>`);
}

addEventListener('keydown', (e) => {
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= ANIMALS.length) {
    const a = animals.get(ANIMALS[n - 1].id);
    if (a) focusAnimal(a);
  }
  if (e.key === 'Escape') { selectedProp = null; toast('已取消放置'); }
});

document.getElementById('anim-btn').onclick = (e) => {
  playing = !playing;
  e.target.textContent = playing ? '暂停动画' : '继续动画';
};
document.getElementById('reset-btn').onclick = () => {
  camera.position.set(27, 17, 31);
  controls.target.set(0, 1.5, 0);
};

// ---------------------------------------------------------------- boot
async function boot() {
  // props: every family, then flatten into a name index
  total = 1 + PROP_FAMILIES.length + ANIMALS.length;
  const basinUrl = `${ASSETS}/planet/basin_playable.glb`;
  let basinOk = true;
  try {
    const head = await fetch(basinUrl, { method: 'HEAD' });
    basinOk = head.ok;
  } catch (err) {
    basinOk = false;
  }
  if (!basinOk) {
    fatal('找不到盆地几何',
      `${basinUrl} 取不到。先在 letsgo-planet/ 里运行<br>` +
      '<code>python3 -m tools.build_all --skip-tex --skip-animals --skip-props</code><br>' +
      '（约 1 分钟，会写出 assets/planet/basin_playable.glb）');
    return;
  }
  const basinGltf = await loadGLB(basinUrl);
  if (!basinGltf) {
    fatal('盆地几何解析失败', '文件存在但 three.js 读不了，看浏览器控制台的红色错误。');
    return;
  }
  basin = basinGltf.scene.getObjectByName('basin_terrain') ||
    basinGltf.scene.children.find((c) => c.isMesh) || basinGltf.scene;
  if (!basin.isMesh) {
    fatal('basin_playable.glb 里没有网格', '可能是导出中断，重新跑一次 build_all。');
    return;
  }
  // the GLB already carries the baked splat texture + vertex colours; keep them
  // and only normalise the response so it sits under the same sun as the props
  for (const m of (Array.isArray(basin.material) ? basin.material : [basin.material])) {
    if (!m) continue;
    m.roughness = 0.96;
    m.metalness = 0.0;
    m.vertexColors = true;
    m.needsUpdate = true;
  }
  basin.receiveShadow = true;
  world.add(basin);

  // Height probe. The tile is a regular N x N vertex grid (row-major, rows
  // along +z), so we index straight into the position buffer instead of
  // raycasting 74k triangles per prop. Falls back to a flat plane if the mesh
  // is not grid-like.
  {
    const pos = basin.geometry.attributes.position;
    const n = Math.round(Math.sqrt(pos.count));
    if (n * n === pos.count) {
      const xs = new Float32Array(n), zs = new Float32Array(n);
      for (let i = 0; i < n; i++) { xs[i] = pos.getX(i); zs[i] = pos.getZ(i * n); }
      const x0 = xs[0], x1 = xs[n - 1], z0 = zs[0], z1 = zs[n - 1];
      basinHeight = (x, z) => {
        const fx = ((x - x0) / (x1 - x0)) * (n - 1);
        const fz = ((z - z0) / (z1 - z0)) * (n - 1);
        const ix = Math.max(0, Math.min(n - 2, Math.floor(fx)));
        const iz = Math.max(0, Math.min(n - 2, Math.floor(fz)));
        const tx = Math.min(1, Math.max(0, fx - ix)), tz = Math.min(1, Math.max(0, fz - iz));
        const h00 = pos.getY(iz * n + ix), h10 = pos.getY(iz * n + ix + 1);
        const h01 = pos.getY((iz + 1) * n + ix), h11 = pos.getY((iz + 1) * n + ix + 1);
        return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
      };
    } else {
      const ray = new THREE.Raycaster();
      ray.far = 400;
      basinHeight = (x, z) => {
        ray.set(new THREE.Vector3(x, 200, z), new THREE.Vector3(0, -1, 0));
        return ray.intersectObject(basin, false)[0]?.point.y ?? 0;
      };
    }
  }

  // props
  const fams = await Promise.all(PROP_FAMILIES.map((f) => loadGLB(`${ASSETS}/props/${f}.glb`)));
  PROP_FAMILIES.forEach((fam, i) => {
    const g = fams[i];
    const map = {};
    if (g) {
      prepMaterials(g.scene);
      for (const child of g.scene.children) {
        map[child.name] = child;
        propIndex.push({
          name: child.name,
          family: fam,
          footprint: Number(child.userData?.lgp_footprint_m ?? 0.5),
          height: Number(child.userData?.lgp_height_m ?? 1),
          states: String(child.userData?.lgp_states ?? 'restored').split(',').filter(Boolean),
          tags: String(child.userData?.lgp_tags ?? '').split(',').filter(Boolean),
          size: String(child.userData?.lgp_size ?? 'M'),
          variants: String(child.userData?.lgp_variants ?? '').split(',').filter(Boolean),
        });
      }
      propCache.set(fam, map);
    }
  });

  // animals
  const gltfs = await Promise.all(ANIMALS.map((a) => loadGLB(`${ASSETS}/animals/${a.id}.glb`)));
  const spots = [[7, -3], [-5, -7], [12, 6], [-13, -2], [2, 9], [-8, 10]];
  ANIMALS.forEach((meta, i) => {
    const g = gltfs[i];
    if (!g) return;
    const root = new THREE.Group();
    root.add(g.scene);
    prepMaterials(g.scene);
    const [x, z] = spots[i];
    root.position.set(x, basinHeight(x, z), z);
    root.rotation.y = i * 1.1 + Math.PI * 0.85;
    root.userData.animalId = meta.id;
    world.add(root);
    const mixer = new THREE.AnimationMixer(g.scene);
    mixers.push(mixer);
    const clips = g.animations || [];
    const idle = clips.find((c) => /idle/i.test(c.name)) || clips[0];
    const action = idle ? mixer.clipAction(idle) : null;
    action?.play();
    animals.set(meta.id, {
      root, mixer, clips, action, clipNames: clips.map((c) => c.name), meta,
      gaitSpeeds: parseGaitSpeeds(g.scene),
      wander: null,
    });
  });

  // the family list was rendered before the GLBs arrived; refill it now
  famRow.children[0]?.click();
  setState('dry');
  renderer.setAnimationLoop(tick);
  document.getElementById('loading').classList.add('gone');
  toast('拖动查看 · 点地面放道具 · 1–6 选动物');
}

// name:speed pairs the exporter writes so travel matches footfalls
function parseGaitSpeeds(scene) {
  const out = {};
  scene.traverse((o) => {
    const raw = o.userData?.lgp_gait_speed;
    if (typeof raw !== 'string') return;
    for (const pair of raw.split(',')) {
      const [k, v] = pair.split(':');
      if (k && v) out[k.trim()] = Number(v);
    }
  });
  return out;
}

// Wander: pick a gait, travel at the *authored* speed of that gait and let the
// clip play at 1x — that is exactly the no-skate contract, and it is visible
// here because the feet are on screen while the body moves.
let wandering = false;
document.getElementById('walk-btn').onclick = (e) => {
  wandering = !wandering;
  e.target.classList.toggle('on', wandering);
  e.target.textContent = wandering ? '停止散步' : '动物散步';
  if (!wandering) for (const a of animals.values()) stopWander(a);
};

function startWander(a) {
  const gaits = ['Walk', 'Trot'].filter((g) => a.gaitSpeeds[g]);
  const gait = gaits[(Math.random() * gaits.length) | 0];
  if (!gait) return;
  const clip = a.clips.find((c) => c.name === gait);
  if (!clip) return;
  a.mixer.stopAllAction();
  const act = a.mixer.clipAction(clip);
  act.setLoop(THREE.LoopRepeat, Infinity);
  act.play();
  a.action = act;
  const speed = a.gaitSpeeds[gait];
  const heading = Math.random() * Math.PI * 2;
  a.wander = { speed, heading, left: 3 + Math.random() * 6, gait };
}

function stopWander(a) {
  if (!a.wander) return;
  a.wander = null;
  const idle = a.clips.find((c) => /^idle$/i.test(c.name)) || a.clips[0];
  a.mixer.stopAllAction();
  if (idle) { a.action = a.mixer.clipAction(idle).play(); }
}

function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (playing) for (const m of mixers) m.update(dt);
  if (wandering && playing) {
    for (const a of animals.values()) {
      if (!a.wander) { if (Math.random() < dt * 0.35) startWander(a); continue; }
      const w = a.wander;
      const step = w.speed * dt;
      const nx = a.root.position.x + Math.sin(w.heading) * step;
      const nz = a.root.position.z + Math.cos(w.heading) * step;
      if (Math.hypot(nx, nz) > 24) {
        w.heading += Math.PI * (0.6 + Math.random() * 0.8);
      } else {
        a.root.position.set(nx, basinHeight(nx, nz), nz);
        // the models face -Z, so the yaw that faces the travel direction is
        // heading + PI (otherwise they moonwalk)
        a.root.rotation.y = w.heading + Math.PI;
        w.left -= step;
      }
      if (w.left <= 0) stopWander(a);
    }
  }
  controls.update();
  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

boot();
