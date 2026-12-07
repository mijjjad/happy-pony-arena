import * as THREE from 'three';
import { buildWeapon, getWeapon, allWeapons } from '@swordsmith/index.js';
import type { SwordsmithSpec, BuiltSwordsmithWeapon } from '@swordsmith/index.js';
import { WEAPON_SPECS } from './specs.ts';
import type { WeaponId, WeaponSpec } from './specs.ts';
import type { TKMaterialBank } from '../scene/tkMaterials.ts';
import { WeaponBloodController } from '../fx/weaponBloodSystem.ts';
import type { WeaponBloodDropEvent, WeaponBloodStats } from '../fx/weaponBloodSystem.ts';

/**
 * Bridges `sword-arena`'s 240Hz physics blade system directly to the 53-weapon
 * `swordsmith` forged cold-weapon library (`../swordsmith/src/index.js`), plus
 * bespoke hero-grade models for iconic Three Kingdoms weapons absent from the
 * generic list (Sky Piercer 方天画戟, Serpent Spear 丈八蛇矛, Han Repeating
 * Crossbow 诸葛连弩, and Han Lacquered War Shield 玄铁漆盾).
 *
 * Coordinate convention expected by `main.ts` & `heroDuelAI.ts`:
 *   - root origin = main hand grip point
 *   - +Y = toward weapon blade tip
 *   - +Z = cutting edge forward
 *   - `bladeBaseMarker` & `bladeTipMarker` give exact world-space segment endpoints for
 *     3D closest-segment blade-clash detection and swept hit tests!
 */

export interface TKWeaponRig {
  root: THREE.Group;
  bladeBaseMarker: THREE.Object3D;
  bladeTipMarker: THREE.Object3D;
  sweetSpotMarker: THREE.Object3D;
  spec: WeaponSpec;
  swordsmithRef: BuiltSwordsmithWeapon | null;
  shieldGroup: THREE.Group | null;
  bloodCtrl: WeaponBloodController;
  setBloodLevel(level: number): void;
  registerBloodHit(
    intensity: number,
    opts?: { hitFrac?: number; edgeSide?: number; isThrust?: boolean; isKill?: boolean }
  ): void;
  flingBlood(strength?: number): number;
  resetBlood(): void;
  getBloodStats(): WeaponBloodStats;
  update(
    t: number,
    dt: number,
    swingSpeed: number,
    onEmitBloodDrop?: (ev: WeaponBloodDropEvent) => void
  ): void;
  dispose(): void;
}

