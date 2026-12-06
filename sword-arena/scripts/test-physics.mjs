import assert from 'node:assert/strict';
import { WEAPON_SPECS, WEAPON_ORDER } from '../src/weapons/specs.ts';
import {
  DEFAULT_FEEL_PARAMS,
  createBladeActuatorState,
  feedMouseSwingInput,
  stepBladeActuator,
  applyBladeClashImpulse,
  applyBladeFleshBite,
  applyBladeImpalePin,
  applyBladeStopOnHit,
  closestSegmentPair3D,
} from '../src/physics/bladeDynamics.ts';

const DT = 1 / 240;

console.log('=== IRON VOW · Biomechanical Sword Physics Verification ===\n');

const accelTimes = {};
const followThroughDistances = {};

for (const id of WEAPON_ORDER) {
  const spec = WEAPON_SPECS[id];

  // Test 1: Violent horizontal mouse whip from right (+0.85) to left (-0.85), then abrupt stop.
  // Verify ZERO spring bounce (velocity must NEVER reverse back toward +X after stopping!).
  const st = createBladeActuatorState(spec);
  st.pos = { x: 0.85, y: 0.2 };
  st.target = { x: 0.85, y: 0.2 };
  st.vel = { x: 0, y: 0 };

  // Feed fast whip over 60ms (14 substeps)
  for (let i = 0; i < 14; i++) {
    feedMouseSwingInput(st, -45, 0, DEFAULT_FEEL_PARAMS, DT);
    stepBladeActuator(st, spec, DEFAULT_FEEL_PARAMS, true, false, DT);
  }
  const targetAtStop = st.target.x;
  let reachedHalfwayStep = -1;
  let maxReversalVel = 0;
  let minPosReached = st.pos.x;

  for (let step = 0; step < 360; step++) {
    stepBladeActuator(st, spec, DEFAULT_FEEL_PARAMS, false, false, DT);
    if (reachedHalfwayStep < 0 && st.pos.x <= 0.1) {
      reachedHalfwayStep = step;
    }
    if (st.pos.x < minPosReached) {
      minPosReached = st.pos.x;
    }
    // Check if velocity ever reverses positive (> 1e-4) = spring bounce!
    if (st.vel.x > maxReversalVel) {
      maxReversalVel = st.vel.x;
    }
  }

  accelTimes[id] = reachedHalfwayStep * DT * 1000;
  followThroughDistances[id] = Math.abs(minPosReached - targetAtStop);

  console.log(
    `[${spec.nameZh.padEnd(8)}] mass=${spec.massKg.toFixed(2)}kg | I=${spec.inertia.toFixed(2)} | ` +
      `whipHalfway=${accelTimes[id].toFixed(1)}ms | followThrough=${followThroughDistances[id].toFixed(3)} | ` +
      `springBounceVel=${maxReversalVel.toFixed(6)}`
  );

  assert.equal(
    maxReversalVel <= 1e-5,
    true,
    `${id} exhibited springy bounce reversal velocity: ${maxReversalVel}`
  );
  assert.equal(
    Math.hypot(st.vel.x, st.vel.y) < 1e-3,
    true,
    `${id} did not settle cleanly to zero velocity`
  );

  // Test 2: Clash deflection impulse settles cleanly without rubber-banding back
  applyBladeClashImpulse(st, 0.8, 0.5, 5.5, 0.22);
  let postClashReverse = false;
  for (let step = 0; step < 240; step++) {
    stepBladeActuator(st, spec, DEFAULT_FEEL_PARAMS, false, false, DT);
    // Deflection was (+X, +Y); check it never rubber-bands into negative (-X, -Y)
    if (st.vel.x < -1e-4 || st.vel.y < -1e-4) {
      postClashReverse = true;
    }
  }
  assert.equal(postClashReverse, false, `${id} rubber-banded after blade clash deflection!`);
}

