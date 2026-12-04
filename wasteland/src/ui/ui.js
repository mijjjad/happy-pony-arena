// All DOM UI: HUD, inventory, crafting, map, quests, community, dialogue, trade, build, title.
import { ITEMS } from '../data/items.js';
import { RECIPES, SKILL_NAMES, PROFESSIONS, BUILDABLES, BUILD_ORDER } from '../data/recipes.js';
import { MAIN_QUEST, SIDE_QUESTS, DIALOGUES } from '../data/narrative.js';
import { SURVIVOR_STATS } from '../game/zombies.js';
import { SITES, WORLD, regionName, siteAt } from '../world/layout.js';
import { WEAPONS } from '../game/weapons.js';
import { clamp } from '../core/rng.js';
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

export class UI {
  constructor(game) {
    this.game = game;
    this.modal = null;
    this.dialogueOpen = false;
    this.tradeOpen = false;
    this.tradeNpc = null;
    this.buildMode = false;
    this.buildType = null;
    this.ghost = null;
    this.paused = false;
    this.selectedTab = 'inventory';
    this.invSelected = null;
    this.lastRegion = null;
    this.toastTimer = [];
    this.typewriter = null;
    this.currentDialogue = null;
    this.dlgNode = null;
    this.dlgLineIdx = 0;
    this.dlgTyping = 0;
    this.mapDirty = true;
    this.dmgOverlay = 0;
    this.bindKeys();
  }

  // ------------------------------------------------------------------
  mount() {
    // HUD built by index.html skeleton; here we attach dynamic parts
    this.buildCompass();
    this.buildQuickbar();
    this.mapDirty = true;
  }

