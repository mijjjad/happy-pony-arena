// Sky dome, time-of-day lighting, weather, and the post-processing chain.
// Realistic means: physically plausible sun angle, warm low sun, cold shadow gradients,
// exponential fog, subtle grade grain, no neon.
import * as THREE from 'three';
import { RNG, clamp, lerp, smoothstep } from '../core/rng.js';

// ---------------------------------------------------------------------------
// Sky dome shader
// ---------------------------------------------------------------------------
const SKY_VERT = /* glsl */`
varying vec3 vWorldPosition;
void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPosition = worldPosition.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = /* glsl */`
uniform vec3 topColor;
uniform vec3 horizonColor;
uniform vec3 groundColor;
uniform vec3 sunDirection;
uniform vec3 sunColor;
uniform float sunIntensity;
uniform float cloudCover;
uniform float time;
uniform vec3 moonDirection;
varying vec3 vWorldPosition;

// hash & noise (cheap, sky only)
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldPosition - cameraPosition);
  float h = max(dir.y, 0.0);
  vec3 col = mix(horizonColor, topColor, pow(h, 0.42));
  if (dir.y < 0.0) col = mix(horizonColor, groundColor, clamp(-dir.y * 3.0, 0.0, 1.0));

  // sun disc & halo
  float sd = max(dot(dir, normalize(sunDirection)), 0.0);
  float sunHalo = pow(sd, 22.0) * 0.55 + pow(sd, 5.0) * 0.12;
  float sunDisc = smoothstep(0.9993, 0.9999, sd);
  col += sunColor * (sunHalo * sunIntensity) * 0.55;
  col += sunColor * sunDisc * 6.0 * sunIntensity;

  // moon
  float md = max(dot(dir, normalize(moonDirection)), 0.0);
  float moonDisc = smoothstep(0.9995, 0.99985, md);
  float moonHalo = pow(md, 60.0) * 0.12;
  col += vec3(0.62, 0.72, 0.85) * (moonDisc * 2.2 + moonHalo) * (1.0 - sunIntensity * 0.7);

  // clouds: two-layer domain-warped fbm projected on a plane
  if (dir.y > 0.02) {
    vec2 uv = dir.xz / dir.y;
    float t = time * 0.0022;
    vec2 p = uv * 0.9 + vec2(t, t * 0.3);
    float warp = fbm(p * 1.3 + 3.1);
    float n = fbm(p + warp * 0.9);
    float n2 = fbm(p * 2.7 + warp * 1.5 + 7.0);
    float clouds = smoothstep(0.48 - cloudCover * 0.34, 0.8, n);
    float detail = smoothstep(0.36, 0.82, n2) * clouds;
    // distant heavier band near horizon
    clouds += smoothstep(0.35, 0.0, h) * smoothstep(0.38, 0.75, n) * 0.35;
    clouds = clamp(clouds, 0.0, 1.0);
    vec3 cloudBright = mix(vec3(0.62, 0.62, 0.63), vec3(1.0, 0.96, 0.88), clamp(sd * 2.0, 0.0, 1.0));
    float dim = 1.0 - smoothstep(0.0, 0.35, h * 0.4) * 0.0;
    vec3 cloudCol = mix(vec3(0.36, 0.38, 0.42), cloudBright, clamp(sd * 3.0, 0.0, 1.0));
    cloudCol = mix(cloudCol, horizonColor * 1.12, smoothstep(0.25, 0.0, h));
    col = mix(col, cloudCol, clouds * (0.55 + detail * 0.35) * dim);
  }
  // horizon haze
  col = mix(col, horizonColor, smoothstep(0.12, 0.0, dir.y) * 0.65);
  gl_FragColor = vec4(col, 1.0);
}`;

export function makeSky() {
  const geo = new THREE.SphereGeometry(900, 32, 18);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      topColor: { value: new THREE.Color(0x4a6fa0) },
      horizonColor: { value: new THREE.Color(0xc8b89a) },
      groundColor: { value: new THREE.Color(0x3a3630) },
      sunDirection: { value: new THREE.Vector3(0, 1, 0) },
      moonDirection: { value: new THREE.Vector3(0, -1, 0) },
      sunColor: { value: new THREE.Color(0xfff0d8) },
      sunIntensity: { value: 1 },
      cloudCover: { value: 0.4 },
      time: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// ---------------------------------------------------------------------------
// Time-of-day palette
// ---------------------------------------------------------------------------
const PALETTES = {
  night: {
    top: new THREE.Color(0x070b14), horizon: new THREE.Color(0x18222e), ground: new THREE.Color(0x070707),
    fog: new THREE.Color(0x111820), hemiSky: new THREE.Color(0x38496066), hemiGround: new THREE.Color(0x14161a),
    sun: new THREE.Color(0xa8bede), sunI: 0.10, hemiI: 0.34, exposure: 1.55, amb: 0.28,
  },
  dawn: {
    top: new THREE.Color(0x35507a), horizon: new THREE.Color(0xd8a078), ground: new THREE.Color(0x242220),
    fog: new THREE.Color(0x9aa4ac), hemiSky: new THREE.Color(0x9ab0cc), hemiGround: new THREE.Color(0x4a4238),
    sun: new THREE.Color(0xffb878), sunI: 1.50, hemiI: 0.94, exposure: 1.20, amb: 0.66,
  },
  morning: {
    top: new THREE.Color(0x5a82ac), horizon: new THREE.Color(0xc4c0ae), ground: new THREE.Color(0x3a3630),
    fog: new THREE.Color(0xaab2b4), hemiSky: new THREE.Color(0xaac2da), hemiGround: new THREE.Color(0x5a5042),
    sun: new THREE.Color(0xfff0d4), sunI: 2.00, hemiI: 0.90, exposure: 1.11, amb: 0.60,
  },
  noon: {
    top: new THREE.Color(0x5a88bc), horizon: new THREE.Color(0xbcc4c0), ground: new THREE.Color(0x3e3a34),
    fog: new THREE.Color(0xb4bab8), hemiSky: new THREE.Color(0xb4cce2), hemiGround: new THREE.Color(0x60564a),
    sun: new THREE.Color(0xfffaf0), sunI: 2.20, hemiI: 0.95, exposure: 1.10, amb: 0.62,
  },
  dusk: {
    top: new THREE.Color(0x3a4a74), horizon: new THREE.Color(0xd88e62), ground: new THREE.Color(0x282420),
    fog: new THREE.Color(0x9a8e84), hemiSky: new THREE.Color(0x8a98b0), hemiGround: new THREE.Color(0x4a3e30),
    sun: new THREE.Color(0xffa464), sunI: 1.72, hemiI: 1.02, exposure: 1.26, amb: 0.74,
  },
  deepDusk: {
    top: new THREE.Color(0x1c2a48), horizon: new THREE.Color(0x8a5a44), ground: new THREE.Color(0x141210),
    fog: new THREE.Color(0x5a5550), hemiSky: new THREE.Color(0x5a6a84), hemiGround: new THREE.Color(0x322a22),
    sun: new THREE.Color(0xff7a44), sunI: 0.48, hemiI: 0.62, exposure: 1.42, amb: 0.54,
  },
};

export function paletteFor(hour) {
  // hour 0..24
  const keys = [
    [0, 'night'], [4.5, 'night'], [5.8, 'dawn'], [7.2, 'morning'], [10, 'morning'],
    [12, 'noon'], [16, 'noon'], [18, 'dusk'], [19.4, 'deepDusk'], [20.6, 'night'], [24, 'night'],
  ];
  let a = keys[0], b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (hour >= keys[i][0] && hour <= keys[i + 1][0]) { a = keys[i]; b = keys[i + 1]; break; }
  }
  const t = smoothstep(a[0], b[0], hour);
  const A = PALETTES[a[1]], B = PALETTES[b[1]];
  const mixC = (x, y) => x.clone().lerp(y, t);
  const mixN = (x, y) => lerp(x, y, t);
  return {
    top: mixC(A.top, B.top), horizon: mixC(A.horizon, B.horizon), ground: mixC(A.ground, B.ground),
    fog: mixC(A.fog, B.fog), hemiSky: mixC(A.hemiSky, B.hemiSky), hemiGround: mixC(A.hemiGround, B.hemiGround),
    sun: mixC(A.sun, B.sun), sunI: mixN(A.sunI, B.sunI), hemiI: mixN(A.hemiI, B.hemiI),
    exposure: mixN(A.exposure, B.exposure), amb: mixN(A.amb, B.amb),
  };
}

// ---------------------------------------------------------------------------
// Environment controller: sun/moon orbit, shadows, fog, fog volume particles
// ---------------------------------------------------------------------------
export class Environment {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.sky = makeSky();
    scene.add(this.sky);

    this.hemi = new THREE.HemisphereLight(0x9ab0c8, 0x4a4238, 0.75);
    scene.add(this.hemi);

    // Image-based lighting. Rough PBR surfaces are almost entirely lit by the
    // sky dome in a world with no fill lights, so without an environment map
    // every shadowed wall collapses to flat grey. We bake the sky shader into
    // a PMREM cube once, cheaply, and hand it to the scene.
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    this.envTarget = null;
    this._envHour = -99;
    this._envScene = new THREE.Scene();
    this._envSky = new THREE.Mesh(this.sky.geometry, this.sky.material.clone());
    this._envSky.material.depthTest = true;
    this._envSky.material.side = THREE.BackSide;
    this._envSky.material.depthWrite = false;
    this._envSky.frustumCulled = false;
    this._envScene.add(this._envSky);
    this._envCam = new THREE.PerspectiveCamera(90, 1, 1, 2000);

    this.sun = new THREE.DirectionalLight(0xffeacb, 2.6);
    this.sun.castShadow = true;
    const S = 130;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -S; this.sun.shadow.camera.right = S;
    this.sun.shadow.camera.top = S; this.sun.shadow.camera.bottom = -S;
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.camera.updateProjectionMatrix();
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.ambient = new THREE.AmbientLight(0x40464e, 0.18);
    scene.add(this.ambient);

    scene.fog = new THREE.FogExp2(0x9aa4a8, 0.0042);

    this.hour = 7.5;
    this.dayCount = 1;
    this.weather = { cloud: 0.42, rain: 0, targetCloud: 0.42, targetRain: 0, light: 1 };
    this.lightning = 0;
    this._fogSeed = new RNG(5);
    this.cloudDrift = 0;
  }

  setHour(h) { this.hour = ((h % 24) + 24) % 24; }

  update(dt, playerPos, camera) {
    this.sky.position.copy(camera.position);
    this.sky.updateMatrix();
    this.sky.matrixWorld.copy(this.sky.matrix);
    const hour = this.hour;
    // sun azimuth: rise ~6:00 east, noon south-ish, set ~19:30 west
    const dayT = clamp((hour - 5.5) / 14.5, 0, 1);
    const sunAngle = dayT * Math.PI;
    const elevBase = Math.sin(sunAngle) * 62; // degrees
    const azimuth = Math.PI * (0.18 + dayT * 0.86);
    const elev = elevBase * Math.PI / 180;
    const sunDir = new THREE.Vector3(Math.cos(azimuth) * Math.cos(elev), Math.sin(elev), Math.sin(azimuth) * Math.cos(elev)).normalize();
    // moon opposite
    const moonDir = sunDir.clone().multiplyScalar(-1);

    const pal = paletteFor(hour);
    const u = this.sky.material.uniforms;
    u.topColor.value.copy(pal.top);
    u.horizonColor.value.copy(pal.horizon);
    u.groundColor.value.copy(pal.ground);
    u.sunDirection.value.copy(sunDir);
    u.moonDirection.value.copy(moonDir);
    u.sunColor.value.copy(pal.sun);
    const above = sunDir.y > -0.05;
    u.sunIntensity.value = above ? clamp(sunDir.y * 6, 0.12, 1) : 0.03;
    u.cloudCover.value = this.weather.cloud;
    this.cloudDrift += dt;
    u.time.value = this.cloudDrift * 60;

    // lights
    this.hemi.color.copy(pal.hemiSky);
    this.hemi.groundColor.copy(pal.hemiGround);
    this.hemi.intensity = pal.hemiI * (1 - this.weather.cloud * 0.25);
    this.ambient.intensity = pal.amb * 0.62 + 0.1;
    this.ambient.color.copy(pal.hemiSky).lerp(new THREE.Color(0xffffff), 0.3);

    // directional sun follows camera target so shadows stay crisp near player
    const activeSun = above && sunDir.y > 0.03;
    const lightDir = activeSun ? sunDir : moonDir;
    this.sun.color.copy(activeSun ? pal.sun : new THREE.Color(0x8fa8cc));
    this.sun.intensity = (activeSun ? pal.sunI : 0.16) * (1 - this.weather.cloud * 0.45) * (this.weather.rain > 0.1 ? 0.7 : 1);
    this.sun.position.copy(playerPos).add(lightDir.clone().multiplyScalar(180));
    this.sun.target.position.copy(playerPos);
    this.sun.target.updateMatrixWorld();
    this.sun.castShadow = activeSun;
    this.sun.shadow.camera.far = 420;

    // fog
    const fog = pal.fog.clone();
    if (this.weather.rain > 0.2) fog.lerp(new THREE.Color(0x5f666a), this.weather.rain * 0.6);
    this.scene.fog.color.copy(fog);
    this.scene.fog.density = 0.0042 + this.weather.cloud * 0.0009 + this.weather.rain * 0.008 + (sunDir.y < 0.1 ? 0.0012 : 0);


    // lightning flashes
    if (this.weather.rain > 0.55) {
      if (this._fogSeed.next() < dt * 0.08) this.lightning = 1;
    }
    if (this.lightning > 0) {
      this.lightning = Math.max(0, this.lightning - dt * 3.5);
      this.ambient.intensity += this.lightning * 2.4;
      this.hemi.intensity += this.lightning * 1.8;
    }

    // weather easing
    this.weather.cloud += (this.weather.targetCloud - this.weather.cloud) * dt * 0.1;
    this.weather.rain += (this.weather.targetRain - this.weather.rain) * dt * 0.1;


    this._exposure = pal.exposure * (0.9 + this.weather.cloud * 0.08);
    this.renderer.toneMappingExposure = this._exposure;

    // Re-bake the IBL when the sky has actually changed (hour bucket or cloud
    // shift). Doing it every frame would cost a full cube render.
    const envKey = Math.round(this.hour * 12) + Math.round(this.weather.cloud * 8) * 1000;
    if (envKey !== this._envHour && this._envCam) {
      this._envHour = envKey;
      const eu = this._envSky.material.uniforms;
      if (eu) {
        for (const k of ['topColor', 'horizonColor', 'groundColor', 'sunDirection', 'moonDirection', 'sunColor']) {
          if (eu[k] && u[k]) (eu[k].value.copy ? eu[k].value.copy(u[k].value) : (eu[k].value = u[k].value));
        }
        if (eu.sunIntensity) eu.sunIntensity.value = u.sunIntensity.value;
        if (eu.cloudCover) eu.cloudCover.value = u.cloudCover.value;
        if (eu.time) eu.time.value = u.time.value;
      }
      try {
        const next = this.pmrem.fromScene(this._envScene, 0.04, 0.1, 1200);
        this.scene.environment = next.texture;
        if (this.envTarget) this.envTarget.dispose();
        this.envTarget = next;
      } catch (e) {
        // PMREM unavailable in some software renderers — lighting still works.
      }
    }
    return { pal, sunDir, sunAbove: above };
  }
}

// ---------------------------------------------------------------------------
// Post-processing: bright pass + bilateral blur + composite grade
// ---------------------------------------------------------------------------
const POST_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform float threshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  float w = smoothstep(threshold, threshold + 0.4, l);
  gl_FragColor = vec4(c * w, 1.0);
}`;