/** Build authentic Han Dynasty double-crescent Sky Piercer halberd (方天画戟) */
function buildFangtianHalberd(mats: TKMaterialBank): THREE.Group {
  const g = new THREE.Group();

  // Dark lacquered ironwood octagonal shaft (grip pivot at y=0, total length ~2.25m)
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 2.05, 8), mats.lacquerTimber);
  shaft.position.y = 0.56;
  shaft.castShadow = true;
  g.add(shaft);

  // Leather spiral grip wrap bands
  for (let i = 0; i < 8; i++) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.020, 0.004, 6, 12), mats.darkLeather);
    band.rotation.x = Math.PI * 0.5 + 0.14;
    band.position.y = -0.18 + i * 0.055;
    g.add(band);
  }

  // Heavy bronze butt spike (鐏)
  const butt = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.13, 8), mats.agedBronze);
  butt.rotation.x = Math.PI;
  butt.position.y = -0.52;
  g.add(butt);

  // Sculpted dragon-collar socket at base of head
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.16, 10), mats.agedBronze);
  collar.position.y = 1.48;
  g.add(collar);
  const ringTop = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.009, 8, 14), mats.brightGold);
  ringTop.rotation.x = Math.PI * 0.5;
  ringTop.position.y = 1.54;
  g.add(ringTop);

  // Flowing crimson horsehair tassel collar
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const lock = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.22, 5), mats.crimsonSilk);
    lock.position.set(Math.cos(a) * 0.032, 1.32, Math.sin(a) * 0.032);
    lock.rotation.set(Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22);
    lock.rotation.x += Math.PI;
    g.add(lock);
  }

  // Central diamond-section piercing spearhead
  const spearShape = new THREE.Shape();
  spearShape.moveTo(0, 0);
  spearShape.lineTo(0.044, 0.09);
  spearShape.lineTo(0.032, 0.26);
  spearShape.lineTo(0, 0.52);
  spearShape.lineTo(-0.032, 0.26);
  spearShape.lineTo(-0.044, 0.09);
  spearShape.closePath();
  const spearGeo = new THREE.ExtrudeGeometry(spearShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.007,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  spearGeo.translate(0, 0, -0.006);
  const spear = new THREE.Mesh(spearGeo, mats.forgedSteel);
  spear.rotation.y = Math.PI * 0.5;
  spear.position.y = 1.55;
  spear.castShadow = true;
  g.add(spear);

  // Twin sweeping crescent axe-blades (双月牙刃) on +Z and -Z!
  const crescentShape = new THREE.Shape();
  crescentShape.moveTo(0.025, 0.02);
  crescentShape.lineTo(0.09, 0.04);
  crescentShape.quadraticCurveTo(0.18, 0.16, 0.11, 0.28); // sharp upper horn
  crescentShape.quadraticCurveTo(0.24, 0.08, 0.22, -0.10); // sweeping belly cutting edge
  crescentShape.quadraticCurveTo(0.18, -0.24, 0.09, -0.32); // lower hooking horn
  crescentShape.quadraticCurveTo(0.12, -0.14, 0.025, -0.06);
  crescentShape.closePath();
  const cresGeo = new THREE.ExtrudeGeometry(crescentShape, {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
  });
  cresGeo.translate(0, 0, -0.003);

  for (const side of [1, -1]) {
    const blade = new THREE.Mesh(cresGeo, mats.forgedSteel);
    blade.rotation.y = side === 1 ? -Math.PI * 0.5 : Math.PI * 0.5;
    blade.position.y = 1.62;
    blade.castShadow = true;
    g.add(blade);

    // Ornate bronze mounting bridge + rivets
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.12, 0.085), mats.agedBronze);
    strut.position.set(0, 1.61, side * 0.05);
    g.add(strut);
    const gemDot = new THREE.Mesh(new THREE.OctahedronGeometry(0.015, 0), mats.brightGold);
    gemDot.position.set(0, 1.61, side * 0.088);
    g.add(gemDot);
  }

  return g;
}

/** Build Zhang Fei's iconic undulating Serpent Spear (丈八蛇矛) */
function buildSerpentSpear(mats: TKMaterialBank): THREE.Group {
  const g = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 2.02, 8), mats.hanTimber);
  shaft.position.y = 0.52;
  shaft.castShadow = true;
  g.add(shaft);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.44, 10), mats.darkLeather);
  grip.position.y = 0.04;
  g.add(grip);

  const butt = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.12, 8), mats.ironLamellar);
  butt.rotation.x = Math.PI;
  butt.position.y = -0.54;
  g.add(butt);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.14, 10), mats.agedBronze);
  collar.position.y = 1.46;
  g.add(collar);

  // Undulating sinuous flame-shaped blade (蛇形曲刃)
  const sh = new THREE.Shape();
  const segs = 24;
  const blen = 0.56;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = Math.sin((1 - t * 0.85) * Math.PI * 0.5) * 0.040 * (1 - t * 0.88);
    const wave = Math.sin(t * Math.PI * 4.5) * 0.026 * (1 - t * 0.65);
    const y = t * blen;
    if (i === 0) sh.moveTo(wave + w, y);
    else sh.lineTo(wave + w, y);
  }
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const w = Math.sin((1 - t * 0.85) * Math.PI * 0.5) * 0.040 * (1 - t * 0.88);
    const wave = Math.sin(t * Math.PI * 4.5) * 0.026 * (1 - t * 0.65);
    sh.lineTo(wave - w, t * blen);
  }
  sh.closePath();

  const bGeo = new THREE.ExtrudeGeometry(sh, {
    depth: 0.010,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  bGeo.translate(0, 0, -0.005);
  const blade = new THREE.Mesh(bGeo, mats.forgedSteel);
  blade.rotation.y = Math.PI * 0.5;
  blade.position.y = 1.52;
  blade.castShadow = true;
  g.add(blade);

  // Red silk war tassel
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.20, 5), mats.crimsonSilk);
    t.position.set(Math.cos(a) * 0.03, 1.32, Math.sin(a) * 0.03);
    t.rotation.x = Math.PI;
    g.add(t);
  }
  return g;
}

