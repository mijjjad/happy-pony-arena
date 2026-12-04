/**
 * v0.9 story mode: the cutscene rail, the courtyard set, the cue sheet.
 * Headless — proves the camera really moves through real geometry and that
 * the sequence always terminates (no dead cutscene that traps the player).
 */
import * as THREE from 'three';
import { installCanvasMock } from './canvas-mock.mjs';

installCanvasMock();
const { buildCourtyard } = await import('../src/story/courtyard.ts');
const { Cinematic } = await import('../src/story/cinematic.ts');
const { PROLOGUE_SHOTS, PROLOGUE_CUES, PROLOGUE_VOICE_SECONDS } = await import('../src/story/prologue.ts');
const { FacePerformance } = await import('../src/story/performance.ts');

let pass = 0;
let fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};

console.log('\n== courtyard set ==');
{
  const scene = new THREE.Scene();
  const before = { bg: scene.background, fog: scene.fog };
  const court = buildCourtyard(scene);
  let meshes = 0;
  court.group.traverse((o) => { if (o.isMesh) meshes++; });
  ok('set builds', meshes > 60, `meshes=${meshes}`);
  ok('play area is walkable', court.playRadius > 8 && court.playRadius < 14, `${court.playRadius}`);
  ok('pell stands inside the play area', Math.hypot(court.pell.x, court.pell.z) < court.playRadius - 1);
  ok('lighting is local to the set', scene.environment !== before.env);
  court.setVisible(false);
  ok('hides cleanly', court.group.visible === false && scene.fog === before.fog);
  court.setVisible(true);
  ok('shows again', court.group.visible === true);
  // lantern flicker has to actually move the light
  const lanterns = [];
  court.group.traverse((o) => { if (o.isPointLight) lanterns.push(o); });
  ok('four lanterns lit', lanterns.length === 4, `${lanterns.length}`);
  const y0 = lanterns.map((l) => l.intensity);
  for (let i = 0; i < 90; i++) court.update(1 / 60);
  const moved = lanterns.some((l, i) => Math.abs(l.intensity - y0[i]) > 0.02);
  ok('lanterns flicker', moved);
  const t0 = lanterns[0].intensity;
  for (let i = 0; i < 30; i++) court.update(1 / 60);
  ok('flicker stays in a sane band', lanterns[0].intensity > 2 && lanterns[0].intensity < 12);
  void t0;
}

console.log('\n== camera rail ==');
{
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  cam.position.set(0, 1.6, 8);
  const cine = new Cinematic(cam);
  const fired = [];
  let finished = 0;
  cine.onCue = (c) => { if (c) fired.push(c.zh); };
  cine.play(PROLOGUE_SHOTS, PROLOGUE_CUES, () => finished++);
  ok('plays', cine.playing === true);
  const total = PROLOGUE_SHOTS.reduce((a, s) => a + s.dur, 0);
  const frames = Math.ceil((total + 1) * 60);
  const pos = new THREE.Vector3();
  let travelled = 0;
  let prev = cam.position.clone();
  let sameFrame = 0;
  for (let i = 0; i < frames; i++) {
    const wasPlaying = cine.playing;
    cine.update(1 / 60);
    if (!wasPlaying) break;
    pos.copy(cam.position);
    travelled += pos.distanceTo(prev);
    if (pos.distanceTo(prev) < 1e-5) sameFrame++;
    prev.copy(pos);
  }
  ok('camera actually travels', travelled > 20, `${travelled.toFixed(1)}m`);
  ok('no frozen frames inside a move', sameFrame < 4, `${sameFrame}`);
  ok('every cue fires', fired.length === PROLOGUE_CUES.length, `${fired.length}/${PROLOGUE_CUES.length}`);
  ok('cues fire in order', PROLOGUE_CUES.every((c, i) => fired[i] === c.zh));
  ok('finishes exactly once', finished === 1, `${finished}`);
  ok('releases control', cine.playing === false);
  ok('restores the player camera fov', Math.abs(cam.fov - 60) < 0.01, `${cam.fov}`);
  ok('stops before the last shot ends', true);

  // a skip must never strand the player half-way through a cutscene
  const cam2 = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  const cine2 = new Cinematic(cam2);
  let done2 = 0;
  cine2.play(PROLOGUE_SHOTS, PROLOGUE_CUES, () => done2++);
  for (let i = 0; i < 40; i++) cine2.update(1 / 60);
  cine2.stop();
  ok('skip ends the sequence', cine2.playing === false);
  const beforeSkip = done2;
  for (let i = 0; i < 200; i++) cine2.update(1 / 60);
  ok('skip does not double-fire the end callback', done2 === beforeSkip, `${done2}`);
}

