import * as THREE from 'three';

/**
 * v0.4 · BLOOD PHYSICS
 * - Sticky blade coating that accumulates hit by hit (albedo streaks + normal relief,
 *   glossy when wet -> matte maroon when it coagulates).
 * - Living drip simulation: the blade's LOWEST world point sheds droplets under
 *   gravity; droplets splash on the flagstones and leave growing pools.
 * - Slinging: fast swings centrifuge the coat off along the tangent.
 * - Arterial spurts, gore chunks and bone splinters for dismemberment.
 */

export interface BloodSplatSink {
  (x: number, z: number, scale: number): void;
}

interface Droplet {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  size: number;
  life: number;
  alive: boolean;
}

interface GoreChunk {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  rot: THREE.Euler;
  size: number;
  life: number;
  alive: boolean;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function rnd(s: number): number {
  const x = Math.sin(s * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Streaky, coagulated blood sheet used on blades (v axis runs hilt -> tip). */
function createBloodSheet(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const W = 128;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);

  // Base film of blood
  const base = ctx.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, 'rgba(96,5,10,0.28)');
  base.addColorStop(0.35, 'rgba(126,8,12,0.62)');
  base.addColorStop(0.72, 'rgba(74,3,7,0.72)');
  base.addColorStop(1, 'rgba(40,2,4,0.55)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  // Vertical drip trails (capillary flow down the blade)
  for (let i = 0; i < 42; i++) {
    const x = rnd(i * 3.7) * W;
    const y0 = rnd(i * 5.1 + 2) * H * 0.7;
    const len = 40 + rnd(i * 2.9) * 260;
    const w = 1 + rnd(i * 7.3) * 4;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + len);
    g.addColorStop(0, 'rgba(150,10,16,0.72)');
    g.addColorStop(0.7, 'rgba(92,4,8,0.5)');
    g.addColorStop(1, 'rgba(60,2,5,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y0, w, len);
    // droplet swelling at the head of each trail
    ctx.beginPath();
    ctx.fillStyle = 'rgba(160,12,18,0.85)';
    ctx.ellipse(x + w * 0.5, y0 + len, w * 0.8, w * 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Clots / darker islands
  for (let i = 0; i < 70; i++) {
    const x = rnd(i * 4.3 + 8) * W;
    const y = rnd(i * 6.7 + 1) * H;
    const r = 2 + rnd(i * 8.9) * 11;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(38,1,3,0.7)');
    g.addColorStop(1, 'rgba(38,1,3,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  // Height -> normal for wet relief
  const [hc, hctx] = makeCanvas(W, H);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) {
    const x = rnd(i * 2.1 + 5) * W;
    const y = rnd(i * 3.3 + 9) * H;
    hctx.fillStyle = `rgba(${90 + rnd(i * 4.4) * 120},${90},${90},0.4)`;
    hctx.beginPath();
    hctx.arc(x, y, 0.7 + rnd(i * 6.6) * 1.8, 0, Math.PI * 2);
    hctx.fill();
  }
  const img = hctx.getImageData(0, 0, W, H).data;
  const [nc, nctx] = makeCanvas(W, H);
  const nImg = nctx.createImageData(W, H);
  const at = (x: number, y: number) =>
    img[(((y + H) % H) * W + ((x + W) % W)) * 4] / 255;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = at(x + 1, y) - at(x - 1, y);
      const dy = at(x, y + 1) - at(x, y - 1);
      const nx = -dx * 3.0;
      const ny = -dy * 3.0;
      const l = Math.hypot(nx, ny, 1);
      const i = (y * W + x) * 4;
      nImg.data[i] = ((nx / l) * 0.5 + 0.5) * 255;
      nImg.data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      nImg.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      nImg.data[i + 3] = 255;
    }
  }
  nctx.putImageData(nImg, 0, 0);
  const normalMap = new THREE.CanvasTexture(nc);
  normalMap.wrapS = normalMap.wrapT = THREE.ClampToEdgeWrapping;
  return { map, normalMap };
}

/** Irregular puddle decal with a wet specular centre. */
function createPoolTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(138,5,13,0.95)');
  g.addColorStop(0.55, 'rgba(156,7,15,0.84)');
  g.addColorStop(0.86, 'rgba(96,3,9,0.56)');
  g.addColorStop(1, 'rgba(72,2,6,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  // organic blob outline
  const pts = 20;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const r = S * 0.46 * (0.78 + rnd(i * 3.3) * 0.28);
    const x = S / 2 + Math.cos(a) * r;
    const y = S / 2 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.quadraticCurveTo(x, y, x, y);
  }
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class BloodSystem {
  private scene: THREE.Scene;
  private onSplat: BloodSplatSink;
  private droplets: Droplet[] = [];
  private dropMesh: THREE.InstancedMesh;
  private chunkMesh: THREE.InstancedMesh;
  private chunkBoneMesh: THREE.InstancedMesh;
  private chunks: GoreChunk[] = [];
  private boneChunks: GoreChunk[] = [];
  private pools: { mesh: THREE.Mesh; age: number; maxAge: number; targetR: number }[] = [];
  private poolMat: THREE.MeshStandardMaterial;
  private poolTex: THREE.Texture;
  private static readonly MAX_DROPLETS = 320;
  private static readonly MAX_CHUNKS = 26;
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private tmpP = new THREE.Vector3();

  public readonly bladeSheet: { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture };

  constructor(scene: THREE.Scene, onSplat: BloodSplatSink) {
    this.scene = scene;
    this.onSplat = onSplat;
    this.bladeSheet = createBloodSheet();

    for (let i = 0; i < BloodSystem.MAX_DROPLETS; i++) {
      this.droplets.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        size: 1,
        life: 0,
        alive: false,
      });
    }
    for (let i = 0; i < BloodSystem.MAX_CHUNKS; i++) {
      this.chunks.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        rot: new THREE.Euler(),
        size: 1,
        life: 0,
        alive: false,
      });
      this.boneChunks.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        rot: new THREE.Euler(),
        size: 1,
        life: 0,
        alive: false,
      });
    }

    const dropMat = new THREE.MeshStandardMaterial({
      color: 0x98040c,
      emissive: 0x2b0104,
      emissiveIntensity: 0.48,
      roughness: 0.05,
      metalness: 0.02,
      envMapIntensity: 1.4,
    });
    this.dropMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.0115, 8, 6),
      dropMat,
      BloodSystem.MAX_DROPLETS
    );
    this.dropMesh.frustumCulled = false;
    this.dropMesh.count = 0;
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.dropMesh);

    const fleshMat = new THREE.MeshStandardMaterial({
      color: 0x7d0d16,
      roughness: 0.28,
      metalness: 0.0,
      envMapIntensity: 1.2,
    });
    this.chunkMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.03, 0),
      fleshMat,
      BloodSystem.MAX_CHUNKS
    );
    this.chunkMesh.frustumCulled = false;
    this.chunkMesh.count = 0;
    this.chunkMesh.castShadow = true;
    this.chunkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.chunkMesh);

    const boneMat = new THREE.MeshStandardMaterial({
      color: 0xe3d9bf,
      roughness: 0.42,
      metalness: 0.0,
    });
    this.chunkBoneMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.009, 0.011, 0.05, 6),
      boneMat,
      BloodSystem.MAX_CHUNKS
    );
    this.chunkBoneMesh.frustumCulled = false;
    this.chunkBoneMesh.count = 0;
    this.chunkBoneMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.chunkBoneMesh);

    this.poolTex = createPoolTexture();
    this.poolMat = new THREE.MeshStandardMaterial({
      map: this.poolTex,
      transparent: true,
      opacity: 0.94,
      roughness: 0.08,
      metalness: 0.32,
      envMapIntensity: 1.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
  }

  /** Small persistent puddle that spreads out over ~1.2s. */
  public spawnPool(x: number, z: number, radius: number): void {
    const geo = new THREE.CircleGeometry(1, 20);
    const mesh = new THREE.Mesh(geo, this.poolMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, 0.012 + Math.random() * 0.004, z);
    mesh.scale.setScalar(radius);
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.pools.push({ mesh, age: 0, maxAge: 42, targetR: radius });
    if (this.pools.length > 26) {
      const old = this.pools.shift()!;
      this.scene.remove(old.mesh);
      old.mesh.geometry.dispose();
    }
  }

  public spawnSpray(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    count: number,
    speed = 4.5,
    inherited?: THREE.Vector3
  ): void {
    let spawned = 0;
    for (const d of this.droplets) {
      if (d.alive) continue;
      d.alive = true;
      d.pos.copy(origin).add(
        this.tmpP.set(
          (Math.random() - 0.5) * 0.05,
          (Math.random() - 0.5) * 0.05,
          (Math.random() - 0.5) * 0.05
        )
      );
      const spread = 0.85;
      d.vel
        .set(
          dir.x + (Math.random() - 0.5) * spread,
          dir.y + Math.random() * 0.85 - 0.12,
          dir.z + (Math.random() - 0.5) * spread
        )
        .normalize()
        .multiplyScalar(speed * (0.42 + Math.random() * 1.05));
      if (inherited) d.vel.addScaledVector(inherited, 0.22);
      d.size = 0.45 + Math.random() * 1.15;
      d.life = 2.6;
      if (++spawned >= count) break;
    }
  }

  /** Dark slow ooze from a fresh stump — hangs and falls. */
  public spawnBleed(origin: THREE.Vector3, count = 6): void {
    let spawned = 0;
    for (const d of this.droplets) {
      if (d.alive) continue;
      d.alive = true;
      d.pos.copy(origin);
      d.vel.set((Math.random() - 0.5) * 0.35, -0.4 - Math.random() * 0.5, (Math.random() - 0.5) * 0.35);
      d.size = 0.8 + Math.random() * 1.3;
      d.life = 3.2;
      if (++spawned >= count) break;
    }
  }

  public spawnGore(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    count: number,
    withBone = true
  ): void {
    for (let i = 0; i < count; i++) {
      const arr = i % 3 === 0 && withBone ? this.boneChunks : this.chunks;
      const c = arr.find((v) => !v.alive);
      if (!c) continue;
      c.alive = true;
      c.pos.copy(origin).add(
        new THREE.Vector3(
          (Math.random() - 0.5) * 0.1,
          (Math.random() - 0.5) * 0.1,
          (Math.random() - 0.5) * 0.1
        )
      );
      c.vel
        .set(dir.x * 0.6 + (Math.random() - 0.5) * 1.9, 1.5 + Math.random() * 2.6, dir.z * 0.6 + (Math.random() - 0.5) * 1.9)
        .multiplyScalar(0.85 + Math.random() * 0.6);
      c.spin.set((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24);
      c.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      c.size = 0.55 + Math.random() * 1.1;
      c.life = 40;
    }
  }

  public update(dt: number): void {
    let n = 0;
    const gravity = -9.6;
    for (const d of this.droplets) {
      if (!d.alive) continue;
      d.life -= dt;
      d.vel.y += gravity * dt;
      d.vel.multiplyScalar(1 - 0.55 * dt); // air drag on a viscous droplet
      d.pos.addScaledVector(d.vel, dt);

      if (d.pos.y <= 0.014) {
        d.alive = false;
        const sp = Math.hypot(d.vel.x, d.vel.z);
        const splatScale = 0.24 + Math.min(1.5, sp * 0.12) * d.size;
        // Not every droplet needs its own decal — keep the flagstones readable.
        if (splatScale > 0.42 || Math.random() < 0.45) {
          this.onSplat(d.pos.x, d.pos.z, splatScale);
        }
        continue;
      }
      if (d.life <= 0) {
        d.alive = false;
        continue;
      }
      this.tmpM.compose(d.pos, this.tmpQ.identity(), this.tmpS.setScalar(d.size));
      this.dropMesh.setMatrixAt(n++, this.tmpM);
    }
    this.dropMesh.count = n;
    this.dropMesh.instanceMatrix.needsUpdate = true;

    const stepChunks = (
      arr: GoreChunk[],
      mesh: THREE.InstancedMesh,
      bounce: boolean
    ) => {
      let k = 0;
      for (const c of arr) {
        if (!c.alive) continue;
        c.vel.y += gravity * dt;
        c.pos.addScaledVector(c.vel, dt);
        if (c.pos.y < 0.02) {
          c.pos.y = 0.02;
          if (Math.abs(c.vel.y) > 0.5 && bounce) {
            c.vel.y *= -0.28;
            c.vel.x *= 0.55;
            c.vel.z *= 0.55;
          } else {
            c.vel.set(0, 0, 0);
            c.spin.multiplyScalar(0.7);
            c.life -= dt;
            if (c.life <= 0) {
              c.alive = false;
              continue;
            }
          }
        }
        c.rot.x += c.spin.x * dt;
        c.rot.y += c.spin.y * dt;
        c.rot.z += c.spin.z * dt;
        this.tmpQ.setFromEuler(c.rot);
        this.tmpM.compose(c.pos, this.tmpQ, this.tmpS.setScalar(c.size));
        mesh.setMatrixAt(k++, this.tmpM);
      }
      mesh.count = k;
      mesh.instanceMatrix.needsUpdate = true;
    };
    stepChunks(this.chunks, this.chunkMesh, true);
    stepChunks(this.boneChunks, this.chunkBoneMesh, true);

    for (let i = this.pools.length - 1; i >= 0; i--) {
      const p = this.pools[i];
      p.age += dt;
      const grow = Math.min(1, p.age / 1.1);
      p.mesh.scale.setScalar(p.targetR * (0.55 + grow * 0.45));
      if (p.age > p.maxAge) {
        p.mesh.scale.setScalar(p.targetR * Math.max(0, 1 - (p.age - p.maxAge) / 3));
        if (p.age > p.maxAge + 3) {
          this.scene.remove(p.mesh);
          p.mesh.geometry.dispose();
          this.pools.splice(i, 1);
        }
      }
    }
  }

  public clearFloor(): void {
    for (const p of this.pools) {
      this.scene.remove(p.mesh);
      p.mesh.geometry.dispose();
    }
    this.pools.length = 0;
    for (const d of this.droplets) d.alive = false;
    for (const c of this.chunks) c.alive = false;
    for (const c of this.boneChunks) c.alive = false;
  }
}

/**
 * Blade blood coat: drives the blood overlay mesh + tints the steel itself,
 * and emits real dripping droplets from the blade's lowest world point.
 */
export class BladeBloodCoat {
  public amount = 0; // 0..1 how much blood is stuck on the blade
  public wetness = 0; // 1 = fresh & runny, 0 = dried black crust
  private dripAccum = 0;
  private slingAccum = 0;
  private overlay: THREE.Mesh;
  private overlayMat: THREE.MeshStandardMaterial;
  private steelMat: THREE.MeshStandardMaterial;
  private baseSteelColor = new THREE.Color();
  private baseRoughness = 0.2;
  private baseMetalness = 0.94;

  constructor(
    overlay: THREE.Mesh,
    steelMat: THREE.MeshStandardMaterial,
    sheet: { map: THREE.Texture; normalMap: THREE.Texture }
  ) {
    this.overlay = overlay;
    this.steelMat = steelMat;
    this.baseSteelColor.copy(steelMat.color);
    this.baseRoughness = steelMat.roughness;
    this.baseMetalness = steelMat.metalness;

    this.overlayMat = new THREE.MeshStandardMaterial({
      map: sheet.map,
      normalMap: sheet.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      color: 0xb01a20,
      roughness: 0.1,
      metalness: 0.05,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      envMapIntensity: 1.9,
    });
    overlay.material = this.overlayMat;
    overlay.renderOrder = 1;
  }

  public addBlood(v: number): void {
    this.amount = Math.min(1, this.amount + v);
    this.wetness = 1;
  }

  public setAmount(v: number): void {
    if (v > this.amount + 0.02) this.wetness = 1;
    this.amount = THREE.MathUtils.clamp(v, 0, 1);
  }

  /**
   * @param lowPoint lowest world point of the blade (drips fall from here)
   * @param tipWorld blade tip in world space
   * @param tipSpeed current tip speed, used for centrifugal slinging
   */
  public update(
    dt: number,
    blood: BloodSystem,
    lowPoint: THREE.Vector3,
    tipWorld: THREE.Vector3,
    tipSpeed: number,
    slingDir: THREE.Vector3
  ): void {
    this.wetness = Math.max(0, this.wetness - dt * 0.06); // coagulates over ~16s
    const wet = 0.35 + this.wetness * 0.65;

    this.overlayMat.opacity = this.amount * 0.96;
    this.overlayMat.color.setRGB(
      0.62 + this.wetness * 0.16,
      0.05 + this.wetness * 0.02,
      0.06 + this.wetness * 0.02
    );
    this.overlayMat.roughness = THREE.MathUtils.lerp(0.62, 0.07, this.wetness); // dry crust vs wet gloss

    // Steel itself gets contaminated: darker, less reflective, streaked red
    const stain = Math.min(1, this.amount * 1.15);
    this.steelMat.color.copy(this.baseSteelColor).lerp(new THREE.Color(0x5b1418), stain * 0.62);
    this.steelMat.roughness = THREE.MathUtils.lerp(this.baseRoughness, 0.44, stain * (1 - this.wetness * 0.35));
    this.steelMat.metalness = THREE.MathUtils.lerp(this.baseMetalness, 0.55, stain * 0.8);

    // --- DRIPPING ---
    if (this.amount > 0.12) {
      this.dripAccum += dt * (this.amount * 2.6 + this.wetness * 1.4);
      while (this.dripAccum >= 1) {
        this.dripAccum -= 1;
        blood.spawnSpray(lowPoint, new THREE.Vector3(0, -1, 0), 1, 0.6 + Math.random() * 0.5);
        this.amount = Math.max(0, this.amount - 0.004);
      }
    }

    // --- SLINGING: fast cuts throw the coat off along the tangent ---
    if (tipSpeed > 7.0 && this.amount > 0.1) {
      this.slingAccum += dt * (tipSpeed - 7.0) * 1.5;
      while (this.slingAccum >= 1) {
        this.slingAccum -= 1;
        const at = lowPoint.clone().lerp(tipWorld, 0.4 + Math.random() * 0.6);
        blood.spawnSpray(
          at,
          slingDir.clone().normalize(),
          1,
          2.0 + Math.random() * 3.4
        );
        this.amount = Math.max(0, this.amount - 0.006);
      }
    }
    void wet;
  }

  public wipe(): void {
    this.amount = 0;
    this.wetness = 0;
  }
}
