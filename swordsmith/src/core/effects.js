/* =============================================================================
 * effects.js — 武器特效系统
 * -----------------------------------------------------------------------------
 * 所有特效都“长在刃上”，而不是浮在模型旁边：
 *   edgeCurve      从剑刃几何里采样出来的真实刃线（跟弯刀/镰刀/长枪都贴合）
 *   AuraRibbon     贴着刃线的流光带（花瓣/火焰/霜/雷/虚空……）
 *   Particles      粒子：樱花、火星、霜雾、雨滴、纸钱、齿轮屑……
 *   Lightning      沿刃身随机游走的电弧（LineSegments + 加色，每 40-80ms 重掷）
 *   RuneRing       护手上方旋转的符文环
 *   VoidDisk       虚空/时空 扭曲盘
 *   Trail          挥砍拖尾（预览会自转演示；游戏里可喂武器矩阵）
 *
 * 性能：每把武器最多 1 个 Points + 1 张 ribbon + 1 组线，30 把同屏也不崩。
 * 所有 update 都不分配 Vector3（用模块级临时量）。
 * ========================================================================== */
import * as THREE from 'three';
import { makeSprite } from './textures.js';

const TMP = new THREE.Vector3();
const TMP2 = new THREE.Vector3();
const TMPQ = new THREE.Quaternion();

/* ----------------------------------------------------------- 刃线采样 */

/**
 * 从刃身几何里抽出真实刃线：按 y 分 N 档，每档取 z 最大的点。
 * 返回 [{p:Vector3, t}]，t 为 0(根)→1(尖)。
 */
export function extractEdgeCurve(geo, samples = 48, opts = {}) {
  const { minZ = -1e9, outer = true } = opts;
  const pos = geo.attributes.position;
  const buckets = new Array(samples).fill(null).map(() => ({ z: outer ? -1e9 : 1e9, x: 0, y: 0, found: false }));
  let yMin = Infinity, yMax = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  const span = Math.max(yMax - yMin, 1e-6);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (z < minZ) continue;
    let k = Math.floor(((y - yMin) / span) * (samples - 1));
    k = Math.max(0, Math.min(samples - 1, k));
    const b = buckets[k];
    if ((outer && z > b.z) || (!outer && z < b.z)) { b.z = z; b.x = x; b.y = y; b.found = true; }
  }
  const pts = [];
  let last = null;
  for (let k = 0; k < samples; k++) {
    const b = buckets[k];
    if (!b.found) continue;
    if (!last) { b.y = yMin + (k / (samples - 1)) * span; }
    last = b;
    pts.push(new THREE.Vector3(b.x * 0.2, b.y, b.z));
  }
  // 单调 y 平滑
  for (let i = 1; i < pts.length; i++) pts[i].y = Math.max(pts[i].y, pts[i - 1].y + 1e-4);
  return pts;
}

/* ----------------------------------------------------------- 流光刃带 */

