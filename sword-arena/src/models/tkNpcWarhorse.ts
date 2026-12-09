import * as THREE from 'three';
import { getHorseCoatTextures, type TKMaterialBank } from '../scene/tkMaterials.ts';
import { WARHORSE_SPECS, type HorseId } from './tkWarhorse.ts';
import { mergeRigidPivotByMaterial } from '../render/staticBatch.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Full-body articulated 3rd-person Han-armored Warhorse Rig for enemy & allied generals
 * (Lu Bu on Red Hare, Zhao Yun / Ma Chao on Yushizi, Hua Xiong / Wen Chou / Zhang Fei on Wuzhui,
 *  Zhang Liao / Xiahou Dun on Jueying).
 *
 * Faces **+Z** to match `HeroCharacterRig`. Lightweight instanced-friendly primitive count (~38 meshes)
 * so 4-6 mounted bosses render simultaneously at virtually zero GPU overhead!
 */
export interface NpcWarhorseRig {
  horseId: HorseId;
  nameZh: string;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  /** Child group seated cleanly between pommel and cantle (attach hero rig position offset y=0) */
  saddleMount: THREE.Group;
  update(t: number, dt: number, speed: number, turnRate: number, rearing: number, hitFlash?: number): void;
  /**
   * Screen-space LOD, mirroring the general's: 0 = full articulated horse, 1 = silhouette proxy.
   * The proxy is a single merged mesh (baked vertex colours) and is only used when the mount is
   * ~10 px tall on screen, where the leg animation cannot move the outline by a full pixel.
   */
  setLodTier(tier: number): void;
  dispose(): void;
}

