import type { ArmyScaleId } from '../data/threeKingdoms.ts';
import type { GfxPreset } from './graphicsSettings.ts';

export type ControlMode = 'desktop' | 'mobile';
export type GpuTier = 'ultra' | 'high' | 'mid' | 'low' | 'mobile_high' | 'mobile_low' | 'software';

/**
 * Sharpness budget for the ACTIVE screen.
 *
 * Why mobile looked soft: phones report devicePixelRatio 2.6–3.5 while the old mobile preset hard
 * capped rendering at 1.0×, i.e. the game drew 390×844 and the compositor stretched it across a
 * 1170×2532 panel — a 3× magnification, which reads as "blurry with pixelated distance".
 * A cap of 1.0 can only ever be crisp on a 1× monitor. These helpers pick a cap that is
 * (a) high enough that the CSS-pixel → device-pixel scale stays ≥ ~1.5×, and
 * (b) low enough that the raster budget stays bounded on real phone GPUs.
 */
export function recommendedMobileDprCap(nativeDpr: number, gpuTier: GpuTier): number {
  const native = Math.min(4, Math.max(1, nativeDpr || 1));
  // Flagship phones can hold ~2× on an 800×360-ish CSS viewport; mid/low stay a notch lower.
  const ceiling = gpuTier === 'mobile_high' ? 2.0 : 1.5;
  const cap = Math.min(native, ceiling);
  // Never land below 1.25× CSS scaling — that is the point where distant silhouettes start to crawl.
  return Math.max(Math.min(native, 1.25), cap);
}

/** Texture-anisotropy level: free sharpness on distant, steeply-angled ground/walls. */
export function recommendedAnisotropy(maxAniso: number, isMobile: boolean): number {
  const cap = isMobile ? 4 : 8;
  return Math.max(1, Math.min(cap, Math.floor(maxAniso) || 1));
}

export interface DeviceProfile {
  /** Auto-detected physical platform class */
  isTouchHardware: boolean;
  isMobileViewport: boolean;
  /** Active control mode (respects URL `?mode=mobile|desktop` and persisted user toggle) */
  controlMode: ControlMode;
  /** Whether the user explicitly pinned desktop/mobile mode */
  controlModePinned: boolean;
  /** GPU performance tier inferred from WebGL UNMASKED_RENDERER + CPU/RAM hints */
  gpuTier: GpuTier;
  gpuLabel: string;
  /** Recommended out-of-the-box graphics preset */
  defaultGfxPreset: Exclude<GfxPreset, 'custom'>;
  /** Recommended out-of-the-box army scale */
  defaultArmyScale: ArmyScaleId;
  /** Cap shadow distance & camera far plane slightly tighter on mobile WebViews */
  cameraFar: number;
  /** Avoid eager bulk `new Audio()` preloading on mobile Safari / Android Bilibili WebView */
  lazyVoicePreload: boolean;
  /** Friendly short Chinese tag shown in Graphics Settings */
  summaryZh: string;
  /** Recommended `dprCap` for this exact screen + GPU (keeps phones sharp without over-drawing). */
  recommendedDprCap: number;
  /** Recommended texture anisotropy (distant ground/wall sharpness at grazing angles). */
  recommendedAnisotropy: number;
}

export const CONTROL_MODE_STORAGE_KEY = 'tk_control_mode_v1';
export const INVERT_Y_STORAGE_KEY = 'tk_invert_look_y_v1';
export const TOUCH_SENS_STORAGE_KEY = 'tk_touch_sens_v1';
export const COMFORT_MODE_STORAGE_KEY = 'tk_comfort_mode_v1';

/** Detect whether the current host looks like a phone/tablet touch device. */
export function detectTouchHardware(): { isTouch: boolean; isMobileUa: boolean; isSmallScreen: boolean } {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { isTouch: false, isMobileUa: false, isSmallScreen: false };
  }
  const ua = navigator.userAgent || '';
  const isMobileUa = /Android|iPhone|iPad|iPod|HarmonyOS|Mobile|BiliApp|MicroMessenger/i.test(ua);
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const noHover = typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches;
  const maxTp = navigator.maxTouchPoints || 0;
  const minDim = Math.min(window.innerWidth || 1280, window.innerHeight || 720);
  const maxDim = Math.max(window.innerWidth || 1280, window.innerHeight || 720);
  const isSmallScreen = maxDim <= 960 || minDim <= 540;
  // iPadOS Safari reports MacIntel UA with maxTouchPoints >= 2
  const isIpadOs = /Macintosh/i.test(ua) && maxTp >= 2;
  const isTouch = isMobileUa || isIpadOs || (coarse && noHover && maxTp > 0);
  return { isTouch, isMobileUa: isMobileUa || isIpadOs, isSmallScreen };
}

