import * as THREE from 'three';
import { ArenaMaterialLibrary } from './materials';

export interface BrazierLight {
  light: THREE.PointLight;
  flameMesh: THREE.Mesh;
  baseIntensity: number;
  phase: number;
}

export interface PracticePellTarget {
  position: THREE.Vector3;
  baseSegmentBottom: THREE.Vector3;
  baseSegmentTop: THREE.Vector3;
  hitRecoilX: number;
  hitRecoilZ: number;
  velX: number;
  velZ: number;
  postGroup: THREE.Group;
}

export interface BuiltCathedralArena {
  group: THREE.Group;
  arenaRadius: number;
  pillars: THREE.Vector2[];
  pillarRadius: number;
  braziers: BrazierLight[];
  clashFlashLight: THREE.PointLight;
  pell: PracticePellTarget;
  updateAtmosphere: (dt: number, elapsedSimTime: number) => void;
  spawnBloodStain: (worldX: number, worldZ: number, scale: number) => void;
  /** Retarget blood decals when the fight moves to a different battlefield. */
  setBloodSurface: (parent: THREE.Object3D | null, clampRadius: number) => void;
}

export function buildCathedralArena(
  scene: THREE.Scene,
  mats: ArenaMaterialLibrary
): BuiltCathedralArena {
  const group = new THREE.Group();
  scene.add(group);

  scene.environment = mats.envMap;
  scene.background = new THREE.Color(0x080c15);
  scene.fog = new THREE.FogExp2(0x0b111e, 0.032);

  const ARENA_RADIUS = 8.8;

  // 1. Wet Carved Slate Flagstone Duel Floor
  const floorGeo = new THREE.CylinderGeometry(ARENA_RADIUS + 1.8, ARENA_RADIUS + 1.8, 0.4, 48);
  const floor = new THREE.Mesh(floorGeo, mats.floorSlate);
  floor.position.y = -0.2;
  floor.receiveShadow = true;
  group.add(floor);

  // Ornate inlaid bronze dueling ring on the wet flagstones
  const innerRing = new THREE.Mesh(new THREE.RingGeometry(4.2, 4.34, 64), mats.pommelBronze);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.004;
  innerRing.receiveShadow = true;
  group.add(innerRing);

  const centerCrossA = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.05), mats.pommelBronze);
  centerCrossA.rotation.x = -Math.PI / 2;
  centerCrossA.position.y = 0.004;
  group.add(centerCrossA);

  const centerCrossB = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 1.4), mats.pommelBronze);
  centerCrossB.rotation.x = -Math.PI / 2;
  centerCrossB.position.y = 0.004;
  group.add(centerCrossB);

  // Outer raised stone curb
  const outerCurb = new THREE.Mesh(
    new THREE.TorusGeometry(ARENA_RADIUS + 0.45, 0.32, 10, 48),
    mats.pillarStone
  );
  outerCurb.rotation.x = Math.PI / 2;
  outerCurb.position.y = 0.14;
  outerCurb.receiveShadow = true;
  group.add(outerCurb);

  // 2. Closed Octagonal Stone Cathedral Walls + Proper Framed Doors at North (Z = -R) & South (Z = +R)
  const wallRadius = ARENA_RADIUS + 1.15;
  const wallHeight = 8.6;
  const numSides = 8;
  const sideWidth = 2 * wallRadius * Math.tan(Math.PI / numSides) + 0.25;

  for (let i = 0; i < numSides; i++) {
    const angle = (i * Math.PI * 2) / numSides; // i=0 -> +Z (South), i=4 -> -Z (North)
    const sideGroup = new THREE.Group();
    sideGroup.position.set(Math.sin(angle) * wallRadius, 0, Math.cos(angle) * wallRadius);
    sideGroup.rotation.y = angle;

    const isGateSide = i === 0 || i === 4;

    if (isGateSide) {
      // Proper Architectural Doorway: Left & Right Stone Jamb Walls + Lintel + Recessed Iron-Bound Oak Double Doors!
      const doorW = 2.9;
      const doorH = 4.4;
      const sideFlankW = (sideWidth - doorW) * 0.5;

      for (const sgn of [-1, 1]) {
        const flank = new THREE.Mesh(
          new THREE.BoxGeometry(sideFlankW, wallHeight, 0.75),
          mats.wallStone
        );
        flank.position.set(sgn * (doorW * 0.5 + sideFlankW * 0.5), wallHeight * 0.5, 0);
        flank.castShadow = true;
        flank.receiveShadow = true;
        sideGroup.add(flank);

        // Carved stone door jamb pilaster
        const jamb = new THREE.Mesh(
          new THREE.BoxGeometry(0.36, doorH + 0.3, 0.92),
          mats.pillarStone
        );
        jamb.position.set(sgn * (doorW * 0.5 + 0.12), (doorH + 0.3) * 0.5, -0.06);
        jamb.castShadow = true;
        sideGroup.add(jamb);
      }

      // Upper wall lintel above doorway
      const upperWallH = wallHeight - doorH;
      const upperWall = new THREE.Mesh(
        new THREE.BoxGeometry(doorW + 0.2, upperWallH, 0.75),
        mats.wallStone
      );
      upperWall.position.set(0, doorH + upperWallH * 0.5, 0);
      upperWall.receiveShadow = true;
      sideGroup.add(upperWall);

      // Heavy Carved Stone Arch Cornice over Door
      const archLint = new THREE.Mesh(
        new THREE.BoxGeometry(doorW + 0.9, 0.42, 0.98),
        mats.pillarStone
      );
      archLint.position.set(0, doorH + 0.18, -0.06);
      sideGroup.add(archLint);

      // Recessed Twin Heavy Oak Doors with Wrought-Iron Hinges & Brass Ring Knockers
      for (const leaf of [-1, 1]) {
        const leafW = doorW * 0.49;
        const doorLeaf = new THREE.Mesh(
          new THREE.BoxGeometry(leafW, doorH, 0.18),
          mats.sanctumDoorOak
        );
        doorLeaf.position.set(leaf * (leafW * 0.5 + 0.01), doorH * 0.5, 0.12);
        doorLeaf.receiveShadow = true;
        sideGroup.add(doorLeaf);

        // 3 Wrought-iron horizontal reinforcement straps per leaf
        for (const strapY of [0.75, 2.2, 3.65]) {
          const strap = new THREE.Mesh(
            new THREE.BoxGeometry(leafW * 0.92, 0.11, 0.04),
            mats.wroughtIron
          );
          strap.position.set(leaf * (leafW * 0.5), strapY, 0.01);
          sideGroup.add(strap);
        }

        // Brass ring handle / knocker
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.11, 0.022, 8, 16),
          mats.pommelBronze
        );
        ring.position.set(leaf * 0.22, 1.55, -0.01);
        sideGroup.add(ring);
      }

      // Portcullis iron teeth peeking from top of gate arch
      for (let b = -4; b <= 4; b++) {
        const tooth = new THREE.Mesh(
          new THREE.CylinderGeometry(0.03, 0.01, 0.7, 6),
          mats.wroughtIron
        );
        tooth.position.set(b * 0.3, doorH - 0.25, -0.02);
        sideGroup.add(tooth);
      }
    } else {
      // Solid Cathedral Ashlar Masonry Wall with Gothic Blind Arch Niche
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(sideWidth, wallHeight, 0.75),
        mats.wallStone
      );
      wall.position.y = wallHeight * 0.5;
      wall.receiveShadow = true;
      sideGroup.add(wall);

      // High Gothic Clerestory Slit Window (Moonlight glows softly through!)
      const windowFrame = new THREE.Mesh(
        new THREE.BoxGeometry(1.35, 2.7, 0.85),
        mats.pillarStone
      );
      windowFrame.position.set(0, 5.8, -0.02);
      sideGroup.add(windowFrame);

      const windowPane = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 2.3),
        new THREE.MeshBasicMaterial({ color: i === 5 || i === 6 ? 0x8bb6ff : 0x263859 })
      );
      windowPane.position.set(0, 5.8, -0.46);
      windowPane.rotation.y = Math.PI;
      sideGroup.add(windowPane);
    }

    // Upper Vaulted Cornice Crown
    const cornice = new THREE.Mesh(
      new THREE.BoxGeometry(sideWidth + 0.3, 0.48, 1.05),
      mats.pillarStone
    );
    cornice.position.set(0, wallHeight + 0.15, -0.1);
    sideGroup.add(cornice);

    group.add(sideGroup);
  }

  // 3. Eight Fluted Gothic Pillars at Octagon Vertices + Vaulted Ceiling Ribs
  const pillars: THREE.Vector2[] = [];
  const PILLAR_R = 0.52;
  const pillarRingR = ARENA_RADIUS + 0.55;

  for (let i = 0; i < numSides; i++) {
    const cornerAng = ((i + 0.5) * Math.PI * 2) / numSides;
    const px = Math.sin(cornerAng) * pillarRingR;
    const pz = Math.cos(cornerAng) * pillarRingR;
    pillars.push(new THREE.Vector2(px, pz));

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.65, 1.18),
      mats.pillarStone
    );
    plinth.position.set(px, 0.32, pz);
    plinth.rotation.y = cornerAng;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    group.add(plinth);

    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.48, wallHeight + 0.4, 12),
      mats.pillarStone
    );
    col.position.set(px, wallHeight * 0.5 + 0.2, pz);
    col.castShadow = true;
    col.receiveShadow = true;
    group.add(col);

    // Vaulted rib arch reaching up toward high oculus
    const rib = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.38, pillarRingR * 1.12),
      mats.pillarStone
    );
    rib.position.set(px * 0.52, wallHeight + 1.9, pz * 0.52);
    rib.lookAt(0, wallHeight + 3.8, 0);
    group.add(rib);
  }

  // High Vaulted Oculus Ring Overhead (open to cold starlit night sky!)
  const oculus = new THREE.Mesh(
    new THREE.TorusGeometry(3.4, 0.42, 10, 32),
    mats.pillarStone
  );
  oculus.rotation.x = Math.PI / 2;
  oculus.position.y = wallHeight + 3.5;
  group.add(oculus);

  // 4. SIGNATURE CHIAROSCURO LIGHTING:
  //    Cold Moonlight Key Light + Volumetric God-Ray Beams + 4 Warm Flickering Forge Braziers!
  const ambientHemi = new THREE.HemisphereLight(0x5274a8, 0x1c1410, 0.85);
  scene.add(ambientHemi);

  const moonKey = new THREE.DirectionalLight(0x9ec4ff, 3.2);
  moonKey.position.set(-7.5, 14.5, -6.0);
  moonKey.castShadow = true;
  moonKey.shadow.mapSize.set(2048, 2048);
  moonKey.shadow.normalBias = 0.022;
  moonKey.shadow.radius = 2.2;
  moonKey.shadow.blurSamples = 12;
  moonKey.shadow.camera.near = 2;
  moonKey.shadow.camera.far = 32;
  const d = 9.5;
  moonKey.shadow.camera.left = -d;
  moonKey.shadow.camera.right = d;
  moonKey.shadow.camera.top = d;
  moonKey.shadow.camera.bottom = -d;
  moonKey.shadow.bias = -0.0006;
  scene.add(moonKey);

  // Subtle cool steel rim back-light so enemy silhouettes gleam sharply
  const rimLight = new THREE.DirectionalLight(0x6c96d8, 1.35);
  rimLight.position.set(6.5, 7.0, -9.5);
  scene.add(rimLight);

  // Volumetric Moonlight God-Ray Shafts pouring from high oculus/clerestory!
  const rayMat = new THREE.MeshBasicMaterial({
    color: 0x7aa8f0,
    transparent: true,
    opacity: 0.055,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  for (let r = 0; r < 3; r++) {
    const cone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9 + r * 0.35, 3.2 + r * 0.7, 15.5, 20, 1, true),
      rayMat
    );
    cone.position.set(-1.6 + r * 1.4, 6.6, -1.2 + r * 0.9);
    cone.rotation.z = -0.34;
    cone.rotation.x = 0.22;
    group.add(cone);
  }

  // 4 Wrought-Iron Fire Braziers casting warm 2200K amber-gold light across the wet stones
  const braziers: BrazierLight[] = [];
  const brazierCoords: [number, number][] = [
    [-5.4, -5.4],
    [5.4, -5.4],
    [-5.4, 5.4],
    [5.4, 5.4],
  ];

  const emberBedMat = new THREE.MeshBasicMaterial({ color: 0xff7b22 });

  brazierCoords.forEach(([bx, bz], idx) => {
    const stand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.46, 1.05, 8),
      mats.wroughtIron
    );
    stand.position.set(bx, 0.52, bz);
    stand.castShadow = true;
    group.add(stand);

    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.26, 0.38, 10),
      mats.wroughtIron
    );
    bowl.position.set(bx, 1.18, bz);
    bowl.castShadow = true;
    group.add(bowl);

    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 1), emberBedMat.clone());
    flame.scale.set(1.0, 1.55, 1.0);
    flame.position.set(bx, 1.46, bz);
    group.add(flame);

    const pt = new THREE.PointLight(0xff7e26, 26, 14, 1.7);
    pt.position.set(bx, 1.85, bz);
    group.add(pt);

    braziers.push({
      light: pt,
      flameMesh: flame,
      baseIntensity: 26,
      phase: idx * 1.73,
    });
  });

  // Dynamic Molten Clash PointLight (ignites at exact 3D sword-on-sword contact point!)
  const clashFlashLight = new THREE.PointLight(0xffaa44, 0, 9.5, 1.6);
  scene.add(clashFlashLight);

  // 5. Practice Heavy Oak Pell (试剑重木桩) at (-4.8, -2.6) for testing weight & sparks anytime!
  const pellPos = new THREE.Vector3(-4.8, 0, -2.6);
  const pellBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.55, 0.65, 0.22, 12),
    mats.pillarStone
  );
  pellBase.position.set(pellPos.x, 0.11, pellPos.z);
  pellBase.receiveShadow = true;
  group.add(pellBase);

  const postGroup = new THREE.Group();
  postGroup.position.set(pellPos.x, 0.2, pellPos.z);
  group.add(postGroup);

  const oakPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.21, 1.75, 12),
    mats.sanctumDoorOak
  );
  oakPost.position.y = 0.875;
  oakPost.castShadow = true;
  oakPost.receiveShadow = true;
  postGroup.add(oakPost);

  // Rope & Iron strike bands at head & chest height
  for (const ry of [0.95, 1.38]) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.205, 0.205, 0.14, 12),
      mats.gripLeather
    );
    band.position.y = ry;
    postGroup.add(band);
  }
  const topCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.21, 0.21, 0.06, 12),
    mats.wroughtIron
  );
  topCap.position.y = 1.76;
  postGroup.add(topCap);

  const pell: PracticePellTarget = {
    position: pellPos,
    baseSegmentBottom: new THREE.Vector3(pellPos.x, 0.35, pellPos.z),
    baseSegmentTop: new THREE.Vector3(pellPos.x, 1.92, pellPos.z),
    hitRecoilX: 0,
    hitRecoilZ: 0,
    velX: 0,
    velZ: 0,
    postGroup,
  };

  // 6. Floating Cathedral Ash & Forge Embers (freeze in mid-air during slow-mo!)
  const EMBER_COUNT = 130;
  const emberGeo = new THREE.BufferGeometry();
  const emberPositions = new Float32Array(EMBER_COUNT * 3);
  const emberColors = new Float32Array(EMBER_COUNT * 3);
  const emberSpeeds = new Float32Array(EMBER_COUNT);

  for (let i = 0; i < EMBER_COUNT; i++) {
    const r = Math.sqrt(Math.random()) * ARENA_RADIUS;
    const a = Math.random() * Math.PI * 2;
    emberPositions[i * 3] = Math.cos(a) * r;
    emberPositions[i * 3 + 1] = Math.random() * 6.5 + 0.2;
    emberPositions[i * 3 + 2] = Math.sin(a) * r;
    emberSpeeds[i] = 0.22 + Math.random() * 0.45;

    const isWarm = i % 3 === 0;
    emberColors[i * 3] = isWarm ? 1.0 : 0.58;
    emberColors[i * 3 + 1] = isWarm ? 0.52 : 0.72;
    emberColors[i * 3 + 2] = isWarm ? 0.16 : 0.95;
  }
  emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
  emberGeo.setAttribute('color', new THREE.BufferAttribute(emberColors, 3));

  const emberPoints = new THREE.Points(
    emberGeo,
    new THREE.PointsMaterial({
      size: 0.055,
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  // Points carry no bounding sphere by default, so the ember field escaped both
  // frustum culling and the arena's own visibility flag while drifting through
  // the courtyard sky as unexplained bright dots. It belongs to the arena: the
  // group already owns visibility, and a generous bound keeps culling cheap.
  emberGeo.computeBoundingSphere();
  group.add(emberPoints);

  // Blood decals pool on arena floor
  const bloodStains: THREE.Mesh[] = [];
  const bloodGeo = new THREE.CircleGeometry(0.32, 14);
  const bloodMat = new THREE.MeshStandardMaterial({
    color: 0x4e070b,
    roughness: 0.18,
    metalness: 0.12,
    transparent: true,
    opacity: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  let bloodParent: THREE.Object3D = group;
  let bloodClamp = ARENA_RADIUS - 0.3;

  const setBloodSurface = (parent: THREE.Object3D | null, clampRadius: number) => {
    bloodParent = parent ?? group;
    bloodClamp = clampRadius;
    for (const stain of bloodStains) {
      bloodParent.add(stain);
    }
  };

  const spawnBloodStain = (worldX: number, worldZ: number, scale: number) => {
    if (Math.hypot(worldX, worldZ) > bloodClamp) return;
    let stain: THREE.Mesh;
    if (bloodStains.length >= 64) {
      stain = bloodStains.shift()!;
    } else {
      stain = new THREE.Mesh(bloodGeo, bloodMat);
      stain.rotation.x = -Math.PI / 2;
      bloodParent.add(stain);
    }
    stain.position.set(worldX, 0.007 + (bloodStains.length % 5) * 0.0005, worldZ);
    const s = scale * (0.75 + Math.random() * 0.6);
    stain.scale.set(s, s * (0.75 + Math.random() * 0.5), 1);
    stain.rotation.z = Math.random() * Math.PI * 2;
    bloodStains.push(stain);
  };

  const updateAtmosphere = (dt: number, elapsedSimTime: number) => {
    // Flicker braziers
    for (const b of braziers) {
      const f =
        Math.sin(elapsedSimTime * 7.3 + b.phase) * 0.12 +
        Math.sin(elapsedSimTime * 17.1 + b.phase * 2.1) * 0.07;
      b.light.intensity = b.baseIntensity * (1 + f);
      b.flameMesh.scale.set(1 + f * 0.4, 1.5 + f * 0.7, 1 - f * 0.3);
      b.flameMesh.rotation.y += dt * 1.8;
    }

    // Decay clash flash light rapidly
    if (clashFlashLight.intensity > 0.05) {
      clashFlashLight.intensity *= Math.exp(-dt * 26);
    } else {
      clashFlashLight.intensity = 0;
    }

    // Overdamped settle on practice oak pell (zero springy wobble — heavy oak thud!)
    const kPell = 95;
    const cPell = 2 * 1.28 * Math.sqrt(kPell); // zeta = 1.28 overdamped!
    pell.velX += (-kPell * pell.hitRecoilX - cPell * pell.velX) * dt;
    pell.velZ += (-kPell * pell.hitRecoilZ - cPell * pell.velZ) * dt;
    pell.hitRecoilX += pell.velX * dt;
    pell.hitRecoilZ += pell.velZ * dt;
    pell.postGroup.rotation.z = -pell.hitRecoilX;
    pell.postGroup.rotation.x = pell.hitRecoilZ;

    // Drift embers according to simulated time dt!
    const posAttr = emberGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < EMBER_COUNT; i++) {
      let y = posAttr.getY(i) + emberSpeeds[i] * dt;
      const x = posAttr.getX(i) + Math.sin(elapsedSimTime * 0.8 + i) * 0.14 * dt;
      if (y > 6.8) y = 0.15;
      posAttr.setXYZ(i, x, y, posAttr.getZ(i));
    }
    posAttr.needsUpdate = true;
  };

  return {
    group,
    arenaRadius: ARENA_RADIUS,
    pillars,
    pillarRadius: PILLAR_R,
    braziers,
    clashFlashLight,
    pell,
    updateAtmosphere,
    spawnBloodStain,
    setBloodSurface,
  };
}
