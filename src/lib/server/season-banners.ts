import { SEASON_BANNER_REWARD } from '#lib/season';
import { db } from './db';

/** Acquis définitivement par les contributeurs, profils privés compris ; aucun équipement forcé. */
export async function grantSeasonBanners(
  players: readonly { id: string; points: number }[],
  goalReached: boolean,
) {
  if (!goalReached) return { count: 0 };
  const data = players
    .filter(({ points }) => points > 0)
    .map(({ id: userId }) => ({ userId, banner: SEASON_BANNER_REWARD }));
  return data.length ? db.userBanner.createMany({ data, skipDuplicates: true }) : { count: 0 };
}