/** Build authentic Han Dynasty Zhuge Repeating Crossbow (诸葛连弩) */
function buildHanCrossbow(mats: TKMaterialBank): THREE.Group {
  const g = new THREE.Group();
  // Oriented with +Y pointing forward along barrel so it aligns with weapon grip convention
  const stock = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.72, 0.068), mats.lacquerTimber);
  stock.position.set(0, 0.28, 0);
  stock.castShadow = true;
  g.add(stock);

  // Top sliding wooden bolt magazine (箭匣)
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.34, 0.095), mats.hanTimber);
  mag.position.set(0, 0.22, 0.072);
  g.add(mag);

  // Bronze lock & Han trigger housing (青铜弩机)
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.11, 0.088), mats.agedBronze);
  lock.position.set(0, 0.04, 0.015);
  g.add(lock);

  // Curved composite horn-and-wood bow prod (弩臂)
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.44, 0.44, 0.02),
    new THREE.Vector3(-0.22, 0.57, 0.02),
    new THREE.Vector3(0, 0.61, 0.02),
    new THREE.Vector3(0.22, 0.57, 0.02),
    new THREE.Vector3(0.44, 0.44, 0.02),
  ]);
  const prod = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.018, 6, false), mats.darkLeather);
  prod.castShadow = true;
  g.add(prod);

  // Bowstring drawn back to bronze nut
  const strPts = [
    new THREE.Vector3(-0.43, 0.44, 0.02),
    new THREE.Vector3(0, 0.14, 0.03),
    new THREE.Vector3(0.43, 0.44, 0.02),
  ];
  const strGeo = new THREE.BufferGeometry().setFromPoints(strPts);
  g.add(new THREE.Line(strGeo, new THREE.LineBasicMaterial({ color: 0xd9cdb2 })));

  // Loaded steel-tipped bolt peeking out
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.46, 5), mats.hanTimber);
  bolt.position.set(0, 0.45, 0.045);
  g.add(bolt);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.065, 4), mats.forgedSteel);
  head.position.set(0, 0.69, 0.045);
  g.add(head);

  return g;
}

/** Build authentic Han hexagonal / double-curved lacquered war shield (汉代玄铁漆盾) */
export function buildHanWarShield(mats: TKMaterialBank, colorHex = '#244b3c'): THREE.Group {
  const g = new THREE.Group();
  const sh = new THREE.Shape();
  sh.moveTo(0, 0.42);
  sh.lineTo(0.24, 0.34);
  sh.lineTo(0.27, 0);
  sh.lineTo(0.24, -0.34);
  sh.lineTo(0, -0.42);
  sh.lineTo(-0.24, -0.34);
  sh.lineTo(-0.27, 0);
  sh.lineTo(-0.24, 0.34);
  sh.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(sh, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.010,
    bevelSize: 0.010,
    bevelSegments: 2,
  });
  bodyGeo.translate(0, 0, -0.013);
  const faceMat = mats.makeBrocade(colorHex, '#c8a052', 313).clone();
  faceMat.roughness = 0.56;
  faceMat.metalness = 0.22;
  const body = new THREE.Mesh(bodyGeo, faceMat);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Bronze rim trim bars & central spine ridge (盾脊)
  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.78, 0.052), mats.agedBronze);
  g.add(spine);
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 8), mats.agedBronze);
  boss.scale.set(1, 1.15, 0.48);
  boss.position.z = 0.022;
  g.add(boss);
  const bossRing = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.012, 8, 16), mats.brightGold);
  bossRing.position.z = 0.022;
  g.add(bossRing);

  return g;
}