  // ------------------------------------------------------------------
  bindKeys() {
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  onKey(e) {
    const g = this.game;
    if (!g.loaded) return;
    const k = e.key.toLowerCase();
    if (e.repeat) return;
    // dialogue intercepts
    if (this.dialogueOpen) {
      if (k === 'escape') this.closeDialogue();
      if (k >= '1' && k <= '9') this.pickDialogueOption(parseInt(k, 10) - 1);
      if (k === ' ' || k === 'enter') this.advanceDialogue();
      e.preventDefault();
      return;
    }
    if (this.modal) {
      if (k === 'escape' || k === 'tab') {
        if (this.tradeOpen) { this.closeTrade(); }
        else this.closeModal();
        e.preventDefault();
      }
      return;
    }
    if (this.buildMode) {
      if (k === 'escape') this.exitBuildMode();
      if (k === 'r') this.ghostRot = (this.ghostRot || 0) + Math.PI / 8;
      return;
    }
    switch (k) {
      case 'w': case 'arrowup': g.inputState = { ...(g.inputState || {}), forward: true }; break;
      case 's': case 'arrowdown': g.inputState = { ...(g.inputState || {}), back: true }; break;
      case 'a': case 'arrowleft': g.inputState = { ...(g.inputState || {}), left: true }; break;
      case 'd': case 'arrowright': g.inputState = { ...(g.inputState || {}), right: true }; break;
      case 'shift': g.inputState = { ...(g.inputState || {}), run: true }; break;
      case 'c': g.inputState = { ...(g.inputState || {}), crouch: !(g.inputState || {}).crouch }; break;
      case ' ': g.inputState = { ...(g.inputState || {}), jump: true }; break;
      case 'e': g.interact(); break;
      case 'f': g.player.flashlightOn = !g.player.flashlightOn; g.audio.ui('hover'); break;
      case 'r': if (!g.player.dead) { g.startReload(); } break;
      case 'q': this.toggleQuickUse(); break;
      case 'tab': this.openModal('inventory'); e.preventDefault(); break;
      case 'm': this.openModal('map'); break;
      case 'j': this.openModal('quests'); break;
      case 'b': this.openModal('build'); break;
      case 'g': this.openModal('community'); break;
      case 'h': this.openModal('help'); break;
      case 'escape': this.openModal('pause'); break;
      case '1': case '2': case '3': case '4': case '5':
        this.useQuickSlot(parseInt(k, 10) - 1); break;
      default: break;
    }
    this.syncPaused();
  }

  onKeyUp(e) {
    const g = this.game;
    const k = e.key.toLowerCase();
    switch (k) {
      case 'w': case 'arrowup': g.inputState = { ...(g.inputState || {}), forward: false }; break;
      case 's': case 'arrowdown': g.inputState = { ...(g.inputState || {}), back: false }; break;
      case 'a': case 'arrowleft': g.inputState = { ...(g.inputState || {}), left: false }; break;
      case 'd': case 'arrowright': g.inputState = { ...(g.inputState || {}), right: false }; break;
      case 'shift': g.inputState = { ...(g.inputState || {}), run: false }; break;
      case ' ': g.inputState = { ...(g.inputState || {}), jump: false }; break;
    }
  }

  syncPaused() {
    this.paused = !!this.modal || this.dialogueOpen;
  }
  isPaused() { return this.paused || (this.game && this.game.player.dead); }

  // ------------------------------------------------------------------
  // HUD updates
  // ------------------------------------------------------------------
  onWorldReady(game) {
    this.game = game;
    this.buildCompass();
    $('hud').classList.remove('hidden');
    $('objective').classList.remove('hidden');
    this.setObjective();
    this.refreshQuickbar();
    $('vitals').classList.remove('hidden');
  }

  buildCompass() {
    const inner = $('compass-inner');
    if (!inner) return;
    inner.innerHTML = '';
    for (let deg = 0; deg < 360; deg += 15) {
      const x = (deg / 360) * 1680;
      const tick = el('div', 'compass-tick' + (deg % 45 === 0 ? ' major' : ''));
      tick.style.left = x + 'px';
      inner.appendChild(tick);
      if (deg % 45 === 0) {
        const labels = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
        const lab = el('div', 'compass-label', labels[deg]);
        lab.style.left = x + 'px';
        inner.appendChild(lab);
      }
    }
    this.compassMarkers = el('div', 'compass-markers');
    this.compassMarkers.style.position = 'absolute';
    this.compassMarkers.style.inset = '0';
    inner.appendChild(this.compassMarkers);
  }

  updateCompass(yaw) {
    const inner = $('compass-inner');
    if (!inner) return;
    const width = 420;
    const pxPerDeg = 1680 / 360;
    const heading = ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
    const offset = (heading / 360) * 1680 - width / 2;
    let x = -offset;
    // wrap
    x = ((x % 1680) + 1680) % 1680;
    inner.style.transform = `translateX(${width / 2 - 1680 * Math.floor(offset / 1680 + 1) + 0}px)`;
    // simpler: compute per-element
    inner.style.transform = '';
    for (const child of inner.children) {
      if (child === this.compassMarkers) continue;
      const base = parseFloat(child.dataset.base || 'NaN');
    }
    // Recompute from scratch for correctness & simplicity
    const items = inner.querySelectorAll('.compass-tick, .compass-label');
    items.forEach((node, i) => {
      const idx = Math.floor(i / 2);
      // reconstruct degree from original position: store once
      if (!node.dataset.deg) {
        const left = parseFloat(node.style.left);
        node.dataset.deg = String(left / pxPerDeg);
      }
      const deg = parseFloat(node.dataset.deg);
      let d = ((deg - heading + 540) % 360) - 180;
      node.style.left = (width / 2 + d * pxPerDeg) + 'px';
    });
    // markers: base camp + current quest destination
    if (this.compassMarkers) {
      this.compassMarkers.innerHTML = '';
      const g = this.game;
      const targets = [];
      if (g && g.baseCenter) targets.push({ x: g.baseCenter.x, z: g.baseCenter.z, label: '营地', color: '#c06a35' });
      const q = this.currentQuestTarget();
      if (q) targets.push({ x: q.x, z: q.z, label: q.short || '目标', color: '#e6c98c' });
      for (const t of targets) {
        const ang = Math.atan2(-(t.x - g.player.pos.x), -(t.z - g.player.pos.z));
        let deg = ((-ang * 180 / Math.PI) % 360 + 360) % 360;
        let d = ((deg - heading + 540) % 360) - 180;
        if (Math.abs(d) > 92) continue;
        const m = el('div', 'compass-marker', '◆');
        m.style.left = (width / 2 + d * pxPerDeg) + 'px';
        m.style.color = t.color;
        this.compassMarkers.appendChild(m);
      }
    }
  }

  currentQuestTarget() {
    const g = this.game;
    if (!g) return null;
    const stage = MAIN_QUEST.stages[g.quests.main.stage];
    if (stage) {
      for (const o of stage.objectives) {
        if (o.type === 'talk') {
          const a = (g.survivors || []).find(s => s.id === o.target);
          if (a) return { x: a.pos.x, z: a.pos.z, short: a.stats.name };
        }
        if (o.type === 'reach') return { x: o.x, z: o.z, short: '主线' };
        if (o.type === 'collect') {
          const site = this.lootSiteFor(o.item);
          if (site) return { x: site.x, z: site.z, short: '物资' };
        }
      }
    }
    return null;
  }

  lootSiteFor(itemId) {
    // rough hint: nearest site likely to hold it
    const g = this.game;
    const hints = {
      battery_radio: ['radio', 'school', 'police', 'depot'],
      map_hwy: ['checkpoint', 'police'],
      medkit: ['hospital', 'clinic', 'camp2'],
      recorder: ['dam', 'radio'],
      necklace: ['hospital', 'motel', 'camp2'],
      letter: ['motel', 'suburb', 'camp2'],
      photo: ['camp2', 'motel', 'suburb'],
    };
    const ids = hints[itemId];
    if (!ids) return null;
    for (const id of ids) {
      const s = SITES.find(x => x.id === id);
      if (s) return s;
    }
    return null;
  }

  buildQuickbar() {
    const qb = $('quickbar');
    if (!qb) return;
    qb.innerHTML = '';
    this.quickItems = ['bandage', 'water_bottle', 'canned_food', 'painkillers', 'flashlight'];
    this.quickItems.forEach((id, i) => {
      const slot = el('div', 'qslot');
      slot.dataset.item = id;
      slot.innerHTML = `<span class="num">${i + 1}</span><span class="ico">${itemIcon(id)}</span><span class="cnt"></span>`;
      qb.appendChild(slot);
    });
  }

  refreshQuickbar() {
    const g = this.game;
    const qb = $('quickbar');
    if (!qb || !g) return;
    qb.querySelectorAll('.qslot').forEach((slot) => {
      const id = slot.dataset.item;
      const count = g.countItem(id);
      slot.querySelector('.cnt').textContent = count > 0 ? count : '';
      slot.style.opacity = count > 0 ? '1' : '0.4';
    });
  }

  useQuickSlot(i) {
    const id = this.quickItems[i];
    if (!id) return;
    this.useItem(id);
  }

  toggleQuickUse() {
    // quick heal with best available
    const g = this.game;
    const p = g.player;
    if (p.bleeding > 0 && g.hasItem('bandage')) return this.useItem('bandage');
    if (p.health < 65 && g.hasItem('medkit')) return this.useItem('medkit');
    if (p.thirst < 40 && g.hasItem('clean_water')) return this.useItem('clean_water');
    if (p.thirst < 40 && g.hasItem('water_bottle')) return this.useItem('water_bottle');
    if (p.hunger < 40 && g.hasItem('canned_food')) return this.useItem('canned_food');
    if (p.infection > 10 && g.hasItem('antibiotics')) return this.useItem('antibiotics');
    this.toast('没有能马上用的东西', '', 'warn');
  }

  useItem(id) {
    const g = this.game;
    const item = ITEMS[id];
    if (!item) return;
    if (!g.hasItem(id)) { this.toast('没有这个物品', item.name, 'warn'); return; }
    if (item.type === 'weapon') {
      g.equip(id);
      this.toast('装备', item.name, 'loot');
      this.refreshQuickbar();
      return;
    }
    if (item.type === 'food' || item.type === 'drink') {
      g.removeItem(id, 1);
      const before = { h: g.player.health, t: g.player.thirst, f: g.player.hunger };
      g.player.feed(item.use || {});
      g.audio.pickup();
      const bits = [];
      if (item.use?.thirst) bits.push(`口渴 +${Math.round(((g.player.thirst - before.t)))}`);
      if (item.use?.hunger) bits.push(`饥饿 +${Math.round(g.player.hunger - before.f)}`);
      if (item.use?.health && item.use.health < 0) bits.push(`生命 ${item.use.health}`);
      this.toast('食用', `${item.name}${bits.length ? ' · ' + bits.join(' · ') : ''}`, item.use?.health < 0 ? 'warn' : 'loot');
      this.refreshQuickbar();
      g.checkQuestCollect();
      return;
    }
    if (item.type === 'med') {
      // timed use
      if (g.player.dead) return;
      const dur = item.time || 2;
      g.removeItem(id, 1);
      g.player.feed(item.use || {});
      if (item.stopsBleed) g.player.bleeding = 0;
      if (item.curesInfection) g.player.infection = Math.max(0, g.player.infection - 60);
      g.audio.pickup();
      this.toast('治疗', `${item.name}`, 'good');
      g.addSkillXp('medicine', 10);
      this.refreshQuickbar();
      return;
    }
    if (id === 'flashlight') {
      g.player.flashlightOn = !g.player.flashlightOn;
      this.toast(g.player.flashlightOn ? '手电筒打开' : '手电筒关闭', '', 'loot');
      return;
    }
    if (id === 'radio') {
      this.playRadio();
      return;
    }
  }

  playRadio() {
    const lines = [
      '……第十一车已出发。重复，第十一车已出发……',
      '……北岸。橙色信号弹。带上所有还活着的人……',
      '……（一段萨克斯风，然后被电流声吃掉）……',
      '……如果你听见了——请不要一个人来……',
    ];
    this.toast('收音机', lines[Math.floor(Math.random() * lines.length)], 'quest');
    this.game.audio.ui('confirm');
  }

  // ------------------------------------------------------------------
  setObjective() {
    const g = this.game;
    const stage = MAIN_QUEST.stages[g.quests.main.stage];
    const obj = $('objective');
    if (!obj || !stage) return;
    obj.querySelector('.obj-title').textContent = `主线 · ${stage.title}`;
    const o = stage.objectives[0];
    obj.querySelector('.obj-text').textContent = o ? o.text : '';
    obj.querySelector('.obj-sub').textContent = `第 ${g.day} 天 · ${formatHour(g.hour)}`;
  }

  onPlayerUpdate(p, game) {
    this.game = game;
    // bars
    setBar('health', p.health, p.maxHealth);
    setBar('stamina', p.stamina, 100);
    setBar('hunger', p.hunger, 100);
    setBar('thirst', p.thirst, 100);
    // chips
    const chips = [];
    if (p.bleeding > 0) chips.push(['bad', '出血']);
    if (p.infection > 0) chips.push(['bad', `感染 ${Math.round(p.infection)}%`]);
    if (p.fracture) chips.push(['bad', '骨折']);
    else if (p.sprainT > 0) chips.push(['warn', '扭伤']);
    if (p.hunger < 25) chips.push(['warn', '饥饿']);
    if (p.thirst < 25) chips.push(['warn', '脱水']);
    if (p.exhausted) chips.push(['warn', '力竭']);
    if (p.energy < 20) chips.push(['warn', '困倦']);
    if (game.env.weather.rain > 0.3) chips.push(['good', '雨']);
    if (p.flashlightOn) chips.push(['good', '手电']);
    const chipBox = $('status-chips');
    if (chipBox) {
      const sig = chips.map(c => c[1]).join('|');
      if (chipBox.dataset.sig !== sig) {
        chipBox.dataset.sig = sig;
        chipBox.innerHTML = chips.map(([c, t]) => `<div class="status-chip ${c}">${t}</div>`).join('');
      }
    }
    // damage overlay
    const overlay = $('damage-overlay');
    if (overlay) overlay.style.opacity = String(Math.min(1, p.hurtFlash * 1.3 + (p.health < 30 ? 0.15 : 0)));
    // compass
    this.updateCompass(p.yaw);
    // location
    const site = siteAt(p.pos.x, p.pos.z);
    const region = site ? site.id : 'wild';
    if (region !== this.lastRegion) {
      this.lastRegion = region;
      this.showLocation(site);
    }
    // objective occasionally refresh
    this._objT = (this._objT || 0) + 0.016;
    if (this._objT > 1) { this._objT = 0; this.setObjective(); }
    // weapon ammo
    const def = game.currentWeaponDef;
    if (def) {
      const wname = $('weapon-name');
      if (wname) wname.textContent = def.name;
      const ammo = $('weapon-ammo');
      if (ammo) {
        if (def.type === 'gun') {
          ammo.innerHTML = `${game.mag[game.equipped] ?? 0}<span class="reserve"> / ${game.countItem(def.ammo)}</span>`;
        } else ammo.textContent = '';
      }
      const mode = $('weapon-mode');
      if (mode) mode.textContent = def.type === 'melee' ? '近战' : '';
    }
    if (p.dead && !this._deathShown) { /* handled by game */ }
  }

  onInteraction(it, game) {
    const prompt = $('interact-prompt');
    if (!prompt) return;
    if (!it || this.modal || this.dialogueOpen) {
      prompt.classList.remove('visible');
      return;
    }
    let label = '', hint = '';
    if (it.type === 'loot') {
      label = it.site.label ? `搜刮 ${it.site.label}` : '搜刮';
      hint = kindLabel(it.site.kind);
    } else if (it.type === 'survivor') {
      label = it.survivor.hostile ? `面对 ${it.survivor.stats.name}` : `交谈 · ${it.survivor.stats.name}`;
      hint = it.survivor.stats.role;
    } else if (it.type === 'building') {
      label = `进入 ${it.building.name}`;
      hint = '门开着';
    } else if (it.type === 'base') {
      label = '营地';
      hint = 'E 管理 · B 建造';
    }
    prompt.querySelector('.label').textContent = label;
    prompt.querySelector('.hint').textContent = hint;
    prompt.classList.add('visible');
  }

  onSearchStart(dur) {
    const sp = $('search-progress');
    if (!sp) return;
    sp.classList.add('visible');
    sp.querySelector('.txt').textContent = '正在翻找…';
    sp.querySelector('.fill').style.width = '0%';
  }
  onSearchProgress(t) {
    const sp = $('search-progress');
    if (!sp) return;
    sp.querySelector('.fill').style.width = `${Math.min(100, t * 100)}%`;
  }
  onSearchEnd() {
    const sp = $('search-progress');
    if (sp) sp.classList.remove('visible');
  }
  onSearchResult(taken, site) {
    const pop = $('loot-popup');
    if (!pop) return;
    const box = el('div', 'loot-box');
    box.innerHTML = `<div class="loot-head">${site.label || kindLabel(site.kind)} · 搜刮结果</div>`;
    if (taken.length === 0) {
      const e = el('div', 'loot-empty', '空的。有人比你先到，或者从来没放过东西。');
      box.appendChild(e);
    } else {
      for (const t of taken) {
        const row = el('div', 'loot-line');
        row.innerHTML = `<span>${ITEMS[t.id]?.name || t.id}</span><span class="n">× ${t.count}</span>`;
        box.appendChild(row);
      }
    }
    pop.innerHTML = '';
    pop.appendChild(box);
    pop.classList.add('open');
    clearTimeout(this._lootT);
    this._lootT = setTimeout(() => pop.classList.remove('open'), 4200);
    this.refreshQuickbar();
  }

  onWeaponChange(id, def, mag) {
    const ammo = $('weapon-ammo');
    if (ammo && def.type === 'gun') ammo.innerHTML = `${mag ?? 0}<span class="reserve"> / ${this.game.countItem(def.ammo)}</span>`;
    const name = $('weapon-name');
    if (name) name.textContent = def.name;
  }
  onReload(t) {
    const rh = $('reload-hint');
    if (rh) { rh.textContent = '装填中…'; clearTimeout(this._rh); this._rh = setTimeout(() => rh.textContent = '', 900); }
  }
  onShot(recoil) {
    const c = $('crosshair');
    if (c) { c.style.transform = `translate(-50%, -50%) scale(${1 + recoil * 0.06})`; setTimeout(() => c.style.transform = 'translate(-50%, -50%)', 90); }
  }
  hitmarker(type) {
    const h = $('hitmarker');
    if (!h) return;
    h.className = 'active' + (type === 'head' ? ' head' : '');
    clearTimeout(this._hm);
    this._hm = setTimeout(() => h.className = '', 280);
  }
  onInventoryChange() { if (this.selectedTab === 'inventory') this.renderInventory(); this.refreshQuickbar(); }
  onTrustChange(id, v, delta) {
    if (this.modal && this.modal.name === 'community') this.renderCommunity();
  }
  onThreat(t, dist) {
    const ring = $('threat-ring');
    if (ring) ring.classList.toggle('alert', t > 0.55);
  }
  onSave() {}
  toast(title, body, kind = 'info') {
    const box = $('toasts');
    if (!box) return;
    const t = el('div', 'toast ' + (kind === 'bad' || kind === 'warn' ? 'bad' : kind === 'good' || kind === 'level' ? 'good' : ''));
    t.innerHTML = `${title ? `<div class="t-title">${title}</div>` : ''}<div class="t-body">${body}</div>`;
    box.appendChild(t);
    while (box.children.length > 4) box.removeChild(box.firstChild);
    setTimeout(() => { t.classList.add('fade'); setTimeout(() => t.remove(), 600); }, 3800);
  }
  showNote(note) {
    this.toast(note.title, note.text, 'quest');
  }
  showLocation(site) {
    const b = $('location-banner');
    if (!b) return;
    const name = site ? site.name : regionName(this.game.player.pos.x, this.game.player.pos.z);
    const en = site ? site.en : '';
    const desc = site ? site.desc : '（风从林子里过来，带着腐叶和湿土的气味。）';
    b.querySelector('.loc-name').textContent = name;
    b.querySelector('.loc-en').textContent = en;
    b.querySelector('.loc-desc').textContent = desc;
    b.classList.add('visible');
    clearTimeout(this._locT);
    this._locT = setTimeout(() => b.classList.remove('visible'), 6500);
  }
  showZone(building) {
    // simple zone entry feedback: toast with the lore description when building entered
    this.toast(building.name, '门轴吱呀一声。空气里有潮湿的木头味。', 'info');
  }
  showDeath(game) {
    const d = $('death-screen');
    if (!d) return;
    const cause = game.player.lastDamageCause;
    const lines = {
      bite: '你死于感染。体温在四十一度上停住了，然后什么都感觉不到了。',
      scratch: '一道不算深的抓伤。三天后开始发烧，烧到连自己的名字都忘了怎么写。',
      bleeding: '血一点点流干。最后你听见的是自己的心跳，然后连那个也没有了。',
      starvation: '饥饿是慢的。它先拿走你的力气，再拿走你的想法，最后拿走你。',
      dehydration: '水。你最后想的东西简单得像根钉子：水。',
      infection: '感染是从伤口里面往上爬的。到心脏的时候，你其实已经不在里面了。',
      fall: '你没看见脚下的空。世界翻了过来。',
      melee: '有人用很钝的东西打了你。可能是人。',
      default: '你死了。这在这片土地上不算新闻。',
    };
    d.querySelector('.death-sub').innerHTML = (lines[cause] || lines.default) +
      `<br><br>第 ${game.day} 天，${formatHour(game.hour)}。<br>你活了 ${Math.floor(game.timeSurvived / 60)} 分钟。`;
    d.querySelector('.death-stats').innerHTML = `击杀 ${game.kills} · 等级 ${game.level} · 社区 ${game.community.members.length} 人`;
    d.classList.add('open');
    this.paused = true;
  }

  // ------------------------------------------------------------------
  // Modals
  // ------------------------------------------------------------------
  openModal(name) {
    if (this.dialogueOpen) return;
    const layer = $('modal-layer');
    if (!layer) return;
    this.modal = { name };
    this.paused = true;
    layer.classList.add('open');
    layer.innerHTML = '';
    const panel = el('div', 'panel');
    panel.style.width = name === 'map' ? 'min(88vw, 900px)' : name === 'inventory' ? 'min(86vw, 940px)' : 'min(80vw, 760px)';
    layer.appendChild(panel);
    const tabs = [['inventory', '背包'], ['craft', '制作'], ['quests', '任务'], ['community', '社区'], ['map', '地图'], ['help', '帮助']];
    let head;
    if (name === 'pause') {
      this.renderPause(panel);
      return;
    }
    if (name === 'profession') {
      this.renderProfession(panel);
      return;
    }
    if (name === 'build') {
      this.closeModal(true);
      this.enterBuildMode();
      return;
    }
    panel.innerHTML = `
      <div class="panel-head">
        <div class="panel-title">${tabTitle(name)}<small>DEAD LIGHT</small></div>
        <button class="panel-close" data-close>×</button>
      </div>
      <div class="panel-body">
        <div class="tabs">${tabs.map(([t, l]) => `<button class="tab ${t === name ? 'active' : ''}" data-tab="${t}">${l}</button>`).join('')}</div>
        <div id="panel-content"></div>
      </div>`;
    panel.querySelector('[data-close]').onclick = () => this.closeModal();
    panel.querySelectorAll('[data-tab]').forEach(btn => btn.onclick = () => { this.closeModal(true); this.openModal(btn.dataset.tab); });
    const content = panel.querySelector('#panel-content');
    if (name === 'inventory') this.renderInventory(content);
    else if (name === 'craft') this.renderCraft(content);
    else if (name === 'quests') this.renderQuests(content);
    else if (name === 'community') this.renderCommunity(content);
    else if (name === 'map') this.renderMap(content);
    else if (name === 'help') this.renderHelp(content);
  }

  closeModal(keepPause = false) {
    const layer = $('modal-layer');
    if (layer) { layer.classList.remove('open'); layer.innerHTML = ''; }
    this.modal = null;
    if (!keepPause) this.paused = this.dialogueOpen;
    this.syncPaused();
  }

  renderPause(panel) {
    panel.innerHTML = `
      <div class="panel-head"><div class="panel-title">已暂停<small>DEAD LIGHT</small></div><button class="panel-close" data-close>×</button></div>
      <div class="panel-body">
        <div style="display:flex;flex-direction:column;gap:8px;max-width:320px;margin:0 auto 26px">
          <button class="btn primary" data-act="resume">继续</button>
          <button class="btn" data-act="save">保存进度</button>
          <button class="btn" data-act="help">操作说明</button>
          <button class="btn" data-act="quit">结束本次生存</button>
        </div>
        <div class="settings-row"><label>鼠标灵敏度</label><input type="range" id="set-sens" min="0.3" max="2.5" step="0.1" value="${this.game.settings?.sens ?? 1}"></div>
        <div class="settings-row"><label>音量</label><input type="range" id="set-vol" min="0" max="1" step="0.05" value="${this.game.audio.master?.gain.value ?? 0.65}" ${this.game.audio.enabled ? '' : 'disabled'}></div>
        <div class="settings-row"><label>视距（流式加载半径）</label><select id="set-view">
          <option value="3">近（性能）</option><option value="4" selected>中</option><option value="5">远（画面最好）</option><option value="6">极远（吃配置）</option>
        </select></div>
        <div style="font-size:11px;color:var(--paper-dark);margin-top:18px;letter-spacing:0.1em">存档保存在浏览器本地。换设备不会同步。</div>
      </div>`;
    panel.querySelector('[data-close]').onclick = () => this.closeModal();
    panel.querySelector('[data-act=resume]').onclick = () => this.closeModal();
    panel.querySelector('[data-act=save]').onclick = () => { this.game.save(); this.toast('已保存', '进度已写入本地。', 'good'); };
    panel.querySelector('[data-act=help]').onclick = () => { this.closeModal(true); this.openModal('help'); };
    panel.querySelector('[data-act=quit]').onclick = () => { location.reload(); };
    const sens = panel.querySelector('#set-sens');
    sens.oninput = () => { this.game.settings = { ...(this.game.settings || {}), sens: parseFloat(sens.value) }; };
    const vol = panel.querySelector('#set-vol');
    vol.oninput = () => { if (this.game.audio.master) this.game.audio.master.gain.value = parseFloat(vol.value); };
    const view = panel.querySelector('#set-view');
    view.value = String(this.game.viewCellsSetting || 4);
    view.onchange = () => { this.game.viewCellsSetting = parseInt(view.value, 10); this.game.applyViewDistance && this.game.applyViewDistance(); };
  }

  renderProfession(panel) {
    panel.innerHTML = `
      <div class="panel-head"><div class="panel-title">你以前是做什么的？<small>选择职业</small></div></div>
      <div class="panel-body">
        <p style="font-family:var(--serif);font-size:14px;color:var(--paper-dim);line-height:1.8;margin-bottom:18px">
          瘟疫爆发前，每个人都有一个身份。那不能救你，但它决定了你最先擅长什么。
        </p>
        <div class="prof-grid" id="prof-grid"></div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:22px">
          <span style="font-size:12px;color:var(--paper-dark)">这个名字会跟着你走到最后。</span>
          <button class="btn primary" id="prof-start">开始第 20 天</button>
        </div>
      </div>`;
    const grid = panel.querySelector('#prof-grid');
    let selected = 'none';
    for (const [id, p] of Object.entries(PROFESSIONS)) {
      const card = el('div', 'prof-card' + (id === selected ? ' selected' : ''));
      const bonus = Object.entries(p.bonus || {}).map(([s, v]) => `${SKILL_NAMES[s]?.name || s} +${v}`).join(' · ');
      card.innerHTML = `<div class="prof-name">${p.name}</div><div class="prof-desc">${p.desc}</div><div class="prof-bonus">${bonus || '没有额外天赋'}</div>`;
      card.onclick = () => {
        selected = id;
        grid.querySelectorAll('.prof-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        this.pendingProfession = id;
      };
      grid.appendChild(card);
    }
    panel.querySelector('#prof-start').onclick = () => {
      this.game.startNewGame(this.pendingProfession || 'none');
      this.closeModal();
    };
  }

  renderInventory(container) {
    const g = this.game;
    if (!container) {
      const pc = document.querySelector('#panel-content');
      if (!pc) return;
      container = pc;
    }
    if (!g) return;
    const cats = { food: '食物与饮水', med: '医疗', ammo: '弹药', weapon: '武器', mat: '材料', tool: '工具', barter: '交易品', quest: '任务物品' };
    let html = `<div style="display:flex;gap:24px;align-items:flex-start">
      <div style="flex:1;min-width:0" id="inv-list"></div>
      <div style="width:240px;flex:none" id="inv-side"></div>
    </div>`;
    container.innerHTML = html;
    const list = container.querySelector('#inv-list');
    const side = container.querySelector('#inv-side');
    const entries = Object.entries(g.inventory).filter(([, n]) => n > 0);
    if (!entries.length) {
      list.innerHTML = `<div style="font-family:var(--serif);color:var(--paper-dark);padding:30px 0">你的背包是空的。去搜刮点什么。</div>`;
    } else {
      // sort by type
      entries.sort((a, b) => {
        const ta = ITEMS[a[0]]?.type || 'z', tb = ITEMS[b[0]]?.type || 'z';
        return ta.localeCompare(tb);
      });
      for (const [id, n] of entries) {
        const item = ITEMS[id];
        if (!item) continue;
        const card = el('div', 'item-card');
        card.dataset.id = id;
        card.innerHTML = `<div class="ic-rarity rarity-${item.rarity || 'common'}"></div>
          <div class="ic-name">${item.name}${g.equipped === id ? ' <span style="color:var(--rust-bright);font-size:10px;letter-spacing:0.1em">装备中</span>' : ''}</div>
          <div class="ic-count">× ${n}</div>
          <div class="ic-meta">${cats[item.type] || item.type} · ${item.weight ? item.weight.toFixed(1) + 'kg' : ''}</div>
          <div class="ic-desc">${item.desc || ''}</div>`;
        card.onclick = () => {
          list.querySelectorAll('.item-card').forEach(c => c.classList.remove('selected'));
          card.classList.add('selected');
          this.renderItemSide(side, id, item, g);
        };
        list.appendChild(card);
      }
    }
    // side: character panel
    side.innerHTML = `
      <div style="border:1px solid var(--line);padding:14px;margin-top:2px">
        <div style="font-size:10px;letter-spacing:0.2em;color:var(--paper-dark);text-transform:uppercase;margin-bottom:10px">状态</div>
        <div style="font-size:13px;color:var(--bone);margin-bottom:4px">等级 ${g.level} · 经验 ${g.xp}</div>
        <div style="font-size:11px;color:var(--paper-dim);margin-bottom:12px">${PROFESSIONS[g.profession]?.name || '幸存者'}</div>
        <div style="font-size:10px;letter-spacing:0.2em;color:var(--paper-dark);text-transform:uppercase;margin-bottom:8px">技能</div>
        ${Object.entries(g.skills).map(([s, lv]) => {
          const need = 80 + lv * 40;
          const xp = g.skillXp[s] || 0;
          return `<div style="margin-bottom:7px">
            <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--paper)"><span>${SKILL_NAMES[s]?.name}</span><span style="color:var(--paper-dark)">Lv.${lv}</span></div>
            <div style="height:2px;background:rgba(0,0,0,0.5);margin-top:3px"><div style="height:100%;width:${Math.min(100, xp / need * 100)}%;background:var(--rust)"></div></div>
          </div>`;
        }).join('')}
      </div>`;
    this.refreshQuickbar();
  }

  renderItemSide(side, id, item, g) {
    side.querySelector('.item-actions')?.remove();
    const box = el('div', 'item-actions');
    box.style.cssText = 'border:1px solid var(--line);padding:12px;margin-top:8px';
    const useable = ['food', 'drink', 'med'].includes(item.type) || id === 'flashlight' || id === 'radio';
    const equipable = item.type === 'weapon' && WEAPONS[item.weapon];
    box.innerHTML = `<div style="font-family:var(--serif);font-size:13px;color:var(--paper-dim);line-height:1.6;margin-bottom:10px">${item.desc || ''}</div>
      ${useable ? `<button class="btn btn-sm" data-use>${item.type === 'med' ? '治疗' : item.type === 'weapon' ? '装备' : '使用'}</button>` : ''}
      ${equipable ? `<button class="btn btn-sm" data-equip>装备</button>` : ''}
      ${item.type === 'mat' ? `<div style="font-size:11px;color:var(--paper-dark)">用于制作与建造</div>` : ''}`;
    side.appendChild(box);
    box.querySelector('[data-use]')?.addEventListener('click', () => { this.useItem(id); });
    box.querySelector('[data-equip]')?.addEventListener('click', () => { g.equip(item.weapon); this.toast('装备', item.name, 'loot'); });
  }

  renderCraft(container) {
    const g = this.game;
    const pc = container || document.querySelector('#panel-content');
    pc.innerHTML = '';
    const cats = [['全部', null], ['生存', 'survival'], ['医疗', 'medicine'], ['枪械', 'gunsmith'], ['建造', 'building']];
    const tabRow = el('div', 'tabs');
    let active = this.craftFilter || null;
    cats.forEach(([label, f]) => {
      const b = el('button', 'tab' + (active === f ? ' active' : ''), label);
      b.onclick = () => { this.craftFilter = f; this.closeModal(true); this.openModal('craft'); };
      tabRow.appendChild(b);
    });
    pc.appendChild(tabRow);
    for (const r of RECIPES) {
      if (active && r.skill !== active && !(active === 'building' && r.build)) continue;
      const can = g.canCraft(r);
      const row = el('div', 'recipe-row' + (can.ok ? '' : ' locked'));
      const outName = r.out ? ITEMS[r.out.id]?.name : r.build ? BUILDABLES[r.build]?.name : '—';
      const cost = Object.entries(r.in).map(([id, n]) => {
        const have = g.countItem(id);
        return `<span class="${have < n ? 'lack' : ''}">${ITEMS[id]?.name || id} ${have}/${n}</span>`;
      }).join(' · ');
      row.innerHTML = `
        <div class="recipe-info">
          <div class="recipe-name">${outName}${r.out ? ` ×${r.out.n}` : ''}<span class="tag">${SKILL_NAMES[r.skill]?.name || r.skill} ${r.level}${r.station ? ' · ' + (r.station === 'campfire' ? '营火' : '工作台') : ''}</span></div>
          <div class="recipe-cost">${cost}</div>
          <div class="recipe-desc">${r.desc || ''}</div>
        </div>
        <button class="btn btn-sm" ${can.ok ? '' : 'disabled'}>制作</button>`;
      const btn = row.querySelector('button');
      btn.onclick = () => { g.craft(r.id); this.closeModal(true); this.openModal('craft'); };
      pc.appendChild(row);
    }
    if (!pc.children.length || pc.children.length === 1) pc.innerHTML = '<div style="color:var(--paper-dark);font-family:var(--serif)">这里没有你能做的东西。</div>';
  }

  renderQuests(container) {
    const g = this.game;
    const pc = container || document.querySelector('#panel-content');
    let html = '';
    // main
    const mainStage = MAIN_QUEST.stages[g.quests.main.stage];
    html += `<div class="quest-entry main">
      <div class="quest-title">${MAIN_QUEST.title} <span style="font-size:11px;color:var(--rust-bright);letter-spacing:0.1em">主线</span></div>
      <div class="quest-desc">${MAIN_QUEST.desc}</div>
      ${mainStage ? `<div style="margin-top:10px"><div style="font-size:12px;color:var(--bone)">${mainStage.title}</div><div class="quest-desc">${mainStage.desc}</div>
        ${mainStage.objectives.map(o => questObjectiveHTML(o, g)).join('')}</div>` : ''}
    </div>`;
    // side
    const accepted = Object.entries(g.quests.side);
    if (!accepted.length) {
      html += `<div style="margin-top:26px;font-family:var(--serif);color:var(--paper-dark);font-size:13px">还没有接受任何委托。人们只会在足够信任你的时候，说出他们真正想要的东西。</div>`;
    }
    for (const [id, st] of accepted) {
      const q = SIDE_QUESTS[id];
      if (!q) continue;
      const stage = q.stages[st.stage];
      html += `<div class="quest-entry ${st.done ? 'done' : ''}">
        <div class="quest-title">${q.title} <span style="font-size:11px;color:var(--paper-dark);letter-spacing:0.1em">${q.giver ? SURVIVOR_STATS[q.giver]?.name : ''}</span></div>
        <div class="quest-desc">${q.desc}</div>
        ${stage && !st.done ? `<div style="margin-top:8px;font-size:12px;color:var(--bone)">${stage.objectives.map(o => questObjectiveHTML(o, g)).join('')}</div>` : '<div style="margin-top:6px;font-size:12px;color:var(--paper-dark)">已完成。</div>'}
      </div>`;
    }
    pc.innerHTML = html;
  }

  renderCommunity(container) {
    const g = this.game;
    const pc = container || document.querySelector('#panel-content');
    const c = g.community;
    const avgTrust = c.members.reduce((s, id) => s + g.trustFor(id), 0) / Math.max(1, c.members.length);
    let html = `<div class="comm-stats">
      <div class="comm-stat"><div class="v">${c.members.length}</div><div class="l">成员</div></div>
      <div class="comm-stat"><div class="v">${Math.round(c.defense)}</div><div class="l">防御</div></div>
      <div class="comm-stat"><div class="v">${Math.round(c.morale)}</div><div class="l">士气</div></div>
      <div class="comm-stat"><div class="v">${Math.round(avgTrust)}</div><div class="l">平均信任</div></div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <div style="font-size:12px;letter-spacing:0.2em;color:var(--paper-dark);text-transform:uppercase">成员</div>
      <button class="btn btn-sm" id="rename-comm">改名营地</button>
    </div>`;
    for (const id of c.members) {
      const s = SURVIVOR_STATS[id];
      if (!s) continue;
      const trust = g.trustFor(id);
      const label = trust > 70 ? '忠诚' : trust > 45 ? '信任' : trust > 25 ? '观察' : '动摇';
      html += `<div class="member-row">
        <div class="member-avatar">${s.name[0]}</div>
        <div class="member-info">
          <div class="member-name">${s.name} <span style="font-size:10px;color:var(--paper-dark);letter-spacing:0.1em">${label}</span></div>
          <div class="member-role">${s.role}</div>
        </div>
        <div>
          <div class="trust-meter"><div class="f" style="width:${trust}%"></div></div>
          <div class="trust-label">信任 ${Math.round(trust)}</div>
        </div>
      </div>`;
    }
    // structures
    html += `<div style="margin-top:22px;font-size:12px;letter-spacing:0.2em;color:var(--paper-dark);text-transform:uppercase;margin-bottom:10px">营地设施（${c.structures.length}）</div>`;
    if (!c.structures.length) html += `<div style="font-family:var(--serif);color:var(--paper-dark);font-size:13px">只有一圈木桩。按 B 打开建造菜单。</div>`;
    const counts = {};
    for (const s of c.structures) counts[s.type] = (counts[s.type] || 0) + 1;
    for (const [type, n] of Object.entries(counts)) {
      html += `<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--line);font-size:13px"><span>${BUILDABLES[type]?.name || type}</span><span style="color:var(--paper-dark)">× ${n}</span></div>`;
    }
    // unlocks
    html += `<div style="margin-top:22px;font-size:12px;letter-spacing:0.2em;color:var(--paper-dark);text-transform:uppercase;margin-bottom:10px">建造技术</div><div style="display:flex;flex-wrap:wrap;gap:6px">`;
    for (const type of BUILD_ORDER) {
      const unlocked = c.unlocked.includes(type);
      html += `<span style="border:1px solid var(--line);padding:4px 10px;font-size:11px;color:${unlocked ? 'var(--paper)' : 'var(--paper-dark)'};opacity:${unlocked ? 1 : 0.4}">${BUILDABLES[type].name}</span>`;
    }
    html += `</div>`;
    // supply
    html += `<div style="margin-top:22px;display:flex;gap:22px;font-size:13px;color:var(--paper-dim)">
      <span>食物 ${Math.round(c.food)}</span><span>净水 ${Math.round(c.water)}</span><span>药品 ${Math.round(c.medicine)}</span><span>钢材 ${Math.round(c.steel)}</span>
    </div>`;
    pc.innerHTML = html;
    pc.querySelector('#rename-comm')?.addEventListener('click', () => {
      const name = prompt('给营地起个名字：', c.name);
      if (name) { c.name = name.slice(0, 12); this.renderCommunity(); }
    });
  }

  renderMap(container) {
    const g = this.game;
    const pc = container || document.querySelector('#panel-content');
    pc.innerHTML = `<div class="map-wrap"><canvas id="map-canvas" width="900" height="900"></canvas></div>
      <div class="map-legend">
        <span class="lg"><span class="dot" style="background:#c06a35"></span>你</span>
        <span class="lg"><span class="dot" style="background:#6f8a4a"></span>营地</span>
        <span class="lg"><span class="dot" style="background:#d9cfb8"></span>地点</span>
        <span class="lg"><span class="dot" style="background:#a83226"></span>危险</span>
        <span class="lg"><span class="dot" style="background:#e6c98c"></span>当前目标</span>
      </div>`;
    this.drawMap();
  }

  drawMap() {
    const g = this.game;
    const cv = document.getElementById('map-canvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const scale = W / WORLD.size;
    const wx = (x) => (x + WORLD.half) * scale;
    const wz = (z) => (z + WORLD.half) * scale;
    // paper base
    ctx.fillStyle = '#cfc3a4';
    ctx.fillRect(0, 0, W, H);
    // terrain shading via sampled noise (cache once)
    if (!this._mapCache) {
      const img = ctx.createImageData(W, H);
      const d = img.data;
      for (let y = 0; y < H; y += 2) {
        for (let x = 0; x < W; x += 2) {
          const gx = (x / W) * WORLD.size - WORLD.half;
          const gz = (y / H) * WORLD.size - WORLD.half;
          const h = g.heightAt ? g.heightAt(gx, gz) : 0;
          const s = siteAt(gx, gz);
          let c = [200, 188, 156];
          if (s) c = s.type === 'lake' ? [150, 165, 160] : s.type === 'urban' ? [180, 168, 148] : [190, 176, 146];
          for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
            const i = ((y + dy) * W + (x + dx)) * 4;
            d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
          }
        }
      }
      ctx.putImageData(img, 0, 0);
      this._mapCache = true;
    }
    // grid + rivers drawn by world data (re-draw each time keeps it cheap)
    ctx.strokeStyle = 'rgba(90,80,60,0.25)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 10; i++) {
      ctx.beginPath(); ctx.moveTo(i * W / 10, 0); ctx.lineTo(i * W / 10, H); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * H / 10); ctx.lineTo(W, i * H / 10); ctx.stroke();
    }
    // roads from world layout (duplicated lightweight here)
    const roads = window.__ROADS_FOR_MAP || [];
    ctx.strokeStyle = 'rgba(80,70,52,0.55)';
    for (const r of roads) {
      ctx.lineWidth = r.width * scale * 0.8;
      ctx.beginPath();
      r.pts.forEach(([x, z], i) => { i ? ctx.lineTo(wx(x), wz(z)) : ctx.moveTo(wx(x), wz(z)); });
      ctx.stroke();
    }
    // sites
    for (const s of SITES) {
      const x = wx(s.x), y = wz(s.z);
      ctx.beginPath(); ctx.arc(x, y, 6, 0, 7);
      ctx.fillStyle = s.type === 'base' ? '#6f8a4a' : s.type === 'raider' ? '#8a3a2a' : '#7a6a4e';
      ctx.fill();
      ctx.font = '600 20px "Noto Serif SC", serif';
      ctx.fillStyle = '#3a3226';
      ctx.textAlign = 'center';
      ctx.fillText(s.name, x, y - 12);
    }
    // player
    if (g && g.player) {
      const x = wx(g.player.pos.x), y = wz(g.player.pos.z);
      const yaw = g.player.yaw;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-yaw + Math.PI);
      ctx.fillStyle = '#c06a35';
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(6, 8); ctx.lineTo(-6, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  renderHelp(container) {
    const pc = container || document.querySelector('#panel-content');
    const keys = [
      ['W A S D', '移动'], ['Shift', '冲刺（消耗体力）'], ['C', '蹲伏'],
      ['Space', '跳跃'], ['E', '互动/搜刮/交谈'], ['F', '手电筒'],
      ['左键', '攻击/射击'], ['右键', '瞄准'], ['R', '装填'],
      ['1-5', '快捷物品'], ['Q', '快速治疗'], ['Tab', '背包'],
      ['M', '地图'], ['J', '任务日志'], ['B', '建造菜单'], ['G', '社区管理'],
      ['Esc', '暂停'],
    ];
    pc.innerHTML = `<div class="help-grid">${keys.map(([k, d]) => `<div class="help-row"><span class="k">${k}</span><span class="d">${d}</span></div>`).join('')}</div>
      <div style="margin-top:22px;font-family:var(--serif);font-size:13px;color:var(--paper-dim);line-height:1.9">
        <b style="color:var(--bone)">生还提示</b><br>
        · 声音会引来东西。开枪之前想想还有没有别的办法。<br>
        · 丧尸聚在一起的时候，别硬冲。绕开，或者制造声音把它们引走。<br>
        · 你的幸存者同伴会记住你的选择。信任低到一定程度，他们会在背后做决定。<br>
        · 饿了就吃，渴了就喝。感染必须用抗生素压下去，否则只会更糟。<br>
        · 营地的墙、菜地、集雨器都能让活着的日子多一点。<br>
      </div>`;
  }

  // ------------------------------------------------------------------
  // Build mode
  // ------------------------------------------------------------------
  enterBuildMode() {
    const g = this.game;
    this.closeModal(true);
    this.paused = false;
    this.buildMode = true;
    this.buildType = null;
    const hud = $('build-hud');
    if (!hud) return;
    hud.classList.add('open');
    hud.innerHTML = `<div class="bh-list">${BUILD_ORDER.map((t, i) => {
      const recipe = RECIPES.find(r => r.build === t);
      const unlocked = g.community.unlocked.includes(t);
      return `<div class="bh-item ${unlocked ? '' : 'locked'}" data-bt="${t}"><span class="ic">${buildIcon(t)}</span>${BUILDABLES[t].name}</div>`;
    }).join('')}</div><div class="bh-help">选择 鼠标放位置 · 左键建造 · R 旋转 · Esc 退出</div>`;
    hud.querySelectorAll('[data-bt]').forEach(item => {
      item.onclick = () => {
        this.buildType = item.dataset.bt;
        hud.querySelectorAll('.bh-item').forEach(x => x.classList.remove('active'));
        item.classList.add('active');
        this.createGhost();
      };
    });
    this.ghostRot = 0;
    this._buildInput = (e) => this.onBuildMouse(e);
    this._buildKey = (e) => { if (e.key.toLowerCase() === 'escape') this.exitBuildMode(); };
    window.addEventListener('mousedown', this._buildInput);
    window.addEventListener('keydown', this._buildKey);
  }

  exitBuildMode() {
    this.buildMode = false;
    this.buildType = null;
    const hud = $('build-hud');
    if (hud) hud.classList.remove('open');
    if (this.ghost) { this.game.scene.remove(this.ghost); this.ghost = null; }
    window.removeEventListener('mousedown', this._buildInput);
    window.removeEventListener('keydown', this._buildKey);
  }

  createGhost() {
    const g = this.game;
    if (this.ghost) g.scene.remove(this.ghost);
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x7ad06a, transparent: true, opacity: 0.35, wireframe: false });
    const st = BUILDABLES[this.buildType];
    const geo = new THREE.BoxGeometry(st.w, st.h, st.d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = st.h / 2;
    group.add(mesh);
    g.scene.add(group);
    this.ghost = group;
  }