const AURA_VS = /* glsl */`
  attribute vec3 aFlow;      // x: 沿刃 t, y: 侧向 uv, z: 1=刃口
  varying vec3 vFlow;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vFlow = aFlow;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const AURA_FS = /* glsl */`
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uColor2;
  uniform float uIntensity;
  uniform float uMode;      // 0 花瓣 1 火 2 霜 3 雷 4 虚空 5 金粉 6 墨
  uniform float uSwing;
  varying vec3 vFlow;
  varying float vGauss;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0,0.0)), f.x),
               mix(hash(i + vec2(0.0,1.0)), hash(i + vec2(1.0,1.0)), f.x), f.y);
  }
  void main() {
    float t = vFlow.x;
    float s = vFlow.y;
    // 横向高斯衰减：中间最亮，向两侧散开
    float core = pow(1.0 - abs(s), 2.4);
    float halo = pow(1.0 - abs(s), 0.8);
    float flow = noise(vec2(t * 11.0 - uTime * 1.3, abs(s) * 2.5));
    vec3 col = mix(uColor, uColor2, flow * 0.7 + core * 0.4);
    float a = 0.0;
    if (uMode < 0.5) {
      float petals = smoothstep(0.72, 1.0, noise(vec2(t * 22.0 - uTime * 1.2, s * 6.0)));
      a = halo * (0.10 + petals * 0.32);
      col += petals * vec3(0.9, 0.5, 0.7);
    } else if (uMode < 1.5) {
      float flame = smoothstep(0.25, 1.0, noise(vec2(t * 12.0 - uTime * 2.2, s * 4.0)));
      a = halo * (0.16 + flame * 0.5);
      col = mix(vec3(1.0, 0.38, 0.05), vec3(1.0, 0.95, 0.7), flame);
    } else if (uMode < 2.5) {
      float ice = smoothstep(0.55, 1.0, noise(vec2(t * 16.0, s * 5.0 + uTime * 0.5)));
      a = halo * (0.12 + ice * 0.4) + core * 0.25;
    } else if (uMode < 3.5) {
      float bolt = step(0.88, hash(vec2(floor(t * 36.0), floor(uTime * 26.0))));
      a = halo * (0.10 + bolt * 0.7);
      col = mix(uColor, vec3(0.9, 0.98, 1.0), bolt);
    } else if (uMode < 4.5) {
      float r = noise(vec2(t * 10.0 + uTime * 0.8, s * 4.0));
      a = halo * (0.22 + r * 0.4) + core * 0.2;
      col = mix(vec3(0.35, 0.08, 0.6), uColor2, r);
    } else if (uMode < 5.5) {
      float sp = step(0.72, hash(vec2(floor(t * 50.0), floor(abs(s) * 16.0 + uTime * 3.0))));
      a = halo * (0.08 + sp * 0.35);
    } else {
      // 墨：不做加色，而是暗色烟
      a = halo * 0.28;
      col = vec3(0.16, 0.09, 0.22);
    }
    a += core * 0.55;
    a *= uIntensity * (0.8 + uSwing * 2.2);
    gl_FragColor = vec4(col * (1.6 + core * 1.4), clamp(a, 0.0, 1.0));
  }
`;

export function makeAuraRibbon(edgeCurve, opts = {}) {
  const {
    color = '#ff9ecb', color2 = '#ffe3f1', mode = 0, width = 0.006,
    intensity = 1,
  } = opts;
  const n = edgeCurve.length;
  if (n < 3) return null;
  // 沿刃线的“发光鞘”：每个采样点生成一对横向顶点（世界坐标），
  // 每帧由 shader 面向相机展开（软件 billboard），这样从任何角度看都是一条光带。
  const verts = [], flows = [], index = [];
  for (let i = 0; i < n; i++) {
    const p = edgeCurve[i];
    const t = i / (n - 1);
    // 两侧顶点用与刃平行的切线方向，稍后再在 shader 里混合
    for (const s of [-1, 1]) {
      verts.push(p.x, p.y, p.z);
      flows.push(t, s, 0);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b = (i + 1) * 2;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flows, 3));
  g.setIndex(index);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      attribute vec3 aFlow;
      uniform float uTime;
      uniform float uWidth;
      varying vec3 vFlow;
      varying float vGauss;
      void main() {
        vFlow = aFlow;
        // 用相邻点的切线（近似用 uv.y 与位置差）→ 相机朝向展开
        // 简化：把模型坐标点变换到视图空间后再向相机方向偏移
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        // 视图空间里，刃线方向 = 位置沿 uv 的变化；我们用 Y 方向近似，足够贴合刀身
        vec3 axis = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        vec3 toCam = normalize(-mv.xyz);
        vec3 sideDir = normalize(cross(axis, toCam));
        float wob = 0.85 + 0.15 * sin(aFlow.x * 40.0 - uTime * 9.0);
        float dist = length(mv.xyz);
        mv.xyz += sideDir * aFlow.y * uWidth * clamp(dist * 0.55, 0.35, 1.6) * wob;
        vGauss = 1.0 - abs(aFlow.y);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: AURA_FS,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uColor2: { value: new THREE.Color(color2) },
      uIntensity: { value: intensity },
      uMode: { value: mode },
      uSwing: { value: 0 },
      uWidth: { value: width },
    },
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.userData.isFx = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

/* ------------------------------------------------------------- 粒子系统 */

const PART_VS = /* glsl */`
  attribute float aSize;
  attribute float aLife;
  attribute vec3 aColor;
  attribute float aRot;
  varying float vLife;
  varying vec3 vColor;
  varying float vRot;
  void main() {
    vLife = aLife; vColor = aColor; vRot = aRot;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (300.0 / max(-mv.z, 0.1));
    gl_Position = projectionMatrix * mv;
  }
