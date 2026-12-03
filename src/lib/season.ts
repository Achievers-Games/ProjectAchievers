export interface Season {
  startsAt: Date;
  endsAt: Date;
  /** Succès à achever tous ensemble. */
  goal: number;
  tiers: readonly [number, number, number];
  /** Écartent les rafales d'un même jeu : outils, synchronisations ou jeux à succès automatiques. */
  burstPerSecond: number;
  burstPerMinute: number;
  /** Bonus d'un jeu terminé à 100 % pendant la saison. */
  completionBonus: number;
}

/** Points d'un succès selon la part des joueurs qui l'ont obtenu. */
export const RARITY_POINTS = { common: 5, uncommon: 10, rare: 25, epic: 50 } as const;

export const SEASON: Season = {
  startsAt: new Date('2026-12-01T00:00:00Z'),
  endsAt: new Date('2026-12-29T00:00:00Z'),
  goal: 5_000,
  tiers: [100, 500, 2_000],
  burstPerSecond: 20,
  burstPerMinute: 60,
  completionBonus: 500,
};

/** Cadres permanents de Finish Them, aux deuxième et troisième paliers. */
export const SEASON_FRAME_REWARDS = [
  { tier: 2, frame: 'scorpion-static' },
  { tier: 3, frame: 'scorpion' },
] as const;

export const SEASON_BANNER_REWARD = 'finish-them-arena';
export const SEASON_TITLE_REWARD = 'first-blood';
export const SEASON_ANNOUNCEMENT_ID = 'finish-them-2026-12';

export function seasonFramesFor(points: number, season: Season = SEASON) {
  return SEASON_FRAME_REWARDS.filter((reward) => points >= season.tiers[reward.tier - 1]).map(
    (reward) => reward.frame,
  );
}

export type SeasonState = 'soon' | 'running' | 'ended';

export function seasonState(season: Season, now = Date.now()): SeasonState {
  if (now < season.startsAt.getTime()) return 'soon';
  return now < season.endsAt.getTime() ? 'running' : 'ended';
}
