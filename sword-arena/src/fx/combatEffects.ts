import * as THREE from 'three';

interface SparkParticle {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  isBlood: boolean;
}

interface SeveredShard {
  mesh: THREE.Group;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  bounces: number;
  settled: boolean;
  age: number;
  /** radius of the piece: it rests on the floor at this height, never sinks through */
  radius: number;
}

interface ClashRing {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  maxScale: number;
}

export class BladeRibbonTrail {
  public mesh: THREE.Mesh;
  private geo: THREE.BufferGeometry;
  private mat: THREE.MeshBasicMaterial;
  private maxSamples: number;
  private baseHistory: THREE.Vector3[] = [];
  private tipHistory: THREE.Vector3[] = [];

  constructor(scene: THREE.Scene, maxSamples = 16, color = 0xc8dcff) {
    this.maxSamples = maxSamples;
    const vertCount = maxSamples * 2;
    this.geo = new THREE.BufferGeometry();
    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 4);
    const indices: number[] = [];

    for (let i = 0; i < maxSamples - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    this.geo.setIndex(indices);

    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  public clear(): void {
    this.baseHistory.length = 0;
    this.tipHistory.length = 0;
  }

  public pushSample(
    basePos: THREE.Vector3,
    tipPos: THREE.Vector3,
    intensity: number,
    tintHex: number
  ): void {
    this.baseHistory.unshift(basePos.clone());
    this.tipHistory.unshift(tipPos.clone());
    if (this.baseHistory.length > this.maxSamples) {
      this.baseHistory.pop();
      this.tipHistory.pop();
    }

    const posAttr = this.geo.attributes.position as THREE.BufferAttribute;
    const colAttr = this.geo.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color(tintHex);
    const n = this.baseHistory.length;

    for (let i = 0; i < this.maxSamples; i++) {
      // Samples beyond the current history must collapse onto the newest one
      // AND be transparent. Clamping position alone still draws a fan of stale
      // geometry out of the blade, which is what the pale wedges across the
      // frame were: a trail with its alpha flag on and no valid age.
      const real = i < n;
      const idx = real ? i : Math.max(0, n - 1);
      if (idx < 0) continue;
      const bp = this.baseHistory[idx];
      const tp = this.tipHistory[idx];

      posAttr.setXYZ(i * 2, bp.x, bp.y, bp.z);
      posAttr.setXYZ(i * 2 + 1, tp.x, tp.y, tp.z);

      const fade = real && n > 1 ? Math.pow(1 - i / (this.maxSamples - 1), 1.8) : 0;
      const alpha = fade * Math.min(1, Math.max(0, intensity));

      colAttr.setXYZW(i * 2, c.r, c.g, c.b, alpha * 0.12);
      colAttr.setXYZW(i * 2 + 1, c.r, c.g, c.b, alpha * 0.88);
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }
}

export class CombatEffectsManager {
  private scene: THREE.Scene;
  private particles: SparkParticle[] = [];
  private sparkLines: THREE.LineSegments;
  private sparkPositions: Float32Array;
  private sparkColors: Float32Array;
  private bloodMesh: THREE.InstancedMesh;
  private shards: SeveredShard[] = [];
  private rings: ClashRing[] = [];
  private onFloorBounce?: (pos: THREE.Vector3) => void;
  private onBloodFloor?: (x: number, z: number, scale: number) => void;

  private readonly MAX_PARTICLES = 260;

  constructor(
    scene: THREE.Scene,
    onFloorBounce?: (pos: THREE.Vector3) => void,
    onBloodFloor?: (x: number, z: number, scale: number) => void
  ) {
    this.scene = scene;
    this.onFloorBounce = onFloorBounce;
    this.onBloodFloor = onBloodFloor;

    for (let i = 0; i < this.MAX_PARTICLES; i++) {
      this.particles.push({
        alive: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        isBlood: false,
      });
    }

    // Velocity-stretched glowing forged steel spark streaks!
    const sparkGeo = new THREE.BufferGeometry();
    this.sparkPositions = new Float32Array(this.MAX_PARTICLES * 2 * 3);
    this.sparkColors = new Float32Array(this.MAX_PARTICLES * 2 * 3);
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(this.sparkColors, 3));

    this.sparkLines = new THREE.LineSegments(
      sparkGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      })
    );
    this.sparkLines.frustumCulled = false;
    scene.add(this.sparkLines);