`;
const PART_FS = /* glsl */`
  uniform sampler2D uMap;
  uniform float uShape;
  varying float vLife;
  varying vec3 vColor;
  varying float vRot;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    p = mat2(c, -s, s, c) * p;
    vec2 uv = p + 0.5;
    if (uShape > 0.5) {
      // 花瓣形状（sprite 已画好）
      vec4 tx = texture2D(uMap, uv);
      if (tx.a < 0.28) discard;
      gl_FragColor = vec4(vColor * 1.2, tx.a * tx.a * vLife * 0.95);
    } else {
      float d = length(p);
      float a = smoothstep(0.5, 0.0, d);
      gl_FragColor = vec4(vColor * 1.35, a * a * vLife * 0.85);
    }
  }
`;

/**
 * ParticleField：一个可循环复用的 Points 池。
 * 支持 preset: petal(樱花)、ember(火星)、mist(霜雾)、spark(火花)、
 *              bubble(气泡)、ash(灰烬)、coin(纸钱)、gear(碎屑)、rain(细雨)
 */
export class ParticleField {
  constructor(preset, opts = {}) {
    this.preset = preset;
    this.count = opts.count || this.defaultCount();
    this.origin = new THREE.Vector3(...(opts.origin || [0, 0.4, 0]));
    this.box = opts.box || [0.42, 1.15, 0.36];   // 生成范围
    this.colorA = new THREE.Color(opts.color || '#ffffff');
    this.colorB = new THREE.Color(opts.color2 || opts.color || '#ffffff');
    this.speed = opts.speed ?? 1;
    this.gravity = opts.gravity ?? this.defaultGravity();
    this.wind = new THREE.Vector3(...(opts.wind || [0.02, 0, 0.01]));
    this.seed = opts.seed || 1;
    this.rate = 1;
    this.life = new Float32Array(this.count);
    this.maxLife = new Float32Array(this.count);
    this.sizes = new Float32Array(this.count);
    this.vel = new Float32Array(this.count * 3);
    this.rot = new Float32Array(this.count);
    this.rotV = new Float32Array(this.count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(this.count), 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    geo.setAttribute('aRot', new THREE.BufferAttribute(this.rot, 1));
    const isPetal = preset === 'petal' || preset === 'leaf';
    const mat = new THREE.ShaderMaterial({
      vertexShader: PART_VS,
      fragmentShader: PART_FS,
      transparent: true,
      depthWrite: false,
      blending: preset === 'ash' || preset === 'mist' ? THREE.NormalBlending : THREE.AdditiveBlending,
      uniforms: {
        uMap: { value: makeSprite(isPetal ? 'petal' : 'soft') },
        uShape: { value: isPetal ? 1 : 0 },
      },
    });
    if (!isPetal) mat.blending = THREE.AdditiveBlending;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.userData.isFx = true;
    this.rng = mulberry32(this.seed);
    for (let i = 0; i < this.count; i++) this.respawn(i, true);
  }
  defaultCount() {
    return { petal: 160, ember: 120, mist: 80, spark: 90, bubble: 70, ash: 130, coin: 50, gear: 60, rain: 120, leaf: 70 }[this.preset] || 100;
  }
  defaultGravity() {
    return { petal: -0.10, ember: 0.22, mist: 0.04, spark: -1.4, bubble: 0.25, ash: -0.06, coin: -0.45, gear: -1.0, rain: -3.2, leaf: -0.12 }[this.preset] ?? -0.2;
  }
  respawn(i, initial = false) {
    const g = this.points.geometry.attributes.position;
    const [bx, by, bz] = this.box;
    const r = this.rng;
    g.setXYZ(i, this.origin.x + (r() - 0.5) * bx, this.origin.y + (r() - 0.5) * by, this.origin.z + (r() - 0.5) * bz);
    this.vel[i * 3] = (r() - 0.5) * 0.12 * this.speed;
    this.vel[i * 3 + 1] = (this.preset === 'spark' ? 0.2 + r() * 0.8 : (r() - 0.4) * 0.12) * this.speed;
    this.vel[i * 3 + 2] = (r() - 0.5) * 0.12 * this.speed;
    const life = { petal: 4.5, ember: 1.2, mist: 5, spark: 0.7, bubble: 4, ash: 5, coin: 3.4, gear: 1.6, rain: 1.2, leaf: 5 }[this.preset] || 3;
    this.maxLife[i] = life * (0.6 + r() * 0.8);
    this.life[i] = initial ? r() * this.maxLife[i] : this.maxLife[i];
    this.sizes[i] = { petal: 0.042, ember: 0.03, mist: 0.26, spark: 0.026, bubble: 0.045, ash: 0.03, coin: 0.055, gear: 0.036, rain: 0.028, leaf: 0.045 }[this.preset] * (0.7 + r() * 0.7);
    const c = this.colorA.clone().lerp(this.colorB, r());
    const ca = this.points.geometry.attributes.aColor;
    ca.setXYZ(i, c.r, c.g, c.b);
    this.rot[i] = r() * Math.PI * 2;
    this.rotV[i] = (r() - 0.5) * (this.preset === 'petal' ? 2.5 : 6);
  }
  update(dt, time, swing = 0) {
    const g = this.points.geometry;
    const pos = g.attributes.position;
    const lifeA = g.attributes.aLife;
    const rotA = g.attributes.aRot;
    const sizeA = g.attributes.aSize;
    const t = time;
    const swirl = this.preset === 'petal' ? 1.4 : 0.5;
    for (let i = 0; i < this.count; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.respawn(i); continue; }
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const vx = this.vel[i * 3], vy = this.vel[i * 3 + 1], vz = this.vel[i * 3 + 2];
      // 花瓣/灰烬走螺旋飘落
      const ph = i * 1.7 + t * 0.6;
      x += (vx + this.wind.x + Math.sin(ph) * 0.06 * swirl) * dt + swing * 0.20 * dt;
      y += (vy + this.gravity * dt * 0.0) * dt + this.gravity * dt + swing * 0.05 * dt;
      z += (vz + this.wind.z + Math.cos(ph * 0.8) * 0.06 * swirl) * dt;
      pos.setXYZ(i, x, y, z);
      const k = Math.min(1, this.life[i] / (this.maxLife[i] * 0.5));
      lifeA.setX(i, 0.25 + 0.75 * k);
      rotA.setX(i, this.rot[i] += this.rotV[i] * dt);
      sizeA.setX(i, this.sizes[i]);
    }
    pos.needsUpdate = true;
    lifeA.needsUpdate = true;
    rotA.needsUpdate = true;
    sizeA.needsUpdate = true;
  }
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* --------------------------------------------------------------- 电弧 */

const BOLT_VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const BOLT_FS = `
  uniform float uTime; uniform vec3 uColor; uniform float uIntensity; uniform float uSeed;
  varying vec2 vUv;
  float h(float x){ return fract(sin(x*127.1+uSeed)*43758.5453); }
  void main(){
    float flick = step(0.35, h(floor(uTime*30.0)));
    float core = smoothstep(0.0,0.35,abs(vUv.y-0.5)*2.0);
    float a = (1.0-core) * flick * uIntensity;
    gl_FragColor = vec4(uColor*(1.8+a), a);
  }
