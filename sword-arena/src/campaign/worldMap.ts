import * as THREE from 'three';
import { buildWorldTerrain, SETTLEMENTS } from './terrain.ts';
import type { WorldTerrain } from './terrain.ts';

/**
 * 2.5D campaign board.
 *
 * A tilted war table: sculpted terrain, real sea, faction banners. Armies are
 * tokens that march in real time; when hostile tokens touch, the game drops into
 * the first-person battlefield. Everything here is a separate Scene + Camera so
 * the arena renderer can swap between them without touching its own state.
 */

export interface FactionDef {
  id: number;
  nameZh: string;
  nameEn: string;
  color: number;
  accent: number;
}

export const FACTIONS: FactionDef[] = [
  { id: 0, nameZh: '烬铁誓约', nameEn: 'Iron Vow', color: 0xb8382f, accent: 0xe8c07a },
  { id: 1, nameZh: '北境王庭', nameEn: 'Northern Court', color: 0x3b6ea8, accent: 0xbcd6f0 },
  { id: 2, nameZh: '灰烬教团', nameEn: 'Ashen Order', color: 0x6a4f9c, accent: 0xd3c2f0 },
];

export interface ArmyToken {
  id: string;
  faction: number;
  isPlayer: boolean;
  troops: number;
  pos: THREE.Vector3;
  target: THREE.Vector3 | null;
  group: THREE.Group;
  siegeTarget: string | null;
  siegeTimer: number;
  alive: boolean;
  engagedWith: string | null;
  speed: number;
}

interface SettlementToken {
  id: string;
  owner: number;
  group: THREE.Group;
  banner: THREE.Mesh;
  pos: THREE.Vector3;
}

function makeStubElement(): HTMLDivElement {
  const el = {
    className: '',
    innerHTML: '',
    textContent: '',
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    appendChild: () => {},
  };
  return el as unknown as HTMLDivElement;
}

export class WorldMap {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private terrain: WorldTerrain;
  private terrainMesh: THREE.Mesh;
  private settlements: SettlementToken[] = [];
  armies: ArmyToken[] = [];
  player!: ArmyToken;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dom: HTMLElement;
  private enabled = false;

  day = 1;
  gold = 240;
  supply = 100;
  timeScale = 1;
  paused = false;

  private zoom = 1;
  private camTarget = new THREE.Vector3(0, 0, 0);
  private clock = 0;
  private toastTimer = 0;
  private hud: HTMLDivElement;
  private toastEl: HTMLDivElement;
  private tooltip: HTMLDivElement;
  private headless = false;
  private war: boolean[][];

  onEncounter: ((enemy: ArmyToken) => void) | null = null;
  onToast: ((zh: string, en: string) => void) | null = null;

