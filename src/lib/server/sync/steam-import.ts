import { logger } from '#lib/logger';
import { db } from '../db';
import { env } from '../env';
import { applyAccountLook, identityLook } from '../accounts';
import { catchUpShards } from '../shards';
import { fetchPlayingGames, fetchSteamIdentity } from '../providers/steam';
import { SyncError, syncGames } from './errors';
import { saveProgress } from './store';
import { matchTopAchievements } from './steam-match';
import { fetchOwnedGames, fetchTopAchievements, fetchUnlocks, type OwnedGame } from './steam-http';
import { steamCatalogGame, addSteamGame } from './steam-catalog';
import { SCHEMA_MAX_AGE } from './steam-schema';
import { unchangedSince, steamPlayedAt } from './steam-progress';
import type { ProviderSync } from './types';

const log = logger('Steam');

const ACHIEVEMENT_RECHECK = 24 * 60 * 60 * 1000;
const concurrency = () => env().STEAM_CONCURRENCY;

/** Lit un jeu et les succès du joueur. Sans réponse pour un jeu emprunté, le jeu est laissé. */
async function syncSteamGame(
  userId: string,
  steamId: string,
  source: OwnedGame,
  shared: boolean,
  refreshSchema = false,
  lastPlayedAt?: Date,
) {
  const game = await steamCatalogGame(source, refreshSchema);

  const unlocks = await fetchUnlocks(steamId, source.appid).catch((error: unknown) => {
    if (shared && error instanceof SyncError) return null;
    throw error;
  });
  if (!unlocks) return { game, gained: 0 };

  const { gained } = await saveProgress(
    userId,
    game.id,
    unlocks,
    // La bibliothèque d'un autre ne dit rien du temps passé par ce joueur.
    {
      achievementsCheckedAt: new Date(),
      ...(shared
        ? { playtimeMinutes: source.playtime_forever }
        : {
            playtimeMinutes: source.playtime_forever ?? 0,
            offlinePlaytimeMinutes: source.playtime_disconnected ?? 0,
            lastPlayedAt,
          }),
    },
    // GetPlayerAchievements rend tous les succès du joueur sur ce jeu.
    { complete: true, steamId },
  );
  return { game, gained };
}

/**
 * Steam ne dit pas qu'un joueur garde son temps de jeu privé : il renvoie simplement zéro
 * partout. Une bibliothèque entière à zéro, chez quelqu'un qui y a pourtant des succès, ne peut
 * être que ce réglage : sa page de compte l'invite alors à le rendre public. Les temps déjà
 * enregistrés ne sont pas les siens : ils sont effacés.
 */
async function notePlaytimePrivacy(
  userId: string,
  account: { id: string; playtimeHidden: boolean },
  games: OwnedGame[],
) {
  const silent = games.length > 0 && games.every((game) => !game.playtime_forever);
  const hidden =
    silent &&
    (await db.userAchievement.count({
      where: { userId, achievement: { game: { platform: 'STEAM' } } },
      take: 1,
    })) > 0;
  if (hidden) {
    await db.userGame.updateMany({
      where: { userId, playtimeMinutes: { gt: 0 }, game: { platform: 'STEAM' } },
      data: { playtimeMinutes: 0, offlinePlaytimeMinutes: 0 },
    });
  }
  if (hidden !== account.playtimeHidden) {
    await db.linkedAccount.update({ where: { id: account.id }, data: { playtimeHidden: hidden } });
    // Redevenu public : ce qui a été obtenu pendant ce temps rapporte enfin ses éclats.
    if (!hidden) {
      await catchUpShards(userId).catch((cause: unknown) =>
        log.error('Rattrapage des éclats', cause),
      );
    }
  }
}