`;

export function makeLightning(edgeCurve, opts = {}) {
  const group = new THREE.Group();
  group.userData.isFx = true;
  const n = edgeCurve.length;
  if (n < 3) return group;
  const branches = opts.branches || 3;
  const seg = 22;
  const geos = [];
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: BOLT_VS, fragmentShader: BOLT_FS,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(opts.color || '#8fe9ff') },
      uIntensity: { value: opts.intensity ?? 1 },
      uSeed: { value: Math.random() * 100 },
    },
  });
  group.userData.mat = mat;
  group.userData.edge = edgeCurve;
  group.userData.seg = seg;
  group.userData.branches = branches;
  group.userData.next = 0;
  const lines = [];
  for (let b = 0; b < branches; b++) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(seg * 2 * 2 * 3); // 两个端点 * seg
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const uv = new Float32Array(seg * 2 * 2);
    for (let i = 0; i < seg * 2; i++) { uv[i * 2] = 0; uv[i * 2 + 1] = i % 2; }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // 用 LineSegments 太细，用很窄的四边形条带做“电丝”
    const geo = buildBoltRibbon(g.attributes.position, seg, 0.0045);
    lines.push(geo);
    group.add(new THREE.Mesh(geo, mat));
  }
  group.userData.lines = lines;
  return group;
}

function buildBoltRibbon(posAttr, seg, width) {
  // 每段一个四边形（两个三角），顶点 = seg*2*2
  const count = seg * 2 * 2;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  const idx = [];
  for (let i = 0; i < seg; i++) {
    const a = i * 4;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(idx);
  geo.userData.width = width;
  return geo;
}

export function updateLightning(group, time, dt, swing) {
  const mat = group.userData.mat;
  if (!mat) return;
  mat.uniforms.uTime.value = time;
  mat.uniforms.uIntensity.value = (0.35 + swing * 1.4) * (group.userData.intensity ?? 1);
  group.userData.next -= dt;
  if (group.userData.next > 0) return;
  group.userData.next = 0.045 + Math.random() * 0.07;
  const edge = group.userData.edge;
  const seg = group.userData.seg;
  const rng = group.userData.rng || (group.userData.rng = mulberry32(77));
  for (let b = 0; b < group.children.length; b++) {
    const m = group.children[b];
    const geo = m.geometry;
    const p = geo.attributes.position;
    const u = geo.attributes.uv;
    const start = Math.floor(rng() * (edge.length * 0.45));
    const lenPts = Math.floor(seg * 0.6 + rng() * seg * 0.4);
    for (let i = 0; i < seg; i++) {
      const k = Math.min(edge.length - 1, start + Math.floor((i / seg) * lenPts));
      const e = edge[k];
      const jitter = 0.012 + rng() * 0.02;
      const ox = (rng() - 0.5) * jitter, oz = (rng() - 0.5) * jitter;
      const px = e.x + ox, py = e.y, pz = e.z + oz;
      const w = 0.0035;
      const a = i * 4;
      p.setXYZ(a, px, py, pz - w);
      p.setXYZ(a + 1, px, py, pz + w);
      p.setXYZ(a + 2, px + (rng() - 0.5) * 0.01, py + 0.005, pz - w);
      p.setXYZ(a + 3, px + (rng() - 0.5) * 0.01, py + 0.005, pz + w);
      u.setXY(a, 0, 0); u.setXY(a + 1, 1, 0); u.setXY(a + 2, 0, 1); u.setXY(a + 3, 1, 1);
    }
    p.needsUpdate = true;
    u.needsUpdate = true;
    geo.computeBoundingSphere();
  }
}

/* ------------------------------------------------------------- 符文环 */

export function makeRuneRing(r = 0.08, y = 0.02, opts = {}) {
  const color = new THREE.Color(opts.color || '#66f0ff');
  const g = new THREE.Group();
  g.userData.isFx = true;
  const ringGeo = new THREE.TorusGeometry(r, r * 0.018, 6, 48);
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opts.opacity ?? 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const t = new THREE.Mesh(ringGeo, mat);
  t.rotation.x = Math.PI / 2;
  g.add(t);
  // 环上小符块
  const n = opts.runes || 6;
  const runeMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const s = new THREE.Mesh(new THREE.BoxGeometry(r * 0.09, r * 0.02, r * 0.22), runeMat);
    s.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    s.rotation.y = -a;
    g.add(s);
  }
  g.position.y = y;
  g.userData.spin = opts.spin ?? 0.8;
  return g;
}

/* -------------------------------------------------------------- 虚空盘 */

const VOID_FS = `
  uniform float uTime; uniform vec3 uColor; uniform vec3 uColor2; uniform float uOpacity;
  varying vec2 vUv;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
  void main(){
    vec2 p = vUv - 0.5;
    float r = length(p);
    float a = atan(p.y, p.x);
    float swirl = noise(vec2(a * 2.2 + r * 6.0 - uTime * 1.6, r * 8.0 - uTime * 0.9));
    float ring = smoothstep(0.5, 0.12, r) * smoothstep(0.02, 0.18, r);
    float glow = (0.3 + swirl * 0.9) * ring;
    vec3 col = mix(uColor, uColor2, swirl);
    float alpha = glow * uOpacity * smoothstep(0.5, 0.34, r);
    gl_FragColor = vec4(col * (1.2 + swirl * 1.6), alpha);
  }