  onBuildMouse(e) {
    if (!this.buildMode) return;
    if (e.button === 2) { e.preventDefault(); this.exitBuildMode(); return; }
    if (e.button !== 0) return;
    const g = this.game;
    const it = g.interaction;
    // only allow building near base
    const baseDist = Math.hypot(g.player.pos.x - g.baseCenter.x, g.player.pos.z - g.baseCenter.z);
    if (baseDist > 42) { this.toast('太远了', '只能在营地里建造。', 'warn'); return; }
    if (!this.buildType) { this.toast('先选一个东西', '', 'warn'); return; }
    const ok = g.build(this.buildType, g.player.pos.x + Math.sin(g.player.yaw) * 4, g.player.pos.z + Math.cos(g.player.yaw) * 4, this.ghostRot || 0);
    if (ok) { this.toast('完成', BUILDABLES[this.buildType].name, 'good'); }
  }

  onBuildUpdate() {
    if (!this.buildMode) return;
    const g = this.game;
    if (this.ghost) {
      this.ghost.position.set(g.player.pos.x + Math.sin(g.player.yaw) * 4, g.player.pos.y, g.player.pos.z + Math.cos(g.player.yaw) * 4);
      this.ghost.rotation.y = this.ghostRot || 0;
      const baseDist = Math.hypot(g.player.pos.x - g.baseCenter.x, g.player.pos.z - g.baseCenter.z);
      this.ghost.children[0].material.color.set(baseDist > 42 ? 0xd05a4a : 0x7ad06a);
    }
  }

