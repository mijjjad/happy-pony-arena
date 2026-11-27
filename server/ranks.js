export const TIERS = [
  { key: 'bronze', name: 'Bronze', min: 0, max: 999, color: '#b07a4a', ink: '#2a1a10' },
  { key: 'silver', name: 'Silver', min: 1000, max: 1149, color: '#b9c4d0', ink: '#161a1f' },
  { key: 'gold', name: 'Gold', min: 1150, max: 1299, color: '#f2c14a', ink: '#241a06' },
  { key: 'platinum', name: 'Platinum', min: 1300, max: 1449, color: '#5fe0cd', ink: '#062420' },
  { key: 'diamond', name: 'Diamond', min: 1450, max: 1599, color: '#6cb6ff', ink: '#061a2c' },
  { key: 'master', name: 'Master', min: 1600, max: 1799, color: '#b07cff', ink: '#190b28' },
  { key: 'legend', name: 'Legend', min: 1800, max: null, color: '#ff5d3a', ink: '#2a0d06' }
];

export function tierForElo(elo) {
  const value = Number(elo) || 0;
  return TIERS.find((tier) => value >= tier.min && (tier.max === null || value <= tier.max)) || TIERS[0];
}

export function tierSummary(elo) {
  const value = Number(elo) || 0;
  const tier = tierForElo(value);
  const index = TIERS.indexOf(tier);
  const next = TIERS[index + 1] || null;
  const span = tier.max === null ? 1 : tier.max - tier.min + 1;
  const progress = tier.max === null ? 1 : Math.max(0, Math.min(1, (value - tier.min) / span));
  return {
    key: tier.key,
    name: tier.name,
    color: tier.color,
    min: tier.min,
    max: tier.max,
    progress,
    toNext: next ? Math.max(0, tier.max + 1 - value) : 0,
    nextName: next ? next.name : null
  };
}
