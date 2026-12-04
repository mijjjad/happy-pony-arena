import * as THREE from 'three';
import type { ArenaMaterialLibrary } from '../scene/materials';

/**
 * SoldierCrowd — mass melee rendering & simulation.
 *
 * Why this file exists: the duelist is a hero mesh (~60 KHR objects). Twenty of
 * those would be ~1200 draw calls and the browser would die. This module draws
 * an entire line of soldiers in **7 draw calls total** by storing every body
 * part as an InstancedMesh and driving each instance's matrix from a tiny
 * per-soldier state machine — the same trick Mount & Blade uses at distance.
 *
 * Each soldier is ~1.8 m, +Z = facing, origin at the feet.
 */

export type CrowdSide = 'ally' | 'foe';

/** Formation orders. The player shouts these at their own men with [H]. */
export type CrowdOrder = 'charge' | 'line' | 'shieldwall' | 'rally';

export const ORDER_INFO: Record<CrowdOrder, { zh: string; en: string; desc: string }> = {
  charge: { zh: '冲锋', en: 'CHARGE', desc: '全军压上，各自寻敌' },
  line: { zh: '线列', en: 'LINE', desc: '拉开横阵，正面接敌' },
  shieldwall: { zh: '盾墙', en: 'SHIELD WALL', desc: '密集结阵，受创减半' },
  rally: { zh: '集结', en: 'RALLY', desc: '退回你身边重整' },
};

export interface CrowdHit {
  damage: number;
  point: THREE.Vector3;
  dir: THREE.Vector3;
  killed: boolean;
  side: CrowdSide;
}

type SoldierState = 'advance' | 'engage' | 'attack' | 'stagger' | 'dead';

interface Soldier {
  side: CrowdSide;
  pos: THREE.Vector3;
  facing: number;
  hp: number;
  maxHp: number;
  state: SoldierState;
  t: number;
  atkCd: number;
  walk: number;
  fall: number;
  struck: boolean;
  target: number;
  attackingPlayer: boolean;
  tint: THREE.Color;
  /** 1 while braced in a shield wall */
  guard: number;
  /** lateral circling direction (+1 / -1) */
  orbit: number;
  /** 1 while this soldier is running for his life */
  broken: number;
}

interface Part {
  mesh: THREE.InstancedMesh;
  /** local offset of this part's pivot, in soldier space */
  pivot: THREE.Vector3;
  /** extra uniform scale for the part */
  scale: number;
}

const ROOT_TO_SHOULDER = 1.36;

export class SoldierCrowd {
  readonly group = new THREE.Group();
  private soldiers: Soldier[] = [];
  private parts: Part[] = [];
  private capacity: number;

  /** called when a foe lands a hit on the player */
  onPlayerStruck: ((dmg: number, fromPos: THREE.Vector3) => void) | null = null;
  /** called when blood should be spawned at a world point */
  onBlood: ((point: THREE.Vector3, dir: THREE.Vector3, power: number) => void) | null = null;
  /** called when a soldier dies (for audio / kill feed) */
  onKill: ((side: CrowdSide, point: THREE.Vector3) => void) | null = null;
  /** a side has broken and is running */
  onRout: ((side: CrowdSide) => void) | null = null;

  private scene: THREE.Scene;
  private order: CrowdOrder = 'charge';
  private startAllies = 0;
  private startFoes = 0;
  /** 'foe' when the enemy line breaks, 'ally' when yours does */
  routingSide: CrowdSide | null = null;
  private slotX: Float32Array;
  private slotZ: Float32Array;

  constructor(scene: THREE.Scene, mats: ArenaMaterialLibrary, capacity = 48) {
    this.scene = scene;
    this.capacity = capacity;
    this.group.name = 'soldier-crowd';
    this.scene.add(this.group);
    this.buildParts(mats);
    this.slotX = new Float32Array(this.capacity);
    this.slotZ = new Float32Array(this.capacity);
  }

  initialCount(side: CrowdSide): number {
    return side === 'ally' ? this.startAllies : this.startFoes;
  }

  get routing(): CrowdSide | null {
    return this.routingSide;
  }

  getOrder(): CrowdOrder {
    return this.order;
  }

  setOrder(o: CrowdOrder): void {
    this.order = o;
  }

