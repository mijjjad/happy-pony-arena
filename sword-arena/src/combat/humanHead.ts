import * as THREE from 'three';
import type { HumanMaterialLibrary } from '../scene/humanMaterials';

/**
 * v0.4.1 · SCULPTED HUMAN HEAD
 *
 * The v0.4 head was assembled from overlapping spheres — it read as "a pile of
 * tumours", which is exactly what the player said. This version displaces ONE
 * continuous sphere mesh with an anatomical field (brow ridge, orbital sockets,
 * nasal bridge + tip + wings, cheekbones, philtrum, lips, chin, jaw taper,
 * temple hollows) so the silhouette is a single smooth human skull.
 */

export interface HumanHeadRig {
  group: THREE.Group;
  jaw: THREE.Group;
  eyes: THREE.Group[];
  setMouthOpen(v: number): void;
  setExpression(v: number): void;
}

export interface HumanHeadOptions {
  skinIndex?: number;
  irisIndex?: number;
  hair?: 'none' | 'short' | 'long' | 'topknot' | 'bald';
  beard?: 'none' | 'stubble' | 'full' | 'goatee';
  scar?: boolean;
  hairGrey?: boolean;
}

const gauss = (v: number, c: number, w: number): number =>
  Math.exp(-((v - c) * (v - c)) / (2 * w * w));

/**
 * A real human skull cross-section table, in metres, measured from the head's
 * mid-point (the plane through the middle of the eye sockets).
 *
 * y      = height
 * w      = half width (temples, zygomatic arch, jaw)
 * dfront = distance from the ear plane to the face surface
 * dback  = distance from the ear plane to the back of the skull
 */
interface HeadRing {
  y: number;
  w: number;
  dfront: number;
  dback: number;
}

const HEAD_RINGS: HeadRing[] = [
  { y: 0.0975, w: 0.006, dfront: 0.012, dback: 0.010 },
  { y: 0.0920, w: 0.028, dfront: 0.034, dback: 0.030 },
  { y: 0.0840, w: 0.046, dfront: 0.050, dback: 0.048 },
  { y: 0.0740, w: 0.058, dfront: 0.061, dback: 0.060 },
  { y: 0.0620, w: 0.065, dfront: 0.068, dback: 0.067 },
  { y: 0.0480, w: 0.0695, dfront: 0.073, dback: 0.070 },
  { y: 0.0340, w: 0.0715, dfront: 0.077, dback: 0.071 },
  { y: 0.0200, w: 0.0715, dfront: 0.079, dback: 0.070 },
  { y: 0.0060, w: 0.0705, dfront: 0.078, dback: 0.068 },
  { y: -0.0080, w: 0.0692, dfront: 0.076, dback: 0.066 },
  { y: -0.0220, w: 0.0668, dfront: 0.074, dback: 0.064 },
  { y: -0.0360, w: 0.0630, dfront: 0.072, dback: 0.062 },
  { y: -0.0480, w: 0.0580, dfront: 0.070, dback: 0.059 },
  { y: -0.0580, w: 0.0520, dfront: 0.068, dback: 0.055 },
  { y: -0.0670, w: 0.0450, dfront: 0.066, dback: 0.050 },
  { y: -0.0745, w: 0.0360, dfront: 0.063, dback: 0.044 },
  { y: -0.0805, w: 0.0260, dfront: 0.058, dback: 0.037 },
  { y: -0.0850, w: 0.0150, dfront: 0.050, dback: 0.028 },
  { y: -0.0880, w: 0.0040, dfront: 0.040, dback: 0.018 },
];

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/** Smooth (C1) interpolation through HEAD_RINGS — no stepped bands on the skull. */
function ringAt(y: number): HeadRing {
  const R = HEAD_RINGS;
  if (y >= R[0].y) return R[0];
  if (y <= R[R.length - 1].y) return R[R.length - 1];
  let i = 0;
  while (i < R.length - 2 && y < R[i + 1].y) i++;
  const a = R[i];
  const b = R[i + 1];
  const t = THREE.MathUtils.clamp((a.y - y) / (a.y - b.y || 1), 0, 1);
  const p0 = R[Math.max(0, i - 1)];
  const p3 = R[Math.min(R.length - 1, i + 2)];
  return {
    y,
    w: catmull(p0.w, a.w, b.w, p3.w, t),
    dfront: catmull(p0.dfront, a.dfront, b.dfront, p3.dfront, t),
    dback: catmull(p0.dback, a.dback, b.dback, p3.dback, t),
  };
}

