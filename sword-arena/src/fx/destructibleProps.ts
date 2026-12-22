import * as THREE from 'three';
import {
  applyBannerWind,
  getPotteryGlazeTextures,
  getSoftParticleSpriteTexture,
  stampGrassScorch,
  stampGrassSlashMow,
  stampGrassTrample,
  type TKMaterialBank,
} from '../scene/tkMaterials.ts';
import { mergeRigidPivotByMaterial } from '../render/staticBatch.ts';

export type DestructibleKind =
  | 'oil_jar'
  | 'wine_jar'
  | 'barricade'
  | 'supply_crate'
  | 'brazier_prop'
  | 'flagpole'
  | 'stone_pillar';

export interface DestructibleProp {
  id: number;
  kind: DestructibleKind;
  x: number;
  y: number;
  z: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Toppling flagpole / cracked wobble animation */
  wobble: number;
  toppleAngle: number;
  toppleAxisX: number;
  toppleAxisZ: number;
  toppling: boolean;
  toppleLife: number;
  mesh: THREE.Group;
  pendingChainTimer: number; // > 0 means about to chain-detonate!
}

export type InteractiveNodeKind =
  | 'stratagem'
  | 'catapult'
  | 'ballista'
  | 'ladder_up'
  | 'ladder_down'
  | 'gate_winch';

export interface InteractiveNode {
  id: string;
  kind: InteractiveNodeKind;
  label: string;
  subLabel: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  cooldown: number;
  maxCooldown: number;
  usedOnce: boolean;
  oneShot: boolean;
  /** Teleport target for assault ladders */
  targetPos?: THREE.Vector3;
  /** Visual marker ring + beacon */
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  armMesh?: THREE.Object3D;
  fireAnim: number;
}

export interface PhysicsImpactEvent {
  type:
    | 'explosion'
    | 'heal_wine'
    | 'crate_loot'
    | 'brazier_fire'
    | 'stone_shatter'
    | 'wood_break'
    | 'flood_wave'
    | 'ice_collapse'
    | 'bridge_cut'
    | 'gate_winch'
    | 'siege_hit';
  x: number;
  y: number;
  z: number;
  radius: number;
  damage: number;
  postureDamage: number;
  gateDamage: number;
  moraleDelta: number; // positive boosts ally morale / hurts foe morale
  slowSec?: number;
  label?: string;
}

interface DebrisBody {
  active: boolean;
  pool: 0 | 1 | 2 | 3; // 0=wood, 1=clay, 2=stone, 3=ember/leaf
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  avx: number;
  avy: number;
  avz: number;
  sx: number;
  sy: number;
  sz: number;
  life: number;
  maxLife: number;
  restitution: number;
}

interface ActiveProjectile {
  kind: 'boulder' | 'bolt' | 'fire_cart';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  mesh: THREE.Mesh;
}

interface ActiveSurgeWave {
  kind: 'flood' | 'fire_wall';
  x: number;
  y: number;
  z: number;
  vz: number;
  life: number;
  maxLife: number;
  tickAccum: number;
  mesh: THREE.Mesh;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Unified WebGL2-safe Battlefield Physics & Destructible World:
 *  - 7 breakable prop archetypes (oil jar chain-detonation, wine jar heal, barricade, crate, brazier, snapping flagpole, stone stele)
 *  - 4 GPU-instanced rigid-body debris pools (up to 360 tumbling, terrain-bouncing shards in ONLY 4 draw calls!)
 *  - All-6-maps dynamic stratagem terrain points (B1)
 *  - Operable siege catapults, heavy ballistas, rampart assault ladders & gate winches (B3)
 *  - Zero extra dynamic PointLights (preserves constant shader-light budget!)
 */
export class BattlefieldPhysicsWorld {
  readonly group = new THREE.Group();
  readonly props: DestructibleProp[] = [];
  readonly nodes: InteractiveNode[] = [];
  private readonly heightAt: (x: number, z: number) => number;
  private readonly battleId: string;
  private readonly gateZ: number;

  // Shared disposable geos/mats
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];

  // 4 GPU-instanced debris pools (wood, clay, stone, ember/petal)
  private readonly debrisInsts: THREE.InstancedMesh[] = [];
  private readonly poolCaps = [140, 90, 70, 60] as const;
  private readonly bodies: DebrisBody[] = [];
  private readonly poolCursor = [0, 0, 0, 0];
  private readonly dummy = new THREE.Object3D();
  private readonly tmpCol = new THREE.Color();

  // Active ballistic projectiles (catapult flaming boulders, ballista piercing bolts, Hulao fire-cart)
  private readonly projectiles: ActiveProjectile[] = [];
  // Active environmental surges (Fancheng flood wave, Changban bridge fire wall)
  private readonly surges: ActiveSurgeWave[] = [];
  // Short-lived shockwave rings (zero lights!)
  private readonly rings: Array<{ mesh: THREE.Mesh; life: number; maxLife: number; maxScale: number }> = [];
  private readonly ringGeo: THREE.PlaneGeometry;
  private readonly boulderGeo: THREE.DodecahedronGeometry;
  private readonly boltGeo: THREE.CylinderGeometry;
  private readonly fireMat: THREE.MeshBasicMaterial;
  private readonly waterMat: THREE.MeshBasicMaterial;
  private readonly shockMat: THREE.MeshBasicMaterial;
  private readonly iceMat: THREE.MeshStandardMaterial;

  // Shared prop stats for QA & HUD
  destroyedCount = 0;
  private elapsed = 0;

  constructor(
    battleId: string,
    gateZ: number,
    heightAt: (x: number, z: number) => number,
    hasFortressWall: boolean,
    mats?: TKMaterialBank
  ) {
    this.group.name = 'battlefield-physics-world';
    this.battleId = battleId;
    this.gateZ = gateZ;
    this.heightAt = heightAt;

    const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.ownedGeos.push(g);
      return g;
    };
    const regMat = <T extends THREE.Material>(m: T): T => {
      this.ownedMats.push(m);
      return m;
    };

    // Soft feathered fiery shockwave ring texture (eliminates hard geometric frisbee edges!)
    const ringCanvas = document.createElement('canvas');
    ringCanvas.width = ringCanvas.height = 128;
    const rCtx = ringCanvas.getContext('2d')!;
    const rGrad = rCtx.createRadialGradient(64, 64, 18, 64, 64, 62);
    rGrad.addColorStop(0.0, 'rgba(255,255,255,0.0)');
    rGrad.addColorStop(0.45, 'rgba(255,230,180,0.08)');
    rGrad.addColorStop(0.72, 'rgba(255,255,255,0.92)');
    rGrad.addColorStop(0.86, 'rgba(255,190,110,0.48)');
    rGrad.addColorStop(1.0, 'rgba(255,120,40,0.0)');
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(0, 0, 128, 128);
    const softRingTex = new THREE.CanvasTexture(ringCanvas);
    softRingTex.colorSpace = THREE.SRGBColorSpace;

