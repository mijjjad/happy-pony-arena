/**
 * Headless battlefield test for SoldierCrowd: runs 40 s of melee simulation with
 * no renderer, then checks that the blade hit-tests resolve. Run with:
 *   node --experimental-strip-types scripts/test-crowd.mjs
 */
import * as THREE from 'three';
import { SoldierCrowd } from '../src/battle/soldierCrowd.ts';

const mk = (h) => new THREE.MeshStandardMaterial({ color: h });
const mats = {
  armorPlateBright: mk(0xa8b2c2),
  armorPlateBlack: mk(0x2c313b),
  armorMail: mk(0x525a66),
  tabardCrimson: mk(0x6e171d),
  human: { skins: [mk(0xd9a184)] },
};

const scene = new THREE.Scene();
const crowd = new SoldierCrowd(scene, mats, 40);
let playerHits = 0;
let bloodEvents = 0;
let kills = 0;
crowd.onPlayerStruck = () => { playerHits++; };
crowd.onBlood = () => { bloodEvents++; };
crowd.onKill = () => { kills++; };

const player = new THREE.Vector3(0, 0, 3);
crowd.spawnBattle(6, 10, player, 19);
console.log(`spawned ${crowd.soldiers.length}: allies ${crowd.countSide('ally')} / foes ${crowd.countSide('foe')}`);

let broken = false;
for (let i = 0; i < 60 * 40; i++) {
  crowd.update(1 / 60, player, true);
  if (i % 30 === 0) {
    for (const s of crowd.soldiers) {
      if (!Number.isFinite(s.pos.x) || !Number.isFinite(s.pos.z) || !Number.isFinite(s.facing)) {
        broken = true;
      }
      if (Math.hypot(s.pos.x, s.pos.z) > 20.4) {
        console.error('OUT OF BOUNDS', s.side, Math.hypot(s.pos.x, s.pos.z).toFixed(2));
        broken = true;
      }
    }
  }
}

console.log(`t=40s  allies ${crowd.countSide('ally')} / foes ${crowd.countSide('foe')}`);
console.log(`kills ${kills}  blood events ${bloodEvents}  hits taken by player ${playerHits}`);

// --- blade hit test ---
crowd.clear();
crowd.spawnBattle(0, 3, player, 19);
crowd.update(1 / 60, player, true);
const s0 = crowd.soldiers[0];
const hit = crowd.testBladeHit(
  new THREE.Vector3(s0.pos.x - 0.4, 1.4, s0.pos.z),
  new THREE.Vector3(s0.pos.x + 0.9, 1.4, s0.pos.z),
  9.5
);
console.log('blade hit ->', hit ? `dmg ${Math.round(hit.damage)} killed ${hit.killed}` : 'MISS (bad)');
const miss = crowd.testBladeHit(
  new THREE.Vector3(10, 1.4, 10),
  new THREE.Vector3(11, 1.4, 10),
  9.5
);
console.log('blade whiff ->', miss === null ? 'null (good)' : 'HIT (bad)');

const killsHappened = kills > 0;
const pass = !broken && killsHappened && !!hit && miss === null && playerHits > 0;
console.log(pass ? 'PASS: crowd melee stable, blade resolves, casualties on both sides' : 'FAIL');
if (!pass) process.exit(1);

// ---------------------------------------------------------------------------
// formation orders: [H] cycles charge → line → shield wall → rally
// ---------------------------------------------------------------------------
{
  const scene2 = new THREE.Scene();
  const c2 = new SoldierCrowd(scene2, mats, 40);
  const p2 = new THREE.Vector3(0, 0, 3);
  c2.spawnBattle(6, 10, p2, 19);
  c2.setOrder('rally');
  for (let i = 0; i < 60 * 6; i++) c2.update(1 / 60, p2, false);
  const allies = c2.soldiers.filter((s) => s.side === 'ally' && s.state !== 'dead');
  const ringDist = allies.reduce((m, s) => m + Math.hypot(s.pos.x - p2.x, s.pos.z - p2.z), 0) / allies.length;
  const rallyOk = ringDist < 7.0;

  const c3 = new SoldierCrowd(new THREE.Scene(), mats, 40);
  c3.spawnBattle(6, 10, p2, 19);
  c3.setOrder('shieldwall');
  let braced = 0;
  for (let i = 0; i < 60 * 6; i++) {
    c3.update(1 / 60, p2, false);
    braced = Math.max(braced, c3.soldiers.filter((s) => s.side === 'ally' && s.guard > 0.5).length);
  }
  const wallOk = braced >= 4;

  console.log(`orders: rally ring ${ringDist.toFixed(2)}m · shield wall braced ${braced}`);
  if (!rallyOk || !wallOk) {
    console.log('FAIL: formation orders did not take effect');
    process.exit(1);
  }
  console.log('PASS: formation orders hold the line (rally + shield wall)');
}
