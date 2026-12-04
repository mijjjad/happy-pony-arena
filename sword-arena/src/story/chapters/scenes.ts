/* =============================================================================
 * chapters/scenes.ts — 第二幕以后的真实场景
 * -----------------------------------------------------------------------------
 * 目的：玩家不再一直待在同一个庭院。每个场景必须一眼认得出是"另一个地方"：
 * 天空不一样、地面不一样、远处地标不一样、光照色温不一样。
 *
 * 结构契约（和 courtyard.ts 一致，main.ts 只认这 7 个成员）：
 *   group        场景根节点
 *   bloodGroup   血迹/断肢的容器
 *   setVisible() 进出场
 *   playRadius   可行走半径（米）
 *   pell         练桩位置（没有练桩就放在场中央，供镜头参考）
 *   update(dt)   每帧动效
 *
 * 只做"能站进去看"的完整场景，不做半成品占位：每个场景都有
 *   - 程序化天空（渐变 + 地平线雾）
 *   - 地面材质（石 / 土 / 雪，带法线或粗糙度变化）
 *   - 2–4 个远景地标（塔、旗、山脊、船桅……）
 *   - 一圈边界（城墙 / 栅栏 / 崖壁），防止玩家走出画面
 * ========================================================================== */
import * as THREE from 'three';


/** keep scenery that must never be reached (sky, horizon ridge) on the player */
function followPlayer(root: THREE.Group, player: THREE.Vector3): void {
  root.traverse((o) => {
    if (o.userData.skydome) o.position.set(player.x, 0, player.z);
  });
}

export interface ChapterScene {
  group: THREE.Group;
  bloodGroup: THREE.Group;
  setVisible(v: boolean): void;
  active: boolean;
  playRadius: number;
  pell: THREE.Vector3;
  /** called each frame with the live player position (scenery anchoring) */
  update(dt: number, player?: THREE.Vector3): void;
  dispose(): void;
}

/* ---------------------------------------------------------------- utilities */

function canvasTexture(
  w: number,
  h: number,
  paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  srgb = true
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  paint(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** deterministic hash noise, so a scene looks the same on every load */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** wide gradient sky as an inside-out sphere; cheap and never seams */
function skyDome(
  top: string,
  horizon: string,
  bottom: string,
  sun?: { at: number; color: string },
  radius = 44
): THREE.Mesh {
  const tex = canvasTexture(8, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, top);
    g.addColorStop(0.52, horizon);
    g.addColorStop(0.56, horizon);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (sun) {
      // a soft warm smear where the sun sits just under the cloud deck
      const sy = h * sun.at;
      const rg = ctx.createRadialGradient(w / 2, sy, 0, w / 2, sy, h * 0.22);
      rg.addColorStop(0, sun.color);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, w, h);
    }
  });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 24, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, fog: false })
  );
  mesh.renderOrder = -10;
  // keep the dome centred on the player: it is scenery, not a place
  mesh.userData.skydome = true;
  return mesh;
}

/** stone / dirt / snow floor with a tiled pattern that reads at eye level */
function groundPlane(opts: {
  size: number;
  base: string;
  accent: string;
  speck?: string;
  tiles: number;
  seed: number;
  rough?: number;
}): THREE.Mesh {
  const tex = canvasTexture(512, 512, (ctx, w, h) => {
    const r = rng(opts.seed);
    ctx.fillStyle = opts.base;
    ctx.fillRect(0, 0, w, h);
    const cell = w / opts.tiles;
    for (let y = 0; y < opts.tiles; y++) {
      for (let x = 0; x < opts.tiles; x++) {
        const v = 0.82 + r() * 0.3;
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = opts.accent;
        ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
        ctx.globalAlpha = 1;
        // per-tile brightness drift, plus a couple of cracks
        ctx.fillStyle = `rgba(255,255,255,${(v - 0.85) * 0.25})`;
        ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
        if (r() > 0.72) {
          ctx.strokeStyle = 'rgba(0,0,0,0.28)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          const cx = x * cell + cell * 0.3;
          const cy = y * cell + cell * 0.7;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + cell * 0.35, cy - cell * 0.22);
          ctx.lineTo(cx + cell * 0.5, cy + cell * 0.1);
          ctx.stroke();
        }
      }
    }
    if (opts.speck) {
      ctx.fillStyle = opts.speck;
      for (let i = 0; i < 900; i++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * w * 0.5;
        ctx.globalAlpha = 0.10 + r() * 0.2;
        ctx.fillRect(w / 2 + Math.cos(a) * d, h / 2 + Math.sin(a) * d, 1.5 + r() * 2, 1.5 + r() * 2);
      }
      ctx.globalAlpha = 1;
    }
  });
  tex.repeat.set(10, 10);
  const mesh = new THREE.Mesh(
    new THREE.CircleGeometry(opts.size, 64),
    new THREE.MeshStandardMaterial({ map: tex, roughness: opts.rough ?? 0.92, metalness: 0.02 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}

function bannerPole(height: number, color: number, clothColor: number): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.09, height, 8),
    new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.2 })
  );
  pole.position.y = height / 2;
  pole.castShadow = true;
  g.add(pole);
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 1.6, 6, 4),
    new THREE.MeshStandardMaterial({ color: clothColor, roughness: 0.95, side: THREE.DoubleSide })
  );
  cloth.position.set(0.48, height - 1.1, 0);
  cloth.castShadow = true;
  g.add(cloth);
  // a finial so the silhouette is not a bare stick
  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xc9a45a, roughness: 0.35, metalness: 0.85 })
  );
  finial.position.y = height;
  g.add(finial);
  return g;
}

