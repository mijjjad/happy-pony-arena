import assert from 'node:assert/strict';
import {
  BATTLE_DEFS,
  FORMATION_DEFS,
  HERO_PROFILES,
  ROLE_DEFS,
  STRATAGEM_DEFS,
  TACTIC_PRESETS,
  troopCounterMult,
} from '../src/data/threeKingdoms.ts';
import { WEAPON_ORDER, WEAPON_SPECS } from '../src/weapons/specs.ts';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeFlankFactor,
  computeFormationOffsets,
  evaluateCommanderAI,
} from '../src/battle/tacticalAI.ts';

console.log('=== THREE KINGDOMS: IRON VOW · Tactical AI & Data Integrity Tests ===\n');

// 1. Verify all 5 historic formations generate exact counts, centered centroids, and geometric properties
for (const fid of Object.keys(FORMATION_DEFS)) {
  const pts = computeFormationOffsets(12, fid);
  assert.equal(pts.length, 12, `Formation ${fid} must output exactly 12 slots`);
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const mz = pts.reduce((a, p) => a + p.z, 0) / pts.length;
  assert.ok(Math.abs(mx) < 1e-6 && Math.abs(mz) < 1e-6, `Formation ${fid} should be centered`);
}

// Wedge (锋矢阵): single leading vanguard tip must sit furthest forward (+Z)
const wedge = computeFormationOffsets(9, 'wedge');
const maxZ = Math.max(...wedge.map((p) => p.z));
const tipPts = wedge.filter((p) => Math.abs(p.z - maxZ) < 1e-4);
assert.equal(tipPts.length, 1, 'Wedge formation must have a single sharp spearhead tip');
assert.ok(Math.abs(tipPts[0].x) < 1e-4, 'Wedge tip must sit on center axis');

// Crane (鹤翼阵): extreme wing soldiers must curve further forward (+Z) than center soldiers in the same rank
const crane = computeFormationOffsets(8, 'crane');
const wingMaxZ = Math.max(crane[0].z, crane[crane.length - 1].z);
const midZ = crane[Math.floor(crane.length / 2)].z;
assert.ok(wingMaxZ > midZ + 0.8, `Crane wings (${wingMaxZ.toFixed(2)}) must curve ahead of center (${midZ.toFixed(2)})`);

// Shieldwall tighter than loose skirmish
const wall = computeFormationOffsets(10, 'shieldwall');
const loose = computeFormationOffsets(10, 'loose');
const span = (arr) => Math.max(...arr.map((p) => p.x)) - Math.min(...arr.map((p) => p.x));
assert.ok(span(wall) < span(loose), 'Shieldwall must be tighter than loose skirmish');
console.log('✓ 5 historic formations geometry verified');

// 2. Flanking & rear backstab angle math
const front = computeFlankFactor(0, 10, 0, 0, 0); // defender faces +Z, attacker at +Z
const flank = computeFlankFactor(10, 0, 0, 0, 0); // attacker at +X (90°)
const rear = computeFlankFactor(0, -10, 0, 0, 0); // attacker directly behind at -Z
assert.equal(front.isFlank, false);
assert.equal(front.dmgMult, 1.0);
assert.equal(flank.isFlank, true);
assert.ok(flank.dmgMult > 1.25);
assert.equal(rear.isRear, true);
assert.ok(rear.dmgMult > flank.dmgMult && rear.moralePenalty > flank.moralePenalty);
console.log('✓ Flanking & rear morale-shock angle math verified');

// 3. Rock-paper-scissors troop counter matrix
assert.ok(troopCounterMult('spear', 'vanguard') > 1.2, 'Halberds must counter heavy vanguard');
assert.ok(troopCounterMult('vanguard', 'shield') > 1.15, 'Heavy vanguard must cleave shields');
assert.ok(troopCounterMult('archer', 'spear') > 1.15, 'Archers must punish unshielded halberds');
assert.ok(troopCounterMult('archer', 'shield') < 0.85, 'Shields must resist archers');
console.log('✓ Troop rock-paper-scissors counter matrix verified');