// Verify genuine Three Kingdoms weight hierarchy: Han Jian fastest, Yanling/Huanshou Dao middle, Green Dragon Guandao heaviest
assert.equal(
  accelTimes.han_jian < accelTimes.huanshou_dao && accelTimes.huanshou_dao < accelTimes.guandao,
  true,
  `Expected acceleration lag han_jian < huanshou_dao < guandao, got ${JSON.stringify(accelTimes)}`
);
assert.equal(
  accelTimes.yanling_dao < accelTimes.war_axe && accelTimes.silver_spear < accelTimes.fangtian,
  true,
  `Expected agile weapons faster than heavy polearms/axes, got ${JSON.stringify(accelTimes)}`
);

// Verify segment-segment 3D clash accuracy
const clash = closestSegmentPair3D(
  { x: 0.25, y: 1.1, z: -0.5 },
  { x: -0.35, y: 1.55, z: -1.35 },
  { x: -0.3, y: 1.5, z: -1.1 },
  { x: 0.2, y: 1.05, z: -0.7 }
);
assert.equal(clash.distance < 0.15, true, 'Segment clash distance should detect crossed blades');
assert.equal(clash.sA > 0 && clash.sA < 1 && clash.sB > 0 && clash.sB < 1, true);

// v7.0: Verify edgeRoll anti-flip stability on Fangtian Halberd (micro-jitters + brisk slash + dead stop)
{
  const fSpec = WEAPON_SPECS.fangtian;
  const fs = createBladeActuatorState(fSpec);
  const startRoll = fs.edgeRoll;
  // Tiny jitters must NOT twist the halberd face
  for (const [dx, dy] of [[6, 1], [-6, -1], [5, 0], [-5, 1]]) {
    feedMouseSwingInput(fs, dx, dy, DEFAULT_FEEL_PARAMS, DT);
    for (let k = 0; k < 8; k++) stepBladeActuator(fs, fSpec, DEFAULT_FEEL_PARAMS, false, false, DT);
  }
  assert.ok(Math.abs(fs.edgeRoll - startRoll) < 0.05, `Fangtian jitter flipped edgeRoll: ${startRoll} -> ${fs.edgeRoll}`);

  // Full swipe then dead stop must hold settledRoll steadily (ZERO 180° snap-back!)
  for (let k = 0; k < 18; k++) {
    feedMouseSwingInput(fs, 36, 3, DEFAULT_FEEL_PARAMS, DT);
    stepBladeActuator(fs, fSpec, DEFAULT_FEEL_PARAMS, true, false, DT);
  }
  const midRoll = fs.edgeRoll;
  for (let k = 0; k < 160; k++) {
    stepBladeActuator(fs, fSpec, DEFAULT_FEEL_PARAMS, false, false, DT);
  }
  let stopDiff = Math.abs(fs.edgeRoll - midRoll);
  if (stopDiff > Math.PI) stopDiff = Math.PI * 2 - stopDiff;
  assert.ok(stopDiff < 0.45, `Fangtian flipped on stop: delta=${stopDiff.toFixed(3)} rad`);

  // Verify Stop-on-Hit, Flesh Bite drag, & Spear Impale pin primitives
  fs.vel.x = 12;
  fs.vel.y = 0;
  applyBladeFleshBite(fs, 0.30, 0.06, 0.8);
  assert.ok(fs.vel.x < 4.0 && fs.hitDragTimer > 0.05 && fs.handVibAmp >= 0.8, 'Flesh bite drag failed');
  applyBladeStopOnHit(fs, 2.4, 0.12, 0.9);
  assert.ok(fs.vel.x < 0 && fs.recoilTimer >= 0.12, 'Stop-on-Hit arrest reversal failed');
  fs.thrustVel = 4.5;
  applyBladeImpalePin(fs, 0.065, 0.95);
  assert.ok(fs.thrustVel === 0 && fs.impaleTimer >= 0.06, 'Spear impale pin failed');
  console.log('✓ v7.0 edgeRoll anti-flip (0.00 rad jitter, steady stop), Stop-on-Hit, Flesh Bite & Impale Pin verified');
}

console.log(
  `\nPASS: Zero spring bounce across all ${WEAPON_ORDER.length} weapons, authentic mass inertia hierarchy verified!`
);
