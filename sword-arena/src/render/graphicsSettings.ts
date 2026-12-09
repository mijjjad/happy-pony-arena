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
    // Was 1.0 — on a DPR-3 phone that rendered 1/9 of the panel and stretched it, which is exactly
    // why mobile looked soft. A real per-device value is applied from DeviceProfile.recommendedDprCap
    // at boot; this default keeps the preset sane for unknown hardware.
    dprCap: 1.5,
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

export function loadGraphicsSettings(
  defaultPreset: Exclude<GfxPreset, 'custom'>,
  recommendedDprCap?: number
): GraphicsSettings {
  try {
    const raw = localStorage.getItem(GFX_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GraphicsSettings>;
      const base = { ...GFX_PRESETS[defaultPreset] };
      if (typeof recommendedDprCap === 'number' && recommendedDprCap > 0) {
        base.dprCap = Math.round(recommendedDprCap * 100) / 100;
      }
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
  const fallback = { ...GFX_PRESETS[defaultPreset] };
  if (typeof recommendedDprCap === 'number' && recommendedDprCap > 0) {
    fallback.dprCap = Math.round(recommendedDprCap * 100) / 100;
  }
  return fallback;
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
