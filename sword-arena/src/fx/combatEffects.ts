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
  private inkMesh: THREE.Mesh;
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private inkMat: THREE.ShaderMaterial;
  private maxSamples: number;
  private baseHistory: THREE.Vector3[] = [];
  private tipHistory: THREE.Vector3[] = [];
  private clock = 0;

  constructor(scene: THREE.Scene, maxSamples = 18, color = 0xd6e6ff) {
    this.maxSamples = maxSamples;
    const vertCount = maxSamples * 2;
    this.geo = new THREE.BufferGeometry();
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const alphas = new Float32Array(vertCount);
    const indices: number[] = [];

    for (let i = 0; i < maxSamples; i++) {
      const u = i / Math.max(1, maxSamples - 1);
      uvs[i * 4 + 0] = u;
      uvs[i * 4 + 1] = 0; // base of blade
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1; // sharp razor tip
    }

    for (let i = 0; i < maxSamples - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }

    this.geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    this.geo.setIndex(indices);

    const makeTrailMat = (darkInk: boolean) =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTint: { value: new THREE.Color(color) },
          uTime: { value: 0 },
          uDark: { value: darkInk ? 1.0 : 0.0 },
        },
        vertexShader: /* glsl */ `
          attribute float aAlpha;
          varying vec2 vUv;
          varying float vAlpha;
          void main() {
            vUv = uv;
            vAlpha = aAlpha;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uTint;
          uniform float uTime;
          uniform float uDark;
          varying vec2 vUv;
          varying float vAlpha;

          float h21(vec2 p) {
            p = fract(p * vec2(127.1, 311.7));
            p += dot(p, p + 34.5);
            return fract(p.x * p.y);
          }
          float vn(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
                       mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
          }

          void main() {
            if (vAlpha < 0.008) discard;
            // Streaked dry-brush sumi-e (飞白) grain running along the blade arc!
            float s1 = vn(vec2(vUv.x * 7.5 - uTime * 4.5, vUv.y * 16.0));
            float s2 = vn(vec2(vUv.x * 19.0 - uTime * 8.0, vUv.y * 32.0));
            float brush = s1 * 0.65 + s2 * 0.35;
            float tipMask = pow(clamp(vUv.y, 0.0, 1.0), 1.35);
            float headSmooth = smoothstep(0.0, 0.08, vUv.x);
            float razor = exp(-pow((1.0 - vUv.y) / 0.14, 2.0)) * (1.0 - vUv.x * 0.85);
            float dry = smoothstep(vUv.x * 0.62 + (1.0 - vUv.y) * 0.42, 0.92, brush + vUv.y * 0.35);

            if (uDark > 0.5) {
              float a = vAlpha * headSmooth * dry * (0.35 + 0.65 * tipMask) * 0.48;
              if (a < 0.015) discard;
              gl_FragColor = vec4(vec3(0.05, 0.04, 0.05), a);
              return;
            }

            vec3 col = mix(uTint * 0.92, vec3(1.0, 0.98, 0.93), clamp(razor * 0.85 + smoothstep(0.75, 0.95, brush) * 0.35, 0.0, 1.0));
            float a = vAlpha * headSmooth * max(razor * 0.95, dry * tipMask * 0.78);
            if (a < 0.012) discard;
            gl_FragColor = vec4(col, clamp(a, 0.0, 0.92));
          }
        `,
        transparent: true,
        blending: darkInk ? THREE.NormalBlending : THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

    this.inkMat = makeTrailMat(true);
    this.mat = makeTrailMat(false);
    this.inkMesh = new THREE.Mesh(this.geo, this.inkMat);
    this.inkMesh.frustumCulled = false;
    this.inkMesh.renderOrder = 2;
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    scene.add(this.inkMesh, this.mesh);
  }

  public clear(): void {
    this.baseHistory.length = 0;
    this.tipHistory.length = 0;
    const alphaAttr = this.geo.attributes.aAlpha as THREE.BufferAttribute;
    (alphaAttr.array as Float32Array).fill(0);
    alphaAttr.needsUpdate = true;
  }

  public pushSample(
    basePos: THREE.Vector3,
    tipPos: THREE.Vector3,
    intensity: number,
    tintHex: number
  ): void {
    this.clock += 0.016;
    this.baseHistory.unshift(basePos.clone());
    this.tipHistory.unshift(tipPos.clone());
    if (this.baseHistory.length > this.maxSamples) {
      this.baseHistory.pop();
      this.tipHistory.pop();
    }

    const posAttr = this.geo.attributes.position as THREE.BufferAttribute;
    const alphaAttr = this.geo.attributes.aAlpha as THREE.BufferAttribute;
    (this.mat.uniforms.uTint as { value: THREE.Color }).value.setHex(tintHex);
    (this.mat.uniforms.uTime as { value: number }).value = this.clock;
    (this.inkMat.uniforms.uTime as { value: number }).value = this.clock;

    const n = this.baseHistory.length;
    for (let i = 0; i < this.maxSamples; i++) {
      // Collapse unused tail slots onto the newest sample with zero alpha so no stale wedge appears!
      const real = i < n;
      const idx = real ? i : Math.max(0, n - 1);
      if (idx < 0) continue;
      const bp = this.baseHistory[idx];
      const tp = this.tipHistory[idx];

      posAttr.setXYZ(i * 2, bp.x, bp.y, bp.z);
      posAttr.setXYZ(i * 2 + 1, tp.x, tp.y, tp.z);

      const fade = real && n > 1 ? Math.pow(1 - i / (this.maxSamples - 1), 1.65) : 0;
      const alpha = fade * Math.min(1, Math.max(0, intensity));

      alphaAttr.setX(i * 2, alpha * 0.25);
      alphaAttr.setX(i * 2 + 1, alpha * 0.95);
    }

    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }
}

