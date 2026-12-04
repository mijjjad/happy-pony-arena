import * as THREE from 'three';

/**
 * 演武庭 · The training courtyard.
 *
 * Prologue set. Same contract as the grassland battlefield so it can be swapped
 * in against the cathedral without touching combat code: a flat killing ground
 * (radius 10.5), its own lights, its own blood decal parent.
 *
 * Everything is procedural but built the way a set is dressed: worn stone
 * paving, a plastered wall with a tiled cap, a plum tree dropping petals, stone
 * lanterns lit for dusk, a weapon rack, bamboo, and the pell the brothers have
 * been beating on since they could hold a stick.
 */

export interface Courtyard {
  group: THREE.Group;
  bloodGroup: THREE.Group;
  setVisible(v: boolean): void;
  readonly active: boolean;
  playRadius: number;
  /** the pell the camera orbits */
  pell: THREE.Vector3;
  /** warm light flicker for lanterns */
  update(dt: number): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

let seed = 771132;
function rand(): number {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}

/** Worn granite paving: mottled grey with mortar joints and moss in the seams. */
function pavingTexture(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const [h, hctx] = makeCanvas(S, S);

  ctx.fillStyle = '#6a6459';
  ctx.fillRect(0, 0, S, S);
  hctx.fillStyle = '#909090';
  hctx.fillRect(0, 0, S, S);

  const cell = 128;
  for (let gy = 0; gy < 4; gy++) {
    for (let gx = 0; gx < 4; gx++) {
      const ox = gx * cell + (gy % 2) * 64;
      const oy = gy * cell;
      const tone = 0.72 + rand() * 0.4;
      const base = Math.floor(104 * tone);
      ctx.fillStyle = `rgb(${base},${base - 4},${base - 14})`;
      ctx.fillRect(ox + 3, oy + 3, cell - 6, cell - 6);
      // chipped edges and grain
      for (let i = 0; i < 90; i++) {
        const x = ox + 4 + rand() * (cell - 8);
        const y = oy + 4 + rand() * (cell - 8);
        const g = 0.65 + rand() * 0.5;
        ctx.fillStyle = `rgba(${Math.floor(96 * g)},${Math.floor(92 * g)},${Math.floor(84 * g)},0.5)`;
        ctx.fillRect(x, y, 1 + rand() * 4, 1 + rand() * 3);
      }
      hctx.fillStyle = '#b4b4b4';
      hctx.fillRect(ox + 3, oy + 3, cell - 6, cell - 6);
    }
  }
  // moss in the joints
  for (let i = 0; i < 260; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 4 + rand() * 12);
    g.addColorStop(0, 'rgba(64,80,44,0.55)');
    g.addColorStop(1, 'rgba(64,80,44,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(6, 6);
  map.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(h);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(6, 6);
  return { map, normalMap };
}

/** A single blossom-loaded twig cluster on a transparent quad. */
function blossomTexture(): THREE.MeshStandardMaterial {
  const S = 160;
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  // five-petal plum blossoms, drawn in white so instance colour tints them
  const bloom = (bx: number, by: number, r: number, petals: number, rot: number, alpha: number) => {
    for (let p = 0; p < petals; p++) {
      const a = rot + (p / petals) * Math.PI * 2;
      const px = bx + Math.cos(a) * r * 0.62;
      const py = by + Math.sin(a) * r * 0.62;
      const g = ctx.createRadialGradient(px, py, 0, px, py, r * 0.62);
      g.addColorStop(0, `rgba(255,248,247,${alpha})`);
      g.addColorStop(0.55, `rgba(255,232,236,${alpha * 0.92})`);
      g.addColorStop(1, 'rgba(255,225,232,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
    // warm stamen heart
    const hg = ctx.createRadialGradient(bx, by, 0, bx, by, r * 0.3);
    hg.addColorStop(0, `rgba(226,180,96,${alpha})`);
    hg.addColorStop(1, 'rgba(226,180,96,0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(bx, by, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
  };
  bloom(80, 80, 34, 5, 0.3, 1);
  bloom(38, 50, 24, 5, 1.1, 0.98);
  bloom(120, 44, 21, 5, 0.6, 0.96);
  bloom(104, 120, 23, 5, 2.0, 0.94);
  bloom(42, 122, 19, 5, 0.15, 0.9);
  bloom(80, 30, 15, 5, 0.9, 0.8);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.35,
    depthWrite: true,
    side: THREE.DoubleSide,
    roughness: 0.72,
    emissive: 0x2a1b20,
    emissiveIntensity: 0.22,
  });
}

/** Lime plaster with stains running down from the cap tiles. */
function plasterTexture(): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#cfc6b2';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 150; i++) {
    const x = rand() * S;
    const y = rand() * S * 0.8;
    const r = 8 + rand() * 60;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${150 + rand() * 40},${140 + rand() * 30},${118 + rand() * 30},0.35)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // rain streaks from the top edge
  for (let i = 0; i < 70; i++) {
    const x = rand() * S;
    const w = 1 + rand() * 3;
    const len = 40 + rand() * 220;
    const g = ctx.createLinearGradient(x, 0, x, len);
    g.addColorStop(0, 'rgba(96,90,74,0.30)');
    g.addColorStop(1, 'rgba(96,90,74,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, w, len);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.repeat.set(3, 1);
  return tex;
}

/** Dusk sky: cold blue overhead, ember band at the horizon. */
function duskSkyTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#1d2b45');
  g.addColorStop(0.38, '#3f5375');
  g.addColorStop(0.58, '#8d7f83');
  g.addColorStop(0.72, '#d59a6a');
  g.addColorStop(0.84, '#8a5b47');
  g.addColorStop(1, '#2b2320');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.28, H * 0.72, 0, W * 0.28, H * 0.72, W * 0.3);
  glow.addColorStop(0, 'rgba(255,206,150,0.55)');
  glow.addColorStop(1, 'rgba(255,180,120,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

export interface CourtyardTextures {
  paving: string; plaster: string; wood: string; roof: string;
  pavingNormal: string; plasterNormal: string; woodNormal: string; roofNormal: string;
  pavingRoughness: string; plasterRoughness: string; woodRoughness: string; roofRoughness: string;
}

export function buildCourtyard(scene: THREE.Scene, images?: CourtyardTextures): Courtyard {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const paving = pavingTexture();
  const plaster = plasterTexture();
  // Keep procedural textures as fallback if an image fails or is unavailable.
  const loadColor = (url: string, repeatX: number, repeatY: number, apply: (texture: THREE.Texture) => void) => {
    new THREE.TextureLoader().load(url, texture => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(repeatX, repeatY);
      texture.anisotropy = 4;
      apply(texture);
    }, undefined, () => { /* Retain procedural/solid fallback. */ });
  };
  const loadData = (url: string, repeatX: number, repeatY: number, apply: (texture: THREE.Texture) => void) => {
    new THREE.TextureLoader().load(url, texture => {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(repeatX, repeatY);
      texture.anisotropy = 4;
      apply(texture);
    }, undefined, () => { /* Keep authored procedural fallback on load failure. */ });
  };
  const R = 10.5;

  // ---------- ground: stone paving inside, packed earth outside ----------
  const groundGeo = new THREE.CircleGeometry(58, 72);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.MeshStandardMaterial({
    map: paving.map,
    normalMap: paving.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.94,
    metalness: 0,
    color: 0xb9b2a2,
  });
  if (images) loadColor(images.paving, 9, 9, tex => {
    groundMat.map = tex;
    // The procedural paving normals don't match the authored stones.
    groundMat.color.set(0xffffff);
    groundMat.needsUpdate = true;
  });
  if (images) {
    loadData(images.pavingNormal, 9, 9, tex => { groundMat.normalMap = tex; groundMat.normalScale.set(0.16, 0.16); groundMat.needsUpdate = true; });
    loadData(images.pavingRoughness, 9, 9, tex => { groundMat.roughnessMap = tex; groundMat.roughness = 0.96; groundMat.needsUpdate = true; });
  }
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  group.add(ground);

  // a darker ring of packed earth where years of feet have worn the stone
  const wornGeo = new THREE.RingGeometry(3.2, 6.4, 48);
  wornGeo.rotateX(-Math.PI / 2);
  const wornMat = new THREE.MeshStandardMaterial({
    color: 0x6d6152,
    roughness: 1,
    transparent: true,
    opacity: 0.45,
  });
  const worn = new THREE.Mesh(wornGeo, wornMat);
  worn.position.y = 0.004;
  worn.receiveShadow = true;
  group.add(worn);

  // ---------- perimeter wall ----------
  const wallMat = new THREE.MeshStandardMaterial({
    map: plaster,
    normalMap: paving.normalMap,
    normalScale: new THREE.Vector2(0.25, 0.25),
    roughness: 0.9,
    color: 0xd8cfba,
  });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x3f4148, roughness: 0.7 });
  if (images) {
    loadColor(images.plaster, 1, 1, tex => { wallMat.map = tex; wallMat.color.set(0xffffff); wallMat.needsUpdate = true; });
    loadData(images.plasterNormal, 1, 1, tex => { wallMat.normalMap = tex; wallMat.normalScale.set(0.10, 0.10); wallMat.needsUpdate = true; });
    loadData(images.plasterRoughness, 1, 1, tex => { wallMat.roughnessMap = tex; wallMat.roughness = 0.94; wallMat.needsUpdate = true; });
    loadColor(images.roof, 1, 1, tex => { capMat.map = tex; capMat.color.set(0xffffff); capMat.needsUpdate = true; });
    loadData(images.roofNormal, 1, 1, tex => { capMat.normalMap = tex; capMat.normalScale.set(0.14, 0.14); capMat.needsUpdate = true; });
    loadData(images.roofRoughness, 1, 1, tex => { capMat.roughnessMap = tex; capMat.roughness = 0.9; capMat.needsUpdate = true; });
  }
  const WALL_R = 17;
  const SEG = 26;
  for (let i = 0; i < SEG; i++) {
    const a0 = (i / SEG) * Math.PI * 2;
    const a1 = ((i + 1) / SEG) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    // leave a gap for the gate on the -Z side
    const gateGap = Math.abs(((am - -Math.PI / 2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.16;
    if (gateGap) continue;
    const len = WALL_R * Math.abs(a1 - a0) + 0.25;
    const h = 2.35;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.42), wallMat);
    wall.position.set(Math.cos(am) * WALL_R, h / 2, Math.sin(am) * WALL_R);
    wall.rotation.y = -am + Math.PI / 2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(len + 0.16, 0.14, 0.62), capMat);
    cap.position.set(Math.cos(am) * WALL_R, h + 0.06, Math.sin(am) * WALL_R);
    cap.rotation.y = -am + Math.PI / 2;
    cap.castShadow = true;
    group.add(cap);
  }

