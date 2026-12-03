import { psnConsole } from '#lib/collection';
import { logger } from '#lib/logger';
import { db } from '../db';
import { env } from '../env';
import { rateLimit } from '../rate-limit';
import { syncGames } from './errors';
import { fillConsoles, saveAchievements, saveProgress, upsertGame } from './store';
import { mapTrophy } from './psn-data';
import { allTitles, readPsnTitle } from './psn-reader';
import { syncPsnPlaytime } from './psn-playtime';
import type { ProviderSync } from './types';

export { mapTrophy, noteLaunch, assertPsnResponse } from './psn-data';
export { fetchPsnTexts } from './psn-reader';

const log = logger('PlayStation');
const PLAYTIME_EVERY = 6 * 60 * 60 * 1000;

export const syncPsn: ProviderSync = async ({ userId, account, report, onUnlocked, yieldSlot }) => {
  const accountId = account.providerUserId;

  const titles = await allTitles(accountId);

  const previous = await db.userGame.findMany({
    where: { userId, game: { platform: 'PSN' } },
    select: {
      unlockedCount: true,
      game: { select: { platformGameId: true, achievementGroupsSyncedAt: true } },
    },
  });
  const known = new Map(previous.map((p) => [p.game.platformGameId, p]));
  await fillConsoles(
    'PSN',
    new Map(titles.map((t) => [t.npCommunicationId, psnConsole(t.trophyTitlePlatform)])),
  );

  let achievements = 0;
  let reread = false;

  const games = await syncGames(
    titles,
    {
      platform: 'PSN',
      concurrency: env().SYNC_GAME_CONCURRENCY,
      name: (t) => t.trophyTitleName,
      report,
      yieldSlot,
    },
    async (title) => {
      // PSN donne le total obtenu par jeu : inutile de relire un jeu sans nouveauté.
      const earned = Object.values(title.earnedTrophies).reduce((sum, n) => sum + n, 0);
      const saved = known.get(title.npCommunicationId);
      if (
        saved &&
        saved.unlockedCount === earned &&
        (!title.hasTrophyGroups || saved.game.achievementGroupsSyncedAt)
      )
        return;
      reread = true;

      const game = await upsertGame({
        platform: 'PSN',
        platformGameId: title.npCommunicationId,
        name: title.trophyTitleName,
        coverUrl: title.trophyTitleIconUrl,
        headerUrl: title.trophyTitleIconUrl,
        console: psnConsole(title.trophyTitlePlatform),
      });

      const { catalog, progress, groups } = await readPsnTitle(accountId, title);
      const rates = new Map(progress.trophies.map((t) => [t.trophyId, t.trophyEarnedRate]));
      await saveAchievements(
        game.id,
        catalog.trophies.map((t) => ({
          ...mapTrophy({ ...t, trophyEarnedRate: rates.get(t.trophyId) }),
          groupId: t.trophyGroupId,
          groupName: t.trophyGroupId ? groups?.get(t.trophyGroupId) : undefined,
        })),
      );
      if (
        groups?.size &&
        catalog.trophies.every((t) => t.trophyGroupId && groups.has(t.trophyGroupId))
      ) {
        await db.game.update({
          where: { id: game.id },
          data: { achievementGroupsSyncedAt: new Date() },
        });
      }

      const unlocks = progress.trophies
        .filter((t) => t.earned && t.earnedDateTime)
        .map((t) => ({
          platformAchievementId: String(t.trophyId),
          unlockedAt: new Date(t.earnedDateTime as string),
        }));
      // Sony rend tous les trophées du jeu, obtenus ou non : la liste est complète.
      const { gained } = await saveProgress(
        userId,
        game.id,
        unlocks,
        { lastPlayedAt: new Date(title.lastUpdatedDateTime) },
        { complete: true },
      );
      achievements += gained;
      if (gained > 0) onUnlocked(game, gained);
    },
  );

  // Après une partie (un trophée de plus), ou au plus toutes les six heures : relire le temps de
  // chaque jeu à chaque visite coûtait une trentaine d'appels à Sony pour rien.
  if (reread || rateLimit(`psn-temps:${userId}`, 1, PLAYTIME_EVERY)) {
    await syncPsnPlaytime(userId, accountId, titles).catch((cause) => {
      log.warn('Temps de jeu PSN indisponible :', cause);
    });
  }
  return { games, achievements };
};
