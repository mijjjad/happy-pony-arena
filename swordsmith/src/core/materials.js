/* =============================================================================
 * materials.js — PBR 材质库（金属反光 / 清漆 / 自发光 / 特效）
 * -----------------------------------------------------------------------------
 * 反光是靠三层叠出来的：
 *   1) 贴图 (map/orm/normal)  —— 宏观质感：拉丝、锤痕、皮纹
 *   2) 顶点色 aShade         —— 细节起伏：血槽、浮雕、局部明暗
 *   3) three 的 MeshPhysicalMaterial：清漆层(clearcoat) + 双面反光 + 环境贴图
 * 光照不足时金属会发黑，所以库自带“摄影棚环境贴图”（studioEnv），
 * 任何相机都能立刻看到反光——这是“看着像金属”的 90%。
 * ========================================================================== */
import * as THREE from 'three';
import { getSurface } from './textures.js';

const SURFACE = {
  steel:    { kind: 'steel',    color: '#dfe6ee', rough: 0.28, metal: 1.0, cc: 0.10 },
  damascus: { kind: 'damascus', color: '#c6ccd4', rough: 0.24, metal: 1.0, cc: 0.12 },
  iron:     { kind: 'iron',     color: '#b9bfc7', rough: 0.58, metal: 0.95, cc: 0.04 },
  brass:    { kind: 'brass',    color: '#e7c27c', rough: 0.30, metal: 1.0, cc: 0.08 },
  gold:     { kind: 'gold',     color: '#ffd15c', rough: 0.20, metal: 1.0, cc: 0.12 },
  wood:     { kind: 'wood',     color: '#a06b3f', rough: 0.55, metal: 0.0, cc: 0.25 },
  leather:  { kind: 'leather',  color: '#8a5c3c', rough: 0.72, metal: 0.0, cc: 0.06 },
  fabric:   { kind: 'fabric',   color: '#b8bcc4', rough: 0.78, metal: 0.0, cc: 0.0 },
  bone:     { kind: 'bone',     color: '#e7d9bd', rough: 0.36, metal: 0.0, cc: 0.32 },
  obsidian: { kind: 'obsidian', color: '#2b2733', rough: 0.12, metal: 0.6, cc: 0.9 },
  filigree: { kind: 'filigree', color: '#e8c887', rough: 0.28, metal: 1.0, cc: 0.12 },
  scale:    { kind: 'scale',    color: '#2f8f7d', rough: 0.28, metal: 0.6, cc: 0.65 },
  meteor:   { kind: 'meteor',   color: '#aeb6c0', rough: 0.30, metal: 1.0, cc: 0.08 },
  steelDark:{ kind: 'steel',    color: '#6a7078', rough: 0.42, metal: 1.0, cc: 0.06 },
  // 刃口不要用纯白：金属的高光应该来自环境图，底色太白就会“爆成一片白板”
  // 刃口：metalness 保持 1.0（真金属），但环境反射必须加倍 ——
  // 刃身是平面，正对镜头时反射的是相机背后那块暗区，不加亮就是一整块黑板。
  blade:    { kind: 'steel',    color: '#ccd4dd', rough: 0.20, metal: 1.0, cc: 0.22, env: 2.6 },
};

/* ---------------------------------------------------------- 摄影棚环境 */

let _studioTex = null;

/** 生成一张等距柱状投影的摄影棚环境图：上亮下暗 + 三块柔光灯箱 */
export function studioEnv(renderer) {
  if (_studioTex && _studioTex.renderer === renderer) return _studioTex;
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  // 天空→地面的纵向渐变
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0.0, '#eef4fb');
  g.addColorStop(0.3, '#c3d1e2');
  g.addColorStop(0.5, '#8c9aae');
  g.addColorStop(0.53, '#3a4049');
  g.addColorStop(1.0, '#12151a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // 柔光灯箱（多个方向），保证旋转时总有高光扫过
  const lamp = (x, y, w, h, color, a) => {
    const lg = ctx.createRadialGradient(x, y, 0, x, y, Math.max(w, h));
    lg.addColorStop(0, color);
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = a;
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  };
  /* 均匀的“天穹底光”：从地平线往上，整个上半球都有一层柔光。
     没有这一层，狭窄的平面刃身正对镜头时（反射方向恰好落在相机背后）
     就只能反射到下半球的暗部 → 整片变黑。细长的太刀/薙刀最容易中招。 */
  const dome = ctx.createLinearGradient(0, H * 0.5, 0, 0);
  dome.addColorStop(0.0, 'rgba(120,140,168,0.55)');
  dome.addColorStop(1.0, 'rgba(200,218,242,0.85)');
  ctx.fillStyle = dome;
  ctx.fillRect(0, 0, W, H * 0.5);

  lamp(W * 0.18, H * 0.22, 260, 150, '#fffaf0', 1.0);
  lamp(W * 0.62, H * 0.14, 210, 130, '#eef6ff', 0.95);
  lamp(W * 0.88, H * 0.38, 230, 110, '#fff0d2', 0.8);
  lamp(W * 0.4, H * 0.44, 300, 90, '#d2e2ff', 0.55);
  lamp(W * 0.05, H * 0.5, 160, 80, '#ffd9b0', 0.45);
  /* 相机背后（赤道附近）加两盏：这是“正对镜头的平面”唯一能反射到的地方 */
  lamp(W * 0.5, H * 0.56, 340, 120, '#dfeaf8', 0.70);
  lamp(W * 0.0,  H * 0.30, 200, 170, '#eaf2ff', 0.60);
  lamp(W * 1.0,  H * 0.30, 200, 170, '#eaf2ff', 0.60);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.renderer = renderer;
  _studioTex = tex;
  return tex;
}

