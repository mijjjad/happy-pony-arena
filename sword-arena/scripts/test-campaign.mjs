/**
 * Headless kingdom test: diplomacy, warfare, economy, development.
 *   node --experimental-strip-types scripts/test-campaign.mjs
 */
import { WorldMap } from '../src/campaign/worldMap.ts';

const stubDom = { addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
const map = new WorldMap(stubDom, true);

const dip = [];
const logs = [];
map.onDipEvent = (ev) => dip.push(ev);
// Headless stand-in for a cautious player: when a hostile warband closes in,
// back off instead of fighting. This keeps the AI armies alive so we can watch
// what the factions do to *each other*.
let hseed = 424242;
const hrnd = () => {
  hseed = (hseed * 16807) % 2147483647;
  return (hseed - 1) / 2147483646;
};
map.onEncounter = (enemy) => {
  const dx = map.player.pos.x - enemy.pos.x;
  const dz = map.player.pos.z - enemy.pos.z;
  const l = Math.hypot(dx, dz) || 1;
  const tx = Math.max(-70, Math.min(70, map.player.pos.x + (dx / l) * 26 + (hrnd() - 0.5) * 30));
  const tz = Math.max(-50, Math.min(50, map.player.pos.z + (dz / l) * 26 + (hrnd() - 0.5) * 30));
  map.marchTo(tx, tz, null);
  enemy.engagedWith = null;
  map.player.engagedWith = null;
  map.pendingEncounter = null;
};
map.onLog = (zh) => logs.push(zh);

const ownersAtStart = new Map(map.settlements.map((s) => [s.id, s.owner]));
const startGold = map.gold;
let offBoard = false;
/** frames where two *AI* warbands were locked in melee — the factions really
 *  do come to blows with each other, not just with the player */
let aiClashFrames = 0;
let warSeen = false;

map.setSpeed(4);
for (let i = 0; i < 60 * 600; i++) {
  map.update(1 / 60);
  if (map.atWar(0, 1) || map.atWar(0, 2) || map.atWar(1, 2)) warSeen = true;
  for (const a of map.armies) {
    if (!a.alive || a.isPlayer) continue;
    for (const b of map.armies) {
      if (!b.alive || b.isPlayer || b.id <= a.id) continue;
      if (!map.atWar(a.faction, b.faction)) continue;
      if (Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) < 2.7) aiClashFrames++;
    }
  }
  if (i % 120 === 0) {
    for (const a of map.armies) {
      if (!a.alive) continue;
      if (!Number.isFinite(a.pos.x) || !Number.isFinite(a.pos.z)) offBoard = true;
      if (Math.abs(a.pos.x) > 92 || Math.abs(a.pos.z) > 72) offBoard = true;
    }
  }
}

const flips = map.settlements.filter((s) => ownersAtStart.get(s.id) !== s.owner).length;
const wars = dip.filter((d) => d.kind === 'war').length;
const peaces = dip.filter((d) => d.kind === 'peace').length;
const died = map.armies.filter((a) => !a.alive).length;

console.log(
  `day ${Math.floor(map.day)} · gold ${map.gold} (start ${startGold}) · troops ${Math.round(map.player.troops)}`
);
console.log(
  `diplomacy events ${dip.length} (wars ${wars}, peaces ${peaces}) · settlements flipped ${flips} · AI melee frames ${aiClashFrames}`
);
console.log(`chronicle: ${logs.slice(-4).join(' / ')}`);

// --- player development ---
let home = map.settlements.find((s) => s.owner === 0);
if (!home) home = map.settlements.find((s) => s.owner !== 0);
map.gold = 2000;
map.atSettlement = home.id;
if (home.owner !== 0) {
  home.owner = 0;
  (home.banner.material).color.setHex(0xc8a05a);
}
const incomeBefore = map.settlementView(home.id).income;
const builtOk = map.build('market');
const incomeAfter = map.settlementView(home.id).income;
const troopsBefore = map.player.troops;
const recruited = map.recruit(5);
const troopsAfter = map.player.troops;
const supplyBefore = map.supply;
map.buySupply(20);

console.log(
  `build market ${builtOk} (tax ${incomeBefore} → ${incomeAfter}) · recruit ${recruited} (${troopsBefore} → ${Math.round(troopsAfter)}) · supply ${Math.round(supplyBefore)} → ${Math.round(map.supply)}`
);

const fails = [];
if (offBoard) fails.push('army left the board');
if (dip.length < 1) fails.push('no diplomacy happened');
if (!warSeen) fails.push('the world was never at war');
if (flips < 1) fails.push('no settlement changed hands');
if (aiClashFrames < 1) fails.push('AI warbands never came to blows');
if (map.gold === startGold) fails.push('economy did not move');
if (!builtOk || incomeAfter <= incomeBefore) fails.push('market did not raise taxes');
if (!recruited || troopsAfter <= troopsBefore) fails.push('recruiting did nothing');
if (map.supply <= supplyBefore) fails.push('supply purchase did nothing');

if (fails.length) {
  console.log('FAIL: ' + fails.join('; '));
  process.exit(1);
}
console.log('PASS: kingdom layer lives — wars, peace, conquest, taxes, levies');
