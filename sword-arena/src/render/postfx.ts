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
    uAberration: { value: 0.0016 },
    uShadowTint: { value: new THREE.Color(0.62, 0.74, 0.92) },
    uHighlightTint: { value: new THREE.Color(1.06, 1.0, 0.92) },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.02 },
    // dialogue framing: warm centre, cool and darker edges. Zero during play.
    uFocus: { value: 0 },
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
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      col = clamp(col, vec3(0.0), vec3(4.0));

      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // split tone: cold shadow, warm highlight — the dusk palette, pushed
      col *= mix(uShadowTint, uHighlightTint, smoothstep(0.05, 0.85, l));
      // contrast around a filmic mid grey
      col = (col - 0.5) * uContrast + 0.5;
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, uSaturation);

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

    this.gtao = new GTAOPass(scene, camera, size.x * pr, size.y * pr);
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.blendIntensity = 0.52;
    this.gtao.updateGtaoMaterial({
      radius: 0.48,
      distanceExponent: 1.6,
      thickness: 1.1,
      scale: 1.0,
      samples: 10,
      distanceFallOff: 1.0,
      screenSpaceRadius: false,
    });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 8 });
    // Software WebGL (SwiftShader/llvmpipe) is 20x slower with full-res GTAO and can produce depth-pass seams
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoft = /SwiftShader|llvmpipe|Software|Basic Render/i.test(rStr);
    this.gtao.enabled = !isSoft;
    this.composer.addPass(this.gtao);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.26, 0.55, 0.94);
    this.composer.addPass(this.bloom);

    // Tone mapping + sRGB conversion must happen before the grade: a film
    // contrast curve applied to linear values crushes the whole dusk scene to
    // black. Order is render → AO → bloom → output → grade.
    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.grade = new ShaderPass(GradeShader);
    this.grade.renderToScreen = true;
    this.composer.addPass(this.grade);
    this.quality = 'high';
  }

  setQuality(q: Quality): void {
    this.quality = q;
    if (this.gtao) this.gtao.enabled = q === 'high';
    if (this.bloom) this.bloom.enabled = q !== 'low';
    this.bloom && (this.bloom.strength = q === 'high' ? 0.32 : 0.24);
  }

  get currentQuality(): Quality {
    return this.quality;
  }

  setSize(w: number, h: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  /** QA/debug switch: pin the stack instead of letting it adapt. */
  pinQuality(q: Quality | 'off'): void {
    this.pinned = true;
    if (q === 'off') {
      if (this.gtao) this.gtao.enabled = false;
      if (this.bloom) this.bloom.enabled = false;
      this.quality = 'low';
      return;
    }
    this.setQuality(q);
  }

  /** Drop AO, then bloom, if the machine is struggling. Never goes below low. */
  private autoTune(dt: number): void {
    if (this.pinned) return;
    if (dt > 0 && dt < 1) this.frameTimes.push(dt);
    this.sinceCheck += dt;
    if (this.sinceCheck < 2.5) return;
    this.sinceCheck = 0;
    const n = Math.min(this.frameTimes.length, 150);
    if (n < 40) return;
    const avg = this.frameTimes.slice(-n).reduce((a, b) => a + b, 0) / n;
    this.frameTimes.length = 0;
    if (avg > 0.029 && this.downgrades < 2) {
      this.downgrades++;
      if (this.quality === 'high') this.setQuality('medium');
      else this.setQuality('low');
    }
  }

  render(dt: number): void {
    this.clock += dt;
    (this.grade.uniforms.uTime as { value: number }).value = this.clock;
    // a real hit pushes grain and vignette; it decays out
    this.intensity *= Math.exp(-dt * 3.5);
    (this.grade.uniforms.uGrain as { value: number }).value = this.baseGrain + this.intensity * 0.05;
    (this.grade.uniforms.uVignette as { value: number }).value = this.baseVignette + this.intensity * 0.26;
    this.focus += (this.focusTarget - this.focus) * Math.min(1, dt * 1.6);
    (this.grade.uniforms.uFocus as { value: number }).value = this.focus;
    this.autoTune(dt);
    if (this.failed) { this.renderer.render(this.scene, this.camera); return; }
    try { this.composer.render(); }
    catch (error) {
      console.warn('Post-processing unavailable; falling back to direct rendering.', error);
      this.failed = true;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  }

  private baseVignette = 0.28;
  private baseGrain = 0.018;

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
    (this.grade.uniforms.uShadowTint as { value: THREE.Color }).value.setHex(opts.shadowTint);
    (this.grade.uniforms.uHighlightTint as { value: THREE.Color }).value.setHex(opts.highlightTint);
    if (opts.contrast !== undefined) (this.grade.uniforms.uContrast as { value: number }).value = opts.contrast;
    if (opts.saturation !== undefined) (this.grade.uniforms.uSaturation as { value: number }).value = opts.saturation;
    if (opts.vignette !== undefined) this.baseVignette = opts.vignette;
    if (opts.grain !== undefined) this.baseGrain = opts.grain;
    if (opts.bloomStrength !== undefined && this.bloom) this.bloom.strength = opts.bloomStrength;
  }

  /** Keep the pass camera in sync after a cinematic hands control back. */
  setCamera(camera: THREE.Camera): void {
    this.renderPass.camera = camera;
    if (this.gtao) this.gtao.camera = camera;
  }
}