const BLUR_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 direction;
uniform vec2 texelSize;
varying vec2 vUv;
void main() {
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  for (int i = -4; i <= 4; i++) {
    float w = 1.0 - abs(float(i)) / 5.0;
    sum += texture2D(tDiffuse, vUv + direction * texelSize * float(i)).rgb * w;
    wsum += w;
  }
  gl_FragColor = vec4(sum / wsum, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform sampler2D tBloom;
uniform float time;
uniform float vignette;
uniform float grain;
uniform float saturation;
uniform vec3 tint;
uniform float damage;
uniform float cold;
uniform float exposure;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec3 acesFilm(vec3 x) {
  // Narkowicz ACES approximation
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec3 linearToSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 uv = vUv;
  // subtle chromatic aberration from damage
  vec2 dir = uv - 0.5;
  float ca = damage * 0.004 + 0.0007;
  vec3 col;
  col.r = texture2D(tDiffuse, uv + dir * ca).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - dir * ca).b;

  vec3 bloom = texture2D(tBloom, uv).rgb;
  col += bloom * 0.85;

  // filmic tone mapping in one place (scene is rendered linear into the HDR target)
  col = acesFilm(col * exposure);

  // grade: lift shadows toward cold blue-green, keep highlights warm/neutral
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  // Shadow lift. An earlier build ADDED a constant teal to every dark pixel,
  // which washed the whole frame into a milky haze. A neutral lift applied
  // only below 0.35 luminance is enough to keep structure in the shade and
  // stops props from going to featureless black against a bright sky.
  float shade = 1.0 - smoothstep(0.02, 0.35, l);
  col += vec3(0.055, 0.050, 0.044) * shade;
  // re-derive luma so the highlight roll-off below sees the lifted value
  l = dot(col, vec3(0.299, 0.587, 0.114));
  // roll the highlights off before the S-curve so a bright sky cannot clip
  col = col / (1.0 + max(col - 0.72, vec3(0.0)) * 0.85);
  col *= tint;
  // saturation
  col = mix(vec3(l), col, saturation);
  // vignette: gentle, only in the far corners
  float v = smoothstep(1.30, 0.45, length(dir) * 1.15);
  col *= mix(1.0, v, vignette);
  // damage flash
  col = mix(col, vec3(0.42, 0.02, 0.015), clamp(damage * 0.55, 0.0, 0.7));
  col = mix(col, col * vec3(0.8, 0.9, 1.05), cold);
  // film grain
  float g = hash(uv * vec2(1920.0, 1080.0) + time * 60.0) - 0.5;
  col += g * grain;
  // gentle contrast S-curve
  col = clamp(col, 0.0, 1.0);
  // Filmic-ish S-curve. Was 0.05, which left the whole frame flat and grey;
  // 0.22 restores separation between the dirt, the palisade and the sky
  // without crushing the shadows into the old milky lift.
  col = col * col * (3.0 - 2.0 * col) * 0.22 + col * 0.78;
  // keep a little colour in the highlights instead of letting them bleach out
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, 1.0 + smoothstep(0.55, 1.0, lum) * 0.14);
  // final encode: our render target is linear, the canvas expects sRGB
  gl_FragColor = vec4(linearToSRGB(col), 1.0);
}`;

export function makePostPipeline(renderer, scene, camera) {
  const size = renderer.getSize(new THREE.Vector2());
  const rtOpts = { type: THREE.HalfFloatType, samples: 4 };
  const rtScene = new THREE.WebGLRenderTarget(size.x, size.y, rtOpts);
  const rtA = new THREE.WebGLRenderTarget(size.x / 2, size.y / 2, { type: THREE.HalfFloatType });
  const rtB = new THREE.WebGLRenderTarget(size.x / 2, size.y / 2, { type: THREE.HalfFloatType });

  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);

  const brightMat = new THREE.ShaderMaterial({ vertexShader: POST_VERT, fragmentShader: BRIGHT_FRAG, uniforms: { tDiffuse: { value: rtScene.texture }, threshold: { value: 1.1 } }, depthTest: false, depthWrite: false });
  const blurMat = new THREE.ShaderMaterial({ vertexShader: POST_VERT, fragmentShader: BLUR_FRAG, uniforms: { tDiffuse: { value: rtA.texture }, direction: { value: new THREE.Vector2(1, 0) }, texelSize: { value: new THREE.Vector2(1 / (size.x / 2), 1 / (size.y / 2)) } }, depthTest: false, depthWrite: false });
  const compMat = new THREE.ShaderMaterial({
    vertexShader: POST_VERT, fragmentShader: COMPOSITE_FRAG,
    uniforms: {
      tDiffuse: { value: rtScene.texture }, tBloom: { value: rtA.texture },
      time: { value: 0 }, vignette: { value: 0.20 }, grain: { value: 0.018 },
      saturation: { value: 0.98 }, tint: { value: new THREE.Color(1.01, 0.995, 0.975) },
      damage: { value: 0 }, cold: { value: 0 }, exposure: { value: 1.0 },
    },
    depthTest: false, depthWrite: false,
  });

  const quad = new THREE.Mesh(quadGeo, brightMat);
  quad.frustumCulled = false;
  quadScene.add(quad);

  function render(dt, timeSec) {
    const prevTone = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(rtScene);
    renderer.clear();
    renderer.render(scene, camera);

    quad.material = brightMat;
    quad.material.uniforms.tDiffuse.value = rtScene.texture;
    renderer.setRenderTarget(rtA);
    renderer.render(quadScene, quadCam);

    quad.material = blurMat;
    blurMat.uniforms.tDiffuse.value = rtA.texture;
    blurMat.uniforms.direction.value.set(1, 0);
    renderer.setRenderTarget(rtB);
    renderer.render(quadScene, quadCam);
    blurMat.uniforms.tDiffuse.value = rtB.texture;
    blurMat.uniforms.direction.value.set(0, 1);
    renderer.setRenderTarget(rtA);
    renderer.render(quadScene, quadCam);

    quad.material = compMat;
    compMat.uniforms.time.value = timeSec;
    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCam);
    renderer.toneMapping = prevTone;
  }

  function resize(w, h) {
    rtScene.setSize(w, h);
    rtA.setSize(Math.floor(w / 2), Math.floor(h / 2));
    rtB.setSize(Math.floor(w / 2), Math.floor(h / 2));
    blurMat.uniforms.texelSize.value.set(1 / (w / 2), 1 / (h / 2));
  }

  return { render, resize, uniforms: compMat.uniforms };
}
