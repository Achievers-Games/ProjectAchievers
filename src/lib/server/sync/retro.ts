import { db } from '../db';
import { env } from '../env';
import { RETRO_MEDIA } from '../providers/retro';
import { syncGames } from './errors';
import { saveAchievements, saveProgress, upsertGame } from './store';
import { mapRetroAchievement, retroUnlocks } from './retro-data';
import { fetchGames, fetchGame } from './retro-reader';
import type { ProviderSync } from './types';

export { mapRetroAchievement, retroUnlocks } from './retro-data';

/** « Events » et « Hubs » du site RetroAchievements : ce ne sont pas des jeux. */
const VIRTUAL_CONSOLES = new Set([100, 101]);

export const syncRetro: ProviderSync = async ({
  userId,
  account,
  report,
  onUnlocked,
  yieldSlot,
}) => {
  const ulid = account.providerUserId;
  const list = (await fetchGames(ulid)).filter(
    (game) => game.MaxPossible > 0 && !VIRTUAL_CONSOLES.has(game.ConsoleID ?? 0),
  );

  const previous = await db.userGame.findMany({
    where: { userId, game: { platform: 'RETRO' } },
    select: {
      unlockedCount: true,
      game: { select: { platformGameId: true, totalAchievements: true } },
    },
  });
  const known = new Map(previous.map((row) => [row.game.platformGameId, row]));

  let achievements = 0;

  const games = await syncGames(
    list,
    {
      platform: 'RetroAchievements',
      concurrency: env().SYNC_GAME_CONCURRENCY,
      name: (g) => g.Title,
      report,
      yieldSlot,
    },
    async (summary) => {
      const gameId = String(summary.GameID);
      // Relire aussi les catalogues agrandis, même sans nouveau déblocage hardcore.
      const saved = known.get(gameId);
      if (
        saved?.unlockedCount === summary.NumAwardedHardcore &&
        saved.game.totalAchievements === summary.MaxPossible
      )
        return;

      const detail = await fetchGame(ulid, summary.GameID);
      const catalog = Object.values(detail.Achievements ?? {});
      if (catalog.length < summary.MaxPossible) {
        throw new Error('RetroAchievements : catalogue de succès incomplet');
      }
      const image = detail.ImageTitle ?? detail.ImageIcon ?? summary.ImageIcon;
      const game = await upsertGame({
        platform: 'RETRO',
        platformGameId: gameId,
        name: summary.Title,
        coverUrl: image ? `${RETRO_MEDIA}${image}` : null,
        headerUrl: image ? `${RETRO_MEDIA}${image}` : null,
      });

      const players = detail.NumDistinctPlayersHardcore ?? 0;
      await saveAchievements(
        game.id,
        catalog.map((achievement) => mapRetroAchievement(achievement, players)),
      );

      const played = summary.MostRecentAwardedDate;
      // Le détail du jeu liste tous ses succès, avec la date hardcore de ceux obtenus.
      const { gained } = await saveProgress(
        userId,
        game.id,
        retroUnlocks(catalog),
        { lastPlayedAt: played ? new Date(played) : null },
        { complete: true },
      );
      achievements += gained;
      if (gained > 0) onUnlocked(game, gained);
    },
  );

  return { games, achievements };
};