// 4. High-IQ Enemy Commander AI tactical scenarios
const baseSquad = (overrides) => ({
  id: 0,
  side: 'foe',
  nameZh: '西凉营',
  type: 'shield',
  alive: 12,
  initial: 12,
  x: 0,
  z: -16,
  facing: 0,
  targetX: 0,
  targetZ: -16,
  formation: 'line',
  order: 'advance',
  morale: 85,
  routing: false,
  underArrowFire: 0,
  engagedCount: 0,
  elevation: 0,
  markedTimer: 0,
  ...overrides,
});

// Scenario A: Shield raises 方圆铁壁阵 under arrow fire & vanguard flanks the WEAKER left wing!
const scenA = [
  baseSquad({ id: 0, side: 'foe', type: 'shield', x: 0, z: -18, underArrowFire: 0.9 }),
  baseSquad({ id: 1, side: 'foe', type: 'vanguard', x: 0, z: -20 }),
  baseSquad({ id: 2, side: 'foe', type: 'archer', x: -10, z: -26 }),
  baseSquad({ id: 3, side: 'ally', type: 'shield', x: 14, z: 16, alive: 16 }), // Heavy right wing!
  baseSquad({ id: 4, side: 'ally', type: 'spear', x: 20, z: 18, alive: 14 }),  // Heavy right wing!
  baseSquad({ id: 5, side: 'ally', type: 'archer', x: 0, z: 32, alive: 12 }),  // Exposed rear archers!
];
const planA = evaluateCommanderAI(scenA, 'foe', { x: 0, z: -22 }, 'advance_line', 15);
assert.equal(planA.posture, 'double_envelop', `Expected double_envelop, got ${planA.posture}`);
const shieldDec = planA.decisions.find((d) => d.squadId === 0);
const vanDec = planA.decisions.find((d) => d.squadId === 1);
assert.equal(shieldDec.formation, 'shieldwall', 'Shield infantry under arrow fire must form shieldwall');
assert.ok(vanDec.targetX < -18, `Vanguard should flank weaker WEST wing (< -18), got ${vanDec.targetX}`);
console.log('✓ Commander AI: shieldwall vs arrow fire & weak-wing double envelopment verified');

// Scenario B: Archers kite backward when enemy melee rushes within 13m
const scenB = [
  baseSquad({ id: 0, side: 'foe', type: 'archer', x: 0, z: -12 }),
  baseSquad({ id: 1, side: 'ally', type: 'vanguard', x: 0, z: -4 }), // 8m away!
];
const planB = evaluateCommanderAI(scenB, 'foe', { x: 0, z: -28 }, 'advance_line', 20);
const archDec = planB.decisions.find((d) => d.squadId === 0);
assert.equal(archDec.order, 'fallback', 'Archers must kite/fallback when melee closes within 13.5m');
assert.ok(archDec.targetZ < -16, 'Archers must retreat AWAY from approaching melee');
console.log('✓ Commander AI: archer skirmish kiting verified');

// Scenario C: Low-morale squad retreats to rally beside commander; outnumbered army shifts to rally_defense
const scenC = [
  baseSquad({ id: 0, side: 'foe', type: 'spear', x: 18, z: 4, morale: 24, alive: 6 }),
  baseSquad({ id: 1, side: 'foe', type: 'shield', x: 0, z: -10, morale: 36, alive: 14 }),
  baseSquad({ id: 2, side: 'ally', type: 'shield', x: 0, z: 14, alive: 36 }),
  baseSquad({ id: 3, side: 'ally', type: 'vanguard', x: 10, z: 16, alive: 20 }),
];
const planC = evaluateCommanderAI(scenC, 'foe', { x: 0, z: -24 }, 'advance_line', 30);
assert.equal(planC.posture, 'rally_defense', 'Outnumbered low-morale army must shift to rally_defense');
assert.equal(planC.decisions.find((d) => d.squadId === 0).order, 'fallback', 'Shaken squad must fall back to rally');
console.log('✓ Commander AI: low-morale withdrawal & rally_defense verified');

