import * as THREE from 'three';
import { buildWorldTerrain, SETTLEMENTS } from './terrain.ts';
import type { WorldTerrain } from './terrain.ts';

/**
 * 2.5D campaign board — the kingdom layer.
 *
 * A tilted war table: sculpted terrain, real sea, faction banners. Armies are
 * tokens that march in real time; factions declare war on each other, sue for
 * peace, take settlements and pay taxes. Everything here is a separate Scene +
 * Camera so the arena renderer can swap between them without touching its own
 * state. All UI lives in CampaignUI — this file only owns simulation + 3D.
 */

export interface FactionDef {
  id: number;
  nameZh: string;
  nameEn: string;
  /** Optional English motto for the English build's tooltips. */
  mottoEn?: string;
  color: number;
  accent: number;
  motto: string;
}

export const FACTIONS: FactionDef[] = [
  { id: 0, nameZh: '铁誓', nameEn: 'Iron Vow', color: 0xc8a05a, accent: 0xf0d9a8, motto: '以誓换铁', mottoEn: 'Iron for an oath' },
  { id: 1, nameZh: '北庭', nameEn: 'Northern Court', color: 0x5b8fc4, accent: 0xa9cdf0, motto: '雪下皆王土', mottoEn: 'All under snow is the king\'s' },
  { id: 2, nameZh: '灰烬教团', nameEn: 'Ashen Order', color: 0xa0524c, accent: 0xe08a7c, motto: '火灭之处即吾乡', mottoEn: 'Where the fire dies, we live' },
];

export interface BattleSpoils {
  loot: number;
  prisoners: number;
  factionZh: string;
  lordZh: string;
  lordEn: string;
}

const LORDS: Record<number, { zh: string; en: string }[]> = {
  1: [
    { zh: '哈尔森', en: 'Harthsen' },
    { zh: '白鸦', en: 'Whitecrow' },
    { zh: '寒铁', en: 'Coldiron' },
  ],
  2: [
    { zh: '无面者', en: 'The Faceless' },
    { zh: '灰烬执事', en: 'Dean of Ash' },
    { zh: '焚钟', en: 'Burnt Bell' },
  ],
  0: [{ zh: '你自己', en: 'You' }],
};

export interface ArmyToken {
  id: string;
  lordZh: string;
  lordEn: string;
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
  /** set when the AI has decided this army should retreat home */
  routed: boolean;
  /** rival warband being hunted */
  huntId: string | null;
  /** seconds until the AI re-thinks its goal */
  retarget: number;
}

export interface BuildingLevels {
  barracks: number;
  market: number;
  walls: number;
}

export interface SettlementToken {
  id: string;
  nameZh: string;
  nameEn: string;
  kind: 'town' | 'castle' | 'village';
  owner: number;
  group: THREE.Group;
  banner: THREE.Mesh;
  pos: THREE.Vector3;
  garrison: number;
  buildings: BuildingLevels;
}

export type DipState = 'war' | 'peace' | 'alliance';

export interface DipEvent {
  kind: 'war' | 'peace' | 'alliance';
  a: number;
  b: number;
}

export interface SettlementView {
  id: string;
  nameZh: string;
  nameEn: string;
  kind: 'town' | 'castle' | 'village';
  owner: number;
  garrison: number;
  income: number;
  buildings: BuildingLevels;
  x: number;
  z: number;
}

export interface ArmyView {
  id: string;
  lordZh: string;
  lordEn: string;
  faction: number;
  troops: number;
  isPlayer: boolean;
  x: number;
  z: number;
}

export type Selection =
  | { kind: 'army'; id: string }
  | { kind: 'settlement'; id: string }
  | null;

function makeStubElement(): HTMLDivElement {
  const el = {
    className: '',
    style: {} as Record<string, string>,
    innerHTML: '',
    textContent: '',
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    appendChild: () => {},
    removeChild: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
  };
  return el as unknown as HTMLDivElement;
}

const BASE_INCOME: Record<string, number> = { town: 34, castle: 22, village: 11 };

export class WorldMap {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private terrain: WorldTerrain;
  private terrainMesh: THREE.Mesh;
  settlements: SettlementToken[] = [];
  armies: ArmyToken[] = [];
  player!: ArmyToken;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private dom: HTMLElement;
  private enabled = false;
  /** Set by CampaignUI: tooltips follow the board language. */
  public useEnglish = true;

  day = 1;
  gold = 240;
  supply = 100;
  timeScale = 1;
  paused = false;

  /** relation matrix, -100 (blood feud) … +100 (sworn allies) */
  relations: number[][] = [
    [100, -34, -30],
    [-34, 100, -26],
    [-30, -26, 100],
  ];

  selected: Selection = null;

