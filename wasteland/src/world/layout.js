// World layout: sites, roads, biomes, deterministic site content generation.
// Coordinates: X east, Z south. World spans [-1000, 1000] on both axes.
import { RNG, clamp, lerp, smoothstep, dist2, fbm2, ridge2 } from '../core/rng.js';
export { dist2 };

export const WORLD = {
  size: 2000, half: 1000,
  cell: 100,
  viewCells: 5,
  waterLevel: 4.6,
  dayLength: 1440, // real seconds per 24h game day
  startHour: 7.5,
};

export const SITES = [
  { id: 'jamestown', name: '汇合镇', en: 'Jamestown', x: 120, z: -80, r: 150, flatten: 0.8, type: 'town', icon: 'town',
    desc: '国道七号穿过的小镇。百货、修理厂、教堂、一排排居民楼。活人走了，死人还在。' },
  { id: 'base', name: '松林营地', en: 'Pinewood Camp', x: -180, z: 330, r: 55, flatten: 1, type: 'base', icon: 'base',
    desc: '你在瘟疫爆发的第41天醒来时，身边只有这圈还没烂透的木墙。这里是你的。' },
  { id: 'hospital', name: '圣玛丽医院', en: 'St. Mary Hospital', x: 340, z: -180, r: 100, flatten: 0.9, type: 'hospital', icon: 'hospital',
    desc: '疫情初期被军队封锁的医院。药品还有，走廊里也还有别的东西。' },
  { id: 'police', name: '第九区派出所', en: 'Precinct 9', x: 46, z: -20, r: 46, flatten: 1, type: 'police', icon: 'police',
    desc: '警用武器柜、案情档案、一间被反锁的审讯室。锁后面有人在墙上写满了字。' },
  { id: 'gas', name: '老杰克加油站', en: "Old Jack's Gas", x: -120, z: -360, r: 46, flatten: 1, type: 'service', icon: 'fuel',
    desc: '油泵还能出油，便利店还能进人。老板的猎枪还挂在柜台后面。' },
  { id: 'farm', name: '霍华德农场', en: 'Howard Farm', x: -450, z: -130, r: 130, flatten: 0.85, type: 'farm', icon: 'farm',
    desc: '谷仓、青贮塔和一排苹果树。瘟疫前这里姓霍华德，现在姓饥饿。' },
  { id: 'checkpoint', name: '国民警卫队检查站', en: 'NG Checkpoint', x: 560, z: 70, r: 90, flatten: 0.9, type: 'checkpoint', icon: 'military',
    desc: '铁马、沙袋、烧毁的装甲车。军队最后一道防线撤走时，把最好的东西留在了弹坑里。' },
  { id: 'depot', name: '南岭物流园', en: 'Nanling Depot', x: 70, z: 270, r: 110, flatten: 0.9, type: 'industrial', icon: 'warehouse',
    desc: '仓库、集装箱和货运月台。一个班的拾荒者曾在此驻扎，后来只剩轮胎印。' },
  { id: 'church', name: '圣心教堂', en: 'Sacred Heart', x: 200, z: 150, r: 50, flatten: 1, type: 'church', icon: 'church',
    desc: '钟楼能看见半个山谷。地窖里堆着不肯走的人的行李。' },
  { id: 'suburb', name: '松树街', en: 'Pine Street', x: -520, z: 270, r: 120, flatten: 0.8, type: 'suburb', icon: 'house',
    desc: '中产社区，每一栋房子都曾经有过钥匙。现在门都开着。' },
  { id: 'raider', name: '拾荒者营地', en: 'Scrapper Camp', x: -40, z: 500, r: 70, flatten: 0.95, type: 'raider', icon: 'skull',
    desc: '他们把活人叫“两脚羊”。围着火堆的黑话传得很远。' },
  { id: 'radio', name: '白桦山中继站', en: 'Birch Ridge Relay', x: 660, z: 430, r: 70, flatten: 0.9, type: 'landmark', icon: 'radio',
    desc: '山顶的中继塔断断续续地播放着一段录音。那是你在这世上听过的，最像人话的声音。' },
  { id: 'watertower', name: '老水塔', en: 'Old Water Tower', x: -330, z: 60, r: 40, flatten: 1, type: 'landmark', icon: 'water',
    desc: '锈成一朵铁花的储水塔，底下是几间守塔人的铁皮屋。' },
  { id: 'dam', name: '溃坝电站', en: 'Broken Dam', x: -560, z: -589, r: 110, flatten: 0.85, type: 'landmark', icon: 'dam',
    desc: '半边坝体塌进河床。发电机还能转，只要有人敢在淹死鬼中间拧螺丝。' },
  { id: 'lake', name: '灰水湖', en: 'Greywater Lake', x: -720, z: 430, r: 230, flatten: 0.2, type: 'lake', icon: 'lake',
    desc: '湖水冷得像另一种死亡。岸上有船，船上有钓竿，钓竿上挂着谁的手。' },
  { id: 'quarry', name: '东岭采石场', en: 'East Ridge Quarry', x: 740, z: -360, r: 160, flatten: 0.7, type: 'quarry', icon: 'rock',
    desc: '碎石机、矿车和一条通往山腹的隧道。里面黑得让人想起棺材。' },
  { id: 'motel', name: '日落汽车旅馆', en: 'Sunset Motel', x: 430, z: 60, r: 60, flatten: 1, type: 'motel', icon: 'motel',
    desc: '12号房的门缝里还夹着房卡。走廊地毯吸饱了某人的血。' },
  { id: 'school', name: '希望小学', en: 'Hope Elementary', x: -240, z: -300, r: 65, flatten: 1, type: 'school', icon: 'school',
    desc: '黑板上还留着半行字："如果爸爸妈妈没来接——"。' },
  { id: 'camp2', name: '难民帐篷城', en: 'Refugee Tents', x: 290, z: -40, r: 60, flatten: 1, type: 'refugee', icon: 'tent',
    desc: '二百顶帐篷，二十九个坟。留下的人靠雨水和信仰活着。' },
  { id: 'ruin', name: '杏花村废墟', en: 'Apricot Ruins', x: -640, z: 40, r: 80, flatten: 0.7, type: 'ruin', icon: 'ruin',
    desc: '烧塌的村庄。焦土里长出了新的草，比人活得有耐心。' },
];