  // ---------- gate ----------
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x4b3826, roughness: 0.88 });
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.92 });
  if (images) loadColor(images.wood, 1, 1, tex => {
    woodMat.map = tex; woodMat.color.set(0xffffff); woodMat.needsUpdate = true;
    beamMat.map = tex; beamMat.color.set(0xaaaaaa); beamMat.needsUpdate = true;
  });
  if (images) {
    loadData(images.woodNormal, 1, 1, tex => { woodMat.normalMap = tex; woodMat.normalScale.set(0.18, 0.18); beamMat.normalMap = tex; beamMat.normalScale.set(0.18, 0.18); woodMat.needsUpdate = beamMat.needsUpdate = true; });
    loadData(images.woodRoughness, 1, 1, tex => { woodMat.roughnessMap = tex; beamMat.roughnessMap = tex; woodMat.roughness = beamMat.roughness = 0.92; woodMat.needsUpdate = beamMat.needsUpdate = true; });
  }
  {
    const gz = -WALL_R;
    for (const px of [-1.9, 1.9]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, 3.2, 0.34), beamMat);
      post.position.set(px, 1.6, gz);
      post.castShadow = true;
      group.add(post);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.34, 0.4), beamMat);
    lintel.position.set(0, 3.2, gz);
    lintel.castShadow = true;
    group.add(lintel);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.16, 1.5), capMat);
    roof.position.set(0, 3.45, gz);
    roof.rotation.x = -0.12;
    roof.castShadow = true;
    group.add(roof);
    // The leaves stand OPEN, hinges at the posts, boards parallel to the wall:
    // the low shot 2 dollies straight through this 2.9 m gap. Closed (and
    // therefore camera-proof) leaves were the reason the gate read as a wall.
    const studMat = new THREE.MeshStandardMaterial({ color: 0x8a7a4a, metalness: 0.8, roughness: 0.4 });
    for (const side of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(side * 1.72, 0, gz + 0.3);
      // swung almost flat back against the inner face of the wall
      hinge.rotation.y = side * -1.42;
      group.add(hinge);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.9, 0.12), woodMat);
      leaf.position.set(side * -0.8, 1.5, 0);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      hinge.add(leaf);
      for (const row of [0.9, 1.45]) {
        for (let k = 0; k < 4; k++) {
          const stud = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 6), studMat);
          stud.position.set(side * -(0.35 + k * 0.38), row + (k % 2) * 0.12, 0.075);
          hinge.add(stud);
        }
      }
      // iron strap across each leaf
      const strap = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.09, 0.03), studMat);
      strap.position.set(side * -0.8, 1.72, 0.07);
      hinge.add(strap);
    }
  }

  // ---------- plum tree ----------
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.95 });
  const blossomMat = new THREE.MeshStandardMaterial({
    color: 0xe8c7cf,
    roughness: 0.75,
    emissive: 0x3a2028,
    emissiveIntensity: 0.25,
    side: THREE.DoubleSide,
  });
  const treeX = -8.2;
  const treeZ = -5.5;
  {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.32, 2.6, 7), barkMat);
    trunk.position.set(treeX, 1.3, treeZ);
    trunk.rotation.z = 0.16;
    trunk.castShadow = true;
    group.add(trunk);

    const branch = (x: number, y: number, z: number, len: number, pitch: number, yaw: number, r: number) => {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r, len, 5), barkMat);
      b.position.set(x + Math.sin(yaw) * Math.cos(pitch) * len * 0.5, y + Math.sin(pitch) * len * 0.5, z + Math.cos(yaw) * Math.cos(pitch) * len * 0.5);
      b.rotation.set(pitch, yaw, 0, 'YXZ');
      b.castShadow = true;
      group.add(b);
      return new THREE.Vector3(
        x + Math.sin(yaw) * Math.cos(pitch) * len,
        y + Math.sin(pitch) * len,
        z + Math.cos(yaw) * Math.cos(pitch) * len
      );
    };

    const ends: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const yaw = (i / 6) * Math.PI * 2 + 0.3;
      const e = branch(treeX, 2.35, treeZ, 1.55, 0.62 + rand() * 0.3, yaw, 0.1);
      ends.push(e);
      // a second, thinner fork off each limb
      branch(e.x, e.y, e.z, 1.1, 0.25 + rand() * 0.4, yaw + (rand() - 0.5) * 1.5, 0.055);
    }

    // the crown: blossoms are tiny instanced quads with a real petal texture,
    // not 130 shaded spheres. Big smooth spheres read as balloons at close
    // range; a dense cloud of small alpha-cut petals keeps the silhouette soft
    // and lets the low sun rim through it.
    const petalMat = blossomTexture();
    const COUNT = 1900;
    const quad = new THREE.PlaneGeometry(0.3, 0.3);
    const clusters = new THREE.InstancedMesh(quad, petalMat, COUNT);
    clusters.frustumCulled = false;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const eul = new THREE.Euler();
    const col = new THREE.Color();
    for (let i = 0; i < COUNT; i++) {
      // shells: dense inner mass + a thin outer haze so the edge breaks up
      const shell = rand() < 0.74 ? 0.8 : 1.05;
      const a = rand() * Math.PI * 2;
      const r = (0.3 + Math.sqrt(rand()) * 1.95) * shell;
      const up = (rand() - 0.22) * 1.35 * shell;
      pos.set(
        treeX + Math.cos(a) * r,
        3.35 + up,
        treeZ + Math.sin(a) * r * 0.92
      );
      if (rand() < 0.3) pos.y -= 0.5 + rand() * 0.55;
      eul.set(rand() * Math.PI, rand() * Math.PI * 2, rand() * Math.PI);
      q.setFromEuler(eul);
      const s = 0.55 + rand() * 0.9;
      scl.set(s, s, s);
      m4.compose(pos, q, scl);
      clusters.setMatrixAt(i, m4);
      const t = rand();
      col.setHSL(0.955 + (t - 0.5) * 0.03, 0.34 - t * 0.12, 0.72 + t * 0.18);
      col.offsetHSL(0, 0, (rand() - 0.5) * 0.06);
      clusters.setColorAt(i, col);
    }
    clusters.instanceMatrix.needsUpdate = true;
    if (clusters.instanceColor) clusters.instanceColor.needsUpdate = true;
    clusters.castShadow = true;
    group.add(clusters);

    // a few thicker boughs carrying the crown, so the blossoms sit on wood
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.45;
      const r = 0.85 + rand() * 0.5;
      const e = new THREE.Vector3(
        treeX + Math.cos(a) * r,
        3.05 + rand() * 0.4,
        treeZ + Math.sin(a) * r * 0.9
      );
      const dir = new THREE.Vector3(e.x - treeX, e.y - 2.5, e.z - treeZ);
      const len = dir.length();
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.055, len, 5), barkMat);
      b.position.set((treeX + e.x) / 2, (2.5 + e.y) / 2, (treeZ + e.z) / 2);
      b.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      b.castShadow = true;
      group.add(b);
    }
  }

  // fallen petals
  {
    const petalGeo = new THREE.PlaneGeometry(0.07, 0.05);
    petalGeo.rotateX(-Math.PI / 2);
    const petals = new THREE.InstancedMesh(
      petalGeo,
      new THREE.MeshStandardMaterial({ color: 0xe6c2ca, roughness: 0.85, side: THREE.DoubleSide }),
      420
    );
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scl = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    for (let i = 0; i < 420; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * 7.5;
      p.set(treeX + Math.cos(a) * r, 0.006 + rand() * 0.004, treeZ + Math.sin(a) * r);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI);
      m4.compose(p, q, scl);
      petals.setMatrixAt(i, m4);
    }
    petals.instanceMatrix.needsUpdate = true;
    group.add(petals);
  }

  // ---------- covered walk along the north wall ----------
  {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5a2118, roughness: 0.85 });
    const eaveMat = new THREE.MeshStandardMaterial({ color: 0x2f3138, roughness: 0.9 });
    if (images) {
      loadColor(images.roof, 5, 2, tex => { eaveMat.map = tex; eaveMat.color.set(0xffffff); eaveMat.needsUpdate = true; });
      loadData(images.roofNormal, 5, 2, tex => { eaveMat.normalMap = tex; eaveMat.normalScale.set(0.12, 0.12); eaveMat.needsUpdate = true; });
      loadData(images.roofRoughness, 5, 2, tex => { eaveMat.roughnessMap = tex; eaveMat.roughness = 0.92; eaveMat.needsUpdate = true; });
    }
    const y = 2.1;
    const pitch = -0.34;
    for (let i = 0; i < 7; i++) {
      const x = -12 + i * 4;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, y, 8), postMat);
      post.position.set(x, y / 2, 13.2);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);
    }
    // lintel beam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(26, 0.22, 0.26), postMat);
    beam.position.set(0, y + 0.1, 13.2);
    beam.castShadow = true;
    group.add(beam);
    // eave: a wide sloping roof from the wall out over the posts
    const eave = new THREE.Mesh(new THREE.BoxGeometry(27, 0.14, 4.6), eaveMat);
    eave.position.set(0, y + 0.95, 15.0);
    eave.rotation.x = pitch;
    eave.castShadow = true;
    eave.receiveShadow = true;
    group.add(eave);
    // rafter ends catch the light
    for (let i = 0; i < 14; i++) {
      const x = -13 + i * 2;
      const rafter = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.0), postMat);
      rafter.position.set(x, y + 0.62, 13.6);
      rafter.rotation.x = pitch;
      group.add(rafter);
    }
    // a long shadow-casting step under the walk
    const step = new THREE.Mesh(
      new THREE.BoxGeometry(26, 0.18, 1.4),
      new THREE.MeshStandardMaterial({ color: 0x8e8878, roughness: 0.95 })
    );
    step.position.set(0, 0.09, 13.6);
    step.receiveShadow = true;
    step.castShadow = true;
    group.add(step);
  }

  // ---------- training props: rakes and a broom leaning on the walk ----------
  {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6a5236, roughness: 0.94 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x2d2a24, roughness: 0.9, metalness: 0.3 });
    const strawMat = new THREE.MeshStandardMaterial({ color: 0xa88f5c, roughness: 0.97 });
    for (const [x, z, tilt, kind] of [
      [-6.2, 13.0, 0.16, 'rake'],
      [-5.6, 12.95, -0.1, 'broom'],
      [-4.2, 13.05, 0.05, 'spear'],
    ] as [number, number, number, string][]) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.z = tilt;
      g.rotation.y = 0.3 + (x % 0.7);
      // lean back against the wall, base out on the paving
      g.rotation.x = -0.2;
      const len = kind === 'broom' ? 1.5 : 1.9;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, len, 6), poleMat);
      pole.position.y = len * 0.5;
      pole.castShadow = true;
      g.add(pole);
      if (kind === 'broom') {
        const bristles = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.34, 7), strawMat);
        bristles.position.y = 0.15;
        bristles.rotation.x = Math.PI;
        g.add(bristles);
      } else {
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.09, 0.3), headMat);
        head.position.y = len + 0.02;
        head.castShadow = true;
        g.add(head);
        for (let k = 0; k < 4; k++) {
          const tine = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.005, 0.24, 4), headMat);
          tine.position.set(0, len - 0.1, -0.09 + k * 0.06);
          g.add(tine);
        }
      }
      group.add(g);
    }
  }

  // ---------- bamboo along the east wall ----------
  {
    const bambooMat = new THREE.MeshStandardMaterial({ color: 0x5e6b3c, roughness: 0.85 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x46603a, roughness: 0.9, side: THREE.DoubleSide });
    for (let i = 0; i < 26; i++) {
      const a = -0.55 + rand() * 0.9;
      const r = 13.5 + rand() * 2.4;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const h = 3.4 + rand() * 2.6;
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, h, 5), bambooMat);
      stalk.position.set(x, h / 2, z);
      stalk.rotation.z = (rand() - 0.5) * 0.12;
      stalk.castShadow = true;
      group.add(stalk);
      for (let k = 0; k < 3; k++) {
        const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.22), leafMat);
        leaf.position.set(x + (rand() - 0.5) * 0.5, h * (0.6 + k * 0.14), z + (rand() - 0.5) * 0.5);
        leaf.rotation.set(rand() * 0.4, rand() * Math.PI, 0.3 + rand() * 0.5);
        group.add(leaf);
      }
    }
  }

  // ---------- stone lanterns ----------
  const lanternLights: THREE.PointLight[] = [];
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x7d7b70, roughness: 0.95 });
  const lanternSpots = [
    { x: -4.6, z: -9.2 },
    { x: 6.4, z: -6.0 },
    { x: 7.6, z: 6.8 },
    // beside the well: gives the water insert a warm anchor and a rim light
    { x: 1.0, z: 9.6 },
  ];
  for (const spot of lanternSpots) {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.28, 6), stoneMat);
    base.position.set(spot.x, 0.14, spot.z);
    base.castShadow = true;
    group.add(base);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 1.0, 6), stoneMat);
    shaft.position.set(spot.x, 0.78, spot.z);
    shaft.castShadow = true;
    group.add(shaft);
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.42, 0.44),
      new THREE.MeshStandardMaterial({
        color: 0x3a352c,
        emissive: 0xffb768,
        emissiveIntensity: 1.6,
        roughness: 0.6,
      })
    );
    box.position.set(spot.x, 1.42, spot.z);
    group.add(box);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.26, 4), stoneMat);
    cap.position.set(spot.x, 1.76, spot.z);
    cap.rotation.y = Math.PI / 4;
    cap.castShadow = true;
    group.add(cap);

    const light = new THREE.PointLight(0xffb060, 6.5, 11, 2);
    light.position.set(spot.x, 1.44, spot.z);
    light.castShadow = false;
    group.add(light);
    lanternLights.push(light);
  }

  // ---------- stone water basin ----------
  {
    const bx = -5.6;
    const bz = 6.2;
    const basin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.48, 0.44, 12, 1, true),
      stoneMat
    );
    basin.position.set(bx, 0.22, bz);
    basin.castShadow = true;
    basin.receiveShadow = true;
    group.add(basin);
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(0.52, 14),
      new THREE.MeshStandardMaterial({ color: 0x1a2a30, roughness: 0.12, metalness: 0.6 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(bx, 0.4, bz);
    group.add(water);
    const ladle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5), woodMat);
    ladle.position.set(bx + 0.5, 0.28, bz + 0.2);
    ladle.rotation.z = 1.1;
    group.add(ladle);
  }

  // ---------- weapon rack ----------
  {
    const rx = 11.2;
    const rz = 2.0;
    const rackYaw = -0.6;
    const frame = new THREE.Group();
    frame.position.set(rx, 0, rz);
    frame.rotation.y = rackYaw;
    for (const dx of [-1.1, 1.1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 0.12), woodMat);
      leg.position.set(dx, 0.75, 0);
      leg.castShadow = true;
      frame.add(leg);
    }
    for (const y of [0.7, 1.3]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.12), woodMat);
      bar.position.set(0, y, 0);
      bar.castShadow = true;
      frame.add(bar);
    }
    const spearMat = new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 0.8 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.85, roughness: 0.35 });
    for (let i = 0; i < 6; i++) {
      const x = -0.95 + i * 0.38;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.3, 5), spearMat);
      shaft.position.set(x, 1.15, 0.09);
      shaft.rotation.z = 0.04;
      shaft.castShadow = true;
      frame.add(shaft);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.2, 4), tipMat);
      tip.position.set(x + 0.05, 2.36, 0.09);
      tip.castShadow = true;
      frame.add(tip);
    }
    group.add(frame);
  }

  // ---------- the pell ----------
  const pellPos = new THREE.Vector3(2.2, 0, -1.4);
  {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.24, 2.05, 9), woodMat);
    post.position.set(pellPos.x, 1.02, pellPos.z);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);
    // rope-wrapped middle, chewed up by years of practice
    const wrap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.225, 0.225, 0.7, 9),
      new THREE.MeshStandardMaterial({ color: 0x9a8a63, roughness: 0.97 })
    );
    wrap.position.set(pellPos.x, 1.15, pellPos.z);
    wrap.castShadow = true;
    group.add(wrap);
    for (let i = 0; i < 9; i++) {
      const band = new THREE.Mesh(
        new THREE.TorusGeometry(0.228, 0.012, 4, 12),
        new THREE.MeshStandardMaterial({ color: 0x7d6c4a, roughness: 1 })
      );
      band.rotation.x = Math.PI / 2;
      band.position.set(pellPos.x, 0.85 + i * 0.075, pellPos.z);
      group.add(band);
    }
    // straw target dummy hanging beside it
    const dummy = new THREE.Group();
    const straw = new THREE.MeshStandardMaterial({
      color: 0xb99a58, roughness: 0.95, metalness: 0.0, flatShading: true,
    });
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.4, 1.5, 9, 3), straw);
    torso.position.y = 0.75;
    torso.scale.z = 0.72;
    torso.castShadow = true;
    torso.receiveShadow = true;
    dummy.add(torso);
    // bound waist
    const waist = new THREE.Mesh(
      new THREE.TorusGeometry(0.3, 0.045, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0x8a7a4a, roughness: 0.95 })
    );
    waist.rotation.x = Math.PI / 2;
    waist.scale.z = 0.72;
    waist.position.y = 1.02;
    dummy.add(waist);
    // head: a straw ball on a neck
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 1), straw);
    head.position.y = 1.68;
    head.castShadow = true;
    dummy.add(head);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.16, 6), woodMat);
    neck.position.y = 1.52;
    dummy.add(neck);
    // cross arms
    const armBar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.32, 6), woodMat);
    armBar.rotation.z = Math.PI / 2;
    armBar.position.y = 1.3;
    armBar.castShadow = true;
    dummy.add(armBar);
    dummy.position.set(pellPos.x - 2.0, 0, pellPos.z - 3.8);
    dummy.rotation.y = 0.9;
    group.add(dummy);

    // a stack of practice staves by the pell
    const stackMat = new THREE.MeshStandardMaterial({ color: 0x55422c, roughness: 0.95 });
    for (let i = 0; i < 4; i++) {
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 2.05, 6), stackMat);
      staff.rotation.z = Math.PI / 2;
      staff.rotation.y = 0.25;
      staff.position.set(pellPos.x - 1.1 + (i % 2) * 0.07, 0.045 + i * 0.055, pellPos.z + 1.15);
      staff.castShadow = true;
      group.add(staff);
    }
  }

  // ---------- the well ----------
  {
    const wx = -2.4;
    const wz = 8.4;
    // open-ended cylinder: the inside faces are what the shot sees, so they
    // need their own DoubleSide stone or the well reads as a hollow cut-out
    const wellMat = new THREE.MeshStandardMaterial({ color: 0x6f6d63, roughness: 0.97, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.86, 0.72, 14, 1, true), wellMat);
    ring.position.set(wx, 0.36, wz);
    ring.castShadow = true;
    ring.receiveShadow = true;
    group.add(ring);
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(0.76, 16),
      new THREE.MeshStandardMaterial({ color: 0x0e171c, roughness: 0.32, metalness: 0.18 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(wx, 0.58, wz);
    group.add(water);
    for (const dx of [-0.8, 0.8]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.9, 0.1), beamMat);
      post.position.set(wx + dx, 0.95, wz);
      post.castShadow = true;
      group.add(post);
    }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.9, 6), beamMat);
    beam.rotation.z = Math.PI / 2;
    beam.position.set(wx, 1.9, wz);
    beam.castShadow = true;
    group.add(beam);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.5, 4), capMat);
    roof.position.set(wx, 2.16, wz);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    group.add(roof);
  }

  // ---------- distant roofline beyond the wall ----------
  const roofFarMat = new THREE.MeshStandardMaterial({ color: 0x2a2c33, roughness: 0.95 });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.4;
    const r = 30 + rand() * 18;
    const w = 5 + rand() * 7;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.6, 1.6 + rand() * 1.2, 4), roofFarMat);
    roof.position.set(Math.cos(a) * r, 2.6 + rand() * 1.4, Math.sin(a) * r);
    roof.rotation.y = rand() * Math.PI;
    group.add(roof);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(w, 2.6, w * 0.7),
      new THREE.MeshStandardMaterial({ color: 0x33302c, roughness: 1 })
    );
    body.position.set(roof.position.x, 1.3, roof.position.z);
    group.add(body);
  }

  // ---------- lighting ----------
  const hemi = new THREE.HemisphereLight(0x6f86ad, 0x2a2620, 0.5);
  group.add(hemi);

  // low sun raking through the gate: long shadows across the paving
  const sun = new THREE.DirectionalLight(0xffc98d, 3.4);
  sun.position.set(-26, 13, -22);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -26;
  sun.shadow.camera.right = 26;
  sun.shadow.camera.top = 26;
  sun.shadow.camera.bottom = -26;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 90;
  sun.shadow.bias = -0.0007;
  sun.shadow.normalBias = 0.025;
  group.add(sun);
  const sunTarget = new THREE.Object3D();
  group.add(sunTarget);
  sun.target = sunTarget;

  // cool bounce from the far wall keeps the shadows from going black
  const fill = new THREE.DirectionalLight(0x6f8ec0, 0.5);
  fill.position.set(18, 9, 20);
  group.add(fill);

  // ---------- environment ----------
  const sky = duskSkyTexture();
  const fog = new THREE.Fog(0x4a4657, 30, 95);
  let savedFog: THREE.Fog | THREE.FogExp2 | null = null;
  let savedBg: THREE.Color | THREE.Texture | null = null;
  let savedEnv: THREE.Texture | null = null;

  const bloodGroup = new THREE.Group();
  group.add(bloodGroup);

  let t = 0;
  const api: Courtyard = {
    group,
    bloodGroup,
    playRadius: R,
    pell: pellPos,
    get active() {
      return group.visible;
    },
    setVisible(v: boolean) {
      if (v === group.visible) return;
      if (v) {
        savedFog = scene.fog;
        savedBg = scene.background as THREE.Color | THREE.Texture | null;
        savedEnv = scene.environment;
        scene.fog = fog;
        scene.background = sky;
        scene.environment = sky;
        group.visible = true;
      } else {
        scene.fog = savedFog;
        scene.background = savedBg;
        scene.environment = savedEnv;
        group.visible = false;
      }
    },
    update(dt: number) {
      t += dt;
      for (let i = 0; i < lanternLights.length; i++) {
        const flicker =
          6.1 + Math.sin(t * 7.3 + i * 2.1) * 0.45 + Math.sin(t * 13.7 + i) * 0.25;
        lanternLights[i].intensity = flicker;
      }
    },
  };

  return api;
}

