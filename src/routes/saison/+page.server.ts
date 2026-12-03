import { SEASON, seasonState } from '#lib/season';
import { listGames } from '#lib/server/queries';
import { rewardedSeasonStats, seasonParticipant, publicSeasonRanking } from '#lib/server/season';
import type { PageServerLoad } from './$types';

const WAITING_GAMES = 4;

export const load: PageServerLoad = async ({ locals, depends }) => {
  depends('app:sync');
  const userId = locals.user?.id;
  const [stats, library] = await Promise.all([
    // Le même classement pour tous, et un calcul lourd : une seule lecture par fenêtre de cache.
    // Une synchronisation terminée le vide, donc les points du joueur suivent ses succès.
    rewardedSeasonStats(),
    userId
      ? listGames(
          {
            sort: 'progression',
            page: 1,
            ownerId: userId,
            status: 'saison',
            showAdult: locals.user?.showAdult,
          },
          userId,
        )
      : null,
  ]);
  const own = seasonParticipant(stats, userId);

  return {
    state: seasonState(SEASON),
    startsAt: SEASON.startsAt,
    endsAt: SEASON.endsAt,
    goal: SEASON.goal,
    tiers: SEASON.tiers,
    completionBonus: SEASON.completionBonus,
    unlocked: stats.unlocked,
    // Le détail du calcul reste côté serveur : personne n'est désigné publiquement.
    ranking: publicSeasonRanking(stats),
    points: own?.points ?? 0,
    ignored: own?.ignored ?? 0,
    waiting: library?.games.slice(0, WAITING_GAMES) ?? [],
  };
};
