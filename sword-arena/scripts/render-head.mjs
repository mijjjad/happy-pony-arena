import * as THREE from 'three';
import { buildHumanHead } from '../src/combat/humanHead.ts';
import fs from 'node:fs';

const W = 520, H = 640;
const mk = (hex) => new THREE.MeshStandardMaterial({ color: hex });
const mats = {
  skins: [mk(0xd9a184)], irises: [mk(0x4a6a8a)], pupil: mk(0x0a0a0a),
  eyeWhite: mk(0xe8e4dc), brow: mk(0x2a1c14), lip: mk(0x9c5c52),
  teeth: mk(0xe6e0d2), scar: mk(0xc89080), hairDark: mk(0x1e1410),
  hairGrey: mk(0x9a9490), rawFlesh: mk(0x8a1a1a), bone: mk(0xe0d8c0),
  tongue: mk(0x8a2a2a), bloodWet: mk(0x5f0409),
};
const OPTS = JSON.parse(process.env.HEADOPTS || '{}');
const rig = buildHumanHead(mats, { skinIndex: 0, irisIndex: 0, hair: 'short', beard: 'stubble', ...OPTS });
rig.group.updateMatrixWorld(true);

function render(rotY, rotX, file) {
  const depth = new Float32Array(W * H).fill(-1e9);
  const img = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) { img[i*3]=0.10; img[i*3+1]=0.11; img[i*3+2]=0.14; }
  const cy = Math.cos(rotY), sy = Math.sin(rotY), cx = Math.cos(rotX), sx = Math.sin(rotX);
  const rot = (v) => {
    const x = v.x*cy + v.z*sy, z = -v.x*sy + v.z*cy, y = v.y;
    return new THREE.Vector3(x, y*cx - z*sx, y*sx + z*cx);
  };
  const camOff = new THREE.Vector3(0, -0.012, 0);
  const scale = 1450, ox = W/2, oy = H*0.55;
  const L1 = new THREE.Vector3(0.45, 0.62, 0.72).normalize();
  const L2 = new THREE.Vector3(-0.7, 0.10, 0.35).normalize();
  const L3 = new THREE.Vector3(0.1, 0.35, -1).normalize();

  rig.group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const p = g.attributes.position, n = g.attributes.normal;
    if (!n) return;
    const col = o.material.color;
    const P = [], N = [];
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(o.matrixWorld).sub(camOff);
      const nn = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).transformDirection(o.matrixWorld);
      P.push(rot(v)); N.push(rot(nn));
    }
    const idx = g.index;
    const tris = idx ? idx.count/3 : p.count/3;
    for (let t = 0; t < tris; t++) {
      const ia = idx?idx.getX(t*3):t*3, ib = idx?idx.getX(t*3+1):t*3+1, ic = idx?idx.getX(t*3+2):t*3+2;
      const A = P[ia], B = P[ib], C = P[ic];
      const ax = ox + A.x*scale, ay = oy - A.y*scale;
      const bx = ox + B.x*scale, by = oy - B.y*scale;
      const cx2 = ox + C.x*scale, cy2 = oy - C.y*scale;
      const minx = Math.max(0, Math.floor(Math.min(ax,bx,cx2))), maxx = Math.min(W-1, Math.ceil(Math.max(ax,bx,cx2)));
      const miny = Math.max(0, Math.floor(Math.min(ay,by,cy2))), maxy = Math.min(H-1, Math.ceil(Math.max(ay,by,cy2)));
      if (maxx < minx || maxy < miny) continue;
      const d = ax*(by-cy2) + bx*(cy2-ay) + cx2*(ay-by);
      if (Math.abs(d) < 1e-9) continue;
      for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
        const w0 = ((by-cy2)*(x-cx2) + (cx2-bx)*(y-cy2)) / d;
        const w1 = ((cy2-ay)*(x-cx2) + (ax-cx2)*(y-cy2)) / d;
        const w2 = 1-w0-w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0*A.z + w1*B.z + w2*C.z;
        const o2 = y*W + x;
        if (z <= depth[o2]) continue;
        const nx = w0*N[ia].x + w1*N[ib].x + w2*N[ic].x;
        const ny = w0*N[ia].y + w1*N[ib].y + w2*N[ic].y;
        const nz = w0*N[ia].z + w1*N[ib].z + w2*N[ic].z;
        if (nz < -0.05) continue;
        const nl = Math.hypot(nx,ny,nz) || 1;
        const d1 = Math.max(0,(nx*L1.x+ny*L1.y+nz*L1.z)/nl);
        const d2 = Math.max(0,(nx*L2.x+ny*L2.y+nz*L2.z)/nl);
        const d3 = Math.max(0,(nx*L3.x+ny*L3.y+nz*L3.z)/nl);
        const sh = 0.18 + 0.95*Math.pow(d1,1.1) + 0.25*d2 + 0.32*Math.pow(d3,2.6);
        depth[o2] = z;
        img[o2*3]   = col.r*sh;
        img[o2*3+1] = col.g*sh;
        img[o2*3+2] = col.b*sh;
      }
    }
  });
  const buf = Buffer.alloc(W*H*3);
  for (let i = 0; i < W*H*3; i++) buf[i] = Math.round(Math.max(0,Math.min(1,Math.pow(Math.max(0,img[i]),1/2.1)))*255);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), buf]));
  console.log('wrote', file);
}
const pre = process.env.HEADPRE || 'full';
render(0.62, 0.05, `/tmp/${pre}-34.ppm`);
render(0.0, 0.02, `/tmp/${pre}-front.ppm`);
render(1.55, 0.02, `/tmp/${pre}-side.ppm`);