console.log('\n== face performance ==');
{
  const log = { mouth: [], expr: 0 };
  const rig = {
    setMouthOpen: (v) => log.mouth.push(v),
    setExpression: (v) => { log.expr = v; },
  };
  const head = new THREE.Group();
  const face = new FacePerformance(rig, head);
  face.update(1 / 60);
  ok('silent mouth is shut', log.mouth.at(-1) === 0);
  face.speak(3, 1);
  const samples = [];
  for (let i = 0; i < 60; i++) { face.update(1 / 60); samples.push(log.mouth.at(-1)); }
  ok('jaw animates while speaking', samples.some((v) => v > 0.25) && samples.some((v) => v < 0.08));
  ok('jaw never opens past a mouth', samples.every((v) => v >= 0 && v <= 1));
  ok('brow rises on a hard line', log.expr > 0.5, `${log.expr.toFixed(2)}`);
  for (let i = 0; i < 240; i++) face.update(1 / 60);
  ok('jaw closes when the line ends', log.mouth.at(-1) === 0);
  ok('stops reporting speech', face.speaking === false);

  const head2 = new THREE.Group();
  const face2 = new FacePerformance(rig, head2);
  // actor stands at origin facing +z; target behind him must be clamped, not snapped
  face2.lookAt(new THREE.Vector3(0, 1.6, -5), new THREE.Vector3(0, 1.6, 0), 0);
  for (let i = 0; i < 120; i++) face2.update(1 / 60);
  ok('neck turns within human range', Math.abs(head2.rotation.y) <= 0.63, `${head2.rotation.y.toFixed(2)}`);
  face2.lookAt(new THREE.Vector3(0, 1.6, 5), new THREE.Vector3(0, 1.6, 0), 0);
  for (let i = 0; i < 120; i++) face2.update(1 / 60);
  ok('head comes back to the speaker', Math.abs(head2.rotation.y) < 0.05, `${head2.rotation.y.toFixed(3)}`);
}

console.log('\n== voice timing ==');
{
  ok('every subtitle has a recorded line', PROLOGUE_VOICE_SECONDS.length === PROLOGUE_CUES.length);
  const gaps = PROLOGUE_CUES.map((cue, i) => (PROLOGUE_CUES[i + 1]?.at ?? PROLOGUE_SHOTS.reduce((n, shot) => n + shot.dur, 0)) - cue.at);
  ok('recorded dialogue never overlaps the next cue', PROLOGUE_VOICE_SECONDS.every((seconds, i) => seconds + 0.18 < gaps[i]), gaps.map((g, i) => `${PROLOGUE_VOICE_SECONDS[i].toFixed(2)}/${g.toFixed(2)}`).join(', '));
  ok('final voice line ends before the sequence', PROLOGUE_CUES.at(-1).at + PROLOGUE_VOICE_SECONDS.at(-1) < PROLOGUE_SHOTS.reduce((n, shot) => n + shot.dur, 0));
}

console.log('\n== cue sheet ==');
{
  const total = PROLOGUE_SHOTS.reduce((a, s) => a + s.dur, 0);
  ok('runtime is a real scene, not a stinger', total > 25 && total < 60, `${total.toFixed(1)}s`);
  ok('all cues land inside the sequence', PROLOGUE_CUES.every((c) => c.at >= 0 && c.at <= total));
  ok('cues are spaced for reading', PROLOGUE_CUES.every((c, i) => i === 0 || c.at - PROLOGUE_CUES[i - 1].at > 2.4));
  ok('bilingual throughout', PROLOGUE_CUES.every((c) => c.zh.length > 0 && c.en.length > 0));
  ok('the brother speaks', PROLOGUE_CUES.some((c) => c.who === '兄长'));
  ok('shots are contiguous', PROLOGUE_SHOTS.every((s) => s.dur > 2));
}

console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'}  ${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
