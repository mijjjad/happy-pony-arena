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
 * A raw forward render of this game reads like a 2010 tech demo: flat contact
 * between objects, no bloom on the lanterns, no lens. This stack adds the three
 * things that carry most of the "expensive" impression — real ground-truth AO in
 * the creases, bloom on anything hot, and a single graded, grainy, vignetted
 * image — then steps itself down if the machine cannot hold the frame rate.
 */

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uVignette: { value: 0.42 },
    uGrain: { value: 0.035 },
    uAberration: { value: 0.0008 },
    uShadowTint: { value: new THREE.Color(0.62, 0.74, 0.92) },
    uHighlightTint: { value: new THREE.Color(1.06, 1.0, 0.92) },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.02 },
    // dialogue framing: warm centre, cool and darker edges. Zero during play.
    uFocus: { value: 0 },
    // v9.0 GPU Selective-Crimson Kurosawa / Sin-City execution impact mode (0 = color, 1 = ink B&W + pure red blood!)
    uKurosawa: { value: 0 },
    // v9.0 CAS-lite single-tap contrast-adaptive sharpening (crisper armor, roofs & faces without noisy dirt grain!)
    uSharpen: { value: 0.14 },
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
    uniform vec2 uTexel;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p + 19.19);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);

      // lateral chromatic aberration, only near the edges of the frame
      vec2 off = c * uAberration * (0.25 + r2 * 3.0);
      vec3 centerTex = texture2D(tDiffuse, vUv).rgb;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = centerTex.g;
      col.b = texture2D(tDiffuse, vUv - off).b;

      // v9.0 CAS-lite edge-aware sharpening (clamped so it NEVER causes halo ringing!)
      if (uSharpen > 0.005) {
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexel.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexel.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(uTexel.x, 0.0)).rgb;
        vec3 blur = (n + s + e + w) * 0.25;
        vec3 diff = clamp(centerTex - blur, vec3(-0.18), vec3(0.18));
        col += diff * uSharpen;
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
      float g = hash(vUv * 1024.0 + fract(uTime) * 61.0) - 0.5;
      col += g * uGrain * (1.0 - smoothstep(0.0, 0.7, lum) * 0.7);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export type Quality = 'high' | 'medium' | 'low';