export const SITE_BY_ID = Object.fromEntries(SITES.map(s => [s.id, s]));

export function siteAt(x, z) {
  let best = null, bd = Infinity;
  for (const s of SITES) {
    const d = dist2(x, z, s.x, s.z);
    if (d < s.r && d < bd) { best = s; bd = d; }
  }
  return best;
}

export function regionName(x, z) {
  const s = siteAt(x, z);
  if (s) return s.name;
  const wet = fbm2(x * 0.0022, z * 0.0022, { seed: 5, octaves: 3 });
  if (z < -430) return '北岸湿地';
  if (x > 600) return '东岭';
  if (x < -650) return '灰水湖西岸';
  if (z > 420) return '南林';
  return wet > 0.6 ? '白桦林' : '七号国道荒地';
}

// ---------------------------------------------------------------------------
// Roads (polylines; width in meters)
// ---------------------------------------------------------------------------
export const ROADS = [
  { id: 'hwy7', width: 9, name: '七号国道', pts: [[-1000, -40], [-760, -90], [-520, -120], [-300, -160], [-80, -120], [120, -80], [340, -30], [560, 20], [780, 40], [1000, 50]] },
  { id: 'sp-hospital', width: 6, pts: [[120, -80], [230, -120], [300, -150], [340, -180]] },
  { id: 'sp-gas', width: 6, pts: [[-120, -122], [-120, -240], [-120, -360]] },
  { id: 'sp-farm', width: 5, pts: [[-450, -118], [-450, -130]] },
  { id: 'sp-depot', width: 7, pts: [[68, -104], [64, 60], [70, 270]] },
  { id: 'sp-church', width: 5, pts: [[67, 130], [130, 142], [200, 150]] },
  { id: 'sp-base', width: 5, pts: [[70, 270], [-40, 300], [-120, 320], [-180, 330]] },
  { id: 'sp-check', width: 6, pts: [[560, 36], [540, 90], [560, 70]] },
  { id: 'sp-raider', width: 4, pts: [[70, 270], [-20, 380], [-40, 500]] },
  { id: 'sp-radio', width: 5, pts: [[780, 40], [720, 220], [680, 340], [660, 430]] },
  { id: 'sp-suburb', width: 6, pts: [[-300, -160], [-390, 30], [-470, 160], [-520, 270]] },
  { id: 'sp-lake', width: 5, pts: [[-760, -90], [-790, 120], [-760, 300], [-720, 420]] },
  { id: 'sp-dam', width: 5, pts: [[-760, -90], [-700, -300], [-620, -470], [-560, -575]] },
  { id: 'sp-school', width: 5, pts: [[-300, -160], [-260, -240], [-240, -300]] },
  { id: 'sp-quarry', width: 6, pts: [[780, 40], [820, -150], [760, -300], [740, -360]] },
  { id: 'sp-camp2', width: 5, pts: [[120, -80], [220, -60], [290, -40]] },
  { id: 'sp-motel', width: 5, pts: [[340, -30], [400, 18], [430, 60]] },
];

// Segment list for fast nearest-road queries
const ROAD_SEGS = [];
for (const r of ROADS) {
  for (let i = 0; i < r.pts.length - 1; i++) {
    ROAD_SEGS.push({ road: r.id, w: r.width, ax: r.pts[i][0], az: r.pts[i][1], bx: r.pts[i + 1][0], bz: r.pts[i + 1][1] });
  }
}

export function nearestRoad(x, z) {
  let bd = Infinity, seg = null, t = 0;
  for (const s of ROAD_SEGS) {
    const abx = s.bx - s.ax, abz = s.bz - s.az;
    const len2 = abx * abx + abz * abz || 1;
    let tt = ((x - s.ax) * abx + (z - s.az) * abz) / len2;
    tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
    const px = s.ax + abx * tt, pz = s.az + abz * tt;
    const d = dist2(x, z, px, pz);
    if (d < bd) { bd = d; seg = s; t = tt; }
  }
  return { dist: bd, seg, t };
}

export function roadDistance(x, z) { return nearestRoad(x, z).dist; }

// ---------------------------------------------------------------------------
// Terrain height field (shared by meshes, physics, placement)
// ---------------------------------------------------------------------------
const riverZ = (x) => -560 + 85 * Math.sin(x * 0.0038 + 1.15) + 26 * Math.sin(x * 0.011 + 0.4);