/* ------------------------------------------------------------------- scenes */

/**
 * 第一幕营地：夯土墙、帐幕、火盆，黄昏偏冷。
 * 这是"离开庭院后的第一个营地"——玩家在这里拿到第一把真剑。
 */
export function buildCampScene(): ChapterScene {
  const group = new THREE.Group();
  group.visible = false;
  const bloodGroup = new THREE.Group();
  group.add(bloodGroup);

  const PLAY_RADIUS = 13;
  group.add(skyDome('#1b2433', '#6d5a44', '#2a2620', { at: 0.44, color: 'rgba(255,176,96,0.55)' }));
  // dusk in the open: a real hemispheric fill plus a warm low key, otherwise the
  // camp reads as a black box after the cathedral's moonlight is switched off
  group.add(new THREE.HemisphereLight(0x9fb4c8, 0x4a3b2a, 0.72));
  const campKey = new THREE.DirectionalLight(0xffc98a, 2.0);
  campKey.position.set(-9, 7, -5);
  campKey.castShadow = true;
  campKey.shadow.mapSize.set(1024, 1024);
  campKey.shadow.camera.left = -16;
  campKey.shadow.camera.right = 16;
  campKey.shadow.camera.top = 16;
  campKey.shadow.camera.bottom = -16;
  group.add(campKey);

  // packed dirt with grit — wider repeat than the courtyard paving
  const ground = groundPlane({ size: 40, base: '#6b5a44', accent: '#75634b', speck: '#8d7a5e', tiles: 9, seed: 7, rough: 0.98 });
  group.add(ground);

  // a low rampart ring: 14 segments with a gap toward -Z (the gate)
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x8a7a63, roughness: 0.95 });
  for (let i = 0; i < 14; i++) {
    if (i === 6) continue; // the gate
    const a = (i / 14) * Math.PI * 2;
    const seg = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.5, 0.9), wallMat);
    seg.position.set(Math.cos(a) * (PLAY_RADIUS + 2.2), 0.75, Math.sin(a) * (PLAY_RADIUS + 2.2));
    seg.rotation.y = -a + Math.PI / 2;
    seg.castShadow = seg.receiveShadow = true;
    group.add(seg);
  }

  // tents: canvas cones with a ridge pole, three of them around the ring
  const tentMat = new THREE.MeshStandardMaterial({ color: 0x7d6f57, roughness: 0.98, side: THREE.DoubleSide });
  for (const [x, z, s] of [[-8, -4, 1], [8.5, -1, 1.15], [-2, -10, 0.9]] as const) {
    const tent = new THREE.Mesh(new THREE.ConeGeometry(3.1, 3.0, 8, 1, true), tentMat);
    tent.position.set(x, 1.5, z);
    tent.scale.setScalar(s);
    tent.castShadow = true;
    group.add(tent);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 3.3, 6),
      new THREE.MeshStandardMaterial({ color: 0x4b3a28, roughness: 0.9 })
    );
    pole.position.set(x, 1.65, z);
    group.add(pole);
  }

  // braziers: the warm points that give the camp its depth
  const brazierLight = new THREE.PointLight(0xff9a4a, 22, 16, 1.7);
  brazierLight.position.set(2.5, 2.2, -3.5);
  group.add(brazierLight);
  const brazier = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.34, 0.72, 10),
    new THREE.MeshStandardMaterial({ color: 0x2c2a28, roughness: 0.6, metalness: 0.7 })
  );
  brazier.position.set(2.5, 0.36, -3.5);
  brazier.castShadow = true;
  group.add(brazier);
  const coals = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xff7a2a })
  );
  coals.position.set(2.5, 0.78, -3.5);
  coals.scale.y = 0.35;
  group.add(coals);

  // banners at the gate so the exit reads as a gate
  const b1 = bannerPole(4.4, 0x4a3a2a, 0x8c2f2a);
  b1.position.set(-2.6, 0, -PLAY_RADIUS - 1.6);
  group.add(b1);
  const b2 = bannerPole(4.4, 0x4a3a2a, 0x8c2f2a);
  b2.position.set(2.6, 0, -PLAY_RADIUS - 1.6);
  group.add(b2);

  // distant ridge: a few dark silhouettes far outside the play area
  const ridgeMat = new THREE.MeshBasicMaterial({ color: 0x2c3140, fog: false });
  for (const [x, z, sx, sy] of [[-28, -34, 18, 8], [3, -38, 22, 10], [30, -32, 17, 7]] as const) {
    const ridge = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 5), ridgeMat);
    ridge.position.set(x, 0, z);
    ridge.scale.set(sx, sy, sx);
    ridge.rotation.y = 0.4;
    group.add(ridge);
  }

  // ground fog: two big soft discs instead of a particle system
  const fogMat = new THREE.MeshBasicMaterial({ color: 0xb9b2a4, transparent: true, opacity: 0.055, depthWrite: false });
  for (const [y, r] of [[0.5, 30], [1.4, 24]] as const) {
    const fog = new THREE.Mesh(new THREE.CircleGeometry(r, 32), fogMat);
    fog.rotation.x = -Math.PI / 2;
    fog.position.y = y;
    group.add(fog);
  }

  let t = 0;
  const scene: ChapterScene = {
    group,
    bloodGroup,
    active: false,
    playRadius: PLAY_RADIUS,
    pell: new THREE.Vector3(-4.8, 0, -2.6),
    setVisible(v: boolean) {
      group.visible = v;
      this.active = v;
    },
    update(dt: number, player?: THREE.Vector3) {
      t += dt;
      if (player) followPlayer(group, player);
      // brazier breathes like a real fire, not a sine wave
      brazierLight.intensity = 20 + Math.sin(t * 7.3) * 2.4 + Math.sin(t * 13.1) * 1.2;
      coals.scale.set(1 + Math.sin(t * 9.1) * 0.03, 0.35, 1 + Math.cos(t * 8.3) * 0.03);
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
    },
  };
  return scene;
}