/**
 * Character lighting for the dialogue close-up.
 *
 * The set light is a raking dusk sun: beautiful on stone, useless on a face
 * that happens to be turned away from it. Rather than brightening the whole
 * courtyard (which flattens the place), this adds the two lights a film crew
 * would actually bring to a close-up — a warm key on the actor's sight line and
 * a cool rim behind him — and hands back a disposer so nothing leaks into the
 * duel that follows.
 */
export function addCloseUpLights(
  parent: THREE.Object3D,
  head: THREE.Vector3,
  facingYaw: number,
  strength = 1
): () => void {
  const make = (color: number, intensity: number, fromYaw: number, dist: number) => {
    const spot = new THREE.SpotLight(color, intensity * strength, dist + 6, 0.62, 0.75, 1.4);
    spot.position.set(
      head.x + Math.sin(fromYaw) * dist,
      head.y + dist * 0.28,
      head.z + Math.cos(fromYaw) * dist
    );
    spot.target.position.copy(head);
    parent.add(spot);
    parent.add(spot.target);
    return spot;
  };
  // key: camera-left of his sight line, warm, just above eye level
  const key = make(0xffd2a1, 22, facingYaw - 0.62, 2.6);
  // rim: behind and above his far shoulder, cold, to separate him from the wall
  const rim = make(0x9fc4ff, 14, facingYaw + 2.5, 2.2);
  // a soft warm kicker keeps the helmetless crown and the mail from going flat
  const fill = make(0xffe6c4, 7, facingYaw + 0.85, 2.2);
  return () => {
    for (const light of [key, rim, fill]) {
      light.dispose?.();
      parent.remove(light);
      parent.remove(light.target);
    }
  };
}
