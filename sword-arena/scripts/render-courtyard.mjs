/**
 * Offline preview of the prologue courtyard — same camera moves as the real
 * cutscene, rendered on the CPU (no shadows/textures, composition only).
 *   node --experimental-strip-types scripts/render-courtyard.mjs
 */
import * as THREE from 'three';
import fs from 'node:fs';
import { installCanvasMock } from './canvas-mock.mjs';

installCanvasMock();
const { buildCourtyard } = await import('../src/story/courtyard.ts');
const { PROLOGUE_SHOTS } = await import('../src/story/prologue.ts');

const W = 960;
const H = 540;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x3a3a4a);
const court = buildCourtyard(scene);
court.setVisible(true);
scene.updateMatrixWorld(true);

// stand-in for the brother so framing can be judged (real body is the duelist rig)
{
  const skin = new THREE.MeshStandardMaterial({ color: 0xc9a68a, roughness: 0.7 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x2b3550, roughness: 0.85 });
  const bx = court.pell.x - 2.9;
  const bz = court.pell.z + 0.3;
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.62, 10), cloth);
  torso.position.set(bx, 1.16, bz);
  scene.add(torso);
  const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.5, 10), cloth);
  hips.position.set(bx, 0.62, bz);
  scene.add(hips);
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.9, 10), cloth);
  legs.position.set(bx, 0.45, bz);
  scene.add(legs);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.115, 2), skin);
  head.position.set(bx, 1.62, bz);
  scene.add(head);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 1.24, 6),
    new THREE.MeshStandardMaterial({ color: 0xb9c2cc, roughness: 0.3, metalness: 0.7 }));
  arm.position.set(bx + 0.42, 1.05, bz - 0.5);
  arm.rotation.set(0.5, 0, -0.5);
  scene.add(arm);
  scene.updateMatrixWorld(true);
}

// pick four moments: 55% of shot 1, end of shot 2, 50% of shot 3, 70% of shot 6
const picks = [
  { shot: 5, k: 0.35 },
  { shot: 5, k: 0.68 },
  { shot: 5, k: 0.86 },
  { shot: 5, k: 1.0 },
];

const L1 = new THREE.Vector3(-0.62, 0.36, -0.55).normalize();
const L2 = new THREE.Vector3(0.4, 0.5, 0.55).normalize();

function renderFrame({ shot, k }) {
  const sh = PROLOGUE_SHOTS[shot];
  const cam = new THREE.PerspectiveCamera(sh.fov ?? 40, W / H, 0.1, 400);
  cam.position.set(
    THREE.MathUtils.lerp(sh.from[0], sh.to[0], k),
    THREE.MathUtils.lerp(sh.from[1], sh.to[1], k),
    THREE.MathUtils.lerp(sh.from[2], sh.to[2], k)
  );
  cam.lookAt(
    THREE.MathUtils.lerp(sh.lookFrom[0], sh.lookTo[0], k),
    THREE.MathUtils.lerp(sh.lookFrom[1], sh.lookTo[1], k),
    THREE.MathUtils.lerp(sh.lookFrom[2], sh.lookTo[2], k)
  );
  cam.updateMatrixWorld(true);
  const view = cam.matrixWorldInverse;
  const depth = new Float32Array(W * H).fill(1e18);
  const img = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const t = i / (W * H);
    img[i * 3] = 0.10 + t * 0.16;
    img[i * 3 + 1] = 0.10 + t * 0.12;
    img[i * 3 + 2] = 0.13 + t * 0.10;
  }
  const f = 1 / Math.tan(((cam.fov / 2) * Math.PI) / 180);
  const aspect = W / H;
  const v = new THREE.Vector3();
  const nrm = new THREE.Vector3();

  const draw = (geo, mw, baseColor, vertexColor, emissive) => {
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
          const sh2 = 0.30 + 1.15 * Math.pow(d1, 0.9) + 0.28 * d2;
          let r = baseColor.r, g = baseColor.g, b = baseColor.b;
          if (vertexColor && cA) {
            r = w0 * cA.getX(ia) + w1 * cA.getX(ib) + w2 * cA.getX(ic);
            g = w0 * cA.getY(ia) + w1 * cA.getY(ib) + w2 * cA.getY(ic);
            b = w0 * cA.getZ(ia) + w1 * cA.getZ(ib) + w2 * cA.getZ(ic);
          }
          if (emissive) {
            r = Math.min(1, r + emissive.r);
            g = Math.min(1, g + emissive.g);
            b = Math.min(1, b + emissive.b);
          }
          const fogT = Math.min(1, Math.max(0, (zz - 30) / 65));
          r = r * sh2 * (1 - fogT) + 0.29 * fogT;
          g = g * sh2 * (1 - fogT) + 0.28 * fogT;
          b = b * sh2 * (1 - fogT) + 0.34 * fogT;
          depth[o] = zz;
          img[o * 3] = r; img[o * 3 + 1] = g; img[o * 3 + 2] = b;
        }
      }
    }
  };

  const tmpM = new THREE.Matrix4();
  scene.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.material) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    const col = m.color || new THREE.Color(0.7, 0.7, 0.7);
    const em = m.emissive && m.emissiveIntensity > 0.5
      ? { r: m.emissive.r * 0.55, g: m.emissive.g * 0.55, b: m.emissive.b * 0.55 }
      : null;
    if (o.isInstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, tmpM);
        tmpM.premultiply(o.matrixWorld);
        draw(o.geometry, tmpM, col, false, em);
      }
    } else {
      draw(o.geometry, o.matrixWorld, col, !!m.vertexColors, em);
    }
  });

  const buf = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) {
    buf[i] = Math.round(Math.max(0, Math.min(1, Math.pow(Math.max(0, img[i]), 1 / 2.0))) * 255);
  }
  return Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]);
}

picks.forEach((pk, i) => {
  fs.writeFileSync(`/tmp/court-${i}.ppm`, renderFrame(pk));
  console.log(`wrote /tmp/court-${i}.ppm`);
});