/**
 * 第二幕：水寨。木栈桥、泊船、芦苇、低垂的月亮，湿冷。
 * 和中庭的干燥石地形成最强烈的对比，用来告诉玩家"世界变大了"。
 */
export function buildRiverFortScene(): ChapterScene {
  const group = new THREE.Group();
  group.visible = false;
  const bloodGroup = new THREE.Group();
  group.add(bloodGroup);

  const PLAY_RADIUS = 12;
  group.add(skyDome('#0d1b28', '#3b5a63', '#101a1f', { at: 0.38, color: 'rgba(200,230,240,0.42)' }));
  group.add(new THREE.HemisphereLight(0x86a8bc, 0x1b2a2c, 0.55));
  const moon = new THREE.DirectionalLight(0xbcd6e6, 1.7);
  moon.position.set(8, 9, -12);
  group.add(moon);

  // wet planks: thin tiles, strong horizontal banding
  const plankTex = canvasTexture(512, 512, (ctx, w, h) => {
    const r = rng(31);
    ctx.fillStyle = '#3d3730';
    ctx.fillRect(0, 0, w, h);
    const rows = 14;
    for (let i = 0; i < rows; i++) {
      const y = (i / rows) * h;
      const v = 0.85 + r() * 0.3;
      ctx.fillStyle = `rgb(${Math.round(78 * v)},${Math.round(66 * v)},${Math.round(52 * v)})`;
      ctx.fillRect(0, y + 1, w, h / rows - 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      // nail heads
      ctx.fillStyle = 'rgba(20,18,16,0.8)';
      ctx.fillRect(12, y + 6, 3, 3);
      ctx.fillRect(w - 16, y + 6, 3, 3);
    }
  });
  plankTex.repeat.set(8, 8);
  const deck = new THREE.Mesh(
    new THREE.CircleGeometry(PLAY_RADIUS + 2.5, 48),
    new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.62, metalness: 0.04, color: 0x9a958c })
  );
  deck.rotation.x = -Math.PI / 2;
  deck.receiveShadow = true;
  group.add(deck);

  // black water beyond the deck, with a moon path
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(46, 40),
    new THREE.MeshBasicMaterial({ color: 0x0a1519, fog: false })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.35;
  group.add(water);
  // lantern reflections: warm smears on the water, cheaper and calmer than
  // trying to sell a rough metallic plane with no reflection probe
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xd8a35a, transparent: true, opacity: 0.34, depthWrite: false });
  for (const a of [0.9, 2.6, 4.2, 5.6]) {
    const glint = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 3.6), glintMat);
    glint.rotation.x = -Math.PI / 2;
    glint.position.set(Math.cos(a) * (PLAY_RADIUS - 0.9), -0.33, Math.sin(a) * (PLAY_RADIUS - 0.9));
    glint.rotation.z = -a;
    group.add(glint);
  }

  // pilings around the deck edge: the fort stands on stilts
  const pileMat = new THREE.MeshStandardMaterial({ color: 0x2b251f, roughness: 0.9 });
  for (let i = 0; i < 12; i++) {
    if (i === 3 || i === 4) continue; // gangway gap
    const a = (i / 12) * Math.PI * 2;
    const pile = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.4, 8), pileMat);
    pile.position.set(Math.cos(a) * (PLAY_RADIUS + 2.2), -0.9, Math.sin(a) * (PLAY_RADIUS + 2.2));
    pile.castShadow = true;
    group.add(pile);
  }

  // moored boats: hull + mast + furled sail, kept simple but readable
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x2e2620, roughness: 0.85 });
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x4a3a29, roughness: 0.9 });
  for (const [x, z, rot] of [[-14, 6, 0.5], [15, -3, -0.9], [-11, -12, 1.3]] as const) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.9, 3.6, 4, 10), hullMat);
    hull.rotation.z = Math.PI / 2;
    hull.position.y = 0.2;
    hull.scale.set(1, 1, 0.5);
    boat.add(hull);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.4, 6), mastMat);
    mast.position.y = 2.7;
    boat.add(mast);
    const sail = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 2.6),
      new THREE.MeshStandardMaterial({ color: 0x9d907a, roughness: 1, side: THREE.DoubleSide })
    );
    sail.position.set(0, 3.3, 0);
    boat.add(sail);
    boat.position.set(x, -0.2, z);
    boat.rotation.y = rot;
    group.add(boat);
  }

  // reed beds: thin crossed planes, enough to break the waterline
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x5d6236, roughness: 1, side: THREE.DoubleSide });
  const reeds = new THREE.Group();
  const rr = rng(77);
  for (let i = 0; i < 40; i++) {
    const a = rr() * Math.PI * 2;
    const d = PLAY_RADIUS + 6 + rr() * 8;
    const reed = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.6), reedMat);
    reed.position.set(Math.cos(a) * d, 0.6, Math.sin(a) * d);
    reed.rotation.y = rr() * Math.PI;
    reeds.add(reed);
  }
  group.add(reeds);

  // lantern posts on the deck edge
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffcf8a });
  for (const a of [0.9, 2.6, 4.2, 5.6]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.2, 6), pileMat);
    const x = Math.cos(a) * (PLAY_RADIUS - 0.8);
    const z = Math.sin(a) * (PLAY_RADIUS - 0.8);
    post.position.set(x, 1.1, z);
    group.add(post);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), lampMat);
    lamp.position.set(x, 2.25, z);
    group.add(lamp);
  }
  const deckLamp = new THREE.PointLight(0xffb066, 14, 14, 1.8);
  deckLamp.position.set(0, 2.6, -2);
  group.add(deckLamp);
  const coolLight = new THREE.DirectionalLight(0x9fc0d8, 0.55);
  coolLight.position.set(-6, 12, -10);
  group.add(coolLight);

  let t = 0;
  const scene: ChapterScene = {
    group,
    bloodGroup,
    active: false,
    playRadius: PLAY_RADIUS,
    pell: new THREE.Vector3(0, 0, -4),
    setVisible(v: boolean) {
      group.visible = v;
      this.active = v;
    },
    update(dt: number, player?: THREE.Vector3) {
      t += dt;
      if (player) followPlayer(group, player);
      // the reeds breathe; the water is unlit so it never blooms white
      reeds.rotation.z = Math.sin(t * 0.4) * 0.012;
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
    },
  };
  return scene;
}

