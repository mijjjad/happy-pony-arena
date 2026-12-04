/**
 * Offline preview of the grassland battlefield.
 *   node --experimental-strip-types scripts/render-field.mjs
 */
import * as THREE from 'three';
import fs from 'node:fs';
import { installCanvasMock } from './canvas-mock.mjs';

installCanvasMock();
const { buildGrassField } = await import('../src/battlefield/grassField.ts');

const W = 1200;
const H = 700;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fa6b8);
scene.fog = new THREE.Fog(0xa9b3ac, 60, 240);

const field = buildGrassField(scene);
field.setVisible(true);

// camera: eye height, looking across the field
const cam = new THREE.PerspectiveCamera(58, W / H, 0.1, 600);
const eye = Number(process.env.EYE || 0);
cam.position.set(0, 1.65 + eye, 8);
cam.lookAt(0, 1.2, -30);
cam.updateMatrixWorld(true);
scene.updateMatrixWorld(true);

const view = cam.matrixWorldInverse;
const depth = new Float32Array(W * H).fill(1e18);
const img = new Float32Array(W * H * 3);
for (let i = 0; i < W * H; i++) {
  img[i * 3] = 0.56; img[i * 3 + 1] = 0.65; img[i * 3 + 2] = 0.72;
}
const f = 1 / Math.tan(((cam.fov / 2) * Math.PI) / 180);
const aspect = W / H;
const L1 = new THREE.Vector3(-0.45, 0.75, 0.48).normalize();
const L2 = new THREE.Vector3(0.5, 0.25, -0.6).normalize();
const v = new THREE.Vector3();
const nrm = new THREE.Vector3();
const SKIP_TUFTS = process.env.TUFTS === '0';

function draw(geo, mw, baseColor, vertexColor) {
  const p = geo.attributes.position;
  const nA = geo.attributes.normal;
  const cA = geo.attributes.color;
  if (!p || !nA) return;
  const n = p.count;
  const PX = new Float32Array(n), PY = new Float32Array(n), PZ = new Float32Array(n);
  const NX = new Float32Array(n), NY = new Float32Array(n), NZ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(mw).applyMatrix4(view);
    const z = -v.z;
    if (z <= 0.05) { PX[i] = -9999; PY[i] = -9999; PZ[i] = -1; continue; }
    PZ[i] = z;
    PX[i] = ((v.x * f) / aspect / z + 1) * 0.5 * W;
    PY[i] = (1 - ((v.y * f) / z + 1) * 0.5) * H;
    nrm.set(nA.getX(i), nA.getY(i), nA.getZ(i)).transformDirection(mw);
    NX[i] = nrm.x; NY[i] = nrm.y; NZ[i] = nrm.z;
  }
  const idx = geo.index;
  const tris = idx ? idx.count / 3 : n / 3;
  for (let t = 0; t < tris; t++) {
    const ia = idx ? idx.getX(t * 3) : t * 3;
    const ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    if (PZ[ia] < 0 || PZ[ib] < 0 || PZ[ic] < 0) continue;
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
        const sh = 0.42 + 0.85 * Math.pow(d1, 1.05) + 0.22 * d2;
        let r = baseColor.r, g = baseColor.g, b = baseColor.b;
        if (vertexColor && cA) {
          r = w0 * cA.getX(ia) + w1 * cA.getX(ib) + w2 * cA.getX(ic);
          g = w0 * cA.getY(ia) + w1 * cA.getY(ib) + w2 * cA.getY(ic);
          b = w0 * cA.getZ(ia) + w1 * cA.getZ(ib) + w2 * cA.getZ(ic);
        }
        const fogT = Math.min(1, Math.max(0, (zz - 60) / (240 - 60)));
        r = r * sh * (1 - fogT) + 0.66 * fogT;
        g = g * sh * (1 - fogT) + 0.70 * fogT;
        b = b * sh * (1 - fogT) + 0.67 * fogT;
        depth[o] = zz;
        img[o * 3] = r; img[o * 3 + 1] = g; img[o * 3 + 2] = b;
      }
    }
  }
}

const tmpM = new THREE.Matrix4();
scene.traverse((o) => {
  if (!o.isMesh || !o.visible || !o.material) return;
  if (SKIP_TUFTS && o.isInstancedMesh && o.count > 1000) return;
  const col = o.material.color || new THREE.Color(0.7, 0.7, 0.7);
  if (o.isInstancedMesh) {
    const nmax = Math.min(o.count, 6000);
    for (let i = 0; i < nmax; i++) {
      o.getMatrixAt(i, tmpM);
      tmpM.premultiply(o.matrixWorld);
      draw(o.geometry, tmpM, col, false);
    }
  } else {
    draw(o.geometry, o.matrixWorld, col, !!o.material.vertexColors);
  }
});

const buf = Buffer.alloc(W * H * 3);
for (let i = 0; i < W * H * 3; i++) {
  buf[i] = Math.round(Math.max(0, Math.min(1, Math.pow(Math.max(0, img[i]), 1 / 2.05))) * 255);
}
fs.writeFileSync('/tmp/field.ppm', Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]));
console.log('wrote /tmp/field.ppm');