  /** seconds a war/peace/alliance is locked in — without this the world
   *  flips between wars and treaties every few seconds and nothing can
   *  ever be fought to a conclusion */
  private ties: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];

  private zoom = 1;
  private camTarget = new THREE.Vector3(0, 0, 0);
  private clock = 0;
  private tooltip: HTMLDivElement;
  private headless = false;
  private dipTimer = 6;
  private economyTimer = 0;
  private treatyTimer = 26;
  /** player standing in a settlement (id) — opens its panel */
  atSettlement: string | null = null;
  /** army the board is currently asking the player to fight */
  pendingEncounter: ArmyToken | null = null;
  pendingDefence: string | null = null;
  pendingAssault: string | null = null;

  onEncounter: ((enemy: ArmyToken) => void) | null = null;
  /** an enemy army has begun storming one of *your* holdings */
  onDefence: ((st: SettlementView, attacker: ArmyToken) => void) | null = null;
  /** you asked to storm a hostile holding */
  onAssault: ((st: SettlementView) => void) | null = null;
  onSelect: ((sel: Selection) => void) | null = null;
  onArrive: ((st: SettlementView) => void) | null = null;
  onLog: ((zh: string, en: string) => void) | null = null;
  onDipEvent: ((ev: DipEvent) => void) | null = null;

  /** deterministic world: same seed, same war. */
  private seed: number;

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  constructor(dom: HTMLElement, headless = false, seed = 20260104) {
    this.dom = dom;
    this.headless = headless;
    this.seed = seed;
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

    this.buildSettlements();
    this.buildArmies();

    if (headless) {
      this.tooltip = makeStubElement();
    } else {
      this.tooltip = document.createElement('div');
      this.tooltip.className = 'map-tooltip hidden';
      document.body.appendChild(this.tooltip);
      this.bindInput();
    }
    this.camTarget.copy(this.player.pos);
  }

  // ---------------------------------------------------------------------------
  // build
  // ---------------------------------------------------------------------------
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
        nameZh: seed.nameZh,
        nameEn: seed.nameEn,
        kind: seed.kind,
        owner: seed.faction,
        group: g,
        banner,
        pos: new THREE.Vector3(seed.x, y, seed.z),
        garrison: seed.kind === 'castle' ? 34 : seed.kind === 'town' ? 26 : 12,
        buildings: { barracks: 0, market: 0, walls: 0 },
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
    const pool = LORDS[faction] ?? LORDS[2];
    const lord = pool[Math.floor(this.rnd() * pool.length)];
    const army: ArmyToken = {
      id,
      lordZh: lord.zh,
      lordEn: lord.en,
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
      routed: false,
      huntId: null,
      retarget: 2 + this.rnd() * 5,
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

  // ---------------------------------------------------------------------------
  // diplomacy
  // ---------------------------------------------------------------------------
  relation(a: number, b: number): number {
    if (a === b) return 100;
    return this.relations[a]?.[b] ?? 0;
  }

  private setRelation(a: number, b: number, v: number): void {
    const c = THREE.MathUtils.clamp(v, -100, 100);
    this.relations[a][b] = c;
    this.relations[b][a] = c;
  }

  dipState(a: number, b: number): DipState {
    const r = this.relation(a, b);
    if (r <= -25) return 'war';
    if (r >= 45) return 'alliance';
    return 'peace';
  }

  atWar(a: number, b: number): boolean {
    return a !== b && this.dipState(a, b) === 'war';
  }

  /** Shift a relation and announce it if the state changed. */
  shiftRelation(a: number, b: number, delta: number, force = false): void {
    if (a === b) return;
    const before = this.dipState(a, b);
    let v = this.relation(a, b) + delta;
    // a standing treaty holds: grudges can sour but not boil over
    if (!force && this.ties[a][b] > 0) {
      if (before === 'war') v = Math.min(v, -25);
      else if (before === 'alliance') v = Math.max(v, 45);
      else v = THREE.MathUtils.clamp(v, -24, 44);
    }
    this.setRelation(a, b, v);
    const after = this.dipState(a, b);
    if (before === after) return;
    const tieLen = after === 'war' ? 70 : after === 'alliance' ? 150 : 55;
    this.ties[a][b] = tieLen;
    this.ties[b][a] = tieLen;
    const fa = FACTIONS[a];
    const fb = FACTIONS[b];
    this.onDipEvent?.({ kind: after === 'war' ? 'war' : after === 'alliance' ? 'alliance' : 'peace', a, b });
    if (after === 'war') {
      this.onLog?.(`${fa.nameZh}与${fb.nameZh}宣战`, `${fa.nameEn} declares war on ${fb.nameEn}`);
      for (const army of this.armies) {
        if (army.alive && !army.isPlayer && (army.faction === a || army.faction === b)) {
          this.orderAiArmy(army);
        }
      }
    } else if (after === 'alliance') {
      this.onLog?.(`${fa.nameZh}与${fb.nameZh}结盟`, `${fa.nameEn} and ${fb.nameEn} ally`);
    } else {
      this.onLog?.(`${fa.nameZh}与${fb.nameZh}议和`, `${fa.nameEn} and ${fb.nameEn} make peace`);
    }
  }

  /** Called every few map-seconds: the world moves without you. */
  private tickDiplomacy(dt: number): void {
    if (dt <= 0) return;
    this.dipTimer -= dt;
    if (this.dipTimer > 0) return;
    this.dipTimer = 9 + this.rnd() * 8;

    for (let a = 0; a < 3; a++) {
      for (let b = 0; b < 3; b++) {
        if (this.ties[a][b] > 0) this.ties[a][b] = Math.max(0, this.ties[a][b] - dt);
      }
    }

    // drift: old grudges cool, alliances fray
    for (let a = 0; a < 3; a++) {
      for (let b = a + 1; b < 3; b++) {
        const r = this.relation(a, b);
        const drift = r < 0 ? 0.4 : -0.35;
        this.setRelation(a, b, r + drift);
      }
    }

    // Strength drives appetite. The strongest crown usually acts, and it picks
    // the weakest neighbour: that is how the map actually changes shape.
    const ranked = [0, 1, 2].sort((x, y) => this.factionStrength(y) - this.factionStrength(x));
    const a = this.rnd() < 0.62 ? ranked[0] : ranked[Math.floor(this.rnd() * 3)];
    let b = ranked.filter((f) => f !== a).sort((x, y) => this.factionStrength(x) - this.factionStrength(y))[0];
    if (b === undefined) b = (a + 1) % 3;
    const pa = this.factionStrength(a);
    const pb = this.factionStrength(b);
    const ratio = pa / Math.max(1, pb);

    const state = this.dipState(a, b);
    if (state === 'war') {
      // whoever is losing sues for peace; the winner takes a tribute and lets it lie
      if (ratio < 0.7) this.shiftRelation(a, b, 30);
      else if (ratio > 1.55) this.shiftRelation(a, b, 14);
      else this.shiftRelation(a, b, 1.5);
    } else if (state === 'alliance') {
      if (this.rnd() < 0.14) this.shiftRelation(a, b, -46);
    } else {
      // peacetime: strength breeds appetite, weakness buys goodwill
      const roll = this.rnd();
      if (ratio > 1.15 && roll < 0.26) this.shiftRelation(a, b, -42);
      else if (roll < 0.52) this.shiftRelation(a, b, -16);
      else if (ratio < 0.85 && roll < 0.68) this.shiftRelation(a, b, 14);
      else this.setRelation(a, b, this.relation(a, b) + (roll < 0.86 ? -1.6 : 2.0));
    }
  }

  factionStrength(f: number): number {
    let s = 0;
    for (const a of this.armies) if (a.alive && a.faction === f) s += a.troops;
    for (const st of this.settlements) if (st.owner === f) s += st.garrison * 0.8;
    return s;
  }

  fiefs(f: number): SettlementToken[] {
    return this.settlements.filter((s) => s.owner === f);
  }

  // ---------------------------------------------------------------------------
  // AI
  // ---------------------------------------------------------------------------
  private orderAiArmy(a: ArmyToken): void {
    a.routed = false;
    a.huntId = null;

    // 1. your own walls come first: if a holding of mine is under siege, the
    //    nearest free warband rides to break it
    for (const st of this.settlements) {
      if (st.owner !== a.faction) continue;
      const besieger = this.armies.find((o) => o.alive && o.engagedWith === `siege:${st.id}`);
      if (!besieger) continue;
      const d = Math.hypot(st.pos.x - a.pos.x, st.pos.z - a.pos.z);
      if (d < 62) {
        a.target = new THREE.Vector3(besieger.pos.x, 0, besieger.pos.z);
        a.huntId = besieger.id;
        a.siegeTarget = null;
        return;
      }
    }

    // First: is there a rival warband worth hunting? Wars are settled by
    // meeting the enemy in the field, not by walking past him.
    let prey: ArmyToken | null = null;
    let preyD = 72;
    for (const o of this.armies) {
      if (!o.alive || o.faction === a.faction || !this.atWar(a.faction, o.faction)) continue;
      const d = Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z);
      if (d < preyD && o.troops < a.troops * 1.9) {
        preyD = d;
        prey = o;
      }
    }
    if (prey) {
      a.huntId = prey.id;
      a.siegeTarget = null;
      a.target = new THREE.Vector3(prey.pos.x, 0, prey.pos.z);
      return;
    }

    // Otherwise: prefer a weak hostile settlement, weighted by distance.
    let best: SettlementToken | null = null;
    let bestScore = -1e9;
    for (const s of this.settlements) {
      if (s.owner === a.faction) continue;
      const hostile = this.atWar(a.faction, s.owner);
      const d = Math.hypot(s.pos.x - a.pos.x, s.pos.z - a.pos.z);
      let score = (hostile ? 120 : -60) + (40 - s.garrison) * 1.4 - d * 0.45;
      // mass on a target a brother-in-arms already chose — two banners on one
      // gate is how a siege actually falls
      const supported = this.armies.some(
        (o) => o !== a && o.alive && o.faction === a.faction && o.siegeTarget === s.id
      );
      if (supported) score += 55;
      if (s.kind === 'town') score += 20;
      if (s.kind === 'castle') score -= 10;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (!best) {
      a.target = null;
      a.siegeTarget = null;
      return;
    }
    a.siegeTarget = best.id;
    a.target = new THREE.Vector3(best.pos.x, 0, best.pos.z);
    a.routed = false;
  }

  /** Send a broken warband back to friendly walls to lick its wounds. */
  private retreatHome(a: ArmyToken): void {
    const home = this.fiefs(a.faction).sort((x, y) => x.pos.distanceTo(a.pos) - y.pos.distanceTo(a.pos))[0];
    a.routed = true;
    a.huntId = null;
    a.siegeTarget = null;
    if (home) a.target = new THREE.Vector3(home.pos.x, 0, home.pos.z);
    else a.target = null;
  }

  /** Weak armies break off and run for home instead of feeding the grinder. */
  private considerRetreat(a: ArmyToken): void {
    if (a.isPlayer || a.routed) return;
    const enemy = this.armies.find(
      (b) => b.alive && b.faction !== a.faction && this.atWar(a.faction, b.faction) && b.troops > a.troops * 2.6
    );
    if (!enemy) return;
    const d = Math.hypot(enemy.pos.x - a.pos.x, enemy.pos.z - a.pos.z);
    if (d > 13) return;
    const home = this.fiefs(a.faction).sort(
      (x, y) => x.pos.distanceTo(a.pos) - y.pos.distanceTo(a.pos)
    )[0];
    if (!home) return;
    a.routed = true;
    a.siegeTarget = null;
    a.target = new THREE.Vector3(home.pos.x, 0, home.pos.z);
    this.onLog?.(`${FACTIONS[a.faction].nameZh}部队后撤`, `${FACTIONS[a.faction].nameEn} falls back`);
  }

  // ---------------------------------------------------------------------------
  // input
  // ---------------------------------------------------------------------------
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
      this.selected = { kind: 'army', id: army.id };
      this.onSelect?.(this.selected);
      this.player.target = new THREE.Vector3(army.pos.x, 0, army.pos.z);
      this.player.siegeTarget = army.id;
      return;
    }
    const point = this.pickTerrain();
    if (!point) return;
    const st = this.settlementAt(point.x, point.z);
    if (st) {
      this.selected = { kind: 'settlement', id: st.id };
      this.onSelect?.(this.selected);
      if (st.owner === this.player.faction) {
        this.marchTo(st.pos.x, st.pos.z, st.id);
      } else {
        this.marchTo(st.pos.x, st.pos.z, `settle:${st.id}`);
      }
      return;
    }
    if (this.terrain.heightAt(point.x, point.z) < 0.2) {
      this.onLog?.('不能把军队开进海里', 'the sea is not a road');
      return;
    }
    this.selected = null;
    this.atSettlement = null;
    this.onSelect?.(null);
    this.player.siegeTarget = null;
    this.player.target = new THREE.Vector3(point.x, 0, point.z);
  };

  marchTo(x: number, z: number, tag: string | null): void {
    this.player.target = new THREE.Vector3(x, 0, z);
    this.player.siegeTarget = tag;
    this.player.routed = false;
  }

  /** Player-initiated march on a settlement (used by the action buttons). */
  marchOnSettlement(id: string): void {
    const st = this.settlements.find((s) => s.id === id);
    if (!st) return;
    if (st.owner === this.player.faction) this.marchTo(st.pos.x, st.pos.z, st.id);
    else this.marchTo(st.pos.x, st.pos.z, `settle:${id}`);
    this.selected = { kind: 'settlement', id };
    this.onSelect?.(this.selected);
  }

  marchOnArmy(id: string): void {
    const a = this.armies.find((x) => x.id === id && x.alive);
    if (!a) return;
    this.marchTo(a.pos.x, a.pos.z, a.id);
    this.selected = { kind: 'army', id };
    this.onSelect?.(this.selected);
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;
    this.setPointer(e);
    const army = this.pickArmy();
    if (army) {
      this.tooltip.classList.remove('hidden');
      this.tooltip.style.left = `${e.clientX + 16}px`;
      this.tooltip.style.top = `${e.clientY + 16}px`;
      const f = FACTIONS[army.faction];
      const st = this.dipState(this.player.faction, army.faction);
      const en = this.useEnglish;
      const tag = st === 'war' ? (en ? 'AT WAR' : '交战') : st === 'alliance' ? (en ? 'ALLIED' : '同盟') : (en ? 'NEUTRAL' : '中立');
      const fname = en ? f.nameEn : f.nameZh;
      this.tooltip.innerHTML = `<b style="color:#${f.color.toString(16)}">${fname}</b> · ${tag}<br>${Math.round(army.troops)} ${en ? 'men' : '人'}`;
      return;
    }
    const pt = this.pickTerrain();
    if (pt) {
      const st = this.settlementAt(pt.x, pt.z);
      if (st) {
        const f = FACTIONS[st.owner];
        this.tooltip.classList.remove('hidden');
        this.tooltip.style.left = `${e.clientX + 16}px`;
        this.tooltip.style.top = `${e.clientY + 16}px`;
        const en = this.useEnglish;
        const fname = en ? f.nameEn : f.nameZh;
        const head = en ? st.nameEn : `${st.nameZh} · ${st.nameEn}`;
        this.tooltip.innerHTML = `<b>${head}</b><br><span style="color:#${f.color.toString(16)}">${fname}</span> · ${en ? 'garrison' : '守军'} ${st.garrison}`;
        return;
      }
    }
    this.tooltip.classList.add('hidden');
  };

  settlementAt(x: number, z: number): SettlementToken | null {
    for (const s of this.settlements) {
      if (Math.hypot(s.pos.x - x, s.pos.z - z) < 3.6) return s;
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // state for the UI
  // ---------------------------------------------------------------------------
  settlementView(id: string): SettlementView | null {
    const st = this.settlements.find((s) => s.id === id);
    if (!st) return null;
    return {
      id: st.id,
      nameZh: st.nameZh,
      nameEn: st.nameEn,
      kind: st.kind,
      owner: st.owner,
      garrison: Math.round(st.garrison),
      income: this.settlementIncome(st),
      buildings: { ...st.buildings },
      x: st.pos.x,
      z: st.pos.z,
    };
  }

  allSettlements(): SettlementView[] {
    return this.settlements.map((s) => this.settlementView(s.id)!);
  }

  armyView(id: string): ArmyView | null {
    const a = this.armies.find((x) => x.id === id && x.alive);
    if (!a) return null;
    return {
      id: a.id,
      lordZh: a.lordZh,
      lordEn: a.lordEn,
      faction: a.faction,
      troops: Math.round(a.troops),
      isPlayer: a.isPlayer,
      x: a.pos.x,
      z: a.pos.z,
    };
  }

  private settlementIncome(st: SettlementToken): number {
    return Math.round(BASE_INCOME[st.kind] + st.buildings.market * 26 + st.buildings.barracks * 4);
  }

  // ---------------------------------------------------------------------------
  // player actions
  // ---------------------------------------------------------------------------
  recruitCost(): number {
    return 12 + Math.round(this.player.troops * 0.25);
  }

  recruit(count: number): boolean {
    const cost = this.recruitCost() * count;
    if (this.gold < cost) {
      this.onLog?.('金币不够，招不了兵', 'not enough gold to recruit');
      return false;
    }
    this.gold -= cost;
    this.player.troops = Math.min(120, this.player.troops + count);
    this.onLog?.(`征募 ${count} 名新兵（-${cost} 金币）`, `recruited ${count}`);
    return true;
  }

  buildCost(kind: keyof BuildingLevels): number {
    const st = this.settlements.find((s) => s.id === this.atSettlement);
    const lvl = st?.buildings[kind] ?? 0;
    return 160 + lvl * 180;
  }

  build(kind: keyof BuildingLevels): boolean {
    const st = this.settlements.find((s) => s.id === this.atSettlement);
    if (!st || st.owner !== this.player.faction) return false;
    const cost = this.buildCost(kind);
    if (this.gold < cost) {
      this.onLog?.('金币不够，动不了工', 'not enough gold to build');
      return false;
    }
    if (st.buildings[kind] >= 3) return false;
    this.gold -= cost;
    st.buildings[kind] += 1;
    const names: Record<string, string> = { barracks: '兵营', market: '市集', walls: '城墙' };
    this.onLog?.(`${st.nameZh}的${names[kind]}升到 ${st.buildings[kind]} 级`, `${kind} in ${st.nameEn} upgraded`);
    if (kind === 'walls') st.garrison += 8;
    return true;
  }

  buySupply(n: number): boolean {
    const cost = n * 3;
    if (this.gold < cost) return false;
    this.gold -= cost;
    this.supply = Math.min(140, this.supply + n);
    this.onLog?.(`补给 +${n}`, `supplies +${n}`);
    return true;
  }

  /** The player's army has arrived at a settlement — open its panel. */
  private arriveAt(st: SettlementToken): void {
    this.atSettlement = st.id;
    const view = this.settlementView(st.id)!;
    if (st.owner === this.player.faction) {
      this.onArrive?.(view);
      return;
    }
    if (!this.atWar(this.player.faction, st.owner)) {
      // neutral: trade visit, small gain
      this.gold += 20;
      this.onLog?.(`在${st.nameZh}做了笔买卖（+20 金币）`, `traded in ${st.nameEn}`);
      this.onArrive?.(view);
      return;
    }
    this.onArrive?.(view);
  }

  // ---------------------------------------------------------------------------
  // simulation
  // ---------------------------------------------------------------------------
  setActive(v: boolean): void {
    this.enabled = v;
    if (!v) {
      this.tooltip.classList.add('hidden');
    } else {
      this.onResize();
    }
  }

  update(rawDt: number): void {
    const dt = this.paused ? 0 : rawDt * this.timeScale;
    this.clock += dt;

    this.moveArmies(dt);
    this.resolveContacts(dt);
    this.updateCamera(rawDt);
    this.tickDiplomacy(dt);
    this.tickEconomy(dt);
  }

  private tickEconomy(dt: number): void {
    if (dt <= 0) return;
    this.economyTimer += dt;
    if (this.economyTimer < 4) return;
    this.economyTimer = 0;

    let income = 0;
    for (const st of this.settlements) {
      if (st.owner === this.player.faction) income += this.settlementIncome(st);
    }
    // broken warbands rebuild behind their own walls
    for (const a of this.armies) {
      if (!a.alive || a.isPlayer || a.engagedWith || a.troops >= 46) continue;
      const home = this.settlements.find(
        (st) => st.owner === a.faction && Math.hypot(st.pos.x - a.pos.x, st.pos.z - a.pos.z) < 4.5
      );
      if (home) a.troops = Math.min(46, a.troops + 0.7);
    }

    const upkeep = Math.ceil(this.player.troops * 0.32);
    this.gold = Math.max(0, this.gold + Math.round((income - upkeep) * 0.06));
    this.supply = Math.max(0, this.supply - 0.12);

    if (this.supply <= 0 && this.player.troops > 8) {
      this.player.troops -= 0.4;
      if (this.rnd() < 0.02) this.onLog?.('补给耗尽，士兵开始逃亡', 'out of supplies — men are deserting');
    }
  }

  private moveArmies(dt: number): void {
    if (dt <= 0) return;
    for (const a of this.armies) {
      if (!a.alive) continue;
      if (!a.isPlayer && !a.engagedWith) {
        a.retarget -= dt;
        if (a.retarget <= 0) {
          a.retarget = 5 + this.rnd() * 5;
          this.orderAiArmy(a);
          if (!a.target) continue;
        }
      }
      if (!a.target) continue;
      if (a.engagedWith) continue;
      // keep the chase locked on a moving rival
      if (a.huntId) {
        const prey = this.armies.find((o) => o.id === a.huntId && o.alive);
        if (!prey) {
          a.huntId = null;
          a.target = null;
          this.orderAiArmy(a);
          continue;
        }
        a.target.set(prey.pos.x, 0, prey.pos.z);
      }

      const dx = a.target.x - a.pos.x;
      const dz = a.target.z - a.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.9) {
        a.target = null;
        if (a.isPlayer) {
          const tag = a.siegeTarget;
          a.siegeTarget = null;
          if (tag && !tag.startsWith('settle:') && tag !== 'player') {
            const army = this.armies.find((x) => x.id === tag && x.alive);
            if (army && Math.hypot(army.pos.x - a.pos.x, army.pos.z - a.pos.z) < 3.2) {
              // contact — the board fires the encounter itself
            }
          }
          if (tag?.startsWith('settle:')) {
            const st = this.settlements.find((s) => s.id === tag.slice(7));
            if (st) this.arriveAt(st);
          } else {
            const near = this.settlements.find(
              (s) => Math.hypot(s.pos.x - a.pos.x, s.pos.z - a.pos.z) < 3.6
            );
            if (near) this.arriveAt(near);
          }
        } else if (a.siegeTarget) {
          const st = this.settlements.find((s) => s.id === a.siegeTarget);
          if (st) this.beginSiege(a, st);
        }
        continue;
      }
      const h0 = this.terrain.heightAt(a.pos.x, a.pos.z);
      const h1 = this.terrain.heightAt(a.pos.x + (dx / dist) * 2, a.pos.z + (dz / dist) * 2);
      const slopePenalty = 1 - Math.min(0.55, Math.abs(h1 - h0) * 0.45);
      const step = Math.min(dist, a.speed * slopePenalty * dt);
      a.pos.x += (dx / dist) * step;
      a.pos.z += (dz / dist) * step;
      a.group.position.set(a.pos.x, Math.max(0.2, this.terrain.heightAt(a.pos.x, a.pos.z)) + 0.32, a.pos.z);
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
    if (!this.atWar(a.faction, st.owner)) {
      a.siegeTarget = null;
      this.orderAiArmy(a);
      return;
    }
    a.engagedWith = `siege:${st.id}`;
    a.siegeTimer = 0;
    this.onLog?.(`${FACTIONS[a.faction].nameZh}围攻${st.nameZh}`, `${FACTIONS[a.faction].nameEn} besieges ${st.nameEn}`);
    if (st.owner === this.player.faction && this.pendingDefence !== st.id) {
      this.pendingDefence = st.id;
      this.onDefence?.(this.settlementView(st.id)!, a);
    }
  }

  /** Nobody may stay "engaged" with an army that no longer exists or has
   *  walked away — that used to freeze the whole board. */
  private cleanEngagements(): void {
    for (const a of this.armies) {
      if (!a.alive || !a.engagedWith) continue;
      if (a.engagedWith.startsWith('siege:')) continue;
      if (a.engagedWith === 'player') {
        const d = Math.hypot(a.pos.x - this.player.pos.x, a.pos.z - this.player.pos.z);
        if (a.isPlayer || d > 9) {
          a.engagedWith = null;
          if (a.isPlayer) this.pendingEncounter = null;
          else if (!a.isPlayer) this.orderAiArmy(a);
        }
        continue;
      }
      const other = this.armies.find((o) => o.id === a.engagedWith);
      if (!other || !other.alive || !this.atWar(a.faction, other.faction)) {
        a.engagedWith = null;
        if (!a.isPlayer) this.orderAiArmy(a);
      }
    }
  }

  private resolveContacts(dt: number): void {
    this.cleanEngagements();
    for (let i = 0; i < this.armies.length; i++) {
      const a = this.armies[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.armies.length; j++) {
        const b = this.armies[j];
        if (!b.alive || a.faction === b.faction) continue;
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

        // peace signed mid-battle: both sides disengage instead of standing
        // nose to nose forever with nobody allowed to swing
        if (!this.atWar(a.faction, b.faction)) {
          if (a.engagedWith === b.id) a.engagedWith = null;
          if (b.engagedWith === a.id) b.engagedWith = null;
          if (d < 12) {
            this.orderAiArmy(a);
            this.orderAiArmy(b);
          }
          continue;
        }
        if (d > 2.6) continue;

        if (a.isPlayer || b.isPlayer) {
          const enemy = a.isPlayer ? b : a;
          if (enemy.engagedWith === 'player' || this.pendingEncounter === enemy) continue;
          enemy.engagedWith = 'player';
          a.engagedWith = 'player';
          a.target = null;
          b.target = null;
          this.pendingEncounter = enemy;
          this.onEncounter?.(enemy);
          // never `return` here: one waiting encounter must not freeze the
          // rest of the world (sieges used to stall behind it)
          continue;
        }
        if (!a.engagedWith) a.engagedWith = b.id;
        if (!b.engagedWith) b.engagedWith = a.id;
        const dmg = dt * 1.05;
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
          this.onLog?.(
            `${FACTIONS[winner.faction].nameZh}击溃了${FACTIONS[loser.faction].nameZh}的部队`,
            `${FACTIONS[winner.faction].nameEn} routed ${FACTIONS[loser.faction].nameEn}`
          );
          this.orderAiArmy(winner);
        }
      }
    }

    for (const a of this.armies) {
      if (!a.alive || !a.engagedWith?.startsWith('siege:')) continue;
      const wallSt = this.settlements.find((s) => s.id === a.engagedWith?.slice(6));
      if (!wallSt) {
        a.engagedWith = null;
        continue;
      }
      a.siegeTimer += dt;

      // the garrison shoots back: a siege is a slow bleed for the attacker
      if (Math.floor(a.siegeTimer) !== Math.floor(a.siegeTimer - dt)) {
        a.troops = Math.max(0, a.troops - (0.45 + wallSt.garrison * 0.018 + wallSt.buildings.walls * 0.5));
        wallSt.garrison = Math.max(4, wallSt.garrison - 0.35);
      }
      if (a.troops <= 4) {
        this.onLog?.(`${FACTIONS[a.faction].nameZh}攻不下${wallSt.nameZh}，撤退`, `the siege of ${wallSt.nameEn} is broken`);
        a.engagedWith = null;
        a.siegeTarget = null;
        a.troops = Math.max(5, a.troops);
        this.retreatHome(a);
        continue;
      }

      const need = 12 + wallSt.garrison * 0.38 + wallSt.buildings.walls * 10;
      if (a.siegeTimer > need) {
        const st = wallSt;
        if (st && st.owner !== a.faction) {
          const before = FACTIONS[st.owner].nameZh;
          st.owner = a.faction;
          st.garrison = Math.max(10, Math.round(st.garrison * 0.5));
          (st.banner.material as THREE.MeshStandardMaterial).color.setHex(this.factionColor(a.faction));
          this.onLog?.(`${FACTIONS[a.faction].nameZh}从${before}手中夺取了${st.nameZh}`, `${st.nameEn} falls`);
        }
        a.engagedWith = null;
        a.siegeTarget = null;
        a.troops = Math.max(6, a.troops - 3);
        this.orderAiArmy(a);
      }
    }

    this.day += dt * 0.02;

    for (const a of this.armies) {
      if (!a.alive || !a.isPlayer) this.considerRetreat(a);
    }
  }

  /** Called when the player wins or loses a battlefield fight. */
  resolvePlayerBattle(won: boolean): BattleSpoils | null {
    const enemy =
      this.pendingEncounter ??
      this.armies.find((a) => a.engagedWith === 'player' && !a.isPlayer) ??
      null;
    this.pendingEncounter = null;
    this.player.engagedWith = null;
    if (!enemy) {
      this.player.troops = won
        ? Math.max(6, this.player.troops - 3)
        : Math.max(4, this.player.troops - 10);
      return null;
    }
    enemy.engagedWith = null;
    if (won) {
      const loot = 60 + Math.round(enemy.troops * 1.5);
      this.gold += loot;
      this.player.troops = Math.max(6, this.player.troops - Math.round(enemy.troops * 0.28));
      this.supply = Math.min(140, this.supply + 12);
      enemy.alive = false;
      this.scene.remove(enemy.group);
      this.onLog?.(`击溃敌军 · 缴获 ${loot} 金币`, `enemy routed · ${loot} gold`);
      // a victory buys you some respect
      this.shiftRelation(this.player.faction, enemy.faction, 5);
      return {
        loot,
        prisoners: Math.max(1, Math.round(enemy.troops * 0.18)),
        factionZh: FACTIONS[enemy.faction].nameZh,
        lordZh: enemy.lordZh,
        lordEn: enemy.lordEn,
      };
    } else {
      this.player.troops = Math.max(4, this.player.troops - Math.round(this.player.troops * 0.35));
      enemy.troops = Math.max(6, enemy.troops - Math.round(enemy.troops * 0.25));
      this.onLog?.('你败退了，部队损失惨重', 'you were driven off');
      return null;
    }
  }

  /** Freed prisoners earn goodwill; recruited ones join the warband. */
  handlePrisoners(n: number, choice: 'recruit' | 'ransom' | 'free'): void {
    if (choice === 'recruit') {
      this.player.troops = Math.min(120, this.player.troops + Math.round(n * 0.8));
      this.onLog?.(`收编了 ${Math.round(n * 0.8)} 名俘虏`, `${Math.round(n * 0.8)} prisoners take the oath`);
    } else if (choice === 'ransom') {
      const gold = n * 14;
      this.gold += gold;
      this.onLog?.(`卖掉 ${n} 名俘虏，得 ${gold} 金币`, `sold ${n} prisoners for ${gold}`);
    } else {
      this.supply = Math.min(140, this.supply + n * 1.5);
      this.shiftRelation(this.player.faction, 0, 0);
      this.onLog?.(`释放 ${n} 名俘虏，你的名声在乡间传开`, `released ${n} prisoners`);
    }
  }

  /** You chose to storm a hostile holding — the board hands the fight to you. */
  assaultSettlement(id: string): void {
    const st = this.settlements.find((s) => s.id === id);
    if (!st || st.owner === this.player.faction) return;
    this.pendingAssault = id;
    this.pendingDefence = null;
    this.onAssault?.(this.settlementView(id)!);
  }

  resolveAssault(won: boolean): void {
    const id = this.pendingAssault;
    this.pendingAssault = null;
    const st = this.settlements.find((s) => s.id === id);
    if (!st) return;
    if (won) {
      st.owner = this.player.faction;
      st.garrison = Math.max(8, Math.round(st.garrison * 0.4));
      (st.banner.material as THREE.MeshStandardMaterial).color.setHex(this.factionColor(this.player.faction));
      this.player.troops = Math.max(6, this.player.troops - Math.round(st.garrison * 0.3));
      this.gold += 80;
      this.onLog?.(`${st.nameZh}归入你的治下`, `${st.nameEn} is yours`);
    } else {
      this.player.troops = Math.max(4, this.player.troops - Math.round(this.player.troops * 0.3));
      st.garrison = Math.max(6, Math.round(st.garrison * 0.7));
      this.onLog?.(`强攻${st.nameZh}失败，部队被打残`, `the assault on ${st.nameEn} failed`);
    }
    this.pendingDefence = null;
    for (const a of this.armies) if (!a.isPlayer) this.orderAiArmy(a);
  }

  /** You rode out to break a siege on your own walls. */
  resolveDefence(won: boolean): void {
    const id = this.pendingDefence;
    this.pendingDefence = null;
    const st = this.settlements.find((s) => s.id === id);
    if (!st) return;
    const attacker = this.armies.find((a) => a.alive && a.engagedWith === `siege:${id}`);
    if (!attacker) return;
    if (won) {
      this.player.troops = Math.max(6, this.player.troops - Math.round(attacker.troops * 0.22));
      this.gold += 40;
      attacker.troops = Math.max(0, attacker.troops * 0.35);
      if (attacker.troops < 6) {
        attacker.alive = false;
        this.scene.remove(attacker.group);
      }
      attacker.engagedWith = null;
      attacker.siegeTarget = null;
      if (attacker.alive) this.orderAiArmy(attacker);
      this.onLog?.(`${st.nameZh}城下击退敌军`, `the siege of ${st.nameEn} is broken`);
    } else {
      this.player.troops = Math.max(4, this.player.troops - Math.round(this.player.troops * 0.28));
      st.garrison = Math.max(4, Math.round(st.garrison * 0.5));
      this.onLog?.('守城失败，城墙上的旗子换了颜色', 'your banner comes down');
    }
  }

  private updateCamera(rawDt: number): void {
    const focus = this.player.pos;
    this.camTarget.lerp(new THREE.Vector3(focus.x, 0, focus.z), Math.min(1, rawDt * 3.2));
    const dist = 46 * this.zoom;
    this.camera.position.set(
      this.camTarget.x,
      this.camTarget.y + dist * 0.86,
      this.camTarget.z + dist * 0.80
    );
    this.camera.lookAt(this.camTarget.x, this.camTarget.y + 2, this.camTarget.z);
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
