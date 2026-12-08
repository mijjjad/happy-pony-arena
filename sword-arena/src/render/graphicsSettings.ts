export type GfxPreset = 'ultra' | 'high' | 'medium' | 'low' | 'mobile' | 'custom';
export type ShadowMode = 'full' | 'static_hero' | 'off';
export type ShadowRes = 2048 | 1024 | 512;
export type LightTier = 'high' | 'medium' | 'low';
export type VfxTier = 'high' | 'medium' | 'low';
export type LodBias = 'quality' | 'balanced' | 'performance';

export interface GraphicsSettings {
  preset: GfxPreset;
  /** Max effective DPR cap (e.g. 1.75 / 1.5 / 1.25 / 1.0 / 0.8) */
  dprCap: number;
  /** Bannerlord-style shadow split: full (static+heroes+soldiers), static_hero (static+heroes), off */
  shadowMode: ShadowMode;
  shadowRes: ShadowRes;
  /** Half-resolution GTAO ambient occlusion */
  ao: boolean;
  /** Half-resolution UnrealBloom glow */
  bloom: boolean;
  /** Fixed-count dynamic proximity PointLight pool budget */
  dynamicLights: LightTier;
  /** Instanced grass & reed field density multiplier (0..1) */
  foliageDensity: number;
  /** Embers, weather particles & max burning fire patches */
  vfxDensity: VfxTier;
  /** Distance-tiered instanced soldier LOD radius bias */
  lodBias: LodBias;
  /** Automatically step down AO/Bloom if frame rate dips */
  autoTune: boolean;
  /** Display live FPS / simulation / draw-call tag in HUD */
  showPerf: boolean;
}

export const GFX_STORAGE_KEY = 'tk_gfx_settings_v1';
export const GFX_LEGACY_KEY = 'tk_gfx_quality';

export const GFX_PRESETS: Record<Exclude<GfxPreset, 'custom'>, GraphicsSettings> = {
  ultra: {
    preset: 'ultra',
    dprCap: 1.75,
    shadowMode: 'full',
    shadowRes: 2048,
    ao: true,
    bloom: true,
    dynamicLights: 'high',
    foliageDensity: 1.0,
    vfxDensity: 'high',
    lodBias: 'quality',
    autoTune: false,
    showPerf: true,
  },
  high: {
    preset: 'high',
    dprCap: 1.5,
    shadowMode: 'full',
    shadowRes: 2048,
    ao: true,
    bloom: true,
    dynamicLights: 'high',
    foliageDensity: 1.0,
    vfxDensity: 'high',
    lodBias: 'balanced',
    autoTune: true,
    showPerf: true,
  },
  medium: {
    preset: 'medium',
    dprCap: 1.25,
    shadowMode: 'static_hero',
    shadowRes: 1024,
    ao: false,
    bloom: true,
    dynamicLights: 'medium',
    foliageDensity: 0.7,
    vfxDensity: 'medium',
    lodBias: 'balanced',
    autoTune: true,
    showPerf: true,
  },
  low: {
    preset: 'low',
    dprCap: 1.0,
    shadowMode: 'off',
    shadowRes: 512,
    ao: false,
    bloom: false,
    dynamicLights: 'low',
    foliageDensity: 0.35,
    vfxDensity: 'low',
    lodBias: 'performance',
    autoTune: true,
    showPerf: true,
  },
  mobile: {
    preset: 'mobile',
    dprCap: 1.0,
    shadowMode: 'off',
    shadowRes: 512,
    ao: false,
    bloom: false,
    dynamicLights: 'low',
    foliageDensity: 0.25,
    vfxDensity: 'low',
    lodBias: 'performance',
    autoTune: true,
    showPerf: true,
  },
};

export function brazierBudgetForTier(tier: LightTier): number {
  return tier === 'high' ? 4 : tier === 'medium' ? 2 : 0;
}

export function skillLightBudgetForTier(tier: LightTier): number {
  return tier === 'high' ? 3 : tier === 'medium' ? 2 : 1;
}

