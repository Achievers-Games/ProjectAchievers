import { SEASON, seasonState, type Season } from '#lib/season';
import { HEAVY_MIN_AGE, HEAVY_TTL, publicCache } from './public-cache';
import { seasonStats, type SeasonStats } from './queries/season';
import { grantSeasonFrames } from './season-frames';
import { grantSeasonBanners } from './season-banners';
import { grantSeasonTitles } from './titles';
import type { SeasonFacts } from './site-rules';

/** Une lecture commune aux pages et aux succès ; les synchronisations invalident ce cache. */
export const currentSeasonStats = () =>
  publicCache.read('season', () => seasonStats(SEASON), HEAVY_TTL, HEAVY_MIN_AGE);

export const seasonParticipant = (stats: SeasonStats, userId: string | undefined) =>
  stats.ranking.find((row) => row.id === userId);

/** Le classement envoyé au navigateur ne contient ni profils privés ni détails d'audit. */
export const publicSeasonRanking = (stats: SeasonStats) =>
  stats.ranking
    .filter((row) => row.isPublic && row.points > 0)
    .slice(0, 10)
    .map(({ id: _id, ignored: _ignored, isPublic: _isPublic, ...row }) => row);

export function seasonFactsFrom(
  stats: SeasonStats,
  userId: string,
  season: Season = SEASON,
  now = Date.now(),
): SeasonFacts | null {
  const state = seasonState(season, now);
  if (state === 'soon') return null;
  const rank = stats.ranking.filter((row) => row.isPublic).findIndex((row) => row.id === userId);
  return {
    startsAt: season.startsAt.getTime(),
    endsAt: season.endsAt.getTime(),
    tiers: season.tiers,
    points: seasonParticipant(stats, userId)?.points ?? 0,
    rank: rank < 0 ? null : rank + 1,
    ended: state === 'ended',
    goalReached: stats.unlocked >= season.goal,
  };
}

export async function seasonFacts(userId: string, now: number): Promise<SeasonFacts | null> {
  if (seasonState(SEASON, now) === 'soon') return null;
  return seasonFactsFrom(await currentSeasonStats(), userId, SEASON, now);
}

/** Tous les gains restent acquis ; cette attribution ne modifie aucun équipement. */
export async function grantSeasonRewards(
  players: readonly { id: string; points: number }[],
  goalReached: boolean,
) {
  const [frames, titles, banners] = await Promise.all([
    grantSeasonFrames(players),
    grantSeasonTitles(players),
    grantSeasonBanners(players, goalReached),
  ]);
  return { frames: frames.count, titles: titles.count, banners: banners.count };
}

const settlements = new WeakMap<SeasonStats, Promise<unknown>>();

/**
 * Les routes qui affichent les gains attendent leur attribution. Un même instantané de classement
 * ne provoque qu'une attribution, y compris pendant des requêtes simultanées ; un échec se retente.
 */
export async function rewardedSeasonStats() {
  const stats = await currentSeasonStats();
  let pending = settlements.get(stats);
  if (!pending) {
    pending = grantSeasonRewards(stats.ranking, stats.unlocked >= SEASON.goal);
    settlements.set(stats, pending);
    const attempt = pending;
    void attempt.catch(() => {
      if (settlements.get(stats) === attempt) settlements.delete(stats);
    });
  }
  await pending;
  return stats;
}
