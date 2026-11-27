export const BASE_ELO = 1200;
export const PLACEMENT_MATCHES = 10;
export const MIN_ELO = 100;

/**
 * Standard logistic expected score for two ratings.
 */
export function expectedScore(ratingA, ratingB) {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

export function kFactor(matchesPlayed, placementsLeft) {
  if (placementsLeft > 0) return 48;
  if (matchesPlayed < 30) return 40;
  if (matchesPlayed < 60) return 32;
  return 24;
}

/**
 * Team ELO: each player is measured against the opposing team's average.
 * A decisive scoreline nudges the swing up to +30%.
 */
export function computeTeamDeltas(teamA, teamB, winner, scoreA, scoreB) {
  const avg = (team) =>
    team.reduce((sum, player) => sum + player.elo, 0) / Math.max(1, team.length);
  const avgA = avg(teamA);
  const avgB = avg(teamB);
  const margin = 1 + Math.min(0.3, Math.abs(scoreA - scoreB) * 0.05);

  const rows = [];
  const score = (team, opponentAvg, won) => {
    for (const player of team) {
      const expected = expectedScore(player.elo, opponentAvg);
      const k = kFactor(player.matches, player.placementsLeft);
      let delta = k * ((won ? 1 : 0) - expected) * margin;
      delta = Math.round(Math.max(-45, Math.min(45, delta)));
      if (won && delta < 1) delta = 1;
      if (!won && delta > -1) delta = -1;
      rows.push({ userId: player.userId, delta, before: player.elo, after: Math.max(MIN_ELO, player.elo + delta) });
    }
  };

  score(teamA, avgB, winner === 'A');
  score(teamB, avgA, winner === 'B');
  return rows;
}

/**
 * Seasonal soft reset: pull everyone 35% of the way back toward the base rating.
 */
export function softReset(elo) {
  return Math.round(BASE_ELO + (elo - BASE_ELO) * 0.7);
}

export function nextStreak(streak, won) {
  if (won) return streak >= 0 ? streak + 1 : 1;
  return streak <= 0 ? streak - 1 : -1;
}
