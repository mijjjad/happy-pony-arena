import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * The look, in one place.
 *
 * Pipeline: RenderPass (hardware WebGL2 MSAA where supported) -> half/0.42x GTAOPass
 * -> 0.5x/0.375x UnrealBloomPass -> OutputPass (ACES + sRGB) -> GradeShader
 * (fast sRGB FXAA-lite edge smoothing + silhouette-masked AMD-CAS + filmic split-tone).
 *
 * Direct fast path renders straight to the MSAA WebGL default framebuffer when AO,
 * Bloom, Kurosawa freeze-frame, and impact flashes are all idle.
 */

/**
 * V10.2 Micro-resolve: a 5-tap tent filter over the multisampled composer buffer. On phones the buffer is
 * rendered at 1.4–1.8x CSS pixels and then downsampled to the panel, which is where naive GL blitting turns
 * dense geometry (lamellar lames, spear hedge, grass) into sparkle. A tent resolve keeps that detail and
 * kills the crawl for one extra full-screen pass that only runs when AO/Bloom already forced the composer.
 * Alpha defaults to 1.0 so the last pass still draws to the canvas (ShaderPass clears when alpha == 0).
 */
const DisplayResolveShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
    uAmount: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform float uAmount;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec4 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y));
      vec4 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y));
      vec4 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0));
      vec4 w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0));
      vec3 tent = (base.rgb * 0.4 + (n.rgb + s.rgb + e.rgb + w.rgb) * 0.15);
      gl_FragColor = vec4(mix(base.rgb, tent, uAmount), 1.0);
    }
  `,
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.035 },
    uAberration: { value: 0.00035 },
    uShadowTint: { value: new THREE.Color(0.62, 0.74, 0.92) },
    uHighlightTint: { value: new THREE.Color(1.06, 1.0, 0.92) },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.02 },
    // dialogue framing: warm centre, cool and darker edges. Zero during play.
    uFocus: { value: 0 },
    // v9.0 GPU Selective-Crimson Kurosawa / Sin-City execution impact mode (0 = color, 1 = ink B&W + pure red blood!)
    uKurosawa: { value: 0 },
    // Silhouette-masked AMD-CAS sharpening (enhances armor/wood/roof texture detail WITHOUT ringing jagged edges!)
    uSharpen: { value: 0.10 },
    // Lightweight directional FXAA 3.11 blend weight (1.0 when FBO MSAA is off, 0.45 on 2x MSAA, 0.0 on 4x MSAA)
    uFxaa: { value: 1.0 },
    uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uAberration;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uFocus;
    uniform float uKurosawa;
    uniform float uSharpen;
    uniform float uFxaa;
    uniform vec2 uTexel;
    varying vec2 vUv;

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p + 19.19);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);

      vec3 rgbM = texture2D(tDiffuse, vUv).rgb;
      vec3 col = rgbM;

      // Subtle lateral chromatic aberration ONLY on desktop (uAberration == 0 on mobile & comfort mode!)
      if (uAberration > 0.00002) {
        vec2 off = c * uAberration * (0.20 + r2 * 2.6);
        col.r = texture2D(tDiffuse, vUv + off).r;
        col.b = texture2D(tDiffuse, vUv - off).b;
      }

      // Single-pass directional FXAA-lite + silhouette-masked AMD-CAS (reuses the 4 N/S/E/W taps!)
      if (uFxaa > 0.01 || uSharpen > 0.005) {
        vec3 rgbN = texture2D(tDiffuse, vUv + vec2(0.0,  uTexel.y)).rgb;
        vec3 rgbS = texture2D(tDiffuse, vUv + vec2(0.0, -uTexel.y)).rgb;
        vec3 rgbE = texture2D(tDiffuse, vUv + vec2( uTexel.x, 0.0)).rgb;
        vec3 rgbW = texture2D(tDiffuse, vUv + vec2(-uTexel.x, 0.0)).rgb;

        float lM = luma(rgbM);
        float lN = luma(rgbN);
        float lS = luma(rgbS);
        float lE = luma(rgbE);
        float lW = luma(rgbW);

        float lMin = min(lM, min(min(lN, lS), min(lE, lW)));
        float lMax = max(lM, max(max(lN, lS), max(lE, lW)));
        float lRange = lMax - lMin;

        // 1) Fast directional FXAA ONLY on detected staircase edges (flat/textured interiors stay untouched!)
        float edgeActive = 0.0;
        if (uFxaa > 0.01 && lRange > max(0.052, lMax * 0.14)) {
          float lNW = luma(texture2D(tDiffuse, vUv + vec2(-uTexel.x,  uTexel.y)).rgb);
          float lNE = luma(texture2D(tDiffuse, vUv + vec2( uTexel.x,  uTexel.y)).rgb);
          float lSW = luma(texture2D(tDiffuse, vUv + vec2(-uTexel.x, -uTexel.y)).rgb);
          float lSE = luma(texture2D(tDiffuse, vUv + vec2( uTexel.x, -uTexel.y)).rgb);

          float lMinAll = min(lMin, min(min(lNW, lNE), min(lSW, lSE)));
          float lMaxAll = max(lMax, max(max(lNW, lNE), max(lSW, lSE)));

          vec2 dir;
          dir.x = -((lNW + lNE) - (lSW + lSE));
          dir.y =  ((lNW + lSW) - (lNE + lSE));
          float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
          float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
          // V10.2: clamp the blend span to ~1.4 texels. The old 4-texel span smeared 4-6px silhouettes on a
          // 1.4x-upscaled phone buffer (read as "糊"), then CAS re-crunching the ramp made it feel "锐".
          // A 1.4-texel ramp is a clean anti-alias step rather than a soft halo.
          dir = clamp(dir * rcpDirMin, vec2(-1.4), vec2(1.4)) * uTexel;

          vec3 rgbA = 0.5 * (
            texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
            texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb
          );
          vec3 rgbB = rgbA * 0.5 + 0.25 * (
            texture2D(tDiffuse, vUv + dir * -0.5).rgb +
            texture2D(tDiffuse, vUv + dir *  0.5).rgb
          );
          float lB = luma(rgbB);
          vec3 aaCol = (lB < lMinAll || lB > lMaxAll) ? rgbA : rgbB;

          // Sub-pixel blend factor keeps crisp textures sharp while smoothing diagonal stair-steps
          float subpix = smoothstep(0.052, 0.22, lRange);
          col = mix(col, aaCol, uFxaa * (0.55 + 0.45 * subpix));
          edgeActive = subpix;
        }

        // 2) Silhouette-masked AMD-CAS: boosts mid-contrast surface texture detail (lamellar steel,
        //    brick, wood grain, faces) and automatically fades out on harsh high-contrast outlines
        //    so pixels NEVER ring, crunch, or look over-sharpened on low/medium DPR screens!
        if (uSharpen > 0.005) {
          vec3 minRGB = min(rgbM, min(min(rgbN, rgbS), min(rgbE, rgbW)));
          vec3 maxRGB = max(rgbM, max(max(rgbN, rgbS), max(rgbE, rgbW)));
          vec3 invMax = 1.0 / max(maxRGB, vec3(0.001));
          vec3 amp = sqrt(clamp(min(minRGB, 1.0 - maxRGB) * invMax, vec3(0.0), vec3(1.0)));
          float silSuppress = (1.0 - smoothstep(0.11, 0.30, lRange)) * (1.0 - edgeActive * 0.85);
          float peak = -1.0 / mix(10.0, 5.4, clamp(uSharpen * 4.5, 0.0, 1.0));
          vec3 w = amp * (peak * silSuppress * clamp(uSharpen * 5.0, 0.0, 1.0));
          vec3 cas = (col + (rgbN + rgbS + rgbE + rgbW) * w) / max(vec3(0.25), 1.0 + 4.0 * w);
          col = clamp(cas, minRGB * 0.96, maxRGB * 1.04);
        }
      }
      col = clamp(col, vec3(0.0), vec3(4.0));

      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Luminance-preserving sRGB split tone: cool slate-blue shadows, warm golden highlights — zero black-crush!
      // Intentional dark tints from triggerImpactFlash() (tintLum < ~0.45) bypass normalization for full impact punch.
      vec3 rawTint = mix(uShadowTint, uHighlightTint, smoothstep(0.08, 0.84, l));
      float tintLum = max(0.001, dot(rawTint, vec3(0.2126, 0.7152, 0.0722)));
      float preserve = smoothstep(0.22, 0.56, tintLum);
      vec3 splitTint = mix(rawTint, rawTint / tintLum, preserve * 0.90);
      col *= splitTint;
      // contrast around a filmic mid grey
      col = max(vec3(0.0), (col - 0.5) * uContrast + 0.5);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, uSaturation);

      // v9.0 True GPU Selective-Crimson Kurosawa / Sin-City freeze-frame (keeps 3D crimson blood & ribbons vivid!)
      if (uKurosawa > 0.005) {
        float maxGB = max(col.g, col.b);
        float redExcess = col.r - maxGB;
        float redRatio = col.r / max(0.015, maxGB);
        // Tight pure-vermilion isolation so warm sunset/terracotta/skin stays stark sumi-e B&W,
        // while TRUE crimson blood jets, puddles, red ribbons & red slash cores blaze scarlet!
        float redMask = smoothstep(0.18, 0.42, redExcess) * smoothstep(1.90, 2.95, redRatio);
        // Sumi-e high-contrast charcoal & silver paper luminance curve
        float inkLum = smoothstep(0.05, 0.88, clamp(lum, 0.0, 1.0));
        inkLum = pow(inkLum, 1.15) * 1.08;
        vec3 mono = vec3(inkLum * 0.96, inkLum * 0.98, inkLum * 1.02);
        vec3 vividRed = vec3(min(1.22, col.r * 1.24 + 0.04), col.g * 0.14, col.b * 0.16);
        vec3 kuro = mix(mono, vividRed, clamp(redMask, 0.0, 1.0));
        col = mix(col, kuro, uKurosawa);
      }

      float vig = (1.0 - smoothstep(0.32, 0.95, length(c) * 1.28));
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Dialogue focus: pull the eye to the actor's face instead of the lit
      // wall behind him. The falloff is elliptical (16:9) so the subtitles at
      // the bottom stay readable, and it cools the rim of the frame the way a
      // practical lens does.
      if (uFocus > 0.001) {
        vec2 fc = c * vec2(1.0, 1.32);
        float d = length(fc);
        float spot = 1.0 - smoothstep(0.16, 0.62, d);
        col *= mix(1.0, 0.42 + 0.58 * spot, uFocus);
        col = mix(col, col * vec3(0.92, 0.97, 1.06), (1.0 - spot) * uFocus * 0.6);
      }

      // grain, stronger in the shadows where film has it
      if (uGrain > 0.0005) {
        float g = hash(vUv * 1024.0 + fract(uTime) * 61.0) - 0.5;
        col += g * uGrain * (1.0 - smoothstep(0.0, 0.7, lum) * 0.7);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/** Safely probe whether multisampled RGBA16F renderbuffers are genuinely complete on this GPU driver. */
function probeComposerMsaaSamples(
  renderer: THREE.WebGLRenderer,
  isSoft: boolean,
  isLikelyMobileGpu: boolean
): number {
  if (isSoft || !renderer.capabilities.isWebGL2) return 0;
  if (!renderer.extensions.has('EXT_color_buffer_float')) return 0;
  const maxSamples = renderer.capabilities.maxSamples || 0;
  if (maxSamples < 2) return 0;
  // On mobile tile GPUs, only enable 2x MSAA if zero-bandwidth on-chip tile resolve extension is present;
  // otherwise use 0 + our inline directional FXAA inside GradeShader to keep VRAM/bandwidth & thermals low!
  const desired = isLikelyMobileGpu
    ? renderer.extensions.has('WEBGL_multisampled_render_to_texture')
      ? Math.min(2, maxSamples)
      : 0
    : Math.min(4, maxSamples);
  if (desired < 2) return 0;

  try {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const prevRb = gl.getParameter(gl.RENDERBUFFER_BINDING);
    const fb = gl.createFramebuffer();
    const rb = gl.createRenderbuffer();
    if (!fb || !rb) {
      if (fb) gl.deleteFramebuffer(fb);
      if (rb) gl.deleteRenderbuffer(rb);
      return 0;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, desired, gl.RGBA16F, 16, 16);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindRenderbuffer(gl.RENDERBUFFER, prevRb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
    gl.deleteRenderbuffer(rb);
    gl.deleteFramebuffer(fb);
    return status === gl.FRAMEBUFFER_COMPLETE ? desired : 0;
  } catch {
    return 0;
  }
}

export type Quality = 'high' | 'medium' | 'low';

export class PostFX {
  readonly composer: EffectComposer;
  private displayPass!: ShaderPass;
  /** Dedicated FXAA/CAS-composer used INSTEAD of the AO/Bloom chain on compact high-DPI screens. */
  private liteComposer: EffectComposer | null = null;
  private liteGrade: ShaderPass | null = null;
  private liteActive = false;
  /** True when the canvas itself is multisampled; if not, the graded chain must supply the edge AA. */
  private defaultFramebufferMsaa = true;
  readonly msaaSamples: number;
  private renderPass: RenderPass;
  private gtao: GTAOPass | null = null;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass;
  private output: OutputPass;
  private renderer: THREE.WebGLRenderer;
  private quality: Quality;
  private frameTimes: number[] = [];
  private sinceCheck = 0;
  private downgrades = 0;
  private clock = 0;
  private failed = false;
  private pinned = false;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private lastW = 0;
  private lastH = 0;
  private lastPr = 0;
  private aoUltra = false;
  private mobileMode = false;
  private presetTier: 'ultra' | 'high' | 'medium' | 'low' | 'mobile' | 'custom' = 'high';
  private shadowInterval = 1;
  private shadowFrameCounter = 0;
  private shadowForceNext = true;
  /** extra "hurt" grade the combat code can push (0..1) */
  public intensity = 0;
  /** 0 = normal play, 1 = dialogue close-up focus falloff */
  private focus = 0;
  private focusTarget = 0;

  /** Engage the cinematic focus falloff for dialogue shots. */
  setFocus(on: boolean): void {
    this.focusTarget = on ? 1 : 0;
  }

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    const size = renderer.getSize(new THREE.Vector2());
    const pr = renderer.getPixelRatio();
    this.lastW = size.x;
    this.lastH = size.y;
    this.lastPr = pr;

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoft = /SwiftShader|llvmpipe|Software|Basic Render/i.test(rStr);
    const isLikelyMobileGpu =
      /Adreno|Mali|PowerVR|Apple\s*A\d|Immortalis|Xclipse|Tegra/i.test(rStr) ||
      (typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || ''));

    // Hardware WebGL2 MSAA inside EffectComposer eliminates the harsh un-AA'd aliasing jump when turning Bloom ON!
    // V10.2: the offscreen chain used to fall back to a SINGLE-SAMPLE target on most GPUs, so every
    // preset that enables AO/Bloom rendered with zero hardware AA and leaned on FXAA alone — the classic
    // "clear but jagged" look the player described on PC. The target is half/min-res anyway, so 2x MSAA
    // is cheap there and 4x is kept for desktop-class GPUs.
    // The default framebuffer got `antialias: true`, but sample count 0 means the browser silently
    // ignored it — that is when the graded chain must carry the AA (FXAA) and the display resolve matters.
    const fbSamples = Number((gl as WebGL2RenderingContext).getParameter((gl as WebGL2RenderingContext).SAMPLES) || 0);
    this.defaultFramebufferMsaa = fbSamples >= 2;
    this.msaaSamples = probeComposerMsaaSamples(renderer, isSoft, isLikelyMobileGpu);
    const rtW = Math.max(1, Math.round(size.x * pr));
    const rtH = Math.max(1, Math.round(size.y * pr));
    const composerRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      samples: this.msaaSamples,
    });
    composerRT.texture.name = 'EffectComposer.rt1';
    this.composer = new EffectComposer(renderer, composerRT);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);
    this.composer.addPass(new RenderPass(scene, camera));
    this.renderPass = this.composer.passes[0] as RenderPass;
    // Keep the level-i MSAA resolve instead of blitting straight to the canvas: the composer buffer is
    // rendered at device resolution (potentially 1.4–1.8x CSS px on phones), and resolving it with a tiny
    // sampling footprint is what removes the "锐利锯齿" while keeping the 1.4x detail.
    (this.renderPass as unknown as { clear?: boolean }).clear = true;
    this.displayPass = new ShaderPass(DisplayResolveShader);
    this.displayPass.enabled = true;
    this.composer.addPass(this.displayPass);

    this.gtao = new GTAOPass(
      scene,
      camera,
      Math.max(160, Math.round(size.x * pr * 0.42)),
      Math.max(90, Math.round(size.y * pr * 0.42))
    );
    // Fast pruned recursive traversal: immediately skips invisible subtrees (unlike Three's scene.traverse!),
    // transparent/additive VFX, skybox, and objects flagged `userData.skipAO` (34k+ grass blades, soldier
    // micro-limbs, birds, debris — cuts High-preset GTAO normal/depth pass cost by ~70–85% with cleaner grass!).
    const gtaoAny = this.gtao as unknown as {
      _visibilityCache: Map<THREE.Object3D, boolean>;
      overrideVisibility: () => void;
      restoreVisibility: () => void;
    };
    const hiddenForAo: THREE.Object3D[] = [];
    const isSkipAoMaterial = (m: THREE.Material | null | undefined): boolean =>
      Boolean(m && (m.transparent || m.depthWrite === false || m.opacity < 0.99));
    const walkAo = (obj: THREE.Object3D): void => {
      if (!obj.visible) return;
      const o = obj as THREE.Object3D & {
        isPoints?: boolean;
        isLine?: boolean;
        isSprite?: boolean;
        isMesh?: boolean;
        material?: THREE.Material | THREE.Material[];
      };
      if (o.isPoints || o.isLine || o.isSprite || o.name === 'tk_skybox' || o.userData?.skipAO) {
        hiddenForAo.push(obj);
        obj.visible = false;
        return;
      }
      if (o.isMesh && o.material) {
        if (Array.isArray(o.material)) {
          if (o.material.every(isSkipAoMaterial)) {
            hiddenForAo.push(obj);
            obj.visible = false;
            return;
          }
        } else if (isSkipAoMaterial(o.material)) {
          hiddenForAo.push(obj);
          obj.visible = false;
          return;
        }
      }
      const kids = obj.children;
      for (let i = 0, len = kids.length; i < len; i++) {
        walkAo(kids[i]);
      }
    };
    gtaoAny.overrideVisibility = () => {
      hiddenForAo.length = 0;
      walkAo(scene);
    };
    gtaoAny.restoreVisibility = () => {
      for (let i = 0, len = hiddenForAo.length; i < len; i++) {
        hiddenForAo[i].visible = true;
      }
      hiddenForAo.length = 0;
    };
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.blendIntensity = 0.60;
    this.gtao.updateGtaoMaterial({
      radius: 0.52,
      distanceExponent: 1.65,
      thickness: 1.18,
      scale: 1.06,
      samples: 6,
      distanceFallOff: 1.0,
      screenSpaceRadius: false,
    });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 1, samples: 4 });
    // Software WebGL (SwiftShader/llvmpipe) is 20x slower with GTAO and can produce depth-pass seams
    this.gtao.enabled = !isSoft;
    this.composer.addPass(this.gtao);

    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(160, Math.round(size.x * pr * 0.5)), Math.max(90, Math.round(size.y * pr * 0.5))),
      0.24,
      0.52,
      1.08
    );
    this.composer.addPass(this.bloom);
    // EffectComposer.addPass resets pass size to full (w*pr, h*pr); re-apply scaled aux buffers!
    this.scaleAuxPasses(size.x, size.y);

    // Tone mapping + sRGB conversion must happen before the grade: both FXAA/CAS
    // and film split-tone expect tone-mapped sRGB values in [0, 1].
    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.grade = new ShaderPass(GradeShader);
    this.grade.renderToScreen = true;
    (this.grade.uniforms.uTexel as { value: THREE.Vector2 }).value.set(1 / rtW, 1 / rtH);
    this.composer.addPass(this.grade);
    // re-added last so the tent resolve is the pass that owns the canvas
    this.composer.passes.splice(this.composer.passes.indexOf(this.displayPass), 1);
    this.composer.addPass(this.displayPass);
    this.updateGradeTuning();
    this.quality = isSoft ? 'medium' : 'high';
    // Render the directional shadow map manually so GTAOPass never wastes a redundant 2nd shadow pass!
    this.renderer.shadowMap.autoUpdate = false;
  }

  onQualityChange: ((q: Quality) => void) | null = null;
  /** Optional thermal/load safety valve: invoked when low preset still lags (<24 FPS sustained) so app can trim DPR. */
  onRequestLowerDpr: (() => void) | null = null;
  private directFastPath = false;
  private kurosawaAmount = 0;
  private autoTuneActive = false;
  private comfortMode = false;

  /** Preset hint from the game so AA/sharpening tightness always matches the ACTUAL render budget. */
  setPresetTier(preset: 'ultra' | 'high' | 'medium' | 'low' | 'mobile' | 'custom'): void {
    if (this.presetTier === preset) return;
    this.presetTier = preset;
    this.updateGradeTuning();
  }

  /** Recompute balanced FXAA, CAS sharpening & aberration weights for current device & DPR. */
  private updateGradeTuning(): void {
    const pr = this.renderer.getPixelRatio();
    // FXAA fills in cleanly when hardware FBO MSAA isn't active (1.0), lightly refines 2x MSAA (0.45),
    // and stays off on desktop 4x MSAA so native multisampled sub-pixels stay untouched.
    const fxaa = this.msaaSamples >= 4 ? 0.0 : this.msaaSamples >= 2 ? 0.45 : 1.0;
    (this.grade.uniforms.uFxaa as { value: number }).value = fxaa;

    // V10.1 `又糊又锐` fix: sharpening is no longer a flat device constant (which over-crunched a
    // low-res mobile buffer while FXAA smeared the same pixels). Each tier now gets a taste tuned to
    // its own resolution: heavy tiers stay subtle, low tiers get less CAS and more FXAA smoothing.
    const tier = this.presetTier;
    // V10.4: with the FXAA span now clamped to ~1.4 texels and the silhouette mask intact, a little more
    // texture-only CAS is safe on low tiers — this is what restores "看得清纹理" without bringing back the
    // crunchy edge ring the player called 又锐.
    const tierBase =
      tier === 'mobile' ? 0.030 : tier === 'low' ? 0.042 : tier === 'medium' ? 0.062 : tier === 'ultra' ? 0.085 : 0.078;
    const baseSharp = this.mobileMode ? Math.min(tierBase, 0.040) : tierBase;
    // Fade CAS out as the pixel ratio drops (low-res + sharpening = crunchy ringing, never real detail)
    const dprFactor = THREE.MathUtils.clamp((pr - 0.70) / 0.65, 0.0, 1.0);
    (this.grade.uniforms.uSharpen as { value: number }).value = baseSharp * dprFactor;

    // Low/mobile buffers are upscaled, so lean a bit harder on FXAA there instead of on sharpening.
    const lowTier = tier === 'mobile' || tier === 'low' || this.mobileMode;
    if (lowTier && fxaa > 0.01) {
      (this.grade.uniforms.uFxaa as { value: number }).value = Math.min(1.0, fxaa * 1.05);
    }

    // Zero RGB chromatic aberration on mobile & comfort mode (prevents blurry color fringing on medium preset!)
    (this.grade.uniforms.uAberration as { value: number }).value =
      this.comfortMode || this.mobileMode ? 0.0 : 0.00035;
  }

  /** Mobile preset hint: drops bloom aux resolution to 0.375x (~44% less fill-rate), disables RGB fringe, softens grain & CAS. */
  setMobileMode(on: boolean): void {
    if (this.mobileMode === on) return;
    this.mobileMode = on;
    this.updateGradeTuning();
    if (this.lastW > 0 && this.lastH > 0) {
      this.scaleAuxPasses(this.lastW, this.lastH);
    }
  }

  /**
   * V10.2 「清晰又不锐」chain for compact high-DPI screens.
   *
   * Phones render at 1.4–1.9x CSS px (a 844x390 viewport is ~1500x690 real samples) and the panel then
   * downsamples that to ~1080p. Under GL's point/linear blit that downsampling is where dense lamellar,
   * spear hedges and grass turn into sparkle — and where hardware MSAA on the default framebuffer stops
   * helping. This chain keeps the render at that raised resolution but resolves it through a full-screen
   * FXAA + texture-only CAS pass (inside an offscreen buffer), which is what PC gets from its MSAA
   * composer. It deliberately has NO GTAO/Bloom buffers, so it costs one full-screen pass and saves all
   * the AO/Bloom bandwidth phone presets never used.
   */
  private ensureLiteComposer(): void {
    if (this.liteComposer) return;
    const pr = this.renderer.getPixelRatio();
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    rt.texture.name = 'PostFX.lite';
    this.liteComposer = new EffectComposer(this.renderer, rt);
    this.liteComposer.setPixelRatio(pr);
    this.liteComposer.addPass(new RenderPass(this.renderPass.scene, this.renderPass.camera));
    // Tone map + sRGB BEFORE grading, exactly like the full chain: the grade expects display-space values.
    // (Skipping this rendered the whole battlefield in linear space -> the "整屏变暗发红" hangover.)
    this.liteComposer.addPass(new OutputPass());
    this.liteGrade = new ShaderPass(GradeShader);
    this.liteGrade.renderToScreen = true;
    this.liteComposer.addPass(this.liteGrade);
  }

  /**
   * Toggle the lite chain. Only meaningful on compact/mobile screens; desktop keeps the full chain so
   * `low` still means the same thing it always did there.
   */
  setLitePipeline(on: boolean): void {
    if (this.liteActive === on) return;
    this.liteActive = on;
    if (!on) return;
    this.ensureLiteComposer();
    const uniforms = this.liteGrade?.uniforms;
    if (uniforms) {
      // Share the live grade state (mood tints, contrast, kurosawa...) with the lite pass once per switch.
      for (const key of Object.keys(this.grade.uniforms)) {
        const dst = uniforms[key] as { value: unknown } | undefined;
        const src = this.grade.uniforms[key] as { value: unknown } | undefined;
        if (dst && src) dst.value = src.value;
      }
      this.liteGrade!.renderToScreen = true;
    }
    if (this.lastW > 0) this.applyLiteSize();
  }

  private applyLiteSize(): void {
    if (!this.liteComposer) return;
    const pr = this.renderer.getPixelRatio();
    this.liteComposer.setPixelRatio(pr);
    this.liteComposer.setSize(this.lastW, this.lastH);
    const u = this.liteGrade?.uniforms;
    if (u?.uTexel) {
      (u.uTexel as { value: THREE.Vector2 }).value.set(
        1 / Math.max(1, this.lastW * pr),
        1 / Math.max(1, this.lastH * pr)
      );
    }
  }

  /** Keep the live mood/grade tweaks flowing into the lite pass (frame-cheap: 12 float writes). */
  private syncLiteGrade(): void {
    const dst = this.liteGrade?.uniforms;
    if (!dst) return;
    for (const key of ['uVignette', 'uGrain', 'uAberration', 'uShadowTint', 'uHighlightTint', 'uContrast', 'uSaturation', 'uFocus', 'uKurosawa', 'uSharpen', 'uFxaa', 'uTime']) {
      const d = dst[key] as { value: unknown } | undefined;
      const s = this.grade.uniforms[key] as { value: unknown } | undefined;
      if (d && s) d.value = s.value;
    }
  }

  /** Enable zero-FBO direct `renderer.render()` whenever AO/Bloom/Kurosawa/flash are idle (huge mobile & iGPU win!). */
  setDirectFastPath(on: boolean): void {
    this.directFastPath = on;
  }

  /** Control directional shadow map refresh cadence (1 = every frame on desktop/High, 2 = alternate frames on mobile Medium). */
  setShadowInterval(interval: number): void {
    this.shadowInterval = Math.max(1, Math.min(3, Math.round(interval)));
    this.shadowForceNext = true;
  }

  /** Force an immediate shadow map refresh on the next frame (sun anchor snap, cinematic cut, preset switch). */
  forceShadowRefresh(): void {
    this.shadowForceNext = true;
  }

  /** Keep internal autoTune tier aligned with user-selected preset so Medium never triggers a bogus High->Medium resize hitch! */
  syncQualityState(aoOn: boolean, bloomOn: boolean): void {
    this.quality = aoOn ? 'high' : bloomOn ? 'medium' : 'low';
    this.frameTimes.length = 0;
    this.sinceCheck = 0;
  }

  /** Switch GTAO sample budget between High (6 samples, fast) and Ultra (8 samples, reference). */
  setAOQuality(ultra: boolean): void {
    if (!this.gtao || this.aoUltra === ultra) return;
    this.aoUltra = ultra;
    this.gtao.updateGtaoMaterial({ samples: ultra ? 8 : 6 });
  }

  /** Human-readable AA badge for the live Graphics Settings diagnostics line. */
  get aaLabel(): string {
    if (this.msaaSamples >= 4) return `MSAA ${this.msaaSamples}×`;
    if (this.msaaSamples >= 2) return `MSAA ${this.msaaSamples}×+FXAA`;
    return 'FXAA+CAS';
  }

  /** Motion-sickness / eye-comfort mode: eliminates chromatic aberration fringing and softens film grain. */
  setComfortMode(on: boolean): void {
    this.comfortMode = on;
    this.updateGradeTuning();
  }

  /** Only collect auto-tune frame samples during active gameplay (never during menus or load spikes). */
  setAutoTuneActive(on: boolean): void {
    this.autoTuneActive = on;
  }

  /** Keep low-frequency GTAO (0.42x) & Bloom (0.50x PC / 0.375x mobile) downscaled for massive fill-rate savings! */
  private scaleAuxPasses(w: number, h: number): void {
    const pr = this.renderer.getPixelRatio();
    this.lastW = w;
    this.lastH = h;
    if (this.liteActive) this.applyLiteSize();
    if (this.displayPass) {
      (this.displayPass.uniforms.uTexel as { value: THREE.Vector2 }).value.set(
        1 / Math.max(1, w * pr),
        1 / Math.max(1, h * pr)
      );
    }
    const aoScale = this.mobileMode ? 0.36 : 0.42;
    const bloomScale = this.mobileMode ? 0.375 : 0.50;
    this.gtao?.setSize(
      Math.max(128, Math.round(w * pr * aoScale)),
      Math.max(72, Math.round(h * pr * aoScale))
    );
    this.bloom?.setSize(
      Math.max(128, Math.round(w * pr * bloomScale)),
      Math.max(72, Math.round(h * pr * bloomScale))
    );
  }

  setQuality(q: Quality): void {
    this.quality = q;
    if (this.gtao) this.gtao.enabled = q === 'high';
    if (this.bloom) this.bloom.enabled = q !== 'low';
    if (this.bloom) this.bloom.strength = q === 'high' ? this.baseBloom : this.baseBloom * 0.84;
    this.onQualityChange?.(q);
  }

  get currentQuality(): Quality {
    return this.quality;
  }

  get aoEnabled(): boolean {
    return Boolean(this.gtao?.enabled);
  }

  get bloomEnabled(): boolean {
    return Boolean(this.bloom?.enabled);
  }

  get isAutoTuneEnabled(): boolean {
    return !this.pinned;
  }

  /** Fine-grained post-FX controls for the standalone Graphics Settings modal */
  setAOEnabled(on: boolean): void {
    if (this.gtao) this.gtao.enabled = on;
  }

  setBloomEnabled(on: boolean, strengthScale = 1.0): void {
    if (!this.bloom) return;
    this.bloom.enabled = on;
    if (on) this.bloom.strength = this.baseBloom * strengthScale;
  }

  setAutoTuneEnabled(on: boolean): void {
    this.pinned = !on;
    if (on) {
      this.frameTimes.length = 0;
      this.sinceCheck = 0;
      this.downgrades = 0;
    }
  }

  /** Return the exact offscreen RenderTarget that RenderPass draws into for accurate shader pre-compilation */
  getInputTarget(): THREE.WebGLRenderTarget {
    return this.composer.readBuffer;
  }

  setSize(w: number, h: number, force = false): void {
    const pr = this.renderer.getPixelRatio();
    if (!force && w === this.lastW && h === this.lastH && Math.abs(pr - this.lastPr) < 0.0005) {
      return;
    }
    this.lastW = w;
    this.lastH = h;
    this.lastPr = pr;
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    (this.grade.uniforms.uTexel as { value: THREE.Vector2 }).value.set(
      1 / Math.max(1, Math.round(w * pr)),
      1 / Math.max(1, Math.round(h * pr))
    );
    this.updateGradeTuning();
    this.scaleAuxPasses(w, h);
  }

  /** Set GPU Selective-Crimson Kurosawa monochrome intensity [0..1] for execution CG impact frames! */
  setKurosawa(amount: number): void {
    this.kurosawaAmount = Math.max(0, Math.min(1, amount));
    (this.grade.uniforms.uKurosawa as { value: number }).value = this.kurosawaAmount;
  }

  /** QA/debug or explicit user toggle: pin quality instead of letting autoTune override it. */
  pinQuality(q: Quality | 'off'): void {
    this.pinned = true;
    if (q === 'off') {
      if (this.gtao) this.gtao.enabled = false;
      if (this.bloom) this.bloom.enabled = false;
      this.quality = 'low';
      this.onQualityChange?.('low');
      return;
    }
    this.setQuality(q);
  }

  /**
   * Gently step down AO (then bloom) ONLY under sustained real gameplay lag.
   * Uses a 4.5s trimmed mean (drops top/bottom 10% outlier spikes) so transient GC or
   * audio-decode hitches NEVER trigger jarring mid-fight FBO resize stutters!
   */
  /** autoTune-only downgrade: strictly disables features, never re-enables one. */
  private stepDownTo(q: Quality): void {
    this.quality = q;
    if (this.gtao) this.gtao.enabled = q === 'high';
    if (this.bloom) this.bloom.enabled = false;
    this.onQualityChange?.(q);
  }

  private autoTune(dt: number): void {
    if (this.pinned || !this.autoTuneActive) return;
    if (dt > 0.002 && dt < 0.095) this.frameTimes.push(dt);
    this.sinceCheck += dt;
    if (this.sinceCheck < 4.5) return;
    this.sinceCheck = 0;
    const total = this.frameTimes.length;
    if (total < 80) {
      this.frameTimes.length = 0;
      return;
    }
    const sorted = this.frameTimes.slice(-180).sort((a, b) => a - b);
    this.frameTimes.length = 0;
    const trim = Math.floor(sorted.length * 0.10);
    let sum = 0;
    let cnt = 0;
    for (let i = trim; i < sorted.length - trim; i++) {
      sum += sorted[i];
      cnt++;
    }
    const avg = cnt > 0 ? sum / cnt : 0.016;
    if (this.autoTuneActive) this.tryRelight(avg);
    // V10.2 MONOTONIC LADDER: every step must be strictly lighter than the one before it.
    // The old ladder did high -> medium (which TURNED BLOOM ON and enabled the full composer) and only
    // then medium -> low, so a struggling phone briefly got *heavier* and read as "低画质更卡".
    // Now: drop shadows -> drop bloom -> drop AO -> trim resolution. Nothing ever re-enables a feature.
    const slow = avg > 0.040; // < 25 FPS
    if (!slow || this.downgrades >= 3) {
      this.relightCandidate = null;
      return;
    }
    this.downgrades++;
    if (this.quality === 'high') {
      this.stepDownTo('medium');
    } else if (this.quality === 'medium') {
      this.stepDownTo('low');
    } else {
      this.onRequestLowerDpr?.();
    }
    // If the phone turns out to be fine at this weight, hand the user's chosen features back one step
    // (Bloom, then AO) instead of silently keeping the machine's lowest setting forever.
    if (this.lastW > 0 && Math.min(this.lastW, this.lastH) <= 540) {
      this.relightCandidate = { ao: this.lastUserAO, bloom: this.lastUserBloom };
    }
  }

  private relightCandidate: { ao: boolean; bloom: boolean } | null = null;
  private relightFastWindows = 0;
  private lastUserAO = false;
  private lastUserBloom = false;

  /** Remember the features the player actually selected, so auto-tune can hand them back when it can. */
  setUserFeatureIntent(ao: boolean, bloom: boolean): void {
    this.lastUserAO = ao;
    this.lastUserBloom = bloom;
  }

  /** Called once per measurement window with the (already valid) trimmed mean. */
  private tryRelight(avg: number): void {
    if (!this.relightCandidate) return;
    if (avg > 0.026) {
      this.relightFastWindows = 0;
      return;
    }
    this.relightFastWindows++;
    if (this.relightFastWindows < 3) return;
    this.relightFastWindows = 0;
    if (this.relightCandidate.bloom && this.bloom && !this.bloom.enabled) {
      this.bloom.enabled = true;
      this.quality = 'medium';
    } else if (this.relightCandidate.ao && this.gtao && !this.gtao.enabled) {
      this.gtao.enabled = true;
      this.quality = 'high';
    } else {
      this.relightCandidate = null;
      return;
    }
    this.downgrades = Math.max(0, this.downgrades - 1);
    this.onQualityChange?.(this.quality);
  }

  private baseVignette = 0.28;
  private baseGrain = 0.018;
  private baseContrast = 1.06;
  private baseSaturation = 1.04;
  private baseBloom = 0.28;
  private baseShadowTint = new THREE.Color().setHex(0xc0cce4, THREE.LinearSRGBColorSpace);
  private flashAmt = 0;
  private flashDecay = 3.0;
  private flashTint = new THREE.Color().setHex(0x4a0a08, THREE.LinearSRGBColorSpace);
  private flashHex = 0xffe08a;
  private tmpTint = new THREE.Color();
  /** Optional zero-WebGL-cost DOM radial impact flash hook used on Direct Fast Path (low/mobile presets!) */
  onDirectFlash: ((amount: number, hex: number) => void) | null = null;
  private lastDirectFlash = 0;

  /** Brief AAA atmospheric "奥义一闪" ink-contrast & color-grade pulse on Musou/Awakening/Parry! */
  triggerImpactFlash(tintHex: number, strength = 0.68, decay = 3.0): void {
    this.flashHex = tintHex;
    this.flashTint.setHex(tintHex, THREE.LinearSRGBColorSpace).multiplyScalar(0.32);
    this.flashAmt = Math.min(1.0, Math.max(this.flashAmt, strength));
    this.flashDecay = Math.max(1.2, decay);
  }

  render(rawDt: number): void {
    const dt = Number.isFinite(rawDt) && rawDt >= 0 ? Math.min(rawDt, 0.25) : 0.016;
    this.clock += dt;
    (this.grade.uniforms.uTime as { value: number }).value = this.clock;
    // a real hit pushes grain and vignette; it decays out
    this.intensity *= Math.exp(-dt * 3.5);
    this.flashAmt *= Math.exp(-dt * this.flashDecay);
    if (this.flashAmt < 0.004) this.flashAmt = 0;
    const grainScale = (this.comfortMode ? 0.45 : 1.0) * (this.mobileMode ? 0.45 : 1.0);
    (this.grade.uniforms.uGrain as { value: number }).value =
      (this.baseGrain + this.intensity * 0.05 + this.flashAmt * 0.025) * grainScale;
    (this.grade.uniforms.uVignette as { value: number }).value =
      this.baseVignette + this.intensity * 0.26 + this.flashAmt * 0.42;
    (this.grade.uniforms.uContrast as { value: number }).value = this.baseContrast + this.flashAmt * 0.24;
    (this.grade.uniforms.uSaturation as { value: number }).value =
      Math.max(0.45, this.baseSaturation - this.flashAmt * 0.28);
    this.tmpTint.copy(this.baseShadowTint).lerp(this.flashTint, this.flashAmt * 0.78);
    (this.grade.uniforms.uShadowTint as { value: THREE.Color }).value.copy(this.tmpTint);
    if (this.bloom && !this.pinned) {
      this.bloom.strength =
        (this.quality === 'medium' ? this.baseBloom * 0.84 : this.baseBloom) + this.flashAmt * 0.28;
    }
    this.focus += (this.focusTarget - this.focus) * Math.min(1, dt * 1.6);
    (this.grade.uniforms.uFocus as { value: number }).value = this.focus;
    this.autoTune(dt);
    // Refresh the directional shadow map ONCE before RenderPass (and respect mobile cadence).
    // Three.js resets needsUpdate=false after RenderPass so GTAOPass skips any redundant 2nd shadow pass!
    if (this.renderer.shadowMap.enabled) {
      this.shadowFrameCounter++;
      if (this.shadowForceNext || this.shadowInterval <= 1 || this.shadowFrameCounter % this.shadowInterval === 0) {
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowForceNext = false;
      }
    }
    if (this.failed) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const prevAutoReset = this.renderer.info.autoReset;
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    // Direct Renderer Fast Path for Mobile / Low presets: ALWAYS stays on the hardware-MSAA default
    // framebuffer whenever AO, Bloom, Kurosawa freeze-frame, and dialogue focus are off!
    // Never eject into offscreen EffectComposer just for hit/skill flashAmt — prevents mid-combat
    // frame-time spikes & jarring MSAA<->FBO sharpness flips on every parry/skill cast!
    // V10.5 `又糊又锐`: the direct path used to win whenever AO/Bloom were off, even on devices whose
    // canvas MSAA was silently dropped by the browser. Those users got a raw 1.4x buffer upscaled to the
    // panel with no AA at all — bright, jagged, "sharp" in the middle of a soft image. When the grade chain
    // is available we keep it for one full-screen FXAA/CAS pass so the resolve is antialiased everywhere.
    const gradeResolves = this.liteActive || !this.defaultFramebufferMsaa;
    const useDirect =
      this.directFastPath &&
      !gradeResolves &&
      !this.gtao?.enabled &&
      !this.bloom?.enabled &&
      this.kurosawaAmount <= 0.001 &&
      this.focus <= 0.02;
    try {
      if (useDirect) {
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.renderPass.scene, this.renderPass.camera);
        if (this.onDirectFlash) {
          const curFlash = Math.max(this.flashAmt, this.intensity * 0.45);
          if (curFlash > 0.012 || this.lastDirectFlash > 0.012) {
            this.onDirectFlash(curFlash > 0.012 ? curFlash : 0, this.flashHex);
            this.lastDirectFlash = curFlash > 0.012 ? curFlash : 0;
          }
        }
      } else if (this.liteActive && this.liteComposer && !this.gtao?.enabled && !this.bloom?.enabled) {
        if (this.onDirectFlash && this.lastDirectFlash > 0) {
          this.onDirectFlash(0, this.flashHex);
          this.lastDirectFlash = 0;
        }
        this.syncLiteGrade();
        this.liteComposer.render();
      } else {
        if (this.onDirectFlash && this.lastDirectFlash > 0) {
          this.onDirectFlash(0, this.flashHex);
          this.lastDirectFlash = 0;
        }
        this.composer.render();
      }
    } catch (error) {
      console.warn('Post-processing unavailable; falling back to direct rendering.', error);
      this.failed = true;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.renderPass.scene, this.renderPass.camera);
    } finally {
      this.renderer.info.autoReset = prevAutoReset;
    }
  }

  /** Apply per-battlefield Three Kingdoms filmic color grade. */
  setMood(opts: {
    shadowTint: number;
    highlightTint: number;
    contrast?: number;
    saturation?: number;
    vignette?: number;
    grain?: number;
    bloomStrength?: number;
  }): void {
    // GradeShader runs AFTER OutputPass (in display sRGB space), so keep tint channels in raw sRGB hex scale!
    this.baseShadowTint.setHex(opts.shadowTint, THREE.LinearSRGBColorSpace);
    (this.grade.uniforms.uShadowTint as { value: THREE.Color }).value.setHex(opts.shadowTint, THREE.LinearSRGBColorSpace);
    (this.grade.uniforms.uHighlightTint as { value: THREE.Color }).value.setHex(opts.highlightTint, THREE.LinearSRGBColorSpace);
    if (opts.contrast !== undefined) {
      this.baseContrast = opts.contrast;
      (this.grade.uniforms.uContrast as { value: number }).value = opts.contrast;
    }
    if (opts.saturation !== undefined) {
      this.baseSaturation = opts.saturation;
      (this.grade.uniforms.uSaturation as { value: number }).value = opts.saturation;
    }
    if (opts.vignette !== undefined) this.baseVignette = opts.vignette;
    if (opts.grain !== undefined) this.baseGrain = opts.grain;
    if (opts.bloomStrength !== undefined && this.bloom) {
      this.baseBloom = opts.bloomStrength;
      this.bloom.strength = this.quality === 'medium' ? opts.bloomStrength * 0.84 : opts.bloomStrength;
    }
  }

  /** Keep the pass camera in sync after a cinematic hands control back. */
  setCamera(camera: THREE.Camera): void {
    this.renderPass.camera = camera;
    if (this.gtao) this.gtao.camera = camera;
  }
}
