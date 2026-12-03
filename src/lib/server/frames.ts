import { COLLECTOR_CARDS } from '#lib/frames';
import { db } from './db';
import { allCollectors } from './queries';
import { seasonStats } from './queries/season';
import { SEASON } from '#lib/season';
import { grantSeasonRewards } from './season';

const GRANT_EVERY = 30 * 60_000;
let lastGrant = -Infinity;
let inFlight: Promise<void> | null = null;

/**
 * Les synchronisations de compte sont fréquentes, et le classement complet coûte cher :
 * le relire à chaque sync n'apporterait rien de plus qu'une fois par demi-heure.
 */
export async function grantFramesThrottled() {
  if (inFlight) return inFlight;
  if (Date.now() - lastGrant < GRANT_EVERY) return;
  inFlight = grantFrames()
    .then(() => {
      lastGrant = Date.now();
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Attribue les cadres mérités. Un cadre obtenu reste acquis, même après avoir quitté le podium. */
export async function grantFrames() {
  const [ranking, season] = await Promise.all([allCollectors(), seasonStats(SEASON)]);

  await db.userFrame.createMany({
    data: ranking.flatMap(({ id: userId, cards }, index) => [
      ...(index < 3 ? [{ userId, frame: `podium-${index + 1}` }] : []),
      ...(cards >= COLLECTOR_CARDS ? [{ userId, frame: 'collector' }] : []),
    ]),
    skipDuplicates: true,
  });
  await grantSeasonRewards(season.ranking, season.unlocked >= SEASON.goal);
}