/**
 * Lateral offset of the face surface for a vertex at (x, y) on the front of the
 * head: brow ridge, orbital sockets, nasal bridge / tip / wings, cheekbones,
 * philtrum, lips, chin. Returned in metres, added to +Z.
 */
function faceRelief(x: number, y: number): number {
  const ax = Math.abs(x);
  let d = 0;

  // brow ridge: a shelf that overhangs the eyes
  d += 0.0075 * gauss(y, 0.0225, 0.0085) * gauss(ax, 0.020, 0.030);
  // orbital sockets: recess the eyeballs into the skull
  d -= 0.0090 * (gauss(x, 0.0300, 0.0125) + gauss(x, -0.0300, 0.0125)) * gauss(y, 0.0055, 0.0110);
  // nasal root dip
  d -= 0.0040 * gauss(y, 0.0175, 0.0070) * gauss(ax, 0, 0.011);
  // nasal bridge -> tip: a continuous wedge, widest at the base
  const noseWidth = 0.0095 + 0.0085 * THREE.MathUtils.smoothstep(-y, -0.005, 0.045);
  d += 0.0195 * gauss(ax, 0, noseWidth) * gauss(y, -0.007, 0.027);
  d += 0.0150 * gauss(ax, 0, 0.0115) * gauss(y, -0.0245, 0.0085);
  // nasal wings
  d += 0.0060 * (gauss(x, 0.0135, 0.0055) + gauss(x, -0.0135, 0.0055)) * gauss(y, -0.0270, 0.0050);
  // cheekbones
  d += 0.0055 * (gauss(x, 0.0450, 0.0140) + gauss(x, -0.0450, 0.0140)) * gauss(y, -0.0085, 0.0120);
  // philtrum groove
  d -= 0.0018 * gauss(ax, 0, 0.0040) * gauss(y, -0.0375, 0.0060);
  // lips
  d += 0.0032 * gauss(y, -0.0455, 0.0042) * gauss(ax, 0, 0.0210);
  d += 0.0036 * gauss(y, -0.0570, 0.0045) * gauss(ax, 0, 0.0195);
  // mouth line
  d -= 0.0032 * gauss(y, -0.0512, 0.0022) * gauss(ax, 0, 0.0215);
  // chin ball
  d += 0.0060 * gauss(y, -0.0745, 0.0090) * gauss(ax, 0, 0.0175);
  // temple hollows (sides, not a front feature)
  d -= 0.0035 * gauss(ax, 0.0620, 0.0090) * gauss(y, 0.0330, 0.0150);
  return d;
}

/** Cached: every duelist shares one head geometry (it is expensive to build). */
let cachedHeadGeo: THREE.BufferGeometry | null = null;