/**
 * Resolution-aware DPR calculation (fixes desktop-biased `dprCap: 1.0` blurring phones to 390p!).
 *
 * On desktop (`1920×1080`), `dprCap = 1.0` renders `1920×1080` (2.07M px).
 * On a high-DPI phone (`844×390 @ 3× DPR`), raw `dprCap = 1.0` rendered only `844×390` (0.33M px — 6.3× fewer
 * pixels than PC!), making even `low`/`mobile` look severely blurry & pixelated when stretched onto a Retina OLED.
 *
 * Here, compact high-DPI viewports (`min(w,h) <= 540 && nativeDpr > 1.25`) target a clean short-edge resolution
 * scaled smoothly by `dprCap` (still fewer total pixels than PC 720p on low/mobile, with direct hardware MSAA!):
 *   - 0.70 -> ~460p | 0.85 -> ~530p | 1.00 (mobile/low) -> ~600p (0.78M px)
 *   - 1.25 (medium) -> ~670p (0.97M px) | 1.50 (high) -> ~730p (1.15M px) | 1.75 (ultra) -> ~820p (1.46M px)
 */
export function computeEffectiveDpr(
  viewportW: number,
  viewportH: number,
  nativeDpr: number,
  dprCap: number
): number {
  const safeNative = Math.max(1, nativeDpr || 1);
  const minDim = Math.max(1, Math.min(viewportW, viewportH));
  const area = Math.max(1, viewportW * viewportH);

  // Desktop & large tablets: preserve exact desktop DPR cap semantics (< 1.0 = intentional sub-native)
  if (minDim > 540 || safeNative <= 1.25) {
    return dprCap < 1.0 ? dprCap : Math.min(safeNative, dprCap);
  }

  // Smooth piecewise target short-edge (CSS px * DPR) for high-DPI phone screens
  let targetShort: number;
  let maxPixels: number;
  if (dprCap <= 0.75) {
    targetShort = 400;
    maxPixels = 360_000;
  } else if (dprCap < 1.0) {
    const t = (dprCap - 0.75) / 0.25;
    targetShort = 400 + t * 100; // 400 -> 500p
    maxPixels = 360_000 + t * 240_000;
  } else if (dprCap <= 1.25) {
    const t = (dprCap - 1.0) / 0.25;
    targetShort = 500 + t * 90; // 500p (mobile/low) -> 590p (medium)
    maxPixels = 600_000 + t * 330_000;
  } else if (dprCap <= 1.5) {
    const t = (dprCap - 1.25) / 0.25;
    targetShort = 590 + t * 100; // 590p -> 690p (high)
    maxPixels = 930_000 + t * 430_000;
  } else if (dprCap <= 1.75) {
    const t = (dprCap - 1.5) / 0.25;
    targetShort = 690 + t * 110; // 690p -> 800p (ultra)
    maxPixels = 1_360_000 + t * 500_000;
  } else {
    targetShort = 800 + Math.min(0.5, dprCap - 1.75) * 260;
    maxPixels = 1_900_000;
  }

  const dprFromShort = targetShort / minDim;
  const dprFromArea = Math.sqrt(maxPixels / area);
  const target = Math.min(dprFromShort, dprFromArea, safeNative, 2.5);
  // V10.1 SILENT-BUDGET FIX: `dprCap` is now a real CEILING on phone-sized screens.
  // Before, Low (cap 1.0) and High (cap 1.5) both resolved to a ~600–730p short edge, so the "lowest"
  // preset was exactly as sharp AND exactly as expensive as the highest one on a phone — and the extra
  // CAS sharpening over that under-sampled grass produced the crunchy shimmer the player reported.
  // Each tier now gets its own short-edge budget (see below) with a small headroom factor.
  const headroom = dprCap <= 1.0 ? 1.12 : dprCap <= 1.25 ? 1.30 : dprCap <= 1.5 ? 1.42 : 1.55;
  const ceil = dprCap < 1.0 ? dprCap : Math.min(safeNative, dprCap * headroom);
  return Math.max(0.60, Math.min(ceil, Math.round(target * 100) / 100));
}

