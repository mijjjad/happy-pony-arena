/**
 * Offline preview renderer (no browser in the sandbox).
 * Rasterises a three.js object graph to a PPM so we can eyeball the actual
 * geometry before it ever reaches WebGL.
 *
 *   node --experimental-strip-types scripts/render-object.mjs soldier
 *   node --experimental-strip-types scripts/render-object.mjs head
 *   convert /tmp/<name>-34.ppm /tmp/<name>-34.png
 */
import * as THREE from 'three';
import fs from 'node:fs';

const mode = process.argv[2] || 'soldier';
const W = 460;
const H = 660;

const mk = (hex) => new THREE.MeshStandardMaterial({ color: hex });

function fakeMats() {
  return {
    armorPlateBright: mk(0xa8b2c2),
    armorPlateBlack: mk(0x2c313b),
    armorMail: mk(0x525a66),
    tabardCrimson: mk(0x6e171d),
    human: {
      skins: [mk(0xd9a184), mk(0xb07f5c)],
      irises: [mk(0x4a6a8a)],
      pupil: mk(0x0a0a0a),
      eyeWhite: mk(0xe8e4dc),
      brow: mk(0x2a1c14),
      lip: mk(0x9c5c52),
      teeth: mk(0xe6e0d2),
      scar: mk(0xc89080),
      hairDark: mk(0x1e1410),
      hairGrey: mk(0x9a9490),
    },
  };
}

let root;
let label = mode;
if (mode === 'soldier') {
  const { SoldierCrowd } = await import('../src/battle/soldierCrowd.ts');
  const scene = new THREE.Scene();
  const crowd = new SoldierCrowd(scene, fakeMats(), 8);
  crowd.spawnBattle(2, 2, new THREE.Vector3(0, 0, 6), 24);
  // advance a little so the weapon arm is raised in a guard
  crowd.update(0.5, new THREE.Vector3(0, 0, 6), true);
  root = crowd.group;
} else {
  const { buildHumanHead } = await import('../src/combat/humanHead.ts');
  const rig = buildHumanHead(fakeMats(), { hair: 'short', beard: 'stubble' });
  root = rig.group;
}
root.updateMatrixWorld(true);

function render(rotY, rotX, file, zoom = 1) {
  const depth = new Float32Array(W * H).fill(-1e9);
  const img = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    img[i * 3] = 0.10;
    img[i * 3 + 1] = 0.11;
    img[i * 3 + 2] = 0.14;
  }
  const cy = Math.cos(rotY), sy = Math.sin(rotY), cx = Math.cos(rotX), sx = Math.sin(rotX);
  const rot = (v, out) => {
    const x = v.x * cy + v.z * sy;
    const z = -v.x * sy + v.z * cy;
    const y = v.y;
    out.set(x, y * cx - z * sx, y * sx + z * cx);
    return out;
  };
  const scale = 640 * zoom;
  const ox = W / 2;
  const oy = mode === 'soldier' ? H * 0.93 : H * 0.55;
  const L1 = new THREE.Vector3(0.45, 0.62, 0.72).normalize();
  const L2 = new THREE.Vector3(-0.7, 0.1, 0.35).normalize();
  const L3 = new THREE.Vector3(0.1, 0.35, -1).normalize();

  const v = new THREE.Vector3();
  const vn = new THREE.Vector3();
  const mat = new THREE.Matrix4();

  const draw = (geo, matrixWorld, color) => {
    const p = geo.attributes.position;
    const nAttr = geo.attributes.normal;
    if (!p || !nAttr) return;
    const P = [];
    const N = [];
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(matrixWorld);
      P.push(rot(v, new THREE.Vector3()));
      vn.set(nAttr.getX(i), nAttr.getY(i), nAttr.getZ(i)).transformDirection(matrixWorld);
      N.push(rot(vn, new THREE.Vector3()));
    }
    const idx = geo.index;
    const tris = idx ? idx.count / 3 : p.count / 3;
    for (let t = 0; t < tris; t++) {
      const ia = idx ? idx.getX(t * 3) : t * 3;
      const ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      const A = P[ia], B = P[ib], C = P[ic];
      const ax = ox + A.x * scale, ay = oy - A.y * scale;
      const bx = ox + B.x * scale, by = oy - B.y * scale;
      const cx2 = ox + C.x * scale, cy2 = oy - C.y * scale;
      const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx2)));
      const maxx = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx2)));
      const miny = Math.max(0, Math.floor(Math.min(ay, by, cy2)));
      const maxy = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy2)));
      if (maxx < minx || maxy < miny) continue;
      const d = ax * (by - cy2) + bx * (cy2 - ay) + cx2 * (ay - by);
      if (Math.abs(d) < 1e-9) continue;
      for (let y = miny; y <= maxy; y++) {
        for (let x = minx; x <= maxx; x++) {
          const w0 = ((by - cy2) * (x - cx2) + (cx2 - bx) * (y - cy2)) / d;
          const w1 = ((cy2 - ay) * (x - cx2) + (ax - cx2) * (y - cy2)) / d;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          const z = w0 * A.z + w1 * B.z + w2 * C.z;
          const o = y * W + x;
          if (z <= depth[o]) continue;
          const nx = w0 * N[ia].x + w1 * N[ib].x + w2 * N[ic].x;
          const ny = w0 * N[ia].y + w1 * N[ib].y + w2 * N[ic].y;
          const nz = w0 * N[ia].z + w1 * N[ib].z + w2 * N[ic].z;
          if (nz < -0.05) continue;
          const nl = Math.hypot(nx, ny, nz) || 1;
          const d1 = Math.max(0, (nx * L1.x + ny * L1.y + nz * L1.z) / nl);
          const d2 = Math.max(0, (nx * L2.x + ny * L2.y + nz * L2.z) / nl);
          const d3 = Math.max(0, (nx * L3.x + ny * L3.y + nz * L3.z) / nl);
          const sh = 0.18 + 0.95 * Math.pow(d1, 1.1) + 0.25 * d2 + 0.32 * Math.pow(d3, 2.6);
          depth[o] = z;
          img[o * 3] = color.r * sh;
          img[o * 3 + 1] = color.g * sh;
          img[o * 3 + 2] = color.b * sh;
        }
      }
    }
  };

  root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.material === null) return;
    const color = o.material.color || new THREE.Color(0.7, 0.7, 0.7);
    const mw = new THREE.Matrix4();
    if (o.isInstancedMesh) {
      const count = Math.min(o.count, 3);
      for (let i = 0; i < count; i++) {
        o.getMatrixAt(i, mat);
        mw.multiplyMatrices(o.matrixWorld, mat);
        draw(o.geometry, mw, color);
      }
    } else {
      draw(o.geometry, o.matrixWorld, color);
    }
  });

  const buf = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) {
    buf[i] = Math.round(Math.max(0, Math.min(1, Math.pow(Math.max(0, img[i]), 1 / 2.1))) * 255);
  }
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]));
  console.log('wrote', file);
}

const zoom = mode === 'soldier' ? 0.30 : 1;
render(0.5, 0.06, `/tmp/${label}-34.ppm`, zoom);
render(0.0, 0.02, `/tmp/${label}-front.ppm`, zoom);
render(1.55, 0.02, `/tmp/${label}-side.ppm`, zoom);