/**
 * 第三幕：雪山关隘。积雪、石阶、两队对峙的旗帜、刺眼的低角度阳光。
 * 这是兄弟第一次拦住主角的地方，所以场景要"窄"——两边都是崖。
 */
export function buildMountainPassScene(): ChapterScene {
  const group = new THREE.Group();
  group.visible = false;
  const bloodGroup = new THREE.Group();
  group.add(bloodGroup);

  const PLAY_RADIUS = 11;
  group.add(skyDome('#7d93ad', '#dfe6ec', '#b9c4cc', { at: 0.30, color: 'rgba(255,250,235,0.75)' }));
  group.add(new THREE.HemisphereLight(0xdce8f2, 0x8a97a2, 1.5));

  // snow: bright, blue-shadowed, a few exposed rocks
  const ground = groundPlane({ size: 46, base: '#e6ebf0', accent: '#f2f6fa', speck: '#c7d2da', tiles: 7, seed: 91, rough: 0.86 });
  group.add(ground);

  // cliff walls left and right: stacked boxes, snow-capped
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x6a6f75, roughness: 0.95 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xf3f7fb, roughness: 0.7 });
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const z = -12 + i * 6;
      const h = 8 + (i % 3) * 3;
      const rock = new THREE.Mesh(new THREE.BoxGeometry(5.5, h, 6.2), rockMat);
      rock.position.set(side * (PLAY_RADIUS + 4.5), h / 2 - 1, z);
      rock.rotation.y = side * 0.18;
      rock.castShadow = rock.receiveShadow = true;
      group.add(rock);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.9, 6.6), snowMat);
      cap.position.set(side * (PLAY_RADIUS + 4.5), h - 0.55, z);
      cap.rotation.y = side * 0.18;
      group.add(cap);
    }
  }

  // far ridge closes the pass: the player feels boxed in, which is the point
  const farMat = new THREE.MeshBasicMaterial({ color: 0xeef3f8, fog: false });
  const far = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), farMat);
  far.position.set(0, 0, -30);
  far.scale.set(26, 20, 26);
  far.rotation.y = Math.PI / 4;
  group.add(far);

  // stone steps up to the pass, plus two banner lines facing each other
  const stepMat = new THREE.MeshStandardMaterial({ color: 0x8b8f93, roughness: 0.9 });
  for (let i = 0; i < 6; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(9, 0.24, 1.1), stepMat);
    step.position.set(0, 0.12 + i * 0.24, -6 - i * 1.1);
    step.receiveShadow = true;
    group.add(step);
  }
  for (let i = 0; i < 4; i++) {
    const a = bannerPole(4.2, 0x5a5148, i % 2 === 0 ? 0x2f4f7a : 0x7a2f2f);
    a.position.set(-6.5 + i * 0.6, 0, -2 + i * 3.4);
    group.add(a);
    const b = bannerPole(4.2, 0x5a5148, i % 2 === 0 ? 0x7a2f2f : 0x2f4f7a);
    b.position.set(6.5 - i * 0.6, 0, -2 + i * 3.4);
    group.add(b);
  }

  // low sun, long shadows: the hardest light to fake, so lean on it
  const sun = new THREE.DirectionalLight(0xfff4e0, 2.1);
  sun.position.set(-14, 8, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -18;
  sun.shadow.camera.right = 18;
  sun.shadow.camera.top = 18;
  sun.shadow.camera.bottom = -18;
  group.add(sun);

  let t = 0;
  const scene: ChapterScene = {
    group,
    bloodGroup,
    active: false,
    playRadius: PLAY_RADIUS,
    pell: new THREE.Vector3(0, 0, -2),
    setVisible(v: boolean) {
      group.visible = v;
      this.active = v;
    },
    update(dt: number, player?: THREE.Vector3) {
      t += dt;
      if (player) followPlayer(group, player);
      // drifting snow haze, not a full particle sim
      group.children.forEach((c) => {
        if ((c as THREE.Mesh).geometry instanceof THREE.CircleGeometry && c !== group) {
          c.rotation.z = Math.sin(t * 0.15) * 0.0006;
        }
      });
    },
    dispose() {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
    },
  };
  return scene;
}

export type ChapterSceneId = 'camp' | 'river-fort' | 'mountain-pass';

export function buildChapterScene(id: ChapterSceneId): ChapterScene {
  switch (id) {
    case 'camp':
      return buildCampScene();
    case 'river-fort':
      return buildRiverFortScene();
    case 'mountain-pass':
      return buildMountainPassScene();
  }
}
