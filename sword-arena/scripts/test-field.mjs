/** Headless sanity check for the grassland battlefield swap. */
import * as THREE from 'three';
import { installCanvasMock } from './canvas-mock.mjs';

installCanvasMock();
const { buildGrassField } = await import('../src/battlefield/grassField.ts');

const scene = new THREE.Scene();
const arenaFog = new THREE.Fog(0x0b111e, 1, 40);
const arenaBg = new THREE.Color(0x080c15);
scene.fog = arenaFog;
scene.background = arenaBg;
const arenaLight = new THREE.DirectionalLight(0x9ec4ff, 3.2);
scene.add(arenaLight);

const t0 = Date.now();
const field = buildGrassField(scene);
const buildMs = Date.now() - t0;

const meshes = [];
let instanced = 0;
field.group.traverse((o) => {
  if (o.isMesh) meshes.push(o);
  if (o.isInstancedMesh) instanced += o.count;
});

const fails = [];
if (field.group.visible) fails.push('field should start hidden');
if (field.active) fails.push('active flag wrong before entry');

field.setVisible(true);
if (!field.group.visible) fails.push('field did not become visible');
if (scene.fog === arenaFog) fails.push('fog was not swapped');
if (scene.background === arenaBg) fails.push('sky was not swapped');
if (!field.bloodGroup.parent) fails.push('blood group unattached');

field.setVisible(false);
if (field.group.visible) fails.push('field did not hide');
if (scene.fog !== arenaFog) fails.push('fog was not restored');
if (scene.background !== arenaBg) fails.push('sky was not restored');
if (arenaLight.visible !== true) fails.push('arena lights changed by the field');

console.log(
  `field: build ${buildMs}ms · ${meshes.length} meshes · ${instanced} instances · radius ${field.playRadius}`
);
if (fails.length) {
  console.log('FAIL: ' + fails.join('; '));
  process.exit(1);
}
console.log('PASS: grassland battlefield builds and swaps cleanly');