export type ShieldStyleId = 'buckler' | 'han_lacquer' | 'bronze_tower' | 'none';

export const SHIELD_STYLES: Array<{ id: ShieldStyleId; nameZh: string; nameEn: string; descZh: string }> = [
  { id: 'buckler', nameZh: '玄铁腕盾', nameEn: 'Iron Wrist Buckler', descZh: '轻巧灵动 · [E] 盾反极快、视野最广' },
  { id: 'han_lacquer', nameZh: '汉军彩漆盾', nameEn: 'Han Lacquer Shield', descZh: '汉制步战六角盾 · 按住 [E] 稳健格挡箭矢' },
  { id: 'bronze_tower', nameZh: '鎏金青铜大盾', nameEn: 'Gilded Bronze Shield', descZh: '重甲虎贲御盾 · 霸气金边兽吞盾徽' },
  { id: 'none', nameZh: '双手无盾', nameEn: 'No Shield (2H)', descZh: '纯净双手持兵 · 仍可 [E] 刀柄弹反震退' },
];

export function getTierLabelZh(tier: string): string {
  const map: Record<string, string> = {
    iron: '百炼玄铁',
    forged: '名匠锻造',
    legacy: '传世冷兵',
    crafted: '精工百炼',
    arcane: '秘法流光',
    legend: '传说神兵',
    chaos: '混沌奇刃',
    apocalypse: '末世重械',
  };
  return map[tier.toLowerCase()] ?? tier;
}

/** Builds a customizable player offhand shield mesh */
export function buildShieldByStyle(
  style: ShieldStyleId,
  mats: TKMaterialBank,
  factionColor: string
): THREE.Group | null {
  if (style === 'none') return null;
  if (style === 'han_lacquer') {
    const sh = buildHanWarShield(mats, factionColor);
    sh.scale.setScalar(0.56);
    return sh;
  }
  if (style === 'bronze_tower') {
    const sh = buildHanWarShield(mats, '#4e1a12');
    const goldRim = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.88, 0.025), mats.brightGold);
    goldRim.position.z = -0.018;
    sh.add(goldRim);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 8, 20), mats.brightGold);
    ring.position.z = 0.032;
    sh.add(ring);
    sh.scale.setScalar(0.62);
    return sh;
  }
  // Compact forged iron-and-bronze wrist buckler (玄铁腕盾)
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 8, 20), mats.agedBronze);
  g.add(rim);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.026, 20), mats.ironLamellar);
  disc.rotation.x = Math.PI * 0.5;
  g.add(disc);
  const boss = new THREE.Mesh(
    new THREE.SphereGeometry(0.068, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    mats.brightGold
  );
  boss.rotation.x = -Math.PI * 0.5;
  boss.position.z = -0.012;
  g.add(boss);
  return g;
}

/** Cache list of historical-friendly extra swordsmith weapons for the Armory browser */
export function getArmorySwordsmithCatalog(): SwordsmithSpec[] {
  const preferred = [
    'dragon-guandao',
    'guandao',
    'huan-shou-dao',
    'jian-moyu',
    'tang-hengdao',
    'yanlingdao',
    'yari',
    'halberd',
    'viking-bearded-axe',
    'twin-hooks',
    'gunbai-tessen',
    'twin-gold-blades',
    'damascus-scimitar',
    'odachi',
    'iron-longsword',
    'claymore',
    'zweihander',
    'blood-moon',
    'ember-greatsword',
    'thunder-fang',
  ];
  const all = allWeapons();
  const seen = new Set<string>();
  const out: SwordsmithSpec[] = [];
  for (const id of preferred) {
    const f = all.find((w) => w.id === id);
    if (f && !seen.has(f.id)) {
      seen.add(f.id);
      out.push(f);
    }
  }
  for (const w of all) {
    if (!seen.has(w.id)) {
      seen.add(w.id);
      out.push(w);
    }
  }
  return out;
}

