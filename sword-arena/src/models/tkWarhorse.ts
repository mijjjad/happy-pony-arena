import * as THREE from 'three';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';

export type HorseId = 'chitu' | 'yushizi' | 'wuzhui' | 'jueying';

export interface WarhorseSpec {
  id: HorseId;
  nameZh: string;
  titleZh: string;
  descZh: string;
  coatColor: number;
  maneColor: number;
  armorColor: number;
  trimColor: number;
  tasselColor: number;
  maxSpeed: number;
  chargeSpeed: number;
  accel: number;
  turnRate: number;
  maxHp: number;
}

export const WARHORSE_SPECS: Record<HorseId, WarhorseSpec> = {
  chitu: {
    id: 'chitu',
    nameZh: '赤兔',
    titleZh: '日行千里 · 渡水登山',
    descZh: '吕布 / 关羽坐骑 · 极速冲锋最高动能加成',
    coatColor: 0x7c2214,
    maneColor: 0x260c08,
    armorColor: 0xc99636,
    trimColor: 0xf4cf6b,
    tasselColor: 0xd91f26,
    maxSpeed: 13.8,
    chargeSpeed: 17.4,
    accel: 11.8,
    turnRate: 2.35,
    maxHp: 118,
  },
  yushizi: {
    id: 'yushizi',
    nameZh: '照夜玉狮子',
    titleZh: '踏雪无痕 · 龙胆名驹',
    descZh: '赵云坐骑 · 转向最灵巧，乱军七进七出',
    coatColor: 0xe6e4de,
    maneColor: 0xf5f4f0,
    armorColor: 0x9aa9b8,
    trimColor: 0xdbe6f2,
    tasselColor: 0xc41e24,
    maxSpeed: 13.2,
    chargeSpeed: 16.4,
    accel: 12.6,
    turnRate: 3.05,
    maxHp: 108,
  },
  wuzhui: {
    id: 'wuzhui',
    nameZh: '乌骓',
    titleZh: '铁骑踏阵 · 重甲玄驹',
    descZh: '张飞 / 霸王坐骑 · 护鞍马力最厚，破阵最稳',
    coatColor: 0x19181b,
    maneColor: 0x0b0a0c,
    armorColor: 0x3b3d44,
    trimColor: 0xc49a45,
    tasselColor: 0xb8201e,
    maxSpeed: 12.6,
    chargeSpeed: 15.8,
    accel: 10.6,
    turnRate: 2.25,
    maxHp: 145,
  },
  jueying: {
    id: 'jueying',
    nameZh: '绝影',
    titleZh: '疾风掠影 · 稳健战马',
    descZh: '曹操坐骑 · 均衡迅捷，起速极快耐冲撞',
    coatColor: 0x3d332c,
    maneColor: 0x1c1714,
    armorColor: 0x7c6238,
    trimColor: 0xd8b15e,
    tasselColor: 0xc84522,
    maxSpeed: 13.4,
    chargeSpeed: 16.6,
    accel: 13.4,
    turnRate: 2.65,
    maxHp: 124,
  },
};

export const WARHORSE_LIST: WarhorseSpec[] = [
  WARHORSE_SPECS.chitu,
  WARHORSE_SPECS.yushizi,
  WARHORSE_SPECS.wuzhui,
  WARHORSE_SPECS.jueying,
];

export interface FirstPersonWarhorseRig {
  root: THREE.Group;
  spec: WarhorseSpec;
  update(t: number, dt: number, speed: number, turnInput: number, charging: boolean): { hoofBeat: boolean };
  dispose(): void;
}

/**
 * Sculpted First-Person Han Dynasty Warhorse Cockpit Rig (`[H]` 唤马骑战!)
 * Positioned under the rider's camera facing local -Z: curved arched neck,
 * sculpted equine head + pointed ears + nostrils + gleaming eyes,
 * ornate Han bronze/gold chanfron (当卢马面帘), animated flowing mane strands,
 * crimson forehead tassel, carved lacquer high-pommel Han saddle bow, and dual reins!
 */