/* ------------------------------------------------------- 宝石 / 特殊槽 */

const GEM_DEFS = {
  gem:       { color: '#2fd6c4', emissive: '#0d6f66', ei: 0.55 },
  'gem-ruby':{ color: '#e0114a', emissive: '#7a001f', ei: 0.7 },
  'gem-sapphire': { color: '#2f6bff', emissive: '#0a2a8a', ei: 0.7 },
  'gem-jade':{ color: '#39c06a', emissive: '#0c4a24', ei: 0.5 },
  'gem-topaz': { color: '#ffb53d', emissive: '#7a4400', ei: 0.6 },
  'gem-amethyst': { color: '#a45bff', emissive: '#3d0f7a', ei: 0.8 },
};

function gemMat(key, override = {}) {
  const def = GEM_DEFS[key] || GEM_DEFS.gem;
  const ck = 'gem:' + key + JSON.stringify(override);
  if (MAT_CACHE.has(ck)) return MAT_CACHE.get(ck);
  const mat = new THREE.MeshPhysicalMaterial({
    color: override.color ?? def.color,
    emissive: new THREE.Color(override.emissive ?? def.emissive),
    emissiveIntensity: override.emissiveIntensity ?? def.ei,
    roughness: 0.05,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 1.5,
    flatShading: true,
  });
  MAT_CACHE.set(ck, mat);
  return mat;
}

/* ------------------------------------------------------------ 材质缓存 */

const MAT_CACHE = new Map();

export function resetMaterials() {
  for (const m of MAT_CACHE.values()) m.dispose();
  MAT_CACHE.clear();
}

/**
 * 把顶点属性 aShade 注入所有 PBR 材质：反照率 × aShade，粗糙度也轻微调制。
 * 这是血槽、锤痕、浮雕在低面数模型上“看得出来”的关键。
 */
function installShade(mat) {
  if (mat.userData.__shadeInstalled) return mat;
  mat.userData.__shadeInstalled = true;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float aShade;\nvarying float vShade;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vShade = aShade;');
    shader.fragmentShader = 'varying float vShade;\n' +
      shader.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vShade;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor *= (1.0 + (1.0 - vShade) * 0.35);');
  };
  mat.customProgramCacheKey = () => 'shade-v1';
  return mat;
}

function surfaceMat(kind, override = {}) {
  const def = SURFACE[kind] || SURFACE.steel;
  const key = kind + JSON.stringify(override);
  if (MAT_CACHE.has(key)) return MAT_CACHE.get(key);
  const surf = getSurface(def.kind);
  // 显式给了颜色（皮肤）时，用中性的细节贴图，避免把颜色乘成棕/脏
  const tinted = typeof override.color === 'string' && override.color !== def.color;
  const neutralKind = def.kind === 'fabric' ? 'fabric-neutral'
    : def.kind === 'wood' ? 'wood-neutral'
    : def.kind === 'leather' ? 'leather-neutral' : 'steel';
  const mapSurf = tinted ? getSurface(neutralKind).map : surf.map;
  const mat = new THREE.MeshPhysicalMaterial({
    map: mapSurf,
    normalMap: surf.normal,
    normalScale: new THREE.Vector2(override.normalScale ?? 0.85, override.normalScale ?? 0.85),
    roughnessMap: surf.orm,
    metalnessMap: surf.orm,
    roughness: override.roughness ?? def.rough,
    metalness: override.metalness ?? def.metal,
    color: override.color ?? def.color,
    clearcoat: override.clearcoat ?? def.cc,
    clearcoatRoughness: override.clearcoatRoughness ?? 0.18,
    envMapIntensity: override.envMapIntensity ?? def.env ?? 1.25,
    side: THREE.FrontSide,
  });
  // roughnessMap/metalnessMap 采样的是 ORM：G=粗糙度、B=金属度。
  // three 的约定是 G→粗糙、B→金属，正好对上。
  installShade(mat);
  if ((override.metalness ?? def.metal) > 0.55) installMetalAO(mat);
  MAT_CACHE.set(key, mat);
  return mat;
}