export function buildHeadGeometry(seg = 64): THREE.BufferGeometry {
  if (cachedHeadGeo && seg === 64) return cachedHeadGeo;

  const rings = 72;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const yTop = 0.0975;
  const yBottom = -0.088;

  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    // more rings near the face (middle) than at the poles
    const y = yTop - (yTop - yBottom) * t;
    const ring = ringAt(y);
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const sx = Math.sin(a);
      const cz = Math.cos(a);
      let x = ring.w * sx;
      let z = cz >= 0 ? ring.dfront * cz : ring.dback * cz;

      // front-facing weight (1 at the centre of the face, 0 at the ears)
      const frontness = Math.max(0, cz);
      const fw = Math.pow(frontness, 2.2);
      if (fw > 0.001) {
        z += faceRelief(x, y) * fw;
      }
      // flatten the very back of the skull a touch (occiput plane)
      if (cz < -0.55) z *= 0.995;
      // narrow the skull just behind the brow (a human head pinches there)
      if (y > 0.03) x *= 1 - 0.06 * THREE.MathUtils.smoothstep(y, 0.03, 0.09);

      positions.push(x, y, z);
      uvs.push(j / seg, t);
    }
  }

  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j;
      const b = a + seg + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  // cap the crown
  const crownIndex = positions.length / 3;
  positions.push(0, yTop + 0.0022, 0.006);
  uvs.push(0.5, 0);
  for (let j = 0; j < seg; j++) {
    indices.push(crownIndex, j, j + 1);
  }
  // cap the jaw underside (hidden by the neck)
  const baseIndex = positions.length / 3;
  positions.push(0, yBottom - 0.001, 0.012);
  uvs.push(0.5, 1);
  const baseStart = (rings - 1) * (seg + 1);
  for (let j = 0; j < seg; j++) {
    indices.push(baseIndex, baseStart + j + 1, baseStart + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld the UV seam on the front midline: duplicated vertices there produce
  // two different normals and a visible crease straight down the face.
  const nAttr = geo.attributes.normal as THREE.BufferAttribute;
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  for (let i = 0; i < rings; i++) {
    const a = i * (seg + 1);
    const b = a + seg;
    tmpA.fromBufferAttribute(nAttr, a);
    tmpB.fromBufferAttribute(nAttr, b);
    tmpA.add(tmpB).normalize();
    nAttr.setXYZ(a, tmpA.x, tmpA.y, tmpA.z);
    nAttr.setXYZ(b, tmpA.x, tmpA.y, tmpA.z);
  }
  nAttr.needsUpdate = true;
  geo.computeBoundingSphere();

  if (seg === 64) cachedHeadGeo = geo;
  return geo;
}

export function buildHumanHead(
  mats: HumanMaterialLibrary,
  opts: HumanHeadOptions = {}
): HumanHeadRig {
  const skinMat = mats.skins[(opts.skinIndex ?? 0) % mats.skins.length];
  const hairMat = opts.hairGrey ? mats.hairGrey : mats.hairDark;
  const irisMat = mats.irises[(opts.irisIndex ?? 0) % mats.irises.length];

  const group = new THREE.Group();
  const mouthDark = new THREE.MeshStandardMaterial({
    color: 0x2b090c,
    roughness: 0.62,
    metalness: 0,
  });

  // ---------- SKULL / FACE ----------
  const skull = new THREE.Mesh(buildHeadGeometry(64), skinMat);
  skull.castShadow = true;
  skull.receiveShadow = true;
  group.add(skull);

  // ---------- EYES ----------
  const eyes: THREE.Group[] = [];
  for (const sgn of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(sgn * 0.0300, 0.0055, 0.0600);

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0128, 16, 12), mats.eyeWhite);
    sclera.scale.set(1, 0.86, 0.9);
    eye.add(sclera);

    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.0082, 22), irisMat);
    iris.position.z = 0.0109;
    eye.add(iris);

    const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.0034, 16), mats.pupil);
    pupil.position.z = 0.0116;
    eye.add(pupil);

    const glint = new THREE.Mesh(
      new THREE.CircleGeometry(0.0014, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    glint.position.set(0.0021, 0.0023, 0.0119);
    eye.add(glint);

    // Upper lid: a thin flattened shell that hoods the eye
    const lidGeo = new THREE.SphereGeometry(0.0138, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
    const upperLid = new THREE.Mesh(lidGeo, skinMat);
    upperLid.rotation.x = -0.30;
    upperLid.position.z = -0.0006;
    eye.add(upperLid);

    const lowerLid = new THREE.Mesh(
      new THREE.SphereGeometry(0.0134, 16, 10, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.38),
      skinMat
    );
    lowerLid.rotation.x = 0.16;
    eye.add(lowerLid);

    group.add(eye);
    eyes.push(eye);

    // Eyebrow: tapered strip following the brow arc
    const browGeo = new THREE.BoxGeometry(0.026, 0.0034, 0.0060);
    const brow = new THREE.Mesh(browGeo, mats.brow);
    brow.position.set(sgn * 0.0288, 0.0205, 0.0806);
    brow.rotation.z = -sgn * 0.10;
    brow.rotation.y = sgn * 0.16;
    group.add(brow);
  }

  // ---------- EARS ----------
  for (const sgn of [-1, 1]) {
    const ear = new THREE.Mesh(
      new THREE.SphereGeometry(0.0195, 12, 10),
      skinMat
    );
    ear.scale.set(0.28, 0.86, 0.52);
    ear.position.set(sgn * 0.0672, 0.002, -0.008);
    ear.rotation.y = sgn * 0.22;
    ear.castShadow = true;
    group.add(ear);

    const helix = new THREE.Mesh(new THREE.TorusGeometry(0.0105, 0.0026, 5, 12, Math.PI * 1.15), skinMat);
    helix.position.set(sgn * 0.0700, 0.002, -0.005);
    helix.rotation.set(0, sgn * Math.PI * 0.42, Math.PI * 0.12);
    group.add(helix);
  }

  // ---------- MOUTH ----------
  // One lens-shaped mesh: reads as a mouth line when closed and opens into a
  // dark cavity. (The v0.4 torus lips + box teeth poked through the cheeks.)
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 10), mouthDark);
  mouth.scale.set(0.0158, 0.0022, 0.0056);
  mouth.position.set(0, -0.0512, 0.0652);
  group.add(mouth);

  const upperTeeth = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.0042, 0.007), mats.teeth);
  upperTeeth.position.set(0, -0.0494, 0.0628);
  upperTeeth.visible = false;
  group.add(upperTeeth);

  // ---------- SCAR ----------
  if (opts.scar) {
    const scar = new THREE.Mesh(new THREE.BoxGeometry(0.0032, 0.055, 0.0035), mats.scar);
    scar.position.set(-0.030, 0.036, 0.0755);
    scar.rotation.z = -0.38;
    scar.rotation.y = -0.36;
    group.add(scar);
  }

  // ---------- HAIR ----------
  const hairStyle = opts.hair ?? 'short';
  if (hairStyle !== 'none' && hairStyle !== 'bald') {
    // Hair shell = a slightly inflated copy of the skull, clipped by the hairline.
    const capGeo = buildHeadGeometry(44);
    capGeo.scale(1.028, 1.028, 1.028);
    const posAttr = capGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < posAttr.count; i++) {
      const x = arr[i * 3];
      const y = arr[i * 3 + 1];
      const z = arr[i * 3 + 2];
      // hairline: high across the forehead, dropping to the nape at the back,
      // tucked behind the ears at the sides.
      const front = THREE.MathUtils.smoothstep(z, -0.05, 0.05);
      let hairline = -0.028 + front * 0.074;
      hairline += Math.max(0, Math.abs(x) - 0.05) * 0.55;
      if (y < hairline) {
        // pull hidden shell vertices INSIDE the skull instead of collapsing
        // them to a point (that produced spikes above the crown in v0.4).
        arr[i * 3] = x * 0.9;
        arr[i * 3 + 1] = y * 0.9;
        arr[i * 3 + 2] = z * 0.9;
      }
    }
    posAttr.needsUpdate = true;
    capGeo.computeVertexNormals();
    const cap = new THREE.Mesh(capGeo, hairMat);
    cap.castShadow = true;
    group.add(cap);

    if (hairStyle === 'long') {
      for (let i = 0; i < 7; i++) {
        const a = (i / 6 - 0.5) * 2.0;
        const lock = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.10, 0.014), hairMat);
        lock.position.set(Math.sin(a) * 0.062, -0.045, -0.055 - Math.cos(a) * 0.012);
        lock.rotation.x = 0.22;
        group.add(lock);
      }
    } else if (hairStyle === 'topknot') {
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.019, 12, 10), hairMat);
      knot.position.set(0, 0.104, -0.030);
      knot.scale.set(1, 1.2, 1);
      group.add(knot);
    }
  }

  // ---------- BEARD ----------
  const beardStyle = opts.beard ?? 'stubble';
  if (beardStyle === 'full') {
    const beardGeo = buildHeadGeometry(36);
    beardGeo.scale(1.022, 1.022, 1.022);
    const pa = beardGeo.attributes.position as THREE.BufferAttribute;
    const a2 = pa.array as Float32Array;
    for (let i = 0; i < pa.count; i++) {
      const x = a2[i * 3];
      const y = a2[i * 3 + 1];
      const z = a2[i * 3 + 2];
      // keep the jaw / chin / upper-lip region only
      const keep = y < -0.022 && z > 0.012;
      if (!keep) {
        a2[i * 3] = x * 0.9;
        a2[i * 3 + 1] = y * 0.9;
        a2[i * 3 + 2] = z * 0.9;
      }
    }
    pa.needsUpdate = true;
    beardGeo.computeVertexNormals();
    const beard = new THREE.Mesh(beardGeo, hairMat);
    group.add(beard);
  } else if (beardStyle === 'goatee') {
    const goatee = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.036, 8), hairMat);
    goatee.position.set(0, -0.082, 0.060);
    goatee.rotation.x = Math.PI;
    group.add(goatee);
  }

  // ---------- NECK ----------
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.052, 0.11, 14), skinMat);
  neck.position.set(0, -0.115, -0.008);
  neck.castShadow = true;
  group.add(neck);

  const rig: HumanHeadRig = {
    group,
    jaw: group,
    eyes,
    setMouthOpen(v: number) {
      const t = THREE.MathUtils.clamp(v, 0, 1);
      mouth.scale.y = 0.0022 + t * 0.0062;
      mouth.position.y = -0.0512 - t * 0.0022;
      upperTeeth.visible = t > 0.18;
    },
    setExpression(v: number) {
      const t = THREE.MathUtils.clamp(v, 0, 1);
      for (const eye of eyes) {
        eye.scale.y = 1 - t * 0.26;
      }
    },
  };

  return rig;
}