  cycleOrder(): CrowdOrder {
    const seq: CrowdOrder[] = ['charge', 'line', 'shieldwall', 'rally'];
    this.order = seq[(seq.indexOf(this.order) + 1) % seq.length];
    return this.order;
  }

  private makeInstanced(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.visible = false;
    this.group.add(mesh);
    const identity = new THREE.Matrix4();
    for (let i = 0; i < this.capacity; i++) mesh.setMatrixAt(i, identity);
    return mesh;
  }

  /** Build the seven instanced body parts. Everything is authored at 1.8 m. */
  private buildParts(mats: ArenaMaterialLibrary): void {
    const steel = mats.armorPlateBright.clone();
    steel.normalScale = new THREE.Vector2(0.9, 0.9);
    steel.color = new THREE.Color(0xa8b2c2);

    const darkSteel = mats.armorPlateBlack.clone();
    const cloth = mats.tabardCrimson.clone();
    const skin = mats.human.skins[1];
    const mail = mats.armorMail;

    // ---- torso: breastplate + pauldrons + fauld ----
    const torsoGeo = new THREE.CapsuleGeometry(0.205, 0.30, 4, 12);
    torsoGeo.scale(1.12, 1, 0.74);
    torsoGeo.translate(0, 1.20, 0);
    const chest = new THREE.BoxGeometry(0.42, 0.36, 0.235);
    chest.translate(0, 1.26, 0.03);
    const gorget = new THREE.CylinderGeometry(0.115, 0.135, 0.10, 10);
    gorget.translate(0, 1.44, 0);
    const pauldronL = new THREE.SphereGeometry(0.135, 8, 6);
    pauldronL.scale(1, 0.72, 1);
    pauldronL.translate(-0.235, ROOT_TO_SHOULDER + 0.02, 0);
    const pauldronR = pauldronL.clone();
    pauldronR.translate(0.47, 0, 0);
    this.parts.push({
      mesh: this.makeInstanced(mergeGeo([torsoGeo, chest, gorget, pauldronL, pauldronR]), steel),
      pivot: new THREE.Vector3(0, 0, 0),
      scale: 1,
    });

    // ---- helmet ----
    const helm = new THREE.SphereGeometry(0.125, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
    helm.translate(0, 1.60, 0);
    const nasal = new THREE.BoxGeometry(0.035, 0.10, 0.03);
    nasal.translate(0, 1.55, 0.115);
    this.parts.push({
      mesh: this.makeInstanced(mergeGeo([helm, nasal]), darkSteel),
      pivot: new THREE.Vector3(0, 0, 0),
      scale: 1,
    });

    // ---- head (only a face slab under the helm) ----
    const head = new THREE.SphereGeometry(0.088, 10, 8);
    head.scale(0.92, 1.02, 0.95);
    head.translate(0, 1.53, 0.015);
    this.parts.push({
      mesh: this.makeInstanced(head, skin),
      pivot: new THREE.Vector3(0, 0, 0),
      scale: 1,
    });

    // ---- tabard / skirt ----
    const tabard = new THREE.BoxGeometry(0.34, 0.52, 0.03);
    tabard.translate(0, 0.90, 0.135);
    const skirt = new THREE.CylinderGeometry(0.24, 0.30, 0.34, 8, 1, true);
    skirt.translate(0, 0.80, 0);
    this.parts.push({
      mesh: this.makeInstanced(mergeGeo([tabard, skirt]), cloth),
      pivot: new THREE.Vector3(0, 0, 0),
      scale: 1,
    });

    // ---- right arm + sword (pivots at the shoulder) ----
    const armR = new THREE.CapsuleGeometry(0.058, 0.34, 3, 6);
    armR.translate(0, -0.20, 0);
    const blade = new THREE.BoxGeometry(0.062, 0.98, 0.018);
    blade.translate(0, -0.86, 0);
    const guard = new THREE.BoxGeometry(0.20, 0.028, 0.03);
    guard.translate(0, -0.34, 0);
    this.parts.push({
      mesh: this.makeInstanced(mergeGeo([armR, blade, guard]), steel),
      pivot: new THREE.Vector3(0.24, ROOT_TO_SHOULDER, 0),
      scale: 1,
    });

    // ---- left arm + shield ----
    const armL = new THREE.CapsuleGeometry(0.058, 0.34, 3, 6);
    armL.translate(0, -0.20, 0);
    const shield = new THREE.CylinderGeometry(0.30, 0.30, 0.035, 14);
    shield.rotateX(Math.PI / 2);
    shield.translate(0, -0.30, 0.06);
    this.parts.push({
      mesh: this.makeInstanced(mergeGeo([armL, shield]), mail),
      pivot: new THREE.Vector3(-0.24, ROOT_TO_SHOULDER, 0),
      scale: 1,
    });

    // ---- legs (pivot at the hip) ----
    const makeLeg = () => {
      const leg = new THREE.CapsuleGeometry(0.079, 0.56, 3, 6);
      leg.translate(0, -0.47, 0);
      const boot = new THREE.BoxGeometry(0.13, 0.11, 0.26);
      boot.translate(0, -0.83, 0.045);
      return mergeGeo([leg, boot]);
    };
    this.parts.push({
      mesh: this.makeInstanced(makeLeg(), darkSteel),
      pivot: new THREE.Vector3(0.105, 0.90, 0),
      scale: 1,
    });
    this.parts.push({
      mesh: this.makeInstanced(makeLeg(), darkSteel),
      pivot: new THREE.Vector3(-0.105, 0.90, 0),
      scale: 1,
    });
  }

  get total(): number {
    let n = 0;
    for (const s of this.soldiers) if (s.state !== 'dead') n++;
    return n;
  }

  countSide(side: CrowdSide): number {
    let n = 0;
    for (const s of this.soldiers) if (s.side === side && s.state !== 'dead') n++;
    return n;
  }

  clear(): void {
    this.soldiers.length = 0;
    for (const p of this.parts) {
      p.mesh.count = 0;
      p.mesh.visible = false;
    }
  }

  /** Spawn a battle line. `playerPos` is used to place both sides facing each other. */
  spawnBattle(allies: number, foes: number, playerPos: THREE.Vector3, arenaRadius: number): void {
    this.clear();
    const total = Math.min(this.capacity, allies + foes);
    const spacing = 1.35;
    const make = (side: CrowdSide, index: number, count: number) => {
      const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
      const row = Math.floor(index / cols);
      const col = index % cols;
      const lateral = (col - (cols - 1) / 2) * spacing;
      const depth = row * spacing;
      // allies muster behind the player (+Z), foes in front of him (-Z)
      const dirSign = side === 'ally' ? 1 : -1;
      const baseZ = side === 'ally' ? 4.0 : 8.5;
      const pos = new THREE.Vector3(
        playerPos.x + lateral,
        0,
        playerPos.z + dirSign * (baseZ + depth)
      );
      const r = Math.hypot(pos.x, pos.z);
      if (r > arenaRadius - 3) {
        pos.multiplyScalar((arenaRadius - 3) / Math.max(0.001, r));
      }
      return pos;
    };

    this.startAllies = allies;
    this.startFoes = foes;
    this.routingSide = null;

    let idx = 0;
    const push = (side: CrowdSide, n: number) => {
      for (let i = 0; i < n && idx < total; i++, idx++) {
        const pos = make(side, i, n);
        this.soldiers.push({
          side,
          pos,
          facing: side === 'ally' ? Math.PI : 0,
          hp: 100,
          maxHp: 100,
          state: 'advance',
          t: Math.random() * 0.4,
          atkCd: 0.6 + Math.random() * 1.2,
          walk: Math.random() * Math.PI * 2,
          fall: 0,
          struck: false,
          target: -1,
          attackingPlayer: false,
          guard: 0,
          orbit: Math.random() < 0.5 ? 1 : -1,
          broken: 0,
          tint: new THREE.Color().setHSL(
            0,
            0,
            0.55 + Math.random() * 0.35
          ),
        });
      }
    };
    push('ally', allies);
    push('foe', foes);

    for (const p of this.parts) {
      p.mesh.visible = true;
      p.mesh.count = this.soldiers.length;
    }
  }

  /** Nearest living soldier of the opposing side to `s`. */
  private findTarget(i: number): number {
    const s = this.soldiers[i];
    let best = -1;
    let bestD = 1e9;
    for (let j = 0; j < this.soldiers.length; j++) {
      const o = this.soldiers[j];
      if (o === s || o.state === 'dead' || o.side === s.side) continue;
      const d = s.pos.distanceToSquared(o.pos);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    return best;
  }

  private damageSoldier(i: number, dmg: number, dir: THREE.Vector3, point: THREE.Vector3): boolean {
    const s = this.soldiers[i];
    if (s.state === 'dead') return false;
    // a locked shield wall eats most of the force of a blow
    const taken = s.side === 'ally' && s.guard > 0.5 ? dmg * 0.55 : dmg;
    s.hp -= taken;
    if (s.hp <= 0) {
      s.state = 'dead';
      s.t = 0;
      s.fall = 0;
      this.onKill?.(s.side, point);
      return true;
    }
    s.state = 'stagger';
    s.t = 0;
    s.pos.addScaledVector(dir, 0.12 * Math.min(1, taken / 40));
    return false;
  }

  /**
   * Test the player's blade against the crowd. Returns the closest soldier hit.
   * Called once per frame by main when a swing is live.
   */
  testBladeHit(
    base: THREE.Vector3,
    tip: THREE.Vector3,
    tipSpeed: number
  ): CrowdHit | null {
    if (this.soldiers.length === 0 || tipSpeed < 4.2) return null;

    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const d1 = new THREE.Vector3();
    const d2 = new THREE.Vector3();
    const r = new THREE.Vector3();
    const c1 = new THREE.Vector3();
    const c2 = new THREE.Vector3();

    let bestI = -1;
    let bestD = 0.42;
    let bestPoint = new THREE.Vector3();

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      if (s.state === 'dead') continue;
      if (s.side === 'ally') continue;
      a.set(s.pos.x, 0.34, s.pos.z);
      b.set(s.pos.x, 1.72, s.pos.z);
      // closest points between the blade segment and the body axis
      d1.subVectors(tip, base);
      d2.subVectors(b, a);
      r.subVectors(base, a);
      const aDot = d1.dot(d1);
      const eDot = d2.dot(d2);
      const fDot = d2.dot(r);
      let sN = 0;
      let tN = 0;
      if (aDot <= 1e-8) {
        sN = 0;
        tN = THREE.MathUtils.clamp(fDot / eDot, 0, 1);
      } else {
        const cDot = d1.dot(r);
        if (eDot <= 1e-8) {
          tN = 0;
          sN = THREE.MathUtils.clamp(-cDot / aDot, 0, 1);
        } else {
          const bDot = d1.dot(d2);
          const denom = aDot * eDot - bDot * bDot;
          sN =
            denom !== 0
              ? THREE.MathUtils.clamp((bDot * fDot - cDot * eDot) / denom, 0, 1)
              : 0;
          tN = (bDot * sN + fDot) / eDot;
          if (tN < 0) {
            tN = 0;
            sN = THREE.MathUtils.clamp(-cDot / aDot, 0, 1);
          } else if (tN > 1) {
            tN = 1;
            sN = THREE.MathUtils.clamp((bDot - cDot) / aDot, 0, 1);
          }
        }
      }
      c1.copy(base).addScaledVector(d1, sN);
      c2.copy(a).addScaledVector(d2, tN);
      const dist = c1.distanceTo(c2);
      if (dist < bestD) {
        bestD = dist;
        bestI = i;
        bestPoint.copy(c2);
      }
    }

    if (bestI < 0) return null;
    const s = this.soldiers[bestI];
    // A clean cut through the torso is fatal, a glancing one is not.
    const damage = THREE.MathUtils.clamp(tipSpeed * 5.2, 22, 130);
    // aim for the head/neck for the big numbers
    const high = bestPoint.y > 1.44;
    const dmg = high ? damage * 2.1 : damage;
    const dir = new THREE.Vector3(bestPoint.x - s.pos.x, 0, bestPoint.z - s.pos.z);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
    dir.normalize();

    const killed = this.damageSoldier(bestI, dmg, dir, bestPoint);
    return {
      damage: dmg,
      point: bestPoint.clone(),
      dir,
      killed,
      side: s.side,
    };
  }

  update(dt: number, playerPos: THREE.Vector3, playerVulnerable: boolean): void {
    const n = this.soldiers.length;
    if (n === 0) return;

    // Only the two nearest foes are allowed to swarm the player. Without this a
    // twelve-man line all picks the human and you die in four seconds — the
    // classic mass-melee failure. The rest must fight your oath-brothers.
    const playerAttackers = new Set<number>();
    if (playerVulnerable) {
      const near: { i: number; d: number }[] = [];
      for (let i = 0; i < n; i++) {
        const s = this.soldiers[i];
        if (s.side !== 'foe' || s.state === 'dead') continue;
        const d = Math.hypot(s.pos.x - playerPos.x, s.pos.z - playerPos.z);
        // anyone already on top of you swings at *you*, not at your men
        if (d < 2.7) near.push({ i, d: d - 100 });
        else if (d < 6.5) near.push({ i, d });
      }
      near.sort((a, b) => a.d - b.d);
      // three blades at once is the ceiling; the rest hang back a half step so
      // the press reads as a crowd instead of a stapler
      for (let k = 0; k < Math.min(3, near.length); k++) playerAttackers.add(near[k].i);
    }

    // ---- morale: once a line is down to a third it breaks and runs ----
    if (!this.routingSide) {
      if (this.startFoes > 0 && this.countSide('foe') <= Math.max(1, this.startFoes * 0.34)) {
        this.routingSide = 'foe';
        this.onRout?.('foe');
      } else if (this.startAllies > 0 && this.countSide('ally') <= Math.max(1, this.startAllies * 0.34)) {
        this.routingSide = 'ally';
        this.onRout?.('ally');
      }
    }

    // ---- formation slots (only your own men take orders) ----
    const order = this.order;
    let foeCx = 0;
    let foeCz = 0;
    let foeN = 0;
    let allyN = 0;
    for (const s of this.soldiers) {
      if (s.state === 'dead') continue;
      if (s.side === 'foe') {
        foeCx += s.pos.x;
        foeCz += s.pos.z;
        foeN++;
      } else {
        allyN++;
      }
    }
    let fx = 0;
    let fz = -1;
    if (foeN > 0) {
      fx = foeCx / foeN - playerPos.x;
      fz = foeCz / foeN - playerPos.z;
      const l = Math.hypot(fx, fz) || 1;
      fx /= l;
      fz /= l;
    }
    const perpX = -fz;
    const perpZ = fx;
    this.slotX.fill(NaN);
    this.slotZ.fill(NaN);
    if (order !== 'charge') {
      let k = 0;
      for (let i = 0; i < n; i++) {
        const s = this.soldiers[i];
        if (s.side !== 'ally' || s.state === 'dead') continue;
        if (order === 'rally') {
          const ang = (k / Math.max(1, allyN)) * Math.PI * 2;
          this.slotX[i] = playerPos.x + Math.cos(ang) * 2.6;
          this.slotZ[i] = playerPos.z + Math.sin(ang) * 2.6;
        } else {
          const off = k - (allyN - 1) / 2;
          const reach = order === 'line' ? 6.0 : 2.2;
          const spread = order === 'line' ? 1.75 : 1.05;
          this.slotX[i] = playerPos.x + fx * reach + perpX * off * spread;
          this.slotZ[i] = playerPos.z + fz * reach + perpZ * off * spread;
        }
        k++;
      }
    }

    for (let i = 0; i < n; i++) {
      const s = this.soldiers[i];
      s.t += dt;
      s.atkCd -= dt;
      if (s.state === 'dead') {
        s.fall = Math.min(1, s.fall + dt * 3.2);
        continue;
      }

      // ---- retarget occasionally ----
      if (s.target < 0 || this.soldiers[s.target].state === 'dead' || s.t > 3) {
        const t = this.findTarget(i);
        if (t >= 0) {
          s.target = t;
          if (s.state !== 'attack') s.t = 0;
        }
      }

      // ---- a foe near the player turns on him ----
      const distToPlayer = Math.hypot(s.pos.x - playerPos.x, s.pos.z - playerPos.z);
      let wantsPlayer =
        playerVulnerable &&
        playerAttackers.has(i) &&
        distToPlayer < 4.5 &&
        s.state !== 'stagger';

      let tx = 0;
      let tz = 0;
      let targetDist = 1e9;

      if (wantsPlayer) {
        tx = playerPos.x;
        tz = playerPos.z;
        targetDist = distToPlayer;
      } else if (s.target >= 0) {
        const tgt = this.soldiers[s.target];
        tx = tgt.pos.x;
        tz = tgt.pos.z;
        targetDist = Math.hypot(tx - s.pos.x, tz - s.pos.z);
      }

      const meleeRange = wantsPlayer ? 1.75 : 1.2;

      // ---- a broken line does not fight, it runs ----
      const fleeing = this.routingSide === s.side;
      if (fleeing) {
        let ax = 0;
        let az = 1;
        let bestD = 1e9;
        for (let j = 0; j < n; j++) {
          const o = this.soldiers[j];
          if (o === s || o.state === 'dead' || o.side === s.side) continue;
          const d = s.pos.distanceToSquared(o.pos);
          if (d < bestD) {
            bestD = d;
            ax = s.pos.x - o.pos.x;
            az = s.pos.z - o.pos.z;
          }
        }
        const pl = Math.hypot(s.pos.x - playerPos.x, s.pos.z - playerPos.z);
        if (s.side === 'foe' && pl < Math.sqrt(bestD)) {
          ax = s.pos.x - playerPos.x;
          az = s.pos.z - playerPos.z;
        }
        const l = Math.hypot(ax, az) || 1;
        tx = s.pos.x + (ax / l) * 8;
        tz = s.pos.z + (az / l) * 8;
        targetDist = 1e9;
        wantsPlayer = false;
        s.broken = Math.min(1, s.broken + dt * 4);
      } else {
        s.broken = Math.max(0, s.broken - dt * 4);
      }

      // your men hold the formation instead of chasing, unless something is
      // already inside sword reach
      let moveX = tx;
      let moveZ = tz;
      const sx = this.slotX[i];
      const hasSlot = !fleeing && s.side === 'ally' && !Number.isNaN(sx);
      let slotD = 1e9;
      if (hasSlot) {
        slotD = Math.hypot(sx - s.pos.x, this.slotZ[i] - s.pos.z);
        if (!wantsPlayer && targetDist > meleeRange && slotD > 0.6) {
          moveX = sx;
          moveZ = this.slotZ[i];
        }
      }

      if (s.state === 'stagger') {
        if (s.t > 0.55) {
          s.state = 'advance';
          s.t = 0;
        }
      } else if (s.state === 'attack') {
        if (s.t > 0.42 && !s.struck) {
          s.struck = true;
          // the blow lands
          if (wantsPlayer) {
            if (distToPlayer < meleeRange + 1.0) {
              this.onPlayerStruck?.(12 + Math.round(Math.random() * 8), s.pos.clone());
            }
          } else if (s.target >= 0) {
            const tgt = this.soldiers[s.target];
            if (tgt.state !== 'dead' && Math.hypot(tgt.pos.x - s.pos.x, tgt.pos.z - s.pos.z) < 1.9) {
              const dir = new THREE.Vector3(tgt.pos.x - s.pos.x, 0, tgt.pos.z - s.pos.z).normalize();
              const pt = new THREE.Vector3(tgt.pos.x, 1.25, tgt.pos.z);
              this.damageSoldier(s.target, 30 + Math.random() * 26, dir, pt);
              this.onBlood?.(pt, dir, 0.6);
            }
          }
        }
        if (s.t > 0.95) {
          s.state = 'engage';
          s.t = 0;
        }
      } else if (targetDist < meleeRange) {
        // in range: attack when the cooldown allows, otherwise circle
        if (s.atkCd <= 0) {
          s.state = 'attack';
          s.t = 0;
          s.struck = false;
          s.atkCd = 1.55 + Math.random() * 1.5;
          s.attackingPlayer = wantsPlayer;
        } else {
          s.state = 'engage';
          // circle the man you are fighting instead of standing frozen
          const cdx = tx - s.pos.x;
          const cdz = tz - s.pos.z;
          const cl = Math.hypot(cdx, cdz) || 1;
          s.pos.x += (-cdz / cl) * s.orbit * 1.15 * dt;
          s.pos.z += (cdx / cl) * s.orbit * 1.15 * dt;
          s.facing = Math.atan2(cdx, cdz);
        }
      } else {
        s.state = 'advance';
        // men moving to a formation slot double-time it so the wall forms
        // before the enemy line arrives
        const doubleTime = hasSlot && moveX === sx ? 1.3 : 1;
        const speed = (s.side === 'foe' ? 2.35 : 2.6) * doubleTime;
        const dx = moveX - s.pos.x;
        const dz = moveZ - s.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        s.pos.x += (dx / len) * speed * dt;
        s.pos.z += (dz / len) * speed * dt;
        s.walk += dt * speed * 3.2;
        s.facing = hasSlot && moveX === sx ? Math.atan2(fx, fz) : Math.atan2(dx, dz);
      }

      // braced only when actually standing in the wall
      s.guard = order === 'shieldwall' && s.side === 'ally' && hasSlot && slotD < 1.6 ? 1 : 0;

      // ---- separation so the line does not collapse into one point ----
      for (let j = i + 1; j < n; j++) {
        const o = this.soldiers[j];
        if (o.state === 'dead') continue;
        const dx = o.pos.x - s.pos.x;
        const dz = o.pos.z - s.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 1e-6 && d2 < 0.62) {
          const d = Math.sqrt(d2);
          const push = (0.79 - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          s.pos.x -= nx * push;
          s.pos.z -= nz * push;
          o.pos.x += nx * push;
          o.pos.z += nz * push;
        }
      }

      // keep inside the arena
      const r = Math.hypot(s.pos.x, s.pos.z);
      if (r > 18.5) {
        s.pos.multiplyScalar(18.5 / r);
      }
    }

    this.syncInstances(dt);
  }

  private syncInstances(dt: number): void {
    const m = new THREE.Matrix4();
    const root = new THREE.Matrix4();
    const local = new THREE.Matrix4();
    const rot = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];

      const bob =
        s.state === 'advance'
          ? Math.abs(Math.sin(s.walk)) * 0.045
          : Math.sin(s.t * 1.6) * 0.012;

      if (s.state === 'dead') {
        // fall forward onto the flagstones and stay there
        const f = s.fall;
        const eased = 1 - Math.pow(1 - f, 3);
        e.set(eased * Math.PI * 0.5, s.facing, 0);
        q.setFromEuler(e);
        pos.copy(s.pos);
        pos.y = 0.10 + eased * 0.16;
        root.compose(pos, q, one);
      } else {
        e.set(
          s.state === 'stagger' ? -0.22 * Math.min(1, s.t * 3) : 0,
          s.facing,
          s.state === 'stagger' ? 0.10 * Math.min(1, s.t * 3) : 0
        );
        q.setFromEuler(e);
        pos.set(s.pos.x, bob, s.pos.z);
        root.compose(pos, q, one);
      }

      for (let p = 0; p < this.parts.length; p++) {
        const part = this.parts[p];
        local.identity();
        local.makeTranslation(part.pivot.x, part.pivot.y, part.pivot.z);

        const swing = this.partSwing(s, p);
        if (swing !== 0) {
          rot.makeRotationX(swing);
          local.multiply(rot);
        }

        m.multiplyMatrices(root, local);
        part.mesh.setMatrixAt(i, m);
      }
    }