    // Instanced crimson droplets for visceral hits
    const dropGeo = new THREE.DodecahedronGeometry(0.026, 0);
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0x8a0910,
      roughness: 0.25,
      metalness: 0.1,
    });
    this.bloodMesh = new THREE.InstancedMesh(dropGeo, dropMat, this.MAX_PARTICLES);
    this.bloodMesh.frustumCulled = false;
    this.bloodMesh.count = 0;
    scene.add(this.bloodMesh);
  }

  public spawnSteelSparks(
    origin: THREE.Vector3,
    sprayDir: THREE.Vector3,
    count: number,
    speedScale = 1.0
  ): void {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.alive) continue;
      p.alive = true;
      p.isBlood = false;
      p.pos.copy(origin);
      const speed = (3.5 + Math.random() * 7.8) * speedScale;
      p.vel.set(
        sprayDir.x * 0.55 + (Math.random() - 0.5) * 1.45,
        Math.abs(sprayDir.y) * 0.4 + 0.35 + Math.random() * 1.15,
        sprayDir.z * 0.55 + (Math.random() - 0.5) * 1.45
      ).normalize().multiplyScalar(speed);
      p.maxLife = 0.28 + Math.random() * 0.48;
      p.life = p.maxLife;
      if (++spawned >= count) break;
    }
  }

  public spawnBloodSpray(
    origin: THREE.Vector3,
    slashDir: THREE.Vector3,
    count: number
  ): void {
    let spawned = 0;
    for (const p of this.particles) {
      if (p.alive) continue;
      p.alive = true;
      p.isBlood = true;
      p.pos.copy(origin);
      const speed = 2.4 + Math.random() * 4.8;
      p.vel.set(
        slashDir.x * 0.7 + (Math.random() - 0.5) * 0.9,
        0.4 + Math.random() * 1.1,
        slashDir.z * 0.7 + (Math.random() - 0.5) * 0.9
      ).normalize().multiplyScalar(speed);
      p.maxLife = 0.45 + Math.random() * 0.5;
      p.life = p.maxLife;
      if (++spawned >= count) break;
    }
  }

  public spawnClashRing(origin: THREE.Vector3, isParryOrShatter: boolean): void {
    const geo = new THREE.RingGeometry(0.055, isParryOrShatter ? 0.092 : 0.074, 32);
    const mat = new THREE.MeshBasicMaterial({
      color: isParryOrShatter ? 0xffc864 : 0x9ec8ff,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    mesh.lookAt(origin.x, origin.y + 0.15, origin.z + 1);
    this.scene.add(mesh);
    this.rings.push({
      mesh,
      age: 0,
      maxAge: isParryOrShatter ? 0.20 : 0.14,
      maxScale: isParryOrShatter ? 3.8 : 2.5,
    });
  }

  public spawnSeveredBlade(
    shardGroup: THREE.Group,
    worldPos: THREE.Vector3,
    worldQuat: THREE.Quaternion,
    impulseDir: THREE.Vector3
  ): void {
    // Recentre the piece on its own bounding box so a severed head/arm tumbles
    // around its true centre of mass instead of pivoting around an abstract joint.
    shardGroup.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(shardGroup);
    const centre = box.getCenter(new THREE.Vector3());
    for (const child of shardGroup.children) {
      child.position.sub(centre);
    }
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(0.04, Math.min(size.x, size.y, size.z) * 0.5);

    shardGroup.position.copy(worldPos);
    shardGroup.quaternion.copy(worldQuat);
    this.scene.add(shardGroup);

    // Keep up to 48 severed helmets, pauldrons, limbs & broken blades scattered across the arena!
    if (this.shards.length > 48) {
      const oldest = this.shards.shift()!;
      this.scene.remove(oldest.mesh);
    }

    this.shards.push({
      mesh: shardGroup,
      vel: new THREE.Vector3(
        impulseDir.x * 3.8 + (Math.random() - 0.5) * 2.2,
        3.4 + Math.random() * 1.8,
        impulseDir.z * 3.8 + (Math.random() - 0.5) * 2.2
      ),
      radius,
      angVel: new THREE.Vector3(
        (Math.random() - 0.5) * 22 + 12,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 20
      ),
      bounces: 0,
      settled: false,
      age: 0,
    });
  }

  public clearSeveredShards(): void {
    for (const s of this.shards) {
      this.scene.remove(s.mesh);
    }
    this.shards.length = 0;
  }

  public update(dt: number): void {
    let sparkLineIdx = 0;
    let bloodInstIdx = 0;
    const dummy = new THREE.Object3D();

    for (const p of this.particles) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        continue;
      }

      // Gravity & air drag
      p.vel.y -= 12.8 * dt;
      p.vel.multiplyScalar(Math.exp(-dt * (p.isBlood ? 1.4 : 2.1)));
      p.pos.addScaledVector(p.vel, dt);

      // Floor collision on wet flagstones!
      if (p.pos.y <= 0.015) {
        if (p.isBlood) {
          p.alive = false;
          this.onBloodFloor?.(p.pos.x, p.pos.z, 0.55 + Math.random() * 0.65);
          continue;
        } else {
          p.pos.y = 0.015;
          p.vel.y = Math.abs(p.vel.y) * 0.45;
          p.vel.x *= 0.72;
          p.vel.z *= 0.72;
        }
      }

      const ratio = p.life / p.maxLife;

      if (!p.isBlood) {
        const streakLen = Math.min(0.28, 0.035 + p.vel.length() * 0.022);
        const dir = p.vel.clone().normalize();
        const tailX = p.pos.x - dir.x * streakLen;
        const tailY = p.pos.y - dir.y * streakLen;
        const tailZ = p.pos.z - dir.z * streakLen;

        const base = sparkLineIdx * 6;
        this.sparkPositions[base] = p.pos.x;
        this.sparkPositions[base + 1] = p.pos.y;
        this.sparkPositions[base + 2] = p.pos.z;
        this.sparkPositions[base + 3] = tailX;
        this.sparkPositions[base + 4] = tailY;
        this.sparkPositions[base + 5] = tailZ;

        // White-hot tip -> molten orange tail
        this.sparkColors[base] = 1.0 * ratio;
        this.sparkColors[base + 1] = (0.55 + 0.45 * ratio) * ratio;
        this.sparkColors[base + 2] = (0.15 + 0.65 * ratio * ratio) * ratio;

        this.sparkColors[base + 3] = 0.9 * ratio;
        this.sparkColors[base + 4] = 0.25 * ratio;
        this.sparkColors[base + 5] = 0.02 * ratio;

        sparkLineIdx++;
      } else {
        dummy.position.copy(p.pos);
        const s = 0.7 + (1 - ratio) * 0.6;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        this.bloodMesh.setMatrixAt(bloodInstIdx++, dummy.matrix);
      }
    }

    // Zero out unused spark vertices
    for (let i = sparkLineIdx * 6; i < this.sparkPositions.length; i++) {
      this.sparkPositions[i] = 0;
      this.sparkColors[i] = 0;
    }
    this.sparkLines.geometry.attributes.position.needsUpdate = true;
    this.sparkLines.geometry.attributes.color.needsUpdate = true;

    this.bloodMesh.count = bloodInstIdx;
    if (bloodInstIdx > 0) {
      this.bloodMesh.instanceMatrix.needsUpdate = true;
    }

    // Update clash shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = r.age / r.maxAge;
      const sc = 1 + (r.maxScale - 1) * (1 - Math.pow(1 - t, 3));
      r.mesh.scale.set(sc, sc, 1);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.88;
    }

    // Update severed broken sword shards flying & clattering across floor!
    for (const s of this.shards) {
      if (s.settled) continue;
      s.age += dt;
      s.vel.y -= 13.5 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);

      const dq = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(s.angVel.x * dt, s.angVel.y * dt, s.angVel.z * dt)
      );
      s.mesh.quaternion.multiply(dq);

      const restY = Math.max(0.03, s.radius * 0.92);
      if (s.mesh.position.y <= restY) {
        s.mesh.position.y = restY;
        if (s.bounces < 2 && Math.abs(s.vel.y) > 1.1) {
          s.bounces++;
          s.vel.y = Math.abs(s.vel.y) * 0.36;
          s.vel.x *= 0.6;
          s.vel.z *= 0.6;
          s.angVel.multiplyScalar(0.45);
          this.spawnSteelSparks(s.mesh.position, new THREE.Vector3(0, 1, 0), 8, 0.55);
          this.onFloorBounce?.(s.mesh.position);
        } else {
          // Lay flat on the flagstones without sinking through them
          s.settled = true;
          s.mesh.position.y = restY;
          s.mesh.rotation.x = Math.PI / 2;
          s.mesh.rotation.z = Math.random() * Math.PI * 2;
        }
      }
    }
  }
}