`;

export function makeVoidDisk(radius = 0.1, opts = {}) {
  const g = new THREE.PlaneGeometry(radius * 2, radius * 2, 1, 1);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: VOID_FS,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(opts.color || '#3b0b58') },
      uColor2: { value: new THREE.Color(opts.color2 || '#c17bff') },
      uOpacity: { value: opts.opacity ?? 0.75 },
    },
  });
  const m = new THREE.Mesh(g, mat);
  m.userData.isFx = true;
  return m;
}

/* ------------------------------------------------------------- 挥砍拖尾 */

/**
 * SwingTrail：把每帧的“刃根/刃尖世界坐标”推进环形缓冲，生成一条带状拖尾。
 * 用于预览动画或游戏里绑定武器矩阵。
 */
export class SwingTrail {
  constructor(color = '#bfe6ff', opts = {}) {
    this.n = opts.segments || 26;
    this.points = Array.from({ length: this.n }, () => ({
      root: new THREE.Vector3(), tip: new THREE.Vector3(), life: 0,
    }));
    this.head = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.n * 2 * 3), 3));
    geo.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(this.n * 2), 1));
    geo.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(this.n * 2), 1));
    const idx = [];
    for (let i = 0; i < this.n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `
        attribute float aT; attribute float aLife;
        varying float vT; varying float vL;
        void main(){ vT = aT; vL = aLife; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
      `,
      fragmentShader: `
        uniform vec3 uColor; uniform float uHeat; varying float vT; varying float vL;
        void main(){
          float edge = smoothstep(0.0, 0.22, vT) * smoothstep(1.0, 0.62, vT);
          // 靠近刃尖更亮，生命值平方衰减（越旧越淡）
          float heat = pow(vL, 1.6);
          float a = edge * heat * 0.85 * uHeat;
          gl_FragColor = vec4(uColor * (2.2 + vT * 1.6), a);
        }
      `,
      uniforms: { uColor: { value: new THREE.Color(color) }, uHeat: { value: 0 } },
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mat = mat;
    this.mesh.frustumCulled = false;
    this.mesh.userData.isFx = true;
  }
  push(root, tip) {
    const p = this.points[this.head];
    p.root.copy(root); p.tip.copy(tip); p.life = 1;
    this.head = (this.head + 1) % this.n;
  }
  update(dt, swing = 0) {
    this.mat.uniforms.uHeat.value = Math.max(0, Math.min(1, swing * 1.6));
    const pos = this.mesh.geometry.attributes.position;
    const lifeA = this.mesh.geometry.attributes.aLife;
    const tA = this.mesh.geometry.attributes.aT;
    // 从最老到最新排
    for (let i = 0; i < this.n; i++) {
      const idx = (this.head + i) % this.n;
      const p = this.points[idx];
      p.life = Math.max(0, p.life - dt * 3.6);
      const a = i * 2;
      pos.setXYZ(a, p.root.x, p.root.y, p.root.z);
      pos.setXYZ(a + 1, p.tip.x, p.tip.y, p.tip.z);
      tA.setX(a, i / (this.n - 1)); tA.setX(a + 1, i / (this.n - 1));
      lifeA.setX(a, p.life); lifeA.setX(a + 1, p.life);
    }
    pos.needsUpdate = true; lifeA.needsUpdate = true; tA.needsUpdate = true;
  }
}

/* ------------------------------------------------------------ FX 组装器 */

const PRESET = {
  petal: { color: '#ffb3d1', color2: '#ff5fa2', mode: 0, preset: 'petal', aura: '#ff9ecb', aura2: '#ffe4f0', width: 0.016, count: 170 },
  flame: { color: '#ff7733', color2: '#ffd27a', mode: 1, preset: 'ember', aura: '#ff6a1f', aura2: '#ffd76b', width: 0.02, count: 150 },
  frost: { color: '#b7e6ff', color2: '#ffffff', mode: 2, preset: 'mist', aura: '#8fd7ff', aura2: '#ffffff', width: 0.018, count: 110 },
  storm: { color: '#9fe4ff', color2: '#c48fff', mode: 3, preset: 'spark', aura: '#7fd6ff', aura2: '#c8a4ff', width: 0.014, count: 130 },
  void: { color: '#8b3cff', color2: '#ff49c8', mode: 4, preset: 'ash', aura: '#7a2ecc', aura2: '#ff5ad9', width: 0.03, count: 150 },
  gold: { color: '#ffe0a0', color2: '#ffb84d', mode: 5, preset: 'spark', aura: '#ffd37a', aura2: '#fff3c4', width: 0.012, count: 110 },
  ink: { color: '#3a2a55', color2: '#120a1c', mode: 6, preset: 'ash', aura: '#291a3d', aura2: '#6b4fa0', width: 0.026, count: 130 },
};

/**
 * createFx：给“已经建好的武器组”挂上所有特效。
 * 参数 weapon: { group, bladeGeo, edgeCurve, spec.fx }
 */
export function createFx(weapon, opts = {}) {
  const spec = weapon.spec.fx || {};
  const preset = PRESET[spec.preset] || PRESET.petal;
  const group = new THREE.Group();
  group.userData.isFx = true;
  group.name = 'fx';
  const edge = weapon.edgeCurve || [];
  const rig = { group, updaters: [], materials: [], byName: {} };

  // 1) 刃身流光
  if (spec.aura !== false && edge.length > 3) {
    const aura = makeAuraRibbon(edge, {
      color: spec.auraColor || preset.aura,
      color2: spec.auraColor2 || preset.aura2,
      mode: spec.mode ?? preset.mode,
      width: spec.auraWidth ?? preset.width,
      intensity: spec.auraIntensity ?? 1,
    });
    if (aura) {
      group.add(aura);
      rig.materials.push(aura.material);
      rig.byName.aura = aura;
      rig.updaters.push((t, dt, swing) => {
        aura.material.uniforms.uTime.value = t;
        aura.material.uniforms.uSwing.value = swing;
      });
    }
  }

  // 2) 粒子
  if (spec.particles !== false) {
    const pf = new ParticleField(spec.presetParticles || preset.preset, {
      count: Math.min(200, spec.count || preset.count),
      origin: [0, 0.45, 0],
      box: [0.55, 1.5, 0.35],
      color: spec.particleColor || preset.color,
      color2: spec.particleColor2 || preset.color2,
      speed: spec.speed ?? 1,
      seed: weapon.seed || 7,
    });
    group.add(pf.points);
    rig.particles = pf;
    rig.updaters.push((t, dt, swing) => pf.update(dt * (1 + swing * 0.6), t, swing));
  }

  // 3) 电弧
  if (spec.lightning && edge.length > 3) {
    const bolt = makeLightning(edge, { color: spec.lightningColor || '#8fe9ff', intensity: spec.lightningIntensity ?? 1 });
    bolt.userData.intensity = spec.lightningIntensity ?? 1;
    group.add(bolt);
    const mats = bolt.children.map((c) => c.material);
    rig.materials.push(...mats);
    rig.byName.lightning = bolt;
    rig.updaters.push((t, dt, swing) => updateLightning(bolt, t, dt, swing * (spec.lightningSwingBoost ?? 1)));
  }

  // 4) 符文环
  if (spec.runeRing) {
    const rr = makeRuneRing(spec.runeRing.r ?? 0.07, spec.runeRing.y ?? 0.03, { color: spec.runeRing.color || '#7ff0ff', runes: spec.runeRing.runes || 6 });
    group.add(rr);
    rig.byName.runeRing = rr;
    rig.updaters.push((t, dt) => { rr.rotation.y += dt * rr.userData.spin; });
  }

  // 5) 虚空盘 / 法阵
  if (spec.voidDisk) {
    const vd = makeVoidDisk(spec.voidDisk.r ?? 0.12, spec.voidDisk);
    vd.position.set(0, spec.voidDisk.y ?? 0.5, 0);
    vd.rotation.x = -Math.PI / 2 + (spec.voidDisk.tilt ?? 0);
    group.add(vd);
    rig.byName.voidDisk = vd;
    rig.materials.push(vd.material);
    rig.updaters.push((t, dt) => { vd.material.uniforms.uTime.value = t; vd.rotation.z += dt * (spec.voidDisk.spin ?? 0.6); });
  }

  // 6) 拖尾（由预览/游戏驱动）
  if (spec.trail !== false) {
    const tr = new SwingTrail(spec.trailColor || preset.aura, { segments: 28 });
    group.add(tr.mesh);
    rig.trail = tr;
    rig.updaters.push((t, dt, sw) => tr.update(dt, sw));
  }

  rig.update = (t, dt, swing = 0) => { for (const u of rig.updaters) u(t, dt, swing); };
  // 特效几何不受权重影响：挂到武器组根节点的兄弟层（仍然是它子节点但标记）
  weapon.group.add(group);
  weapon.fx = rig;
  return rig;
}