/**
 * Instantiates a high-craft weapon rig by Three Kingdoms `WeaponId` OR direct `swordsmithId` override!
 */
export function createTKWeaponRig(
  weaponId: WeaponId,
  mats: TKMaterialBank,
  opts?: {
    swordsmithOverrideId?: string;
    shieldColor?: string;
    forHero?: boolean;
    lightweightBlood?: boolean;
    seedSalt?: string;
  }
): TKWeaponRig {
  const baseSpec = WEAPON_SPECS[weaponId];
  const root = new THREE.Group();
  root.name = `weapon-${weaponId}`;

  let swordsmithRef: BuiltSwordsmithWeapon | null = null;
  let modelGroup: THREE.Group;
  let actualBladeLen = baseSpec.bladeLength;
  const spec: WeaponSpec = { ...baseSpec };

  const ssId = opts?.swordsmithOverrideId ?? baseSpec.swordsmithId;
  const ssSpec = ssId ? getWeapon(ssId) : undefined;

  if (ssSpec) {
    // Enable glowing rune/lightning/flame/sakura shader FX on exotic forged Armory weapons!
    const isFancyTier =
      Boolean(opts?.swordsmithOverrideId) &&
      ['arcane', 'legend', 'chaos', 'apocalypse'].includes(String(ssSpec.tier || '').toLowerCase());
    try {
      swordsmithRef = buildWeapon(ssSpec, { fx: isFancyTier, textures: true });
    } catch {
      try {
        swordsmithRef = buildWeapon(ssSpec, { fx: false, textures: false });
      } catch {
        swordsmithRef = null;
      }
    }
  }

  if (ssSpec && swordsmithRef) {
    // `raw` coordinate system in swordsmith is ALREADY +Y = blade tip, +Z = cutting edge, origin = pommel!
    const raw = swordsmithRef.raw;
    const gripMid = Array.isArray(ssSpec.grip) ? (ssSpec.grip[0] + ssSpec.grip[1]) * 0.5 : 0.16;
    const rawLen = Math.max(0.42, Number.isFinite(swordsmithRef.length) ? swordsmithRef.length : 1.15);
    const holder = new THREE.Group();
    const sc = opts?.swordsmithOverrideId
      ? THREE.MathUtils.clamp(rawLen < 0.65 ? 1.25 : rawLen > 2.25 ? 2.15 / rawLen : 1.0, 0.72, 1.32)
      : baseSpec.displayScale;
    raw.position.set(0, -gripMid, 0);
    // v8.5 Axis Normalization: 50/53 swordsmith weapons already place cutting edge on local +Z.
    // Normalize the 3 X-axis-head outliers (fire-axe, ember-greatsword, twin-gold-blades) onto +Z!
    if (ssSpec.id === 'fire-axe' || ssSpec.id === 'ember-greatsword' || ssSpec.id === 'twin-gold-blades') {
      raw.rotation.y = -Math.PI * 0.5;
    }
    // Boost metal reflectance & castShadow on every mesh
    raw.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        const m = mesh.material as THREE.MeshStandardMaterial;
        if (m && m.isMeshStandardMaterial && m.metalness > 0.5) {
          m.envMapIntensity = Math.max(m.envMapIntensity || 1.2, 2.0);
        }
      }
    });
    holder.add(raw);
    holder.scale.setScalar(sc);
    modelGroup = holder;

    if (opts?.swordsmithOverrideId) {
      const tLow = `${ssSpec.type || ''} ${ssSpec.id || ''}`.toLowerCase();
      const rawMass = Math.max(0.55, Number.isFinite(ssSpec.mass) ? ssSpec.mass : 1.4);
      const inferredBlunt = /hammer|mace|nunchaku|san-jie-gun|gunbai|club/.test(tLow);
      const inferredSpear = /yari|rail-lance|lance|trident/.test(tLow);
      const inferredPole =
        inferredSpear ||
        rawLen >= 1.62 ||
        /polearm|spear|halberd|glaive|guandao|naginata|scythe|guisarme/.test(tLow);
      const inferredAxe = !inferredBlunt && /axe|chopper|saw/.test(tLow);
      const inferredBlade =
        /dao|katana|tachi|wakizashi|odachi|scimitar|shashka|seax|hook|chakram|chainsaw|kusarigama/.test(tLow);
      const inferredHeavySword =
        !inferredPole && !inferredAxe && !inferredBlunt && (rawMass >= 2.2 || /greatsword|zweihander|claymore|odachi|chainsaw/.test(tLow));
      const isSym =
        inferredBlunt ||
        inferredSpear ||
        /sword|jian|rapier|dagger|gladius|cinquedea|katar|frost-axe|halberd|trident|double-glaive|chakram|twin-gold|moon-shadow/.test(tLow);

      spec.category = inferredPole ? 'polearm' : inferredAxe || inferredBlunt ? 'axe' : inferredBlade ? 'blade' : 'sword';
      spec.audioClass = inferredBlunt
        ? 'heavy_blunt'
        : inferredAxe
          ? 'heavy_axe'
          : inferredSpear
            ? 'spear'
            : inferredPole
              ? 'heavy_polearm'
              : inferredHeavySword
                ? 'heavy_sword'
                : inferredBlade
                  ? 'curved_blade'
                  : 'straight_sword';
      spec.symmetricEdge = isSym;
      spec.isRanged = false;
      spec.withShield = !inferredPole && !inferredHeavySword && rawMass < 2.0;
      spec.nameZh = ssSpec.name;
      spec.nameEn = ssSpec.nameEn || ssSpec.id.toUpperCase();
      spec.massKg = rawMass;
      actualBladeLen = THREE.MathUtils.clamp((rawLen - gripMid) * sc, 0.56, 2.08);
      spec.bladeLength = actualBladeLen;
      // v8.5 Weighty-yet-explosive biomechanical scaling across ALL 53 swordsmith weapons!
      const isHeavy = rawMass >= 2.3 || inferredPole || inferredAxe || inferredBlunt || inferredHeavySword;
      spec.inertia = THREE.MathUtils.clamp(Math.pow(rawMass, 0.78) * Math.pow(actualBladeLen, 1.15) * 0.26, 0.24, 1.38);
      spec.maxTorque = THREE.MathUtils.clamp(48 + spec.inertia * 38 + (isHeavy ? 10 : 0), 48, 108);
      spec.brakeMultiplier = isHeavy ? 1.64 : 1.78;
      spec.swingBoost = THREE.MathUtils.clamp(1.26 + Math.min(rawMass, 6.0) * 0.11 + (isHeavy ? 0.10 : 0), 1.26, 1.88);
      spec.followThroughCarry = THREE.MathUtils.clamp(0.11 + spec.inertia * 0.23, 0.11, 0.42);
      spec.cleaveKnockback = THREE.MathUtils.clamp(3.8 + rawMass * 1.65 + (inferredBlunt ? 2.2 : 0), 3.8, 12.5);
      spec.cleaveMultiplier = inferredBlunt
        ? 1.78
        : inferredAxe
          ? 1.74
          : inferredPole
            ? 1.66
            : inferredHeavySword
              ? 1.64
              : THREE.MathUtils.clamp(1.18 + rawMass * 0.14, 1.18, 1.56);
      spec.breakPower = THREE.MathUtils.clamp(1.0 + rawMass * 0.36 + (inferredBlunt || inferredAxe ? 0.45 : 0), 1.0, 2.85);
      spec.armorPiercing = inferredBlunt ? 0.90 : inferredAxe ? 0.86 : inferredSpear ? 0.88 : inferredPole ? 0.76 : inferredHeavySword ? 0.74 : 0.52;
      spec.sweetSpot = inferredPole || inferredAxe || inferredBlunt ? 0.85 : 0.74;
      spec.hitstopBase = THREE.MathUtils.clamp(0.048 + rawMass * 0.011, 0.048, 0.095);
      spec.ringFreqHz = inferredBlunt
        ? 340
        : inferredAxe
          ? 460
          : inferredPole
            ? 530
            : inferredHeavySword
              ? 640
              : inferredSpear
                ? 880
                : inferredBlade
                  ? 1160
                  : 1420;
      spec.displayScale = sc;
    }
  } else if (weaponId === 'fangtian') {
    modelGroup = buildFangtianHalberd(mats);
    // v7.0 ergonomics: choke hand grip 0.42m forward toward twin crescent balance point (no longer unwieldy long!)
    modelGroup.position.y = -0.42;
    actualBladeLen = 1.56;
  } else if (weaponId === 'serpent_spear') {
    modelGroup = buildSerpentSpear(mats);
    modelGroup.position.y = -0.22;
    actualBladeLen = Math.min(actualBladeLen, 1.58);
  } else if (weaponId === 'crossbow') {
    modelGroup = buildHanCrossbow(mats);
  } else {
    modelGroup = buildFangtianHalberd(mats);
  }

  root.add(modelGroup);

  // V9.0 Physically-attached surface blood controller (replaces legacy floating red BoxGeometry strip; -1 DC!)
  const bloodCtrl = new WeaponBloodController(root, modelGroup, spec, actualBladeLen, {
    swordsmithId: ssId ?? null,
    lightweight: Boolean(opts?.lightweightBlood),
    seedSalt: opts?.seedSalt,
  });

  const bladeBaseMarker = new THREE.Object3D();
  bladeBaseMarker.position.set(0, spec.category === 'polearm' ? actualBladeLen * 0.48 : 0.12, 0);
  root.add(bladeBaseMarker);

  const bladeTipMarker = new THREE.Object3D();
  bladeTipMarker.position.set(0, actualBladeLen, 0);
  root.add(bladeTipMarker);

  const sweetSpotMarker = new THREE.Object3D();
  sweetSpotMarker.position.set(0, actualBladeLen * spec.sweetSpot, 0);
  root.add(sweetSpotMarker);

  const shieldGroup = spec.withShield ? buildHanWarShield(mats, opts?.shieldColor ?? '#244b3c') : null;

  return {
    root,
    bladeBaseMarker,
    bladeTipMarker,
    sweetSpotMarker,
    spec,
    swordsmithRef,
    shieldGroup,
    bloodCtrl,
    setBloodLevel(level: number) {
      bloodCtrl.setBloodLevel(level);
    },
    registerBloodHit(intensity, hitOpts) {
      bloodCtrl.registerHit(intensity, hitOpts);
    },
    flingBlood(strength = 0.72) {
      return bloodCtrl.flingOff(strength);
    },
    resetBlood() {
      bloodCtrl.reset();
    },
    getBloodStats() {
      return bloodCtrl.getStats();
    },
    update(t: number, dt: number, swingSpeed: number, onEmitBloodDrop?: (ev: WeaponBloodDropEvent) => void) {
      if (swordsmithRef) {
        swordsmithRef.update(t, dt, THREE.MathUtils.clamp(swingSpeed / 12, 0, 1));
      }
      bloodCtrl.update(dt, swingSpeed, onEmitBloodDrop);
    },
    dispose() {
      const disposed = new Set<THREE.BufferGeometry>();
      const sweepGeos = (grp: THREE.Object3D | null) => {
        if (!grp) return;
        grp.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const g = (obj as THREE.Mesh).geometry;
            if (g && !disposed.has(g)) {
              disposed.add(g);
              g.dispose();
            }
          }
        });
      };
      bloodCtrl.dispose();
      if (swordsmithRef) {
        swordsmithRef.dispose();
      } else {
        // Free procedural Han weapon geometries (shared TKMaterialBank materials stay alive!)
        sweepGeos(root);
      }
      sweepGeos(shieldGroup);
    },
  };
}
