import * as THREE from 'three';
import { heightToNormalTexture } from '../scene/humanMaterials.ts';

/**
 * Grassland battlefield.
 *
 * The campaign board sends you to a place, so the fight has to happen in a
 * place. This builds a field with real light in it: a low warm sun throwing
 * long shadows, rolling hills beyond the killing ground, grass that catches the
 * light, a treeline, and the wreckage of the last army that stood here.
 *
 * The ground stays perfectly flat inside the play radius so every existing
 * physics, decal and body assumption keeps holding — the hills start where the
 * fighting stops.
 */

export interface GrassField {
  group: THREE.Group;
  /** decals parent — blood lives here so it survives the environment swap */
  bloodGroup: THREE.Group;
  setVisible(v: boolean): void;
  readonly active: boolean;
  playRadius: number;
  /** terrain height, 0 inside the arena, rolling outside */
  heightAt(x: number, z: number): number;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

let seed = 20260104;
function rand(): number {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}

const FLAT_R = 30;
const BLEND_R = 46;

/** Flat killing ground, hills beyond it. Shared by ground, grass, trees, props. */
export function fieldHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const k = THREE.MathUtils.smoothstep(r, FLAT_R, BLEND_R);
  if (k <= 0) return 0;
  const big = Math.sin(x * 0.031 + 1.1) * Math.cos(z * 0.027 - 0.4) * 6.2;
  const mid = Math.sin(x * 0.083 - z * 0.061) * 1.5;
  const small = Math.cos(x * 0.19 + z * 0.17) * 0.35;
  return (big + mid + small) * k;
}

/** Mottled grass albedo + blade-shaped height, converted to a normal map. */
function makeGroundTextures(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const [albedo, actx] = makeCanvas(S, S);
  const [height, hctx] = makeCanvas(S, S);
  const [rough, rctx] = makeCanvas(S, S);

  actx.fillStyle = '#5c6b38';
  actx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#dedede';
  rctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 220; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 18 + rand() * 90;
    const dark = rand() > 0.5;
    const g = actx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, dark ? 'rgba(58,74,34,0.45)' : 'rgba(118,132,66,0.40)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    actx.fillStyle = g;
    actx.beginPath();
    actx.arc(x, y, r, 0, Math.PI * 2);
    actx.fill();
  }

  for (let i = 0; i < 24000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const len = 2 + rand() * 7;
    const lean = (rand() - 0.5) * 3;
    const shade = 60 + Math.floor(rand() * 70);
    actx.strokeStyle = `rgba(${shade * 0.7},${shade + 30},${shade * 0.5},${0.18 + rand() * 0.3})`;
    actx.lineWidth = 0.8 + rand() * 0.8;
    actx.beginPath();
    actx.moveTo(x, y);
    actx.lineTo(x + lean, y - len);
    actx.stroke();

    const hv = 120 + Math.floor(rand() * 70);
    hctx.strokeStyle = `rgba(${hv},${hv},${hv},0.5)`;
    hctx.lineWidth = 1;
    hctx.beginPath();
    hctx.moveTo(x, y);
    hctx.lineTo(x + lean, y - len);
    hctx.stroke();
  }

  for (let i = 0; i < 60; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 6 + rand() * 26;
    const g = actx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(120,102,72,0.55)');
    g.addColorStop(1, 'rgba(120,102,72,0)');
    actx.fillStyle = g;
    actx.beginPath();
    actx.arc(x, y, r, 0, Math.PI * 2);
    actx.fill();
    rctx.fillStyle = 'rgba(255,255,255,0.5)';
    rctx.beginPath();
    rctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
    rctx.fill();
  }

  const map = new THREE.CanvasTexture(albedo);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(26, 26);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightToNormalTexture(height, 2.2);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(26, 26);

  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(26, 26);

  return { map, normalMap, roughnessMap };
}