  // ------------------------------------------------------------------
  // Dialogue
  // ------------------------------------------------------------------
  showDialogue(survivor, key, game) {
    this.dialogueOpen = true;
    this.paused = true;
    this.currentSurvivor = survivor;
    this.currentDialogue = typeof key === 'object' ? { bark: key.bark, speaker: key.speaker } : DIALOGUES[key];
    this.dlgKey = key;
    this.dlgNode = this.currentDialogue;
    this.dlgLineIdx = 0;
    this.dlgTyping = 0;
    const panel = $('dialogue-panel');
    panel.classList.add('open');
    panel.innerHTML = `
      <div class="dlg-box">
        <div class="dlg-speaker"><span class="dlg-name" id="dlg-name"></span><span class="dlg-role" id="dlg-role"></span></div>
        <div class="dlg-text" id="dlg-text"></div>
        <div class="dlg-options" id="dlg-options"></div>
        <div class="dlg-advance" id="dlg-advance">空格 / 点击继续 · Esc 离开</div>
      </div>`;
    panel.querySelector('.dlg-box').onclick = (e) => { if (!e.target.closest('.dlg-option')) this.advanceDialogue(); };
    this.renderDialogue();
  }

  speakerInfo(id) {
    const s = SURVIVOR_STATS[id] || { name: id, role: '' };
    return s;
  }