function baseHeight(x, z) {
  let h = 13.5;
  h += fbm2(x * 0.0016, z * 0.0016, { seed: 101, octaves: 5 }) * 25;
  h += fbm2(x * 0.008, z * 0.008, { seed: 55, octaves: 3 }) * 3.2;
  h += fbm2(x * 0.035, z * 0.035, { seed: 77, octaves: 2 }) * 0.9;
  // eastern + northern ridges (distant scenery, kept well outside the playable bowl)
  const east = smoothstep(620, 980, x);
  if (east > 0) h += east * ridge2(x * 0.0035, z * 0.0035, { seed: 21, octaves: 4 }) * 46;
  const north = smoothstep(680, 980, -z);
  if (north > 0) h += north * ridge2(x * 0.0028 + 5, z * 0.0028, { seed: 31, octaves: 4 }) * 38;
  // quarry pit
  const qd = dist2(x, z, 760, -380);
  if (qd < 190) h -= (1 - smoothstep(60, 190, qd)) * 26;
  // world-edge lift: a low soft rim, it only ever reads as haze-thickened hills
  const edge = Math.max(Math.abs(x), Math.abs(z));
  h += smoothstep(880, 1000, edge) * (16 + fbm2(x * 0.01, z * 0.01, { seed: 9, octaves: 3 }) * 20);
  // river carve
  const rz = riverZ(x);
  const rd = Math.abs(z - rz);
  if (x > -980 && rd < 120) {
    const carve = Math.pow(1 - smoothstep(0, 120, rd), 1.6) * 30;
    h -= carve;
  }
  // lake basin
  const ld = dist2(x, z, -720, 430);
  if (ld < 300) h -= (1 - smoothstep(90, 300, ld)) * 24;
  return h;
}

// flatten spots (computed once)
const FLATS = [];
for (const s of SITES) {
  if (s.type === 'lake' || s.type === 'quarry') continue;
  const base = baseHeight(s.x, s.z);
  FLATS.push({ x: s.x, z: s.z, r: s.r, strength: s.flatten, h: base });
}
// landing strips / clearings
FLATS.push({ x: 60, z: -500, r: 90, strength: 0.5, h: baseHeight(60, -500) });

export function terrainHeight(x, z) {
  let h = baseHeight(x, z);
  for (const f of FLATS) {
    const d = dist2(x, z, f.x, f.z);
    if (d < f.r * 2.4) {
      const w = (1 - smoothstep(f.r * 0.75, f.r * 2.4, d)) * f.strength;
      h = lerp(h, f.h, w);
    }
  }
  return h;
}

export function terrainNormal(x, z, eps = 1.2) {
  const hL = terrainHeight(x - eps, z), hR = terrainHeight(x + eps, z);
  const hD = terrainHeight(x, z - eps), hU = terrainHeight(x, z + eps);
  const nx = hL - hR, nz = hD - hU, ny = 2 * eps;
  const l = Math.hypot(nx, ny, nz);
  return { x: nx / l, y: ny / l, z: nz / l };
}

export function slopeAt(x, z) { return 1 - terrainNormal(x, z).y; }

export function isWater(x, z) { return terrainHeight(x, z) < WORLD.waterLevel + 0.35; }

// ---------------------------------------------------------------------------
// Deterministic site lot generation (building placements, streets)
// ---------------------------------------------------------------------------
export const BUILDINGS = []; // {site, x,z,rot,w,d,h,kind, style, name, seed}
export const STREETS = [];   // local street strips to draw as gravel/asphalt
export const FIXTURES = [];  // static hand-placed objects (water tower, radio mast...)
export const NPC_ANCHORS = []; // named NPC spawn anchors
export const ZONES = [];       // named interior zones for quests

function addB(site, kind, x, z, rot, w, d, h, style, name) {
  BUILDINGS.push({ site, kind, x, z, rot, w, d, h, style, name });
}

function randBuilding(rng, site, kind, x, z, rot, w, d, h) {
  const styles = {
    town: ['plaster', 'plasterBlue', 'plasterRose', 'brick', 'wood'],
    suburb: ['wood', 'plaster', 'brick'],
    farm: ['wood', 'woodDark'],
    industrial: ['corrugated', 'concrete'],
    checkpoint: ['concrete', 'corrugated'],
    refugee: ['corrugated', 'wood'],
    default: ['concrete', 'plaster'],
  };
  const style = rng.pick(styles[site.type] || styles.default);
  addB(site, kind, x, z, rot, w, d, h, style, null);
}

function gridLots(site, rng, { blockW = 44, blockD = 36, streetW = 9, cols = 3, rows = 2, kinds = ['house', 'shop'], kindWeights = null, density = 0.82, avoidCenter = 0 } = {}) {
  const startX = -(cols * (blockW + streetW)) / 2 + blockW / 2;
  const startZ = -(rows * (blockD + streetW)) / 2 + blockD / 2;
  const pitchX = blockW + streetW, pitchZ = blockD + streetW;
  const spanX = cols * pitchX + streetW;
  const spanZ = rows * pitchZ + streetW;

  // Full street lattice: a run of asphalt after every block, plus the return
  // streets at both ends. Previously only the first column/row emitted a
  // street, so towns had a single road at the edge and read as scattered sheds.
  for (let c = 0; c <= cols; c++) {
    const lx = startX - pitchX / 2 + c * pitchX;
    STREETS.push({ site: site.id, x: site.x + lx, z: site.z, w: streetW, d: spanZ, rot: 0, main: c === 0 });
  }
  for (let r = 0; r <= rows; r++) {
    const lz = startZ - pitchZ / 2 + r * pitchZ;
    STREETS.push({ site: site.id, x: site.x, z: site.z + lz, w: spanX, d: streetW, rot: Math.PI / 2, main: r === 0 });
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lx = startX + c * pitchX;
      const lz = startZ + r * pitchZ;
      if (avoidCenter && Math.abs(lx) < avoidCenter && Math.abs(lz) < avoidCenter) continue;
      if (!rng.chance(density)) continue;
      const kind = kindWeights ? rng.pickWeighted(kindWeights) : rng.pick(kinds);
      const w = rng.range(9, Math.min(blockW - 4, 17));
      const d = rng.range(8, Math.min(blockD - 4, 14));
      const floors = kind === 'apartment' ? rng.int(2, 4) : kind === 'shop' ? rng.int(1, 2) : 1;
      const h = kind === 'warehouse' ? rng.range(6, 9) : floors * 3.1 + 0.6;
      // lots sit back from the kerb, not dead centre
      const offX = rng.range(-1.4, 1.4), offZ = rng.range(-1.2, 1.2);
      randBuilding(rng, site, kind, site.x + lx + offX, site.z + lz + offZ, rng.range(-0.06, 0.06), w, d, h);
    }
  }
}