    for (const part of this.parts) {
      part.mesh.instanceMatrix.needsUpdate = true;
    }
    void dt;
  }

  /** Per-part animation angle. Index order matches buildParts(). */
  private partSwing(s: Soldier, partIndex: number): number {
    const walkSwing = s.state === 'advance' ? Math.sin(s.walk) * 0.55 : 0;
    switch (partIndex) {
      case 4: {
        // right arm + sword. +angle swings the arm BACK, -angle swings it
        // forward; the blade extends along the arm, so the whole arc reads.
        if (s.state === 'attack') {
          const t = s.t;
          if (t < 0.42) return -0.30 + 1.80 * (t / 0.42); // raise over the shoulder
          if (t < 0.56) return 1.50 - 2.40 * ((t - 0.42) / 0.14); // chop down
          return -0.90 + 0.60 * Math.min(1, (t - 0.56) / 0.39);
        }
        if (s.state === 'engage') return -0.30;
        return -0.34 + walkSwing * 0.14;
      }
      case 5:
        // left arm + shield, held up in front
        return s.state === 'attack' ? -1.05 : -0.62;
      case 6:
        return walkSwing;
      case 7:
        return -walkSwing;
      default:
        return 0;
    }
  }
}

function mergeGeo(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  let totalVerts = 0;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  for (const g of list) {
    const nonIndexed = g.index ? g.toNonIndexed() : g;
    const p = nonIndexed.attributes.position;
    const nAttr = nonIndexed.attributes.normal;
    const uvAttr = nonIndexed.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      if (nAttr) normals.push(nAttr.getX(i), nAttr.getY(i), nAttr.getZ(i));
      if (uvAttr) uvs.push(uvAttr.getX(i), uvAttr.getY(i));
      else uvs.push(0, 0);
    }
    totalVerts += p.count;
    if (g !== nonIndexed) nonIndexed.dispose();
  }

  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (normals.length === totalVerts * 3) {
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  } else {
    merged.computeVertexNormals();
  }
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}
