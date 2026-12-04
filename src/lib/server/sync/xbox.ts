import { db } from '../db';
import { env } from '../env';
import { logger } from '#lib/logger';
import { xboxConsole } from '#lib/collection';
import { rateLimit } from '../rate-limit';
import { syncGames } from './errors';
import {
  saveAchievements,
  saveProgress,
  saveRarities,
  upsertGame,
  fillConsoles,
  type AchievementInput,
} from './store';
import { hasAchievements, xboxImage } from './xbox-data';
import { fetchTitleRarities, fetchTitles, readTitle } from './xbox-reader';
import { syncXboxPlaytime } from './xbox-playtime';
import { connect } from './xbox-session';
import type { ProviderSync } from './types';

const log = logger('Xbox');
const PLAYTIME_EVERY = 6 * 60 * 60 * 1000;
/**
 * Les taux bougent lentement : un jeu n'est relu pour eux qu'une fois par jour, tous joueurs
 * confondus.
 */
const RARITIES_EVERY = 24 * 60 * 60 * 1000;
/** Jeux déjà en base sans taux, rattrapés à chaque synchronisation. */
const RARITY_CATCH_UP = 50;

/**
 * Le catalogue lu au contrat 2 n'a pas de taux : chaque succès reprend celui que la lecture du
 * jour vient de donner, sinon celui déjà enregistré, pour qu'une relecture ne l'efface pas.
 */
async function withRarities(
  gameId: string,
  achievements: AchievementInput[],
  fresh: Map<string, number> | undefined,
) {
  const rates = fresh?.size
    ? fresh
    : new Map(
        (
          await db.achievement.findMany({
            where: { gameId, globalRarity: { not: null } },
            select: { platformAchievementId: true, globalRarity: true },
          })
        ).map((row) => [row.platformAchievementId, row.globalRarity as number]),
      );
  return achievements.map((achievement) =>
    achievement.globalRarity == null && rates.has(achievement.platformAchievementId)
      ? { ...achievement, globalRarity: rates.get(achievement.platformAchievementId) }
      : achievement,
  );
}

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
  // Des totaux seulement, pour savoir si le service donne bien les taux.
  const rarity = { read: 0, rated: 0, rates: 0, failed: 0 };
  /** Les taux d'un jeu, au plus une fois par jour ; une panne ne bloque pas la synchronisation. */
  async function ratesOf(titleId: string) {
    if (!rateLimit(`xbox-rarete:${titleId}`, 1, RARITIES_EVERY)) return undefined;
    rarity.read += 1;
    try {
      const rates = await fetchTitleRarities(session, titleId);
      if (rates.size) rarity.rated += 1;
      rarity.rates += rates.size;
      return rates;
    } catch (cause) {
      if (!rarity.failed) log.warn('Taux Xbox indisponibles :', cause);
      rarity.failed += 1;
      return undefined;
    }
  }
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
      await saveAchievements(
        game.id,
        await withRarities(game.id, read.achievements, await ratesOf(title.titleId)),
      );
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

  // Les jeux sans nouveau succès ne sont pas relus : ceux qui n'ont pas encore de taux les
  // reçoivent ici, quelques-uns par synchronisation. Les jeux Xbox 360 (sans icône) n'en ont pas.
  const missing = await db.game.findMany({
    where: {
      platform: 'XBOX',
      platformGameId: { in: titles.map((title) => title.titleId) },
      achievements: { some: { globalRarity: null, iconUrl: { not: null } } },
    },
    select: { platformGameId: true },
  });
  const caught = new Map<string, Map<string, number>>();
  // Le plafond compte les essais : si le service ne donne aucun taux, la synchronisation ne
  // relit pas toute la bibliothèque pour rien. Tirés au hasard, les jeux qui n'en ont jamais
  // ne bloquent pas les autres.
  const tries = missing
    .map((game) => ({ game, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .slice(0, RARITY_CATCH_UP);
  for (const { game } of tries) {
    const rates = await ratesOf(game.platformGameId);
    if (rates?.size) caught.set(game.platformGameId, rates);
  }
  const changed = caught.size ? await saveRarities('XBOX', caught) : 0;
  if (rarity.read) {
    log.info(
      `Taux Xbox : ${rarity.read} jeux lus au contrat 4, ${rarity.rated} avec des taux ` +
        `(${rarity.rates} taux), ${changed} rattrapés, ${rarity.failed} échecs`,
    );
  }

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
