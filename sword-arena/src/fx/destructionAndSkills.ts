import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TKMaterialBank } from '../scene/tkMaterials';
import { InkFlameFXSystem, createTelegraphShaderMaterial, getWeaponFlameMaterial } from './inkFlameVfx';

export type PropKind = 'crate' | 'barricade' | 'jar' | 'oil_jar' | 'rack' | 'brazier' | 'pillar';

const UP_AXIS = new THREE.Vector3(0, 1, 0);

export interface DestructibleProp {
  id: number;
  kind: PropKind;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitCd: number;
  shake: number;
  baseRotY: number;
}

interface DebrisPiece {
  mesh: THREE.Object3D;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  age: number;
  maxAge: number;
  bounces: number;
}

export interface PickupItem {
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  kind: 'bun';
  age: number;
  alive: boolean;
}

export interface ActiveShockwave {
  id: number;
  side: 'ally' | 'foe';
  sourceHeroId: string;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
  width: number;
  damage: number;
  fortDamage: number;
  colorHex: number;
  age: number;
  maxAge: number;
  unblockable: boolean;
  hitPlayer: boolean;
  hitHeroIds: Set<string>;
  scorchCd: number;
  alive: boolean;
  shaderMats?: THREE.ShaderMaterial[];
  ownedGeos?: THREE.BufferGeometry[];
  isArrow?: boolean;
}

export interface ActiveHazardRing {
  id: number;
  side: 'ally' | 'foe';
  sourceHeroId: string;
  x: number;
  z: number;
  radius: number;
  maxRadius: number;
  speed: number;
  damage: number;
  colorHex: number;
  hitPlayer: boolean;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  alive: boolean;
}

interface ExpandingRingVFX {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  riseSpeed: number;
  spinSpeed: number;
  baseOpacity: number;
}

interface TelegraphDisc {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  lastUsedFrame: number;
}