// Scenario D: Dominant army declares all_out_charge
const scenD = [
  baseSquad({ id: 0, side: 'foe', type: 'shield', alive: 30 }),
  baseSquad({ id: 1, side: 'foe', type: 'vanguard', alive: 24 }),
  baseSquad({ id: 2, side: 'ally', type: 'shield', alive: 14 }),
];
const planD = evaluateCommanderAI(scenD, 'foe', { x: 0, z: -20 }, 'advance_line', 40);
assert.equal(planD.posture, 'all_out_charge', 'Overwhelmingly stronger army must all_out_charge');
console.log('✓ Commander AI: decisive all_out_charge verified');

// 5. Verify campaigns, roles, heroes, presets & 53-weapon @swordsmith linkage
assert.equal(Object.keys(BATTLE_DEFS).length, 6);
assert.equal(Object.keys(ROLE_DEFS).length, 5);
assert.equal(Object.keys(STRATAGEM_DEFS).length, 6);
assert.equal(Object.keys(HERO_PROFILES).length, 14);
assert.equal(TACTIC_PRESETS.length, 4);

const swDir = path.resolve(import.meta.dirname, '../../swordsmith/src/weapons');
const swIds = new Set();
for (const file of fs.readdirSync(swDir)) {
  if (!file.endsWith('.js')) continue;
  const txt = fs.readFileSync(path.join(swDir, file), 'utf8');
  for (const m of txt.matchAll(/id:\s*['"]([a-z0-9-]+)['"]/g)) {
    swIds.add(m[1]);
  }
}
assert.ok(swIds.size >= 50, `Expected 50+ swordsmith weapons, found ${swIds.size}`);
for (const wid of WEAPON_ORDER) {
  const sp = WEAPON_SPECS[wid];
  if (sp.swordsmithId) {
    assert.ok(swIds.has(sp.swordsmithId), `WEAPON_SPECS.${wid}.swordsmithId='${sp.swordsmithId}' missing in swordsmith library!`);
  }
}
for (const r of Object.values(ROLE_DEFS)) {
  assert.ok(WEAPON_SPECS[r.primaryWeapon], `Role ${r.id} invalid primaryWeapon`);
  assert.ok(STRATAGEM_DEFS[r.stratagem], `Role ${r.id} invalid stratagem`);
  assert.ok(STRATAGEM_DEFS[r.secondaryStratagem], `Role ${r.id} invalid secondaryStratagem`);
  assert.ok(HERO_PROFILES[r.avatarHero], `Role ${r.id} invalid avatarHero`);
}
for (const b of Object.values(BATTLE_DEFS)) {
  assert.ok(HERO_PROFILES[b.allyHero] && HERO_PROFILES[b.allyDeputy]);
  if (b.allyThird) assert.ok(HERO_PROFILES[b.allyThird]);
  assert.ok(HERO_PROFILES[b.foeBoss] && HERO_PROFILES[b.foeDeputy]);
  if (b.foeVanguard) assert.ok(HERO_PROFILES[b.foeVanguard]);
  if (b.historicalHardest) {
    assert.ok(b.allySquads.length >= 1 && b.foeSquads.length >= 8, `Historical extreme ${b.id} squad counts`);
    assert.strictEqual(b.noAllyReserves, true);
    assert.strictEqual(b.omitAllyLeadNpc, true);
    assert.strictEqual(b.autoMountStart, true);
    assert.strictEqual(b.allyThird, undefined);
  } else {
    assert.ok(b.allySquads.length >= 6 && b.foeSquads.length >= 6, `Battle ${b.id} squad counts`);
  }
}
// Historical Changban (208 AD) exact contract: Zhang Fei + 20 fixed riders rear-guard vs 8 Tiger-Leopard squads
assert.strictEqual(BATTLE_DEFS.changban.historicalHardest, true);
assert.strictEqual(BATTLE_DEFS.changban.allySquads.length, 1);
assert.strictEqual(BATTLE_DEFS.changban.allySquads[0].count, 20);
assert.strictEqual(BATTLE_DEFS.changban.allySquads[0].fixedCount, true);
assert.strictEqual(BATTLE_DEFS.changban.foeSquads.length, 8);
console.log(`✓ Historical Changban (208 AD) extreme 20-rider rear-guard vs 8 Tiger-Leopard squads verified`);
console.log(`✓ All 6 campaigns, 5 roles, 6 stratagems, 14 heroes, ${WEAPON_ORDER.length} weapons & ${swIds.size} swordsmith assets linked validly`);

// Verify every voice clip referenced by voiceDirector.ts exists as a valid non-empty MP3 under its character pack!
const vdSrc = fs.readFileSync(path.resolve('src/audio/voiceDirector.ts'), 'utf8');
const cbClipIds = new Set([...vdSrc.matchAll(/\bC\('([a-z0-9_]+)'/g)].map((m) => m[1]));
const gyClipIds = new Set([...vdSrc.matchAll(/\bCGY\('([a-z0-9_]+)'/g)].map((m) => m[1]));
assert.ok(cbClipIds.size >= 100, `Expected >=100 changban/zhaoyun voice clips, got ${cbClipIds.size}`);
assert.ok(gyClipIds.size >= 60, `Expected >=60 guanyu voice clips, got ${gyClipIds.size}`);
for (const cid of cbClipIds) {
  const fp = path.resolve('public/voice/changban', `${cid}.mp3`);
  assert.ok(fs.existsSync(fp) && fs.statSync(fp).size > 1500, `Missing/empty changban clip: ${fp}`);
}
for (const cid of gyClipIds) {
  const fp = path.resolve('public/voice/guanyu', `${cid}.mp3`);
  assert.ok(fs.existsSync(fp) && fs.statSync(fp).size > 1200, `Missing/empty guanyu clip: ${fp}`);
}
const nhSrc = fs.readFileSync(path.resolve('src/audio/newHeroVoicePacks.ts'), 'utf8');
const nhMatches = [...nhSrc.matchAll(/\bmk\('([a-z0-9_]+)',\s*'[^']+',\s*'(lubu|zhangfei|zhangliao|machao)'/g)];
const nhCounts = { lubu: 0, zhangfei: 0, zhangliao: 0, machao: 0 };
for (const m of nhMatches) {
  const [, cid, pack] = m;
  nhCounts[pack]++;
  const fp = path.resolve('public/voice', pack, `${cid}.mp3`);
  assert.ok(fs.existsSync(fp) && fs.statSync(fp).size > 1200, `Missing/empty ${pack} clip: ${fp}`);
}
assert.ok(nhCounts.lubu >= 70 && nhCounts.zhangfei >= 50 && nhCounts.zhangliao >= 70 && nhCounts.machao >= 40, `Unexpected new pack counts: ${JSON.stringify(nhCounts)}`);
const grandTotal = cbClipIds.size + gyClipIds.size + nhCounts.lubu + nhCounts.zhangfei + nhCounts.zhangliao + nhCounts.machao;
console.log(
  `✓ All ${cbClipIds.size} Changban (赵云/夏侯惇/许褚) + ${gyClipIds.size} Guan Yu (关羽) + ` +
    `${nhCounts.lubu} Lu Bu (吕布) + ${nhCounts.zhangfei} Zhang Fei (张飞) + ${nhCounts.zhangliao} Zhang Liao (张辽) + ` +
    `${nhCounts.machao} Ma Chao (马超) = ${grandTotal} spatial voice clips verified!`
);

console.log('\nPASS: All Three Kingdoms tactical, AI, and catalog integrity checks succeeded!');
