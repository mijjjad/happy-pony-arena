/**
 * Offline preview of the 2.5D campaign board.
 * Renders the real WorldMap scene (headless) through the real camera to a PPM.
 *
 *   node --experimental-strip-types scripts/render-map.mjs
 *   convert /tmp/worldmap.ppm /tmp/worldmap.png
 */
import * as THREE from 'three';
import fs from 'node:fs';

const { WorldMap } = await import('../src/campaign/worldMap.ts');

const W = 1200;
const H = 760;

const stubDom = { addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }) };
const map = new WorldMap(stubDom, true);

// advance the campaign so armies have marched away from their spawn points
for (let i = 0; i < 60 * 10; i++) map.update(1 / 60);
map.zoom = Number(process.env.MAPZOOM || 1);

// put the camera exactly where the game puts it
map.update(1 / 60);
const cam = map.camera;
cam.aspect = W / H;
cam.updateProjectionMatrix();
cam.updateMatrixWorld(true);

map.scene.updateMatrixWorld(true);
const view = cam.matrixWorldInverse;
const depth = new Float32Array(W * H).fill(1e18);
const img = new Float32Array(W * H * 3);
const fogColor = new THREE.Color(0x8d9aa0);
for (let i = 0; i < W * H; i++) {
  img[i * 3] = fogColor.r;
  img[i * 3 + 1] = fogColor.g;
  img[i * 3 + 2] = fogColor.b;
}

const f = 1 / Math.tan(((cam.fov / 2) * Math.PI) / 180);
const aspect = W / H;
const L1 = new THREE.Vector3(-0.55, 0.72, 0.42).normalize();
const L2 = new THREE.Vector3(0.6, 0.2, -0.5).normalize();

const v = new THREE.Vector3();
const nrm = new THREE.Vector3();

function draw(geo, matrixWorld, baseColor, vertexColor, fogNear, fogFar) {
  const p = geo.attributes.position;
  const nA = geo.attributes.normal;
  const cA = geo.attributes.color;
  if (!p || !nA) return;
  const n = p.count;
  const PX = new Float32Array(n), PY = new Float32Array(n), PZ = new Float32Array(n);
  const NX = new Float32Array(n), NY = new Float32Array(n), NZ = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(matrixWorld).applyMatrix4(view);
    const z = -v.z;
    PZ[i] = z;
    PX[i] = ((v.x * f) / aspect / z + 1) * 0.5 * W;
    PY[i] = (1 - ((v.y * f) / z + 1) * 0.5) * H;
    nrm.set(nA.getX(i), nA.getY(i), nA.getZ(i)).transformDirection(matrixWorld);
    NX[i] = nrm.x;
    NY[i] = nrm.y;
    NZ[i] = nrm.z;
  }

  const idx = geo.index;
  const tris = idx ? idx.count / 3 : n / 3;
  for (let t = 0; t < tris; t++) {
    const ia = idx ? idx.getX(t * 3) : t * 3;
    const ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    if (PZ[ia] <= 0.2 || PZ[ib] <= 0.2 || PZ[ic] <= 0.2) continue;
    const ax = PX[ia], ay = PY[ia], bx = PX[ib], by = PY[ib], cx = PX[ic], cy = PY[ic];
    const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const maxx = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)));
    const miny = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const maxy = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
    if (maxx < minx || maxy < miny) continue;
    const d = ax * (by - cy) + bx * (cy - ay) + cx * (ay - by);
    if (Math.abs(d) < 1e-9) continue;
    for (let y = miny; y <= maxy; y++) {
      for (let x = minx; x <= maxx; x++) {
        const w0 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
        const w1 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const zz = w0 * PZ[ia] + w1 * PZ[ib] + w2 * PZ[ic];
        const o = y * W + x;
        if (zz >= depth[o]) continue;
        const nx = w0 * NX[ia] + w1 * NX[ib] + w2 * NX[ic];
        const ny = w0 * NY[ia] + w1 * NY[ib] + w2 * NY[ic];
        const nz = w0 * NZ[ia] + w1 * NZ[ib] + w2 * NZ[ic];
        const nl = Math.hypot(nx, ny, nz) || 1;
        const d1 = Math.max(0, (nx * L1.x + ny * L1.y + nz * L1.z) / nl);
        const d2 = Math.max(0, (nx * L2.x + ny * L2.y + nz * L2.z) / nl);
        const sh = 0.34 + 0.85 * Math.pow(d1, 1.05) + 0.16 * d2;

        let r = baseColor.r, g = baseColor.g, b = baseColor.b;
        if (vertexColor && cA) {
          r = w0 * cA.getX(ia) + w1 * cA.getX(ib) + w2 * cA.getX(ic);
          g = w0 * cA.getY(ia) + w1 * cA.getY(ib) + w2 * cA.getY(ic);
          b = w0 * cA.getZ(ia) + w1 * cA.getZ(ib) + w2 * cA.getZ(ic);
        }
        // distance fog, same range the game uses
        const fogT = Math.min(1, Math.max(0, (zz - fogNear) / (fogFar - fogNear)));
        r = r * sh * (1 - fogT) + fogColor.r * fogT * 0.9;
        g = g * sh * (1 - fogT) + fogColor.g * fogT * 0.9;
        b = b * sh * (1 - fogT) + fogColor.b * fogT * 0.9;

        depth[o] = zz;
        img[o * 3] = r;
        img[o * 3 + 1] = g;
        img[o * 3 + 2] = b;
      }
    }
  }
}

const fog = map.scene.fog;
const fogNear = fog ? fog.near : 1e9;
const fogFar = fog ? fog.far : 1e10;

map.scene.traverse((o) => {
  if (!o.isMesh || !o.visible || !o.material) return;
  if (o.material.transparent) return; // sea/foam plane: skip in this preview
  const col = o.material.color || new THREE.Color(0.7, 0.7, 0.7);
  const vc = !!o.material.vertexColors;
  draw(o.geometry, o.matrixWorld, col, vc, fogNear, fogFar);
});

const buf = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H * 3; i++) {
  buf[i] = Math.round(Math.max(0, Math.min(1, Math.pow(Math.max(0, img[i]), 1 / 2.0))) * 255);
}
fs.writeFileSync('/tmp/worldmap.ppm', Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]));

const alive = map.armies.filter((a) => a.alive).length;
console.log('rendered /tmp/worldmap.ppm');
console.log(`day ${Math.floor(map.day)} · armies alive ${alive} · player troops ${map.player.troops} · gold ${map.gold}`);
console.log('settlements:', map.settlements ? 'ok' : 'missing');