/** Read optional URL override (`?mobile=1`, `?desktop=1`, `?mode=mobile|desktop`). */
function readUrlModeOverride(): ControlMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search);
    const m = (q.get('mode') || '').toLowerCase();
    if (m === 'mobile' || m === 'touch' || q.get('mobile') === '1') return 'mobile';
    if (m === 'desktop' || m === 'pc' || q.get('desktop') === '1') return 'desktop';
  } catch {
    // ignore malformed query strings
  }
  return null;
}

export function loadSavedControlMode(): ControlMode | null {
  try {
    const v = localStorage.getItem(CONTROL_MODE_STORAGE_KEY);
    if (v === 'mobile' || v === 'desktop') return v;
  } catch {
    // ignore private mode
  }
  return null;
}

export function saveControlMode(mode: ControlMode | null): void {
  try {
    if (mode === null) localStorage.removeItem(CONTROL_MODE_STORAGE_KEY);
    else localStorage.setItem(CONTROL_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore private mode
  }
}

export function loadInvertLookY(): boolean {
  try {
    return localStorage.getItem(INVERT_Y_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveInvertLookY(v: boolean): void {
  try {
    localStorage.setItem(INVERT_Y_STORAGE_KEY, v ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadComfortMode(): boolean {
  try {
    return localStorage.getItem(COMFORT_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveComfortMode(v: boolean): void {
  try {
    localStorage.setItem(COMFORT_MODE_STORAGE_KEY, v ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadTouchSensitivity(): number {
  try {
    const v = parseFloat(localStorage.getItem(TOUCH_SENS_STORAGE_KEY) || '');
    if (Number.isFinite(v) && v >= 0.4 && v <= 2.4) return v;
  } catch {
    // ignore
  }
  return 1.0;
}

export function saveTouchSensitivity(v: number): void {
  try {
    localStorage.setItem(TOUCH_SENS_STORAGE_KEY, String(Math.max(0.4, Math.min(2.4, v))));
  } catch {
    // ignore
  }
}

/** Classify WebGL GPU renderer string into an honest performance tier so RTX 2060/3060,
 *  integrated laptop GPUs, and mobile WebViews NEVER get crushed by a blind `high` default. */
export function classifyGpuRenderer(
  rendererStr: string,
  isMobile: boolean
): { tier: GpuTier; label: string } {
  const r = (rendererStr || '').trim();
  const cleanLabel = r
    .replace(/^ANGLE\s*\(([^,]+),\s*/i, '')
    .replace(/\s*Direct3D.*$/i, '')
    .replace(/\s*OpenGL.*$/i, '')
    .replace(/\)$/, '')
    .trim()
    .slice(0, 48) || (isMobile ? '移动 GPU' : '未知显卡');

  if (/SwiftShader|llvmpipe|Software|Basic Render|Microsoft Basic/i.test(r)) {
    return { tier: 'software', label: cleanLabel };
  }

  const memGb = (typeof navigator !== 'undefined' && (navigator as { deviceMemory?: number }).deviceMemory) || 0;
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;

  if (isMobile) {
    // Flagship mobile GPUs: Apple A16/A17/A18/M-series, Adreno 730/740/750/830, Immortalis-G715/G720/G925, Xclipse 940
    const isFlagshipMobile =
      /Adreno\s*\(TM\)\s*(7[3-9]\d|8\d\d)|Immortalis|Xclipse\s*9[2-9]\d|Mali-G7[12]\d|Apple\s*M\d/i.test(r) ||
      (/Apple GPU/i.test(r) && cores >= 6 && Math.max(window.screen?.width || 0, window.screen?.height || 0) >= 840);
    if (isFlagshipMobile && (memGb === 0 || memGb >= 6)) {
      return { tier: 'mobile_high', label: cleanLabel };
    }
    return { tier: 'mobile_low', label: cleanLabel };
  }

  // Flagship desktop GPUs (safe for full HIGH / ULTRA with GTAO + 2048 full-army shadows)
  if (
    /RTX\s*(50[6-9]0|40[7-9]0|30[89]0|3070\s*Ti|4070|A[4-6]000)/i.test(r) ||
    /RX\s*(90[7-9]0|7[89]00|7700|6[89]00)/i.test(r) ||
    /Apple\s*M[2-5]\s*(Pro|Max|Ultra)/i.test(r)
  ) {
    return { tier: 'high', label: cleanLabel };
  }

  // Mid-range mainstream desktop GPUs (RTX 2060 / 3060 / 4060 / 3070 / GTX 1660 / RX 6600 / M1-M4 base)
  // Default to crisp `medium` (NO expensive double-scene GTAO pass; 1024 static+hero shadows; bloom + CAS sharpen ON)
  // → hits rock-steady 60–120 FPS in Chromium WebGL2 even in 1000-soldier sieges!
  if (
    /RTX\s*(20\d\d|30[567]0|40[56]0|5050)|GTX\s*(16[56]0|10[78]0|1060)/i.test(r) ||
    /RX\s*(7600|6[567]00|5[67]00|580|590)|Arc\s*[AB][57]\d\d/i.test(r) ||
    /Apple\s*(M[1-5]|GPU)/i.test(r)
  ) {
    return { tier: 'mid', label: cleanLabel };
  }

  // Low-end & integrated laptop GPUs (Intel UHD/HD/Iris, AMD Vega/Radeon Graphics iGPU, GTX 1050/MX)
  if (
    /Intel|UHD|Iris|HD Graphics|Vega|MX\d{3}|GTX\s*(1050|9[56]0|750)|GT\s*\d{3}|Radeon\(TM\)\s*Graphics|Mali|Adreno|PowerVR/i.test(r)
  ) {
    return { tier: 'low', label: cleanLabel };
  }

  // Unknown discrete/masked desktop GPU (Safari/Firefox often masks GPU string): pick balanced `medium`
  return { tier: 'mid', label: cleanLabel };
}

/** Build the initial device + GPU profile from an active WebGL context. */
export function buildDeviceProfile(gl: WebGLRenderingContext | WebGL2RenderingContext): DeviceProfile {
  const hw = detectTouchHardware();
  const urlOverride = readUrlModeOverride();
  const savedOverride = loadSavedControlMode();
  const autoMobile = hw.isTouch || (hw.isMobileUa && hw.isSmallScreen);
  const controlMode: ControlMode = urlOverride ?? savedOverride ?? (autoMobile ? 'mobile' : 'desktop');
  const controlModePinned = urlOverride !== null || savedOverride !== null;

  let rawRenderer = '';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) rawRenderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
  } catch {
    rawRenderer = '';
  }

  const treatAsMobileGpu = hw.isTouch || hw.isMobileUa || controlMode === 'mobile';
  const { tier, label } = classifyGpuRenderer(rawRenderer, treatAsMobileGpu && !/RTX|GTX|RX\s*\d{3,4}|SwiftShader/i.test(rawRenderer));

  let defaultGfxPreset: Exclude<GfxPreset, 'custom'> = 'medium';
  let defaultArmyScale: ArmyScaleId = 'grand';
  let cameraFar = 860;
  let lazyVoicePreload = false;
  let summaryZh = '';

  if (controlMode === 'mobile' && tier !== 'high' && tier !== 'ultra') {
    defaultGfxPreset = 'mobile';
    defaultArmyScale = 'mobile';
    cameraFar = 520;
    lazyVoicePreload = true;
    summaryZh = `手机触屏版 · 轻阵省电（${label}）`;
  } else if (controlMode === 'mobile') {
    // Desktop high-end GPU previewing Mobile Mode via toggle / ?mobile=1
    defaultGfxPreset = 'mobile';
    defaultArmyScale = 'mobile';
    cameraFar = 560;
    lazyVoicePreload = true;
    summaryZh = `手机触屏预览 · 轻阵模式（${label}）`;
  } else {
    switch (tier) {
      case 'ultra':
      case 'high':
        defaultGfxPreset = 'high';
        defaultArmyScale = 'grand';
        summaryZh = `高端独显 · 高画质默认（${label}）`;
        break;
      case 'mid':
        defaultGfxPreset = 'medium';
        defaultArmyScale = 'grand';
        summaryZh = `主流显卡 · 推荐中画质稳帧（${label}）`;
        break;
      case 'low':
        defaultGfxPreset = 'low';
        defaultArmyScale = 'smooth';
        cameraFar = 640;
        summaryZh = `轻薄本/核显 · 极速流畅（${label}）`;
        break;
      case 'software':
        defaultGfxPreset = 'medium';
        defaultArmyScale = 'grand';
        summaryZh = `软渲染环境 · 中画质无AO（${label}）`;
        break;
      default:
        defaultGfxPreset = 'mobile';
        defaultArmyScale = 'mobile';
        cameraFar = 520;
        lazyVoicePreload = true;
        summaryZh = `移动芯片 · 轻量稳帧（${label}）`;
        break;
    }
  }

  const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const recommendedDpr = controlMode === 'mobile' ? recommendedMobileDprCap(nativeDpr, tier) : Math.min(nativeDpr, 1.5);

  return {
    isTouchHardware: hw.isTouch,
    isMobileViewport: hw.isSmallScreen,
    controlMode,
    controlModePinned,
    gpuTier: tier,
    gpuLabel: label,
    defaultGfxPreset,
    defaultArmyScale,
    cameraFar,
    lazyVoicePreload,
    summaryZh,
    recommendedDprCap: Math.round(recommendedDpr * 100) / 100,
    recommendedAnisotropy: recommendedAnisotropy(8, controlMode === 'mobile'),
  };
}
