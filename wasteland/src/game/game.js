// The Game: world streaming, entity management, combat, loot, base building, events.
import * as THREE from 'three';
import {
  WORLD, SITES, SITE_BY_ID, BUILDINGS, FIXTURES, STREETS, NPC_ANCHORS, ZONES,
  generateLayout, terrainHeight, terrainNormal, slopeAt, isWater, siteAt, regionName,
  roadDistance, nearestRoad, zombieDensityAt, dist2,
} from '../world/layout.js';
import {
  compileWorld, buildTerrainChunk, buildVegetationChunk, COLLIDERS, BUILDING_COLLIDERS,
  LOOT_SITES, FIXTURE_LIGHTS, CHUNK,
} from '../world/compiler.js';
import { Environment, makePostPipeline } from '../render/sky.js';
import { allWindMaterials, tickWind, bloodMaterial, materialFor, surface, warmAll } from '../render/materials.js';
import { Player } from './player.js';
import { Zombie, Survivor, SURVIVOR_STATS } from './zombies.js';
import { Effects, WEAPONS, buildViewModel } from './weapons.js';
import { AudioEngine } from './audio.js';
import { ITEMS, rollLoot, LOOT_TABLES } from '../data/items.js';
import { RECIPES, BUILDABLES } from '../data/recipes.js';
import { MAIN_QUEST, SIDE_QUESTS, DIALOGUES, BARKS, WORLD_NOTES } from '../data/narrative.js';
import { makeHumanoid, makeItemModel, anchorToWorld, makeSignTexture } from '../world/models.js';
import { RNG, clamp, lerp, damp, dist2 as d2, fbm2, smoothstep } from '../core/rng.js';

export const SAVE_KEY = 'deadlight_save_v1';