function makeGrassTuftTexture(dark: boolean): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  for (let i = 0; i < 22; i++) {
    const baseX = 18 + rand() * (S - 36);
    const h = S * (0.45 + rand() * 0.5);
    const lean = (rand() - 0.5) * 34;
    const w = 2.4 + rand() * 3.2;
    const grd = ctx.createLinearGradient(baseX, S, baseX + lean, S - h);
    if (dark) {
      grd.addColorStop(0, `rgb(${30 + rand() * 14},${44 + rand() * 18},${20 + rand() * 10})`);
      grd.addColorStop(1, `rgb(${66 + rand() * 30},${88 + rand() * 34},${38 + rand() * 20})`);
    } else {
      grd.addColorStop(0, `rgb(${52 + rand() * 20},${66 + rand() * 26},${32 + rand() * 14})`);
      grd.addColorStop(1, `rgb(${118 + rand() * 54},${142 + rand() * 56},${62 + rand() * 34})`);
    }
    ctx.strokeStyle = grd;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, S);
    ctx.quadraticCurveTo(baseX + lean * 0.4, S - h * 0.55, baseX + lean, S - h);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Late-afternoon sky: warm horizon, thin cloud band, glow where the sun sits. */
function makeSkyTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2f4d75');
  g.addColorStop(0.34, '#6d8aa8');
  g.addColorStop(0.52, '#b8b6a4');
  g.addColorStop(0.62, '#e8c894');
  g.addColorStop(0.74, '#c9a878');
  g.addColorStop(1, '#7d7358');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // sun glow — the key light sits low in the west-north-west
  const sunX = W * 0.68;
  const sunY = H * 0.55;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, W * 0.22);
  glow.addColorStop(0, 'rgba(255,244,214,0.95)');
  glow.addColorStop(0.18, 'rgba(255,226,168,0.55)');
  glow.addColorStop(0.55, 'rgba(255,196,132,0.16)');
  glow.addColorStop(1, 'rgba(255,180,120,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // cloud bands
  for (let i = 0; i < 46; i++) {
    const x = rand() * W;
    const y = H * (0.12 + rand() * 0.4);
    const rx = 40 + rand() * 190;
    const ry = 5 + rand() * 16;
    const a = 0.03 + rand() * 0.10;
    ctx.fillStyle = `rgba(255,244,226,${a})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // darker underside just above the horizon
  for (let i = 0; i < 18; i++) {
    const x = rand() * W;
    const y = H * (0.44 + rand() * 0.1);
    ctx.fillStyle = `rgba(90,96,104,${0.05 + rand() * 0.07})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 60 + rand() * 160, 4 + rand() * 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

export function buildGrassField(scene: THREE.Scene): GrassField {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const R = 155;

  // ---------- ground with rolling hills outside the killing ground ----------
  const groundGeo = new THREE.PlaneGeometry(R * 2, R * 2, 110, 110);
  groundGeo.rotateX(-Math.PI / 2);
  const tex = makeGroundTextures();

  const pos = groundGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0x6f8446);
  const cDirt = new THREE.Color(0x8a7752);
  const cDark = new THREE.Color(0x44532a);
  const cFar = new THREE.Color(0x5d6b4a);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, fieldHeight(x, z));
    const d = Math.hypot(x, z);
    const patch = Math.sin(x * 0.32) * Math.cos(z * 0.27) * 0.5 + 0.5;
    const broad = Math.sin(x * 0.07 + 1.3) * Math.cos(z * 0.09 - 0.7) * 0.5 + 0.5;
    tmp.copy(cGrass).lerp(cDark, patch * 0.35 + broad * 0.42);
    const wear = Math.max(0, 1 - d / 26) * 0.55;
    tmp.lerp(cDirt, wear * (0.5 + patch * 0.5));
    // hills read cooler and hazier with distance
    tmp.lerp(cFar, Math.min(0.55, Math.max(0, (d - 60) / 120) * 0.7));
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  groundGeo.computeVertexNormals();

  const groundMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: tex.map,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: tex.roughnessMap,
    roughness: 0.95,
    metalness: 0,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  group.add(ground);

  // ---------- grass ----------
  const planeA = new THREE.PlaneGeometry(1, 1);
  planeA.translate(0, 0.5, 0);
  const planeB = planeA.clone();
  planeB.rotateY(Math.PI / 2);
  const tuftGeo = mergeTwo(planeA, planeB);

  const makeGrass = (count: number, tex2: THREE.CanvasTexture, tint: number, maxR: number, minS: number, scale: number) => {
    const mat = new THREE.MeshStandardMaterial({
      map: tex2,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0,
      color: tint,
    });
    const mesh = new THREE.InstancedMesh(tuftGeo, mat, count);
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.frustumCulled = false;
    // grass does not cast: alpha-tested shadows look like floating cards
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const r = 1.5 + Math.pow(rand(), 0.85) * maxR;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      p.set(x, fieldHeight(x, z), z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
      const s = minS + rand() * scale;
      scl.set(s * (1.1 + rand() * 0.6), s * (0.85 + rand() * 0.65), s);
      m4.compose(p, q, scl);
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
    return mesh;
  };

  makeGrass(11000, makeGrassTuftTexture(false), 0xbfc9a0, 74, 0.16, 0.26);
  makeGrass(1400, makeGrassTuftTexture(true), 0x9aa87c, 40, 0.3, 0.32);

  // ---------- scattered rock ----------
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x6c6a63,
    roughness: 0.88,
    metalness: 0.05,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
  });
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const ROCKS = 40;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const posv = new THREE.Vector3();
  for (let i = 0; i < ROCKS; i++) {
    const a = rand() * Math.PI * 2;
    const r = 14 + rand() * 80;
    const s = 0.18 + rand() * 0.55;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    posv.set(x, fieldHeight(x, z) + s * 0.35, z);
    q.setFromEuler(new THREE.Euler(rand(), rand() * Math.PI, rand() * 0.4));
    scl.set(s * 1.4, s, s * 1.2);
    m4.compose(posv, q, scl);
    rocks.setMatrixAt(i, m4);
  }
  rocks.instanceMatrix.needsUpdate = true;
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  group.add(rocks);

  // ---------- treeline ----------
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2f2a20, roughness: 0.95 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2d3f22, roughness: 0.95 });
  const TREES = 210;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.42, 5, 5), trunkMat, TREES);
  const canopies = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 7, 6), canopyMat, TREES);
  trunks.castShadow = true;
  canopies.castShadow = true;
  for (let i = 0; i < TREES; i++) {
    const a = rand() * Math.PI * 2;
    const r = 70 + rand() * 60;
    const s = 0.7 + rand() * 0.9;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = fieldHeight(x, z);
    posv.set(x, y + 2.5 * s, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
    scl.set(s, s, s);
    m4.compose(posv, q, scl);
    trunks.setMatrixAt(i, m4);
    posv.y = y + 8.4 * s;
    m4.compose(posv, q, scl);
    canopies.setMatrixAt(i, m4);
  }
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  group.add(trunks);
  group.add(canopies);

  // ---------- ridges on the horizon ----------
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x63705c, roughness: 1 });
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.2;
    const r = 185 + rand() * 70;
    const h = new THREE.Mesh(new THREE.ConeGeometry(46 + rand() * 48, 30 + rand() * 34, 7), hillMat);
    h.position.set(Math.cos(a) * r, -2, Math.sin(a) * r);
    h.rotation.y = rand() * Math.PI;
    group.add(h);
  }

  // ---------- the wreck of the last army ----------
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.92 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x6e171d, roughness: 0.85, side: THREE.DoubleSide });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.45, metalness: 0.7 });

  // spear-planted shields in a broken line
  for (let i = 0; i < 9; i++) {
    const x = -14 + i * 3.4 + (rand() - 0.5) * 1.2;
    const z = -16 + (rand() - 0.5) * 2.4;
    const y = fieldHeight(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 5), woodMat);
    pole.position.set(x, y + 0.75, z);
    pole.rotation.z = (rand() - 0.5) * 0.25;
    pole.castShadow = true;
    group.add(pole);
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 14), clothMat);
    shield.rotation.x = Math.PI / 2;
    shield.rotation.z = (rand() - 0.5) * 0.3;
    shield.position.set(x + (rand() - 0.5) * 0.2, y + 1.32, z + 0.05);
    shield.castShadow = true;
    group.add(shield);
  }

  // a burnt wagon
  {
    const x = 15;
    const z = -11;
    const y = fieldHeight(x, z);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 1.2), woodMat);
    bed.position.set(x, y + 0.62, z);
    bed.rotation.z = 0.16;
    bed.castShadow = true;
    bed.receiveShadow = true;
    group.add(bed);
    for (const dx of [-0.85, 0.85]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 12), woodMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(x + dx, y + 0.62, z + 0.62);
      wheel.castShadow = true;
      group.add(wheel);
    }
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.09, 0.09), woodMat);
    shaft.position.set(x - 2.0, y + 0.3, z + 0.2);
    shaft.rotation.z = 0.34;
    shaft.castShadow = true;
    group.add(shaft);
  }

  // two standards: yours and theirs
  const standard = (x: number, z: number, color: number) => {
    const y = fieldHeight(x, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.4, 6), woodMat);
    pole.position.set(x, y + 1.7, z);
    pole.castShadow = true;
    group.add(pole);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.7),
      new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide })
    );
    flag.position.set(x + 0.6, y + 3.0, z);
    flag.castShadow = true;
    group.add(flag);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 5), ironMat);
    tip.position.set(x, y + 3.5, z);
    group.add(tip);
  };
  standard(-7.5, 9.5, 0xc8a05a);
  standard(8.5, -13.5, 0xa0524c);

  // ---------- lighting ----------
  // low warm sun: long shadows across the grass
  const hemi = new THREE.HemisphereLight(0xa9c0dc, 0x4b5530, 0.45);
  group.add(hemi);

  const sun = new THREE.DirectionalLight(0xffd6a0, 2.75);
  sun.position.set(-52, 34, 42);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -46;
  sun.shadow.camera.right = 46;
  sun.shadow.camera.top = 46;
  sun.shadow.camera.bottom = -46;
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 190;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  group.add(sun);

  const keyTarget = new THREE.Object3D();
  group.add(keyTarget);
  sun.target = keyTarget;

  // gentle warm bounce from the sunlit grass
  const bounce = new THREE.DirectionalLight(0xffb877, 0.35);
  bounce.position.set(30, 8, -40);
  group.add(bounce);

  // ---------- environment swap ----------
  const skyTex = makeSkyTexture();
  const fieldFog = new THREE.Fog(0xc4b795, 55, 265);
  let savedFog: THREE.Fog | THREE.FogExp2 | null = null;
  let savedBg: THREE.Color | THREE.Texture | null = null;
  let savedEnv: THREE.Texture | null = null;

  const bloodGroup = new THREE.Group();
  bloodGroup.position.y = 0;
  group.add(bloodGroup);

  const api: GrassField = {
    group,
    bloodGroup,
    playRadius: FLAT_R,
    heightAt: fieldHeight,
    get active() {
      return group.visible;
    },
    setVisible(v: boolean) {
      if (v === group.visible) return;
      if (v) {
        savedFog = scene.fog;
        savedBg = scene.background as THREE.Color | THREE.Texture | null;
        savedEnv = scene.environment;
        scene.fog = fieldFog;
        scene.background = skyTex;
        scene.environment = skyTex;
        group.visible = true;
      } else {
        scene.fog = savedFog;
        scene.background = savedBg;
        scene.environment = savedEnv;
        group.visible = false;
      }
    },
  };

  return api;
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  const parts = [a.toNonIndexed(), b.toNonIndexed()];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (const g of parts) {
    const p = g.attributes.position;
    const nn = g.attributes.normal;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(nn.getX(i), nn.getY(i), nn.getZ(i));
      uvs.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}
