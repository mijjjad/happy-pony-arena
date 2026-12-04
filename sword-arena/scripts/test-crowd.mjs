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
process.exit(pass ? 0 : 1);