  renderDialogue() {
    const nameEl = $('dlg-name'), roleEl = $('dlg-role');
    const node = this.dlgNode;
    const spk = this.currentSurvivor?.id || node.speaker || 'shen';
    const info = this.speakerInfo(spk);
    nameEl.textContent = info.name;
    roleEl.textContent = info.role || '';
    const lines = node.bark || node.lines || [];
    const line = lines[this.dlgLineIdx] || '';
    const textEl = $('dlg-text');
    textEl.innerHTML = '<span class="cursor"></span>';
    textEl.dataset.n = '0';
    this.dlgTyping = 0;
    this._typeLine = line;
    this._typeStart = performance.now();
    this._optsShown = false;
    const opts = $('dlg-options');
    opts.innerHTML = '';
    const showOptions = () => {
      const adv = document.getElementById('dlg-advance');
      if (!node.options) { if (adv) adv.style.display = 'block'; return; }
      if (adv) adv.style.display = 'none';
      opts.innerHTML = '';
      node.options.forEach((o, i) => {
        const b = el('button', 'dlg-option', `<span class="num">${i + 1}</span>${o.text}`);
        b.onclick = (e) => { e.stopPropagation(); this.chooseOption(i); };
        opts.appendChild(b);
      });
    };
    this._showOptions = showOptions;
  }

