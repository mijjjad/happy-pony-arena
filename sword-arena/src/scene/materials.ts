import * as THREE from 'three';
import { heightToNormalTexture } from './humanMaterials.ts';
import { HumanMaterialLibrary, createHumanMaterials } from './humanMaterials.ts';

export interface ArenaMaterialLibrary {
  envMap: THREE.Texture;
  human: HumanMaterialLibrary;
  bladeSteel: THREE.MeshStandardMaterial;
  bladeDarkSpine: THREE.MeshStandardMaterial;
  bladeBrokenCore: THREE.MeshStandardMaterial;
  crossguardIron: THREE.MeshStandardMaterial;
  pommelBronze: THREE.MeshStandardMaterial;
  gripLeather: THREE.MeshStandardMaterial;
  gripCrimsonWrap: THREE.MeshStandardMaterial;
  ashShaftWood: THREE.MeshStandardMaterial;
  floorSlate: THREE.MeshStandardMaterial;
  wallStone: THREE.MeshStandardMaterial;
  pillarStone: THREE.MeshStandardMaterial;
  sanctumDoorOak: THREE.MeshStandardMaterial;
  wroughtIron: THREE.MeshStandardMaterial;
  armorPlateBright: THREE.MeshStandardMaterial;
  armorPlateBlack: THREE.MeshStandardMaterial;
  armorMail: THREE.MeshStandardMaterial;
  tabardCrimson: THREE.MeshStandardMaterial;
  tabardObsidian: THREE.MeshStandardMaterial;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

/**
 * Generates a dual-tone Chiaroscuro HDR-like environment scene (Cold Silver Moonlight + Warm Forge Braziers)
 * and bakes it via PMREMGenerator so bevelled sword blades gleam dramatically from every wrist angle.
 */
export function createCathedralEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Sky dome gradient: deep midnight indigo -> cold moonlight -> dark slate floor
  const skyGeo = new THREE.SphereGeometry(40, 32, 24);
  const pos = skyGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color(0x6e98d8); // crisp moonlight blue-silver
  const cMid = new THREE.Color(0x1b2436); // gothic slate mist
  const cBot = new THREE.Color(0x120d0a); // dark warm floor bounce
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 40;
    if (y >= 0) {
      tmp.copy(cMid).lerp(cTop, Math.pow(y, 0.65));
    } else {
      tmp.copy(cMid).lerp(cBot, Math.min(1, -y * 1.6));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  envScene.add(
    new THREE.Mesh(
      skyGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })
    )
  );

  // Bright cold rose-window highlight strip (creates razor-sharp silver highlight along sword bevels!)
  const moonStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 26),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 4.0, 5.2), side: THREE.DoubleSide })
  );
  moonStrip.position.set(-14, 22, -16);
  moonStrip.lookAt(0, 0, 0);
  envScene.add(moonStrip);

  // Secondary rim strip opposite side
  const rimStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 2.1, 3.0), side: THREE.DoubleSide })
  );
  rimStrip.position.set(18, 14, 15);
  rimStrip.lookAt(0, 0, 0);
  envScene.add(rimStrip);

  // Four warm molten ember panels around horizon (reflects warm gold along lower blade edge!)
  const emberAngles = [0.6, 2.4, 3.9, 5.5];
  for (const ang of emberAngles) {
    const p = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 12, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 1.9, 0.45) })
    );
    p.position.set(Math.cos(ang) * 24, -2, Math.sin(ang) * 24);
    envScene.add(p);
  }

  const rt = pmrem.fromScene(envScene, 0.025);
  pmrem.dispose();
  return rt.texture;
}

function createFlagstoneTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S, S);
  const [cBump, ctxBump] = makeCanvas(S, S);
  const [cRough, ctxRough] = makeCanvas(S, S);

  ctxCol.fillStyle = '#181c24';
  ctxCol.fillRect(0, 0, S, S);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, S, S);
  ctxRough.fillStyle = '#9a9a9a';
  ctxRough.fillRect(0, 0, S, S);

  // Draw irregular cathedral stone slabs (4x4 grid with staggered joints)
  const rows = 4;
  const rowH = S / rows;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (S / 8);
    const cols = 4;
    const colW = S / cols;
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset + (rand() - 0.5) * 6;
      const y = r * rowH;
      const w = colW - 4;
      const h = rowH - 4;

      const shade = 26 + Math.floor(rand() * 16);
      const blueTint = shade + 6;
      ctxCol.fillStyle = `rgb(${shade}, ${shade + 2}, ${blueTint})`;
      ctxCol.fillRect(x + 2, y + 2, w, h);

      // Subtle stone grain speckles
      for (let k = 0; k < 90; k++) {
        const gx = x + 3 + rand() * (w - 6);
        const gy = y + 3 + rand() * (h - 6);
        const v = shade + (rand() - 0.5) * 18;
        ctxCol.fillStyle = `rgba(${v},${v + 2},${v + 6},0.45)`;
        ctxCol.fillRect(gx, gy, 3, 2);

        const bv = 125 + (rand() - 0.5) * 45;
        ctxBump.fillStyle = `rgb(${bv},${bv},${bv})`;
        ctxBump.fillRect(gx, gy, 3, 3);
      }

      // Wet specular sheen patches on stones (low roughness = glossy firelight/moonlight reflection!)
      const roughVal = 65 + Math.floor(rand() * 115);
      ctxRough.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      ctxRough.fillRect(x + 2, y + 2, w, h);

      // Grout seam
      ctxCol.strokeStyle = '#0c0e13';
      ctxCol.lineWidth = 4;
      ctxCol.strokeRect(x + 1, y + 1, w + 2, h + 2);

      ctxBump.strokeStyle = '#222222';
      ctxBump.lineWidth = 5;
      ctxBump.strokeRect(x + 1, y + 1, w + 2, h + 2);
    }
  }

  const wrap = (tex: THREE.CanvasTexture, repX: number, repY: number, isColor: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: wrap(new THREE.CanvasTexture(cCol), 9, 9, true),
    bumpMap: wrap(new THREE.CanvasTexture(cBump), 9, 9, false),
    roughnessMap: wrap(new THREE.CanvasTexture(cRough), 9, 9, false),
  };
}

function createStoneWallTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 512;
  const [cCol, ctxCol] = makeCanvas(S, S);
  const [cBump, ctxBump] = makeCanvas(S, S);

  ctxCol.fillStyle = '#232833';
  ctxCol.fillRect(0, 0, S, S);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, S, S);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const rows = 8;
  const rh = S / rows;
  for (let r = 0; r < rows; r++) {
    const ox = (r % 2) * 48;
    for (let c = -1; c < 6; c++) {
      const x = c * 96 + ox;
      const y = r * rh;
      const v = 34 + Math.floor(rand() * 20);
      ctxCol.fillStyle = `rgb(${v}, ${v + 3}, ${v + 9})`;
      ctxCol.fillRect(x + 2, y + 2, 92, rh - 4);

      ctxBump.fillStyle = `rgb(${135 + Math.floor(rand() * 35)},145,145)`;
      ctxBump.fillRect(x + 3, y + 3, 90, rh - 6);

      ctxCol.strokeStyle = '#12151c';
      ctxCol.lineWidth = 3;
      ctxCol.strokeRect(x + 1, y + 1, 94, rh - 2);

      ctxBump.strokeStyle = '#282828';
      ctxBump.lineWidth = 4;
      ctxBump.strokeRect(x + 1, y + 1, 94, rh - 2);
    }
  }

  const map = new THREE.CanvasTexture(cCol);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 2);
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 2);

  return { map, bumpMap };
}

function createOakWoodTexture(): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const S = 256;
  const [cCol, ctxCol] = makeCanvas(S, S);
  const [cBump, ctxBump] = makeCanvas(S, S);

  ctxCol.fillStyle = '#3a2618';
  ctxCol.fillRect(0, 0, S, S);
  ctxBump.fillStyle = '#808080';
  ctxBump.fillRect(0, 0, S, S);

  // Vertical planks + wood grain
  const planks = 4;
  const pw = S / planks;
  for (let p = 0; p < planks; p++) {
    const x = p * pw;
    ctxCol.fillStyle = p % 2 === 0 ? '#3d2819' : '#332014';
    ctxCol.fillRect(x + 2, 0, pw - 3, S);

    for (let i = 0; i < 45; i++) {
      const gx = x + 3 + ((i * 17) % (pw - 6));
      ctxCol.fillStyle = i % 2 === 0 ? 'rgba(22,12,6,0.35)' : 'rgba(78,52,32,0.25)';
      ctxCol.fillRect(gx, 0, 2, S);
      ctxBump.fillStyle = i % 2 === 0 ? '#686868' : '#9a9a9a';
      ctxBump.fillRect(gx, 0, 2, S);
    }

    ctxCol.fillStyle = '#140c07';
    ctxCol.fillRect(x, 0, 3, S);
    ctxBump.fillStyle = '#1e1e1e';
    ctxBump.fillRect(x, 0, 3, S);
  }

  const map = new THREE.CanvasTexture(cCol);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const bumpMap = new THREE.CanvasTexture(cBump);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