export class Game {
  constructor({ canvas, ui, seed = 41 }) {
    this.canvas = canvas;
    this.ui = ui;
    this.seed = seed;
    this.rng = new RNG(seed * 1000 + 7);
    this.clock = new THREE.Clock();
    this.time = 0;
    this.playing = false;
    this.loaded = false;
    this.paused = false;
    this.hour = WORLD.startHour;
    this.day = 20; // day 20 since outbreak
    this.worldTime = 0;

    // three
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7a858c);
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 1500);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, 2, 0);
    this.camera.rotation.set(-0.03, 0, 0);
    this.scene.add(this.camera);

    this.env = new Environment(this.scene, renderer);
    this.post = makePostPipeline(renderer, this.scene, this.camera);

    this.player = new Player(this.camera, this);
    this.effects = new Effects(this.scene);
    this.audio = new AudioEngine();
    this.audio.footstepCb = null;

    // world streaming
    this.cellMeshes = new Map();
    this.vegMeshes = new Map();
    this.terrainMeshes = new Map();
    this.activeCells = new Set();
    this.pendingCells = [];

    // entities
    this.zombies = [];
    this.survivors = [];
    this.zombieSpawnT = 0;
    this.maxZombies = 48;

    // inventory & progression
    this.inventory = {};
    this.skills = { survival: 1, medicine: 1, cooking: 1, gunsmith: 1, building: 1, scavenging: 1, combat: 1 };
    this.skillXp = {};
    this.xp = 0;
    this.level = 1;
    this.profession = 'none';
    this.equipped = 'fists';
    this.weaponState = {};
    this.mag = { pistol: 0, shotgun: 0, rifle: 0, smg: 0 };
    this.quests = { main: { stage: 0, flags: {} }, side: {} };
    this.trust = { shen: 55, liangzi: 50, zhou: 45, xiaoyu: 30, gu: 20, oldchen: 30, sister_an: 45, hao: 40, may: 35, jack: 40, howard: 35, dawn: 25, frank: 30, scrapper: 10 };
    this.community = {
      name: '松林营地', members: ['shen', 'liangzi', 'zhou', 'xiaoyu', 'gu'],
      defense: 18, morale: 62, food: 6, water: 4, medicine: 0, steel: 0,
      structures: [], expansions: 0, unlocked: ['wall_wood', 'campfire', 'farm_plot', 'water_collector', 'storage'],
    };
    this.baseCenter = { x: SITE_BY_ID.base.x, z: SITE_BY_ID.base.z };
    this.kills = 0;
    this.timeSurvived = 0;
    this.hotspots = {};

    this.interaction = null;
    this.nearbyLoot = null;
    this.nearbySurvivor = null;
    this.nearbyBuilding = null;
    this.searching = null;
    this.searchT = 0;
    this.tutorialStep = 0;
    this.promptQueue = [];
    this.noteSeen = new Set();
    this.viewModel = null;
    this.aimBlend = 0;
    this.recoilKick = 0;
    this.muzzleAnchor = new THREE.Object3D();
    this.camera.add(this.muzzleAnchor);
    this.muzzleAnchor.position.set(0.22, -0.12, -0.9);

    // flashlight
    this.flashlight = new THREE.SpotLight(0xffe2b8, 0, 30, 0.5, 0.5, 1.2);
    this.flashlight.castShadow = false;
    this.camera.add(this.flashlight);
    this.flashlight.position.set(0.1, -0.1, 0);
    this.flashlight.target.position.set(0.1, -0.1, -1);
    this.camera.add(this.flashlight.target);

    this.bindEvents();
    this.loadState = null;
    this.settings = { sens: 1 };
    this.viewCellsSetting = WORLD.viewCells;
    this.inputState = { forward: false, back: false, left: false, right: false, run: false, crouch: false, jump: false };
  }

  // ------------------------------------------------------------------
  setUI(ui) { this.ui = ui; this.audio.footstepCb = (s, r) => this.audio.footstep(s, r); }

  async init(progress) {
    warmAll();
    progress && progress(0.05, '生成废墟...');
    await frame();
    const res = compileWorld(this.scene);
    this.cellMeshes = res.cellMeshes;
    progress && progress(0.55, '铺设地形...');
    await frame();
    generateLayoutSpawning();

    // initial stream
    this.player.spawn(this.baseCenter.x + 6, this.baseCenter.z + 14, -0.4);
    this.player.pitch = -0.06;
    this.camera.position.set(this.player.pos.x, this.player.pos.y + 1.68, this.player.pos.z);
    this.spawnInitialEntities();
    this.updateStreaming(true);
    progress && progress(0.8, '种下森林...');
    await frame();
    // a couple of extra frames to compile vegetation
    this.updateStreaming(true);
    progress && progress(0.92, '点亮火堆...');
    await frame();
    this.respawnSurvivors();
    this.loaded = true;
    this.refreshWeaponModel();
    this.ui && this.ui.onWorldReady(this);
  }

  respawnSurvivors() {
    for (const a of NPC_ANCHORS) {
      if (a.hostile) {
        const s = new Survivor(this.scene, a.x, a.z, a.id, 7);
        s.hostile = true;
        this.survivors.push(s);
        continue;
      }
      const s = new Survivor(this.scene, a.x, a.z, a.id, a.id.length + 3);
      s.root.rotation.y = a.rot || 0;
      this.survivors.push(s);
      if (this.community.members.includes(a.id)) s.following = false;
    }
  }

  spawnInitialEntities() {
    // populate around the base lightly; the zombie director fills in the rest
    this.directorTick(0, true);
  }

  bindEvents() {
    window.addEventListener('resize', () => this.onResize());
    this.onResize();
  }

  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.resize(w, h);
  }

  // ------------------------------------------------------------------
  // World queries used by Player
  // ------------------------------------------------------------------
  groundHeight(x, z) {
    // platform tops (fixtures with floors) — simplistic: base terrain + structure floors
    let h = terrainHeight(x, z);
    return h;
  }
  colliders() { return this._colliderList || (this._colliderList = [...BUILDING_COLLIDERS, ...COLLIDERS]); }

  // ------------------------------------------------------------------
  // Streaming
  // ------------------------------------------------------------------
  updateStreaming(force = false) {
    const px = Math.floor(this.player.pos.x / CHUNK);
    const pz = Math.floor(this.player.pos.z / CHUNK);
    const R = WORLD.viewCells;
    const wanted = new Set();
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        const cx = px + dx, cz = pz + dz;
        if (cx * CHUNK < -WORLD.half || cx * CHUNK > WORLD.half) continue;
        if (cz * CHUNK < -WORLD.half || cz * CHUNK > WORLD.half) continue;
        if (dx * dx + dz * dz > (R + 0.5) * (R + 0.5)) continue;
        wanted.add(`${cx},${cz}`);
      }
    }
    // remove far
    for (const key of this.activeCells) {
      if (!wanted.has(key)) {
        const group = this.cellMeshes.get(key);
        if (group) this.scene.remove(group);
        const veg = this.vegMeshes.get(key);
        if (veg) this.scene.remove(veg);
        const terr = this.terrainMeshes.get(key);
        if (terr) this.scene.remove(terr);
        this.activeCells.delete(key);
      }
    }
    // add near (limit per frame to spread cost) — camera frustum prioritised
    const missing = [...wanted].filter(k => !this.activeCells.has(k));
    missing.sort((a, b) => {
      const [ax, az] = a.split(',').map(Number);
      const [bx, bz] = b.split(',').map(Number);
      return (ax - px) ** 2 + (az - pz) ** 2 - ((bx - px) ** 2 + (bz - pz) ** 2);
    });
    const budget = force ? 200 : 2;
    let added = 0;
    for (const key of missing) {
      if (added >= budget) break;
      if (this._pendingLoad) { this._pendingLoad.push(key); continue; }
      this.loadCell(key);
      added++;
    }
    if (force) {
      // finish everything
      while (this._pendingLoad && this._pendingLoad.length) {
        this.loadCell(this._pendingLoad.shift(), true);
      }
    }
  }

  loadCell(key, immediate = false) {
    if (this.activeCells.has(key)) return;
    const [cx, cz] = key.split(',').map(Number);
    const meshes = this.cellMeshes.get(key);
    if (meshes) this.scene.add(meshes);
    const terr = buildTerrainChunk(cx, cz);
    this.terrainMeshes.set(key, terr);
    this.scene.add(terr);
    const veg = buildVegetationChunk(cx, cz);
    this.vegMeshes.set(key, veg);
    this.scene.add(veg);
    this.activeCells.add(key);
  }

  // ------------------------------------------------------------------
  // Zombie director: spawn around player based on site density, despawn far,
  // migrate toward noise, keep count bounded for performance.
  // ------------------------------------------------------------------
  directorTick(dt, initial = false) {
    this.zombieSpawnT -= dt || 0;
    const p = this.player.pos;
    // despawn distant
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      const d = d2(z.pos.x, z.pos.z, p.x, p.z);
      if (d > 210 || (z.dead && d > 130)) {
        if (z.dead && z.deadT > 4) { this.scene.remove(z.root); this.zombies.splice(i, 1); continue; }
        if (!z.dead) { this.scene.remove(z.root); this.zombies.splice(i, 1); continue; }
      }
    }
    if (!initial && this.zombieSpawnT > 0) return;
    this.zombieSpawnT = 1.4;
    const aliveCount = this.zombies.filter(z => !z.dead).length;
    const density = zombieDensityAt(p.x, p.z);
    // Population scales with how dangerous the place is. The old cap of 24 with
    // spawns starting at 48 m meant the player almost never met anything, which
    // is fatal for a game whose whole premise is the dead.
    const target = clamp(Math.round(density * 46), 6, 44);
    if (aliveCount >= target) return;
    const toSpawn = Math.min(5, target - aliveCount);
    for (let i = 0; i < toSpawn; i++) {
      // Prefer the 26-70 m band: far enough not to pop into view, close enough
      // that the player actually crosses paths with them.
      let best = null, tries = 0;
      while (tries++ < 14) {
        const a = this.rng.next() * Math.PI * 2;
        const rr = this.rng.range(26, 70);
        const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
        if (Math.abs(x) > WORLD.half - 20 || Math.abs(z) > WORLD.half - 20) continue;
        if (isWater(x, z)) continue;
        const site = siteAt(x, z);
        if (site && site.type === 'base') continue;
        const dens = zombieDensityAt(x, z);
        if (this.rng.next() > Math.max(0.18, dens * 0.95)) continue;
        best = { x, z }; break;
      }
      if (!best) continue;
      let type = 'walker';
      const site = siteAt(best.x, best.z);
      const r = this.rng.next();
      if (site && (site.type === 'hospital' || site.type === 'town' || site.type === 'industrial')) {
        type = r < 0.55 ? 'walker' : r < 0.75 ? 'crawler' : r < 0.92 ? 'runner' : 'bloater';
      } else if (this.rng.next() < 0.08) type = 'bloater';
      else if (r < 0.7) type = 'walker';
      else if (r < 0.92) type = 'crawler';
      else type = 'runner';
      const z = this.makeZombie(best.x, best.z, type);
      if (z) this.zombies.push(z);
    }
  }

  makeZombie(x, z, type) {
    const zz = new Zombie(this.scene, x, z, type, this.rng.int(1, 99999));
    zz.groanCb = (zzz, kind) => {
      const d = d2(zzz.pos.x, zzz.pos.z, this.player.pos.x, this.player.pos.z);
      if (d < 55) this.audio.zombieVoice(kind, d);
    };
    zz.hitCb = (zzz, dmg, hitPoint) => {
      if (hitPoint) this.effects.blood(hitPoint, new THREE.Vector3(0, 0.5, 0), 0.7);
    };
    return zz;
  }

  // ------------------------------------------------------------------
  // Interaction system
  // ------------------------------------------------------------------
  findInteractable() {
    const p = this.player.pos;
    let best = null, bestD = 999;
    // loot
    for (const site of LOOT_SITES) {
      if (site.searched) continue;
      const d = d2(site.x, site.z, p.x, p.z);
      if (d < 1.9) {
        const dy = Math.abs((site.y + this.player.pos.y) - this.camera.position.y);
        if (dy > 2.4) continue;
        if (d < bestD) { bestD = d; best = { type: 'loot', site }; }
      }
    }
    // survivors
    for (const s of this.survivors) {
      if (s.dead) continue;
      const d = d2(s.pos.x, s.pos.z, p.x, p.z);
      if (d < 3.2 && d < bestD) {
        bestD = d; best = { type: 'survivor', survivor: s };
      }
    }
    // buildings doors (named buildings + enter zones)
    for (const b of BUILDINGS) {
      if (!b.name) continue;
      const d = d2(b.x, b.z, p.x, p.z);
      const doorX = b.x + Math.sin(b.rot) * (b.d / 2 + 0.8);
      const doorZ = b.z + Math.cos(b.rot) * (b.d / 2 + 0.8);
      const dd = d2(doorX, doorZ, p.x, p.z);
      if (dd < 2.4 && dd < bestD) {
        bestD = dd; best = { type: 'building', building: b };
      }
    }
    // base buildable actions
    const baseDist = d2(p.x, p.z, this.baseCenter.x, this.baseCenter.z);
    if (baseDist < 40 && !best) {
      best = { type: 'base', baseDist };
    }
    // world notes on walls (ambient lore)
    return best;
  }

  interact() {
    if (!this.playing || this.player.dead) return;
    const it = this.interaction;
    if (!it) return;
    this.audio.ui('confirm');
    if (it.type === 'loot') this.startSearch(it.site);
    else if (it.type === 'survivor') this.talkTo(it.survivor);
    else if (it.type === 'building') this.ui && this.ui.showZone(it.building);
    else if (it.type === 'base') this.ui && this.ui.showBase();
  }

  startSearch(site) {
    this.searching = site;
    this.searchT = 0;

    const dur = 2.2 + (site.kind === 'armory' ? 1.5 : 0);
    this.ui && this.ui.onSearchStart(dur);
    this.pendingSearch = { site, dur, t: 0 };
  }

  completeSearch() {
    const site = this.searching;
    if (!site) return;
    site.searched = true;
    const rng = new RNG((site.x * 733 + site.z * 311 + this.day) >>> 0);
    // search skill affects loot quality
    const scav = this.skills.scavenging;
    const rich = clamp(0.22 + scav * 0.03, 0.2, 0.55);
    const picks = rollLoot(site.kind, rng, rich);
    const taken = [];
    for (const p of picks) {
      const added = this.addItem(p.id, p.count);
      if (added > 0) taken.push({ id: p.id, count: added });
    }
    if (rng.chance(0.08)) {
      // a note
      const note = WORLD_NOTES[rng.int(0, WORLD_NOTES.length - 1)];
      if (!this.noteSeen.has(note.id)) {
        this.noteSeen.add(note.id);
        this.ui && this.ui.showNote(note);
        this.gainXp(10);
      }
    }
    this.addSkillXp('scavenging', 14 + site.kind.length);
    this.audio.pickup();
    this.ui && this.ui.onSearchResult(taken, site);
    this.searching = null;
    this.ui && this.ui.onSearchEnd();
    // zombies hear the rummaging
    for (const z of this.zombies) z.hear(site.x, site.z, 10);
    this.checkQuestCollect();
  }

  // ------------------------------------------------------------------
  // Inventory
  // ------------------------------------------------------------------
  addItem(id, count = 1) {
    if (!ITEMS[id]) return 0;
    const item = ITEMS[id];
    const stack = item.stack || 1;
    const cur = this.inventory[id] || 0;
    const space = Math.max(0, stack - cur);
    const add = Math.min(count, space);
    if (add <= 0) return 0;
    this.inventory[id] = cur + add;
    this.ui && this.ui.onInventoryChange();
    return add;
  }
  removeItem(id, count = 1) {
    const cur = this.inventory[id] || 0;
    if (cur < count) return false;
    this.inventory[id] = cur - count;
    if (this.inventory[id] <= 0) delete this.inventory[id];
    // if equipped weapon just ran out / removed
    this.ui && this.ui.onInventoryChange();
    return true;
  }
  hasItem(id, count = 1) { return (this.inventory[id] || 0) >= count; }
  countItem(id) { return this.inventory[id] || 0; }

  // ------------------------------------------------------------------
  // Skills & XP
  // ------------------------------------------------------------------
  gainXp(n) {
    this.xp += n;
    const need = 120 + this.level * 90;
    if (this.xp >= need) {
      this.xp -= need;
      this.level++;
      this.ui && this.ui.toast('等级提升', `你变得更难杀了一点。（等级 ${this.level}）`, 'level');
    }
  }
  addSkillXp(skill, n) {
    if (!this.skills[skill]) return;
    this.skillXp[skill] = (this.skillXp[skill] || 0) + n;
    const need = 80 + this.skills[skill] * 40;
    if (this.skillXp[skill] >= need && this.skills[skill] < 5) {
      this.skillXp[skill] -= need;
      this.skills[skill]++;
      this.ui && this.ui.toast('技能提升', `${skillName(skill)} → ${this.skills[skill]}`, 'skill');
      this.audio.ui('confirm');
    }
  }
  trustFor(id) { return this.trust[id] ?? 50; }
  changeTrust(id, delta) {
    this.trust[id] = clamp((this.trust[id] ?? 50) + delta, 0, 100);
    this.ui && this.ui.onTrustChange && this.ui.onTrustChange(id, this.trust[id], delta);
  }

  // ------------------------------------------------------------------
  // Combat
  // ------------------------------------------------------------------
  refreshWeaponModel() {
    if (this.viewModel) this.camera.remove(this.viewModel);
    this.viewModel = buildViewModel(this.equipped);
    this.camera.add(this.viewModel);
    this.currentWeaponDef = WEAPONS[this.equipped] || WEAPONS.fists;
    if (this.currentWeaponDef.type === 'gun' && this.mag[this.equipped] === undefined) this.mag[this.equipped] = 0;
    this.ui && this.ui.onWeaponChange && this.ui.onWeaponChange(this.equipped, this.currentWeaponDef, this.mag[this.equipped] || 0);
  }

  equip(id) {
    if (id !== 'fists' && !this.hasItem(id)) return false;
    const def = WEAPONS[id];
    if (!def) return false;
    this.equipped = id;
    this.refreshWeaponModel();
    this.audio.ui('hover');
    return true;
  }

  tryAttack() {
    if (!this.playing || this.player.dead) return;
    if (this.ui && this.ui.modalOpen) return;
    const def = this.currentWeaponDef;
    if (!def) return;
    if (this.attackCd > 0) return;
    if (def.type === 'gun') {
      if (this.mag[this.equipped] <= 0) {
        if (this.reloading) return;
        this.startReload();
        return;
      }
      this.fireGun(def);
    } else {
      this.meleeAttack(def);
    }
  }

  startReload() {
    const def = this.currentWeaponDef;
    if (!def || def.type !== 'gun' || this.reloading) return;
    const ammoId = def.ammo;
    if (!this.hasItem(ammoId)) { this.ui && this.ui.toast('没有弹药', `需要 ${ITEMS[ammoId].name}`, 'warn'); return; }
    this.reloading = true;
    this.reloadT = def.reload;
    this.audio.reload();
    this.ui && this.ui.onReload(def.reload);
  }

  finishReload() {
    const def = this.currentWeaponDef;
    this.reloading = false;
    if (this.player.dead) return;
    const ammoId = def.type === 'gun' ? def.ammo : null;
    if (!ammoId) return;
    const need = def.mag - (this.mag[this.equipped] || 0);
    const have = this.countItem(ammoId);
    const take = Math.min(need, have);
    if (take > 0) {
      this.removeItem(ammoId, take);
      this.mag[this.equipped] = (this.mag[this.equipped] || 0) + take;
      this.addSkillXp('gunsmith', 4);
    }
    this.ui && this.ui.onWeaponChange(this.equipped, def, this.mag[this.equipped]);
  }

  fireGun(def) {
    this.mag[this.equipped]--;
    this.attackCd = 60 / def.rpm;
    this.audio.shoot(this.equipped);
    this.recoilKick = def.recoil;
    this.player.shake = Math.min(1, this.player.shake + def.recoil * 0.04);
    this.player.stamina = Math.max(0, this.player.stamina - 0.5);
    this.addSkillXp('combat', 3);
    // vision flash & noise
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.effects.muzzleFlash(this.muzzleAnchor.getWorldPosition(new THREE.Vector3()), dir);
    this.effects.shellCasing(this.muzzleAnchor.getWorldPosition(new THREE.Vector3()), dir);
    const noiseR = def.noise * 3.2;
    for (const z of this.zombies) z.hear(this.player.pos.x, this.player.pos.z, noiseR);
    this.hotspots = { x: this.player.pos.x, z: this.player.pos.z, t: 6 };
    this.ui && this.ui.onShot(def.recoil);

    // raycast pellets
    const pellets = def.pellets || 1;
    const hits = {};
    for (let i = 0; i < pellets; i++) {
      const spread = def.spread * (this.player.aiming ? 0.35 : 1) * (this.player.sprinting ? 2 : 1);
      const d = dir.clone();
      d.x += (this.rng.next() - 0.5) * spread * 2;
      d.y += (this.rng.next() - 0.5) * spread * 2;
      d.z += (this.rng.next() - 0.5) * spread * 2;
      d.normalize();
      const hit = this.raycastWorld(origin, d, def.range);
      if (hit.zombie) {
        const z = hit.zombie;
        const headshot = hit.point.y > z.pos.y + 1.45;
        let dmg = def.dmg * (headshot ? def.headMult : 1);
        if (hit.limb) dmg *= 0.6;
        this.damageZombie(z, dmg, d, hit.point, headshot, hit.limb);
        this.effects.blood(hit.point, d, 0.8);
      } else if (hit.survivor) {
        const s = hit.survivor;
        if (!s.dead) {
          s.hp -= def.dmg;
          this.changeTrust(s.id, -60);
          this.ui && this.ui.toast('你伤害了幸存者', `${s.stats.name} 不会忘记。`, 'bad');
          this.effects.blood(hit.point, d, 0.7);
          if (s.hp <= 0) { s.dead = true; this.scene.remove(s.root); this.community.morale -= 20; this.ui && this.ui.toast('', `${s.stats.name} 死了。是你干的。`, 'bad'); }
        }
      } else if (hit.point) {
        this.effects.impact(hit.point, hit.normal, hit.material);
      }
    }
    if (this.equipped === 'shotgun' || this.equipped === 'rifle') {
      // pump/bolt
      this.attackCd += 0.9;
    }
    this.ui && this.ui.onWeaponChange(this.equipped, def, this.mag[this.equipped]);
    if (this.mag[this.equipped] <= 0) this.autoReloadQueued = true;
  }

  raycastWorld(origin, dir, maxDist) {
    const ray = new THREE.Ray(origin, dir);
    // zombies
    let best = { dist: maxDist, zombie: null, point: null, normal: new THREE.Vector3(0, 1, 0) };
    for (const z of this.zombies) {
      if (z.dead) continue;
      const hit = this.rayBody(ray, z, maxDist);
      if (hit && hit.dist < best.dist) best = { ...hit, zombie: z };
    }
    for (const s of this.survivors) {
      if (s.dead) continue;
      const hit = this.rayBody(ray, s, maxDist);
      if (hit && hit.dist < best.dist) best = { ...hit, survivor: s };
    }
    // building collisions via AABB-ish check
    const c = this.rayColliders(ray, maxDist);
    if (c && c.dist < best.dist) best = { ...c, material: 'concrete' };
    // ground
    const gh = this.rayGround(ray, maxDist);
    if (gh && gh.dist < best.dist) best = { ...gh, material: 'dirt' };
    return best;
  }

  rayBody(ray, ent, maxDist) {
    // capsule-ish: two spheres (head/torso) + legs
    const p = ent.pos;
    const spheres = [
      { y: 1.55, r: 0.18, head: true },
      { y: 1.15, r: 0.26, head: false },
      { y: 0.7, r: 0.22, limb: false },
      { y: 0.3, r: 0.18, limb: true },
    ];
    let best = null;
    for (let i = 0; i < spheres.length; i++) {
      const s = spheres[i];
      const center = new THREE.Vector3(p.x, p.y + s.y, p.z);
      const oc = new THREE.Vector3().subVectors(center, ray.origin);
      const t = oc.dot(ray.direction);
      if (t < 0 || t > maxDist) continue;
      const closest = ray.direction.clone().multiplyScalar(t).add(ray.origin);
      const d = closest.distanceTo(center);
      if (d < s.r) {
        const point = ray.origin.clone().addScaledVector(ray.direction, t);
        if (!best || t < best.dist) best = { dist: t, point, normal: closest.clone().sub(center).normalize(), head: s.head, limb: s.limb };
      }
    }
    return best;
  }

  rayColliders(ray, maxDist) {
    let best = null;
    const list = this.colliders();
    for (const c of list) {
      // sample along ray
      const steps = Math.min(32, Math.ceil(maxDist / 3));
      for (let i = 1; i < steps; i++) {
        const t = (i / steps) * maxDist;
        const x = ray.origin.x + ray.direction.x * t;
        const y = ray.origin.y + ray.direction.y * t;
        const z = ray.origin.z + ray.direction.z * t;
        if (y < c.cy - c.hh || y > c.cy + c.hh) continue;
        const dx = x - c.cx, dz = z - c.cz;
        const cos = Math.cos(-c.ry), sin = Math.sin(-c.ry);
        const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
        if (Math.abs(lx) < c.hw && Math.abs(lz) < c.hd) { best = { dist: t, point: new THREE.Vector3(x, y, z), normal: ray.direction.clone().negate() }; return best; }
      }
    }
    return best;
  }

  rayGround(ray, maxDist) {
    if (ray.direction.y >= 0) return null;
    let t = 0, step = 1.2;
    while (t < maxDist) {
      const x = ray.origin.x + ray.direction.x * t;
      const y = ray.origin.y + ray.direction.y * t;
      const z = ray.origin.z + ray.direction.z * t;
      if (y <= terrainHeight(x, z)) {
        const point = new THREE.Vector3(x, y, z);
        {
          const tn = terrainNormal(x, z);
          return { dist: t, point, normal: new THREE.Vector3(tn.x, tn.y, tn.z) };
        }
      }
      t += step;
    }
    return null;
  }

  damageZombie(z, dmg, dir, point, headshot, limb) {
    if (z.dead) return;
    // cripple limbs
    if (limb && this.rng.chance(0.25)) {
      const part = z.dismember();
      if (part) {
        this.ui && this.ui.hitmarker('limb');
        const idx = this.zombies.indexOf(z);
        // drop a limb-ish blood burst
        this.effects.blood(point, dir, 1.4);
        if (part === 'arm_l' || part === 'arm_r') { z.stats = { ...z.stats }; }
      }
    }
    z.damage(headshot ? dmg * 2.2 : dmg, dir, point);
    this.ui && this.ui.hitmarker(headshot ? 'head' : 'body');
    if (z.dead) {
      this.kills++;
      this.gainXp(6);
      this.addSkillXp('combat', 8);
      this.community.morale = clamp(this.community.morale + (this.community.members.includes('shen') ? 0.2 : 0), 0, 100);
      this.effects.blood(new THREE.Vector3(z.pos.x, z.pos.y + 0.6, z.pos.z), dir, 1.2);
      if (this.rng.chance(0.28)) {
        // corpse loot: ammo or scrap
        const loot = this.rng.chance(0.5) ? { id: 'scrap', count: this.rng.int(1, 2) } : this.rng.chance(0.5) ? { id: 'pistol_ammo', count: this.rng.int(2, 5) } : { id: 'cloth', count: 1 };
        const got = this.addItem(loot.id, loot.count);
        if (got > 0) this.ui && this.ui.toast('尸体', `你搜到 ${ITEMS[loot.id].name} ×${got}`, 'loot');
      }
      this.audio.zombieVoice('die', 4);
    }
  }

  meleeAttack(def) {
    this.attackCd = 1 / def.rate;
    this.player.stamina = Math.max(0, this.player.stamina - def.stamina);
    this.addSkillXp('combat', 2);
    this.swinging = 1;
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    // hit anything within reach & cone
    let hitSomething = false;
    for (const z of this.zombies) {
      if (z.dead) continue;
      const to = new THREE.Vector3(z.pos.x, z.pos.y + 0.9, z.pos.z).sub(origin);
      const dist = to.length();
      if (dist > def.reach + 0.6) continue;
      const dot = to.normalize().dot(dir);
      if (dot < 0.55) continue;
      const dmg = def.dmg * (0.85 + this.rng.next() * 0.3) * (this.player.stamina < 25 ? 0.6 : 1);
      const headHit = this.rng.chance(0.18);
      this.damageZombie(z, headHit ? dmg * 1.6 : dmg, dir, new THREE.Vector3(z.pos.x, z.pos.y + 1.1, z.pos.z), headHit, this.rng.chance(0.3));
      hitSomething = true;
      if (def.stagger) z.stunT = 0.9;
      for (const z2 of this.zombies) z2.hear(this.player.pos.x, this.player.pos.z, def.noise * 2);
      if (!this._playedMelee) { this.audio.meleeHit(true); this._playedMelee = true; }
      break;
    }
    if (!hitSomething) {
      this.audio.meleeHit(false);
      for (const z of this.zombies) z.hear(this.player.pos.x, this.player.pos.z, 5);
    }
    this._playedMelee = false;
  }

  // ------------------------------------------------------------------
  // Talk to survivors
  // ------------------------------------------------------------------
  talkTo(s) {
    if (s.dead) return;
    this.audio.survivorVoice('hello');
    const dialogueKey = this.pickDialogue(s);
    this.ui && this.ui.showDialogue(s, dialogueKey, this);
  }

  pickDialogue(s) {
    if (s.id === 'scrapper') return 'scrapper_intro';
    // first meeting uses intro
    if (!(s.met)) {
      s.met = true;
      const key = `${s.id}_intro`;
      if (DIALOGUES[key]) return key;
      if (DIALOGUES[s.id + '_intro']) return s.id + '_intro';
    }
    // quest-giver second lines
    if (s.id === 'shen' && this.quests.side.jade && !this.quests.side.jade.done) return 'shen_about_jade';
    const roll = this.rng.next();
    if (roll < 0.4) {
      const barks = BARKS[s.id];
      if (barks) {
        const hungry = this.community.food < 3;
        const lines = hungry && barks.hungry ? barks.hungry : barks.idle;
        const trust = this.trustFor(s.id);
        let extra = [];
        if (trust > 70 && barks.trust_high) extra = barks.trust_high;
        else if (trust < 25 && barks.trust_low) extra = barks.trust_low;
        return { bark: [...lines, ...extra], speaker: s.id };
      }
    }
    // generic repeat
    if (DIALOGUES[s.id + '_intro']) return s.id + '_intro';
    return { bark: ['……', '（他看了看天，没有再说下去。）'], speaker: s.id };
  }

  // ------------------------------------------------------------------
  // Crafting
  // ------------------------------------------------------------------
  canCraft(recipe) {
    if (this.skills[recipe.skill] < recipe.level) return { ok: false, reason: `${skillName(recipe.skill)} 等级不足（需要 ${recipe.level}）` };
    if (recipe.station === 'campfire' && !this.community.structures.find(s => s.type === 'campfire')) return { ok: false, reason: '需要营火' };
    if (recipe.station === 'workbench') {
      const near = d2(this.player.pos.x, this.player.pos.z, this.baseCenter.x, this.baseCenter.z) < 40;
      if (!near) return { ok: false, reason: '需要工作台（在营地）' };
    }
    for (const [id, n] of Object.entries(recipe.in)) {
      if (!this.hasItem(id, n)) return { ok: false, reason: `缺少 ${ITEMS[id] ? ITEMS[id].name : id}` };
    }
    return { ok: true };
  }

  craft(recipeId) {
    const recipe = RECIPES.find(r => r.id === recipeId);
    if (!recipe) return;
    const c = this.canCraft(recipe);
    if (!c.ok) { this.ui && this.ui.toast('无法制作', c.reason, 'warn'); this.audio.ui('deny'); return; }
    for (const [id, n] of Object.entries(recipe.in)) this.removeItem(id, n);
    if (recipe.out) {
      const got = this.addItem(recipe.out.id, recipe.out.n);
      this.ui && this.ui.toast('制作完成', `${ITEMS[recipe.out.id].name} ×${got}`, 'loot');
    }
    if (recipe.build) {
      if (!this.community.unlocked.includes(recipe.build)) this.community.unlocked.push(recipe.build);
      this.ui && this.ui.toast('建造解锁', `可以建造 ${BUILDABLES[recipe.build].name}`, 'level');
    }
    this.addSkillXp(recipe.skill, 22);
    this.gainXp(8);
    this.audio.pickup();
  }

  // ------------------------------------------------------------------
  // Base building
  // ------------------------------------------------------------------
  canBuild(type) {
    const recipe = RECIPES.find(r => r.build === type);
    if (!recipe) return { ok: false, reason: '没有这个图纸' };
    if (!this.community.unlocked.includes(type)) return { ok: false, reason: '尚未解锁' };
    if (this.skills[recipe.skill] < recipe.level) return { ok: false, reason: `需要 ${skillName(recipe.skill)} ${recipe.level}` };
    for (const [id, n] of Object.entries(recipe.in)) {
      if (!this.hasItem(id, n)) return { ok: false, reason: `缺少 ${ITEMS[id] ? ITEMS[id].name : id}` };
    }
    return { ok: true, recipe };
  }

  build(type, x, z, rot) {
    const c = this.canBuild(type);
    if (!c.ok) { this.ui && this.ui.toast('无法建造', c.reason, 'warn'); return false; }
    for (const [id, n] of Object.entries(c.recipe.in)) this.removeItem(id, n);
    const mesh = this.spawnStructure(type, x, z, rot);
    this.community.structures.push({ type, x, z, rot, hp: BUILDABLES[type].hp, mesh });
    this.community.steel += 1;
    this.addSkillXp('building', 25);
    this.gainXp(15);
    this.audio.door();
    this.ui && this.ui.toast('建造完成', BUILDABLES[type].name, 'level');
    return true;
  }

  spawnStructure(type, x, z, rot) {
    const group = new THREE.Group();
    const y = terrainHeight(x, z);
    const st = BUILDABLES[type];
    const wood = surface('wood', { repeat: 1.2 });
    const scrap = materialFor('rustMetal');
    if (type === 'wall_wood' || type === 'wall_reinforced') {
      for (let i = 0; i < 10; i++) {
        const px = -st.w / 2 + (i + 0.5) * (st.w / 10);
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, st.h, 6), wood);
        log.position.set(px, st.h / 2, 0);
        log.rotation.z = (this.rng.next() - 0.5) * 0.04;
        group.add(log);
        if (type === 'wall_reinforced') {
          const plate = new THREE.Mesh(new THREE.BoxGeometry(st.w / 10 + 0.05, st.h * 0.7, 0.03), scrap);
          plate.position.set(px, st.h * 0.45, 0.09);
          group.add(plate);
        }
      }
      group.userData.collider = { cx: x, cy: y + st.h / 2, cz: z, hw: st.w / 2, hh: st.h / 2, hd: st.d / 2, ry: rot };
    } else if (type === 'watchtower') {
      for (const o of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, st.h, 0.18), wood);
        leg.position.set(o[0] * 1.2, st.h / 2, o[1] * 1.2);
        group.add(leg);
      }
      const floor = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 3.2), wood);
      floor.position.y = st.h - 0.4;
      group.add(floor);
      group.userData.collider = { cx: x, cy: y + st.h / 2, cz: z, hw: 1.5, hh: st.h / 2, hd: 1.5, ry: rot };
    } else if (type === 'farm_plot') {
      const dirt = new THREE.Mesh(new THREE.BoxGeometry(st.w, 0.3, st.d), surface('dirt', { repeat: 0.8 }));
      dirt.position.y = 0.15;
      group.add(dirt);
      for (let i = 0; i < 8; i++) {
        const plant = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.25, 4), new THREE.MeshStandardMaterial({ color: 0x4a5a2a, roughness: 1 }));
        plant.position.set((this.rng.next() - 0.5) * (st.w - 1), 0.35, (this.rng.next() - 0.5) * (st.d - 0.6));
        group.add(plant);
      }
    } else if (type === 'water_collector') {
      const cloth = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.5, 4), materialFor('tentCanvas'));
      cloth.position.y = 1.6;
      cloth.rotation.y = Math.PI / 4;
      group.add(cloth);
      for (const o of [-0.7, 0.7]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 5), wood);
        pole.position.set(o, 0.8, 0);
        group.add(pole);
      }
      const vessel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.4, 8), materialFor('rustMetal'));
      vessel.position.y = 0.2;
      group.add(vessel);
    } else if (type === 'campfire') {
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * Math.PI * 2;
        const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16), materialFor('concrete'));
        stone.position.set(Math.cos(a) * 0.7, 0.1, Math.sin(a) * 0.7);
        group.add(stone);
      }
      const fire = new THREE.PointLight(0xff9140, 1.6, 12, 2);
      fire.position.y = 0.8;
      group.add(fire);
    } else if (type === 'storage') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 0.8), wood);
      box.position.y = 0.5;
      group.add(box);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.08, 0.84), scrap);
      lid.position.y = 1.02;
      group.add(lid);
      group.userData.collider = { cx: x, cy: y + 0.5, cz: z, hw: 0.7, hh: 0.5, hd: 0.4, ry: rot };
    }
    group.position.set(x, y, z);
    group.rotation.y = rot;
    group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(group);
    if (group.userData.collider) BUILDING_COLLIDERS.push(group.userData.collider);
    return group;
  }

  // ------------------------------------------------------------------
  // Quests & narrative hooks
  // ------------------------------------------------------------------
  acceptQuest(id) {
    if (this.quests.side[id]) return;
    const q = SIDE_QUESTS[id];
    if (!q) return;
    this.quests.side[id] = { stage: 0, done: false, accepted: true };
    this.ui && this.ui.toast('接受委托', q.title, 'quest');
    this.audio.ui('confirm');
    this.checkQuestCollect();
  }
  advanceQuest(id) {
    const st = this.quests.side[id];
    if (!st) return;
    st.stage++;
    const q = SIDE_QUESTS[id];
    if (st.stage >= q.stages.length) {
      st.done = true;
      const rw = q.stages[q.stages.length - 1].reward;
      this.grantReward(rw);
      this.ui && this.ui.toast('委托完成', q.title, 'quest');
    } else {
      this.ui && this.ui.toast('委托更新', q.stages[st.stage].title, 'quest');
    }
  }
  advanceMain(stageId) {
    const idx = MAIN_QUEST.stages.findIndex(s => s.id === stageId);
    if (idx < 0) return;
    if (this.quests.main.stage < idx) {
      this.quests.main.stage = idx;
      this.ui && this.ui.toast('主线更新', MAIN_QUEST.stages[idx].title, 'quest');
    }
  }
  grantReward(rw) {
    if (!rw) return;
    if (rw.xp) this.gainXp(rw.xp);
    if (rw.morale) this.community.morale = clamp(this.community.morale + rw.morale, 0, 100);
    if (rw.items) for (const [id, n] of Object.entries(rw.items)) this.addItem(id, n);
    if (rw.trust) for (const [id, n] of Object.entries(rw.trust)) this.changeTrust(id, n);
    if (rw.flags) Object.assign(this.quests.main.flags, rw.flags);
  }
  checkQuestCollect() {
    for (const [id, q] of Object.entries(SIDE_QUESTS)) {
      const st = this.quests.side[id];
      if (!st) continue;
      if (st.done) continue;
      const stage = q.stages[st.stage];
      if (!stage || !stage.objectives) continue;
      for (const o of stage.objectives) {
        if (o.type === 'collect' && this.hasItem(o.item, o.count)) {
          // stage completes when items held — but consumes at return-stages only
          if (stage.objectives.length === 1) {
            this.ui && this.ui.toast('目标完成', o.text, 'quest');
          }
        }
        if (o.type === 'trust' && this.trustFor(o.target) >= o.value) {
          this.advanceQuest(id);
        }
      }
    }
    // main
    const main = this.quests.main;
    const stage = MAIN_QUEST.stages[main.stage];
    if (stage) {
      for (const o of stage.objectives) {
        if (o.type === 'collect' && this.hasItem(o.item, o.count)) {
          this.ui && this.ui.mainQuestReady(stage);
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // Main loop
  // ------------------------------------------------------------------
  start() { this.playing = true; this.clock.start(); this.loop(); }

  loop() {
    if (!this.playing && this.loaded) return;
    requestAnimationFrame(() => this.loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    if (!this.loaded) return;
    if (this.ui && this.ui.isPaused && this.ui.isPaused()) {
      // keep the dialogue typewriter alive; world stays frozen behind menus
      if (this.ui.updateTypewriter) this.ui.updateTypewriter();
      this.render(dt);
      return;
    }
    this.update(dt);
    this.render(dt);
  }

  update(dt) {
    this.worldTime += dt;
    const dayFrac = dt / WORLD.dayLength;
    this.hour += dayFrac * 24;
    if (this.hour >= 24) { this.hour -= 24; this.day++; this.onNewDay(); }

    if (!this.player.dead) this.timeSurvived += dt;

    // player input
    const input = this.inputState || {};
    this.player.update(dt, {
      f: input.forward, b: input.back, l: input.left, r: input.right,
      run: input.run, crouch: input.crouch, jump: input.jump,
    }, null);

    // timers
    if (this.attackCd > 0) this.attackCd -= dt;
    if (this.reloading) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) this.finishReload();
    }
    if (this.autoReloadQueued && !this.reloading) { this.autoReloadQueued = false; this.startReload(); }
    if (this.pendingSearch) {
      const ps = this.pendingSearch;
      ps.t += dt;
      this.ui && this.ui.onSearchProgress(ps.t / ps.dur);
      if (ps.t >= ps.dur) { this.pendingSearch = null; this.completeSearch(); }
      // cancel if moved away
      if (this.searching && d2(this.searching.x, this.searching.z, this.player.pos.x, this.player.pos.z) > 3) {
        this.pendingSearch = null; this.searching = null; this.ui && this.ui.onSearchEnd();
      }
    }
    if (this.swinging > 0) this.swinging = Math.max(0, this.swinging - dt * 2.6);
    if (this.recoilKick > 0) this.recoilKick = Math.max(0, this.recoilKick - dt * 14);

    // view model animation
    if (this.viewModel) {
      const sprintBob = Math.sin(this.player.bob * 2) * (this.player.sprinting ? 0.02 : 0.006) * this.player.bobAmount;
      const swayX = Math.sin(this.player.walkPhase) * 0.012 * this.player.bobAmount;
      this.viewModel.position.x = damp(this.viewModel.position.x, 0.205 + swayX, 10, dt);
      this.viewModel.position.y = damp(this.viewModel.position.y, -0.185 + sprintBob - this.recoilKick * 0.008, 12, dt);
      this.viewModel.position.z = damp(this.viewModel.position.z, -0.34 + this.recoilKick * 0.025 - (this.swinging > 0 ? this.swinging * 0.24 : 0), 14, dt);
      this.viewModel.rotation.x = damp(this.viewModel.rotation.x, this.recoilKick * 0.04 + (this.swinging > 0 ? -this.swinging * 0.9 : 0), 12, dt);
      this.viewModel.rotation.z = damp(this.viewModel.rotation.z, (this.swinging > 0 ? this.swinging * 0.5 : 0) + swayX, 10, dt);
      this.viewModel.visible = !this.player.dead;
    }
    // aim
    const targetFov = this.player.aiming && this.currentWeaponDef?.zoom ? this.camera.fov / 1.0 : 72;
    if (this.player.aiming) {
      this.camera.fov = damp(this.camera.fov, this.currentWeaponDef?.zoom ? 72 / this.currentWeaponDef.zoom : 60, 12, dt);
    } else {
      this.camera.fov = damp(this.camera.fov, 72 + (this.player.sprinting ? 4 : 0), 8, dt);
    }
    this.camera.updateProjectionMatrix();

    // flashlight
    this.flashlight.intensity = this.player.flashlightOn ? 3.2 : 0;

    // environment
    const envInfo = this.env.update(dt, this.player.pos, this.camera);
    this.env.setHour(this.hour);
    // weather from day seed
    const daySeed = this.day * 7.13;
    const rain = smoothstep(0.55, 0.8, fbm2(daySeed, 0.5, { seed: 9, octaves: 2 }));
    this.env.weather.targetRain = rain;
    this.env.weather.targetCloud = 0.35 + rain * 0.45;
    this.audio.setWeather(this.env.weather.rain);

    // wind
    tickWind(allWindMaterials(), this.time);

    // light flicker for fire lights
    for (const fl of FIXTURE_LIGHTS) { /* static lights attached at compile are skipped for perf */ }

    // zombies
    const ppos = this.player.pos;
    for (const z of this.zombies) z.update(dt, this.player, this, this.zombies);

    // survivors
    for (const s of this.survivors) {
      if (s.dead) continue;
      if (s.following) s.followTarget = ppos;
      s.update(dt, this.player, this.zombies, this);
    }

    // director
    this.directorTick(dt);

    // effects
    this.effects.update(dt);

    // dialogue typewriter
    if (this.ui && this.ui.updateTypewriter) this.ui.updateTypewriter();

    // interaction target
    this.interaction = this.findInteractable();
    this.ui && this.ui.onInteraction(this.interaction, this);

    // threat level → heartbeat & audio
    let nearest = 999;
    for (const z of this.zombies) { if (!z.dead) nearest = Math.min(nearest, d2(z.pos.x, z.pos.z, ppos.x, ppos.z)); }
    const threat = clamp(1 - nearest / 30, 0, 1);
    this.audio.setThreat(threat);
    this.ui && this.ui.onThreat(threat, nearest);
    const heartRate = this.player.health < 40 ? 95 : threat > 0.5 ? 82 : 0;
    this.audio.update(dt, { heartRate });

    // player survival side-effects → UI
    this.ui && this.ui.onPlayerUpdate && this.ui.onPlayerUpdate(this.player, this);

    // post FX uniforms
    if (this.env._exposure) this.post.uniforms.exposure.value = damp(this.post.uniforms.exposure.value, this.env._exposure, 3, dt);
    this.post.uniforms.damage.value = this.player.hurtFlash;
    const night = this.hour > 20 || this.hour < 5.5;
    this.post.uniforms.cold.value = damp(this.post.uniforms.cold.value, night ? 0.35 : 0, 2, dt);

    // streaming (throttled)
    this._streamT = (this._streamT || 0) + dt;
    if (this._streamT > 0.35) { this._streamT = 0; this.updateStreaming(); }

    // autosave
    this._saveT = (this._saveT || 0) + dt;
    if (this._saveT > 90) { this._saveT = 0; this.save(); }

    // death
    if (this.player.dead && !this._deathShown) {
      this._deathShown = true;
      setTimeout(() => this.ui && this.ui.showDeath(this), 1400);
    }
  }

  render(dt) {
    this.post.render(dt, this.time);
  }

  onNewDay() {
    this.ui && this.ui.toast('新的一天', `第 ${this.day} 天。你还活着。`, 'day');
    this.community.food = Math.max(0, this.community.food - 1);
    this.community.water = Math.max(0, this.community.water - 1);
    this.community.morale = clamp(this.community.morale + (this.community.food > 2 ? 2 : -6), 0, 100);
    // survivors consume / trust
    for (const id of this.community.members) {
      if (this.community.food <= 0) this.changeTrust(id, -4);
      else if (this.community.morale > 60) this.changeTrust(id, 1);
    }
    this.save();
  }

  // ------------------------------------------------------------------
  // Save / load
  // ------------------------------------------------------------------
  save() {
    try {
      const data = {
        v: 1, day: this.day, hour: this.hour,
        pos: [this.player.pos.x, this.player.pos.z, this.player.yaw],
        player: {
          health: this.player.health, hunger: this.player.hunger, thirst: this.player.thirst,
          energy: this.player.energy, infection: this.player.infection, bleeding: this.player.bleeding,
          fracture: this.player.fracture, morale: this.player.morale,
        },
        inventory: this.inventory, skills: this.skills, skillXp: this.skillXp,
        xp: this.xp, level: this.level, profession: this.profession, equipped: this.equipped,
        mag: this.mag, trust: this.trust, quests: this.quests, community: { ...this.community, structures: this.community.structures.map(s => ({ type: s.type, x: s.x, z: s.z, rot: s.rot })) },
        kills: this.kills, timeSurvived: this.timeSurvived, noteSeen: [...this.noteSeen],
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
      this.ui && this.ui.onSave && this.ui.onSave(data);
    } catch (e) { console.warn('save failed', e); }
  }

  load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const d = JSON.parse(raw);
      this.day = d.day; this.hour = d.hour;
      this.player.spawn(d.pos[0], d.pos[1], d.pos[2]);
      Object.assign(this.player, d.player);
      this.player.maxHealth = 100;
      this.inventory = d.inventory || {};
      this.skills = { ...this.skills, ...(d.skills || {}) };
      this.skillXp = d.skillXp || {};
      this.xp = d.xp || 0; this.level = d.level || 1;
      this.profession = d.profession || 'none';
      this.equipped = d.equipped || 'fists';
      this.mag = d.mag || { pistol: 0, shotgun: 0, rifle: 0, smg: 0 };
      this.trust = { ...this.trust, ...(d.trust || {}) };
      this.quests = d.quests || this.quests;
      if (d.community) {
        const structures = d.community.structures || [];
        this.community = { ...this.community, ...d.community };
        this.community.structures = [];
        for (const s of structures) {
          const mesh = this.spawnStructure(s.type, s.x, s.z, s.rot);
          this.community.structures.push({ ...s, mesh });
        }
      }
      this.kills = d.kills || 0;
      this.timeSurvived = d.timeSurvived || 0;
      this.noteSeen = new Set(d.noteSeen || []);
      this.refreshWeaponModel();
      return true;
    } catch (e) { console.warn('load failed', e); return false; }
  }

  applyViewDistance() {
    WORLD.viewCells = this.viewCellsSetting || 5;
    this.updateStreaming(true);
  }

  startNewGame() { /* overridden in main.js */ }

  heightAt(x, z) { return terrainHeight(x, z); }

  destroy() {
    this.playing = false;
    if (this.player.dead) return;
  }
}

function frame() { return new Promise(r => requestAnimationFrame(() => r())); }
function skillName(id) {
  const map = { survival: '生存', medicine: '医术', cooking: '烹饪', gunsmith: '枪械', building: '建造', scavenging: '拾荒', combat: '战斗' };
  return map[id] || id;
}

function generateLayoutSpawning() {
  // streets as faint ground decals are baked into terrain colouring; nothing to spawn here.
}