  updateTypewriter() {
    if (!this.dialogueOpen || !this._typeLine) return;
    const textEl = $('dlg-text');
    if (!textEl) return;
    const elapsed = (performance.now() - this._typeStart) / 1000;
    const n = Math.min(this._typeLine.length, Math.floor(elapsed * 38));
    if (textEl.dataset.n !== String(n)) {
      textEl.dataset.n = n;
      textEl.innerHTML = this._typeLine.slice(0, n) + (n < this._typeLine.length ? '<span class="cursor"></span>' : '');
    }
    if (n >= this._typeLine.length && !this._optsShown) {
      this._optsShown = true;
      this._showOptions && this._showOptions();
    }
  }

  advanceDialogue() {
    const node = this.dlgNode;
    if (!node) return;
    const lines = node.bark || node.lines || [];
    const textEl = $('dlg-text');
    // if typing, finish instantly
    if (this._typeLine && textEl && textEl.dataset.n && parseInt(textEl.dataset.n) < this._typeLine.length) {
      textEl.innerHTML = this._typeLine;
      textEl.dataset.n = this._typeLine.length;
      this._optsShown = true;
      this._showOptions && this._showOptions();
      return;
    }
    if (this.dlgLineIdx < lines.length - 1) {
      this.dlgLineIdx++;
      this._optsShown = false;
      this.renderDialogue();
      return;
    }
    // end of lines: if there are options, do nothing until clicked; else close
    if (!node.options) this.closeDialogue();
    else this._showOptions && this._showOptions();
  }

