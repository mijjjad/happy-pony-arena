import * as THREE from 'three';
import { WeaponId, WEAPON_SPECS } from './specs';
import { ArenaMaterialLibrary } from '../scene/materials';

export interface BuiltWeaponRig {
  root: THREE.Group;
  /** Upper blade group that detaches when sword shatters! */
  upperBladeGroup: THREE.Group;
  /** Jagged glowing fracture cap revealed when upperBlade detaches */
  fractureCap: THREE.Mesh;
  /** Glowing micro-crack lines that intensify as durability drops */
  stressCracks: THREE.Mesh;
  /** Crimson blood sheen along the striking edge (opacity = bloodCoat 0..1) */
  bloodOverlay: THREE.Mesh;
  /** Per-weapon cloned steel material so blood can stain THIS blade only */
  steelMaterial: THREE.MeshStandardMaterial;
  /** Local Y of fracture plane */
  fractureLocalY: number;
  /** Cloned upper blade mesh factory for spawning flying severed steel shard */
  createSeveredShard: () => THREE.Group;
}

function buildDiamondBladeSegment(
  y0: number,
  y1: number,
  segments: number,
  profileFn: (t: number) => { halfW: number; halfT: number; curveX: number },
  material: THREE.Material
): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];

  // Corner UVs: 0 = cutting edge, 0.5 = spine, 1 = other edge (v runs hilt -> tip)
  const pushTri = (
    a: number[],
    b: number[],
    c: number[],
    ua = 0,
    ub = 0.5,
    uc = 1,
    va = 0,
    vb = 0,
    vc = 0
  ) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    uvs.push(ua, va, ub, vb, uc, vc);
  };

  const ringAt = (t: number) => {
    const y = y0 + (y1 - y0) * t;
    const { halfW, halfT, curveX } = profileFn(t);
    return {
      posEdge: [curveX + halfW, y, 0],
      frontRidge: [curveX, y, halfT],
      negEdge: [curveX - halfW, y, 0],
      backRidge: [curveX, y, -halfT],
    };
  };

  for (let i = 0; i < segments; i++) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const r0 = ringAt(t0);
    const r1 = ringAt(t1);

    const v0 = t0;
    const v1 = t1;
    pushTri(r0.posEdge, r1.posEdge, r1.frontRidge, 0, 0, 0.5, v0, v1, v1);
    pushTri(r0.posEdge, r1.frontRidge, r0.frontRidge, 0, 0.5, 0.5, v0, v1, v0);

    pushTri(r0.frontRidge, r1.frontRidge, r1.negEdge, 0.5, 0.5, 1, v0, v1, v1);
    pushTri(r0.frontRidge, r1.negEdge, r0.negEdge, 0.5, 1, 1, v0, v1, v0);

    pushTri(r0.negEdge, r1.negEdge, r1.backRidge, 1, 1, 0.5, v0, v1, v1);
    pushTri(r0.negEdge, r1.backRidge, r0.backRidge, 1, 0.5, 0.5, v0, v1, v0);

    pushTri(r0.backRidge, r1.backRidge, r1.posEdge, 0.5, 0.5, 0, v0, v1, v1);
    pushTri(r0.backRidge, r1.posEdge, r0.posEdge, 0.5, 0, 0, v0, v1, v0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildHistoricalWeapon(
  weaponId: WeaponId,
  mats: ArenaMaterialLibrary
): BuiltWeaponRig {
  const spec = WEAPON_SPECS[weaponId];
  const root = new THREE.Group();
  const L = spec.bladeLength;
  const G = spec.gripLength;
  const fractureRatio =
    weaponId === 'pollaxe' ? 0.56 : weaponId === 'spear' ? 0.66 : weaponId === 'falchion' ? 0.5 : 0.44;
  const fractureY = L * fractureRatio;
  // Clone so blood accumulates on THIS weapon only (shared material would stain every blade)
  const steelMat = mats.bladeSteel.clone();
  steelMat.color = mats.bladeSteel.color.clone();

  const upperBladeGroup = new THREE.Group();
  upperBladeGroup.position.set(0, fractureY, 0);
  root.add(upperBladeGroup);

  const gripMat =
    weaponId === 'uchigatana' || weaponId === 'zweihander'
      ? mats.gripCrimsonWrap
      : mats.gripLeather;

  const bloodMat = new THREE.MeshStandardMaterial({
    color: 0x7a0810,
    roughness: 0.12,
    metalness: 0.18,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  let bloodOverlay: THREE.Mesh = new THREE.Mesh(new THREE.BufferGeometry(), bloodMat);

  if (weaponId === 'longsword') {
    const gripGeo = new THREE.CylinderGeometry(0.0155, 0.0135, G * 0.84, 10);
    gripGeo.scale(1.25, 1, 0.78);
    const grip = new THREE.Mesh(gripGeo, gripMat);
    grip.position.y = -G * 0.44;
    grip.castShadow = true;
    root.add(grip);

    const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.029, 0), mats.pommelBronze);
    pommel.scale.set(0.95, 1.25, 0.78);
    pommel.position.y = -G * 0.94;
    pommel.castShadow = true;
    root.add(pommel);

    const guardBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.017, 0.022), mats.crossguardIron);
    root.add(guardBar);
    for (const dir of [-1, 1]) {
      const tipFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.014, 0), mats.crossguardIron);
      tipFinial.position.set(dir * 0.125, -0.004, 0);
      root.add(tipFinial);
    }
    const chappe = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.034, 0.026), mats.pommelBronze);
    chappe.position.y = 0.005;
    root.add(chappe);

    const lowerProfile = (u: number) => {
      const t = u * fractureRatio;
      return {
        halfW: 0.027 * (1 - t * 0.35),
        halfT: 0.0065 * (1 - t * 0.25),
        curveX: 0,
      };
    };
    root.add(buildDiamondBladeSegment(0.008, fractureY, 6, lowerProfile, steelMat));

    for (const zSign of [-1, 1]) {
      const fuller = new THREE.Mesh(
        new THREE.BoxGeometry(0.011, fractureY * 0.92, 0.002),
        mats.bladeDarkSpine
      );
      fuller.position.set(0, fractureY * 0.48, zSign * 0.0055);
      root.add(fuller);
    }

    const upperLen = L - fractureY;
    const upperProfile = (u: number) => {
      const t = fractureRatio + u * (1 - fractureRatio);
      const tipTaper = t > 0.82 ? Math.pow((1 - t) / 0.18, 0.68) : 1 - t * 0.35;
      return {
        halfW: Math.max(0.0012, 0.027 * tipTaper),
        halfT: Math.max(0.0008, 0.0065 * (1 - t * 0.55)),
        curveX: 0,
      };
    };
    const upperMesh = buildDiamondBladeSegment(0, upperLen, 10, upperProfile, steelMat);
    upperBladeGroup.add(upperMesh);

    bloodOverlay = buildDiamondBladeSegment(
      upperLen * 0.08,
      upperLen * 0.96,
      6,
      (u) => {
        const p = upperProfile(0.08 + u * 0.88);
        return { halfW: p.halfW * 1.02, halfT: p.halfT * 1.04, curveX: 0 };
      },
      bloodMat
    );
    upperBladeGroup.add(bloodOverlay);
  } else if (weaponId === 'zweihander') {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.015, G * 0.88, 10), gripMat);
    grip.scale.set(1.22, 1, 0.82);
    grip.position.y = -G * 0.45;
    root.add(grip);

    const midRing = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.0045, 8, 16), mats.pommelBronze);
    midRing.rotation.x = Math.PI / 2;
    midRing.position.y = -G * 0.45;
    root.add(midRing);

    const pommel = new THREE.Mesh(new THREE.DodecahedronGeometry(0.034, 0), mats.pommelBronze);
    pommel.scale.set(0.95, 1.3, 0.85);
    pommel.position.y = -G * 0.95;
    root.add(pommel);

    const guardBar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.021, 0.024), mats.crossguardIron);
    root.add(guardBar);
    for (const dir of [-1, 1]) {
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 8), mats.pommelBronze);
      finial.position.set(dir * 0.185, 0.008, 0);
      root.add(finial);
    }
    for (const zDir of [-1, 1]) {
      const sideRing = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.005, 8, 18), mats.crossguardIron);
      sideRing.position.set(0, 0.008, zDir * 0.036);
      root.add(sideRing);
    }

    const ricassoH = 0.21;
    const ricasso = new THREE.Mesh(
      new THREE.BoxGeometry(0.044, ricassoH, 0.015),
      mats.gripLeather
    );
    ricasso.position.y = ricassoH * 0.5;
    root.add(ricasso);

    for (const dir of [-1, 1]) {
      const hook = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.085, 6), mats.crossguardIron);
      hook.position.set(dir * 0.048, ricassoH + 0.015, 0);
      hook.rotation.z = -dir * 1.05;
      root.add(hook);
    }

    const lowerProfile = (u: number) => {
      const t = u * fractureRatio;
      const flambergeWave = Math.sin(u * Math.PI * 4) * 0.0025;
      return {
        halfW: 0.033 * (1 - t * 0.22) + flambergeWave,
        halfT: 0.008 * (1 - t * 0.18),
        curveX: 0,
      };
    };
    root.add(buildDiamondBladeSegment(ricassoH, fractureY, 8, lowerProfile, steelMat));

    const upperLen = L - fractureY;
    const upperProfile = (u: number) => {
      const t = fractureRatio + u * (1 - fractureRatio);
      const tipTaper = t > 0.84 ? Math.pow((1 - t) / 0.16, 0.65) : 1 - t * 0.24;
      const wave = t < 0.82 ? Math.sin(u * Math.PI * 5) * 0.0022 : 0;
      return {
        halfW: Math.max(0.0015, 0.033 * tipTaper + wave),
        halfT: Math.max(0.001, 0.008 * (1 - t * 0.48)),
        curveX: 0,
      };
    };
    upperBladeGroup.add(buildDiamondBladeSegment(0, upperLen, 12, upperProfile, steelMat));

    bloodOverlay = buildDiamondBladeSegment(
      upperLen * 0.05,
      upperLen * 0.96,
      8,
      (u) => {
        const p = upperProfile(0.05 + u * 0.91);
        return { halfW: p.halfW * 1.02, halfT: p.halfT * 1.04, curveX: 0 };
      },
      bloodMat
    );
    upperBladeGroup.add(bloodOverlay);
  } else if (weaponId === 'uchigatana') {
    const tsuka = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.014, G * 0.92, 10), gripMat);
    tsuka.scale.set(1.22, 1, 0.72);
    tsuka.position.y = -G * 0.46;
    root.add(tsuka);

    const kashira = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.015, 0.022, 10), mats.pommelBronze);
    kashira.scale.set(1.22, 1, 0.74);
    kashira.position.y = -G * 0.94;
    root.add(kashira);

    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.007, 20), mats.pommelBronze);
    root.add(tsuba);

    const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.031, 0.028, 0.013), mats.pommelBronze);
    habaki.position.y = 0.016;
    root.add(habaki);

    const soriAt = (t: number) => -0.042 * Math.pow(t, 1.85);

    const lowerProfile = (u: number) => {
      const t = u * fractureRatio;
      return {
        halfW: 0.0185 * (1 - t * 0.12),
        halfT: 0.0048,
        curveX: soriAt(t),
      };
    };
    root.add(buildDiamondBladeSegment(0.025, fractureY, 8, lowerProfile, steelMat));

    const lowerSpine = new THREE.Mesh(
      new THREE.BoxGeometry(0.006, fractureY * 0.9, 0.0085),
      mats.bladeDarkSpine
    );
    lowerSpine.position.set(-0.012, fractureY * 0.5, 0);
    root.add(lowerSpine);

    const upperLen = L - fractureY;
    const baseCurve = soriAt(fractureRatio);
    const upperProfile = (u: number) => {
      const t = fractureRatio + u * (1 - fractureRatio);
      const kissaki = t > 0.88 ? Math.pow((1 - t) / 0.12, 0.58) : 1 - t * 0.16;
      return {
        halfW: Math.max(0.001, 0.0185 * kissaki),
        halfT: Math.max(0.0008, 0.0048 * (1 - u * 0.35)),
        curveX: soriAt(t) - baseCurve,
      };
    };
    upperBladeGroup.add(buildDiamondBladeSegment(0, upperLen, 12, upperProfile, steelMat));

    bloodOverlay = buildDiamondBladeSegment(
      upperLen * 0.05,
      upperLen * 0.96,
      8,
      (u) => {
        const p = upperProfile(0.05 + u * 0.91);
        return { halfW: p.halfW * 1.03, halfT: p.halfT * 1.05, curveX: p.curveX };
      },
      bloodMat
    );
    upperBladeGroup.add(bloodOverlay);
  } else if (weaponId === 'pollaxe') {
    const lowerShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0175, 0.0185, fractureY + G, 8),
      mats.ashShaftWood
    );
    lowerShaft.position.y = (fractureY - G) * 0.5;
    lowerShaft.castShadow = true;
    root.add(lowerShaft);

    const rondel = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.009, 16), mats.crossguardIron);
    root.add(rondel);

    const buttSpike = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.075, 8), mats.crossguardIron);
    buttSpike.rotation.x = Math.PI;
    buttSpike.position.y = -G - 0.035;
    root.add(buttSpike);

    const upperLen = L - fractureY;
    const upperShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017, 0.0175, upperLen * 0.78, 8),
      mats.ashShaftWood
    );
    upperShaft.position.y = upperLen * 0.39;
    upperShaft.castShadow = true;
    upperBladeGroup.add(upperShaft);

    const langet = new THREE.Mesh(
      new THREE.BoxGeometry(0.008, upperLen * 0.74, 0.038),
      mats.crossguardIron
    );
    langet.position.y = upperLen * 0.42;
    upperBladeGroup.add(langet);

    const headY = upperLen * 0.74;
    const socket = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.068, 0.048), mats.crossguardIron);
    socket.position.y = headY;
    upperBladeGroup.add(socket);

    const axeBeard = buildDiamondBladeSegment(
      headY - 0.09,
      headY + 0.09,
      6,
      (u) => {
        const flare = 1 + 0.35 * Math.pow(Math.abs(u - 0.5) * 2, 1.4);
        return { halfW: 0.065 * flare, halfT: 0.011, curveX: 0.075 };
      },
      mats.bladeSteel
    );
    upperBladeGroup.add(axeBeard);

    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.16, 6), steelMat);
    beak.rotation.z = Math.PI / 2 + 0.22;
    beak.position.set(-0.095, headY - 0.01, 0);
    upperBladeGroup.add(beak);

    const topSpike = buildDiamondBladeSegment(
      upperLen * 0.78,
      upperLen,
      5,
      (u) => ({
        halfW: Math.max(0.0015, 0.018 * (1 - u)),
        halfT: Math.max(0.0015, 0.014 * (1 - u)),
        curveX: 0,
      }),
      mats.bladeSteel
    );
    upperBladeGroup.add(topSpike);

    bloodOverlay = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.17, 0.024), bloodMat);
    bloodOverlay.position.set(0.05, headY, 0);
    upperBladeGroup.add(bloodOverlay);
  } else if (weaponId === 'falchion') {
    // --- Italian falchione: heavy cleaver with a clipped point & knuckle bow ---
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.0145, G * 0.86, 10), gripMat);
    grip.scale.set(1.24, 1, 0.82);
    grip.position.y = -G * 0.45;
    root.add(grip);

    const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), mats.pommelBronze);
    pommel.scale.set(0.9, 1.2, 0.85);
    pommel.position.y = -G * 0.94;
    root.add(pommel);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.018, 0.02), mats.crossguardIron);
    root.add(guard);
    for (const dir of [-1, 1]) {
      const quillon = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.06, 6), mats.crossguardIron);
      quillon.position.set(dir * 0.1, -0.012, 0);
      quillon.rotation.z = dir * 0.9;
      root.add(quillon);
    }
    const knuckleBow = new THREE.Mesh(
      new THREE.TorusGeometry(0.062, 0.0075, 6, 18, Math.PI * 0.95),
      mats.crossguardIron
    );
    knuckleBow.position.set(0, -G * 0.42, 0.026);
    knuckleBow.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    root.add(knuckleBow);

    const curveAt = (t: number) => 0.028 * Math.pow(t, 1.5);

    const lowerProfile = (u: number) => {
      const t = u * fractureRatio;
      return {
        halfW: 0.036 * (1 - t * 0.18),
        halfT: 0.0068,
        curveX: curveAt(t),
      };
    };
    root.add(buildDiamondBladeSegment(0.012, fractureY, 8, lowerProfile, steelMat));

    const upperLen = L - fractureY;
    const baseCurve = curveAt(fractureRatio);
    const upperProfile = (u: number) => {
      const t = fractureRatio + u * (1 - fractureRatio);
      // Falchion belly: widens toward the last third, then a clipped point
      const belly = u < 0.62 ? 1 + u * 0.28 : Math.max(0.12, 1.18 - (u - 0.62) * 3.1);
      return {
        halfW: Math.max(0.0016, 0.036 * belly),
        halfT: Math.max(0.001, 0.0068 * (1 - u * 0.4)),
        curveX: curveAt(t) - baseCurve,
      };
    };
    upperBladeGroup.add(buildDiamondBladeSegment(0, upperLen, 14, upperProfile, steelMat));

    // Broad blood channel along the spine
    for (const zSign of [-1, 1]) {
      const fuller = new THREE.Mesh(
        new THREE.BoxGeometry(0.012, upperLen * 0.5, 0.0018),
        mats.bladeDarkSpine
      );
      fuller.position.set(0.006, upperLen * 0.3, zSign * 0.0068);
      upperBladeGroup.add(fuller);
    }

    bloodOverlay = buildDiamondBladeSegment(
      upperLen * 0.06,
      upperLen * 0.95,
      10,
      (u) => {
        const p = upperProfile(0.06 + u * 0.89);
        return { halfW: p.halfW * 1.025, halfT: p.halfT * 1.05, curveX: p.curveX };
      },
      bloodMat
    );
    upperBladeGroup.add(bloodOverlay);
  } else if (weaponId === 'spear') {
    // --- Swiss halberd: 1.62m reach, the weapon of MEASURE ---
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019, 0.021, fractureY + G, 9),
      mats.ashShaftWood
    );
    shaft.position.y = (fractureY - G) * 0.5;
    shaft.castShadow = true;
    root.add(shaft);

    const collarLow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.05, 12),
      mats.crossguardIron
    );
    collarLow.position.y = 0.02;
    root.add(collarLow);

    const buttCap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.017, 0.05, 10), mats.crossguardIron);
    buttCap.position.y = -G - 0.02;
    root.add(buttCap);

    const upperLen = L - fractureY;
    const upperShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0175, 0.019, upperLen * 0.86, 9),
      mats.ashShaftWood
    );
    upperShaft.position.y = upperLen * 0.43;
    upperShaft.castShadow = true;
    upperBladeGroup.add(upperShaft);

    const headY = upperLen * 0.86;
    const socket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.044), mats.crossguardIron);
    socket.position.y = headY;
    upperBladeGroup.add(socket);

    // Langets running down the shaft
    for (const sgn of [-1, 1]) {
      const langet = new THREE.Mesh(
        new THREE.BoxGeometry(0.006, 0.30, 0.026),
        mats.crossguardIron
      );
      langet.position.set(0, headY - 0.16, sgn * 0.022);
      langet.rotation.x = sgn * 0.04;
      upperBladeGroup.add(langet);
    }

    // Spear point
    const spike = buildDiamondBladeSegment(
      headY + 0.03,
      upperLen,
      7,
      (u) => ({
        halfW: Math.max(0.0012, 0.026 * (1 - Math.pow(u, 1.3))),
        halfT: Math.max(0.0012, 0.012 * (1 - u * 0.8)),
        curveX: 0,
      }),
      steelMat
    );
    upperBladeGroup.add(spike);

    // Axe blade (bearded) on +X
    const axeBlade = buildDiamondBladeSegment(
      headY - 0.13,
      headY + 0.01,
      6,
      (u) => {
        const flare = 1 + 0.5 * Math.sin(u * Math.PI);
        return { halfW: 0.052 * flare, halfT: 0.01, curveX: 0.05 * flare };
      },
      steelMat
    );
    axeBlade.rotation.y = 0;
    upperBladeGroup.add(axeBlade);

    // Hook (beak) on -X
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.13, 6), steelMat);
    beak.rotation.z = -Math.PI / 2 - 0.25;
    beak.position.set(-0.075, headY + 0.02, 0);
    upperBladeGroup.add(beak);

    // Top spike reinforcement
    const apex = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.07, 6), mats.crossguardIron);
    apex.position.y = upperLen - 0.02;
    upperBladeGroup.add(apex);

    bloodOverlay = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.20, 0.02), bloodMat);
    bloodOverlay.position.set(0.045, headY, 0);
    upperBladeGroup.add(bloodOverlay);
  }

  const fractureCap = new THREE.Mesh(
    new THREE.ConeGeometry(0.022, 0.045, 5),
    mats.bladeBrokenCore.clone()
  );
  fractureCap.scale.set(1.1, 1.0, 0.38);
  fractureCap.position.set(0, fractureY + 0.016, 0);
  fractureCap.visible = false;
  root.add(fractureCap);

  const crackMat = new THREE.MeshBasicMaterial({
    color: 0xff7b29,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const stressCracks = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.014, 0.018), crackMat);
  stressCracks.position.set(0, fractureY, 0);
  stressCracks.rotation.z = 0.28;
  root.add(stressCracks);

  const createSeveredShard = () => {
    const clone = upperBladeGroup.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    return clone;
  };

  return {
    root,
    upperBladeGroup,
    fractureCap,
    stressCracks,
    bloodOverlay,
    steelMaterial: steelMat,
    fractureLocalY: fractureY,
    createSeveredShard,
  };
}