export function detectPresetMatch(s: GraphicsSettings): GfxPreset {
  const keys: Array<Exclude<GfxPreset, 'custom'>> = ['ultra', 'high', 'medium', 'low', 'mobile'];
  for (const k of keys) {
    const p = GFX_PRESETS[k];
    if (
      Math.abs(s.dprCap - p.dprCap) < 0.01 &&
      s.shadowMode === p.shadowMode &&
      s.shadowRes === p.shadowRes &&
      s.ao === p.ao &&
      s.bloom === p.bloom &&
      s.dynamicLights === p.dynamicLights &&
      Math.abs(s.foliageDensity - p.foliageDensity) < 0.02 &&
      s.vfxDensity === p.vfxDensity &&
      s.lodBias === p.lodBias
    ) {
      return k;
    }
  }
  return 'custom';
}

export function presetLabelZh(p: GfxPreset): string {
  return p === 'ultra'
    ? '极高'
    : p === 'high'
      ? '高'
      : p === 'medium'
        ? '中'
        : p === 'low'
          ? '低'
          : p === 'mobile'
            ? '手机'
            : '自定';
}

export function loadGraphicsSettings(defaultPreset: Exclude<GfxPreset, 'custom'>): GraphicsSettings {
  try {
    const raw = localStorage.getItem(GFX_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GraphicsSettings>;
      const base = { ...GFX_PRESETS[defaultPreset] };
      if (typeof parsed.dprCap === 'number' && parsed.dprCap >= 0.7 && parsed.dprCap <= 2.0) base.dprCap = parsed.dprCap;
      if (parsed.shadowMode === 'full' || parsed.shadowMode === 'static_hero' || parsed.shadowMode === 'off') base.shadowMode = parsed.shadowMode;
      if (parsed.shadowRes === 2048 || parsed.shadowRes === 1024 || parsed.shadowRes === 512) base.shadowRes = parsed.shadowRes;
      if (typeof parsed.ao === 'boolean') base.ao = parsed.ao;
      if (typeof parsed.bloom === 'boolean') base.bloom = parsed.bloom;
      if (parsed.dynamicLights === 'high' || parsed.dynamicLights === 'medium' || parsed.dynamicLights === 'low') base.dynamicLights = parsed.dynamicLights;
      if (typeof parsed.foliageDensity === 'number' && parsed.foliageDensity >= 0 && parsed.foliageDensity <= 1) base.foliageDensity = parsed.foliageDensity;
      if (parsed.vfxDensity === 'high' || parsed.vfxDensity === 'medium' || parsed.vfxDensity === 'low') base.vfxDensity = parsed.vfxDensity;
      if (parsed.lodBias === 'quality' || parsed.lodBias === 'balanced' || parsed.lodBias === 'performance') base.lodBias = parsed.lodBias;
      if (typeof parsed.autoTune === 'boolean') base.autoTune = parsed.autoTune;
      if (typeof parsed.showPerf === 'boolean') base.showPerf = parsed.showPerf;
      base.preset = detectPresetMatch(base);
      return base;
    }
    const legacy = localStorage.getItem(GFX_LEGACY_KEY);
    if (legacy === 'high' || legacy === 'medium' || legacy === 'low') {
      return { ...GFX_PRESETS[legacy] };
    }
  } catch {
    // Ignore private mode / storage errors
  }
  return { ...GFX_PRESETS[defaultPreset] };
}

export function saveGraphicsSettings(s: GraphicsSettings): void {
  try {
    localStorage.setItem(GFX_STORAGE_KEY, JSON.stringify(s));
    const legacy = s.preset === 'ultra' || s.preset === 'high' ? 'high' : s.preset === 'low' ? 'low' : 'medium';
    localStorage.setItem(GFX_LEGACY_KEY, legacy);
  } catch {
    // Ignore private mode / storage errors
  }
}