function createCraterTexture(accentHex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const col = new THREE.Color(accentHex);
  const r = Math.round(col.r * 255);
  const g = Math.round(col.g * 255);
  const b = Math.round(col.b * 255);

  const bg = ctx.createRadialGradient(128, 128, 10, 128, 128, 122);
  bg.addColorStop(0, 'rgba(18, 10, 8, 0.92)');
  bg.addColorStop(0.45, 'rgba(32, 20, 14, 0.72)');
  bg.addColorStop(0.78, 'rgba(28, 22, 16, 0.28)');
  bg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 256);

  // Dark fracture lines
  const crackCount = 14;
  for (let i = 0; i < crackCount; i++) {
    const baseAng = (i / crackCount) * Math.PI * 2 + (i % 3) * 0.14;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    let px = 128;
    let py = 128;
    const segs = 5;
    for (let s = 1; s <= segs; s++) {
      const dist = (s / segs) * (76 + ((i * 29 + s * 17) % 38));
      const jit = Math.sin(i * 4.3 + s * 2.7) * 0.19;
      px = 128 + Math.cos(baseAng + jit) * dist;
      py = 128 + Math.sin(baseAng + jit) * dist;
      ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(10, 6, 4, 0.92)';
    ctx.lineWidth = 4.2;
    ctx.stroke();

    // Glowing inner magma / dragon-qi fissure
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.72)`;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Concentric shattered stone ring
  ctx.beginPath();
  ctx.arc(128, 128, 52, 0, Math.PI * 2);
  ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.35)`;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Real-time Physical Destruction + Musou Skill Shockwave + Ground Crater Engine.
 * Supports smashing crates, barricades, healing jars, weapon racks, braziers & pillars
 * via BOTH player 240Hz mouse blade swings AND iconic Three Kingdoms general skills!
 */
export class SiegePhysicsAndMusouFX {
  readonly group = new THREE.Group();
  readonly inkFx: InkFlameFXSystem;
  readonly props: DestructibleProp[] = [];
  readonly pickups: PickupItem[] = [];
  readonly shockwaves: ActiveShockwave[] = [];
  readonly hazardRings: ActiveHazardRing[] = [];

  private debris: DebrisPiece[] = [];
  private craters: THREE.Group[] = [];
  /**
   * V10.5 「打着打着就卡死」root cause: every musou / officer skill used to `new THREE.Mesh()` 20-34 fresh
   * debris shards and permanently stack a brand-new crater rig, and nothing was ever given back. Over a long
   * fight that is thousands of live meshes + geometries, so the frame time ratchets up until it stalls for
   * seconds. These two pools hand the exact same objects back out instead: zero steady-state allocation.
   */
  private debrisPool: THREE.Object3D[] = [];
  private craterPool: THREE.Group[] = [];
  private rings: ExpandingRingVFX[] = [];
  private telegraphs = new Map<string, TelegraphDisc>();
  private craterTexCache = new Map<number, THREE.CanvasTexture>();
  private frameCounter = 0;
  private nextId = 1;

  // Shared debris geometries/materials
  private plankGeo = new THREE.BoxGeometry(0.46, 0.08, 0.14);
  private chunkGeo = new THREE.DodecahedronGeometry(0.14, 0);
  private shardGeo = new THREE.TetrahedronGeometry(0.13, 0);
  private ceramicMat = new THREE.MeshStandardMaterial({ color: 0x8d5232, roughness: 0.58, metalness: 0.08 });
  private emberMat = new THREE.MeshBasicMaterial({ color: 0xff9a34 });
  private rockMat = new THREE.MeshStandardMaterial({ color: 0x4b4036, roughness: 0.92, metalness: 0.04 });
  // Gritty realistic ancient-warfare gore & detached armor materials (zero sci-fi glow!)
  private goreMat = new THREE.MeshStandardMaterial({ color: 0x4a0709, roughness: 0.28, metalness: 0.06 });
  private boneMat = new THREE.MeshStandardMaterial({ color: 0xc9b89c, roughness: 0.68, metalness: 0.02 });
  private helmIronMat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.44, metalness: 0.72 });
  private skinToneMat = new THREE.MeshStandardMaterial({ color: 0xa47b5c, roughness: 0.76, metalness: 0.02 });
  private sleeveClothMat = new THREE.MeshStandardMaterial({ color: 0x3a241f, roughness: 0.85, metalness: 0.04 });
  private helmGeo = new THREE.ConeGeometry(0.16, 0.22, 8);
  private headGeo = new THREE.SphereGeometry(0.125, 8, 7);
  private stumpGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.09, 7);
  private limbGeo = new THREE.CylinderGeometry(0.052, 0.044, 0.42, 7);
  private plateGeo = new THREE.BoxGeometry(0.28, 0.24, 0.08);
  private pauldronGeo = new THREE.SphereGeometry(0.20, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58);
  private oilJarMat = new THREE.MeshStandardMaterial({
    color: 0xa81d14,
    emissive: 0x450904,
    emissiveIntensity: 0.55,
    roughness: 0.34,
    metalness: 0.14,
  });
  onOilJarExplode: ((pos: THREE.Vector3) => void) | null = null;
  onFirePatchTick: ((x: number, z: number, radius: number, dt: number) => void) | null = null;
  private fireSheetGeo = new THREE.CylinderGeometry(0.38, 1.0, 1.0, 8, 2, true);
  private fireGlowGeo = new THREE.CircleGeometry(1.0, 18);
  private firePatches: Array<{
    group: THREE.Group;
    x: number;
    z: number;
    radius: number;
    age: number;
    maxAge: number;
    flames: THREE.Mesh[];
    baseScales: Array<{ r: number; h: number }>;
    flameMat: THREE.ShaderMaterial;
    glow: THREE.Mesh;
    chainChecked: boolean;
  }> = [];
  private woodMat: THREE.Material;
  private darkWoodMat: THREE.Material;
  private bronzeMat: THREE.Material;

  private heightAt: (x: number, z: number) => number;
  private scene: THREE.Scene;

  private telePlaneGeo = new THREE.PlaneGeometry(2, 2);
  private craterMatCache = new Map<number, THREE.MeshBasicMaterial>();
  private arrowShaftGeo = (() => {
    const g = new THREE.CylinderGeometry(0.032, 0.032, 1.45, 5);
    g.rotateX(Math.PI * 0.5);
    return g;
  })();
  private arrowTipGeo = (() => {
    const g = new THREE.ConeGeometry(0.11, 0.42, 5);
    g.rotateX(Math.PI * 0.5);
    return g;
  })();
  private arrowTrailGeo = (() => {
    const g = new THREE.ConeGeometry(0.24, 2.2, 6);
    g.rotateX(-Math.PI * 0.5);
    return g;
  })();
  private arrowCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff3cc });
  private tmpVfxOrigin = new THREE.Vector3();
  private maxFirePatches = 12;

  setVfxQuality(tier: 'high' | 'medium' | 'low'): void {
    this.maxFirePatches = tier === 'high' ? 12 : tier === 'medium' ? 8 : 5;
    this.inkFx.setVfxScale(tier === 'high' ? 1.0 : tier === 'medium' ? 0.78 : 0.55);
    while (this.firePatches.length > this.maxFirePatches) {
      const old = this.firePatches.shift()!;
      this.group.remove(old.group);
      old.flameMat.dispose();
      (old.glow.material as THREE.Material).dispose();
    }
  }

  setLightBudget(count: number): void {
    this.inkFx.setLightBudget(count);
  }

  constructor(scene: THREE.Scene, mats: TKMaterialBank, heightAt: (x: number, z: number) => number) {
    this.scene = scene;
    this.heightAt = heightAt;
    this.woodMat = mats.hanTimber;
    this.darkWoodMat = mats.lacquerTimber;
    this.bronzeMat = mats.agedBronze;
    this.inkFx = new InkFlameFXSystem(heightAt);
    this.group.add(this.inkFx.group);
    this.scene.add(this.group);
  }

  /** Populate destructible battlefield & inner castle courtyard props */
  populateForBattle(battleId: string, gateZ: number): void {
    const add = (kind: PropKind, x: number, z: number, rotY = 0) => this.spawnProp(kind, x, z, rotY);

    // 0. Explosive Fire-Oil Jars (火油坛!) flanking the closed gate + inside the courtyard for chain-detonation siege!
    add('oil_jar', -2.6, gateZ + 2.4, 0.2);
    add('oil_jar', 2.6, gateZ + 2.4, -0.2);
    add('oil_jar', -4.8, gateZ + 5.6, 0.5);
    add('oil_jar', 4.8, gateZ + 5.6, -0.5);
    add('oil_jar', -8.5, gateZ - 12.5, 0.1);
    add('oil_jar', 8.5, gateZ - 12.5, -0.1);

    // 1. Outer battlefield barricades, supply clusters & healing jars
    const outerBarricades: Array<[number, number, number]> = [
      [-9.5, -11, 0.15],
      [9.5, -11, -0.15],
      [-14, -26, 0.22],
      [14, -26, -0.22],
      [-8.5, gateZ + 8.5, 0.12],
      [8.5, gateZ + 8.5, -0.12],
    ];
    for (const [x, z, r] of outerBarricades) add('barricade', x, z, r);

    // Flank base supply crates & ceramic healing jars (肉包药坛!)
    add('crate', -12.5, -3.5, 0.3);
    add('crate', -13.6, -4.4, -0.2);
    add('jar', -11.4, -4.2, 0);
    add('crate', 12.5, -3.5, -0.35);
    add('jar', 11.4, -4.1, 0);

    // Gate approach supplies & braziers (dramatic sparks when Lu Bu / player smashes through!)
    add('brazier', -5.4, gateZ + 6.2, 0);
    add('brazier', 5.4, gateZ + 6.2, 0);
    add('crate', -10.8, gateZ + 11.2, 0.4);
    add('jar', -9.6, gateZ + 11.8, 0);
    add('rack', 10.6, gateZ + 11.4, -0.5);
    add('jar', 9.4, gateZ + 11.9, 0);

    // Allied forward resupply jar near player start camp
    add('crate', -7.5, 19.5, 0.2);
    add('jar', -6.4, 19.8, 0);
    add('rack', 7.8, 19.2, -0.3);

    // 2. INNER CASTLE / FORTIFIED COURTYARD DESTRUCTIBLE ARENA PROPS (behind city gate!)
    const cyMid = gateZ - 21; // e.g. -66 for hulao
    // Flanking courtyard timber pillars & braziers (Lu Bu's shockwaves shatter these!)
    for (const sx of [-1, 1]) {
      add('brazier', sx * 8.2, gateZ - 9.5, 0);
      add('pillar', sx * 12.8, gateZ - 14.0, 0);
      add('brazier', sx * 8.2, cyMid - 2.0, 0);
      add('pillar', sx * 12.8, cyMid - 7.5, 0);
      add('rack', sx * 15.5, gateZ - 10.5, sx * 0.4);
      add('crate', sx * 16.2, cyMid + 3.0, sx * 0.25);
      add('crate', sx * 17.4, cyMid + 2.1, -sx * 0.15);
      add('jar', sx * 14.8, cyMid + 3.4, 0);
      add('barricade', sx * 9.8, gateZ - 6.0, sx * -0.18);
    }

    // Extra Guandu Wuchao granary crates & oil jars for epic fire raids!
    if (battleId === 'guandu') {
      for (let i = -2; i <= 2; i++) {
        if (i === 0) continue;
        add('crate', i * 4.4, cyMid - 9.5, i * 0.2);
        add('crate', i * 4.2, cyMid + 8.5, -i * 0.18);
      }
      add('jar', -5.5, cyMid - 8.2, 0);
      add('jar', 5.5, cyMid - 8.2, 0);
    }
    // Inner rear healing jars behind central stronghold for climax Lu Bu duel!
    add('jar', -6.8, cyMid - 10.5, 0);
    add('jar', 6.8, cyMid - 10.5, 0);
  }

  private spawnProp(kind: PropKind, x: number, z: number, rotY: number): void {
    const g = new THREE.Group();
    const y = this.heightAt(x, z);
    let radius = 0.85;
    let height = 1.1;
    let hp = 45;

    if (kind === 'crate') {
      radius = 0.72;
      height = 0.92;
      hp = 30;
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.86, 0.92), this.woodMat);
      box.position.y = 0.43;
      box.castShadow = true;
      box.receiveShadow = true;
      g.add(box);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.10, 0.96), this.darkWoodMat);
      band.position.y = 0.72;
      g.add(band);
      const band2 = band.clone();
      band2.position.y = 0.16;
      g.add(band2);
    } else if (kind === 'jar') {
      radius = 0.58;
      height = 0.95;
      hp = 18;
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), this.ceramicMat);
      body.scale.set(1, 1.18, 1);
      body.position.y = 0.44;
      body.castShadow = true;
      g.add(body);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.24, 10), this.ceramicMat);
      neck.position.y = 0.86;
      g.add(neck);
      // Warm jade-gold seal cloth marking healing supply jar!
      const seal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 0.09, 10),
        new THREE.MeshBasicMaterial({ color: 0xe8c46a })
      );
      seal.position.y = 0.95;
      g.add(seal);
    } else if (kind === 'barricade') {
      radius = 1.45;
      height = 1.25;
      hp = 68;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 2.9, 6), this.darkWoodMat);
      beam.rotation.z = Math.PI * 0.5;
      beam.position.y = 0.62;
      beam.castShadow = true;
      g.add(beam);
      for (let i = -1.1; i <= 1.15; i += 0.55) {
        const sp1 = new THREE.Mesh(new THREE.ConeGeometry(0.08, 1.55, 5), this.woodMat);
        sp1.position.set(i, 0.66, 0);
        sp1.rotation.x = 0.62;
        sp1.castShadow = true;
        g.add(sp1);
        const sp2 = sp1.clone();
        sp2.rotation.x = -0.62;
        g.add(sp2);
      }
    } else if (kind === 'rack') {
      radius = 1.05;
      height = 1.45;
      hp = 42;
      for (const s of [-0.72, 0.72]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.35, 0.12), this.darkWoodMat);
        post.position.set(s, 0.68, 0);
        post.castShadow = true;
        g.add(post);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.10, 0.10), this.darkWoodMat);
      bar.position.y = 1.1;
      g.add(bar);
      for (let i = -0.45; i <= 0.46; i += 0.3) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.75, 5), this.woodMat);
        pole.position.set(i, 0.88, 0.06);
        pole.rotation.x = -0.14;
        g.add(pole);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.24, 4), this.bronzeMat);
        tip.position.set(i, 1.75, -0.06);
        g.add(tip);
      }
    } else if (kind === 'brazier') {
      radius = 0.76;
      height = 1.25;
      hp = 52;
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 0.86, 8), this.bronzeMat);
      ped.position.y = 0.43;
      ped.castShadow = true;
      g.add(ped);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.28, 0.34, 10), this.bronzeMat);
      bowl.position.y = 0.96;
      g.add(bowl);
      const fire = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.72, 7), this.emberMat);
      fire.position.y = 1.35;
      g.add(fire);
    } else if (kind === 'oil_jar') {
      // Iconic bright crimson explosive Fire-Oil Jar (火油坛 — slash or shoot to blast open city gate!)
      radius = 0.62;
      height = 1.15;
      hp = 24;
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), this.oilJarMat);
      body.scale.set(1, 1.18, 1);
      body.position.y = 0.52;
      body.castShadow = true;
      g.add(body);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.045, 6, 16), this.bronzeMat);
      band.rotation.x = Math.PI * 0.5;
      band.position.y = 0.56;
      g.add(band);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.26, 10), this.oilJarMat);
      neck.position.y = 1.04;
      g.add(neck);
      const fuse = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 0.34, 6),
        new THREE.MeshBasicMaterial({ color: 0xffaa2b, transparent: true, opacity: 0.92 })
      );
      fuse.position.y = 1.32;
      g.add(fuse);
    } else {
      // Courtyard timber lantern pillar
      radius = 0.68;
      height = 3.2;
      hp = 85;
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.42, 0.88), this.rockMat);
      base.position.y = 0.21;
      g.add(base);
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 2.9, 8), this.darkWoodMat);
      col.position.y = 1.65;
      col.castShadow = true;
      g.add(col);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.24, 0.75), this.bronzeMat);
      cap.position.y = 3.1;
      g.add(cap);
    }

    g.position.set(x, y, z);
    g.rotation.y = rotY;
    this.group.add(g);
    this.props.push({
      id: this.nextId++,
      kind,
      mesh: g,
      x,
      y,
      z,
      radius,
      height,
      hp,
      maxHp: hp,
      alive: true,
      hitCd: 0,
      shake: 0,
      baseRotY: rotY,
    });
  }

  /** Shatter or damage all destructible props inside a blast / skill radius */
  damagePropsInRadius(
    cx: number,
    cz: number,
    radius: number,
    damage: number,
    impulseStrength = 9.5
  ): { brokenCount: number; hitAny: boolean; brokeJar: boolean } {
    let brokenCount = 0;
    let hitAny = false;
    let brokeJar = false;
    for (const p of this.props) {
      if (!p.alive || p.hitCd > 0) continue;
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d <= radius + p.radius) {
        hitAny = true;
        p.hitCd = 0.14;
        p.hp -= damage;
        p.shake = 0.26;
        const nx = d > 0.01 ? dx / d : Math.cos(p.id);
        const nz = d > 0.01 ? dz / d : Math.sin(p.id);
        if (p.hp <= 0) {
          this.shatterProp(p, nx, nz, impulseStrength);
          brokenCount++;
          if (p.kind === 'jar') brokeJar = true;
        } else {
          this.spawnDebrisBurst(p.x, p.y + 0.55, p.z, nx, nz, 4, p.kind, impulseStrength * 0.55);
        }
      }
    }
    return { brokenCount, hitAny, brokeJar };
  }

  /** Test player's physical 3D blade segment against destructible props */
  testBladeHitProps(
    base: THREE.Vector3,
    tip: THREE.Vector3,
    tipSpeed: number,
    damage: number
  ): { brokenCount: number; hitPos: THREE.Vector3 | null; brokeJar: boolean } {
    if (tipSpeed < 4.0) return { brokenCount: 0, hitPos: null, brokeJar: false };
    let brokenCount = 0;
    let hitPos: THREE.Vector3 | null = null;
    let brokeJar = false;
    const midX = (base.x + tip.x) * 0.5;
    const midZ = (base.z + tip.z) * 0.5;
    const abx = tip.x - base.x;
    const abz = tip.z - base.z;
    const abLenSq = Math.max(1e-4, abx * abx + abz * abz);

    for (const p of this.props) {
      if (!p.alive || p.hitCd > 0) continue;
      if (Math.hypot(p.x - midX, p.z - midZ) > p.radius + 2.8) continue;
      const t = THREE.MathUtils.clamp(((p.x - base.x) * abx + (p.z - base.z) * abz) / abLenSq, 0, 1);
      const nx = base.x + abx * t;
      const nz = base.z + abz * t;
      const d = Math.hypot(p.x - nx, p.z - nz);
      if (d <= p.radius + 0.36) {
        p.hitCd = 0.18;
        p.hp -= damage;
        p.shake = 0.25;
        hitPos = new THREE.Vector3(p.x, p.y + 0.65, p.z);
        const pushX = p.x - base.x;
        const pushZ = p.z - base.z;
        const pl = Math.hypot(pushX, pushZ) || 1;
        if (p.hp <= 0) {
          this.shatterProp(p, pushX / pl, pushZ / pl, Math.min(13, 5.5 + tipSpeed * 0.45));
          brokenCount++;
          if (p.kind === 'jar') brokeJar = true;
        } else {
          this.spawnDebrisBurst(p.x, p.y + 0.6, p.z, pushX / pl, pushZ / pl, 4, p.kind, 4.8);
        }
      }
    }
    return { brokenCount, hitPos, brokeJar };
  }

  private shatterProp(p: DestructibleProp, dirX: number, dirZ: number, speed: number): void {
    p.alive = false;
    this.group.remove(p.mesh);
    const count = p.kind === 'barricade' || p.kind === 'pillar' ? 14 : 10;
    this.spawnDebrisBurst(p.x, p.y + 0.6, p.z, dirX, dirZ, count, p.kind, speed);

    if (p.kind === 'brazier') {
      this.spawnSlamRing(new THREE.Vector3(p.x, p.y + 0.2, p.z), 2.8, 0xff8a2b, 0.38);
      this.spawnFirePatch(p.x, p.z, 2.4, 5.5);
    } else if (p.kind === 'jar') {
      this.spawnHealingBun(p.x, p.z);
    } else if (p.kind === 'oil_jar') {
      const origin = new THREE.Vector3(p.x, p.y + 0.3, p.z);
      this.spawnMusouDome(origin, 6.4, 0xff5518);
      this.spawnFirePatch(p.x, p.z, 4.6, 9.2);
      this.spawnDebrisBurst(p.x, p.y + 0.7, p.z, 0, 0, 14, 'brazier', 11.2);
      this.onOilJarExplode?.(origin);
    }
  }

  /** Spawns a persistent burning Fire-Oil Sea using live GLSL flowing thermodynamic flame shaders! */
  spawnFirePatch(x: number, z: number, radius = 4.4, maxAge = 9.0): void {
    // Pool cap keeps multi-pass Lu Bu cavalry fire trails silky smooth!
    if (this.firePatches.length >= this.maxFirePatches) {
      const old = this.firePatches.shift()!;
      this.group.remove(old.group);
      old.flameMat.dispose();
      (old.glow.material as THREE.Material).dispose();
    }
    const g = new THREE.Group();
    const gy = this.heightAt(x, z);
    g.position.set(x, gy + 0.08, z);

    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xd8320e,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(this.fireGlowGeo, glowMat);
    glow.scale.setScalar(radius);
    glow.rotation.x = -Math.PI * 0.5;
    g.add(glow);

    // Share ONE cached ShaderMaterial & unit CylinderGeometry across all sheets in this patch AND
    // across every patch (zero GPU buffer churn!). The shader is time-driven only, so patches can
    // share a material — that is what lets the renderer batch all burning ground into one call.
    const flameMat = getWeaponFlameMaterial(0xff4612);
    const flames: THREE.Mesh[] = [];
    const baseScales: Array<{ r: number; h: number }> = [];
    const count = Math.min(5, Math.max(3, Math.round(radius * 1.05)));
    // One merged sheet per patch instead of `count` separate meshes: the sheets share geometry,
    // material, UVs and are static relative to the patch, so merging them is pixel-identical and
    // saves 3–4 draw calls per burning patch (a field of ground fire was ~100).
    const sheetGeos: THREE.BufferGeometry[] = [];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (i % 3) * 0.37;
      const dist = i === 0 ? 0 : (0.28 + ((i * 37) % 100) / 145) * radius * 0.72;
      const h = 1.45 + (i % 3) * 0.48;
      const rBot = 0.52 + (i % 3) * 0.18;
      pos.set(Math.cos(a) * dist, h * 0.44, Math.sin(a) * dist);
      q.setFromAxisAngle(UP_AXIS, a);
      scl.set(rBot, h, rBot);
      const geo = (this.fireSheetGeo.index ? this.fireSheetGeo.toNonIndexed() : this.fireSheetGeo.clone());
      geo.applyMatrix4(m4.compose(pos, q, scl));
      sheetGeos.push(geo);
    }
    const mergedSheets = mergeGeometries(sheetGeos, false) ?? sheetGeos[0];
    for (const geo of sheetGeos) if (geo !== mergedSheets) geo.dispose();
    mergedSheets.computeBoundingSphere();
    const sheet = new THREE.Mesh(mergedSheets, flameMat);
    g.add(sheet);
    flames.push(sheet);
    // A single merged sheet flickers as one body; that is what the eye sees at this scale anyway.
    baseScales.push({ r: 1, h: 1 });

    this.group.add(g);
    this.firePatches.push({ group: g, x, z, radius, age: 0, maxAge, flames, baseScales, flameMat, glow, chainChecked: false });
  }

  spawnDebrisBurst(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    count: number,
    kind: PropKind | 'gate' | 'rock',
    speed = 8.5
  ): void {
    // Fewer but larger pieces: reads as heavier debris and keeps the mesh count bounded (see FX budget above).
    const n = Math.max(4, Math.round(count * 0.62));
    for (let i = 0; i < n; i++) {
      if (this.debris.length >= 145) {
        const old = this.debris.shift()!;
        this.group.remove(old.mesh);
        if (this.debrisPool.length < 96) {
          old.mesh.visible = false;
          this.debrisPool.push(old.mesh);
        }
      }
      const isJar = kind === 'jar';
      const isRock = kind === 'rock';
      const isBrazier = kind === 'brazier' && i % 2 === 0;
      const geo = isRock
        ? this.chunkGeo
        : isJar || isBrazier
          ? this.shardGeo
          : this.plankGeo;
      const mat = isRock
        ? this.rockMat
        : isJar
          ? this.ceramicMat
          : isBrazier
            ? this.emberMat
            : i % 3 === 0
              ? this.darkWoodMat
              : this.woodMat;
      // Reuse a pooled shard when possible — same geometry/material family, only scale+transform change.
      const pooled = this.debrisPool.pop();
      let m: THREE.Mesh;
      if (pooled instanceof THREE.Mesh) {
        m = pooled;
        m.geometry = geo;
        m.material = mat;
        m.visible = true;
      } else {
        m = new THREE.Mesh(geo, mat);
      }
      const sc =
        kind === 'gate'
          ? 0.95 + Math.random() * 0.65
          : kind === 'rock'
            ? 0.45 + Math.random() * 0.48
            : 0.6 + Math.random() * 0.65;
      m.scale.setScalar(sc);
      m.position.set(
        x + (Math.random() - 0.5) * 0.55,
        y + Math.random() * 0.45,
        z + (Math.random() - 0.5) * 0.55
      );
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.group.add(m);

      const spread = (Math.random() - 0.5) * 2.2;
      const ang = Math.atan2(dirZ, dirX) + spread;
      const spd = speed * (0.45 + Math.random() * 0.85);
      this.debris.push({
        mesh: m,
        vx: Math.cos(ang) * spd,
        vy: 3.4 + Math.random() * (speed * 0.72),
        vz: Math.sin(ang) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 14,
        age: 0,
        maxAge: 3.2 + Math.random() * 1.8,
        bounces: 0,
      });
    }
  }

  /**
   * Gritty ancient-warfare ballistic dismemberment (断首 / 断臂 / 破甲腰斩):
   * Tumbling iron helmet + head, severed armored forearm, or split lamellar cuirass
   * with dark arterial stumps — auto-sinks & clears cleanly after ~4.2s (zero permanent clutter!).
   */
  /**
   * Hands back a reusable mesh. Live fights used to allocate a brand-new `THREE.Mesh` for every single gore
   * chunk / limb rig / flying plate; over a long battle that is thousands of stragglers that never get their
   * reference dropped. Everything now comes out of one pool, so steady-state allocation is zero.
   */
  private takeFxMesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const pooled = this.debrisPool.pop();
    if (pooled instanceof THREE.Mesh) {
      pooled.geometry = geo;
      pooled.material = mat;
      pooled.visible = true;
      pooled.position.set(0, 0, 0);
      pooled.rotation.set(0, 0, 0);
      pooled.scale.set(1, 1, 1);
      return pooled;
    }
    return new THREE.Mesh(geo, mat);
  }

  spawnDismemberBurst(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    mode: 'decap' | 'limb' | 'cleave'
  ): void {
    const pushObj = (obj: THREE.Object3D, vx: number, vy: number, vz: number, spin: number, maxAge: number) => {
      if (this.debris.length >= 165) {
        const old = this.debris.shift()!;
        this.group.remove(old.mesh);
        if (this.debrisPool.length < 96) {
          old.mesh.visible = false;
          this.debrisPool.push(old.mesh);
        }
      }
      this.group.add(obj);
      this.debris.push({
        mesh: obj,
        vx,
        vy,
        vz,
        rx: (Math.random() - 0.5) * spin,
        ry: (Math.random() - 0.5) * spin,
        rz: (Math.random() - 0.5) * spin,
        age: 0,
        maxAge,
        bounces: 0,
      });
    };

    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const sideX = -nz;
    const sideZ = nx;

    if (mode === 'decap') {
      // Severed head + Han iron helmet tumbling spinning off along cut arc!
      const headGrp = new THREE.Group();
      const head = this.takeFxMesh(this.headGeo, this.skinToneMat);
      headGrp.add(head);
      const helm = this.takeFxMesh(this.helmGeo, this.helmIronMat);
      helm.position.y = 0.11;
      headGrp.add(helm);
      const stump = this.takeFxMesh(this.stumpGeo, this.goreMat);
      stump.position.y = -0.10;
      headGrp.add(stump);
      const bone = this.takeFxMesh(this.stumpGeo, this.boneMat);
      bone.scale.set(0.42, 0.55, 0.42);
      bone.position.y = -0.12;
      headGrp.add(bone);
      headGrp.position.set(x, y + 0.58, z);
      pushObj(
        headGrp,
        nx * (4.8 + Math.random() * 2.8) + sideX * (Math.random() - 0.5) * 1.8,
        5.8 + Math.random() * 2.4,
        nz * (4.8 + Math.random() * 2.8) + sideZ * (Math.random() - 0.5) * 1.8,
        18,
        4.1 + Math.random() * 0.7
      );
      // Helmet spike/crest & gore chunks
      for (let i = 0; i < 4; i++) {
        const g = this.takeFxMesh(this.chunkGeo, this.goreMat);
        g.scale.setScalar(0.32 + Math.random() * 0.35);
        g.position.set(x, y + 0.52, z);
        pushObj(
          g,
          nx * (3.2 + Math.random() * 4.5) + (Math.random() - 0.5) * 3.0,
          3.4 + Math.random() * 3.6,
          nz * (3.2 + Math.random() * 4.5) + (Math.random() - 0.5) * 3.0,
          16,
          2.6 + Math.random() * 0.9
        );
      }
    } else if (mode === 'limb') {
      // Severed armored forearm & sleeve spinning outward!
      const armGrp = new THREE.Group();
      const seg = this.takeFxMesh(this.limbGeo, this.sleeveClothMat);
      armGrp.add(seg);
      const cuff = this.takeFxMesh(this.stumpGeo, this.helmIronMat);
      cuff.scale.set(1.1, 1.4, 1.1);
      cuff.position.y = -0.06;
      armGrp.add(cuff);
      const stump = this.takeFxMesh(this.stumpGeo, this.goreMat);
      stump.position.y = 0.21;
      armGrp.add(stump);
      const bone = this.takeFxMesh(this.stumpGeo, this.boneMat);
      bone.scale.set(0.38, 0.7, 0.38);
      bone.position.y = 0.24;
      armGrp.add(bone);
      armGrp.position.set(x + sideX * 0.25, y + 0.24, z + sideZ * 0.25);
      pushObj(
        armGrp,
        nx * (4.4 + Math.random() * 2.6) + sideX * (1.4 + Math.random() * 1.6),
        4.6 + Math.random() * 2.2,
        nz * (4.4 + Math.random() * 2.6) + sideZ * (1.4 + Math.random() * 1.6),
        20,
        3.7 + Math.random() * 0.7
      );
      for (let i = 0; i < 3; i++) {
        const g = this.takeFxMesh(this.chunkGeo, this.goreMat);
        g.scale.setScalar(0.30 + Math.random() * 0.30);
        g.position.set(x, y + 0.22, z);
        pushObj(
          g,
          nx * (2.8 + Math.random() * 3.8) + (Math.random() - 0.5) * 2.8,
          2.8 + Math.random() * 3.0,
          nz * (2.8 + Math.random() * 3.8) + (Math.random() - 0.5) * 2.8,
          15,
          2.4 + Math.random() * 0.8
        );
      }
    } else {
      // Brutal heavy cleave: popped iron helmet + flying split lamellar plates + gore chunks!
      const h = this.takeFxMesh(this.helmGeo, this.helmIronMat);
      h.position.set(x, y + 0.68, z);
      pushObj(
        h,
        nx * 3.2 + (Math.random() - 0.5) * 2.5,
        6.8 + Math.random() * 2.2,
        nz * 3.2 + (Math.random() - 0.5) * 2.5,
        15,
        4.2
      );
      for (const s of [-1, 1]) {
        const p = this.takeFxMesh(this.plateGeo, this.helmIronMat);
        p.position.set(x + sideX * s * 0.16, y + 0.28, z + sideZ * s * 0.16);
        pushObj(
          p,
          nx * (4.2 + Math.random() * 2.2) + sideX * s * 2.2,
          3.9 + Math.random() * 2.4,
          nz * (4.2 + Math.random() * 2.2) + sideZ * s * 2.2,
          16,
          3.8
        );
      }
      for (let i = 0; i < 5; i++) {
        const g = this.takeFxMesh(this.chunkGeo, this.goreMat);
        g.scale.setScalar(0.34 + Math.random() * 0.38);
        g.position.set(x, y + 0.26, z);
        pushObj(
          g,
          nx * (3.6 + Math.random() * 4.2) + (Math.random() - 0.5) * 3.4,
          3.5 + Math.random() * 3.2,
          nz * (3.6 + Math.random() * 4.2) + (Math.random() - 0.5) * 3.4,
          16,
          2.8
        );
      }
    }
  }

  /** Launches a shattered named general's real 3D helmet / beast pauldron / breastplate across the dirt! */
  spawnFlyingArmorPiece(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    zone: 'helm' | 'cuirass' | 'rPauldron' | 'lPauldron'
  ): void {
    const grp = new THREE.Group();
    if (zone === 'helm') {
      const dome = this.takeFxMesh(this.helmGeo, this.bronzeMat);
      dome.scale.set(1.55, 1.45, 1.55);
      grp.add(dome);
      const brim = this.takeFxMesh(this.pauldronGeo, this.helmIronMat);
      brim.scale.set(1.25, 0.72, 1.25);
      brim.position.y = -0.06;
      grp.add(brim);
    } else if (zone === 'cuirass') {
      const front = this.takeFxMesh(this.plateGeo, this.helmIronMat);
      front.scale.set(1.65, 1.55, 1.4);
      grp.add(front);
      const boss = this.takeFxMesh(this.pauldronGeo, this.bronzeMat);
      boss.scale.set(0.8, 0.35, 0.8);
      boss.rotation.x = Math.PI * 0.5;
      boss.position.z = 0.06;
      grp.add(boss);
    } else {
      const pad = this.takeFxMesh(this.pauldronGeo, this.bronzeMat);
      pad.scale.set(1.45, 1.15, 1.45);
      grp.add(pad);
      const plate = this.takeFxMesh(this.plateGeo, this.helmIronMat);
      plate.scale.set(0.95, 0.9, 0.8);
      plate.position.y = -0.14;
      grp.add(plate);
    }
    grp.position.set(x, y, z);
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    if (this.debris.length >= 165) {
      const old = this.debris.shift()!;
      this.group.remove(old.mesh);
    }
    this.group.add(grp);
    this.debris.push({
      mesh: grp,
      vx: nx * 6.4 + (Math.random() - 0.5) * 2.4,
      vy: zone === 'helm' ? 7.8 : 5.6,
      vz: nz * 6.4 + (Math.random() - 0.5) * 2.4,
      rx: (Math.random() - 0.5) * 18,
      ry: (Math.random() - 0.5) * 18,
      rz: (Math.random() - 0.5) * 18,
      age: 0,
      maxAge: 6.2,
      bounces: 0,
    });
  }

  private spawnHealingBun(x: number, z: number): void {
    const g = new THREE.Group();
    const y = this.heightAt(x, z);
    const bun = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xf8eed4, roughness: 0.72, emissive: 0x523c16, emissiveIntensity: 0.45 })
    );
    bun.scale.set(1.12, 0.78, 1.12);
    g.add(bun);
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.48, 20),
      new THREE.MeshBasicMaterial({
        color: 0x7ef5a8,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.rotation.x = -Math.PI * 0.5;
    halo.position.y = -0.32;
    g.add(halo);
    g.position.set(x, y + 0.45, z);
    this.group.add(g);
    this.pickups.push({ mesh: g, x, y, z, kind: 'bun', age: 0, alive: true });
  }

  /** Persistent cracked ground crater with glowing magma/dragon-qi veins & upheaved 3D stones! */
  spawnCrater(x: number, z: number, radius: number, accentHex = 0xff4a24): void {
    let discMat = this.craterMatCache.get(accentHex);
    if (!discMat) {
      let tex = this.craterTexCache.get(accentHex);
      if (!tex) {
        tex = createCraterTexture(accentHex);
        this.craterTexCache.set(accentHex, tex);
      }
      discMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      this.craterMatCache.set(accentHex, discMat);
    }

    let g = this.craterPool.pop();
    if (!g) {
      g = new THREE.Group();
      g.userData.skipAO = true;
      const disc = new THREE.Mesh(this.telePlaneGeo, discMat);
      disc.rotation.x = -Math.PI * 0.5;
      g.add(disc);
    }
    g.visible = true;
    g.position.set(x, this.heightAt(x, z), z);

    const disc = g.children[0] as THREE.Mesh;
    disc.material = discMat;
    disc.scale.setScalar(radius * 1.125);
    disc.rotation.z = Math.random() * Math.PI * 2;
    disc.position.y = 0.06;

    // Upheaved jagged rock rim chunks around the crater (rock children are already owned by the rig —
    // they are re-placed for the new crater instead of allocating a fresh pile every cast).
    const rimCount = Math.min(12, Math.max(6, Math.round(radius * 2.2)));
    const rocks = g.children.length - 1;
    if (rocks < rimCount) {
      for (let i = rocks; i < rimCount; i++) g.add(new THREE.Mesh(this.chunkGeo, this.rockMat));
    }
    for (let i = 0; i < rimCount; i++) {
      const rock = g.children[i + 1];
      const a = (i / rimCount) * Math.PI * 2 + Math.random() * 0.25;
      const dist = radius * (0.68 + Math.random() * 0.28);
      const sc = 0.8 + Math.random() * 1.15;
      rock.visible = true;
      rock.scale.set(sc * 1.25, sc * 0.72, sc);
      rock.position.set(Math.cos(a) * dist, 0.08 + sc * 0.04, Math.sin(a) * dist);
      rock.rotation.set(Math.random() * 1.2, a, Math.random() * 0.8);
    }
    for (let i = rimCount; i < g.children.length - 1; i++) g.children[i + 1].visible = false;

    this.group.add(g);
    this.craters.push(g);

    if (this.craters.length > 14) {
      const old = this.craters.shift()!;
      this.group.remove(old);
      old.visible = false;
      if (this.craterPool.length < 14) this.craterPool.push(old);
    }

    // Spray rock chunks violently upward!
    this.spawnDebrisBurst(x, this.heightAt(x, z) + 0.35, z, 1, 0, 10, 'rock', 9.2 + radius * 0.8);
  }

  /** AAA Dual-pass GLSL sumi-e ink + molten thermodynamic ground slam shockwave */
  spawnSlamRing(origin: THREE.Vector3, radius: number, colorHex: number, duration = 0.56): void {
    this.inkFx.spawnSlamShockwave(origin, radius, colorHex, duration);
  }

  /** Sculpted 3D counter-spinning ink-flame crescent blade hurricane! */
  spawnCycloneVFX(origin: THREE.Vector3, radius: number, colorHex: number): void {
    this.inkFx.spawnCycloneVortex(origin, radius, colorHex);
  }

  /** Dramatic Musou Awakening towering helical flame & dark sumi-e vortex pillar! */
  spawnMusouDome(origin: THREE.Vector3, radius: number, colorHex: number): void {
    this.inkFx.spawnFlamePillar(origin, radius, colorHex, 0.86);
    this.spawnCrater(origin.x, origin.z, Math.min(4.8, radius * 0.48), colorHex);
  }

  /** Launch a physical travelling sculpted 3D GLSL ink-flame crescent (horizontal, vertical, or X-cross wave!) */
  spawnShockwaveArc(opts: {
    side: 'ally' | 'foe';
    sourceHeroId: string;
    origin: THREE.Vector3;
    dirX: number;
    dirZ: number;
    speed: number;
    width: number;
    range: number;
    damage: number;
    fortDamage?: number;
    colorHex: number;
    vertical?: boolean;
    crossWave?: boolean;
    unblockable?: boolean;
  }): void {
    const len = Math.hypot(opts.dirX, opts.dirZ) || 1;
    const dx = opts.dirX / len;
    const dz = opts.dirZ / len;
    const yaw = Math.atan2(dx, dz);

    // Hard FX budget: each travelling wave is a large additive shader quad. Four officers + the player all
    // firing at once used to push draw calls from ~1.1k to ~2.4k in a single second, which is exactly when the
    // frame stalls. Anything past the budget is simply not drawn (no visual penalty at that density).
    if (this.shockwaves.length >= 8) {
      const oldest = this.shockwaves.shift()!;
      this.group.remove(oldest.mesh);
      if (oldest.shaderMats) this.inkFx.releaseShaderMaterials(oldest.shaderMats);
      oldest.ownedGeos?.forEach((gg) => gg.dispose());
    }

    const style = opts.crossWave ? 'cross' : opts.vertical ? 'vertical' : 'horizontal';
    const { group: g, mats: shaderMats, geos: ownedGeos } = this.inkFx.buildTravelingArcGroup(
      opts.width,
      opts.colorHex,
      style
    );
    const y = this.heightAt(opts.origin.x, opts.origin.z);
    g.position.set(opts.origin.x, y, opts.origin.z);
    g.rotation.y = yaw;
    this.group.add(g);

    this.inkFx.spawnEmbers(
      new THREE.Vector3(opts.origin.x, y + 1.1, opts.origin.z),
      10,
      opts.colorHex,
      7.5,
      2.6,
      opts.width * 0.25
    );
    this.inkFx.spawnFlashLight(opts.origin.x, y + 1.2, opts.origin.z, opts.colorHex, 14, 15, 0.2);

    this.shockwaves.push({
      id: this.nextId++,
      side: opts.side,
      sourceHeroId: opts.sourceHeroId,
      mesh: g,
      x: opts.origin.x,
      y,
      z: opts.origin.z,
      dx,
      dz,
      speed: opts.speed,
      width: opts.width,
      damage: opts.damage,
      fortDamage: opts.fortDamage ?? 24,
      colorHex: opts.colorHex,
      age: 0,
      maxAge: opts.range / Math.max(2, opts.speed),
      unblockable: opts.unblockable ?? true,
      hitPlayer: false,
      hitHeroIds: new Set<string>(),
      scorchCd: 0,
      alive: true,
      shaderMats,
      ownedGeos,
    });
  }

  /** Launch a blazing heavy war arrow (`辕门射戟` — dodgeable or `[E]` parryable!) */
  spawnFlamingArrow(opts: {
    side: 'ally' | 'foe';
    sourceHeroId: string;
    origin: THREE.Vector3;
    dirX: number;
    dirZ: number;
    speed: number;
    range: number;
    damage: number;
    colorHex?: number;
  }): void {
    const len = Math.hypot(opts.dirX, opts.dirZ) || 1;
    const dx = opts.dirX / len;
    const dz = opts.dirZ / len;
    const col = opts.colorHex ?? 0xff4a18;
    const g = new THREE.Group();
    g.userData.skipAO = true;

    const glowMat = new THREE.MeshBasicMaterial({
      color: col,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const shaft = new THREE.Mesh(this.arrowShaftGeo, this.arrowCoreMat);
    const tip = new THREE.Mesh(this.arrowTipGeo, this.arrowCoreMat);
    tip.position.z = 0.82;
    const trail = new THREE.Mesh(this.arrowTrailGeo, glowMat);
    trail.position.z = -0.95;
    g.add(shaft, tip, trail);

    const y = this.heightAt(opts.origin.x, opts.origin.z);
    g.position.set(opts.origin.x, y + 1.55, opts.origin.z);
    g.rotation.y = Math.atan2(dx, dz);
    this.group.add(g);

    this.shockwaves.push({
      id: this.nextId++,
      side: opts.side,
      sourceHeroId: opts.sourceHeroId,
      mesh: g,
      x: opts.origin.x,
      y,
      z: opts.origin.z,
      dx,
      dz,
      speed: opts.speed,
      width: 1.45,
      damage: opts.damage,
      fortDamage: 16,
      colorHex: col,
      age: 0,
      maxAge: opts.range / Math.max(4, opts.speed),
      unblockable: false, // Players CAN deflect Lu Bu's flaming arrows with [E]!
      hitPlayer: false,
      hitHeroIds: new Set<string>(),
      scorchCd: 0,
      alive: true,
      isArrow: true,
    });
  }

  /** Launch a low expanding molten shockwave ring (Lu Bu `灭世赤环` — dodge or jump over it!) */
  spawnExpandingHazardRing(opts: {
    side: 'ally' | 'foe';
    sourceHeroId: string;
    origin: THREE.Vector3;
    maxRadius: number;
    speed: number;
    damage: number;
    colorHex: number;
  }): void {
    const mat = createTelegraphShaderMaterial(opts.colorHex);
    const mesh = new THREE.Mesh(this.telePlaneGeo, mat);
    mesh.rotation.x = -Math.PI * 0.5;
    const gy = this.heightAt(opts.origin.x, opts.origin.z);
    mesh.position.set(opts.origin.x, gy + 0.24, opts.origin.z);
    mesh.scale.setScalar(1.2);
    this.group.add(mesh);

    this.inkFx.spawnSlamShockwave(opts.origin, opts.maxRadius * 0.42, opts.colorHex, 0.45);
    this.hazardRings.push({
      id: this.nextId++,
      side: opts.side,
      sourceHeroId: opts.sourceHeroId,
      x: opts.origin.x,
      z: opts.origin.z,
      radius: 1.2,
      maxRadius: opts.maxRadius,
      speed: opts.speed,
      damage: opts.damage,
      colorHex: opts.colorHex,
      hitPlayer: false,
      mesh,
      mat,
      age: 0,
      maxAge: opts.maxRadius / Math.max(3, opts.speed),
      alive: true,
    });
  }

  /** Render a custom GLSL ink-brush ground hazard telegraph ring (supports white/red/gold color codes!) */
  showTelegraphCircle(key: string, x: number, z: number, radius: number, progress: number, colorHex: number): void {
    let entry = this.telegraphs.get(key);
    if (!entry) {
      const mat = createTelegraphShaderMaterial(colorHex);
      const mesh = new THREE.Mesh(this.telePlaneGeo, mat);
      mesh.rotation.x = -Math.PI * 0.5;
      this.group.add(mesh);
      entry = { mesh, mat, lastUsedFrame: this.frameCounter };
      this.telegraphs.set(key, entry);
    }
    entry.lastUsedFrame = this.frameCounter;
    const y = this.heightAt(x, z) + 0.16;
    entry.mesh.visible = true;
    entry.mesh.position.set(x, y, z);
    entry.mesh.scale.setScalar(radius);
    (entry.mat.uniforms.uColor as { value: THREE.Color }).value.setHex(colorHex);
    (entry.mat.uniforms.uProgress as { value: number }).value = Math.max(0.02, Math.min(1, progress));
    (entry.mat.uniforms.uTime as { value: number }).value = this.frameCounter * 0.016;
  }

  /** Step all debris physics, pickups, shockwaves, hazard rings, GLSL ink VFX & auto-hide stale telegraph discs */
  update(
    dt: number,
    t: number,
    playerPos: THREE.Vector3,
    onCollectBun: () => void,
    onWaveCheck: (w: ActiveShockwave) => void,
    cameraPos?: THREE.Vector3,
    onHazardRingCheck?: (hr: ActiveHazardRing) => void
  ): void {
    this.frameCounter++;
    this.inkFx.update(dt, t, cameraPos ?? playerPos);

    // Prop shake decay
    for (const p of this.props) {
      if (!p.alive) continue;
      if (p.hitCd > 0) p.hitCd = Math.max(0, p.hitCd - dt);
      if (p.shake > 0) {
        p.shake = Math.max(0, p.shake - dt);
        p.mesh.rotation.z = Math.sin(t * 60) * p.shake * 0.45;
      } else if (p.mesh.rotation.z !== 0) {
        p.mesh.rotation.z = 0;
      }
    }

    // Ballistic tumbling debris
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.age += dt;
      if (d.age >= d.maxAge) {
        this.group.remove(d.mesh);
        this.debris.splice(i, 1);
        if (this.debrisPool.length < 96) {
          d.mesh.visible = false;
          this.debrisPool.push(d.mesh);
        }
        continue;
      }
      d.vy -= 19.5 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;

      const gy = this.heightAt(d.mesh.position.x, d.mesh.position.z) + 0.08;
      if (d.mesh.position.y < gy) {
        d.mesh.position.y = gy;
        if (d.bounces < 2 && Math.abs(d.vy) > 1.8) {
          d.vy = -d.vy * 0.36;
          d.vx *= 0.56;
          d.vz *= 0.56;
          d.rx *= 0.5;
          d.ry *= 0.5;
          d.rz *= 0.5;
          d.bounces++;
        } else {
          d.vy = 0;
          d.vx *= Math.exp(-dt * 9);
          d.vz *= Math.exp(-dt * 9);
          d.rx *= Math.exp(-dt * 9);
          d.ry *= Math.exp(-dt * 9);
          d.rz *= Math.exp(-dt * 9);
        }
      }
      const fadeStart = d.maxAge - 0.6;
      if (d.age > fadeStart) {
        const s = Math.max(0.01, 1 - (d.age - fadeStart) / 0.6);
        d.mesh.scale.multiplyScalar(Math.pow(s, dt * 3.5));
      }
    }

    // Floating healing buns (肉包)
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      if (!pk.alive) continue;
      pk.age += dt;
      pk.mesh.position.y = pk.y + 0.45 + Math.sin(t * 4.2 + i) * 0.08;
      pk.mesh.rotation.y += dt * 1.8;
      if (Math.hypot(playerPos.x - pk.x, playerPos.z - pk.z) < 1.95) {
        pk.alive = false;
        this.group.remove(pk.mesh);
        this.pickups.splice(i, 1);
        onCollectBun();
      }
    }

    // Travelling 3D sculpted GLSL crescent shockwaves & flaming arrows
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const w = this.shockwaves[i];
      w.age += dt;
      if (w.age >= w.maxAge || !w.alive) {
        this.group.remove(w.mesh);
        if (w.shaderMats) this.inkFx.releaseShaderMaterials(w.shaderMats);
        if (w.isArrow) {
          w.mesh.traverse((o) => {
            if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial && o.material !== this.arrowCoreMat) {
              o.material.dispose();
            }
          });
        }
        w.ownedGeos?.forEach((g) => g.dispose());
        this.shockwaves.splice(i, 1);
        continue;
      }
      w.x += w.dx * w.speed * dt;
      w.z += w.dz * w.speed * dt;
      w.y = this.heightAt(w.x, w.z);
      w.mesh.position.set(w.x, w.isArrow ? w.y + 1.55 : w.y, w.z);
      const lifeRatio = w.age / w.maxAge;
      if (!w.isArrow) {
        const grow = 1 + lifeRatio * 0.42;
        w.mesh.scale.set(grow, 1 + lifeRatio * 0.14, grow);
      }
      if (w.shaderMats) {
        const dissolve = lifeRatio > 0.65 ? (lifeRatio - 0.65) / 0.35 : 0;
        for (const m of w.shaderMats) {
          m.uniforms.uTime.value = t;
          m.uniforms.uProgress.value = dissolve;
        }
      } else if (lifeRatio > 0.72) {
        const op = Math.max(0, (1 - lifeRatio) / 0.28);
        w.mesh.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) {
            o.material.opacity = op * 0.9;
          }
        });
      }

      // Smash destructible crates / barricades / pillars straight in its path!
      if (!w.isArrow) {
        this.damagePropsInRadius(w.x, w.z, w.width * 0.62, w.damage * 1.4, 12.5);
      }
      w.scorchCd -= dt;
      if (w.scorchCd <= 0) {
        w.scorchCd = w.isArrow ? 0.08 : 0.12;
        if (w.isArrow) {
          this.tmpVfxOrigin.set(w.x, w.y + 1.55, w.z);
          this.inkFx.spawnEmbers(this.tmpVfxOrigin, 2, w.colorHex, 2.2, 1.2, 0.15);
        } else {
          this.spawnDebrisBurst(w.x, w.y + 0.15, w.z, w.dx, w.dz, 2, 'rock', 5.8);
          this.tmpVfxOrigin.set(w.x, w.y + 0.65, w.z);
          this.inkFx.spawnEmbers(this.tmpVfxOrigin, 3, w.colorHex, 3.6, 2.5, w.width * 0.28);
          this.inkFx.spawnSparkStreaks(this.tmpVfxOrigin, 2, w.colorHex, 9.5, 3.4, w.width * 0.25, -w.dx, -w.dz, 0.55);
        }
      }
      onWaveCheck(w);
    }

    // Expanding low molten hazard rings (Lu Bu `灭世赤环` — dodge or jump over!)
    for (let i = this.hazardRings.length - 1; i >= 0; i--) {
      const hr = this.hazardRings[i];
      hr.age += dt;
      if (hr.age >= hr.maxAge || !hr.alive) {
        this.group.remove(hr.mesh);
        hr.mat.dispose();
        this.hazardRings.splice(i, 1);
        continue;
      }
      hr.radius += hr.speed * dt;
      hr.mesh.scale.setScalar(hr.radius);
      (hr.mat.uniforms.uTime as { value: number }).value = t * 2.2;
      (hr.mat.uniforms.uProgress as { value: number }).value = 0.94;
      onHazardRingCheck?.(hr);
    }

    // Expanding rings & domes
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.group.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const u = r.age / r.maxAge;
      const ease = 1 - Math.pow(1 - u, 3);
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startScale, r.endScale, ease));
      r.mesh.position.y += r.riseSpeed * dt;
      r.mesh.rotation.z += r.spinSpeed * dt;
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = r.baseOpacity * (1 - u * u);
    }

    // Step persistent burning Fire-Oil Seas (连环火海 — chain-ignites adjacent oil jars & burns enemies!)
    for (let i = this.firePatches.length - 1; i >= 0; i--) {
      const fp = this.firePatches[i];
      fp.age += dt;
      if (fp.age >= fp.maxAge) {
        this.group.remove(fp.group);
        fp.flameMat.dispose();
        (fp.glow.material as THREE.Material).dispose();
        this.firePatches.splice(i, 1);
        continue;
      }
      if (!fp.chainChecked && fp.age > 0.22) {
        fp.chainChecked = true;
        this.damagePropsInRadius(fp.x, fp.z, fp.radius + 1.35, 34, 6.5);
      }
      const env = Math.min(1, fp.age * 4) * Math.min(1, (fp.maxAge - fp.age) * 0.85);
      (fp.glow.material as THREE.MeshBasicMaterial).opacity = (0.28 + Math.sin(fp.age * 11 + i) * 0.06) * env;
      fp.flameMat.uniforms.uTime.value = fp.age * 1.45 + i * 1.7;
      fp.flameMat.uniforms.uIntensity.value = 1.05 * env;
      for (let k = 0; k < fp.flames.length; k++) {
        const fl = fp.flames[k];
        const bs = fp.baseScales[k];
        const flicker = 0.86 + Math.sin(fp.age * (9 + (k % 4) * 2.2) + k * 1.7) * 0.18;
        fl.scale.set(bs.r, bs.h * flicker * env, bs.r);
        fl.rotation.y += dt * (k % 2 === 0 ? 0.9 : -0.8);
      }
      this.onFirePatchTick?.(fp.x, fp.z, fp.radius, dt);
    }

    // Hide any telegraph disc not refreshed this frame
    for (const entry of this.telegraphs.values()) {
      if (entry.lastUsedFrame < this.frameCounter - 1) {
        entry.mesh.visible = false;
      }
    }
  }

  hideAllTelegraphs(): void {
    for (const entry of this.telegraphs.values()) {
      entry.mesh.visible = false;
    }
  }

  dispose(): void {
    this.inkFx.dispose();
    this.telePlaneGeo.dispose();
    for (const entry of this.telegraphs.values()) entry.mat.dispose();
    this.telegraphs.clear();
    for (const hr of this.hazardRings) hr.mat.dispose();
    this.hazardRings.length = 0;
    for (const fp of this.firePatches) {
      fp.flameMat.dispose();
      (fp.glow.material as THREE.Material).dispose();
    }
    this.firePatches.length = 0;
    this.fireSheetGeo.dispose();
    this.fireGlowGeo.dispose();
    this.scene.remove(this.group);
    this.plankGeo.dispose();
    this.chunkGeo.dispose();
    this.shardGeo.dispose();
    this.helmGeo.dispose();
    this.headGeo.dispose();
    this.stumpGeo.dispose();
    this.limbGeo.dispose();
    this.plateGeo.dispose();
    this.pauldronGeo.dispose();
    this.ceramicMat.dispose();
    this.emberMat.dispose();
    this.rockMat.dispose();
    this.oilJarMat.dispose();
    this.goreMat.dispose();
    this.boneMat.dispose();
    this.helmIronMat.dispose();
    this.skinToneMat.dispose();
    this.sleeveClothMat.dispose();
    for (const tex of this.craterTexCache.values()) tex.dispose();
    this.craterTexCache.clear();
  }
}
