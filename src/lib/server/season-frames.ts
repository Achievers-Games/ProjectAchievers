import { seasonFramesFor, SEASON, type Season } from '#lib/season';
import { db } from './db';

/** Accorde les cadres sans changer le cadre équipé ; ils restent acquis après la saison. */
export async function grantSeasonFrames(
  players: readonly { id: string; points: number }[],
  season: Season = SEASON,
) {
  const data = players.flatMap(({ id: userId, points }) =>
    seasonFramesFor(points, season).map((frame) => ({ userId, frame })),
  );
  if (!data.length) return { count: 0 };
  return db.userFrame.createMany({ data, skipDuplicates: true });
}