export class PostFX {
  readonly composer: EffectComposer;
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
    this.composer = new EffectComposer(renderer);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);
    this.composer.addPass(new RenderPass(scene, camera));
    this.renderPass = this.composer.passes[0] as RenderPass;

    this.gtao = new GTAOPass(scene, camera, Math.max(160, Math.round(size.x * pr * 0.5)), Math.max(90, Math.round(size.y * pr * 0.5)));
    // Exclude transparent / non-depth-writing meshes (hero qi auras, smoke puffs, flames, glow pools,
    // water sheets, dust rings, slash ribbons, blood sprays, skybox) from GTAO's opaque overrideMaterial
    // normal/depth pass so they NEVER cast solid grey/dark AO fog blobs over nearby fighters on real GPUs!
    const gtaoAny = this.gtao as unknown as {
      _visibilityCache: Map<THREE.Object3D, boolean>;
      overrideVisibility: () => void;
    };
    const isSkipAoMaterial = (m: THREE.Material | null | undefined): boolean =>
      Boolean(m && (m.transparent || m.depthWrite === false || m.opacity < 0.99));
    gtaoAny.overrideVisibility = () => {
      const cache = gtaoAny._visibilityCache;
      scene.traverse((obj) => {
        cache.set(obj, obj.visible);
        if (!obj.visible) return;
        const o = obj as THREE.Object3D & { isPoints?: boolean; isLine?: boolean; isSprite?: boolean; isMesh?: boolean; material?: THREE.Material | THREE.Material[] };
        if (o.isPoints || o.isLine || o.isSprite || o.name === 'tk_skybox' || o.userData?.skipAO) {
          obj.visible = false;
          return;
        }
        if (o.isMesh && o.material) {
          if (Array.isArray(o.material)) {
            if (o.material.every(isSkipAoMaterial)) obj.visible = false;
          } else if (isSkipAoMaterial(o.material)) {
            obj.visible = false;
          }
        }
      });
    };
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.blendIntensity = 0.62;
    this.gtao.updateGtaoMaterial({
      radius: 0.52,
      distanceExponent: 1.65,
      thickness: 1.18,
      scale: 1.06,
      samples: 8,
      distanceFallOff: 1.0,
      screenSpaceRadius: false,
    });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, rings: 1, samples: 4 });
    // Software WebGL (SwiftShader/llvmpipe) is 20x slower with GTAO and can produce depth-pass seams
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoft = /SwiftShader|llvmpipe|Software|Basic Render/i.test(rStr);
    this.gtao.enabled = !isSoft;
    this.composer.addPass(this.gtao);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(Math.max(160, Math.round(size.x * pr * 0.5)), Math.max(90, Math.round(size.y * pr * 0.5))), 0.24, 0.52, 1.08);
    this.composer.addPass(this.bloom);
    // EffectComposer.addPass resets pass size to full (w*pr, h*pr); re-apply half-res to AO & Bloom!
    this.scaleAuxPasses(size.x, size.y);

    // Tone mapping + sRGB conversion must happen before the grade: a film
    // contrast curve applied to linear values crushes the whole dusk scene to
    // black. Order is render → AO → bloom → output → grade.
    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.grade = new ShaderPass(GradeShader);
    this.grade.renderToScreen = true;
    this.composer.addPass(this.grade);
    this.quality = isSoft ? 'medium' : 'high';
    // Render the directional shadow map ONCE per frame (during RenderPass) so GTAOPass's
    // internal overrideMaterial normal pass does NOT waste a redundant 2nd 2048×2048 shadow pass!
    this.renderer.shadowMap.autoUpdate = false;
  }

  onQualityChange: ((q: Quality) => void) | null = null;
  /** Optional thermal/load safety valve: invoked when low preset still lags (<28 FPS sustained) so app can trim DPR. */
  onRequestLowerDpr: (() => void) | null = null;
  /** Same valve for a draw-call-bound frame, where trimming pixels would not help: drop detail/LOD. */
  onRequestLowerDetail: (() => void) | null = null;
  /** Quality recovery: give back one step of resolution / one step of detail after a sustained good run. */
  onRequestRaiseDpr: (() => void) | null = null;
  onRequestRaiseDetail: (() => void) | null = null;
  private jsSubmitMs = 0;
  private mobileTarget = false;
  private goodStreakS = 0;
  private recoveries = 0;
  private directFastPath = false;
  private kurosawaAmount = 0;
  private autoTuneActive = false;
  private comfortMode = false;

  /** Enable zero-FBO direct `renderer.render()` whenever AO/Bloom/Kurosawa/flash are idle (huge mobile & iGPU win!). */
  setDirectFastPath(on: boolean): void {
    this.directFastPath = on;
  }

  /** Motion-sickness / eye-comfort mode: eliminates chromatic aberration fringing and softens film grain. */
  setComfortMode(on: boolean): void {
    this.comfortMode = on;
    (this.grade.uniforms.uAberration as { value: number }).value = on ? 0.0 : 0.0008;
  }

  /** Only collect auto-tune frame samples during active gameplay (never during menus or load spikes). */
  setAutoTuneActive(on: boolean): void {
    this.autoTuneActive = on;
  }

  /** Keep low-frequency GTAO & Bloom at half effective resolution (~75% less fill-rate, soft & seamless!) */
  private scaleAuxPasses(w: number, h: number): void {
    const pr = this.renderer.getPixelRatio();
    const hw = Math.max(160, Math.round(w * pr * 0.5));
    const hh = Math.max(90, Math.round(h * pr * 0.5));
    this.gtao?.setSize(hw, hh);
    this.bloom?.setSize(hw, hh);
  }

  setQuality(q: Quality): void {
    this.quality = q;
    if (this.gtao) this.gtao.enabled = q === 'high';
    if (this.bloom) this.bloom.enabled = q !== 'low';
    if (this.bloom) this.bloom.strength = q === 'high' ? this.baseBloom : this.baseBloom * 0.86;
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

  setSize(w: number, h: number): void {
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    (this.grade.uniforms.uTexel as { value: THREE.Vector2 }).value.set(
      1 / Math.max(1, w * pr),
      1 / Math.max(1, h * pr)
    );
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

  /** Gently step down AO (then bloom) ONLY under sustained real gameplay lag; ignores startup/tab spikes. */
  /**
   * Adaptive quality, now bidirectional and phone-aware.
   *
   * The old version only ever stepped DOWN, only considered 30–48 ms frames (i.e. it was happy at
   * 25 FPS), and never gave quality back — so a phone that warmed up / thinned out its battlefield
   * stayed ugly for the rest of the session. It also treated "GPU is fill-bound" and "CPU is
   * submit-bound" identically, which is wrong: lowering resolution does nothing for a draw-call
   * bound frame, and lowering draw distance does nothing for a fill-bound one.
   *
   * This version classifies the bottleneck by how much of the frame is JS-side submit time
   * (measured by the caller) versus total frame time, then steps the *right* knob.
   */
  private autoTune(dt: number): void {
    if (this.pinned || !this.autoTuneActive) return;
    if (dt > 0.002 && dt < 0.09) this.frameTimes.push(dt);
    this.sinceCheck += dt;
    if (this.sinceCheck < 3.5) return;
    this.sinceCheck = 0;
    const n = Math.min(this.frameTimes.length, 160);
    if (n < 60) return;
    const avg = this.frameTimes.slice(-n).reduce((a, b) => a + b, 0) / n;
    this.frameTimes.length = 0;

    // Target 60 FPS on phones, 50 on desktops (desktops usually have more headroom to burn).
    const target = this.mobileTarget ? 1 / 55 : 1 / 50;
    const jsShare = this.jsSubmitMs > 0 ? Math.min(1, this.jsSubmitMs / Math.max(0.001, avg * 1000)) : 0;
    // >55% of the frame spent inside JS/render-submit means draw calls, not pixels, are the problem.
    const submitBound = jsShare > 0.55;

    if (avg > target) {
      // ── Too slow: spend the cheapest knob that actually addresses this bottleneck ──
      if (this.quality === 'high' && this.downgrades < 4) {
        this.downgrades++;
        this.setQuality('medium');
      } else if (this.quality === 'medium' && avg > target * 1.12 && this.downgrades < 4) {
        this.downgrades++;
        this.setQuality('low');
      } else if (this.quality === 'low' && this.downgrades < 5) {
        this.downgrades++;
        if (submitBound) this.onRequestLowerDetail?.();
        else this.onRequestLowerDpr?.();
      } else if (this.downgrades >= 5 && submitBound) {
        // Last resort on a genuinely weak CPU: trim the simulation/LOD budget instead of blurring.
        this.downgrades++;
        this.onRequestLowerDetail?.();
      }
      this.goodStreakS = 0;
      this.recoveries = 0;
      return;
    }

    // ── Comfortable: give quality back, but only after a sustained good stretch, and never
    // past what the device started with (so we cannot oscillate above the boot setting). ──
    this.goodStreakS += this.sinceCheck || 3.5;
    if (avg > target * 0.86) {
      this.goodStreakS = 0;
      return;
    }
    if (this.goodStreakS < 12 || this.recoveries >= 3) return;
    this.goodStreakS = 0;
    this.recoveries++;
    if (this.downgrades > 0) {
      this.downgrades--;
      if (submitBound) this.onRequestRaiseDetail?.();
      else this.onRequestRaiseDpr?.();
    }
  }

  /** Called by the app every frame with how long JS spent building/submitting the frame. */
  reportSubmitTime(ms: number): void {
    this.jsSubmitMs = this.jsSubmitMs > 0 ? this.jsSubmitMs * 0.85 + ms * 0.15 : ms;
  }

  setMobileTarget(on: boolean): void {
    this.mobileTarget = on;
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
  private tmpTint = new THREE.Color();

  /** Brief AAA atmospheric "奥义一闪" ink-contrast & color-grade pulse on Musou/Awakening/Parry! */
  triggerImpactFlash(tintHex: number, strength = 0.68, decay = 3.0): void {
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
    const grainScale = this.comfortMode ? 0.45 : 1.0;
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
      this.bloom.strength = this.baseBloom + this.flashAmt * 0.28;
    }
    this.focus += (this.focusTarget - this.focus) * Math.min(1, dt * 1.6);
    (this.grade.uniforms.uFocus as { value: number }).value = this.focus;
    this.autoTune(dt);
    // Refresh the directional shadow map ONCE before RenderPass (Three.js resets needsUpdate=false after
    // RenderPass so GTAOPass's overrideMaterial normal pass skips re-rendering all shadow casters!).
    if (this.renderer.shadowMap.enabled) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    if (this.failed) { this.renderer.render(this.scene, this.camera); return; }
    const prevAutoReset = this.renderer.info.autoReset;
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    // Direct Renderer Fast Path for Mobile / Low presets: skips EffectComposer FBO swaps & full-screen passes
    // whenever AO, Bloom, Kurosawa execution freeze-frame, and intense impact flash are idle!
    const useDirect =
      this.directFastPath &&
      !this.gtao?.enabled &&
      !this.bloom?.enabled &&
      this.kurosawaAmount <= 0.001 &&
      this.flashAmt <= 0.02 &&
      this.intensity <= 0.02 &&
      this.focus <= 0.02;
    try {
      if (useDirect) {
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.renderPass.scene, this.renderPass.camera);
      } else {
        this.composer.render();
      }
    }
    catch (error) {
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
      this.bloom.strength = opts.bloomStrength;
    }
  }

  /** Keep the pass camera in sync after a cinematic hands control back. */
  setCamera(camera: THREE.Camera): void {
    this.renderPass.camera = camera;
    if (this.gtao) this.gtao.camera = camera;
  }
}
