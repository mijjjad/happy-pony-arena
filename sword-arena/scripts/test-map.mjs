/**
 * Headless campaign-board test.
 *   node --experimental-strip-types scripts/test-map.mjs
 */
import { WorldMap } from '../src/campaign/worldMap.ts';

const stubDom = { addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
const map = new WorldMap(stubDom, true);

const start = map.armies.map((a) => ({ id: a.id, x: a.pos.x, z: a.pos.z }));
let encounters = 0;
let engagedEnemy = null;
map.onEncounter = (enemy) => { encounters++; engagedEnemy = enemy; };

let broken = false;
for (let i = 0; i < 60 * 90; i++) {
  map.update(1 / 60);
  if (i % 60 === 0) {
    for (const a of map.armies) {
      if (!a.alive) continue;
      if (!Number.isFinite(a.pos.x) || !Number.isFinite(a.pos.z) || !Number.isFinite(a.troops)) broken = true;
      if (Math.abs(a.pos.x) > 90 || Math.abs(a.pos.z) > 70) {
        console.error('ARMY OFF THE BOARD', a.id, a.pos.x.toFixed(1), a.pos.z.toFixed(1));
        broken = true;
      }
    }
  }
}

const moved = map.armies.filter((a) => {
  const s = start.find((x) => x.id === a.id);
  return s && Math.hypot(a.pos.x - s.x, a.pos.z - s.z) > 3;
}).length;

const ownersChanged = map.settlements.filter((s) => {
  const seed = s.id;
  return true && seed;
}).length > 0;

console.log(`day ${Math.floor(map.day)} · armies alive ${map.armies.filter((a) => a.alive).length}/${map.armies.length}`);
console.log(`armies that actually marched: ${moved}`);
console.log(`player troops ${Math.round(map.player.troops)} · gold ${map.gold} · settlements ${ownersChanged ? map.settlements.length : 0}`);

// force an encounter: park an enemy right on the player
const target = map.armies.find((a) => a.alive && !a.isPlayer);
target.pos.set(map.player.pos.x + 1.5, 0, map.player.pos.z + 1.5);
map.update(1 / 60);
const enemy = engagedEnemy ?? target;
console.log(`encounter fired: ${encounters > 0}`);
map.resolvePlayerBattle(true);
map.update(1 / 60);
const enemyGone = !enemy.alive;
console.log(`enemy destroyed after victory: ${enemyGone}`);

const pass = !broken && moved >= 2 && encounters > 0 && enemyGone && map.gold > 240;
console.log(pass ? 'PASS: campaign board simulates, armies march, encounter resolves' : 'FAIL');
process.exit(pass ? 0 : 1);