export const syncSteam: ProviderSync = async ({
  userId,
  account,
  report,
  onUnlocked,
  yieldSlot,
}) => {
  const steamId = account.providerUserId;
  const everything = await fetchOwnedGames(steamId);
  // Seuls les jeux qui ont des statistiques ont des succès à lire. Les autres entrent quand
  // même au profil, pour leur seul temps de jeu (Honkai Impact 3rd).
  const owned = everything.filter((g) => g.has_community_visible_stats);
  const library = new Set(everything.map((game) => game.appid));
  const activeAppId = (await fetchPlayingGames([steamId]).catch(() => null))?.get(steamId);
  const previous = await db.userGame.findMany({
    where: { userId, game: { platform: 'STEAM' } },
    select: {
      unlockedCount: true,
      reportedUnlockedCount: true,
      lastPlayedAt: true,
      playtimeMinutes: true,
      offlinePlaytimeMinutes: true,
      achievementsCheckedAt: true,
      game: {
        select: {
          id: true,
          name: true,
          platformGameId: true,
          totalAchievements: true,
          schemaSyncedAt: true,
        },
      },
    },
  });
  const knownProgress = new Map(previous.map((row) => [row.game.platformGameId, row]));

  // La bibliothèque fait foi : jeux possédés, partagés en famille, gratuits lancés. Steam ne
  // cache des jeux qu'à un joueur dont le temps de jeu est privé (ses jeux gratuits) : le site le
  // lui dit sur sa page de compte, et ne suit plus ce que Steam ne liste pas.
  const items = everything;

  // Une méthode non documentée peut disparaître : sans elle, la règle des 24 heures reprend.
  // Elle décrit chaque succès obtenu : de quoi apprendre leur position, qui servira à les
  // reconnaître en direct, et compléter les descriptions cachées.
  const counts = await fetchTopAchievements(
    steamId,
    owned.map((game) => game.appid),
    async (appId, top) => {
      const gameId = knownProgress.get(String(appId))?.game.id;
      if (!gameId || !top.achievements.length) return;
      await matchTopAchievements(gameId, top.achievements).catch((cause) =>
        log.error('Positions des succès Steam :', cause),
      );
    },
  ).catch((cause) => {
    log.error('Décomptes Steam :', cause);
    return null;
  });

  // Les jeux jamais vus sans aucun succès : s'ils sont au catalogue, rien n'est à lire chez Steam.
  const fresh = items.filter(
    (game) => !knownProgress.has(String(game.appid)) && counts?.get(game.appid)?.unlocked === 0,
  );
  const catalog = fresh.length
    ? await db.game.findMany({
        where: {
          platform: 'STEAM',
          platformGameId: { in: fresh.map((game) => String(game.appid)) },
          schemaSyncedAt: { gte: new Date(Date.now() - SCHEMA_MAX_AGE) },
        },
        select: { id: true, platformGameId: true },
      })
    : [];
  const inCatalog = new Map(catalog.map((game) => [game.platformGameId, game.id]));

  let achievements = 0;
  const verified = new Set<string>();
  const importGame = async (ownedGame: OwnedGame) => {
    const appId = String(ownedGame.appid);
    const borrowed = !library.has(ownedGame.appid);
    const playedAt = ownedGame.rtime_last_played
      ? new Date(ownedGame.rtime_last_played * 1000)
      : null;
    const minutes = ownedGame.playtime_forever ?? 0;
    const known = knownProgress.get(appId);
    const count = counts?.get(ownedGame.appid);
    const playing = appId === activeAppId;
    // Ce que la ligne retient du dernier lancement : maintenant si le jeu tourne.
    const lastPlayed = borrowed
      ? undefined
      : playing
        ? new Date()
        : steamPlayedAt(ownedGame, known?.playtimeMinutes);

    if (!ownedGame.has_community_visible_stats) {
      // Aucun succès à lire : seul le temps de jeu entre, ou bouge.
      if (!known) {
        await addSteamGame(userId, ownedGame, true);
      } else if (!unchangedSince(known, playedAt ?? known.lastPlayedAt, minutes)) {
        await db.userGame.update({
          where: { userId_gameId: { userId, gameId: known.game.id } },
          data: {
            playtimeMinutes: minutes,
            offlinePlaytimeMinutes: ownedGame.playtime_disconnected ?? 0,
            lastPlayedAt: lastPlayed,
          },
        });
      }
      return;
    }

    let refreshSchema = false;
    if (!playing && known && count) {
      // Steam vient de dire combien de succès le joueur a sur ce jeu : s'il n'y en a pas un de
      // plus, il n'y a rien à lire. Seul le temps de jeu peut avoir bougé.
      refreshSchema =
        count.total !== known.game.totalAchievements &&
        Date.now() - (known.game.schemaSyncedAt?.getTime() ?? 0) > ACHIEVEMENT_RECHECK;
      if (count.unlocked === known.reportedUnlockedCount && !refreshSchema) {
        const played = borrowed ? ownedGame.playtime_forever : minutes;
        // Le temps hors ligne se retient aussi : sans lui, le contrôle anti-triche ne voit que le
        // temps connecté d'un jeu dont rien d'autre n'a bougé.
        const offline = borrowed ? undefined : (ownedGame.playtime_disconnected ?? 0);
        if (
          (played !== undefined && played !== known.playtimeMinutes) ||
          (offline !== undefined && offline !== known.offlinePlaytimeMinutes)
        ) {
          await db.userGame.update({
            where: { userId_gameId: { userId, gameId: known.game.id } },
            data: {
              ...(played !== undefined && { playtimeMinutes: played }),
              ...(offline !== undefined && { offlinePlaytimeMinutes: offline }),
              lastPlayedAt: lastPlayed,
            },
          });
        }
        return;
      }
    } else if (!playing && known) {
      // Sans décompte : le temps de jeu ne prouve pas l'absence de nouveaux succès (publication
      // tardive, déblocage rétroactif). Une vraie lecture par jour couvre les jeux sans activité.
      const checkedAt = known.achievementsCheckedAt?.getTime();
      const checkedRecently =
        checkedAt !== undefined && Date.now() - checkedAt < ACHIEVEMENT_RECHECK;
      if (
        checkedRecently &&
        unchangedSince(
          known,
          borrowed ? known.lastPlayedAt : playedAt,
          borrowed && ownedGame.playtime_forever === undefined ? known.playtimeMinutes : minutes,
        )
      )
        return;
    } else if (!playing && !known && inCatalog.has(appId)) {
      // Un jeu de la bibliothèque sans succès, déjà connu du site : il entre tel quel.
      await saveProgress(userId, inCatalog.get(appId)!, [], {
        achievementsCheckedAt: new Date(),
        ...(!borrowed && { playtimeMinutes: minutes, lastPlayedAt: lastPlayed }),
      });
      return;
    }

    const { game, gained } = await syncSteamGame(
      userId,
      steamId,
      ownedGame,
      borrowed,
      refreshSchema,
      lastPlayed,
    );
    achievements += gained;
    if (gained > 0) onUnlocked(game, gained);
  };

  const games = await syncGames(
    items,
    { platform: 'Steam', concurrency: concurrency(), name: (g) => g.name, report, yieldSlot },
    async (ownedGame) => {
      await importGame(ownedGame);
      if (counts?.has(ownedGame.appid)) verified.add(String(ownedGame.appid));
    },
  );

  // Seuls les jeux décrits par Steam et traités sans erreur ont été vérifiés.
  // Une réponse partielle ne repousse ni les jeux absents, ni ceux qu'il faut retenter.
  if (verified.size) {
    const dayAgo = new Date(Date.now() - ACHIEVEMENT_RECHECK);
    await db.userGame.updateMany({
      where: {
        userId,
        game: { platform: 'STEAM', platformGameId: { in: [...verified] } },
        OR: [{ achievementsCheckedAt: null }, { achievementsCheckedAt: { lt: dayAgo } }],
      },
      data: { achievementsCheckedAt: new Date() },
    });
  }

  await notePlaytimePrivacy(userId, account, everything);

  // Le joueur a pu changer d'avatar ou de cadre sur Steam depuis sa dernière connexion.
  const identity = await fetchSteamIdentity(steamId).catch(() => null);
  if (identity)
    await applyAccountLook(account, identityLook(identity, account), identity.avatarUrl).catch(
      (cause) => log.error('Apparence Steam :', cause),
    );

  return { games, achievements };
};