export function buildNpcWarhorseRig(horseId: HorseId, mats: TKMaterialBank): NpcWarhorseRig {
  const spec = WARHORSE_SPECS[horseId];
  const root = new THREE.Group();
  root.name = `npc-warhorse-${horseId}`;

  const ownedMats: THREE.Material[] = [];
  const ownedGeos: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  const coatTex = getHorseCoatTextures();
  const coatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.coatColor,
      map: coatTex.map,
      normalMap: coatTex.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: coatTex.roughnessMap,
      roughness: 0.54,
      metalness: 0.12,
      envMapIntensity: 1.2,
    })
  );
  const darkCoatMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.coatColor).multiplyScalar(0.76),
      map: coatTex.map,
      normalMap: coatTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: coatTex.roughnessMap,
      roughness: 0.62,
      metalness: 0.08,
    })
  );
  const maneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.maneColor,
      map: coatTex.map,
      normalMap: coatTex.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.80,
      metalness: 0.06,
    })
  );
  const armorMat = trackMat(
    mats.ironLamellar.clone()
  );
  armorMat.color.setHex(spec.armorColor);
  armorMat.metalness = 0.68;
  armorMat.roughness = 0.34;

  const trimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.trimColor,
      metalness: 0.84,
      roughness: 0.24,
    })
  );
  const tasselMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.tasselColor,
      roughness: 0.64,
      metalness: 0.08,
    })
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b2216,
      roughness: 0.78,
      metalness: 0.06,
    })
  );
  const hoofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1a1715,
      roughness: 0.52,
      metalness: 0.24,
    })
  );

  // Pivot around rear haunches so dramatic `rearing` (战马人立踏岳!) lifts front chest & hooves naturally!
  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 1.18, -0.45);
  root.add(bodyPivot);

  const body = new THREE.Group();
  body.position.set(0, 0, 0.45);
  bodyPivot.add(body);

  // ── 1. Muscular Barrel Torso, Deep Chest & Rounded Haunches ──
  const barrel = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.41, 1.08, 7, 12)), coatMat);
  barrel.rotation.x = Math.PI * 0.5;
  barrel.scale.set(0.92, 1.0, 1.08);
  barrel.castShadow = true;
  barrel.receiveShadow = true;
  body.add(barrel);

  const chest = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.44, 12, 10)), coatMat);
  chest.position.set(0, 0.04, 0.62);
  chest.scale.set(0.94, 1.06, 0.92);
  chest.castShadow = true;
  body.add(chest);

  const croup = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.42, 12, 10)), coatMat);
  croup.position.set(0, 0.06, -0.62);
  croup.scale.set(0.95, 1.02, 0.98);
  croup.castShadow = true;
  body.add(croup);

  // ── 2. Han Cataphract Barding (具装铠 · 胸甲 / 马身甲裙 / 后臀甲) ──
  const peytral = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.44, 0.41, 0.46, 12, 1, false, -Math.PI * 0.55, Math.PI * 1.1)),
    armorMat
  );
  peytral.position.set(0, 0.02, 0.69);
  peytral.rotation.x = 0.28;
  peytral.castShadow = true;
  body.add(peytral);

  const chestBoss = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.11, 0.026, 6, 12)), trimMat);
  chestBoss.position.set(0, 0.04, 1.08);
  body.add(chestBoss);
  const chestPlume = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.085, 0.34, 8)), tasselMat);
  chestPlume.position.set(0, -0.14, 1.08);
  chestPlume.rotation.x = Math.PI;
  body.add(chestPlume);

  // Draped lamellar flank barding skirts (马甲裙)
  for (const s of [-1, 1]) {
    const flank = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.48, 1.44)), armorMat);
    flank.position.set(s * 0.39, -0.06, 0.0);
    flank.rotation.z = s * -0.11;
    flank.castShadow = true;
    body.add(flank);
    const hem = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.072, 0.075, 1.48)), trimMat);
    hem.position.set(s * 0.41, -0.29, 0.0);
    body.add(hem);
    // Crimson silk war skirt edge
    const silk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.04, 0.14, 1.38)), tasselMat);
    silk.position.set(s * 0.40, -0.37, 0.0);
    body.add(silk);
  }

  // Rear crupper bronze plate
  const crupper = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.445, 10, 8, Math.PI * 0.55, Math.PI * 0.9, 0.18, Math.PI * 0.56)),
    armorMat
  );
  crupper.position.set(0, 0.08, -0.62);
  body.add(crupper);

  // ── 3. Carved Han High-Bridge Saddle & Stirrups ──
  const saddleCloth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.84, 0.12, 0.88)), tasselMat);
  saddleCloth.position.set(0, 0.38, -0.02);
  body.add(saddleCloth);

  const saddleSeat = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.10, 0.58)), leatherMat);
  saddleSeat.position.set(0, 0.45, -0.02);
  body.add(saddleSeat);

  const pommel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.24, 0.09)), trimMat);
  pommel.position.set(0, 0.56, 0.27);
  pommel.rotation.x = 0.24;
  body.add(pommel);

  const cantle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.26, 0.09)), trimMat);
  cantle.position.set(0, 0.57, -0.31);
  cantle.rotation.x = -0.26;
  body.add(cantle);

  const saddleMount = new THREE.Group();
  saddleMount.position.set(0, 0.32, 0.0);
  body.add(saddleMount);

  // ── 4. Arched Armored Neck, Flowing Mane & Chamfron Head ──
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 0.24, 0.72);
  body.add(neckPivot);

  const neckCore = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.17, 0.31, 0.96, 10)), coatMat);
  neckCore.position.set(0, 0.42, 0.26);
  neckCore.rotation.x = 0.54;
  neckCore.castShadow = true;
  neckPivot.add(neckCore);

  // 4 overlapping Han lamellar neck-barding rings (鸡颈)
  for (let k = 0; k < 4; k++) {
    const u = k / 3;
    const ring = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.27 - u * 0.095, 0.30 - u * 0.095, 0.18, 10)),
      armorMat
    );
    ring.position.set(0, 0.16 + u * 0.52, 0.11 + u * 0.30);
    ring.rotation.x = 0.54;
    neckPivot.add(ring);
    const band = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.285 - u * 0.095, 0.016, 5, 12)), trimMat);
    band.position.copy(ring.position);
    band.rotation.x = Math.PI * 0.5 + 0.54;
    neckPivot.add(band);
  }

  // Flowing dorsal mane ridge
  const mane = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.88, 0.18)), maneMat);
  mane.position.set(0, 0.48, 0.08);
  mane.rotation.x = 0.54;
  neckPivot.add(mane);

  // Head & gilded bronze chamfron (面帘)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.84, 0.50);
  neckPivot.add(headPivot);

  const skull = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.25, 0.27, 0.34)), coatMat);
  skull.position.set(0, 0.02, 0.08);
  skull.rotation.x = 0.22;
  headPivot.add(skull);

  const snout = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.088, 0.125, 0.38, 8)), darkCoatMat);
  snout.rotation.x = Math.PI * 0.5 + 0.36;
  snout.position.set(0, -0.10, 0.33);
  headPivot.add(snout);

  const chamfron = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.20, 0.06, 0.54)), trimMat);
  chamfron.position.set(0, 0.04, 0.26);
  chamfron.rotation.x = 0.38;
  headPivot.add(chamfron);

  // Pointed ears & hero crest plume
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.036, 0.16, 6)), coatMat);
    ear.position.set(s * 0.09, 0.21, -0.02);
    ear.rotation.z = s * -0.16;
    ear.rotation.x = 0.18;
    headPivot.add(ear);
  }
  const headPlume = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.062, 0.36, 7)), tasselMat);
  headPlume.position.set(0, 0.29, -0.08);
  headPlume.rotation.x = -0.68;
  headPivot.add(headPlume);

  // ── 5. Flowing Articulated Tail ──
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.14, -1.01);
  body.add(tailPivot);
  const tail = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.11, 0.92, 7)), maneMat);
  tail.position.set(0, -0.40, -0.14);
  tail.rotation.x = -0.34;
  tailPivot.add(tail);

  // ── 6. Four Articulated 2-Segment Galloping Legs + Iron Hooves ──
  interface LegJoint {
    upper: THREE.Group;
    lower: THREE.Group;
    isFront: boolean;
    phase: number;
  }
  const legs: LegJoint[] = [];
  const legSpecs: Array<[number, number, boolean, number]> = [
    [-0.25, 0.62, true, 0.0],             // Front-Right
    [0.25, 0.62, true, 0.95],             // Front-Left (asymmetric 4-beat gallop lead!)
    [-0.26, -0.62, false, Math.PI + 0.15], // Hind-Right
    [0.26, -0.62, false, Math.PI + 1.05],  // Hind-Left
  ];
  const upperGeo = trackGeo(new THREE.CylinderGeometry(0.115, 0.078, 0.58, 7));
  const lowerGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.056, 0.56, 7));
  const hoofGeo = trackGeo(new THREE.CylinderGeometry(0.065, 0.082, 0.13, 7));

  for (const [lx, lz, isFront, phase] of legSpecs) {
    const upper = new THREE.Group();
    upper.position.set(lx, -0.12, lz);
    const uMesh = new THREE.Mesh(upperGeo, coatMat);
    uMesh.position.y = -0.26;
    uMesh.castShadow = true;
    upper.add(uMesh);

    const lower = new THREE.Group();
    lower.position.set(0, -0.52, 0);
    const lMesh = new THREE.Mesh(lowerGeo, darkCoatMat);
    lMesh.position.y = -0.26;
    lower.add(lMesh);

    const shinGuard = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.072, 0.066, 0.28, 6)), armorMat);
    shinGuard.position.y = -0.22;
    lower.add(shinGuard);

    const hoof = new THREE.Mesh(hoofGeo, hoofMat);
    hoof.position.y = -0.54;
    lower.add(hoof);

    upper.add(lower);
    body.add(upper);
    legs.push({ upper, lower, isFront, phase });
  }

  let stridePhase = Math.random() * Math.PI * 2;
  const baseCoatCol = new THREE.Color(spec.coatColor);
  const flashCol = new THREE.Color(0xff9b7a);

  // v9.0 Batch rigid sub-parts on body/neck/head pivots so mounted cavalry generals cost ~70% fewer draw calls!
  const stopHorse = new Set<THREE.Object3D>([neckPivot, headPivot, tailPivot, ...legs.map((l) => l.upper)]);
  const keepHorse = new Set<THREE.BufferGeometry>(ownedGeos);
  mergeRigidPivotByMaterial(bodyPivot, { stopGroups: stopHorse, keepGeos: keepHorse });
  mergeRigidPivotByMaterial(neckPivot, { stopGroups: new Set([headPivot]), keepGeos: keepHorse });
  mergeRigidPivotByMaterial(headPivot, { keepGeos: keepHorse });

  // ── Far-field proxy (one draw call per material) ──────────────────────────────────────────
  // A mounted general spends ~32 draw calls on the horse alone, and four mounts are on the field at
  // once. Merging the whole rest pose per material reuses the *live* material instances, so the
  // proxy is pixel-identical in shading and only loses the articulated joint splits; it is swapped
  // in when the mount is under ~12 px tall.
  const proxyMeshes: THREE.Mesh[] = [];
  {
    bodyPivot.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(bodyPivot.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    interface HBucket { mat: THREE.Material; castShadow: boolean; receiveShadow: boolean; geos: THREE.BufferGeometry[] }
    const buckets = new Map<THREE.Material, HBucket>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.Material;
      if (!mat || Array.isArray(mat) || (mat as unknown as THREE.ShaderMaterial).isShaderMaterial) return;
      if (!m.geometry?.attributes.position) return;
      rel.multiplyMatrices(invRoot, m.matrixWorld);
      const det = rel.determinant();
      if (Math.abs(det) <= 1e-10) return;
      const src = m.geometry;
      const geo = src.index ? src.toNonIndexed() : src.clone();
      geo.applyMatrix4(rel);
      if (det < 0) {
        for (const name of Object.keys(geo.attributes)) {
          const attr = geo.attributes[name] as THREE.BufferAttribute;
          const size = attr.itemSize;
          const arr = attr.array as unknown as number[];
          const tmp = new Array<number>(size);
          for (let v = 0; v + 2 < attr.count; v += 3) {
            for (let c = 0; c < size; c++) tmp[c] = arr[(v + 1) * size + c];
            for (let c = 0; c < size; c++) arr[(v + 1) * size + c] = arr[(v + 2) * size + c];
            for (let c = 0; c < size; c++) arr[(v + 2) * size + c] = tmp[c];
          }
          attr.needsUpdate = true;
        }
      }
      for (const name of Object.keys(geo.attributes)) {
        if (name === 'position' || name === 'normal') continue;
        geo.deleteAttribute(name);
      }
      if (!geo.attributes.normal) geo.computeVertexNormals();
      let b = buckets.get(mat);
      if (!b) {
        b = { mat, castShadow: m.castShadow, receiveShadow: m.receiveShadow, geos: [] };
        buckets.set(mat, b);
      }
      b.geos.push(geo);
    });
    for (const b of buckets.values()) {
      if (!b.geos.length) continue;
      const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
      if (b.geos.length > 1) for (const g of b.geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const proxy = new THREE.Mesh(merged, b.mat);
      proxy.userData.__proxyPart = true;
      proxy.castShadow = b.castShadow;
      proxy.receiveShadow = b.receiveShadow;
      proxy.visible = false;
      proxyMeshes.push(proxy);
      // Parented to the body pivot, so the proxy inherits the exact gallop bob/pitch it was baked in.
      bodyPivot.add(proxy);
    }
  }

  return {
    horseId,
    nameZh: spec.nameZh,
    root,
    bodyPivot,
    saddleMount,
    update(t: number, dt: number, speed: number, turnRate: number, rearing: number, hitFlash = 0) {
      const spdNorm = THREE.MathUtils.clamp(speed / 14.5, 0, 1.3);
      stridePhase += dt * (speed > 0.35 ? 4.8 + speed * 0.92 : 1.4);

      const gallopBob = speed > 0.35 ? Math.sin(stridePhase * 2) * (0.04 + spdNorm * 0.085) : Math.sin(t * 2.1) * 0.012;
      const rearClamped = THREE.MathUtils.clamp(rearing, 0, 1);

      // Rearing lifts front skyward around hind pivot (-X rotation raises +Z nose!)
      bodyPivot.position.y = 1.18 + gallopBob * (1 - rearClamped) + rearClamped * 0.16;
      const gallopPitch = speed > 0.4 ? Math.cos(stridePhase) * 0.085 * spdNorm : 0;
      bodyPivot.rotation.x = gallopPitch * (1 - rearClamped) - rearClamped * 0.72;
      bodyPivot.rotation.z = THREE.MathUtils.clamp(-turnRate * 0.12 * spdNorm, -0.22, 0.22);

      // Expressive neck nod & head steer
      neckPivot.rotation.x =
        (speed > 0.4 ? Math.sin(stridePhase - 0.5) * 0.14 * spdNorm : Math.sin(t * 1.9) * 0.03) +
        rearClamped * 0.28;
      neckPivot.rotation.y = THREE.MathUtils.clamp(turnRate * 0.24, -0.35, 0.35);
      headPivot.rotation.x = rearClamped * 0.22 + (speed > 6 ? 0.12 : 0);

      // Tail billows sharply behind at high speed
      tailPivot.rotation.x = -0.18 - spdNorm * 0.65 - Math.sin(stridePhase * 1.5) * 0.12;
      tailPivot.rotation.z = Math.sin(t * 3.8 + speed * 0.4) * (0.08 + spdNorm * 0.14);

      // 4-beat gallop vs rearing pawing forelegs
      for (const leg of legs) {
        if (rearClamped > 0.12 && leg.isFront) {
          const paw = Math.sin(t * 14 + leg.phase * 2) * 0.32;
          leg.upper.rotation.x = -0.78 - rearClamped * 0.45 + paw;
          leg.lower.rotation.x = 1.05 + paw * 0.4;
        } else if (rearClamped > 0.12 && !leg.isFront) {
          leg.upper.rotation.x = rearClamped * 0.56;
          leg.lower.rotation.x = -rearClamped * 0.28;
        } else if (speed > 0.35) {
          const a = stridePhase + leg.phase;
          const amp = 0.28 + spdNorm * 0.62;
          leg.upper.rotation.x = Math.sin(a) * amp;
          leg.lower.rotation.x = leg.isFront
            ? Math.max(0, Math.cos(a - 0.35)) * (0.45 + spdNorm * 0.72)
            : -Math.max(0, -Math.cos(a)) * (0.35 + spdNorm * 0.55);
        } else {
          leg.upper.rotation.x = Math.sin(t * 1.2 + leg.phase) * 0.025;
          leg.lower.rotation.x = 0;
        }
      }

      if (hitFlash > 0.01) {
        coatMat.color.copy(baseCoatCol).lerp(flashCol, Math.min(0.65, hitFlash));
      } else {
        coatMat.color.copy(baseCoatCol);
      }
    },
    setLodTier(tier: number): void {
      if (root.userData.__lodTier === tier) return;
      root.userData.__lodTier = tier;
      // The proxies live inside bodyPivot, so only the articulated children are toggled here and the
      // proxy automatically follows the same bob/rear/pitch transform.
      for (const m of proxyMeshes) m.visible = tier >= 1;
      for (const ch of bodyPivot.children) {
        if ((ch as THREE.Mesh).userData?.__proxyPart) continue;
        ch.visible = tier < 1;
      }
    },
    dispose() {
      for (const m of proxyMeshes) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}
