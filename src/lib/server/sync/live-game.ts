import { logger } from '#lib/logger';
import { db } from '../db';
import { invalidatePublicCache } from '../public-cache';
import {
  rareCards,
  syncUser,
  announceUnlock,
  announceCards,
  MAX_POPS,
  MAX_REWARDS,
} from './announcements';
import { publishChat, publishSync } from './events';
import { fetchTopGame, fetchUnlocks, type TopGame } from './steam-http';
import { matchTopAchievements } from './steam-match';
import { REMOVAL_CONFIRM, saveProgress } from './store';

const log = logger('Synchronisation');

/**
 * Relit un seul jeu, celui que le joueur a ouvert : les succès arrivent sur sa page en direct.
 * Le décompte Steam déclenche la lecture. Les succès sont enregistrés avec la date du fournisseur.
 * `top` évite de redemander à Steam ce que le rattrapage vient de lire.
 */
export async function runLiveGame(
  userId: string,
  steamId: string,
  appId: string,
  playtimeMinutes?: number,
  prefetched?: TopGame,
) {
  const owned = await db.userGame.findFirst({
    where: { userId, game: { platform: 'STEAM', platformGameId: appId } },
    select: { reportedUnlockedCount: true, removalSeenAt: true, hidden: true, game: true },
  });
  // `null` : le jeu n'est pas encore au profil, le suivi en direct le fait importer.
  if (!owned) return null;

  const top =
    prefetched ??
    (await fetchTopGame(steamId, Number(appId)).catch((cause: unknown) => {
      log.error('Succès en direct Steam :', cause);
      return null;
    }));
  // Un jeu sans succès (Honkai Impact 3rd) : GetPlayerAchievements n'aurait rien à dire.
  if (!owned.game.totalAchievements && !top?.total) {
    if (playtimeMinutes !== undefined)
      await db.userGame.updateMany({
        where: { userId, gameId: owned.game.id },
        data: { playtimeMinutes },
      });
    return 0;
  }
  // Rien de plus chez Steam que dans la base : un seul appel, et rien d'autre à faire.
  const confirmRemoval =
    owned.removalSeenAt && Date.now() - owned.removalSeenAt.getTime() >= REMOVAL_CONFIRM;
  if (top && top.achievements.length === owned.reportedUnlockedCount && !confirmRemoval) {
    // Le temps de jeu a bougé sans nouveau succès : on le retient, sinon la relecture des jeux
    // récents redemanderait ce jeu à chaque passage.
    await db.userGame.updateMany({
      where: { userId, gameId: owned.game.id },
      data: {
        ...(playtimeMinutes !== undefined && { playtimeMinutes }),
        achievementsCheckedAt: new Date(),
      },
    });
    return 0;
  }

  const unlocks = await fetchUnlocks(steamId, Number(appId));
  if (top && top.achievements.length > unlocks.length) {
    await matchTopAchievements(owned.game.id, top.achievements);
  }
  const before = await rareCards(userId);
  const { gained, fresh } = await saveProgress(
    userId,
    owned.game.id,
    unlocks,
    {
      ...(playtimeMinutes !== undefined && { playtimeMinutes }),
      achievementsCheckedAt: new Date(),
    },
    { steamId, complete: true },
  );
  if (gained === 0) return 0;
  invalidatePublicCache();

  const achievements = fresh.slice(0, MAX_POPS).map(({ id, name, iconUrl, globalRarity }) => ({
    id,
    title: name,
    icon: iconUrl,
    rarity: globalRarity,
    game: owned.game.name,
    slug: owned.game.slug,
  }));
  if (achievements.length) publishChat(userId, { type: 'unlocks', achievements });

  const user = await syncUser(userId);
  if (!owned.hidden) announceUnlock(user, userId, owned.game, gained);
  const rewards = await announceCards(user, userId, before);
  publishSync(userId, {
    provider: 'STEAM',
    status: 'COMPLETED',
    processed: 1,
    total: 1,
    achievements: gained,
    // Le joueur a la page ouverte : chaque succès s'y fête tout de suite, sans rechargement.
    unlocks: achievements,
    quiet: true,
    rewards: rewards.slice(0, MAX_REWARDS),
    moreRewards: Math.max(0, rewards.length - MAX_REWARDS),
  });
  return gained;
}