export function buildFirstPersonWarhorse(id: HorseId, mats: TKMaterialBank): FirstPersonWarhorseRig {
  const spec = WARHORSE_SPECS[id] ?? WARHORSE_SPECS.chitu;
  const root = new THREE.Group();

  const coatMat = new THREE.MeshStandardMaterial({
    color: spec.coatColor,
    roughness: 0.62,
    metalness: 0.08,
  });
  const muzzleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.coatColor).multiplyScalar(0.68),
    roughness: 0.72,
  });
  const maneMat = new THREE.MeshStandardMaterial({
    color: spec.maneColor,
    roughness: 0.85,
  });
  const bardingMat = new THREE.MeshStandardMaterial({
    color: spec.armorColor,
    metalness: 0.78,
    roughness: 0.28,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: spec.trimColor,
    metalness: 0.88,
    roughness: 0.20,
  });
  const tasselMat = new THREE.MeshStandardMaterial({
    color: spec.tasselColor,
    roughness: 0.68,
  });
  const leatherMat = mats.darkLeather;

  const ownedGeos: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };

  // Body pivot that bobs & rolls with the 4-beat gallop stride!
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // Broad muscular front chest / withers disappearing gracefully below camera edge
  const chest = new THREE.Mesh(track(new THREE.SphereGeometry(0.42, 16, 12)), coatMat);
  chest.scale.set(0.92, 0.96, 1.45);
  chest.position.set(0, -0.82, -0.62);
  bodyPivot.add(chest);

  // Ornate Han high-pommel lacquer saddle bow (马鞍前桥) right at bottom of FOV!
  const saddleBow = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.24, 0.042, 8, 18, Math.PI * 0.92)),
    mats.lacquerTimber
  );
  saddleBow.position.set(0, -0.64, -0.34);
  saddleBow.rotation.set(0.24, 0, Math.PI * 0.04);
  bodyPivot.add(saddleBow);
  const bowTrim = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.245, 0.015, 6, 18, Math.PI * 0.9)),
    trimMat
  );
  bowTrim.position.copy(saddleBow.position);
  bowTrim.position.y += 0.025;
  bowTrim.rotation.copy(saddleBow.rotation);
  bodyPivot.add(bowTrim);

  // Articulated arched neck pivot!
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, -0.58, -0.74);
  bodyPivot.add(neckPivot);

  // Tapered sculpted equine neck via LatheGeometry tilted proudly forward-up along -Z!
  const neckPts = [
    new THREE.Vector2(0.26, 0.0),
    new THREE.Vector2(0.24, 0.18),
    new THREE.Vector2(0.20, 0.42),
    new THREE.Vector2(0.16, 0.66),
    new THREE.Vector2(0.135, 0.84),
  ];
  const neckMesh = new THREE.Mesh(track(new THREE.LatheGeometry(neckPts, 14)), coatMat);
  neckMesh.scale.set(0.76, 1.0, 1.15);
  neckMesh.rotation.x = -0.62;
  neckPivot.add(neckMesh);

  // Layered Han iron/gold lamellar neck barding plates (鸡颈甲 — full 300° armor wrap clearly visible from rider saddle!)
  for (let i = 0; i < 5; i++) {
    const frac = i / 4;
    const plate = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.175 - frac * 0.04, 0.205 - frac * 0.04, 0.135, 14, 1, true)),
      bardingMat
    );
    plate.rotation.set(-0.62, 0, 0);
    plate.scale.set(0.84, 1, 1.18);
    plate.position.set(0, 0.12 + frac * 0.50, -0.08 - frac * 0.34);
    neckPivot.add(plate);

    // Gilded bronze trim band framing each lamellar neck tier
    const rim = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.185 - frac * 0.04, 0.011, 6, 16)),
      trimMat
    );
    rim.rotation.set(Math.PI * 0.5 - 0.62, 0, 0);
    rim.scale.set(0.84, 1.18, 1);
    rim.position.set(0, 0.16 + frac * 0.50, -0.10 - frac * 0.34);
    neckPivot.add(rim);
  }

  // Flowing multi-strand dorsal ridge mane running neatly down the top crest of the neck!
  const maneLocks: THREE.Mesh[] = [];
  for (let i = 0; i < 10; i++) {
    const frac = i / 9;
    const lock = new THREE.Mesh(
      track(new THREE.ConeGeometry(0.046, 0.22 + (i % 2) * 0.04, 6)),
      maneMat
    );
    lock.position.set(
      (i % 2 === 0 ? 1 : -1) * 0.012,
      0.16 + frac * 0.58,
      0.13 - frac * 0.36
    );
    lock.rotation.set(0.55, 0, (i % 2 === 0 ? -1 : 1) * 0.18);
    neckPivot.add(lock);
    maneLocks.push(lock);
  }

  // Sculpted Horse Head Pivot perched cleanly above the neck!
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.70, -0.49);
  neckPivot.add(headPivot);

  const cranium = new THREE.Mesh(track(new THREE.SphereGeometry(0.145, 14, 12)), coatMat);
  cranium.scale.set(0.84, 0.96, 1.15);
  headPivot.add(cranium);

  // Cheeks / jowls
  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(track(new THREE.SphereGeometry(0.095, 10, 8)), coatMat);
    cheek.position.set(s * 0.055, -0.06, -0.04);
    headPivot.add(cheek);
  }

  // Tapered proud muzzle dipping forward-down
  const snout = new THREE.Mesh(track(new THREE.CylinderGeometry(0.068, 0.115, 0.36, 12)), coatMat);
  snout.scale.set(0.84, 1.0, 1.05);
  snout.rotation.x = -2.02;
  snout.position.set(0, -0.14, -0.22);
  headPivot.add(snout);

  const noseTip = new THREE.Mesh(track(new THREE.SphereGeometry(0.070, 10, 8)), muzzleMat);
  noseTip.scale.set(0.95, 0.84, 1.02);
  noseTip.position.set(0, -0.22, -0.38);
  headPivot.add(noseTip);

  // Alert pointed ears that twitch while galloping!
  const ears: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(track(new THREE.ConeGeometry(0.032, 0.145, 6)), coatMat);
    ear.position.set(s * 0.082, 0.145, 0.015);
    ear.rotation.set(-0.22, 0, -s * 0.18);
    headPivot.add(ear);
    ears.push(ear);
  }

  // Ornate gilded Han Chanfron (当卢马面帘) forehead armor + flowing crimson crest plume!
  const chanfron = new THREE.Mesh(track(new THREE.BoxGeometry(0.135, 0.025, 0.32)), bardingMat);
  chanfron.position.set(0, 0.01, -0.17);
  chanfron.rotation.x = 0.56;
  headPivot.add(chanfron);
  const bossGem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.036, 0.028, 8)), trimMat);
  bossGem.position.set(0, 0.095, -0.09);
  bossGem.rotation.x = 0.45;
  headPivot.add(bossGem);

  const plumePivot = new THREE.Group();
  plumePivot.position.set(0, 0.14, -0.04);
  for (let i = 0; i < 6; i++) {
    const strand = new THREE.Mesh(track(new THREE.ConeGeometry(0.018, 0.22, 5)), tasselMat);
    strand.position.set((i - 2.5) * 0.012, 0.08, 0.02);
    strand.rotation.set(0.45 + (i % 2) * 0.18, 0, (i - 2.5) * 0.08);
    plumePivot.add(strand);
  }
  headPivot.add(plumePivot);

  // Crimson hanging chest tassels & leather bridle straps + gilded bit rings
  for (const s of [-1, 1]) {
    const strap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.009, 0.009, 0.40, 6)), leatherMat);
    strap.rotation.x = -2.0;
    strap.position.set(s * 0.092, -0.10, -0.18);
    headPivot.add(strap);
    const bitRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.026, 0.006, 6, 12)), trimMat);
    bitRing.rotation.y = Math.PI * 0.5;
    bitRing.position.set(s * 0.082, -0.20, -0.34);
    headPivot.add(bitRing);
  }

  // Dual braided reins stretching back toward rider's left hand!
  const reins: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const rein = new THREE.Mesh(track(new THREE.CylinderGeometry(0.0075, 0.0075, 1.08, 6)), leatherMat);
    rein.rotation.x = Math.PI * 0.43;
    rein.rotation.z = s * 0.14;
    rein.position.set(s * 0.14, -0.22, -0.78);
    bodyPivot.add(rein);
    reins.push(rein);
  }

  // Framing placement relative to rider's first-person camera eye height:
  // sits firmly in lower-center FOV so you see the horse's majestic head, ears, mane & plume
  // WITHOUT blocking your aiming crosshair or physical 240Hz sword arc!
  bodyPivot.position.set(0, -0.26, -0.04);

  let stridePhase = 0;
  let manePhase = 0;
  let lastBeatBucket = 0;

  return {
    root,
    spec,
    update(t: number, dt: number, speed: number, turnInput: number, charging: boolean) {
      const spdNorm = Math.min(1.25, speed / Math.max(1, spec.maxSpeed));
      const freq = speed > 0.6 ? 5.2 + spdNorm * 7.8 : 1.6;
      stridePhase = (stridePhase + dt * freq) % (Math.PI * 200);

      let hoofBeat = false;
      if (speed > 1.4) {
        const bucket = Math.floor(stridePhase / Math.PI);
        if (bucket !== lastBeatBucket) {
          lastBeatBucket = bucket;
          hoofBeat = true;
        }
      }

      // Authentic 4-beat gallop heave, pitch & turn bank!
      const bobAmp = speed > 0.6 ? 0.020 + spdNorm * (charging ? 0.044 : 0.032) : 0.006;
      bodyPivot.position.y = -0.26 + Math.sin(stridePhase) * bobAmp;
      bodyPivot.position.x = Math.cos(stridePhase * 0.5) * bobAmp * 0.30;
      bodyPivot.rotation.z = THREE.MathUtils.lerp(bodyPivot.rotation.z, -turnInput * 0.095 * Math.min(1, spdNorm + 0.25), 1 - Math.exp(-8 * dt));

      // Proud neck & head gallop nod + look into turns!
      neckPivot.rotation.x = Math.sin(stridePhase - 0.55) * (0.018 + spdNorm * 0.075) - (charging ? 0.08 : 0);
      neckPivot.rotation.y = THREE.MathUtils.lerp(neckPivot.rotation.y, turnInput * 0.24, 1 - Math.exp(-7 * dt));
      headPivot.rotation.x = Math.sin(stridePhase - 1.2) * (0.022 + spdNorm * 0.095) + (charging ? 0.09 : 0);
      headPivot.rotation.y = THREE.MathUtils.lerp(headPivot.rotation.y, turnInput * 0.18, 1 - Math.exp(-9 * dt));

      // Whipping mane locks & crimson forehead plume (phase-integrated so speed changes NEVER cause jump jitter!)
      const wind = 0.2 + spdNorm * (charging ? 1.55 : 0.95);
      manePhase = (manePhase + dt * (7 + wind * 5)) % (Math.PI * 200);
      for (let i = 0; i < maneLocks.length; i++) {
        maneLocks[i].rotation.z = (i % 2 === 0 ? -0.32 : 0.32) + Math.sin(manePhase - i * 0.65) * 0.22 * wind;
      }
      plumePivot.rotation.x = 0.25 + spdNorm * 0.68 + Math.sin(manePhase * 1.45) * 0.12 * wind;

      // Subtle alert ear pinning during full cavalry charge!
      for (let i = 0; i < ears.length; i++) {
        const s = i === 0 ? -1 : 1;
        ears[i].rotation.x = charging ? 0.42 : -0.22 + Math.sin(t * 2.4 + i * 1.9) * 0.08;
        ears[i].rotation.z = -s * (charging ? 0.34 : 0.18);
      }

      // Reins bounce delicately with gallop
      for (let i = 0; i < reins.length; i++) {
        reins[i].position.y = -0.22 + Math.sin(stridePhase - 0.4) * (0.008 + spdNorm * 0.022);
      }

      return { hoofBeat };
    },
    dispose() {
      ownedGeos.forEach((g) => g.dispose());
      coatMat.dispose();
      muzzleMat.dispose();
      maneMat.dispose();
      bardingMat.dispose();
      trimMat.dispose();
      tasselMat.dispose();
    },
  };
}