export class CombatEffectsManager {
  private scene: THREE.Scene;
  private particles: SparkParticle[] = [];
  private sparkLines: THREE.LineSegments;
  private sparkPositions: Float32Array;
  private sparkColors: Float32Array;
  private bloodMesh: THREE.InstancedMesh;
  private prevSparkLineIdx = 0;
  private readonly sharedRingGeo = new THREE.RingGeometry(0.055, 0.088, 28);
  private readonly ringMatPool: THREE.MeshBasicMaterial[] = [];
  private readonly tmpDummy = new THREE.Object3D();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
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
    const dropGeo = new THREE.DodecahedronGeometry(0.028, 0);
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0x9e050d,
      emissive: 0x2c0104,
      emissiveIntensity: 0.44,
      roughness: 0.06,
      metalness: 0.03,
    });
    this.bloodMesh = new THREE.InstancedMesh(dropGeo, dropMat, this.MAX_PARTICLES);
    this.bloodMesh.frustumCulled = false;
    this.bloodMesh.userData.skipAO = true;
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
      p.maxLife = 0.18 + Math.random() * 0.30;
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
    const color = isParryOrShatter ? 0xffc864 : 0x9ec8ff;
    let mat = this.ringMatPool.pop();
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
    } else {
      mat.color.setHex(color);
      mat.opacity = 0.88;
    }
    const mesh = new THREE.Mesh(this.sharedRingGeo, mat);
    mesh.userData.skipAO = true;
    mesh.position.copy(origin);
    mesh.lookAt(origin.x, origin.y + 0.15, origin.z + 1);
    // 弹反: the ground-plane shock ring was the biggest offender for the "procedural geometry" read —
    // a perfectly round expanding hoop is exactly what a real blade-on-blade clash does NOT produce.
    // A parry now emits only a tight, faint, very short-lived chip ring (the metal flash itself comes from
    // the spark burst), while a normal clash keeps its wider air ring.
    mesh.scale.setScalar(isParryOrShatter ? 0.55 : 0.8);
    this.scene.add(mesh);
    this.rings.push({
      mesh,
      age: 0,
      maxAge: isParryOrShatter ? 0.12 : 0.14,
      maxScale: isParryOrShatter ? 1.55 : 2.1,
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
    const dummy = this.tmpDummy;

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
        // 真火花是短促的：0.06–0.16m 的碎火星，而不是 0.28m 长的光矛。
        const streakLen = Math.min(0.15, 0.022 + p.vel.length() * 0.013);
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

    // Zero out only previously-used tail vertices and skip idle GPU uploads!
    if (sparkLineIdx > 0 || this.prevSparkLineIdx > 0) {
      const clearEnd = this.prevSparkLineIdx * 6;
      for (let i = sparkLineIdx * 6; i < clearEnd; i++) {
        this.sparkPositions[i] = 0;
        this.sparkColors[i] = 0;
      }
      const span = Math.max(sparkLineIdx, this.prevSparkLineIdx) * 6;
      const posAttr = this.sparkLines.geometry.attributes.position as THREE.BufferAttribute;
      const colAttr = this.sparkLines.geometry.attributes.color as THREE.BufferAttribute;
      posAttr.clearUpdateRanges();
      posAttr.addUpdateRange(0, span);
      posAttr.needsUpdate = true;
      colAttr.clearUpdateRanges();
      colAttr.addUpdateRange(0, span);
      colAttr.needsUpdate = true;
      this.sparkLines.geometry.setDrawRange(0, sparkLineIdx * 2);
      this.prevSparkLineIdx = sparkLineIdx;
    }

    this.bloodMesh.count = bloodInstIdx;
    if (bloodInstIdx > 0) {
      this.bloodMesh.instanceMatrix.clearUpdateRanges();
      this.bloodMesh.instanceMatrix.addUpdateRange(0, bloodInstIdx * 16);
      this.bloodMesh.instanceMatrix.needsUpdate = true;
    }

    // Update clash shockwave rings (return materials to pool!)
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.scene.remove(r.mesh);
        const mat = r.mesh.material as THREE.MeshBasicMaterial;
        if (this.ringMatPool.length < 24) this.ringMatPool.push(mat);
        else mat.dispose();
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

      this.tmpEuler.set(s.angVel.x * dt, s.angVel.y * dt, s.angVel.z * dt);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      s.mesh.quaternion.multiply(this.tmpQuat);

      const restY = Math.max(0.03, s.radius * 0.92);
      if (s.mesh.position.y <= restY) {
        s.mesh.position.y = restY;
        if (s.bounces < 2 && Math.abs(s.vel.y) > 1.1) {
          s.bounces++;
          s.vel.y = Math.abs(s.vel.y) * 0.36;
          s.vel.x *= 0.6;
          s.vel.z *= 0.6;
          s.angVel.multiplyScalar(0.45);
          this.spawnSteelSparks(s.mesh.position, this.tmpUp, 8, 0.55);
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
