import { db } from '../db';
import { logger } from '#lib/logger';
import { runLiveGame } from './live-game';
import { SyncError } from './errors';
import { REMOVAL_CONFIRM } from './store';
import { refreshLook, accountSelect, type SteamAccount } from './steam-look';
import { resyncUnhidden } from './steam-privacy';
import {
  achievementCounts,
  fetchLibrary,
  fetchOwnedApps,
  fetchRecentGames,
  fetchTopAchievements,
  steamPrivacy,
  type OwnedGame,
  type TopGame,
} from './steam-http';
import { addSteamGame } from './steam-catalog';
import { steamAppInfo } from './steam-storefront';
import { steamPlayedAt, recentlyPlayedAt } from './steam-progress';

const log = logger('Succès en direct');

/** Une tentative en cours se partage ; un jeu refusé ou en panne pourra être relu après cinq minutes. */
const DISCOVERY_RETRY = 5 * 60_000;
const requested = new Map<string, { userId: string; at: number; pending: boolean }>();

export function pruneRequestedGames(now = Date.now()) {
  for (const [key, request] of requested) {
    if (!request.pending && now - request.at >= DISCOVERY_RETRY) requested.delete(key);
  }
}

/**
 * Des jeux que le profil n'a pas encore : un jeu acheté, ou lancé pour la première fois. Ceux
 * sans succès entrent pour leur seul temps de jeu. Seulement s'ils sont au joueur : dans sa
 * bibliothèque (jeux de la famille compris) ou gratuits. Un jeu prêté hors famille ou retiré
 * n'entre pas, comme dans la synchronisation complète. Chacun entre seul, puis le suivi en
 * direct lit ses succès. `owned` : les jeux viennent déjà de la bibliothèque.
 */
export async function importUnknown(
  userId: string,
  steamId: string,
  games: { appid: number; name?: string; playtime_forever?: number }[],
  owned = false,
) {
  pruneRequestedGames();
  const key = (appId: number) => `${userId}:${appId}`;
  const fresh = [...new Map(games.map((game) => [game.appid, game])).values()].filter(
    (game) => !requested.has(key(game.appid)),
  );
  if (!fresh.length) return;
  for (const game of fresh)
    requested.set(key(game.appid), { userId, at: Date.now(), pending: true });
  try {
    const counts = await achievementCounts(
      steamId,
      fresh.map((game) => game.appid),
    ).catch(() => null);
    // Un jeu sans succès entre aussi, pour son temps de jeu, sans rien de plus à lire chez Steam.
    const statless = (game: { appid: number }) => counts?.get(game.appid)?.total === 0;

    const sources = owned
      ? new Map(fresh.map((game) => [game.appid, game as OwnedGame]))
      : await ownedOrFree(steamId, fresh);
    for (const game of fresh) {
      const source = sources.get(game.appid);
      if (!source) continue;
      try {
        await addSteamGame(userId, source, statless(game));
        if (!statless(game))
          await runLiveGame(userId, steamId, String(source.appid), source.playtime_forever);
      } catch (cause) {
        // Un jeu illisible ne bloque pas les suivants de la bibliothèque.
        log.error(`Découverte Steam (${source.appid}) :`, cause);
      }
    }
  } finally {
    for (const game of fresh) {
      const request = requested.get(key(game.appid));
      if (request) {
        request.pending = false;
        request.at = Date.now();
      }
    }
  }
}

/**
 * Ceux de ces jeux que le joueur peut garder. La bibliothèque se lit filtrée sur eux (quelques
 * centaines d'octets). Un jeu gratuit lancé pour la première fois n'y est pas encore : la
 * boutique dit qu'il est gratuit, donc à tout le monde.
 */
async function ownedOrFree(
  steamId: string,
  games: { appid: number; name?: string; playtime_forever?: number }[],
) {
  // Un profil passé privé n'a plus de bibliothèque : rien n'entre, sans rien écrire au journal.
  const owned = await fetchOwnedApps(
    steamId,
    games.map((game) => game.appid),
  ).catch((cause: unknown) => {
    if (!(cause instanceof SyncError)) log.error('Bibliothèque :', cause);
    return [];
  });
  const sources = new Map<number, OwnedGame>(owned.map((game) => [game.appid, game]));
  for (const game of games) {
    if (sources.has(game.appid)) continue;
    const app = await steamAppInfo(game.appid).catch((cause) => {
      log.error(`Boutique Steam (${game.appid}) :`, cause);
      return null;
    });
    if (!app?.free) continue;
    sources.set(game.appid, {
      appid: game.appid,
      name: game.name ?? app.name,
      playtime_forever: game.playtime_forever,
    });
  }
  return sources;
}

/**
 * Les succès tombés pendant que la page était fermée, ou juste avant la fermeture du jeu.
 * Steam dit en un appel quels succès le joueur a sur ses jeux des deux dernières semaines :
 * seuls ceux qui en ont un de plus que la base sont relus. Un succès que Steam expose en retard
 * change ce nombre au passage suivant, sans filet à part.
 */
