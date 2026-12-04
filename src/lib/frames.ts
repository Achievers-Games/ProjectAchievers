import { m } from '#lib/paraglide/messages';
import { SEASON, SEASON_FRAME_REWARDS } from '#lib/season';

/** Du plus simple au plus prestigieux. L'identifiant sert aussi de classe visuelle. */
export const FRAMES = [
  'collector',
  'clan-1',
  'clan-2',
  'clan-3',
  'podium-3',
  'podium-2',
  'podium-1',
  'scorpion-static',
  'scorpion',
] as const;

type Frame = (typeof FRAMES)[number];

export const isFrame = (value: unknown): value is Frame => FRAMES.includes(value as Frame);

export const COLLECTOR_CARDS = 10;

/** Les cadres de clan, gagnés avec 5, 15 puis 30 succès de clan. */
export const CLAN_FRAMES = [
  { frame: 'clan-1', unlocks: 5 },
  { frame: 'clan-2', unlocks: 15 },
  { frame: 'clan-3', unlocks: 30 },
] as const satisfies readonly { frame: Frame; unlocks: number }[];

/** Le plus beau cadre que tant de succès de clan permettent. */
export const clanFrameFor = (unlocks: number) =>
  CLAN_FRAMES.findLast((step) => unlocks >= step.unlocks)?.frame ?? null;

/** Les cadres de clan déjà gagnés, du plus simple au plus beau. */
export const clanFramesFor = (unlocks: number) =>
  CLAN_FRAMES.filter((step) => unlocks >= step.unlocks).map((step) => step.frame);

/**
 * Le cadre que porte l'emblème : celui choisi par le chef s'il est gagné, aucun s'il l'a retiré,
 * sinon le plus beau gagné.
 */
export function clanFrameShown(choice: string | null, unlocks: number) {
  if (choice === 'none') return null;
  const earned: readonly string[] = clanFramesFor(unlocks);
  return choice && earned.includes(choice) ? choice : clanFrameFor(unlocks);
}

export function frameLabel(frame: Frame) {
  if (frame === 'scorpion-static') return m.frame_finish_them_static();
  if (frame === 'scorpion') return m.frame_finish_them_animated();
  if (frame === 'collector') return m.frame_collector();
  if (frame === 'clan-1') return m.frame_clan_1();
  if (frame === 'clan-2') return m.frame_clan_2();
  if (frame === 'clan-3') return m.frame_clan_3();
  return m.ranking_place({ place: Number(frame.slice(-1)) });
}

export function frameHint(frame: Frame) {
  const season = SEASON_FRAME_REWARDS.find((reward) => reward.frame === frame);
  if (season) return m.frame_season_how({ count: SEASON.tiers[season.tier - 1] });
  const clan = CLAN_FRAMES.find((step) => step.frame === frame);
  if (clan) return m.frame_clan_how({ count: clan.unlocks });
  return frame === 'collector' ? m.frame_collector_how() : m.frame_podium_how();
}