  constructor(dom: HTMLElement, headless = false) {
    this.dom = dom;
    this.headless = headless;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    this.camera = new THREE.PerspectiveCamera(38, vw / vh, 0.5, 900);

    // sky
    if (typeof document === 'undefined') {
      this.scene.background = new THREE.Color(0x3d4b5a);
    }
    const skyCanvas = typeof document === 'undefined' ? null : document.createElement('canvas');
    if (skyCanvas) {
      skyCanvas.width = 4;
      skyCanvas.height = 128;
      const sctx = skyCanvas.getContext('2d')!;
      const grad = sctx.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0, '#243244');
      grad.addColorStop(0.55, '#5c6a72');
      grad.addColorStop(1, '#c9b48c');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 4, 128);
      const skyTex = new THREE.CanvasTexture(skyCanvas);
      skyTex.colorSpace = THREE.SRGBColorSpace;
      this.scene.background = skyTex;
    }
    this.scene.fog = new THREE.Fog(0x8d9aa0, 120, 300);

    const hemi = new THREE.HemisphereLight(0xdfe8f5, 0x40301f, 0.55);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe0b4, 2.5);
    sun.position.set(-78, 58, 44);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -110;
    sun.shadow.camera.right = 110;
    sun.shadow.camera.top = 110;
    sun.shadow.camera.bottom = -110;
    sun.shadow.camera.far = 320;
    this.scene.add(sun);

    this.terrain = buildWorldTerrain(300, 230, !headless);
    this.scene.add(this.terrain.group);
    this.terrainMesh = this.terrain.group.children[0] as THREE.Mesh;

    this.war = [
      [false, true, true],
      [true, false, true],
      [true, true, false],
    ];

    this.buildSettlements();
    this.buildArmies();

    // --- HUD (created in code so the arena markup stays untouched) ---
    if (headless) {
      const stub = () => makeStubElement();
      this.hud = stub();
      this.toastEl = stub();
      this.tooltip = stub();
    } else {
      this.hud = document.createElement('div');
      this.hud.className = 'map-hud hidden';
      document.body.appendChild(this.hud);

      this.toastEl = document.createElement('div');
      this.toastEl.className = 'map-toast hidden';
      document.body.appendChild(this.toastEl);

      this.tooltip = document.createElement('div');
      this.tooltip.className = 'map-tooltip hidden';
      document.body.appendChild(this.tooltip);

      this.bindInput();
    }
    this.camTarget.copy(this.player.pos);
  }

  private factionColor(f: number): number {
    return FACTIONS[f]?.color ?? 0x888888;
  }

  private buildSettlements(): void {
    const houseMat = new THREE.MeshStandardMaterial({ color: 0x6b6152, roughness: 0.9, metalness: 0.05 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x7d5b33, roughness: 0.86 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x8b8375, roughness: 0.88 });

    for (const seed of SETTLEMENTS) {
      const g = new THREE.Group();
      const y = Math.max(0.35, this.terrain.heightAt(seed.x, seed.z));
      g.position.set(seed.x, y, seed.z);

      const count = seed.kind === 'town' ? 9 : seed.kind === 'castle' ? 4 : 6;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + seed.x * 0.3;
        const r = seed.kind === 'castle' ? 0.9 + (i % 2) * 0.5 : 0.7 + (i % 3) * 0.45;
        const w = 0.40 + (i % 3) * 0.09;
        const h = 0.36 + (i % 4) * 0.10;
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.9), i % 3 === 0 ? wallMat : houseMat);
        body.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, 0.26, 4), roofMat);
        roof.position.set(body.position.x, h + 0.11, body.position.z);
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        g.add(roof);
      }

      if (seed.kind !== 'village') {
        // palisade ring so a town reads as fortified from the campaign camera
        const ring = seed.kind === 'castle' ? 2.5 : 2.1;
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          const stake = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 0.16), houseMat);
          stake.position.set(Math.cos(a) * ring, 0.27, Math.sin(a) * ring);
          stake.rotation.y = -a;
          stake.castShadow = true;
          g.add(stake);
        }
        const keep = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 1.15, 8), wallMat);
        keep.position.y = 0.58;
        keep.castShadow = true;
        g.add(keep);
        const crenel = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.16, 8), houseMat);
        crenel.position.y = 1.2;
        g.add(crenel);
      }

      // faction banner
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 1.5, 5),
        new THREE.MeshStandardMaterial({ color: 0x2a2620, roughness: 0.8 })
      );
      pole.position.set(0, 0.75, 0.55);
      g.add(pole);

      const bannerMat = new THREE.MeshStandardMaterial({
        color: this.factionColor(seed.faction),
        roughness: 0.7,
        side: THREE.DoubleSide,
      });
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.34), bannerMat);
      banner.position.set(0.28, 1.32, 0.55);
      g.add(banner);

      g.scale.setScalar(1.75);
      this.scene.add(g);
      this.settlements.push({
        id: seed.id,
        owner: seed.faction,
        group: g,
        banner,
        pos: new THREE.Vector3(seed.x, y, seed.z),
      });
    }
  }

  private makeArmyToken(faction: number, isPlayer: boolean): THREE.Group {
    const g = new THREE.Group();
    const col = this.factionColor(faction);
    const baseMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.6, metalness: 0.2 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2620, roughness: 0.85 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.12, 12), baseMat);
    base.position.y = 0.06;
    base.castShadow = true;
    g.add(base);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.1 + (i % 2) * 0.2, 4), poleMat);
      pole.position.set(Math.cos(a) * 0.24, 0.6, Math.sin(a) * 0.24);
      g.add(pole);
    }

    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.26),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.65, side: THREE.DoubleSide })
    );
    flag.position.set(0.22, 1.15, 0);
    g.add(flag);

    if (isPlayer) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.62, 0.78, 24),
        new THREE.MeshBasicMaterial({ color: 0xe8c07a, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      g.add(ring);
    }
    return g;
  }

  private spawnArmy(id: string, faction: number, troops: number, x: number, z: number, isPlayer = false): ArmyToken {
    const group = this.makeArmyToken(faction, isPlayer);
    const y = Math.max(0.2, this.terrain.heightAt(x, z));
    group.scale.setScalar(1.5);
    group.position.set(x, y + 0.32, z);
    this.scene.add(group);
    const army: ArmyToken = {
      id,
      faction,
      isPlayer,
      troops,
      pos: new THREE.Vector3(x, 0, z),
      target: null,
      group,
      siegeTarget: null,
      siegeTimer: 0,
      alive: true,
      engagedWith: null,
      speed: 5.4,
    };
    this.armies.push(army);
    return army;
  }

  private buildArmies(): void {
    this.player = this.spawnArmy('player', 0, 42, -44, 20, true);
    this.player.speed = 6.2;
    this.spawnArmy('north-1', 1, 38, 44, 12);
    this.spawnArmy('north-2', 1, 26, 26, -34);
    this.spawnArmy('ashen-1', 2, 44, -18, -26);
    this.spawnArmy('ashen-2', 2, 22, -28, -6);
    for (const a of this.armies) {
      if (!a.isPlayer) this.orderAiArmy(a);
    }
  }

  private orderAiArmy(a: ArmyToken): void {
    // march on the nearest settlement not owned by your own faction
    let best: SettlementToken | null = null;
    let bestD = 1e9;
    for (const s of this.settlements) {
      if (s.owner === a.faction) continue;
      const d = Math.hypot(s.pos.x - a.pos.x, s.pos.z - a.pos.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best) {
      a.siegeTarget = best.id;
      a.target = new THREE.Vector3(best.pos.x, 0, best.pos.z);
    }
  }

  // -------------------------------------------------------------------------
  // input
  // -------------------------------------------------------------------------
  private bindInput(): void {
    this.dom.addEventListener('pointerdown', this.onPointerDown);
    this.dom.addEventListener('pointermove', this.onPointerMove);
    this.dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('resize', this.onResize);
  }

  private onResize = (): void => {
    if (typeof window === 'undefined') return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.enabled) return;
    e.preventDefault();
    this.zoom = THREE.MathUtils.clamp(this.zoom * (1 + Math.sign(e.deltaY) * 0.12), 0.45, 1.8);
  };

  private setPointer(e: PointerEvent): void {
    const rect = this.dom.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pickTerrain(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.terrainMesh, false);
    if (hits.length === 0) return null;
    return hits[0].point.clone();
  }

  private pickArmy(): ArmyToken | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    for (const a of this.armies) {
      if (!a.alive || a.isPlayer) continue;
      const hits = this.raycaster.intersectObject(a.group, true);
      if (hits.length > 0) return a;
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;
    this.setPointer(e);
    const army = this.pickArmy();
    if (army) {
      this.player.target = new THREE.Vector3(army.pos.x, 0, army.pos.z);
      this.player.siegeTarget = army.id;
      this.showToast(
        `追击 ${this.armyLabel(army)}`,
        `CHASING ${this.armyLabel(army)}`
      );
      return;
    }
    const point = this.pickTerrain();
    if (point) {
      if (this.terrain.heightAt(point.x, point.z) < 0.2) {
        this.showToast('不能把军队开进海里', 'THE SEA IS NOT A ROAD');
        return;
      }
      this.player.target = new THREE.Vector3(point.x, 0, point.z);
      this.player.siegeTarget = null;
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    this.setPointer(e);
    const army = this.pickArmy();
    if (army) {
      this.tooltip.classList.remove('hidden');
      this.tooltip.style.left = `${e.clientX + 16}px`;
      this.tooltip.style.top = `${e.clientY + 16}px`;
      const f = FACTIONS[army.faction];
      this.tooltip.innerHTML = `<b style="color:#${f.color.toString(16)}">${f.nameZh}</b><br>${Math.round(army.troops)} 人 · 点击追击`;
      return;
    }
    const pt = this.pickTerrain();
    if (pt) {
      const st = this.settlementAt(pt.x, pt.z);
      if (st) {
        const seed = SETTLEMENTS.find((s) => s.id === st.id)!;
        const f = FACTIONS[st.owner];
        this.tooltip.classList.remove('hidden');
        this.tooltip.style.left = `${e.clientX + 16}px`;
        this.tooltip.style.top = `${e.clientY + 16}px`;
        this.tooltip.innerHTML = `<b>${seed.nameZh}</b> · ${seed.nameEn}<br><span style="color:#${f.color.toString(16)}">${f.nameZh}</span>`;
        return;
      }
    }
    this.tooltip.classList.add('hidden');
  };

  private settlementAt(x: number, z: number): SettlementToken | null {
    for (const s of this.settlements) {
      if (Math.hypot(s.pos.x - x, s.pos.z - z) < 3.4) return s;
    }
    return null;
  }

  private armyLabel(a: ArmyToken): string {
    const f = FACTIONS[a.faction];
    return `${f.nameZh} ${a.troops}人`;
  }

  // -------------------------------------------------------------------------
  // simulation
  // -------------------------------------------------------------------------
  setActive(v: boolean): void {
    this.enabled = v;
    this.hud.classList.toggle('hidden', !v);
    if (!v) {
      this.tooltip.classList.add('hidden');
      this.toastEl.classList.add('hidden');
    } else {
      this.onResize();
    }
  }

  private showToast(zh: string, en: string): void {
    this.toastEl.textContent = `${zh}`;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = 2.6;
    this.onToast?.(zh, en);
  }

  update(rawDt: number): void {
    const dt = this.paused ? 0 : rawDt * this.timeScale;
    this.clock += dt;

    if (this.toastTimer > 0) {
      this.toastTimer -= rawDt;
      if (this.toastTimer <= 0) this.toastEl.classList.add('hidden');
    }

    this.moveArmies(dt);
    this.resolveContacts(rawDt);
    this.updateCamera(rawDt);
    this.updateHud();
  }

  private moveArmies(dt: number): void {
    if (dt <= 0) return;
    for (const a of this.armies) {
      if (!a.alive || !a.target) continue;
      // engaged armies hold their ground
      if (a.engagedWith) continue;

      const dx = a.target.x - a.pos.x;
      const dz = a.target.z - a.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.8) {
        a.target = null;
        if (a.siegeTarget) {
          const st = this.settlements.find((s) => s.id === a.siegeTarget);
          if (st) this.beginSiege(a, st);
        }
        continue;
      }
      // slower over broken ground
      const h0 = this.terrain.heightAt(a.pos.x, a.pos.z);
      const h1 = this.terrain.heightAt(a.pos.x + (dx / dist) * 2, a.pos.z + (dz / dist) * 2);
      const slopePenalty = 1 - Math.min(0.55, Math.abs(h1 - h0) * 0.45);
      const step = Math.min(dist, a.speed * slopePenalty * dt);
      a.pos.x += (dx / dist) * step;
      a.pos.z += (dz / dist) * step;
      a.group.position.set(a.pos.x, Math.max(0.2, this.terrain.heightAt(a.pos.x, a.pos.z)) + 0.32, a.pos.z);
      // banners face the camera-ish
      a.group.rotation.y = Math.atan2(dx, dz) + Math.PI / 2;
    }
  }

  private beginSiege(a: ArmyToken, st: SettlementToken): void {
    if (!a.siegeTarget) return;
    if (st.owner === a.faction) {
      a.siegeTarget = null;
      this.orderAiArmy(a);
      return;
    }
    a.engagedWith = `siege:${st.id}`;
    a.siegeTimer = 0;
  }

  private resolveContacts(rawDt: number): void {
    // army vs army
    for (let i = 0; i < this.armies.length; i++) {
      const a = this.armies[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.armies.length; j++) {
        const b = this.armies[j];
        if (!b.alive || a.faction === b.faction) continue;
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
        if (d > 2.6) continue;
        if (!this.war[a.faction]?.[b.faction]) continue;

        if (a.isPlayer || b.isPlayer) {
          const enemy = a.isPlayer ? b : a;
          if (enemy.engagedWith === 'player') continue;
          enemy.engagedWith = 'player';
          a.engagedWith = 'player';
          this.onEncounter?.(enemy);
          return;
        }
        // AI vs AI: abstract melee, one side breaks
        if (!a.engagedWith) a.engagedWith = b.id;
        if (!b.engagedWith) b.engagedWith = a.id;
        const dmg = rawDt * this.timeScale * 1.6;
        a.troops = Math.max(0, a.troops - dmg);
        b.troops = Math.max(0, b.troops - dmg);
        if (a.troops <= 0 || b.troops <= 0) {
          const loser = a.troops <= 0 ? a : b;
          const winner = loser === a ? b : a;
          loser.alive = false;
          this.scene.remove(loser.group);
          a.engagedWith = null;
          b.engagedWith = null;
          winner.troops = Math.max(6, Math.round(winner.troops - 4));
          this.showToast(
            `${FACTIONS[winner.faction].nameZh} 击溃了 ${FACTIONS[loser.faction].nameZh} 的部队`,
            `${FACTIONS[winner.faction].nameEn} routed ${FACTIONS[loser.faction].nameEn}`
          );
          this.orderAiArmy(winner);
        }
      }
    }

    // sieges
    for (const a of this.armies) {
      if (!a.alive || !a.engagedWith?.startsWith('siege:')) continue;
      a.siegeTimer += rawDt * this.timeScale;
      if (a.siegeTimer > 12) {
        const st = this.settlements.find((s) => s.id === a.engagedWith?.slice(6));
        if (st && st.owner !== a.faction) {
          st.owner = a.faction;
          (st.banner.material as THREE.MeshStandardMaterial).color.setHex(this.factionColor(a.faction));
          this.showToast(`${FACTIONS[a.faction].nameZh} 攻占了 ${st.id}`, `${FACTIONS[a.faction].nameEn} took ${st.id}`);
        }
        a.engagedWith = null;
        a.siegeTarget = null;
        this.orderAiArmy(a);
      }
    }

    // daylight
    this.day += rawDt * this.timeScale * 0.02;
  }

  /** Called by the battle layer when the player wins or loses. */
  resolvePlayerBattle(won: boolean): void {
    const enemy = this.armies.find((a) => a.engagedWith === 'player' && !a.isPlayer);
    this.player.engagedWith = null;
    if (!enemy) {
      this.player.troops = won ? Math.max(6, this.player.troops - 3) : Math.max(4, this.player.troops - 10);
      return;
    }
    enemy.engagedWith = null;
    if (won) {
      this.gold += 60 + Math.round(enemy.troops * 1.5);
      this.player.troops = Math.max(6, this.player.troops - Math.round(enemy.troops * 0.28));
      enemy.alive = false;
      this.scene.remove(enemy.group);
      this.showToast(
        `击溃敌军 · 缴获 ${60 + Math.round(enemy.troops * 1.5)} 金币`,
        `ENEMY ROUTED · LOOT TAKEN`
      );
    } else {
      this.player.troops = Math.max(4, this.player.troops - Math.round(this.player.troops * 0.35));
      enemy.troops = Math.max(6, enemy.troops - Math.round(enemy.troops * 0.25));
      this.showToast('你败退了，部队损失惨重', 'YOU WERE DRIVEN OFF');
    }
  }

  private updateCamera(rawDt: number): void {
    const focus = this.player.pos;
    this.camTarget.lerp(new THREE.Vector3(focus.x, 0, focus.z), Math.min(1, rawDt * 3.2));
    const dist = 46 * this.zoom;
    // No lateral offset: the board's X axis stays horizontal on screen.
    this.camera.position.set(
      this.camTarget.x,
      this.camTarget.y + dist * 0.86,
      this.camTarget.z + dist * 0.80
    );
    this.camera.lookAt(this.camTarget.x, this.camTarget.y + 2, this.camTarget.z);
  }

  private updateHud(): void {
    if (!this.enabled) return;
    const day = Math.floor(this.day);
    const foes = this.armies.filter((a) => a.alive && !a.isPlayer).length;
    this.hud.innerHTML = `
      <div class="map-hud-row">
        <span class="map-hud-title">烬铁誓约 · 远征</span>
        <span class="map-hud-stat">第 <b>${day}</b> 日</span>
        <span class="map-hud-stat">金币 <b>${this.gold}</b></span>
        <span class="map-hud-stat">兵力 <b>${this.player.troops}</b></span>
        <span class="map-hud-stat">敌军 <b>${foes}</b> 支</span>
        <span class="map-hud-stat">速度 <b>${this.paused ? '暂停' : `${this.timeScale}×`}</b></span>
      </div>
      <div class="map-hud-hint">左键点击地面行军 · 点击敌军追击 · 滚轮缩放 · <b>空格</b>暂停 · <b>1/2/3</b> 调速 · <b>M</b> 返回战场</div>
    `;
  }

  togglePause(): void {
    this.paused = !this.paused;
  }

  setSpeed(n: number): void {
    this.timeScale = n;
    this.paused = false;
  }

  cycleSpeed(): void {
    const seq = [1, 2, 4, 0];
    const idx = seq.indexOf(this.timeScale);
    this.timeScale = seq[(idx + 1) % seq.length];
    this.paused = this.timeScale === 0;
    if (this.timeScale === 0) this.timeScale = 1;
  }

  resize(): void {
    this.onResize();
  }
}
