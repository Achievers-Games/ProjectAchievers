import { SEASON, SEASON_TITLE_REWARD, type Season } from '#lib/season';
import { TITLES } from '#lib/titles';
import { db } from './db';

/** Un titre acquis reste disponible ; le joueur choisit lui-même de le porter. */
export async function grantSeasonTitles(
  players: readonly { id: string; points: number }[],
  season: Season = SEASON,
) {
  const data = players
    .filter(({ points }) => points >= season.tiers[0])
    .map(({ id: userId }) => ({ userId, title: SEASON_TITLE_REWARD }));
  return data.length ? db.userTitle.createMany({ data, skipDuplicates: true }) : { count: 0 };
}

export async function equipProfileTitle(userId: string, title: string) {
  if (
    title &&
    (!TITLES.some((known) => known === title) ||
      !(await db.userTitle.findUnique({
        where: { userId_title: { userId, title } },
      })))
  )
    return false;
  await db.user.update({ where: { id: userId }, data: { profileTitle: title || null } });
  return true;
}
