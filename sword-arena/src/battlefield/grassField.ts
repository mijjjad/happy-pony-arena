import * as THREE from 'three';
import { heightToNormalTexture } from '../scene/humanMaterials.ts';

/**
 * Grassland battlefield.
 *
 * The campaign board sends you to a place, so the fight has to happen in a
 * place. This builds a field — real grass normals, wind-cut tufts, worn dirt,
 * a treeline on the horizon — and swaps in against the cathedral without
 * touching any combat code (the ground stays flat at y=0 so every existing
 * decal, body and physics assumption keeps holding).
 */

export interface GrassField {
  group: THREE.Group;
  /** decals parent — blood lives here so it survives the environment swap */
  bloodGroup: THREE.Group;
  setVisible(v: boolean): void;
  readonly active: boolean;
  playRadius: number;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')!];
}

let seed = 20260104;
function rand(): number {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}

/** Mottled grass albedo + blade-shaped height, converted to a normal map. */
function makeGroundTextures(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const [albedo, actx] = makeCanvas(S);
  const [height, hctx] = makeCanvas(S);
  const [rough, rctx] = makeCanvas(S);

  actx.fillStyle = '#5c6b38';
  actx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#808080';
  hctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#dedede';
  rctx.fillRect(0, 0, S, S);

  // large tonal patches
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

  // individual blades: tall thin strokes in both colour and height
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

  // dry earth patches showing through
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

/** A blade cluster drawn on a transparent canvas, used for alpha-tested tufts. */
function makeGrassTuftTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S);
  ctx.clearRect(0, 0, S, S);
  for (let i = 0; i < 22; i++) {
    const baseX = 18 + rand() * (S - 36);
    const h = S * (0.45 + rand() * 0.5);
    const lean = (rand() - 0.5) * 34;
    const w = 2.4 + rand() * 3.2;
    const grd = ctx.createLinearGradient(baseX, S, baseX + lean, S - h);
    grd.addColorStop(0, `rgb(${44 + rand() * 18},${58 + rand() * 24},${28 + rand() * 12})`);
    grd.addColorStop(1, `rgb(${96 + rand() * 46},${120 + rand() * 50},${52 + rand() * 30})`);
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

function makeSkyTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#4d6b8c');
  g.addColorStop(0.42, '#8fa6b8');
  g.addColorStop(0.68, '#c8c2ab');
  g.addColorStop(1, '#9aa184');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

export function buildGrassField(scene: THREE.Scene): GrassField {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const R = 150;

  // ---------- ground ----------
  const groundGeo = new THREE.PlaneGeometry(R * 2, R * 2, 80, 80);
  groundGeo.rotateX(-Math.PI / 2);
  const tex = makeGroundTextures();

  // vertex colour: worn dirt where the armies will meet, greener further out
  const pos = groundGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color(0x6f8446);
  const cDirt = new THREE.Color(0x8a7752);
  const cDark = new THREE.Color(0x44532a);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const d = Math.hypot(x, z);
    const patch = Math.sin(x * 0.32) * Math.cos(z * 0.27) * 0.5 + 0.5;
    const broad = Math.sin(x * 0.07 + 1.3) * Math.cos(z * 0.09 - 0.7) * 0.5 + 0.5;
    tmp.copy(cGrass).lerp(cDark, patch * 0.35 + broad * 0.42);
    const wear = Math.max(0, 1 - d / 26) * 0.55;
    tmp.lerp(cDirt, wear * (0.5 + patch * 0.5));
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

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

  // ---------- grass tufts ----------
  const tuftTex = makeGrassTuftTexture();
  const tuftMat = new THREE.MeshStandardMaterial({
    map: tuftTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0,
    color: 0xbfc9a0,
  });
  const planeA = new THREE.PlaneGeometry(1, 1);
  planeA.translate(0, 0.5, 0);
  const planeB = planeA.clone();
  planeB.rotateY(Math.PI / 2);
  const tuftGeo = mergeTwo(planeA, planeB);

  const TUFTS = 9000;
  const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, TUFTS);
  tufts.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  tufts.frustumCulled = false;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const posv = new THREE.Vector3();
  for (let i = 0; i < TUFTS; i++) {
    // ring density: thick around the fighting ground, thinner far away
    const a = rand() * Math.PI * 2;
    // dense where the fighting happens, thinning out towards the treeline
    const r = 1.5 + Math.pow(rand(), 0.85) * 72;
    posv.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
    const s = 0.16 + rand() * 0.26;
    scl.set(s * (1.1 + rand() * 0.6), s * (0.85 + rand() * 0.65), s);
    m4.compose(posv, q, scl);
    tufts.setMatrixAt(i, m4);
  }
  tufts.instanceMatrix.needsUpdate = true;
  group.add(tufts);

  // ---------- scattered rock ----------
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x6c6a63,
    roughness: 0.88,
    metalness: 0.05,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
  });
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const ROCKS = 34;
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
  for (let i = 0; i < ROCKS; i++) {
    const a = rand() * Math.PI * 2;
    const r = 14 + rand() * 70;
    const s = 0.18 + rand() * 0.5;
    posv.set(Math.cos(a) * r, s * 0.4, Math.sin(a) * r);
    q.setFromEuler(new THREE.Euler(rand(), rand() * Math.PI, rand() * 0.4));
    scl.set(s * 1.4, s, s * 1.2);
    m4.compose(posv, q, scl);
    rocks.setMatrixAt(i, m4);
  }
  rocks.instanceMatrix.needsUpdate = true;
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  group.add(rocks);

  // ---------- treeline on the horizon ----------
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2f2a20, roughness: 0.95 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2d3f22, roughness: 0.95 });
  const TREES = 190;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.42, 5, 5), trunkMat, TREES);
  const canopies = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 7, 6), canopyMat, TREES);
  for (let i = 0; i < TREES; i++) {
    const a = rand() * Math.PI * 2;
    const r = 74 + rand() * 52;
    const s = 0.7 + rand() * 0.8;
    posv.set(Math.cos(a) * r, 2.5 * s, Math.sin(a) * r);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
    scl.set(s, s, s);
    m4.compose(posv, q, scl);
    trunks.setMatrixAt(i, m4);
    posv.y = (5 + 3.4) * s;
    m4.compose(posv, q, scl);
    canopies.setMatrixAt(i, m4);
  }
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  group.add(trunks);
  group.add(canopies);

  // ---------- distant hills ----------
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x5a6a58, roughness: 1, fog: true });
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.2;
    const r = 175 + rand() * 60;
    const h = new THREE.Mesh(new THREE.ConeGeometry(40 + rand() * 40, 26 + rand() * 30, 7), hillMat);
    h.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    h.rotation.y = rand() * Math.PI;
    group.add(h);
  }

  // ---------- lighting ----------
  const hemi = new THREE.HemisphereLight(0xbcd0e8, 0x53603a, 1.0);
  group.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d2, 2.6);
  sun.position.set(-38, 52, 30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -34;
  sun.shadow.camera.right = 34;
  sun.shadow.camera.top = 34;
  sun.shadow.camera.bottom = -34;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 160;
  sun.shadow.bias = -0.0008;
  group.add(sun);

  const keyTarget = new THREE.Object3D();
  group.add(keyTarget);
  sun.target = keyTarget;

  // ---------- environment swap ----------
  const skyTex = makeSkyTexture();
  const fieldFog = new THREE.Fog(0xa9b3ac, 60, 240);
  let savedFog: THREE.Fog | THREE.FogExp2 | null = null;
  let savedBg: THREE.Color | THREE.Texture | null = null;
  let savedEnv: THREE.Texture | null = null;

  const bloodGroup = new THREE.Group();
  bloodGroup.position.y = 0;
  group.add(bloodGroup);

  const api: GrassField = {
    group,
    bloodGroup,
    playRadius: 30,
    get active() {
      return group.visible;
    },
    setVisible(v: boolean) {
      if (v === api.active) return;
      if (v) {
        savedFog = scene.fog;
        savedBg = scene.background as THREE.Color | THREE.Texture | null;
        savedEnv = scene.environment;
        scene.fog = fieldFog;
        scene.background = skyTex;
        scene.environment = null;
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
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
      normals.push(n.getX(i), n.getY(i), n.getZ(i));
      uvs.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  merged.computeBoundingSphere();
  return merged;
}