    // Shared FX geometries & materials
    this.ringGeo = regGeo(new THREE.PlaneGeometry(2.0, 2.0));
    this.ringGeo.rotateX(-Math.PI * 0.5);
    this.boulderGeo = regGeo(new THREE.DodecahedronGeometry(0.68, 0));
    this.boltGeo = regGeo(new THREE.CylinderGeometry(0.08, 0.11, 3.2, 6));
    this.boltGeo.rotateX(Math.PI * 0.5);
    this.fireMat = regMat(
      new THREE.MeshBasicMaterial({
        color: 0xff7b28,
        transparent: true,
        opacity: 0.90,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.waterMat = regMat(
      new THREE.MeshBasicMaterial({
        color: 0x7fd4ee,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.shockMat = regMat(
      new THREE.MeshBasicMaterial({
        color: 0xffb858,
        map: softRingTex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.iceMat = regMat(
      new THREE.MeshStandardMaterial({
        color: 0xbce6ff,
        roughness: 0.22,
        metalness: 0.12,
        emissive: 0x224c68,
        emissiveIntensity: 0.25,
      })
    );

    // ── Build 4 InstancedMesh Debris Pools (4 draw calls total!) ──
    const dWoodGeo = regGeo(new THREE.BoxGeometry(0.14, 0.06, 0.58));
    const dClayGeo = regGeo(new THREE.OctahedronGeometry(0.16, 0));
    const dStoneGeo = regGeo(new THREE.DodecahedronGeometry(0.24, 0));
    const dEmberGeo = regGeo(new THREE.PlaneGeometry(0.30, 0.30));

    const potTex = getPotteryGlazeTextures();
    const dWoodMat = regMat(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: mats?.hanTimber.map ?? null,
      normalMap: mats?.hanTimber.normalMap ?? null,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.88,
      metalness: 0.05,
    }));
    const dClayMat = regMat(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: potTex.map,
      normalMap: potTex.normalMap,
      roughnessMap: potTex.roughnessMap,
      roughness: 0.56,
      metalness: 0.10,
    }));
    const dStoneMat = regMat(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: mats?.stonePaving.map ?? null,
      normalMap: mats?.stonePaving.normalMap ?? null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.94,
      metalness: 0.02,
    }));
    const dEmberMat = regMat(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        map: getSoftParticleSpriteTexture(),
        alphaTest: 0.02,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    const poolDefs: Array<[THREE.BufferGeometry, THREE.Material, number]> = [
      [dWoodGeo, dWoodMat, this.poolCaps[0]],
      [dClayGeo, dClayMat, this.poolCaps[1]],
      [dStoneGeo, dStoneMat, this.poolCaps[2]],
      [dEmberGeo, dEmberMat, this.poolCaps[3]],
    ];
    this.dummy.position.set(0, -999, 0);
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();

    poolDefs.forEach(([geo, mat, cap], pIdx) => {
      const im = new THREE.InstancedMesh(geo, mat, cap);
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = pIdx !== 3;
      im.userData.skipAO = true;
      this.tmpCol.setHex(pIdx === 0 ? 0x6f4d2e : pIdx === 1 ? 0x9b3624 : pIdx === 2 ? 0x8f887d : 0xff922e);
      for (let i = 0; i < cap; i++) {
        im.setMatrixAt(i, this.dummy.matrix);
        im.setColorAt(i, this.tmpCol);
        this.bodies.push({
          active: false,
          pool: pIdx as 0 | 1 | 2 | 3,
          x: 0, y: -999, z: 0,
          vx: 0, vy: 0, vz: 0,
          rx: 0, ry: 0, rz: 0,
          avx: 0, avy: 0, avz: 0,
          sx: 1, sy: 1, sz: 1,
          life: 0, maxLife: 1,
          restitution: 0.4,
        });
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      this.debrisInsts.push(im);
      this.group.add(im);
    });

    // ── Shared Destructible Prop Materials & Geometries (v9.9 Full PBR Surface Detail, +0 Draw Calls!) ──
    const oilMat = regMat(new THREE.MeshStandardMaterial({
      color: 0x8f221b,
      map: potTex.map,
      normalMap: potTex.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: potTex.roughnessMap,
      roughness: 0.42,
      metalness: 0.12,
    }));
    const oilBandMat = regMat(new THREE.MeshStandardMaterial({
      color: 0xe6a43e,
      map: mats?.agedBronze.map ?? null,
      normalMap: mats?.agedBronze.normalMap ?? null,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.42,
      metalness: 0.54,
      emissive: 0x451a00,
      emissiveIntensity: 0.42,
    }));
    const wineMat = regMat(new THREE.MeshStandardMaterial({
      color: 0x468f78,
      map: potTex.map,
      normalMap: potTex.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: potTex.roughnessMap,
      roughness: 0.34,
      metalness: 0.10,
      emissive: 0x0c2e22,
      emissiveIntensity: 0.30,
    }));
    const woodMat = regMat(new THREE.MeshStandardMaterial({
      color: mats ? 0xcbb394 : 0x5c3e24,
      map: mats?.hanTimber.map ?? null,
      normalMap: mats?.hanTimber.normalMap ?? null,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: mats?.hanTimber.roughnessMap ?? null,
      roughness: 0.88,
      metalness: 0.04,
    }));
    const ironMat = regMat(new THREE.MeshStandardMaterial({
      color: mats ? 0x626872 : 0x3a3e44,
      map: mats?.forgedSteel.map ?? null,
      normalMap: mats?.forgedSteel.normalMap ?? null,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.46,
      metalness: 0.82,
    }));
    const stoneMat = regMat(new THREE.MeshStandardMaterial({
      color: battleId === 'tongguan' ? 0xabc6d8 : mats ? 0xa99e8f : 0x5d5346,
      map: mats?.cliffRock.map ?? null,
      normalMap: mats?.cliffRock.normalMap ?? null,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: mats?.cliffRock.roughnessMap ?? null,
      roughness: 0.92,
      metalness: 0.04,
    }));
    const coalMat = regMat(new THREE.MeshBasicMaterial({ color: 0xff6f1c }));
    const flagRedMat = regMat(new THREE.MeshStandardMaterial({
      color: 0xb22822,
      map: mats?.crimsonSilk.map ?? null,
      normalMap: mats?.crimsonSilk.normalMap ?? null,
      roughness: 0.76,
      side: THREE.DoubleSide,
    }));
    const flagGoldMat = regMat(new THREE.MeshStandardMaterial({
      color: 0xe0ae4f,
      map: mats?.crimsonSilk.normalMap ? mats.agedBronze.map : null,
      normalMap: mats?.crimsonSilk.normalMap ?? null,
      roughness: 0.58,
      metalness: 0.18,
      side: THREE.DoubleSide,
    }));
    applyBannerWind(flagRedMat, 1.4);
    applyBannerWind(flagGoldMat, 3.1);

    const jarGeo = regGeo(new THREE.CylinderGeometry(0.28, 0.32, 0.92, 10));
    const jarBellyGeo = regGeo(new THREE.SphereGeometry(0.42, 10, 8));
    const jarBandGeo = regGeo(new THREE.TorusGeometry(0.40, 0.045, 6, 12));
    jarBandGeo.rotateX(Math.PI * 0.5);
    const wickGeo = regGeo(new THREE.ConeGeometry(0.11, 0.28, 6));
    const beamGeo = regGeo(new THREE.BoxGeometry(2.6, 0.22, 0.22));
    const stakeGeo = regGeo(new THREE.CylinderGeometry(0.055, 0.09, 1.55, 6));
    const crateGeo = regGeo(new THREE.BoxGeometry(1.12, 0.88, 0.96));
    const crateStrapGeo = regGeo(new THREE.BoxGeometry(1.16, 0.10, 1.0));
    const bowlGeo = regGeo(new THREE.CylinderGeometry(0.62, 0.34, 0.44, 10));
    const coalGeo = regGeo(new THREE.DodecahedronGeometry(0.38, 0));
    const poleGeo = regGeo(new THREE.CylinderGeometry(0.055, 0.08, 4.4, 7));
    const pennantGeo = regGeo(new THREE.PlaneGeometry(1.35, 0.82, 4, 2));
    const pillarGeo = regGeo(new THREE.BoxGeometry(0.76, 2.35, 0.76));
    const pillarCapGeo = regGeo(new THREE.BoxGeometry(0.96, 0.26, 0.96));

    const spawnProp = (kind: DestructibleKind, x: number, z: number, yaw: number) => {
      const y = heightAt(x, z);
      if (y < -0.15 || y > 9.5) return;
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = yaw;

      let radius = 0.75;
      let maxHp = 22;

      if (kind === 'oil_jar') {
        const belly = new THREE.Mesh(jarBellyGeo, oilMat);
        belly.position.y = 0.46;
        belly.scale.set(1.02, 1.18, 1.02);
        const neck = new THREE.Mesh(jarGeo, oilMat);
        neck.position.y = 0.50;
        const band = new THREE.Mesh(jarBandGeo, oilBandMat);
        band.position.y = 0.52;
        const wick = new THREE.Mesh(wickGeo, coalMat);
        wick.position.y = 1.06;
        g.add(belly, neck, band, wick);
        radius = 0.82;
        maxHp = 14;
      } else if (kind === 'wine_jar') {
        const belly = new THREE.Mesh(jarBellyGeo, wineMat);
        belly.position.y = 0.44;
        belly.scale.set(0.98, 1.12, 0.98);
        const neck = new THREE.Mesh(jarGeo, wineMat);
        neck.position.y = 0.48;
        const band = new THREE.Mesh(jarBandGeo, flagGoldMat);
        band.position.y = 0.50;
        g.add(belly, neck, band);
        radius = 0.76;
        maxHp = 14;
      } else if (kind === 'barricade') {
        const beam = new THREE.Mesh(beamGeo, woodMat);
        beam.position.y = 0.58;
        g.add(beam);
        for (const sx of [-0.92, 0, 0.92]) {
          const s1 = new THREE.Mesh(stakeGeo, woodMat);
          s1.position.set(sx, 0.60, 0);
          s1.rotation.x = 0.58;
          const s2 = new THREE.Mesh(stakeGeo, woodMat);
          s2.position.set(sx, 0.60, 0);
          s2.rotation.x = -0.58;
          g.add(s1, s2);
        }
        radius = 1.48;
        maxHp = 32;
      } else if (kind === 'supply_crate') {
        const box = new THREE.Mesh(crateGeo, woodMat);
        box.position.y = 0.44;
        const s1 = new THREE.Mesh(crateStrapGeo, ironMat);
        s1.position.y = 0.22;
        const s2 = new THREE.Mesh(crateStrapGeo, ironMat);
        s2.position.y = 0.66;
        g.add(box, s1, s2);
        radius = 0.96;
        maxHp = 20;
      } else if (kind === 'brazier_prop') {
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2;
          const leg = new THREE.Mesh(stakeGeo, ironMat);
          leg.scale.set(0.75, 0.62, 0.75);
          leg.position.set(Math.cos(a) * 0.26, 0.46, Math.sin(a) * 0.26);
          leg.rotation.set(Math.sin(a) * 0.24, 0, -Math.cos(a) * 0.24);
          g.add(leg);
        }
        const bowl = new THREE.Mesh(bowlGeo, ironMat);
        bowl.position.y = 0.92;
        const coal = new THREE.Mesh(coalGeo, coalMat);
        coal.position.y = 1.12;
        coal.scale.set(1.1, 0.65, 1.1);
        g.add(bowl, coal);
        radius = 0.88;
        maxHp = 18;
      } else if (kind === 'flagpole') {
        const pole = new THREE.Mesh(poleGeo, woodMat);
        pole.position.y = 2.2;
        const flag = new THREE.Mesh(pennantGeo, z < 10 ? flagRedMat : flagGoldMat);
        flag.position.set(0.68, 3.72, 0);
        g.add(pole, flag);
        radius = 0.65;
        maxHp = 16;
      } else {
        const pil = new THREE.Mesh(pillarGeo, battleId === 'tongguan' ? this.iceMat : stoneMat);
        pil.position.y = 1.18;
        const cap = new THREE.Mesh(pillarCapGeo, battleId === 'tongguan' ? this.iceMat : stoneMat);
        cap.position.y = 2.42;
        g.add(pil, cap);
        radius = 0.95;
        maxHp = 54;
      }

      // v9.0 Merge identical-material rigid sub-meshes per prop (cuts ~250-350 DC across every map!)
      const prevGeos = new Set<THREE.BufferGeometry>(this.ownedGeos);
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const m = o as THREE.Mesh;
          if (kind === 'flagpole' || kind === 'oil_jar' || kind === 'wine_jar') m.castShadow = false;
        }
      });
      mergeRigidPivotByMaterial(g, { keepGeos: prevGeos });
      g.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const geo = (o as THREE.Mesh).geometry;
          if (geo && !prevGeos.has(geo)) this.ownedGeos.push(geo);
        }
      });

      this.group.add(g);
      this.props.push({
        id: this.props.length,
        kind,
        x, y, z,
        radius,
        hp: maxHp,
        maxHp,
        alive: true,
        wobble: 0,
        toppleAngle: 0,
        toppleAxisX: 0,
        toppleAxisZ: 1,
        toppling: false,
        toppleLife: 0,
        mesh: g,
        pendingChainTimer: 0,
      });
    };

    // ── Deterministic tactical placement (~54 tactile props including explosive oil-jar clusters!) ──
    const rnd = seeded(
      battleId.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 2026)
    );
    const inRiver = (z: number) =>
      (battleId === 'changban' && Math.abs(z - (gateZ + 9)) < 10.5) ||
      (battleId === 'xiaoyaojin' && Math.abs(z - (gateZ + 12)) < 14.0) ||
      (battleId === 'tongguan' && Math.abs(z - (gateZ + 10)) < 11.5);

    // 1. 火油坛：只保留草坪/侧翼的少量连锁点，门口主通道改用工程冲车（见 buildSiegeAndLadders）。
    //    原来 7 组 × 2~3 个坛子堆在主战线上，爆炸与破碎特效叠在一起既乱又贵。
    const clusterCoords: Array<[number, number]> = [
      [-13, 26], [14, 10], [-15, -14],
    ];
    for (const [cx, cz] of clusterCoords) {
      if (inRiver(cz)) continue;
      spawnProp('oil_jar', cx, cz, rnd() * Math.PI * 2);
      if (rnd() < 0.55) spawnProp('supply_crate', cx - 1.5, cz + 0.9, rnd() * Math.PI);
    }

    // 2. Wine Jars (jade heal amphorae tucked near flank checkpoints & duel rings!)
    for (const [wx, wz] of [[-15, 42], [16, 12], [-17, -18], [16, -38], [-12, -64]]) {
      if (inRiver(wz)) continue;
      spawnProp('wine_jar', wx, wz, rnd() * Math.PI * 2);
    }

    // 3. Forward Barricades (smash right through them on horseback!)
    for (const [bx, bz, yaw] of [
      [-8, 18, 0.25], [8, 18, -0.25], [-16, -2, 0.35], [16, -2, -0.35],
      [-7, -24, 0.12], [7, -24, -0.12], [-13, -52, 0.28], [13, -52, -0.28],
    ] as Array<[number, number, number]>) {
      if (inRiver(bz)) continue;
      spawnProp('barricade', bx, bz, yaw);
    }

    // 4. Braziers, Flagpoles & Breakable Stone Steles / Ice Pillars framing the battlefield avenue
    for (const z of [44, 20, -4, -30, -56]) {
      if (inRiver(z)) continue;
      spawnProp('brazier_prop', -12.5 + (rnd() - 0.5) * 2.5, z, rnd() * Math.PI * 2);
      spawnProp('flagpole', 13.5 + (rnd() - 0.5) * 2.5, z - 2, rnd() * 0.4);
      if (Math.abs(z) <= 34) {
        spawnProp('stone_pillar', (z > 0 ? 19 : -19), z + 3, rnd() * 0.4);
      }
    }

    // Extra dense supply depot on Guandu (Wuchao grain camp!)
    if (battleId === 'guandu') {
      for (let i = 0; i < 8; i++) {
        const sx = (i % 2 === 0 ? -24 : 24) + (rnd() - 0.5) * 8;
        const sz = -10 - Math.floor(i / 2) * 16;
        // 粮仓区改成“军粮箱为主、火油坛为辅”，避免连环爆炸把这一片刷成一团火
        spawnProp(i % 4 === 0 ? 'oil_jar' : 'supply_crate', sx, sz, rnd() * Math.PI);
      }
    }

    // ── B1: All-6-Maps Dynamic Interactive Stratagem Terrain Points ([T]) ──
    this.buildMapStratagems(woodMat, ironMat, oilMat, oilBandMat, coalMat, regGeo, regMat);

    // ── B3: Operable Siege Engines (Trebuchet Catapult + Heavy Ballista) + Rampart Assault Ladders ──
    this.buildSiegeAndLadders(hasFortressWall, woodMat, ironMat, coalMat, regGeo, regMat);
  }

  private createNodeRing(colorHex: number, radius: number, regMat: <T extends THREE.Material>(m: T) => T): THREE.Mesh {
    const mat = regMat(
      new THREE.MeshBasicMaterial({
        color: colorHex,
        map: this.shockMat.map,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const ring = new THREE.Mesh(this.ringGeo, mat);
    ring.scale.setScalar(radius);
    ring.position.y = 0.14;
    return ring;
  }

  private buildMapStratagems(
    woodMat: THREE.Material,
    ironMat: THREE.Material,
    oilMat: THREE.Material,
    bandMat: THREE.Material,
    coalMat: THREE.Material,
    regGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    regMat: <T extends THREE.Material>(m: T) => T
  ): void {
    const postGeo = regGeo(new THREE.CylinderGeometry(0.18, 0.24, 2.2, 8));
    const cartGeo = regGeo(new THREE.BoxGeometry(2.6, 1.25, 3.6));
    const wheelGeo = regGeo(new THREE.CylinderGeometry(0.68, 0.68, 0.22, 12));
    wheelGeo.rotateZ(Math.PI * 0.5);
    const kegGeo = regGeo(new THREE.CylinderGeometry(0.55, 0.55, 1.3, 10));
    const iceWallGeo = regGeo(new THREE.DodecahedronGeometry(2.2, 0));

    const addStratNode = (
      id: string,
      label: string,
      subLabel: string,
      x: number,
      z: number,
      colorHex: number,
      cooldown: number,
      oneShot: boolean,
      decorate: (g: THREE.Group) => void
    ) => {
      const y = this.heightAt(x, z);
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const ring = this.createNodeRing(colorHex, 2.4, regMat);
      g.add(ring);
      decorate(g);
      this.group.add(g);
      this.nodes.push({
        id,
        kind: 'stratagem',
        label,
        subLabel,
        x, y, z,
        radius: 5.2,
        cooldown: 0,
        maxCooldown: cooldown,
        usedOnce: false,
        oneShot,
        group: g,
        ringMesh: ring,
        fireAnim: 0,
      });
    };

    /**
     * 门口工程车 (攻城冲车): previously the gate approach was lined with oil jars that all chained together
     * into one giant fireball. The gate is now handled by a proper wheeled siege ram you can shove — one solid
     * object, heavy iron-shod head, a single dust burst on impact, and no cascading explosions.
     */
    const buildSiegeCart = (g: THREE.Group, withCanopy: boolean) => {
      const body = new THREE.Mesh(cartGeo, woodMat);
      body.position.y = 1.02;
      g.add(body);
      for (const [wx, wz] of [[-1.35, -1.15], [1.35, -1.15], [-1.35, 1.15], [1.35, 1.15]]) {
        const w = new THREE.Mesh(wheelGeo, ironMat);
        w.position.set(wx, 0.64, wz);
        g.add(w);
      }
      // 铁皮冲头：朝向城门（-Z）
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.5), ironMat);
      head.position.set(0, 1.25, -1.55);
      g.add(head);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.5, 10), ironMat);
      crown.rotation.x = Math.PI * 0.5;
      crown.position.set(0, 1.28, -1.9);
      g.add(crown);
      if (withCanopy) {
        const roof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.12, 2.6), woodMat);
        roof.position.y = 2.15;
        roof.rotation.x = -0.08;
        g.add(roof);
        for (const [px, pz] of [[-1.2, -0.9], [1.2, -0.9], [-1.2, 0.9], [1.2, 0.9]]) {
          const post = new THREE.Mesh(postGeo, woodMat);
          post.position.set(px, 1.55, pz);
          post.scale.y = 0.62;
          g.add(post);
        }
      }
    };

    if (this.battleId === 'hulao') {
      addStratNode('hulao_fire_cart', '推动「攻城冲车」', '碾碎正面敌阵并重击虎牢关城门', -6.5, -24, 0xff8c2b, 26, false, (g) => buildSiegeCart(g, true));
    } else if (this.battleId === 'changban') {
      addStratNode('changban_bridge_fire', '点燃「长坂断后火障」', '燃起烈焰火墙阻截曹军虎豹骑', 6.5, this.gateZ + 23, 0xff7e2e, 24, false, (g) => {
        for (const ox of [-0.9, 0, 0.9]) {
          const k = new THREE.Mesh(kegGeo, oilMat);
          k.position.set(ox, 0.65, 0);
          g.add(k);
        }
        const beacon = new THREE.Mesh(postGeo, bandMat);
        beacon.position.y = 1.1;
        g.add(beacon);
      });
    } else if (this.battleId === 'guandu') {
      addStratNode('guandu_granary_w', '火烧「乌巢西粮仓」', '引爆连环大火 · 敌军士气大溃(-24)', -24, -36, 0xff6218, 99, true, (g) => {
        for (const [ox, oz] of [[-1.1, 0], [0, -0.9], [1.1, 0]]) {
          const k = new THREE.Mesh(kegGeo, oilMat);
          k.position.set(ox, 0.68, oz);
          g.add(k);
        }
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.4, 7), coalMat);
        fl.position.y = 1.9;
        g.add(fl);
      });
      addStratNode('guandu_granary_e', '火烧「乌巢东粮仓」', '引爆连环大火 · 敌军士气大溃(-24)', 24, -44, 0xff6218, 99, true, (g) => {
        for (const [ox, oz] of [[-1.1, 0], [0, -0.9], [1.1, 0]]) {
          const k = new THREE.Mesh(kegGeo, oilMat);
          k.position.set(ox, 0.68, oz);
          g.add(k);
        }
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.4, 7), coalMat);
        fl.position.y = 1.9;
        g.add(fl);
      });
    } else if (this.battleId === 'tongguan') {
      addStratNode('tongguan_ice_collapse', '崩塌「冰城冻壁」', '震落万钧冰岩 · 冻结并重创敌将架势', 11, -34, 0x8be2ff, 22, false, (g) => {
        const b1 = new THREE.Mesh(iceWallGeo, this.iceMat);
        b1.position.set(0, 1.6, 0);
        b1.scale.set(1.2, 1.6, 0.8);
        const b2 = new THREE.Mesh(iceWallGeo, this.iceMat);
        b2.position.set(1.8, 1.1, 0.4);
        b2.scale.set(0.8, 1.1, 0.7);
        g.add(b1, b2);
      });
    } else if (this.battleId === 'fancheng') {
      addStratNode('fancheng_flood_sluice', '开启「汉水决堤水闸」', '水淹七军！巨浪席卷全谷重创敌阵', -28, -22, 0x5ccdf4, 28, false, (g) => {
        const pL = new THREE.Mesh(postGeo, woodMat);
        pL.position.set(-1.1, 1.1, 0);
        const pR = new THREE.Mesh(postGeo, woodMat);
        pR.position.set(1.1, 1.1, 0);
        const wheel = new THREE.Mesh(wheelGeo, ironMat);
        wheel.position.set(0, 1.45, 0);
        wheel.rotation.z = 0;
        g.add(pL, pR, wheel);
      });
    } else if (this.battleId === 'xiaoyaojin') {
      addStratNode('xiaoyaojin_cut_bridge', '斩断「小师桥索」', '炸毁桥板伏击追兵 · 造成大范围破防', -5.5, this.gateZ + 27, 0xffaa3c, 26, false, (g) => {
        const p = new THREE.Mesh(postGeo, woodMat);
        p.position.y = 1.1;
        const k = new THREE.Mesh(kegGeo, oilMat);
        k.position.set(0.95, 0.65, 0);
        g.add(p, k);
      });
    }
  }

  private buildSiegeAndLadders(
    hasFortressWall: boolean,
    woodMat: THREE.Material,
    ironMat: THREE.Material,
    coalMat: THREE.Material,
    regGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    regMat: <T extends THREE.Material>(m: T) => T
  ): void {
    const baseGeo = regGeo(new THREE.BoxGeometry(3.4, 0.55, 4.4));
    const uprightGeo = regGeo(new THREE.BoxGeometry(0.32, 3.2, 0.36));
    const armGeo = regGeo(new THREE.BoxGeometry(0.28, 0.28, 5.4));
    const cupGeo = regGeo(new THREE.SphereGeometry(0.55, 8, 6));

    // 1. Operable Trebuchet / Catapult (霹雳投石车) on west tactical ridge
    const catX = -19;
    const catZ = 22;
    const catY = this.heightAt(catX, catZ);
    const catG = new THREE.Group();
    catG.position.set(catX, catY, catZ);
    const catRing = this.createNodeRing(0xf0c260, 2.8, regMat);
    const catBase = new THREE.Mesh(baseGeo, woodMat);
    catBase.position.y = 0.28;
    const upL = new THREE.Mesh(uprightGeo, woodMat);
    upL.position.set(-1.2, 1.75, 0.2);
    const upR = new THREE.Mesh(uprightGeo, woodMat);
    upR.position.set(1.2, 1.75, 0.2);
    const armPivot = new THREE.Group();
    armPivot.position.set(0, 3.05, 0.2);
    const armBeam = new THREE.Mesh(armGeo, woodMat);
    armBeam.position.set(0, 0, 1.2);
    const cup = new THREE.Mesh(cupGeo, ironMat);
    cup.position.set(0, 0.2, 3.6);
    const rockGlow = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), coalMat);
    rockGlow.position.set(0, 0.48, 3.6);
    armPivot.add(armBeam, cup, rockGlow);
    armPivot.rotation.x = -0.35;
    catG.add(catRing, catBase, upL, upR, armPivot);
    this.group.add(catG);
    this.nodes.push({
      id: 'siege_catapult_w',
      kind: 'catapult',
      label: '发射「霹雳火石车」',
      subLabel: '朝镜头前方抛射爆裂火石 (6.5s装填)',
      x: catX, y: catY, z: catZ,
      radius: 5.0,
      cooldown: 0,
      maxCooldown: 6.5,
      usedOnce: false,
      oneShot: false,
      group: catG,
      ringMesh: catRing,
      armMesh: armPivot,
      fireAnim: 0,
    });

    // 2. Operable Heavy Ballista (八牛破阵床弩) on east flank closer to front line
    const balX = 18;
    const balZ = 6;
    const balY = this.heightAt(balX, balZ);
    const balG = new THREE.Group();
    balG.position.set(balX, balY, balZ);
    const balRing = this.createNodeRing(0x7cd8ff, 2.5, regMat);
    const bStand = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.35, 2.6), woodMat);
    bStand.position.y = 0.68;
    const bowPivot = new THREE.Group();
    bowPivot.position.set(0, 1.52, 0);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 3.6), woodMat);
    const bow = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.20, 0.26), ironMat);
    bow.position.z = -1.2;
    const boltPreview = new THREE.Mesh(this.boltGeo, ironMat);
    boltPreview.position.set(0, 0.22, -0.4);
    bowPivot.add(rail, bow, boltPreview);
    balG.add(balRing, bStand, bowPivot);
    this.group.add(balG);
    this.nodes.push({
      id: 'siege_ballista_e',
      kind: 'ballista',
      label: '击发「破甲重床弩」',
      subLabel: '高速穿透劲弩 · 专克敌将架势 (4.0s装填)',
      x: balX, y: balY, z: balZ,
      radius: 4.8,
      cooldown: 0,
      maxCooldown: 4.0,
      usedOnce: false,
      oneShot: false,
      group: balG,
      ringMesh: balRing,
      armMesh: bowPivot,
      fireAnim: 0,
    });

    // 3. Assault Ladders (云梯) & Rampart Gate Winch (城门绞盘) on fortified siege maps!
    if (hasFortressWall) {
      const ladderGeoRail = regGeo(new THREE.BoxGeometry(0.16, 12.2, 0.18));
      const ladderGeoRung = regGeo(new THREE.BoxGeometry(1.45, 0.11, 0.11));
      const wallTopY = this.heightAt(0, this.gateZ) + 9.2;

      for (const [side, lx] of [['l', -21], ['r', 21]] as Array<[string, number]>) {
        const baseZ = this.gateZ + 9.2;
        const baseY = this.heightAt(lx, baseZ);
        const lG = new THREE.Group();
        lG.position.set(lx, baseY, baseZ);
        const lTilt = new THREE.Group();
        lTilt.rotation.x = -0.34;
        const rL = new THREE.Mesh(ladderGeoRail, woodMat);
        rL.position.set(-0.68, 5.6, 0);
        const rR = new THREE.Mesh(ladderGeoRail, woodMat);
        rR.position.set(0.68, 5.6, 0);
        lTilt.add(rL, rR);
        for (let r = 0; r < 14; r++) {
          const rung = new THREE.Mesh(ladderGeoRung, woodMat);
          rung.position.set(0, 0.65 + r * 0.78, 0);
          lTilt.add(rung);
        }
        const upRing = this.createNodeRing(0x8ff0a4, 2.0, regMat);
        lG.add(upRing, lTilt);
        this.group.add(lG);

        this.nodes.push({
          id: `ladder_up_${side}`,
          kind: 'ladder_up',
          label: '登城「云梯突袭」',
          subLabel: '直跃城墙垛口 · 夺取城门绞盘',
          x: lx, y: baseY, z: baseZ,
          radius: 4.5,
          cooldown: 0,
          maxCooldown: 1.2,
          usedOnce: false,
          oneShot: false,
          targetPos: new THREE.Vector3(lx, wallTopY, this.gateZ + 1.4),
          group: lG,
          ringMesh: upRing,
          fireAnim: 0,
        });

        // Descent node on parapet top
        const topG = new THREE.Group();
        topG.position.set(lx, wallTopY, this.gateZ + 1.4);
        const dnRing = this.createNodeRing(0x8ff0a4, 1.7, regMat);
        topG.add(dnRing);
        this.group.add(topG);
        this.nodes.push({
          id: `ladder_dn_${side}`,
          kind: 'ladder_down',
          label: '沿云梯跃下城墙',
          subLabel: '返回关前主战场',
          x: lx, y: wallTopY, z: this.gateZ + 1.4,
          radius: 4.0,
          cooldown: 0,
          maxCooldown: 1.0,
          usedOnce: false,
          oneShot: false,
          targetPos: new THREE.Vector3(lx, baseY, baseZ + 2.2),
          group: topG,
          ringMesh: dnRing,
          fireAnim: 0,
        });
      }

      // Rampart Gate Winch (right above the fortress gate!)
      const wG = new THREE.Group();
      wG.position.set(0, wallTopY, this.gateZ + 1.6);
      const wRing = this.createNodeRing(0xffd260, 2.3, regMat);
      const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 2.1, 10), ironMat);
      winchDrum.rotation.z = Math.PI * 0.5;
      winchDrum.position.y = 1.05;
      wG.add(wRing, winchDrum);
      this.group.add(wG);
      this.nodes.push({
        id: 'rampart_gate_winch',
        kind: 'gate_winch',
        label: '拉动「城门千斤绞盘」',
        subLabel: '从城头直接轰开城门！(士气+20)',
        x: 0, y: wallTopY, z: this.gateZ + 1.6,
        radius: 5.0,
        cooldown: 0,
        maxCooldown: 99,
        usedOnce: false,
        oneShot: true,
        group: wG,
        ringMesh: wRing,
        armMesh: winchDrum,
        fireAnim: 0,
      });
    }
  }

  /** Spawns rigid-body tumbling debris into one of the 4 GPU InstancedMesh pools */
  spawnDebrisBurst(
    pool: 0 | 1 | 2 | 3,
    x: number,
    y: number,
    z: number,
    count: number,
    speed: number,
    dirX: number,
    dirZ: number,
    colorHex: number,
    scaleMult = 1.0
  ): void {
    const offset =
      pool === 0 ? 0 : pool === 1 ? this.poolCaps[0] : pool === 2 ? this.poolCaps[0] + this.poolCaps[1] : this.poolCaps[0] + this.poolCaps[1] + this.poolCaps[2];
    const cap = this.poolCaps[pool];
    const im = this.debrisInsts[pool];
    this.tmpCol.setHex(colorHex);

    for (let i = 0; i < count; i++) {
      const slot = this.poolCursor[pool] % cap;
      this.poolCursor[pool] = (slot + 1) % cap;
      const b = this.bodies[offset + slot];
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.9);
      b.active = true;
      b.x = x + (Math.random() - 0.5) * 0.65;
      b.y = y + 0.15 + Math.random() * 0.7;
      b.z = z + (Math.random() - 0.5) * 0.65;
      b.vx = Math.cos(ang) * spd + dirX * speed * 0.65;
      b.vy = (pool === 3 ? 3.5 : 5.2) + Math.random() * (pool === 3 ? 5.5 : 7.8);
      b.vz = Math.sin(ang) * spd + dirZ * speed * 0.65;
      b.rx = Math.random() * 6.28;
      b.ry = Math.random() * 6.28;
      b.rz = Math.random() * 6.28;
      b.avx = (Math.random() - 0.5) * 14;
      b.avy = (Math.random() - 0.5) * 14;
      b.avz = (Math.random() - 0.5) * 14;
      const s = scaleMult * (0.65 + Math.random() * 0.85);
      b.sx = s * (pool === 0 ? 0.8 + Math.random() * 0.9 : 1);
      b.sy = s;
      b.sz = s * (pool === 0 ? 0.85 + Math.random() * 1.15 : 1);
      b.maxLife = (pool === 3 ? 1.8 : 4.6) + Math.random() * 2.2;
      b.life = b.maxLife;
      b.restitution = pool === 2 ? 0.30 : pool === 1 ? 0.38 : pool === 0 ? 0.44 : 0.55;
      im.setColorAt(slot, this.tmpCol);
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  /** Shakes down fluttering petals / leaves when weapons slash near trees! */
  spawnLeafFlutter(x: number, y: number, z: number, count = 10, colorHex = 0x7cb052): void {
    this.spawnDebrisBurst(3, x, y, z, count, 2.4, 0.35, 0.25, colorHex, 1.05);
  }

  private spawnShockRing(x: number, y: number, z: number, maxScale: number, colorHex: number, dur = 0.52): void {
    const mat = this.shockMat.clone();
    mat.color.setHex(colorHex);
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(x, y + 0.18, z);
    mesh.scale.setScalar(0.5);
    this.group.add(mesh);
    this.rings.push({ mesh, life: dur, maxLife: dur, maxScale });
  }

  /**
   * Applies damage from player swings, horse trampling, Musou arts, boss slams, or arrows
   * against all nearby destructible props. Returns generated gameplay impact events!
   */
  applyHit(
    x: number,
    z: number,
    radius: number,
    damage: number,
    dirX = 0,
    dirZ = 0,
    mowGrass = true
  ): PhysicsImpactEvent[] {
    const events: PhysicsImpactEvent[] = [];
    if (mowGrass) {
      stampGrassSlashMow(x, z, Math.min(5.0, radius * 0.85), Math.min(0.95, 0.48 + damage * 0.008), dirX, dirZ);
    }
    const dl = Math.hypot(dirX, dirZ);
    const nx = dl > 0.01 ? dirX / dl : 0;
    const nz = dl > 0.01 ? dirZ / dl : -1;

    for (const p of this.props) {
      if (!p.alive || p.pendingChainTimer > 0) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      const hitR = radius + p.radius;
      if (dx * dx + dz * dz > hitR * hitR) continue;
      p.hp -= damage;
      p.wobble = 0.32;
      if (p.hp <= 0) {
        this.shatterProp(p, nx, nz, events);
      } else if (p.kind === 'stone_pillar') {
        this.spawnDebrisBurst(2, p.x, p.y + 1.0, p.z, 5, 4.2, nx, nz, this.battleId === 'tongguan' ? 0xbce6ff : 0x9c9488, 0.65);
      }
    }
    return events;
  }

  private shatterProp(p: DestructibleProp, dirX: number, dirZ: number, out: PhysicsImpactEvent[]): void {
    p.alive = false;
    p.pendingChainTimer = 0;
    this.destroyedCount++;

    if (p.kind === 'flagpole') {
      // Snapping flagpole topples physically over 1.2s with splinters!
      p.toppling = true;
      p.toppleLife = 4.5;
      p.toppleAxisX = dirZ;
      p.toppleAxisZ = -dirX;
      this.spawnDebrisBurst(0, p.x, p.y + 0.6, p.z, 9, 5.2, dirX, dirZ, 0x6b4b2a, 0.85);
      out.push({
        type: 'wood_break', x: p.x, y: p.y, z: p.z,
        radius: 2.2, damage: 0, postureDamage: 0, gateDamage: 0, moraleDelta: 1,
      });
      return;
    }

    p.mesh.visible = false;

    if (p.kind === 'oil_jar') {
      this.spawnDebrisBurst(1, p.x, p.y + 0.4, p.z, 18, 9.8, dirX, dirZ, 0x8e241b, 1.05);
      this.spawnDebrisBurst(3, p.x, p.y + 0.5, p.z, 22, 8.6, 0, 0, 0xff7c1e, 1.45);
      this.spawnShockRing(p.x, p.y, p.z, 8.8, 0xff8524, 0.56);
      stampGrassScorch(p.x, p.z, 6.4, 1.0);
      // Queue nearby oil jars for juicy 0.16s staggered chain explosions!
      for (const other of this.props) {
        if (!other.alive || other === p || other.pendingChainTimer > 0) continue;
        const d = Math.hypot(other.x - p.x, other.z - p.z);
        if (other.kind === 'oil_jar' && d < 8.6) {
          other.pendingChainTimer = 0.14 + d * 0.018;
        } else if (d < 6.4 && other.kind !== 'wine_jar') {
          other.hp -= 45;
          if (other.hp <= 0) this.shatterProp(other, (other.x - p.x) / Math.max(0.1, d), (other.z - p.z) / Math.max(0.1, d), out);
        }
      }
      out.push({
        type: 'explosion',
        x: p.x, y: p.y, z: p.z,
        radius: 8.6,
        damage: 145,
        postureDamage: 38,
        gateDamage: 65,
        moraleDelta: 4,
        label: '猛火油坛引爆！',
      });
    } else if (p.kind === 'wine_jar') {
      this.spawnDebrisBurst(1, p.x, p.y + 0.4, p.z, 14, 6.2, dirX, dirZ, 0x45947a, 0.95);
      this.spawnDebrisBurst(3, p.x, p.y + 0.6, p.z, 12, 4.2, 0, 0, 0x7ef5c6, 1.15);
      this.spawnShockRing(p.x, p.y, p.z, 3.6, 0x6ef2b8, 0.42);
      out.push({
        type: 'heal_wine',
        x: p.x, y: p.y, z: p.z,
        radius: 3.5, damage: 0, postureDamage: 0, gateDamage: 0, moraleDelta: 2,
        label: '饮得行军佳酿 · 气血与体力回复！',
      });
    } else if (p.kind === 'barricade') {
      this.spawnDebrisBurst(0, p.x, p.y + 0.6, p.z, 22, 8.2, dirX, dirZ, 0x6a4929, 1.25);
      stampGrassTrample(p.x, p.z, 3.0, 0.95, dirX, dirZ);
      out.push({
        type: 'wood_break',
        x: p.x, y: p.y, z: p.z,
        radius: 3.2, damage: 24, postureDamage: 10, gateDamage: 0, moraleDelta: 1,
      });
    } else if (p.kind === 'supply_crate') {
      this.spawnDebrisBurst(0, p.x, p.y + 0.45, p.z, 16, 6.8, dirX, dirZ, 0x7e5832, 1.0);
      this.spawnShockRing(p.x, p.y, p.z, 3.0, 0xffe082, 0.36);
      out.push({
        type: 'crate_loot',
        x: p.x, y: p.y, z: p.z,
        radius: 3.2, damage: 0, postureDamage: 0, gateDamage: 0, moraleDelta: 3,
        label: '劫获军粮补给 · 恢复生命与士气！',
      });
    } else if (p.kind === 'brazier_prop') {
      this.spawnDebrisBurst(2, p.x, p.y + 0.7, p.z, 8, 5.4, dirX, dirZ, 0x3b3f46, 0.78);
      this.spawnDebrisBurst(3, p.x, p.y + 0.9, p.z, 20, 7.0, dirX, dirZ, 0xff6e1a, 1.25);
      this.spawnShockRing(p.x, p.y, p.z, 5.6, 0xff7020, 0.48);
      stampGrassScorch(p.x, p.z, 4.6, 0.92);
      out.push({
        type: 'brazier_fire',
        x: p.x, y: p.y, z: p.z,
        radius: 5.4, damage: 78, postureDamage: 18, gateDamage: 15, moraleDelta: 2,
      });
    } else if (p.kind === 'stone_pillar') {
      const col = this.battleId === 'tongguan' ? 0xbce6ff : 0x91887b;
      this.spawnDebrisBurst(2, p.x, p.y + 1.2, p.z, 24, 7.6, dirX, dirZ, col, 1.22);
      this.spawnShockRing(p.x, p.y, p.z, 6.2, this.battleId === 'tongguan' ? 0x92e6ff : 0xd9cbb5, 0.46);
      stampGrassTrample(p.x, p.z, 4.2, 1.0, dirX, dirZ);
      out.push({
        type: 'stone_shatter',
        x: p.x, y: p.y, z: p.z,
        radius: 6.2, damage: 95, postureDamage: 42, gateDamage: 25, moraleDelta: 2,
        slowSec: this.battleId === 'tongguan' ? 3.5 : undefined,
      });
    }
  }

  /** Returns the closest ready/visible interactive node within reach for the [T] HUD prompt */
  getNearestPrompt(px: number, py: number, pz: number): InteractiveNode | null {
    let best: InteractiveNode | null = null;
    let bestD2 = Infinity;
    for (const n of this.nodes) {
      if (n.oneShot && n.usedOnce) continue;
      if (Math.abs(py - n.y) > 4.2) continue;
      const d2 = (px - n.x) ** 2 + (pz - n.z) ** 2;
      if (d2 <= n.radius * n.radius && d2 < bestD2) {
        bestD2 = d2;
        best = n;
      }
    }
    return best;
  }

  /** Triggers [T] interaction on the nearest node (stratagem, siege engine, assault ladder, gate winch!) */
  tryInteract(
    px: number,
    py: number,
    pz: number,
    aimDirX: number,
    aimDirZ: number
  ): {
    triggered: InteractiveNode | null;
    teleportTo?: THREE.Vector3;
    events: PhysicsImpactEvent[];
    toast?: string;
  } {
    const n = this.getNearestPrompt(px, py, pz);
    if (!n) return { triggered: null, events: [] };
    if (n.cooldown > 0) {
      return { triggered: null, events: [], toast: `${n.label} 装填中 (${n.cooldown.toFixed(1)}s)` };
    }

    const events: PhysicsImpactEvent[] = [];
    const al = Math.hypot(aimDirX, aimDirZ);
    const fx = al > 0.01 ? aimDirX / al : 0;
    const fz = al > 0.01 ? aimDirZ / al : -1;

    n.cooldown = n.maxCooldown;
    n.usedOnce = true;
    n.fireAnim = 1.0;

    if (n.kind === 'ladder_up' || n.kind === 'ladder_down') {
      return {
        triggered: n,
        teleportTo: n.targetPos?.clone(),
        events,
        toast: n.kind === 'ladder_up' ? '跃上城头！速夺中央「城门绞盘」！' : '沿云梯跃返战场！',
      };
    }

    if (n.kind === 'gate_winch') {
      n.ringMesh.visible = false;
      this.spawnDebrisBurst(0, 0, this.heightAt(0, this.gateZ) + 2, this.gateZ, 26, 9, 0, -1, 0x6b4522, 1.4);
      this.spawnShockRing(0, this.heightAt(0, this.gateZ), this.gateZ, 12, 0xffd060, 0.7);
      events.push({
        type: 'gate_winch',
        x: 0, y: this.heightAt(0, this.gateZ), z: this.gateZ,
        radius: 14, damage: 120, postureDamage: 50, gateDamage: 99999, moraleDelta: 20,
        label: '城门千斤绞盘拉断 · 城门大开！',
      });
      return { triggered: n, events, toast: '【奇袭成功】城门绞盘已拉断，关门大开！' };
    }

    if (n.kind === 'catapult') {
      // Launch blazing ballistic boulder forward along camera look direction!
      const mesh = new THREE.Mesh(this.boulderGeo, this.fireMat);
      const sx = n.x;
      const sy = n.y + 4.4;
      const sz = n.z;
      mesh.position.set(sx, sy, sz);
      this.group.add(mesh);
      const horizSpeed = 38;
      this.projectiles.push({
        kind: 'boulder',
        x: sx, y: sy, z: sz,
        vx: fx * horizSpeed,
        vy: 19.5,
        vz: fz * horizSpeed,
        life: 5.5,
        mesh,
      });
      if (n.armMesh) n.group.rotation.y = Math.atan2(-fx, -fz);
      this.spawnDebrisBurst(3, sx, sy, sz, 12, 5.0, fx, fz, 0xff922e, 1.1);
      return { triggered: n, events, toast: '霹雳火石车击发！' };
    }

    if (n.kind === 'ballista') {
      const mesh = new THREE.Mesh(this.boltGeo, this.fireMat);
      const sx = n.x + fx * 1.6;
      const sy = n.y + 1.8;
      const sz = n.z + fz * 1.6;
      mesh.position.set(sx, sy, sz);
      mesh.rotation.y = Math.atan2(fx, fz);
      this.group.add(mesh);
      const spd = 64;
      this.projectiles.push({
        kind: 'bolt',
        x: sx, y: sy, z: sz,
        vx: fx * spd,
        vy: 2.2,
        vz: fz * spd,
        life: 3.2,
        mesh,
      });
      if (n.armMesh) n.armMesh.rotation.y = Math.atan2(-fx, -fz);
      return { triggered: n, events, toast: '破甲重床弩发射！' };
    }

    // ── B1 Map-Specific Stratagem Terrain Triggers! ──
    if (n.id === 'hulao_fire_cart') {
      const cartMesh = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.5, 3.6), this.fireMat);
      cartMesh.position.set(n.x, n.y + 0.9, n.z);
      this.group.add(cartMesh);
      this.projectiles.push({
        kind: 'fire_cart',
        x: n.x, y: n.y + 0.9, z: n.z,
        vx: 0, vy: 0, vz: -26,
        life: 3.6,
        mesh: cartMesh,
      });
      return { triggered: n, events, toast: '【地形计策】猛火冲车呼啸而出，直撞虎牢关！' };
    }

    if (n.id === 'changban_bridge_fire') {
      const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(28, 3.6, 4.2), this.fireMat);
      wallMesh.position.set(0, n.y + 1.6, n.z - 2);
      this.group.add(wallMesh);
      this.surges.push({
        kind: 'fire_wall',
        x: 0, y: n.y + 1.6, z: n.z - 2,
        vz: 0, life: 9.0, maxLife: 9.0, tickAccum: 0, mesh: wallMesh,
      });
      stampGrassScorch(0, n.z - 2, 16, 1.0);
      this.spawnShockRing(0, n.y, n.z - 2, 15, 0xff7824, 0.72);
      events.push({
        type: 'explosion', x: 0, y: n.y, z: n.z - 2,
        radius: 16, damage: 185, postureDamage: 45, gateDamage: 0, moraleDelta: 18,
        label: '长坂烈焰火障燃起！',
      });
      return { triggered: n, events, toast: '【地形计策】长坂断后火障燃起 · 阻断虎豹骑！' };
    }

    if (n.id.startsWith('guandu_granary')) {
      n.ringMesh.visible = false;
      this.spawnDebrisBurst(0, n.x, n.y + 1.5, n.z, 32, 12.5, 0, 0, 0x4b2a14, 1.5);
      this.spawnDebrisBurst(3, n.x, n.y + 2.0, n.z, 36, 14.0, 0, 0, 0xff6212, 1.85);
      this.spawnShockRing(n.x, n.y, n.z, 22, 0xff5a10, 0.85);
      stampGrassScorch(n.x, n.z, 18, 1.0);
      events.push({
        type: 'explosion', x: n.x, y: n.y, z: n.z,
        radius: 22, damage: 260, postureDamage: 65, gateDamage: 180, moraleDelta: 24,
        label: '乌巢粮仓陷入火海！敌军士气崩摧！',
      });
      return { triggered: n, events, toast: '【奇袭乌巢】粮仓爆燃冲天，袁军军心大乱！' };
    }

    if (n.id === 'tongguan_ice_collapse') {
      this.spawnDebrisBurst(2, n.x, n.y + 3.0, n.z - 4, 34, 11.2, -0.4, -0.6, 0xbce6ff, 1.65);
      this.spawnShockRing(n.x - 4, n.y, n.z - 6, 18, 0x8be6ff, 0.76);
      events.push({
        type: 'ice_collapse', x: n.x - 4, y: n.y, z: n.z - 6,
        radius: 18, damage: 210, postureDamage: 72, gateDamage: 120, moraleDelta: 16,
        slowSec: 5.5,
        label: '冰城冻壁崩塌 · 寒霜震破敌阵！',
      });
      return { triggered: n, events, toast: '【地形计策】潼关冰壁崩塌，敌军冻结缓速！' };
    }

    if (n.id === 'fancheng_flood_sluice') {
      const waveMesh = new THREE.Mesh(new THREE.BoxGeometry(68, 4.4, 11), this.waterMat);
      waveMesh.position.set(0, n.y + 2.0, 12);
      this.group.add(waveMesh);
      this.surges.push({
        kind: 'flood',
        x: 0, y: n.y + 2.0, z: 12,
        vz: -24, life: 4.8, maxLife: 4.8, tickAccum: 0, mesh: waveMesh,
      });
      events.push({
        type: 'flood_wave', x: 0, y: n.y, z: -12,
        radius: 26, damage: 160, postureDamage: 55, gateDamage: 160, moraleDelta: 24,
        slowSec: 6.0,
        label: '汉水决堤 · 水淹七军！',
      });
      return { triggered: n, events, toast: '【水淹七军】汉水怒涛决堤，席卷敌军全阵！' };
    }

    if (n.id === 'xiaoyaojin_cut_bridge') {
      this.spawnDebrisBurst(0, 0, n.y + 1.2, this.gateZ + 18, 34, 11.0, 0, -0.5, 0x5c3c20, 1.55);
      this.spawnDebrisBurst(3, 0, n.y + 1.5, this.gateZ + 18, 26, 9.5, 0, 0, 0xff922e, 1.45);
      this.spawnShockRing(0, n.y, this.gateZ + 18, 17, 0xffaa38, 0.72);
      events.push({
        type: 'bridge_cut', x: 0, y: n.y, z: this.gateZ + 18,
        radius: 17, damage: 225, postureDamage: 78, gateDamage: 0, moraleDelta: 20,
        slowSec: 4.5,
        label: '小师桥断 · 伏兵大破追军！',
      });
      return { triggered: n, events, toast: '【威震逍遥津】斩断桥索，追兵溃散破防！' };
    }

    return { triggered: n, events };
  }

  /** Step rigid-body debris, chain-explosions, ballistic siege shells & surge waves */
  update(dt: number): PhysicsImpactEvent[] {
    const events: PhysicsImpactEvent[] = [];
    this.elapsed += dt;
    const cDt = Math.min(dt, 0.05);

    // 1. Step prop wobbles, snapping flagpole topple, and staggered oil-jar chain detonations
    for (const p of this.props) {
      if (p.pendingChainTimer > 0 && p.alive) {
        p.pendingChainTimer -= cDt;
        p.wobble = 0.25;
        if (p.pendingChainTimer <= 0) {
          this.shatterProp(p, 0, -1, events);
          continue;
        }
      }
      if (p.alive && p.wobble > 0) {
        p.wobble = Math.max(0, p.wobble - cDt * 1.4);
        const s = Math.sin(this.elapsed * 42) * p.wobble * 0.22;
        p.mesh.rotation.z = s;
      } else if (p.toppling) {
        p.toppleLife -= cDt;
        p.toppleAngle = Math.min(Math.PI * 0.49, p.toppleAngle + cDt * (1.2 + p.toppleAngle * 2.8));
        p.mesh.rotation.x = p.toppleAxisX * p.toppleAngle;
        p.mesh.rotation.z = p.toppleAxisZ * p.toppleAngle;
        if (p.toppleLife <= 0) {
          p.toppling = false;
          p.mesh.visible = false;
        }
      }
    }

    // 2. Step interactive node pulsing rings, cooldowns & recoil animations
    for (const n of this.nodes) {
      if (n.cooldown > 0 && !n.oneShot) {
        n.cooldown = Math.max(0, n.cooldown - cDt);
      }
      const ready = n.cooldown <= 0 && !(n.oneShot && n.usedOnce);
      n.ringMesh.visible = ready;
      if (ready) {
        const pulse = 0.92 + Math.sin(this.elapsed * 3.8 + n.x) * 0.10;
        const baseR = n.kind === 'catapult' ? 2.8 : n.kind === 'ballista' ? 2.5 : n.kind === 'ladder_up' ? 2.0 : 2.3;
        n.ringMesh.scale.setScalar(baseR * pulse);
      }
      if (n.fireAnim > 0) {
        n.fireAnim = Math.max(0, n.fireAnim - cDt * 2.2);
        if (n.kind === 'catapult' && n.armMesh) {
          n.armMesh.rotation.x = -0.35 + Math.sin(n.fireAnim * Math.PI) * 1.25;
        }
      }
    }

    // 3. Step ballistic siege projectiles & Hulao fire-cart
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= cDt;
      if (pr.kind === 'boulder') pr.vy -= 21 * cDt;
      else if (pr.kind === 'bolt') pr.vy -= 4.5 * cDt;

      pr.x += pr.vx * cDt;
      pr.y += pr.vy * cDt;
      pr.z += pr.vz * cDt;
      const gY = this.heightAt(pr.x, pr.z);

      if (pr.kind === 'fire_cart') {
        pr.y = gY + 0.9;
        stampGrassScorch(pr.x, pr.z, 3.4, 0.9);
        if (Math.random() < 0.6) this.spawnDebrisBurst(3, pr.x, pr.y + 0.5, pr.z, 2, 3.2, 0, 1, 0xff7018, 1.2);
        const hitEvs = this.applyHit(pr.x, pr.z, 3.4, 80, 0, -1, false);
        events.push(...hitEvs);
        if (pr.z <= this.gateZ + 4 || pr.life <= 0) {
          this.spawnDebrisBurst(0, pr.x, pr.y, pr.z, 24, 11.5, 0, -1, 0x5c3618, 1.45);
          this.spawnDebrisBurst(3, pr.x, pr.y + 0.6, pr.z, 30, 12.0, 0, 0, 0xff6214, 1.7);
          this.spawnShockRing(pr.x, gY, pr.z, 13.5, 0xff6f18, 0.72);
          stampGrassScorch(pr.x, pr.z, 10, 1.0);
          events.push({
            type: 'siege_hit', x: pr.x, y: gY, z: pr.z,
            radius: 13.5, damage: 280, postureDamage: 68, gateDamage: 520, moraleDelta: 14,
            label: '猛火冲车轰爆关前！',
          });
          this.group.remove(pr.mesh);
          pr.mesh.geometry.dispose();
          this.projectiles.splice(i, 1);
          continue;
        }
      } else if (pr.y <= gY + 0.45 || pr.z <= this.gateZ + 1.5 || pr.life <= 0) {
        const isBoulder = pr.kind === 'boulder';
        const rad = isBoulder ? 11.5 : 5.2;
        this.spawnDebrisBurst(2, pr.x, gY + 0.5, pr.z, isBoulder ? 20 : 8, isBoulder ? 10.5 : 6.5, 0, 0, 0x6f685f, isBoulder ? 1.3 : 0.8);
        this.spawnDebrisBurst(3, pr.x, gY + 0.6, pr.z, isBoulder ? 24 : 10, 9.5, 0, 0, isBoulder ? 0xff781e : 0x9ce2ff, 1.4);
        this.spawnShockRing(pr.x, gY, pr.z, rad, isBoulder ? 0xff8022 : 0x7cd8ff, isBoulder ? 0.64 : 0.40);
        if (isBoulder) stampGrassScorch(pr.x, pr.z, 8.2, 1.0);
        else stampGrassSlashMow(pr.x, pr.z, 4.0, 0.9, pr.vx, pr.vz);
        events.push(...this.applyHit(pr.x, pr.z, rad * 0.8, 120, pr.vx, pr.vz, false));
        events.push({
          type: 'siege_hit',
          x: pr.x, y: gY, z: pr.z,
          radius: rad,
          damage: isBoulder ? 260 : 320,
          postureDamage: isBoulder ? 52 : 76,
          gateDamage: isBoulder ? 340 : 120,
          moraleDelta: isBoulder ? 7 : 5,
        });
        this.group.remove(pr.mesh);
        this.projectiles.splice(i, 1);
        continue;
      }
      pr.mesh.position.set(pr.x, pr.y, pr.z);
      if (pr.kind === 'boulder') {
        pr.mesh.rotation.x += cDt * 6;
        pr.mesh.rotation.z += cDt * 4;
      }
    }

    // 4. Step environmental surges (Fancheng flood wave, Changban fire wall)
    for (let i = this.surges.length - 1; i >= 0; i--) {
      const s = this.surges[i];
      s.life -= cDt;
      s.z += s.vz * cDt;
      s.mesh.position.set(s.x, this.heightAt(0, s.z) + (s.kind === 'flood' ? 1.9 : 1.5), s.z);
      const t = Math.max(0, s.life / s.maxLife);
      s.mesh.scale.y = s.kind === 'flood' ? 0.55 + Math.sin(t * Math.PI) * 0.85 : 0.8 + Math.sin(this.elapsed * 14) * 0.22;
      s.tickAccum += cDt;
      if (s.tickAccum >= 0.45) {
        s.tickAccum = 0;
        if (s.kind === 'flood') {
          stampGrassTrample(s.x, s.z, 26, 0.92, 0, -1);
          events.push({
            type: 'flood_wave', x: s.x, y: s.y, z: s.z,
            radius: 26, damage: 46, postureDamage: 16, gateDamage: 40, moraleDelta: 1, slowSec: 3.0,
          });
        } else {
          events.push({
            type: 'brazier_fire', x: s.x, y: s.y, z: s.z,
            radius: 14, damage: 34, postureDamage: 8, gateDamage: 0, moraleDelta: 0,
          });
        }
      }
      if (s.life <= 0) {
        this.group.remove(s.mesh);
        s.mesh.geometry.dispose();
        this.surges.splice(i, 1);
      }
    }

    // 5. Step expanding shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= cDt;
      const p = 1 - Math.max(0, r.life / r.maxLife);
      r.mesh.scale.setScalar(0.6 + p * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.82;
      if (r.life <= 0) {
        this.group.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
      }
    }

    // 6. Step 4 GPU-Instanced Rigid-Body Debris Pools (real gravity, terrain bounce & angular tumble!)
    const dirty = [false, false, false, false];
    const offsets = [0, this.poolCaps[0], this.poolCaps[0] + this.poolCaps[1], this.poolCaps[0] + this.poolCaps[1] + this.poolCaps[2]];
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      if (!b.active) continue;
      const p = b.pool;
      const slot = i - offsets[p];
      b.life -= cDt;
      if (b.life <= 0) {
        b.active = false;
        this.dummy.position.set(0, -999, 0);
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.debrisInsts[p].setMatrixAt(slot, this.dummy.matrix);
        dirty[p] = true;
        continue;
      }

      const grav = p === 3 ? -7.2 : -22.5;
      b.vy += grav * cDt;
      if (p === 3) {
        // Subtle aerodynamic flutter on embers & shaken tree leaves!
        b.vx += Math.sin(this.elapsed * 9 + i) * 1.4 * cDt;
        b.vz += Math.cos(this.elapsed * 8 + i * 1.3) * 1.4 * cDt;
      }
      b.x += b.vx * cDt;
      b.y += b.vy * cDt;
      b.z += b.vz * cDt;
      b.rx += b.avx * cDt;
      b.ry += b.avy * cDt;
      b.rz += b.avz * cDt;

      const groundY = this.heightAt(b.x, b.z) + 0.05;
      if (b.y < groundY) {
        b.y = groundY;
        if (Math.abs(b.vy) > 1.25) {
          b.vy = -b.vy * b.restitution;
          b.vx *= 0.68;
          b.vz *= 0.68;
          b.avx *= 0.64;
          b.avy *= 0.64;
          b.avz *= 0.64;
        } else {
          b.vy = 0;
          b.vx *= 0.80;
          b.vz *= 0.80;
          b.avx *= 0.72;
          b.avy *= 0.72;
          b.avz *= 0.72;
        }
      }

      const fade = b.life < 0.75 ? b.life / 0.75 : 1.0;
      this.dummy.position.set(b.x, b.y, b.z);
      this.dummy.rotation.set(b.rx, b.ry, b.rz);
      this.dummy.scale.set(b.sx * fade, b.sy * fade, b.sz * fade);
      this.dummy.updateMatrix();
      this.debrisInsts[p].setMatrixAt(slot, this.dummy.matrix);
      dirty[p] = true;
    }
    for (let p = 0; p < 4; p++) {
      if (dirty[p]) this.debrisInsts[p].instanceMatrix.needsUpdate = true;
    }

    return events;
  }

  dispose(): void {
    for (const r of this.rings) {
      this.group.remove(r.mesh);
      (r.mesh.material as THREE.Material).dispose();
    }
    this.rings.length = 0;
    for (const pr of this.projectiles) {
      this.group.remove(pr.mesh);
      if (pr.kind === 'fire_cart') pr.mesh.geometry.dispose();
    }
    this.projectiles.length = 0;
    for (const s of this.surges) {
      this.group.remove(s.mesh);
      s.mesh.geometry.dispose();
    }
    this.surges.length = 0;
    this.shockMat.map?.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
    this.group.clear();
  }
}