/**
 * 金属要“像金属”，靠的是高光带的锐利与暗部的深度。
 * 给金属材质额外的环境遮蔽：靠近柄的一端稍暗，模拟真实的柔光棚（上亮下暗）。
 */
function installMetalAO(mat) {
  if (mat.userData.__aoInstalled) return mat;
  mat.userData.__aoInstalled = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.vertexShader = 'varying float vWorldH;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vWorldH = clamp((modelMatrix * vec4(position, 1.0)).y, -1.2, 2.4);',
    );
    shader.fragmentShader = 'varying float vWorldH;\n' + shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
       {
         float ao = smoothstep(-0.15, 1.05, vWorldH);
         gl_FragColor.rgb *= mix(0.72, 1.0, ao);
       }`,
    );
  };
  mat.customProgramCacheKey = () => (mat.userData.__shadeInstalled ? 'shade-ao-v1' : 'ao-v1');
  mat.needsUpdate = true;
  return mat;
}

/* ---------------------------------------------------------- 特效材质 */

/**
 * 流光/斩击刃光：一个加色混合的 shader 材质。
 * uniforms: uTime, uColor, uColor2, uIntensity, uPulse
 */
export function makeGlowMat(color, color2, opts = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: opts.side ?? THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      uColor2: { value: new THREE.Color(color2 ?? color) },
      uIntensity: { value: opts.intensity ?? 1.0 },
      uPulse: { value: 1 },
      uMap: { value: opts.map ?? null },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uColor2;
      uniform float uIntensity;
      uniform float uPulse;
      uniform sampler2D uMap;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
        float flow = 0.55 + 0.45 * sin(vUv.y * 22.0 - uTime * 6.0);
        vec3 col = mix(uColor, uColor2, flow);
        float a = clamp(fres * 0.85 + 0.22 + flow * 0.25, 0.0, 1.0) * uIntensity * uPulse;
        if (uMap != null) { /* placeholder for sprite maps */ }
        gl_FragColor = vec4(col * (0.9 + flow * 0.9), a);
      }
    `,
  });
}

/** 纯自发光（符文、熔岩、能量核心），带闪烁脉冲 */
export function makeEmissiveMat(color, baseColor = '#161216', intensity = 2) {
  return new THREE.MeshStandardMaterial({
    color: baseColor,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.4,
    metalness: 0.2,
  });
}

/** 通用材质工厂：给定材质键名 + 覆盖参数 */
export function makeMat(kind, override) {
  return surfaceMat(kind, override);
}

/** 从武器 spec 的材质槽创建材质（支持 glow/emissive/gem 特殊槽） */
export function resolveMaterial(spec, timeUniform) {
  if (spec.type === 'glow') {
    const m = makeGlowMat(spec.color, spec.color2, { intensity: spec.intensity ?? 1 });
    if (timeUniform) m.userData.needsTime = true;
    return m;
  }
  if (spec.type === 'emissive') {
    const m = makeEmissiveMat(spec.color, spec.base ?? '#141015', spec.intensity ?? 2);
    m.userData.emissiveBase = spec.intensity ?? 2;
    m.userData.emissivePulse = spec.pulse ?? 0;
    return m;
  }
  if (spec.type === 'gem') return gemMat(spec.kind ?? 'gem-ruby', spec);
  return surfaceMat(spec.kind, spec);
}

/** 全部带 userData.needsTime 的材质每帧更新 uTime */
export function tickMaterials(materials, t) {
  for (const m of materials) {
    if (m.uniforms && m.uniforms.uTime) m.uniforms.uTime.value = t;
    if (m.userData.emissivePulse) {
      m.emissiveIntensity = m.userData.emissiveBase * (0.75 + 0.25 * Math.sin(t * 4 + (m.userData.phase || 0)));
    }
  }
}
