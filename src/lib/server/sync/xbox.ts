import { db } from '../db';
import { env } from '../env';
import { logger } from '#lib/logger';
import { xboxConsole } from '#lib/collection';
import { rateLimit } from '../rate-limit';
import { syncGames } from './errors';
import { saveAchievements, saveProgress, upsertGame, fillConsoles } from './store';
import { hasAchievements, xboxImage } from './xbox-data';
import { fetchTitles, readTitle } from './xbox-reader';
import { syncXboxPlaytime } from './xbox-playtime';
import { connect } from './xbox-session';
import type { ProviderSync } from './types';

export {
  mapXboxAchievement,
  mapXbox360Achievement,
  xboxUnlocks,
  hasAchievements,
  xboxImage,
  xboxMinutes,
} from './xbox-data';

const log = logger('Xbox');
const PLAYTIME_EVERY = 6 * 60 * 60 * 1000;

export const syncXbox: ProviderSync = async ({
  userId,
  account,
  report,
  onUnlocked,
  yieldSlot,
}) => {
  const session = await connect(account);
  const history = await fetchTitles(session);
  const titles = history.filter(hasAchievements);

  const previous = await db.userGame.findMany({
    where: { userId, game: { platform: 'XBOX' } },
    select: {
      unlockedCount: true,
      lastPlayedAt: true,
      game: { select: { id: true, platformGameId: true } },
    },
  });
  const known = new Map(previous.map((p) => [p.game.platformGameId, p]));
  await fillConsoles('XBOX', new Map(titles.map((t) => [t.titleId, xboxConsole(t.devices)])));

  let achievements = 0;
  const states = new Map<string, number>();

  const games = await syncGames(
    titles,
    {
      platform: 'Xbox',
      concurrency: env().SYNC_GAME_CONCURRENCY,
      name: (t) => t.name,
      report,
      yieldSlot,
    },
    async (title) => {
      const played = title.titleHistory?.lastTimePlayed;
      const lastPlayed = played ? new Date(played) : null;
      const row = known.get(title.titleId);
      if (row?.unlockedCount === title.achievement?.currentAchievements) {
        // Joué sans nouveau succès : seule la date du dernier lancement avance.
        if (row && lastPlayed && lastPlayed.getTime() !== row.lastPlayedAt?.getTime())
          await db.userGame.updateMany({
            where: { userId, gameId: row.game.id },
            data: { lastPlayedAt: lastPlayed },
          });
        return;
      }

      const game = await upsertGame({
        platform: 'XBOX',
        platformGameId: title.titleId,
        name: title.name,
        coverUrl: xboxImage(title.displayImage),
        headerUrl: xboxImage(title.displayImage),
        console: xboxConsole(title.devices),
      });

      const read = await readTitle(session, title.titleId, lastPlayed ?? new Date());
      await saveAchievements(game.id, read.achievements);
      for (const state of read.states) states.set(state, (states.get(state) ?? 0) + 1);

      const { gained } = await saveProgress(
        userId,
        game.id,
        read.unlocks,
        { lastPlayedAt: lastPlayed },
        { complete: true },
      );
      achievements += gained;
      if (gained > 0) onUnlocked(game, gained);
    },
  );

  // Après une partie (un succès de plus), ou au plus toutes les six heures, comme pour PSN.
  if (achievements > 0 || rateLimit(`xbox-temps:${userId}`, 1, PLAYTIME_EVERY)) {
    await syncXboxPlaytime(userId, session, titles).catch((cause) => {
      log.warn('Temps de jeu Xbox indisponible :', cause);
    });
  }

  // Des totaux seulement : assez pour comprendre un import vide, sans donnée du joueur.
  log.info(
    `Xbox : ${history.length} titres, ${titles.length} avec succès, états`,
    Object.fromEntries(states),
  );
  return { games, achievements };
};