  chooseOption(i) {
    const node = this.dlgNode;
    if (!node || !node.options) return;
    const opt = node.options[i];
    if (!opt) return;
    const g = this.game;
    // apply effects
    if (opt.effects) {
      const e = opt.effects;
      if (e.trust) for (const [id, v] of Object.entries(e.trust)) g.changeTrust(id, v);
      if (e.acceptQuest) g.acceptQuest(e.acceptQuest);
      if (e.advanceMain) g.advanceMain(e.advanceMain);
      if (e.thirst) g.player.thirst = clamp(g.player.thirst + e.thirst, 0, 100);
      if (e.morale) g.player.morale = clamp((g.player.morale || 0) + e.morale, 0, 100);
      if (e.flag) g.quests.main.flags[e.flag] = true;
      if (e.giveItem) g.addItem(e.giveItem, 1);
    }
    if (opt.action) this.handleDialogueAction(opt.action);
    if (opt.next === null) { this.closeDialogue(); return; }
    if (opt.next && DIALOGUES[opt.next]) {
      this.dlgNode = DIALOGUES[opt.next];
      this.dlgLineIdx = 0;
      this._optsShown = false;
      this.renderDialogue();
      return;
    }
    this.closeDialogue();
  }

  handleDialogueAction(action) {
    const g = this.game;
    switch (action.type) {
      case 'trade': this.closeDialogue(true); this.openTrade(action.npc); break;
      case 'hostile': {
        this.closeDialogue();
        // turn raiders hostile
        for (const s of g.survivors) if (s.hostile) s.aggro = true;
        g.toast('交火', '拾荒者拔出了刀。', 'bad');
        break;
      }
      case 'ambush': {
        this.closeDialogue();
        g.player.stamina = 0;
        g.toast('逃跑', '你转身就跑，背后传来咒骂声。', 'warn');
        break;
      }
      case 'intimidate': {
        const trust = g.trustFor('scrapper');
        if (trust > 12) { g.toast('他们让开了', '你走出营地时，没人回头。', 'good'); this.closeDialogue(); }
        else { g.toast('谈判失败', '“……你吓不到我们。”', 'bad'); this.closeDialogue(); for (const s of g.survivors) if (s.hostile) s.aggro = true; }
        break;
      }
      case 'startTutorial': g.tutorialStep = 1; this.closeDialogue(); this.toast('提示', '去看看墙（营地的木栅栏），修一修它。', 'info'); break;
      default: this.closeDialogue();
    }
  }

  closeDialogue(keepPause = false) {
    this.dialogueOpen = false;
    const panel = $('dialogue-panel');
    if (panel) panel.classList.remove('open');
    this.paused = keepPause ? true : false;
    this.currentSurvivor = null;
    this.syncPaused();
  }

  pickDialogueOption(i) {
    document.querySelectorAll('.dlg-option')[i]?.click();
  }