function createForgedSteelBump(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);
  // Subtle brushed / folded grain along blade length
  for (let i = 0; i < 320; i++) {
    const x = (i * 37) % S;
    const v = 116 + (i % 24);
    ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
    ctx.fillRect(x, 0, 1.5, S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 6);
  return tex;
}

function createCordGripBump(): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, S, S);
  // Ribbed cord wrap ridges
  for (let y = 0; y < S; y += 8) {
    const grad = ctx.createLinearGradient(0, y, 0, y + 8);
    grad.addColorStop(0, '#303030');
    grad.addColorStop(0.5, '#d8d8d8');
    grad.addColorStop(1, '#303030');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, S, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 5);
  return tex;
}


/**
 * Forged-steel micro surface: hammer peen dimples, grinding lines, scratches,
 * pitting. Converted to a normal map so the blade/plate catches firelight the
 * way real hand-forged steel does instead of reading as smooth plastic.
 */
function createSteelNormal(): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);

  let seed = 90210;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // hammer peen: overlapping shallow dishes
  for (let i = 0; i < 1400; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 3 + rand() * 11;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(84,84,84,0.55)');
    g.addColorStop(0.65, 'rgba(112,112,112,0.35)');
    g.addColorStop(1, 'rgba(140,140,140,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // grinding lines along the blade
  for (let i = 0; i < 2600; i++) {
    const y = rand() * S;
    const v = 118 + Math.floor(rand() * 34);
    ctx.strokeStyle = `rgba(${v},${v},${v},0.30)`;
    ctx.lineWidth = 0.6 + rand() * 1.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(S, y + (rand() - 0.5) * 5);
    ctx.stroke();
  }

  // scratches: dark groove with a bright raised burr
  for (let i = 0; i < 90; i++) {
    const x0 = rand() * S;
    const y0 = rand() * S;
    const a = rand() * Math.PI * 2;
    const len = 18 + rand() * 120;
    const x1 = x0 + Math.cos(a) * len;
    const y1 = y0 + Math.sin(a) * len;
    ctx.strokeStyle = 'rgba(58,58,58,0.7)';
    ctx.lineWidth = 1 + rand() * 1.4;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(168,168,168,0.35)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x0 + 1.4, y0 + 1.4);
    ctx.lineTo(x1 + 1.4, y1 + 1.4);
    ctx.stroke();
  }

  // pitting
  for (let i = 0; i < 2200; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 0.6 + rand() * 1.9;
    ctx.fillStyle = `rgba(62,62,62,${0.35 + rand() * 0.4})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = heightToNormalTexture(c, 2.6);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 5);
  return tex;
}

/** Patchy polish: mirror-bright flats, dulled edges, grime settled in the lows. */
function createSteelRoughness(): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  let seed = 5150;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  ctx.fillStyle = '#3a3a3a';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 520; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 6 + rand() * 46;
    const v = 40 + Math.floor(rand() * 120);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.5)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 9000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const v = 45 + Math.floor(rand() * 90);
    ctx.fillStyle = `rgba(${v},${v},${v},0.25)`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 5);
  return tex;
}

/** Riveted mail: interlocking ring normals. */
function createMailNormal(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);
  const pitch = 16;
  const rad = 6.4;
  for (let row = -1; row < S / pitch + 1; row++) {
    for (let col = -1; col < S / pitch + 1; col++) {
      const cx = col * pitch + (row % 2 ? pitch * 0.5 : 0);
      const cy = row * pitch;
      const g = ctx.createRadialGradient(cx, cy, rad * 0.25, cx, cy, rad);
      g.addColorStop(0, '#5c5c5c');
      g.addColorStop(0.55, '#a8a8a8');
      g.addColorStop(1, '#787878');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(48,48,48,0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, rad * 0.62, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = heightToNormalTexture(c, 2.2);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

export function createArenaMaterials(renderer: THREE.WebGLRenderer): ArenaMaterialLibrary {
  const envMap = createCathedralEnvironment(renderer);
  const floorTex = createFlagstoneTextures();
  const wallTex = createStoneWallTextures();
  const oakTex = createOakWoodTexture();
  const steelBump = createForgedSteelBump();
  const gripBump = createCordGripBump();
  const steelNormal = createSteelNormal();
  const steelRough = createSteelRoughness();
  const mailNormal = createMailNormal();

  return {
    envMap,
    human: createHumanMaterials(),
    bladeSteel: new THREE.MeshStandardMaterial({
      color: 0xdce6f2,
      metalness: 0.96,
      roughness: 1.0,
      normalMap: steelNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: steelRough,
      bumpMap: steelBump,
      bumpScale: 0.0018,
      envMapIntensity: 2.1,
    }),
    bladeDarkSpine: new THREE.MeshStandardMaterial({
      color: 0x4c5666,
      metalness: 0.88,
      roughness: 0.36,
      bumpMap: steelBump,
      bumpScale: 0.004,
      envMapIntensity: 1.25,
    }),
    bladeBrokenCore: new THREE.MeshStandardMaterial({
      color: 0x8a929e,
      metalness: 0.82,
      roughness: 0.62,
      emissive: 0xff5500,
      emissiveIntensity: 0.35,
    }),
    crossguardIron: new THREE.MeshStandardMaterial({
      color: 0x6e7684,
      metalness: 0.88,
      roughness: 0.34,
      bumpMap: steelBump,
      bumpScale: 0.005,
      envMapIntensity: 1.35,
    }),
    pommelBronze: new THREE.MeshStandardMaterial({
      color: 0xb88c46,
      metalness: 0.9,
      roughness: 0.28,
      envMapIntensity: 1.45,
    }),
    gripLeather: new THREE.MeshStandardMaterial({
      color: 0x2b1b14,
      metalness: 0.08,
      roughness: 0.78,
      bumpMap: gripBump,
      bumpScale: 0.018,
    }),
    gripCrimsonWrap: new THREE.MeshStandardMaterial({
      color: 0x4d1418,
      metalness: 0.1,
      roughness: 0.72,
      bumpMap: gripBump,
      bumpScale: 0.02,
    }),
    ashShaftWood: new THREE.MeshStandardMaterial({
      color: 0x5c4028,
      map: oakTex.map,
      bumpMap: oakTex.bumpMap,
      bumpScale: 0.012,
      metalness: 0.05,
      roughness: 0.74,
    }),
    floorSlate: new THREE.MeshStandardMaterial({
      map: floorTex.map,
      bumpMap: floorTex.bumpMap,
      bumpScale: 0.028,
      roughnessMap: floorTex.roughnessMap,
      roughness: 0.85,
      metalness: 0.18,
      envMapIntensity: 0.85,
    }),
    wallStone: new THREE.MeshStandardMaterial({
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.035,
      roughness: 0.86,
      metalness: 0.08,
      envMapIntensity: 0.5,
    }),
    pillarStone: new THREE.MeshStandardMaterial({
      color: 0x2c3240,
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.025,
      roughness: 0.78,
      metalness: 0.12,
    }),
    sanctumDoorOak: new THREE.MeshStandardMaterial({
      map: oakTex.map,
      bumpMap: oakTex.bumpMap,
      bumpScale: 0.03,
      roughness: 0.76,
      metalness: 0.08,
    }),
    wroughtIron: new THREE.MeshStandardMaterial({
      color: 0x252930,
      metalness: 0.86,
      roughness: 0.44,
      envMapIntensity: 1.0,
    }),
    armorPlateBright: new THREE.MeshStandardMaterial({
      color: 0x9aa6b8,
      metalness: 0.91,
      roughness: 1.0,
      normalMap: steelNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: steelRough,
      bumpMap: steelBump,
      bumpScale: 0.0022,
      envMapIntensity: 1.7,
    }),
    armorPlateBlack: new THREE.MeshStandardMaterial({
      color: 0x2c313b,
      metalness: 0.92,
      roughness: 1.0,
      normalMap: steelNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: steelRough,
      bumpMap: steelBump,
      bumpScale: 0.0024,
      envMapIntensity: 1.8,
    }),
    armorMail: new THREE.MeshStandardMaterial({
      color: 0x525a66,
      metalness: 0.78,
      roughness: 0.62,
      normalMap: mailNormal,
      normalScale: new THREE.Vector2(1.35, 1.35),
    }),
    tabardCrimson: new THREE.MeshStandardMaterial({
      color: 0x6e171d,
      roughness: 0.88,
      metalness: 0.04,
    }),
    tabardObsidian: new THREE.MeshStandardMaterial({
      color: 0x1d1a24,
      roughness: 0.86,
      metalness: 0.08,
    }),
  };
}