function perimeterFence(site, rng, count, radius, gapAngle) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    if (gapAngle !== undefined && Math.abs(((a - gapAngle + Math.PI) % (Math.PI * 2)) - Math.PI) < 0.34) continue;
    FIXTURES.push({ kind: 'barricade', x: site.x + Math.cos(a) * radius, z: site.z + Math.sin(a) * radius, rot: -a + Math.PI / 2, seed: rng.int(0, 9999) });
  }
}

export function generateLayout() {
  const R = (id, seed) => new RNG((seed || 1) + id.length * 7919);

  // ---- Jamestown ----
  {
    const s = SITE_BY_ID.jamestown, rng = R(s.id, 12);
    gridLots(s, rng, { blockW: 50, blockD: 42, streetW: 10, cols: 4, rows: 3, kindWeights: [['house', 3], ['shop', 3], ['apartment', 2], ['warehouse', 1], ['garage', 1]], density: 0.8 });
    // main street shops
    addB(s, 'diner', s.x - 26, s.z - 26, 0, 14, 11, 4.4, 'plasterRose', '贝拉餐车');
    addB(s, 'shop', s.x + 30, s.z - 24, 0, 13, 10, 4.2, 'brick', '镇民五金行');
    addB(s, 'garage', s.x + 4, s.z + 46, Math.PI, 16, 12, 5.2, 'corrugated', '卡尔修车铺');
    FIXTURES.push({ kind: 'busstop', x: s.x - 8, z: s.z - 30, rot: 0 });
    FIXTURES.push({ kind: 'waterpump', x: s.x + 18, z: s.z + 18, rot: 0.4 });
    FIXTURES.push({ kind: 'billboard', x: s.x - 96, z: s.z - 46, rot: 0.1 });
    // Street furniture: this is the layer that makes a town read as a place
    // people lived in, and it was completely missing.
    for (let i = 0; i < 7; i++) {
      const t = (i - 3) * 15;
      FIXTURES.push({ kind: 'streetlamp', x: s.x + t + rng.range(-2, 2), z: s.z + rng.range(-4, 4), rot: rng.range(-0.2, 0.2) });
    }
    for (let i = 0; i < 6; i++) {
      const t = (i - 2.5) * 18;
      FIXTURES.push({ kind: 'utilitypole', x: s.x + 44 + rng.range(-2, 2), z: s.z + t + rng.range(-3, 3), rot: rng.range(-0.15, 0.15) });
      FIXTURES.push({ kind: 'utilitypole', x: s.x - 44 + rng.range(-2, 2), z: s.z + t + 7 + rng.range(-3, 3), rot: rng.range(-0.15, 0.15) });
    }
    for (let i = 0; i < 10; i++) {
      const a = rng.next() * Math.PI * 2, rr = rng.range(20, 95);
      FIXTURES.push({ kind: 'debris', x: s.x + Math.cos(a) * rr, z: s.z + Math.sin(a) * rr, rot: rng.next() * 6.28, seed: rng.int(1, 9999) });
    }
    for (let i = 0; i < 5; i++) {
      const a = rng.next() * Math.PI * 2, rr = rng.range(28, 80);
      FIXTURES.push({ kind: 'trashpiles', x: s.x + Math.cos(a) * rr, z: s.z + Math.sin(a) * rr, rot: rng.next() * 6.28, seed: rng.int(1, 9999) });
    }
    FIXTURES.push({ kind: 'carwreck', x: s.x - 14, z: s.z + 26, rot: 0.9 });
    FIXTURES.push({ kind: 'carwreck', x: s.x + 22, z: s.z - 40, rot: 2.3 });
    FIXTURES.push({ kind: 'carwreck', x: s.x - 38, z: s.z - 12, rot: 4.1 });
    FIXTURES.push({ kind: 'dumpster', x: s.x + 12, z: s.z - 8, rot: 0.2 });
    ZONES.push({ id: 'diner', name: '贝拉餐车', x: s.x - 26, z: s.z - 26, r: 12 });
  }
  // ---- player base ----
  {
    const s = SITE_BY_ID.base, rng = R(s.id, 55);
    FIXTURES.push({ kind: 'basecamp', x: s.x, z: s.z, rot: 0.2 });
    // The camp interior. Without these the palisade enclosed a bare field.
    FIXTURES.push({ kind: 'watchPlatform', x: s.x - 14, z: s.z - 16, rot: 0.3, h: 4.6 });
    FIXTURES.push({ kind: 'watchPlatform', x: s.x + 13, z: s.z + 17, rot: -1.1, h: 4.0 });
    FIXTURES.push({ kind: 'shackHut', x: s.x - 16, z: s.z + 8, rot: 1.15, w: 3.8, d: 3.0, h: 2.6 });
    FIXTURES.push({ kind: 'shackHut', x: s.x + 15, z: s.z - 7, rot: -0.85, w: 3.2, d: 2.7, h: 2.4 });
    FIXTURES.push({ kind: 'shackHut', x: s.x - 5, z: s.z + 19, rot: 0.25, w: 4.4, d: 3.2, h: 2.8 });
    FIXTURES.push({ kind: 'vegPatch', x: s.x + 14, z: s.z + 3, rot: 0.15, w: 6.0, d: 4.4 });
    FIXTURES.push({ kind: 'vegPatch', x: s.x - 13, z: s.z - 4, rot: -0.1, w: 4.6, d: 3.6 });
    FIXTURES.push({ kind: 'animalPen', x: s.x + 6, z: s.z + 15, rot: 0.5, w: 4.8, d: 3.6 });
    FIXTURES.push({ kind: 'animalPen', x: s.x - 9, z: s.z - 14, rot: -0.4, w: 4.2, d: 3.2 });
    // camp clutter: tents, a truck under repair, laundry, crates
    FIXTURES.push({ kind: 'tent', x: s.x + 8, z: s.z - 17, rot: 0.9, scale: 1.25 });
    FIXTURES.push({ kind: 'tent', x: s.x - 3, z: s.z - 20, rot: 2.1, scale: 1.1 });
    FIXTURES.push({ kind: 'tent', x: s.x + 19, z: s.z + 9, rot: 1.7, scale: 1.0 });
    FIXTURES.push({ kind: 'truck', x: s.x + 2, z: s.z + 9, rot: 0.9 });
    FIXTURES.push({ kind: 'carwreck', x: s.x - 19, z: s.z - 8, rot: 2.4 });
    FIXTURES.push({ kind: 'sandbags', x: s.x + 1, z: s.z - 11, rot: 0.2 });
    FIXTURES.push({ kind: 'sandbags', x: s.x - 6, z: s.z + 11, rot: 1.5 });
    for (let i = 0; i < 8; i++) {
      const a = rng.next() * Math.PI * 2, rr = rng.range(5, 21);
      FIXTURES.push({ kind: 'trashpiles', x: s.x + Math.cos(a) * rr, z: s.z + Math.sin(a) * rr, rot: rng.next() * 6.28, seed: rng.int(1, 9999) });
    }
    for (let i = 0; i < 6; i++) {
      const a = rng.next() * Math.PI * 2, rr = rng.range(4, 19);
      FIXTURES.push({ kind: 'debris', x: s.x + Math.cos(a) * rr, z: s.z + Math.sin(a) * rr, rot: rng.next() * 6.28, seed: rng.int(1, 9999) });
    }
    // line of drying laundry on poles
    for (let i = 0; i < 5; i++) {
      const px = s.x - 11 + i * 5.4;
      FIXTURES.push({ kind: 'utilitypole', x: px, z: s.z + 23, rot: 0 });
    }
    // mid-ring clutter, so the eye never crosses an empty band between the
    // campfire (centre) and the huts (r ~ 15-19)
    FIXTURES.push({ kind: 'sandbags', x: s.x - 8, z: s.z + 2, rot: 0.05 });
    FIXTURES.push({ kind: 'sandbags', x: s.x + 7.5, z: s.z - 3, rot: 1.45 });
    FIXTURES.push({ kind: 'sandbags', x: s.x - 2.5, z: s.z - 7.5, rot: 2.6 });
    FIXTURES.push({ kind: 'trashpiles', x: s.x + 3.5, z: s.z + 6.5, rot: 0.8, seed: 3311 });
    FIXTURES.push({ kind: 'trashpiles', x: s.x - 12, z: s.z + 13, rot: 2.2, seed: 7742 });
    FIXTURES.push({ kind: 'debris', x: s.x + 10, z: s.z + 9, rot: 1.1, seed: 5501 });
    FIXTURES.push({ kind: 'debris', x: s.x - 7, z: s.z - 8, rot: 3.4, seed: 2218 });
    FIXTURES.push({ kind: 'debris', x: s.x + 12, z: s.z - 12, rot: 0.4, seed: 9917 });
    FIXTURES.push({ kind: 'carwreck', x: s.x + 11, z: s.z + 14, rot: -0.6 });
    // checkpoint flanking the inside of the gate approach (the palisade is
    // r = 26 and the gate faces +X, so these sit at r ~ 17 with the lane clear)
    FIXTURES.push({ kind: 'barricade', x: s.x + 17.5, z: s.z - 4.2, rot: 0.22 });
    FIXTURES.push({ kind: 'barricade', x: s.x + 17.5, z: s.z + 5.0, rot: -0.18 });
    FIXTURES.push({ kind: 'dumpster', x: s.x - 9.5, z: s.z + 5.5, rot: 0.9 });
    FIXTURES.push({ kind: 'scrap', x: s.x + 5.5, z: s.z + 2.5, rot: 0.5, seed: 111 });
    FIXTURES.push({ kind: 'haybales', x: s.x + 9.5, z: s.z - 5.5, rot: 1.3 });
    FIXTURES.push({ kind: 'antibiotics', x: s.x - 4.5, z: s.z + 6.0, rot: 0.7 });
    FIXTURES.push({ kind: 'haybales', x: s.x - 16.5, z: s.z + 15, rot: 0.2 });
    // ground litter: the interior of a lived-in camp is never swept clean.
    // Fitted inside r < 22 so they never poke through the palisade.
    for (let i = 0; i < 18; i++) {
      const a = rng.next() * Math.PI * 2;
      const rr = Math.sqrt(rng.next()) * 21.5;
      FIXTURES.push({
        kind: 'debris',
        x: s.x + Math.cos(a) * rr,
        z: s.z + Math.sin(a) * rr,
        rot: rng.next() * 6.283,
        seed: rng.int(1, 99999),
      });
    }
    for (let i = 0; i < 6; i++) {
      const a = rng.next() * Math.PI * 2;
      const rr = Math.sqrt(rng.next()) * 20;
      FIXTURES.push({
        kind: 'trashpiles',
        x: s.x + Math.cos(a) * rr,
        z: s.z + Math.sin(a) * rr,
        rot: rng.next() * 6.283,
        seed: rng.int(1, 99999),
      });
    }
    ZONES.push({ id: 'base', name: s.name, x: s.x, z: s.z, r: 55 });
    NPC_ANCHORS.push({ base: true, id: 'shen', x: s.x + 8, z: s.z + 4, rot: 2.2 });
    NPC_ANCHORS.push({ base: true, id: 'liangzi', x: s.x - 10, z: s.z + 12, rot: 1.1 });
    NPC_ANCHORS.push({ base: true, id: 'zhou', x: s.x + 16, z: s.z - 10, rot: -1.4 });
    NPC_ANCHORS.push({ base: true, id: 'xiaoyu', x: s.x - 4, z: s.z - 14, rot: 0.3 });
    NPC_ANCHORS.push({ base: true, id: 'gu', x: s.x - 14, z: s.z - 4, rot: 2.8 });
  }
  // ---- hospital ----
  {
    const s = SITE_BY_ID.hospital, rng = R(s.id, 3);
    addB(s, 'hospital', s.x, s.z, 0, 44, 26, 12, 'concrete', '圣玛丽医院');
    addB(s, 'clinic', s.x + 34, s.z + 24, 0.3, 16, 12, 5, 'concreteRed', '急诊附楼');
    FIXTURES.push({ kind: 'ambulance', x: s.x - 10, z: s.z + 26, rot: 0.4 });
    FIXTURES.push({ kind: 'ambulance', x: s.x + 30, z: s.z + 12, rot: -0.9 });
    FIXTURES.push({ kind: 'tent', x: s.x - 34, z: s.z + 14, rot: 0.7, scale: 1.6 });
    ZONES.push({ id: 'hospital', name: '圣玛丽医院', x: s.x, z: s.z, r: 40 });
    perimeterFence(s, rng, 20, 62, 0.2);
  }
  // ---- police ----
  {
    const s = SITE_BY_ID.police;
    addB(s, 'police', s.x, s.z, 0.12, 26, 18, 5.6, 'brick', '第九区派出所');
    FIXTURES.push({ kind: 'policecar', x: s.x - 20, z: s.z + 16, rot: 0.5 });
    FIXTURES.push({ kind: 'barricade', x: s.x + 14, z: s.z + 22, rot: 0.2, seed: 44 });
    FIXTURES.push({ kind: 'barricade', x: s.x + 18, z: s.z + 20, rot: 0.6, seed: 45 });
    ZONES.push({ id: 'police', name: '第九区派出所', x: s.x, z: s.z, r: 30 });
  }
  // ---- gas station ----
  {
    const s = SITE_BY_ID.gas;
    addB(s, 'gasstation', s.x, s.z, 0, 20, 12, 4.2, 'concrete', '老杰克加油站');
    FIXTURES.push({ kind: 'fuelpumps', x: s.x - 2, z: s.z + 14, rot: 0 });
    FIXTURES.push({ kind: 'carwreck', x: s.x + 14, z: s.z + 18, rot: 0.7 });
    FIXTURES.push({ kind: 'carwreck', x: s.x - 18, z: s.z + 20, rot: 2.2 });
    FIXTURES.push({ kind: 'billboard', x: s.x - 30, z: s.z - 8, rot: 0.5, text: 'GAS · 2.9' });
    ZONES.push({ id: 'gas', name: '老杰克加油站', x: s.x, z: s.z, r: 36 });
  }
  // ---- farm ----
  {
    const s = SITE_BY_ID.farm, rng = R(s.id, 5);
    addB(s, 'farmhouse', s.x + 20, s.z + 10, 0.2, 18, 14, 5.4, 'wood', '霍华德农舍');
    addB(s, 'barn', s.x - 34, s.z + 20, -0.15, 26, 18, 10, 'woodDark', '谷仓');
    FIXTURES.push({ kind: 'silo', x: s.x - 54, z: s.z - 6, rot: 0 });
    FIXTURES.push({ kind: 'windmill', x: s.x + 44, z: s.z - 30, rot: 0 });
    FIXTURES.push({ kind: 'tractor', x: s.x + 4, z: s.z + 34, rot: 0.7 });
    FIXTURES.push({ kind: 'haybales', x: s.x - 6, z: s.z - 18, rot: 0.2 });
    FIXTURES.push({ kind: 'fenceLine', x: s.x + 2, z: s.z + 48, rot: 0.04, len: 118, seed: 7 });
    ZONES.push({ id: 'farm', name: '霍华德农场', x: s.x, z: s.z, r: 70 });
    perimeterFence(s, rng, 8, 82, 1.2);
  }
  // ---- checkpoint ----
  {
    const s = SITE_BY_ID.checkpoint, rng = R(s.id, 8);
    addB(s, 'guardpost', s.x, s.z, 0.1, 30, 16, 4.4, 'concrete', '检查站指挥部');
    FIXTURES.push({ kind: 'apc', x: s.x - 22, z: s.z + 26, rot: 0.5 });
    FIXTURES.push({ kind: 'tanktrap', x: s.x + 16, z: s.z + 20, rot: 0 });
    FIXTURES.push({ kind: 'tanktrap', x: s.x + 22, z: s.z + 26, rot: 0.3 });
    FIXTURES.push({ kind: 'sandbags', x: s.x - 6, z: s.z + 30, rot: 0 });
    FIXTURES.push({ kind: 'sandbags', x: s.x + 8, z: s.z + 34, rot: 0.2 });
    FIXTURES.push({ kind: 'watchtower', x: s.x + 30, z: s.z - 6, rot: 0.5 });
    perimeterFence(s, rng, 16, 70, 0.6);
    ZONES.push({ id: 'checkpoint', name: '检查站', x: s.x, z: s.z, r: 50 });
  }
  // ---- depot ----
  {
    const s = SITE_BY_ID.depot, rng = R(s.id, 9);
    addB(s, 'warehouse', s.x - 30, s.z, 0.05, 50, 26, 9, 'corrugated', 'A号仓库');
    addB(s, 'warehouse', s.x + 30, s.z + 34, 0.02, 40, 22, 8, 'corrugated', 'B号仓库');
    addB(s, 'office', s.x + 24, s.z - 22, 0.1, 18, 12, 6, 'concrete', '调度室');
    for (let i = 0; i < 9; i++) FIXTURES.push({ kind: 'container', x: s.x - 30 + (i % 3) * 14 + rng.range(-2, 2), z: s.z + 34 + Math.floor(i / 3) * 18 + rng.range(-2, 2), rot: rng.range(-0.15, 0.15), tone: i % 4 });
    FIXTURES.push({ kind: 'forklift', x: s.x + 2, z: s.z + 14, rot: 1.2 });
    FIXTURES.push({ kind: 'truck', x: s.x + 48, z: s.z - 6, rot: 1.5 });
    ZONES.push({ id: 'depot', name: '南岭物流园', x: s.x, z: s.z, r: 70 });
  }
  // ---- church ----
  {
    const s = SITE_BY_ID.church;
    addB(s, 'church', s.x, s.z, 0.08, 16, 26, 9, 'plaster', '圣心教堂');
    FIXTURES.push({ kind: 'graveyard', x: s.x + 26, z: s.z + 2, rot: 0, seed: 71 });
    addB(s, 'shed', s.x - 18, s.z - 14, 0.3, 8, 6, 3.4, 'woodDark', null);
    ZONES.push({ id: 'church', name: '圣心教堂', x: s.x, z: s.z, r: 36 });
  }
  // ---- suburb ----
  {
    const s = SITE_BY_ID.suburb, rng = R(s.id, 10);
    gridLots(s, rng, { blockW: 34, blockD: 30, streetW: 8, cols: 4, rows: 3, kinds: ['house', 'house', 'house', 'duplex'], density: 0.85 });
    FIXTURES.push({ kind: 'playset', x: s.x + 10, z: s.z + 14, rot: 0 });
    FIXTURES.push({ kind: 'mailboxes', x: s.x - 20, z: s.z - 22, rot: 0, seed: 3 });
  }
  // ---- raider camp ----
  {
    const s = SITE_BY_ID.raider, rng = R(s.id, 11);
    addB(s, 'shack', s.x + 14, s.z - 8, 0.4, 10, 8, 3.2, 'corrugated', null);
    addB(s, 'shack', s.x - 18, s.z + 6, -0.7, 9, 7, 3, 'woodDark', null);
    FIXTURES.push({ kind: 'bonfire', x: s.x, z: s.z, rot: 0, scale: 1.2 });
    FIXTURES.push({ kind: 'spikes', x: s.x - 30, z: s.z - 18, rot: 0.3, len: 26 });
    FIXTURES.push({ kind: 'cage', x: s.x + 26, z: s.z + 16, rot: 0.1 });
    FIXTURES.push({ kind: 'skullpoles', x: s.x - 6, z: s.z + 22, rot: 0 });
    FIXTURES.push({ kind: 'carwreck', x: s.x + 2, z: s.z + 26, rot: 1.1 });
    perimeterFence(s, rng, 14, 46, 2.4);
    ZONES.push({ id: 'raider', name: '拾荒者营地', x: s.x, z: s.z, r: 50 });
  }
  // ---- radio relay ----
  {
    const s = SITE_BY_ID.radio;
    FIXTURES.push({ kind: 'radiomast', x: s.x, z: s.z, rot: 0.2 });
    addB(s, 'relaystation', s.x + 18, s.z + 8, -0.2, 12, 9, 4.4, 'concrete', '中继站');
    addB(s, 'shed', s.x - 14, s.z + 12, 0.5, 7, 6, 3.2, 'corrugated', null);
    ZONES.push({ id: 'radio', name: '白桦山中继站', x: s.x, z: s.z, r: 40 });
  }
  // ---- water tower ----
  {
    const s = SITE_BY_ID.watertower;
    FIXTURES.push({ kind: 'watertower', x: s.x, z: s.z, rot: 0, scale: 1 });
    addB(s, 'shed', s.x + 18, s.z + 12, 0.2, 8, 6, 3.4, 'corrugated', null);
    addB(s, 'shed', s.x - 16, s.z + 16, -0.3, 7, 6, 3.2, 'woodDark', null);
    ZONES.push({ id: 'watertower', name: '老水塔', x: s.x, z: s.z, r: 30 });
  }
  // ---- dam ----
  {
    const s = SITE_BY_ID.dam;
    FIXTURES.push({ kind: 'damwall', x: s.x, z: s.z, rot: 0.1, scale: 1 });
    addB(s, 'pumphouse', s.x + 34, s.z - 14, 0.15, 16, 12, 6, 'concrete', '泵房');
    FIXTURES.push({ kind: 'turbine', x: s.x + 20, z: s.z + 2, rot: 0.3 });
    ZONES.push({ id: 'dam', name: '溃坝电站', x: s.x, z: s.z, r: 70 });
  }
  // ---- motel ----
  {
    const s = SITE_BY_ID.motel;
    addB(s, 'motel', s.x, s.z, 0.06, 46, 12, 4.6, 'plasterRose', '日落汽车旅馆');
    FIXTURES.push({ kind: 'pool', x: s.x + 2, z: s.z + 22, rot: 0 });
    FIXTURES.push({ kind: 'vending', x: s.x - 20, z: s.z + 8, rot: 0.1 });
    FIXTURES.push({ kind: 'carwreck', x: s.x + 24, z: s.z + 20, rot: 2.7 });
    ZONES.push({ id: 'motel', name: '日落汽车旅馆', x: s.x, z: s.z, r: 36 });
  }
  // ---- school ----
  {
    const s = SITE_BY_ID.school;
    addB(s, 'school', s.x, s.z, 0.04, 36, 22, 8, 'brick', '希望小学');
    FIXTURES.push({ kind: 'schoolbus', x: s.x - 26, z: s.z + 18, rot: 0.6 });
    FIXTURES.push({ kind: 'playset', x: s.x + 28, z: s.z + 24, rot: 0.2 });
    ZONES.push({ id: 'school', name: '希望小学', x: s.x, z: s.z, r: 40 });
  }
  // ---- refugee tents ----
  {
    const s = SITE_BY_ID.camp2, rng = R(s.id, 15);
    for (let i = 0; i < 16; i++) {
      const a = rng.next() * Math.PI * 2, rr = Math.sqrt(rng.next()) * 46;
      FIXTURES.push({ kind: 'tent', x: s.x + Math.cos(a) * rr, z: s.z + Math.sin(a) * rr, rot: rng.next() * 3, scale: rng.range(0.85, 1.2) });
    }
    FIXTURES.push({ kind: 'bonfire', x: s.x, z: s.z, rot: 0, scale: 0.8 });
    FIXTURES.push({ kind: 'sandbags', x: s.x - 20, z: s.z + 20, rot: 1.2 });
    FIXTURES.push({ kind: 'crosses', x: s.x + 34, z: s.z - 30, rot: 0.3, seed: 5 });
    ZONES.push({ id: 'camp2', name: '难民帐篷城', x: s.x, z: s.z, r: 50 });
  }
  // ---- ruin village ----
  {
    const s = SITE_BY_ID.ruin, rng = R(s.id, 16);
    for (let i = 0; i < 9; i++) {
      const a = rng.next() * Math.PI * 2, rr = 12 + rng.next() * 66;
      addB(s, 'ruin', s.x + Math.cos(a) * rr, s.z + Math.sin(a) * rr, rng.next() * 3, rng.range(9, 16), rng.range(8, 13), rng.range(2.4, 5), rng.pick(['brick', 'plaster', 'woodDark']), null);
    }
    FIXTURES.push({ kind: 'burntcar', x: s.x + 10, z: s.z + 40, rot: 0.4 });
  }
  // ---- quarry structures ----
  {
    const s = SITE_BY_ID.quarry;
    addB(s, 'office', s.x + 10, s.z + 10, 0.3, 18, 12, 5, 'concrete', '采石场办公室');
    FIXTURES.push({ kind: 'conveyor', x: s.x - 20, z: s.z + 20, rot: 0.2 });
    FIXTURES.push({ kind: 'quarrycart', x: s.x - 30, z: s.z + 30, rot: 0.5 });
    ZONES.push({ id: 'quarry', name: '采石场', x: s.x, z: s.z, r: 60 });
  }
  // ---- rural roadside extras ----
  FIXTURES.push({ kind: 'billboard', x: -540, z: -60, rot: 2.8, text: 'EVACUATION → ' });
  FIXTURES.push({ kind: 'billboard', x: 420, z: 8, rot: -0.3, text: 'QUARANTINE ZONE' });
  FIXTURES.push({ kind: 'checkpointGate', x: 120, z: -300, rot: 0.4 });
  FIXTURES.push({ kind: 'downedPole', x: -200, z: -140, rot: 0.9 });
  FIXTURES.push({ kind: 'planeWreck', x: 540, z: -340, rot: 1.2 });

  // NPC world anchors (survivors living outside the base)
  NPC_ANCHORS.push({ id: 'oldchen', x: 300, z: -46, rot: 3.1, site: 'camp2' });     // trader
  NPC_ANCHORS.push({ id: 'sister_an', x: 208, z: 158, rot: 1.4, site: 'church' });   // nun
  NPC_ANCHORS.push({ id: 'hao', x: 56, z: -16, rot: 2.0, site: 'police' });          // ex-cop
  NPC_ANCHORS.push({ id: 'may', x: 342, z: -158, rot: -1.2, site: 'hospital' });     // nurse
  NPC_ANCHORS.push({ id: 'jack', x: -120, z: -344, rot: 0.4, site: 'gas' });         // mechanic
  NPC_ANCHORS.push({ id: 'howard', x: -424, z: -112, rot: 2.6, site: 'farm' });      // farmer
  NPC_ANCHORS.push({ id: 'dawn', x: 660, z: 436, rot: 0.2, site: 'radio' });         // radio voice
  NPC_ANCHORS.push({ id: 'scrapper', x: -42, z: 492, rot: 1.0, site: 'raider', hostile: true });
  NPC_ANCHORS.push({ id: 'scrapper2', x: -18, z: 508, rot: 2.2, site: 'raider', hostile: true });
  NPC_ANCHORS.push({ id: 'frank', x: 430, z: 66, rot: 1.2, site: 'motel' });         // drifter

  return { BUILDINGS, STREETS, FIXTURES, NPC_ANCHORS, ZONES };
}

// ---------------------------------------------------------------------------
// Environment zones for sound / spawn density
// ---------------------------------------------------------------------------
export function zombieDensityAt(x, z) {
  const s = siteAt(x, z);
  let d = 0.22;
  if (s) {
    switch (s.type) {
      case 'town': d = 1.0; break;
      case 'hospital': d = 1.25; break;
      case 'police': d = 0.7; break;
      case 'service': d = 0.65; break;
      case 'farm': d = 0.4; break;
      case 'checkpoint': d = 0.9; break;
      case 'industrial': d = 0.85; break;
      case 'church': d = 0.4; break;
      case 'suburb': d = 0.6; break;
      case 'raider': d = 0.3; break;
      case 'refugee': d = 0.5; break;
      case 'ruin': d = 0.55; break;
      case 'school': d = 0.8; break;
      case 'motel': d = 0.7; break;
      case 'base': d = 0.04; break;
      case 'lake': d = 0.25; break;
      default: d = 0.35;
    }
  }
  return d;
}