  // ------------------------------------------------------------------
  // Trade
  // ------------------------------------------------------------------
  openTrade(npc) {
    this.tradeNpc = npc;
    this.tradeOpen = true;
    const layer = $('modal-layer');
    layer.classList.add('open');
    layer.innerHTML = '';
    const panel = el('div', 'panel');
    panel.style.width = 'min(86vw, 880px)';
    layer.appendChild(panel);
    panel.innerHTML = `
      <div class="panel-head"><div class="panel-title">以物易物 · ${this.speakerInfo(npc).name}<small>用子弹和罐头讨价还价</small></div><button class="panel-close" data-close>×</button></div>
      <div class="panel-body" id="trade-body"></div>`;
    panel.querySelector('[data-close]').onclick = () => this.closeTrade();
    this.renderTrade();
  }

  renderTrade() {
    const g = this.game;
    const body = document.querySelector('#trade-body');
    if (!body) return;
    const stock = this.tradeStock || (this.tradeStock = buildTradeStock(this.tradeNpc));
    const myItems = Object.entries(g.inventory).filter(([id, n]) => n > 0 && ITEMS[id] && !['quest'].includes(ITEMS[id].type)).slice(0, 14);
    body.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 300px 1fr;gap:18px">
        <div>
          <div style="font-size:10px;letter-spacing:0.2em;color:var(--paper-dark);text-transform:uppercase;margin-bottom:10px">他卖的</div>
          <div id="trade-theirs"></div>
        </div>
        <div style="text-align:center;padding-top:20px">
          <div style="font-family:var(--serif);color:var(--paper-dim);font-size:13px;line-height:1.8">"价钱就是这样。不买没关系，走的时候别碰我的秤。"</div>
          <div style="margin-top:16px;font-size:12px;color:var(--paper-dark)">你有：${Object.entries(g.inventory).filter(([id]) => ITEMS[id]?.type === 'barter' || ITEMS[id]?.type === 'ammo').map(([id, n]) => `${ITEMS[id].name}×${n}`).join(' · ') || '— '}</div>
        </div>
        <div>
          <div style="font-size:10px;letter-spacing:0.2em;color:var(--paper-dark);text-transform:uppercase;margin-bottom:10px">你的东西（卖掉）</div>
          <div id="trade-mine"></div>
        </div>
      </div>`;
    const theirs = body.querySelector('#trade-theirs');
    for (const s of stock) {
      const item = ITEMS[s.id];
      const price = s.price;
      const canAfford = canPay(g, price);
      const row = el('div', 'recipe-row' + (canAfford ? '' : ' locked'));
      row.innerHTML = `<div class="recipe-info"><div class="recipe-name">${item.name} ×${s.count}</div>
        <div class="recipe-cost">${priceNM(price)}</div></div><button class="btn btn-sm" ${canAfford ? '' : 'disabled'}>买</button>`;
      row.querySelector('button').onclick = () => {
        if (!canAfford) return;
        pay(g, price);
        g.addItem(s.id, s.count);
        g.audio.pickup();
        s.sold = (s.sold || 0) + 1;
        if (s.sold >= 2) this.tradeStock = this.tradeStock.filter(x => x !== s);
        this.renderTrade();
      };
      theirs.appendChild(row);
    }
    const mine = body.querySelector('#trade-mine');
    for (const [id, n] of myItems) {
      const item = ITEMS[id];
      const value = Math.floor((item.value || 1) * 0.6);
      const row = el('div', 'recipe-row');
      row.innerHTML = `<div class="recipe-info"><div class="recipe-name">${item.name} ×1</div>
        <div class="recipe-cost">能换 ${value} 点</div></div><button class="btn btn-sm">卖</button>`;
      row.querySelector('button').onclick = () => {
        if (!g.removeItem(id, 1)) return;
        g.inventory.barter_bux = (g.inventory.barter_bux || 0) + value;
        // represent barter currency as ammo-like abstract value via cigarette items
        g.addItem('cigarettes', Math.max(1, Math.floor(value / 12)));
        this.renderTrade();
      };
      mine.appendChild(row);
    }
  }

  closeTrade() {
    this.tradeOpen = false;
    this.closeModal();
    this.dialogueOpen = false;
    this.paused = false;
  }

  // ------------------------------------------------------------------
  // misc
  // ------------------------------------------------------------------
  mainQuestReady(stage) {
    this.toast('目标达成', stage.title + ' —— 回去告诉该知道的人。', 'quest');
  }
}

function setBar(id, v, max) {
  const fill = document.querySelector(`#vitals [data-vital="${id}"] .vital-fill`);
  if (!fill) return;
  fill.style.width = `${clamp(v / max * 100, 0, 100)}%`;
  const num = document.querySelector(`#vitals [data-vital="${id}"] .vital-num`);
  if (num) num.textContent = Math.round(v);
}
function formatHour(h) {
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
function tabTitle(name) {
  return { inventory: '背包', craft: '制作', quests: '任务日志', community: '社区', map: '地图', help: '生存手册' }[name] || name;
}
function kindLabel(kind) {
  return {
    desk: '抽屉', fridge: '冰箱', bedside: '床头柜', crate: '木箱', shelf: '货架', counter: '柜台',
    locker: '铁柜', armory: '武器柜', gurney: '担架', pharmacy: '药柜', toolbox: '工具箱',
    barrel: '油桶', tent: '帐篷', ambulance: '救护车', policecar: '警车', fuelpump: '加油机',
    vending: '贩卖机', cage: '铁笼', campfire: '营火', workbench: '工作台', storage: '储物箱',
    bedroll: '床铺', radio: '无线电', turbine: '发电机', damGate: '闸门', waterpump: '水泵',
  }[kind] || '容器';
}
function itemIcon(id) {
  if (!id) return '·';
  const icons = { bandage: '✚', water_bottle: '💧', canned_food: '🥫', painkillers: '◉', flashlight: '🔦', medkit: '✚', antibiotics: '◉', clean_water: '💧' };
  return icons[id] || '▪';
}
function buildIcon(t) {
  return { wall_wood: '▥', wall_reinforced: '▧', watchtower: '⌂', farm_plot: '✿', water_collector: '◎', campfire: '▲', storage: '▣' }[t] || '▤';
}
function questObjectiveHTML(o, g) {
  let ready = false;
  if (o.type === 'collect') ready = g.hasItem(o.item, o.count);
  if (o.type === 'reach') ready = Math.hypot(g.player.pos.x - o.x, g.player.pos.z - o.z) < (o.r || 80);
  if (o.type === 'trust') ready = g.trustFor(o.target) >= o.value;
  if (o.type === 'talk') ready = false;
  return `<div class="quest-obj ${ready ? 'ready' : ''}"><span class="chk"></span>${o.text}</div>`;
}
function buildTradeStock(npc) {
  const base = [
    { id: 'canned_food', count: 2, price: { ammo: 6 } },
    { id: 'clean_water', count: 2, price: { ammo: 5 } },
    { id: 'bandage', count: 3, price: { ammo: 4 } },
    { id: 'pistol_ammo', count: 10, price: { ammo: 8 } },
    { id: 'scrap', count: 4, price: { ammo: 4 } },
  ];
  if (npc === 'oldchen') {
    base.push({ id: 'antibiotics', count: 1, price: { ammo: 30 } });
    base.push({ id: 'battery_radio', count: 1, price: { ammo: 24 } });
    base.push({ id: 'lockpick', count: 2, price: { ammo: 10 } });
  }
  if (npc === 'jack') {
    base.push({ id: 'fuel', count: 2, price: { ammo: 22 } });
    base.push({ id: 'shotgun_shells', count: 6, price: { ammo: 18 } });
    base.push({ id: 'whiskey', count: 1, price: { ammo: 14 } });
  }
  return base;
}
function canPay(g, price) {
  if (price.ammo) return g.countItem('pistol_ammo') + g.countItem('rifle_ammo') * 2 + g.countItem('shotgun_shells') * 2 >= price.ammo;
  return true;
}
function pay(g, price) {
  let need = price.ammo || 0;
  const order = ['pistol_ammo', 'rifle_ammo', 'shotgun_shells'];
  for (const id of order) {
    while (need > 0 && g.countItem(id) > 0) {
      g.removeItem(id, 1);
      need -= id === 'pistol_ammo' ? 1 : 2;
    }
  }
}
function priceNM(price) {
  return `子弹 ×${price.ammo ?? 0}`;
}