async function catchUpRecent(userId: string, steamId: string, checkedAppId?: string) {
  const recent = (await fetchRecentGames(steamId)).filter(
    (game) => String(game.appid) !== checkedAppId,
  );
  if (!recent.length) return;

  const rows = await db.userGame.findMany({
    where: {
      userId,
      game: {
        platform: 'STEAM',
        platformGameId: { in: recent.map((game) => String(game.appid)) },
      },
    },
    select: {
      gameId: true,
      reportedUnlockedCount: true,
      removalSeenAt: true,
      playtimeMinutes: true,
      offlinePlaytimeMinutes: true,
      lastPlayedAt: true,
      game: { select: { platformGameId: true } },
    },
  });
  const stored = new Map(rows.map((row) => [row.game.platformGameId, row]));
  const now = Date.now();
  const known = recent.filter((game) => stored.has(String(game.appid)));
  const unknown = recent.filter((game) => !stored.has(String(game.appid)));
  if (unknown.length) await importUnknown(userId, steamId, unknown);
  if (!known.length) return;

  // Une méthode non documentée peut disparaître : le temps de jeu qui bouge prend alors le relais.
  const tops = new Map<number, TopGame>();
  const counts = await fetchTopAchievements(
    steamId,
    known.map((game) => game.appid),
    async (appId, top) => void tops.set(appId, top),
  ).catch((cause) => {
    log.error('Décomptes Steam :', cause);
    return null;
  });

  for (const game of known) {
    const row = stored.get(String(game.appid))!;
    // Les jeux récents de Steam ne donnent que le temps connecté : le temps hors ligne connu de la
    // bibliothèque s'y ajoute, sinon le total retomberait (Lies of P : 3,2 h au lieu de 10,7 h).
    const minutes =
      (game.playtime_forever ?? 0) +
      (game.playtime_disconnected === undefined ? row.offlinePlaytimeMinutes : 0);
    const count = counts?.get(game.appid);
    // Seul un succès en plus compte : la relecture ne retire rien. Un jeu absent de la réponse
    // retombe sur le temps de jeu.
    const confirmRemoval =
      row.removalSeenAt && Date.now() - row.removalSeenAt.getTime() >= REMOVAL_CONFIRM;
    const changed =
      confirmRemoval ||
      (count ? count.unlocked !== row.reportedUnlockedCount : minutes > row.playtimeMinutes);
    // Du temps en plus depuis la dernière lecture : le jeu a été lancé entre-temps. Sinon, le
    // jeu figure parmi ceux joués ces deux semaines : sans date aussi récente en base, il est
    // daté au début de la fenêtre, derrière tout lancement vraiment daté.
    const lastPlayedAt =
      steamPlayedAt(game, row.playtimeMinutes) ??
      recentlyPlayedAt(row.lastPlayedAt, recent.indexOf(game), now);
    if (changed) {
      const appId = String(game.appid);
      await runLiveGame(userId, steamId, appId, minutes, tops.get(game.appid));
    }
    if (lastPlayedAt) {
      // Le temps de jeu se met à jour sans rien demander à Steam ; la relecture l'a déjà fait.
      await db.userGame.updateMany({
        where: { userId, gameId: row.gameId },
        data: { ...(!changed && { playtimeMinutes: minutes }), lastPlayedAt },
      });
    }
  }
}

/** Un jeu acheté sans être lancé n'apparaît dans aucun jeu récent : la bibliothèque le dit. */
async function checkLibrary(userId: string, steamId: string) {
  const library = await fetchLibrary(steamId);
  if (!library.length) return;
  const rows = await db.userGame.findMany({
    where: { userId, game: { platform: 'STEAM' } },
    select: { game: { select: { platformGameId: true } } },
  });
  const known = new Set(rows.map((row) => row.game.platformGameId));
  const unknown = library.filter((game) => !known.has(String(game.appid)));
  if (unknown.length) await importUnknown(userId, steamId, unknown, true);
}

/** Au retour du joueur, et chaque jour : jeux récents, ou retour des jeux cachés, et apparence. */
export async function catchUp(account: SteamAccount, checkedAppId?: string) {
  const { userId, providerUserId: steamId } = account;
  const issue = steamPrivacy(account);
  await (
    issue ? resyncUnhidden(userId, steamId, issue) : catchUpRecent(userId, steamId, checkedAppId)
  ).catch((cause) => log.error(cause));
  await refreshLook(account).catch((cause) => log.error('Apparence Steam :', cause));
}

export async function steamDailyPass(userId: string) {
  const account = await db.linkedAccount.findUnique({
    where: { userId_provider: { userId, provider: 'STEAM' } },
    select: accountSelect,
  });
  if (!account) return;
  await catchUp(account);
  await checkLibrary(userId, account.providerUserId).catch((cause) =>
    log.error('Bibliothèque :', cause),
  );
}

export function clearRequestedGames(userId: string) {
  for (const [key, request] of requested) {
    if (request.userId === userId && !request.pending) requested.delete(key);
  }
}
